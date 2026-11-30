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
 * Albedo and roughness are driven by multi-octave hash noise in world meters.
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
          float n000 = wallHash( i + vec3( 0.0, 0.0, 0.0 ) );
          float n100 = wallHash( i + vec3( 1.0, 0.0, 0.0 ) );
          float n010 = wallHash( i + vec3( 0.0, 1.0, 0.0 ) );
          float n110 = wallHash( i + vec3( 1.0, 1.0, 0.0 ) );
          float n001 = wallHash( i + vec3( 0.0, 0.0, 1.0 ) );
          float n101 = wallHash( i + vec3( 1.0, 0.0, 1.0 ) );
          float n011 = wallHash( i + vec3( 0.0, 1.0, 1.0 ) );
          float n111 = wallHash( i + vec3( 1.0, 1.0, 1.0 ) );
          float nx00 = mix( n000, n100, f.x );
          float nx10 = mix( n010, n110, f.x );
          float nx01 = mix( n001, n101, f.x );
          float nx11 = mix( n011, n111, f.x );
          float nxy0 = mix( nx00, nx10, f.y );
          float nxy1 = mix( nx01, nx11, f.y );
          return mix( nxy0, nxy1, f.z );
        }

        float wallFbm( vec3 p ) {
          float v = 0.0;
          float a = 0.5;
          for ( int i = 0; i < 5; i++ ) {
            v += a * wallNoise( p );
            p *= 2.17;
            a *= 0.5;
          }
          return v;
        }
        `,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        #include <color_fragment>
        {
          // World-space meters — continuous across walls, no UV period
          vec3 wp = vWallWorldPos;
          float fine = wallFbm( wp * 140.0 );
          float blotch = wallFbm( wp * 24.0 + vec3( 5.1, 1.7, 9.3 ) );
          float mottled = wallFbm( wp * 65.0 + vec3( 2.2, 8.4, 0.6 ) );
          float shade = 0.93 + 0.07 * fine + 0.04 * blotch + 0.03 * mottled;
          diffuseColor.rgb *= shade;
        }
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        {
          float rNoise = wallFbm( vWallWorldPos * 90.0 + vec3( 11.0, 3.0, 7.0 ) );
          roughnessFactor = clamp( roughnessFactor + ( rNoise - 0.5 ) * 0.12, 0.55, 1.0 );
        }
        `,
      )
      .replace(
        "#include <normal_fragment_begin>",
        /* glsl */ `
        #include <normal_fragment_begin>
        {
          // Subtle plaster micro-relief from noise gradients (world space)
          float eps = 0.0035;
          vec3 wp = vWallWorldPos;
          float n0 = wallFbm( wp * 180.0 );
          float nx = wallFbm( ( wp + vec3( eps, 0.0, 0.0 ) ) * 180.0 ) - n0;
          float ny = wallFbm( ( wp + vec3( 0.0, eps, 0.0 ) ) * 180.0 ) - n0;
          float nz = wallFbm( ( wp + vec3( 0.0, 0.0, eps ) ) * 180.0 ) - n0;
          vec3 noiseN = normalize( normal + vec3( nx, ny, nz ) * 0.55 );
          normal = normalize( mix( normal, noiseN, 0.55 ) );
        }
        `,
      );
  };

  material.customProgramCacheKey = () => "cream-wall-world-noise-v2-10x";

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
