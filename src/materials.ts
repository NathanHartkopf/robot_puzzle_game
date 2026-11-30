import * as THREE from "three";

const textureLoader = new THREE.TextureLoader();

function loadMap(
  url: string,
  colorSpace: THREE.ColorSpace | null,
  anisotropy = 16,
): THREE.Texture {
  const tex = textureLoader.load(url);
  if (colorSpace) tex.colorSpace = colorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function setRepeat(textures: THREE.Texture[], repeatX: number, repeatY: number) {
  for (const tex of textures) {
    tex.repeat.set(repeatX, repeatY);
    tex.needsUpdate = true;
  }
}

/** Poly Haven laminate_floor is authored at ~2m × 2m. */
const FLOOR_TILE_METERS = 2;

export function createWarmLvpFloorMaterial(
  roomWidth: number,
  roomLength: number,
): THREE.MeshPhysicalMaterial {
  const map = loadMap("/textures/floor/diff.jpg", THREE.SRGBColorSpace, 16);
  const normalMap = loadMap("/textures/floor/nor.jpg", null, 12);
  const roughnessMap = loadMap("/textures/floor/rough.jpg", null, 8);
  const aoMap = loadMap("/textures/floor/ao.jpg", null, 8);

  const repeatX = roomWidth / FLOOR_TILE_METERS;
  const repeatY = roomLength / FLOOR_TILE_METERS;
  setRepeat([map, normalMap, roughnessMap, aoMap], repeatX, repeatY);

  return new THREE.MeshPhysicalMaterial({
    map,
    normalMap,
    roughnessMap,
    aoMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: new THREE.Color(0xb08448),
    roughness: 0.72,
    metalness: 0.0,
    clearcoat: 0.42,
    clearcoatRoughness: 0.28,
    clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
    sheen: 0.28,
    sheenRoughness: 0.38,
    sheenColor: new THREE.Color(0xa87840),
    ior: 1.45,
    specularIntensity: 0.85,
    envMapIntensity: 1.15,
    aoMapIntensity: 0.95,
  });
}

export function createPaintedWallMaterial(
  tint = 0xf5e6c8,
): THREE.MeshPhysicalMaterial {
  const map = loadMap("/textures/wall/diff.jpg", THREE.SRGBColorSpace, 8);
  const normalMap = loadMap("/textures/wall/nor.jpg", null, 8);
  const roughnessMap = loadMap("/textures/wall/rough.jpg", null, 8);
  const aoMap = loadMap("/textures/wall/ao.jpg", null, 8);

  // Fine plaster grain (~0.2m tile) — much denser than the default ~1.5m
  setRepeat([map, normalMap, roughnessMap, aoMap], 18, 12);

  return new THREE.MeshPhysicalMaterial({
    map,
    normalMap,
    roughnessMap,
    aoMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    color: new THREE.Color(tint),
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.45,
    aoMapIntensity: 0.55,
    side: THREE.DoubleSide,
  });
}

export function createBlackMatteMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x0b0b0b),
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.2,
  });
}
