import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { FolderOpen, Play, RefreshCw } from 'lucide-react';
import type { HorizonSoloStatus, LaunchCommandSpec } from '../types/ipc';

interface HorizonSoloPageProps {
  isTauri: boolean;
}

export function HorizonSoloPage({ isTauri }: HorizonSoloPageProps) {
  const [status, setStatus] = useState<HorizonSoloStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri) return;
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<HorizonSoloStatus>('get_horizon_status');
      setStatus(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [isTauri]);

  useEffect(() => {
    void load();
  }, [load]);

  const launchSolo = async (versionId: string) => {
    if (!isTauri) return;
    setError(null);
    setNotice(null);
    try {
      const spec = await invoke<LaunchCommandSpec>('launch_horizon_solo', { versionId });
      setNotice(`เปิด Horizon Solo Client (${versionId}) แล้ว: ${spec.displayCommand}`);
    } catch (err) {
      setError(String(err));
    }
  };

  const openDir = async (dir: string) => {
    try {
      await invoke('open_folder_in_explorer', { path: dir });
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="stack-gap">
      <div className="card" style={{ borderColor: 'rgba(243, 177, 74, 0.5)' }}>
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <span className="pill warn">SOLO PLAY / SINGLEPLAYER ONLY</span>
            <p className="card-sub" style={{ marginTop: 8, color: 'var(--text-primary)' }}>
              {status?.soloOnlyNotice ??
                'Horizon ถูกจำกัดเป็นโหมดเล่นคนเดียวเท่านั้น แยกขาดจาก Fabric Server และไม่เปิดใช้งาน horizon-server หรือการติดตั้ง Mod จาก Fabric'}
            </p>
          </div>
          <button type="button" className="btn" disabled={!isTauri || loading} onClick={() => void load()}>
            <RefreshCw size={14} /> รีเฟรช
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">{error}</span>
        </div>
      )}
      {notice && (
        <div className="card" style={{ borderColor: 'rgba(46, 204, 113, 0.5)' }}>
          <span className="pill ok">{notice}</span>
        </div>
      )}

      <div className="grid">
        <div className="card">
          <p className="card-title">Status</p>
          <p className="card-value">
            <span className={`pill ${status?.detected ? 'ok' : 'warn'}`}>
              {status?.detected ? 'Horizon Detected' : 'Not Found'}
            </span>
          </p>
          <p className="card-sub">เวอร์ชันที่ตั้งไว้ใน Launcher: {status?.selectedVersion ?? '—'}</p>
        </div>
        <div className="card">
          <p className="card-title">Data Directory</p>
          <p className="card-sub">
            <code>{status?.dataDir ?? '—'}</code>
          </p>
          {status?.dataDir && (
            <button
              type="button"
              className="btn"
              style={{ marginTop: 10 }}
              onClick={() => void openDir(status.dataDir!)}
            >
              <FolderOpen size={14} /> เปิดโฟลเดอร์ Horizon
            </button>
          )}
        </div>
      </div>

      <div className="card table-wrap">
        <p className="card-title">Installed Horizon Solo Versions ({status?.versions.length ?? 0})</p>
        {!status || status.versions.length === 0 ? (
          <p className="card-sub">ไม่พบเวอร์ชัน Horizon ที่ติดตั้งไว้</p>
        ) : (
          <table className="horizon-versions">
            <thead>
              <tr>
                <th>Version</th>
                <th>Status</th>
                <th>Client Binary</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {status.versions.map((v) => (
                <tr key={v.versionId}>
                  <td>
                    <strong>{v.versionId}</strong>
                  </td>
                  <td>
                    <div className="inline-actions">
                      {v.isSelected && <span className="pill ok">Selected</span>}
                      {v.isInstancePinned && <span className="pill">Pinned Instance</span>}
                      {v.isPrepared && <span className="pill ok">Installed</span>}
                    </div>
                  </td>
                  <td>{v.hasClientExe ? 'horizon-client.exe พร้อม' : 'ไม่พบไฟล์'}</td>
                  <td>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!isTauri || !v.hasClientExe}
                        onClick={() => void launchSolo(v.versionId)}
                      >
                        <Play size={13} /> เล่น Solo (Client เท่านั้น)
                      </button>
                      <button
                        type="button"
                        className="btn"
                        aria-label={`เปิดโฟลเดอร์เวอร์ชัน ${v.versionId}`}
                        title={`เปิดโฟลเดอร์เวอร์ชัน ${v.versionId}`}
                        onClick={() => void openDir(v.dir)}
                      >
                        <FolderOpen size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
