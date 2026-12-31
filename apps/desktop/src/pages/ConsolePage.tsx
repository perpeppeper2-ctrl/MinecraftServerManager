import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Send } from 'lucide-react';
import type { ConsoleLine, ManagedServerStatus, ServerInstanceView } from '../types/ipc';

interface ConsolePageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

export function ConsolePage({
  instances,
  selectedId,
  isTauri,
  onSelectId,
}: ConsolePageProps) {
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [status, setStatus] = useState<ManagedServerStatus | null>(null);
  const [filterLevel, setFilterLevel] = useState<'all' | 'warn' | 'error'>('all');
  const [search, setSearch] = useState('');
  const [command, setCommand] = useState('');
  const [error, setError] = useState<string | null>(null);
  const lastIdRef = useRef(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const selected=instances.find(i=>i.record.id===selectedId);
  const external=selected?.external;

  useEffect(() => {
    setLines([]);
    setStatus(null);
    lastIdRef.current = 0;
  }, [selectedId, external]);

  useEffect(() => {
    if (!isTauri || !selectedId) return;
    let active = true;
    const poll = async () => {
      try {
        if (external) {
          const tail=await invoke<ConsoleLine[]>('external_log_tail',{instanceId:selectedId});
          if (active) setLines(tail);
          return;
        }
        const [rt, newLines] = await invoke<[ManagedServerStatus, ConsoleLine[]]>(
          'get_server_console',
          { instanceId: selectedId, afterId: lastIdRef.current }
        );
        if (!active) return;
        setStatus(rt);
        if (newLines.length > 0) {
          lastIdRef.current = newLines[newLines.length - 1].id;
          setLines((prev) => [...prev.slice(-500), ...newLines]);
        }
      } catch (err) {
        if (active) setError(String(err));
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), external?3500:900);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isTauri, selectedId, external]);

  useEffect(() => {
    if (boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [lines.length]);

  const send = async (cmdToSend: string) => {
    if (!isTauri || !selectedId || !cmdToSend.trim()) return;
    setError(null);
    try {
      await invoke('send_server_command', { instanceId: selectedId, command: cmdToSend });
      setCommand('');
    } catch (err) {
      setError(String(err));
    }
  };

  const filtered = lines.filter((l) => {
    if (filterLevel === 'warn' && l.level !== 'warn' && l.level !== 'error') return false;
    if (filterLevel === 'error' && l.level !== 'error') return false;
    if (search.trim() && !l.text.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const running = !external && status && ['starting', 'online', 'stopping'].includes(status.state);

  return (
    <div className="stack-gap">
      <div className="card">
        <div className="form-grid">
          <div className="field">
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
          <div className="field">
            <label>Filter Level</label>
            <select
              aria-label="Filter level" value={filterLevel}
              onChange={(e) => setFilterLevel(e.target.value as 'all' | 'warn' | 'error')}
            >
              <option value="all">ทั้งหมด</option>
              <option value="warn">Warnings & Errors</option>
              <option value="error">Errors เท่านั้น</option>
            </select>
          </div>
          <div className="field">
            <label>ค้นหาข้อความ</label>
            <input
              placeholder="เช่น Done, WARN, Error"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        {external && <p className="card-sub external-note">{selected.runtime.state.toUpperCase()} · PID {selected.runtime.pid} · อ่านบันทึกจาก logs/latest.log ของโปรเซสเดิมได้อย่างเดียว</p>}
        {!external && status && (
          <p className="card-sub" style={{ marginTop: 10 }}>
            สถานะจริง: <strong>{status.state.toUpperCase()}</strong>
            {status.pid ? ` · PID ${status.pid}` : ''} · Log lines: {status.logLineCount} (ข้อมูลลับถูก Redact อัตโนมัติ)
          </p>
        )}
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(226, 100, 90, 0.5)' }}>
          <span className="pill err">{error}</span>
        </div>
      )}

      <div className="card">
        <div className="console-box" ref={boxRef} tabIndex={0} role="region" aria-label="บันทึกคอนโซลเซิร์ฟเวอร์">
          {filtered.length === 0 ? (
            <p className="card-sub">ยังไม่มี log สำหรับ Server ที่เลือก</p>
          ) : (
            filtered.map((line) => (
              <div
                key={line.id}
                className={`log-line ${
                  line.stream === 'system'
                    ? 'system'
                    : line.level === 'error'
                      ? 'error'
                      : line.level === 'warn'
                        ? 'warn'
                        : ''
                }`}
              >
                [{line.stream.toUpperCase()}] {line.text}
              </div>
            ))
          )}
        </div>

        <div className="inline-actions" style={{ marginTop: 12 }}>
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
            placeholder="พิมพ์คำสั่งเซิร์ฟเวอร์ เช่น list, save-all"
            value={command}
            disabled={!running}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void send(command);
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!running || !command.trim()}
            onClick={() => void send(command)}
          >
            <Send size={14} /> Send
          </button>
          <button type="button" className="btn" disabled={!running} onClick={() => void send('list')}>
            list
          </button>
          <button
            type="button"
            className="btn"
            disabled={!running}
            onClick={() => void send('save-all')}
          >
            save-all
          </button>
        </div>
      </div>
    </div>
  );
}
