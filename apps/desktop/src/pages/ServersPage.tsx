import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Globe, Play, RotateCw, Square, Terminal, Trash2, Wifi } from 'lucide-react';
import type {
  ServerDetailsView,
  ServerInstanceView,
  ServerPingResult,
  ServerPropertiesConfig,
} from '../types/ipc';
import { ServerStateBeacon } from '../components/VoxelEffects';

interface ServersPageProps {
  instances: ServerInstanceView[];
  isTauri: boolean;
  onRefresh: () => Promise<void>;
  onOpenWorlds: (id: string) => void;
  onOpenConsole: (instanceId: string) => void;
  onOpenCreate: () => void;
}

function statusPillClass(state: string): string {
  if (state === 'online') return 'ok';
  if (state === 'starting' || state === 'stopping' || state === 'preparing') return 'warn';
  if (state === 'failed') return 'err';
  return '';
}

export function ServersPage({
  instances,
  isTauri,
  onRefresh,
  onOpenWorlds,
  onOpenConsole,
  onOpenCreate,
}: ServersPageProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pingResult, setPingResult] = useState<Record<string, ServerPingResult>>({});
  const [editing, setEditing] = useState<ServerDetailsView | null>(null);
  const [editProps, setEditProps] = useState<ServerPropertiesConfig | null>(null);
  const [editRamMin, setEditRamMin] = useState(1024);
  const [editRamMax, setEditRamMax] = useState(3072);

  const runAction = async (id: string, label: string, fn: () => Promise<void>) => {
    if (!isTauri) return;
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(label);
      await onRefresh();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusyId(null);
    }
  };

  const openEditor = async (id: string) => {
    if (!isTauri) return;
    setError(null);
    try {
      const details = await invoke<ServerDetailsView>('get_server_details', { instanceId: id });
      setEditing(details);
      setEditProps(details.properties);
      setEditRamMin(details.instance.record.ramMinMb);
      setEditRamMax(details.instance.record.ramMaxMb);
    } catch (err) {
      setError(String(err));
    }
  };

  const saveEditor = async () => {
    if (!editing || !editProps) return;
    await runAction(
      editing.instance.record.id,
      'บันทึก server.properties และ RAM เรียบร้อย (สำรองไฟล์เดิมไว้ใน backups แล้ว)',
      async () => {
        await invoke('update_server_settings', {
          request: {
            instanceId: editing.instance.record.id,
            ramMinMb: editRamMin,
            ramMaxMb: editRamMax,
            properties: editProps,
          },
        });
        setEditing(null);
        setEditProps(null);
      }
    );
  };

  return (
    <div className="stack-gap">
      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">Error</span>
          <p className="card-sub" style={{ marginTop: 8, color: 'var(--text-primary)' }}>
            {error}
          </p>
        </div>
      )}
      {notice && (
        <div className="card" style={{ borderColor: 'rgba(46, 204, 113, 0.5)' }}>
          <span className="pill ok">Done</span>
          <p className="card-sub" style={{ marginTop: 8, color: 'var(--text-primary)' }}>
            {notice}
          </p>
        </div>
      )}

      {instances.length === 0 ? (
        <div className="card">
          <p className="card-title">ยังไม่มี Server Instance</p>
          <p className="card-sub" style={{ marginBottom: 12 }}>
            สร้าง Fabric 1.21.11 Server Instance แรกของคุณได้จากหน้า Create Server (ดึงเวอร์ชันจริงจาก Fabric Metadata API)
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenCreate}>
            สร้าง Server แรก
          </button>
        </div>
      ) : (
        instances.map((item) => {
          const rec = item.record;
          const rt = item.runtime;
          const isRunning = item.external || ['starting', 'online', 'stopping', 'preparing'].includes(rt.state);
          const ping = pingResult[rec.id];
          return (
            <div key={rec.id} className="card machine" data-power={rt.state}>
              <div className="page-header" style={{ marginBottom: 10 }}>
                <div>
                  <h3 style={{ margin: '0 0 4px' }}>{rec.name}</h3>
                  <p className="card-sub">
                    <strong>{rec.engine}</strong> · Minecraft <strong>{rec.minecraftVersion}</strong>
                    {rec.loaderVersion ? ` · Loader ${rec.loaderVersion}` : ''} · Port{' '}
                    <strong>{rec.port}</strong> · RAM {rec.ramMinMb}–{rec.ramMaxMb} MB
                  </p>
                </div>
                <div className="inline-actions">
                  <span className={`pill ${statusPillClass(rt.state)}`}>
                    <ServerStateBeacon state={rt.state} />
                    {rt.state.toUpperCase()}
                    {rt.pid ? ` (PID ${rt.pid})` : ''}
                  </span>
                  <span className={`pill ${item.eulaFileAccepted ? 'ok' : 'warn'}`}>
                    {item.eulaFileAccepted ? 'EULA Accepted' : 'EULA Pending'}
                  </span>
                  <span className={`pill ${item.portAvailable || isRunning ? 'ok' : 'err'}`}>
                    {isRunning ? 'พอร์ตเกม ' + rec.port : item.portAvailable ? 'พอร์ต ' + item.backendPort + ' ว่าง' : 'พอร์ต ' + item.backendPort + ' ถูกใช้อยู่' + (item.portOwnerPid ? ' · PID '+item.portOwnerPid : '')}
                  </span>
                </div>
              </div>

              {item.external && <p className="card-sub external-note">
                {rt.readinessDetected ? 'พบเซิร์ฟเวอร์ที่เปิดไว้ก่อนหน้านี้' : 'พบโปรเซสเดิม กำลังรอ Minecraft ตอบกลับ'} · Fabric :{item.backendPort}
                {item.backendPort !== rec.port ? ' ผ่าน Gate :'+rec.port : ''} · ดูบันทึกได้ใน Console
                <br/>หากต้องการควบคุมจากหน้าต่างนี้ ให้หยุดจากหน้าต่างเดิมหรือใช้ /stop ในเกมด้วยสิทธิ์ผู้ดูแล แล้วกด Start ที่นี่
              </p>}
              {!isRunning && !item.portAvailable && <p className="card-sub external-note">
                ยังยืนยันไม่ได้ว่าโปรแกรมที่ใช้พอร์ตนี้เป็นเซิร์ฟเวอร์นี้
                {rec.port===item.backendPort?' เลือกพอร์ตว่างใน Properties/RAM ก่อนเปิด':' ตรวจสอบการตั้งค่า Gate และ Fabric ก่อนเปิด'}
              </p>}
              {isRunning && !item.external && <p className="card-sub external-note">เซิร์ฟเวอร์ยังทำงานเมื่อย่อหน้าต่าง หยุดเซิร์ฟเวอร์ทั้งหมดก่อนออกจากแอป</p>}
              <details className="machine-path"><summary>โลก &nbsp; <strong>{rec.worldDir?.split(/[\\/]/).pop() || 'world'}</strong> · ที่เก็บไฟล์</summary>
                <code>{rec.workingDir}</code></details>

              <div className="inline-actions">
                {!item.eulaFileAccepted && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyId === rec.id}
                    onClick={() =>
                      void runAction(
                        rec.id,
                        `บันทึกการยอมรับ Minecraft EULA สำหรับ '${rec.name}' แล้ว`,
                        async () => {
                          await invoke('accept_server_eula', {
                            instanceId: rec.id,
                            accepted: true,
                          });
                        }
                      )
                    }
                  >
                    ยอมรับ Minecraft EULA (aka.ms/MinecraftEULA)
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyId === rec.id || isRunning || !item.portAvailable || !item.eulaFileAccepted}
                  onClick={() =>
                    void runAction(rec.id, `เริ่มเปิด '${rec.name}' แล้ว (ดูสถานะ Online ใน Console)`, async () => {
                      await invoke('start_server', { instanceId: rec.id });
                    })
                  }
                >
                  <Play size={14} /> Start
                </button>

                <button
                  type="button"
                  className="btn"
                  disabled={busyId === rec.id || !isRunning || item.external}
                  onClick={() =>
                    void runAction(rec.id, `หยุด '${rec.name}' อย่างถูกต้องแล้ว`, async () => {
                      await invoke('stop_server', { instanceId: rec.id });
                    })
                  }
                >
                  <Square size={14} /> Stop
                </button>

                <button
                  type="button"
                  className="btn"
                  disabled={busyId === rec.id || !isRunning || item.external}
                  onClick={() =>
                    void runAction(rec.id, `รีสตาร์ต '${rec.name}' เรียบร้อย`, async () => {
                      await invoke('restart_server', { instanceId: rec.id });
                    })
                  }
                >
                  <RotateCw size={14} /> Restart
                </button>

                {(rt.state === 'stopping' || rt.state === 'starting') && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busyId === rec.id}
                    onClick={() =>
                      void runAction(rec.id, `Force Stop '${rec.name}' สำเร็จ`, async () => {
                        await invoke('force_stop_server', { instanceId: rec.id });
                      })
                    }
                  >
                    Force Stop (Fallback)
                  </button>
                )}

                <button type="button" className="btn" onClick={() => onOpenWorlds(rec.id)}>
                  <Globe size={14} /> จัดการโลก
                </button>
                <button type="button" className="btn" onClick={() => onOpenConsole(rec.id)}>
                  <Terminal size={14} /> Console
                </button>

                <button
                  type="button"
                  className="btn"
                  disabled={busyId === rec.id}
                  onClick={() =>
                    void runAction(rec.id, `Ping Localhost พอร์ต ${rec.port} เสร็จแล้ว`, async () => {
                      const res = await invoke<ServerPingResult>('ping_local_server', {
                        instanceId: rec.id,
                      });
                      setPingResult((prev) => ({ ...prev, [rec.id]: res }));
                    })
                  }
                >
                  <Wifi size={14} /> Ping Local
                </button>

                <button
                  type="button"
                  className="btn"
                  disabled={isRunning || busyId === rec.id}
                  onClick={() => void openEditor(rec.id)}
                >
                  ตั้งค่า Properties/RAM
                </button>

                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={isRunning || busyId === rec.id}
                  onClick={() =>
                    void runAction(
                      rec.id,
                      `ลบรายการ '${rec.name}' ออกจากรายการแล้ว (ไฟล์โลกบนดิสก์ยังอยู่ครบ)`,
                      async () => {
                        await invoke('delete_server_instance_record', { instanceId: rec.id });
                      }
                    )
                  }
                >
                  <Trash2 size={14} /> Remove Record
                </button>
              </div>

              {ping && (
                <p className="card-sub" style={{ marginTop: 10 }}>
                  Local Ping (127.0.0.1:{rec.port}):{' '}
                  {ping.online ? (
                    <span className="pill ok">
                      Online · {ping.latencyMs ?? '?'} ms · {ping.versionName ?? 'Unknown'} ·{' '}
                      {ping.playersOnline ?? 0}/{ping.playersMax ?? 0} players
                    </span>
                  ) : (
                    <span className="pill warn">Unreachable: {ping.error ?? 'offline'}</span>
                  )}
                </p>
              )}

              {rt.lastError && (
                <p className="card-sub" style={{ marginTop: 8, color: 'var(--danger)' }}>
                  Last error: {rt.lastError}
                </p>
              )}
            </div>
          );
        })
      )}

      {editing && editProps && (
        <div className="card">
          <p className="card-title">แก้ไขการตั้งค่า: {editing.instance.record.name}</p>
          <p className="card-sub" style={{ marginBottom: 12 }}>
            ระบบจะสำรองไฟล์ <code>server.properties</code> เดิมไว้ในโฟลเดอร์ <code>backups</code> ก่อนบันทึกทุกครั้ง
          </p>
          <div className="form-grid">
            <div className="field">
              <label>MOTD</label>
              <input
                value={editProps.motd}
                onChange={(e) => setEditProps({ ...editProps, motd: e.target.value })}
              />
            </div>
            <div className="field">
              <label>{editing.instance.backendPort !== editing.instance.record.port ? 'พอร์ตภายใน Gate (เข้าเล่น :' + editing.instance.record.port + ')' : 'Server Port'}</label>
              <input
                type="number"
                disabled={editing.instance.backendPort !== editing.instance.record.port}
                value={editProps.serverPort}
                onChange={(e) => setEditProps({ ...editProps, serverPort: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Max Players</label>
              <input
                type="number"
                value={editProps.maxPlayers}
                onChange={(e) => setEditProps({ ...editProps, maxPlayers: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>View Distance (2–32)</label>
              <input
                type="number"
                value={editProps.viewDistance}
                onChange={(e) => setEditProps({ ...editProps, viewDistance: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Simulation Distance (2–32)</label>
              <input
                type="number"
                value={editProps.simulationDistance}
                onChange={(e) =>
                  setEditProps({ ...editProps, simulationDistance: Number(e.target.value) })
                }
              />
            </div>
            <div className="field">
              <label>RAM Min (MB)</label>
              <input
                type="number"
                value={editRamMin}
                onChange={(e) => setEditRamMin(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>RAM Max (MB)</label>
              <input
                type="number"
                value={editRamMax}
                onChange={(e) => setEditRamMax(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Online Mode (แนะนำ true)</label>
              <select
                value={String(editProps.onlineMode)}
                onChange={(e) => setEditProps({ ...editProps, onlineMode: e.target.value === 'true' })}
              >
                <option value="true">true (ปลอดภัย — แนะนำ)</option>
                <option value="false">false</option>
              </select>
            </div>
            <div className="field">
              <label>Whitelist</label>
              <select
                value={String(editProps.whiteList)}
                onChange={(e) => setEditProps({ ...editProps, whiteList: e.target.value === 'true' })}
              >
                <option value="true">true (แนะนำ)</option>
                <option value="false">false</option>
              </select>
            </div>
          </div>
          <div className="inline-actions" style={{ marginTop: 14 }}>
            <button type="button" className="btn btn-primary" onClick={() => void saveEditor()}>
              บันทึก (พร้อมสำรองไฟล์เดิม)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setEditing(null);
                setEditProps(null);
              }}
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
