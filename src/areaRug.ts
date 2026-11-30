import * as THREE from "three";

const FT = 0.3048;
const IN = FT / 12;

const RUG_SIZE = 12 * FT;
const FUR_LENGTH = 0.7 * IN;
const SHELL_COUNT = 16;
// The mask itself contains 64 cells. A small repeat count keeps fibers
// sub-pixel but resolvable at the fixed 1024×768 render resolution.
const FUR_DENSITY = 4.5;

/**
 * Procedural strand alpha mask — dense tufts with soft falloff for rug pile.
 */
function createFurMaskTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Multi-frequency cellular-ish strand seeds
      const nx = x / size;
      const ny = y / size;
      const cell = 64;
      const cx = Math.floor(nx * cell);
      const cy = Math.floor(ny * cell);
      let dMin = 1;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const ix = cx + ox;
          const iy = cy + oy;
          const h = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
          const fx = ix + (h - Math.floor(h));
          const hy = Math.sin(ix * 269.5 + iy * 183.3) * 43758.5453;
          const fy = iy + (hy - Math.floor(hy));
          const dx = nx * cell - fx;
          const dy = ny * cell - fy;
          dMin = Math.min(dMin, Math.hypot(dx, dy));
        }
      }
      // Thin strand cores with soft halo
      const core = Math.max(0, 1 - dMin * 3.2);
      const strand = Math.pow(core, 1.6);
      const v = Math.round(strand * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createFurPatternTexture(size = 1024): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const v = y / (size - 1);
      const edge = Math.min(u, 1 - u, v, 1 - v);
      const i = (y * size + x) * 4;

      // Soft field mottling + subtle border — keeps pile readable without flat graphics
      const mottling =
        0.5 +
        0.5 *
          Math.sin(u * 37.2 + v * 19.1) *
          Math.sin(u * 11.7 - v * 29.3);
      // Soft white / ivory pile with gentle mottling and a slightly cooler border
      let r = 0.92 + mottling * 0.05;
      let g = 0.92 + mottling * 0.05;
      let b = 0.94 + mottling * 0.04;

      if (edge < 0.06) {
        const t = edge / 0.06;
        r = 0.82 + t * 0.1;
        g = 0.82 + t * 0.1;
        b = 0.86 + t * 0.08;
      }

      data[i] = Math.round(r * 255);
      data[i + 1] = Math.round(g * 255);
      data[i + 2] = Math.round(b * 255);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const furVertexShader = /* glsl */ `
uniform float uFurLength;
uniform float uLayer;
uniform float uTime;
uniform vec3 uGravity;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vViewDirTangent;
varying float vLayer;

void main() {
  vUv = uv;
  vLayer = uLayer;

  vec3 objectNormal = normalize(normal);
  // Soft lean from gravity + tiny breeze so shells don't look stacked/flat
  vec3 gravityObj = normalize((vec4(uGravity, 0.0)).xyz);
  float wind = sin(uTime * 0.7 + position.x * 2.5 + position.z * 1.8) * 0.015;
  vec3 displaceDir = normalize(objectNormal + gravityObj * (0.35 * uLayer) + vec3(wind, 0.0, wind));

  vec3 displaced = position + displaceDir * (uFurLength * uLayer);
  vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
  vec3 worldTangent = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
  vec3 worldBitangent = normalize(cross(vWorldNormal, worldTangent));
  vec3 viewDir = normalize(cameraPosition - worldPos.xyz);
  vViewDirTangent = vec3(
    dot(viewDir, worldTangent),
    dot(viewDir, worldBitangent),
    dot(viewDir, vWorldNormal)
  );

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const furFragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D uFurMask;
uniform sampler2D uPattern;
uniform float uLayer;
uniform float uDensity;
uniform float uParallaxScale;
uniform vec3 uRootColor;
uniform vec3 uTipColor;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbient;
uniform float uOcclusion;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vViewDirTangent;
varying float vLayer;

float pileHeight(vec2 uv) {
  return texture2D(uFurMask, uv * uDensity).r;
}

vec2 parallaxOcclusionUv(vec2 baseUv, vec3 viewDirTangent) {
  vec3 viewDir = normalize(viewDirTangent);
  float facing = clamp(abs(viewDir.z), 0.0, 1.0);
  float layers = mix(28.0, 12.0, facing);
  float layerDepth = 1.0 / layers;
  float currentDepth = 0.0;

  // Physical pile height expressed in rug UV units. Fade toward shell tips,
  // where geometry displacement already supplies most of the silhouette.
  float shellScale = uParallaxScale * mix(1.0, 0.25, vLayer);
  vec2 ray = viewDir.xy / max(abs(viewDir.z), 0.16);
  vec2 deltaUv = ray * shellScale / layers;
  vec2 currentUv = baseUv;
  float currentHeight = pileHeight(currentUv);

  for (int i = 0; i < 32; i++) {
    if (currentDepth >= currentHeight) break;
    currentUv -= deltaUv;
    currentHeight = pileHeight(currentUv);
    currentDepth += layerDepth;
  }

  // Interpolate between the final two samples to avoid visible layer bands.
  vec2 previousUv = currentUv + deltaUv;
  float afterDepth = currentHeight - currentDepth;
  float previousHeight = pileHeight(previousUv);
  float beforeDepth = previousHeight - currentDepth + layerDepth;
  float denominator = afterDepth - beforeDepth;
  if (abs(denominator) < 0.0001) denominator = -0.0001;
  float weight = clamp(
    afterDepth / denominator,
    0.0,
    1.0
  );
  return mix(currentUv, previousUv, weight);
}

void main() {
  vec2 pomUv = parallaxOcclusionUv(vUv, vViewDirTangent);

  // High-frequency strand mask (tiled)
  vec2 furUv = pomUv * uDensity;
  float mask = texture2D(uFurMask, furUv).r;

  // Dense roots and progressively sparse, defined tips.
  float threshold = mix(0.25, 0.83, vLayer);
  if (mask < threshold) discard;

  // Preserve a small soft edge without alpha-blending shells into haze.
  float strand = smoothstep(threshold, threshold + 0.10, mask);

  vec3 pattern = texture2D(uPattern, pomUv).rgb;
  vec3 baseCol = mix(uRootColor, uTipColor, pow(vLayer, 0.85));
  baseCol *= pattern;

  // Root ambient occlusion across shells
  float ao = mix(uOcclusion, 1.0, pow(vLayer, 1.35));
  baseCol *= ao;

  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  // Wrap diffuse for soft fabric lighting
  float wrap = 0.45;
  float ndl = (dot(N, L) + wrap) / (1.0 + wrap);
  ndl = clamp(ndl, 0.0, 1.0);

  // Fiber sheen — Kajiya-ish fake specular along view
  float sheen = pow(max(0.0, 1.0 - abs(dot(N, V))), 4.0) * 0.16;
  float tipGlow = pow(vLayer, 2.0) * 0.06;

  vec3 lit = baseCol * (uAmbient + uLightColor * ndl);
  lit += uLightColor * (sheen + tipGlow) * 0.22;
  lit *= mix(0.78, 1.0, strand);

  gl_FragColor = vec4(lit, 1.0);
}
`;

function createFurShellMaterial(
  layer: number,
  shellCount: number,
  furMask: THREE.Texture,
  pattern: THREE.Texture,
): THREE.ShaderMaterial {
  const t = layer / Math.max(1, shellCount - 1);
  return new THREE.ShaderMaterial({
    vertexShader: furVertexShader,
    fragmentShader: furFragmentShader,
    uniforms: {
      uFurLength: { value: FUR_LENGTH },
      uLayer: { value: t },
      uTime: { value: 0 },
      uGravity: { value: new THREE.Vector3(0, -1, 0.15) },
      uFurMask: { value: furMask },
      uPattern: { value: pattern },
      uDensity: { value: FUR_DENSITY },
      // 0.7" pile / 12' rug ≈ 0.0049 in normalized texture space.
      uParallaxScale: { value: 0.0049 },
      uRootColor: { value: new THREE.Color(0x858482) },
      uTipColor: { value: new THREE.Color(0xe8e6e1) },
      uLightDir: { value: new THREE.Vector3(0.35, 0.9, 0.25).normalize() },
      uLightColor: { value: new THREE.Color(0xfff7ee) },
      uAmbient: { value: new THREE.Color(0x585860) },
      uOcclusion: { value: 0.38 },
    },
    transparent: false,
    side: THREE.DoubleSide,
    depthWrite: true,
    depthTest: true,
  });
}

/**
 * Shell-based custom fur rug — layered extruded shells with procedural strand masks.
 */
export function createAreaRugNearStairs(zMin: number): THREE.Group {
  const rug = new THREE.Group();
  const furMask = createFurMaskTexture(512);
  const pattern = createFurPatternTexture(1024);

  // Opaque underlay so floor doesn't show through discarded strands
  const baseMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xf2f2f6),
    map: pattern,
    roughness: 0.95,
    metalness: 0.0,
    sheen: 0.25,
    sheenColor: new THREE.Color(0xffffff),
    sheenRoughness: 0.55,
  });
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(RUG_SIZE, RUG_SIZE, 1, 1),
    baseMat,
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.004;
  base.receiveShadow = true;
  rug.add(base);

  const shellGeo = new THREE.PlaneGeometry(RUG_SIZE, RUG_SIZE, 96, 96);
  shellGeo.rotateX(-Math.PI / 2);

  const materials: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < SHELL_COUNT; i++) {
    const mat = createFurShellMaterial(i, SHELL_COUNT, furMask, pattern);
    materials.push(mat);
    const shell = new THREE.Mesh(shellGeo, mat);
    shell.position.y = 0.005;
    shell.castShadow = i > SHELL_COUNT * 0.5;
    shell.receiveShadow = false;
    shell.renderOrder = 10 + i;
    rug.add(shell);
  }

  // Short fur fringe on ±Z ends using a few vertical shell strips
  const fringeDepth = 3.2 * IN;
  const fringeGeo = new THREE.PlaneGeometry(RUG_SIZE * 0.98, fringeDepth, 64, 8);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const t = (i + 1) / 10;
      const mat = createFurShellMaterial(
        Math.floor(t * (SHELL_COUNT - 1)),
        SHELL_COUNT,
        furMask,
        pattern,
      );
      mat.uniforms.uFurLength.value = FUR_LENGTH * 1.4;
      mat.uniforms.uDensity.value = FUR_DENSITY * 1.15;
      // Fringe fins already provide a physical silhouette; POM belongs on pile.
      mat.uniforms.uParallaxScale.value = 0;
      materials.push(mat);
      const fin = new THREE.Mesh(fringeGeo, mat);
      fin.position.set(
        0,
        FUR_LENGTH * t * 0.5,
        side * (RUG_SIZE / 2 + fringeDepth * 0.35),
      );
      fin.rotation.x = side * -0.55;
      fin.renderOrder = 40 + i;
      rug.add(fin);
    }
  }

  rug.userData.furMaterials = materials;
  rug.userData.updateFur = (time: number) => {
    for (const mat of materials) {
      mat.uniforms.uTime.value = time;
    }
  };

  rug.position.set(0, 0, zMin + RUG_SIZE / 2);
  return rug;
}

export function updateAreaRugFur(rug: THREE.Group, time: number) {
  const update = rug.userData.updateFur as ((t: number) => void) | undefined;
  update?.(time);
}
