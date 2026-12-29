import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import type { RemoteStatusResponse } from '../types/ipc';

interface RemoteDevicesPageProps {
  isTauri: boolean;
}

export function RemoteDevicesPage({ isTauri }: RemoteDevicesPageProps) {
  const [status, setStatus] = useState<RemoteStatusResponse | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [nodeId, setNodeId] = useState('');
  const [role, setRole] = useState<'viewer' | 'operator'>('viewer');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri) return;
    setError(null);
    try {
      const res = await invoke<RemoteStatusResponse>('get_remote_status');
      setStatus(res);
    } catch (err) {
      setError(String(err));
    }
  }, [isTauri]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleRemote = async (enabled: boolean) => {
    setError(null);
    setNotice(null);
    try {
      await invoke<boolean>('set_remote_enabled', { enabled });
      setNotice(`อัปเดตสถานะ Remote Mode เป็น ${enabled ? 'Enabled (Tailscale Private)' : 'Disabled (ปลอดภัย)'} แล้ว`);
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const addDevice = async () => {
    if (!deviceName.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await invoke('add_remote_device_record', {
        deviceName,
        tailscaleNodeId: nodeId.trim() || null,
        role,
      });
      setDeviceName('');
      setNodeId('');
      setNotice('เพิ่มรายการอุปกรณ์ที่อนุญาตในฐานข้อมูลแล้ว');
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const revoke = async (id: string) => {
    setError(null);
    try {
      await invoke('revoke_remote_device_record', { deviceId: id });
      setNotice('เพิกถอนสิทธิ์อุปกรณ์เรียบร้อยแล้ว');
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="stack-gap">
      <div className="card" style={{ borderColor: 'rgba(46, 204, 113, 0.35)' }}>
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="card-title">
              <ShieldAlert size={13} style={{ marginRight: 6 }} />
              Tailscale Private Network Only
            </p>
            <p className="card-sub">{status?.securityNote}</p>
          </div>
          <button type="button" className="btn" disabled={!isTauri} onClick={() => void load()}>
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
          <p className="card-title">Tailscale CLI Status</p>
          <p className="card-value">
            <span className={`pill ${status?.tailscaleInstalled ? 'ok' : 'warn'}`}>
              {status?.tailscaleInstalled ? 'Installed' : 'Not Installed'}
            </span>
          </p>
          <p className="card-sub">
            {status?.tailscaleInstalled
              ? `Version: ${status.tailscaleVersion ?? '—'} · IP: ${status.tailscaleIp ?? 'ยังไม่ได้เชื่อมต่อ'}`
              : 'ติดตั้ง Tailscale เพิ่มเติมได้ภายหลังหากต้องการเข้าควบคุมจากมือถือ/เครื่องอื่นแบบส่วนตัว'}
          </p>
        </div>

        <div className="card">
          <p className="card-title">Remote Access Toggle</p>
          <p className="card-value">{status?.remoteEnabled ? 'Enabled' : 'Disabled (Default)'}</p>
          <div className="inline-actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className={`btn ${status?.remoteEnabled ? 'btn-danger' : 'btn-primary'}`}
              disabled={!isTauri}
              onClick={() => void toggleRemote(!status?.remoteEnabled)}
            >
              {status?.remoteEnabled ? 'ปิด Remote Mode' : 'เปิด Remote Mode (Private)'}
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <p className="card-title">ลงทะเบียนอุปกรณ์ที่เชื่อถือได้ (Local Registry)</p>
        <div className="form-grid">
          <div className="field">
            <label>ชื่ออุปกรณ์</label>
            <input
              placeholder="เช่น My Phone"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Tailscale Node ID / IP (ไม่บังคับ)</label>
            <input
              placeholder="เช่น 100.x.y.z"
              value={nodeId}
              onChange={(e) => setNodeId(e.target.value)}
            />
          </div>
          <div className="field">
            <label>สิทธิ์ (Role)</label>
            <select value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'operator')}>
              <option value="viewer">Viewer (ดูอย่างเดียว)</option>
              <option value="operator">Operator (สั่งงานพื้นฐาน)</option>
            </select>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 12 }}
          disabled={!isTauri || !deviceName.trim()}
          onClick={() => void addDevice()}
        >
          <Plus size={14} /> เพิ่มอุปกรณ์
        </button>
      </div>

      <div className="card table-wrap">
        <p className="card-title">Paired Devices ({status?.devices.length ?? 0})</p>
        {!status || status.devices.length === 0 ? (
          <p className="card-sub">ยังไม่มีอุปกรณ์ที่ลงทะเบียนไว้</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Device</th>
                <th>Node / IP</th>
                <th>Role</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {status.devices.map((d) => (
                <tr key={d.id}>
                  <td>{d.deviceName}</td>
                  <td>{d.tailscaleNodeId ?? '—'}</td>
                  <td>{d.role}</td>
                  <td>
                    <span className={`pill ${d.revoked ? 'err' : 'ok'}`}>
                      {d.revoked ? 'Revoked' : 'Active'}
                    </span>
                  </td>
                  <td>
                    {!d.revoked && (
                      <button type="button" className="btn btn-danger" onClick={() => void revoke(d.id)}>
                        Revoke
                      </button>
                    )}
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
