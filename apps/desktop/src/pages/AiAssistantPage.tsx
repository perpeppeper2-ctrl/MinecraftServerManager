import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Bot, Save, Sparkles } from 'lucide-react';
import type {
  AiDiagnosticsResponse,
  AiSettings,
  AiStatusResponse,
  ServerInstanceView,
} from '../types/ipc';

interface AiAssistantPageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

export function AiAssistantPage({
  instances,
  selectedId,
  isTauri,
  onSelectId,
}: AiAssistantPageProps) {
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [settings, setSettings] = useState<AiSettings>({
    provider: 'local_rules',
    endpoint: 'http://127.0.0.1:11434',
    model: 'llama3.2',
    allowLogContext: true,
  });
  const [result, setResult] = useState<AiDiagnosticsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri) return;
    try {
      const res = await invoke<AiStatusResponse>('get_ai_status');
      setStatus(res);
      setSettings(res.settings);
    } catch (err) {
      setError(String(err));
    }
  }, [isTauri]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async () => {
    setError(null);
    setNotice(null);
    try {
      const saved = await invoke<AiSettings>('save_ai_settings', { settings });
      setSettings(saved);
      setNotice('บันทึกการตั้งค่า AI Adapter แล้ว (ไม่เก็บ API Key ใน SQLite)');
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const runDiagnostics = async () => {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await invoke<AiDiagnosticsResponse>('analyze_server_diagnostics', {
        instanceId: selectedId,
      });
      setResult(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-gap">
      <div className="card">
        <p className="card-title">
          <Bot size={13} style={{ marginRight: 6 }} />
          Local-First Pluggable AI Assistant (Read-only / Approval-Gated)
        </p>
        <p className="card-sub">{status?.policyNote}</p>
        <div className="inline-actions" style={{ marginTop: 10 }}>
          <span className={`pill ${status?.ollamaReachable ? 'ok' : 'warn'}`}>
            Ollama Local: {status?.ollamaReachable ? 'Online (127.0.0.1:11434)' : status?.ollamaInstalled ? 'Installed (Not Running)' : 'Not Installed'}
          </span>
          <span className="pill ok">Local Rule Diagnostics: Ready</span>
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

      <div className="card">
        <p className="card-title">Provider Adapter Settings (Local Only)</p>
        <div className="form-grid">
          <div className="field">
            <label>Provider</label>
            <select
              aria-label="Provider" value={settings.provider}
              onChange={(e) => setSettings({ ...settings, provider: e.target.value })}
            >
              <option value="local_rules">Local Diagnostics Rules (ทำงานทันที ไม่ง้อเน็ต)</option>
              <option value="ollama_local">Ollama Local LLM (127.0.0.1)</option>
            </select>
          </div>
          <div className="field">
            <label>Local Endpoint</label>
            <input
              aria-label="Local endpoint" value={settings.endpoint}
              onChange={(e) => setSettings({ ...settings, endpoint: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Ollama Model</label>
            <input
              aria-label="Ollama model" value={settings.model}
              onChange={(e) => setSettings({ ...settings, model: e.target.value })}
            />
          </div>
        </div>
        <button type="button" className="btn" style={{ marginTop: 12 }} disabled={!isTauri} onClick={() => void saveSettings()}>
          <Save size={14} /> บันทึก Provider
        </button>
      </div>

      <div className="card">
        <p className="card-title">วิเคราะห์สุขภาพเซิร์ฟเวอร์ (Redacted Log + Config + Mod Check)</p>
        <div className="inline-actions">
          <select
            aria-label="Select server" value={selectedId}
            onChange={(e) => onSelectId(e.target.value)}
            style={{
              minWidth: 240,
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid #2f3c44',
              background: '#0f1315',
              color: '#e8eef0',
            }}
          >
            {instances.length === 0 && <option value="">ไม่มี Server Instance</option>}
            {instances.map((i) => (
              <option key={i.record.id} value={i.record.id}>
                {i.record.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!isTauri || !selectedId || busy}
            onClick={() => void runDiagnostics()}
          >
            <Sparkles size={14} /> {busy ? 'กำลังวิเคราะห์...' : 'วิเคราะห์ตอนนี้'}
          </button>
        </div>
      </div>

      {result && (
        <div className="card stack-gap">
          <p className="card-title">ผลการวิเคราะห์: {result.instanceName}</p>
          {result.findings.map((f, idx) => (
            <div key={idx} style={{ borderBottom: '1px solid #2f3c44', paddingBottom: 8 }}>
              <span className={`pill ${f.severity === 'error' ? 'err' : f.severity === 'warn' ? 'warn' : 'ok'}`}>
                {f.area}
              </span>
              <p style={{ margin: '6px 0 2px' }}>{f.summary}</p>
              <p className="card-sub">คำแนะนำ: {f.recommendation}</p>
            </div>
          ))}
          {result.llmUsed && result.llmSummary && (
            <div>
              <p className="card-title">Ollama Summary</p>
              <p className="card-sub" style={{ whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>{result.llmSummary}</p>
            </div>
          )}
          {result.redactedExcerpt && (
            <div>
              <p className="card-title">Latest Log Excerpt (Redacted)</p>
              <div className="console-box" style={{ height: 180 }}>
                <div className="log-line">{result.redactedExcerpt}</div>
              </div>
            </div>
          )}
          <p className="card-sub">{result.approvalNote}</p>
        </div>
      )}
    </div>
  );
}
