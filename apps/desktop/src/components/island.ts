// Coordinates are in blocks. +Y is up, +Z points toward the front door.
type Point = [number, number, number];
type Box = { origin: Point; size: Point; material: string; tint: number };
export type Camera = { yaw: number; pitch: number; zoom: number; target: Point };
export const overview: Camera = { yaw: 0.55, pitch: 0.49, zoom: 1, target: [0, 1.7, 0] };
export const plan: Camera = { yaw: 0, pitch: Math.PI / 2, zoom: 1.12, target: [0, 0, 0] };
export const stops = [
  { id: 'servers', title: 'Servers', at: [-2, 5, 0], yaw: 0.26 },
  { id: 'worlds', title: 'Worlds', at: [5.5, 2, -2.5], yaw: -0.28 },
  { id: 'mods', title: 'Mods', at: [2.8, 2, 5.3], yaw: -0.28 },
] as const;

export const colors: Record<string, number> = {
  soil: 0xa36b43,
  stone: 0x87868a,
  basalt: 0x555369,
  ore: 0x747585,
  grass: 0x92c541,
  turf: 0x79af37,
  pine: 0x34714a,
  needles: 0x469046,
  leaves: 0x649d2b,
  lime: 0x8fbf35,
  log: 0x734125,
  wood: 0xb97339,
  path: 0xe3b766,
  straw: 0xf8ce5b,
  beam: 0x542a1d,
  cream: 0xffe4aa,
  roof: 0xcd4922,
  tile: 0xf46625,
  trim: 0x762a1d,
  brick: 0xa9513c,
  water: 0x2cbadd,
  pool: 0x138fc2,
  foam: 0xb3f6f7,
  fall: 0x43d8ee,
  light: 0xffcf51,
  metal: 0x373142,
  latch: 0xffe591,
  rose: 0xff382c,
  white: 0xfff5d9,
  gold: 0xffa122,
  fern: 0x508824,
  smoke: 0xfff7e4,
  pink: 0xff8682,
};

export function makeIsland(walkable=false) {
  let seed = 76543;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const boxes: Box[] = [];
  function block(x: number, y: number, z: number, material: string, w = 1, h = 1, d = 1) {
    boxes.push({ origin: [x, y, z], size: [w, h, d], material, tint: 0.92 + random() * 0.13 });
  }
  const land = new Map<number, number>();
  const index = (x: number, z: number) => x + z * 100;
  function tree(x: number, y: number, z: number, fir = false) {
    block(x + 0.1, y, z + 0.1, 'log', 0.8, 5, 0.8);
    for (let l = 0; l < (fir ? 6 : 4); l++) {
      const r = (fir ? [2, 1, 2, 1, 1, 0] : [2, 2, 1, 1])[l];
      for (let a = -r; a <= r; a++)
        for (let b = -r; b <= r; b++) {
          if (r && Math.abs(a) + Math.abs(b) === 2 * r && random() < 0.82) continue;
          const bright = random() + l * 0.11 > 0.78;
          block(
            x + a,
            y + 2 + l,
            z + b,
            fir ? (bright ? 'needles' : 'pine') : bright ? 'lime' : 'leaves',
          );
        }
    }
  }
  for (let z = -9; z < 9; z++)
    for (let x = -11; x < 11; x++) {
      const u = Math.abs(x + 0.5) / 11,
        v = Math.abs(z + 0.5) / 9;
      const edge = Math.pow(u, 3) + Math.pow(v, 3);
      if (edge > 1.02 + random() * 0.15) continue;
      const stream =
        (z >= -3 && Math.abs(x - (5 - Math.floor((z + 1) / 4))) <= 1) ||
        (x - 5) ** 2 + (z - 1) ** 2 < 10;
      const path = z >= 0 && Math.abs(x + 2 - Math.floor((z + 1) / 4)) < 1.45;
      const y = stream
        ? -1
        : x >= 4 && z < -3
          ? 3 + Number(z < -5)
          : z < -5 || (x < -6 && z < 3)
            ? 1
            : 0;
      land.set(index(x, z), y);
      const bottom = -Math.floor(6.6 - edge * 2.7 + random() * 1.65);
      for (let j = bottom; j < y; j++) {
        let m = j < -3 ? (random() < 0.21 ? 'basalt' : random() < 0.08 ? 'ore' : 'stone') : 'soil';
        if (j === y - 1) m = stream ? 'stone' : path ? 'path' : random() < 0.46 ? 'grass' : 'turf';
        if (j === y - 2 && random() < 0.25) m = 'stone';
        block(x, j, z, m);
      }
      if (stream) block(x, -1, z, random() < 0.38 ? 'pool' : 'water', 1, 0.82, 1);
      if (!stream && !path && (x < -5 || x > 6 || z > 3) && random() < 0.46) {
        const tx = x + 0.44,
          tz = z + 0.42;
        block(tx, y, tz, 'fern', 0.11, 0.48, 0.11);
        block(tx - 0.12, y + 0.12, tz, 'leaves', 0.13, 0.21, 0.13);
        if (random() < 0.52)
          block(
            tx - 0.09,
            y + 0.4,
            tz - 0.09,
            random() < 0.52 ? 'rose' : random() < 0.5 ? 'white' : 'straw',
            0.32,
            0.29,
            0.32,
          );
        else block(tx + 0.2, y, tz, 'lime', 0.1, 0.3, 0.1);
      }
    }
  // Two drops, with separate ribbons of light on the water.
  for (const [x, z, h, bottom] of [
    [4, -3, 3.15, -0.2],
    [2, 8.98, -0.18, -6.8],
  ]) {
    for (let i = 0; i < 12; i++) {
      const low = bottom - (z > 0 ? random() * 1.6 : 0);
      block(
        x + i * 0.25,
        low,
        z,
        i % 4 === 0 ? 'fall' : i % 3 === 0 ? 'pool' : 'water',
        0.25,
        h - low,
        0.21 + random() * 0.12,
      );
      if (z < 0)
        block(x + i * 0.25, -0.17, z + 0.31, 'foam', 0.25, random() * 0.27, 0.4 + random() * 0.35);
    }
  }
  for (let x = 4; x <= 6; x++) block(x, 3, -5, 'water', 1, 0.15, 2);
  for (const [x, z] of [
    [-9, -3],
    [-8, 3],
    [8, -6],
    [2, -7],
    [-5, -7],
    [10, 3],
  ]) {
    tree(x, land.get(index(x, z)) ?? 0, z, z < -4 || x === 10);
  }
  // Timber house, plank siding, deep eaves, gable beams, chimney and divided windows.
  if(!walkable) for (let i = 0; i < 8; i++) block(-5, i * 0.5, -5, i === 0 ? 'stone' : 'wood', 7, 0.5, 5);
  for (const x of [-5, 1]) for (const z of [-5, 0]) block(x - 0.06, 0, z - 0.5, 'log', 1.12, 4.3, 0.74);
  for (let i = 0; i < 4; i++) {
    block(-5 + i, 4 + i, -5, 'cream', 7 - 2 * i, 1, 5);
    block(-5 + i, 4 + i, 0, 'beam', 7 - 2 * i, 0.17, 0.1);
  }
  block(-1.66, 4, 0, 'beam', 0.32, 3.9, 0.15);
  for (let i = -4; i <= 4; i++) {
    const y = 8 - Math.abs(i);
    block(i - 2.035, y - 0.42, -6, 'trim', 1.07, 0.61, 7.2);
    for (let j = -6; j < 1; j++) block(i - 2, y + 0.18, j, j % 2 === 0 ? 'roof' : 'tile', 1, 0.4, 1);
    block(i - 2, y + 0.18, 1, 'tile', 1, 0.4, 0.2);
  }
  block(-0.04, 5, -4, 'brick', 1.15, 3.9, 1.3);
  block(-0.2, 8.8, -4.15, 'stone', 1.46, 0.5, 1.55);
  for (let i = 0; i < 3; i++)
    block(
      0.16 + i * 0.43,
      9.8 + i * 0.94,
      -3.95,
      'smoke',
      0.45 + i * 0.16,
      0.48 + i * 0.1,
      0.52 + i * 0.15,
    );
  if(!walkable){
  block(-2.35, 0, 0, 'beam', 1.7, 3, 0.19);
  block(-2.12, 0.1, 0.19, 'log', 1.24, 2.66, 0.12);
  block(-1.2, 1.23, 0.32, 'latch', 0.19, 0.19, 0.14);
  }
  for (const x of [-3.98, -0.22]) {
    block(x, 1.2, 0.04, 'beam', 1.35, 1.85, 0.18);
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++)
        block(x + 0.13 + i * 0.6, 1.36 + j * 0.82, 0.24, 'light', 0.5, 0.7, 0.05);
    block(x - 0.14, 1, 0.02, 'log', 1.64, 0.27, 0.56);
  }
  for (const z of [-4, -2]) {
    block(2, 1.16, z, 'beam', 0.15, 1.83, 1.35);
    for (let i = 0; i < 2; i++) block(2.15, 1.32, z + 0.13 + i * 0.6, 'light', 0.06, 1.51, 0.47);
  }
  block(-2.8, 0, 0.42, 'stone', 2.6, 0.26, 1);
  for (let i = 0; i < 7; i++) block(1 + i * 0.89, 0.02, 2.43, 'wood', 0.84, 0.22, 1.66);
  for (const x of [1.25, 6.7, -4.23]) {
    const z = x < 0 ? 3.1 : 2.4;
    block(x, 0, z, 'log', 0.28, 2.08, 0.28);
    block(x - 0.14, 2, z - 0.14, 'metal', 0.57, 0.18, 0.57);
    block(x - 0.08, 2.18, z - 0.08, 'light', 0.46, 0.54, 0.46);
    block(x - 0.14, 2.72, z - 0.14, 'metal', 0.57, 0.13, 0.57);
  }
  for (let j = 0; j < 2; j++) {
    block(-7.3, 0.36 + j * 0.48, 5, 'wood', 4, 0.16, 0.15);
    for (let i = 0; i < 3; i++) block(-7.3 + i * 1.9, 0, 5, 'log', 0.31, 1.23, 0.31);
  }
  // Chest is the Mods landmark.
  block(1.4, 0, 4.68, 'beam', 1.98, 1.51, 1.34);
  for (const y of [0.12, 1.04]) block(1.52, y, 4.63, 'gold', 1.74, y < 1 ? 0.77 : 0.37, 1.43);
  block(2.17, 0.6, 6.06, 'latch', 0.39, 0.6, 0.14);
  for (const [x, z] of [
    [-6, 3],
    [8, 4],
    [-5, 6],
    [7, 5],
    [-7, 4],
  ]) {
    block(x, 0, z, 'gold', 0.81, 0.74, 0.82);
    block(x + 0.33, 0.74, z + 0.3, 'fern', 0.17, 0.21, 0.16);
  }
  return boxes;
}

// Discard faces shared by adjacent full cubes, then bake shade into each exposed face.
type Face = {
  point: Point;
  a: number;
  b: number;
  w: number;
  h: number;
  normal: number;
  sign: number;
  pixels: Uint32Array;
};
function surface(night: boolean) {
  const boxes = makeIsland();
  const key = (x: number, y: number, z: number) => x + 64 * y + 4096 * z;
  const solid = new Set<number>();
  for (const box of boxes) if (box.size.every((n) => n === 1)) solid.add(key(...box.origin));
  const faces: Face[] = [];
  const tileCache = new Map<string, Uint32Array>();
  for (const { origin, size, material, tint } of boxes) {
    for (let normal = 0; normal < 3; normal++)
      for (const sign of [-1, 1]) {
        const a = normal === 0 ? 2 : 0,
          b = normal === 1 ? 2 : 1;
        const point: Point = [...origin];
        if (sign > 0) point[normal] += size[normal];
        const neighbor: Point = [...origin];
        neighbor[normal] += sign;
        if (size.every((n) => n === 1) && solid.has(key(...neighbor))) continue;
        const top = normal === 1 && sign === 1;
        let shade =
          (top
            ? 1.08
            : normal === 1
              ? 0.51
              : normal === 0
                ? sign > 0
                  ? 0.68
                  : 0.88
                : sign > 0
                  ? 0.93
                  : 0.64) * tint;
        if (top) {
          const x = point[0] + size[0] * 0.5,
            z = point[2] + size[2] * 0.5;
          for (let k = 0; k < 10; k++) {
            const u = Math.floor(x - k * 0.53),
              v = Math.floor(z + k * 0.27);
            if (
              solid.has(key(u, Math.floor(point[1]) + k, v)) ||
              (u >= -5 && u < 2 && v < 0 && v >= -5 && point[1] + k < 5)
            ) {
              shade *= 0.75;
              break;
            }
          }
        }
        const level = Math.round(shade * 18);
        const id = material + level + top;
        let pixels = tileCache.get(id);
        if (!pixels) {
          pixels = new Uint32Array(64);
          for (let i = 0; i < 64; i++) {
            const grass = material === 'grass' || material === 'turf';
            const r = Math.sin((i + 3) * 462.42 + colors[material]) * 23714;
            const f = r - Math.floor(r);
            let c = colors[material];
            if (grass && !top && i < 40 + (i % 3) * 5) c = colors.soil;
            if (material === 'ore' && f > 0.79) c = 0x53e4df;
            if (material === 'brick' && (i % 32 < 8 || (i + Math.floor(i / 32) * 4) % 8 === 0))
              c = 0xe6b09b;
            const light = material === 'light';
            const grain = [
              'soil',
              'grass',
              'turf',
              'leaves',
              'lime',
              'pine',
              'needles',
              'stone',
              'basalt',
              'log',
              'ore',
            ].includes(material)
              ? 0.25
              : 0.09;
            const value = light
              ? 1
              : (level / 18) * (1 + grain * (f - 0.5)) * (i < 8 && !top ? 0.94 : 1);
            const channel = (shift: number, mult: number) =>
              Math.min(255, Math.round(((c >> shift) & 255) * value * (night && !light ? mult : 1)));
            pixels[i] =
              (255 << 24) | (channel(0, 0.86) << 16) | (channel(8, 0.61) << 8) | channel(16, 0.49);
          }
          tileCache.set(id, pixels);
        }
        faces.push({ point, a, b, w: size[a], h: size[b], normal, sign, pixels });
      }
  }
  return faces;
}

let cached: { night: boolean; faces: Face[] } | undefined;
const buffers = new WeakMap<HTMLCanvasElement, { out: ImageData; depth: Float32Array }>();

// Orthographic projection with a depth buffer. Redraw only on input or resize.
// Each face projects to a parallelogram, so inverse screen coordinates are affine.
export function renderIsland(
  canvas: HTMLCanvasElement,
  camera: Camera,
  night: boolean,
  moving = false,
  map = false,
) {
  if (!cached || cached.night !== night) cached = { night, faces: surface(night) };
  const ratio = map ? 1 : moving ? 0.78 : Math.min(1.65, 1760 / Math.max(1, canvas.clientWidth));
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio)),
    height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d')!;
  let buffer = buffers.get(canvas);
  if (!buffer || buffer.out.width !== width || buffer.out.height !== height) {
    buffer = { out: context.createImageData(width, height), depth: new Float32Array(width * height) };
    buffers.set(canvas, buffer);
  }
  const { out, depth } = buffer;
  const data = new Uint32Array(out.data.buffer);
  data.fill(0);
  depth.fill(0);
  const { yaw, pitch, zoom, target } = camera;
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    p = Math.cos(pitch),
    q = Math.sin(pitch);
  // Keep both the chimney and waterfall in frame until the user zooms in.
  let low = Infinity,
    high = -Infinity,
    leftEdge = Infinity,
    rightEdge = -Infinity;
  for (const {
    point: [x, y, z],
    a,
    b,
    w,
    h,
  } of cached.faces) {
    const dx = a === 0 ? w : 0,
      dy = b === 1 ? h : 0,
      dz = a === 2 ? w : b === 2 ? h : 0;
    const r = c * x - s * z,
      v = s * q * x - p * y + c * q * z;
    leftEdge = Math.min(leftEdge, r + Math.min(0, c * dx) + Math.min(0, -s * dz));
    rightEdge = Math.max(rightEdge, r + Math.max(0, c * dx) + Math.max(0, -s * dz));
    low = Math.min(low, v + Math.min(0, s * q * dx) - p * dy + Math.min(0, c * q * dz));
    high = Math.max(high, v + Math.max(0, s * q * dx) + Math.max(0, c * q * dz));
  }
  const fit = Math.max(0, Math.min(1, (2.18 - zoom) / 1.06));
  const full = Math.min(width / (rightEdge - leftEdge), height / (high - low)) * 0.94;
  const scale = full * fit + Math.min(width / 26, height / 23) * zoom * (1 - fit);
  const offsetX = fit * scale * (c * target[0] - s * target[2] - (leftEdge + rightEdge) / 2);
  const offsetY =
    fit * scale * (s * q * target[0] - p * target[1] + c * q * target[2] - (low + high) / 2);
  const right = [c * scale, 0, -s * scale],
    down = [s * q * scale, -p * scale, c * q * scale],
    eye = [s * p, q, c * p];
  function project(point: readonly number[]) {
    const x = point[0] - target[0],
      y = point[1] - target[1],
      z = point[2] - target[2];
    return [
      width * 0.5 + offsetX + right[0] * x + right[2] * z,
      height * 0.5 + offsetY + down[0] * x + down[1] * y + down[2] * z,
      64 + eye[0] * x + eye[1] * y + eye[2] * z,
    ];
  }
  for (const { point, a, b, w, h, normal, sign, pixels } of cached.faces) {
    if (eye[normal] * sign < 0.0001) continue;
    const [x, y, z] = project(point);
    const ax = right[a] * w,
      ay = down[a] * w,
      bx = right[b] * h,
      by = down[b] * h;
    const det = ax * by - ay * bx;
    const left = Math.max(0, Math.ceil(x + Math.min(0, ax) + Math.min(0, bx)));
    const end = Math.min(width, Math.ceil(x + Math.max(0, ax) + Math.max(0, bx)));
    const top = Math.max(0, Math.ceil(y + Math.min(0, ay) + Math.min(0, by)));
    const bottom = Math.min(height, Math.ceil(y + Math.max(0, ay) + Math.max(0, by)));
    for (let j = top; j < bottom; j++) {
      let u = ((left - x) * by - (j - y) * bx) / det,
        v = ((j - y) * ax - (left - x) * ay) / det;
      for (let k = left + j * width; k < end + j * width; k++, u += by / det, v -= ay / det) {
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const distance = z + u * w * eye[a] + v * h * eye[b];
        if (distance <= depth[k] + 0.00001) continue;
        depth[k] = distance;
        data[k] = pixels[Math.floor(u * 8) + 8 * Math.floor(v * 8)];
      }
    }
  }
  context.putImageData(out, 0, 0);
  return stops.map((stop) => {
    const [x, y] = project(stop.at);
    return [(100 * x) / width, (100 * y) / height];
  });
}
