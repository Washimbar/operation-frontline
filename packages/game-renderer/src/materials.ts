import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMetallicRoughnessMaterial,
  type Scene,
  StandardMaterial,
  Texture,
} from "@babylonjs/core";

function createCanvasTexture(
  name: string,
  size: number,
  scene: Scene,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  uScale = 1,
  vScale = 1,
): DynamicTexture | null {
  if (typeof document === "undefined") return null;
  const tex = new DynamicTexture(name, size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  draw(ctx, size);
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  return tex;
}

function addGrain(ctx: CanvasRenderingContext2D, size: number, amount: number, step = 4): void {
  let seed = 1337;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const v = Math.floor((next() - 0.5) * amount);
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
      ctx.fillRect(x, y, step, step);
    }
  }
}

export function createAtmosphericSkyDome(scene: Scene): Mesh {
  const sky = MeshBuilder.CreateSphere(
    "atmospheric-sky-dome",
    { diameter: 700, segments: 24, sideOrientation: Mesh.BACKSIDE },
    scene,
  );
  sky.infiniteDistance = true;

  const mat = new StandardMaterial("sky-dome-mat", scene);
  mat.disableLighting = true;
  mat.backFaceCulling = false;

  const tex = createCanvasTexture("sky-dome-tex", 512, scene, (ctx, s) => {
    // Sky gradient: deep tactical zenith -> hazy sunlit horizon -> misty sea base
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0.0, "#1c3554");
    grad.addColorStop(0.28, "#3c6690");
    grad.addColorStop(0.46, "#8faec7");
    grad.addColorStop(0.51, "#e2d4be");
    grad.addColorStop(0.56, "#9ab0c0");
    grad.addColorStop(1.0, "#1d3345");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Warm sun disc & atmospheric halo
    const sunX = s * 0.72;
    const sunY = s * 0.38;
    const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 95);
    sunGrad.addColorStop(0, "rgba(255, 250, 232, 0.95)");
    sunGrad.addColorStop(0.2, "rgba(255, 236, 195, 0.45)");
    sunGrad.addColorStop(1, "rgba(255, 220, 170, 0)");
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, s, s);

    // Soft realistic cloud wisps
    ctx.fillStyle = "rgba(245, 248, 252, 0.16)";
    for (let i = 0; i < 36; i += 1) {
      const cx = (i * 97) % s;
      const cy = s * (0.24 + ((i * 29) % 20) / 100);
      const rw = 28 + (i % 5) * 18;
      const rh = 6 + (i % 3) * 4;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  if (tex) {
    mat.emissiveTexture = tex;
  } else {
    mat.emissiveColor = new Color3(0.45, 0.6, 0.78);
  }
  sky.material = mat;
  return sky;
}

export function createTerrainDetailTexture(scene: Scene): DynamicTexture | null {
  return createCanvasTexture(
    "terrain-detail-tex",
    256,
    scene,
    (ctx, s) => {
      ctx.fillStyle = "#c8c8c4";
      ctx.fillRect(0, 0, s, s);
      addGrain(ctx, s, 58, 2);
      // Organic grass & dirt micro-patches
      for (let i = 0; i < 120; i += 1) {
        const x = (i * 53) % s;
        const y = (i * 89) % s;
        const r = 3 + (i % 7);
        ctx.fillStyle = i % 2 === 0 ? "rgba(45,62,38,0.14)" : "rgba(110,98,76,0.14)";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    28,
    28,
  );
}

export function createOceanWaterMaterial(scene: Scene): {
  material: StandardMaterial;
  bumpTexture: DynamicTexture | null;
} {
  const mat = new StandardMaterial("ocean-realistic-mat", scene);
  mat.diffuseColor = new Color3(0.06, 0.22, 0.34);
  mat.specularColor = new Color3(0.75, 0.78, 0.72);
  mat.specularPower = 96;
  mat.alpha = 0.88;

  const bumpTexture = createCanvasTexture(
    "ocean-ripple-bump",
    256,
    scene,
    (ctx, s) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 6) {
        ctx.strokeStyle = y % 12 === 0 ? "rgba(220,220,220,0.35)" : "rgba(40,40,40,0.35)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= s; x += 16) {
          const dy = Math.sin((x / s) * Math.PI * 4 + y * 0.2) * 3;
          if (x === 0) ctx.moveTo(x, y + dy);
          else ctx.lineTo(x, y + dy);
        }
        ctx.stroke();
      }
    },
    22,
    22,
  );

  if (bumpTexture) {
    mat.bumpTexture = bumpTexture;
    mat.bumpTexture.level = 0.55;
  }

  return { material: mat, bumpTexture };
}

export function createWeatheredMaterials(
  scene: Scene,
): Map<"concrete" | "crate" | "steel" | "sandbag" | "wall", PBRMetallicRoughnessMaterial> {
  const map = new Map<
    "concrete" | "crate" | "steel" | "sandbag" | "wall",
    PBRMetallicRoughnessMaterial
  >();

  // 1. Weathered poured concrete
  const concrete = new PBRMetallicRoughnessMaterial("mat-concrete", scene);
  concrete.baseColor = new Color3(0.72, 0.73, 0.71);
  concrete.roughness = 0.92;
  concrete.metallic = 0.04;
  const concreteTex = createCanvasTexture(
    "tex-concrete",
    256,
    scene,
    (ctx, s) => {
      ctx.fillStyle = "#8a8b87";
      ctx.fillRect(0, 0, s, s);
      addGrain(ctx, s, 44, 2);
      ctx.strokeStyle = "rgba(40,42,40,0.45)";
      ctx.lineWidth = 2;
      for (let y = 0; y < s; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
      }
      for (let x = 0; x < s; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, s);
        ctx.stroke();
      }
      // Weathering streaks near base
      const grime = ctx.createLinearGradient(0, s * 0.65, 0, s);
      grime.addColorStop(0, "rgba(35,38,32,0)");
      grime.addColorStop(1, "rgba(35,38,32,0.36)");
      ctx.fillStyle = grime;
      ctx.fillRect(0, 0, s, s);
    },
    2,
    2,
  );
  if (concreteTex) concrete.baseTexture = concreteTex;
  map.set("concrete", concrete);

  // 2. Corrugated military steel container
  const steel = new PBRMetallicRoughnessMaterial("mat-steel", scene);
  steel.baseColor = new Color3(0.55, 0.62, 0.66);
  steel.roughness = 0.56;
  steel.metallic = 0.62;
  const steelTex = createCanvasTexture(
    "tex-steel",
    256,
    scene,
    (ctx, s) => {
      ctx.fillStyle = "#3c4b57";
      ctx.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 16) {
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.fillRect(x, 0, 5, s);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillRect(x + 8, 0, 6, s);
      }
      // Subtle rust edge wear
      ctx.fillStyle = "rgba(128, 68, 36, 0.2)";
      ctx.fillRect(0, s - 28, s, 28);
      addGrain(ctx, s, 26, 3);
    },
    2,
    1,
  );
  if (steelTex) steel.baseTexture = steelTex;
  map.set("steel", steel);

  // 3. Military wood supply crate
  const crate = new PBRMetallicRoughnessMaterial("mat-crate", scene);
  crate.baseColor = new Color3(0.84, 0.72, 0.56);
  crate.roughness = 0.86;
  crate.metallic = 0.06;
  const crateTex = createCanvasTexture("tex-crate", 256, scene, (ctx, s) => {
    ctx.fillStyle = "#8a6b48";
    ctx.fillRect(0, 0, s, s);
    addGrain(ctx, s, 38, 2);
    ctx.strokeStyle = "rgba(45,30,16,0.65)";
    ctx.lineWidth = 4;
    for (let y = 32; y < s; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y);
      ctx.stroke();
    }
    ctx.lineWidth = 14;
    ctx.strokeStyle = "#5c452c";
    ctx.strokeRect(7, 7, s - 14, s - 14);
    ctx.beginPath();
    ctx.moveTo(14, 14);
    ctx.lineTo(s - 14, s - 14);
    ctx.stroke();
  });
  if (crateTex) crate.baseTexture = crateTex;
  map.set("crate", crate);

  // 4. Stacked burlap sandbags
  const sandbag = new PBRMetallicRoughnessMaterial("mat-sandbag", scene);
  sandbag.baseColor = new Color3(0.82, 0.76, 0.62);
  sandbag.roughness = 0.96;
  sandbag.metallic = 0.02;
  const sandbagTex = createCanvasTexture(
    "tex-sandbag",
    256,
    scene,
    (ctx, s) => {
      ctx.fillStyle = "#998c6f";
      ctx.fillRect(0, 0, s, s);
      addGrain(ctx, s, 48, 2);
      ctx.strokeStyle = "rgba(52,44,32,0.55)";
      ctx.lineWidth = 4;
      for (let row = 0; row < 6; row += 1) {
        const y = (row * s) / 6;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
        const offset = (row % 2) * 42;
        for (let x = offset; x < s; x += 84) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + s / 6);
          ctx.stroke();
        }
      }
    },
    2,
    1,
  );
  if (sandbagTex) sandbag.baseTexture = sandbagTex;
  map.set("sandbag", sandbag);

  // 5. Perimeter concrete wall
  const wall = new PBRMetallicRoughnessMaterial("mat-wall", scene);
  wall.baseColor = new Color3(0.55, 0.57, 0.56);
  wall.roughness = 0.9;
  wall.metallic = 0.08;
  if (concreteTex) wall.baseTexture = concreteTex;
  map.set("wall", wall);

  return map;
}
