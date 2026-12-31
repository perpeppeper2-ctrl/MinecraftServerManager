import { useEffect, useState, type ReactNode, type PointerEvent } from 'react';
import { Maximize2, Minimize2, Minus, X, GripHorizontal, PanelsTopLeft } from 'lucide-react';

type Pane<T> = {
  id: T;
  x: number;
  y: number;
  w: number;
  h: number;
  full: boolean;
  hidden: boolean;
  closing: boolean;
};

const PAD_X = 10;
const PAD_TOP = 8;
const DOCK_RESERVE = 60;

function viewportArea() {
  return {
    x: PAD_X,
    y: PAD_TOP,
    w: Math.max(440, innerWidth - PAD_X * 2),
    h: Math.max(260, innerHeight - PAD_TOP - DOCK_RESERVE),
  };
}

function constrain<T>(p: Pane<T>) {
  const w = Math.min(innerWidth - PAD_X * 2, Math.max(440, p.w)),
    h = Math.min(innerHeight - PAD_TOP - DOCK_RESERVE, Math.max(260, p.h));
  return {
    ...p,
    w,
    h,
    x: Math.max(PAD_X, Math.min(innerWidth - w - PAD_X, p.x)),
    y: Math.max(PAD_TOP, Math.min(innerHeight - h - DOCK_RESERVE, p.y)),
  };
}

function centeredSlot() {
  const area = viewportArea();
  const w = Math.min(1140, area.w);
  const h = Math.min(820, area.h);
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

type DeskState<T> = {
  stack: Pane<T>[];
  order: T[];
};

export function useDesktops<T extends string>() {
  const [{ stack, order }, setDesk] = useState<DeskState<T>>({ stack: [], order: [] });

  const patch = (id: T, delta: Partial<Pane<T>>) =>
    setDesk((prev) => ({
      ...prev,
      stack: prev.stack.map((p) => (p.id === id ? constrain({ ...p, ...delta }) : p)),
    }));

  const bringToFront = (id: T) =>
    setDesk((prev) =>
      prev.order.at(-1) === id
        ? prev
        : { ...prev, order: [...prev.order.filter((x) => x !== id), id] },
    );

  function show(id: T) {
    setDesk((prev) => {
      const existing = prev.stack.find((p) => p.id === id);
      const nextOrder =
        prev.order.at(-1) === id ? prev.order : [...prev.order.filter((x) => x !== id), id];
      if (existing && !existing.hidden && !existing.closing) {
        return prev.order.at(-1) === id ? prev : { ...prev, order: nextOrder };
      }
      const slot = centeredSlot();
      const base: Pane<T> = existing
        ? constrain({ ...existing, hidden: false, closing: false })
        : constrain({
            id,
            ...slot,
            full: false,
            hidden: false,
            closing: false,
          });
      // Keep only one floating window visible at a time; each page keeps its own
      // tab and saved bounds/state in the dock without tiling or overlapping.
      const updated = prev.stack.map((p) =>
        p.id === id ? base : p.closing ? p : { ...p, hidden: true },
      );
      return {
        stack: existing ? updated : [...updated, base],
        order: nextOrder,
      };
    });
  }

  function close(id: T) {
    patch(id, { closing: true });
    window.setTimeout(() => {
      setDesk((prev) => ({
        stack: prev.stack.filter((p) => p.id !== id || !p.closing),
        order: prev.order.filter((x) => x !== id),
      }));
    }, 235);
  }

  useEffect(() => {
    const resize = () =>
      setDesk((prev) => ({ ...prev, stack: prev.stack.map(constrain) }));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  function grab(e: PointerEvent, p: Pane<T>, size = false) {
    if (p.full || e.button !== 0 || (e.target as Element).closest('button')) return;
    const x = e.clientX,
      y = e.clientY,
      el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (event: Event) => {
      const dx = (event as globalThis.PointerEvent).clientX - x,
        dy = (event as globalThis.PointerEvent).clientY - y;
      patch(p.id, size ? { w: p.w + dx, h: p.h + dy } : { x: p.x + dx, y: p.y + dy });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), {
      once: true,
    });
  }

  const visibleIds = new Set(stack.filter((p) => !p.hidden && !p.closing).map((p) => p.id));
  const top = [...order].reverse().find((id) => visibleIds.has(id));
  const minimizeAll = () =>
    setDesk((prev) => ({ ...prev, stack: prev.stack.map((p) => ({ ...p, hidden: true })) }));

  useEffect(() => {
    if (top) {
      const pane = document.getElementById('pane-' + top);
      if (!pane?.closest('.float-pane')?.contains(document.activeElement)) pane?.focus({ preventScroll: true });
    } else if (!document.querySelector('dialog[open]') && document.activeElement?.closest('.float-pane')) {
      document.querySelector<HTMLButtonElement>('.wild-menu')?.focus({ preventScroll: true });
    }
  }, [top]);

  const zIndexFor = (id: T) => (top === id ? 45 : 39);

  const render = (title: (id: T) => string, view: (id: T) => ReactNode, rail: (id: T) => ReactNode) => (
    <>
      {stack.map((p) => (
        <section
          key={p.id}
          role="dialog"
          aria-label={title(p.id)}
          inert={p.hidden || p.closing}
          data-front={top === p.id}
          className={'float-pane' + (p.closing ? ' closing' : p.hidden ? ' tucked' : '')}
          style={
            p.full
              ? { inset: '8px 8px 58px', zIndex: zIndexFor(p.id) }
              : { left: p.x, top: p.y, width: p.w, height: p.h, zIndex: zIndexFor(p.id) }
          }
          onPointerDownCapture={() => {
            if (top !== p.id) bringToFront(p.id);
          }}
          onFocusCapture={() => {
            if (top !== p.id) bringToFront(p.id);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
              e.stopPropagation();
              patch(p.id, { hidden: true });
            }
          }}
        >
          <div
            className="fp-head"
            onPointerDown={(e) => grab(e, p)}
            onDoubleClick={(e) => {
              if (!(e.target as Element).closest('button')) patch(p.id, { full: !p.full });
            }}
          >
            <GripHorizontal size={18} />
            <b>{title(p.id)}</b>
            <button title="ย่อ" aria-label="ย่อ" onClick={() => patch(p.id, { hidden: true })}>
              <Minus />
            </button>
            <button
              title={p.full ? 'คืนขนาด' : 'ขยาย'}
              aria-label={p.full ? 'คืนขนาด' : 'ขยาย'}
              onClick={() => patch(p.id, { full: !p.full })}
            >
              {p.full ? <Minimize2 /> : <Maximize2 />}
            </button>
            <button title="ปิด" aria-label="ปิด" onClick={() => close(p.id)}>
              <X />
            </button>
          </div>
          <div className="desk-body">{rail(p.id)}{view(p.id)}</div>
          {!p.full && (
            <div className="resize-handle" title="ลากเพื่อปรับขนาด" onPointerDown={(e) => grab(e, p, true)} />
          )}
        </section>
      ))}
      {!!stack.length && (
        <div className="float-dock">
          <button
            aria-label="เปิดเมนูหน้าต่าง"
            title="เปิดเมนู"
            onClick={() => document.querySelector<HTMLDialogElement>('.tour-drawer')?.showModal()}
          >
            ＋
          </button>
          <button
            title="ย่อหน้าต่าง"
            aria-label="ย่อหน้าต่าง"
            onClick={minimizeAll}
          >
            <PanelsTopLeft size={17} />
          </button>
          {stack.map((p) => (
            <button
              key={p.id}
              aria-pressed={p.id === top}
              onClick={() => (p.id === top ? patch(p.id, { hidden: true }) : show(p.id))}
            >
              {title(p.id)}
            </button>
          ))}
        </div>
      )}
    </>
  );
  return { render, show, top, minimizeAll, count: stack.length };
}
