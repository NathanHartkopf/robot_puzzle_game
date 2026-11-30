import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export type HdrPipeline = {
  composer: EffectComposer;
  setSize: (width: number, height: number) => void;
  render: () => void;
};

/**
 * Load a Radiance .hdr environment as half-float data, convolve it with PMREM
 * for image-based lighting, and assign it to the scene.
 */
export async function loadHdrEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  url = "/hdri/art_studio_2k.hdr",
  intensity = 0.55,
): Promise<THREE.Texture> {
  const loader = new RGBELoader();
  // Keep HDR values in half-float (not clamped LDR bytes)
  loader.setDataType(THREE.HalfFloatType);

  const hdr = await loader.loadAsync(url);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  hdr.colorSpace = THREE.LinearSRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(hdr).texture;

  scene.environment = envMap;
  scene.environmentIntensity = intensity;

  hdr.dispose();
  pmrem.dispose();
  return envMap;
}

/**
 * HDR post chain: half-float render target → bloom on bright lobes → ACES output.
 * Tone mapping is applied in OutputPass (renderer.toneMapping should stay NoToneMapping).
 */
export function createHdrComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
): HdrPipeline {
  const renderTarget = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    colorSpace: THREE.LinearSRGBColorSpace,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setSize(width, height);
  composer.setPixelRatio(1);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Subtle bloom so HDR specular/emissive energy reads on display
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.18, // strength
    0.55, // radius
    0.82, // threshold — only the brightest HDR peaks
  );
  composer.addPass(bloom);

  const output = new OutputPass();
  composer.addPass(output);

  return {
    composer,
    setSize(w: number, h: number) {
      composer.setSize(w, h);
      bloom.setSize(w, h);
    },
    render() {
      composer.render();
    },
  };
}
