# Phase 0 — Installation Checklist (Windows 11 x64)

เอกสารนี้สรุปรายการเครื่องมือสำหรับโปรเจกต์ **Minecraft Server Manager** บนเครื่องที่ตรวจสอบจริงใน Phase 0 เพื่อไม่ให้ติดตั้งซ้ำโดยไม่จำเป็น และใช้แหล่งดาวน์โหลดทางการเท่านั้น

> **กฎความปลอดภัย:** ห้ามปิด Windows Defender หรือ Windows Firewall และห้ามดาวน์โหลดโปรแกรมจากเว็บรวมไฟล์ที่ไม่ใช่แหล่งทางการ

---

## 1. สรุปเครื่องมือพัฒนาหลัก (Phase 1 — Tauri 2 + React + Rust)

| เครื่องมือ | สถานะ | เวอร์ชัน / ตำแหน่งที่พบ | แหล่งทางการ |
| :--- | :--- | :--- | :--- |
| Git for Windows | พร้อมแล้ว (ไม่ต้องติดตั้งซ้ำ) | `2.56.1.windows.1` (`C:\Program Files\Git\cmd\git.exe`) | https://git-scm.com/downloads/win |
| Node.js LTS & npm | พร้อมแล้ว (ไม่ต้องติดตั้งซ้ำ) | Node `v26.13.1`, npm `11.20.0`, pnpm `12.23.0` | https://nodejs.org/ |
| Rust & Cargo (MSVC) | พร้อมแล้ว (ไม่ต้องติดตั้งซ้ำ) | `rustc 1.100.1`, `cargo 1.100.1` (`stable-x86_64-pc-windows-msvc`) | https://rustup.rs/ |
| Microsoft C++ Build Tools | พร้อมแล้ว (ไม่ต้องติดตั้งซ้ำ) | VS Community 2022 `17.14.45` + MSVC `14.44.35207` (`cl.exe` x64) + Windows SDK `10.0.26100.0` | https://visualstudio.microsoft.com/visual-cpp-build-tools/ |
| Microsoft Edge WebView2 Runtime | พร้อมแล้ว (ไม่ต้องติดตั้งซ้ำ) | `155.0.4283.62` | https://developer.microsoft.com/microsoft-edge/webview2/ |
| Visual Studio Code | พร้อมแล้ว (ไม่ต้องติดตั้งซ้ำ) | `1.150.0` | https://code.visualstudio.com/ |
| Windows Terminal | พร้อมแล้ว | `1.24.11911.0` | https://aka.ms/terminal |
| GitHub CLI (`gh`) | พร้อมแล้ว | `2.108.0` | https://cli.github.com/ |
| `sqlite3` CLI | พร้อมแล้ว (ผ่าน Android Platform Tools) | `3.53.4` (32-bit) | https://sqlite.org/download.html |

> หมายเหตุ: จาก `winget list` พบเวอร์ชันอัปเดตย่อยของ Git, Node.js, VS Code และ VS 2022 แต่ไม่จำเป็นต้องอัปเกรดทันทีเพื่อให้ผ่าน Phase 0

---

## 2. Java สำหรับ Minecraft 1.21.11 Fabric Server (Phase 2 — **พร้อมใช้งานแบบ Portable**)

| รายการ | สถานะ | หมายเหตุ | แหล่งทางการ |
| :--- | :--- | :--- | :--- |
| Java 21 LTS (Portable) | **พร้อมแล้ว (`tools/jdk-21`)** | Eclipse Temurin `21.0.13.1+2-LTS` อยู่ที่ `tools\jdk-21\bin\java.exe` (gitignored) — ไม่พึ่งพา runtime ภายใน Prism/Official Launcher | https://adoptium.net/temurin/releases/?version=21 |
| Java 21 LTS (System PATH) | ตัวเลือกเสริม (ยังไม่ติดตั้ง) | สามารถติดตั้งแบบ `.msi` หรือ `winget` ภายหลังได้หากต้องการใช้ `java` ทั่วทั้งระบบ | เลือกอย่างใดอย่างหนึ่ง:<br>• Eclipse Temurin 21: https://adoptium.net/temurin/releases/?version=21<br>• Microsoft Build of OpenJDK 21: https://learn.microsoft.com/java/openjdk/download |

### ขั้นตอนติดตั้ง Java 21 LTS แบบทีละขั้น

#### วิธีที่ 1: ติดตั้งผ่าน `winget` (แนะนำ — ง่ายและมาจากแหล่งทางการ)
เปิด PowerShell แล้วรัน (เลือกตัวใดตัวหนึ่ง):
```powershell
# ตัวเลือก A: Eclipse Temurin JDK 21 LTS
winget install --id EclipseAdoptium.Temurin.21.JDK -e

# หรือ ตัวเลือก B: Microsoft Build of OpenJDK 21 LTS
winget install --id Microsoft.OpenJDK.21 -e
```

#### วิธีที่ 2: ติดตั้งด้วยไฟล์ MSI จากเว็บไซต์ทางการ
1. เปิด https://adoptium.net/temurin/releases/?version=21 (หรือ https://learn.microsoft.com/java/openjdk/download)
2. เลือก OS: `Windows`, Architecture: `x64`, Package Type: `JDK`, Format: `.msi`
3. เปิดไฟล์ `.msi` แล้วเลือกเปิดใช้งานทั้ง:
   - **Add to PATH**
   - **Set JAVA_HOME variable**
4. กด Install จนเสร็จ

#### การตรวจสอบหลังติดตั้ง
ปิด PowerShell เดิมแล้วเปิดใหม่ จากนั้นรัน:
```powershell
java -version
where.exe java
$env:JAVA_HOME
```
ผลที่ต้องได้: แสดงเวอร์ชันขึ้นต้นด้วย `21.` และพบ `java.exe` ใน `PATH`

จากนั้นรัน Preflight Script ซ้ำเพื่อยืนยัน Gate 0:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/preflight.ps1
```

---

## 3. Minecraft Launchers (Phase 3 และ Phase 4)

| Launcher | สถานะ | รายละเอียด | แหล่งทางการ |
| :--- | :--- | :--- | :--- |
| Prism Launcher (Adapter แรก) | **ตรวจพบแล้ว** | เวอร์ชัน `12.0.0` ที่ `C:\Users\<USER>\Desktop\PrismLauncher\prismlauncher.exe` (Data: `%APPDATA%\PrismLauncher`) | https://prismlauncher.org/ |
| Official Minecraft Launcher | **ตรวจพบแล้ว** | MSIX `2.6.2.0` (Data: `%APPDATA%\.minecraft`) | https://www.minecraft.net/download |
| Horizon Launcher (Solo Play) | ยังไม่ติดตั้ง (Phase 4) | หมายเหตุสำคัญ: เว็บไซต์ทางการระบุว่ารุ่นล่าสุดใช้ Assets จาก **Minecraft Java 26.4.1** ไม่ใช่ 1.21.11 ต้องตรวจสอบอีกทีก่อนเชื่อมใน Phase 4 | https://playhorizon.dev/ และ https://github.com/horizon-rust/horizon/releases |
| Modrinth App | ยังไม่ติดตั้ง (ทางเลือก) | เพิ่มภายหลังได้ใน Phase 4 | https://modrinth.com/app |
| ATLauncher | ยังไม่ติดตั้ง (ทางเลือก) | เพิ่มภายหลังได้ใน Phase 4 | https://atlauncher.com/ |
| MultiMC | ยังไม่ติดตั้ง (ทางเลือก) | เพิ่มภายหลังได้ใน Phase 4 | https://multimc.org/ |
| GDLauncher | ยังไม่ติดตั้ง (ทางเลือก) | เพิ่มภายหลังได้ใน Phase 4 | https://gdlauncher.com/ |

---

## 4. เครื่องมือเสริม (ติดตั้งเฉพาะ Phase ที่ต้องใช้)

| เครื่องมือ | สถานะ | ใช้ใน Phase | แหล่งทางการ |
| :--- | :--- | :--- | :--- |
| Tailscale (Private Network) | ยังไม่ติดตั้ง | Phase 6 (Remote Management) | https://tailscale.com/download/windows |
| DB Browser for SQLite | ยังไม่ติดตั้ง (ไม่บังคับ) | ดูข้อมูล SQLite ระหว่างพัฒนา | https://sqlitebrowser.org/ |
| Figma | ไม่บังคับ | ออกแบบ UI/Design System | https://www.figma.com/ |
| GitHub Desktop | ไม่บังคับ (มี `gh` CLI แล้ว) | จัดการ Git แบบ GUI | https://desktop.github.com/ |

---

## 5. เอกสารอ้างอิงทางการเพิ่มเติม
- Tauri 2 Windows Prerequisites: https://v2.tauri.app/start/prerequisites/
- Fabric Server Guide: https://fabricmc.net/use/server/
- Fabric Java 21 Guide (1.21.11): https://github.com/FabricMC/fabric-docs/blob/main/versions/1.21.11/players/installing-java/windows.md
- Prism Launcher CLI: https://prismlauncher.org/wiki/getting-started/command-line-interface/
