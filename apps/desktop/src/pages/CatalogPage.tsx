import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, FolderOpen, Search, X } from 'lucide-react';
import type {
  LauncherInstance,
  LauncherScanResponse,
  ModrinthSearchHit,
  ServerInstanceView,
} from '../types/ipc';
import { ModLogo } from './ModsPage';
import { Parallax } from '../components/Parallax';
import '../styles/catalog.css';

interface Props {
  depth: number;
  kind: 'plugin' | 'mod' | 'resourcepack' | 'modpack';
  instances: ServerInstanceView[];
  selectedId: string;
  isTauri: boolean;
  onSelectId: (id: string) => void;
}
type Results = { hits: ModrinthSearchHit[]; totalHits: number };
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const pageSize = 12;

export function CatalogPage({ kind, instances, selectedId, isTauri, onSelectId, depth }: Props) {
  const server = instances.find((i) => i.record.id === selectedId) ?? instances[0];
  const version = server?.record.minecraftVersion || '1.21.11';
  const plugin = kind === 'plugin';
  const mods = kind === 'mod';
  const resources = kind === 'resourcepack';
  const shelf = useRef<HTMLElement>(null);
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState('downloads');
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [results, setResults] = useState<Results>();
  const [error, setError] = useState('');
  const [profiles, setProfiles] = useState<LauncherInstance[]>([]);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const prism = profiles.some((i) => i.externalId === target && i.minecraftVersion === version)
    ? target
    : null;
  const blocked =
    mods &&
    (!server ||
      server.record.engine.toLowerCase() !== 'fabric' ||
      server.external ||
      !['offline', 'failed'].includes(server.runtime.state));
  const folder = { kind, version, prism };
  const label = plugin ? 'ปลั๊กอิน Paper' : mods ? 'ม็อด' : resources ? 'รีซอร์สแพ็ก' : 'ม็อดแพ็ก';
  const hint = plugin
    ? 'เก็บปลั๊กอินสำหรับ Paper ในคลังแยก • เซิร์ฟเวอร์ Fabric ไม่รองรับปลั๊กอิน Paper โดยตรง'
    : mods
      ? blocked
        ? 'ดาวน์โหลด JAR ลงคลังได้ทันที • หยุดเซิร์ฟเวอร์ Fabric ก่อนกดติดตั้ง'
        : 'ตรวจม็อดที่ต้องใช้ร่วมกันในหน้าโครงการก่อนติดตั้งทีละตัว'
      : resources
        ? prism
          ? 'บันทึกใน resourcepacks ของโปรไฟล์ที่เลือก แล้วเปิดใช้ใน Options → Resource Packs'
          : 'เลือกโปรไฟล์ Prism เพื่อส่ง ZIP เข้าเกม หรือเก็บไว้ในคลังโดยไม่แตกไฟล์'
        : 'นำไฟล์ .mrpack เข้า Prism Launcher ผ่าน Add Instance → Import เพื่อแยกจากโลกและม็อดเดิม';

  useEffect(() => {
    if (isTauri && resources) {
      void invoke<LauncherScanResponse>('scan_launchers')
        .then((r) => setProfiles(r.instances.filter((i) => i.launcherId === 'prism-launcher')))
        .catch(() => setProfiles([]));
    }
  }, [resources, isTauri]);

  useEffect(() => {
    let current = true;
    setResults(undefined);
    setError('');
    if (!isTauri) {
      setError('เปิดคลังผ่านแอป Windows');
      return;
    }
    void invoke<Results>('browse_catalog', { kind, version, query, order, offset: page * pageSize })
      .then((data) => {
        if (current) setResults(data);
      })
      .catch((e) => {
        if (current) setError(String(e));
      });
    return () => {
      current = false;
    };
  }, [isTauri, kind, version, query, order, page, reload]);

  function search(value: string) {
    setTerm(value);
    setQuery(value.trim());
    setPage(0);
    setReload((n) => n + 1);
  }
  async function save(hit: ModrinthSearchHit, install = false) {
    if (busy || (install && blocked)) return;
    setBusy(hit.projectId);
    setFailure('');
    setNotice('');
    try {
      const result = install
        ? await invoke<string>('install_fabric_mod_online', {
            instanceId: server.record.id,
            projectIdOrSlug: hit.projectId,
          })
        : await invoke<string>('save_catalog_pack', { ...folder, project: hit.projectId });
      setNotice((install ? 'ติดตั้งแล้ว • ' : 'บันทึกแล้ว • ') + result);
    } catch (e) {
      setFailure(String(e));
    } finally {
      setBusy('');
    }
  }
  function turn(next: number) {
    setPage(next);
    shelf.current?.closest('.main')?.scrollTo({ top: 0 });
  }
  const pagination = results && results.totalHits > pageSize && (
    <div className="shelf-pages">
      <button className="btn" aria-label="หน้าก่อน" disabled={!page} onClick={() => turn(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      <span>
        {page + 1} / {Math.ceil(results.totalHits / pageSize).toLocaleString()}
      </span>
      <button
        className="btn"
        aria-label="หน้าถัดไป"
        disabled={(page + 1) * pageSize >= results.totalHits || results.hits.length < pageSize}
        onClick={() => turn(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );

  return (
    <section className="pack-shelf" ref={shelf}>
      <div className="card shelf-controls">
        <div className="shelf-row">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              search(term);
            }}
          >
            <input
              type="search"
              aria-label={'ค้นหา' + label}
              placeholder={'ค้นหา' + label + ' ใน Modrinth'}
              value={term}
              maxLength={120}
              onChange={(e) => setTerm(e.target.value)}
            />
            <button className="btn btn-primary">
              <Search size={16} /> ค้นหา
            </button>
          </form>
          <select
            aria-label="เรียงลำดับ"
            value={order}
            onChange={(e) => {
              setPage(0);
              setOrder(e.target.value);
            }}
          >
            <option value="downloads">ยอดดาวน์โหลด</option>
            <option value="follows">ผู้ติดตาม</option>
            <option value="updated">อัปเดตล่าสุด</option>
            <option value="relevance">ตรงคำค้น</option>
          </select>
          <select
            aria-label="เลือกเวอร์ชันจากเซิร์ฟเวอร์"
            value={server?.record.id ?? ''}
            disabled={!!busy || !instances.length}
            onChange={(e) => {
              setPage(0);
              setTarget('');
              setNotice('');
              setFailure('');
              onSelectId(e.target.value);
            }}
          >
            {!instances.length && <option value="">MC {version}</option>}
            {instances.map((i) => (
              <option key={i.record.id} value={i.record.id}>
                {i.record.name} · {i.record.minecraftVersion}
              </option>
            ))}
          </select>
        </div>
        <div className="shelf-row">
          <p>{hint}</p>
          {resources && (
            <select
              value={prism ?? ''}
              disabled={!!busy}
              aria-label="ตำแหน่งบันทึก"
              onChange={(e) => {
                setTarget(e.target.value);
                setNotice('');
                setFailure('');
              }}
            >
              <option value="">คลังในแอป</option>
              {profiles
                .filter((i) => i.minecraftVersion === version)
                .map((i) => (
                  <option key={i.externalId} value={i.externalId}>
                    Prism · {i.name}
                  </option>
                ))}
            </select>
          )}
          {
            <button
              className="btn"
              onClick={() => void invoke('open_pack_folder', folder).catch((e) => setFailure(String(e)))}
            >
              <FolderOpen size={16} /> เปิดโฟลเดอร์
            </button>
          }
        </div>
        {query && (
          <button className="btn shelf-chip" onClick={() => search('')}>
            {query} <X size={14} />
          </button>
        )}
      </div>
      {(failure || notice || busy) && (
        <div className="shelf-message" role={failure ? 'alert' : 'status'}>
          {failure || notice || 'กำลังดาวน์โหลดและตรวจไฟล์…'}
          {!busy && (
            <button
              aria-label="ปิดข้อความ"
              className="btn"
              onClick={() => {
                setFailure('');
                setNotice('');
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {error ? (
        <div className="card" role="alert">
          {error}{' '}
          <button className="btn" onClick={() => setReload((n) => n + 1)}>
            ลองอีกครั้ง
          </button>
        </div>
      ) : !results ? (
        <div className="card" role="status">
          กำลังค้นหา{label}สำหรับ Minecraft {version}…
        </div>
      ) : !results.hits.length ? (
        <div className="card">
          ไม่พบ{label}ที่ตรงกับเวอร์ชัน {version}{' '}
          <button className="btn" onClick={() => search('')}>
            ดูทั้งหมด
          </button>
        </div>
      ) : (
        <>
          <div className="shelf-summary">
            <b>
              {results.totalHits.toLocaleString()} รายการ ·{' '}
              {resources ? 'Java Edition' : plugin ? 'Paper' : 'Fabric'} {version}
            </b>
            {pagination}
          </div>
          <div className="shelf-grid">
            {results.hits.map((hit, index) => (
              <Parallax depth={depth} key={hit.projectId}>
                <article className="shelf-item">
                  <header>
                    <span className="depth-logo" data-atropos-offset={depth * 10}>
                      <ModLogo name={hit.title} source={hit.iconUrl} />
                    </span>
                    <div>
                      <button
                        className="shelf-title"
                        title={'เปิด ' + hit.title + ' บน Modrinth'}
                        onClick={() =>
                          void invoke('open_catalog_project', { kind, project: hit.projectId }).catch((e) =>
                            setFailure(String(e)),
                          )
                        }
                      >
                        {hit.title} <ArrowUpRight size={14} />
                      </button>
                      <small>{hit.author}</small>
                    </div>
                    <strong data-atropos-offset={depth * -8}>#{page * pageSize + index + 1}</strong>
                  </header>
                  <p title={hit.description}>{hit.description}</p>
                  <footer>
                    <span title={hit.downloads.toLocaleString() + ' ดาวน์โหลด'}>
                      <Download size={15} />
                      {compact.format(hit.downloads)}
                    </span>
                    <button className="btn" disabled={!!busy} onClick={() => void save(hit)}>
                      {busy === hit.projectId
                        ? 'กำลังตรวจไฟล์…'
                        : mods || plugin
                          ? 'ดาวน์โหลด JAR'
                          : resources
                            ? prism
                              ? 'เพิ่มใน Prism'
                              : 'เก็บ ZIP'
                            : 'เก็บ .mrpack'}
                    </button>
                    {mods && !blocked && (
                      <button className="btn" disabled={!!busy} onClick={() => void save(hit, true)}>
                        ติดตั้ง
                      </button>
                    )}
                  </footer>
                </article>
              </Parallax>
            ))}
          </div>
          {pagination}
        </>
      )}
    </section>
  );
}
