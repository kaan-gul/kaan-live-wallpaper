import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// Models of ANKA-3 and Kizilelma, built in code. Axes: +Z nose, +Y up, -X aircraft right, metres.
const vec = (x, y, z) => new THREE.Vector3(x, y, z);

const lerp = (a, b, t) => a + (b - a) * t;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// monotone-ish cubic through [x,y] knots
function smoothCurve(knots) {
  const count = knots.length;
  const tangents = [];
  for (let i = 0; i < count; i++) {
    const a = i ? (knots[i][1] - knots[i - 1][1]) / (knots[i][0] - knots[i - 1][0]) : null;
    const b = i < count - 1 ? (knots[i + 1][1] - knots[i][1]) / (knots[i + 1][0] - knots[i][0]) : null;
    tangents.push(a === null ? b : b === null ? a : a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  }
  return (x) => {
    if (x <= knots[0][0]) return knots[0][1];
    if (x >= knots[count - 1][0]) return knots[count - 1][1];
    let i = 0;
    while (x > knots[i + 1][0]) i++;
    const h = knots[i + 1][0] - knots[i][0];
    const t = (x - knots[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * knots[i][1] +
      (t3 - 2 * t2 + t) * h * tangents[i] +
      (3 * t2 - 2 * t3) * knots[i + 1][1] +
      (t3 - t2) * h * tangents[i + 1]
    );
  };
}

const polyline = (knots) => (x) => {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++)
    if (x <= knots[i][0])
      return lerp(knots[i - 1][1], knots[i][1], (x - knots[i - 1][0]) / (knots[i][0] - knots[i - 1][0]));
  return knots[knots.length - 1][1];
};

// grid of points -> smooth geometry; flip chooses winding
function gridGeometry(rows, uv, flip = false, crease = 0) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const columns = rows[0].length;
  for (const r of rows)
    for (const p of r) {
      positions.push(p.x, p.y, p.z);
      uvs.push(...uv(p));
    }
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < columns - 1; j++) {
      const a = i * columns + j;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      flip ? indices.push(a, c, b, b, c, d) : indices.push(a, b, c, b, d, c);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  if (crease) return toCreasedNormals(geometry.toNonIndexed(), crease);
  geometry.computeVertexNormals();
  return geometry;
}

const applySurfaceNormals = (geometry, heightAt) => {
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const epsilon = 0.012;
  const normal = vec(0, 0, 0);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    normal
      .set(
        -(heightAt(x + epsilon, z) - heightAt(x - epsilon, z)) / (2 * epsilon),
        1,
        -(heightAt(x, z + epsilon) - heightAt(x, z - epsilon)) / (2 * epsilon),
      )
      .normalize();
    if (normal.y > 0.18 && Number.isFinite(normal.x + normal.z))
      normals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return geometry;
};

// thin surface from stations {le,te,t}; returns [upper,lower] row grids along n
function wingSurfaces(stations, normal, chordSteps = 26, stepsPerStation = 10) {
  const sections = [];
  for (let i = 0; i < stations.length - 1; i++)
    for (let k = 0; k < stepsPerStation; k++) {
      const t = k / stepsPerStation;
      sections.push({
        le: stations[i].le.clone().lerp(stations[i + 1].le, t),
        te: stations[i].te.clone().lerp(stations[i + 1].te, t),
        t: lerp(stations[i].t, stations[i + 1].t, t),
      });
    }
  sections.push(stations[stations.length - 1]);
  const thicknessAt = (c) =>
    4.2 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
  const surface = (s) =>
    sections.map(({ le, te, t }) =>
      Array.from({ length: chordSteps + 1 }, (_, i) => {
        const c = (1 - Math.cos((Math.PI * i) / chordSteps)) / 2;
        return le
          .clone()
          .lerp(te, c)
          .addScaledVector(normal, s * t * 0.5 * thicknessAt(c));
      }),
    );
  return [surface(1), surface(-1)];
}

const canvasTexture = (canvas, srgb = true) => {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
};

const createCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

function seededRandom(s) {
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function drawGrime(ctx, width, height, seed, strength = 1) {
  const random = seededRandom(seed);
  for (let i = 0; i < 700; i++) {
    const x = random() * width;
    const y = random() * height;
    const r = (0.01 + random() * 0.07) * width;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const q = random() > 0.5 ? '255,255,255' : '0,0,0';
    g.addColorStop(0, `rgba(${q},${(0.015 + random() * 0.035) * strength})`);
    g.addColorStop(1, `rgba(${q},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(${random() > 0.55 ? '255,255,255' : '0,0,0'},${random() * 0.045 * strength})`;
    ctx.fillRect(random() * width, random() * height, 1 + random() * 3, 1 + random() * 5);
  }
}

function drawStar(ctx, x, y, radius, startAngle) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = startAngle + (i * Math.PI) / 5;
    const q = i % 2 ? radius * 0.382 : radius;
    ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  ctx.fill();
}

function drawCrescent(ctx, x, y, size) {
  ctx.beginPath();
  ctx.arc(x, y, 0.25 * size, 0, 7);
  ctx.closePath();
  ctx.moveTo(x + 0.2625 * size, y);
  ctx.arc(x + 0.0625 * size, y, 0.2 * size, 0, 7, true);
  ctx.fill('evenodd');
}

function drawFlag(ctx, x, y, height, mirrored) {
  ctx.save();
  if (mirrored) {
    ctx.translate(x + 1.5 * height, y);
    ctx.scale(-1, 1);
  } else ctx.translate(x, y);
  ctx.fillStyle = '#d50f1c';
  ctx.fillRect(0, 0, 1.5 * height, height);
  ctx.fillStyle = '#fff';
  drawCrescent(ctx, 0.5 * height, 0.5 * height, height);
  drawStar(ctx, 0.8208 * height, 0.5 * height, 0.125 * height, Math.PI);
  ctx.restore();
}

function drawRoundel(ctx, x, y, radius, rotation) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.lineWidth = radius * 0.09;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, 7);
  ctx.stroke();
  drawCrescent(ctx, -radius * 0.12, 0, radius * 2.35);
  drawStar(ctx, radius * 0.5, 0, radius * 0.24, Math.PI);
  ctx.restore();
}

function drawEmblem(ctx, size) {
  // stylised wing mark, centred, width 2s
  for (const m of [1, -1]) {
    ctx.save();
    ctx.scale(m, 1);
    [
      [1, 0.0],
      [0.8, 0.17],
      [0.6, 0.34],
    ].forEach(([w, y]) => {
      ctx.beginPath();
      ctx.moveTo(0.16 * size, (y + 0.0) * size * 0.8);
      ctx.lineTo(w * size, (y - 0.0) * size * 0.8);
      ctx.lineTo((w - 0.12) * size, (y + 0.1) * size * 0.8);
      ctx.lineTo(0.26 * size, (y + 0.1) * size * 0.8);
      ctx.fill();
    });
    ctx.beginPath();
    ctx.moveTo(0.03 * size, 0.1 * size);
    ctx.lineTo(0.18 * size, 0.0);
    ctx.lineTo(0.24 * size, 0.08 * size);
    ctx.lineTo(0.1 * size, 0.2 * size);
    ctx.lineTo(0.24 * size, 0.36 * size);
    ctx.lineTo(0.14 * size, 0.36 * size);
    ctx.lineTo(0.03 * size, 0.24 * size);
    ctx.fill();
    ctx.restore();
  }
}

function drawWordmark(ctx, height) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.save();
  ctx.translate(0, -height * 1.95);
  drawEmblem(ctx, height * 2.1);
  ctx.restore();
  ctx.letterSpacing = height * 0.22 + 'px';
  ctx.font = `600 ${height * 0.5}px "Segoe UI",Arial`;
  ctx.fillText('BAYRAKTAR', 0, -height * 0.45);
  ctx.letterSpacing = height * 0.12 + 'px';
  ctx.font = `700 ${height}px Bahnschrift,"Segoe UI",Arial`;
  ctx.fillText('KIZILELMA', 0, height * 0.55);
  ctx.letterSpacing = '0px';
}

const DOUBLE_SIDE = THREE.DoubleSide;

const paintMaterial = (map, bump, overrides = {}) =>
  new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: 1.5,
    metalness: 0.35,
    roughness: 0.5,
    clearcoat: 0.15,
    clearcoatRoughness: 0.45,
    side: DOUBLE_SIDE,
    ...overrides,
  });
const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.95, side: DOUBLE_SIDE });
const metalMaterial = new THREE.MeshStandardMaterial({
  color: 0x4b4a4a,
  metalness: 0.9,
  roughness: 0.38,
  side: DOUBLE_SIDE,
});
const whiteMaterial = new THREE.MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.4, side: DOUBLE_SIDE });
const greyMaterial = new THREE.MeshStandardMaterial({
  color: 0x33383d,
  metalness: 0.3,
  roughness: 0.55,
  side: DOUBLE_SIDE,
});

function createPartsKit() {
  const group = new THREE.Group();
  const add = (geo, m) => {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = o.receiveShadow = true;
    group.add(o);
    return o;
  };
  const cone = (r0, r1, L, x, y, z, m) => {
    const o = add(new THREE.CylinderGeometry(r1, r0, L, 12), m);
    o.rotation.x = Math.PI / 2;
    o.position.set(x, y, z + L / 2);
    return o;
  };
  const blob = (sx, sy, sz, x, y, z, m) => {
    const o = add(new THREE.SphereGeometry(1, 20, 12), m);
    o.scale.set(sx, sy, sz);
    o.position.set(x, y, z);
    return o;
  };

  // petal nozzle with saw-tooth rim, exit at z
  const nozzle = (R0, R1, L, x, y, z) => {
    const P = 18;
    const rows = [];
    for (const [t, k] of [
      [0, R0],
      [0.35, R0 * 1.01],
      [0.7, lerp(R0, R1, 0.55)],
      [1, R1],
    ])
      rows.push(
        Array.from({ length: P * 4 + 1 }, (_, i) => {
          const a = (i / (P * 4)) * Math.PI * 2;
          const q = i % 4;
          const rr = k * (q === 0 ? 0.965 : 1);
          const tooth = t === 1 ? (q === 0 ? 0.07 : q === 2 ? -0.05 : 0) : 0;
          return vec(x + Math.cos(a) * rr, y + Math.sin(a) * rr, z + L * (1 - t) + tooth);
        }),
      );
    add(
      gridGeometry(rows, () => [0, 0], false, 0.35),
      metalMaterial,
    );
    const inn = rows
      .slice()
      .reverse()
      .map((r, i) =>
        r.map((p) => vec(x + (p.x - x) * (0.93 - 0.04 * i), y + (p.y - y) * (0.93 - 0.04 * i), p.z)),
      );
    add(
      gridGeometry(inn, () => [0, 0]),
      darkMaterial,
    );
    const d = add(new THREE.CircleGeometry(R0 * 0.9, 24), darkMaterial);
    d.rotation.y = Math.PI;
    d.position.set(x, y, z + L * 0.75);
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(R1 * 0.62, 24),
      new THREE.MeshBasicMaterial({ color: 0xff7a30 }),
    );
    glow.rotation.y = Math.PI;
    glow.position.set(x, y, z + L * 0.7);
    group.add(glow);
    return glow;
  };
  return { group, add, cone, blob, nozzle };
}

export function buildAnka() {
  const parts = createPartsKit();
  const { group, add } = parts;
  const leadingEdge = smoothCurve([
    [0, 4.4],
    [0.12, 4.33],
    [0.5, 3.9],
    [1.6, 2.62],
    [3.2, 0.8],
    [4.5, -0.77],
    [5.7, -2.25],
    [6.45, -3.2],
    [6.55, -3.36],
  ]);
  const trailingEdge = polyline([
    [0, -3.62],
    [0.46, -3.49],
    [2.07, -2.94],
    [5.7, -4.3],
    [5.8, -4.31],
    [6.55, -3.42],
  ]);
  const upperBulge = smoothCurve([
    [0, 0.0],
    [0.25, 0.2],
    [0.62, 0.46],
    [1.2, 0.53],
    [3.6, 0.52],
    [4.5, 0.4],
    [5.5, 0.2],
    [6.6, 0.1],
    [8, 0.03],
  ]);
  const lowerBulge = smoothCurve([
    [0, 0.02],
    [0.7, 0.2],
    [2, 0.36],
    [3.2, 0.4],
    [5, 0.3],
    [7, 0.1],
    [8, 0.03],
  ]);
  const wingThickness = smoothCurve([
    [0, 0.3],
    [2, 0.27],
    [4.5, 0.16],
    [6.3, 0.08],
    [6.55, 0.02],
  ]);
  const airfoil = (s) => {
    s = clamp(s, 0, 1);
    return 1.96 * (1.4845 * Math.sqrt(s) - 0.63 * s - 1.758 * s * s + 1.4215 * s ** 3 - 0.518 * s ** 4);
  };
  const chordFraction = (x, z) => (leadingEdge(x) - z) / (leadingEdge(x) - trailingEdge(x));
  const bell = (x, w) => {
    const q = clamp(1 - (x / w) ** 2);
    return q * q;
  };
  const tipDroop = (x) => -0.012 * x * x * 0.2;
  const upperSurface = (x, z) => {
    x = Math.abs(x);
    const c = Math.max(0, leadingEdge(x) - z);
    const d = 4.4 - z;
    const e = 1 - (1 - clamp(c / 0.95)) ** 2.2;
    return (
      tipDroop(x) +
      wingThickness(x) * airfoil(chordFraction(x, z)) +
      upperBulge(d) * bell(x, 2.35) * e +
      0.3 * Math.exp(-((x / 0.45) ** 4)) * smoothstep(4.7, 6, d)
    );
  };
  const intakeLip = (x) =>
    3.62 + 0.1 * Math.cos(clamp(Math.abs(x) / 0.3) * Math.PI) * 0.5 - 0.05 * (Math.abs(x) / 0.55) ** 2;
  const intakeHalfWidth = 0.56;
  const upperSurfaceWithIntake = (x, z) => {
    const m =
      smoothstep(intakeHalfWidth + 0.02, intakeHalfWidth * 0.72, Math.abs(x)) * smoothstep(1.9, 2.5, z);
    const t = upperSurface(x, z);
    const fl = 0.1 + 0.1 * smoothstep(4.4, 3.6, z);
    return lerp(t, Math.min(t, fl + 0.0), m);
  };
  const lowerSurface = (x, z) => {
    x = Math.abs(x);
    const c = Math.max(0, leadingEdge(x) - z);
    return (
      tipDroop(x) -
      wingThickness(x) * 0.55 * airfoil(chordFraction(x, z)) -
      lowerBulge(4.4 - z) * bell(x, 2.5) * (1 - (1 - clamp(c / 1.4)) ** 2)
    );
  };
  const textureWidth = 3072;
  const textureHeight = 2048;
  const textureScale = 2.62;
  const colorCanvas = createCanvas(textureWidth, textureHeight);
  const bumpCanvas = createCanvas(textureWidth, textureHeight);
  const color = colorCanvas.getContext('2d');
  const bump = bumpCanvas.getContext('2d');
  color.fillStyle = '#4a5055';
  color.fillRect(0, 0, textureWidth, textureHeight);
  drawGrime(color, textureWidth, textureHeight, 41, 0.75);
  bump.fillStyle = '#888';
  bump.fillRect(0, 0, textureWidth, textureHeight);
  const uv = (p) => {
    const px = 960 - p.x * 80.6;
    const py = 210 + (4.4 - p.z) * 80.6;
    return [
      ((px - 960) * textureScale + textureWidth / 2) / textureWidth,
      1 - ((py - 150) * textureScale) / textureHeight,
    ];
  };
  for (const q of [color, bump])
    q.setTransform(
      textureScale,
      0,
      0,
      textureScale,
      textureWidth / 2 - 960 * textureScale,
      -150 * textureScale,
    );
  const drawLine = (pts, close = true, w = 1.1) => {
    for (const m of [1, -1])
      for (const [q, col] of [
        [color, 'rgba(12,15,18,.75)'],
        [bump, '#222'],
      ]) {
        q.strokeStyle = col;
        q.lineWidth = w;
        q.beginPath();
        pts.forEach(([x, y]) => q.lineTo(m > 0 ? x : 1920 - x, y));
        if (close) q.closePath();
        q.stroke();
      }
  };
  const drawRect = (x, y, w, h) =>
    drawLine([
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]);
  const drawRivets = (x0, y0, x1, y1, n) => {
    for (let i = 0; i <= n; i++) {
      color.fillStyle = 'rgba(190,200,205,.5)';
      color.beginPath();
      color.arc(lerp(x0, x1, i / n), lerp(y0, y1, i / n), 1.05, 0, 7);
      color.fill();
    }
  };
  color.fillStyle = '#363c42';
  color.fillRect(862, 416, 196, 184);
  drawLine(
    [
      [862, 416],
      [1058, 416],
      [1058, 600],
      [862, 600],
    ],
    true,
    1.8,
  );
  for (const y of [420, 596]) drawRivets(868, y, 1052, y, 11);
  for (const x of [866, 1054]) drawRivets(x, 424, x, 592, 10);
  drawLine(
    [
      [913, 414],
      [913, 385],
      [930, 364],
      [960, 352],
      [990, 364],
      [1007, 385],
      [1007, 414],
    ],
    false,
  );
  drawRect(826, 420, 20, 42);
  drawRect(853, 610, 62, 82);
  drawRect(920, 610, 24, 82);
  drawRect(815, 641, 25, 51);
  drawRect(826, 712, 22, 13);
  drawLine(
    [
      [923, 796],
      [923, 710],
      [997, 710],
      [997, 796],
    ],
    false,
  );
  drawRect(892, 699, 22, 27);
  for (const y of [610, 692]) (drawRivets(856, y, 912, y, 7), drawRivets(1008, y, 1064, y, 7));
  drawLine(
    [
      [770, 752],
      [792, 803],
    ],
    false,
  );
  drawLine(
    [
      [655, 811],
      [668, 848],
    ],
    false,
  );
  drawLine(
    [
      [523, 870],
      [533, 900],
    ],
    false,
  );
  drawLine(
    [
      [538, 862],
      [549, 894],
    ],
    false,
  );
  drawLine(
    [
      [498, 878],
      [512, 908],
    ],
    false,
  );
  for (const m of [1, -1]) {
    const X = (x) => (m > 0 ? x : 1920 - x);
    color.fillStyle = '#c3cbd1';
    color.beginPath();
    [
      [776, 757],
      [779, 764],
      [499, 881],
      [497, 875],
    ].forEach(([x, y]) => color.lineTo(X(x), y));
    color.fill();
    for (const q of [color, bump]) {
      q.fillStyle = '#08090a';
      q.beginPath();
      [
        [866, 325],
        [874, 324],
        [871, 328],
        [863, 347],
        [859, 347],
      ].forEach(([x, y]) => q.lineTo(X(x), y));
      q.fill();
    }
  }
  drawLine(
    [
      [935, 262],
      [960, 244],
      [986, 262],
    ],
    false,
  );
  const skin = paintMaterial(canvasTexture(colorCanvas), canvasTexture(bumpCanvas, false), {
    roughness: 0.46,
    metalness: 0.3,
  });

  // main skin: centre strip stops at the engine cut-out, outer strip runs to the tip
  const bayHalfWidth = 0.46;
  const bayFrontZ = -2.87;
  const centreXs = Array.from({ length: 29 }, (_, i) => -bayHalfWidth + (2 * bayHalfWidth * i) / 28);
  const outerXs = [];
  for (let i = 0; i <= 90; i++) {
    const t = i / 90;
    outerXs.push(
      bayHalfWidth + (6.55 - bayHalfWidth) * (t < 0.9 ? t * 1.03 : lerp(0.927, 1, (t - 0.9) / 0.1)),
    );
  }
  for (const [xs, te] of [
    [centreXs, () => bayFrontZ],
    [outerXs, trailingEdge],
    [outerXs.map((x) => -x).reverse(), (x) => trailingEdge(-x)],
  ]) {
    const mk = (f) =>
      xs.map((x) => {
        const z0 = leadingEdge(Math.abs(x));
        const z1 = te(x);
        return Array.from({ length: 141 }, (_, i) => {
          const t = i / 140;
          const q = 0.5 * (1 - Math.cos(Math.PI * t)) * 0.6 + t * 0.4;
          const z = lerp(z0, z1, q);
          return vec(x, f(x, z), z);
        });
      });
    add(
      applySurfaceNormals(gridGeometry(mk(upperSurfaceWithIntake), uv, true), upperSurfaceWithIntake),
      skin,
    );
    add(gridGeometry(mk(lowerSurface), uv, false), skin);
  }

  // engine bay walls
  const addWall = (p, q, n = 14) =>
    add(
      gridGeometry([p, q], () => [0, 0]),
      darkMaterial,
    );
  const bayZs = Array.from({ length: 15 }, (_, i) => lerp(bayFrontZ, -3.49, i / 14));
  for (const s of [1, -1])
    addWall(
      bayZs.map((z) => vec(s * bayHalfWidth, upperSurface(bayHalfWidth, z), z)),
      bayZs.map((z) => vec(s * bayHalfWidth, lowerSurface(bayHalfWidth, z), z)),
    );
  addWall(
    centreXs.map((x) => vec(x, upperSurface(x, bayFrontZ), bayFrontZ)),
    centreXs.map((x) => vec(x, lowerSurface(x, bayFrontZ), bayFrontZ)),
  );
  addWall(
    bayZs.map((z) => vec(-bayHalfWidth, lowerSurface(bayHalfWidth, z), z)),
    bayZs.map((z) => vec(bayHalfWidth, lowerSurface(bayHalfWidth, z), z)),
  );

  // intake hood over a recessed floor
  const hoodXs = Array.from(
    { length: 49 },
    (_, i) => -intakeHalfWidth - 0.04 + ((2 * intakeHalfWidth + 0.08) * i) / 48,
  );
  add(
    applySurfaceNormals(
      gridGeometry(
        hoodXs.map((x) =>
          Array.from({ length: 41 }, (_, i) => {
            const z = lerp(intakeLip(x), 1.85, i / 40);
            return vec(x, upperSurface(x, z) + 0.004, z);
          }),
        ),
        uv,
        true,
      ),
      upperSurface,
    ),
    skin,
  );
  add(
    gridGeometry(
      hoodXs.map((x) =>
        Array.from({ length: 10 }, (_, i) => {
          const z = lerp(intakeLip(x) - 0.01, 2.4, i / 9);
          return vec(x, upperSurface(x, z) - 0.03, z);
        }),
      ),
      () => [0, 0],
    ),
    darkMaterial,
  );
  add(
    gridGeometry(
      [0.0, 1].map((k) =>
        hoodXs.map((x) => vec(x, lerp(upperSurfaceWithIntake(x, 3.3) - 0.01, upperSurface(x, 3.3), k), 3.28)),
      ),
      () => [0, 0],
    ),
    darkMaterial,
  );
  add(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        hoodXs.map((x) => vec(x, upperSurface(x, intakeLip(x)) - 0.012, intakeLip(x))),
      ),
      90,
      0.02,
      8,
    ),
    skin,
  );

  // spine equipment, antennas, scoops, probe
  const addBox = (w, h, l, x, y, z, m, tap = 0.8) => {
    const q = new THREE.BoxGeometry(w, h, l);
    const p = q.attributes.position;
    for (let i = 0; i < p.count; i++)
      if (p.getY(i) > 0) {
        p.setX(i, p.getX(i) * tap);
      }
    const o = add(q, m);
    o.position.set(x, y, z);
    return o;
  };
  const drawingToZ = (y) => 4.4 - (y - 210) / 80.6;
  const topAt = (x, z) => upperSurface(x, z);
  addBox(0.34, 0.16, 0.72, 0, topAt(0, drawingToZ(638)) + 0.06, drawingToZ(638), greyMaterial, 0.9);
  addBox(0.27, 0.13, 0.03, 0, topAt(0, drawingToZ(604)) + 0.08, drawingToZ(604) + 0.02, darkMaterial, 0.9);
  addBox(0.24, 0.2, 0.5, 0, topAt(0, drawingToZ(672)) + 0.13, drawingToZ(672), greyMaterial, 0.6);
  for (const s of [1, -1]) {
    parts.blob(
      0.12,
      0.07,
      0.21,
      s * 0.94,
      topAt(0.94, drawingToZ(670)) - 0.005,
      drawingToZ(670),
      greyMaterial,
    );
    addBox(0.2, 0.09, 0.22, s * 0.72, topAt(0.72, drawingToZ(713)) + 0.03, drawingToZ(713), greyMaterial);
  }
  parts.cone(0.012, 0.004, 0.3, 0, 0, 0, darkMaterial).rotation.set(0, 0, 0);
  group.children.at(-1).position.set(0, topAt(0, drawingToZ(625)) + 0.33, drawingToZ(625));
  addBox(0.03, 0.2, 0.09, 0, topAt(0, drawingToZ(294)) + 0.09, drawingToZ(294), greyMaterial, 1).rotation.x =
    -0.25;
  parts.cone(0.05, 0.035, 0.22, 0, 0.0, 4.3, darkMaterial);
  parts.cone(0.03, 0.004, 1.05, 0, 0.0, 4.52, whiteMaterial);
  for (const s of [1, -1]) parts.cone(0.018, 0.004, 0.4, s * 1.05, -0.22, 3.0, whiteMaterial);
  parts.blob(0.2, 0.1, 0.2, 0, -0.72, 1.25, darkMaterial);
  const sensorTurret = add(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 16), greyMaterial);
  sensorTurret.position.set(0, -0.55, 1.25);
  const nozzleGlow = parts.nozzle(0.38, 0.31, 0.85, 0, 0.1, -3.68);
  return {
    group,
    nozzleGlow,
    exhaust: { position: [0, 0.1, -3.7], radius: 0.276 },
    wingTip: [6.45, -0.12, -3.5],
  };
}

export function buildKizilelma() {
  const parts = createPartsKit();
  const { group, add } = parts;
  const NOSE_Z = 7.05;
  const toZ = (a) => NOSE_Z - a;
  const halfWidth = smoothCurve([
    [0, 0.03],
    [0.12, 0.12],
    [0.6, 0.32],
    [1.5, 0.61],
    [2.5, 0.86],
    [3.35, 1.02],
    [3.75, 1.3],
    [5, 1.36],
    [9, 1.36],
    [11.5, 1.3],
    [13.2, 1.22],
  ]);
  const forwardHalfWidth = smoothCurve([
    [0, 0.03],
    [0.12, 0.12],
    [0.6, 0.32],
    [1.5, 0.61],
    [2.5, 0.86],
    [3.35, 1.02],
    [4, 1.04],
    [5.4, 1.04],
  ]);
  const spineHeight = smoothCurve([
    [0, 0.03],
    [0.12, 0.1],
    [0.6, 0.3],
    [1.5, 0.6],
    [2.6, 0.83],
    [3.6, 0.9],
    [5, 0.86],
    [8, 0.74],
    [10.5, 0.68],
    [12.4, 0.64],
    [13.2, 0.6],
  ]);
  const bellyDepth = smoothCurve([
    [0, 0.03],
    [0.12, 0.1],
    [0.6, 0.24],
    [1.5, 0.5],
    [2.6, 0.78],
    [3.6, 0.95],
    [6, 0.98],
    [9, 0.84],
    [11, 0.62],
    [13.2, 0.5],
  ]);
  const upperSurface = (x, a) => {
    const q = clamp(Math.abs(x) / halfWidth(a));
    const r = smoothstep(10, 13, a);
    const e = Math.pow(1 - q * q, lerp(0.75, 0.95, smoothstep(1, 5, a)));
    const hump = Math.exp(-((Math.abs(x) / 0.66) ** 4)) * 0.93 + 0.07 * (1 - q * q);
    return spineHeight(a) * lerp(e, hump, r);
  };

  // --- textures
  const textureWidth = 2048;
  const textureHeight = 2900;
  const textureScale = 195;
  const colorCanvas = createCanvas(textureWidth, textureHeight);
  const bumpCanvas = createCanvas(textureWidth, textureHeight);
  const color = colorCanvas.getContext('2d');
  const bump = bumpCanvas.getContext('2d');
  const baseColor = '#4b5157';
  color.fillStyle = baseColor;
  color.fillRect(0, 0, textureWidth, textureHeight);
  drawGrime(color, textureWidth, textureHeight, 7, 0.8);
  bump.fillStyle = '#888';
  bump.fillRect(0, 0, textureWidth, textureHeight);
  const canvasX = (x) => textureWidth / 2 + x * textureScale;
  const canvasY = (a) => (a + 0.2) * textureScale;
  const uv = (p) => [
    (textureWidth / 2 - p.x * textureScale) / textureWidth,
    1 - ((NOSE_Z - p.z + 0.2) * textureScale) / textureHeight,
  ]; // right wing at canvas right
  const drawLine = (pts, wd = 2, al = 0.55) => {
    for (const m of [1, -1])
      for (const [q, col] of [
        [color, `rgba(12,15,18,${al})`],
        [bump, '#2a2a2a'],
      ]) {
        q.strokeStyle = col;
        q.lineWidth = wd;
        q.beginPath();
        pts.forEach(([x, a]) => q.lineTo(canvasX(m * x), canvasY(a)));
        q.stroke();
      }
  };
  drawLine([
    [0, 2.35],
    [0.83, 2.4],
  ]);
  drawLine(
    [
      [0, 3.5],
      [1.1, 3.6],
    ],
    2,
    0.4,
  );
  drawLine(
    [
      [0, 6.1],
      [1.34, 6.1],
    ],
    2,
    0.4,
  );
  drawLine(
    [
      [0.5, 6.1],
      [0.5, 9.6],
      [1.3, 9.6],
    ],
    2,
    0.4,
  );
  drawLine(
    [
      [0, 9.6],
      [0.5, 9.6],
    ],
    2,
    0.4,
  );
  drawLine([
    [0.62, 10.9],
    [0.62, 13.2],
  ]);
  drawLine(
    [
      [0, 11.2],
      [1.3, 11.2],
    ],
    2,
    0.4,
  );
  drawLine(
    [
      [0.95, 11.2],
      [0.95, 13.9],
    ],
    2,
    0.3,
  );
  drawLine(
    [
      [1.5, 10.75],
      [4.75, 10.2],
    ],
    3,
    0.7,
  );
  drawLine(
    [
      [3.1, 10.5],
      [3.12, 11.2],
    ],
    3,
    0.6,
  );
  drawLine(
    [
      [4.55, 10.23],
      [4.6, 10.9],
    ],
    2.5,
    0.6,
  );
  for (const x of [2.1, 2.8, 3.5, 4.2])
    drawLine(
      [
        [x, 7.45 + (x - 1.73) * 0.845],
        [x, 10.62 - (x - 1.6) * 0.17],
      ],
      1.6,
      0.4,
    );
  drawLine(
    [
      [1.6, 8.6],
      [4.6, 10],
    ],
    1.6,
    0.35,
  );
  color.fillStyle = color.strokeStyle = 'rgba(214,221,227,.93)';
  for (const m of [1, -1]) {
    // stripe with dashes, wordmark
    color.beginPath();
    [
      [1.0, 5.0],
      [1.07, 5.0],
      [0.93, 9.4],
      [0.92, 9.4],
    ].forEach(([x, a]) => color.lineTo(canvasX(m * x), canvasY(a)));
    color.fill();
    for (const a of [4.02, 4.36, 4.7]) {
      color.beginPath();
      [
        [1.0, a],
        [1.08, a - 0.06],
        [1.08, a + 0.18],
        [1.0, a + 0.24],
      ].forEach(([x, q]) => color.lineTo(canvasX(m * x), canvasY(q)));
      color.fill();
    }
    color.beginPath();
    [
      [0.6, 11.6],
      [0.62, 11.6],
      [0.68, 13.1],
      [0.66, 13.1],
    ].forEach(([x, a]) => color.lineTo(canvasX(m * x), canvasY(a)));
    color.fill();
    color.save();
    color.translate(canvasX(m * 0.72), canvasY(4.85));
    color.rotate((-m * Math.PI) / 2);
    drawWordmark(color, 0.27 * textureScale);
    color.restore();
    drawRoundel(color, canvasX(m * 4.15), canvasY(10.15), 0.27 * textureScale, -Math.PI / 2);
  }
  const skin = paintMaterial(canvasTexture(colorCanvas), canvasTexture(bumpCanvas, false));

  // side texture: upper half = right side (nose right), lower half = left side (nose left)
  const sideWidth = 2900;
  const sideHeight = 1024;
  const sideCanvas = createCanvas(sideWidth, sideHeight);
  const side = sideCanvas.getContext('2d');
  side.fillStyle = '#464b51';
  side.fillRect(0, 0, sideWidth, sideHeight);
  drawGrime(side, sideWidth, sideHeight, 19, 0.7);
  const sideScale = 200;
  const drawSide = (dir, y0) => {
    const U = (a) => (dir > 0 ? sideWidth - (a + 0.2) * sideScale : (a + 0.2) * sideScale);
    const Vv = (y) => y0 + 40 - y * sideScale * 2;
    side.save();
    side.strokeStyle = 'rgba(12,15,18,.6)';
    side.lineWidth = 3;
    for (const a of [2.35, 6.2, 8.4, 11]) {
      side.beginPath();
      side.moveTo(U(a), y0);
      side.lineTo(U(a), y0 + 500);
      side.stroke();
    }
    side.fillStyle = side.strokeStyle = 'rgba(214,221,227,.93)';
    const at = (a, y, f) => {
      side.save();
      side.translate(U(a), Vv(y));
      side.scale(1, 1.75);
      f();
      side.restore();
    };
    at(2.72, -0.36, () => drawWordmark(side, 34));
    at(1.92, -0.3, () => drawRoundel(side, 0, 0, 33, 0));
    at(1.18, -0.2, () => {
      side.textAlign = 'center';
      side.font = '30px "Segoe Script","Brush Script MT",cursive';
      side.fillText('Özdemir Bayraktar', 0, 6, 130);
    });
    side.restore();
  };
  drawSide(1, 0);
  drawSide(-1, 512);
  const sideSkin = paintMaterial(canvasTexture(sideCanvas), null, { roughness: 0.55 });
  const sideUv = (side) => (p) => {
    const a = NOSE_Z - p.z;
    const v = (clamp(40 - p.y * sideScale * 2, 1, 508) + (side > 0 ? 0 : 512)) / sideHeight;
    return [(side > 0 ? sideWidth - (a + 0.2) * sideScale : (a + 0.2) * sideScale) / sideWidth, 1 - v];
  }; // side>0 aircraft right (x<0)

  // --- fuselage
  const BODY_END = 13.2;
  const stations = [];
  for (let i = 0; i <= 130; i++) {
    const q = i / 130;
    stations.push(BODY_END * (q * 0.75 + 0.25 * q * q));
  }
  add(
    gridGeometry(
      stations.map((a) =>
        Array.from({ length: 61 }, (_, i) => {
          const s = Math.sin((i / 60 - 0.5) * Math.PI);
          const x = s * halfWidth(a);
          return vec(x, upperSurface(x, a), toZ(a));
        }),
      ),
      uv,
      true,
    ),
    skin,
  );
  const bellyHalfWidth = smoothCurve([
    [0, 0.02],
    [0.6, 0.14],
    [1.5, 0.3],
    [2.6, 0.45],
    [3.6, 0.55],
    [5.4, 0.6],
  ]);
  const intakeBellyHalfWidth = smoothCurve([
    [3.4, 0.92],
    [6, 0.95],
    [10, 0.85],
    [13.2, 0.62],
  ]);
  for (const s of [1, -1]) {
    const sd = s < 0 ? 1 : -1;
    const fr = stations.filter((a) => a < 5.4);

    // forward lower body: crisp chine, slightly bowed flank
    add(
      gridGeometry(
        fr.map((a) =>
          Array.from({ length: 13 }, (_, i) => {
            const k = i / 12;
            return vec(
              s *
                (lerp(forwardHalfWidth(a), bellyHalfWidth(a), k) +
                  0.05 * forwardHalfWidth(a) * Math.sin(k * Math.PI)),
              -bellyDepth(a) * k,
              toZ(a),
            );
          }),
        ),
        sideUv(sd),
        s < 0,
      ),
      sideSkin,
    );
    add(
      gridGeometry(
        fr.map((a) => [
          vec(s * bellyHalfWidth(a), -bellyDepth(a), toZ(a)),
          vec(0, -bellyDepth(a) - 0.04 * forwardHalfWidth(a), toZ(a)),
        ]),
        sideUv(sd),
        s < 0,
      ),
      sideSkin,
    );

    // aft lower body starts at the raked intake lip
    const N = 60;
    const rk = (k) => lerp(3.78, 3.5, k);
    const ring = (j, ins = 0) => {
      const q = j / N;
      return Array.from({ length: 13 }, (_, i) => {
        const k = i / 12;
        const a = lerp(rk(k), BODY_END, q);
        return vec(
          s * (lerp(halfWidth(a), intakeBellyHalfWidth(a), k) - ins),
          -bellyDepth(a) * k + (i === 12 ? ins : 0),
          toZ(a),
        );
      });
    };
    add(
      gridGeometry(
        Array.from({ length: N + 1 }, (_, j) => ring(j)),
        sideUv(sd),
        s < 0,
      ),
      sideSkin,
    );
    add(
      gridGeometry(
        Array.from({ length: N + 1 }, (_, j) => {
          const a = lerp(3.5, BODY_END, j / N);
          return [
            vec(s * intakeBellyHalfWidth(a), -bellyDepth(a), toZ(a)),
            vec(0, -bellyDepth(a) - 0.02, toZ(a)),
          ];
        }),
        sideUv(sd),
        s < 0,
      ),
      sideSkin,
    );

    // intake lip, duct and splitter
    const r0 = ring(0);
    const r1 = r0.map((p) => vec(p.x - s * 0.035, p.y, p.z - 0.05));
    const r2 = r0.map((p) => vec(p.x - s * 0.06, p.y, p.z - 1.1));
    add(gridGeometry([r0, r1], sideUv(sd)), sideSkin);
    add(
      gridGeometry([r1, r2], () => [0, 0]),
      darkMaterial,
    );
    add(
      gridGeometry([r2, r2.map((p) => vec(s * 0.5, p.y, p.z))], () => [0, 0]),
      darkMaterial,
    );
    add(
      gridGeometry(
        [3.3, 3.8, 4.9].map((a) => [
          vec(s * forwardHalfWidth(a) * 0.98, -0.012, toZ(a)),
          vec(s * halfWidth(a), -0.012, toZ(a)),
        ]),
        () => [0, 0],
      ),
      darkMaterial,
    );
    add(
      gridGeometry(
        [3.42, 3.5, 4.6].map((a) => [
          vec(s * bellyHalfWidth(a), -bellyDepth(a) + 0.01, toZ(a)),
          vec(s * intakeBellyHalfWidth(a), -bellyDepth(a) + 0.01, toZ(a)),
        ]),
        () => [0, 0],
      ),
      darkMaterial,
    );
    add(
      gridGeometry(
        [
          [1.045, 0.0],
          [1.045, -0.0],
        ].map(([x], i) =>
          Array.from({ length: 8 }, (_, j) => {
            const k = j / 7;
            return vec(s * (lerp(1.05, 0.58, k) + 0.06), -0.94 * k, toZ(3.42 + i * 0.55));
          }),
        ),
        () => [0, 0],
      ),
      darkMaterial,
    );
    const wing = (st, n, m, u) => {
      const [up, lo] = wingSurfaces(
        st.map((q) => ({
          le: vec(s * q.le[0], q.le[1], toZ(q.le[2])),
          te: vec(s * q.te[0], q.te[1], toZ(q.te[2])),
          t: q.t,
        })),
        vec(s * n[0], n[1], 0),
      );
      add(gridGeometry(up, u, s > 0), m);
      add(gridGeometry(lo, u, s < 0), m);
      const e = up.length - 1;
      add(gridGeometry([up[e], lo[e]], u), m);
    };
    wing(
      [
        { le: [1.2, -0.02, 5.6], te: [1.2, -0.02, 11.6], t: 0.1 },
        { le: [1.36, -0.02, 5.95], te: [1.36, -0.02, 11.55], t: 0.2 },
        { le: [1.75, -0.03, 7.2], te: [1.75, -0.03, 11.45], t: 0.26 },
        { le: [4.88, -0.1, 9.86], te: [4.88, -0.1, 10.86], t: 0.09 },
        { le: [5, -0.1, 10.05], te: [5, -0.1, 10.82], t: 0.03 },
      ],
      [0, 1],
      skin,
      uv,
    );
    wing(
      [
        { le: [1.15, 0.0, 3.75], te: [1.15, 0.0, 5.3], t: 0.13 },
        { le: [2.92, 0.34, 4.98], te: [2.92, 0.34, 5.52], t: 0.05 },
        { le: [2.98, 0.35, 5.1], te: [2.98, 0.35, 5.5], t: 0.02 },
      ],
      [-0.18, 0.98],
      skin,
      uv,
    );
    wing(
      [
        { le: [0.5, 0.0, 12.3], te: [0.62, -0.02, 14.0], t: 0.2 },
        { le: [1.22, -0.0, 12.3], te: [1.12, -0.05, 13.92], t: 0.13 },
        { le: [1.25, -0.0, 12.6], te: [1.2, -0.05, 13.85], t: 0.05 },
      ],
      [0, 1],
      skin,
      uv,
    );
  }
  add(
    gridGeometry(
      [1, 0].map((k) =>
        Array.from({ length: 31 }, (_, i) => {
          const x = (i / 15 - 1) * 1.2;
          return vec(
            x,
            lerp(-bellyDepth(BODY_END) * clamp((1.2 - Math.abs(x)) / 0.58), upperSurface(x, BODY_END), k),
            toZ(BODY_END),
          );
        }),
      ),
      () => [0, 0],
    ),
    darkMaterial,
  );

  // --- fins: outer face carries flag and lettering, inner face the broken crescent
  const finWidth = 1024;
  const finHeight = 1024;
  const createFinCanvas = () => {
    const q = createCanvas(finWidth, finHeight);
    const f = q.getContext('2d');
    f.fillStyle = baseColor;
    f.fillRect(0, 0, finWidth, finHeight);
    drawGrime(f, finWidth, finHeight, 91, 0.55);
    return [q, f];
  };

  // u: 0 = a 10.8, 1 = a 14 ; v: height
  const outerFinTexture = (nl) => {
    const [q, f] = createFinCanvas();
    const U = (u) => (nl ? u : finWidth - u); // nl: nose at canvas left
    drawFlag(f, Math.min(U(690), U(690 + 165)), 120, 110, !nl);
    f.fillStyle = 'rgba(220,226,230,.95)';
    f.textAlign = 'center';
    f.font = '700 46px Bahnschrift,Arial';
    f.fillText('TC-ÖZB', U(775), 282);
    f.save();
    f.translate(U(560), 700);
    drawWordmark(f, 58);
    f.restore();
    f.font = '44px "Segoe Script","Brush Script MT",cursive';
    f.fillText('Özdemir Bayraktar', U(570), 810, 330);
    f.strokeStyle = 'rgba(12,15,18,.6)';
    f.lineWidth = 4;
    f.beginPath();
    f.moveTo(U(770), 1024);
    f.lineTo(U(905), 60);
    f.stroke();
    return canvasTexture(q);
  };
  const innerFinTexture = (() => {
    const [q, f] = createFinCanvas();
    const R = seededRandom(5);
    f.fillStyle = 'rgba(222,228,232,.95)';
    f.translate(600, 560);
    for (let i = 0; i < 34; i++) {
      const a = 0.75 + (i / 34) * (Math.PI * 2 - 1.1);
      const r = 222 + R() * 16;
      const l = (16 + 88 * Math.pow(Math.sin(((i + 1) / 35) * Math.PI), 1.5)) * (0.7 + R() * 0.5);
      const da = 0.09 + R() * 0.05;
      f.beginPath();
      f.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      f.lineTo(Math.cos(a + da) * r, Math.sin(a + da) * r);
      f.lineTo(Math.cos(a + da + 0.09) * (r - l), Math.sin(a + da + 0.09) * (r - l));
      f.lineTo(Math.cos(a + 0.07) * (r - l * 0.9), Math.sin(a + 0.07) * (r - l * 0.9));
      f.fill();
    }
    for (const [x, y, r0] of [
      [215, -30, 1.2],
      [165, 45, 0.7],
      [205, 85, 1],
    ]) {
      f.beginPath();
      f.moveTo(x, y - 46 * r0);
      f.lineTo(x + 20 * r0, y + 14);
      f.lineTo(x - 34 * r0, y + 34 * r0);
      f.fill();
    }
    return canvasTexture(q);
  })();
  const finRoot = vec(1.12, 0.1, 0);
  const finTip = vec(2.75, 2.2, 0);
  const finSpan = finTip.clone().sub(finRoot);
  const finUp = finSpan.clone().normalize();
  for (const s of [1, -1]) {
    const at = (k, a) => vec(s * lerp(finRoot.x, finTip.x, k), lerp(finRoot.y, finTip.y, k), toZ(a));
    const n = vec(s * finUp.y, -finUp.x, 0); // outward
    const [o, i] = wingSurfaces(
      [
        { le: at(0, 10.95), te: at(0, 13.3), t: 0.2 },
        { le: at(0.985, 12.7), te: at(0.985, 13.82), t: 0.08 },
        { le: at(1, 12.8), te: at(1, 13.8), t: 0.03 },
      ],
      n,
    );
    const vv = (p) => (p.y - 0.1) / 2.1;
    const uu = (p) => (NOSE_Z - p.z - 10.8) / 3.2;
    const nl = s > 0; // left fin seen from outside: nose left
    add(
      gridGeometry(o, (p) => [nl ? uu(p) : 1 - uu(p), vv(p)]),
      paintMaterial(outerFinTexture(nl), null),
    );
    add(
      gridGeometry(i, (p) => [uu(p), vv(p)]),
      paintMaterial(innerFinTexture, null),
    );
    add(
      gridGeometry([o.at(-1), i.at(-1)], () => [0.1, 0.1]),
      greyMaterial,
    );
    for (const [k, a] of [
      [0.3, 13.05],
      [0.72, 13.4],
    ]) {
      const q = at(k, a).addScaledVector(n, -0.06);
      const m = parts.blob(0.05, 0.05, 0.24, q.x, q.y, q.z, greyMaterial);
    }
  }

  // --- details
  parts.cone(0.13, 0.05, 0.3, 0, -0.0, toZ(0.16), whiteMaterial).position.y = 0;
  parts.cone(0.045, 0.005, 0.95, 0, 0, toZ(-0.12), whiteMaterial);
  parts.blob(0.1, 0.05, 0.1, 0, upperSurface(0, 3.05) + 0.01, toZ(3.05), whiteMaterial);
  parts.blob(0.045, 0.03, 0.045, 0, upperSurface(0, 2.8) + 0.01, toZ(2.8), whiteMaterial);
  parts.blob(0.12, 0.05, 0.12, 0, upperSurface(0, 7.3) + 0.01, toZ(7.3), greyMaterial);
  parts.blob(0.06, 0.04, 0.06, 0, upperSurface(0, 7.55) + 0.01, toZ(7.55), whiteMaterial);
  for (let i = 0; i < 6; i++) {
    const a = 10.0 + i * 0.11;
    const q = add(new THREE.BoxGeometry(0.62, 0.045, 0.07), i % 2 ? darkMaterial : metalMaterial);
    q.position.set(0, upperSurface(0.2, a) + 0.018, toZ(a));
    q.rotation.x = 0.35;
  }
  {
    const q = add(new THREE.BoxGeometry(0.66, 0.03, 0.68), darkMaterial);
    q.position.set(0, upperSurface(0.25, 10.28) + 0.004, toZ(10.28));
  }
  {
    const q = add(new THREE.BoxGeometry(0.3, 0.2, 0.42), greyMaterial);
    q.position.set(0, -0.66, toZ(1.75));
    const e = add(new THREE.BoxGeometry(0.22, 0.1, 0.02), darkMaterial);
    e.position.set(0, -0.68, toZ(1.53));
  }
  const nozzleGlow = parts.nozzle(0.6, 0.5, 1.05, 0, 0.06, toZ(14.15));
  return {
    group,
    nozzleGlow,
    exhaust: { position: [0, 0.06, toZ(14.2)], radius: 0.46 },
    wingTip: [4.95, -0.1, toZ(10.4)],
  };
}

// Additive cone with moving shock diamonds: blue at the nozzle, orange towards the tail.
export function createPlume(radius) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: DOUBLE_SIDE,
    uniforms: { time: { value: 0 }, strength: { value: 1 } },
    vertexShader: /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal, vToCamera;
void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  vec4 p = modelViewMatrix * vec4(position, 1.);
  vToCamera = normalize(-p.xyz);
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: /* glsl */ `
uniform float time, strength;
varying vec2 vUv;
varying vec3 vNormal, vToCamera;
void main() {
  float along = 1. - vUv.y;
  float core = pow(abs(dot(normalize(vNormal), normalize(vToCamera))), 1.6);
  float diamonds = .65 + .35 * cos(along * 38. - time * 2.);
  float flicker = .9 + .1 * sin(time * 47. + along * 9.);
  vec3 color = mix(vec3(.45, .6, 1.), vec3(1., .42, .12), smoothstep(0., .55, along));
  gl_FragColor = vec4(color * core * diamonds * flicker * pow(1. - along, 1.7) * strength * 1.5, 1.);
}`,
  });
  const length = radius * 10;
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.2, length, 28, 24, true),
    material,
  );
  cone.rotation.x = Math.PI / 2;
  cone.position.z = -length / 2;
  const group = new THREE.Group();
  group.add(cone);
  return { group, material };
}
