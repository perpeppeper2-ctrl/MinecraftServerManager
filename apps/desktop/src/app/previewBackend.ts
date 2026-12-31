// Browser-only demo backend.
//
// The real app talks to Rust through Tauri IPC. When the built frontend is opened in a plain
// browser (for design review, automated QA, or a quick look without installing), there is no
// Tauri runtime — so this module installs a small in-memory stand-in for the handful of commands
// the UI reads. It never runs inside Tauri: `installPreviewBackend` returns immediately when the
// real `__TAURI_INTERNALS__` is present, so world data, SQLite and server processes are untouched.

const DAY = 86_400_000;
const iso = (offsetMs = 0) => new Date(Date.now() - offsetMs).toISOString();

function seed() {
  const mk = (
    id: string,
    name: string,
    port: number,
    state: 'online' | 'offline',
    description: string,
    ram: [number, number],
  ) => ({
    external: false,
    portOwnerPid: null,
    record: {
      id,
      serverId: id,
      name,
      engine: 'fabric',
      minecraftVersion: '1.21.11',
      loaderVersion: '0.18.4',
      description,
      worldDir: `C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\${id}\\world`,
      javaPath: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\runtime\\java21\\bin\\java.exe',
      workingDir: `C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\${id}`,
      modsDir: `C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\${id}\\mods`,
      configDir: `C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\${id}\\config`,
      logsDir: `C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\${id}\\logs`,
      backupDir: `C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\${id}\\backups`,
      port,
      ramMinMb: ram[0],
      ramMaxMb: ram[1],
      status: state,
      eulaAccepted: true,
      createdAt: iso(32 * DAY),
      updatedAt: iso(3600_000),
    },
    runtime: {
      instanceId: id,
      state,
      pid: state === 'online' ? 4820 + (port % 10) : null,
      startedAtUtc: state === 'online' ? iso(5 * 3600_000) : null,
      lastExitCode: null,
      lastError: null,
      readinessDetected: state === 'online',
      logLineCount: state === 'online' ? 1842 : 396,
    },
    eulaFileAccepted: true,
    jarExists: true,
    portAvailable: true,
    backendPort: port,
    reservedPorts: [],
  });

  const servers = [
    mk('ember-grove', 'Embergrove', 25565, 'online', 'โลกหลักของบ้าน — เล่นกันทุกเย็นหลังเลิกงาน', [2048, 4096]),
    mk('ember-creative', 'Embergrove Creative', 25568, 'offline', 'โลกสร้างสรรค์สำหรับทดลองของใหม่', [1024, 2048]),
  ];

  const system = {
    cpuUsagePercent: 14,
    cpuCores: 12,
    totalRamMb: 32768,
    usedRamMb: 14848,
    availableRamMb: 17920,
    disks: [{ name: 'Windows-SSD', mountPoint: 'C:', totalGb: 953.6, freeGb: 214.3 }],
    measuredAtUtc: iso(),
  };

  const state = {
    performanceMode: 'balanced' as 'performance' | 'balanced' | 'visual',
    servers,
    system,
    events: [
      { id: 6, severity: 'success', category: 'server', instanceId: 'ember-grove', message: 'Embergrove พร้อมรับผู้เล่นแล้ว (25565)', createdAt: iso(18 * 60_000) },
      { id: 5, severity: 'info', category: 'mods', instanceId: 'ember-grove', message: 'ตรวจสอบม็อด 5 ตัวกับ Fabric 1.21.11 เรียบร้อย', createdAt: iso(42 * 60_000) },
      { id: 4, severity: 'info', category: 'backup', instanceId: 'ember-grove', message: 'สำรองข้อมูลโลกอัตโนมัติสำเร็จ (186 MB)', createdAt: iso(3 * 3600_000) },
      { id: 3, severity: 'info', category: 'player', instanceId: 'ember-grove', message: 'Nok เข้าร่วมเซิร์ฟเวอร์', createdAt: iso(4 * 3600_000) },
      { id: 2, severity: 'warn', category: 'server', instanceId: 'ember-creative', message: 'Embergrove Creative หยุดทำงานตามคำสั่ง', createdAt: iso(21 * 3600_000) },
      { id: 1, severity: 'info', category: 'system', instanceId: null, message: 'อัปเดตเป็น Embergrove v0.1.9', createdAt: iso(2 * DAY) },
    ],
    whitelist: [
      { uuid: '6f1d2a0e-1111-4a11-9b01-000000000001', name: 'Nok' },
      { uuid: '6f1d2a0e-2222-4a11-9b01-000000000002', name: 'Ploy' },
      { uuid: '6f1d2a0e-3333-4a11-9b01-000000000003', name: 'Tarn' },
      { uuid: '6f1d2a0e-4444-4a11-9b01-000000000004', name: 'Mild' },
    ],
    backups: [
      { id: 'bk-01', instanceId: 'ember-grove', instanceName: 'Embergrove', backupType: 'world_only', archivePath: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\ember-grove\\backups\\world-2026-12-31-0200.zip', sizeBytes: 195_036_160, sha256: '9f2c41d0a7be6628b1f4f0b6b84f4d7c6e2a91f0d3c5b8a1e6f7c2d4b9a8e1f3', verified: true, note: 'ก่อนอัปเดตม็อด', createdAt: iso(3 * 3600_000) },
      { id: 'bk-02', instanceId: 'ember-grove', instanceName: 'Embergrove', backupType: 'full_instance', archivePath: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\ember-grove\\backups\\full-2026-12-30-0200.zip', sizeBytes: 312_475_648, sha256: '4a7e0c9d2f1b8a6c5d3e7f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c', verified: true, note: null, createdAt: iso(DAY + 3 * 3600_000) },
      { id: 'bk-03', instanceId: 'ember-grove', instanceName: 'Embergrove', backupType: 'world_only', archivePath: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\instances\\ember-grove\\backups\\world-2026-12-29-0200.zip', sizeBytes: 188_743_680, sha256: null, verified: false, note: 'สำรองก่อนสร้างโลกใหม่', createdAt: iso(2 * DAY + 3 * 3600_000) },
    ],
    performanceModeHistory: [] as string[],
  };

  return state;
}

type Demo = ReturnType<typeof seed>;

function properties() {
  return {
    motd: 'Embergrove · โลกของบ้านเรา',
    serverPort: 25565,
    maxPlayers: 12,
    onlineMode: true,
    whiteList: true,
    enforceWhitelist: true,
    viewDistance: 10,
    simulationDistance: 8,
    difficulty: 'normal',
    gamemode: 'survival',
    pvp: true,
    spawnProtection: 16,
  };
}

function detailsFor(d: Demo, instanceId: string) {
  const instance = d.servers.find((s) => s.record.id === instanceId) ?? d.servers[0];
  return {
    instance,
    properties: { ...properties(), serverPort: instance.record.port },
    whitelist: d.whitelist,
    ops: [{ uuid: d.whitelist[0].uuid, name: 'Nok', level: 4, bypassesPlayerLimit: false }],
  };
}

function worldsFor(d: Demo, instanceId: string) {
  const s = d.servers.find((x) => x.record.id === instanceId) ?? d.servers[0];
  const base = s.record.workingDir;
  const name = s.record.name;
  return [
    { active: true, instanceId: s.record.id, instanceName: name, worldName: 'world', worldDir: `${base}\\world`, exists: true, hasLevelDat: true, hasSessionLock: s.runtime.state === 'online', sizeBytes: 148_692_992, fileCount: 1284, dimensions: ['overworld'] },
    { active: false, instanceId: s.record.id, instanceName: name, worldName: 'world_nether', worldDir: `${base}\\world_nether`, exists: true, hasLevelDat: true, hasSessionLock: false, sizeBytes: 21_233_664, fileCount: 192, dimensions: ['the_nether'] },
    { active: false, instanceId: s.record.id, instanceName: name, worldName: 'world_the_end', worldDir: `${base}\\world_the_end`, exists: true, hasLevelDat: true, hasSessionLock: false, sizeBytes: 9_437_184, fileCount: 88, dimensions: ['the_end'] },
  ];
}

function consoleLines(instanceId: string) {
  const now = Date.now();
  const lines = [
    ['INFO', 'Starting minecraft server version 1.21.11'],
    ['INFO', 'Loading properties from server.properties'],
    ['INFO', 'Using 4 threads for Netty boss group'],
    ['INFO', 'Loading Fabric API 0.141.3+1.21.11'],
    ['INFO', 'Preparing level "world" — region files 1,284'],
    ['INFO', 'Preparing spawn area: 42%'],
    ['INFO', 'Preparing spawn area: 100%'],
    ['INFO', 'Done (4.812s)! For help, type "help"'],
    ['INFO', 'Nok joined the game'],
    ['INFO', 'Ploy joined the game'],
    ['INFO', 'Tarn joined the game'],
    ['INFO', 'Saved the game (0.21s)'],
  ];
  return lines.map(([level, text], i) => ({
    id: i + 1,
    stream: 'stdout' as const,
    level: (level === 'INFO' ? 'info' : 'warn') as 'info' | 'warn',
    text: `[${text}]`,
    timestampUtc: new Date(now - (lines.length - i) * 9000).toISOString(),
    _instance: instanceId,
  }));
}

function history() {
  const out = [];
  for (let i = 23; i >= 0; i--) {
    out.push({
      id: 24 - i,
      instanceId: 'ember-grove',
      cpuPercent: Math.round(10 + 9 * Math.sin(i / 2.4) + (i % 5) * 1.6),
      ramUsedMb: Math.round(12_600 + 620 * Math.sin(i / 3.1) + (i % 4) * 140),
      diskFreeGb: 214.3 - i * 0.002,
      playerCount: i < 6 ? 3 : i < 14 ? 2 : 1,
      recordedAt: new Date(Date.now() - i * 120_000).toISOString(),
    });
  }
  return out;
}

export function installPreviewBackend(): void {
  if (typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) return;

  const d = seed();
  let whitelist = [...d.whitelist];
  let backupSeq = 10;

  const handlers: Record<string, (args: Record<string, any>) => unknown> = {
    get_app_status: () => ({
      appVersion: '0.1.9',
      phase: 'Embergrove demo',
      performanceMode: d.performanceMode,
      database: { path: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\embergrove.sqlite', schemaVersion: 12, tableCount: 9, serverCount: d.servers.length, backupCount: d.backups.length, launcherCount: 1, migrations: [] },
      java: { found: true, source: 'PrismLauncher · java-runtime-delta', path: 'C:\\Users\\demo\\AppData\\Roaming\\PrismLauncher\\java\\java-runtime-delta\\bin\\java.exe', versionLine: 'openjdk 21.0.9 2026-10-20 LTS', majorVersion: 21, meetsMinecraft1_21_11: true },
      system: d.system,
      onlineServerCount: d.servers.filter((s) => s.runtime.state === 'online').length,
    }),
    get_recent_events: () => d.events,
    list_server_instances: () => d.servers,
    set_performance_mode: (a) => {
      d.performanceMode = a.mode;
      return d.performanceMode;
    },
    get_server_details: (a) => detailsFor(d, a.instanceId),
    update_server_settings: (a) => {
      const s = d.servers.find((x) => x.record.id === a.request?.instanceId) ?? d.servers[0];
      if (a.request?.ramMinMb) s.record.ramMinMb = a.request.ramMinMb;
      if (a.request?.ramMaxMb) s.record.ramMaxMb = a.request.ramMaxMb;
      d.system.measuredAtUtc = iso();
      return s;
    },
    accept_server_eula: () => true,
    start_server: (a) => {
      const s = d.servers.find((x) => x.record.id === a.instanceId);
      if (s) {
        s.runtime.state = 'online';
        s.runtime.pid = 5100 + (s.record.port % 97);
        s.runtime.startedAtUtc = iso();
        s.runtime.readinessDetected = true;
        s.record.status = 'online';
      }
      return null;
    },
    stop_server: (a) => {
      const s = d.servers.find((x) => x.record.id === a.instanceId);
      if (s) {
        s.runtime.state = 'offline';
        s.runtime.pid = null;
        s.runtime.startedAtUtc = null;
        s.runtime.readinessDetected = false;
        s.record.status = 'offline';
      }
      return null;
    },
    restart_server: (a) => handlers.start_server(a),
    force_stop_server: (a) => handlers.stop_server(a),
    delete_server_instance_record: () => null,
    ping_local_server: () => ({ online: true, latencyMs: 6, versionName: 'Fabric 1.21.11', protocol: 774, playersOnline: 3, playersMax: 12, motd: 'Embergrove · โลกของบ้านเรา', error: null }),
    create_fabric_server: (a) => ({ instance: d.servers[0], jarSizeBytes: 48_234_496, ramWarning: null, _name: a?.name }),
    fetch_fabric_metadata: () => ({ minecraftVersion: '1.21.11', recommendedLoader: '0.18.4', availableLoaders: ['0.18.4', '0.18.3', '0.18.2'], recommendedInstaller: '1.1.1', availableInstallers: ['1.1.1', '1.1.0'], serverJarUrl: 'https://meta.fabricmc.net/v2/versions/loader/1.21.11/0.18.4/1.1.1/server/jar', sourceApi: 'meta.fabricmc.net' }),
    list_server_worlds: (a) => worldsFor(d, a.instanceId),
    pick_world_source: () => null,
    add_server_world: () => null,
    select_server_world: () => null,
    open_folder_in_explorer: () => null,
    get_server_console: (a) => {
      const s = d.servers.find((x) => x.record.id === a.instanceId) ?? d.servers[0];
      const lines = consoleLines(a.instanceId ?? s.record.id);
      return [s.runtime, lines.filter((l) => l.id > (a.afterId ?? 0))];
    },
    external_log_tail: (a) => consoleLines(a.instanceId ?? 'ember-grove'),
    send_server_command: () => null,
    get_server_details_for_players: (a) => detailsFor(d, a.instanceId),
    manage_whitelist_player: (a) => {
      const name = String(a.username ?? '').trim();
      if (a.action === 'add' || a.action === 'remove') {
        const exists = whitelist.some((w) => w.name.toLowerCase() === name.toLowerCase());
        if (a.action === 'add' && !exists) whitelist = [...whitelist, { uuid: `demo-${Date.now()}`, name }];
        if (a.action === 'remove') whitelist = whitelist.filter((w) => w.name.toLowerCase() !== name.toLowerCase());
      }
      return name;
    },
    list_server_backups: (a) => d.backups.filter((b) => !a.instanceId || b.instanceId === a.instanceId),
    create_server_backup: (a) => {
      const s = d.servers.find((x) => x.record.id === a.instanceId) ?? d.servers[0];
      const rec = {
        id: `bk-${++backupSeq}`,
        instanceId: s.record.id,
        instanceName: s.record.name,
        backupType: a.backupType ?? 'world_only',
        archivePath: `${s.record.backupDir}\\world-demo-${backupSeq}.zip`,
        sizeBytes: 196_214_784,
        sha256: 'c0ffee00a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c',
        verified: true,
        note: a.note ?? null,
        createdAt: iso(),
      };
      d.backups = [rec, ...d.backups];
      return rec;
    },
    verify_server_backup: () => ({ valid: true, actualSha256: 'c0ffee00a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c', entryCount: 1284, message: 'SHA-256 ตรงกับที่บันทึกไว้ทุกไฟล์' }),
    restore_server_backup: () => 'คืนค่าโลกจาก Backup สำเร็จแล้ว',
    delete_server_backup: (a) => {
      d.backups = d.backups.filter((b) => b.id !== a.backupId);
      return null;
    },
    collect_monitoring_snapshot: () => ({
      sampled: {
        system: { ...d.system, cpuUsagePercent: d.servers.some((s) => s.runtime.state === 'online') ? 18 : 4, usedRamMb: d.servers.some((s) => s.runtime.state === 'online') ? 15_104 : 9_216 },
        javaProcesses: d.servers.filter((s) => s.runtime.state === 'online').map((s) => ({ pid: s.runtime.pid ?? 0, name: 'java.exe', cpuPercent: 12.4, memoryMb: 1246 })),
      },
      onlinePlayers: d.servers.some((s) => s.runtime.state === 'online') ? 3 : null,
      history: history(),
    }),
    scan_launchers: () => ({
      launchers: [
        { adapterId: 'prism-launcher', displayName: 'Prism Launcher', category: 'minecraft_launcher', detected: true, version: '9.5', executablePath: 'C:\\Users\\demo\\AppData\\Roaming\\PrismLauncher\\prismlauncher.exe', dataDir: 'C:\\Users\\demo\\AppData\\Roaming\\PrismLauncher', capabilities: { canListInstances: true, canLaunchInstance: true, canDirectConnect: true, canReadMods: true, supportsMultiplayerServerEngine: true }, notes: 'อ่านรายการ Instance แบบอ่านอย่างเดียว และส่งคำสั่งเข้าเกมผ่าน CLI', manualLaunchHint: 'prismlauncher --launch "Embergrove 1.21.11"' },
        { adapterId: 'modrinth-app', displayName: 'Modrinth App', category: 'minecraft_launcher', detected: true, version: '0.11.2', executablePath: 'C:\\Users\\demo\\AppData\\Local\\Modrinth App\\Modrinth App.exe', dataDir: 'C:\\Users\\demo\\AppData\\Roaming\\com.modrinth.theseus', capabilities: { canListInstances: true, canLaunchInstance: true, canDirectConnect: false, canReadMods: true, supportsMultiplayerServerEngine: false }, notes: 'พบโปรไฟล์สำหรับเล่นคนเดียว — ยังไม่รองรับการเข้าร่วมเซิร์ฟเวอร์อัตโนมัติ', manualLaunchHint: null },
        { adapterId: 'horizon', displayName: 'Horizon Launcher', category: 'solo_play', detected: true, version: '1.0 Preview', executablePath: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon\\horizon-client.exe', dataDir: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon', capabilities: { canListInstances: false, canLaunchInstance: true, canDirectConnect: false, canReadMods: true, supportsMultiplayerServerEngine: false }, notes: 'Solo Play เท่านั้น — ไม่ใช้เป็น Server Engine', manualLaunchHint: null },
      ],
      instances: [
        { externalId: 'prism:ember-121', launcherId: 'prism-launcher', name: 'Embergrove 1.21.11', minecraftVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.18.4', instanceDir: 'C:\\Users\\demo\\AppData\\Roaming\\PrismLauncher\\instances\\Embergrove 1.21.11', modCount: 5, lastPlayedAt: iso(2 * 3600_000) },
        { externalId: 'prism:creative', launcherId: 'prism-launcher', name: 'Creative Test', minecraftVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.18.4', instanceDir: 'C:\\Users\\demo\\AppData\\Roaming\\PrismLauncher\\instances\\Creative Test', modCount: 2, lastPlayedAt: iso(3 * DAY) },
        { externalId: 'modrinth:solo', launcherId: 'modrinth-app', name: 'Solo World', minecraftVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.18.4', instanceDir: 'C:\\Users\\demo\\AppData\\Roaming\\com.modrinth.theseus\\profiles\\solo', modCount: 3, lastPlayedAt: iso(5 * DAY) },
      ],
      compatibility: [
        { launcherInstanceId: 'prism:ember-121', launcherInstanceName: 'Embergrove 1.21.11', serverInstanceId: 'ember-grove', serverName: 'Embergrove', status: 'compatible', summary: 'ตรงกันทั้ง Minecraft 1.21.11 และ Fabric 0.18.4 · ม็อด 5/5 ตัวตรงกับเซิร์ฟเวอร์' },
        { launcherInstanceId: 'prism:creative', launcherInstanceName: 'Creative Test', serverInstanceId: 'ember-grove', serverName: 'Embergrove', status: 'warning', summary: 'เวอร์ชันเกมตรง แต่ขาดม็อดเซิร์ฟเวอร์ 3 ตัว (Lithium, FerriteCore, Spark)' },
      ],
    }),
    launch_prism_client: () => ({ program: 'prismlauncher.exe', args: ['--launch', 'Embergrove 1.21.11'], workingDir: null, displayCommand: 'prismlauncher --launch "Embergrove 1.21.11" --server 127.0.0.1 --port 25565' }),
    launch_horizon_solo: () => ({ program: 'horizon-client.exe', args: ['--version', '1.21.11'], workingDir: null, displayCommand: 'horizon-client --version 1.21.11 --solo' }),
    get_horizon_status: () => ({
      detected: true,
      dataDir: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon',
      runtimeDir: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon\\runtimes',
      selectedVersion: '1.21.11',
      minecraftDir: 'C:\\Users\\demo\\AppData\\Roaming\\.minecraft',
      versions: [
        { versionId: '1.21.11', dir: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon\\versions\\1.21.11', clientExePath: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon\\versions\\1.21.11\\horizon-client.exe', hasClientExe: true, isSelected: true, isInstancePinned: true, isPrepared: true },
        { versionId: '1.21.10', dir: 'C:\\Users\\demo\\AppData\\Roaming\\Horizon\\versions\\1.21.10', clientExePath: null, hasClientExe: false, isSelected: false, isInstancePinned: false, isPrepared: false },
      ],
      soloOnlyNotice: 'Horizon ใช้สำหรับเล่นคนเดียว (Solo Play) เท่านั้น — ไม่ปรากฏเป็น Server Engine และไม่ยุ่งกับโลกของเซิร์ฟเวอร์ Fabric',
    }),
    get_ai_status: () => ({
      settings: { provider: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'llama3.2:3b', allowLogContext: false },
      ollamaInstalled: true,
      ollamaReachable: true,
      ollamaModels: ['llama3.2:3b', 'qwen2.5:7b'],
      policyNote: 'ค่าเริ่มต้นคือประมวลผลในเครื่องผ่าน Ollama — ไม่ส่งข้อมูลออกนอกเครื่องจนกว่าคุณจะเลือกเอง',
    }),
    save_ai_settings: (a) => a.settings,
    analyze_server_diagnostics: (a) => ({
      instanceName: d.servers.find((s) => s.record.id === a.instanceId)?.record.name ?? 'Embergrove',
      findings: [
        { severity: 'info', area: 'EULA', summary: 'ยอมรับ EULA ของ Minecraft เรียบร้อยแล้ว', recommendation: 'ไม่ต้องดำเนินการ' },
        { severity: 'ok', area: 'Java', summary: 'พบ Java 21 สำหรับ Fabric 1.21.11', recommendation: 'ไม่ต้องดำเนินการ' },
        { severity: 'warn', area: 'พื้นที่ดิสก์', summary: 'เหลือพื้นที่ว่าง 214 GB — เพียงพอสำหรับ Backup หลายชุด', recommendation: 'ล้าง Backup เก่าที่ไม่ใช้แล้วเมื่อมีมากกว่า 10 ชุด' },
        { severity: 'info', area: 'ม็อด', summary: 'ม็อด 5 ตัวตรงกับเวอร์ชันเซิร์ฟเวอร์', recommendation: 'ตรวจสอบซ้ำหลังอัปเดต Fabric' },
      ],
      redactedExcerpt: '[server thread/INFO]: Done (4.812s)! For help, type "help"',
      llmSummary: 'เซิร์ฟเวอร์ทำงานปกติดี — ความเสี่ยงเดียวคือพื้นที่ Backup ที่ควรจัดระเบียบ',
      llmUsed: true,
      approvalNote: 'คุณเป็นผู้อนุมัติทุกคำแนะนำ — ระบบจะไม่แก้ไฟล์หรือรีสตาร์ทเซิร์ฟเวอร์เอง',
    }),
    get_mobile_crossplay_info: (a) => {
      const s = d.servers.find((x) => x.record.id === a.instanceId) ?? d.servers[0];
      return {
        instanceId: s.record.id,
        instanceName: s.record.name,
        minecraftVersion: '1.21.11',
        javaPort: s.record.port,
        bedrockPort: 19132,
        whitelistEnabled: true,
        lanIps: ['192.168.1.24'],
        tailscaleIp: '100.88.14.20',
        fabricApiInstalled: true,
        geyserInstalled: true,
        floodgateInstalled: true,
        geyserStandaloneInstalled: true,
        geyserStandaloneRunning: s.runtime.state === 'online',
        geyserStandalonePid: s.runtime.state === 'online' ? 6112 : null,
        geyserStandaloneDir: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\components\\geyser',
        geyserSignalingMode: 'standalone',
        playitInstalled: false,
        playitRunning: false,
        playitJavaAddress: null,
        playitBedrockHost: null,
        pinggyRunning: false,
        pinggyPid: null,
        pinggyJavaAddress: null,
        e4mcInstalled: false,
        e4mcRunning: false,
        e4mcPid: null,
        e4mcDomain: null,
        minekubeInstalled: true,
        minekubeRunning: false,
        minekubePid: null,
        minekubeConnectEnabled: false,
        minekubeEndpoint: 'embergrove',
        minekubeDomainLocked: false,
        minekubeJavaAddress: null,
        minekubeBedrockAddress: null,
        portwarpInstalled: false,
        portwarpLoggedIn: false,
        portwarpRunning: false,
        portwarpTunnels: [],
        portwarpLoginUrl: null,
        portwarpLoginCode: null,
        readyForMobile: true,
        geyserConfigPath: 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\components\\geyser\\config.yml',
        firewallCommand: 'New-NetFirewallRule -DisplayName "Embergrove Bedrock" -Direction Inbound -Protocol UDP -LocalPort 19132 -Action Allow',
        notes: ['มือถือ Bedrock เชื่อมผ่านพอร์ต 19132 ในวง LAN เดียวกันได้ทันที', 'ถ้าจะเล่นนอกบ้านให้เปิด Minekube Connect หรือ Tailscale เฉพาะผู้ที่ได้รับอนุญาต'],
      };
    },
    get_remote_status: () => ({
      remoteEnabled: false,
      tailscaleInstalled: true,
      tailscaleVersion: '1.78.1',
      tailscaleIp: '100.88.14.20',
      devices: [{ id: 'dev-01', deviceName: 'iPhone ของนก', tailscaleNodeId: 'node-8f2a', role: 'player', pairedAt: iso(6 * DAY), lastSeenAt: iso(4 * 3600_000), revoked: false }],
      securityNote: 'รีโมตทำงานผ่าน Tailscale เครือข่ายส่วนตัวเท่านั้น ไม่เปิดพอร์ตออกอินเทอร์เน็ต',
    }),
    set_remote_enabled: (a) => Boolean(a.enabled),
    add_remote_device_record: () => null,
    revoke_remote_device_record: () => null,
    list_instance_mods: (a) => {
      void a;
      return [
        { iconData: null, fileName: 'fabric-api-0.141.3+1.21.11.jar', enabled: true, modId: 'fabric-api', name: 'Fabric API', version: '0.141.3+1.21.11', author: 'FabricMC', environment: 'both', minecraftRequirement: '>=1.21.11', loaderRequirement: '>=0.18.4', license: 'Apache-2.0', sizeBytes: 4_512_000, sha256: 'a1b2c3d4', compatibilityWarning: null },
        { iconData: null, fileName: 'lithium-fabric-0.17.0+mc1.21.11.jar', enabled: true, modId: 'lithium', name: 'Lithium', version: '0.17.0+mc1.21.11', author: 'CaffeineMC', environment: 'both', minecraftRequirement: '1.21.11', loaderRequirement: '*', license: 'LGPL-3.0', sizeBytes: 2_847_000, sha256: 'b2c3d4e5', compatibilityWarning: null },
        { iconData: null, fileName: 'ferritecore-8.0.0-fabric.jar', enabled: true, modId: 'ferritecore', name: 'FerriteCore', version: '8.0.0', author: 'malte0811', environment: 'both', minecraftRequirement: '1.21.11', loaderRequirement: '*', license: 'MIT', sizeBytes: 1_234_000, sha256: 'c3d4e5f6', compatibilityWarning: null },
        { iconData: null, fileName: 'spark-1.10.109-fabric.jar', enabled: true, modId: 'spark', name: 'spark', version: '1.10.109', author: 'lucko', environment: 'both', minecraftRequirement: '>=1.21', loaderRequirement: '*', license: 'GPL-3.0', sizeBytes: 3_102_000, sha256: 'd4e5f6a7', compatibilityWarning: null },
        { iconData: null, fileName: 'no-chat-reports-2.8.0.jar', enabled: false, modId: 'nochatreports', name: 'No Chat Reports', version: '2.8.0', author: 'Aizistral', environment: 'both', minecraftRequirement: '1.21.11', loaderRequirement: '*', license: 'MIT', sizeBytes: 512_000, sha256: 'e5f6a7b8', compatibilityWarning: null },
        { iconData: null, fileName: 'bad-oldsodium.jar', enabled: false, modId: 'oldsodium', name: 'Old Sodium', version: '0.5.0', author: 'legacy', environment: 'client', minecraftRequirement: '1.20', loaderRequirement: '*', license: 'MIT', sizeBytes: 900_000, sha256: 'f6a7b8c9', compatibilityWarning: 'ต้องการ Minecraft 1.20 — ไม่เข้ากับเซิร์ฟเวอร์นี้' },
      ];
    },
    toggle_instance_mod: (a) => (a.enable ? 'เปิดใช้งานม็อดแล้ว' : 'ปิดใช้งานม็อดแล้ว'),
    search_fabric_mods_online: () => [],
    save_catalog_pack: () => 'C:\\Users\\demo\\AppData\\Roaming\\Embergrove\\packs',
    install_fabric_mod_online: () => 'ok',
    open_pack_folder: () => null,
    browse_catalog: (a) => ({ categories: (a?.kind === 'modpacks' ? ['Adventure', 'Kitchen Sink'] : ['Performance', 'Adventure', 'Building']).map((c) => ({ name: c, icon: '📦' })), hits: [], source: 'demo' }),
    scan_launchers_placeholder: () => [],
    'plugin:event|listen': (a) => a.handler,
    'plugin:event|unlisten': () => null,
    'plugin:event|emit': () => null,
  };

  const internals = {
    metadata: {
      currentWebview: { label: 'main' },
      currentWindow: { label: 'main' },
    },
    transformCallback(callback?: (payload: unknown) => void) {
      const id = Math.floor(Math.random() * 1e9);
      (window as any)[`_${id}`] = callback;
      return id;
    },
    unregisterCallback(id: number) {
      delete (window as any)[`_${id}`];
    },
    convertFileSrc(filePath: string) {
      return filePath;
    },
    invoke(cmd: string, args: Record<string, any> = {}) {
      const handler = handlers[cmd];
      if (!handler) return Promise.reject(new Error(`โหมดตัวอย่างไม่รองรับคำสั่ง: ${cmd}`));
      try {
        return Promise.resolve(handler(args));
      } catch (err) {
        return Promise.reject(err);
      }
    },
  };
  (window as any).__TAURI_INTERNALS__ = internals;
  (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(_event: string, id: number) {
      internals.unregisterCallback(id);
    },
  };
  (window as any).__MSM_PREVIEW__ = true;
  (window as any).__MSM_PREVIEW_STATE__ = d;
}
