import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Activity,
  Archive,
  Bot,
  Compass,
  Cpu,
  Database,
  Globe,
  HardDrive,
  History,
  LayoutDashboard,
  Package,
  PlusCircle,
  RefreshCw,
  Server,
  Settings,
  Smartphone,
  Terminal,
  Users,
  Wifi,
} from 'lucide-react';
import type {
  AppStatus,
  EventItem,
  PerformanceMode,
  ServerInstanceView,
} from '../types/ipc';
import { ServersPage } from '../pages/ServersPage';
import { CreateServerPage } from '../pages/CreateServerPage';
import { ConsolePage } from '../pages/ConsolePage';
import { PlayersPage } from '../pages/PlayersPage';
import { WorldsPage } from '../pages/WorldsPage';
import { ModsPage } from '../pages/ModsPage';
import { BackupsPage } from '../pages/BackupsPage';
import { MonitoringPage } from '../pages/MonitoringPage';
import { LaunchersPage } from '../pages/LaunchersPage';
import { HorizonSoloPage } from '../pages/HorizonSoloPage';
import { AiAssistantPage } from '../pages/AiAssistantPage';
import { RemoteDevicesPage } from '../pages/RemoteDevicesPage';
import { MobileCrossplayPage } from '../pages/MobileCrossplayPage';
import {
  EmeraldParticles,
  ServerStateBeacon,
  VoxelLoader,
} from '../components/VoxelEffects';
import {
  loadSoundPrefs,
  playUiSound,
  saveSoundPrefs,
  type SoundPrefs,
} from '../utils/sound';

type PageId =
  | 'dashboard'
  | 'servers'
  | 'create-server'
  | 'console'
  | 'worlds'
  | 'players'
  | 'mods'
  | 'mobile-crossplay'
  | 'backups'
  | 'monitoring'
  | 'launchers'
  | 'horizon-solo'
  | 'ai-assistant'
  | 'remote-devices'
  | 'settings'
  | 'events';

interface NavEntry {
  id: PageId;
  label: string;
  phase: string;
  icon: typeof LayoutDashboard;
  implemented: boolean;
  description: string;
}

const NAV_ITEMS: NavEntry[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    phase: 'P1',
    icon: LayoutDashboard,
    implemented: true,
    description: 'สถานะระบบจริง ฐานข้อมูล SQLite และความพร้อมของ Java 21 / Server',
  },
  {
    id: 'servers',
    label: 'Server Manager',
    phase: 'P2',
    icon: Server,
    implemented: true,
    description: 'จัดการ Fabric Server Instance แยกพอร์ต/RAM/EULA พร้อม Start/Stop/Restart จริง',
  },
  {
    id: 'create-server',
    label: 'Create Server',
    phase: 'P2',
    icon: PlusCircle,
    implemented: true,
    description: 'สร้าง Fabric 1.21.11 Server จาก Fabric Metadata API (ต้องกดยอมรับ EULA เอง)',
  },
  {
    id: 'console',
    label: 'Server Console',
    phase: 'P2',
    icon: Terminal,
    implemented: true,
    description: 'Live Console แยก stdout/stderr กรอง Warn/Error และส่งคำสั่งจริงผ่าน stdin',
  },
  {
    id: 'players',
    label: 'Players & Whitelist',
    phase: 'P2',
    icon: Users,
    implemented: true,
    description: 'ดูและจัดการ Whitelist / Operators โดยคง online-mode=true เป็นค่าเริ่มต้น',
  },
  {
    id: 'worlds',
    label: 'Worlds',
    phase: 'P5',
    icon: Globe,
    implemented: true,
    description: 'จัดการโฟลเดอร์โลก ตรวจขนาด level.dat และ session.lock',
  },
  {
    id: 'mods',
    label: 'Mods',
    phase: 'P5',
    icon: Package,
    implemented: true,
    description: 'สแกน Mod JAR, เปิด/ปิด, ตรวจ SHA-256 และค้นหา Modrinth (เฉพาะ Fabric)',
  },
  {
    id: 'mobile-crossplay',
    label: 'Mobile Crossplay',
    phase: 'P10',
    icon: Smartphone,
    implemented: true,
    description: 'เชื่อม Minecraft มือถือ (Bedrock) เข้าเซิร์ฟเวอร์ผ่าน Fabric API + Geyser + Floodgate',
  },
  {
    id: 'backups',
    label: 'Backups',
    phase: 'P5',
    icon: Archive,
    implemented: true,
    description: 'สร้าง/ตรวจ SHA-256/Restore ZIP Backup พร้อมไฟล์สำรองก่อนเขียนทับ',
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    phase: 'P6',
    icon: Activity,
    implemented: true,
    description: 'กราฟ SVG เบา GPU สำหรับ CPU/RAM/Java Process และผู้เล่นออนไลน์',
  },
  {
    id: 'launchers',
    label: 'Launcher Center',
    phase: 'P3',
    icon: Compass,
    implemented: true,
    description: 'ตรวจจับ Prism Launcher, Compatibility Check และเปิดเกมผ่าน CLI ทางการ',
  },
  {
    id: 'horizon-solo',
    label: 'Horizon Solo',
    phase: 'P4',
    icon: HardDrive,
    implemented: true,
    description: 'Solo Play / Singleplayer เท่านั้น (แยกขาดจาก Server Engine)',
  },
  {
    id: 'ai-assistant',
    label: 'AI Assistant',
    phase: 'P7',
    icon: Bot,
    implemented: true,
    description: 'วิเคราะห์ Log/Config/Mod แบบ Read-only + รองรับ Ollama ในเครื่อง',
  },
  {
    id: 'remote-devices',
    label: 'Remote Devices',
    phase: 'P6',
    icon: Wifi,
    implemented: true,
    description: 'Remote ผ่าน Tailscale Private Network เท่านั้น (ปิดเป็นค่าเริ่มต้น)',
  },
  {
    id: 'settings',
    label: 'Settings',
    phase: 'P1',
    icon: Settings,
    implemented: true,
    description: 'ตั้งค่า Performance Mode สำหรับ GPU GT 730 และบันทึกลง SQLite จริง',
  },
  {
    id: 'events',
    label: 'Event History',
    phase: 'P1',
    icon: History,
    implemented: true,
    description: 'ประวัติเหตุการณ์ที่บันทึกจริงในตาราง events ของ SQLite',
  },
];

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [instances, setInstances] = useState<ServerInstanceView[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>('');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [soundPrefs, setSoundPrefs] = useState<SoundPrefs>(() => loadSoundPrefs());

  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
  const [forceMotion, setForceMotion] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('msm_force_motion_v1') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = (event: MediaQueryListEvent) => setSystemReducedMotion(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Respect Windows "reduce motion" by default; the user can explicitly opt in
  // to full in-app motion from Settings when their OS has animations turned off.
  const reducedMotion = systemReducedMotion && !forceMotion;

  const updateForceMotion = (next: boolean) => {
    setForceMotion(next);
    try {
      window.localStorage.setItem('msm_force_motion_v1', next ? '1' : '0');
    } catch {
      // Ignore storage errors (private mode, etc.).
    }
  };

  const updateSoundPrefs = (next: SoundPrefs) => {
    setSoundPrefs(next);
    saveSoundPrefs(next);
  };

  const loadData = useCallback(async () => {
    if (!isTauriRuntime()) {
      setError('กำลังเปิดผ่านเว็บเบราว์เซอร์ (Vite dev) — ระบบ IPC/SQLite และ Server Engine จะทำงานเมื่อเปิดผ่าน Tauri Desktop App');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [appStatus, recentEvents, serverList] = await Promise.all([
        invoke<AppStatus>('get_app_status'),
        invoke<EventItem[]>('get_recent_events'),
        invoke<ServerInstanceView[]>('list_server_instances'),
      ]);
      setStatus(appStatus);
      setEvents(recentEvents);
      setInstances(serverList);
      setSelectedInstanceId((prev) =>
        prev && serverList.some((s) => s.record.id === prev)
          ? prev
          : serverList[0]?.record.id ?? ''
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleModeChange = async (mode: PerformanceMode) => {
    if (!isTauriRuntime()) return;
    setError(null);
    playUiSound('click', soundPrefs);
    try {
      await invoke<string>('set_performance_mode', { mode });
      await loadData();
      playUiSound('success', soundPrefs);
    } catch (err) {
      setError(String(err));
      playUiSound('error', soundPrefs);
    }
  };

  const visualMode: PerformanceMode = status?.performanceMode ?? 'performance';
  const aggregateServerState = instances.some((s) => s.runtime.state === 'online')
    ? 'online'
    : instances.some((s) =>
          ['starting', 'stopping', 'preparing'].includes(s.runtime.state)
        )
      ? 'starting'
      : instances.some((s) => s.runtime.state === 'failed')
        ? 'failed'
        : 'offline';

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];
  const isTauri = isTauriRuntime();

  return (
    <div
      className="layout"
      data-visual-mode={visualMode}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      <EmeraldParticles mode={visualMode} />
      <aside className="sidebar" aria-label="เมนูหลัก">
        <div className="brand">
          <div className="brand-block" aria-hidden="true" />
          <div>
            <h1>Minecraft Server Manager</h1>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ServerStateBeacon state={aggregateServerState} />
              <span>Full Suite · v0.1.2</span>
            </span>
          </div>
        </div>
        <nav className="nav-group">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activePage === item.id ? 'active' : ''}`}
                onClick={() => {
                  setActivePage(item.id);
                  playUiSound('nav', soundPrefs);
                }}
              >
                <span className="nav-label">
                  <Icon size={15} />
                  <span>{item.label}</span>
                </span>
                <span className="nav-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {item.id === 'servers' && instances.length > 0 && (
                    <ServerStateBeacon state={aggregateServerState} />
                  )}
                  {item.implemented ? 'Live' : item.phase}
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="main">
        <header className="page-header">
          <div>
            <h2>{currentNav.label}</h2>
            <p>{currentNav.description}</p>
          </div>
          {currentNav.implemented && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                playUiSound('click', soundPrefs);
                void loadData();
              }}
              disabled={loading}
            >
              {loading ? (
                <VoxelLoader label="กำลังอ่าน..." compact />
              ) : (
                <>
                  <RefreshCw size={14} />
                  รีเฟรชข้อมูลจริง
                </>
              )}
            </button>
          )}
        </header>

        <div key={activePage} className="page-transition">

        {error && (
          <div className="card" style={{ marginBottom: 16, borderColor: 'rgba(243, 177, 74, 0.5)' }}>
            <span className="pill warn">Notice</span>
            <p className="card-sub" style={{ marginTop: 8, color: '#e8eef0' }}>
              {error}
            </p>
          </div>
        )}

        {activePage === 'dashboard' && (
          <>
            <div className="grid">
              <div className="card">
                <p className="card-title">
                  <Cpu size={12} style={{ marginRight: 6 }} />
                  CPU Usage
                </p>
                <p className="card-value">
                  {status?.system.cpuUsagePercent != null
                    ? `${status.system.cpuUsagePercent}%`
                    : 'Unavailable'}
                </p>
                <p className="card-sub">
                  {status ? `${status.system.cpuCores} Logical Threads` : 'รอเชื่อมต่อ Tauri Backend'}
                </p>
              </div>

              <div className="card">
                <p className="card-title">RAM Usage</p>
                <p className="card-value">
                  {status
                    ? `${(status.system.usedRamMb / 1024).toFixed(1)} / ${(status.system.totalRamMb / 1024).toFixed(1)} GB`
                    : 'Unavailable'}
                </p>
                <p className="card-sub">
                  {status
                    ? `ว่าง ${(status.system.availableRamMb / 1024).toFixed(1)} GB`
                    : 'ไม่แสดงค่าจำลอง'}
                </p>
              </div>

              <div className="card">
                <p className="card-title">
                  <Database size={12} style={{ marginRight: 6 }} />
                  Servers & DB
                </p>
                <p className="card-value">
                  {status
                    ? `${status.onlineServerCount} / ${status.database.serverCount} Online`
                    : 'Unavailable'}
                </p>
                <p className="card-sub">
                  {status
                    ? `SQLite v${status.database.schemaVersion} · ${status.database.tableCount} ตาราง`
                    : 'ยังไม่เชื่อมต่อ'}
                </p>
              </div>

              <div className="card">
                <p className="card-title">Java 21 Runtime</p>
                <p className="card-value">
                  {status ? (
                    <span className={`pill ${status.java.meetsMinecraft1_21_11 ? 'ok' : 'warn'}`}>
                      {status.java.meetsMinecraft1_21_11
                        ? `Java ${status.java.majorVersion} Ready`
                        : status.java.found
                          ? `Java ${status.java.majorVersion ?? '?'} (เก่าเกินไป)`
                          : 'Not Detected'}
                    </span>
                  ) : (
                    'Unavailable'
                  )}
                </p>
                <p className="card-sub">
                  {status?.java.source
                    ? `แหล่งที่มา: ${status.java.source}`
                    : 'ต้องใช้ Java 21 ขึ้นไปสำหรับ Fabric 1.21.11'}
                </p>
              </div>
            </div>

            {status && status.system.disks.length > 0 && (
              <div className="card table-wrap">
                <p className="card-title">Storage Drives (ค่าจริงจาก OS)</p>
                <table>
                  <thead>
                    <tr>
                      <th>Drive</th>
                      <th>Free</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.system.disks.map((d) => (
                      <tr key={d.mountPoint}>
                        <td>{d.mountPoint}</td>
                        <td>{d.freeGb.toFixed(2)} GB</td>
                        <td>{d.totalGb.toFixed(2)} GB</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {activePage === 'servers' && (
          <ServersPage
            instances={instances}
            isTauri={isTauri}
            onRefresh={loadData}
            onOpenConsole={(id) => {
              setSelectedInstanceId(id);
              setActivePage('console');
            }}
            onOpenCreate={() => setActivePage('create-server')}
          />
        )}

        {activePage === 'create-server' && (
          <CreateServerPage
            appStatus={status}
            existingInstances={instances}
            isTauri={isTauri}
            onCreated={async () => {
              await loadData();
              setActivePage('servers');
            }}
          />
        )}

        {activePage === 'console' && (
          <ConsolePage
            instances={instances}
            selectedId={selectedInstanceId}
            isTauri={isTauri}
            onSelectId={setSelectedInstanceId}
          />
        )}

        {activePage === 'players' && (
          <PlayersPage
            instances={instances}
            selectedId={selectedInstanceId}
            isTauri={isTauri}
            onSelectId={setSelectedInstanceId}
          />
        )}

        {activePage === 'worlds' && <WorldsPage isTauri={isTauri} />}

        {activePage === 'mods' && (
          <ModsPage
            instances={instances}
            selectedId={selectedInstanceId}
            isTauri={isTauri}
            onSelectId={setSelectedInstanceId}
          />
        )}

        {activePage === 'mobile-crossplay' && (
          <MobileCrossplayPage
            instances={instances}
            selectedId={selectedInstanceId}
            isTauri={isTauri}
            onSelectId={setSelectedInstanceId}
          />
        )}

        {activePage === 'backups' && (
          <BackupsPage
            instances={instances}
            selectedId={selectedInstanceId}
            isTauri={isTauri}
            onSelectId={setSelectedInstanceId}
          />
        )}

        {activePage === 'monitoring' && <MonitoringPage isTauri={isTauri} />}

        {activePage === 'launchers' && (
          <LaunchersPage servers={instances} isTauri={isTauri} />
        )}

        {activePage === 'horizon-solo' && <HorizonSoloPage isTauri={isTauri} />}

        {activePage === 'ai-assistant' && (
          <AiAssistantPage
            instances={instances}
            selectedId={selectedInstanceId}
            isTauri={isTauri}
            onSelectId={setSelectedInstanceId}
          />
        )}

        {activePage === 'remote-devices' && <RemoteDevicesPage isTauri={isTauri} />}

        {activePage === 'settings' && (
          <div className="stack-gap">
            <div className="card">
              <p className="card-title">Performance &amp; Visual Mode (บันทึกลง SQLite จริง)</p>
              <p className="card-sub">
                โหมด <strong>Performance</strong> ปิด glass blur และอนุภาคเพื่อให้ลื่นสุดสำหรับ GPU เบา ·
                <strong> Balanced</strong> เปิด glass panel + อนุภาค 6 เม็ด ·
                <strong> Visual</strong> เปิดอนิเมชั่นการ์ดไล่ระดับ + อนุภาค 12 เม็ด
              </p>
              <div className="mode-row">
                {(['performance', 'balanced', 'visual'] as PerformanceMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`btn ${status?.performanceMode === mode ? 'btn-primary' : ''}`}
                    disabled={!isTauri}
                    onClick={() => void handleModeChange(mode)}
                  >
                    {mode === 'performance'
                      ? 'Performance (แนะนำ)'
                      : mode === 'balanced'
                        ? 'Balanced'
                        : 'Visual'}
                  </button>
                ))}
              </div>
              <p className="card-sub" style={{ marginTop: 12 }}>
                โหมดปัจจุบัน: <strong>{status?.performanceMode ?? 'Unavailable'}</strong> ·
                Reduced Motion (จาก Windows):{' '}
                <strong>{systemReducedMotion ? 'เปิดอยู่' : 'ปิด'}</strong> · สถานะอนิเมชั่นในแอป:{' '}
                <strong>
                  {reducedMotion
                    ? 'ลดลงอัตโนมัติ'
                    : systemReducedMotion
                      ? 'เปิดเต็มที่ (คุณเลือกเอง)'
                      : 'เปิดเต็มที่'}
                </strong>
              </p>
              {systemReducedMotion && (
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className={`btn ${forceMotion ? 'btn-primary' : ''}`}
                    onClick={() => updateForceMotion(!forceMotion)}
                  >
                    {forceMotion
                      ? 'แสดงอนิเมชั่นเต็มที่: เปิดอยู่ (ข้าม Reduced Motion)'
                      : 'แสดงอนิเมชั่นเต็มที่: ปิดอยู่ (เคารพ Windows)'}
                  </button>
                  <p className="card-sub" style={{ marginTop: 6 }}>
                    Windows เครื่องนี้ปิด Animation Effects อยู่ แอปจึงลดอนิเมชั่นให้อัตโนมัติ
                    กดปุ่มนี้เพื่อบังคับแสดงอนิเมชั่น/อนุภาคในแอปได้โดยไม่ต้องแก้ค่าระบบ
                  </p>
                </div>
              )}
              {status && (
                <div className="inline-actions" style={{ marginTop: 10 }}>
                  <p className="card-sub">
                    Database Path: <code>{status.database.path}</code>
                  </p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const dir = status.database.path.replace(/[\\/][^\\/]+$/, '');
                      void invoke('open_folder_in_explorer', { path: dir });
                    }}
                  >
                    เปิดโฟลเดอร์ข้อมูลแอป
                  </button>
                </div>
              )}
            </div>

            <div className="card">
              <p className="card-title">Sound Feedback &amp; Animation Preview</p>
              <p className="card-sub">
                เสียงกดปุ่มแนวบล็อก/emerald สร้างด้วย Web Audio API (ไม่ใช้ไฟล์เสียงภายนอก และปิดเป็นค่าเริ่มต้น)
              </p>
              <div className="inline-actions" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className={`btn ${soundPrefs.enabled ? 'btn-primary' : ''}`}
                  onClick={() => {
                    const next = { ...soundPrefs, enabled: !soundPrefs.enabled };
                    updateSoundPrefs(next);
                    if (next.enabled) playUiSound('success', next, true);
                  }}
                >
                  {soundPrefs.enabled ? 'เสียงกด: เปิดอยู่' : 'เสียงกด: ปิดอยู่'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => playUiSound('success', soundPrefs, true)}
                >
                  ทดสอบเสียง
                </button>
              </div>
              <div className="slider-row">
                <label htmlFor="sound-vol" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Volume: {Math.round(soundPrefs.volume * 100)}%
                </label>
                <input
                  id="sound-vol"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(soundPrefs.volume * 100)}
                  onChange={(e) => {
                    const vol = Number(e.target.value) / 100;
                    updateSoundPrefs({ ...soundPrefs, volume: vol });
                  }}
                />
              </div>
              <hr className="settings-divider" />
              <div className="inline-actions" style={{ gap: 16 }}>
                <VoxelLoader label="Block Loading" />
                <span className="pill ok">
                  <ServerStateBeacon state="online" /> Online
                </span>
                <span className="pill warn">
                  <ServerStateBeacon state="starting" /> Starting
                </span>
                <span className="pill err">
                  <ServerStateBeacon state="failed" /> Failed
                </span>
                <span className="pill">
                  <ServerStateBeacon state="offline" /> Offline
                </span>
              </div>
            </div>
          </div>
        )}

        {activePage === 'events' && (
          <div className="card table-wrap">
            <p className="card-title">Recent Events (จาก SQLite)</p>
            {events.length === 0 ? (
              <p className="card-sub">ยังไม่มีรายการเหตุการณ์ หรือกำลังเปิดนอก Tauri Desktop App</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Severity</th>
                    <th>Category</th>
                    <th>Message</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td>{ev.id}</td>
                      <td>
                        <span className={`pill ${ev.severity === 'warn' ? 'warn' : ev.severity === 'error' ? 'err' : 'ok'}`}>
                          {ev.severity}
                        </span>
                      </td>
                      <td>{ev.category}</td>
                      <td>{ev.message}</td>
                      <td>{ev.createdAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {!currentNav.implemented && (
          <div className="card">
            <span className="pill warn">Not Implemented — {currentNav.phase}</span>
            <p style={{ marginTop: 12, marginBottom: 6 }}>
              หน้านี้เตรียมไว้ตามโครงสร้างหลักใน Master Prompt แต่ยังไม่มี Backend ใน Phase 2
            </p>
            <p className="card-sub">
              ตามกฎโปรเจกต์ จะไม่ใส่ปุ่มจำลองที่แสดงว่าทำงานแล้วทั้งที่ยังไม่มีโค้ด Backend จริงครับ
              {activePage === 'horizon-solo' &&
                ' โดย Horizon จะถูกจำกัดเป็น Solo Play / Singleplayer เท่านั้น และไม่ปรากฏเป็น Server Engine'}
            </p>
          </div>
        )}
        </div>
      </main>
    </div>
  );
}
