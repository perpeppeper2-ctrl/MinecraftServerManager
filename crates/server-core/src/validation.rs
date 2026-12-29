use crate::ServerCoreError;

pub const OS_RAM_RESERVE_MB: u64 = 2048;

pub fn validate_instance_name(name: &str) -> Result<String, ServerCoreError> {
    let trimmed = name.trim();
    if trimmed.len() < 2 || trimmed.len() > 48 {
        return Err(ServerCoreError::Validation(
            "Server name must be between 2 and 48 characters".to_string(),
        ));
    }
    let forbidden = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
    if trimmed
        .chars()
        .any(|c| c.is_control() || forbidden.contains(&c))
    {
        return Err(ServerCoreError::Validation(
            "Server name contains characters not allowed on Windows".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn slugify_instance_name(name: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in name.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "mc-server".to_string()
    } else {
        trimmed.chars().take(32).collect()
    }
}

pub fn validate_minecraft_username(username: &str) -> Result<String, ServerCoreError> {
    let trimmed = username.trim();
    if trimmed.len() < 3 || trimmed.len() > 16 {
        return Err(ServerCoreError::Validation(
            "Minecraft username must be between 3 and 16 characters".to_string(),
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(ServerCoreError::Validation(
            "Minecraft username may only contain letters, numbers, and underscores".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_port(port: u16) -> Result<u16, ServerCoreError> {
    if port == 0 {
        return Err(ServerCoreError::Validation(
            "Port must be between 1 and 65535".to_string(),
        ));
    }
    Ok(port)
}

/// Validates RAM heap values against the real machine RAM.
/// Returns an optional warning string when allocation is tight for a 16 GB PC.
pub fn validate_ram_budget(
    ram_min_mb: u64,
    ram_max_mb: u64,
    available_ram_mb: u64,
    total_ram_mb: u64,
) -> Result<Option<String>, ServerCoreError> {
    if ram_min_mb < 512 {
        return Err(ServerCoreError::Validation(
            "Minimum RAM must be at least 512 MB".to_string(),
        ));
    }
    if ram_max_mb < ram_min_mb {
        return Err(ServerCoreError::Validation(
            "Maximum RAM must be greater than or equal to minimum RAM".to_string(),
        ));
    }
    if total_ram_mb > 0 && ram_max_mb + OS_RAM_RESERVE_MB > total_ram_mb {
        return Err(ServerCoreError::Validation(format!(
            "Maximum RAM ({ram_max_mb} MB) leaves less than {OS_RAM_RESERVE_MB} MB for Windows (total {total_ram_mb} MB)"
        )));
    }
    let warning = if available_ram_mb > 0 && ram_max_mb + 1024 > available_ram_mb {
        Some(format!(
            "Available RAM is currently {available_ram_mb} MB; starting with -Xmx{ram_max_mb}M may cause paging or slow performance"
        ))
    } else {
        None
    };
    Ok(warning)
}

pub fn validate_console_command(command: &str) -> Result<String, ServerCoreError> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err(ServerCoreError::Validation(
            "Command must not be empty".to_string(),
        ));
    }
    if trimmed.len() > 256 {
        return Err(ServerCoreError::Validation(
            "Command exceeds maximum length (256 characters)".to_string(),
        ));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(ServerCoreError::Validation(
            "Command must not contain control characters or newlines".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_names_and_usernames() {
        assert!(validate_instance_name("Survival 1.21").is_ok());
        assert!(validate_instance_name("bad/name").is_err());
        assert!(validate_instance_name("a").is_err());
        assert_eq!(slugify_instance_name("Survival 1.21!"), "survival-1-21");
        assert!(validate_minecraft_username("Notch_01").is_ok());
        assert!(validate_minecraft_username("ab").is_err());
        assert!(validate_minecraft_username("bad name").is_err());
    }

    #[test]
    fn validates_ram_and_commands() {
        assert!(validate_ram_budget(1024, 4096, 8000, 16384)
            .unwrap()
            .is_none());
        assert!(validate_ram_budget(1024, 4096, 3500, 16384)
            .unwrap()
            .is_some());
        assert!(validate_ram_budget(1024, 15000, 8000, 16384).is_err());
        assert!(validate_ram_budget(4096, 2048, 8000, 16384).is_err());
        assert!(validate_console_command("list").is_ok());
        assert!(validate_console_command("say hi\nop evil").is_err());
    }
}
