# Project State — Minecraft Server Manager

**Updated:** 2026-12-28
**Status:** Full Suite v0.1.0 Complete (**PASS** — Release binary & Windows NSIS installer built)

## Completed Phases

### Phase 0 — Preflight & Environment (**PASS**)
- Hardware & dependency audit complete (`scripts/preflight.ps1`, `reports/preflight-report.{txt,json}`).
- Portable Eclipse Temurin JDK `21.0.13.1+2` LTS verified in `tools/jdk-21` (gitignored).
- Gate 0: `phase0GatePass = true`.

### Phase 1 — Repository & App Skeleton (**PASS**)
- Tauri 2 + React + TypeScript + Rust workspace + SQLite migrations (20 tables).
- Default `Performance` mode for NVIDIA GeForce GT 730 2 GB.

### Phase 2 — Fabric Server Engine (**PASS — Live World Online**)
- `crates/server-core` & `crates/server-fabric`: Fabric Meta API v2, official JAR download, explicit EULA acceptance, `server.properties` backups, Start/Stop/Restart/Force Stop, Live Console with redaction, Whitelist/Ops, SLP Ping.
- User accepted EULA and booted real **Survival Fabric (MC 1.21.11)** server (`eula=true`, `Done (2.038s)!`, port `25565`, `level.dat` and `session.lock` verified live).
- Fixed Java 21 dashboard badge serialization mismatch (`#[serde(rename = "meetsMinecraft1_21_11")]` with unit test).

### Phase 3 — Launcher Integration (ULI + Prism Launcher) (**PASS**)
- Added `crates/launcher-core` (`prism.rs`): detects installed **Prism Launcher 12.0.0** (`C:\Users\<USER>\Desktop\PrismLauncher\prismlauncher.exe`), parses real instances (`1.21.11` Fabric `0.20.1`, `26.1.2`, `26.3`), counts `.jar` mods read-only without reading `accounts.json`, checks compatibility against managed servers, and launches via official CLI (`--launch`, optional `--server`).

### Phase 4 — Horizon Solo Mode (**PASS**)
- Added `crates/launcher-core` (`horizon.rs`): detects Horizon Launcher versions (`v0.2.97`, `nightly-2026-11-15-280c0ed`), strictly restricted to **Solo Play / Singleplayer only** (`horizon-client.exe` only; never exposes `horizon-server.exe` and blocks Fabric server mod installs).

### Phase 5 — Worlds, Mods & Backups (**PASS**)
- `server-core::worlds`: real directory size, file count, `level.dat`, `session.lock`, and dimension detection.
- `server-core::mods`: JAR scanner reading `fabric.mod.json`, SHA-256 checksum, client-only warning, enable/disable toggle, live Modrinth API v2 Fabric server search & verified JAR download (HTTPS + `PK\x03\x04` + SHA-256 check).
- `server-core::backups`: pure-Rust ZIP backup (`world_only`, `full_instance`, `pre_restore`), skips `session.lock`, SHA-256 integrity verification, zip-slip protection, confirmed restore with automatic `pre_restore` safety backup.

### Phase 6 — Monitoring & Remote Devices (**PASS**)
- Real 2-sample CPU%, RAM, Java process list (`sysinfo`), local SLP player count, bounded SQLite metric history (240 rows), lightweight inline SVG sparklines.
- Tailscale private-network-only remote device registry (disabled by default; detects CLI absence honestly without opening firewall ports).

### Phase 7 — AI Assistant (Local-First) (**PASS**)
- Read-only local rule diagnostics over server EULA, `server.properties`, RAM, mods, and redacted `latest.log` excerpts.
- Pluggable local Ollama adapter (`127.0.0.1:11434` only; no plaintext API keys in SQLite).

### Phase 8 & 9 — Verification, Release Build & Installer (**PASS**)
- Frontend: `tsc --noEmit` PASS, `vite build` PASS (372ms).
- Rust: `cargo fmt --all` PASS, `cargo clippy --workspace --all-targets -- -D warnings` PASS (0 warnings).
- Unit Tests: **24/24 PASS** (`app-core` 5, `database` 4, `launcher-core` 4, `server-core` 10, `server-fabric` 1).
- Live checks: Modrinth API v2 returned real Fabric `1.21.11` mods (`lithium`, `villagersplus`, `the-graveyard-fabric`); live `Survival Fabric` server stayed untouched and running (PID 8584, RAM 1,158 MB).
- Release Executable: `target/release/minecraft-server-manager-desktop.exe`.
- Windows NSIS Installer: `target/release/bundle/nsis/Minecraft Server Manager_0.1.0_x64-setup.exe` (3.73 MiB).

## Completed Fixes & Mobile Expansion (2026-12-28)
- **Duplicate Name/Port Validation Fixed:**
  - Added `server_name_exists` and `server_port_in_use` in `crates/database/src/lib.rs`.
  - Checked duplicates in `create_fabric_server` **before** downloading `server.jar` or creating folders, returning clear Thai error messages and cleaning up folders if DB insertion fails.
  - Updated `CreateServerPage.tsx` to warn inline immediately and suggest the next free server name/port automatically.
- **Orphan Folders Cleaned:** Removed all 10 failed pre-DB folders (`10c28d`, `6f38b9`, `746f49`, `796b06`, `800b84`, `96fd49`, `a7c82b`, `ca7333`, `cb1c76`, `fb300e`). Preserved real server `survival-fabric-0bc5a1`.
- **Mobile Crossplay (Bedrock → PC Fabric 1.21.11):**
  - Added `get_mobile_crossplay_info` and `enable_mobile_crossplay` commands + `MobileCrossplayPage.tsx` in the desktop app.
  - Installed verified Fabric `1.21.11` mods into `survival-fabric-0bc5a1/mods/`: `fabric-api-0.141.7+1.21.11.jar`, `geyser-fabric-Geyser-Fabric-2.9.6-b1133.jar`, `Floodgate-Fabric-2.2.6-b60.jar` (all checked for `PK\x03\x04` and Modrinth SHA-256).
  - LAN IP detected: `<LAN_IP>`, Bedrock port: `19132` (TCP+UDP).
- **Mobile Server App (`apps/mobile-server`):**
  - Created mobile-first installable PWA UI (`Host`, `Console`, `Connect`, `Setup`).
  - Created zero-dependency Node.js + OpenJDK 21 Termux backend (`termux/termux-server-agent.mjs`, `termux/setup-termux.sh`) to run a real Fabric + Geyser/Floodgate server directly on an Android phone.
  - Created native Android Studio Kotlin project (`android/`) with `ServerForegroundService` + `WakeLock` + `WebView` and GitHub Actions workflow `.github/workflows/android-mobile-apk.yml`.

## Verification & Live Bedrock Crossplay Run (2026-12-28)
- **Desktop Frontend:** `tsc --noEmit` **PASS**, `vite build` **PASS** (368–418 ms).
- **Rust Workspace:** `cargo fmt --all` **PASS**, `cargo clippy --workspace --all-targets -- -D warnings` **PASS** (0 warnings), Unit Tests **24/24 PASS** (`app-core` 5, `database` 4, `launcher-core` 4, `server-core` 10, `server-fabric` 1).
- **Mobile PWA (`apps/mobile-server`):** `npm install` & `npm run build` (`tsc --noEmit && vite build`) **PASS** (505 ms, `dist/` built).
- **Windows Release & NSIS Installer:** Rebuilt [Minecraft Server Manager_0.1.0_x64-setup.exe](file:///<REPO_ROOT>/target/release/bundle/nsis/Minecraft%20Server%20Manager_0.1.0_x64-setup.exe) (3.75 MiB) and updated the installed executable (`15,212,544 bytes`).
- **Geyser + Floodgate Live Boot:**
  - Stopped previous `Survival Fabric` cleanly (all 3 dimensions saved), launched the updated desktop app (`PID 7516`), confirmed `Java 21 Ready` and `Mobile Crossplay Live`.
  - Started `Survival Fabric` with `fabric-api`, `geyser` (`2.9.6-b1133`), and `floodgate` (`2.2.6-b60`).
  - Verified generated `config/Geyser-Fabric/config.yml` uses `java.auth-type` (not `remote.auth-type`); backed up as `config.yml.bak` and changed `auth-type: online` → `auth-type: floodgate`, then restarted server.
  - Corrected hint text in `apps/desktop/src-tauri/src/features.rs` to reference `java.auth-type: floodgate`.

## Remaining User Actions / Not Installed Locally
- **Windows Firewall (Port 19132): DONE (2026-12-28):** Added and verified inbound allow rules `GeyserMC Bedrock UDP` and `GeyserMC Bedrock TCP` for local port `19132` (`Enabled: True`, `Profile: Any`). Note: Wi-Fi `Peper` is currently marked `Public`; if using public Wi-Fi elsewhere, restrict rules to `Private` or disable them.
- **External Access & Geyser-Standalone (2026-12-29):**
  - `survival-fabric-ce9f06` runs **Geyser-Standalone 2.13.0** (NetherNet) alongside `ViaFabric` + `ViaVersion` + patched `Floodgate-Fabric 2.2.6-b60` (`th_TH` properties fix) so Bedrock `1.26.71.1` connects to Java `1.21.11`.
  - **Tailscale `1.106.6`** signed in (`<TAILSCALE_IP>`, `Private` profile).
  - **playit.gg `2.1.1`** linked and verified with 2 free tunnels:
    - Java: `<YOUR_PLAYIT_JAVA_DOMAIN>` -> `127.0.0.1:25565`
    - Bedrock (With Geyser / NetherNet): `<YOUR_PLAYIT_BEDROCK_DOMAIN>:19132` -> `127.0.0.1:19132`
  - Geyser `config.yml` configured with `signaling.mode: hybrid` (serving LAN `<LAN_IP>`, Tailscale `<TAILSCALE_IP>`, and `nethernet.playit.gg` via `nxs-token.txt`).
  - Integrated into desktop app (`MobileCrossplayPage.tsx`, `features.rs`, `lib.rs`): auto-start/stop `Geyser-Standalone` with the server, live playit.gg + Tailscale + LAN address table with one-click copy, and hidden `CREATE_NO_WINDOW` CLI probing with fallback paths.
- **Bedrock Whitelist:** Since `white-list=true`, add each mobile player via `fwhitelist add <XboxGamertag>` in the Server Console.
- **Ollama:** Not currently installed on this PC (local rule diagnostics work offline).
- **Android APK Compilation:** Android SDK / Gradle / Android Studio are not installed on this PC; open `apps/mobile-server/android` in Android Studio or trigger `.github/workflows/android-mobile-apk.yml` on GitHub.
