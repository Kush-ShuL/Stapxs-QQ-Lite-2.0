//! The logical SQLite database uses memory journals. Its only file is backed by
//! compressed pages in a SQLCipher database, whose journal provides crash recovery.
use super::compression::Compression;
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use sqlite_vfs::{DatabaseHandle, LockKind, OpenKind, OpenOptions, Vfs, WalDisabled};
use std::cell::RefCell;
use std::io::{self, Error, ErrorKind};
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const NAME: &str = "stapxs-packed";
const PAGE: usize = 32768;
static REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();

// sqlite3_open_v2 calls xOpen synchronously. Pass ownership of the already
// unlocked container to that call only, never through a filename or URI.
thread_local! {
    static OPENING: RefCell<Option<PageFile>> = const { RefCell::new(None) };
}

pub fn open(
    path: &Path,
    outer: Connection,
    compression: Compression,
) -> anyhow::Result<Connection> {
    REGISTERED
        .get_or_init(|| sqlite_vfs::register(NAME, PageVfs, false).map_err(|e| e.to_string()))
        .as_ref()
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    outer.execute_batch(
        "PRAGMA locking_mode=EXCLUSIVE;
         PRAGMA journal_mode=DELETE;
         PRAGMA synchronous=FULL;
         PRAGMA cache_size=-16384;
         CREATE TABLE IF NOT EXISTS packed_pages (n INTEGER PRIMARY KEY, data BLOB NOT NULL);
         BEGIN EXCLUSIVE; COMMIT;",
    )?;
    let file = PageFile {
        db: Mutex::new(outer),
        compression,
        lock: LockKind::None,
    };
    OPENING.set(Some(file));
    let result = Connection::open_with_flags_and_vfs(path, OpenFlags::default(), NAME);
    OPENING.take();
    let conn = result?;
    conn.pragma_update(None, "page_size", PAGE)?;
    conn.execute_batch(
        "PRAGMA journal_mode=MEMORY; PRAGMA temp_store=MEMORY;
         PRAGMA synchronous=FULL; PRAGMA cache_size=-16384; PRAGMA foreign_keys=ON;",
    )?;
    anyhow::ensure!(
        conn.query_row("PRAGMA page_size", [], |r| r.get::<_, usize>(0))? == PAGE,
        "不支持的消息库页大小"
    );
    Ok(conn)
}

struct PageVfs;

impl Vfs for PageVfs {
    type Handle = PageFile;

    fn open(&self, _: &str, opts: OpenOptions) -> io::Result<PageFile> {
        if opts.kind != OpenKind::MainDb {
            return Err(ErrorKind::Unsupported.into());
        }
        OPENING
            .take()
            .ok_or_else(|| ErrorKind::PermissionDenied.into())
    }

    fn delete(&self, _: &str) -> io::Result<()> {
        Err(ErrorKind::Unsupported.into())
    }
    fn exists(&self, _: &str) -> io::Result<bool> {
        Ok(false)
    }
    fn temporary_name(&self) -> String {
        format!("temp-{}", rand::random::<u64>())
    }
    fn random(&self, buffer: &mut [i8]) {
        rand::Rng::fill(&mut rand::rng(), buffer);
    }
    fn sleep(&self, duration: Duration) -> Duration {
        std::thread::sleep(duration);
        duration
    }
}

struct PageFile {
    db: Mutex<Connection>,
    compression: Compression,
    lock: LockKind,
}

impl PageFile {
    fn start_write(&mut self) -> io::Result<&Connection> {
        let conn = self.db.get_mut().map_err(|_| ErrorKind::Other)?;
        if conn.is_autocommit() {
            conn.execute_batch("BEGIN IMMEDIATE")
                .map_err(Error::other)?;
        }
        Ok(conn)
    }
}

impl DatabaseHandle for PageFile {
    type WalIndex = WalDisabled;

    fn size(&self) -> io::Result<u64> {
        let conn = self.db.lock().map_err(|_| ErrorKind::Other)?;
        let count: u64 = conn
            .query_row("SELECT coalesce(max(n), 0) FROM packed_pages", [], |r| {
                r.get(0)
            })
            .map_err(Error::other)?;
        Ok(count * PAGE as u64)
    }

    fn read_exact_at(&mut self, buf: &mut [u8], offset: u64) -> io::Result<()> {
        let number = offset / PAGE as u64 + 1;
        let start = (offset % PAGE as u64) as usize;
        let conn = self.db.get_mut().map_err(|_| ErrorKind::Other)?;
        let mut query = conn
            .prepare_cached("SELECT data FROM packed_pages WHERE n=?1")
            .map_err(Error::other)?;
        let data: Option<Vec<u8>> = query
            .query_row([number], |r| r.get(0))
            .optional()
            .map_err(Error::other)?;
        let Some(data) = data else {
            buf.fill(0);
            return Err(ErrorKind::UnexpectedEof.into());
        };
        let page = Compression::decode_page(data, PAGE)?;
        let bytes = page
            .get(start..start + buf.len())
            .ok_or(ErrorKind::InvalidData)?;
        buf.copy_from_slice(bytes);
        Ok(())
    }

    fn write_all_at(&mut self, buf: &[u8], offset: u64) -> io::Result<()> {
        // SQLite writes complete pages (only the header reads can be partial).
        if buf.len() != PAGE || offset % PAGE as u64 != 0 {
            return Err(ErrorKind::InvalidInput.into());
        }
        let number = offset / PAGE as u64 + 1;
        let data = self.compression.encode_page(buf)?;
        self.start_write()?
            .prepare_cached("INSERT OR REPLACE INTO packed_pages VALUES (?1, ?2)")
            .and_then(|mut stmt| stmt.execute(params![number, data]))
            .map_err(Error::other)?;
        Ok(())
    }

    fn set_len(&mut self, size: u64) -> io::Result<()> {
        // xFileControl also passes preallocation hints. Growth happens on write.
        if size < self.size()? {
            self.start_write()?
                .execute("DELETE FROM packed_pages WHERE n>?1", [size / PAGE as u64])
                .map_err(Error::other)?;
        }
        Ok(())
    }

    fn sync(&mut self, _: bool) -> io::Result<()> {
        let conn = self.db.get_mut().map_err(|_| ErrorKind::Other)?;
        if !conn.is_autocommit() {
            conn.execute_batch("COMMIT").map_err(Error::other)?;
        }
        Ok(())
    }

    // Exclusive locking of the SQLCipher file permits one logical connection.
    fn lock(&mut self, lock: LockKind) -> io::Result<bool> {
        self.lock = lock;
        Ok(true)
    }
    fn unlock(&mut self, lock: LockKind) -> io::Result<bool> {
        let conn = self.db.get_mut().map_err(|_| ErrorKind::Other)?;
        if lock <= LockKind::Shared && !conn.is_autocommit() {
            conn.execute_batch("ROLLBACK").map_err(Error::other)?;
        }
        self.lock(lock)
    }
    fn current_lock(&self) -> io::Result<LockKind> {
        Ok(self.lock)
    }
    fn reserved(&mut self) -> io::Result<bool> {
        Ok(self.lock >= LockKind::Reserved)
    }
    fn wal_index(&self, _: bool) -> io::Result<WalDisabled> {
        Ok(WalDisabled)
    }
}
