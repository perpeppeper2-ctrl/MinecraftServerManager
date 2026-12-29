# ADR-001: Phase 1 Technology Stack & Database Access

**Date:** 2026-12-28
**Status:** Accepted

## Context
Minecraft Server Manager targets Windows 11 x64 with free/low-cost tooling, strong safety boundaries, offline-capable local builds, and modest GPU headroom (NVIDIA GeForce GT 730 2 GB).

## Decisions
1. **Desktop Shell:** Tauri 2 (`2.13.1`) with React `19.3.1`, TypeScript, and Vite `8.4.6`.
   - Minimizes RAM/VRAM overhead compared to bundled Chromium apps.
   - Provides capability-scoped IPC between the UI and Rust core.
2. **Rust Workspace Layout:** Separate `crates/app-core` and `crates/database` crates from `apps/desktop/src-tauri` so domain logic and SQLite migrations remain testable without spinning up a WebView.
3. **Database Layer:** `rusqlite` (`0.44.0`) with `bundled` SQLite and explicit versioned transactional migrations (`migrations/001_initial_schema.sql`).
   - Avoids external DLL dependencies on end-user Windows PCs.
   - Keeps builds deterministic without requiring a live database at compile time.
   - Enforces `PRAGMA foreign_keys = ON`, `WAL` journal mode, and automatic pre-migration file backup for existing databases.
4. **Java 21 Strategy:** Support both system `PATH` / `JAVA_HOME` Java 21 LTS and a user-approved portable Eclipse Temurin 21 LTS under `tools/jdk-21` (gitignored). Never rely on internal runtimes owned by Prism or Official Minecraft Launcher for server execution.
5. **Hardware Metrics:** Read real CPU/RAM/Disk figures via `sysinfo` (`0.40.5`). Display `Unavailable` whenever a metric cannot be measured (never fabricate values).
6. **Honest UI Policy:** Phase 1 pages representing later phases (Fabric Server, Launchers, Horizon Solo, Backups, Remote, AI) clearly display their phase status and contain no mock actions pretending to execute.

## Consequences
- Slightly larger initial Rust compile when bundling SQLite C sources, offset by zero runtime DLL issues on clean Windows 11 machines.
- Future server/launcher crates (`server-core`, `server-fabric`, `launcher-core`, `launcher-adapters`, `horizon-solo`) slot cleanly into the Cargo workspace.
