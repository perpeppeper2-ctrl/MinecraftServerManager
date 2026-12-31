import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Copy, Download, Globe, Play, RefreshCw, Smartphone, Square } from 'lucide-react';
import type {
  E4mcStatus,
  InstalledComponentResult,
  MinekubeGateStatus,
  MobileCrossplayInfo,
  PortwarpStatus,
  ServerInstanceView,
} from '../types/ipc';

interface MobileCrossplayPageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

export function MobileCrossplayPage({
  instances,
  selectedId,
  isTauri,
  onSelectId,
}: MobileCrossplayPageProps) {
  const [info, setInfo] = useState<MobileCrossplayInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [geyserBusy, setGeyserBusy] = useState(false);
  const [pinggyBusy, setPinggyBusy] = useState(false);
  const [gateBusy, setGateBusy] = useState(false);
  const [e4mcBusy, setE4mcBusy] = useState(false);
  const [whitelistBusy, setWhitelistBusy] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [portwarpBusy, setPortwarpBusy] = useState(false);
  const [setupBusy, setSetupBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedServer = instances.find((i) => i.record.id === selectedId);
  const isRunning = selectedServer
    ? ['starting', 'online', 'stopping', 'preparing'].includes(selectedServer.runtime.state)
    : false;

  const loadInfo = useCallback(async () => {
    if (!isTauri || !selectedId) {
      setInfo(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<MobileCrossplayInfo>('get_mobile_crossplay_info', {
        instanceId: selectedId,
      });
      setInfo(res);
      if (res.minekubeEndpoint) {
        setDomainInput((prev) => (prev ? prev : res.minekubeEndpoint ?? ''));
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [isTauri, selectedId]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const installCrossplay = async () => {
    if (!isTauri || !selectedId) return;
    setInstalling(true);
    setError(null);
    setNotice(null);
    try {
      const installed = await invoke<string[]>('enable_mobile_crossplay', {
        instanceId: selectedId,
      });
      setNotice(`ติดตั้งเรียบร้อย (ตรวจ SHA-256 แล้ว): ${installed.join(' · ')}`);
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setInstalling(false);
    }
  };

  const toggleGeyserStandalone = async () => {
    if (!isTauri || !selectedId || !info) return;
    setGeyserBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (info.geyserStandaloneRunning) {
        await invoke<boolean>('stop_geyser_standalone', { instanceId: selectedId });
        setNotice('หยุด Geyser-Standalone แล้ว');
      } else {
        const pid = await invoke<number | null>('start_geyser_standalone', {
          instanceId: selectedId,
        });
        setNotice(pid ? `เปิด Geyser-Standalone แล้ว (PID ${pid})` : 'ไม่พบไฟล์ Geyser-Standalone.jar');
      }
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setGeyserBusy(false);
    }
  };

  const togglePinggyTunnel = async () => {
    if (!isTauri || !selectedId || !info) return;
    setPinggyBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (info.pinggyRunning) {
        await invoke<boolean>('stop_pinggy_tunnel');
        setNotice('หยุด Pinggy Java Tunnel แล้ว');
      } else {
        const res = await invoke<{ running: boolean; pid: number | null; address: string | null }>(
          'start_pinggy_tunnel',
          { instanceId: selectedId },
        );
        setNotice(
          res.address
            ? `เปิด Pinggy Java แล้ว: ${res.address} (รอบละ 60 นาที)`
            : 'เริ่ม Pinggy แล้ว แต่ยังไม่พบที่อยู่ (กดรีเฟรชอีกครั้งในไม่กี่วินาที)',
        );
      }
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setPinggyBusy(false);
    }
  };

  const toggleE4mcbiat = async () => {
    if (!isTauri || !selectedId || !info) return;
    setE4mcBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (info.e4mcRunning) {
        await invoke<boolean>('stop_e4mcbiat');
        setNotice('หยุด e4mcbiat แล้ว');
      } else {
        const res = await invoke<E4mcStatus>('start_e4mcbiat', {
          instanceId: selectedId,
        });
        setNotice(
          res.domain
            ? `เปิด e4mcbiat แล้ว: ${res.domain} (QUIC สิงคโปร์)`
            : 'เริ่ม e4mcbiat แล้ว (กดรีเฟรชเพื่อดูโดเมนล่าสุด)',
        );
      }
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setE4mcBusy(false);
    }
  };

  const toggleWhitelist = async () => {
    if (!isTauri || !selectedId || !info) return;
    setWhitelistBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = !info.whitelistEnabled;
      await invoke<boolean>('set_server_whitelist_enabled', {
        instanceId: selectedId,
        enabled: next,
      });
      setNotice(
        next
          ? 'เปิด Whitelist แล้ว (เฉพาะรายชื่อที่อนุญาตเข้าได้ · หากเซิร์ฟเวอร์เปิดอยู่จะมีผลทันที)'
          : 'ปิด Whitelist แล้ว (ใครรู้โดเมนก็เข้าเล่นได้)',
      );
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setWhitelistBusy(false);
    }
  };

  const saveLockedDomain = async () => {
    if (!isTauri || !domainInput.trim()) return;
    setGateBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoke<MinekubeGateStatus>('set_minekube_connect_name', {
        name: domainInput.trim(),
      });
      setNotice(
        res.endpoint
          ? `ล็อกโดเมน Minekube Connect แล้ว: ${res.endpoint}.play.minekube.net`
          : 'บันทึกชื่อโดเมนแล้ว',
      );
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setGateBusy(false);
    }
  };

  const toggleMinekubeConnect = async () => {
    if (!isTauri || !info) return;
    setGateBusy(true);
    setError(null);
    setNotice(null);
    try {
      const nextEnabled = !info.minekubeConnectEnabled;
      const res = await invoke<MinekubeGateStatus>('set_minekube_connect_enabled', {
        enabled: nextEnabled,
      });
      setNotice(
        nextEnabled
          ? res.javaAddress
            ? `เปิด Minekube Connect แล้ว: ${res.javaAddress}`
            : 'เปิด Minekube Connect แล้ว (กดรีเฟรชเพื่อดูที่อยู่ล่าสุด)'
          : 'ปิด Minekube Connect แล้ว (Gate ยังทำงานต่อสำหรับพอร์ตภายใน)',
      );
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setGateBusy(false);
    }
  };

  const toggleMinekubeGateProcess = async () => {
    if (!isTauri || !info) return;
    setGateBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (info.minekubeRunning) {
        await invoke<boolean>('stop_minekube_gate');
        setNotice('หยุด Minekube Gate แล้ว');
      } else {
        const res = await invoke<MinekubeGateStatus>('start_minekube_gate');
        setNotice(
          res.javaAddress
            ? `เปิด Minekube Gate แล้ว: ${res.javaAddress}`
            : `เปิด Minekube Gate แล้ว (PID ${res.pid ?? '—'})`,
        );
      }
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setGateBusy(false);
    }
  };

  const loginPortwarp = async () => {
    if (!isTauri) return;
    setPortwarpBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoke<PortwarpStatus>('start_portwarp_login');
      if (res.loggedIn) {
        setNotice('ล็อกอิน Portwarp สำเร็จแล้ว');
      } else if (res.loginCode || res.loginUrl) {
        setNotice(
          `กรุณาอนุมัติในเบราว์เซอร์: ${res.loginUrl ?? 'portwarp.com'}${res.loginCode ? ` (รหัส ${res.loginCode})` : ''}`,
        );
      } else {
        setNotice('เริ่มขั้นตอนล็อกอิน Portwarp แล้ว (กดรีเฟรชหลังอนุมัติในเบราว์เซอร์)');
      }
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setPortwarpBusy(false);
    }
  };

  const togglePortwarpTunnels = async () => {
    if (!isTauri || !info) return;
    setPortwarpBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (info.portwarpRunning) {
        await invoke<PortwarpStatus>('stop_portwarp_tunnels');
        setNotice('หยุด Portwarp Tunnel แล้ว');
      } else {
        await invoke<PortwarpStatus>('start_portwarp_tunnels');
        setNotice('เปิด Portwarp Tunnel ทั้งหมดแล้ว');
      }
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setPortwarpBusy(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`คัดลอก ${label} แล้ว`);
    } catch {
      setError('ไม่สามารถคัดลอกลงคลิปบอร์ดได้อัตโนมัติ');
    }
  };

  const installComponent = async (
    kind: 'java21' | 'e4mcbiat' | 'minekube-gate' | 'geyser-standalone',
  ) => {
    if (!isTauri) return;
    setSetupBusy(kind);
    setError(null);
    setNotice(null);
    try {
      let res: InstalledComponentResult;
      if (kind === 'java21') {
        res = await invoke<InstalledComponentResult>('install_portable_java21');
      } else if (kind === 'e4mcbiat') {
        res = await invoke<InstalledComponentResult>('install_e4mcbiat');
      } else if (kind === 'minekube-gate') {
        res = await invoke<InstalledComponentResult>('install_minekube_gate', {
          instanceId: selectedId || null,
        });
      } else {
        if (!selectedId) {
          setError('กรุณาสร้างหรือเลือก Server Instance ก่อนติดตั้ง Geyser-Standalone');
          return;
        }
        res = await invoke<InstalledComponentResult>('install_geyser_standalone', {
          instanceId: selectedId,
        });
      }
      setNotice(`${res.note} (v${res.version}, sha256=${res.sha256.slice(0, 12)}...)`);
      await loadInfo();
    } catch (err) {
      setError(String(err));
    } finally {
      setSetupBusy(null);
    }
  };

  const lanIp = info?.lanIps[0] ?? null;
  const playitBedrockDisplay = info?.playitBedrockHost
    ? `${info.playitBedrockHost}:${info.bedrockPort}`
    : null;

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label>เลือก Fabric Server Instance</label>
            <select aria-label="Select Fabric server instance" value={selectedId} onChange={(e) => onSelectId(e.target.value)}>
              {instances.length === 0 && <option value="">ไม่มี Server Instance</option>}
              {instances.map((i) => (
                <option key={i.record.id} value={i.record.id}>
                  {i.record.name} (MC {i.record.minecraftVersion})
                </option>
              ))}
            </select>
          </div>
          <div className="inline-actions">
            <button
              type="button"
              className="btn"
              disabled={!isTauri || loading}
              onClick={() => void loadInfo()}
            >
              <RefreshCw size={14} /> {loading ? 'กำลังตรวจ...' : 'รีเฟรช'}
            </button>
            {info?.geyserStandaloneInstalled && (
              <button
                type="button"
                className={`btn ${info.geyserStandaloneRunning ? 'btn-danger' : 'btn-primary'}`}
                disabled={!isTauri || geyserBusy}
                onClick={() => void toggleGeyserStandalone()}
              >
                {info.geyserStandaloneRunning ? <Square size={13} /> : <Play size={13} />}{' '}
                {info.geyserStandaloneRunning ? 'หยุด Geyser' : 'เปิด Geyser'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!isTauri || !selectedId || isRunning || installing}
              onClick={() => void installCrossplay()}
            >
              <Download size={14} />{' '}
              {installing ? 'กำลังติดตั้ง Geyser/Floodgate...' : 'ติดตั้ง Mod รองรับมือถือ (Modrinth)'}
            </button>
          </div>
        </div>
        {isRunning && (
          <p className="card-sub" style={{ marginTop: 8, color: 'var(--amber)' }}>
            เซิร์ฟเวอร์กำลังเปิดอยู่ — กรุณาหยุด Server ก่อนติดตั้ง Mod สำหรับมือถือ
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

      <div className="card">
        <p className="card-title">ติดตั้งอัตโนมัติสำหรับเครื่องใหม่ (ดึงจากแหล่งทางการ + ตรวจ SHA-256)</p>
        <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn"
            disabled={!isTauri || setupBusy !== null}
            onClick={() => void installComponent('java21')}
          >
            <Download size={13} />{' '}
            {setupBusy === 'java21' ? 'กำลังโหลด Java 21...' : 'ติดตั้ง Java 21 (Portable)'}
          </button>
          <button
            type="button"
            className={`btn ${info?.e4mcInstalled ? '' : 'btn-primary'}`}
            disabled={!isTauri || setupBusy !== null}
            onClick={() => void installComponent('e4mcbiat')}
          >
            <Download size={13} />{' '}
            {setupBusy === 'e4mcbiat'
              ? 'กำลังโหลด e4mcbiat...'
              : info?.e4mcInstalled
                ? 'อัปเดต e4mcbiat'
                : 'ติดตั้ง e4mcbiat'}
          </button>
          <button
            type="button"
            className={`btn ${info?.minekubeInstalled ? '' : 'btn-primary'}`}
            disabled={!isTauri || setupBusy !== null}
            onClick={() => void installComponent('minekube-gate')}
          >
            <Download size={13} />{' '}
            {setupBusy === 'minekube-gate'
              ? 'กำลังโหลด Minekube Gate...'
              : info?.minekubeInstalled
                ? 'อัปเดต Minekube Gate'
                : 'ติดตั้ง Minekube Gate'}
          </button>
          <button
            type="button"
            className={`btn ${info?.geyserStandaloneInstalled ? '' : 'btn-primary'}`}
            disabled={!isTauri || !selectedId || setupBusy !== null}
            onClick={() => void installComponent('geyser-standalone')}
          >
            <Download size={13} />{' '}
            {setupBusy === 'geyser-standalone'
              ? 'กำลังโหลด Geyser...'
              : info?.geyserStandaloneInstalled
                ? 'อัปเดต Geyser-Standalone'
                : 'ติดตั้ง Geyser-Standalone'}
          </button>
        </div>
        <p className="card-sub" style={{ marginTop: 8 }}>
          สำหรับผู้ที่ดาวน์โหลดแอปไปลงเครื่องเปล่า: กดติดตั้ง Java 21, e4mcbiat และ Gate ได้ทันที · สร้าง/เลือก Server Instance ก่อนเพื่อติดตั้ง Geyser-Standalone · ฝั่งผู้เล่นเพียงลง Launcher (เช่น Prism Launcher) หรือ Minecraft Bedrock
        </p>
      </div>

      {info && (
        <>
          <div className="grid">
            <div className="card">
              <p className="card-title">
                <Smartphone size={15} />
                Mobile Crossplay Status
              </p>
              <p className="card-value">
                <span className={`pill ${info.readyForMobile ? 'ok' : 'warn'}`}>
                  {info.readyForMobile ? 'Ready for Bedrock' : 'Missing Components'}
                </span>
              </p>
              <p className="card-sub">
                Geyser:{' '}
                <strong>
                  {info.geyserStandaloneInstalled
                    ? info.geyserStandaloneRunning
                      ? `Standalone On (PID ${info.geyserStandalonePid ?? '—'})`
                      : 'Standalone Off'
                    : info.geyserInstalled
                      ? 'Fabric Mod ✓'
                      : '—'}
                </strong>{' '}
                · Floodgate: <strong>{info.floodgateInstalled ? '✓' : '—'}</strong>
                {info.geyserSignalingMode ? ` · Signaling: ${info.geyserSignalingMode}` : ''}
              </p>
            </div>

            <div className="card">
              <p className="card-title">
                <Globe size={15} />
                External Access (นอก Wi-Fi)
              </p>
              <p className="card-value" style={{ fontSize: 16 }}>
                <span
                  className={`pill ${info.e4mcRunning ? 'ok' : 'warn'}`}
                  style={{ marginRight: 6 }}
                >
                  e4mc {info.e4mcRunning ? 'Online (QUIC SG)' : info.e4mcInstalled ? 'Stopped' : 'Missing'}
                </span>
                <span
                  className={`pill ${info.minekubeRunning && info.minekubeConnectEnabled ? 'ok' : 'warn'}`}
                  style={{ marginRight: 6 }}
                >
                  Minekube{' '}
                  {info.minekubeRunning && info.minekubeConnectEnabled
                    ? 'Online (Unlimited)'
                    : info.minekubeInstalled
                      ? info.minekubeRunning
                        ? 'Local Only'
                        : 'Stopped'
                      : 'Missing'}
                </span>
                <span
                  className={`pill ${info.portwarpRunning ? 'ok' : 'warn'}`}
                  style={{ marginRight: 6 }}
                >
                  Portwarp{' '}
                  {info.portwarpRunning
                    ? 'Online (Unlimited)'
                    : info.portwarpLoggedIn
                      ? 'Ready'
                      : info.portwarpInstalled
                        ? 'Login Needed'
                        : 'Missing'}
                </span>
                <span className={`pill ${info.playitRunning ? 'ok' : 'warn'}`} style={{ marginRight: 6 }}>
                  playit.gg {info.playitRunning ? 'Online' : info.playitInstalled ? 'Stopped' : 'Missing'}
                </span>
                <span className={`pill ${info.pinggyRunning ? 'ok' : 'warn'}`} style={{ marginRight: 6 }}>
                  Pinggy {info.pinggyRunning ? 'Online (60m)' : 'Off'}
                </span>
                <span className={`pill ${info.tailscaleIp ? 'ok' : 'warn'}`}>
                  Tailscale {info.tailscaleIp ? 'Connected' : 'Offline'}
                </span>
              </p>
              <p className="card-sub">
                Java Port: <code>{info.javaPort}</code> · Bedrock Port: <code>{info.bedrockPort}</code>
              </p>
            </div>
          </div>

          <div className="grid">
            <div className="card">
              <p className="card-title">การเข้าถึง (Whitelist เปิด / ปิด)</p>
              <div className="inline-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span className={`pill ${info.whitelistEnabled ? 'ok' : 'warn'}`}>
                  {info.whitelistEnabled ? 'เปิดอยู่ (เฉพาะรายชื่อ)' : 'ปิดอยู่ (ใครก็เข้าได้)'}
                </span>
                <button
                  type="button"
                  className={`btn ${info.whitelistEnabled ? 'btn-danger' : 'btn-primary'}`}
                  disabled={!isTauri || whitelistBusy}
                  onClick={() => void toggleWhitelist()}
                >
                  {whitelistBusy
                    ? 'กำลังบันทึก...'
                    : info.whitelistEnabled
                      ? 'ปิด Whitelist'
                      : 'เปิด Whitelist'}
                </button>
              </div>
              <p className="card-sub" style={{ marginTop: 8 }}>
                แก้ไข <code>white-list</code> และ <code>enforce-whitelist</code> อัตโนมัติ (สำรองไฟล์เดิมก่อนแก้ทุกครั้ง) · หากเปิดเซิร์ฟเวอร์ผ่านแอปจะมีผลทันที ถ้าเปิดแยกภายนอกให้รีสตาร์ท Server
              </p>
            </div>

            <div className="card">
              <p className="card-title">ล็อกชื่อโดเมน Minekube Connect</p>
              <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span className={`pill ${info.minekubeDomainLocked ? 'ok' : 'warn'}`}>
                  {info.minekubeDomainLocked ? 'ล็อกแล้ว' : 'สุ่มอัตโนมัติ'}
                </span>
                <input
                  type="text"
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="your-server-name"
                  style={{ flex: 1, minWidth: 150, padding: '6px 10px', borderRadius: 6, background: '#0d1114', color: '#e8eef0', border: '1px solid #2b343b' }}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  disabled={!isTauri || gateBusy || !info.minekubeInstalled}
                  onClick={() => void saveLockedDomain()}
                >
                  ล็อกชื่อ
                </button>
              </div>
              <p className="card-sub" style={{ marginTop: 8 }}>
                ผลลัพธ์: <code>{(domainInput || info.minekubeEndpoint || 'name') + '.play.minekube.net'}</code> · หมายเหตุ: <strong>e4mcbiat</strong> แบบฟรีจะสุ่มโดเมนใหม่ทุกรอบที่เปิดปิด
              </p>
            </div>
          </div>

          <div className="card table-wrap">
            <p className="card-title">ที่อยู่สำหรับเข้าเล่น (ทั้งมือถือและ PC)</p>
            <table>
              <thead>
                <tr>
                  <th>ช่องทาง</th>
                  <th>มือถือ / Bedrock (พอร์ต {info.bedrockPort})</th>
                  <th>PC / Java</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>e4mcbiat (QUIC สิงคโปร์ ★)</strong>
                    <div className="card-sub">แนะนำสำหรับ Java · ปิง ~36 ms · ไม่ตัด 60 นาที</div>
                  </td>
                  <td>
                    <span className="card-sub">เฉพาะฝั่ง Java (ใช้ Minekube/playit สำหรับมือถือ)</span>
                  </td>
                  <td>
                    <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {info.e4mcDomain ? (
                        <>
                          <code>{info.e4mcDomain}</code>
                          <button aria-label="คัดลอก e4mcbiat Java Domain" title="คัดลอก e4mcbiat Java Domain"
                            type="button"
                            className="btn"
                            style={{ padding: '4px 8px' }}
                            onClick={() => void copyText(info.e4mcDomain!, 'e4mcbiat Java Domain')}
                          >
                            <Copy size={12} />
                          </button>
                        </>
                      ) : (
                        <span className="card-sub">
                          {info.e4mcInstalled
                            ? info.e4mcRunning
                              ? `กำลังทำงาน (PID ${info.e4mcPid ?? '—'}) · กดรีเฟรช`
                              : 'ปิดอยู่'
                            : 'ยังไม่ได้ติดตั้ง e4mcbiat'}
                        </span>
                      )}
                      {info.e4mcInstalled && (
                        <button
                          type="button"
                          className={`btn ${info.e4mcRunning ? 'btn-danger' : 'btn-primary'}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          disabled={!isTauri || e4mcBusy}
                          onClick={() => void toggleE4mcbiat()}
                        >
                          {info.e4mcRunning ? <Square size={11} /> : <Play size={11} />}{' '}
                          {e4mcBusy ? 'กำลังดำเนินการ...' : info.e4mcRunning ? 'หยุด e4mc' : 'เปิด e4mc'}
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`pill ${info.e4mcRunning ? 'ok' : 'warn'}`}>
                      {info.e4mcRunning ? 'Online' : info.e4mcInstalled ? 'Stopped' : 'Missing'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Minekube Connect (Gate)</strong>
                    <div className="card-sub">ฟรีถาวร ไม่จำกัดเวลา · Java + Bedrock</div>
                  </td>
                  <td>
                    {info.minekubeBedrockAddress ? (
                      <div className="inline-actions">
                        <code>{info.minekubeBedrockAddress}</code>
                        <button aria-label="คัดลอก Minekube Bedrock Address" title="คัดลอก Minekube Bedrock Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() =>
                            void copyText(info.minekubeBedrockAddress!, 'Minekube Bedrock Address')
                          }
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">
                        {info.minekubeInstalled ? 'ปิด Connect อยู่' : 'ยังไม่ได้ติดตั้ง Gate'}
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {info.minekubeJavaAddress ? (
                        <>
                          <code>{info.minekubeJavaAddress}</code>
                          <button aria-label="คัดลอก Minekube Java Address" title="คัดลอก Minekube Java Address"
                            type="button"
                            className="btn"
                            style={{ padding: '4px 8px' }}
                            onClick={() =>
                              void copyText(info.minekubeJavaAddress!, 'Minekube Java Address')
                            }
                          >
                            <Copy size={12} />
                          </button>
                        </>
                      ) : (
                        <span className="card-sub">
                          {info.minekubeInstalled
                            ? info.minekubeRunning
                              ? 'Gate รันอยู่ (Connect ปิด)'
                              : 'Gate ปิดอยู่'
                            : 'ยังไม่ได้ติดตั้ง Gate'}
                        </span>
                      )}
                      {info.minekubeInstalled && (
                        <>
                          <button
                            type="button"
                            className={`btn ${info.minekubeConnectEnabled ? 'btn-danger' : 'btn-primary'}`}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            disabled={!isTauri || gateBusy}
                            onClick={() => void toggleMinekubeConnect()}
                          >
                            {gateBusy
                              ? 'กำลังดำเนินการ...'
                              : info.minekubeConnectEnabled
                                ? 'ปิด Connect'
                                : 'เปิด Connect'}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            disabled={!isTauri || gateBusy}
                            onClick={() => void toggleMinekubeGateProcess()}
                          >
                            {info.minekubeRunning ? <Square size={11} /> : <Play size={11} />}{' '}
                            {info.minekubeRunning ? 'หยุด Gate' : 'เริ่ม Gate'}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`pill ${info.minekubeRunning && info.minekubeConnectEnabled ? 'ok' : 'warn'}`}
                    >
                      {info.minekubeRunning && info.minekubeConnectEnabled
                        ? 'Online'
                        : info.minekubeRunning
                          ? 'Local'
                          : 'Offline'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Portwarp (Free)</strong>
                    <div className="card-sub">ฟรีถาวร ไม่จำกัดเวลา · TCP/UDP (CLI v0.4.0)</div>
                  </td>
                  <td>
                    {info.portwarpTunnels.filter((t) => t.protocol.includes('UDP')).length > 0 ? (
                      info.portwarpTunnels
                        .filter((t) => t.protocol.includes('UDP'))
                        .map((t) => (
                          <div key={`${t.name}-${t.address}`} className="inline-actions" style={{ marginBottom: 4 }}>
                            <code>{t.address || t.name}</code>
                            {t.address && (
                              <button aria-label="คัดลอก Portwarp UDP Address" title="คัดลอก Portwarp UDP Address"
                                type="button"
                                className="btn"
                                style={{ padding: '4px 8px' }}
                                onClick={() => void copyText(t.address, 'Portwarp UDP Address')}
                              >
                                <Copy size={12} />
                              </button>
                            )}
                          </div>
                        ))
                    ) : (
                      <span className="card-sub">
                        {info.portwarpLoggedIn ? 'ยังไม่มี UDP Tunnel' : 'รอการล็อกอิน'}
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {info.portwarpTunnels
                        .filter((t) => t.protocol.includes('TCP'))
                        .map((t) => (
                          <div key={`${t.name}-${t.address}`} className="inline-actions">
                            <code>{t.address || t.name}</code>
                            {t.address && (
                              <button aria-label="คัดลอก Portwarp TCP Address" title="คัดลอก Portwarp TCP Address"
                                type="button"
                                className="btn"
                                style={{ padding: '4px 8px' }}
                                onClick={() => void copyText(t.address, 'Portwarp TCP Address')}
                              >
                                <Copy size={12} />
                              </button>
                            )}
                          </div>
                        ))}
                      {!info.portwarpLoggedIn && (
                        <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                          {info.portwarpLoginCode && (
                            <span className="pill warn">รหัส: {info.portwarpLoginCode}</span>
                          )}
                          {info.portwarpLoginUrl && (
                            <code style={{ fontSize: 11 }}>{info.portwarpLoginUrl}</code>
                          )}
                          {info.portwarpInstalled && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: '4px 10px', fontSize: 12 }}
                              disabled={!isTauri || portwarpBusy}
                              onClick={() => void loginPortwarp()}
                            >
                              {portwarpBusy ? 'กำลังเปิด...' : 'ล็อกอิน Portwarp'}
                            </button>
                          )}
                        </div>
                      )}
                      {info.portwarpLoggedIn && (
                        <button
                          type="button"
                          className={`btn ${info.portwarpRunning ? 'btn-danger' : 'btn-primary'}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          disabled={!isTauri || portwarpBusy}
                          onClick={() => void togglePortwarpTunnels()}
                        >
                          {info.portwarpRunning ? <Square size={11} /> : <Play size={11} />}{' '}
                          {portwarpBusy
                            ? 'กำลังดำเนินการ...'
                            : info.portwarpRunning
                              ? 'หยุด Portwarp'
                              : 'เปิด Portwarp'}
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`pill ${info.portwarpRunning ? 'ok' : 'warn'}`}>
                      {info.portwarpRunning
                        ? 'Online'
                        : info.portwarpLoggedIn
                          ? 'Ready'
                          : info.portwarpInstalled
                            ? 'Login'
                            : 'Missing'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>playit.gg</strong>
                    <div className="card-sub">นอก Wi-Fi (ไม่ต้องลงแอปเสริม)</div>
                  </td>
                  <td>
                    {playitBedrockDisplay ? (
                      <div className="inline-actions">
                        <code>{playitBedrockDisplay}</code>
                        <button aria-label="คัดลอก playit Bedrock Address" title="คัดลอก playit Bedrock Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() => void copyText(playitBedrockDisplay, 'playit Bedrock Address')}
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">ยังไม่พบ Tunnel พอร์ต {info.bedrockPort}</span>
                    )}
                  </td>
                  <td>
                    {info.playitJavaAddress ? (
                      <div className="inline-actions">
                        <code>{info.playitJavaAddress}</code>
                        <button aria-label="คัดลอก playit Java Address" title="คัดลอก playit Java Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() => void copyText(info.playitJavaAddress!, 'playit Java Address')}
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">ยังไม่พบ Tunnel พอร์ต {info.javaPort}</span>
                    )}
                  </td>
                  <td>
                    <span className={`pill ${info.playitRunning && (info.playitJavaAddress || info.playitBedrockHost) ? 'ok' : 'warn'}`}>
                      {info.playitRunning ? (info.playitJavaAddress || info.playitBedrockHost ? 'Online' : 'No Tunnels') : 'Offline'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Pinggy (Java สำรอง)</strong>
                    <div className="card-sub">นอก Wi-Fi ฟรี (ไม่ต้องลงแอป, รอบละ 60 นาที)</div>
                  </td>
                  <td>
                    <span className="card-sub">เฉพาะฝั่ง Java</span>
                  </td>
                  <td>
                    <div className="inline-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {info.pinggyJavaAddress ? (
                        <>
                          <code>{info.pinggyJavaAddress}</code>
                          <button aria-label="คัดลอก Pinggy Java Address" title="คัดลอก Pinggy Java Address"
                            type="button"
                            className="btn"
                            style={{ padding: '4px 8px' }}
                            onClick={() => void copyText(info.pinggyJavaAddress!, 'Pinggy Java Address')}
                          >
                            <Copy size={12} />
                          </button>
                        </>
                      ) : info.pinggyRunning ? (
                        <span className="card-sub">กำลังทำงาน (PID {info.pinggyPid ?? '—'}) · กดเปิดใหม่หากสร้างจากภายนอก</span>
                      ) : (
                        <span className="card-sub">ปิดอยู่</span>
                      )}
                      <button
                        type="button"
                        className={`btn ${info.pinggyRunning ? 'btn-danger' : 'btn-primary'}`}
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        disabled={!isTauri || pinggyBusy}
                        onClick={() => void togglePinggyTunnel()}
                      >
                        {info.pinggyRunning ? <Square size={11} /> : <Play size={11} />}{' '}
                        {pinggyBusy ? 'กำลังดำเนินการ...' : info.pinggyRunning ? 'หยุด Pinggy' : 'เปิด Pinggy'}
                      </button>
                    </div>
                  </td>
                  <td>
                    <span className={`pill ${info.pinggyRunning ? 'ok' : 'warn'}`}>
                      {info.pinggyRunning ? 'Online (60m)' : 'Offline'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Tailscale</strong>
                    <div className="card-sub">ส่วนตัว / เพื่อนสนิท (ต้องลง Tailscale)</div>
                  </td>
                  <td>
                    {info.tailscaleIp ? (
                      <div className="inline-actions">
                        <code>{`${info.tailscaleIp}:${info.bedrockPort}`}</code>
                        <button aria-label="คัดลอก Tailscale Bedrock Address" title="คัดลอก Tailscale Bedrock Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() =>
                            void copyText(`${info.tailscaleIp}:${info.bedrockPort}`, 'Tailscale Bedrock Address')
                          }
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">ยังไม่ได้เชื่อม Tailscale</span>
                    )}
                  </td>
                  <td>
                    {info.tailscaleIp ? (
                      <div className="inline-actions">
                        <code>{`${info.tailscaleIp}:${info.javaPort}`}</code>
                        <button aria-label="คัดลอก Tailscale Java Address" title="คัดลอก Tailscale Java Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() =>
                            void copyText(`${info.tailscaleIp}:${info.javaPort}`, 'Tailscale Java Address')
                          }
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">ยังไม่ได้เชื่อม Tailscale</span>
                    )}
                  </td>
                  <td>
                    <span className={`pill ${info.tailscaleIp ? 'ok' : 'warn'}`}>
                      {info.tailscaleIp ? 'Connected' : 'Offline'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>LAN / Wi-Fi</strong>
                    <div className="card-sub">เครือข่ายบ้านเดียวกัน</div>
                  </td>
                  <td>
                    {lanIp ? (
                      <div className="inline-actions">
                        <code>{`${lanIp}:${info.bedrockPort}`}</code>
                        <button aria-label="คัดลอก LAN Bedrock Address" title="คัดลอก LAN Bedrock Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() => void copyText(`${lanIp}:${info.bedrockPort}`, 'LAN Bedrock Address')}
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">ไม่พบ LAN IP</span>
                    )}
                  </td>
                  <td>
                    {lanIp ? (
                      <div className="inline-actions">
                        <code>{`${lanIp}:${info.javaPort}`}</code>
                        <button aria-label="คัดลอก LAN Java Address" title="คัดลอก LAN Java Address"
                          type="button"
                          className="btn"
                          style={{ padding: '4px 8px' }}
                          onClick={() => void copyText(`${lanIp}:${info.javaPort}`, 'LAN Java Address')}
                        >
                          <Copy size={12} />
                        </button>
                      </div>
                    ) : (
                      <span className="card-sub">ไม่พบ LAN IP</span>
                    )}
                  </td>
                  <td>
                    <span className={`pill ${lanIp ? 'ok' : 'warn'}`}>{lanIp ? 'Local Ready' : 'Unknown'}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="card">
            <p className="card-title">ขั้นตอนเชื่อมจาก Minecraft มือถือ (iOS / Android Bedrock)</p>
            <ol className="card-sub" style={{ paddingLeft: 18, lineHeight: 1.8, color: 'var(--text-primary)' }}>
              <li>เปิด Minecraft บนมือถือ เข้าเมนู <strong>Play → Servers → Add Server</strong></li>
              <li>
                ใส่ Server Address ตามช่องทางด้านบน (เช่น <code>{info.playitBedrockHost ?? info.tailscaleIp ?? lanIp ?? '<IP>'}</code>) และ Port:{' '}
                <code>{info.bedrockPort}</code>
              </li>
              <li>
                หากตั้ง <code>white-list=true</code> ให้เพิ่มชื่อผู้เล่นมือถือผ่าน Console ด้วย{' '}
                <code>fwhitelist add &lt;XboxGamertag&gt;</code>
              </li>
            </ol>
            <p className="card-sub" style={{ marginTop: 8 }}>
              ตำแหน่งไฟล์ตั้งค่า Geyser: <code>{info.geyserConfigPath}</code>
            </p>
            <ul className="card-sub" style={{ paddingLeft: 18, marginTop: 8, lineHeight: 1.7 }}>
              {info.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>

          <div className="card">
            <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
              <p className="card-title" style={{ marginBottom: 0 }}>
                คำสั่งเปิด Windows Firewall (รันเองแบบ Administrator เท่านั้น)
              </p>
              <button
                type="button"
                className="btn"
                onClick={() => void copyText(info.firewallCommand, 'คำสั่ง Firewall')}
              >
                <Copy size={13} /> คัดลอกคำสั่ง
              </button>
            </div>
            <pre
              tabIndex={0}
              style={{
                marginTop: 10,
                padding: 12,
                borderRadius: 8,
                background: '#0d1114',
                color: '#d8e3e8',
                overflowX: 'auto',
                fontSize: 12,
              }}
            >
              {info.firewallCommand}
            </pre>
          </div>
        </>
      )}
    </div>
  );
}
