use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{Duration, Instant};

use app_core::ServerLifecycleState;
use server_core::eula::write_eula;
use server_core::process::{ServerProcessManager, StartServerConfig};
use server_core::properties::{write_server_properties_safely, ServerPropertiesConfig};
use server_core::slp_ping::ping_minecraft_server;
use server_core::ServerCoreError;
use server_fabric::{download_fabric_server_jar, fetch_fabric_metadata};

fn find_portable_jdk_bin() -> PathBuf {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest_dir
        .join("..")
        .join("..")
        .join("tools")
        .join("jdk-21")
        .join("bin")
}

#[test]
#[ignore = "requires live internet access to meta.fabricmc.net"]
fn live_fabric_meta_and_jar_download() {
    let meta = fetch_fabric_metadata("1.21.11").expect("fetch live Fabric 1.21.11 metadata");
    println!(
        "Fabric Meta 1.21.11 -> loader={}, installer={}, url={}",
        meta.recommended_loader, meta.recommended_installer, meta.server_jar_url
    );
    assert_eq!(meta.minecraft_version, "1.21.11");
    assert!(!meta.recommended_loader.is_empty());
    assert!(!meta.recommended_installer.is_empty());

    let dir = std::env::temp_dir().join(format!("msm-fabric-dl-{}", uuid::Uuid::new_v4()));
    let (jar_path, size) = download_fabric_server_jar(
        &dir,
        &meta.minecraft_version,
        &meta.recommended_loader,
        &meta.recommended_installer,
    )
    .expect("download official Fabric server launcher JAR");
    println!("Downloaded {} ({} bytes)", jar_path.display(), size);
    assert!(jar_path.is_file());
    assert!(size > 1024);

    // Confirm EULA defaults to false and ServerProcessManager refuses start until accepted.
    write_eula(&dir, false).unwrap();
    let props = ServerPropertiesConfig::safe_default(25569, Some("Phase 2 Live Check"));
    write_server_properties_safely(&dir, &dir.join("backups"), &props).unwrap();
    let java_exe = find_portable_jdk_bin().join("java.exe");
    let pm = ServerProcessManager::new();
    let err = pm
        .start(StartServerConfig {
            instance_id: "live-dl".to_string(),
            java_path: java_exe,
            working_dir: dir.clone(),
            logs_dir: dir.join("logs"),
            server_jar: jar_path,
            port: 25569,
            ram_min_mb: 512,
            ram_max_mb: 1024,
            java_major: 21,
        })
        .unwrap_err();
    assert!(matches!(err, ServerCoreError::EulaNotAccepted));
    println!("Verified: start refused when eula=false.");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
#[ignore = "requires local JDK 21 (tools/jdk-21) to compile and run a real JVM test harness"]
fn live_jvm_lifecycle_console_slp_and_port_conflict() {
    let jdk_bin = find_portable_jdk_bin();
    let javac = jdk_bin.join("javac.exe");
    let jar_tool = jdk_bin.join("jar.exe");
    let java = jdk_bin.join("java.exe");
    assert!(javac.is_file() && java.is_file(), "portable JDK 21 missing");

    let dir = std::env::temp_dir().join(format!("msm-jvm-harness-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();

    // Pick a free ephemeral port
    let probe = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = probe.local_addr().unwrap().port();
    drop(probe);

    // Minimal real Java 21 server harness speaking Minecraft SLP + stdin console commands.
    let java_src = format!(
        r#"
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

public class MockMcServer {{
    static volatile boolean running = true;
    static void writeVarInt(OutputStream out, int value) throws IOException {{
        while ((value & ~0x7F) != 0) {{
            out.write((value & 0x7F) | 0x80);
            value >>>= 7;
        }}
        out.write(value);
    }}
    static int readVarInt(InputStream in) throws IOException {{
        int num = 0, result = 0;
        while (true) {{
            int b = in.read();
            if (b < 0) throw new EOFException();
            result |= (b & 0x7F) << (7 * num++);
            if ((b & 0x80) == 0) return result;
        }}
    }}
    public static void main(String[] args) throws Exception {{
        ServerSocket ss = new ServerSocket({port}, 8, InetAddress.getByName("127.0.0.1"));
        Thread acceptor = new Thread(() -> {{
            while (running) {{
                try (Socket s = ss.accept()) {{
                    InputStream in = s.getInputStream();
                    OutputStream out = s.getOutputStream();
                    int len = readVarInt(in);
                    byte[] ignored = in.readNBytes(len);
                    int sLen = readVarInt(in);
                    in.readNBytes(sLen);
                    String json = "{{\"version\":{{\"name\":\"1.21.11\",\"protocol\":774}},\"players\":{{\"max\":10,\"online\":0}},\"description\":{{\"text\":\"MSM Harness\"}}}}";
                    byte[] jb = json.getBytes(StandardCharsets.UTF_8);
                    ByteArrayOutputStream payload = new ByteArrayOutputStream();
                    writeVarInt(payload, 0);
                    writeVarInt(payload, jb.length);
                    payload.write(jb);
                    byte[] pb = payload.toByteArray();
                    writeVarInt(out, pb.length);
                    out.write(pb);
                    out.flush();
                }} catch (Exception e) {{
                    if (running) System.err.println("SLP err: " + e.getMessage());
                }}
            }}
        }});
        acceptor.setDaemon(true);
        acceptor.start();
        System.out.println("[12:00:00] [Server thread/INFO]: Done (0.120s)! For help, type \"help\"");
        System.out.flush();
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String line;
        while ((line = br.readLine()) != null) {{
            if (line.equals("list")) {{
                System.out.println("[12:00:01] [Server thread/INFO]: There are 0 of a max of 10 players online:");
                System.out.flush();
            }} else if (line.equals("stop")) {{
                System.out.println("[12:00:02] [Server thread/INFO]: Stopping server");
                System.out.flush();
                running = false;
                ss.close();
                break;
            }}
        }}
    }}
}}
"#
    );

    let src_path = dir.join("MockMcServer.java");
    fs::write(&src_path, java_src).unwrap();
    let status = Command::new(&javac)
        .current_dir(&dir)
        .arg("MockMcServer.java")
        .status()
        .unwrap();
    assert!(status.success(), "javac failed");
    let jar_status = Command::new(&jar_tool)
        .current_dir(&dir)
        .args(["cfe", "server.jar", "MockMcServer", "MockMcServer.class"])
        .status()
        .unwrap();
    assert!(jar_status.success(), "jar failed");

    // Test EULA=false refusal first
    write_eula(&dir, false).unwrap();
    let pm = ServerProcessManager::new();
    let cfg = StartServerConfig {
        instance_id: "harness".to_string(),
        java_path: java,
        working_dir: dir.clone(),
        logs_dir: dir.join("logs"),
        server_jar: dir.join("server.jar"),
        port,
        ram_min_mb: 128,
        ram_max_mb: 256,
        java_major: 21,
    };
    assert!(matches!(
        pm.start(cfg.clone()).unwrap_err(),
        ServerCoreError::EulaNotAccepted
    ));

    // Accept EULA in isolated test harness directory only
    write_eula(&dir, true).unwrap();

    // Test real port conflict detection
    let blocker = std::net::TcpListener::bind(("127.0.0.1", port)).unwrap();
    assert!(matches!(
        pm.start(cfg.clone()).unwrap_err(),
        ServerCoreError::PortInUse(_)
    ));
    drop(blocker);

    // Start and wait for real stdout readiness detection
    let started = pm.start(cfg.clone()).unwrap();
    assert_eq!(started.state, ServerLifecycleState::Starting);
    let wait_start = Instant::now();
    while pm.status("harness").state != ServerLifecycleState::Online {
        assert!(
            wait_start.elapsed() < Duration::from_secs(10),
            "timed out waiting for Online"
        );
        std::thread::sleep(Duration::from_millis(100));
    }
    println!("Verified: Starting -> Online from real JVM stdout.");

    // Send console command and verify output
    pm.send_command("harness", "list").unwrap();
    std::thread::sleep(Duration::from_millis(300));
    let lines = pm.console_since("harness", 0);
    assert!(lines
        .iter()
        .any(|l| l.text.contains("There are 0 of a max of 10 players online")));
    println!("Verified: stdin command 'list' -> stdout captured.");

    // Real Minecraft Server List Ping over TCP
    let ping = ping_minecraft_server("127.0.0.1", port, Duration::from_secs(3));
    println!("SLP Ping result: {ping:?}");
    assert!(ping.online);
    assert_eq!(ping.version_name.as_deref(), Some("1.21.11"));
    assert_eq!(ping.players_max, Some(10));

    // Graceful stop
    let stopped = pm
        .stop_graceful("harness", Duration::from_secs(10))
        .unwrap();
    assert_eq!(stopped.state, ServerLifecycleState::Offline);
    assert_eq!(stopped.last_exit_code, Some(0));
    println!("Verified: graceful stop -> Offline (exit code 0).");

    // Restart cycle
    let restarted = pm.start(cfg).unwrap();
    assert_eq!(restarted.state, ServerLifecycleState::Starting);
    let w2 = Instant::now();
    while pm.status("harness").state != ServerLifecycleState::Online {
        assert!(w2.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(100));
    }
    let stopped2 = pm
        .stop_graceful("harness", Duration::from_secs(10))
        .unwrap();
    assert_eq!(stopped2.state, ServerLifecycleState::Offline);
    println!("Verified: Restart -> Online -> Stop cycle clean.");

    // Verify rotating console log file was written
    assert!(dir.join("logs").join("manager-console.log").is_file());
    let _ = fs::remove_dir_all(&dir);
}
