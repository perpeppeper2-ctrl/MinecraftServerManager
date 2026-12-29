import { useCallback, useEffect, useState } from 'react';

type Tab = 'host' | 'console' | 'connect' | 'setup';

interface ConsoleEntry {
  id: number;
  level: 'info' | 'warn' | 'error';
  text: string;
  ts: string;
}

interface HostStatus {
  state: 'offline' | 'starting' | 'online' | 'stopping' | 'failed';
  pid: number | null;
  javaFound: boolean;
  javaVersion: string | null;
  serverJarExists: boolean;
  eulaAccepted: boolean;
  minecraftVersion: string;
  loaderVersion: string | null;
  ramMinMb: number;
  ramMaxMb: number;
  totalRamMb: number;
  freeRamMb: number;
  javaPort: number;
  bedrockPort: number;
  lanIps: string[];
  crossplayMods: {
    fabricApi: boolean;
    geyser: boolean;
    floodgate: boolean;
  };
  lastError: string | null;
  workDir: string;
}

const DEFAULT_AGENT = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8787';

export function App() {
  const [tab, setTab] = useState<Tab>('host');
  const [agentUrl, setAgentUrl] = useState(() => localStorage.getItem('mc_mobile_agent') || DEFAULT_AGENT);
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [logs, setLogs] = useState<ConsoleEntry[]>([]);
  const [lastLogId, setLastLogId] = useState(0);
  const [command, setCommand] = useState('');
  const [mcVersion, setMcVersion] = useState('1.21.11');
  const [ramMaxMb, setRamMaxMb] = useState(1536);
  const [playerName, setPlayerName] = useState('');
  const [isBedrockPlayer, setIsBedrockPlayer] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apiBase = agentUrl.trim().replace(/\/+$/, '');

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/status`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as HostStatus;
      setStatus(data);
      setError(null);
    } catch {
      setStatus(null);
      setError('ยังไม่ได้เชื่อมต่อ Mobile Host Agent (เปิดผ่าน Termux บนมือถือ หรือดูแท็บ Setup)');
    }
  }, [apiBase]);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/console?after=${lastLogId}`);
      if (!res.ok) return;
      const data = (await res.json()) as { lines: ConsoleEntry[] };
      if (data.lines.length > 0) {
        setLogs((prev) => [...prev, ...data.lines].slice(-250));
        setLastLogId(data.lines[data.lines.length - 1].id);
      }
    } catch {
      // keep silent during background polling
    }
  }, [apiBase, lastLogId]);

  useEffect(() => {
    void fetchStatus();
    const timer = window.setInterval(() => {
      void fetchStatus();
      if (tab === 'console') void fetchLogs();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [fetchStatus, fetchLogs, tab]);

  const runPost = async (path: string, body: Record<string, unknown>, label: string) => {
    setBusy(path);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`${apiBase}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setNotice(data.message || label);
      await fetchStatus();
      if (tab === 'console') await fetchLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const isRunning = status?.state === 'starting' || status?.state === 'online' || status?.state === 'stopping';
  const primaryIp = status?.lanIps[0] ?? '<IP มือถือ>';
  const crossplayReady = Boolean(
    status?.crossplayMods.fabricApi && status?.crossplayMods.geyser && status?.crossplayMods.floodgate
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>MC Mobile Server Host</h1>
          <small>โหมดเปลี่ยนมือถือเป็นเซิร์ฟเวอร์ Minecraft</small>
        </div>
        <span className={`pill ${status?.state === 'online' ? 'ok' : isRunning ? 'warn' : status ? '' : 'err'}`}>
          {status ? status.state.toUpperCase() : 'AGENT OFF'}
        </span>
      </header>

      <main className="content">
        {notice && (
          <div className="card" style={{ borderColor: 'rgba(60,179,87,0.5)' }}>
            <span className="pill ok">{notice}</span>
          </div>
        )}
        {error && (
          <div className="card" style={{ borderColor: 'rgba(224,97,85,0.5)' }}>
            <p className="muted" style={{ color: '#ffb3aa' }}>{error}</p>
          </div>
        )}

        {tab === 'host' && (
          <>
            <div className="card">
              <h2>สถานะเครื่องมือถือ (จริงจาก Agent)</h2>
              <div className="grid-2" style={{ marginTop: 10 }}>
                <div className="stat">
                  <label>Java 21</label>
                  <strong>{status ? (status.javaFound ? 'Ready' : 'Missing') : '—'}</strong>
                </div>
                <div className="stat">
                  <label>RAM ว่าง / ทั้งหมด</label>
                  <strong>
                    {status
                      ? `${Math.round(status.freeRamMb)} / ${Math.round(status.totalRamMb)} MB`
                      : '—'}
                  </strong>
                </div>
                <div className="stat">
                  <label>Server JAR</label>
                  <strong>{status ? (status.serverJarExists ? `MC ${status.minecraftVersion}` : 'ยังไม่ติดตั้ง') : '—'}</strong>
                </div>
                <div className="stat">
                  <label>Bedrock Crossplay</label>
                  <strong>{status ? (crossplayReady ? 'พร้อม (Geyser)' : 'ยังไม่ครบ') : '—'}</strong>
                </div>
              </div>
              {status?.lastError && (
                <p className="muted" style={{ marginTop: 8, color: '#ffb3aa' }}>
                  ล่าสุด: {status.lastError}
                </p>
              )}
            </div>

            <div className="card">
              <h2>1. ติดตั้ง Fabric Server บนมือถือ</h2>
              <div className="field">
                <label>Minecraft Version</label>
                <input value={mcVersion} onChange={(e) => setMcVersion(e.target.value)} />
              </div>
              <div className="field">
                <label>RAM สูงสุด (แนะนำ 1024–2048 MB สำหรับมือถือ)</label>
                <input
                  type="number"
                  min={512}
                  max={4096}
                  step={256}
                  value={ramMaxMb}
                  onChange={(e) => setRamMaxMb(Number(e.target.value))}
                />
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!status || isRunning || busy !== null}
                  onClick={() =>
                    void runPost(
                      '/api/install',
                      { minecraftVersion: mcVersion, ramMaxMb },
                      'ดาวน์โหลด Fabric Server JAR เรียบร้อย'
                    )
                  }
                >
                  {busy === '/api/install' ? 'กำลังดาวน์โหลด...' : 'ติดตั้ง Fabric JAR'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!status || isRunning || busy !== null}
                  onClick={() =>
                    void runPost(
                      '/api/install-crossplay',
                      { minecraftVersion: mcVersion },
                      'ติดตั้ง Fabric API + Geyser + Floodgate เรียบร้อย'
                    )
                  }
                >
                  {busy === '/api/install-crossplay' ? 'กำลังโหลด...' : 'เปิดรับมือถือ (Geyser)'}
                </button>
              </div>
            </div>

            <div className="card">
              <h2>2. ควบคุมเซิร์ฟเวอร์</h2>
              <p className="muted">
                ตามข้อกำหนด คุณต้องกดยอมรับ Minecraft EULA (https://aka.ms/MinecraftEULA) ด้วยตัวเองก่อนเปิดเซิร์ฟเวอร์ครั้งแรก
              </p>
              {status && !status.eulaAccepted && (
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  style={{ marginTop: 10 }}
                  disabled={busy !== null}
                  onClick={() =>
                    void runPost('/api/eula', { accepted: true }, 'บันทึกการยอมรับ EULA แล้ว')
                  }
                >
                  ยอมรับ Minecraft EULA (eula=true)
                </button>
              )}
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!status || !status.serverJarExists || !status.eulaAccepted || isRunning || busy !== null}
                  onClick={() => void runPost('/api/start', { ramMaxMb }, 'เริ่มเปิดเซิร์ฟเวอร์แล้ว')}
                >
                  Start Server
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={!status || !isRunning || busy !== null}
                  onClick={() => void runPost('/api/stop', {}, 'กำลังหยุดเซิร์ฟเวอร์อย่างปลอดภัย')}
                >
                  Stop Server
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'console' && (
          <div className="card">
            <div className="row" style={{ marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>Live Console</h2>
              <button type="button" className="btn" style={{ minHeight: 36, padding: '6px 10px' }} onClick={() => void fetchLogs()}>
                รีเฟรช
              </button>
            </div>
            <div className="console-box">
              {logs.length === 0 ? (
                <span className="muted">ยังไม่มี log จากเซิร์ฟเวอร์</span>
              ) : (
                logs.map((line) => (
                  <div
                    key={line.id}
                    className={line.level === 'error' ? 'log-error' : line.level === 'warn' ? 'log-warn' : ''}
                  >
                    {line.text}
                  </div>
                ))
              )}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <input
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 10,
                  border: '1px solid var(--card-border)',
                  background: '#0e1418',
                  color: 'var(--text)',
                  padding: '8px 12px',
                }}
                placeholder="เช่น list, save-all, whitelist add PlayerName"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={!status || !isRunning || !command.trim()}
                onClick={() => {
                  const cmd = command.trim();
                  setCommand('');
                  void runPost('/api/command', { command: cmd }, `ส่งคำสั่งแล้ว: ${cmd}`);
                }}
              >
                ส่ง
              </button>
            </div>
          </div>
        )}

        {tab === 'connect' && (
          <>
            <div className="card">
              <h2>ข้อมูลให้เพื่อนเข้าเล่น</h2>
              <div className="stat" style={{ marginTop: 8 }}>
                <label>Bedrock / มือถือ (iOS & Android)</label>
                <strong>
                  {primaryIp} : {status?.bedrockPort ?? 19132}
                </strong>
              </div>
              <div className="stat" style={{ marginTop: 8 }}>
                <label>Java Edition (PC / Prism)</label>
                <strong>
                  {primaryIp} : {status?.javaPort ?? 25565}
                </strong>
              </div>
              <p className="muted" style={{ marginTop: 10 }}>
                ให้มือถือเครื่องนี้เปิด Hotspot หรือต่อ Wi-Fi วงเดียวกับเพื่อน (ถ้าเล่นข้ามเน็ตนอกบ้าน แนะนำใช้ Tailscale ส่วนตัว)
              </p>
            </div>

            <div className="card">
              <h2>เพิ่มผู้เล่นเข้า Whitelist</h2>
              <div className="field">
                <label>ชื่อผู้เล่น (Java หรือ Xbox Gamertag)</label>
                <input
                  placeholder="เช่น PlayerName"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>ประเภทผู้เล่น</label>
                <select
                  value={isBedrockPlayer ? 'bedrock' : 'java'}
                  onChange={(e) => setIsBedrockPlayer(e.target.value === 'bedrock')}
                >
                  <option value="bedrock">มือถือ / Bedrock (ใช้ fwhitelist add)</option>
                  <option value="java">PC / Java (ใช้ whitelist add)</option>
                </select>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-full"
                style={{ marginTop: 10 }}
                disabled={!status || !isRunning || !playerName.trim()}
                onClick={() => {
                  const cmd = isBedrockPlayer
                    ? `fwhitelist add ${playerName.trim()}`
                    : `whitelist add ${playerName.trim()}`;
                  void runPost('/api/command', { command: cmd }, `ส่ง ${cmd} แล้ว`);
                }}
              >
                เพิ่มเข้า Whitelist
              </button>
            </div>
          </>
        )}

        {tab === 'setup' && (
          <>
            <div className="card">
              <h2>ตั้งค่าการเชื่อมต่อ Mobile Host Agent</h2>
              <div className="field">
                <label>Agent URL (ค่าเริ่มต้นในมือถือคือ http://127.0.0.1:8787)</label>
                <input
                  value={agentUrl}
                  onChange={(e) => {
                    setAgentUrl(e.target.value);
                    localStorage.setItem('mc_mobile_agent', e.target.value);
                  }}
                />
              </div>
              <button type="button" className="btn btn-full" style={{ marginTop: 10 }} onClick={() => void fetchStatus()}>
                ทดสอบเชื่อมต่อ
              </button>
            </div>

            <div className="card">
              <h2>วิธีรันมือถือเป็นเซิร์ฟเวอร์จริง (Android + Termux)</h2>
              <p className="muted">
                Android ไม่อนุญาตให้แอปทั่วไปรัน Java JVM หนัก ๆ เบื้องหลังโดยตรง ดังนั้นเอนจินจริงจะรันผ่าน Termux + OpenJDK 21 แล้วเปิดหน้าแอปนี้เป็นหน้าควบคุม (หรือห่อด้วยโปรเจกต์ Android Kotlin ในโฟลเดอร์ <code>android/</code>)
              </p>
              <pre className="code">
{`pkg update -y && pkg install -y openjdk-21 nodejs curl
termux-wake-lock
bash setup-termux.sh`}
              </pre>
              <p className="muted" style={{ marginTop: 8 }}>
                หลังจากรันแล้ว เปิดเบราว์เซอร์ไปที่ <code>http://127.0.0.1:8787</code> แล้วกดเมนู <strong>Add to Home screen</strong> เพื่อใช้งานเหมือนแอปมือถือได้ทันที (ข้อควรระวัง: เสียบสายชาร์จและปิด Battery Optimization ของ Termux ไว้ด้วย)
              </p>
            </div>
          </>
        )}
      </main>

      <nav className="bottom-nav" aria-label="เมนูมือถือ">
        <button type="button" className={`tab-btn ${tab === 'host' ? 'active' : ''}`} onClick={() => setTab('host')}>
          <span>Host</span>
        </button>
        <button type="button" className={`tab-btn ${tab === 'console' ? 'active' : ''}`} onClick={() => setTab('console')}>
          <span>Console</span>
        </button>
        <button type="button" className={`tab-btn ${tab === 'connect' ? 'active' : ''}`} onClick={() => setTab('connect')}>
          <span>Connect</span>
        </button>
        <button type="button" className={`tab-btn ${tab === 'setup' ? 'active' : ''}`} onClick={() => setTab('setup')}>
          <span>Setup</span>
        </button>
      </nav>
    </div>
  );
}
