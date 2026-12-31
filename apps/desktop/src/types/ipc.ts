export interface DiskSnapshot {
  name: string;
  mountPoint: string;
  totalGb: number;
  freeGb: number;
}

export interface SystemSnapshot {
  cpuUsagePercent: number | null;
  cpuCores: number;
  totalRamMb: number;
  usedRamMb: number;
  availableRamMb: number;
  disks: DiskSnapshot[];
  measuredAtUtc: string;
}

export interface JavaRuntimeInfo {
  found: boolean;
  source: string | null;
  path: string | null;
  versionLine: string | null;
  majorVersion: number | null;
  meetsMinecraft1_21_11: boolean;
}

export interface MigrationRecord {
  version: number;
  name: string;
  appliedAt: string;
}

export interface DatabaseSummary {
  path: string;
  schemaVersion: number;
  tableCount: number;
  serverCount: number;
  backupCount: number;
  launcherCount: number;
  migrations: MigrationRecord[];
}

export type PerformanceMode = 'performance' | 'balanced' | 'visual';

export interface AppStatus {
  appVersion: string;
  phase: string;
  performanceMode: PerformanceMode;
  database: DatabaseSummary;
  java: JavaRuntimeInfo;
  system: SystemSnapshot;
  onlineServerCount: number;
}

export interface EventItem {
  id: number;
  severity: string;
  category: string;
  instanceId: string | null;
  message: string;
  createdAt: string;
}

export type ServerLifecycleState =
  | 'offline'
  | 'preparing'
  | 'starting'
  | 'online'
  | 'stopping'
  | 'failed'
  | 'recovering';

export interface FabricMetadataSummary {
  minecraftVersion: string;
  recommendedLoader: string;
  availableLoaders: string[];
  recommendedInstaller: string;
  availableInstallers: string[];
  serverJarUrl: string;
  sourceApi: string;
}

export interface ServerInstanceRecord {
  id: string;
  serverId: string;
  name: string;
  engine: string;
  minecraftVersion: string;
  loaderVersion: string | null;
  description: string | null;
  worldDir: string | null;
  javaPath: string;
  workingDir: string;
  modsDir: string;
  configDir: string;
  logsDir: string;
  backupDir: string;
  port: number;
  ramMinMb: number;
  ramMaxMb: number;
  status: string;
  eulaAccepted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedServerStatus {
  instanceId: string;
  state: ServerLifecycleState;
  pid: number | null;
  startedAtUtc: string | null;
  lastExitCode: number | null;
  lastError: string | null;
  readinessDetected: boolean;
  logLineCount: number;
}

export interface ServerInstanceView {
  external: boolean;
  portOwnerPid: number | null;
  record: ServerInstanceRecord;
  runtime: ManagedServerStatus;
  eulaFileAccepted: boolean;
  jarExists: boolean;
  portAvailable: boolean;
  backendPort: number;
  reservedPorts: number[];
}

export interface ServerPropertiesConfig {
  motd: string;
  serverPort: number;
  maxPlayers: number;
  onlineMode: boolean;
  whiteList: boolean;
  enforceWhitelist: boolean;
  viewDistance: number;
  simulationDistance: number;
  difficulty: string;
  gamemode: string;
  pvp: boolean;
  spawnProtection: number;
}

export interface WhitelistEntry {
  uuid: string;
  name: string;
}

export interface OpEntry {
  uuid: string;
  name: string;
  level: number;
  bypassesPlayerLimit: boolean;
}

export interface ServerDetailsView {
  instance: ServerInstanceView;
  properties: ServerPropertiesConfig;
  whitelist: WhitelistEntry[];
  ops: OpEntry[];
}

export interface ConsoleLine {
  id: number;
  stream: 'stdout' | 'stderr' | 'system';
  level: 'info' | 'warn' | 'error';
  text: string;
  timestampUtc: string;
}

export interface ServerPingResult {
  online: boolean;
  latencyMs: number | null;
  versionName: string | null;
  protocol: number | null;
  playersOnline: number | null;
  playersMax: number | null;
  motd: string | null;
  error: string | null;
}

export interface CreateServerResponse {
  instance: ServerInstanceView;
  jarSizeBytes: number;
  ramWarning: string | null;
}

export interface LauncherCapabilities {
  canListInstances: boolean;
  canLaunchInstance: boolean;
  canDirectConnect: boolean;
  canReadMods: boolean;
  supportsMultiplayerServerEngine: boolean;
}

export interface DetectedLauncher {
  adapterId: string;
  displayName: string;
  category: 'minecraft_launcher' | 'solo_play' | 'custom';
  detected: boolean;
  version: string | null;
  executablePath: string | null;
  dataDir: string | null;
  capabilities: LauncherCapabilities;
  notes: string;
  manualLaunchHint: string | null;
}

export interface LauncherInstance {
  externalId: string;
  launcherId: string;
  name: string;
  minecraftVersion: string | null;
  loader: string | null;
  loaderVersion: string | null;
  instanceDir: string | null;
  modCount: number;
  lastPlayedAt: string | null;
}

export interface CompatibilityCheck {
  launcherInstanceId: string;
  launcherInstanceName: string;
  serverInstanceId: string;
  serverName: string;
  status: 'compatible' | 'warning' | 'incompatible' | 'unknown';
  summary: string;
}

export interface LauncherScanResponse {
  launchers: DetectedLauncher[];
  instances: LauncherInstance[];
  compatibility: CompatibilityCheck[];
}

export interface LaunchCommandSpec {
  program: string;
  args: string[];
  workingDir: string | null;
  displayCommand: string;
}

export interface HorizonVersionInfo {
  versionId: string;
  dir: string;
  clientExePath: string | null;
  hasClientExe: boolean;
  isSelected: boolean;
  isInstancePinned: boolean;
  isPrepared: boolean;
}

export interface HorizonSoloStatus {
  detected: boolean;
  dataDir: string | null;
  runtimeDir: string | null;
  selectedVersion: string | null;
  minecraftDir: string | null;
  versions: HorizonVersionInfo[];
  soloOnlyNotice: string;
}

export interface WorldInfo {
  active: boolean;
  instanceId: string;
  instanceName: string;
  worldName: string;
  worldDir: string;
  exists: boolean;
  hasLevelDat: boolean;
  hasSessionLock: boolean;
  sizeBytes: number;
  fileCount: number;
  dimensions: string[];
}

export interface InstalledModInfo {
  iconData: string | null;
  fileName: string;
  enabled: boolean;
  modId: string;
  name: string;
  version: string;
  author: string | null;
  environment: string;
  minecraftRequirement: string | null;
  loaderRequirement: string | null;
  license: string | null;
  sizeBytes: number;
  sha256: string;
  compatibilityWarning: string | null;
}

export interface ModrinthSearchHit {
  iconUrl: string | null;
  projectId: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  serverSide: string;
  clientSide: string;
  license: string;
  pageUrl: string;
}

export interface BackupRecord {
  id: string;
  instanceId: string;
  instanceName: string;
  backupType: string;
  archivePath: string;
  sizeBytes: number;
  sha256: string | null;
  verified: boolean;
  note: string | null;
  createdAt: string;
}

export interface BackupVerifyResult {
  valid: boolean;
  actualSha256: string;
  entryCount: number;
  message: string;
}

export interface ProcessMetric {
  pid: number;
  name: string;
  cpuPercent: number;
  memoryMb: number;
}

export interface SampledMetrics {
  system: SystemSnapshot;
  javaProcesses: ProcessMetric[];
}

export interface MetricPoint {
  id: number;
  instanceId: string | null;
  cpuPercent: number | null;
  ramUsedMb: number | null;
  diskFreeGb: number | null;
  playerCount: number | null;
  recordedAt: string;
}

export interface MonitoringSnapshotResponse {
  sampled: SampledMetrics;
  onlinePlayers: number | null;
  history: MetricPoint[];
}

export interface RemoteDeviceRecord {
  id: string;
  deviceName: string;
  tailscaleNodeId: string | null;
  role: string;
  pairedAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
}

export interface RemoteStatusResponse {
  remoteEnabled: boolean;
  tailscaleInstalled: boolean;
  tailscaleVersion: string | null;
  tailscaleIp: string | null;
  devices: RemoteDeviceRecord[];
  securityNote: string;
}

export interface AiSettings {
  provider: string;
  endpoint: string;
  model: string;
  allowLogContext: boolean;
}

export interface AiStatusResponse {
  settings: AiSettings;
  ollamaInstalled: boolean;
  ollamaReachable: boolean;
  ollamaModels: string[];
  policyNote: string;
}

export interface DiagnosticFinding {
  severity: string;
  area: string;
  summary: string;
  recommendation: string;
}

export interface AiDiagnosticsResponse {
  instanceName: string;
  findings: DiagnosticFinding[];
  redactedExcerpt: string;
  llmSummary: string | null;
  llmUsed: boolean;
  approvalNote: string;
}

export interface PortwarpTunnelEntry {
  name: string;
  protocol: string;
  address: string;
  status: string;
}

export interface MinekubeGateStatus {
  installed: boolean;
  running: boolean;
  pid: number | null;
  connectEnabled: boolean;
  endpoint: string | null;
  javaAddress: string | null;
  bedrockAddress: string | null;
}

export interface PortwarpStatus {
  installed: boolean;
  loggedIn: boolean;
  running: boolean;
  tunnels: PortwarpTunnelEntry[];
  loginUrl: string | null;
  loginCode: string | null;
}

export interface E4mcStatus {
  installed: boolean;
  running: boolean;
  pid: number | null;
  domain: string | null;
}

export interface InstalledComponentResult {
  component: string;
  version: string;
  path: string;
  sha256: string;
  sizeBytes: number;
  note: string;
}

export interface MobileCrossplayInfo {
  instanceId: string;
  instanceName: string;
  minecraftVersion: string;
  javaPort: number;
  bedrockPort: number;
  whitelistEnabled: boolean;
  lanIps: string[];
  tailscaleIp: string | null;
  fabricApiInstalled: boolean;
  geyserInstalled: boolean;
  floodgateInstalled: boolean;
  geyserStandaloneInstalled: boolean;
  geyserStandaloneRunning: boolean;
  geyserStandalonePid: number | null;
  geyserStandaloneDir: string | null;
  geyserSignalingMode: string | null;
  playitInstalled: boolean;
  playitRunning: boolean;
  playitJavaAddress: string | null;
  playitBedrockHost: string | null;
  pinggyRunning: boolean;
  pinggyPid: number | null;
  pinggyJavaAddress: string | null;
  e4mcInstalled: boolean;
  e4mcRunning: boolean;
  e4mcPid: number | null;
  e4mcDomain: string | null;
  minekubeInstalled: boolean;
  minekubeRunning: boolean;
  minekubePid: number | null;
  minekubeConnectEnabled: boolean;
  minekubeEndpoint: string | null;
  minekubeDomainLocked: boolean;
  minekubeJavaAddress: string | null;
  minekubeBedrockAddress: string | null;
  portwarpInstalled: boolean;
  portwarpLoggedIn: boolean;
  portwarpRunning: boolean;
  portwarpTunnels: PortwarpTunnelEntry[];
  portwarpLoginUrl: string | null;
  portwarpLoginCode: string | null;
  readyForMobile: boolean;
  geyserConfigPath: string;
  firewallCommand: string;
  notes: string[];
}
