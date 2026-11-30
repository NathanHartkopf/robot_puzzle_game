import * as THREE from "three";

const FT = 0.3048;
const IN = FT / 12;

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise(x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  return (
    hash2(x0, y0) * (1 - ux) * (1 - uy) +
    hash2(x0 + 1, y0) * ux * (1 - uy) +
    hash2(x0, y0 + 1) * (1 - ux) * uy +
    hash2(x0 + 1, y0 + 1) * ux * uy
  );
}

function fbm(x: number, y: number, octaves = 4): number {
  let v = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    v += a * smoothNoise(x * f, y * f);
    f *= 2;
    a *= 0.5;
  }
  return v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** Warm brown palette matching the LVP floor family */
const PALETTE = {
  field: [0.42, 0.3, 0.18] as [number, number, number],
  fieldAlt: [0.48, 0.35, 0.21] as [number, number, number],
  border: [0.28, 0.18, 0.1] as [number, number, number],
  accent: [0.62, 0.45, 0.26] as [number, number, number],
  highlight: [0.72, 0.55, 0.34] as [number, number, number],
  fringe: [0.55, 0.4, 0.24] as [number, number, number],
};

function rugPatternColor(u: number, v: number): {
  rgb: [number, number, number];
  roughness: number;
  height: number;
} {
  // u,v in 0..1 across the rug
  const edge = Math.min(u, 1 - u, v, 1 - v);
  const borderOuter = edge < 0.045;
  const borderInner = edge >= 0.045 && edge < 0.07;
  const guard = edge >= 0.07 && edge < 0.085;

  // Soft diamond lattice in the field
  const gx = Math.abs(((u * 14) % 1) - 0.5);
  const gy = Math.abs(((v * 14) % 1) - 0.5);
  const diamond = Math.max(0, 1 - (gx + gy) * 2.4);
  const medallionR = Math.hypot(u - 0.5, v - 0.5);
  const medallion =
    Math.max(0, 1 - Math.abs(medallionR - 0.18) * 18) * 0.65 +
    Math.max(0, 1 - medallionR * 9) * 0.25;

  const weave = fbm(u * 90, v * 90, 3);
  const mottling = fbm(u * 18 + 2.1, v * 18 - 1.4, 4);

  let rgb = mixRgb(PALETTE.field, PALETTE.fieldAlt, mottling);
  rgb = mixRgb(rgb, PALETTE.accent, diamond * 0.35);
  rgb = mixRgb(rgb, PALETTE.highlight, medallion * 0.55);

  if (guard) {
    const stripe = Math.sin(u * Math.PI * 80) * Math.sin(v * Math.PI * 80);
    rgb = mixRgb(PALETTE.border, PALETTE.accent, 0.35 + stripe * 0.15);
  }
  if (borderInner) {
    rgb = mixRgb(PALETTE.accent, PALETTE.highlight, 0.35 + weave * 0.2);
  }
  if (borderOuter) {
    rgb = mixRgb(PALETTE.border, PALETTE.field, weave * 0.15);
  }

  // Fiber-scale value noise
  const fiber = (weave - 0.5) * 0.08;
  rgb = [rgb[0] + fiber, rgb[1] + fiber * 0.9, rgb[2] + fiber * 0.7];

  // Edge contact darkening (simulates pile compression / AO)
  const rim = Math.pow(1 - Math.min(1, edge / 0.02), 2);
  rgb = mixRgb(rgb, [0.12, 0.08, 0.04], rim * 0.55);

  const roughness = THREE.MathUtils.clamp(
    0.72 + weave * 0.18 - medallion * 0.08 + rim * 0.1,
    0.55,
    0.95,
  );
  const height =
    0.45 +
    weave * 0.25 +
    diamond * 0.12 +
    medallion * 0.15 -
    rim * 0.35 -
    (borderOuter ? 0.08 : 0);

  return { rgb, roughness, height };
}

function createRugPatternMaps(size = 2048): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
} {
  const albedo = document.createElement("canvas");
  const rough = document.createElement("canvas");
  const normal = document.createElement("canvas");
  const ao = document.createElement("canvas");
  for (const c of [albedo, rough, normal, ao]) {
    c.width = size;
    c.height = size;
  }

  const aCtx = albedo.getContext("2d", { willReadFrequently: true })!;
  const rCtx = rough.getContext("2d", { willReadFrequently: true })!;
  const nCtx = normal.getContext("2d", { willReadFrequently: true })!;
  const oCtx = ao.getContext("2d", { willReadFrequently: true })!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const nImg = nCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);
  const heightData = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const i = (y * size + x) * 4;
      const { rgb, roughness, height } = rugPatternColor(u, v);
      aImg.data[i] = Math.round(THREE.MathUtils.clamp(rgb[0], 0, 1) * 255);
      aImg.data[i + 1] = Math.round(THREE.MathUtils.clamp(rgb[1], 0, 1) * 255);
      aImg.data[i + 2] = Math.round(THREE.MathUtils.clamp(rgb[2], 0, 1) * 255);
      aImg.data[i + 3] = 255;

      const rv = Math.round(roughness * 255);
      rImg.data[i] = rv;
      rImg.data[i + 1] = rv;
      rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;

      const edge = Math.min(u, 1 - u, v, 1 - v);
      const occ = THREE.MathUtils.clamp(0.55 + edge * 4.5, 0.4, 1);
      const ov = Math.round(occ * 255);
      oImg.data[i] = ov;
      oImg.data[i + 1] = ov;
      oImg.data[i + 2] = ov;
      oImg.data[i + 3] = 255;

      heightData[y * size + x] = height;
    }
  }

  const strength = 6.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const xl = heightData[y * size + ((x - 1 + size) % size)];
      const xr = heightData[y * size + ((x + 1) % size)];
      const yd = heightData[((y - 1 + size) % size) * size + x];
      const yu = heightData[((y + 1) % size) * size + x];
      const dx = (xl - xr) * strength;
      const dy = (yd - yu) * strength;
      const len = Math.hypot(dx, dy, 1);
      nImg.data[i] = Math.round((dx / len) * 0.5 * 255 + 128);
      nImg.data[i + 1] = Math.round((dy / len) * 0.5 * 255 + 128);
      nImg.data[i + 2] = Math.round((1 / len) * 0.5 * 255 + 128);
      nImg.data[i + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(normal);
  normalMap.anisotropy = 8;

  const aoMap = new THREE.CanvasTexture(ao);
  aoMap.anisotropy = 8;

  return { map, roughnessMap, normalMap, aoMap };
}

function loadPileDetail(): {
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const loader = new THREE.TextureLoader();
  const normalMap = loader.load("/textures/rug/pile_nor.jpg");
  const roughnessMap = loader.load("/textures/rug/pile_rough.jpg");
  const aoMap = loader.load("/textures/rug/pile_ao.jpg");
  for (const t of [normalMap, roughnessMap, aoMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(18, 18);
    t.anisotropy = 8;
  }
  return { normalMap, roughnessMap, aoMap };
}

function createRugBodyGeometry(size: number, pileHeight: number): THREE.BufferGeometry {
  // Dense grid so pile/normal detail shades smoothly; slight edge bevel via inset ring
  const geo = new THREE.BoxGeometry(size, pileHeight, size, 64, 1, 64);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const edgeInset = 0.5 * IN;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0) {
      // Compress underside toward floor contact
      pos.setY(i, -pileHeight * 0.35);
    } else {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const ax = Math.abs(x);
      const az = Math.abs(z);
      const half = size / 2;
      const dx = half - ax;
      const dz = half - az;
      const edge = Math.min(dx, dz);
      if (edge < edgeInset) {
        const t = edge / edgeInset;
        // Soft round-over on the pile edge
        pos.setY(i, pileHeight * 0.5 * Math.sqrt(Math.max(0.05, t)));
      }
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.setAttribute(
    "uv2",
    new THREE.BufferAttribute(
      (geo.attributes.uv as THREE.BufferAttribute).array,
      2,
    ),
  );
  return geo;
}

function createFringe(
  parent: THREE.Group,
  size: number,
  pileHeight: number,
  material: THREE.Material,
) {
  const fringeLen = 3.5 * IN;
  const strandW = 0.12 * IN;
  const strandH = 0.1 * IN;
  const count = Math.floor(size / (strandW * 2.2));
  const geo = new THREE.BoxGeometry(strandW, strandH, fringeLen);
  const mesh = new THREE.InstancedMesh(geo, material, count * 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const half = size / 2;
  let idx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const x = -half + strandW * 1.1 + i * (size / count);
      const z = side * (half + fringeLen * 0.42);
      dummy.position.set(x, pileHeight * 0.15, z);
      dummy.rotation.x = side * 0.12;
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  parent.add(mesh);
}

/**
 * 12×12 ft area rug near the stair-end short wall.
 * Pattern maps + wool-boucle pile microdetail, thick pile body, fringe.
 */
export function createAreaRugNearStairs(zMin: number): THREE.Group {
  const rug = new THREE.Group();
  const size = 12 * FT;
  const pileHeight = 0.55 * IN;

  const pattern = createRugPatternMaps(2048);
  const pile = loadPileDetail();

  // Macro pattern normals blended with micro pile normals via clearcoatNormal trick:
  // primary normalMap = pattern relief; detail via bump-like second map on clearcoatNormal
  const material = new THREE.MeshPhysicalMaterial({
    map: pattern.map,
    roughnessMap: pattern.roughnessMap,
    normalMap: pattern.normalMap,
    aoMap: pattern.aoMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    clearcoatNormalMap: pile.normalMap,
    clearcoatNormalScale: new THREE.Vector2(0.55, 0.55),
    clearcoat: 0.08,
    clearcoatRoughness: 0.85,
    color: new THREE.Color(0xb08448),
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.55,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0xa87840),
    envMapIntensity: 0.35,
    aoMapIntensity: 1.0,
  });

  // Also multiply pile roughness into shading by averaging maps in a second channel —
  // keep pattern roughness as base; pile adds micro variation through clearcoatRoughness map
  material.clearcoatRoughnessMap = pile.roughnessMap;

  const body = new THREE.Mesh(createRugBodyGeometry(size, pileHeight), material);
  body.position.y = pileHeight * 0.35;
  body.castShadow = true;
  body.receiveShadow = true;
  rug.add(body);

  const fringeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xa87840),
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xb08448),
    sheenRoughness: 0.5,
  });
  createFringe(rug, size, pileHeight, fringeMat);

  // Thin underlay shadow catcher for contact grounding
  const underlay = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 0.99, size * 0.99),
    new THREE.MeshStandardMaterial({
      color: 0x1a120c,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.22,
    }),
  );
  underlay.rotation.x = -Math.PI / 2;
  underlay.position.y = 0.002;
  underlay.receiveShadow = true;
  rug.add(underlay);

  // Place in the 12×12 bay against the stair-end short wall, centered on room width
  rug.position.set(0, 0, zMin + size / 2);

  return rug;
}
