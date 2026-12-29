# MC Quick Join (Android Companion APK)

Safe, open-source Android companion app for joining Minecraft Bedrock servers managed by **Minecraft Server Manager**.

## Security Design
- **No embedded Tailscale auth keys or personal IPs:** Public APKs must never ship a reusable Tailscale auth key, because anyone can decompile the APK and join your private tailnet.
- **Public players (no extra app needed):** Enter your server's Minekube Connect domain (e.g. `your-name.play.minekube.net`) and port `19132`, then tap **Add & Join in Minecraft Bedrock** (`minecraft://?addExternalServer=...`).
- **Private low-ping players (Tailscale):** Tap **Open / Install Official Tailscale**, sign in with your own account, accept a **Node Sharing** invite from the host, and enter the shared Tailscale IP.

## Build APK
Open `apps/mobile-companion` in Android Studio, or run the GitHub Actions workflow `.github/workflows/release-builds.yml`.
