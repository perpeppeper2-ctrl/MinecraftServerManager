# Minecraft Server Manager

Desktop control center for Minecraft Java Edition servers and launchers on Windows 11 x64, built with **Tauri 2**, **React + TypeScript**, **Rust**, and **SQLite**.

## Implemented Features (v0.1.0 — Full Suite)

- **Dashboard & Settings:** Real OS CPU/RAM/Disk metrics, Java 21 LTS detection (including portable `tools/jdk-21`), SQLite schema summary, `Performance` mode default (GT 730 2 GB friendly), and Event History.
- **Fabric Server Engine:** Live Fabric Metadata API (`meta.fabricmc.net`), safe JAR download (`PK\x03\x04` check), explicit user-only EULA acceptance, safe `server.properties` editing with timestamped backups (`online-mode=true`, `white-list=true`), Start/Stop/Restart/Force Stop, Live Console with secret redaction, Whitelist & Ops management, and local SLP Ping.
- **Launcher Center (ULI):** Read-only detection of Prism Launcher `12.0.0` (instances, MC/loader versions, mod count — never reads `accounts.json`), official CLI launch (`--launch` / `--server`), and client-vs-server compatibility checks.
- **Horizon Solo Mode:** Strictly isolated under *Solo Play / Singleplayer* only (`horizon-client.exe` only — never exposes `horizon-server.exe` and blocks Fabric server mod installs).
- **Worlds, Mods & Backups:** Real world folder inspection (`level.dat`, `session.lock`, dimensions, size), Fabric mod JAR scanner (`fabric.mod.json`, SHA-256, enable/disable), live Modrinth API v2 Fabric server mod search & SHA-256 verified install, pure-Rust ZIP backup creation (`world_only` / `full_instance`), integrity verify, and confirmed restore with automatic `pre_restore` safety backup.
- **Monitoring:** 2-sample CPU%, RAM, Java process list, local SLP player count, bounded SQLite history (240 points), and lightweight inline SVG sparklines.
- **Remote Devices:** Tailscale private-network-only registry (disabled by default; never opens public ports or firewall rules).
- **AI Assistant:** Read-only local rule diagnostics (EULA, `online-mode`, whitelist, RAM, view distance, client-only mods, redacted log warnings/errors) plus optional local Ollama (`127.0.0.1:11434`) adapter.
- **Mobile Crossplay & One-Click Installers:** Built-in official downloaders with SHA-256 verification for **Eclipse Temurin Java 21 JRE**, **e4mcbiat** (low-ping Java QUIC tunnel), **Minekube Gate** (auto-generates a fresh random `velocitySecret` per machine), and **Geyser-Standalone**, plus whitelist ON/OFF toggle and Minekube domain locking.
- **Android Companion APK (`apps/mobile-companion`):** Open-source **MC Quick Join** app with one-tap `minecraft://?addExternalServer=...` Bedrock launching, TCP reachability check, and official Tailscale shortcut (no auth keys or personal IPs embedded).
- **Windows Installer & CI Releases:** Release NSIS installer built at `target/release/bundle/nsis/Minecraft Server Manager_0.1.0_x64-setup.exe`, plus GitHub Actions workflows for Windows `.exe` and Android `.apk` builds (`.github/workflows/release-builds.yml`).

## Quick Start on a Fresh Windows PC
1. Download and run `Minecraft Server Manager_0.1.0_x64-setup.exe` (or build from source below).
2. Open **Mobile Crossplay** and click the one-click installers for **Java 21 (Portable)**, **e4mcbiat**, and **Minekube Gate** (verified via HTTPS + SHA-256).
3. Create a Fabric server instance, accept Minecraft EULA explicitly, then install **Geyser-Standalone** and Bedrock crossplay mods if inviting mobile players.
4. Players only need a Minecraft launcher (e.g. **Prism Launcher**) for Java or **Minecraft Bedrock** / **MC Quick Join** APK for mobile.

## Security & License
- Licensed under the **MIT License** ([LICENSE](LICENSE)).
- Never commit `.env`, `*.pem`, `*.key`, `nxs-token.txt`, `velocitySecret`, or Tailscale auth keys.

## Repository Layout

```text
apps/desktop/          Tauri 2 + React + TypeScript desktop app
apps/mobile-companion/ Safe open-source Android Quick Join APK (no embedded keys)
apps/mobile-server/    Optional Android Termux Minecraft server host PWA + APK project
crates/app-core/       Shared domain types, path safety, secret redaction, Java & OS metrics
crates/database/       SQLite wrapper (rusqlite bundled) with versioned transactional migrations (20 tables)
crates/server-core/    Validation, EULA, properties, players, logs, SLP ping, worlds, mods, backups, process manager
crates/server-fabric/  Live Fabric Metadata API v2 client and official server JAR downloader
crates/launcher-core/  Universal Launcher Integration (Prism Launcher adapter + Horizon Solo-only adapter)
docs/                  Project state, ADRs, and installation checklist
reports/               Generated preflight reports
scripts/               PowerShell automation (preflight, dev-setup)
tools/                 Optional project-local portable runtimes (gitignored)
```

## Common Commands

```powershell
# Rust format, lint & unit tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test -p app-core -p database -p server-core -p server-fabric -p launcher-core

# Frontend typecheck & production build
npm --prefix apps/desktop run typecheck
npm --prefix apps/desktop run build

# Build Windows NSIS installer
cd apps/desktop
npx tauri build --bundles nsis
```
