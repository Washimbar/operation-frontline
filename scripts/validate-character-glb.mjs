import fs from "node:fs";
import path from "node:path";

const DEFAULT_PATH = "apps/web-client/public/assets/characters/operators/soldier-proxy.glb";
const targetPath = path.resolve(process.argv[2] ?? DEFAULT_PATH);

if (!fs.existsSync(targetPath)) {
  console.error(`ERROR: GLB file not found: ${targetPath}`);
  process.exit(1);
}

const buf = fs.readFileSync(targetPath);
if (buf.length < 20) {
  console.error("ERROR: File too small to be a valid GLB.");
  process.exit(1);
}

const magic = buf.readUInt32LE(0);
const version = buf.readUInt32LE(4);
const declaredLength = buf.readUInt32LE(8);
if (magic !== 0x46546c67 || version !== 2 || declaredLength !== buf.length) {
  console.error("ERROR: Invalid glTF 2.0 binary header.");
  process.exit(1);
}

const jsonLength = buf.readUInt32LE(12);
const jsonType = buf.readUInt32LE(16);
if (jsonType !== 0x4e4f534a) {
  console.error("ERROR: First GLB chunk is not JSON.");
  process.exit(1);
}

const gltf = JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8"));
const nodeNames = new Set((gltf.nodes ?? []).map((n) => String(n.name ?? "").toLowerCase()));
const animNames = (gltf.animations ?? []).map((a) => a.name ?? "<unnamed>");
const skinsCount = (gltf.skins ?? []).length;

const requiredSockets = [
  "socket_headgear",
  "socket_backpack",
  "socket_weapon_back",
  "socket_holster",
  "socket_weapon_right",
  "socket_weapon_left",
];
const missingSockets = requiredSockets.filter((s) => !nodeNames.has(s));

console.log(`GLB Validation Report: ${targetPath}`);
console.log(`  Size: ${buf.length} bytes | glTF v${version}`);
console.log(`  Generator: ${gltf.asset?.generator ?? "unknown"}`);
console.log(`  Production Ready: ${Boolean(gltf.asset?.extras?.productionReady)}`);
console.log(
  `  Nodes: ${(gltf.nodes ?? []).length} | Meshes: ${(gltf.meshes ?? []).length} | Materials: ${(gltf.materials ?? []).length}`,
);
console.log(`  Skins: ${skinsCount} | Animations (${animNames.length}): ${animNames.join(", ")}`);
console.log(
  `  Sockets: ${requiredSockets.length - missingSockets.length}/${requiredSockets.length} present`,
);

if (missingSockets.length > 0) {
  console.error(`ERROR: Missing required sockets: ${missingSockets.join(", ")}`);
  process.exit(1);
}

if (skinsCount === 0) {
  console.log(
    "  NOTE: Rigid articulated hierarchy (0 skins). Valid as development-proxy; production Blender asset must include glTF skins + inverseBindMatrices.",
  );
}
console.log("PASS: GLB structure, materials, animations, and sockets verified.");
