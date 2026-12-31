use crate::properties::parse_properties_map;
use crate::worlds::{inspect_world, WorldInfo};
use flate2::read::GzDecoder;
use serde::Deserialize;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use uuid::Uuid;
use walkdir::WalkDir;
use zip::ZipArchive;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const PENDING: &str = ".msm-new-world";
const MAX_BYTES: u64 = 32 * 1024 * 1024 * 1024;

fn valid_component(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    !name.is_empty()
        && !name.ends_with([' ', '.'])
        && !name
            .chars()
            .any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
        && !matches!(
            stem.as_str(),
            "CON" | "AUX" | "NUL" | "PRN" | "CONIN$" | "CONOUT$"
        )
        && !(stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit())
}

fn check_name(name: &str) -> Result<()> {
    if !valid_component(name)
        || name.starts_with('.')
        || name.trim() != name
        || name.chars().count() > 80
        || name.contains(['=', '#', '!'])
        || matches!(
            name.to_ascii_lowercase().as_str(),
            "mods"
                | "mods-disabled"
                | "mods-staging"
                | "config"
                | "logs"
                | "cache"
                | "backups"
                | "libraries"
                | "versions"
                | "geyser-standalone"
                | "plugins"
                | "crash-reports"
                | "debug"
                | "server.jar"
                | "server.properties"
                | "eula.txt"
        )
    {
        return Err("ชื่อโลกไม่ถูกต้องหรือซ้ำกับโฟลเดอร์ระบบ ลองตั้งชื่อใหม่ เช่น บ้านริมทะเล".into());
    }
    Ok(())
}

fn plain(path: &Path) -> Result<()> {
    let meta = path.symlink_metadata()?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("ไม่รองรับลิงก์หรือ junction".into());
        }
    }
    if !meta.is_dir() && !meta.is_file() {
        return Err("ไม่รองรับไฟล์ลิงก์".into());
    }
    Ok(())
}

fn lock_world(dir: &Path) -> Result<Option<File>> {
    let path = dir.join("session.lock");
    if !path.try_exists()? {
        return Ok(None);
    }
    plain(&path)?;
    let file = File::options().read(true).write(true).open(path)?;
    file.try_lock()
        .map_err(|_| "โลกนี้กำลังเปิดอยู่ กรุณาปิดโลกต้นทางก่อน")?;
    Ok(Some(file))
}

#[derive(Deserialize)]
struct Root {
    #[serde(rename = "Data")]
    data: Level,
}
#[derive(Deserialize)]
struct Level {
    #[serde(rename = "DataVersion")]
    version: i32,
}

fn check_level(dir: &Path, mc: &str) -> Result<()> {
    let file = dir.join("level.dat");
    if !file.is_file() {
        return Err("ไม่พบ level.dat กรุณาเลือกโฟลเดอร์โลก Java Edition".into());
    }
    plain(&file)?;
    let mut data = Vec::new();
    GzDecoder::new(File::open(file)?)
        .take(16 * 1024 * 1024 + 1)
        .read_to_end(&mut data)
        .map_err(|_| "อ่าน level.dat ไม่ได้ รองรับเฉพาะโลก Java Edition")?;
    if data.len() > 16 * 1024 * 1024 {
        return Err("level.dat ใหญ่เกินไป".into());
    }
    let level: Root =
        fastnbt::from_bytes(&data).map_err(|_| "level.dat เสียหายหรือไม่ใช่โลก Java ที่รองรับ")?;
    if mc == "1.21.11" && level.data.version > 4671 {
        return Err("โลกนี้ใหม่กว่าเซิร์ฟเวอร์ 1.21.11 จึงยกเลิกเพื่อป้องกันข้อมูลเสียหาย".into());
    }
    Ok(())
}

// Java Properties may escape non-ASCII names when the server saves its settings.
fn decode_name(raw: &str) -> Result<String> {
    let mut units = Vec::new();
    let mut chars = raw.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if chars.next() != Some('u') {
                return Err("ชื่อโลกใน server.properties มีอักขระที่ไม่รองรับ".into());
            }
            let hex: String = chars.by_ref().take(4).collect();
            if hex.len() != 4 {
                return Err("invalid level-name".into());
            }
            units.push(u16::from_str_radix(&hex, 16)?);
        } else {
            units.extend_from_slice(c.encode_utf16(&mut [0; 2]));
        }
    }
    let name = String::from_utf16(&units)?;
    check_name(&name)?;
    Ok(name)
}

pub fn active_name(root: &Path) -> Result<String> {
    let path = root.join("server.properties");
    let raw = if path.try_exists()? {
        fs::read_to_string(path)?
    } else {
        String::new()
    };
    let props = parse_properties_map(&raw);
    decode_name(
        props
            .get("level-name")
            .map(String::as_str)
            .unwrap_or("world"),
    )
}

pub fn list_names(root: &Path) -> Result<Vec<String>> {
    let current = active_name(root)?;
    let mut names = vec![current.clone()];
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == current
            || !entry.file_type()?.is_dir()
            || check_name(&name).is_err()
            || plain(&entry.path()).is_err()
        {
            continue;
        }
        if entry.path().join("level.dat").is_file() || entry.path().join(PENDING).is_file() {
            names.push(name);
        }
    }
    names[1..].sort();
    Ok(names)
}

pub fn list(id: &str, server: &str, root: &Path) -> Result<Vec<WorldInfo>> {
    let mut out = Vec::new();
    for (i, name) in list_names(root)?.into_iter().enumerate() {
        let dir = root.join(&name);
        if dir.try_exists()? {
            plain(&dir)?;
        }
        let mut info = inspect_world(id, server, root, Some(&dir));
        info.world_name = name;
        info.active = i == 0;
        out.push(info);
    }
    Ok(out)
}

fn copy_entry(mut src: impl Read, stage: &Path, rel: &Path, left: &mut u64) -> Result<()> {
    if rel
        .components()
        .any(|c| !matches!(c,Component::Normal(s) if s.to_str().is_some_and(valid_component)))
    {
        return Err("ชื่อไฟล์ในโลกไม่ปลอดภัย".into());
    }
    if rel
        .file_name()
        .is_some_and(|n| n == "session.lock" || n == PENDING)
    {
        return Ok(());
    }
    let path = stage.join(rel);
    fs::create_dir_all(path.parent().ok_or("invalid path")?)?;
    let mut dst = File::create_new(path)?;
    let size = io::copy(&mut src.by_ref().take(*left + 1), &mut dst)?;
    *left = left.checked_sub(size).ok_or("โลกใหญ่เกิน 32 GB")?;
    Ok(())
}

fn unpack(path: &Path, stage: &Path) -> Result<()> {
    let mut zip = ZipArchive::new(File::open(path)?)?;
    if zip.len() > 200_000 {
        return Err("ZIP มีไฟล์มากเกิน 200,000 รายการ".into());
    }
    let mut base = None;
    let mut total = 0u64;
    for i in 0..zip.len() {
        let entry = zip.by_index(i)?;
        let rel = entry.enclosed_name().ok_or("ZIP มีเส้นทางไม่ปลอดภัย")?;
        if entry.is_symlink()
            || rel.components().any(|c| !matches!(c, Component::Normal(_)))
            || entry.name()?.split(['\\', '/']).any(|v| v == "..")
        {
            return Err("ZIP มีลิงก์หรือเส้นทางไม่ปลอดภัย".into());
        }
        if entry.is_dir() {
            continue;
        }
        total = total.saturating_add(entry.size());
        if total > MAX_BYTES {
            return Err("ข้อมูลหลังแตก ZIP ใหญ่เกิน 32 GB".into());
        }
        if rel.file_name().is_some_and(|n| n == "level.dat") && !rel.starts_with("__MACOSX") {
            if base.is_some() {
                return Err("ZIP มีหลายโลก กรุณาเลือกครั้งละหนึ่งโลก".into());
            }
            base = rel.parent().map(Path::to_owned);
        }
    }
    let base = base.ok_or("ไม่พบ level.dat ใน ZIP กรุณาเลือกโลก Java Edition")?;
    let mut left = MAX_BYTES;
    for i in 0..zip.len() {
        let entry = zip.by_index(i)?;
        if entry.is_dir() {
            continue;
        }
        let path = entry.enclosed_name().ok_or("invalid ZIP path")?;
        if let Ok(rel) = path.strip_prefix(&base) {
            if !rel.as_os_str().is_empty() && !rel.starts_with("__MACOSX") {
                copy_entry(entry, stage, rel, &mut left)?;
            }
        }
    }
    Ok(())
}

fn copy_folder(source: &Path, stage: &Path, mc: &str) -> Result<()> {
    if stage.canonicalize()?.starts_with(source.canonicalize()?) {
        return Err("ต้นทางครอบโฟลเดอร์ปลายทาง".into());
    }
    let _lock = lock_world(source)?;
    check_level(source, mc)?;
    let mut left = MAX_BYTES;
    for entry in WalkDir::new(source).follow_links(false) {
        let entry = entry?;
        let path = entry.path();
        plain(path)?;
        if entry.file_type().is_file() && entry.file_name() != "session.lock" {
            copy_entry(
                File::open(path)?,
                stage,
                path.strip_prefix(source)?,
                &mut left,
            )?;
        }
    }
    Ok(())
}

pub fn add(root: &Path, name: &str, source: Option<&Path>, mc: &str) -> Result<()> {
    check_name(name)?;
    let dest = root.join(name);
    if dest.symlink_metadata().is_ok() || active_name(root)?.eq_ignore_ascii_case(name) {
        return Err("มีโลกหรือโฟลเดอร์ชื่อนี้แล้ว กรุณาเปลี่ยนชื่อ".into());
    }
    let stage = root.join(format!(".msm-import-{}", Uuid::new_v4()));
    fs::create_dir(&stage)?;
    let result = (|| -> Result<()> {
        if let Some(src) = source {
            plain(src)?;
            if src.is_dir() {
                copy_folder(src, &stage, mc)?;
            } else {
                unpack(src, &stage)?;
            }
            check_level(&stage, mc)?;
        } else {
            File::create_new(stage.join(PENDING))?;
        }
        if dest.try_exists()? {
            return Err("ชื่อซ้ำ กรุณาเปลี่ยนชื่อโลก".into());
        }
        fs::rename(&stage, &dest)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(stage);
    }
    result
}

pub fn select(root: &Path, backup: &Path, name: &str, mc: &str) -> Result<PathBuf> {
    check_name(name)?;
    let current = active_name(root)?;
    let dir = root.join(name);
    plain(&dir)?;
    if !dir.is_dir() || current == name {
        return Err("กรุณาเลือกโลกอื่น".into());
    }
    let old = root.join(&current);
    if old.try_exists()? {
        plain(&old)?;
    } else {
        fs::create_dir(&old)?;
        File::create_new(old.join(PENDING))?;
    }
    let _old_lock = lock_world(&old)?;
    let _new_lock = lock_world(&dir)?;
    if dir.join("level.dat").is_file() {
        check_level(&dir, mc)?;
    } else if !dir.join(PENDING).is_file() || fs::read_dir(&dir)?.count() != 1 {
        return Err("โลกนี้ไม่มี level.dat ที่ใช้งานได้".into());
    }
    let props = root.join("server.properties");
    let content = fs::read_to_string(&props)?;
    let mut next = String::new();
    for line in content.lines() {
        if !line
            .split_once('=')
            .is_some_and(|(k, _)| k.trim() == "level-name")
        {
            next.push_str(line);
            next.push('\n');
        }
    }
    next.push_str("level-name=");
    for unit in name.encode_utf16() {
        if unit < 128 {
            next.push(unit as u8 as char);
        } else {
            next.push_str(&format!("\\u{unit:04X}"));
        }
    }
    next.push('\n');
    fs::create_dir_all(backup)?;
    let tag = Uuid::new_v4();
    let previous = backup.join(format!("server.properties.pre-world-{tag}.bak"));
    fs::copy(&props, &previous)?;
    let temp = root.join(format!(".msm-settings-{tag}"));
    fs::write(&temp, next)?;
    fs::rename(temp, props)?;
    Ok(previous)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    fn fixture() -> PathBuf {
        let root = std::env::temp_dir().join(format!("msm-worlds-{}", Uuid::new_v4()));
        fs::create_dir_all(root.join("world")).unwrap();
        fs::write(
            root.join("server.properties"),
            "# keep\nlevel-name=world\nserver-port=25566\n",
        )
        .unwrap();
        fs::write(root.join("world/level.dat"), dat(4671)).unwrap();
        root
    }
    fn dat(version: i32) -> Vec<u8> {
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        encoder
            .write_all(b"\x0a\x00\x00\x0a\x00\x04Data\x03\x00\x0bDataVersion")
            .unwrap();
        encoder.write_all(&version.to_be_bytes()).unwrap();
        encoder.write_all(&[0, 0]).unwrap();
        encoder.finish().unwrap()
    }
    #[test]
    fn world_round_trip_and_backup() {
        let root = fixture();
        let backup = root.join("backups");
        let src = root.join("world");
        fs::write(src.join("session.lock"), "old").unwrap();
        add(&root, "โลกใหม่", None, "1.21.11").unwrap();
        select(&root, &backup, "โลกใหม่", "1.21.11").unwrap();
        assert_eq!(active_name(&root).unwrap(), "โลกใหม่");
        add(&root, "Copy", Some(&src), "1.21.11").unwrap();
        assert!(!root.join("Copy/session.lock").exists());
        assert!(add(&root, "Copy", Some(&src), "1.21.11").is_err());
        select(&root, &backup, "Copy", "1.21.11").unwrap();
        assert_eq!(list_names(&root).unwrap().len(), 3);
        let arc = crate::backups::create_zip_backup(&root, &backup, "world_only", "test").unwrap();
        let mut zip = ZipArchive::new(File::open(arc.archive_path).unwrap()).unwrap();
        assert!(zip.by_name("Copy/level.dat").is_ok());
        assert!(zip.by_name("world/level.dat").is_err());
        let lock = lock_world(&src).unwrap();
        assert!(select(&root, &backup, "world", "1.21.11").is_err());
        drop(lock);
        select(&root, &backup, "world", "1.21.11").unwrap();
        assert!(fs::read_to_string(root.join("server.properties"))
            .unwrap()
            .contains("server-port=25566"));
        assert_eq!(active_name(&root).unwrap(), "world");
        drop(zip);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn nested_zip_and_invalid_input() {
        let root = fixture();
        for invalid in [
            "../test",
            "mods",
            "CON",
            "a:b",
            "world\nfoo",
            "foo.",
            "..",
            "a\\b",
        ] {
            assert!(add(&root, invalid, None, "1.21.11").is_err());
        }
        let src = root.join("map.zip");
        for (i, entries) in [
            vec!["map/level.dat", "map/region/r.mca"],
            vec!["../level.dat"],
            vec!["a/level.dat", "b/level.dat"],
            vec!["level.dat"],
        ]
        .iter()
        .enumerate()
        {
            let mut zip = zip::ZipWriter::new(File::create(&src).unwrap());
            for entry in entries {
                zip.start_file(*entry, SimpleFileOptions::default())
                    .unwrap();
                zip.write_all(&dat(if i == 3 { 9999 } else { 4671 }))
                    .unwrap();
            }
            zip.finish().unwrap();
            let name = format!("test{i}");
            let result = add(&root, &name, Some(&src), "1.21.11");
            assert_eq!(result.is_ok(), i == 0, "{result:?}");
            assert_eq!(root.join(name).exists(), i == 0);
        }
        assert!(root.join("test0/region/r.mca").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn real_java_metadata_if_provided() {
        if let Some(path) = std::env::var_os("MSM_TEST_WORLD") {
            check_level(Path::new(&path), "1.21.11").unwrap();
            if let Some(sandbox) = std::env::var_os("MSM_TEST_SANDBOX") {
                let root = Path::new(&sandbox);
                assert!(root.join(".msm-test").is_file());
                let backup = root.join("backups");
                let name = "โลกทดสอบ";
                if !root.join(name).exists() {
                    add(root, name, None, "1.21.11").unwrap();
                    add(root, "Imported", Some(Path::new(&path)), "1.21.11").unwrap();
                    select(root, &backup, name, "1.21.11").unwrap();
                } else {
                    assert_eq!(active_name(root).unwrap(), name);
                    check_level(&root.join(name), "1.21.11").unwrap();
                    select(root, &backup, "Imported", "1.21.11").unwrap();
                }
            }
        }
    }
}
