import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { RefreshCw } from 'lucide-react';
import type { MonitoringSnapshotResponse } from '../types/ipc';

interface MonitoringPageProps {
  isTauri: boolean;
}

function Sparkline({
  values,
  max,
  color,
}: {
  values: number[];
  max: number;
  color: string;
}) {
  if (values.length < 2) {
    return <p className="card-sub">เก็บตัวอย่างเพิ่มอย่างน้อย 2 จุดเพื่อแสดงกราฟ</p>;
  }
  const w = 320;
  const h = 64;
  const safeMax = Math.max(max, 1);
  const points = values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * w;
      const y = h - Math.min(v / safeMax, 1) * (h - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', marginTop: 8 }}>
      <polyline fill="none" stroke={color} strokeWidth="2.2" points={points} />
    </svg>
  );
}

export function MonitoringPage({ isTauri }: MonitoringPageProps) {
  const [data, setData] = useState<MonitoringSnapshotResponse | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sample = useCallback(async () => {
    if (!isTauri) return;
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<MonitoringSnapshotResponse>('collect_monitoring_snapshot');
      setData(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [isTauri]);

  useEffect(() => {
    void sample();
  }, [sample]);

  useEffect(() => {
    if (!isTauri || !autoRefresh) return;
    const timer = window.setInterval(() => void sample(), 5000);
    return () => window.clearInterval(timer);
  }, [isTauri, autoRefresh, sample]);

  const cpuSeries = data?.history.map((h) => h.cpuPercent ?? 0) ?? [];
  const ramSeries = data?.history.map((h) => (h.ramUsedMb ?? 0) / 1024) ?? [];
  const totalRamGb = data ? data.sampled.system.totalRamMb / 1024 : 16;

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="card-title">Lightweight Performance Monitoring (GT 730 Friendly SVG)</p>
            <p className="card-sub">วัด CPU แบบ 2-sample จริง, RAM, โปรเซส Java และจำนวนผู้เล่นผ่าน Local SLP Ping (บันทึกลง SQLite สูงสุด 240 จุด)</p>
          </div>
          <div className="inline-actions">
            <label className="card-sub" style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Auto-sample ทุก 5 วินาที
            </label>
            <button type="button" className="btn btn-primary" disabled={!isTauri || loading} onClick={() => void sample()}>
              <RefreshCw size={14} /> {loading ? 'กำลังวัด...' : 'วัดค่าตอนนี้'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">{error}</span>
        </div>
      )}

      <div className="grid">
        <div className="card">
          <p className="card-title">CPU Usage (Real 2-Sample)</p>
          <p className="card-value">
            {data?.sampled.system.cpuUsagePercent != null
              ? `${data.sampled.system.cpuUsagePercent}%`
              : '—'}
          </p>
          <Sparkline values={cpuSeries} max={100} color="var(--emerald)" />
        </div>

        <div className="card">
          <p className="card-title">RAM Usage</p>
          <p className="card-value">
            {data
              ? `${(data.sampled.system.usedRamMb / 1024).toFixed(1)} / ${totalRamGb.toFixed(1)} GB`
              : '—'}
          </p>
          <Sparkline values={ramSeries} max={totalRamGb} color="var(--amber)" />
        </div>

        <div className="card">
          <p className="card-title">Local SLP Players</p>
          <p className="card-value">{data?.onlinePlayers != null ? `${data.onlinePlayers} online` : 'Offline'}</p>
          <p className="card-sub">วัดจาก Localhost TCP Ping จริง</p>
        </div>
      </div>

      <div className="card table-wrap">
        <p className="card-title">Java Processes ({data?.sampled.javaProcesses.length ?? 0})</p>
        {!data || data.sampled.javaProcesses.length === 0 ? (
          <p className="card-sub">ไม่พบโปรเซส Java ที่กำลังทำงาน</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>PID</th>
                <th>Process</th>
                <th>CPU %</th>
                <th>Memory (MB)</th>
              </tr>
            </thead>
            <tbody>
              {data.sampled.javaProcesses.map((p) => (
                <tr key={p.pid}>
                  <td>{p.pid}</td>
                  <td>{p.name}</td>
                  <td>{p.cpuPercent.toFixed(1)}%</td>
                  <td>{p.memoryMb} MB</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
