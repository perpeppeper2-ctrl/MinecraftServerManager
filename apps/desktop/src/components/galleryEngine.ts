import * as T from 'three';
import { galleryModel } from './galleryModel';
import type { PerformanceMode } from '../types/ipc';

type Settings = {
  mode: PerformanceMode;
  night: boolean;
  reduced: boolean;
  paused: boolean;
  hidden: boolean;
  name: string;
  state: string;
  stop: number;
  action: (i: number) => void;
  lost: () => void;
};
// Each shot has an eye, a look target and a vertical angle of view.
const views = [
  [-2.74, 1.58, 4.27, -1.34, 1.82, -2.32, 47],
  [3.18, 1.57, 1.26, 4.78, 1.55, -2.68, 48],
  [-2.38, 1.58, 1.91, -5.25, 1.61, -2.16, 51],
  [1.5, 2.56, 1.56, -0.62, 1.97, -2.32, 47],
];
const mobile = [
  [-0.6, 1.6, 5.61, 0, 0.91, -2.32, 57],
  [4.68, 1.74, 2.34, 5.29, 0.9, -2.75, 54],
  [-4.38, 1.63, 3.61, -4.45, 1, -2.29, 55],
  [0.9, 2.53, 4.3, 0, 1.42, -2.32, 58],
];
const clamp = T.MathUtils.clamp;
export function gallery(canvas: HTMLCanvasElement, get: () => Settings) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!context) throw new Error('WebGL2');
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  const model = galleryModel();
  const { floor, scene, cradle, hoops, island, mirror, uniforms } = model;
  // Oblique orthographic shadow map. The near plane sits just below the
  // ceiling. Static furniture needs only one depth prepass per mount.
  const light = new T.OrthographicCamera(-10, 10, 5, -5, 0.01, 5);
  light.position.set(0, 4.34, -2.4);
  light.up.set(0, 0, -1);
  light.lookAt(0, 0, -2.4);
  light.projectionMatrix.elements[8] = 0.018;
  light.projectionMatrix.elements[9] = -0.078;
  light.updateMatrixWorld();
  uniforms.shadowMatrix.value.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
  const depth = new T.WebGLRenderTarget(2048, 1024);
  depth.depthTexture = new T.DepthTexture(2048, 1024);
  const caster = new T.MeshDepthMaterial({ side: T.DoubleSide });
  scene.overrideMaterial = caster;
  for (const item of [cradle, island, floor]) item.visible = false;
  renderer.setRenderTarget(depth);
  renderer.render(scene, light);
  renderer.setRenderTarget(null);
  uniforms.shadowDepth.value = depth.depthTexture;
  scene.overrideMaterial = null;
  const probe = new T.WebGLCubeRenderTarget(128, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  const studio = new T.CubeCamera(0.08, 25, probe);
  studio.position.set(0, 2.09, -2.32);
  studio.update(renderer, scene);
  uniforms.studio.value = probe.texture;
  uniforms.capturing.value = 0;
  for (const item of [cradle, island, floor]) item.visible = true;
  const camera = new T.PerspectiveCamera(47, 1, 0.04, 35);
  const reflected = new T.PerspectiveCamera();
  let pose: number[] = [],
    from: number[] = [],
    dest: number[] = [],
    started = -1,
    duration = 0;
  let last = 0,
    raf = 0,
    time = 0,
    dirty = true,
    reflect = true,
    key = '',
    prevStop = -1,
    oldMode = '',
    phone = false;
  let spin = 0,
    tilt = 0,
    dx = 0,
    dy = 0,
    zoom = 0,
    px = 0,
    py = 0,
    x = 0,
    y = 0;
  const control = new AbortController(),
    signal = control.signal;
  const reset = () => {
    dx = dy = zoom = tilt = spin = px = py = x = y = 0;
  };
  function frameShot(snap: boolean) {
    const o = get();
    reset();
    dest = [...(phone ? mobile : views)[o.stop]];
    prevStop = o.stop;
    from = pose.slice();
    started = performance.now();
    duration = snap || o.reduced ? 0 : clamp(Math.abs(dest[0] - from[0]) * 180 + 1200, 1550, 2750);
    if (!duration) pose = dest.slice();
    dirty = reflect = true;
  }
  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    oldMode = get().mode;
    const ratio = Math.min(
      devicePixelRatio,
      Math.sqrt((oldMode === 'performance' ? 800000 : oldMode === 'balanced' ? 1400000 : 2550000) / (w * h)),
    );
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    uniforms.viewport.value.set(canvas.width, canvas.height);
    camera.aspect = w / h;
    phone = camera.aspect < 0.93;
    mirror.setSize(
      oldMode === 'performance' ? 256 : 512,
      Math.min(650, Math.max(96, Math.round(480 / camera.aspect))),
    );
    frameShot(true);
  }
  function invalidate() {
    if (oldMode !== get().mode) resize();
    if (prevStop !== get().stop) frameShot(false);
    dirty = reflect = true;
    if (!raf) raf = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    raf = 0;
    const o = get();
    if (document.hidden || o.hidden) return;
    const motion = !o.reduced && !o.paused && o.mode !== 'performance';
    const travelling = duration > 0;
    const dt = Math.min(0.067, (now - last) / 1000);
    if (!dirty && !travelling && !motion) return;
    if (!dirty && dt < (travelling || o.mode === 'visual' ? 0.015 : 0.032)) {
      raf = requestAnimationFrame(draw);
      return;
    }
    if (motion) time += dt;
    last = now;
    if (travelling) {
      const f = o.reduced ? 1 : T.MathUtils.smootherstep(now, started, started + duration);
      pose = from.map((v, i) => T.MathUtils.lerp(v, dest[i], f));
      // Pull back around the plinth on the cross-gallery dolly.
      pose[2] += Math.sin(f * Math.PI) * Math.min(1.4, Math.abs(from[0] - dest[0]) * 0.26);
      if (f >= 1) duration = 0;
      reflect = true;
    }
    const id = o.name + ' / ' + o.state;
    if (key !== id) {
      key = id;
      model.status(o.name, o.state);
    }
    uniforms.dark.value = o.night ? 1 : 0;
    const damp = motion ? 1 - Math.exp(-dt * 4) : 1;
    x += (px - x) * damp;
    y += (py - y) * damp;
    const shift = x + (motion ? 0.078 * Math.sin(time * 0.23) : 0);
    camera.position.set(clamp(pose[0] + shift + dx, -7.8, 7.8), pose[1] + y, clamp(pose[2] + dy, 0.3, 6.15));
    camera.lookAt(pose[3] + dx * 0.65, pose[4] + tilt, pose[5]);
    camera.fov = clamp(pose[6] + zoom, 28, 70);
    camera.updateProjectionMatrix();
    // True nested physical gimbal articulation: each ring pivots around its locked trunnion pins.
    cradle.rotation.y = -0.14 + spin * 0.72 + 0.16 * Math.sin(time * 0.19);
    hoops[0].rotation.x = 0.04 + 0.11 * Math.sin(time * 0.28);
    hoops[1].rotation.y = 0.24 + 0.22 * Math.sin(time * 0.34);
    hoops[2].rotation.x = -0.18 + 0.24 * Math.cos(time * 0.27);
    island.rotation.set(0.18, 0.54 + time * 0.18 + spin, 0.025);
    island.position.y = 2.105 + 0.026 * Math.sin(time * 0.92);
    if (reflect || (motion && Math.floor(time * 5) !== Math.floor((time - dt) * 5))) {
      reflected.copy(camera);
      reflected.position.y *= -1;
      const dir = camera.getWorldDirection(new T.Vector3());
      dir.y *= -1;
      reflected.lookAt(dir.add(reflected.position));
      floor.visible = false;
      renderer.setRenderTarget(mirror);
      // Unbind the reflection while rendering into its attachment.
      const uniform = uniforms.reflection as { value: T.Texture | null };
      uniform.value = null;
      renderer.render(scene, reflected);
      renderer.setRenderTarget(null);
      uniform.value = mirror.texture;
      floor.visible = true;
      reflect = false;
    }
    renderer.render(scene, camera);
    canvas.dataset.rendered = String(o.stop);
    dirty = false;
    if (motion || duration) raf = requestAnimationFrame(draw);
  }
  let down: null | { x: number; y: number; spin: number; tilt: number; dx: number } = null;
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      down = { x: e.clientX, y: e.clientY, spin, tilt, dx };
    },
    { signal },
  );
  const pick = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const cursor = new T.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      1 - ((e.clientY - r.top) / r.height) * 2,
    );
    const ray = new T.Raycaster();
    ray.setFromCamera(cursor, camera);
    const point = new T.Vector3();
    ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 0, 1), 2.32), point);
    if (point.distanceTo(new T.Vector3(0, 2.065, -2.32)) < 1.63) return 3;
    if (point.x > 3.3 && point.x < 7.5 && point.y < 2.75) return 1;
    if (point.x < -3.15 && point.y < 4.3) return 2;
    return -1;
  };
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (down) {
        const delta = e.clientX - down.x;
        spin = down.spin + delta * 0.009;
        dx = clamp(down.dx - delta * 0.004, -3.4, 3.4);
        tilt = clamp(down.tilt + (e.clientY - down.y) * 0.004, -1.4, 1.4);
        invalidate();
      } else {
        canvas.style.cursor = pick(e) >= 0 ? 'pointer' : 'grab';
        px = (e.clientX / innerWidth - 0.5) * 0.28;
        py = (e.clientY / innerHeight - 0.5) * 0.11;
      }
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) {
        const hit = pick(e);
        if (hit >= 0) get().action(hit);
      }
      down = null;
    },
    { signal },
  );
  canvas.addEventListener(
    'lostpointercapture',
    () => {
      down = null;
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerleave',
    () => {
      px = py = 0;
    },
    { signal },
  );
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      zoom = clamp(zoom + e.deltaY * 0.026, -18, 14);
      invalidate();
    },
    { signal, passive: false },
  );
  canvas.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.code === 'KeyW' || e.code === 'KeyS') dy = clamp(dy + (e.code === 'KeyW' ? -0.26 : 0.26), -4, 3);
      else if (e.code === 'KeyA' || e.code === 'KeyD')
        dx = clamp(dx + (e.code === 'KeyA' ? -0.25 : 0.25), -6, 6);
      else if (e.key === 'Home' || e.key === 'Escape') reset();
      else if (e.key === 'Enter') get().action(get().stop === 0 ? 3 : get().stop);
      else return;
      e.preventDefault();
      invalidate();
    },
    { signal },
  );
  canvas.addEventListener('webglcontextlost', () => get().lost(), { signal });
  const observer = new ResizeObserver(() => {
    resize();
    invalidate();
  });
  observer.observe(canvas);
  document.addEventListener('visibilitychange', invalidate, { signal });
  resize();
  invalidate();
  return {
    invalidate,
    dispose() {
      cancelAnimationFrame(raf);
      control.abort();
      observer.disconnect();
      depth.dispose();
      caster.dispose();
      probe.dispose();
      model.dispose();
      renderer.dispose();
    },
  };
}
