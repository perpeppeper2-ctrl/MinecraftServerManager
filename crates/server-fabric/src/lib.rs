use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use thiserror::Error;

const FABRIC_META_BASE: &str = "https://meta.fabricmc.net/v2";

#[derive(Debug, Error)]
pub enum FabricError {
    #[error("network error: {0}")]
    Http(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("no compatible Fabric version found for Minecraft {0}")]
    VersionNotFound(String),
    #[error("downloaded server JAR failed verification: {0}")]
    InvalidArtifact(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FabricGameVersion {
    pub version: String,
    pub stable: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct LoaderEntry {
    loader: LoaderInfo,
}

#[derive(Debug, Clone, Deserialize)]
struct LoaderInfo {
    version: String,
    stable: bool,
}

#[derive(Debug, Clone, Deserialize)]
struct InstallerEntry {
    version: String,
    stable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FabricMetadataSummary {
    pub minecraft_version: String,
    pub recommended_loader: String,
    pub available_loaders: Vec<String>,
    pub recommended_installer: String,
    pub available_installers: Vec<String>,
    pub server_jar_url: String,
    pub source_api: String,
}

fn build_agent(timeout_secs: u64) -> ureq::Agent {
    let tls = ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::NativeTls)
        .root_certs(ureq::tls::RootCerts::PlatformVerifier)
        .build();
    ureq::Agent::config_builder()
        .tls_config(tls)
        .timeout_global(Some(Duration::from_secs(timeout_secs)))
        .user_agent("MinecraftServerManager/0.1.0")
        .build()
        .new_agent()
}

pub fn build_server_jar_url(
    minecraft_version: &str,
    loader_version: &str,
    installer_version: &str,
) -> String {
    format!(
        "{FABRIC_META_BASE}/versions/loader/{minecraft_version}/{loader_version}/{installer_version}/server/jar"
    )
}

/// Fetches live compatible Fabric Loader and Installer versions from `meta.fabricmc.net`.
/// Never hardcodes loader/installer numbers.
pub fn fetch_fabric_metadata(
    minecraft_version: &str,
) -> Result<FabricMetadataSummary, FabricError> {
    let mc = minecraft_version.trim();
    if mc.is_empty() || mc.contains('/') || mc.contains("..") {
        return Err(FabricError::VersionNotFound(minecraft_version.to_string()));
    }

    let agent = build_agent(30);

    let games: Vec<FabricGameVersion> = agent
        .get(&format!("{FABRIC_META_BASE}/versions/game"))
        .call()
        .map_err(|e| FabricError::Http(e.to_string()))?
        .body_mut()
        .read_json()
        .map_err(|e| FabricError::Http(e.to_string()))?;

    if !games.iter().any(|g| g.version == mc) {
        return Err(FabricError::VersionNotFound(mc.to_string()));
    }

    let loaders: Vec<LoaderEntry> = agent
        .get(&format!("{FABRIC_META_BASE}/versions/loader/{mc}"))
        .call()
        .map_err(|e| FabricError::Http(e.to_string()))?
        .body_mut()
        .read_json()
        .map_err(|e| FabricError::Http(e.to_string()))?;

    if loaders.is_empty() {
        return Err(FabricError::VersionNotFound(mc.to_string()));
    }

    let installers: Vec<InstallerEntry> = agent
        .get(&format!("{FABRIC_META_BASE}/versions/installer"))
        .call()
        .map_err(|e| FabricError::Http(e.to_string()))?
        .body_mut()
        .read_json()
        .map_err(|e| FabricError::Http(e.to_string()))?;

    if installers.is_empty() {
        return Err(FabricError::VersionNotFound("installer".to_string()));
    }

    let recommended_loader = loaders
        .iter()
        .find(|l| l.loader.stable)
        .unwrap_or(&loaders[0])
        .loader
        .version
        .clone();
    let recommended_installer = installers
        .iter()
        .find(|i| i.stable)
        .unwrap_or(&installers[0])
        .version
        .clone();

    let available_loaders: Vec<String> = loaders
        .iter()
        .take(10)
        .map(|l| l.loader.version.clone())
        .collect();
    let available_installers: Vec<String> = installers
        .iter()
        .take(6)
        .map(|i| i.version.clone())
        .collect();

    let server_jar_url = build_server_jar_url(mc, &recommended_loader, &recommended_installer);

    Ok(FabricMetadataSummary {
        minecraft_version: mc.to_string(),
        recommended_loader,
        available_loaders,
        recommended_installer,
        available_installers,
        server_jar_url,
        source_api: FABRIC_META_BASE.to_string(),
    })
}

/// Downloads the official Fabric server launcher JAR into `working_dir/server.jar`.
/// Verifies it is non-empty and starts with the ZIP/JAR magic bytes (`PK\x03\x04`).
pub fn download_fabric_server_jar(
    working_dir: &Path,
    minecraft_version: &str,
    loader_version: &str,
    installer_version: &str,
) -> Result<(PathBuf, u64), FabricError> {
    fs::create_dir_all(working_dir)?;
    let url = build_server_jar_url(minecraft_version, loader_version, installer_version);

    let agent = build_agent(120);

    let mut response = agent
        .get(&url)
        .call()
        .map_err(|e| FabricError::Http(e.to_string()))?;

    let bytes = response
        .body_mut()
        .with_config()
        .limit(64 * 1024 * 1024)
        .read_to_vec()
        .map_err(|e| FabricError::Http(e.to_string()))?;

    if bytes.len() < 1024 || &bytes[0..4] != b"PK\x03\x04" {
        return Err(FabricError::InvalidArtifact(
            "downloaded file is not a valid JAR archive".to_string(),
        ));
    }

    let tmp_path = working_dir.join("server.jar.download");
    let final_path = working_dir.join("server.jar");
    {
        let mut f = File::create(&tmp_path)?;
        f.write_all(&bytes)?;
        f.flush()?;
    }
    fs::rename(&tmp_path, &final_path)?;

    Ok((final_path, bytes.len() as u64))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_official_server_jar_url() {
        let url = build_server_jar_url("1.21.11", "0.20.1", "2.0.1");
        assert_eq!(
            url,
            "https://meta.fabricmc.net/v2/versions/loader/1.21.11/0.20.1/2.0.1/server/jar"
        );
    }
}
