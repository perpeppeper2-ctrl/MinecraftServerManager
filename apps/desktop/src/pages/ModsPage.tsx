import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Download, FolderOpen, RefreshCw, Search } from 'lucide-react';
import type { InstalledModInfo, ModrinthSearchHit, ServerInstanceView } from '../types/ipc';

interface ModsPageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

export function ModsPage({ instances, selectedId, isTauri, onSelectId }: ModsPageProps) {
  const [mods, setMods] = useState<InstalledModInfo[]>([]);
  const [query, setQuery] = useState('lithium');
  const [searchResults, setSearchResults] = useState<ModrinthSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedServer = instances.find((i) => i.record.id === selectedId);
  const isRunning = selectedServer
    ? ['starting', 'online', 'stopping', 'preparing'].includes(selectedServer.runtime.state)
    : false;

  const loadMods = useCallback(async () => {
    if (!isTauri || !selectedId) {
      setMods([]);
      return;
    }
    setError(null);
    try {
      const res = await invoke<InstalledModInfo[]>('list_instance_mods', { instanceId: selectedId });
      setMods(res);
    } catch (err) {
      setError(String(err));
    }
  }, [isTauri, selectedId]);

  useEffect(() => {
    void loadMods();
  }, [loadMods]);

  const toggleMod = async (fileName: string, enable: boolean) => {
    if (!isTauri || !selectedId) return;
    setError(null);
    setNotice(null);
    try {
      const updated = await invoke<string>('toggle_instance_mod', {
        instanceId: selectedId,
        fileName,
        enable,
      });
      setNotice(`อัปเดตสถานะ Mod แล้ว: ${updated}`);
      await loadMods();
    } catch (err) {
      setError(String(err));
    }
  };

  const searchOnline = async () => {
    if (!isTauri || !selectedServer) return;
    setSearching(true);
    setError(null);
    try {
      const hits = await invoke<ModrinthSearchHit[]>('search_fabric_mods_online', {
        query,
        minecraftVersion: selectedServer.record.minecraftVersion,
      });
      setSearchResults(hits);
    } catch (err) {
      setError(String(err));
    } finally {
      setSearching(false);
    }
  };

  const installMod = async (slug: string) => {
    if (!isTauri || !selectedId) return;
    setInstallingSlug(slug);
    setError(null);
    setNotice(null);
    try {
      const res = await invoke<string>('install_fabric_mod_online', {
        instanceId: selectedId,
        projectIdOrSlug: slug,
      });
      setNotice(`ติดตั้งเรียบร้อย (ตรวจ SHA-256 และหัวไฟล์ JAR แล้ว): ${res}`);
      await loadMods();
    } catch (err) {
      setError(String(err));
    } finally {
      setInstallingSlug(null);
    }
  };

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label>เลือก Fabric Server Instance (ไม่รองรับ Horizon)</label>
            <select value={selectedId} onChange={(e) => onSelectId(e.target.value)}>
              {instances.length === 0 && <option value="">ไม่มี Server Instance</option>}
              {instances.map((i) => (
                <option key={i.record.id} value={i.record.id}>
                  {i.record.name} (MC {i.record.minecraftVersion})
                </option>
              ))}
            </select>
          </div>
          <div className="inline-actions">
            {selectedServer && (
              <button
                type="button"
                className="btn"
                onClick={() => void invoke('open_folder_in_explorer', { path: selectedServer.record.modsDir })}
              >
                <FolderOpen size={14} /> เปิดโฟลเดอร์ mods
              </button>
            )}
            <button type="button" className="btn" disabled={!isTauri} onClick={() => void loadMods()}>
              <RefreshCw size={14} /> รีเฟรช
            </button>
          </div>
        </div>
        {isRunning && (
          <p className="card-sub" style={{ marginTop: 8, color: '#f3b14a' }}>
            เซิร์ฟเวอร์กำลังเปิดอยู่ — กรุณาหยุด Server ก่อนเปิด/ปิดหรือติดตั้ง Mod ใหม่
          </p>
        )}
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

      <div className="card table-wrap">
        <p className="card-title">Installed Mods ({mods.length})</p>
        {mods.length === 0 ? (
          <p className="card-sub">ยังไม่มีไฟล์ Mod ในโฟลเดอร์ mods ของเซิร์ฟเวอร์นี้</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Mod</th>
                <th>Version</th>
                <th>Side</th>
                <th>SHA-256</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {mods.map((m) => (
                <tr key={m.fileName}>
                  <td>
                    <strong>{m.name}</strong>
                    <div className="card-sub">{m.modId} · {m.fileName}</div>
                    {m.compatibilityWarning && (
                      <span className="pill warn" style={{ marginTop: 4 }}>{m.compatibilityWarning}</span>
                    )}
                  </td>
                  <td>{m.version}</td>
                  <td>{m.environment}</td>
                  <td><code>{m.sha256.slice(0, 12)}...</code></td>
                  <td>
                    <button
                      type="button"
                      className={`btn ${m.enabled ? '' : 'btn-primary'}`}
                      disabled={!isTauri || isRunning}
                      onClick={() => void toggleMod(m.fileName, !m.enabled)}
                    >
                      {m.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <p className="card-title">ค้นหา Mod ทางการจาก Modrinth API v2 (เฉพาะ Fabric Server)</p>
        <div className="inline-actions" style={{ marginBottom: 12 }}>
          <input
            style={{
              flex: 1,
              minWidth: 220,
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid #2f3c44',
              background: '#0f1315',
              color: '#e8eef0',
            }}
            placeholder="เช่น lithium, ferritecore, fabric-api"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void searchOnline();
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!isTauri || !selectedServer || searching}
            onClick={() => void searchOnline()}
          >
            <Search size={14} /> {searching ? 'กำลังค้นหา...' : 'ค้นหา'}
          </button>
        </div>

        {searchResults.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Author</th>
                  <th>Server/Client</th>
                  <th>Downloads</th>
                  <th>Install</th>
                </tr>
              </thead>
              <tbody>
                {searchResults.map((hit) => (
                  <tr key={hit.projectId}>
                    <td>
                      <strong>{hit.title}</strong>
                      <div className="card-sub">{hit.description}</div>
                    </td>
                    <td>{hit.author}</td>
                    <td>
                      <span className="pill ok">S:{hit.serverSide}</span>{' '}
                      <span className="pill">C:{hit.clientSide}</span>
                    </td>
                    <td>{hit.downloads.toLocaleString()}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!isTauri || isRunning || installingSlug === hit.slug}
                        onClick={() => void installMod(hit.slug)}
                      >
                        <Download size={13} /> {installingSlug === hit.slug ? 'Installing...' : 'Install'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
