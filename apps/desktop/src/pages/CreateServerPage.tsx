import { useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { RefreshCw } from 'lucide-react';
import type {
  AppStatus,
  CreateServerResponse,
  FabricMetadataSummary,
  ServerInstanceView,
} from '../types/ipc';

interface CreateServerPageProps {
  appStatus: AppStatus | null;
  existingInstances: ServerInstanceView[];
  isTauri: boolean;
  onCreated: () => Promise<void>;
}

function suggestServerName(existing: ServerInstanceView[]): string {
  const taken = new Set(existing.map((i) => i.record.name.trim().toLowerCase()));
  if (!taken.has('survival fabric')) return 'Survival Fabric';
  for (let n = 2; n <= 99; n += 1) {
    const candidate = `Survival Fabric ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return 'New Fabric Server';
}

function suggestFreePort(existing: ServerInstanceView[]): number {
  const used = new Set(existing.flatMap((i) => i.reservedPorts));
  let port = 25565;
  while (used.has(port) && port < 65535) {
    port += 1;
  }
  return port;
}

export function CreateServerPage({
  appStatus,
  existingInstances,
  isTauri,
  onCreated,
}: CreateServerPageProps) {
  const [name, setName] = useState(() => suggestServerName(existingInstances));
  const [mcVersion, setMcVersion] = useState('1.21.11');
  const [meta, setMeta] = useState<FabricMetadataSummary | null>(null);
  const [loaderVersion, setLoaderVersion] = useState('');
  const [installerVersion, setInstallerVersion] = useState('');
  const [port, setPort] = useState(() => suggestFreePort(existingInstances));
  const [ramMinMb, setRamMinMb] = useState(1024);
  const [ramMaxMb, setRamMaxMb] = useState(3072);
  const [motd, setMotd] = useState('Minecraft Server Manager (Fabric 1.21.11)');
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<CreateServerResponse | null>(null);

  const duplicateName = useMemo(() => {
    const trimmed = name.trim().toLowerCase();
    return Boolean(
      trimmed && existingInstances.some((i) => i.record.name.trim().toLowerCase() === trimmed)
    );
  }, [existingInstances, name]);

  const duplicatePort = useMemo(
    () => existingInstances.some((i) => i.reservedPorts.includes(port)),
    [existingInstances, port]
  );

  const loadMetadata = async () => {
    if (!isTauri) return;
    setLoadingMeta(true);
    setError(null);
    try {
      const res = await invoke<FabricMetadataSummary>('fetch_fabric_metadata', {
        minecraftVersion: mcVersion,
      });
      setMeta(res);
      setLoaderVersion(res.recommendedLoader);
      setInstallerVersion(res.recommendedInstaller);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoadingMeta(false);
    }
  };

  const handleCreate = async () => {
    if (!isTauri || !loaderVersion || !installerVersion) return;
    setCreating(true);
    setError(null);
    setCreatedInfo(null);
    try {
      const res = await invoke<CreateServerResponse>('create_fabric_server', {
        request: {
          name,
          minecraftVersion: mcVersion,
          loaderVersion,
          installerVersion,
          port,
          ramMinMb,
          ramMaxMb,
          motd,
          customParentDir: null,
        },
      });
      setCreatedInfo(res);
      await onCreated();
    } catch (err) {
      setError(String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="stack-gap">
      <div className="card">
        <p className="card-title">1. Server Engine: Fabric (ทางการ)</p>
        <p className="card-sub">
          รุ่นเริ่มต้นรองรับเฉพาะ <strong>Fabric Server</strong> (ตามข้อตกลง Horizon จะอยู่ในเมนู Solo Play เท่านั้นและไม่ปรากฏเป็น Server Engine)
        </p>
        <div className="inline-actions" style={{ marginTop: 12 }}>
          <div className="field" style={{ width: 180 }}>
            <label>Minecraft Version</label>
            <input aria-label="Minecraft Version" value={mcVersion} onChange={(e) => setMcVersion(e.target.value)} />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: 18 }}
            disabled={!isTauri || loadingMeta}
            onClick={() => void loadMetadata()}
          >
            <RefreshCw size={14} />
            {loadingMeta ? 'กำลังดึงจาก meta.fabricmc.net...' : 'ดึงเวอร์ชัน Fabric ล่าสุด'}
          </button>
        </div>

        {meta && (
          <div className="form-grid" style={{ marginTop: 14 }}>
            <div className="field">
              <label>Fabric Loader (ดึงจริงจาก API)</label>
              <select aria-label="Fabric Loader" value={loaderVersion} onChange={(e) => setLoaderVersion(e.target.value)}>
                {meta.availableLoaders.map((v) => (
                  <option key={v} value={v}>
                    {v} {v === meta.recommendedLoader ? '(แนะนำ/Stable)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Fabric Installer (ดึงจริงจาก API)</label>
              <select aria-label="Fabric Installer" value={installerVersion} onChange={(e) => setInstallerVersion(e.target.value)}>
                {meta.availableInstallers.map((v) => (
                  <option key={v} value={v}>
                    {v} {v === meta.recommendedInstaller ? '(แนะนำ/Stable)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <p className="card-title">2. ค่าพื้นฐาน Instance (ค่าเริ่มต้นปลอดภัย)</p>
        <div className="form-grid">
          <div className="field">
            <label>ชื่อ Server</label>
            <input aria-label="ชื่อ Server" value={name} onChange={(e) => setName(e.target.value)} />
            {duplicateName && (
              <span className="card-sub" style={{ color: 'var(--danger)' }}>
                ชื่อนี้มีอยู่ในระบบแล้ว กรุณาเปลี่ยนชื่ออื่น
              </span>
            )}
          </div>
          <div className="field">
            <label>Port (ตรวจชนอัตโนมัติตอน Start)</label>
            <input
              type="number"
              aria-label="Port"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
            />
            {duplicatePort && (
              <span className="card-sub" style={{ color: 'var(--danger)' }}>
                พอร์ต {port} ถูกใช้โดยเซิร์ฟเวอร์อื่นในระบบแล้ว
              </span>
            )}
          </div>
          <div className="field">
            <label>RAM Min (MB)</label>
            <input
              type="number"
              aria-label="RAM Min (MB)"
              value={ramMinMb}
              onChange={(e) => setRamMinMb(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>
              RAM Max (MB){' '}
              {appStatus
                ? `(ว่างตอนนี้ ${(appStatus.system.availableRamMb / 1024).toFixed(1)} GB)`
                : ''}
            </label>
            <input
              type="number"
              aria-label="RAM Max (MB)"
              value={ramMaxMb}
              onChange={(e) => setRamMaxMb(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>MOTD</label>
            <input aria-label="MOTD" value={motd} onChange={(e) => setMotd(e.target.value)} />
          </div>
        </div>
        <p className="card-sub" style={{ marginTop: 12 }}>
          ค่าเริ่มต้นจะตั้ง <code>online-mode=true</code>, <code>white-list=true</code>,{' '}
          <code>view-distance=8</code>, <code>simulation-distance=6</code> และ{' '}
          <strong><code>eula=false</code></strong> (คุณต้องกดยอมรับ EULA เองในหน้า Server Manager ก่อนเปิดครั้งแรก)
        </p>

        <div className="inline-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!isTauri || !meta || creating || duplicateName || duplicatePort}
            onClick={() => void handleCreate()}
          >
            {creating ? 'กำลังดาวน์โหลดและสร้าง Server...' : 'สร้าง Fabric Server Instance'}
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">Error</span>
          <p className="card-sub" style={{ marginTop: 8, color: 'var(--text-primary)' }}>
            {error}
          </p>
        </div>
      )}

      {createdInfo && (
        <div className="card" style={{ borderColor: 'rgba(46, 204, 113, 0.5)' }}>
          <span className="pill ok">Created</span>
          <p style={{ margin: '8px 0 4px' }}>
            สร้าง <strong>{createdInfo.instance.record.name}</strong> สำเร็จแล้ว (JAR{' '}
            {(createdInfo.jarSizeBytes / 1024).toFixed(1)} KB)
          </p>
          <p className="card-sub">
            ตำแหน่ง: <code>{createdInfo.instance.record.workingDir}</code>
          </p>
          {createdInfo.ramWarning && (
            <p className="card-sub" style={{ color: 'var(--amber)', marginTop: 6 }}>
              คำเตือน RAM: {createdInfo.ramWarning}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
