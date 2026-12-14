// Checks the images and models of the owner, the portrait and the head model (SPEC.md, "Personal images and models",
// AC-48), in plain Node:
// - every file in src/assets/personal/ is listed in approved.json with the SHA-256 the owner approved, and matches it;
// - no file carries metadata: EXIF (and GPS), XMP, IPTC, comments, PNG text chunks, thumbnails, any other segment,
//   chunk or box that doesn't describe how to draw the image, data after the end of the image (such as a phone's extra
//   pictures), also in the texture images packed inside a .glb file; in a glTF model, `extras`, names, extensions
//   (such as XMP data, KHR_xmp_json_ld), any field in `asset` besides its version, any field or mesh attribute that
//   glTF 2.0 doesn't define on its object, a value glTF doesn't allow, a key written twice, a buffer in a separate file,
//   and bytes in a buffer that the model doesn't read; in a .glb file, any chunk besides its JSON and binary chunks,
//   bytes after its last chunk, and data after its stated length;
// - files stay within their size limit: the file the portrait field in src/content/profile.md names at most 1600 px on
//   its long side; every other image at most 512 px on its long side and 50 KB, whatever its name, so renaming a file
//   can't get around the limit; a model at most 100 KB and 8,000 triangles, with textures at most 512 px.
//
// Show a file's fingerprint, size and any metadata before approving it (it gets the portrait's limit only if it is the
// file the portrait field names):
//   node scripts/personal-images.mjs <file>...
// Check the folder (what the test does):
//   node scripts/personal-images.mjs --check
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join, posix, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PERSONAL_FOLDER = 'src/assets/personal';
export const APPROVED_FILE = 'approved.json';
export const PROFILE_FILE = 'src/content/profile.md';
/** The file the portrait field names: pixels on its long side. */
export const PORTRAIT_LIMIT = 1600;
/** Every other image of the owner: pixels on its long side, and bytes (50 KB, 1 KB = 1,000 bytes, as in the site's
 *  other budgets). */
export const IMAGE_LIMIT = 512;
export const IMAGE_BYTES = 50_000;
/** A model of the owner (the scene's reader, src/scene/head.ts, holds the same limits): bytes, triangles, and pixels on
 *  the long side of each texture packed in it. */
export const MODEL_BYTES = 100_000;
export const MODEL_TRIANGLES = 8_000;
export const TEXTURE_LIMIT = 512;

const IMAGE_TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);
const MODEL_TYPES = new Set(['.glb', '.gltf']);

/** @param {Buffer} bytes */
export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** @param {Buffer} bytes @returns {'jpeg' | 'png' | 'webp' | 'avif' | 'glb' | null} */
export function sniff(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (bytes.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(bytes.toString('latin1', 8, 12))) return 'avif';
  if (bytes.toString('latin1', 0, 4) === 'glTF') return 'glb';
  return null;
}

/**
 * Reads the GPS pointer from a TIFF block (the body of EXIF data).
 * @param {Buffer} tiff
 */
function tiffHasGps(tiff) {
  if (tiff.length < 8) return false;
  const order = tiff.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return false;
  const u16 = (at) => (order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at) => (order === 'II' ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const ifd = u32(4);
  if (ifd + 2 > tiff.length) return false;
  const count = u16(ifd);
  for (let index = 0; index < count; index++) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > tiff.length) break;
    if (u16(entry) === 0x8825) return true; // GPSInfo
  }
  return false;
}

/** @param {Buffer} exif EXIF data, starting at "Exif\0\0" or at the TIFF header. */
function exifFindings(exif) {
  const tiff = exif.toString('latin1', 0, 6) === 'Exif\0\0' ? exif.subarray(6) : exif;
  return tiffHasGps(tiff) ? ['EXIF', 'GPS'] : ['EXIF'];
}

/**
 * Walks every JPEG segment, through all the image data, to the end-of-image marker. Phone photos can hide more
 * pictures (with their own EXIF and GPS data) after that marker, so any bytes after it count as metadata.
 * @param {Buffer} bytes
 */
function jpegFindings(bytes) {
  const found = [];
  let at = 2;
  while (at + 2 <= bytes.length) {
    if (bytes[at] !== 0xff) {
      found.push('unreadable segment');
      break;
    }
    const marker = bytes[at + 1];
    if (marker === 0xd9) {
      if (at + 2 < bytes.length) found.push('data after the end of the image');
      break;
    }
    if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += marker === 0xff ? 1 : 2;
      continue;
    }
    if (at + 4 > bytes.length) break;
    const length = bytes.readUInt16BE(at + 2);
    const body = bytes.subarray(at + 4, at + 2 + length);
    if (marker === 0xda) {
      // Start of scan: skip the compressed image data to the next marker. In that data, 0xFF is followed by 0x00
      // (a stuffed byte), a restart marker (0xD0-0xD7) or more 0xFF fill bytes.
      at += 2 + length;
      while (at + 1 < bytes.length) {
        const next = bytes[at + 1];
        if (bytes[at] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        at += 1;
      }
      if (at + 1 >= bytes.length) found.push('image data without an end marker');
      continue;
    }
    if (marker === 0xe1 && body.toString('latin1', 0, 6) === 'Exif\0\0') found.push(...exifFindings(body));
    else if (marker === 0xe1 && body.toString('latin1', 0, 28) === 'http://ns.adobe.com/xap/1.0/') found.push('XMP');
    else if (marker === 0xe1 && body.toString('latin1', 0, 35) === 'http://ns.adobe.com/xmp/extension/')
      found.push('XMP');
    else if (marker === 0xed) found.push('IPTC');
    else if (marker === 0xfe) found.push('comment');
    // APP0 (JFIF), APP2 holding a colour profile and APP14 (Adobe colour transform) describe how to draw the image.
    // Any other application segment can carry data about the photo (APP2 also holds the Multi-Picture Format index of
    // extra pictures), so it counts as metadata.
    else if (marker === 0xe2 && body.toString('latin1', 0, 12) !== 'ICC_PROFILE\0')
      found.push('APP2 segment (not a colour profile)');
    // APP0 is allowed only as a plain JFIF header: a JFIF thumbnail or a JFXX extension holds a small copy of the photo.
    else if (marker === 0xe0 && body.toString('latin1', 0, 5) === 'JFIF\0' && (body[12] ?? 0) * (body[13] ?? 0) > 0)
      found.push('thumbnail (APP0)');
    else if (marker === 0xe0 && body.toString('latin1', 0, 5) !== 'JFIF\0')
      found.push('APP0 segment (not a plain JFIF header)');
    else if (marker >= 0xe0 && marker <= 0xef && ![0xe0, 0xe2, 0xee].includes(marker))
      found.push(`APP${marker - 0xe0} segment`);
    at += 2 + length;
  }
  return found;
}

/** PNG chunks that only describe how to draw the image (or animate it). Any other ancillary chunk counts as metadata. */
const PNG_DRAWING_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'cICP',
  'mDCV',
  'cLLI',
  'bKGD',
  'hIST',
  'pHYs',
  'sPLT',
  'acTL',
  'fcTL',
  'fdAT',
]);

/** @param {Buffer} bytes */
function pngFindings(bytes) {
  const found = [];
  let at = 8;
  let ended = false;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'eXIf') found.push(...exifFindings(body));
    else if (type === 'iTXt' && body.toString('latin1', 0, 17) === 'XML:com.adobe.xmp') found.push('XMP');
    else if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') found.push(`text (${type})`);
    else if (type === 'tIME') found.push('time (tIME)');
    else if (!PNG_DRAWING_CHUNKS.has(type)) found.push(`chunk ${type}`);
    at += 12 + length;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended) found.push('no end chunk');
  else if (at < bytes.length) found.push('data after the end of the image');
  return found;
}

/** WebP chunks that only describe how to draw the image (or animate it). Any other chunk counts as metadata. */
const WEBP_DRAWING_CHUNKS = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

/** @param {Buffer} bytes */
function webpFindings(bytes) {
  const found = [];
  const end = Math.min(bytes.length, 8 + bytes.readUInt32LE(4));
  let at = 12;
  while (at + 8 <= end) {
    const type = bytes.toString('latin1', at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'EXIF') found.push(...exifFindings(body));
    else if (type === 'XMP ') found.push('XMP');
    else if (!WEBP_DRAWING_CHUNKS.has(type)) found.push(`chunk ${type.trim()}`);
    at += 8 + length + (length % 2);
  }
  if (bytes.length > end + (end % 2)) found.push('data after the end of the image');
  return found;
}

/**
 * Walks ISO-BMFF boxes (the AVIF container). Calls `visit(type, body)` for each box, and descends into containers.
 * @param {Buffer} bytes @param {(type: string, body: Buffer) => void} visit
 */
function walkBoxes(bytes, visit) {
  const containers = { meta: 4, iprp: 0, ipco: 0, iinf: 0 };
  let at = 0;
  while (at + 8 <= bytes.length) {
    let size = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    let header = 8;
    if (size === 1 && at + 16 <= bytes.length) {
      size = Number(bytes.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = bytes.length - at;
    }
    if (size < header) break;
    const body = bytes.subarray(at + header, at + size);
    visit(type, body);
    if (type in containers) {
      // iinf has a version/flags field and an entry count before its child boxes.
      const skip =
        type === 'iinf' ? (body[0] === 0 ? 6 : 8) : containers[/** @type {keyof typeof containers} */ (type)];
      walkBoxes(body.subarray(skip), visit);
    }
    at += size;
  }
}

/** @param {Buffer} bytes */
/** AVIF boxes at the top of the file, and item types, that only hold or describe the image. Anything else is metadata. */
const AVIF_TOP_BOXES = new Set(['ftyp', 'meta', 'mdat', 'free', 'skip']);
const AVIF_IMAGE_ITEMS = new Set(['av01', 'grid', 'iovl']);

/** @param {Buffer} bytes */
function avifFindings(bytes) {
  const found = [];
  let at = 0;
  while (at + 8 <= bytes.length) {
    let size = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (size === 1 && at + 16 <= bytes.length) size = Number(bytes.readBigUInt64BE(at + 8));
    else if (size === 0) size = bytes.length - at;
    if (size < 8 || at + size > bytes.length) break;
    if (!AVIF_TOP_BOXES.has(type)) found.push(`box ${type.trim()}`);
    at += size;
  }
  if (at < bytes.length) found.push('data after the end of the image');
  walkBoxes(bytes, (type, body) => {
    if (type !== 'infe' || body[0] < 2) return;
    const itemType = body.toString('latin1', body[0] === 2 ? 8 : 10, body[0] === 2 ? 12 : 14);
    if (itemType === 'Exif') found.push('EXIF');
    else if (itemType === 'mime' && body.includes('application/rdf+xml')) found.push('XMP');
    else if (!AVIF_IMAGE_ITEMS.has(itemType)) found.push(`item ${itemType.trim()}`);
  });
  return found;
}

/**
 * The width and height of an image, or null if the format isn't readable.
 * @param {Buffer} bytes
 * @returns {{ width: number, height: number } | null}
 */
export function imageSize(bytes) {
  const kind = sniff(bytes);
  if (kind === 'png') return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (kind === 'jpeg') {
    let at = 2;
    while (at + 9 <= bytes.length && bytes[at] === 0xff) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    return null;
  }
  if (kind === 'webp') {
    const type = bytes.toString('latin1', 12, 16);
    if (type === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    if (type === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (type === 'VP8L') {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (kind === 'avif') {
    let size = null;
    walkBoxes(bytes, (type, body) => {
      if (type === 'ispe' && !size) size = { width: body.readUInt32BE(4), height: body.readUInt32BE(8) };
    });
    return size;
  }
  return null;
}

/**
 * The objects glTF 2.0 defines, each with the fields it may hold besides `name`, `extras` and `extensions` (which
 * every finding below reports wherever they are). A field's kind says what its value may be: 0 a number, a true or
 * false, or a list of numbers; 'text' any text; 'version' a version such as "2.0"; a list of words one of those
 * words; 'uri' a link (the buffer and texture checks read it); 'list' a list of extension names; 'attributes' a mesh's
 * attributes; another object's name that object, and with [] after it a list of them.
 */
const GLTF_OBJECTS = {
  root: {
    extensionsUsed: 'list',
    extensionsRequired: 'list',
    accessors: 'accessor[]',
    animations: 'animation[]',
    asset: 'asset',
    buffers: 'buffer[]',
    bufferViews: 'bufferView[]',
    cameras: 'camera[]',
    images: 'image[]',
    materials: 'material[]',
    meshes: 'mesh[]',
    nodes: 'node[]',
    samplers: 'sampler[]',
    scene: 0,
    scenes: 'scene[]',
    skins: 'skin[]',
    textures: 'texture[]',
  },
  asset: { copyright: 'text', generator: 'text', version: 'version', minVersion: 'version' },
  accessor: {
    bufferView: 0,
    byteOffset: 0,
    componentType: 0,
    normalized: 0,
    count: 0,
    type: ['SCALAR', 'VEC2', 'VEC3', 'VEC4', 'MAT2', 'MAT3', 'MAT4'],
    max: 0,
    min: 0,
    sparse: 'sparse',
  },
  sparse: { count: 0, indices: 'sparseIndices', values: 'sparseValues' },
  sparseIndices: { bufferView: 0, byteOffset: 0, componentType: 0 },
  sparseValues: { bufferView: 0, byteOffset: 0 },
  animation: { channels: 'channel[]', samplers: 'animationSampler[]' },
  channel: { sampler: 0, target: 'channelTarget' },
  channelTarget: { node: 0, path: ['translation', 'rotation', 'scale', 'weights'] },
  animationSampler: { input: 0, interpolation: ['LINEAR', 'STEP', 'CUBICSPLINE'], output: 0 },
  buffer: { uri: 'uri', byteLength: 0 },
  bufferView: { buffer: 0, byteOffset: 0, byteLength: 0, byteStride: 0, target: 0 },
  camera: { orthographic: 'orthographic', perspective: 'perspective', type: ['perspective', 'orthographic'] },
  orthographic: { xmag: 0, ymag: 0, zfar: 0, znear: 0 },
  perspective: { aspectRatio: 0, yfov: 0, zfar: 0, znear: 0 },
  image: { uri: 'uri', mimeType: ['image/jpeg', 'image/png'], bufferView: 0 },
  material: {
    pbrMetallicRoughness: 'pbrMetallicRoughness',
    normalTexture: 'normalTextureInfo',
    occlusionTexture: 'occlusionTextureInfo',
    emissiveTexture: 'textureInfo',
    emissiveFactor: 0,
    alphaMode: ['OPAQUE', 'MASK', 'BLEND'],
    alphaCutoff: 0,
    doubleSided: 0,
  },
  pbrMetallicRoughness: {
    baseColorFactor: 0,
    baseColorTexture: 'textureInfo',
    metallicFactor: 0,
    roughnessFactor: 0,
    metallicRoughnessTexture: 'textureInfo',
  },
  textureInfo: { index: 0, texCoord: 0 },
  normalTextureInfo: { index: 0, texCoord: 0, scale: 0 },
  occlusionTextureInfo: { index: 0, texCoord: 0, strength: 0 },
  mesh: { primitives: 'primitive[]', weights: 0 },
  primitive: { attributes: 'attributes', indices: 0, material: 0, mode: 0, targets: 'attributes[]' },
  node: { camera: 0, children: 0, skin: 0, matrix: 0, mesh: 0, rotation: 0, scale: 0, translation: 0, weights: 0 },
  sampler: { magFilter: 0, minFilter: 0, wrapS: 0, wrapT: 0 },
  scene: { nodes: 0 },
  skin: { inverseBindMatrices: 0, skeleton: 0, joints: 0 },
  texture: { sampler: 0, source: 0 },
};
/** The names glTF 2.0 gives a mesh's attributes; any other name (such as a custom `_DATA`) can carry anything. */
const GLTF_ATTRIBUTE = /^(POSITION|NORMAL|TANGENT|(TEXCOORD|COLOR|JOINTS|WEIGHTS)_\d+)$/;
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * The metadata in a glTF object of the given type, in the file's order, each with its key path: `extras`, names,
 * extensions (XMP data, KHR_xmp_json_ld, named as such), fields that glTF doesn't define on that object, attributes it
 * doesn't name, and values it doesn't allow (text where a number goes, a version that isn't just a version).
 */
function gltfMetadata(value, type = 'root', path = '') {
  const fields = GLTF_OBJECTS[type];
  return Object.entries(value).flatMap(([key, item]) => {
    const at = path ? `${path}.${key}` : key;
    if (key === 'extras') return [`glTF extras at ${at}`];
    if (key === 'name') return [`glTF name at ${at}`];
    if (key === 'extensions') {
      if (!isObject(item)) return [`glTF value not in the glTF standard at ${at}`];
      return Object.keys(item).map((extension) =>
        extension === 'KHR_xmp_json_ld'
          ? `XMP (KHR_xmp_json_ld) at ${at}.${extension}`
          : `glTF extension at ${at}.${extension}`,
      );
    }
    if (!Object.hasOwn(fields, key)) return [`glTF field not in the glTF standard at ${at}`];
    return gltfValue(item, fields[key], at);
  });
}

/** The findings in one glTF value of the given kind (see GLTF_OBJECTS). */
function gltfValue(item, kind, at) {
  const odd = [`glTF value not in the glTF standard at ${at}`];
  if (kind === 'list')
    return [`glTF extensions listed in ${at}: ${Array.isArray(item) ? item.join(', ') : String(item)}`];
  if (kind === 0) {
    const plain =
      typeof item === 'number' ||
      typeof item === 'boolean' ||
      (Array.isArray(item) && item.every((entry) => typeof entry === 'number'));
    return plain ? [] : odd;
  }
  if (kind === 'text' || kind === 'uri') return typeof item === 'string' ? [] : odd;
  if (kind === 'version') return typeof item === 'string' && /^\d+\.\d+$/.test(item) ? [] : odd;
  if (Array.isArray(kind)) return kind.includes(item) ? [] : odd;
  if (kind === 'attributes') {
    if (!isObject(item)) return odd;
    return Object.entries(item).flatMap(([name, index]) => [
      ...(GLTF_ATTRIBUTE.test(name) ? [] : [`glTF attribute not in the glTF standard at ${at}.${name}`]),
      ...(Number.isInteger(index) ? [] : [`glTF value not in the glTF standard at ${at}.${name}`]),
    ]);
  }
  if (kind.endsWith('[]'))
    return Array.isArray(item)
      ? item.flatMap((entry, index) => gltfValue(entry, kind.slice(0, -2), `${at}[${index}]`))
      : odd;
  return isObject(item) ? gltfMetadata(item, kind, at) : odd;
}

/**
 * The keys written twice in one object of a JSON text. A reader keeps only the last, so the first can carry anything
 * unseen. The text must be valid JSON.
 */
function repeatedKeys(text) {
  const found = [];
  const open = []; // per open object: its keys so far, and whether a key comes next; null per open list
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === '"') {
      let end = at + 1;
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      const object = open.at(-1);
      if (object?.keyNext) {
        const key = JSON.parse(text.slice(at, end + 1));
        if (object.keys.has(key)) found.push(key);
        object.keys.add(key);
        object.keyNext = false;
      }
      at = end;
    } else if (char === '{') open.push({ keys: new Set(), keyNext: true });
    else if (char === '[') open.push(null);
    else if (char === '}' || char === ']') open.pop();
    else if (char === ',' && open.at(-1)) open.at(-1).keyNext = true;
  }
  return found;
}

/** The triangles a glTF model draws: each mesh's triangle lists, strips and fans, counted once. */
function gltfTriangles(gltf) {
  let triangles = 0;
  for (const mesh of gltf.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const accessor = gltf.accessors?.[primitive.indices ?? primitive.attributes?.POSITION];
      const count = accessor?.count ?? 0;
      const mode = primitive.mode ?? 4;
      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
    }
  }
  return triangles;
}

const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/**
 * The bytes of each buffer that the model doesn't read, other than padding (runs of fewer than 4 zero bytes): a byte
 * counts as read only if an accessor that a mesh, a skin or an animation uses reads it (element by element, so the gaps
 * of an interleaved buffer view count too) or an image's buffer view holds it. Bytes in a buffer view that nothing
 * reads, and accessors that nothing uses, count as unread.
 * @param {object} gltf @param {(Buffer | null)[]} buffers each buffer's bytes, or null if they can't be found
 * @returns {number[]} unread bytes per buffer
 */
function unusedBufferBytes(gltf, buffers) {
  const used = buffers.map((data) => (data ? new Uint8Array(data.length) : null));
  const viewOf = (index) => {
    const view = listOf(gltf.bufferViews)[index];
    const marks = view && used[view.buffer];
    return marks ? { marks, start: view.byteOffset ?? 0, length: view.byteLength ?? 0, stride: view.byteStride } : null;
  };
  /** Marks `count` elements of `size` bytes, `stride` apart, from `start`. */
  const mark = (marks, start, count, size, stride) => {
    for (let element = 0; element < count; element++) {
      const at = start + element * stride;
      marks.fill(1, Math.max(0, at), Math.min(marks.length, at + size));
    }
  };
  const read = new Set();
  for (const mesh of listOf(gltf.meshes)) {
    for (const primitive of listOf(mesh?.primitives)) {
      for (const attributes of [primitive?.attributes, ...listOf(primitive?.targets)]) {
        if (isObject(attributes)) for (const index of Object.values(attributes)) read.add(index);
      }
      read.add(primitive?.indices);
    }
  }
  for (const skin of listOf(gltf.skins)) read.add(skin?.inverseBindMatrices);
  for (const animation of listOf(gltf.animations)) {
    for (const sampler of listOf(animation?.samplers)) read.add(sampler?.input).add(sampler?.output);
  }
  for (const [index, accessor] of listOf(gltf.accessors).entries()) {
    if (!read.has(index) || !isObject(accessor)) continue;
    const size = (COMPONENT_BYTES[accessor.componentType] ?? 0) * (TYPE_COMPONENTS[accessor.type] ?? 0);
    const view = viewOf(accessor.bufferView);
    if (view && size > 0)
      mark(view.marks, view.start + (accessor.byteOffset ?? 0), accessor.count ?? 0, size, view.stride ?? size);
    const sparse = accessor.sparse;
    if (isObject(sparse)) {
      const indices = viewOf(sparse.indices?.bufferView),
        values = viewOf(sparse.values?.bufferView);
      const indexSize = COMPONENT_BYTES[sparse.indices?.componentType] ?? 0;
      if (indices)
        mark(indices.marks, indices.start + (sparse.indices.byteOffset ?? 0), sparse.count ?? 0, indexSize, indexSize);
      if (values && size > 0)
        mark(values.marks, values.start + (sparse.values.byteOffset ?? 0), sparse.count ?? 0, size, size);
    }
  }
  for (const image of listOf(gltf.images)) {
    const view = viewOf(image?.bufferView);
    if (view) view.marks.fill(1, Math.max(0, view.start), Math.min(view.marks.length, view.start + view.length));
  }
  return buffers.map((data, buffer) => {
    if (!data) return 0;
    const marks = used[buffer];
    let unused = 0;
    for (let at = 0; at < data.length;) {
      if (marks[at]) {
        at++;
        continue;
      }
      let end = at;
      while (end < data.length && !marks[end]) end++;
      const run = data.subarray(at, end);
      if (run.length >= 4 || run.some((byte) => byte !== 0)) unused += run.length;
      at = end;
    }
    return unused;
  });
}

/**
 * Checks one image's bytes: metadata and size. Returns problems as text.
 * @param {Buffer} bytes @param {string} name @param {number} limit pixels on the long side (Infinity for none)
 * @param {number} [byteLimit] bytes (Infinity for none)
 */
function checkImageBytes(bytes, name, limit, byteLimit = Infinity) {
  const problems = [];
  const kind = sniff(bytes);
  const findings =
    kind === 'jpeg'
      ? jpegFindings(bytes)
      : kind === 'png'
        ? pngFindings(bytes)
        : kind === 'webp'
          ? webpFindings(bytes)
          : kind === 'avif'
            ? avifFindings(bytes)
            : null;
  if (!findings) return [`${name}: not a JPEG, PNG, WebP or AVIF image`];
  for (const finding of [...new Set(findings)]) problems.push(`${name}: carries metadata: ${finding}`);
  const size = imageSize(bytes);
  if (!size) problems.push(`${name}: size can't be read`);
  else if (Math.max(size.width, size.height) > limit) {
    problems.push(`${name}: ${size.width}×${size.height} px is larger than ${limit} px on its long side`);
  }
  if (bytes.length > byteLimit) {
    problems.push(
      `${name}: ${bytes.length.toLocaleString('en-US')} bytes is more than ${byteLimit / 1000} KB (${byteLimit.toLocaleString('en-US')} bytes)`,
    );
  }
  return problems;
}

/**
 * Checks a glTF model: no metadata (see the top of this file), its packed or embedded texture images pass the image
 * check, and, with limits, it stays within its size and triangle limits.
 * @param {Buffer} bytes @param {string} name
 * @param {{ textureLimit: number, byteLimit: number, triangleLimit: number }} limits
 */
function checkModelBytes(bytes, name, { textureLimit, byteLimit, triangleLimit }) {
  let json;
  let bin = Buffer.alloc(0);
  const fileProblems = [];
  const isGlb = sniff(bytes) === 'glb';
  if (isGlb) {
    if (bytes.length < 12) return [`${name}: .glb file without a header`];
    const stated = bytes.readUInt32LE(8);
    if (stated > bytes.length) return [`${name}: .glb file shorter than its stated length`];
    if (stated < bytes.length) fileProblems.push(`${name}: carries metadata: data after its stated length`);
    let at = 12;
    for (let index = 0; at + 8 <= stated; index++) {
      const length = bytes.readUInt32LE(at);
      const type = bytes.toString('latin1', at + 4, at + 8);
      const body = bytes.subarray(at + 8, Math.min(stated, at + 8 + length));
      if (type === 'JSON' && index === 0) json = body.toString('utf8');
      else if (type === 'BIN\0' && index === 1) bin = body;
      else fileProblems.push(`${name}: carries metadata: extra chunk ${JSON.stringify(type.replace(/\0+$/, ''))}`);
      if (at + 8 + length > stated) fileProblems.push(`${name}: a chunk runs past the stated length`);
      at += 8 + length;
    }
    if (at < stated) fileProblems.push(`${name}: carries metadata: ${stated - at} bytes after the last chunk`);
    if (json === undefined) return [`${name}: .glb file without a JSON chunk`];
  } else {
    json = bytes.toString('utf8');
  }
  let gltf;
  try {
    gltf = JSON.parse(json);
  } catch {
    return [`${name}: the glTF JSON can't be read`];
  }
  if (!isObject(gltf)) return [`${name}: the glTF JSON isn't an object`];
  const problems = gltfMetadata(gltf).map((finding) => `${name}: carries metadata: ${finding}`);
  for (const key of repeatedKeys(json))
    problems.push(`${name}: carries metadata: glTF key written twice in one object: ${key}`);
  for (const key of Object.keys(isObject(gltf.asset) ? gltf.asset : {})) {
    if (key !== 'version' && key !== 'extras' && key !== 'extensions')
      problems.push(`${name}: carries metadata: glTF asset field ${key}`);
  }
  problems.push(...fileProblems);
  // Each buffer's bytes: a .glb file's first buffer is its binary chunk; any other is embedded as a data link.
  const buffers = listOf(gltf.buffers).map((buffer, index) => {
    if (isGlb && index === 0 && buffer?.uri === undefined) return bin;
    const uri = buffer?.uri;
    if (typeof uri === 'string' && /^data:[^,]*;base64,/.test(uri))
      return Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');
    problems.push(
      typeof uri === 'string'
        ? `${name}: buffer ${index} is a separate file, not in the model (${uri})`
        : `${name}: buffer ${index}'s data can't be found`,
    );
    return null;
  });
  for (const [index, unused] of unusedBufferBytes(gltf, buffers).entries()) {
    const where = isGlb && index === 0 && buffers[0] === bin ? 'the binary chunk' : `buffer ${index}`;
    if (unused > 0)
      problems.push(`${name}: carries metadata: ${unused.toLocaleString('en-US')} unused bytes in ${where}`);
  }
  if (bytes.length > byteLimit) {
    problems.push(
      `${name}: ${bytes.length.toLocaleString('en-US')} bytes is more than ${byteLimit / 1000} KB (${byteLimit.toLocaleString('en-US')} bytes)`,
    );
  }
  const triangles = gltfTriangles(gltf);
  if (triangles > triangleLimit) {
    problems.push(
      `${name}: ${triangles.toLocaleString('en-US')} triangles is more than ${triangleLimit.toLocaleString('en-US')}`,
    );
  }
  for (const [index, image] of listOf(gltf.images).entries()) {
    const label = `${name} texture ${index}`;
    let data = null;
    if (!isObject(image)) continue; // already reported as a value glTF doesn't allow
    if (typeof image.bufferView === 'number') {
      const view = listOf(gltf.bufferViews)[image.bufferView];
      const buffer = view && buffers[view.buffer];
      if (buffer) data = buffer.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    } else if (typeof image.uri === 'string' && image.uri.startsWith('data:')) {
      data = Buffer.from(image.uri.slice(image.uri.indexOf(',') + 1), 'base64');
    } else if (typeof image.uri === 'string') {
      problems.push(`${label}: textures must be packed in the file, not a separate file (${image.uri})`);
      continue;
    }
    if (!data) problems.push(`${label}: texture data can't be found`);
    else problems.push(...checkImageBytes(data, label, textureLimit));
  }
  return problems;
}

/**
 * Checks one file of the owner's images or models for metadata and, unless `sizes` is false, size. An image gets the
 * portrait's limit only with `portrait: true`; otherwise the stricter limit for every other image.
 * @param {string} file
 * @param {{ sizes?: boolean, portrait?: boolean }} [options]
 * @returns {string[]} problems as text; empty when the file passes
 */
export function checkFile(file, { sizes = true, portrait = false } = {}) {
  const bytes = readFileSync(file);
  const extension = extname(file).toLowerCase();
  const name = basename(file);
  if (MODEL_TYPES.has(extension)) {
    const limits = sizes
      ? { textureLimit: TEXTURE_LIMIT, byteLimit: MODEL_BYTES, triangleLimit: MODEL_TRIANGLES }
      : { textureLimit: Infinity, byteLimit: Infinity, triangleLimit: Infinity };
    return checkModelBytes(bytes, name, limits);
  }
  if (!IMAGE_TYPES.has(extension))
    return [`${name}: not an allowed type (${[...IMAGE_TYPES, ...MODEL_TYPES].join(', ')})`];
  if (!sizes) return checkImageBytes(bytes, name, Infinity);
  return portrait
    ? checkImageBytes(bytes, name, PORTRAIT_LIMIT)
    : checkImageBytes(bytes, name, IMAGE_LIMIT, IMAGE_BYTES);
}

/** Drops a YAML comment (# outside quotes, at the start or after a space), as the tests' content reader does. */
function stripComment(line) {
  let quote = '';
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quote) {
      if (char === '\\' && quote === '"') index++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '#' && (index === 0 || /\s/.test(line[index - 1] ?? ''))) {
      return line.slice(0, index);
    }
  }
  return line;
}

/**
 * The file the portrait field names, relative to src/assets/personal/, or null when it names none. Reads only the
 * `image:` line of the `portrait:` block in the content file's front matter. Anything it can't read counts as no
 * portrait, which gives every image the stricter limit, so a misread makes the check fail rather than pass. The test
 * compares it with the site's own schema.
 * @param {string} text a content file, such as src/content/profile.md
 * @returns {string | null}
 */
export function portraitFromProfile(text) {
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!front) return null;
  const lines = (front[1] ?? '').split(/\r?\n/).map(stripComment);
  const start = lines.findIndex((line) => /^portrait:\s*$/.test(line));
  if (start < 0) return null;
  let value = null;
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '') continue;
    if (!/^\s/.test(line)) break;
    const entry = line.match(/^\s+image:\s*(.*?)\s*$/);
    if (entry) value = entry[1] ?? '';
  }
  if (value === null) return null;
  const quoted = value.match(/^"(.*)"$|^'(.*)'$/);
  const path = (quoted ? (quoted[1] ?? quoted[2] ?? '') : value).trim();
  if (!path || path.includes('\\') || path.includes('://') || path.startsWith('/')) return null;
  const resolved = posix.normalize(posix.join('src/content', path));
  const folder = `${PERSONAL_FOLDER}/`;
  return resolved.startsWith(folder) && resolved.length > folder.length ? resolved.slice(folder.length) : null;
}

/** The file the portrait field in src/content/profile.md names, relative to src/assets/personal/, or null. */
export function portraitFile() {
  return existsSync(PROFILE_FILE) ? portraitFromProfile(readFileSync(PROFILE_FILE, 'utf8')) : null;
}

/**
 * The images written into a content file's text, as Markdown (![alt](file)) or HTML (<img>, <picture> and the like).
 * The portrait field is the only way an image of the owner may reach a page.
 * @param {string} text
 * @returns {string[]}
 */
export function contentImages(text) {
  return [...text.matchAll(/!\[[^\]]*\]\s*[([][^)\]]*[)\]]?|<(?:img|picture|source|svg|image)\b[^>]*>?/gi)].map(
    (match) => match[0],
  );
}

/**
 * Checks the personal folder: every file listed with the approved fingerprint, matching it, and passing checkFile.
 * `portrait` is the file the portrait field names, relative to the folder (null for none); by default it is read from
 * src/content/profile.md.
 * @param {string} [folder]
 * @param {{ portrait?: string | null }} [options]
 * @returns {{ files: string[], problems: string[] }}
 */
export function checkPersonalFolder(folder = PERSONAL_FOLDER, { portrait = portraitFile() } = {}) {
  const problems = [];
  const approvedPath = join(folder, APPROVED_FILE);
  if (!existsSync(approvedPath)) return { files: [], problems: [`${APPROVED_FILE} is missing from ${folder}`] };
  /** @type {{ files?: { file: string, sha256: string }[] }} */
  let approved;
  try {
    approved = JSON.parse(readFileSync(approvedPath, 'utf8'));
  } catch {
    return { files: [], problems: [`${APPROVED_FILE} can't be read as JSON`] };
  }
  const listed = new Map((approved.files ?? []).map((entry) => [entry.file, entry.sha256]));
  const entries = readdirSync(folder, { recursive: true, withFileTypes: true });
  const pathOf = (entry) => relative(folder, join(entry.parentPath, entry.name)).split('\\').join('/');
  // A link could point at an original elsewhere, which the build would follow, so only plain files are allowed.
  for (const entry of entries.filter((item) => !item.isFile() && !item.isDirectory())) {
    problems.push(`${pathOf(entry)}: not a plain file (links aren't allowed)`);
  }
  const files = entries
    .filter((entry) => entry.isFile())
    .map(pathOf)
    .filter((file) => file !== APPROVED_FILE && !file.endsWith('.gitkeep'))
    .sort();
  for (const file of files) {
    const expected = listed.get(file);
    if (!expected) problems.push(`${file}: not listed in ${APPROVED_FILE}`);
    else if (sha256(readFileSync(join(folder, file))) !== expected)
      problems.push(`${file}: SHA-256 differs from the approved fingerprint`);
    problems.push(...checkFile(join(folder, file), { portrait: file === portrait }));
  }
  for (const file of listed.keys()) {
    if (!files.includes(file)) problems.push(`${file}: listed in ${APPROVED_FILE} but missing`);
  }
  return { files, problems };
}

/**
 * Every image and model in a build folder, checked for metadata. Sizes aren't checked here: the build holds other
 * images too, such as the scene's still images, and the size limits apply to the owner's source files.
 * @param {string} dir
 */
export function checkBuiltFiles(dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        (IMAGE_TYPES.has(extname(entry.name).toLowerCase()) || MODEL_TYPES.has(extname(entry.name).toLowerCase())),
    )
    .map((entry) => join(entry.parentPath, entry.name));
  return {
    files,
    problems: files.flatMap((file) =>
      checkFile(file, { sizes: false }).map((problem) => `${relative(dir, file)}: ${problem}`),
    ),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  if (args[0] === '--check' || args.length === 0) {
    const { files, problems } = checkPersonalFolder();
    console.log(`${files.length} file(s) in ${PERSONAL_FOLDER}.`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(problems.length > 0 ? 1 : 0);
  }
  let failed = false;
  const portrait = portraitFile();
  for (const file of args) {
    const bytes = readFileSync(file);
    const isPortrait = portrait !== null && resolve(file) === resolve(PERSONAL_FOLDER, portrait);
    const problems = checkFile(file, { portrait: isPortrait });
    const size = imageSize(bytes);
    const isModel = MODEL_TYPES.has(extname(file).toLowerCase());
    const limits = isModel
      ? `a model's: ${MODEL_BYTES / 1000} KB, ${MODEL_TRIANGLES.toLocaleString('en-US')} triangles, textures ${TEXTURE_LIMIT} px`
      : isPortrait
        ? `the portrait's: ${PORTRAIT_LIMIT} px`
        : `${IMAGE_LIMIT} px and ${IMAGE_BYTES / 1000} KB`;
    console.log(
      `${file}\n  SHA-256: ${sha256(bytes)}\n  bytes: ${statSync(file).size}${size ? `\n  size: ${size.width}×${size.height} px` : ''}\n  limits: ${limits}`,
    );
    for (const problem of problems) console.log(`  problem: ${problem}`);
    if (problems.length === 0) console.log('  no metadata found, within size');
    failed ||= problems.length > 0;
  }
  process.exit(failed ? 1 : 0);
}
