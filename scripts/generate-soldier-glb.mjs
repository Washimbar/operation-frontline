import fs from "node:fs";
import path from "node:path";

/**
 * Operation Frontline — Development Proxy Operator GLB Generator (CC0-1.0)
 *
 * Generates an articulated rigid-part development proxy with canonical humanoid
 * joint names, named equipment/weapon attachment sockets, synchronized limb
 * locomotion clips (Idle/Walk/Run), and glTF 2.0 pipeline metadata.
 *
 * Note: This is a development proxy (productionReady: false), not a skinned
 * Blender production human mesh.
 */

function createBoxGeometry(w, h, d) {
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;
  const positions = new Float32Array([
    // +Z
    -hx,
    -hy,
    hz,
    hx,
    -hy,
    hz,
    hx,
    hy,
    hz,
    -hx,
    hy,
    hz,
    // -Z
    hx,
    -hy,
    -hz,
    -hx,
    -hy,
    -hz,
    -hx,
    hy,
    -hz,
    hx,
    hy,
    -hz,
    // +X
    hx,
    -hy,
    hz,
    hx,
    -hy,
    -hz,
    hx,
    hy,
    -hz,
    hx,
    hy,
    hz,
    // -X
    -hx,
    -hy,
    -hz,
    -hx,
    -hy,
    hz,
    -hx,
    hy,
    hz,
    -hx,
    hy,
    -hz,
    // +Y
    -hx,
    hy,
    hz,
    hx,
    hy,
    hz,
    hx,
    hy,
    -hz,
    -hx,
    hy,
    -hz,
    // -Y
    -hx,
    -hy,
    -hz,
    hx,
    -hy,
    -hz,
    hx,
    -hy,
    hz,
    -hx,
    -hy,
    hz,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 1, 0, 0, 1, 0, 0, 1,
    0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
    -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15, 16, 17, 18, 16,
    18, 19, 20, 21, 22, 20, 22, 23,
  ]);
  return { positions, normals, indices, min: [-hx, -hy, -hz], max: [hx, hy, hz] };
}

function createTaperedCylinderGeometry(rTop, rBottom, height, segments = 12) {
  const positions = [];
  const normals = [];
  const indices = [];
  const halfH = height / 2;
  const slope = (rBottom - rTop) / height;

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const nx = cos;
    const nz = sin;
    const ny = slope;
    const len = Math.hypot(nx, ny, nz) || 1;

    // Top ring
    positions.push(cos * rTop, halfH, sin * rTop);
    normals.push(nx / len, ny / len, nz / len);
    // Bottom ring
    positions.push(cos * rBottom, -halfH, sin * rBottom);
    normals.push(nx / len, ny / len, nz / len);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, c, b, d);
  }

  // Top cap
  const topCenter = positions.length / 3;
  positions.push(0, halfH, 0);
  normals.push(0, 1, 0);
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(theta) * rTop, halfH, Math.sin(theta) * rTop);
    normals.push(0, 1, 0);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(topCenter, topCenter + 1 + i + 1, topCenter + 1 + i);
  }

  // Bottom cap
  const botCenter = positions.length / 3;
  positions.push(0, -halfH, 0);
  normals.push(0, -1, 0);
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(theta) * rBottom, -halfH, Math.sin(theta) * rBottom);
    normals.push(0, -1, 0);
  }
  for (let i = 0; i < segments; i++) {
    indices.push(botCenter, botCenter + 1 + i, botCenter + 1 + i + 1);
  }

  const maxR = Math.max(rTop, rBottom);
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
    min: [-maxR, -halfH, -maxR],
    max: [maxR, halfH, maxR],
  };
}

function createEllipsoidGeometry(rx, ry, rz, rings = 10, sectors = 14) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let s = 0; s <= sectors; s++) {
      const u = s / sectors;
      const theta = u * Math.PI * 2;
      const x = Math.cos(theta) * sinPhi;
      const y = cosPhi;
      const z = Math.sin(theta) * sinPhi;

      positions.push(x * rx, y * ry, z * rz);
      const nx = x / rx;
      const ny = y / ry;
      const nz = z / rz;
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sectors; s++) {
      const a = r * (sectors + 1) + s;
      const b = a + sectors + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
    min: [-rx, -ry, -rz],
    max: [rx, ry, rz],
  };
}

function eulerXToQuat(rad) {
  return [Math.sin(rad / 2), 0, 0, Math.cos(rad / 2)];
}

const chunks = [];
let byteOffset = 0;
const bufferViews = [];
const accessors = [];

function pushTypedArray(arr, target, componentType, type, min, max) {
  const pad = (4 - (byteOffset % 4)) % 4;
  if (pad > 0) {
    chunks.push(Buffer.alloc(pad));
    byteOffset += pad;
  }
  const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const viewIndex = bufferViews.length;
  bufferViews.push({
    buffer: 0,
    byteOffset,
    byteLength: buf.byteLength,
    ...(target ? { target } : {}),
  });
  chunks.push(buf);
  byteOffset += buf.byteLength;

  const accIndex = accessors.length;
  const count = type === "SCALAR" ? arr.length : type === "VEC3" ? arr.length / 3 : arr.length / 4;
  accessors.push({
    bufferView: viewIndex,
    componentType,
    count,
    type,
    ...(min ? { min } : {}),
    ...(max ? { max } : {}),
  });
  return accIndex;
}

const materials = [
  {
    name: "WoodlandUniform",
    pbrMetallicRoughness: {
      baseColorFactor: [0.27, 0.33, 0.22, 1],
      metallicFactor: 0.04,
      roughnessFactor: 0.86,
    },
  },
  {
    name: "CombatPants",
    pbrMetallicRoughness: {
      baseColorFactor: [0.22, 0.25, 0.19, 1],
      metallicFactor: 0.04,
      roughnessFactor: 0.88,
    },
  },
  {
    name: "PlateCarrier",
    pbrMetallicRoughness: {
      baseColorFactor: [0.32, 0.34, 0.25, 1],
      metallicFactor: 0.1,
      roughnessFactor: 0.72,
    },
  },
  {
    name: "DarkTacticalGear",
    pbrMetallicRoughness: {
      baseColorFactor: [0.11, 0.12, 0.13, 1],
      metallicFactor: 0.25,
      roughnessFactor: 0.6,
    },
  },
  {
    name: "HumanSkin",
    pbrMetallicRoughness: {
      baseColorFactor: [0.76, 0.58, 0.45, 1],
      metallicFactor: 0.02,
      roughnessFactor: 0.68,
    },
  },
  {
    name: "BallisticVisor",
    pbrMetallicRoughness: {
      baseColorFactor: [0.05, 0.08, 0.11, 1],
      metallicFactor: 0.9,
      roughnessFactor: 0.12,
    },
  },
];

const meshes = [];
const nodes = [];

function addGeometryPart(name, geom, translation, materialIndex, parentIdx, rotation) {
  const posAcc = pushTypedArray(geom.positions, 34962, 5126, "VEC3", geom.min, geom.max);
  const normAcc = pushTypedArray(geom.normals, 34962, 5126, "VEC3");
  const idxAcc = pushTypedArray(geom.indices, 34963, 5123, "SCALAR");

  const meshIndex = meshes.length;
  meshes.push({
    name: `${name}_mesh`,
    primitives: [
      {
        attributes: { POSITION: posAcc, NORMAL: normAcc },
        indices: idxAcc,
        material: materialIndex,
      },
    ],
  });

  const nodeIdx = nodes.length;
  nodes.push({
    name,
    mesh: meshIndex,
    translation,
    ...(rotation ? { rotation } : {}),
  });

  if (parentIdx !== null && parentIdx !== undefined) {
    nodes[parentIdx].children = nodes[parentIdx].children ?? [];
    nodes[parentIdx].children.push(nodeIdx);
  }
  return nodeIdx;
}

function addPart(name, size, translation, materialIndex, parentIdx, rotation) {
  return addGeometryPart(
    name,
    createBoxGeometry(size[0], size[1], size[2]),
    translation,
    materialIndex,
    parentIdx,
    rotation,
  );
}

function addLimb(name, rTop, rBottom, height, translation, materialIndex, parentIdx, rotation) {
  return addGeometryPart(
    name,
    createTaperedCylinderGeometry(rTop, rBottom, height),
    translation,
    materialIndex,
    parentIdx,
    rotation,
  );
}

function addEllipsoid(name, rx, ry, rz, translation, materialIndex, parentIdx, rotation) {
  return addGeometryPart(
    name,
    createEllipsoidGeometry(rx, ry, rz),
    translation,
    materialIndex,
    parentIdx,
    rotation,
  );
}

function addJoint(name, translation, parentIdx) {
  const nodeIdx = nodes.length;
  nodes.push({ name, translation, children: [] });
  if (parentIdx !== null && parentIdx !== undefined) {
    nodes[parentIdx].children = nodes[parentIdx].children ?? [];
    nodes[parentIdx].children.push(nodeIdx);
  }
  return nodeIdx;
}

// ============================================================
// CANONICAL HUMANOID HIERARCHY
// ============================================================
const root = addJoint("root", [0, 0, 0], null);
const pelvis = addJoint("pelvis", [0, 0.9, 0], root);
addEllipsoid("pelvis_geo", 0.18, 0.1, 0.13, [0, 0, 0], 1, pelvis);
addPart("utility_belt", [0.38, 0.065, 0.27], [0, 0.055, 0], 3, pelvis);

const spine = addJoint("spine", [0, 0.12, 0], pelvis);
const spine01 = addJoint("spine_01", [0, 0.16, 0], spine);
const spine02 = addJoint("spine_02", [0, 0.16, 0], spine01);

addLimb("torso", 0.21, 0.17, 0.5, [0, 0.23, 0], 0, spine);
addPart("plate_carrier_front", [0.34, 0.36, 0.07], [0, 0.24, 0.145], 2, spine);
addPart("plate_carrier_back", [0.34, 0.36, 0.065], [0, 0.24, -0.145], 2, spine);
addPart("mag_pouch_l", [0.085, 0.14, 0.055], [-0.105, 0.14, 0.195], 3, spine);
addPart("mag_pouch_c", [0.085, 0.14, 0.055], [0, 0.14, 0.195], 3, spine);
addPart("mag_pouch_r", [0.085, 0.14, 0.055], [0.105, 0.14, 0.195], 3, spine);
addPart("backpack", [0.3, 0.38, 0.15], [0, 0.24, -0.24], 3, spine);
addLimb("radio_antenna", 0.006, 0.01, 0.36, [-0.17, 0.5, -0.15], 3, spine);

// Neck + Head + FAST Helmet + NVG + Goggles + Balaclava
const neck = addJoint("neck", [0, 0.2, 0], spine02);
addLimb("neck_geo", 0.055, 0.068, 0.11, [0, 0.03, 0], 3, neck);
const head = addJoint("head", [0, 0.08, 0], neck);
addEllipsoid("skull", 0.102, 0.125, 0.112, [0, 0.085, 0], 4, head);
addEllipsoid("balaclava", 0.108, 0.072, 0.116, [0, 0.035, 0.004], 3, head);
addEllipsoid("fast_helmet", 0.128, 0.095, 0.14, [0, 0.155, -0.008], 2, head);
addPart("nvg_shroud", [0.055, 0.055, 0.035], [0, 0.185, 0.135], 3, head);
addPart("goggles", [0.19, 0.06, 0.055], [0, 0.11, 0.108], 5, head);
addEllipsoid("headset_l", 0.028, 0.048, 0.048, [-0.125, 0.09, -0.008], 3, head);
addEllipsoid("headset_r", 0.028, 0.048, 0.048, [0.125, 0.09, -0.008], 3, head);

// ============================================================
// ARTICULATED ARMS
// ============================================================
function createArm(side, direction) {
  const clavicle = addJoint(`clavicle_${side}`, [direction * 0.12, 0.1, 0], spine02);
  const upperArm = addJoint(`upperarm_${side}`, [direction * 0.15, 0, 0], clavicle);
  addEllipsoid(`shoulder_${side}_cap`, 0.068, 0.068, 0.068, [0, -0.01, 0], 0, upperArm);
  addLimb(`upperarm_${side}_geo`, 0.064, 0.052, 0.3, [0, -0.15, 0.02], 0, upperArm);

  const elbow = addJoint(`forearm_${side}`, [0, -0.3, 0.02], upperArm);
  addEllipsoid(`elbow_pad_${side}`, 0.058, 0.055, 0.045, [0, 0.005, 0.04], 3, elbow);
  addLimb(`forearm_${side}_geo`, 0.052, 0.04, 0.28, [0, -0.14, 0], 0, elbow);

  const hand = addJoint(`hand_${side}`, [0, -0.28, 0], elbow);
  addEllipsoid(`glove_${side}`, 0.045, 0.058, 0.052, [0, -0.035, 0.012], 3, hand);
  addJoint(`weapon_grip_${side}`, [0, -0.035, 0.08], hand);

  return { clavicle, upperArm, elbow, hand };
}

const leftArm = createArm("l", -1);
const rightArm = createArm("r", 1);

// ============================================================
// ARTICULATED LEGS (WITH INDEPENDENT ANKLE/FOOT JOINTS)
// ============================================================
const hipL = addJoint("thigh_l", [-0.125, -0.04, 0], pelvis);
addLimb("thigh_l_geo", 0.092, 0.072, 0.42, [0, -0.2, 0], 1, hipL);
addEllipsoid("kneepad_l", 0.062, 0.062, 0.042, [0, -0.4, 0.065], 3, hipL);
const calfL = addJoint("calf_l", [0, -0.42, 0], hipL);
addLimb("calf_l_geo", 0.07, 0.052, 0.4, [0, -0.19, 0], 1, calfL);
const footL = addJoint("foot_l", [0, -0.4, 0.04], calfL);
addPart("boot_l", [0.125, 0.11, 0.26], [0, 0, 0.02], 3, footL);

const hipR = addJoint("thigh_r", [0.125, -0.04, 0], pelvis);
addLimb("thigh_r_geo", 0.092, 0.072, 0.42, [0, -0.2, 0], 1, hipR);
addEllipsoid("kneepad_r", 0.062, 0.062, 0.042, [0, -0.4, 0.065], 3, hipR);
const calfR = addJoint("calf_r", [0, -0.42, 0], hipR);
addLimb("calf_r_geo", 0.07, 0.052, 0.4, [0, -0.19, 0], 1, calfR);
const footR = addJoint("foot_r", [0, -0.4, 0.04], calfR);
addPart("boot_r", [0.125, 0.11, 0.26], [0, 0, 0.02], 3, footR);

// ============================================================
// CHARACTER ATTACHMENT SOCKETS
// ============================================================
addJoint("socket_headgear", [0, 0.2, 0], head);
addJoint("socket_backpack", [0, 0.24, -0.24], spine);
addJoint("socket_weapon_back", [0, 0.12, -0.2], spine);
addJoint("socket_holster", [0.18, -0.08, -0.05], pelvis);
addJoint("socket_weapon_right", [0, -0.035, 0.08], rightArm.hand);
addJoint("socket_weapon_left", [0, -0.035, 0.08], leftArm.hand);

// ============================================================
// PROCEDURAL LOCOMOTION & COMBAT ANIMATIONS (SYNCHRONIZED LIMBS)
// ============================================================
function makeCycleAnimation(name, duration, legAmp, armAmp, kneeAmp, elbowAmp) {
  const times = new Float32Array([0, duration * 0.25, duration * 0.5, duration * 0.75, duration]);
  const timeAcc = pushTypedArray(times, null, 5126, "SCALAR", [0], [duration]);

  function makeRotation(values) {
    const rotations = new Float32Array(values.flatMap((angle) => eulerXToQuat(angle)));
    return pushTypedArray(rotations, null, 5126, "VEC4");
  }

  const lHip = makeRotation([0, legAmp, 0, -legAmp, 0]);
  const rHip = makeRotation([0, -legAmp, 0, legAmp, 0]);
  const lKnee = makeRotation([0, 0, kneeAmp, 0, 0]);
  const rKnee = makeRotation([kneeAmp, 0, 0, 0, kneeAmp]);
  const lArm = makeRotation([0, -armAmp, 0, armAmp, 0]);
  const rArm = makeRotation([0, armAmp, 0, -armAmp, 0]);
  const lElbow = makeRotation([-elbowAmp, -elbowAmp * 1.4, -elbowAmp, -elbowAmp * 0.6, -elbowAmp]);
  const rElbow = makeRotation([-elbowAmp, -elbowAmp * 0.6, -elbowAmp, -elbowAmp * 1.4, -elbowAmp]);

  return {
    name,
    samplers: [
      { input: timeAcc, interpolation: "LINEAR", output: lHip },
      { input: timeAcc, interpolation: "LINEAR", output: rHip },
      { input: timeAcc, interpolation: "LINEAR", output: lKnee },
      { input: timeAcc, interpolation: "LINEAR", output: rKnee },
      { input: timeAcc, interpolation: "LINEAR", output: lArm },
      { input: timeAcc, interpolation: "LINEAR", output: rArm },
      { input: timeAcc, interpolation: "LINEAR", output: lElbow },
      { input: timeAcc, interpolation: "LINEAR", output: rElbow },
    ],
    channels: [
      { sampler: 0, target: { node: hipL, path: "rotation" } },
      { sampler: 1, target: { node: hipR, path: "rotation" } },
      { sampler: 2, target: { node: calfL, path: "rotation" } },
      { sampler: 3, target: { node: calfR, path: "rotation" } },
      { sampler: 4, target: { node: leftArm.upperArm, path: "rotation" } },
      { sampler: 5, target: { node: rightArm.upperArm, path: "rotation" } },
      { sampler: 6, target: { node: leftArm.elbow, path: "rotation" } },
      { sampler: 7, target: { node: rightArm.elbow, path: "rotation" } },
    ],
  };
}

function makePoseAnimation(name, duration, poses) {
  const times = new Float32Array([0, duration]);
  const timeAcc = pushTypedArray(times, null, 5126, "SCALAR", [0], [duration]);
  const samplers = [];
  const channels = [];

  for (const { node, path: prop, value } of poses) {
    const arr =
      prop === "rotation"
        ? new Float32Array([...eulerXToQuat(value), ...eulerXToQuat(value)])
        : new Float32Array([...value, ...value]);
    const acc = pushTypedArray(arr, null, 5126, prop === "rotation" ? "VEC4" : "VEC3");
    const samplerIdx = samplers.length;
    samplers.push({ input: timeAcc, interpolation: "LINEAR", output: acc });
    channels.push({ sampler: samplerIdx, target: { node, path: prop } });
  }

  return { name, samplers, channels };
}

const animations = [
  makeCycleAnimation("Idle", 1.6, 0.025, 0.015, 0.03, 0.08),
  makeCycleAnimation("Walk", 0.8, 0.48, 0.24, 0.55, 0.35),
  makeCycleAnimation("Run", 0.52, 0.78, 0.42, 0.95, 0.65),
  makePoseAnimation("Crouch", 0.6, [
    { node: pelvis, path: "translation", value: [0, 0.62, 0] },
    { node: hipL, path: "rotation", value: -0.75 },
    { node: calfL, path: "rotation", value: 1.35 },
    { node: hipR, path: "rotation", value: -0.75 },
    { node: calfR, path: "rotation", value: 1.35 },
    { node: spine, path: "rotation", value: 0.18 },
  ]),
  makePoseAnimation("Aim", 0.6, [
    { node: rightArm.upperArm, path: "rotation", value: -1.25 },
    { node: rightArm.elbow, path: "rotation", value: -0.35 },
    { node: leftArm.upperArm, path: "rotation", value: -1.15 },
    { node: leftArm.elbow, path: "rotation", value: -0.55 },
  ]),
];

const binBuffer = Buffer.concat(chunks);
const binPad = (4 - (binBuffer.length % 4)) % 4;
const paddedBin = binPad > 0 ? Buffer.concat([binBuffer, Buffer.alloc(binPad)]) : binBuffer;

const gltf = {
  asset: {
    version: "2.0",
    generator: "Operation Frontline Character Asset Pipeline",
    copyright: "CC0-1.0",
    extras: {
      project: "Operation Frontline",
      assetType: "character",
      architecture: "hybrid",
      quality: "development-proxy",
      coordinateSystem: "right-handed",
      forwardAxis: "+Z",
      upAxis: "+Y",
      units: "meters",
      animationSystem: "skeletal-hierarchy",
      productionReady: false,
    },
  },
  scene: 0,
  scenes: [{ name: "OperationFrontlineOperator", nodes: [root] }],
  nodes,
  meshes,
  materials,
  animations,
  buffers: [{ byteLength: paddedBin.length }],
  bufferViews,
  accessors,
};

const jsonStr = JSON.stringify(gltf);
const jsonRaw = Buffer.from(jsonStr, "utf8");
const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
const paddedJson = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;

const totalLength = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(totalLength, 8);

const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(paddedJson.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4);

const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(paddedBin.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4);

const glb = Buffer.concat([header, jsonHeader, paddedJson, binHeader, paddedBin]);
const outPath = path.resolve(
  "apps/web-client/public/assets/characters/operators/soldier-proxy.glb",
);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, glb);
console.log(`Generated development proxy operator GLB: ${outPath} (${glb.length} bytes)`);
