import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { ServerDetailsView, ServerInstanceView } from '../types/ipc';

interface PlayersPageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

export function PlayersPage({
  instances,
  selectedId,
  isTauri,
  onSelectId,
}: PlayersPageProps) {
  const [details, setDetails] = useState<ServerDetailsView | null>(null);
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri || !selectedId) {
      setDetails(null);
      return;
    }
    setError(null);
    try {
      const res = await invoke<ServerDetailsView>('get_server_details', {
        instanceId: selectedId,
      });
      setDetails(res);
    } catch (err) {
      setError(String(err));
    }
  }, [isTauri, selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: 'add' | 'remove', targetUser: string) => {
    if (!isTauri || !selectedId) return;
    setError(null);
    setNotice(null);
    try {
      const sent = await invoke<string>('manage_whitelist_player', {
        instanceId: selectedId,
        username: targetUser,
        action,
      });
      setNotice(`ส่งคำสั่ง "${sent}" เรียบร้อยแล้ว`);
      setUsername('');
      window.setTimeout(() => void load(), 800);
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="field" style={{ maxWidth: 320 }}>
          <label>เลือก Server</label>
          <select aria-label="Select server" value={selectedId} onChange={(e) => onSelectId(e.target.value)}>
            {instances.length === 0 && <option value="">ไม่มี Server Instance</option>}
            {instances.map((i) => (
              <option key={i.record.id} value={i.record.id}>
                {i.record.name} (:{i.record.port})
              </option>
            ))}
          </select>
        </div>
        {details && (
          <div className="inline-actions" style={{ marginTop: 10 }}>
            <span className={`pill ${details.properties.onlineMode ? 'ok' : 'warn'}`}>
              online-mode: {String(details.properties.onlineMode)}
            </span>
            <span className={`pill ${details.properties.whiteList ? 'ok' : 'warn'}`}>
              white-list: {String(details.properties.whiteList)}
            </span>
            <span className="pill">
              สถานะ: {details.instance.runtime.state.toUpperCase()}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">Notice</span>
          <p className="card-sub" style={{ marginTop: 8, color: 'var(--text-primary)' }}>
            {error}
          </p>
        </div>
      )}
      {notice && (
        <div className="card" style={{ borderColor: 'rgba(46, 204, 113, 0.5)' }}>
          <span className="pill ok">{notice}</span>
        </div>
      )}

      {details && (
        <>
          <div className="card">
            <p className="card-title">เพิ่มผู้เล่นเข้า Whitelist (ต้องเปิด Server Online เพื่อตรวจ UUID แท้)</p>
            <div className="inline-actions">
              <input
                style={{
                  width: 240,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid #2f3c44',
                  background: '#0f1315',
                  color: '#e8eef0',
                }}
                placeholder="ชื่อผู้เล่น Minecraft (3–16 ตัว)"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={!username.trim() || details.instance.external}
                onClick={() => void act('add', username)}
              >
                เพิ่มเข้า Whitelist
              </button>
              <button type="button" className="btn" onClick={() => void load()}>
                รีเฟรชรายการ
              </button>
            </div>
          </div>

          <div className="card table-wrap">
            <p className="card-title">whitelist.json ({details.whitelist.length})</p>
            {details.whitelist.length === 0 ? (
              <p className="card-sub">ยังไม่มีรายชื่อผู้เล่นใน whitelist.json</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>UUID</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {details.whitelist.map((p) => (
                    <tr key={p.uuid}>
                      <td>{p.name}</td>
                      <td>
                        <code>{p.uuid}</code>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={details.instance.external}
                          onClick={() => void act('remove', p.name)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card table-wrap">
            <p className="card-title">ops.json ({details.ops.length})</p>
            {details.ops.length === 0 ? (
              <p className="card-sub">ยังไม่มี Operator ใน ops.json</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Level</th>
                    <th>UUID</th>
                  </tr>
                </thead>
                <tbody>
                  {details.ops.map((op) => (
                    <tr key={op.uuid}>
                      <td>{op.name}</td>
                      <td>{op.level}</td>
                      <td>
                        <code>{op.uuid}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
