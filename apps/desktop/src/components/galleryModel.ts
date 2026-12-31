import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colors, makeIsland } from './island';
import { finish } from './gallerySurface';

const tau = 2 * Math.PI;
const { sin, cos } = Math;
const wood = 0x97542e,
  oak = 0xb37a46,
  ink = 0x1e1b18,
  chalk = 0xe7d8bb,
  gold = 0xe0a556,
  champagne = 0xf2cf92,
  bronze = 0x6b4931,
  darkBronze = 0x3b2c22;
type XYZ = [number, number, number];

export function galleryModel() {
  const surface = finish(),
    { mat } = surface;
  const scene = new T.Scene();
  scene.background = new T.Color(0x161411);
  const solids: T.BufferGeometry[] = [];
  let seed = 31;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;

  function coat(g: T.BufferGeometry, k: number, c: number) {
    const col = new T.Color(c),
      count = g.attributes.position.count;
    const rgb = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) col.toArray(rgb, i * 3);
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    g.setAttribute('kind', new T.BufferAttribute(new Float32Array(count).fill(k), 1));
    g.deleteAttribute('uv');
    return g;
  }

  function add(
    g: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    k: number,
    c: number,
    rot: XYZ = [0, 0, 0],
    target: T.BufferGeometry[] = solids,
  ) {
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)));
    g.translate(x, y, z);
    target.push(coat(g, k, c));
  }

  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    k: number,
    c: number,
    a = 0,
  ) => add(new T.BoxGeometry(w, h, d), x, y, z, k, c, [0, a, 0]);
  const tube = (
    x: number,
    y: number,
    z: number,
    rt: number,
    rb: number,
    h: number,
    k: number,
    c: number,
    r: XYZ = [0, 0, 0],
    segs?: number,
    target: T.BufferGeometry[] = solids,
  ) => add(new T.CylinderGeometry(rt, rb, h, segs ?? (rt > 0.13 ? 96 : 28)), x, y, z, k, c, r, target);
  const oval = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    k: number,
    c: number,
    a = 0,
    rot: XYZ = [0, a, 0],
  ) => add(new T.SphereGeometry(1, 24, 16).scale(w, h, d), x, y, z, k, c, rot);
  function branch(a: XYZ, b: XYZ, r: number, c: number) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a));
    const g = new T.CylinderGeometry(r * 0.5, r, v.length(), 7);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()));
    add(g, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 5, c);
  }
  function vase(x: number, y: number, z: number, scale: number, c: number) {
    const ctrl = [
      [0.08, 0],
      [0.13, 0.06],
      [0.19, 0.18],
      [0.185, 0.28],
      [0.125, 0.37],
      [0.072, 0.44],
      [0.068, 0.495],
      [0.09, 0.545],
      [0.078, 0.555],
      [0.056, 0.49],
    ].map(([r, h]) => new T.Vector2(r * scale, h * scale));
    const smooth = new T.SplineCurve(ctrl).getPoints(28);
    add(new T.LatheGeometry(smooth, 48), x, y, z, 5, c);
  }

  const floor = new T.Mesh(coat(new T.PlaneGeometry(22, 19).rotateX(-Math.PI / 2), 0, 0xbda98f), mat);
  scene.add(floor);

  // Three bays, shadow gaps and recessed ceiling.
  box(0, 2.35, -4.35, 19, 4.7, 0.2, 6, chalk);
  box(0, 4.72, 0, 19, 0.18, 14, 8, 0x736454);
  for (const side of [-1, 1]) {
    box(9 * side, 2.36, 0, 0.12, 4.72, 14, 6, 0xad957a);
    box(2.53 * side, 2.23, -4.01, 0.12, 4.46, 0.24, 4, 0xffc26b);
    box(2.42 * side, 2.27, -3.91, 0.18, 4.54, 0.42, 1, ink);
    for (let i = 0; i < 9; i++) box(side * (2.63 + i * 0.092), 2.25, -3.92, 0.052, 4.5, 0.28, 2, wood);
    box(side * 2.41, 2.25, -3.68, 0.014, 4.5, 0.014, 3, bronze);
  }
  for (let i = -2; i <= 2; i++) box(i * 0.936, 2.27, -3.95, 0.932, 4.54, 0.42, 1, 0x2c2825);
  box(0, 0.074, -3.695, 4.71, 0.028, 0.023, 4, 0xffbc57);
  for (let j = 0; j < 4; j++) {
    const z = -3.39 + j * 2.79;
    box(0, 4.58, z, 18, 0.105, 0.19, 8, ink);
    for (let i = -4; i <= 4; i++) {
      tube(i * 1.82, 4.47, z, 0.09, 0.09, 0.18, 8, ink);
      tube(i * 1.82, 4.375, z, 0.073, 0.073, 0.016, 4, 0xffedba);
    }
  }
  for (let i = 0; i < 24; i++) box(-8.7 + i * 0.758, 4.57, -0.36, 0.049, 0.13, 5.76, 2, 0x71422c);

  // Stepped architectural plinth, warm under-glow reveal, turned brass collar & radial scale.
  const plinthZ = -2.32;
  const centerY = 2.09;
  for (const [y, r, h, k, c] of [
    [0.046, 1.32, 0.092, 8, ink],
    [0.102, 1.33, 0.022, 4, 0xffb354],
    [0.238, 1.46, 0.25, 1, 0x2a2520],
    [0.371, 1.466, 0.018, 3, gold],
    [0.398, 1.448, 0.036, 8, 0x211e1b],
    [0.438, 0.78, 0.048, 3, bronze],
    [0.482, 0.56, 0.044, 3, gold],
    [0.525, 0.36, 0.046, 8, darkBronze],
  ]) {
    tube(0, y, plinthZ, r, r, h, k, c, [0, 0, 0], 112);
  }
  for (let i = 0; i < 72; i++) {
    const a = (i * tau) / 72;
    box(
      sin(a) * 1.24,
      0.418,
      plinthZ + cos(a) * 1.24,
      i % 6 ? 0.008 : 0.015,
      0.004,
      i % 6 ? 0.055 : 0.145,
      3,
      gold,
      a,
    );
  }

  // Sculptural turntable cradle / U-yoke + genuine parent-child nested brass gimbals.
  const cradle = new T.Group();
  cradle.position.set(0, centerY, plinthZ);
  scene.add(cradle);

  function addRingPart(parent: T.Object3D, g: T.BufferGeometry, k: number, c: number) {
    const mesh = new T.Mesh(coat(g, k, c), mat);
    parent.add(mesh);
    return mesh;
  }

  function makeChamferedRing(
    radius: number,
    width: number,
    depth: number,
    bevel: number,
    tone: number,
    kind = 3,
    segments = 192,
  ) {
    const inner = radius - width;
    const lip = Math.min(bevel, width * 0.28, depth * 0.35);
    const pts = [
      [inner + lip, -depth],
      [inner, -depth + lip],
      [inner, depth - lip],
      [inner + lip, depth],
      [radius - lip, depth],
      [radius, depth - lip],
      [radius, -depth + lip],
      [radius - lip, -depth],
      [inner + lip, -depth],
    ];
    return coat(
      new T.LatheGeometry(
        pts.reverse().map((v) => new T.Vector2(v[0], v[1])),
        segments,
      ).rotateX(Math.PI / 2),
      kind,
      tone,
    );
  }

  function makeTrunnionPin(axis: 'x' | 'y', dist: number, len: number, r: number, collarR: number) {
    const g = new T.Group();
    const rot: XYZ = axis === 'x' ? [0, 0, Math.PI / 2] : [0, 0, 0];
    for (const sign of [-1, 1]) {
      const parts: T.BufferGeometry[] = [];
      tube(0, 0, 0, r, r, len, 3, champagne, rot, 32, parts);
      tube(0, 0, 0, collarR, collarR * 1.06, 0.026, 3, bronze, rot, 32, parts);
      const pinMesh = new T.Mesh(mergeGeometries(parts), mat);
      parts.forEach((p) => p.dispose());
      if (axis === 'x') pinMesh.position.x = sign * dist;
      else pinMesh.position.y = sign * dist;
      // Add subtle knurled cap collar on the outer face
      const cap = new T.Mesh(
        coat(new T.CylinderGeometry(collarR * 0.68, collarR * 0.68, 0.014, 24).rotateX(0), 3, gold),
        mat,
      );
      if (axis === 'x') {
        cap.rotation.z = Math.PI / 2;
        cap.position.x = sign * (dist + len * 0.42);
      } else {
        cap.position.y = sign * (dist + len * 0.42);
      }
      g.add(pinMesh, cap);
    }
    return g;
  }

  // Semicircular dark-bronze U-yoke sweeping from the plinth stem up to x = ±1.685
  const yokeCurve = new T.CatmullRomCurve3(
    Array.from({ length: 33 }, (_, i) => {
      const ang = -Math.PI + (i / 32) * Math.PI;
      return new T.Vector3(Math.cos(ang) * 1.675, Math.sin(ang) * 1.635 + 0.02, 0);
    }),
  );
  addRingPart(cradle, new T.TubeGeometry(yokeCurve, 96, 0.044, 24, false), 3, darkBronze);
  // Subtle gold spine inlay along bottom of the yoke
  const spineCurve = new T.CatmullRomCurve3(
    Array.from({ length: 25 }, (_, i) => {
      const ang = -Math.PI * 0.85 + (i / 24) * Math.PI * 0.7;
      return new T.Vector3(Math.cos(ang) * 1.712, Math.sin(ang) * 1.672 + 0.02, 0);
    }),
  );
  addRingPart(cradle, new T.TubeGeometry(spineCurve, 64, 0.011, 16, false), 3, gold);
  // Turned brass pedestal coupling joining U-yoke to turntable stem
  const stem = new T.Mesh(
    coat(new T.CylinderGeometry(0.115, 0.165, 0.16, 48), 3, bronze),
    mat,
  );
  stem.position.y = -1.565;
  cradle.add(stem);
  const stemRing = new T.Mesh(
    coat(new T.TorusGeometry(0.138, 0.012, 12, 48).rotateX(Math.PI / 2), 3, gold),
    mat,
  );
  stemRing.position.y = -1.56;
  cradle.add(stemRing);
  // Bearing housings on the yoke tips holding outer gimbal trunnions
  cradle.add(makeTrunnionPin('x', 1.635, 0.125, 0.036, 0.068));

  // Outer gimbal: thick sculptural dark-bronze & gold housing with warm recessed LED halo channel
  const outer = new T.Group();
  cradle.add(outer);
  // Architectural outer housing ring in deep burnished bronze for high contrast against the gold degree band
  outer.add(new T.Mesh(makeChamferedRing(1.59, 0.072, 0.125, 0.018, 0x6a4928, 3, 200), mat));
  // Polished gold twin rim flanges flanking the housing
  for (const z of [-0.118, 0.118]) {
    const flange = new T.Mesh(
      coat(new T.TorusGeometry(1.554, 0.012, 14, 200), 3, champagne),
      mat,
    );
    flange.position.z = z;
    outer.add(flange);
  }
  // Recessed warm amber indirect halo light strip inside the outer ring (signature 4s video glow!)
  for (const z of [-0.028, 0.028]) {
    const glowStrip = new T.Mesh(
      coat(new T.TorusGeometry(1.515, 0.016, 12, 192), 4, 0xffc670),
      mat,
    );
    glowStrip.position.z = z;
    outer.add(glowStrip);
  }
  // Outer → Middle vertical trunnion pivots (locked along outer local Y axis)
  outer.add(makeTrunnionPin('y', 1.468, 0.095, 0.028, 0.052));

  // Middle gimbal: satin engraved gold meridian degree band (kind 9 = anti-aliased radial ticks!)
  const middle = new T.Group();
  outer.add(middle);
  middle.add(new T.Mesh(makeChamferedRing(1.425, 0.13, 0.096, 0.016, gold, 9, 200), mat));
  // Inner recessed dark shadow groove for crisp architectural layering
  const midTrim = new T.Mesh(
    coat(new T.TorusGeometry(1.298, 0.01, 12, 192), 3, bronze),
    mat,
  );
  middle.add(midTrim);
  // Middle → Inner horizontal trunnion pivots (locked along middle local X axis)
  middle.add(makeTrunnionPin('x', 1.258, 0.088, 0.022, 0.042));

  // Inner gimbal: slim champagne-gold horizon ring + subtle cardinal sight nodes
  const inner = new T.Group();
  middle.add(inner);
  inner.add(new T.Mesh(makeChamferedRing(1.218, 0.054, 0.062, 0.013, champagne, 3, 192), mat));
  // Subtle warm inner halo filament
  const innerGlow = new T.Mesh(
    coat(new T.TorusGeometry(1.164, 0.008, 10, 160), 4, 0xffcf82),
    mat,
  );
  inner.add(innerGlow);
  // Four cardinal astronomical finials
  for (let i = 0; i < 4; i++) {
    const a = (i * tau) / 4;
    const node = new T.Mesh(coat(new T.SphereGeometry(0.024, 20, 14), 3, gold), mat);
    node.position.set(sin(a) * 1.19, cos(a) * 1.19, 0.065);
    inner.add(node);
  }

  const hoops = [outer, middle, inner];

  // Miniature voxel Minecraft island centered cleanly inside the nested brass gimbals
  const blocks = makeIsland();
  const island = new T.InstancedMesh(coat(new T.BoxGeometry(), 7, 0xffffff), mat, blocks.length);
  blocks.forEach(({ origin: [x, y, z], size: [w, h, d], material, tint }, i) => {
    island.setMatrixAt(
      i,
      new T.Matrix4().makeScale(w, h, d).setPosition(x + w / 2, y + h / 2 - 1.7, z + d / 2),
    );
    island.setColorAt(i, new T.Color(colors[material]).multiplyScalar(tint));
  });
  island.scale.setScalar(0.062);
  island.position.set(0, centerY + 0.015, plinthZ);
  scene.add(island);

  // West archive stacks: walnut shelves, warm cove LED strips, alternating folios & lathe ceramics.
  box(-6.1, 2.25, -4.14, 5.51, 4.5, 0.18, 2, 0x4b2b1a);
  const jackets = [0xb07149, 0x333632, 0x746854, 0xe5cd9f, 0x84654e, 0x47352b, 0xc5b397, 0x65301f];
  for (let i = 0; i <= 4; i++) box(-3.44 - i * 1.34, 2.26, -3.86, 0.064, 4.52, 0.56, 2, 0x563722);
  for (let j = 0; j < 7; j++) {
    const y = 0.32 + j * 0.64;
    box(-6.12, y, -3.84, 5.47, 0.052, 0.56, 2, wood);
    box(-6.12, y - 0.032, -3.66, 5.35, 0.012, 0.018, 4, 0xffc680);
    for (let col = 0; col < 4; col++) {
      const x = -4.11 - col * 1.34;
      if (j === 6) continue;
      if ((j + col * 3) % 5 === 1) {
        vase(x, y + 0.025, -3.77, 0.92, j % 2 ? chalk : 0x2e2a27);
        continue;
      }
      for (let k = 0; k < 10; k++) {
        const c = jackets[Math.floor(random() * jackets.length)];
        const h = 0.26 + random() * 0.212;
        if (k < 4 && j % 2) {
          box(x - 0.33, y + 0.06 + k * 0.067, -3.79, 0.47, 0.062, 0.38, 2, c);
          box(x - 0.33, y + 0.06 + k * 0.067, -3.598, 0.46, 0.045, 0.01, 2, chalk);
        } else {
          const xx = x - 0.56 + k * 0.109;
          box(xx, y + 0.027 + h / 2, -3.78, 0.094, h, 0.348, 2, c);
          box(xx, y + 0.027 + h * 0.84, -3.604, 0.083, 0.009, 0.006, 3, gold);
          box(xx, y + 0.027 + h * 0.24, -3.604, 0.083, 0.008, 0.006, 2, chalk);
        }
      }
    }
  }

  // Lounge: brass side table, spun-brass pendant lamps, architectural ribbed leather armchairs.
  tube(-3.52, 0.044, -1.14, 0.32, 0.34, 0.068, 1, ink);
  tube(-3.52, 0.32, -1.14, 0.042, 0.06, 0.54, 3, gold);
  tube(-3.52, 0.61, -1.14, 0.487, 0.47, 0.06, 1, chalk);
  tube(-3.52, 0.58, -1.14, 0.48, 0.48, 0.015, 3, gold);
  box(-3.55, 0.662, -1.12, 0.36, 0.045, 0.235, 5, 0x332922, 0.36);
  box(-3.55, 0.698, -1.12, 0.33, 0.025, 0.24, 5, 0xc78456, 0.11);

  // Architectural bentwood-shell + channel-tufted lounge chair
  function loungeChair(x: number, z: number, a: number, leatherColor: number, shellColor = 0x4b2b1a) {
    const g = new T.Group();
    const parts: T.BufferGeometry[] = [];
    // Four-star swivel bronze base
    tube(0, 0.2, 0, 0.036, 0.044, 0.26, 3, bronze, [0, 0, 0], 24, parts);
    for (let i = 0; i < 4; i++) {
      const ang = (i * tau) / 4 + Math.PI / 4;
      const leg = new T.BoxGeometry(0.055, 0.032, 0.46);
      leg.translate(0, 0.06, 0.2);
      leg.rotateX(-0.08);
      leg.rotateY(ang);
      parts.push(coat(leg, 3, darkBronze));
    }
    // Angled walnut seat shell & curved backrest shell
    const seatShell = new T.BoxGeometry(0.76, 0.048, 0.62);
    seatShell.translate(0, 0.33, 0.02);
    seatShell.rotateX(-0.09);
    parts.push(coat(seatShell, 2, shellColor));

    const backShell = new T.BoxGeometry(0.74, 0.68, 0.052);
    backShell.translate(0, 0.68, -0.28);
    backShell.rotateX(-0.18);
    parts.push(coat(backShell, 2, shellColor));

    // Ribbed channel-tufted seat & back cushions (no blobby potato!)
    for (let i = 0; i < 4; i++) {
      const rib = new T.BoxGeometry(0.68, 0.11, 0.145);
      rib.translate(0, 0.39, -0.17 + i * 0.145);
      rib.rotateX(-0.09);
      parts.push(coat(rib, 5, leatherColor));
    }
    for (let i = 0; i < 5; i++) {
      const bRib = new T.BoxGeometry(0.66, 0.125, 0.12);
      bRib.translate(0, 0.45 + i * 0.128, -0.215);
      bRib.rotateX(-0.18);
      parts.push(coat(bRib, 5, leatherColor));
    }
    // Sleek slim walnut armrests with leather caps
    for (const s of [-1, 1]) {
      const armSupport = new T.BoxGeometry(0.048, 0.24, 0.06);
      armSupport.translate(s * 0.365, 0.45, 0.12);
      parts.push(coat(armSupport, 3, bronze));
      const arm = new T.BoxGeometry(0.088, 0.042, 0.46);
      arm.translate(s * 0.365, 0.56, -0.02);
      parts.push(coat(arm, 5, leatherColor));
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    const mesh = new T.Mesh(merged, mat);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = a;
    g.add(mesh);
    scene.add(g);
  }
  loungeChair(-4.95, -1.93, 0.62, 0xb34326, 0x3b2418);
  // Subtle lower sculptural task chair at the east control desk (never blocks the monitor!)
  loungeChair(5.48, -1.36, 2.86, 0x5c4230, 0x2c1f17);

  // Spun-brass pendant shades (smooth continuous reflection, frosted warm diffuser)
  for (const [x, y, z, r] of [
    [-4.4, 2.85, -1.82, 0.24],
    [-5.07, 2.41, -1.6, 0.31],
    [-5.54, 3.03, -1.96, 0.21],
    [4.23, 2.66, -2.08, 0.22],
  ]) {
    tube(x, (4.6 + y) / 2, z, 0.008, 0.008, 4.6 - y, 8, ink);
    tube(x, y + 0.05, z, r * 0.3, r, 0.34, 3, 0x8d6338, [0, 0, 0], 48);
    tube(x, y - 0.122, z, r * 0.99, r * 0.96, 0.016, 3, gold, [0, 0, 0], 48);
    oval(x, y - 0.118, z, r * 0.86, 0.052, r * 0.86, 4, 0xffd58f);
  }

  // East control desk & architectural framed art.
  for (let i = 0; i < 53; i++) box(3.49 + i * 0.101, 2.22, -4.085, 0.069, 4.44, 0.14, 2, wood);
  box(5.55, 2.1, -3.913, 3.85, 3.76, 0.18, 6, 0xb79876);
  box(5.55, 2.47, -3.79, 2.15, 1.7, 0.057, 8, ink);
  box(5.55, 2.47, -3.75, 2.08, 1.63, 0.05, 6, 0xe5d8b7);
  oval(5.47, 2.59, -3.717, 0.57, 0.57, 0.012, 5, 0xbd5128);
  for (let i = 0; i < 33; i++) box(5.08 + i * 0.034, 2.163, -3.69, 0.014, 0.82, 0.02, 8, ink);
  box(5.32, 0.825, -2.76, 3.61, 0.136, 1.06, 2, oak);
  box(5.32, 0.751, -2.76, 3.47, 0.013, 0.95, 3, gold);
  for (const x of [3.99, 6.65]) {
    box(x, 0.391, -2.76, 0.52, 0.72, 0.93, 2, 0x532b19);
    for (let j = 0; j < 3; j++) {
      box(x, 0.16 + j * 0.226, -2.285, 0.506, 0.21, 0.05, 2, wood);
      box(x, 0.16 + j * 0.226, -2.25, 0.161, 0.016, 0.032, 3, gold);
    }
  }
  box(5.28, 0.915, -2.87, 0.55, 0.043, 0.31, 3, bronze);
  box(5.28, 1.14, -2.87, 0.126, 0.42, 0.054, 8, ink);
  box(5.28, 1.51, -2.81, 1.49, 0.84, 0.097, 8, ink);
  box(5.28, 0.908, -2.437, 0.71, 0.027, 0.242, 8, ink);
  for (let i = 0; i < 15; i++)
    for (let j = 0; j < 5; j++)
      box(4.957 + i * 0.046, 0.93, -2.528 + j * 0.044, 0.039, 0.018, 0.037, 5, 0x716b62);
  oval(5.81, 0.928, -2.425, 0.065, 0.043, 0.098, 5, ink);

  const panel = document.createElement('canvas');
  panel.width = 768;
  panel.height = 420;
  const display = new T.CanvasTexture(panel);
  display.colorSpace = T.SRGBColorSpace;
  const screen = new T.Mesh(new T.PlaneGeometry(1.432, 0.78), new T.MeshBasicMaterial({ map: display }));
  screen.position.set(5.28, 1.51, -2.758);
  scene.add(screen);

  function status(name: string, state: string) {
    const g = panel.getContext('2d')!;
    const bg = g.createLinearGradient(0, 0, 768, 420);
    bg.addColorStop(0, '#181c22');
    bg.addColorStop(1, '#101216');
    g.fillStyle = bg;
    g.fillRect(0, 0, 768, 420);
    g.strokeStyle = 'rgba(224,165,86,0.22)';
    g.lineWidth = 1;
    g.strokeRect(24, 24, 720, 372);
    g.strokeStyle = '#e0a556';
    g.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.ellipse(384, 152, 68, 68 - i * 19, 0.5 * i, 0, tau);
      g.stroke();
    }
    g.textAlign = 'center';
    g.font = '46px Georgia, serif';
    g.fillStyle = '#fff6e7';
    g.fillText(name, 384, 294, 680);
    g.fillStyle = state === 'ONLINE' ? '#9de4c5' : '#f2c486';
    g.font = '600 22px ui-monospace, monospace';
    g.fillText('●  ' + (state || 'READY'), 384, 344, 680);
    display.needsUpdate = true;
  }

  // Potted olive trees with tapered leaf clusters & bevelled ceramic planters.
  for (const [x, z] of [
    [2.92, -2.79],
    [-7.41, -2.17],
  ]) {
    tube(x, 0.36, z, 0.33, 0.245, 0.72, 1, 0xb2a38e, [0, 0, 0], 48);
    tube(x, 0.71, z, 0.345, 0.335, 0.04, 1, 0xc3b49d, [0, 0, 0], 48);
    tube(x, 0.723, z, 0.31, 0.31, 0.025, 8, 0x2f211e, [0, 0, 0], 36);
    for (let i = 0; i < 14; i++) {
      const angle = random() * tau;
      const b: XYZ = [
        x + sin(angle) * (0.17 + random() * 0.34),
        1.42 + random() * 1.38,
        z + cos(angle) * 0.36,
      ];
      branch([x, 0.66, z], b, 0.017, 0x624326);
      for (let l = 0; l < 18; l++) {
        const a = random() * tau,
          r = 0.04 + random() * 0.16;
        const end: XYZ = [b[0] + sin(a) * r, b[1] + random() * 0.36 - 0.16, b[2] + cos(a) * r];
        branch(b, end, 0.0035, 0x706534);
        add(
          new T.SphereGeometry(1, 6, 4).scale(0.028, 0.012, 0.095),
          ...end,
          5,
          [0x768542, 0x3a522a, 0x8ea35a, 0x566929][l % 4],
          [random() - 0.5, a, 0.4],
        );
      }
    }
  }

  const shell = new T.Mesh(mergeGeometries(solids), mat);
  solids.forEach((g) => g.dispose());
  scene.add(shell);

  function dispose() {
    scene.traverse((o) => {
      if (o instanceof T.Mesh) o.geometry.dispose();
    });
    island.dispose();
    screen.material.dispose();
    display.dispose();
    surface.dispose();
  }

  return { scene, floor, cradle, hoops, island, status, ...surface, dispose };
}
