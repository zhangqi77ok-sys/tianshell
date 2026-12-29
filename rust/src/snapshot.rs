//! 跨进程按文件串行提交，并拒绝覆盖从其他实例写入的新版本。
use crate::util::write_private_atomic;
use serde::{de::DeserializeOwned, Serialize};
use std::{fs, io, path::{Path, PathBuf}};

/// 只锁稳定的旁路文件，替换目标文件不会让锁失效。
pub(crate) fn exclusive(path: &Path) -> io::Result<fs::File> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let file = fs::OpenOptions::new().read(true).write(true).create(true)
        .truncate(false).open(path.with_added_extension("lock"))?;
    file.lock()?;
    Ok(file)
}

/// 区分文件不存在和读取失败，后者不能当作新库。
fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

/// 原始字节同时作为并发版本和失败回滚的依据。
pub(crate) struct Snapshot {
    path: PathBuf,
    raw: Option<Vec<u8>>,
}

impl Snapshot {
    /// 安全相关配置禁止自动回退到可能已撤销的授权。
    pub(crate) fn load<T: DeserializeOwned + Default>(path: PathBuf, recover: bool) -> io::Result<(Self, T)> {
        let _guard = exclusive(&path)?;
        let raw = read(&path)?;
        let mut file = Self { path, raw };
        match file.previous() {
            Ok(value) => Ok((file, value)),
            Err(error) if recover => {
                let Some(backup) = read(&file.path.with_added_extension("bak"))? else {
                    return Err(error);
                };
                let value = parse(&backup)?;
                let quarantine = file.path.with_added_extension(format!("corrupt-{}", uuid::Uuid::new_v4()));
                write_private_atomic(&quarantine, file.raw.as_deref().unwrap_or_default())?;
                write_private_atomic(&file.path, &backup)?;
                eprintln!("已从备份恢复，损坏的原文件保留在 {}", quarantine.display());
                file.raw = Some(backup);
                Ok((file, value))
            }
            Err(error) => Err(error),
        }
    }

    /// 复查变化检测和重载之间的文件删除。
    pub(crate) fn require_present(&self) -> io::Result<()> {
        self.raw.as_ref().map(|_| ()).ok_or_else(|| io::Error::other(
            "重载时配置已不存在，请恢复文件并重新打开工作台。"))
    }

    /// 权限读取方只在磁盘内容变化时重载，文件被移走不能回到默认授权。
    pub(crate) fn changed_path(&self) -> io::Result<Option<PathBuf>> {
        let current = read(&self.path)?;
        if current == self.raw { return Ok(None); }
        if current.is_none() {
            return Err(io::Error::other("配置文件已被移走，请恢复文件并重新打开工作台。"));
        }
        Ok(Some(self.path.clone()))
    }

    /// 只对从未落盘的文件使用默认值。
    pub(crate) fn previous<T: DeserializeOwned + Default>(&self) -> io::Result<T> {
        match &self.raw {
            Some(bytes) if bytes.iter().all(u8::is_ascii_whitespace)
                && matches!(self.path.file_name().and_then(|s| s.to_str()), Some("command-history.json" | "bindings.json")) => Ok(T::default()),
            Some(bytes) => parse(bytes),
            None => Ok(T::default()),
        }
    }

    /// 在同一把锁中检查磁盘版本、备份旧内容并提交。
    pub(crate) fn commit<T: Serialize>(&mut self, value: &T) -> io::Result<()> {
        let bytes = serde_json::to_vec(value)?;
        let _guard = exclusive(&self.path)?;
        if read(&self.path)? != self.raw {
            return Err(io::Error::other("其他实例已更新此文件，本次没有覆盖。请重新打开工作台后再试。"));
        }
        if let Some(old) = &self.raw {
            write_private_atomic(&self.path.with_added_extension("bak"), old)?;
        }
        write_private_atomic(&self.path, &bytes)?;
        self.raw = Some(bytes);
        Ok(())
    }

    /// 外层持有独占访问权，失败时先撤销内存变化再返回。
    pub(crate) fn persist<T: Serialize + DeserializeOwned + Default>(&mut self, value: &mut T) -> io::Result<()> {
        if let Err(err) = self.commit(value) {
            *value = self.previous()?;
            return Err(err);
        }
        Ok(())
    }
}

/// 允许 Windows UTF-8 BOM，格式错误时保留原件。
fn parse<T: DeserializeOwned>(bytes: &[u8]) -> io::Result<T> {
    serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, format!("数据文件无法读取，请检查备份。{e}")))
}
