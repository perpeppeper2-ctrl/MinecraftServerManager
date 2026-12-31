import * as T from 'three';
import { colors, makeIsland } from './island';

export type Tool =
  | 'servers'
  | 'mods'
  | 'worlds'
  | 'players'
  | 'settings'
  | 'launchers'
  | 'system'
  | 'plugins'
  | 'popular-mods'
  | 'console'
  | 'create-server'
  | 'monitoring'
  | 'backups'
  | 'resourcepacks';
type Vec = [number, number, number];
type Voxel = { pos: Vec; dims: Vec; rgb: number; tint: number };
export const defaults = {
  house: { title: 'Dashboard', page: 'system', effect: 'pulse' },
  door: { title: 'ประตู', page: null, effect: 'swing' },
  lake: { title: 'Worlds', page: 'worlds', effect: 'bob' },
  crate: { title: 'Mods & Plugins', page: 'mods', effect: 'lift' },
  monitor: { title: 'Server Control', page: 'servers', effect: 'pulse' },
  desk: { title: 'Settings', page: 'settings', effect: 'slide' },
  shelf: { title: 'Profiles', page: 'launchers', effect: 'slide' },
  atlas: { title: 'Worlds', page: 'worlds', effect: 'pulse' },
  chest: { title: 'Mods & Plugins', page: 'mods', effect: 'lift' },
  lamp: { title: 'Dashboard', page: 'system', effect: 'bob' },
  plant: { title: 'Resource Packs', page: 'resourcepacks', effect: 'bob' },
  bed: { title: 'Backups', page: 'backups', effect: 'pulse' },
  panel: { title: 'Console', page: 'console', effect: 'pulse' },
} as const;
export type Target = keyof typeof defaults;
export type Effect = 'bob' | 'pulse' | 'lift' | 'slide' | 'none';
export const links: Record<Target, { page: Tool | null; effect: Effect | 'swing'; title: string }> = {
  ...defaults,
};
type Layer = Target | 'land' | 'room' | 'smoke' | 'stream';

export function buildCabin(scene: T.Scene) {
  const bins = new Map<Layer, Voxel[]>();
  const add = (
    id: Layer,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rgb: number,
    tint = 1,
  ) => {
    if (!bins.has(id)) bins.set(id, []);
    bins.get(id)!.push({ pos: [x + w / 2, y + h / 2, z + d / 2], dims: [w, h, d], rgb, tint });
  };
  for (const {
    origin: [x, y, z],
    size: [w, h, d],
    material: m,
    tint,
  } of makeIsland(true)) {
    if (
      ['leaves', 'needles', 'pine', 'lime', 'log'].includes(m) &&
      y >= 1 &&
      y < 4 &&
      z + d > -4.8 &&
      z < 0 &&
      x + w > -4.8 &&
      x < 1.8
    )
      continue;
    const house =
      x >= -6.1 &&
      x < 3 &&
      z <= 1.2 &&
      z >= -6 &&
      y >= 0 &&
      ['wood', 'beam', 'trim', 'tile', 'roof', 'brick', 'cream', 'log', 'light', 'stone'].includes(m);
    const crate = x >= 1.39 && x < 3.5 && z >= 4.6 && z <= 6.1 && ['beam', 'gold', 'latch'].includes(m);
    const layer =
      m === 'smoke'
        ? 'smoke'
        : crate
          ? 'crate'
          : house
            ? 'house'
            : ['fall', 'pool', 'foam', 'water'].includes(m)
              ? h > 2
                ? 'stream'
                : 'lake'
              : 'land';
    add(layer, x, y, z, w, h, d, colors[m], tint);
    if (y === -1 && (m === 'grass' || m === 'turf'))
      add('land', x - 0.001, y - 0.001, z - 0.001, 1.002, 0.74, 1.002, colors.soil, tint);
  }
  const oak = 0xb36937,
    dark = 0x552d23,
    sand = 0xffcc85,
    brass = 0xffac38,
    iron = 0x212631;
  const room = (...a: [number, number, number, number, number, number, number]) => add('room', ...a);
  // Hollow timber shell, two jambs and a clear passage at x=-1.5.
  for (let j = 0; j < 10; j++) {
    const y = 0.4 * j,
      wood = [0xb87040, 0xb36a38, 0xbe7742][j % 3];
    room(-5, y, -5, 7, 0.395, 0.2, wood);
    for (const x of [-5, 1.8]) room(x, y, -4.8, 0.2, 0.395, 4.8, wood);
    for (const x of [-5, -0.75]) room(x, y, -0.15, 2.75, 0.395, 0.2, wood);
  }
  for (let i = 0; i < 12; i++) room(-4.8, 0, -4.8 + 0.4 * i, 6.6, 0.09, 0.393, i % 2 ? 0xcb8851 : 0xd99358);
  for (const x of [-4.83, 1.55, -3.22, -0.05]) room(x, 0.04, -4.82, 0.28, 3.99, 0.25, dark);
  for (const y of [0.09, 3.62]) {
    room(-4.8, y, -4.8, 6.6, 0.28, 0.17, dark);
    for (const x of [-4.8, 1.63]) room(x, y, -4.8, 0.17, 0.28, 4.8, dark);
  }
  for (const x of [-4, -2, 0]) room(x, 3.79, -4.75, 0.27, 0.26, 4.6, dark);
  for (const x of [-2.43, -0.75]) room(x, 0, -0.21, 0.18, 2.98, 0.52, dark);
  room(-2.25, 2.83, -0.19, 1.5, 1.18, 0.26, dark);
  // All door coordinates are local to its left hinge.
  add('door', 0, 0, -0.07, 1.5, 2.82, 0.14, dark);
  for (let i = 0; i < 5; i++)
    add('door', 0.06 + i * 0.28, 0.12, -0.09, 0.26, 2.58, 0.18, i % 2 ? oak : 0x9d5425);
  for (const y of [0.42, 2.31]) add('door', 0.02, y, -0.11, 1.45, 0.13, 0.22, iron);
  add('door', 1.15, 1.18, -0.2, 0.21, 0.21, 0.4, brass);
  for (const x of [-3.94, -0.2]) {
    room(x, 1.08, -0.23, 1.32, 1.95, 0.1, dark);
    for (const i of [0, 1])
      for (const j of [0, 1]) room(x + 0.1 + i * 0.59, 1.23 + j * 0.85, -0.25, 0.51, 0.77, 0.04, 0xffdda3);
  }
  // Recessed side window with divided lights, sill and a brass rail.
  room(1.71, 1.12, -3.78, 0.12, 1.96, 2.7, dark);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 2; j++)
      room(1.68, 1.27 + j * 0.86, -3.63 + i * 0.83, 0.06, 0.76, 0.74, j ? 0xffdc94 : 0xffb960);
  room(1.46, 1.04, -3.9, 0.37, 0.15, 2.93, oak);
  for (let i = 0; i < 4; i++) {
    room(-4.8, 0.32, -4.19 + i, 0.13, 3.51, 0.11, dark);
    room(-4.8, 2.85, -4.5 + i, 0.2, 0.11, 0.81, oak);
  }
  room(-4.72, 1.29, -3.16, 0.08, 1.33, 2.1, dark);
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 7; j++) {
      const h = Math.round(2 + Math.cos(i * 0.72) + 0.63 * Math.sin(i * 1.7));
      const color =
        j < h ? 0x186550 : j === h ? 0x65a855 : i === 8 && j === 5 ? 0xffdf65 : j > 4 ? 0x7ececd : 0xffb778;
      room(-4.63, 1.39 + j * 0.16, -3.065 + i * 0.16, 0.026, 0.161, 0.161, color);
    }
  // Woven rug, workbench, keyboard and console.
  for (const [i, c] of [dark, 0xeaa84b, 0x186559, 0x288478].entries())
    room(-3.04 + i * 0.09, 0.093 + i * 0.006, -2.94 + i * 0.09, 3.08 - i * 0.18, 0.008, 2.31 - i * 0.18, c);
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++)
      if (Math.abs(i) + Math.abs(j) === 2)
        room(-1.63 + i * 0.26, 0.121, -1.92 + j * 0.26, 0.26, 0.01, 0.26, sand);
  for (const x of [-2.92, -0.47])
    for (const z of [-4.4, -3.46]) add('desk', x, 0.09, z, 0.22, 0.98, 0.2, dark);
  add('desk', -3.04, 0.98, -4.5, 2.94, 0.19, 1.32, oak);
  add('desk', -3.04, 1.13, -4.5, 2.94, 0.07, 1.32, sand);
  for (let i = 0; i < 3; i++) {
    add('desk', -1, 0.22 + i * 0.25, -4.18, 0.72, 0.23, 0.88, 0x96502d);
    add('desk', -0.75, 0.28 + i * 0.25, -3.3, 0.21, 0.07, 0.07, brass);
  }
  add('monitor', -1.94, 1.2, -4.13, 0.81, 0.09, 0.48, iron);
  add('monitor', -1.61, 1.28, -4.02, 0.18, 0.43, 0.19, iron);
  add('monitor', -2.43, 1.53, -4.1, 1.77, 1.08, 0.21, iron);
  add('monitor', -2.35, 1.61, -3.881, 1.61, 0.92, 0.02, 0x0a4042);
  for (let i = 0; i < 14; i++)
    add(
      'monitor',
      -2.24 + i * 0.098,
      1.75,
      -3.845,
      0.065,
      0.09 + 0.31 * (0.5 + 0.5 * Math.sin(i * 1.7)),
      0.02,
      0x62ffbb,
    );
  for (let i = 0; i < 3; i++)
    add('monitor', -2.24 + i * 0.22, 2.37, -3.845, 0.14, 0.052, 0.02, [0xff7156, brass, 0x54fbb1][i]);
  add('panel', -2.17, 1.2, -3.62, 1.26, 0.055, 0.36, iron);
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 3; j++)
      add(
        'panel',
        -2.11 + i * 0.096,
        1.256,
        -3.58 + j * 0.099,
        0.08,
        0.024,
        0.077,
        (i + j) % 6 ? 0x768298 : sand,
      );
  // Ladder shelves and individually coloured spines.
  add('shelf', -4.63, 0.1, -4.52, 1.44, 3.26, 0.17, dark);
  for (const x of [-4.68, -3.3]) add('shelf', x, 0.1, -4.53, 0.11, 3.26, 0.79, dark);
  for (let j = 0; j <= 4; j++) {
    add('shelf', -4.65, 0.19 + j * 0.76, -4.53, 1.45, 0.11, 0.8, oak);
    if (j < 4)
      for (let i = 0; i < 8; i++) {
        const x = -4.54 + i * 0.155,
          y = 0.3 + j * 0.76,
          z = -3.89 + 0.04 * Math.sin(i * 8);
        add(
          'shelf',
          x,
          y,
          z - 0.43,
          0.141,
          0.43 + ((i + j * 2) % 4) * 0.068,
          0.43,
          [0xb53b28, 0x30698c, 0xd9922a, 0x338876, 0x753958][(i + 3 * j) % 5],
        );
        add('shelf', x, y + 0.09, z, 0.14, 0.049, 0.01, sand);
      }
  }
  // Framed relief map.
  add('atlas', 0.03, 1.43, -4.62, 1.64, 1.8, 0.12, dark);
  add('atlas', 0.11, 1.51, -4.49, 1.48, 1.64, 0.05, sand);
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 14; i++) {
      const v = Math.hypot(i - 6.5, j - 7.5) + Math.sin(i * 2 + j) + Math.cos(j * 1.4);
      const c =
        Math.abs(i - 6 - 2 * Math.sin(j * 0.6)) < 1
          ? 0x55bdd6
          : v < 3
            ? 0x367658
            : v < 5.5
              ? 0x97bd5c
              : v < 6.5
                ? 0xffdf89
                : 0x3499ae;
      add('atlas', 0.15 + 0.1 * i, 1.53 + 0.1 * j, -4.44, 0.101, 0.101, 0.04, c);
    }
  add('atlas', 0.98, 2.49, -4.39, 0.15, 0.15, 0.05, 0xff3c29);
  add('chest', 0.08, 0.14, -4.46, 1.53, 1.07, 1.06, dark);
  for (const y of [0.22, 0.91]) add('chest', 0.15, y, -4.48, 1.39, y < 0.8 ? 0.59 : 0.23, 1.11, brass);
  add('chest', 0.73, 0.65, -3.36, 0.22, 0.33, 0.11, 0xfff296);
  for (const x of [-2.95, 0.2]) {
    add('lamp', x, 3.26, -3.2, 0.07, 0.74, 0.07, iron);
    add('lamp', x - 0.19, 3.12, -3.39, 0.45, 0.14, 0.45, dark);
    add('lamp', x - 0.13, 2.75, -3.33, 0.33, 0.37, 0.33, 0xffdb70);
    add('lamp', x - 0.19, 2.68, -3.39, 0.45, 0.08, 0.45, dark);
  }
  // Side sleeping nook and slatted room divider.
  add('bed', -4.77, 0.1, -3.27, 1.21, 0.32, 2.62, dark);
  add('bed', -4.77, 0.42, -3.27, 1.21, 0.26, 2.62, 0xd05333);
  add('bed', -4.69, 0.68, -1.34, 1.03, 0.19, 0.55, 0xffefc5);
  for (let j = 0; j < 4; j++) room(-4.77 + j * 0.31, 0.1, -3.54, 0.13, 0.65, 0.13, dark);
  room(-4.77, 0.72, -3.56, 1.08, 0.15, 0.2, oak);
  add('plant', 0.96, 0.11, -1.46, 0.64, 0.6, 0.64, 0xd26b41);
  for (let i = 0; i < 7; i++)
    add(
      'plant',
      1.1 + 0.25 * Math.cos(i),
      0.73 + i * 0.13,
      -1.27 + 0.21 * Math.sin(i),
      0.38,
      0.31,
      0.37,
      i % 2 ? 0x5eaa40 : 0x338550,
    );
  const cube = new T.BoxGeometry(),
    material = new T.MeshLambertMaterial();
  const bytes = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < 256; i++) {
    const v = 235 + 18 * Math.sin(i * i * 34.55) - (i < 16 ? 16 : 0);
    bytes.set([v, v, v, 255], 4 * i);
  }
  const tex = new T.DataTexture(bytes, 16, 16);
  tex.magFilter = T.NearestFilter;
  tex.minFilter = T.NearestFilter;
  tex.needsUpdate = true;
  material.map = tex;
  const meshes = new Map<Layer, T.InstancedMesh>();
  for (const [key, items] of bins) {
    const mesh = new T.InstancedMesh(cube, material, items.length);
    mesh.name = key;
    mesh.castShadow = mesh.receiveShadow = true;
    const matrix = new T.Matrix4(),
      color = new T.Color();
    items.forEach(({ pos, dims, rgb, tint }, i) => {
      mesh.setMatrixAt(i, matrix.makeScale(...dims).setPosition(...pos));
      mesh.setColorAt(i, color.setHex(rgb).multiplyScalar(tint));
    });
    meshes.set(key, mesh);
    scene.add(mesh);
  }
  const door = meshes.get('door')!;
  door.position.set(-2.25, 0.09, 0.12);
  const ambient = new T.HemisphereLight(0xfff8ed, 0xc9bba8, 1.85);
  const sun = new T.DirectionalLight(0xffedd6, 2.45);
  sun.position.set(-9, 17, 11);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.1, far: 54 });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.024;
  sun.shadow.bias = -0.00025;
  const torch = new T.PointLight(0xffc276, 5, 6, 1.6);
  torch.position.set(-1.35, 2.8, -2.15);
  const glow = new T.PointLight(0x63ffc9, 1, 2.4);
  glow.position.set(-1.6, 1.93, -3.48);
  scene.add(ambient, sun, torch, glow);
  const dust = new T.InstancedMesh(cube, new T.MeshBasicMaterial({ color: 0xffebb4 }), 58);
  dust.frustumCulled = false;
  scene.add(dust);
  const matrix = new T.Matrix4();
  const selectable = Array.from(meshes.values());
  const flash = new Map<Target, number>();
  const pulse = new T.PointLight(0xffdda5, 0, 6);
  scene.add(pulse);
  const lit = new T.Vector3();
  function animate(now: number, openness: number, night: boolean, motion: boolean, inside: boolean) {
    const t = motion ? now * 0.001 : 0;
    door.rotation.y = -openness * 1.61;
    sun.intensity = night ? 0.56 : 2.23;
    sun.color.setHex(night ? 0x8fbaff : 0xffedd6);
    ambient.intensity = night ? 0.63 : 1.67;
    ambient.color.setHex(night ? 0xa7c2ff : 0xfff6e7);
    torch.intensity = 4.55 + 0.24 * Math.sin(5 * t) + 0.15 * Math.cos(9 * t);
    glow.intensity = 0.78 + 0.2 * Math.sin(3 * t);
    meshes.get('smoke')!.position.set(0.18 * Math.sin(t), 0.24 * Math.sin(t * 1.5), 0);
    meshes.get('stream')!.position.y = 0.065 * Math.sin(t * 4);
    dust.visible = motion;
    if (motion) {
      for (let i = 0; i < dust.count; i++) {
        const range = inside ? 2.6 : 11;
        const x = Math.sin(12.31 * i + t * 0.12) * range - 1.5,
          z = Math.cos(9.13 * i + t * 0.09) * (inside ? 1.9 : 8) - 2;
        const y = (i * 0.431 + t * 0.12) % (inside ? 3.7 : 8);
        const size = (inside ? 0.015 : 0.08) * (0.65 + 0.35 * Math.sin(i + t * 2));
        dust.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(x, y, z));
      }
      dust.instanceMatrix.needsUpdate = true;
    }
    pulse.intensity = 0;
    for (const [id, start] of flash) {
      const a = Math.min(1, (now - start) / 480),
        v = Math.sin(a * Math.PI),
        mesh = meshes.get(id)!;
      mesh.position.set(0, 0, 0);
      switch (links[id].effect) {
        case 'lift':
          mesh.position.y = 0.19 * v;
          break;
        case 'bob':
          mesh.position.y = 0.06 * v;
          break;
        case 'slide':
          mesh.position.z = 0.1 * v;
          break;
        case 'pulse':
          mesh.position.y = 0.045 * v;
          if (!mesh.boundingBox) mesh.computeBoundingBox();
          mesh.boundingBox!.getCenter(lit);
          pulse.position.copy(lit);
          pulse.position.z = mesh.boundingBox!.max.z + 0.66;
          pulse.intensity = v * 3;
          break;
      }
      if (a === 1) flash.delete(id);
    }
  }
  return {
    animate,
    selectable,
    flash,
    dispose: () => {
      for (const mesh of selectable) mesh.dispose();
      dust.dispose();
      dust.material.dispose();
      cube.dispose();
      material.dispose();
      tex.dispose();
      sun.shadow.dispose();
    },
  };
}
