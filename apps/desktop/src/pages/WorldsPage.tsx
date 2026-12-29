import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { FolderOpen, RefreshCw } from 'lucide-react';
import type { WorldInfo } from '../types/ipc';

interface WorldsPageProps {
  isTauri: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function WorldsPage({ isTauri }: WorldsPageProps) {
  const [worlds, setWorlds] = useState<WorldInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri) return;
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<WorldInfo[]>('list_server_worlds');
      setWorlds(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [isTauri]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDir = async (path: string) => {
    try {
      await invoke('open_folder_in_explorer', { path });
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="card-title">World Folders (แยกโฟลเดอร์ไม่ใช้ซ้ำกัน)</p>
            <p className="card-sub">ตรวจขนาดไฟล์จริง สถานะ <code>level.dat</code>, <code>session.lock</code> และมิติที่สร้างแล้ว</p>
          </div>
          <button type="button" className="btn btn-primary" disabled={!isTauri || loading} onClick={() => void load()}>
            <RefreshCw size={14} /> {loading ? 'กำลังคำนวณ...' : 'สแกนโลก'}
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">{error}</span>
        </div>
      )}

      {worlds.length === 0 ? (
        <div className="card">
          <p className="card-sub">ยังไม่มี Server World ในฐานข้อมูล</p>
        </div>
      ) : (
        worlds.map((w) => (
          <div key={w.instanceId} className="card">
            <div className="inline-actions" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <div>
                <h3 style={{ margin: '0 0 4px' }}>{w.instanceName} — {w.worldName}</h3>
                <p className="card-sub"><code>{w.worldDir}</code></p>
              </div>
              <div className="inline-actions">
                <span className={`pill ${w.hasLevelDat ? 'ok' : 'warn'}`}>
                  {w.hasLevelDat ? 'level.dat OK' : 'ยังไม่สร้างโลก'}
                </span>
                {w.hasSessionLock && <span className="pill warn">session.lock present</span>}
              </div>
            </div>
            <div className="inline-actions" style={{ justifyContent: 'space-between', marginTop: 10 }}>
              <p className="card-sub">
                ขนาด: <strong>{formatBytes(w.sizeBytes)}</strong> · ไฟล์: <strong>{w.fileCount}</strong> · มิติ:{' '}
                {w.dimensions.length > 0 ? w.dimensions.join(', ') : '—'}
              </p>
              {w.exists && (
                <button type="button" className="btn" onClick={() => void openDir(w.worldDir)}>
                  <FolderOpen size={14} /> เปิดโฟลเดอร์โลก
                </button>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
