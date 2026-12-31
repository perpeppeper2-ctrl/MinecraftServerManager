import { useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  ChevronRight,
  Menu,
  Pause,
  Play,
  Rotate3d,
} from 'lucide-react';
import { BlockTour } from './BlockTour';
import type { gallery } from './galleryEngine';

const stops = [
  ['The Orrery', 'โถงวงแหวน', 'จัดการเซิร์ฟเวอร์', 'servers'],
  ['Control Room', 'ห้องควบคุม', 'เปิดคอนโซล', 'console'],
  ['The Archive', 'ห้องสมุด', 'เปิดคลังม็อด', 'mods'],
  ['Inner World', 'เกาะจำลอง', 'จัดการโลก', 'worlds'],
] as const;
const shortcuts = [
  ['servers', 'เซิร์ฟเวอร์'],
  ['worlds', 'โลก'],
  ['mods', 'ม็อด'],
  ['console', 'คอนโซล'],
] as const;
type Props = ComponentProps<typeof BlockTour> & { hidden: boolean };
export function Gallery(props: Props) {
  const {
    selectedId,
    instances,
    open,
    serverSwitch,
    night,
    reduced,
    mode,
    onMenu,
    themeButton,
    hidden,
    loading,
  } = props;
  const [island, setIsland] = useState(false);
  const [stop, setStop] = useState(0);
  const [paused, setPaused] = useState(false);
  const [tour, setTour] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [title, label, action, id] = stops[stop];
  const ref = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof gallery> | null>(null);
  const server = instances.find((s) => s.record.id === selectedId);
  const state = server?.runtime.state.toUpperCase() ?? (loading ? '…' : '');
  const name = server?.record.name ?? (loading ? 'กำลังโหลด' : 'สร้างเซิร์ฟเวอร์แรก');
  const move = (i: number) => {
    setStop((i + stops.length) % stops.length);
    setTour(false);
  };
  const enter = () => {
    setTour(false);
    setIsland(true);
  };
  const go = (i: number) => {
    if (i === stop) {
      if (i === 3) enter();
      else open(stops[i][3]);
    } else move(i);
  };
  const options = {
    name,
    state,
    night,
    reduced,
    mode,
    paused,
    hidden,
    stop,
    action: go,
    lost: () => setFallback(true),
  };
  const current = useRef(options);
  current.current = options;
  useEffect(() => {
    if (island || fallback) return;
    let alive = true;
    import('./galleryEngine')
      .then(({ gallery }) => {
        if (!alive || !ref.current) return;
        engine.current = gallery(ref.current, () => current.current);
      })
      .catch(() => {
        if (alive) setFallback(true);
      });
    return () => {
      alive = false;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [island, fallback]);
  useEffect(() => {
    engine.current?.invalidate();
  }, [name, state, night, reduced, mode, paused, hidden, stop]);
  useEffect(() => {
    if (hidden || reduced || fallback || mode === 'performance') setTour(false);
  }, [hidden, reduced, fallback, mode]);
  useEffect(() => {
    if (!tour) return;
    const timer = setTimeout(() => {
      setStop((stop + 1) % stops.length);
      if (stop === 3) setTour(false);
    }, 6500);
    return () => clearTimeout(timer);
  }, [tour, stop]);
  if (island)
    return (
      <BlockTour
        {...props}
        brand={
          <button className="return-gallery" onClick={() => setIsland(false)}>
            <ArrowLeft size={17} /> กลับแกลเลอรี
          </button>
        }
      />
    );
  const motion = !reduced && !fallback && mode !== 'performance';
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="gallery"
      data-stop={stop}
      inert={hidden}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('input,select,textarea') || e.altKey || e.ctrlKey || e.metaKey)
          return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          move(stop + (e.key === 'ArrowRight' ? 1 : -1));
        }
      }}
    >
      {fallback ? (
        <div className="g-poster" role="img" aria-label="แกลเลอรีในโหมดภาพนิ่ง" />
      ) : (
        <canvas
          ref={ref}
          className="g-scene"
          tabIndex={0}
          aria-label="ห้องสามมิติ ลากเพื่อหมุนวงแหวน ล้อเลื่อนเพื่อซูม WASD เพื่อเดิน Home คืนมุม ลูกศรซ้ายขวาเปลี่ยนจุด"
        />
      )}
      <header className="g-top">
        <button
          className="g-brand"
          title="Minecraft Server Manager — กลับโถงวงแหวน"
          onClick={() => move(0)}
        >
          <svg
            width="40"
            height="40"
            viewBox="0 0 40 40"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
          >
            <circle cx="20" cy="20" r="18" />
            <ellipse cx="20" cy="20" rx="10" ry="18" transform="rotate(36 20 20)" />
            <ellipse cx="20" cy="20" rx="5" ry="18" transform="rotate(-44 20 20)" />
            <circle cx="20" cy="20" r="2" fill="currentColor" />
          </svg>
          <span>
            Minecraft<small>Server Manager</small>
          </span>
        </button>
        <nav aria-label="ทางลัด">
          {shortcuts.map(([page, text]) => (
            <button key={page} onClick={() => open(page)}>
              {text}
            </button>
          ))}
        </nav>
        <div className="g-tools">
          {serverSwitch}
          {themeButton}
          <button className="wild-menu" onClick={onMenu} aria-label="เมนูทั้งหมด">
            <Menu size={18} />
            <span>เมนูทั้งหมด</span>
          </button>
        </div>
      </header>
      <section className="g-copy" aria-live="polite">
        <div className="g-label">
          <i /> 0{stop + 1} &nbsp; / &nbsp; {label}
        </div>
        <h1 key={title} lang="en">
          {title}
        </h1>
        <div className="g-data">
          {server ? (
            <>
              <i data-state={state} />
              <b>{state}</b>
              <span>
                {stop === 0
                  ? `${server.record.name} · Java ${server.record.minecraftVersion} · พอร์ต ${server.record.port}`
                  : stop === 1
                    ? `${server.record.name} · บันทึกสดและคำสั่งเซิร์ฟเวอร์`
                    : stop === 2
                      ? `${server.record.name} · Fabric · Modrinth`
                      : `${server.record.name} · ${(server.record.worldDir || 'world').split(/[\\/]/).pop()}`}
              </span>
            </>
          ) : (
            name
          )}
        </div>
        <div className="g-actions">
          <button className="g-primary" onClick={() => open(server ? id : 'create-server')}>
            {server ? action : 'สร้างเซิร์ฟเวอร์'} <ArrowUpRight size={17} />
          </button>
          <button className="g-explore" onClick={enter}>
            <Box size={16} /> เข้าเกาะ 3D
          </button>
        </div>
      </section>
      <div className="g-guide">
        {fallback ? (
          'ภาพนิ่ง · WebGL 2 ไม่พร้อม'
        ) : (
          <>
            <Rotate3d size={17} />
            <span className="g-guide-desk"> ลากเพื่อหมุน · เลื่อนเพื่อซูม · WASD เดิน</span>
            <span className="g-guide-touch"> ลากหมุน · แตะเปลี่ยนห้อง</span>
          </>
        )}
      </div>
      <footer className="g-floor">
        {motion ? (
          <button
            className="g-tour"
            aria-pressed={tour}
            onClick={() => {
              setPaused(false);
              setTour(!tour);
              if (!tour) setStop((stop + 1) % 4);
            }}
          >
            {tour ? <Pause size={15} /> : <Play size={15} />} {tour ? 'หยุดทัวร์' : 'เริ่มทัวร์'}
          </button>
        ) : (
          <button className="g-tour" onClick={() => move(stop + 1)}>
            จุดถัดไป <ChevronRight size={16} />
          </button>
        )}
        <nav aria-label="จุดชมแกลเลอรี">
          {stops.map(([t, l], i) => (
            <button
              key={t}
              title={l}
              aria-current={stop === i ? 'step' : undefined}
              onClick={() => move(i)}
            >
              <b>0{i + 1}</b>
              <span>{l}</span>
            </button>
          ))}
        </nav>
        <div className="g-arrows">
          {motion && (
            <button
              aria-label={paused ? 'เล่นภาพเคลื่อนไหว' : 'พักภาพเคลื่อนไหว'}
              title={paused ? 'เล่นภาพเคลื่อนไหว' : 'พักภาพเคลื่อนไหว'}
              onClick={() => {
                setTour(false);
                setPaused(!paused);
              }}
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
            </button>
          )}
          <button aria-label="จุดก่อนหน้า" onClick={() => move(stop - 1)}>
            <ArrowLeft size={20} />
          </button>
          <button aria-label="จุดต่อไป" onClick={() => move(stop + 1)}>
            <ArrowRight size={20} />
          </button>
        </div>
      </footer>
    </main>
  );
}
