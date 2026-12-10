import {
  Color3,
  DynamicTexture,
  type Mesh,
  MeshBuilder,
  PBRMetallicRoughnessMaterial,
  type Scene,
  type ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
} from "@babylonjs/core";
import type { WeaponCategory } from "@frontline/shared-types";

export interface DetailedHumanoidRig {
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly upperBodyPivot: TransformNode;
  readonly headPivot: TransformNode;
  readonly hipL: TransformNode;
  readonly hipR: TransformNode;
  readonly kneeL: TransformNode;
  readonly kneeR: TransformNode;
  readonly weaponHolder: TransformNode;
  readonly weaponMeshes: Map<WeaponCategory, TransformNode>;
  readonly muzzleFlash: Mesh;
}

function createCamoTexture(
  name: string,
  scene: Scene,
  palette: readonly [string, string, string, string],
): DynamicTexture | null {
  if (typeof document === "undefined") return null;
  const tex = new DynamicTexture(name, 256, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, 256, 256);

  let seed = 4099;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 85; i += 1) {
    ctx.fillStyle = palette[1 + (i % 3)] ?? palette[1];
    const x = next() * 256;
    const y = next() * 256;
    const rx = 12 + next() * 26;
    const ry = 8 + next() * 18;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, next() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle fabric weave lines
  ctx.strokeStyle = "rgba(0,0,0,0.08)";
  ctx.lineWidth = 1;
  for (let y = 0; y < 256; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 2;
  tex.vScale = 2;
  return tex;
}

export function buildDetailedWeaponMesh(
  scene: Scene,
  prefix: string,
  category: WeaponCategory,
  parent: TransformNode,
  gunMetal: PBRMetallicRoughnessMaterial,
  gunPolymer: PBRMetallicRoughnessMaterial,
): TransformNode {
  const node = new TransformNode(`${prefix}-${category}`, scene);
  node.parent = parent;

  const isPistol = category === "pistol";
  const isSniper = category === "sniper_rifle";
  const bodyLen = isPistol ? 0.22 : isSniper ? 0.56 : 0.44;
  const barrelLen = isPistol ? 0.1 : isSniper ? 0.56 : 0.3;

  // Receiver
  const receiver = MeshBuilder.CreateBox(
    `${prefix}-${category}-rec`,
    { width: isPistol ? 0.045 : 0.068, height: isPistol ? 0.065 : 0.095, depth: bodyLen },
    scene,
  );
  receiver.material = gunMetal;
  receiver.parent = node;

  // Handguard / Forend
  if (!isPistol) {
    const handguard = MeshBuilder.CreateBox(
      `${prefix}-${category}-hg`,
      { width: 0.062, height: 0.072, depth: bodyLen * 0.55 },
      scene,
    );
    handguard.position.set(0, 0.005, bodyLen * 0.48);
    handguard.material = gunPolymer;
    handguard.parent = node;

    // Buttstock
    const stock = MeshBuilder.CreateBox(
      `${prefix}-${category}-stock`,
      { width: 0.052, height: 0.11, depth: 0.24 },
      scene,
    );
    stock.position.set(0, -0.02, -bodyLen * 0.5 - 0.1);
    stock.material = gunPolymer;
    stock.parent = node;
  }

  // Pistol grip
  const grip = MeshBuilder.CreateBox(
    `${prefix}-${category}-grip`,
    { width: 0.042, height: 0.12, depth: 0.055 },
    scene,
  );
  grip.position.set(0, -0.085, isPistol ? -0.05 : -0.1);
  grip.rotation.x = 0.26;
  grip.material = gunPolymer;
  grip.parent = node;

  // Magazine
  if (!isPistol) {
    const mag = MeshBuilder.CreateBox(
      `${prefix}-${category}-mag`,
      { width: 0.036, height: isSniper ? 0.12 : 0.19, depth: 0.065 },
      scene,
    );
    mag.position.set(0, -0.11, 0.05);
    mag.rotation.x = -0.16;
    mag.material = gunMetal;
    mag.parent = node;
  }

  // Barrel + muzzle brake
  const barrel = MeshBuilder.CreateCylinder(
    `${prefix}-${category}-bar`,
    { diameter: isPistol ? 0.02 : 0.026, height: barrelLen, tessellation: 10 },
    scene,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.018, bodyLen * 0.5 + barrelLen * 0.5);
  barrel.material = gunMetal;
  barrel.parent = node;

  const muzzle = MeshBuilder.CreateCylinder(
    `${prefix}-${category}-muz`,
    { diameter: 0.036, height: 0.055, tessellation: 10 },
    scene,
  );
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.018, bodyLen * 0.5 + barrelLen + 0.02);
  muzzle.material = gunPolymer;
  muzzle.parent = node;

  // Top optic (Holo on AR, Long Scope on Sniper)
  if (isSniper) {
    const scope = MeshBuilder.CreateCylinder(
      `${prefix}-${category}-scope`,
      { diameterTop: 0.056, diameterBottom: 0.044, height: 0.34, tessellation: 12 },
      scene,
    );
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.095, 0.04);
    scope.material = gunMetal;
    scope.parent = node;
  } else if (!isPistol) {
    const optic = MeshBuilder.CreateBox(
      `${prefix}-${category}-holo`,
      { width: 0.046, height: 0.05, depth: 0.09 },
      scene,
    );
    optic.position.set(0, 0.072, 0.02);
    optic.material = gunPolymer;
    optic.parent = node;
  }

  return node;
}

export function createDetailedOperatorRig(
  scene: Scene,
  name: string,
  accentColor: Color3,
  isEnemy: boolean,
  shadowGenerator: ShadowGenerator | null,
): DetailedHumanoidRig {
  const root = new TransformNode(name, scene);
  const bodyPivot = new TransformNode(`${name}-pivot`, scene);
  bodyPivot.parent = root;

  const upperBodyPivot = new TransformNode(`${name}-upper`, scene);
  upperBodyPivot.parent = bodyPivot;
  upperBodyPivot.position.set(0, 0.92, 0);

  // Materials
  const uniformMat = new PBRMetallicRoughnessMaterial(`${name}-body-mat`, scene);
  uniformMat.baseColor = new Color3(0.88, 0.88, 0.86);
  uniformMat.roughness = 0.86;
  uniformMat.metallic = 0.04;
  const camoTex = createCamoTexture(
    `${name}-camo`,
    scene,
    isEnemy
      ? ["#38302f", "#4f3a36", "#252020", "#634640"]
      : ["#49523d", "#333c2b", "#665c44", "#2a2e25"],
  );
  if (camoTex) uniformMat.baseTexture = camoTex;

  const pantsMat = new PBRMetallicRoughnessMaterial(`${name}-pants-mat`, scene);
  pantsMat.baseColor = isEnemy ? new Color3(0.24, 0.21, 0.21) : new Color3(0.28, 0.3, 0.24);
  pantsMat.roughness = 0.88;
  pantsMat.metallic = 0.03;

  const vestMat = new PBRMetallicRoughnessMaterial(`${name}-accent-mat`, scene);
  vestMat.baseColor = accentColor;
  vestMat.roughness = 0.72;
  vestMat.metallic = 0.08;

  const skinMat = new PBRMetallicRoughnessMaterial(`${name}-skin-mat`, scene);
  skinMat.baseColor = new Color3(0.77, 0.59, 0.46);
  skinMat.roughness = 0.68;
  skinMat.metallic = 0.02;

  const darkGearMat = new PBRMetallicRoughnessMaterial(`${name}-gear-mat`, scene);
  darkGearMat.baseColor = new Color3(0.11, 0.12, 0.13);
  darkGearMat.roughness = 0.62;
  darkGearMat.metallic = 0.25;

  const visorMat = new PBRMetallicRoughnessMaterial(`${name}-visor-mat`, scene);
  visorMat.baseColor = new Color3(0.05, 0.07, 0.09);
  visorMat.roughness = 0.12;
  visorMat.metallic = 0.9;

  const gunMetal = new PBRMetallicRoughnessMaterial(`${name}-gun-metal`, scene);
  gunMetal.baseColor = new Color3(0.15, 0.16, 0.18);
  gunMetal.metallic = 0.82;
  gunMetal.roughness = 0.34;

  const gunPolymer = new PBRMetallicRoughnessMaterial(`${name}-gun-poly`, scene);
  gunPolymer.baseColor = new Color3(0.2, 0.21, 0.19);
  gunPolymer.metallic = 0.15;
  gunPolymer.roughness = 0.72;

  const meshes: Mesh[] = [];

  // Pelvis & Tactical Utility Belt
  const pelvis = MeshBuilder.CreateCylinder(
    `${name}-pelvis`,
    { diameterTop: 0.34, diameterBottom: 0.33, height: 0.18, tessellation: 14 },
    scene,
  );
  pelvis.position.y = 0.88;
  pelvis.scaling.set(1.12, 1, 0.76);
  pelvis.parent = bodyPivot;
  pelvis.material = pantsMat;
  meshes.push(pelvis);

  const belt = MeshBuilder.CreateCylinder(
    `${name}-belt`,
    { diameter: 0.37, height: 0.065, tessellation: 14 },
    scene,
  );
  belt.position.y = 0.93;
  belt.scaling.set(1.12, 1, 0.8);
  belt.parent = bodyPivot;
  belt.material = darkGearMat;
  meshes.push(belt);

  // Sculpted upper torso + plate carrier + 3D mag pouches + radio + backpack
  const chest = MeshBuilder.CreateCylinder(
    `${name}-chest`,
    { diameterTop: 0.43, diameterBottom: 0.33, height: 0.52, tessellation: 14 },
    scene,
  );
  chest.position.y = 0.27;
  chest.scaling.set(1.14, 1, 0.66);
  chest.parent = upperBodyPivot;
  chest.material = uniformMat;
  meshes.push(chest);

  const plateFront = MeshBuilder.CreateBox(
    `${name}-plate-f`,
    { width: 0.36, height: 0.38, depth: 0.08 },
    scene,
  );
  plateFront.position.set(0, 0.29, 0.14);
  plateFront.parent = upperBodyPivot;
  plateFront.material = vestMat;
  meshes.push(plateFront);

  const plateBack = MeshBuilder.CreateBox(
    `${name}-plate-b`,
    { width: 0.36, height: 0.38, depth: 0.07 },
    scene,
  );
  plateBack.position.set(0, 0.29, -0.14);
  plateBack.parent = upperBodyPivot;
  plateBack.material = vestMat;
  meshes.push(plateBack);

  // 3 front rifle magazine pouches
  for (let p = -1; p <= 1; p += 1) {
    const pouch = MeshBuilder.CreateBox(
      `${name}-pouch-${p}`,
      { width: 0.09, height: 0.15, depth: 0.055 },
      scene,
    );
    pouch.position.set(p * 0.105, 0.18, 0.19);
    pouch.parent = upperBodyPivot;
    pouch.material = darkGearMat;
    meshes.push(pouch);
  }

  // Shoulder radio antenna
  const antenna = MeshBuilder.CreateCylinder(
    `${name}-antenna`,
    { diameter: 0.012, height: 0.38, tessellation: 6 },
    scene,
  );
  antenna.position.set(-0.18, 0.56, -0.15);
  antenna.rotation.x = -0.12;
  antenna.parent = upperBodyPivot;
  antenna.material = darkGearMat;
  meshes.push(antenna);

  // Tactical MOLLE assault backpack
  const backpack = MeshBuilder.CreateBox(
    `${name}-pack`,
    { width: 0.31, height: 0.4, depth: 0.16 },
    scene,
  );
  backpack.position.set(0, 0.28, -0.23);
  backpack.parent = upperBodyPivot;
  backpack.material = darkGearMat;
  meshes.push(backpack);

  const packPouch = MeshBuilder.CreateBox(
    `${name}-pack-sub`,
    { width: 0.24, height: 0.18, depth: 0.07 },
    scene,
  );
  packPouch.position.set(0, 0.2, -0.32);
  packPouch.parent = upperBodyPivot;
  packPouch.material = vestMat;
  meshes.push(packPouch);

  // Head + Neck + Balaclava + FAST Ballistic Helmet + NVG Mount + Headset + Goggles
  const headPivot = new TransformNode(`${name}-head-pivot`, scene);
  headPivot.parent = upperBodyPivot;
  headPivot.position.set(0, 0.54, 0);

  const neck = MeshBuilder.CreateCylinder(
    `${name}-neck`,
    { diameter: 0.115, height: 0.1, tessellation: 12 },
    scene,
  );
  neck.position.y = 0.04;
  neck.parent = headPivot;
  neck.material = darkGearMat;
  meshes.push(neck);

  const head = MeshBuilder.CreateSphere(
    `${name}-head`,
    { diameterX: 0.21, diameterY: 0.25, diameterZ: 0.23, segments: 14 },
    scene,
  );
  head.position.y = 0.17;
  head.parent = headPivot;
  head.material = skinMat;
  meshes.push(head);

  // Tactical half-face mask / balaclava
  const mask = MeshBuilder.CreateSphere(
    `${name}-mask`,
    { diameterX: 0.218, diameterY: 0.15, diameterZ: 0.238, segments: 12 },
    scene,
  );
  mask.position.set(0, 0.125, 0.008);
  mask.parent = headPivot;
  mask.material = darkGearMat;
  meshes.push(mask);

  // FAST ballistic helmet shell
  const helmet = MeshBuilder.CreateSphere(
    `${name}-helmet`,
    { diameterX: 0.265, diameterY: 0.235, diameterZ: 0.285, slice: 0.62, segments: 14 },
    scene,
  );
  helmet.position.set(0, 0.205, -0.01);
  helmet.parent = headPivot;
  helmet.material = vestMat;
  meshes.push(helmet);

  // NVG front shroud mount
  const nvgMount = MeshBuilder.CreateBox(
    `${name}-nvg`,
    { width: 0.06, height: 0.065, depth: 0.04 },
    scene,
  );
  nvgMount.position.set(0, 0.265, 0.13);
  nvgMount.parent = headPivot;
  nvgMount.material = darkGearMat;
  meshes.push(nvgMount);

  // Tactical comms earcups (left & right)
  for (const side of [-1, 1]) {
    const earcup = MeshBuilder.CreateCylinder(
      `${name}-ear-${side}`,
      { diameter: 0.085, height: 0.04, tessellation: 10 },
      scene,
    );
    earcup.rotation.z = Math.PI / 2;
    earcup.position.set(side * 0.125, 0.17, -0.01);
    earcup.parent = headPivot;
    earcup.material = darkGearMat;
    meshes.push(earcup);
  }

  // Reflective ballistic goggles
  const goggles = MeshBuilder.CreateBox(
    `${name}-goggles`,
    { width: 0.2, height: 0.062, depth: 0.06 },
    scene,
  );
  goggles.position.set(0, 0.2, 0.105);
  goggles.parent = headPivot;
  goggles.material = visorMat;
  meshes.push(goggles);

  // Articulated legs with cargo pockets, knee pads, and multi-part combat boots
  const makeLeg = (
    side: "L" | "R",
    xOffset: number,
  ): { hip: TransformNode; knee: TransformNode } => {
    const hip = new TransformNode(`${name}-hip-${side}`, scene);
    hip.parent = bodyPivot;
    hip.position.set(xOffset, 0.84, 0);

    const thigh = MeshBuilder.CreateCapsule(
      `${name}-thigh-${side}`,
      { radius: 0.086, height: 0.44, tessellation: 12 },
      scene,
    );
    thigh.position.y = -0.2;
    thigh.parent = hip;
    thigh.material = pantsMat;
    meshes.push(thigh);

    // Side cargo pocket / drop-leg holster
    const pocket = MeshBuilder.CreateBox(
      `${name}-pocket-${side}`,
      { width: 0.04, height: 0.16, depth: 0.12 },
      scene,
    );
    pocket.position.set(side === "L" ? -0.085 : 0.085, -0.2, 0);
    pocket.parent = hip;
    pocket.material = side === "R" ? darkGearMat : vestMat;
    meshes.push(pocket);

    const knee = new TransformNode(`${name}-knee-${side}`, scene);
    knee.parent = hip;
    knee.position.set(0, -0.4, 0);

    const kneePad = MeshBuilder.CreateBox(
      `${name}-kneepad-${side}`,
      { width: 0.12, height: 0.13, depth: 0.06 },
      scene,
    );
    kneePad.position.set(0, 0, 0.065);
    kneePad.parent = knee;
    kneePad.material = darkGearMat;
    meshes.push(kneePad);

    const calf = MeshBuilder.CreateCapsule(
      `${name}-calf-${side}`,
      { radius: 0.07, height: 0.42, tessellation: 12 },
      scene,
    );
    calf.position.y = -0.19;
    calf.parent = knee;
    calf.material = pantsMat;
    meshes.push(calf);

    const bootAnkle = MeshBuilder.CreateCylinder(
      `${name}-boot-a-${side}`,
      { diameter: 0.13, height: 0.14, tessellation: 10 },
      scene,
    );
    bootAnkle.position.set(0, -0.34, 0.01);
    bootAnkle.parent = knee;
    bootAnkle.material = darkGearMat;
    meshes.push(bootAnkle);

    const bootSole = MeshBuilder.CreateBox(
      `${name}-boot-s-${side}`,
      { width: 0.135, height: 0.09, depth: 0.27 },
      scene,
    );
    bootSole.position.set(0, -0.4, 0.055);
    bootSole.parent = knee;
    bootSole.material = darkGearMat;
    meshes.push(bootSole);

    return { hip, knee };
  };

  const leftLeg = makeLeg("L", -0.13);
  const rightLeg = makeLeg("R", 0.13);

  // Sculpted tactical arms with elbow pads & gloved hands
  const makeArm = (side: "L" | "R", shoulderX: number, handX: number, handZ: number): void => {
    const shoulder = MeshBuilder.CreateSphere(
      `${name}-shoulder-${side}`,
      { diameter: 0.155, segments: 10 },
      scene,
    );
    shoulder.position.set(shoulderX, 0.46, 0);
    shoulder.parent = upperBodyPivot;
    shoulder.material = uniformMat;
    meshes.push(shoulder);

    const upperArm = MeshBuilder.CreateCapsule(
      `${name}-uarm-${side}`,
      { radius: 0.062, height: 0.3, tessellation: 10 },
      scene,
    );
    upperArm.position.set((shoulderX + handX) * 0.5, 0.36, handZ * 0.35);
    upperArm.rotation.set(0.65, side === "L" ? 0.35 : -0.15, side === "L" ? -0.25 : 0.2);
    upperArm.parent = upperBodyPivot;
    upperArm.material = uniformMat;
    meshes.push(upperArm);

    const elbowPad = MeshBuilder.CreateSphere(
      `${name}-elbow-${side}`,
      { diameter: 0.095, segments: 8 },
      scene,
    );
    elbowPad.position.set((shoulderX + handX) * 0.52, 0.27, handZ * 0.52);
    elbowPad.parent = upperBodyPivot;
    elbowPad.material = darkGearMat;
    meshes.push(elbowPad);

    const forearm = MeshBuilder.CreateCapsule(
      `${name}-farm-${side}`,
      { radius: 0.052, height: 0.28, tessellation: 10 },
      scene,
    );
    forearm.position.set(handX, 0.26, handZ * 0.78);
    forearm.rotation.set(1.32, side === "L" ? 0.55 : -0.05, 0);
    forearm.parent = upperBodyPivot;
    forearm.material = uniformMat;
    meshes.push(forearm);

    const glove = MeshBuilder.CreateSphere(
      `${name}-glove-${side}`,
      { diameter: 0.095, segments: 10 },
      scene,
    );
    glove.position.set(handX, 0.25, handZ);
    glove.parent = upperBodyPivot;
    glove.material = darkGearMat;
    meshes.push(glove);
  };

  makeArm("L", -0.27, 0.11, 0.56);
  makeArm("R", 0.27, 0.21, 0.36);

  // Third-person weapon holder attached to upper body
  const weaponHolder = new TransformNode(`${name}-weapon-holder`, scene);
  weaponHolder.parent = upperBodyPivot;
  weaponHolder.position.set(0.2, 0.26, 0.45);

  const weaponMeshes = new Map<WeaponCategory, TransformNode>();
  for (const cat of ["assault_rifle", "pistol", "sniper_rifle"] as const) {
    const gun = buildDetailedWeaponMesh(
      scene,
      `${name}-tps`,
      cat,
      weaponHolder,
      gunMetal,
      gunPolymer,
    );
    gun.setEnabled(cat === "assault_rifle");
    weaponMeshes.set(cat, gun);
  }

  const flashMat = new StandardMaterial(`${name}-tps-flash-mat`, scene);
  flashMat.emissiveColor = new Color3(1.0, 0.8, 0.25);
  flashMat.disableLighting = true;
  const muzzleFlash = MeshBuilder.CreateSphere(
    `${name}-tps-flash`,
    { diameter: 0.22, segments: 6 },
    scene,
  );
  muzzleFlash.material = flashMat;
  muzzleFlash.parent = weaponHolder;
  muzzleFlash.position.set(0, 0.02, 0.72);
  muzzleFlash.setEnabled(false);

  for (const part of meshes) {
    part.receiveShadows = true;
    shadowGenerator?.addShadowCaster(part);
  }

  return {
    root,
    bodyPivot,
    upperBodyPivot,
    headPivot,
    hipL: leftLeg.hip,
    hipR: rightLeg.hip,
    kneeL: leftLeg.knee,
    kneeR: rightLeg.knee,
    weaponHolder,
    weaponMeshes,
    muzzleFlash,
  };
}
