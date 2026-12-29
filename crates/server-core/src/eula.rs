use std::fs;
use std::path::Path;

use crate::ServerCoreError;

const EULA_URL: &str = "https://aka.ms/MinecraftEULA";

pub fn read_eula_accepted(working_dir: &Path) -> bool {
    let path = working_dir.join("eula.txt");
    let Ok(content) = fs::read_to_string(path) else {
        return false;
    };
    content.lines().any(|line| {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            return false;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            k.trim().eq_ignore_ascii_case("eula") && v.trim().eq_ignore_ascii_case("true")
        } else {
            false
        }
    })
}

/// Writes `eula.txt`. Call with `accepted = false` on instance creation.
/// Only pass `accepted = true` after explicit user confirmation.
pub fn write_eula(working_dir: &Path, accepted: bool) -> Result<(), ServerCoreError> {
    fs::create_dir_all(working_dir)?;
    let path = working_dir.join("eula.txt");
    let content = format!(
        "# By changing the setting below to TRUE you are indicating your agreement to our EULA ({EULA_URL}).\n\
         # Updated by Minecraft Server Manager\n\
         eula={}\n",
        if accepted { "true" } else { "false" }
    );
    fs::write(path, content)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eula_roundtrip_defaults_false() {
        let dir = std::env::temp_dir().join(format!("msm-eula-{}", uuid::Uuid::new_v4()));
        write_eula(&dir, false).unwrap();
        assert!(!read_eula_accepted(&dir));
        write_eula(&dir, true).unwrap();
        assert!(read_eula_accepted(&dir));
        let _ = fs::remove_dir_all(&dir);
    }
}
