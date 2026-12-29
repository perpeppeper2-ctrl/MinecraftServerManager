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
    try {
      await invoke<string>('set_performance_mode', { mode });
      await loadData();
    } catch (err) {
      setError(String(err));
    }
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];
  const isTauri = isTauriRuntime();

  return (
    <div className="layout">
      <aside className="sidebar" aria-label="เมนูหลัก">
        <div className="brand">
          <div className="brand-block" aria-hidden="true" />
          <div>
            <h1>Minecraft Server Manager</h1>
            <span>Full Suite · v0.1.0</span>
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
                onClick={() => setActivePage(item.id)}
              >
                <span className="nav-label">
                  <Icon size={15} />
                  <span>{item.label}</span>
                </span>
                <span className="nav-badge">{item.implemented ? 'Live' : item.phase}</span>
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
            <button type="button" className="btn" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw size={14} />
              {loading ? 'กำลังอ่าน...' : 'รีเฟรชข้อมูลจริง'}
            </button>
          )}
        </header>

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
          <div className="card">
            <p className="card-title">Performance Mode (บันทึกลง SQLite จริง)</p>
            <p className="card-sub">
              ค่าเริ่มต้นตั้งเป็น <strong>Performance</strong> เพื่อรองรับ NVIDIA GeForce GT 730 2 GB โดยไม่เปิด 3D Scene หนัก ๆ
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
              โหมดปัจจุบัน: <strong>{status?.performanceMode ?? 'Unavailable'}</strong>
            </p>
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
      </main>
    </div>
  );
}
