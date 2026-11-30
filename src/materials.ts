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

/**
 * Cream painted plaster with aperiodic world-space noise (no UV tiling).
 * Cheap 2-octave value noise for fine grain — no roughness/normal FBM.
 */
export function createPaintedWallMaterial(
  tint = 0xf5e6c8,
): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(tint),
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.42,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vWallWorldPos;
        `,
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        vWallWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        `,
      );

    // Cheap 2-octave value noise — fine grain without multi-FBM / gradient relief
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vWallWorldPos;

        float wallHash( vec3 p ) {
          p = fract( p * 0.3183099 + vec3( 0.1, 0.2, 0.3 ) );
          p *= 17.0;
          return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
        }

        float wallNoise( vec3 p ) {
          vec3 i = floor( p );
          vec3 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          float n000 = wallHash( i );
          float n100 = wallHash( i + vec3( 1.0, 0.0, 0.0 ) );
          float n010 = wallHash( i + vec3( 0.0, 1.0, 0.0 ) );
          float n110 = wallHash( i + vec3( 1.0, 1.0, 0.0 ) );
          float n001 = wallHash( i + vec3( 0.0, 0.0, 1.0 ) );
          float n101 = wallHash( i + vec3( 1.0, 0.0, 1.0 ) );
          float n011 = wallHash( i + vec3( 0.0, 1.0, 1.0 ) );
          float n111 = wallHash( i + vec3( 1.0, 1.0, 1.0 ) );
          float nxy0 = mix( mix( n000, n100, f.x ), mix( n010, n110, f.x ), f.y );
          float nxy1 = mix( mix( n001, n101, f.x ), mix( n011, n111, f.x ), f.y );
          return mix( nxy0, nxy1, f.z );
        }

        float wallFbm2( vec3 p ) {
          return 0.65 * wallNoise( p ) + 0.35 * wallNoise( p * 2.17 + 3.1 );
        }
        `,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        #include <color_fragment>
        {
          float fine = wallFbm2( vWallWorldPos * 140.0 );
          float blotch = wallNoise( vWallWorldPos * 24.0 + vec3( 5.1, 1.7, 9.3 ) );
          diffuseColor.rgb *= 0.94 + 0.08 * fine + 0.04 * blotch;
        }
        `,
      );
  };

  material.customProgramCacheKey = () => "cream-wall-world-noise-v3-cheap";

  return material;
}

export function createBlackMatteMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x0b0b0b),
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.2,
  });
}
