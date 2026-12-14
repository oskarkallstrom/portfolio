// The owner's head model on the figure (SPEC.md, "The avatar"): a small reader for the model's own simple layout, and
// where the model sits on the figure. The file is a binary glTF (.glb) with one mesh: corner positions, a colour for
// each corner, and triangles. The reader refuses anything else (another layout, a texture, an extension, a file over
// AC-48's limits), and then the stand-in head stays (engine.ts). three.js's GLTFLoader would read more layouts, but
// would add about 15 KB compressed to the scene's files.

/** AC-48's limits for a model. */
export const MODEL_LIMITS = { bytes: 100_000, triangles: 8_000 } as const;

/** The model, ready for the graphics card. */
export interface HeadModel {
  /** x, y and z of each corner (vertex), in the model's own units. */
  positions: Float32Array;
  /** Red, green, blue and alpha of each corner, 0 to 255, in linear light (glTF's colours are linear). */
  colours: Uint8Array;
  /** Three corners for each triangle. */
  indices: Uint16Array | Uint32Array;
}

/** Where the model sits in the figure's head (art.ts): its size, and the point in its own units (the middle of the
 *  head, between the ears) that goes where the stand-in head's centre is. At this size it is as tall as the stand-in
 *  head, and its neck is as wide as the figure's. */
export const HEAD_PLACE = { scale: 0.22, centre: { x: 0, y: 0.38, z: -0.03 } } as const;

const GLB = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a; // "JSON"
const BIN_CHUNK = 0x004e4942; // "BIN\0"
const FLOAT = 5126,
  UNSIGNED_BYTE = 5121,
  UNSIGNED_SHORT = 5123,
  UNSIGNED_INT = 5125;
const BYTES: Record<number, number> = { [FLOAT]: 4, [UNSIGNED_BYTE]: 1, [UNSIGNED_SHORT]: 2, [UNSIGNED_INT]: 4 };
const WIDTH: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4 };
/** What a glTF file may hold besides its mesh: the rest (textures, materials, skins, animations, cameras) is refused. */
const ALLOWED = new Set(['asset', 'buffers', 'bufferViews', 'accessors', 'meshes', 'nodes', 'scenes', 'scene']);

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
/** Whether any object in a JSON value has the key. */
const hasKey = (value: unknown, key: string): boolean =>
  Array.isArray(value)
    ? value.some((item) => hasKey(item, key))
    : isObject(value) && (key in value || Object.values(value).some((item) => hasKey(item, key)));

function refuse(why: string): never {
  throw new Error(`head model refused: ${why}`);
}

/** Reads the model, or throws if the file isn't the model's own simple layout within AC-48's limits. */
export function readHead(file: ArrayBuffer): HeadModel {
  if (file.byteLength > MODEL_LIMITS.bytes) refuse('over the size limit');
  if (file.byteLength < 28) refuse('too short');
  const d = new DataView(file);
  if (d.getUint32(0, true) !== GLB || d.getUint32(4, true) !== 2) refuse('not a glTF 2.0 binary file');
  if (d.getUint32(8, true) !== file.byteLength) refuse('not its stated length');
  const jsonLength = d.getUint32(12, true);
  if (d.getUint32(16, true) !== JSON_CHUNK || jsonLength % 4 !== 0) refuse('no JSON chunk');
  const binHead = 20 + jsonLength;
  if (binHead + 8 > file.byteLength) refuse('no binary chunk');
  const binLength = d.getUint32(binHead, true),
    bin = binHead + 8;
  if (d.getUint32(binHead + 4, true) !== BIN_CHUNK || bin + binLength !== file.byteLength)
    refuse('not just a JSON chunk and a binary chunk');

  let gltf: unknown;
  try {
    gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(file, 20, jsonLength)));
  } catch {
    refuse('its JSON chunk is not JSON');
  }
  if (!isObject(gltf)) refuse('its JSON is not an object');
  for (const key of Object.keys(gltf)) if (!ALLOWED.has(key)) refuse(`it has ${key}`);
  if (hasKey(gltf, 'extensions')) refuse('it has an extension');
  if (!isObject(gltf.asset) || gltf.asset.version !== '2.0') refuse('not glTF 2.0');
  const { buffers, bufferViews, accessors, meshes, nodes } = gltf;
  // One node that holds the mesh as it is: a node that moves, turns or scales it would be ignored here, so it is refused.
  if (
    nodes !== undefined &&
    (!Array.isArray(nodes) ||
      nodes.length !== 1 ||
      !isObject(nodes[0]) ||
      Object.keys(nodes[0]).join() !== 'mesh' ||
      nodes[0].mesh !== 0)
  ) {
    refuse('not one node that holds the mesh as it is');
  }
  if (!Array.isArray(buffers) || buffers.length !== 1 || !isObject(buffers[0]) || 'uri' in buffers[0])
    refuse('not one buffer in the file');
  if (!Array.isArray(bufferViews) || !Array.isArray(accessors)) refuse('no buffer views or accessors');
  if (!Array.isArray(meshes) || meshes.length !== 1 || !isObject(meshes[0])) refuse('not one mesh');
  const primitives = meshes[0].primitives;
  if (!Array.isArray(primitives) || primitives.length !== 1 || !isObject(primitives[0])) refuse('not one primitive');
  const primitive = primitives[0];
  if (primitive.mode !== undefined && primitive.mode !== 4) refuse('not triangles');
  if ('targets' in primitive || 'material' in primitive) refuse('it has morph targets or a material');
  const attributes = primitive.attributes;
  if (!isObject(attributes) || Object.keys(attributes).sort().join() !== 'COLOR_0,POSITION')
    refuse('not just positions and colours');

  /** A copy of an accessor's bytes, which must be tightly packed and inside the binary chunk. */
  const take = (
    index: unknown,
    type: string,
    componentTypes: number[],
    normalized: boolean,
  ): { bytes: ArrayBuffer; count: number; componentType: number } => {
    const a: unknown = isCount(index) ? accessors[index] : undefined;
    if (!isObject(a) || a.type !== type || !componentTypes.includes(a.componentType as number) || 'sparse' in a)
      refuse(`an accessor is not ${type} of the right number type`);
    if (!!a.normalized !== normalized || !isCount(a.count) || a.count === 0)
      refuse('an accessor has the wrong count or scale');
    const v: unknown = isCount(a.bufferView) ? bufferViews[a.bufferView] : undefined;
    if (!isObject(v) || v.buffer !== 0 || !isCount(v.byteLength)) refuse('an accessor has no buffer view');
    const componentType = a.componentType as number,
      width = WIDTH[type]! * BYTES[componentType]!;
    if (v.byteStride !== undefined && v.byteStride !== width) refuse('an accessor is interleaved');
    const viewStart = v.byteOffset ?? 0,
      accessorStart = a.byteOffset ?? 0;
    if (!isCount(viewStart) || !isCount(accessorStart)) refuse('a buffer view has a bad offset');
    const length = a.count * width;
    if (accessorStart + length > v.byteLength || viewStart + v.byteLength > binLength)
      refuse('an accessor reaches outside the file');
    const start = bin + viewStart + accessorStart;
    return { bytes: file.slice(start, start + length), count: a.count, componentType };
  };

  const position = take(attributes.POSITION, 'VEC3', [FLOAT], false);
  const positions = new Float32Array(position.bytes);
  if (!positions.every(Number.isFinite)) refuse('a position is not a number');
  const colour = take(attributes.COLOR_0, 'VEC4', [UNSIGNED_BYTE], true);
  if (colour.count !== position.count) refuse('not one colour for each corner');
  const index = take(primitive.indices, 'SCALAR', [UNSIGNED_SHORT, UNSIGNED_INT], false);
  if (index.count % 3 !== 0) refuse('not whole triangles');
  if (index.count / 3 > MODEL_LIMITS.triangles) refuse('over the triangle limit');
  const indices = index.componentType === UNSIGNED_SHORT ? new Uint16Array(index.bytes) : new Uint32Array(index.bytes);
  if (!indices.every((corner) => corner < position.count)) refuse('a triangle names a corner that is not there');
  return { positions, colours: new Uint8Array(colour.bytes), indices };
}
