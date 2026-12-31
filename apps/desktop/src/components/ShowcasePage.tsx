import { useEffect, useRef, useState } from 'react';
import type { Tool } from './cabin';
import type { PerformanceMode, ServerInstanceView } from '../types/ipc';

type Props = {
  instances: ServerInstanceView[];
  selectedId: string;
  night: boolean;
  reduced: boolean;
  mode: PerformanceMode;
  onOpen?: (id: Tool) => void;
};

/**
 * The orbiting "3D World" card: the owner's own voxel island, turning slowly on a
 * dark field the way a gallery cover would. It runs on the same WebGL scene as the
 * home (walk.ts), so the model is real and interactive: drag to turn, scroll to
 * zoom, Enter to walk in. Under reduced motion or Performance mode it holds still.
 */
export function ShowcasePage({ instances, selectedId, night, reduced, mode, onOpen }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);
  const live = useRef({ night, mode, reduced, onOpen });
  live.current = { night, mode, reduced, onOpen };
  const server = instances.find((s) => s.record.id === selectedId);
  const world = server?.record.worldDir?.split(/[\\/]/).pop() || 'world';

  useEffect(() => {
    let alive = true;
    let dispose: (() => void) | null = null;
    import('./walk')
      .then(({ startWalk }) => {
        if (!alive || !canvas.current) return;
        const walk = startWalk(
          canvas.current,
          [],
          () => ({ ...live.current, open: (id: Tool) => live.current.onOpen?.(id) }),
          () => {},
          document.createElement('span'),
          () => {},
        );
        walk.refresh();
        setFallback(walk.fallback);
        dispose = () => walk.dispose();
      })
      .catch(() => {
        if (alive) setFallback(true);
      });
    return () => {
      alive = false;
      dispose?.();
    };
    // The engine reads night / mode / reduced live through opts(); mounting once is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <article className="showcase">
      <header className="showcase-intro">
        <p className="wild-eyebrow">
          <span>3D WORLD</span> · SHOWCASE
        </p>
        <h2 className="showcase-title">โลกของคุณ ในทุกมุมมอง</h2>
        <p className="showcase-lede">
          เกาะบล็อกและบ้านไม้หลังเดียวกันกับหน้าแรก หมุนให้ดูได้ตลอดเวลา ลากเพื่อหมุนเอง ล้อเลื่อนเพื่อซูม
          แล้วกด Enter ที่เกาะเพื่อเดินเข้าไปข้างใน
        </p>
      </header>

      <div className="showcase-card">
        <div className="showcase-stage">
          <div className="showcase-sky" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <canvas
            ref={canvas}
            tabIndex={0}
            aria-label={fallback ? 'ภาพเกาะบล็อกและบ้านไม้' : 'โมเดล 3D เกาะบล็อกและบ้านไม้ ลากเพื่อหมุน ล้อเลื่อนเพื่อซูม กด Enter เพื่อเข้าบ้าน'}
          />
          <span className="showcase-clouds" aria-hidden="true" />
          {fallback && <span className="showcase-fallback">โหมดภาพนิ่ง · WebGL 2 ไม่พร้อม</span>}
        </div>
        <span className="showcase-badge">
          {server?.runtime.state === 'online' && <i aria-hidden="true" />}
          {server ? server.runtime.state.toUpperCase() : 'PREVIEW'}
        </span>
        <span className="showcase-chip">3D World</span>
        <footer className="showcase-foot">
          <div>
            <strong>{server?.record.name || 'Block Tour Island'}</strong>
            <span>
              {server
                ? `Java ${server.record.minecraftVersion} · ${world} · :${server.record.port}`
                : 'Minecraft · voxel diorama · 6 บท'}
            </span>
          </div>
          <span className="showcase-arrow" aria-hidden="true">
            ↗
          </span>
        </footer>
      </div>

      <ol className="showcase-legend" aria-label="บทของโลก">
        {['เกาะกลางป่า', 'น้ำตกและทะเลสาบ', 'ระเบียงหน้าบ้าน', 'โต๊ะทำงาน', 'ชั้นหนังสือ', 'หีบสมบัติ'].map(
          (name, i) => (
            <li key={name}>
              <span>{String(i + 1).padStart(2, '0')}</span>
              {name}
            </li>
          ),
        )}
      </ol>
      <p className="showcase-note">
        โมเดลเดียวกับหน้าแรก · กล้องออร์บิตอัตโนมัติในโหมด Balanced / Visual · หยุดนิ่งในโหมดลดการเคลื่อนไหว
      </p>
    </article>
  );
}
