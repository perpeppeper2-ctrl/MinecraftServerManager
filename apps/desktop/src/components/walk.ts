import * as T from 'three';
import { buildCabin, links, type Target, type Tool } from './cabin';
import { overview, renderIsland, stops, type Camera } from './island';
import type { PerformanceMode } from '../types/ipc';

export type Phase = 'outside' | 'entering' | 'inside' | 'leaving';
type Options = {
  night: boolean;
  mode: PerformanceMode;
  reduced: boolean;
  open: (id: Tool) => void;
};
type Pose = { pos: T.Vector3; yaw: number; pitch: number; fov: number; door: number };
type Orbit = Camera;
type RailStop = { kind: 'orbit'; orbit: Orbit } | { kind: 'pose'; pose: Pose };
type Travel =
  | { kind: 'orbit'; from: Orbit; to: Orbit; start: number; dur: number }
  | { kind: 'leg' }
  | { kind: 'transit' };
type Rail = { active: boolean; auto: boolean; index: number; stage: 'travel' | 'hold'; travel: Travel | null; holdUntil: number };

const clamp = T.MathUtils.clamp;
const mix = T.MathUtils.lerp;
const ease = (x: number) => T.MathUtils.smootherstep(x, 0, 1);
const nearAngle = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));
function blend(a: Pose, b: Pose, t: number): Pose {
  return {
    pos: a.pos.clone().lerp(b.pos, t),
    yaw: mix(a.yaw, nearAngle(a.yaw, b.yaw), t),
    pitch: mix(a.pitch, b.pitch, t),
    fov: mix(a.fov, b.fov, t),
    door: mix(a.door, b.door, t),
  };
}
const pose = (
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  fov: number,
  door = 0,
): Pose => ({ pos: new T.Vector3(x, y, z), yaw, pitch, fov, door });
const clonePose = (p: Pose): Pose => ({ pos: p.pos.clone(), yaw: p.yaw, pitch: p.pitch, fov: p.fov, door: p.door });
const copyOrbit = (c: Orbit): Orbit => ({ ...c, target: [...c.target] as Camera['target'] });
const porch = pose(-1.5, 1.8, 4.8, 0, -0.058, 61, 1);
const entry = pose(-1.5, 1.72, -0.53, 0, -0.017, 77, 1);
const positions = [
  [-1.5, 5.5, 0.1],
  [5.5, 2, -2.5],
  [2.4, 1.22, 5.85],
  [-1.5, 1.5, 0.39],
];

// The Glide Rail: three exterior shots (orbit), then three stations inside the cabin.
// Every stop is a real place in the same voxel model the user can also walk in freely.
const STATIONS: RailStop[] = [
  { kind: 'orbit', orbit: copyOrbit(overview) },
  { kind: 'orbit', orbit: { yaw: -0.5, pitch: 0.32, zoom: 1.78, target: [5.5, 1.4, 1.2] } },
  { kind: 'orbit', orbit: { yaw: 0.06, pitch: 0.13, zoom: 2.25, target: [-1.5, 1.9, 1.2] } },
  { kind: 'pose', pose: pose(-1.75, 1.6, -1.5, 0.26, 0.06, 62, 1) },
  { kind: 'pose', pose: pose(-1.8, 1.62, -1.5, 0.86, 0.02, 64, 1) },
  { kind: 'pose', pose: pose(-1.0, 1.55, -1.55, -0.38, -0.16, 64, 1) },
];
export const STATION_COUNT = STATIONS.length;

export function startWalk(
  canvas: HTMLCanvasElement,
  pins: (HTMLButtonElement | null)[],
  opts: () => Options,
  changed: (p: Phase) => void,
  hint: HTMLElement,
  station: (index: number | null, holding: boolean) => void,
) {
  let phase: Phase = 'outside',
    orbit: Orbit = copyOrbit(overview);
  let rail: Rail | null = null;
  let holdBase: Pose = pose(0, 0, 0, 0, 0, 28, 0);
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) {
    const draw = () => {
      const coords = renderIsland(canvas, orbit, opts().night);
      pins.forEach((p, i) => {
        if (p && coords[i]) {
          p.style.left = coords[i][0] + '%';
          p.style.top = coords[i][1] + '%';
          p.style.visibility = 'visible';
        }
      });
    };
    const jump = (i: number) => {
      const stop = STATIONS[i];
      const s = stops[i === 5 ? 2 : 0];
      orbit = stop.kind === 'orbit' ? copyOrbit(stop.orbit)
        : { yaw: s.yaw, pitch: 0.29, zoom: 2.1, target: [s.at[0], s.at[1] - 1, s.at[2]] };
      draw();
      station(i, true);
    };
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return {
      fallback: true,
      refresh: draw,
      view: (v: Camera) => {
        orbit = v;
        draw();
      },
      step: (dir: number) => {
        orbit.yaw += dir * 0.4;
        draw();
      },
      enter: () => {},
      exit: () => {},
      activate: (id: Target) => {
        if (id === 'door') return;
        const page = links[id].page;
        if (page) opts().open(page);
      },
      playTour: (i = 0) => jump(i),
      stopTour: () => {
        orbit = copyOrbit(overview);
        draw();
        station(null, false);
      },
      jumpTo: (i = 0) => jump(i),
      goto: (i = 0) => jump(i),
      dispose: () => ro.disconnect(),
    };
  }
  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(28, 1, 0.025, 180);
  const cabin = buildCabin(scene);
  const keys = new Set<string>();
  let width = 0,
    height = 0,
    dirty = true,
    animated = 0,
    last = 0,
    raf = 0,
    drag: { x: number; y: number; distance: number } | null = null;
  let desiredYaw = 0,
    desiredPitch = 0;
  const orbitPoseOf = (cam: Orbit): Pose => {
    const { yaw, pitch, zoom, target } = cam;
    const d = Math.max(55, 57 / camera.aspect) / zoom;
    const p = pose(0, 0, 0, yaw, -pitch, 28);
    p.pos
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(d)
      .add(new T.Vector3(...target));
    return p;
  };
  const orbitPose = () => orbitPoseOf(orbit);
  let current = orbitPose(),
    from = current,
    started = 0,
    legDur = 1000,
    home = copyOrbit(overview);
  let leg: Pose[] = [];
  let legOrbit: Orbit | undefined;
  const setPhase = (p: Phase) => {
    phase = p;
    changed(p);
    canvas.dataset.phase = p;
    hint.hidden = true;
    keys.clear();
    drag = null;
    dirty = true;
  };
  const refresh = () => {
    const o = opts();
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    camera.aspect = width / height;
    renderer.setPixelRatio(
      Math.min(
        o.mode === 'performance' ? 0.85 : o.mode === 'balanced' ? 1 : 1.45,
        1550 / width,
        devicePixelRatio * 1.3,
      ),
    );
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = o.mode !== 'performance';
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    if (phase === 'outside' && !animated && !rail?.active) current = orbitPose();
    dirty = true;
  };
  const ro = new ResizeObserver(refresh);
  ro.observe(canvas);
  refresh();
  setPhase('outside');

  /* ---------- Glide Rail ---------- */
  function arrive(index: number, now: number) {
    if (!rail) return;
    rail.index = index;
    rail.stage = 'hold';
    rail.travel = null;
    rail.holdUntil = now + (STATIONS[index].kind === 'orbit' ? 3600 : 4600);
    holdBase = clonePose(current);
    station(index, true);
    dirty = true;
  }
  function beginTransit(dir: 'entering' | 'leaving', target: Pose | Orbit) {
    const start = clonePose(current);
    const front = pose(-1.5, 7, 19, 0, -0.26, 40, 0.12);
    const center = pose(-1.5, 1.72, -1.38, 0, 0, 77, 1);
    let wps: Pose[];
    if (dir === 'entering') {
      wps = [start];
      if (start.pos.z < 6 || Math.abs(start.pos.x) > 32 || start.pos.y > 14)
        wps.push(pose(-1.5, 22, 3, 0, -1.35, 45, 0));
      wps.push(front, porch, entry, clonePose(target as Pose));
      legOrbit = undefined;
    } else {
      const want = copyOrbit(target as Orbit);
      const end = orbitPoseOf(want);
      wps = [start, center, porch, front];
      if (end.pos.z < 6 || Math.abs(end.pos.x) > 32) wps.push(pose(-1.5, 22, 3, 0, -1.35, 45, 0));
      wps.push(end);
      legOrbit = want;
    }
    leg = wps;
    started = performance.now();
    legDur = (wps.length - 1) * 760;
    if (rail) rail.travel = { kind: 'transit' };
    setPhase(dir);
  }
  function goTo(index: number, now = performance.now()) {
    station(index, false);
    const stop = STATIONS[index];
    if (!rail) rail = { active: true, auto: true, index, stage: 'hold', travel: null, holdUntil: 0 };
    rail.index = index;
    rail.stage = 'travel';
    rail.travel = null;
    animated = 0;
    if (phase === 'outside') {
      if (stop.kind === 'orbit') {
        rail.travel = { kind: 'orbit', from: copyOrbit(orbit), to: stop.orbit, start: now, dur: 4200 };
      } else {
        beginTransit('entering', stop.pose);
      }
    } else if (phase === 'inside') {
      if (stop.kind === 'orbit') {
        beginTransit('leaving', stop.orbit);
      } else {
        leg = [clonePose(current), clonePose(stop.pose)];
        started = now;
        legDur = 3600;
        rail.travel = { kind: 'leg' };
      }
    }
    dirty = true;
  }
  function playTour(index = 0) {
    const i = ((index % STATIONS.length) + STATIONS.length) % STATIONS.length;
    rail = { active: true, auto: true, index: i, stage: 'hold', travel: null, holdUntil: 0 };
    goTo(i);
    canvas.focus({ preventScroll: true });
  }
  function stopTour() {
    if (!rail || !rail.active) {
      station(null, false);
      return;
    }
    const stop = STATIONS[rail.index];
    if (rail.stage === 'travel' && rail.travel) {
      if (rail.travel.kind === 'orbit') {
        orbit = copyOrbit(rail.travel.to);
        current = orbitPose();
        setPhase('outside');
      } else if (stop.kind === 'pose') {
        current = clonePose(stop.pose);
        desiredYaw = current.yaw;
        desiredPitch = current.pitch;
        setPhase('inside');
      } else if (stop.kind === 'orbit') {
        orbit = copyOrbit(stop.orbit);
        current = orbitPose();
        setPhase('outside');
      }
    } else if (stop.kind === 'pose') {
      desiredYaw = current.yaw;
      desiredPitch = current.pitch;
    } else {
      current = orbitPose();
    }
    rail.active = false;
    rail.auto = false;
    rail.stage = 'hold';
    rail.travel = null;
    holdBase = clonePose(current);
    station(null, false);
    dirty = true;
  }
  // Glide to a chapter from wherever the camera is right now (no autoplay afterwards).
  function goto(index: number) {
    canvas.focus({ preventScroll: true });
    const i = ((index % STATIONS.length) + STATIONS.length) % STATIONS.length;
    const now = performance.now();
    rail = { active: true, auto: false, index: i, stage: 'travel', travel: null, holdUntil: 0 };
    animated = 0;
    station(i, false);
    if (phase === 'outside') {
      if (STATIONS[i].kind === 'orbit') {
        rail.travel = { kind: 'orbit', from: copyOrbit(orbit), to: (STATIONS[i] as { orbit: Orbit }).orbit, start: now, dur: 1900 };
      } else beginTransit('entering', (STATIONS[i] as { pose: Pose }).pose);
    } else if (phase === 'inside') {
      if (STATIONS[i].kind === 'orbit') beginTransit('leaving', (STATIONS[i] as { orbit: Orbit }).orbit);
      else {
        leg = [clonePose(current), clonePose((STATIONS[i] as { pose: Pose }).pose)];
        started = now;
        legDur = 1900;
        rail.travel = { kind: 'leg' };
      }
    }
    dirty = true;
  }
  function jumpTo(index: number) {
    const i = ((index % STATIONS.length) + STATIONS.length) % STATIONS.length;
    const stop = STATIONS[i];
    rail = { active: true, auto: false, index: i, stage: 'hold', travel: null, holdUntil: Infinity };
    if (stop.kind === 'orbit') {
      orbit = copyOrbit(stop.orbit);
      current = orbitPose();
      setPhase('outside');
    } else {
      current = clonePose(stop.pose);
      desiredYaw = current.yaw;
      desiredPitch = current.pitch;
      setPhase('inside');
    }
    holdBase = clonePose(current);
    station(i, true);
    dirty = true;
  }

  function view(v: Camera) {
    if (phase !== 'outside') return;
    if (rail?.active) {
      rail.active = false;
      rail.auto = false;
      rail.travel = null;
      station(null, false);
    }
    orbit = copyOrbit(v);
    from = current;
    animated = performance.now();
    dirty = true;
  }
  const step = (dir: number) => view({ ...orbit, yaw: orbit.yaw + dir * 0.42 });
  function enter() {
    if (phase !== 'outside') return;
    if (rail?.active) {
      rail.active = false;
      rail.auto = false;
      rail.travel = null;
      station(null, false);
    }
    home = copyOrbit(orbit);
    animated = 0;
    // Approach from above the tree line even if the user is behind the cottage.
    const front = pose(-1.5, 7, 19, 0, -0.26, 40, 0.12);
    const high = pose(-1.5, 22, 3, 0, -1.35, 45, 0);
    leg = [
      current,
      ...(current.pos.z < 6 || Math.abs(current.pos.x) > 32 ? [high] : []),
      front,
      porch,
      entry,
    ];
    legOrbit = undefined;
    started = performance.now();
    legDur = (leg.length - 1) * 625;
    canvas.focus({ preventScroll: true });
    setPhase('entering');
  }
  function exit() {
    if (phase !== 'inside') return;
    if (rail?.active) {
      rail.active = false;
      rail.auto = false;
      rail.travel = null;
      station(null, false);
    }
    orbit = copyOrbit(home);
    const center = pose(-1.5, 1.72, -1.38, 0, 0, 77, 1);
    const front = pose(-1.5, 7, 19, 0, -0.26, 40, 0.12),
      end = orbitPose();
    leg = [
      current,
      center,
      porch,
      front,
      ...(end.pos.z < 6 || Math.abs(end.pos.x) > 32 ? [pose(-1.5, 22, 3, 0, -1.35, 45, 0)] : []),
      end,
    ];
    legOrbit = copyOrbit(orbit);
    started = performance.now();
    legDur = (leg.length - 1) * 625;
    setPhase('leaving');
  }
  const ray = new T.Raycaster(),
    mouse = new T.Vector2();
  function pick(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height);
    ray.setFromCamera(mouse, camera);
    const id = ray.intersectObjects(cabin.selectable, false)[0]?.object.name;
    if (!id) return;
    if (id === 'room' && phase === 'outside') return 'house';
    if (id === 'stream') return 'lake';
    if (phase === 'inside' && id === 'house') return;
    if (Object.hasOwn(links, id)) return id as Target;
  }
  function activate(id: Target) {
    const page = links[id].page;
    if (!page) {
      if (phase === 'outside') enter();
      else exit();
      return;
    }
    if (!opts().reduced && links[id].effect !== 'none') cabin.flash.set(id, performance.now());
    dirty = true;
    opts().open(page);
  }
  const events = new AbortController(),
    arg = { signal: events.signal };
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || !['inside', 'outside'].includes(phase)) return;
      if (rail?.active) stopTour();
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, distance: 0 };
      hint.hidden = true;
    },
    arg,
  );
  let hoverAt = 0;
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!drag) {
        if (performance.now() - hoverAt < 55 || !['inside', 'outside'].includes(phase)) return;
        hoverAt = performance.now();
        const id = pick(e);
        hint.hidden = !id;
        canvas.style.cursor = id ? 'pointer' : 'grab';
        if (id) {
          hint.textContent =
            id === 'door' ? (phase === 'inside' ? 'ออกจากบ้าน' : 'เข้าบ้าน') : links[id].title;
          hint.style.left = clamp(e.offsetX + 12, 6, width - 158) + 'px';
          hint.style.top = clamp(e.offsetY - 42, 6, height - 42) + 'px';
        }
        return;
      }
      const x = e.clientX - drag.x,
        y = e.clientY - drag.y;
      drag.distance += Math.abs(x) + Math.abs(y);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.distance < 4) return;
      if (phase === 'inside') {
        desiredYaw -= x * 0.006;
        desiredPitch = clamp(desiredPitch - y * 0.006, -1.33, 1.33);
      } else if (orbit.pitch < 1.55) {
        orbit = {
          ...orbit,
          yaw: orbit.yaw - x * 0.008,
          pitch: clamp(orbit.pitch + y * 0.005, 0.08, 1.43),
        };
        current = orbitPose();
        animated = 0;
      }
      dirty = true;
    },
    arg,
  );
  canvas.addEventListener(
    'pointerleave',
    () => {
      hint.hidden = true;
    },
    arg,
  );
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (drag && drag.distance < 5) {
        const target = pick(e);
        if (target) activate(target);
      }
      drag = null;
    },
    arg,
  );
  canvas.addEventListener(
    'lostpointercapture',
    () => {
      drag = null;
    },
    arg,
  );
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (phase !== 'outside') return;
      e.preventDefault();
      view({ ...orbit, zoom: clamp(orbit.zoom * Math.exp(-e.deltaY * 0.001), 0.76, 2.6) });
    },
    { ...arg, passive: false },
  );
  canvas.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (rail?.active && ['Escape', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) {
        stopTour();
        e.preventDefault();
        return;
      }
      if (phase === 'outside') {
        if (e.key === 'Enter') enter();
        else if (e.key === 'Home' || e.key === 'Escape') view(overview);
        else if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code))
          step(['ArrowLeft', 'KeyA'].includes(e.code) ? -1 : 1);
        else if (e.code === 'ArrowUp' || e.code === 'ArrowDown')
          view({ ...orbit, pitch: clamp(orbit.pitch + (e.code === 'ArrowUp' ? 0.1 : -0.1), 0.1, 1.4) });
        else return;
      } else if (phase === 'inside') {
        if (e.key === 'Escape') exit();
        else if (
          ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
            e.code,
          )
        )
          keys.add(e.code);
        else return;
      } else return;
      e.preventDefault();
      dirty = true;
    },
    arg,
  );
  canvas.addEventListener('keyup', (e) => keys.delete(e.code), arg);
  canvas.addEventListener('blur', () => keys.clear(), arg);
  window.addEventListener('blur', () => keys.clear(), arg);
  function move(dt: number) {
    const k = (id: string) => Number(keys.has(id));
    desiredYaw += (k('ArrowLeft') - k('ArrowRight')) * dt * 1.85;
    const factor = opts().reduced ? 1 : 1 - Math.exp(-dt * 24);
    current.yaw = mix(current.yaw, desiredYaw, factor);
    current.pitch = mix(current.pitch, desiredPitch, factor);
    const f = k('KeyW') - k('KeyS') + k('ArrowUp') - k('ArrowDown'),
      r = k('KeyD') - k('KeyA');
    const speed = (2.3 * dt) / Math.max(1, Math.hypot(f, r)),
      sn = Math.sin(current.yaw),
      cs = Math.cos(current.yaw);
    const p = current.pos,
      x = p.x + speed * (r * cs - f * sn),
      z = p.z - speed * (f * cs + r * sn);
    const valid = (x: number, z: number) =>
      x > -3.31 &&
      x < 1.38 &&
      z > -2.93 &&
      z < -0.4 &&
      !(x > 0.52 && z > -2.01) &&
      !(x > 1.01 && z < -2.57);
    if (valid(x, p.z)) p.x = x;
    if (valid(p.x, z)) p.z = z;
    if (z >= -0.4 && Math.abs(p.x + 1.5) < 0.51 && f > 0 && cs < -0.68) exit();
  }
  const projected = new T.Vector3();
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const o = opts(),
      inRoom = phase === 'inside',
      out = phase === 'outside',
      transit = !inRoom && !out;
    const railOn = !!(rail && rail.active);
    const railBusy = railOn && (!o.reduced || rail?.stage === 'travel');
    const drifting = out && !railOn && !o.reduced && o.mode !== 'performance' && !animated && !transit;
    const turning =
      inRoom && !railOn && Math.abs(desiredYaw - current.yaw) + Math.abs(desiredPitch - current.pitch) > 0.0002;
    const active = turning || keys.size || transit || animated || cabin.flash.size || drag || railBusy || drifting;
    if (!active && !dirty && (o.reduced || o.mode === 'performance')) {
      last = now;
      return;
    }
    const fps = active ? (o.mode === 'performance' ? 30 : 60) : o.mode === 'visual' ? 25 : 15;
    if (!dirty && now - last < 1000 / fps - 1) return;
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    dirty = false;

    if (rail && rail.active && rail.stage === 'travel' && rail.travel) {
      const t = rail.travel;
      if (t.kind === 'orbit') {
        const u = o.reduced ? 1 : clamp((now - t.start) / t.dur, 0, 1),
          e = 0.42 * ease(u) + 0.58 * u;
        orbit = {
          yaw: mix(t.from.yaw, nearAngle(t.from.yaw, t.to.yaw), e),
          pitch: mix(t.from.pitch, t.to.pitch, e),
          zoom: mix(t.from.zoom, t.to.zoom, e),
          target: [
            mix(t.from.target[0], t.to.target[0], e),
            mix(t.from.target[1], t.to.target[1], e),
            mix(t.from.target[2], t.to.target[2], e),
          ],
        };
        current = orbitPose();
        if (u >= 1) arrive(rail.index, now);
      } else if (t.kind === 'leg') {
        const u = o.reduced ? 1 : clamp((now - started) / legDur, 0, 1),
          e = 0.42 * ease(u) + 0.58 * u;
        current = blend(leg[0], leg[1], e);
        if (u >= 1) arrive(rail.index, now);
      }
    }
    if (rail && rail.active && rail.stage === 'hold') {
      const stop = STATIONS[rail.index];
      if (!o.reduced) {
        if (stop.kind === 'orbit') {
          orbit = { ...orbit, yaw: orbit.yaw + dt * 0.018 };
          current = orbitPose();
        } else {
          current.yaw = holdBase.yaw + Math.sin(now * 0.00039) * 0.012;
          current.pos.y = holdBase.pos.y + Math.sin(now * 0.00055) * 0.011;
        }
      }
      if (rail.auto && !o.reduced && now >= rail.holdUntil) goTo((rail.index + 1) % STATIONS.length, now);
    }

    if (transit) {
      const u = o.reduced ? 1 : clamp((now - started) / legDur, 0, 1);
      const s = (0.44 * ease(u) + 0.56 * u) * (leg.length - 1),
        i = Math.min(leg.length - 2, Math.floor(s));
      current = blend(leg[i], leg[i + 1], s - i);
      // Smooth through interior waypoints without stopping at the threshold.
      if (s > 0 && s < leg.length - 1) {
        const a = Math.max(0, Math.round(s) - 1),
          b = Math.min(leg.length - 1, Math.round(s) + 1);
        if (b - a === 2) {
          const n = s - a - 1;
          const d = 0.24;
          if (Math.abs(n) < d) {
            const l = blend(leg[a], leg[a + 1], 1 + n),
              r = blend(leg[a + 1], leg[b], n);
            current = blend(l, r, ease(0.5 + (0.5 * n) / d));
          }
        }
      }
      if (u === 1) {
        const arrivedPhase = phase === 'entering' ? 'inside' : 'outside';
        if (arrivedPhase === 'outside' && legOrbit) {
          orbit = copyOrbit(legOrbit);
          current = orbitPose();
        }
        setPhase(arrivedPhase);
        desiredYaw = current.yaw;
        desiredPitch = current.pitch;
        legOrbit = undefined;
        if (rail && rail.active && (!rail.travel || rail.travel.kind === 'transit')) arrive(rail.index, now);
      }
    } else if (inRoom) {
      if (!rail?.active) move(dt);
    } else if (animated) {
      const f = o.reduced ? 1 : clamp((now - animated) / 500, 0, 1);
      const end = orbitPose();
      current = blend(from, end, ease(f));
      const radius = mix(from.pos.length(), end.pos.length(), ease(f));
      if (current.pos.length() < radius * 0.85)
        current.pos.y += Math.sqrt(Math.max(0, radius ** 2 - current.pos.lengthSq())) * 0.85;
      if (f === 1) animated = 0;
    } else if (drifting) {
      // The concept keeps breathing at rest: a slow orbit drift over the island.
      orbit = { ...orbit, yaw: orbit.yaw + dt * 0.045 };
      current = orbitPose();
    }
    camera.position.copy(current.pos);
    camera.rotation.set(current.pitch, current.yaw, 0, 'YXZ');
    camera.fov = current.fov;
    camera.updateProjectionMatrix();
    const still = !o.reduced && o.mode !== 'performance';
    cabin.animate(now, current.door, o.night, still, inRoom);
    renderer.render(scene, camera);
    if (phase === 'outside')
      pins.forEach((pin, i) => {
        if (!pin) return;
        const [x, y, z] = positions[i];
        projected.set(x, y, z).project(camera);
        pin.style.left = (projected.x + 1) * 50 + '%';
        pin.style.top = (1 - projected.y) * 50 + '%';
        pin.style.visibility =
          i === 3 && (Math.cos(current.yaw) < 0.45 || current.pitch < -1.1) ? 'hidden' : 'visible';
      });
  }
  raf = requestAnimationFrame(frame);
  return {
    fallback: false,
    view,
    step,
    enter,
    exit,
    refresh,
    activate,
    playTour,
    stopTour,
    jumpTo,
    goto,
    dispose: () => {
      events.abort();
      cancelAnimationFrame(raf);
      ro.disconnect();
      cabin.dispose();
      renderer.dispose();
    },
  };
}
