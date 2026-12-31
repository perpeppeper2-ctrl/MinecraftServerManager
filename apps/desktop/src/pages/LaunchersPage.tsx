import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Copy, FolderOpen, Play, RefreshCw } from 'lucide-react';
import type { LaunchCommandSpec, LauncherScanResponse, ServerInstanceView, ServerPingResult } from '../types/ipc';

interface LaunchersPageProps {
  servers: ServerInstanceView[];
  isTauri: boolean;
}

export function LaunchersPage({ servers, isTauri }: LaunchersPageProps) {
  const [data, setData] = useState<LauncherScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [chosenId, setChosenId] = useState('');
  const [joining, setJoining] = useState(false);
  const target = servers.find(s => s.record.id === chosenId) ?? servers.find(s => s.runtime.state === 'online') ?? servers[0];
  const selectedServerPort = target?.record.port;
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scan = useCallback(async () => {
    if (!isTauri) return;
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<LauncherScanResponse>('scan_launchers');
      setData(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [isTauri]);

  useEffect(() => {
    void scan();
  }, [scan]);

  const launchPrism = async (externalId: string, directConnect: boolean) => {
    if (!isTauri) return;
    setError(null);
    setNotice(null);
    const addr = directConnect && selectedServerPort ? `127.0.0.1:${selectedServerPort}` : null;
    try {
      if (directConnect) {
        if (!target || joining) return;
        setJoining(true);
        const instanceId = target.record.id;
        const current = await invoke<ServerInstanceView[]>('list_server_instances');
        const server = current.find(s => s.record.id === instanceId);
        if (!server || server.record.port !== selectedServerPort) throw new Error('ข้อมูลพอร์ตเปลี่ยน กรุณาเลือกเซิร์ฟเวอร์อีกครั้ง');
        let state = server.runtime.state;
        if (state === 'offline' || state === 'failed') {
          if (!server.eulaFileAccepted) throw new Error('กรุณาตรวจและยอมรับ EULA ใน Server Manager ก่อน');
          if (!server.portAvailable) throw new Error('พอร์ตถูกใช้งานอยู่ ตรวจสอบที่ Server Manager ก่อนเข้าเกม');
          setNotice('กำลังเปิด ' + server.record.name + ' และรอให้โลกพร้อม…');
          await invoke('start_server', { instanceId });
          state = 'starting';
        }
        if (state === 'stopping') throw new Error('กำลังหยุดเซิร์ฟเวอร์ กรุณารอ');
        let ready = false;
        const deadline = Date.now() + 120000;
        while (Date.now() < deadline) {
          const list = await invoke<ServerInstanceView[]>('list_server_instances');
          const runtime = list.find(s => s.record.id === instanceId)?.runtime;
          if (!runtime || ['offline','failed','stopping'].includes(runtime.state)) {
            throw new Error(runtime?.lastError || 'เปิดเซิร์ฟเวอร์ไม่สำเร็จ ตรวจสอบหน้า Console');
          }
          if (runtime.state === 'online' && (await invoke<ServerPingResult>('ping_local_server', { instanceId })).online) {
            ready = true;
            break;
          }
          await new Promise(resolve => setTimeout(resolve, 1500));
        }
        if (!ready) throw new Error('เซิร์ฟเวอร์ยังไม่ตอบที่พอร์ต ' + selectedServerPort + ' ตรวจสอบ Gate และ Console');
      }
      const spec = await invoke<LaunchCommandSpec>('launch_prism_client', {
        externalId,
        serverAddress: addr,
      });
      setNotice(`เปิด Prism Launcher แล้ว: ${spec.displayCommand}`);
    } catch (err) {
      setNotice(null);
      setError(String(err));
    } finally { setJoining(false); }
  };

  const openDir = async (dir: string) => {
    try {
      await invoke('open_folder_in_explorer', { path: dir });
    } catch (err) {
      setError(String(err));
    }
  };

  const copyHint = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('คัดลอกคำสั่งแล้ว');
    } catch {
      setNotice(text);
    }
  };

  const prismInstances = data?.instances.filter((i) => i.launcherId === 'prism-launcher') ?? [];

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="card-title">Universal Launcher Integration (ULI)</p>
            <p className="card-sub">
              ตรวจจับ Launcher ในเครื่องแบบ Read-only และเปิดเกมผ่าน CLI ทางการ (ไม่อ่าน <code>accounts.json</code> หรือโทเคน)
            </p>
          </div>
          <button type="button" className="btn btn-primary" disabled={!isTauri || loading} onClick={() => void scan()}>
            <RefreshCw size={14} /> {loading ? 'กำลังสแกน...' : 'สแกน Launcher ใหม่'}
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
        {data?.launchers.map((l) => (
          <div key={l.adapterId} className="card">
            <div className="inline-actions" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <strong>{l.displayName}</strong>
              <span className={`pill ${l.detected ? 'ok' : 'warn'}`}>
                {l.detected ? (l.version ? `v${l.version}` : 'Detected') : 'Not Found'}
              </span>
            </div>
            <p className="card-sub">{l.notes}</p>
            {l.executablePath && (
              <p className="card-sub" style={{ marginTop: 6 }}>
                Exe: <code>{l.executablePath}</code>
              </p>
            )}
            <div className="inline-actions" style={{ marginTop: 10 }}>
              {l.dataDir && (
                <button type="button" className="btn" onClick={() => void openDir(l.dataDir!)}>
                  <FolderOpen size={14} /> เปิดโฟลเดอร์
                </button>
              )}
              {l.manualLaunchHint && (
                <button type="button" className="btn" onClick={() => void copyHint(l.manualLaunchHint!)}>
                  <Copy size={14} /> คัดลอกคำสั่ง CLI
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="card table-wrap">
        <div className="inline-actions" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <p className="card-title" style={{ margin: 0 }}>
            Prism Launcher Instances ({prismInstances.length})
          </p>
          {servers.length > 0 && (
            <div className="inline-actions">
              <span className="card-sub">เชื่อมต่อตรงไปที่:</span>
              <select
                aria-label="เลือกเซิร์ฟเวอร์ที่จะเข้าร่วม"
                value={target?.record.id}
                disabled={joining}
                onChange={(e) => setChosenId(e.target.value)}
                style={{
                  padding: '5px 8px',
                  borderRadius: 6,
                  border: '1px solid #2f3c44',
                  background: '#0f1315',
                  color: '#e8eef0',
                }}
              >
                {servers.map((s) => (
                  <option key={s.record.id} value={s.record.id}>
                    {s.record.name} (:{s.record.port}) · {s.runtime.state}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {prismInstances.length === 0 ? (
          <p className="card-sub">ไม่พบ Instance ของ Prism Launcher</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Instance</th>
                <th>Minecraft</th>
                <th>Loader</th>
                <th>Mods (.jar)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {prismInstances.map((inst) => (
                <tr key={inst.externalId}>
                  <td>{inst.name}</td>
                  <td>{inst.minecraftVersion ?? 'Unknown'}</td>
                  <td>
                    {inst.loader ?? 'vanilla'}
                    {inst.loaderVersion ? ` ${inst.loaderVersion}` : ''}
                  </td>
                  <td>{inst.modCount}</td>
                  <td>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={!isTauri}
                        onClick={() => void launchPrism(inst.externalId, false)}
                      >
                        <Play size={13} /> Launch
                      </button>
                      {servers.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!isTauri || joining || !target}
                          onClick={() => void launchPrism(inst.externalId, true)}
                        >
                          <Play size={13} /> {joining ? 'กำลังตรวจ…' : (target?.runtime.state === 'online' ? 'Join' : 'เปิดเซิร์ฟเวอร์ + Join')} :{selectedServerPort}
                        </button>
                      )}
                      {inst.instanceDir && (
                        <button
                          type="button"
                          className="btn"
                          aria-label={`เปิดโฟลเดอร์ ${inst.name}`}
                          title={`เปิดโฟลเดอร์ ${inst.name}`}
                          onClick={() => void openDir(inst.instanceDir!)}
                        >
                          <FolderOpen size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.compatibility.length > 0 && (
        <div className="card table-wrap">
          <p className="card-title">Compatibility Check (Client vs Server)</p>
          <table>
            <thead>
              <tr>
                <th>Client Instance</th>
                <th>Server</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.compatibility.map((c) => (
                <tr key={`${c.launcherInstanceId}-${c.serverInstanceId}`}>
                  <td>{c.launcherInstanceName}</td>
                  <td>{c.serverName}</td>
                  <td>
                    <span
                      className={`pill ${
                        c.status === 'compatible'
                          ? 'ok'
                          : c.status === 'warning'
                            ? 'warn'
                            : c.status === 'incompatible'
                              ? 'err'
                              : ''
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td>{c.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
