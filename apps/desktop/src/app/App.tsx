import { useCallback, useEffect, useRef, useState } from 'react';
import { ObjectSettings } from '../components/ObjectSettings';
import { useDesktops } from '../components/Desktops';
import { Gallery } from '../components/Gallery';
import { depthFor } from '../components/Parallax';
import atroposLicense from '../vendor/atropos/LICENSE?raw';
import { invoke } from '@tauri-apps/api/core';
import {
  Activity,
  Archive,
  Boxes,
  Layers,
  TrendingUp,
  Bot,
  Compass,
  Cpu,
  Database,
  Globe,
  HardDrive,
  History,
  LayoutDashboard,
  ChevronDown,
  Moon,
  Sun,
  X,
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
import type { AppStatus, EventItem, PerformanceMode, ServerInstanceView } from '../types/ipc';
import { ServersPage } from '../pages/ServersPage';
import { CreateServerPage } from '../pages/CreateServerPage';
import { ConsolePage } from '../pages/ConsolePage';
import { PlayersPage } from '../pages/PlayersPage';
import { WorldsPage } from '../pages/WorldsPage';
import { ModsPage } from '../pages/ModsPage';
import { CatalogPage } from '../pages/CatalogPage';
import { BackupsPage } from '../pages/BackupsPage';
import { MonitoringPage } from '../pages/MonitoringPage';
import { LaunchersPage } from '../pages/LaunchersPage';
import { HorizonSoloPage } from '../pages/HorizonSoloPage';
import { AiAssistantPage } from '../pages/AiAssistantPage';
import { RemoteDevicesPage } from '../pages/RemoteDevicesPage';
import { MobileCrossplayPage } from '../pages/MobileCrossplayPage';
import { EmeraldParticles, ServerStateBeacon, VoxelLoader } from '../components/VoxelEffects';
import { ShowcasePage } from '../components/ShowcasePage';
import { loadSoundPrefs, playUiSound, saveSoundPrefs, type SoundPrefs } from '../utils/sound';

type PageId =
  | 'system'
  | 'dashboard'
  | 'showcase'
  | 'servers'
  | 'create-server'
  | 'console'
  | 'worlds'
  | 'players'
  | 'plugins'
  | 'mods'
  | 'popular-mods'
  | 'resourcepacks'
  | 'modpacks'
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
    label: 'Gallery',
    phase: 'P1',
    icon: Compass,
    implemented: true,
    description: 'หน้าแรก แกลเลอรี วงแหวน เกาะ บ้าน',
  },
  {
    id: 'showcase',
    label: '3D Showcase',
    phase: 'P1',
    icon: Boxes,
    implemented: true,
    description: 'หมุนเกาะ สำรวจน้ำตก และเดินเข้าบ้านไม้',
  },
  {
    id: 'system',
    label: 'Dashboard',
    phase: 'P1',
    icon: LayoutDashboard,
    implemented: true,
    description: 'ตรวจความพร้อมของ Java 21 และทรัพยากรเครื่องก่อนเปิดเกม',
  },
  {
    id: 'servers',
    label: 'Server Manager',
    phase: 'P2',
    icon: Server,
    implemented: true,
    description: 'เลือกเซิร์ฟเวอร์เพื่อเริ่มหรือหยุดเกม เปิดโลก หรือดูบันทึกจากคอนโซล',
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
    description: 'ดูบันทึก กรองคำเตือนและข้อผิดพลาด หรือส่งคำสั่งไปยังเซิร์ฟเวอร์',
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
    description: 'สร้าง นำเข้า และสลับโลก Minecraft Java แยกตามเซิร์ฟเวอร์',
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
    id: 'plugins',
    label: 'Plugins',
    icon: Boxes,
    phase: 'P5',
    implemented: true,
    description: 'ดาวน์โหลดปลั๊กอิน Paper ลงคลังแยกจากม็อด Fabric',
  },
  {
    id: 'popular-mods',
    label: 'Popular Mods',
    phase: 'P5',
    icon: TrendingUp,
    implemented: true,
    description: 'ม็อดยอดนิยมสำหรับเซิร์ฟเวอร์ Fabric บน Modrinth',
  },
  {
    id: 'resourcepacks',
    label: 'Resource Packs',
    phase: 'P5',
    icon: Layers,
    implemented: true,
    description: 'เปลี่ยนภาพและเสียงฝั่งผู้เล่นด้วยรีซอร์สแพ็กจาก Modrinth',
  },
  {
    id: 'modpacks',
    label: 'Modpacks',
    phase: 'P5',
    icon: Boxes,
    implemented: true,
    description: 'สำรวจชุดม็อด Fabric จาก Modrinth สำหรับนำเข้าเป็นโปรไฟล์ใหม่',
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
    label: 'Profiles · Launcher Center',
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
    description: 'ปรับภาพเคลื่อนไหว คุณภาพฉากสามมิติ เสียง และเครื่องมือในบ้าน',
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
  const desktop = useDesktops<PageId>();
  const drawer = useRef<HTMLDialogElement>(null);
  const [filter,setFilter]=useState('');
  useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.code==='KeyK'&&!e.repeat&&drawer.current){
        e.preventDefault();
        if(!drawer.current.open) drawer.current.showModal();
        drawer.current.querySelector('input')?.focus();
      }
    };
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[]);
  const matches=NAV_ITEMS.filter(item=>(item.label+' '+item.description).toLowerCase().includes(filter.trim().toLowerCase()));
  const [night, setNight] = useState(() => localStorage.getItem('msm-squeeze-sky') === 'night');
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [instances, setInstances] = useState<ServerInstanceView[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>('');
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDismissed, setErrorDismissed] = useState(false);
  const [soundPrefs, setSoundPrefs] = useState<SoundPrefs>(() => loadSoundPrefs());

  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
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
      setError(
        'โหมดตัวอย่างเว็บ — คำสั่งเซิร์ฟเวอร์และข้อมูล SQLite จริงจะทำงานเมื่อเปิดผ่านแอป Tauri',
      );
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
          : ((serverList.find((s) => s.runtime.state === 'online') ?? serverList[0])?.record.id ?? ''),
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

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setInterval(async () => {
      try {
        const list = await invoke<ServerInstanceView[]>('list_server_instances');
        setInstances(list);
        setStatus(
          (prev) =>
            prev && { ...prev, onlineServerCount: list.filter((s) => s.runtime.state === 'online').length },
        );
      } catch (err) {
        setError(String(err));
      }
    }, 3500);
    return () => clearInterval(timer);
  }, []);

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
  const depth = depthFor(visualMode, reducedMotion);
  const aggregateServerState = instances.some((s) => s.runtime.state === 'online')
    ? 'online'
    : instances.some((s) => ['starting', 'stopping', 'preparing'].includes(s.runtime.state))
      ? 'starting'
      : instances.some((s) => s.runtime.state === 'failed')
        ? 'failed'
        : 'offline';

  const info = (id: PageId) => NAV_ITEMS.find((n) => n.id === id) ?? NAV_ITEMS[0];
  function pop(id: PageId) {
    drawer.current?.close();
    if (id === 'dashboard') {
      desktop.minimizeAll();
      return;
    }
    desktop.show(id);
    playUiSound('nav', soundPrefs);
  }
  const isTauri = isTauriRuntime();
  const home = activePage === 'dashboard';
  const navigate = (page: PageId) => {
    drawer.current?.close();
    setActivePage(page);
    playUiSound('nav', soundPrefs);
  };
  const themeButton = (
    <button
      type="button"
      className="sky-switch"
      title={night ? 'เปลี่ยนเป็นกลางวัน' : 'เปลี่ยนเป็นกลางคืน'}
      aria-label={night ? 'เปลี่ยนเป็นกลางวัน' : 'เปลี่ยนเป็นกลางคืน'}
      onClick={() => {
        localStorage.setItem('msm-squeeze-sky', night ? 'day' : 'night');
        setNight(!night);
      }}
    >
      {night ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
  const brand = (
    <button
      className="tour-brand"
      onClick={() => navigate('dashboard')}
    >
      <svg viewBox="0 0 32 34" width="40" height="42" aria-hidden="true" fill="currentColor">
        <path d="M1 8 16 0 31 8 16 16Z M1 10.5 15 18v15L1 25.5z M17 18 31 10.5v15L17 33Z" />
        <path className="cube-cut" d="m4 16 4 2v3l4 2v5l-8-4Z M20 23l4-2v-3l4-2v8l-8 4Z" />
      </svg>
      <span>
        Minecraft<small>Server Manager</small>
      </span>
    </button>
  );
  const navigation = (
    <nav className="nav-group" aria-label="เมนูหลัก">
      {matches.map(({ id, icon: Icon, label }, index) => (
        <button
          key={id}
          type="button"
          className={'nav-item' + ((desktop.top??activePage) === id ? ' active' : '')}
          aria-current={(desktop.top??activePage) === id ? 'page' : undefined}
          onClick={() => (home ? pop(id) : navigate(id))}
        >
          <span className="nav-index" aria-hidden="true">
            {String(index + 1).padStart(2, '0')}
          </span>
          <span className="nav-label">
            <Icon size={16} aria-hidden="true" />
            {label}
          </span>
          {id === 'servers' && instances.length > 0 && <ServerStateBeacon state={aggregateServerState} />}
        </button>
      ))}
    </nav>
  );

  function renderPage(activePage: PageId, floating = true) {
    const currentNav = info(activePage);
    const route = floating ? pop : navigate;
    return (
      <div className="main" id={floating ? 'pane-' + activePage : 'main-content'} tabIndex={-1} key={activePage}>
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
                  รีเฟรชข้อมูล
                </>
              )}
            </button>
          )}
        </header>

        <div key={activePage} className="page-transition">
          {floating &&
            ['mods', 'plugins', 'popular-mods', 'resourcepacks', 'modpacks'].includes(activePage) && (
              <div className="chest-tabs">
                {(['mods', 'popular-mods', 'plugins', 'resourcepacks', 'modpacks'] as const).map((id) => (
                  <button key={id} className="btn" aria-pressed={id === activePage} onClick={() => pop(id)}>
                    {info(id).label}
                  </button>
                ))}
              </div>
            )}
          {activePage === 'showcase' && (
            <ShowcasePage
              instances={instances}
              selectedId={selectedInstanceId}
              night={night}
              reduced={reducedMotion}
              mode={visualMode}
              onOpen={(id) => route(id)}
            />
          )}

          {activePage === 'system' && (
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
              instances={[...instances].sort(
                (a, b) =>
                  Number(b.record.id === selectedInstanceId) - Number(a.record.id === selectedInstanceId),
              )}
              isTauri={isTauri}
              onRefresh={loadData}
              onOpenWorlds={(id) => {
                setSelectedInstanceId(id);
                route('worlds');
              }}
              onOpenConsole={(id) => {
                setSelectedInstanceId(id);
                route('console');
              }}
              onOpenCreate={() => route('create-server')}
            />
          )}

          {activePage === 'create-server' && (
            <CreateServerPage
              appStatus={status}
              existingInstances={instances}
              isTauri={isTauri}
              onCreated={async () => {
                await loadData();
                route('servers');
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

          {activePage === 'worlds' && (
            <WorldsPage
              canDrop={!floating || desktop.top === 'worlds'}
              isTauri={isTauri}
              instances={instances}
              selectedId={selectedInstanceId}
              onSelectId={setSelectedInstanceId}
              onRefresh={loadData}
            />
          )}

          {(activePage === 'plugins' ||
            activePage === 'popular-mods' ||
            activePage === 'resourcepacks' ||
            activePage === 'modpacks') && (
            <CatalogPage
              depth={depth}
              kind={
                activePage === 'plugins'
                  ? 'plugin'
                  : activePage === 'popular-mods'
                    ? 'mod'
                    : activePage === 'resourcepacks'
                      ? 'resourcepack'
                      : 'modpack'
              }
              instances={instances}
              selectedId={selectedInstanceId}
              isTauri={isTauri}
              onSelectId={setSelectedInstanceId}
            />
          )}
          {activePage === 'mods' && (
            <ModsPage
              key={selectedInstanceId}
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

          {activePage === 'launchers' && <LaunchersPage servers={instances} isTauri={isTauri} />}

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
              <ObjectSettings />
              <div className="card">
                <p className="card-title">Performance &amp; Visual Mode (บันทึกลง SQLite จริง)</p>
                <p className="card-sub">
                  <strong>Performance</strong> ปิดเอฟเฟกต์เอียงและอนุภาค ·<strong> Balanced</strong> เอียงเบา ๆ
                  พร้อมอนุภาค 6 เม็ด ·<strong> Visual</strong> เพิ่มความลึกของภาพและอนุภาคเป็น 12 เม็ด
                </p>
                <details className="card-sub">
                  <summary>
                    Atropos 3D · {depth ? 'ลองเลื่อนเมาส์บนเกาะหรือการ์ดม็อดและแพ็ก' : 'ปิดอยู่'} · สิทธิ์การใช้งาน
                  </summary>
                  <pre style={{ whiteSpace: 'pre-wrap' }}>{atroposLicense}</pre>
                </details>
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
                  โหมดปัจจุบัน: <strong>{status?.performanceMode ?? 'Unavailable'}</strong> · Reduced Motion
                  (จาก Windows): <strong>{systemReducedMotion ? 'เปิดอยู่' : 'ปิด'}</strong> · สถานะอนิเมชั่นในแอป:{' '}
                  <strong>
                    {reducedMotion ? 'ลดลงอัตโนมัติ' : systemReducedMotion ? 'เปิดเต็มที่ (คุณเลือกเอง)' : 'เปิดเต็มที่'}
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
                          <span
                            className={`pill ${ev.severity === 'warn' ? 'warn' : ev.severity === 'error' ? 'err' : 'ok'}`}
                          >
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
      </div>
    );
  }

  const serverSwitch =
    instances.length > 0 ? (
      <label className="server-switch">
        <Server size={16} aria-hidden="true" />
        <select
          id="tour-server"
          aria-label="เลือกเซิร์ฟเวอร์"
          value={selectedInstanceId}
          onChange={(e) => setSelectedInstanceId(e.target.value)}
        >
          {instances.map(({ record: r }) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </label>
    ) : null;

  return (
    <div
      className={'layout ' + (home ? 'at-home' : 'workspace')}
      data-sky={night ? 'night' : 'day'}
      data-visual-mode={visualMode}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      <a className="skip-link" href={home && desktop.top ? '#pane-' + desktop.top : '#main-content'}>
        ข้ามไปที่เนื้อหาหลัก
      </a>
      {!home && <EmeraldParticles mode={visualMode} />}
      {home ? (
        <>
          <Gallery hidden={!!desktop.top}
            instances={instances}
            selectedId={selectedInstanceId}
            brand={brand}
            serverSwitch={serverSwitch}
            themeButton={themeButton}
            open={pop}
            onMenu={() => drawer.current?.showModal()}
            night={night}
            reduced={reducedMotion}
            mode={visualMode}
            loading={loading}
          />
          <dialog className="tour-drawer" aria-label="เมนูทั้งหมด" ref={drawer} onClose={()=>setFilter("")}>
            <header>
              <span>
                เมนูทั้งหมด <small>{NAV_ITEMS.length} แผง</small>
              </span>
              <button
                type="button"
                className="sky-switch"
                aria-label="ปิดเมนู"
                title="ปิดเมนู"
                onClick={() => drawer.current?.close()}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <input className="directory-query" autoFocus placeholder="ค้นหาเมนู เช่น โลก หรือ Mods     ·     Ctrl K"
              aria-label="ค้นหาเมนู" value={filter} onChange={e=>setFilter(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&matches.length)pop(matches[0].id)}}/>
            {matches.length===0?<p role="status">ไม่พบเมนู ลองใช้คำสั้นลง</p>:navigation}
          </dialog>
          {error && !errorDismissed && (
            <div className="wild-notice" role="status">
              <span>{error}</span>
              <button type="button" className="wild-btn wild-btn--ghost" onClick={() => void loadData()}>
                ลองอีกครั้ง
              </button>
              <button
                type="button"
                className="wild-notice-x"
                aria-label="ปิดข้อความแจ้งเตือน"
                title="ปิดข้อความแจ้งเตือน"
                onClick={() => setErrorDismissed(true)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          {desktop.render(
            (id) => info(id).label,
            (id) => renderPage(id),
            (active)=><nav className="desk-rail" aria-label="เครื่องมือด่วน">
              <button onClick={()=>desktop.minimizeAll()} title="กลับฉาก 3D"><Compass size={20}/><span>ฉาก 3D</span></button>
              {(['servers','console','worlds','mods','players','backups','settings'] as const).map((id,i)=>{
                const Icon=info(id).icon;
                return <button key={id} aria-current={active===id?'page':undefined} title={info(id).label}
                  onClick={()=>pop(id)}><Icon size={18}/><span>{['เซิร์ฟเวอร์','คอนโซล','โลก','ม็อด','ผู้เล่น','สำรอง','ตั้งค่า'][i]}</span></button>;
              })}
              <button onClick={()=>drawer.current?.showModal()} title="เมนูทั้งหมด (Ctrl K)"><Boxes size={19}/><span>ทั้งหมด</span></button>
            </nav>,
          )}
        </>
      ) : (
        <>
          <aside className="sidebar" aria-label="เมนูหลัก">
            <div className="side-brand">
              {brand}
              {themeButton}
            </div>
            {navigation}
            <p className="side-foot">ORRERY · v0.2.0</p>
          </aside>

          {renderPage(activePage, false)}
        </>
      )}
    </div>
  );
}
