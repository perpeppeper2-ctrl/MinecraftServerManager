import type { PerformanceMode } from '../types/ipc';

interface VoxelLoaderProps {
  label?: string;
  compact?: boolean;
}

/** Block-based loading animation inspired by Minecraft voxel blocks (GPU-light CSS transforms). */
export function VoxelLoader({ label = 'กำลังโหลด...', compact = false }: VoxelLoaderProps) {
  return (
    <span className={`voxel-loader ${compact ? 'compact' : ''}`} role="status" aria-live="polite">
      <span className="voxel-grid" aria-hidden="true">
        <span className="voxel-cube c1" />
        <span className="voxel-cube c2" />
        <span className="voxel-cube c3" />
        <span className="voxel-cube c4" />
      </span>
      {label && <span className="voxel-label">{label}</span>}
    </span>
  );
}

interface ServerStateBeaconProps {
  state: string;
}

/** Animated status beacon reflecting live server lifecycle state. */
export function ServerStateBeacon({ state }: ServerStateBeaconProps) {
  const normalized =
    state === 'online'
      ? 'online'
      : state === 'starting' || state === 'stopping' || state === 'preparing'
        ? 'transitioning'
        : state === 'failed'
          ? 'failed'
          : 'offline';
  return <span className={`state-beacon ${normalized}`} aria-hidden="true" />;
}

interface EmeraldParticlesProps {
  mode: PerformanceMode;
}

const PARTICLE_SEEDS = [
  { left: '6%', size: 4, delay: '0s', dur: '11s' },
  { left: '14%', size: 3, delay: '2.2s', dur: '13s' },
  { left: '24%', size: 5, delay: '4.1s', dur: '12s' },
  { left: '35%', size: 3, delay: '1.3s', dur: '14s' },
  { left: '46%', size: 4, delay: '5.5s', dur: '11.5s' },
  { left: '57%', size: 3, delay: '3.4s', dur: '13.5s' },
  { left: '66%', size: 5, delay: '0.8s', dur: '12.5s' },
  { left: '75%', size: 3, delay: '6.2s', dur: '14.5s' },
  { left: '83%', size: 4, delay: '2.8s', dur: '10.8s' },
  { left: '91%', size: 3, delay: '4.9s', dur: '13.2s' },
  { left: '29%', size: 4, delay: '7.1s', dur: '12.8s' },
  { left: '71%', size: 4, delay: '8.3s', dur: '11.8s' },
];

/** Bounded GPU-light ambient emerald particle layer (0 in Performance mode). */
export function EmeraldParticles({ mode }: EmeraldParticlesProps) {
  const count = mode === 'visual' ? 12 : mode === 'balanced' ? 6 : 0;
  if (count === 0) return null;

  return (
    <div className="emerald-particles" aria-hidden="true">
      {PARTICLE_SEEDS.slice(0, count).map((p, idx) => (
        <span
          key={idx}
          className="emerald-particle"
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            animationDelay: p.delay,
            animationDuration: p.dur,
          }}
        />
      ))}
    </div>
  );
}
