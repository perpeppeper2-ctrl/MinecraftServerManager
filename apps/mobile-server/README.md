# MC Mobile Server Host (`apps/mobile-server`)

แอปสำหรับ **เปลี่ยนมือถือ Android ให้เป็นเซิร์ฟเวอร์ Minecraft (Fabric + Bedrock Crossplay)** พร้อมหน้าควบคุมแบบ Mobile-First

## โครงสร้างโปรเจกต์
- `src/` + `public/`: แอปเว็บติดตั้งได้ (PWA) 4 แท็บหลัก: `Host`, `Console`, `Connect`, `Setup`
- `termux/termux-server-agent.mjs`: Backend แบบ Zero-dependency (Node.js) สำหรับรันใน Termux ร่วมกับ `openjdk-21`
  - ดาวน์โหลด `server.jar` จาก Fabric Meta API v2 (ตรวจหัวไฟล์ JAR `PK\x03\x04`)
  - ติดตั้ง `fabric-api`, `geyser`, และ `floodgate` จาก Modrinth API v2 (ตรวจ SHA-256)
  - บังคับให้ผู้ใช้กดยอมรับ Minecraft EULA เอง (`eula=false` เป็นค่าเริ่มต้น)
  - จัดการ Start/Stop/Live Console/Whitelist (`whitelist add` และ `fwhitelist add`)
- `termux/setup-termux.sh`: สคริปต์ติดตั้งและเปิดระบบบน Android Termux
- `android/`: โปรเจกต์ Android Studio (Kotlin + Foreground Service + WakeLock + WebView) สำหรับสร้างไฟล์ `.apk`

## วิธีใช้งานบนมือถือ Android (ผ่าน Termux)
1. ติดตั้ง **Termux** (แนะนำจาก F-Droid)
2. คัดลอกโฟลเดอร์ `apps/mobile-server` ไปไว้ในมือถือ
3. รันคำสั่ง:
   ```bash
   bash termux/setup-termux.sh
   ```
4. เปิดเบราว์เซอร์ไปที่ `http://127.0.0.1:8787` แล้วกด **Add to Home screen** เพื่อใช้งานเหมือนแอป

## วิธีสร้างไฟล์ `.apk`
- เครื่อง PC ปัจจุบันยังไม่ได้ติดตั้ง Android SDK / Gradle / Android Studio จึงยังไม่ได้คอมไพล์ไฟล์ `.apk` บนเครื่องนี้
- เปิดโฟลเดอร์ `apps/mobile-server/android` ด้วย **Android Studio** แล้วกด **Build > Build Bundle(s) / APK(s) > Build APK(s)** หรือใช้ GitHub Actions workflow `.github/workflows/android-mobile-apk.yml`

## ข้อควรระวัง
- Android จำกัด RAM และความร้อน ควรตั้ง RAM สูงสุดที่ `1024–2048 MB`, เสียบสายชาร์จ และปิด Battery Optimization ของ Termux
- ถ้าเล่นข้ามอินเทอร์เน็ตนอกวง Wi-Fi เดียวกัน แนะนำใช้ **Tailscale** แทนการเปิดพอร์ตสาธารณะ
