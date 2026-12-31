import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { ArrowRightLeft, Check, FileArchive, FolderOpen, Globe, LoaderCircle, Play, Plus, RefreshCw, Upload } from 'lucide-react';
import type { ServerInstanceView, WorldInfo } from '../types/ipc';
import '../styles/worlds.css';

interface Props {
  canDrop?: boolean;
  instances: ServerInstanceView[];
  selectedId: string;
  onSelectId: (id: string) => void;
  onRefresh: () => Promise<void>;
  isTauri: boolean;
}

function size(bytes: number) {
  if (!bytes) return '0 B';
  const power = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (bytes / 1024 ** power).toFixed(power ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB'][power];
}

export function WorldsPage({ canDrop=true, instances, selectedId, onSelectId, onRefresh, isTauri }: Props) {
  const server = instances.find(s => s.record.id === selectedId);
  const [worlds, setWorlds] = useState<WorldInfo[]>([]);
  const [editor, setEditor] = useState<'create' | 'import' | null>(null);
  const [source, setSource] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<string | { world: string }>('');
  const [pending, setPending] = useState('');
  const [dragging, setDragging] = useState(false);
  const seq = useRef(0);
  const active = worlds.find(w => w.active);
  const state = server?.runtime.state;
  const online = state === 'online';
  const stopped = state === 'offline' || state === 'failed';
  const blocked = !!busy || loading || !isTauri;
  const duplicate = worlds.some(w => w.worldName.toLowerCase() === name.trim().toLowerCase());

  const scan = useCallback(async () => {
    if (!isTauri || !selectedId) return;
    const id = ++seq.current;
    setLoading(true);
    try {
      const items = await invoke<WorldInfo[]>('list_server_worlds', { instanceId: selectedId });
      if (id === seq.current) setWorlds(items);
    } catch (e) {
      if (id === seq.current) setError(String(e));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [isTauri, selectedId]);

  useEffect(() => {
    setWorlds([]); setEditor(null); setPending(''); setNotice(''); setError('');
    void scan();
    return () => { seq.current++; };
  }, [scan]);

  useEffect(() => { if (online) void scan(); }, [online, scan]);

  function begin(path = '') {
    setNotice(''); setError(''); setPending('');
    setSource(path);
    setName(path.split(/[\\/]/).pop()?.replace(/\.zip$/i, '') || '');
    setEditor(path ? 'import' : 'create');
  }

  useEffect(() => {
    if (!isTauri || !canDrop) {setDragging(false);return;}
    const off = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (busy) return;
      setDragging(payload.type === 'enter' || payload.type === 'over');
      if (payload.type === 'drop') {
        if (payload.paths.length === 1) begin(payload.paths[0]);
        else setError('ลากมาครั้งละหนึ่งโลก');
      }
    });
    return () => { void off.then(unlisten => unlisten()); };
  }, [canDrop, isTauri, busy]);

  async function pick(zip: boolean) {
    setError('');
    try {
      const path = await invoke<string | null>('pick_world_source', { zip });
      if (path) begin(path);
    } catch (e) { setError(String(e)); }
  }

  async function run(message: string, work: () => Promise<typeof notice>) {
    if (busy) return;
    setBusy(message); setError(''); setNotice('');
    try {
      setNotice(await work());
    } catch (e) { setError(String(e)); }
    finally {
      setPending('');
      await Promise.all([scan(), onRefresh()]);
      setBusy('');
    }
  }

  function add() {
    const label = name.trim();
    void run(source ? 'กำลังคัดลอกและตรวจไฟล์โลก…' : 'กำลังเตรียมโลก…', async () => {
      await invoke('add_server_world', { instanceId: selectedId, name: label, source: source || null });
      setEditor(null);
      return 'เพิ่ม “' + label + '” แล้ว กด “ใช้โลกนี้” เมื่อต้องการเปลี่ยน';
    });
  }

  function choose(target: string) {
    void run(online ? 'กำลังบันทึกโลกเดิมและหยุดเซิร์ฟเวอร์…' : 'กำลังเปลี่ยนโลก…', async () => {
      const params = { instanceId: selectedId };
      if (online) await invoke('stop_server', params);
      await invoke('select_server_world', { ...params, name: target });
      if (online) {
        setBusy('กำลังเปิดเซิร์ฟเวอร์ด้วยโลกใหม่…');
        await invoke('start_server', params);
      }
      return { world: target };
    });
  }

  if (!server) return <div className="card">เลือกหรือสร้างเซิร์ฟเวอร์ใน Server Manager ก่อนเพิ่มโลก</div>;

  function statusMessage() {
    if (busy || error) return '';
    if (typeof notice === 'string') return notice;
    if (active?.worldName !== notice.world) return '';
    if (online) return 'โลก “' + notice.world + '” ออนไลน์แล้ว เข้าเล่นได้เลย';
    if (state === 'starting') return 'กำลังเปิดเซิร์ฟเวอร์ด้วยโลก “' + notice.world + '”…';
    if (state === 'offline') return 'เลือก “' + notice.world + '” แล้ว กดเปิดเซิร์ฟเวอร์เพื่อเข้าเล่น';
    return '';
  }
  const message = statusMessage();

  return <section className="stack-gap world-library">
    <div className="card world-top">
      {server.external && <p className="card-sub external-note">เซิร์ฟเวอร์เปิดจากรอบก่อน หยุดจากหน้าต่างเดิมหรือใช้ /stop ในเกมด้วยสิทธิ์ผู้ดูแลก่อนสลับโลก</p>}
      <div className="world-line">
        <div className="field">
          <label htmlFor="world-server">เซิร์ฟเวอร์</label>
          <select id="world-server" value={selectedId} disabled={!!busy} onChange={e => onSelectId(e.target.value)}>
            {instances.map(s => <option key={s.record.id} value={s.record.id}>{s.record.name} · :{s.record.port}</option>)}
          </select>
        </div>
        <span className={'pill ' + (online ? 'ok' : stopped ? '' : 'warn')}>{state?.toUpperCase()}</span>
        <button className="btn" disabled={blocked} onClick={() => { setError(''); void scan(); }}><RefreshCw size={14}/> รีเฟรช</button>
      </div>
      {active && <div className="world-line world-active">
        <div className="world-icon"><Globe size={25}/></div>
        <div className="world-copy"><p className="card-title">{online ? 'โลกที่เปิดอยู่' : 'โลกที่เลือก'}</p>
          <strong>{active.worldName}</strong>
          <p className="card-sub">{active.hasLevelDat ? size(active.sizeBytes) + ' · ' + active.fileCount.toLocaleString() + ' ไฟล์' : 'จะสร้างพื้นที่เมื่อเปิดครั้งแรก'} · Java {server.record.minecraftVersion}</p>
        </div>
        {stopped && <button className="btn btn-primary" disabled={blocked || !server.eulaFileAccepted || !server.portAvailable}
          onClick={() => void run('กำลังเปิดเซิร์ฟเวอร์…', async () => {
            await invoke('start_server', { instanceId: selectedId }); return { world: active.worldName };
          })}><Play size={14}/> เปิดเซิร์ฟเวอร์</button>}
      </div>}
      {stopped && !server.eulaFileAccepted && <p className="card-sub">กรุณาอ่านและยอมรับ EULA ใน Server Manager ก่อนเปิด</p>}
      {stopped && !server.portAvailable && <p className="card-sub">พอร์ต {server.backendPort} ถูกใช้อยู่ กรุณาตรวจสอบก่อนสลับโลก</p>}
      {state === 'failed' && <p role="alert">{server.runtime.lastError} ตรวจสอบหน้า Console</p>}
    </div>
    <div className={'card world-add' + (dragging ? ' dropping' : '')}>
      <div className="world-line">
        <div className="world-copy"><strong>เพิ่มโลก</strong><p className="card-sub">ลากโฟลเดอร์หรือ ZIP ของ Java Edition มาวางได้เลย</p></div>
        <button className="btn btn-primary" disabled={blocked} onClick={() => begin()}><Plus size={15}/> สร้างโลก</button>
        <button className="btn" disabled={blocked} onClick={() => void pick(false)}><FolderOpen size={15}/> เลือกโฟลเดอร์</button>
        <button className="btn" disabled={blocked} onClick={() => void pick(true)}><FileArchive size={15}/> นำเข้า ZIP</button>
      </div>
      {editor && <form className="world-form" onSubmit={e => { e.preventDefault(); if (name.trim() && !blocked && !duplicate) add(); }}>
        {source && <p className="card-sub">คัดลอกจาก {source}<br/>ปิดโลกต้นทางก่อน เลือกเฉพาะแผนที่และชุดข้อมูลที่ไว้ใจได้</p>}
        <div className="world-line">
          <div className="field"><label htmlFor="world-name">ชื่อโลก</label>
            <input autoFocus required id="world-name" value={name} maxLength={80} disabled={!!busy}
              placeholder="เช่น บ้านริมทะเล" onChange={e => setName(e.target.value)}/></div>
          <button type="submit" className="btn btn-primary" disabled={blocked || !name.trim() || duplicate}>
            {source ? <Upload size={14}/> : <Plus size={14}/>}{source ? 'คัดลอกเข้าเซิร์ฟเวอร์' : 'เพิ่มโลกใหม่'}</button>
          <button type="button" className="btn" disabled={!!busy} onClick={() => setEditor(null)}>ยกเลิก</button>
        </div>
        {duplicate && <small>ชื่อนี้มีอยู่แล้ว กรุณาใช้ชื่ออื่น</small>}
      </form>}
    </div>
    {busy && <div className="inline-actions" role="status"><LoaderCircle className="spin-slow" size={16}/>{busy}</div>}
    {error && <div className="card world-error" role="alert">{error}</div>}
    {message && <div className="world-success" role="status">{message}</div>}
    <div className="world-line"><strong>โลกทั้งหมด ({worlds.length})</strong><span className="card-sub">สลับได้โดยเก็บโลกเดิมไว้เสมอ</span></div>
    {worlds.map(w => <div className={'card world-entry' + (w.active ? ' chosen' : '')} key={w.worldDir}>
      <div className="world-line">
        <div className="world-copy"><strong>{w.worldName}</strong>
          <p className="card-sub">{w.hasLevelDat ? [size(w.sizeBytes), ...w.dimensions].join(' · ') : 'รอสร้างพื้นที่ครั้งแรก'}</p>
        </div>
        {w.exists && <button className="btn" title={w.worldDir} onClick={() => void invoke('open_folder_in_explorer', {path:w.worldDir}).catch(e => setError(String(e)))}><FolderOpen size={14}/> เปิดโฟลเดอร์</button>}
        {w.active ? <span className="pill ok"><Check size={13}/> เลือกอยู่</span> :
          <button className="btn btn-primary" disabled={blocked || server.external || !(online || (stopped && server.portAvailable))} onClick={() => {
            setEditor(null); setError(''); setNotice('');
            if (online) setPending(w.worldName); else choose(w.worldName);
          }}><ArrowRightLeft size={14}/> ใช้โลกนี้</button>}
      </div>
      {pending === w.worldName && online && !server.external && !busy && <div className="world-form">
        <p>เปลี่ยนจาก “{active?.worldName}” ไป “{w.worldName}” หรือไม่? ระบบจะบันทึกโลกเดิมและรีสตาร์ทเซิร์ฟเวอร์ ผู้เล่นต้องเชื่อมต่อใหม่</p>
        <div className="inline-actions">
          <button className="btn btn-primary" onClick={() => choose(w.worldName)}>บันทึกและสลับโลก</button>
          <button className="btn" onClick={() => setPending('')}>ยกเลิก</button>
        </div>
      </div>}
    </div>)}
  </section>;
}
