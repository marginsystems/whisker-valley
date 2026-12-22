// Drops what the game never draws or plays from the character file: the two lower-detail bodies and the unused
// animations. Everything kept is copied byte for byte. Run: node tools/slim-character.mjs in.glb out.glb
import { readFileSync, writeFileSync } from 'node:fs';

const KEEP = new Set([
  'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Loop', 'Jump_Land',
  'Sword_Attack', 'Spell_Simple_Shoot', 'Spell_Simple_Idle_Loop', 'Push_Loop', 'Punch_Cross',
]);
const DROP_MESH = /^Character_LOD\d+$/;

const [, , input, output] = process.argv;
if (!input || !output) throw new Error('usage: slim-character.mjs in.glb out.glb');
const file = readFileSync(input);
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8'));
const bin = file.subarray(28 + jsonLength);

gltf.animations = gltf.animations.filter((a) => KEEP.has(a.name));
for (const name of KEEP) if (!gltf.animations.some((a) => a.name === name)) throw new Error(`${name} is missing`);

/** Remove entries nobody points at any more and renumber the rest. `refs` visits every place that holds an index. */
const compact = (key, keep, refs) => {
  const map = new Map();
  gltf[key] = gltf[key].filter((_, i) => keep.has(i) && map.set(i, map.size));
  refs((holder, field) => { if (holder[field] !== undefined) holder[field] = map.get(holder[field]); });
};
const usedBy = (refs) => { const s = new Set(); refs((h, f) => { if (h[f] !== undefined) s.add(h[f]); }); return s; };

// The nodes stay (indices in skins and animations keep pointing at the right bones); they just lose their mesh.
for (const n of gltf.nodes) {
  if (n.mesh !== undefined && DROP_MESH.test(gltf.meshes[n.mesh].name)) { delete n.mesh; delete n.skin; }
}
const meshRefs = (f) => { for (const n of gltf.nodes) f(n, 'mesh'); };
compact('meshes', usedBy(meshRefs), meshRefs);
const skinRefs = (f) => { for (const n of gltf.nodes) f(n, 'skin'); };
if (gltf.skins) compact('skins', usedBy(skinRefs), skinRefs);

const accessorRefs = (f) => {
  for (const m of gltf.meshes) for (const p of m.primitives) {
    f(p, 'indices');
    for (const k of Object.keys(p.attributes)) f(p.attributes, k);
    for (const t of p.targets ?? []) for (const k of Object.keys(t)) f(t, k);
  }
  for (const a of gltf.animations) for (const s of a.samplers) { f(s, 'input'); f(s, 'output'); }
  for (const s of gltf.skins ?? []) f(s, 'inverseBindMatrices');
};
compact('accessors', usedBy(accessorRefs), accessorRefs);
const viewRefs = (f) => {
  for (const a of gltf.accessors) {
    if (a.sparse) throw new Error('sparse accessors are not handled');
    f(a, 'bufferView');
  }
  for (const i of gltf.images ?? []) f(i, 'bufferView');
};
compact('bufferViews', usedBy(viewRefs), viewRefs);

const chunks = [];
let length = 0;
for (const v of gltf.bufferViews) {
  const start = v.byteOffset ?? 0;
  chunks.push(bin.subarray(start, start + v.byteLength));
  v.byteOffset = length;
  length += v.byteLength;
  const pad = (4 - (length % 4)) % 4;
  chunks.push(Buffer.alloc(pad));
  length += pad;
}
gltf.buffers = [{ byteLength: length }];
let json = Buffer.from(JSON.stringify(gltf));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20), binHead = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + length, 8);
head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
binHead.writeUInt32LE(length, 0); binHead.write('BIN\0', 4, 'latin1');
writeFileSync(output, Buffer.concat([head, json, binHead, ...chunks]));
console.log(`${file.length} -> ${28 + json.length + length} bytes`);
