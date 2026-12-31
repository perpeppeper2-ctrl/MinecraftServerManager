import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Download, FolderOpen, RefreshCw, Search } from 'lucide-react';
import type { InstalledModInfo, ModrinthSearchHit, ServerInstanceView } from '../types/ipc';

const bundled: Record<string, string> = {
  'fabricproxy-lite': '/mod-logos/fabricproxy-lite.webp',
  floodgate: '/mod-logos/floodgate.webp',
};

export function ModLogo({ name, source }: { name: string; source?: string | null }) {
  const [broken, setBroken] = useState<string>();
  if (source && source !== broken) {
    return (
      <img
        className="mod-logo"
        width={46}
        height={46}
        src={source}
        alt={'โลโก้ ' + name}
        referrerPolicy="no-referrer"
        onError={() => setBroken(source)}
      />
    );
  }
  return (
    <span className="mod-logo initials" title="ไม่มีรูปโลโก้" aria-label={'ไม่มีรูปโลโก้ ' + name}>
      {name
        .split(/[-_ ]+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase() || '?'}
    </span>
  );
}

interface ModsPageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

export function ModsPage({ instances, selectedId, isTauri, onSelectId }: ModsPageProps) {
  const [mods, setMods] = useState<InstalledModInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [catalog, setCatalog] = useState(false);
  const [searched, setSearched] = useState(false);
  const [query, setQuery] = useState('lithium');
  const [searchResults, setSearchResults] = useState<ModrinthSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedServer = instances.find((i) => i.record.id === selectedId);
  const isRunning = selectedServer
    ? selectedServer.external ||
      ['starting', 'online', 'stopping', 'preparing'].includes(selectedServer.runtime.state)
    : false;

  const loadMods = useCallback(
    async (installed?: { filename: string; url: string }) => {
      if (!isTauri || !selectedId) {
        setMods([]);
        return;
      }
      setError(null);
      try {
        setScanning(true);
        const res = await invoke<InstalledModInfo[]>('list_instance_mods', { instanceId: selectedId });
        const match = installed && res.find((m) => m.fileName === installed.filename);
        if (match?.sha256 && installed) {
          try {
            localStorage.setItem('mod-logo:' + match.sha256, installed.url);
          } catch {
            /* Cache is optional. */
          }
        }
        setMods(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setScanning(false);
      }
    },
    [isTauri, selectedId],
  );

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
    setSearched(false);
    setSearchResults([]);
    setError(null);
    try {
      const hits = await invoke<ModrinthSearchHit[]>('search_fabric_mods_online', {
        query,
        minecraftVersion: selectedServer.record.minecraftVersion,
      });
      setSearchResults(hits);
      setSearched(true);
    } catch (err) {
      setError(String(err));
    } finally {
      setSearching(false);
    }
  };

  const downloadMod = async (hit: ModrinthSearchHit) => {
    if (!selectedServer || installingSlug) return;
    setInstallingSlug(hit.slug);
    setError(null);
    setNotice(null);
    try {
      const path = await invoke<string>('save_catalog_pack', {
        kind: 'mod',
        version: selectedServer.record.minecraftVersion,
        project: hit.projectId,
        prism: null,
      });
      setNotice('ดาวน์โหลดและตรวจไฟล์แล้ว • ' + path);
    } catch (e) {
      setError(String(e));
    } finally {
      setInstallingSlug(null);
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
      const url = searchResults.find((hit) => hit.slug === slug)?.iconUrl;
      await loadMods(url ? { filename: res.slice(0, res.lastIndexOf(' (v')), url } : undefined);
      setCatalog(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setInstallingSlug(null);
    }
  };

  return (
    <div className="stack-gap mod-library">
      <div className="card">
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label htmlFor="mod-server">เซิร์ฟเวอร์ Fabric</label>
            <select id="mod-server" value={selectedId} onChange={(e) => onSelectId(e.target.value)}>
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
                className="btn"
                onClick={() =>
                  void invoke('open_pack_folder', {
                    kind: 'mod',
                    version: selectedServer.record.minecraftVersion,
                    prism: null,
                  }).catch((e) => setError(String(e)))
                }
              >
                <FolderOpen size={14} /> คลังดาวน์โหลด
              </button>
            )}
            {selectedServer && (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void invoke('open_folder_in_explorer', { path: selectedServer.record.modsDir })
                }
              >
                <FolderOpen size={14} /> เปิดโฟลเดอร์ mods
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={!isTauri || scanning}
              onClick={() => void loadMods()}
            >
              <RefreshCw size={14} /> รีเฟรช
            </button>
          </div>
        </div>
        {isRunning && (
          <p className="card-sub" style={{ marginTop: 8, color: 'var(--amber)' }}>
            ดาวน์โหลดม็อดลงคลังได้ทันที • หยุดเซิร์ฟเวอร์ก่อนเปิด ปิด หรือติดตั้งม็อด
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="card shelf-message" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">{error}</span>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="card shelf-message"
          style={{ borderColor: 'rgba(46, 204, 113, 0.5)' }}
        >
          <span className="pill ok">{notice}</span>
        </div>
      )}

      <section className="card table-wrap">
        <div className="mod-switch">
          <button className="btn" aria-pressed={!catalog} onClick={() => setCatalog(false)}>
            ติดตั้งแล้ว ({mods.length})
          </button>
          <button className="btn" aria-pressed={catalog} onClick={() => setCatalog(true)}>
            <Search size={15} />
            ค้นหาใน Modrinth
          </button>
        </div>
        {!catalog &&
          (scanning ? (
            <p role="status">กำลังอ่านไฟล์ม็อด…</p>
          ) : mods.length === 0 ? (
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
                      <div className="mod-identity">
                        <ModLogo
                          source={
                            m.iconData || bundled[m.modId] || localStorage.getItem('mod-logo:' + m.sha256)
                          }
                          name={m.name}
                        />
                        <div>
                          <strong>{m.name}</strong>
                          <div className="card-sub">
                            {m.modId} · {m.fileName}
                          </div>
                          {m.compatibilityWarning && (
                            <span className="pill warn" style={{ marginTop: 4 }}>
                              {m.compatibilityWarning}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>{m.version}</td>
                    <td>{m.environment === '*' ? 'Both' : m.environment}</td>
                    <td>
                      <code title={m.sha256}>{m.sha256.slice(0, 12)}…</code>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn ${m.enabled ? '' : 'btn-primary'}`}
                        disabled={!isTauri || isRunning}
                        onClick={() => void toggleMod(m.fileName, !m.enabled)}
                      >
                        {m.enabled ? 'ปิดม็อด' : 'เปิดม็อด'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        {catalog && (
          <>
            <label className="card-title" htmlFor="mod-query">
              ชื่อม็อดที่รองรับ Fabric {selectedServer?.record.minecraftVersion}
            </label>
            <div className="inline-actions" style={{ marginBottom: 12 }}>
              <input
                id="mod-query"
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

            {searched && searchResults.length === 0 && <p role="status">ไม่พบม็อดที่ตรงกับคำค้นและรุ่นเซิร์ฟเวอร์นี้</p>}
            {searchResults.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Author</th>
                      <th>Server/Client</th>
                      <th>Downloads</th>
                      <th>ดาวน์โหลด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {searchResults.map((hit) => (
                      <tr key={hit.projectId}>
                        <td>
                          <div className="mod-identity">
                            <ModLogo source={hit.iconUrl} name={hit.title} />
                            <div>
                              <strong>{hit.title}</strong>
                              <div className="card-sub">{hit.description}</div>
                            </div>
                          </div>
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
                            disabled={!isTauri || installingSlug !== null}
                            onClick={() => void downloadMod(hit)}
                          >
                            <Download size={13} />{' '}
                            {installingSlug === hit.slug ? 'กำลังตรวจไฟล์…' : 'ดาวน์โหลด JAR'}
                          </button>
                          {!isRunning && (
                            <button
                              className="btn"
                              disabled={!isTauri || installingSlug !== null}
                              onClick={() => void installMod(hit.slug)}
                            >
                              ติดตั้ง
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
