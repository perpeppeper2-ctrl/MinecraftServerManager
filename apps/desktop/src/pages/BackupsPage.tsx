import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Archive, CheckCircle, RotateCcw, Trash2 } from 'lucide-react';
import type { BackupRecord, BackupVerifyResult, ServerInstanceView } from '../types/ipc';

interface BackupsPageProps {
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function BackupsPage({ instances, selectedId, isTauri, onSelectId }: BackupsPageProps) {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [backupType, setBackupType] = useState<'world_only' | 'full_instance'>('world_only');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<Record<string, BackupVerifyResult>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri) return;
    setError(null);
    try {
      const list = await invoke<BackupRecord[]>('list_server_backups', {
        instanceId: selectedId || null,
      });
      setBackups(list);
    } catch (err) {
      setError(String(err));
    }
  }, [isTauri, selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const createBackup = async () => {
    if (!isTauri || !selectedId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const rec = await invoke<BackupRecord>('create_server_backup', {
        instanceId: selectedId,
        backupType,
        note: note.trim() || null,
      });
      setNotice(`สร้าง Backup สำเร็จ: ${formatBytes(rec.sizeBytes)} (SHA-256 บันทึกแล้ว)`);
      setNote('');
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (id: string) => {
    setError(null);
    try {
      const res = await invoke<BackupVerifyResult>('verify_server_backup', { backupId: id });
      setVerifyMsg((prev) => ({ ...prev, [id]: res }));
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const restore = async (id: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await invoke<string>('restore_server_backup', {
        backupId: id,
        confirmed: true,
      });
      setNotice(msg);
      setConfirmRestoreId(null);
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await invoke('delete_server_backup', { backupId: id, deleteFile: true });
      setNotice('ลบ Backup และไฟล์ ZIP เรียบร้อยแล้ว');
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="stack-gap">
      <div className="card">
        <p className="card-title">สร้าง ZIP Backup พร้อม SHA-256 Verification</p>
        <div className="form-grid">
          <div className="field">
            <label>เลือก Server</label>
            <select aria-label="Select server" value={selectedId} onChange={(e) => onSelectId(e.target.value)}>
              {instances.length === 0 && <option value="">ไม่มี Server Instance</option>}
              {instances.map((i) => (
                <option key={i.record.id} value={i.record.id}>
                  {i.record.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>ประเภท Backup</label>
            <select
              aria-label="Backup type" value={backupType}
              onChange={(e) => setBackupType(e.target.value as 'world_only' | 'full_instance')}
            >
              <option value="world_only">World + Configs (เร็ว/ประหยัดพื้นที่)</option>
              <option value="full_instance">Full Instance (รวม mods/config/eula)</option>
            </select>
          </div>
          <div className="field">
            <label>หมายเหตุ (ไม่บังคับ)</label>
            <input
              placeholder="เช่น before-update"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        <div className="inline-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!isTauri || !selectedId || busy}
            onClick={() => void createBackup()}
          >
            <Archive size={14} /> {busy ? 'กำลังบีบอัดและตรวจ Hash...' : 'สร้าง Backup ตอนนี้'}
          </button>
          <span className="card-sub">แนะนำให้หยุด Server ก่อน Backup เพื่อความสมบูรณ์ของไฟล์โลก (ระบบข้าม session.lock อัตโนมัติ)</span>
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

      <div className="card table-wrap">
        <p className="card-title">Backup History ({backups.length})</p>
        {backups.length === 0 ? (
          <p className="card-sub">ยังไม่มีรายการ Backup</p>
        ) : (
          <table className="backup-history">
            <thead>
              <tr>
                <th>Created / Note</th>
                <th>Type</th>
                <th>Size</th>
                <th>SHA-256</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {backups.map((b) => {
                const v = verifyMsg[b.id];
                return (
                  <tr key={b.id}>
                    <td>
                      <time dateTime={b.createdAt} title={b.createdAt}>
                        {Number.isNaN(Date.parse(b.createdAt)) ? b.createdAt : new Date(b.createdAt).toLocaleString('th-TH', {
                          day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
                        })}
                      </time>
                      <div className="card-sub">{b.instanceName}{b.note ? ` · ${b.note}` : ''}</div>
                      {v && (
                        <span className={`pill ${v.valid ? 'ok' : 'err'}`} style={{ marginTop: 4 }}>
                          {v.message}
                        </span>
                      )}
                    </td>
                    <td title={b.backupType}>{b.backupType === 'full_instance' ? 'ทั้งเซิร์ฟเวอร์'
                      : b.backupType === 'world_only' ? 'เฉพาะโลก' : b.backupType.replaceAll('_', ' ')}</td>
                    <td>{formatBytes(b.sizeBytes)}</td>
                    <td>
                      <code>{b.sha256 ? `${b.sha256.slice(0, 12)}...` : '—'}</code>{' '}
                      <span className={`pill ${b.verified ? 'ok' : 'warn'}`}>
                        {b.verified ? 'Verified' : 'Unchecked'}
                      </span>
                    </td>
                    <td>
                      <div className="inline-actions">
                        <button type="button" className="btn" onClick={() => void verify(b.id)}>
                          <CheckCircle size={13} /> Verify
                        </button>
                        {confirmRestoreId === b.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-danger"
                              disabled={busy}
                              onClick={() => void restore(b.id)}
                            >
                              ยืนยัน Restore (สร้าง pre_restore ก่อน)
                            </button>
                            <button type="button" className="btn" onClick={() => setConfirmRestoreId(null)}>
                              ยกเลิก
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setConfirmRestoreId(b.id)}
                          >
                            <RotateCcw size={13} /> Restore
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger"
                          aria-label={`ลบ Backup ${b.id}`}
                          title={`ลบ Backup ${b.id}`}
                          onClick={() => void remove(b.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
