use super::{Compression, DbStateInner, archive, try_open_encrypted};
use anyhow::{Context, Result, ensure};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

const CONFIG: &str = "message-storage.json";
const DATABASE: &str = "messages.db";
const KEY: &str = "messages.dbkey";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct Storage {
    pub directory: PathBuf,
    #[serde(default)]
    pub compression: Compression,
}

impl Storage {
    pub fn load(config_dir: &Path) -> Result<Self> {
        let file = config_dir.join(CONFIG);
        if !file.try_exists()? {
            return Ok(Self {
                directory: config_dir.to_owned(),
                compression: Compression::default(),
            });
        }
        let storage: Self = serde_json::from_slice(&fs::read(file)?)?;
        ensure!(storage.directory.is_absolute(), "消息存储路径无效");
        Ok(storage)
    }

    fn save(&self, config_dir: &Path) -> Result<()> {
        fs::create_dir_all(config_dir)?;
        let mut tmp = NamedTempFile::new_in(config_dir)?;
        tmp.write_all(&serde_json::to_vec(self)?)?;
        tmp.as_file().sync_all()?;
        tmp.persist(config_dir.join(CONFIG))?;
        Ok(())
    }

    fn source(&self, config_dir: &Path) -> Result<(Connection, bool)> {
        let file = self.directory.join(DATABASE);
        if self.directory == config_dir {
            fs::create_dir_all(config_dir)?;
        } else {
            ensure!(file.is_file(), "找不到消息数据库，请检查存储盘是否已连接");
        }
        let db = try_open_encrypted(&file).context("无法打开加密消息库")?;
        if archive::packed(&db)? || !archive::has_table(&db, "messages")? {
            return Ok((archive::open(&file, db, self.compression)?, false));
        }
        // A legacy database may have committed frames in the WAL. Merge them
        // before replacing the file so no old sidecars can replay on the new one.
        let mode: String = db.query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))?;
        ensure!(mode == "delete", "消息库正在使用，请稍后重试");
        Ok((db, true))
    }

    pub fn open(&self, config_dir: &Path) -> Result<Connection> {
        let (db, legacy) = self.source(config_dir)?;
        if !legacy {
            return Ok(db);
        }
        self.rebuild(db, self, config_dir)
    }

    fn rebuild(&self, source: Connection, next: &Storage, config_dir: &Path) -> Result<Connection> {
        let dest = &next.directory;
        let same_dir = fs::canonicalize(&self.directory)? == fs::canonicalize(dest)?;
        if !same_dir {
            for name in [
                DATABASE,
                KEY,
                "messages.db-wal",
                "messages.db-shm",
                "messages.db-journal",
            ] {
                ensure!(
                    !dest.join(name).try_exists()?,
                    "该文件夹已有消息数据，请选择其他文件夹"
                );
            }
        }
        let old_db = self.directory.join(DATABASE);
        let old_key = self.directory.join(KEY);
        let staging = tempfile::tempdir_in(dest).context("无法写入所选目录")?;
        let staged_db = staging.path().join(DATABASE);
        let staged_key = staging.path().join(KEY);
        if old_key.try_exists()? {
            fs::copy(&old_key, &staged_key)?;
        }
        let key = super::get_db_key(&old_db).map_err(anyhow::Error::msg)?;
        let outer = Connection::open(&staged_db)?;
        outer.pragma_update(None, "key", key)?;
        let target = archive::open(&staged_db, outer, next.compression)?;
        archive::copy_database(&source, &target).context("重建消息库失败，请检查磁盘空间")?;
        target.close().map_err(|(_, e)| e)?;
        let verify = archive::open(
            &staged_db,
            try_open_encrypted(&staged_db)?,
            next.compression,
        )?;
        archive::check(&verify)?;
        ensure!(
            archive::counts(&verify)? == archive::counts(&source)?,
            "消息库校验失败"
        );
        verify.close().map_err(|(_, e)| e)?;
        fs::File::options()
            .write(true)
            .open(&staged_db)?
            .sync_all()?;
        source.close().map_err(|(_, e)| e)?;

        let target_file = dest.join(DATABASE);
        if same_dir {
            // Every page is self-describing, so even an interrupted codec switch
            // can be read using the previous setting.
            tempfile::TempPath::try_from_path(staged_db)?.persist(&target_file)?;
            if next != self {
                next.save(config_dir)?;
            }
            return next.source(config_dir).map(|(db, _)| db);
        }

        let mut published = Vec::new();
        let result = (|| -> Result<Connection> {
            for name in [KEY, DATABASE] {
                let path = staging.path().join(name);
                if path.try_exists()? {
                    let target = dest.join(name);
                    tempfile::TempPath::try_from_path(path)?.persist_noclobber(&target)?;
                    published.push(target);
                }
            }
            let (conn, _) = next.source(config_dir)?;
            next.save(config_dir)?;
            Ok(conn)
        })();
        let conn = result.inspect_err(|_| {
            for path in &published {
                let _ = fs::remove_file(path);
            }
        })?;
        for path in [old_db, old_key] {
            if let Err(error) = fs::remove_file(path) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    log::warn!("消息库已迁移，清理旧文件失败：{error}");
                }
            }
        }
        Ok(conn)
    }
}

impl DbStateInner {
    pub fn change_storage(&mut self, next: Storage) -> Result<()> {
        if next == self.storage {
            return Ok(());
        }
        ensure!(
            next.directory.is_absolute() && next.directory.is_dir(),
            "请选择有效的文件夹"
        );
        let source = match self.conn.take() {
            Some(conn) => conn,
            None => self.storage.source(&self.config_dir)?.0,
        };
        let conn = self.storage.rebuild(source, &next, &self.config_dir)?;
        self.storage = next;
        self.conn = self.enabled.then_some(conn);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::db::DbState;

    #[test]
    fn migrate_reopen_and_switch_codec() -> Result<()> {
        let config = tempfile::tempdir()?;
        let dest = tempfile::tempdir()?;
        fs::write(config.path().join(KEY), "fixture-key")?;
        let old = try_open_encrypted(&config.path().join(DATABASE))?;
        old.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE messages(id INTEGER PRIMARY KEY,self_id,message_id,chat_id,chat_type,
                sender_id,sender_name,time,message,raw_message,revoked,created_at);
             INSERT INTO messages VALUES(1,'a','7',1,'group',2,'name',5,'[]','测试内容',0,42);
             CREATE TABLE images(id INTEGER PRIMARY KEY,self_id,url_hash,mime_type,data,created_at);
             INSERT INTO images VALUES(1,'a','url1','image/png',randomblob(400000),42);
             INSERT INTO images SELECT 2,'b','url2','image/png',data,42 FROM images WHERE id=1;",
        )?;
        let bytes: Vec<u8> = old.query_row("SELECT data FROM images LIMIT 1", [], |r| r.get(0))?;
        drop(old);
        let state = DbState::new(config.path().into(), true)?;
        let mut inner = state.0.lock().unwrap();
        let first = inner.storage.open(config.path())?;
        assert_eq!(archive::counts(&first)?, (1, 2));
        inner.conn = Some(first);
        let mut next = Storage {
            directory: dest.path().to_owned(),
            compression: Compression::Zstd,
        };
        fs::write(dest.path().join(DATABASE), b"occupied")?;
        assert!(inner.change_storage(next.clone()).is_err());
        assert_eq!(fs::read(dest.path().join(DATABASE))?, b"occupied");
        fs::remove_file(dest.path().join(DATABASE))?;
        inner.change_storage(next.clone())?;
        next.compression = Compression::Lz4;
        inner.change_storage(next.clone())?;
        drop(inner);
        drop(state);
        let saved = Storage::load(config.path())?;
        assert_eq!(saved, next);
        let db = saved.open(config.path())?;
        let found: String = db.query_row(
            "SELECT message FROM messages WHERE raw_message LIKE '%测试%'",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(found, "[]");
        db.execute_batch(
            "DELETE FROM images WHERE self_id='a'; BEGIN; DELETE FROM images; ROLLBACK;",
        )?;
        drop(db);
        let db = saved.open(config.path())?;
        assert_eq!(archive::counts(&db)?, (1, 1));
        let restored: Vec<u8> = db.query_row("SELECT data FROM image_data", [], |r| r.get(0))?;
        assert_eq!(restored, bytes);
        archive::check(&db)
    }
}
