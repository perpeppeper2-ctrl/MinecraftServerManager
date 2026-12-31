import { useLayoutEffect, useRef, type ReactNode } from 'react';
import Atropos from '../vendor/atropos/atropos.js';
import type { PerformanceMode } from '../types/ipc';

export function depthFor(mode: PerformanceMode, reduced: boolean) {
  if (reduced || mode === 'performance') return 0;
  return mode === 'visual' ? 1 : 0.55;
}

type Props = {
  scene?: boolean;
  depth: number;
  className?: string;
  children: ReactNode;
};

export function Parallax({ scene = false, depth, className = '', children }: Props) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !depth) return;
    const sky = scene ? el.closest('.at-home')?.querySelector<HTMLElement>('.landscape') : null;
    // Keep the canvas and its interactive landmarks on the same plane. Only
    // the scenery behind them should move independently of the camera.
    const tilt = Atropos({
      el,
      rotateTouch: false,
      duration: scene ? 260 : 185,
      rotateXMax: (scene ? 3.5 : 6) * depth,
      rotateYMax: (scene ? 4.5 : 7) * depth,
      activeOffset: (scene ? 28 : 24) * depth,
      shadow: false,
      highlight: !scene,
      onRotate: sky ? (x, y) => {
        sky.style.setProperty('--drift-x', -y * 3 + 'px');
        sky.style.setProperty('--drift-y', x * 2 + 'px');
      } : undefined,
    });
    return () => {
      tilt.destroy();
      el.classList.remove('atropos-active');
      sky?.style.removeProperty('--drift-x');
      sky?.style.removeProperty('--drift-y');
      el.querySelectorAll<HTMLElement>(
        '.atropos-scale, .atropos-rotate, .atropos-highlight, [data-atropos-offset]',
      ).forEach(node => node.removeAttribute('style'));
    };
  }, [scene, depth]);

  return (
    <div ref={root} className={`atropos ${scene ? 'depth-scene' : 'depth-card'} ${className}`}
      data-depth={depth}>
      <div className="atropos-scale">
        <div className="atropos-rotate">
          <div className="atropos-inner" data-atropos-offset={scene && depth ? 1.45 * depth : undefined}>
            {children}
            {!scene && <span className="atropos-highlight" aria-hidden="true" />}
          </div>
        </div>
      </div>
    </div>
  );
}
