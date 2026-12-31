import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { startWalk, Phase } from './walk';
import type { Tool } from './cabin';
import {
  ArrowUpRight,
  DoorOpen,
  LogOut,
  Map as MapIcon,
  Menu,
  Pause,
  Play,
  Plus,
  Server,
} from 'lucide-react';
import { plan as planCamera, renderIsland } from './island';
import { ServerStateBeacon } from './VoxelEffects';
import type { ServerInstanceView, PerformanceMode } from '../types/ipc';

type Engine = ReturnType<typeof startWalk>;
type OpenTarget = Tool | 'showcase';

type Chapter = {
  no: string;
  kicker: string;
  title: string;
  line: string;
  cta: string;
  page: Tool;
};

// The six chapters of the Glide Rail. Each one is a camera stop inside the same
// voxel world (see STATIONS in walk.ts) and a real destination in the app.
const CHAPTERS: Chapter[] = [
  {
    no: '01',
    kicker: 'THE GROVE',
    title: 'เกาะกลางป่า',
    line: 'ดูสถานะเซิร์ฟเวอร์ จำนวนผู้เล่น และการใช้ทรัพยากรของเครื่อง',
    cta: 'เปิดแดชบอร์ด',
    page: 'system',
  },
  {
    no: '02',
    kicker: 'WATERSIDE',
    title: 'น้ำตกและทะเลสาบ',
    line: 'ทุกโลกที่คุณสร้างและนำเข้ามาไหลรวมอยู่ที่นี่ เลือกโลกที่จะเล่นต่อได้ทันที',
    cta: 'เปิดหน้าจัดการโลก',
    page: 'worlds',
  },
  {
    no: '03',
    kicker: 'THE PORCH',
    title: 'ระเบียงหน้าบ้าน',
    line: 'ดูว่าใครอยู่ในเกม จัดการไวท์ลิสต์และสิทธิ์ผู้เล่นจากตรงนี้',
    cta: 'เปิดรายชื่อผู้เล่น',
    page: 'players',
  },
  {
    no: '04',
    kicker: 'THE WORKSTATION',
    title: 'โต๊ะทำงาน',
    line: 'สตาร์ท หยุด รีสตาร์ท และเฝ้าดูคอนโซลของเซิร์ฟเวอร์จากจอตรงหน้า',
    cta: 'เปิดแผงเซิร์ฟเวอร์',
    page: 'servers',
  },
  {
    no: '05',
    kicker: 'THE LIBRARY',
    title: 'ชั้นหนังสือ',
    line: 'เลือกโปรไฟล์ Prism ตรวจความเข้ากันได้ แล้วเปิดเกมจากที่นี่',
    cta: 'เปิดศูนย์เปิดเกม',
    page: 'launchers',
  },
  {
    no: '06',
    kicker: 'THE CHEST',
    title: 'หีบสมบัติ',
    line: 'ม็อด ปลั๊กอิน และของแต่งโลกที่เก็บไว้ในหีบ เปิดหีบเพื่อเลือกของชิ้นต่อไป',
    cta: 'เปิดคลังม็อด',
    page: 'mods',
  },
];

const POINT_IDS = ['house', 'lake', 'crate'] as const;
const POINT_LABEL: Record<(typeof POINT_IDS)[number], string> = {
  house: 'แดชบอร์ด',
  lake: 'จัดการโลก',
  crate: 'ม็อดและปลั๊กอิน',
};

const ROOM_ACTIONS = [
  ['monitor', 'เซิร์ฟเวอร์'],
  ['desk', 'ตั้งค่า'],
  ['shelf', 'โปรไฟล์'],
  ['atlas', 'โลก'],
  ['chest', 'ม็อด'],
] as const;

const DOCK: { id: OpenTarget; label: string }[] = [
  { id: 'servers', label: 'Servers' },
  { id: 'worlds', label: 'Worlds' },
  { id: 'mods', label: 'Mods' },
  { id: 'players', label: 'Players' },
  { id: 'console', label: 'Console' },
  { id: 'showcase', label: '3D Showcase' },
];

type Props = {
  instances: ServerInstanceView[];
  selectedId: string;
  brand: ReactNode;
  serverSwitch: ReactNode;
  themeButton: ReactNode;
  open: (id: OpenTarget) => void;
  onMenu: () => void;
  mode: PerformanceMode;
  reduced: boolean;
  night: boolean;
  loading: boolean;
};

export function BlockTour({
  instances,
  selectedId,
  brand,
  serverSwitch,
  themeButton,
  open,
  onMenu,
  night,
  loading,
  mode,
  reduced,
}: Props) {
  const [phase, setPhase] = useState<Phase>('outside');
  const [chapter, setChapter] = useState<number | null>(null);
  const [arrived, setArrived] = useState(false);
  const [touring, setTouring] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const outside = phase === 'outside';
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  const pins = useRef<(HTMLButtonElement | null)[]>([]);
  const engine = useRef<Engine | null>(null);
  const options = useRef({ night, mode, reduced, open });
  options.current = { night, mode, reduced, open };
  const server = instances.find((s) => s.record.id === selectedId);
  const online = instances.filter((s) => s.runtime.state === 'online').length;
  const beaconState = instances.some((s) => s.runtime.state === 'online')
    ? 'online'
    : instances.some((s) => ['starting', 'stopping', 'preparing'].includes(s.runtime.state))
      ? 'starting'
      : instances.some((s) => s.runtime.state === 'failed')
        ? 'failed'
        : 'offline';

  // three.js lives in walk.ts; load it after first paint so the hero text is not
  // blocked by the 3D engine on slow phones.
  useEffect(() => {
    let alive = true;
    let walk: Engine | null = null;
    import('./walk')
      .then(({ startWalk }) => {
        if (!alive || !canvas.current) return;
        walk = startWalk(
          canvas.current,
          pins.current,
          () => options.current,
          (p) => setPhase(p),
          hint.current!,
          (index, holding) => {
            if (index === null) {
              setChapter(null);
              setArrived(false);
              setTouring(false);
            } else {
              setChapter(index);
              setArrived(holding);
            }
          },
        );
        engine.current = walk;
        setFallback(walk.fallback);
        setReady(true);
      })
      .catch(() => {
        if (alive) setFallback(true);
      });
    return () => {
      alive = false;
      walk?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.refresh();
  }, [night, mode, reduced, outside, chapter]);

  useEffect(() => {
    if (!showPlan || !outside || !mini.current) return;
    renderIsland(mini.current, planCamera, night, false, true);
  }, [showPlan, outside, night]);

  useEffect(() => {
    if (!outside) setShowPlan(false);
  }, [outside]);

  const name = server?.record.name || (loading ? 'กำลังโหลด' : 'Minecraft');
  const world = server?.record.worldDir?.split(/[\\/]/).pop() || 'world';
  const thaiName = /[ก-๙]/.test(name);
  const ch = chapter !== null ? CHAPTERS[chapter] : null;

  function playTour() {
    if (reduced || fallback) {
      goTo(chapter === null ? 0 : (chapter + 1) % CHAPTERS.length);
      return;
    }
    if (!engine.current) return;
    setTouring(true);
    engine.current.playTour(chapter === null ? 0 : (chapter + 1) % CHAPTERS.length);
  }
  function pauseTour() {
    setTouring(false);
    engine.current?.stopTour();
  }
  function goTo(index: number) {
    setTouring(false);
    engine.current?.goto(index);
  }
  function enterHome() {
    engine.current?.enter();
  }
  function openPrimary() {
    if (server && fallback) open('servers');
    else if (server) enterHome();
    else open('create-server');
  }

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className={
        'wild-home' +
        (outside ? ' is-outside' : ' is-inside') +
        (ch ? ' has-chapter' : '') +
        (touring ? ' is-touring' : '')
      }
    >
      <p className="sr-only">
        Minecraft Server Manager คือศูนย์ควบคุมเซิร์ฟเวอร์ Minecraft บนเครื่องของคุณเอง เกาะบล็อกและบ้านไม้ในฉาก
        3D นี้คือเมนูของแอป ทุกบทของโลกพาไปยังเครื่องมือจริง ทั้งการสร้างเซิร์ฟเวอร์ การจัดการโลกและม็อด ผู้เล่น
        คอนโซล แบ็กอัป โปรไฟล์ตัวเปิดเกม และการตั้งค่า ข้อมูลทั้งหมดเก็บอยู่ในเครื่องผ่าน Tauri และ SQLite
        ไม่มีอะไรถูกส่งออกไปโดยไม่ถามคุณ
      </p>
      <div className="wild-stage">
        <div className="landscape" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className="wild-vignette" aria-hidden="true" />
        <canvas
          ref={canvas}
          className="wild-canvas"
          tabIndex={-1}
          role="img"
          aria-label={
            outside
              ? 'เกาะ 3D แบบอินเทอร์แอกทีฟ • ลากเพื่อหมุน ล้อเลื่อนเพื่อซูม กด Enter เพื่อเข้าบ้าน'
              : 'ภายในบ้าน • เดินด้วย WASD ลากเพื่อมอง กด Escape เพื่อออก'
          }
        />
        <span className="aim-label" ref={hint} hidden />
        {outside &&
          !ch &&
          POINT_IDS.map((id, i) => (
            <button
              key={id}
              type="button"
              className="wild-pin"
              ref={(el) => {
                pins.current[i] = el;
              }}
              onClick={() => engine.current?.activate(id)}
            >
              <Plus size={13} aria-hidden="true" />
              <span>{POINT_LABEL[id]}</span>
            </button>
          ))}
        {outside && !ch && !fallback && (
          <button
            type="button"
            className="wild-pin wild-pin--door"
            ref={(el) => {
              pins.current[3] = el;
            }}
            onClick={enterHome}
          >
            <DoorOpen size={13} aria-hidden="true" />
            <span>เข้าบ้าน</span>
          </button>
        )}
      </div>

      <header className="wild-top">
        {brand}
        <div className="wild-top-right">
          {serverSwitch}
          <span className="wild-beacon" data-state={beaconState}>
            <ServerStateBeacon state={beaconState} />
            {instances.length > 0
              ? `${online}/${instances.length} ออนไลน์`
              : loading
                ? 'กำลังอ่านข้อมูล'
                : 'ยังไม่มีเซิร์ฟเวอร์'}
          </span>
          {themeButton}
          <button type="button" className="wild-menu" onClick={onMenu}>
            <Menu size={16} aria-hidden="true" />
            เมนูทั้งหมด
          </button>
        </div>
      </header>

      {outside && (
        <nav className="wild-rail" aria-label="บทของโลก">
          <div className="wild-rail-head">
            <span>บทของโลก</span>
            <em>GLIDE RAIL · 06</em>
            <button
              type="button"
              className="wild-rail-play"
              disabled={!ready}
              aria-pressed={touring}
              onClick={touring ? pauseTour : playTour}
            >
              {touring ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              {touring ? 'หยุดทัวร์' : 'เล่นทัวร์'}
            </button>
          </div>
          <ol>
            {CHAPTERS.map((c, i) => (
              <li key={c.no}>
                <button
                  type="button"
                  aria-current={chapter === i ? 'step' : undefined}
                  disabled={!ready}
                  onClick={() => goTo(i)}
                >
                  <span className="wild-rail-no">{c.no}</span>
                  <span className="wild-rail-name">{c.title}</span>
                  <span className="wild-rail-kicker">{c.kicker}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {outside && (
        <section className="wild-hero" aria-label={ch ? 'บทของทัวร์' : 'ข้อมูลเซิร์ฟเวอร์'}>
          {ch ? (
            <>
              <p className="wild-eyebrow">
                <span>{ch.no}</span> / 06 · {ch.kicker}
              </p>
              <h1 lang="th" className="wild-display">
                {ch.title}
              </h1>
              <p className="wild-lede">{ch.line}</p>
              <div className="wild-cta">
                <button
                  type="button"
                  className="wild-btn wild-btn--solid"
                  disabled={!arrived}
                  onClick={() => open(ch.page)}
                >
                  {ch.cta}
                  <ArrowUpRight size={17} aria-hidden="true" />
                </button>
                <button type="button" className="wild-btn wild-btn--ghost" onClick={pauseTour}>
                  {touring ? 'หยุดทัวร์' : 'ปิดบทนี้'}
                </button>
                {!touring && <button type="button" className="wild-btn wild-btn--ghost" onClick={playTour}>
                  {reduced || fallback ? 'บทถัดไป' : 'เล่นทัวร์ต่อ'}
                </button>}
              </div>
              {!arrived && !reduced && (
                <p className="wild-status-line" role="status">
                  กำลังไปที่{ch.title}…
                </p>
              )}
            </>
          ) : (
            <>
              <p className="wild-eyebrow">
                <span>EMBERGROVE</span> · SERVER MANAGER · {online > 0 ? 'LIVE WORLD' : 'QUIET GROVE'}
              </p>
              <h1
                lang={thaiName ? 'th' : 'en'}
                className={'wild-display' + (thaiName ? ' is-thai' : '') + (name.length > 14 ? ' is-long' : '')}
              >
                {name}
              </h1>
              {server ? (
                <ul className="wild-meta" aria-label="ข้อมูลเซิร์ฟเวอร์">
                  <li>{world}</li>
                  <li>Java {server.record.minecraftVersion}</li>
                  <li>พอร์ต {server.record.port}</li>
                  <li>
                    <ServerStateBeacon state={server.runtime.state} />
                    {server.runtime.state}
                  </li>
                </ul>
              ) : (
                <p className="wild-lede">
                  {loading
                    ? 'กำลังอ่านข้อมูลเซิร์ฟเวอร์…'
                    : 'สร้างเซิร์ฟเวอร์แรกเพื่อเริ่มจัดการโลกและเชิญเพื่อนเข้าเล่น'}
                </p>
              )}
              <div className="wild-cta">
                <button
                  type="button"
                  className="wild-btn wild-btn--solid"
                  disabled={server ? !ready && !fallback : loading}
                  onClick={openPrimary}
                >
                  {server ? fallback ? 'จัดการเซิร์ฟเวอร์' : 'เข้าบ้าน' : 'สร้างเซิร์ฟเวอร์'}
                  {server && !fallback ? <DoorOpen size={17} aria-hidden="true" /> : <Server size={17} aria-hidden="true" />}
                </button>
                {server && !fallback && (
                  <button type="button" className="wild-btn wild-btn--ghost" onClick={() => open('servers')}>
                    จัดการเซิร์ฟเวอร์
                  </button>
                )}
                <button type="button" disabled={!ready} className="wild-btn wild-btn--ghost wild-btn--tour" onClick={playTour}>
                  <Play size={15} aria-hidden="true" />
                  เริ่มทัวร์
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {outside && (
        <div className="wild-dock" role="group" aria-label="ทางลัดไปยังหน้าต่าง ๆ">
          <button
            type="button"
            className="wild-dock-tour"
            disabled={!ready}
            aria-pressed={touring}
            onClick={touring ? pauseTour : playTour}
          >
            {touring ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {touring ? 'หยุดทัวร์' : 'เล่นทัวร์'}
          </button>
          {DOCK.map((d) => (
            <button key={d.id} type="button" onClick={() => open(d.id)}>
              {d.label}
            </button>
          ))}
        </div>
      )}

      {outside && (
        <div className="wild-cues">
          {showPlan && (
            <div className="wild-plan">
              <canvas ref={mini} aria-hidden="true" />
              <span>แผนผังเกาะ · PLAN</span>
            </div>
          )}
          <span className="wild-hint">{fallback ? 'ภาพแผนที่ · เลือกบทเพื่อสำรวจเกาะ' : 'ลากเพื่อโคจร · ล้อเลื่อนเพื่อซูม · Enter เข้าบ้าน'}</span>
          <button
            type="button"
            className="wild-plan-btn"
            aria-pressed={showPlan}
            aria-label="แผนที่เกาะ"
            title="แผนที่เกาะ"
            onClick={() => setShowPlan((v) => !v)}
          >
            <MapIcon size={17} aria-hidden="true" />
          </button>
        </div>
      )}

      {!outside && (
        <div className="wild-room" role="region" aria-label="ภายในบ้าน">
          {ch && chapter !== null && chapter >= 3 && (
            <section className="wild-room-tag" aria-label={ch.title}>
              <span>{ch.no} / 06 · {ch.kicker}</span>
              <h1>{ch.title}</h1>
              <p>{ch.line}</p>
              <button type="button" disabled={!arrived} onClick={() => {
                pauseTour();
                open(ch.page);
              }}>
                {ch.cta} <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            </section>
          )}
          <div className="wild-room-guide">
            <span>
              {phase === 'inside'
                ? 'WASD เดิน · ลากเพื่อมอง · คลิกสิ่งของในบ้าน'
                : phase === 'entering'
                  ? 'กำลังเข้าบ้าน…'
                  : 'กำลังออกจากบ้าน…'}
            </span>
            {phase === 'inside' && (
              <button type="button" onClick={() => engine.current?.exit()}>
                <LogOut size={15} aria-hidden="true" /> ออกจากบ้าน
              </button>
            )}
          </div>
          {phase === 'inside' && (
            <div className="wild-room-actions" role="group" aria-label="สิ่งของในบ้าน">
              {ROOM_ACTIONS.map(([id, label]) => (
                <button key={id} type="button" onClick={() => engine.current?.activate?.(id)}>
                  {label}
                </button>
              ))}
              <button type="button" className="wild-room-tour" onClick={touring ? pauseTour : playTour}>
                {touring ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                {touring ? 'หยุดทัวร์' : reduced ? 'บทถัดไป' : chapter === null ? 'เริ่มทัวร์' : 'เล่นทัวร์ต่อ'}
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
