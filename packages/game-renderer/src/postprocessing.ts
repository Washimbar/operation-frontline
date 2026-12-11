import {
  Color4,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  NullEngine,
  type Scene,
} from "@babylonjs/core";

import type { GraphicsQualityPreset } from "./index.js";

export interface RealismPipelineHandle {
  applyQuality(quality: GraphicsQualityPreset): void;
  dispose(): void;
}

const NOOP_HANDLE: RealismPipelineHandle = {
  applyQuality: () => undefined,
  dispose: () => undefined,
};

/**
 * Configures Babylon.js DefaultRenderingPipeline (FXAA, MSAA, Bloom, Sharpen,
 * ACES Filmic tone mapping, and subtle tactical vignette) with NullEngine safety
 * for headless unit tests.
 */
export function createRealismPostProcessing(
  scene: Scene,
  initialQuality: GraphicsQualityPreset,
): RealismPipelineHandle {
  const engine = scene.getEngine();
  if (engine instanceof NullEngine || typeof document === "undefined") {
    return NOOP_HANDLE;
  }

  let pipeline: DefaultRenderingPipeline | null = null;
  try {
    pipeline = new DefaultRenderingPipeline(
      "frontline-realism-pipeline",
      true,
      scene,
      scene.cameras,
    );
  } catch {
    return NOOP_HANDLE;
  }

  const applyQuality = (quality: GraphicsQualityPreset): void => {
    if (!pipeline) return;
    const isLow = quality === "low";
    const isHighOrUltra = quality === "high" || quality === "ultra";

    pipeline.fxaaEnabled = !isLow;
    pipeline.samples = quality === "ultra" ? 4 : quality === "high" ? 2 : 1;

    // Subtle sunlit & muzzle-flash bloom
    pipeline.bloomEnabled = !isLow;
    pipeline.bloomThreshold = 0.82;
    pipeline.bloomWeight = isHighOrUltra ? 0.24 : 0.14;
    pipeline.bloomKernel = isHighOrUltra ? 48 : 32;
    pipeline.bloomScale = 0.5;

    // Crisp tactical detail sharpening
    pipeline.sharpenEnabled = isHighOrUltra;
    pipeline.sharpen.edgeAmount = quality === "ultra" ? 0.28 : 0.18;
    pipeline.sharpen.colorAmount = 1.0;

    // Cinematic ACES Filmic color grading + subtle lens vignette
    pipeline.imageProcessingEnabled = true;
    pipeline.imageProcessing.toneMappingEnabled = true;
    pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    pipeline.imageProcessing.exposure = 1.08;
    pipeline.imageProcessing.contrast = 1.18;
    pipeline.imageProcessing.vignetteEnabled = !isLow;
    pipeline.imageProcessing.vignetteWeight = 1.35;
    pipeline.imageProcessing.vignetteStretch = 0.5;
    pipeline.imageProcessing.vignetteColor = new Color4(0.03, 0.04, 0.05, 0);

    // Subtle chromatic aberration on ultra for cinematic lens feel
    pipeline.chromaticAberrationEnabled = quality === "ultra";
    pipeline.chromaticAberration.aberrationAmount = 4;
    pipeline.chromaticAberration.radialIntensity = 0.6;
  };

  applyQuality(initialQuality);

  return {
    applyQuality,
    dispose: () => {
      pipeline?.dispose();
      pipeline = null;
    },
  };
}
