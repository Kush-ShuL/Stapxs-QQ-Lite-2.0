use super::{compression::Compression, pages};
use anyhow::{Result, ensure};
use rusqlite::{Connection, params, params_from_iter};
use sha2::{Digest, Sha256};
use std::path::Path;

pub fn packed(conn: &Connection) -> rusqlite::Result<bool> {
    has_table(conn, "packed_pages")
}

pub fn has_table(conn: &Connection, table: &str) -> rusqlite::Result<bool> {
    conn.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1")?
        .exists([table])
}

pub fn open(path: &Path, db: Connection, codec: Compression) -> Result<Connection> {
    let conn = pages::open(path, db, codec)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT, self_id TEXT NOT NULL,
            message_id TEXT NOT NULL, chat_id INTEGER NOT NULL, chat_type TEXT NOT NULL,
            sender_id INTEGER NOT NULL, sender_name TEXT, seq INTEGER, time INTEGER NOT NULL,
            message TEXT NOT NULL, raw_message TEXT, revoked INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL, UNIQUE(self_id, message_id)
         );
         CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(self_id, chat_id, time, id);
         CREATE TABLE IF NOT EXISTS image_data (
            digest BLOB PRIMARY KEY NOT NULL, data BLOB NOT NULL
         );
         CREATE TABLE IF NOT EXISTS images (
            id INTEGER PRIMARY KEY, self_id TEXT NOT NULL, url_hash TEXT NOT NULL,
            mime_type TEXT NOT NULL, digest BLOB NOT NULL REFERENCES image_data(digest),
            created_at INTEGER NOT NULL, UNIQUE(self_id, url_hash)
         );
         CREATE INDEX IF NOT EXISTS idx_images_digest ON images(digest);
         CREATE TRIGGER IF NOT EXISTS remove_unused_image AFTER DELETE ON images
         BEGIN
            DELETE FROM image_data WHERE digest = OLD.digest AND
                NOT EXISTS (SELECT 1 FROM images WHERE digest = OLD.digest);
         END;",
    )?;
    Ok(conn)
}

// Call inside a transaction so a cache entry and its underlying bytes commit together.
pub fn cache_image(
    conn: &Connection,
    account: &str,
    url: &str,
    mime: &str,
    bytes: &[u8],
    time: i64,
) -> rusqlite::Result<()> {
    let digest = Sha256::digest(bytes);
    if conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM images WHERE self_id=?1 AND url_hash=?2)",
        params![account, url],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(());
    }
    conn.prepare_cached("INSERT OR IGNORE INTO image_data VALUES (?1,?2)")?
        .execute(params![&digest[..], bytes])?;
    conn.prepare_cached(
        "INSERT INTO images (self_id,url_hash,mime_type,digest,created_at) VALUES (?1,?2,?3,?4,?5)",
    )?
    .execute(params![account, url, mime, &digest[..], time])?;
    Ok(())
}

pub fn counts(conn: &Connection) -> rusqlite::Result<(i64, i64)> {
    conn.query_row(
        "SELECT (SELECT count(*) FROM messages), (SELECT count(*) FROM images)",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

pub fn check(conn: &Connection) -> Result<()> {
    let result: String = conn.query_row("PRAGMA quick_check(1)", [], |r| r.get(0))?;
    ensure!(result == "ok", "消息库完整性校验失败");
    ensure!(
        !conn.prepare("PRAGMA foreign_key_check")?.exists([])?,
        "图片引用校验失败"
    );
    Ok(())
}

/// Rebuild into an unpublished file so a failed conversion never changes the source.
pub fn copy_database(source: &Connection, target: &Connection) -> Result<()> {
    let seq = if source
        .prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name='seq'")?
        .exists([])?
    {
        "seq"
    } else {
        "NULL"
    };
    let mut query = source.prepare(&format!(
        "SELECT id,self_id,message_id,chat_id,chat_type,sender_id,sender_name,{seq},time,
                message,raw_message,revoked,created_at FROM messages ORDER BY id"
    ))?;
    let mut rows = query.query([])?;
    let mut tx = target.unchecked_transaction()?;
    let mut count = 0;
    while let Some(row) = rows.next()? {
        let values = (0..13)
            .map(|i| row.get::<_, rusqlite::types::Value>(i))
            .collect::<rusqlite::Result<Vec<_>>>()?;
        tx.prepare_cached("INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")?
            .execute(params_from_iter(values))?;
        count += 1;
        if count % 4096 == 0 {
            tx.commit()?;
            tx = target.unchecked_transaction()?;
        }
    }
    tx.commit()?;
    let sql = if has_table(source, "image_data")? {
        "SELECT self_id,url_hash,mime_type,data,created_at FROM images JOIN image_data USING(digest) ORDER BY images.id"
    } else {
        "SELECT self_id,url_hash,mime_type,data,created_at FROM images ORDER BY id"
    };
    let mut query = source.prepare(sql)?;
    let mut rows = query.query([])?;
    let mut tx = target.unchecked_transaction()?;
    let mut batch = 0;
    while let Some(row) = rows.next()? {
        let bytes = row.get_ref(3)?.as_blob()?;
        cache_image(
            &tx,
            &row.get::<_, String>(0)?,
            &row.get::<_, String>(1)?,
            &row.get::<_, String>(2)?,
            bytes,
            row.get(4)?,
        )?;
        batch += bytes.len();
        if batch >= 32 * 1024 * 1024 {
            tx.commit()?;
            tx = target.unchecked_transaction()?;
            batch = 0;
        }
    }
    tx.commit()?;
    ensure!(
        counts(source)? == counts(target)?,
        "迁移前后的消息或图片数量不一致"
    );
    Ok(())
}
