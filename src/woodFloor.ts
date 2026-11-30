import * as THREE from "three";

const IN = 0.3048 / 12;

/** Typical warm oak LVP plank size */
const PLANK_WIDTH = 7 * IN;
const PLANK_LENGTH = 48 * IN;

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
  const a = hash2(x0, y0);
  const b = hash2(x0 + 1, y0);
  const c = hash2(x0, y0 + 1);
  const d = hash2(x0 + 1, y0 + 1);
  return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy;
}

function fbm(x: number, y: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise(x * freq, y * freq);
    freq *= 2;
    amp *= 0.5;
  }
  return value;
}

function grainField(u: number, v: number, seed: number): number {
  const warpedV = v + 0.035 * Math.sin(u * 18 + seed * 6.2);
  const coarse = fbm(u * 2.4 + seed, warpedV * 28 + seed * 3.1, 4);
  const fine = fbm(u * 9 + seed * 2.7, warpedV * 90, 3);
  const pores = Math.pow(fbm(u * 22 + seed, warpedV * 140, 2), 2.2);
  return coarse * 0.62 + fine * 0.28 + pores * 0.18;
}

function warmWoodColor(grain: number, plankTone: number): [number, number, number] {
  // Warm honey / caramel oak base
  const baseR = 0.62 + plankTone * 0.08;
  const baseG = 0.38 + plankTone * 0.05;
  const baseB = 0.2 + plankTone * 0.03;

  const shade = 0.78 + grain * 0.38;
  const r = Math.min(1, baseR * shade + grain * 0.05);
  const g = Math.min(1, baseG * shade * 0.96);
  const b = Math.min(1, baseB * shade * 0.9);
  return [r, g, b];
}

function createFloorMaps(size = 2048): {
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

  // One texture tile covers 4 planks across x 1 plank along length in UV space
  const planksAcross = 4;
  const heightData = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = (y * size + x) * 4;

      const plankCol = Math.floor(u * planksAcross);
      const localU = u * planksAcross - plankCol;
      // Stagger rows by half plank for LVP layout
      const row = Math.floor(v);
      const stagger = ((plankCol + row) % 2) * 0.5;
      const localV = (v + stagger) % 1;

      const seed = hash2(plankCol * 17.13, Math.floor((v + stagger) * 1) * 9.71);
      const plankTone = hash2(plankCol * 3.1, seed * 11.7) * 0.55 - 0.12;
      const grain = grainField(localU + seed, localV + seed * 0.37, seed);

      const edgeX = Math.min(localU, 1 - localU);
      const edgeY = Math.min(localV, 1 - localV);
      const seam =
        1 -
        Math.min(
          1,
          Math.min(edgeX / 0.018, edgeY / 0.01) * 0.85 + 0.15,
        );
      const bevel = Math.pow(1 - Math.min(edgeX / 0.03, edgeY / 0.02, 1), 1.8);

      const [cr, cg, cb] = warmWoodColor(grain, plankTone);
      const shade = 1 - seam * 0.42 - bevel * 0.12;
      aImg.data[i] = Math.round(cr * shade * 255);
      aImg.data[i + 1] = Math.round(cg * shade * 255);
      aImg.data[i + 2] = Math.round(cb * shade * 255);
      aImg.data[i + 3] = 255;

      // LVP: soft satin sheen, seams rougher
      const roughness = THREE.MathUtils.clamp(
        0.42 + (1 - grain) * 0.22 + seam * 0.35 + bevel * 0.12,
        0.28,
        0.95,
      );
      const rv = Math.round(roughness * 255);
      rImg.data[i] = rv;
      rImg.data[i + 1] = rv;
      rImg.data[i + 2] = rv;
      rImg.data[i + 3] = 255;

      const occlusion = THREE.MathUtils.clamp(1 - seam * 0.55 - bevel * 0.2, 0.45, 1);
      const ov = Math.round(occlusion * 255);
      oImg.data[i] = ov;
      oImg.data[i + 1] = ov;
      oImg.data[i + 2] = ov;
      oImg.data[i + 3] = 255;

      heightData[y * size + x] = grain * 0.55 + (1 - seam) * 0.35 + (1 - bevel) * 0.15;
    }
  }

  // Derive normal map from height field
  const strength = 4.5;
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
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.anisotropy = 8;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = new THREE.CanvasTexture(normal);
  normalMap.anisotropy = 8;
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;

  const aoMap = new THREE.CanvasTexture(ao);
  aoMap.anisotropy = 8;
  aoMap.wrapS = aoMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap, normalMap, aoMap };
}

export function createWarmLvpFloorMaterial(
  roomWidth: number,
  roomLength: number,
): THREE.MeshPhysicalMaterial {
  const { map, roughnessMap, normalMap, aoMap } = createFloorMaps(2048);

  // Texture tile represents planksAcross * PLANK_WIDTH by PLANK_LENGTH
  const tileWidth = 4 * PLANK_WIDTH;
  const tileLength = PLANK_LENGTH;
  const repeatX = roomWidth / tileWidth;
  const repeatY = roomLength / tileLength;

  for (const tex of [map, roughnessMap, normalMap, aoMap]) {
    tex.repeat.set(repeatX, repeatY);
    tex.needsUpdate = true;
  }

  return new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap,
    normalMap,
    aoMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: new THREE.Color(0xffffff),
    roughness: 0.55,
    metalness: 0.0,
    clearcoat: 0.28,
    clearcoatRoughness: 0.32,
    reflectivity: 0.22,
    sheen: 0.18,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0xc48a4a),
    envMapIntensity: 0.65,
    aoMapIntensity: 0.85,
  });
}
