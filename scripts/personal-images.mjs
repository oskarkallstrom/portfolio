// Checks images and 3D models of the owner (SPEC.md, "Personal images and models", AC-48), in plain Node:
// - every file in src/assets/personal/ is listed in approved.json with the SHA-256 the owner approved, and matches it;
// - no file carries metadata: EXIF (and GPS), XMP, IPTC, comments, PNG text chunks, or glTF `extras`,
//   also in the texture images packed inside a .glb file;
// - images stay within their size limit: 1600 px on the long side, 1024 px for a 3D model's textures.
//
// Show a file's fingerprint, size and any metadata before approving it:
//   node scripts/personal-images.mjs <file>...
// Check the folder (what the test does):
//   node scripts/personal-images.mjs --check
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PERSONAL_FOLDER = 'src/assets/personal';
export const APPROVED_FILE = 'approved.json';
export const IMAGE_LIMIT = 1600;
export const TEXTURE_LIMIT = 1024;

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

/** @param {Buffer} bytes */
function jpegFindings(bytes) {
  const found = [];
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) break;
    const marker = bytes[at + 1];
    if (marker === 0xd9 || marker === 0xda) break; // end of image, or start of the image data
    if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += marker === 0xff ? 1 : 2;
      continue;
    }
    const length = bytes.readUInt16BE(at + 2);
    const body = bytes.subarray(at + 4, at + 2 + length);
    if (marker === 0xe1 && body.toString('latin1', 0, 6) === 'Exif\0\0') found.push(...exifFindings(body));
    else if (marker === 0xe1 && body.toString('latin1', 0, 28) === 'http://ns.adobe.com/xap/1.0/') found.push('XMP');
    else if (marker === 0xe1 && body.toString('latin1', 0, 35) === 'http://ns.adobe.com/xmp/extension/') found.push('XMP');
    else if (marker === 0xed) found.push('IPTC');
    else if (marker === 0xfe) found.push('comment');
    // APP0 (JFIF), APP2 (colour profile) and APP14 (Adobe colour transform) describe how to draw the image; any other
    // application segment can carry data about the photo, so it counts as metadata.
    else if (marker >= 0xe0 && marker <= 0xef && ![0xe0, 0xe2, 0xee].includes(marker)) found.push(`APP${marker - 0xe0} segment`);
    at += 2 + length;
  }
  return found;
}

/** @param {Buffer} bytes */
function pngFindings(bytes) {
  const found = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'eXIf') found.push(...exifFindings(body));
    else if (type === 'iTXt' && body.toString('latin1', 0, 17) === 'XML:com.adobe.xmp') found.push('XMP');
    else if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') found.push(`text (${type})`);
    else if (type === 'tIME') found.push('time (tIME)');
    if (type === 'IEND') break;
    at += 12 + length;
  }
  return found;
}

/** @param {Buffer} bytes */
function webpFindings(bytes) {
  const found = [];
  let at = 12;
  while (at + 8 <= bytes.length) {
    const type = bytes.toString('latin1', at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'EXIF') found.push(...exifFindings(body));
    else if (type === 'XMP ') found.push('XMP');
    at += 8 + length + (length % 2);
  }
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
      const skip = type === 'iinf' ? (body[0] === 0 ? 6 : 8) : containers[/** @type {keyof typeof containers} */ (type)];
      walkBoxes(body.subarray(skip), visit);
    }
    at += size;
  }
}

/** @param {Buffer} bytes */
function avifFindings(bytes) {
  const found = [];
  walkBoxes(bytes, (type, body) => {
    if (type !== 'infe' || body[0] < 2) return;
    const itemType = body.toString('latin1', body[0] === 2 ? 8 : 10, body[0] === 2 ? 12 : 14);
    if (itemType === 'Exif') found.push('EXIF');
    if (itemType === 'mime' && body.includes('application/rdf+xml')) found.push('XMP');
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

/** Every key path named `extras` in a glTF JSON value. */
function extrasPaths(value, path = '') {
  if (Array.isArray(value)) return value.flatMap((item, index) => extrasPaths(item, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => [
      ...(key === 'extras' ? [`${path}.extras`.replace(/^\./, '')] : []),
      ...extrasPaths(item, `${path}.${key}`),
    ]);
  }
  return [];
}

/**
 * Checks one image's bytes: metadata and size. Returns problems as text.
 * @param {Buffer} bytes @param {string} name @param {number} limit
 */
function checkImageBytes(bytes, name, limit) {
  const problems = [];
  const kind = sniff(bytes);
  const findings =
    kind === 'jpeg' ? jpegFindings(bytes) : kind === 'png' ? pngFindings(bytes) : kind === 'webp' ? webpFindings(bytes) : kind === 'avif' ? avifFindings(bytes) : null;
  if (!findings) return [`${name}: not a JPEG, PNG, WebP or AVIF image`];
  for (const finding of [...new Set(findings)]) problems.push(`${name}: carries metadata: ${finding}`);
  const size = imageSize(bytes);
  if (!size) problems.push(`${name}: size can't be read`);
  else if (Math.max(size.width, size.height) > limit) {
    problems.push(`${name}: ${size.width}×${size.height} px is larger than ${limit} px on its long side`);
  }
  return problems;
}

/**
 * Checks a glTF model: no `extras`, and its packed or embedded texture images pass the image check.
 * @param {Buffer} bytes @param {string} name
 */
function checkModelBytes(bytes, name) {
  let json;
  let bin = Buffer.alloc(0);
  if (sniff(bytes) === 'glb') {
    let at = 12;
    while (at + 8 <= bytes.length) {
      const length = bytes.readUInt32LE(at);
      const type = bytes.toString('latin1', at + 4, at + 8);
      const body = bytes.subarray(at + 8, at + 8 + length);
      if (type === 'JSON') json = body.toString('utf8');
      else if (type === 'BIN\0') bin = body;
      at += 8 + length;
    }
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
  const problems = extrasPaths(gltf).map((path) => `${name}: carries metadata: glTF extras at ${path}`);
  for (const [index, image] of (gltf.images ?? []).entries()) {
    const label = `${name} texture ${index}`;
    let data = null;
    if (typeof image.bufferView === 'number') {
      const view = gltf.bufferViews?.[image.bufferView];
      if (view && view.buffer === 0) data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    } else if (typeof image.uri === 'string' && image.uri.startsWith('data:')) {
      data = Buffer.from(image.uri.slice(image.uri.indexOf(',') + 1), 'base64');
    } else if (typeof image.uri === 'string') {
      problems.push(`${label}: textures must be packed in the file, not a separate file (${image.uri})`);
      continue;
    }
    if (!data) problems.push(`${label}: texture data can't be found`);
    else problems.push(...checkImageBytes(data, label, TEXTURE_LIMIT));
  }
  return problems;
}

/**
 * Checks one file of the owner's images or models for metadata and size.
 * @param {string} file
 * @returns {string[]} problems as text; empty when the file passes
 */
export function checkFile(file) {
  const bytes = readFileSync(file);
  const extension = extname(file).toLowerCase();
  const name = basename(file);
  if (MODEL_TYPES.has(extension)) return checkModelBytes(bytes, name);
  if (IMAGE_TYPES.has(extension)) return checkImageBytes(bytes, name, IMAGE_LIMIT);
  return [`${name}: not an allowed type (${[...IMAGE_TYPES, ...MODEL_TYPES].join(', ')})`];
}

/**
 * Checks the personal folder: every file listed with the approved fingerprint, matching it, and passing checkFile.
 * @param {string} [folder]
 * @returns {{ files: string[], problems: string[] }}
 */
export function checkPersonalFolder(folder = PERSONAL_FOLDER) {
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
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split('\\').join('/'))
    .filter((file) => file !== APPROVED_FILE && !file.endsWith('.gitkeep'))
    .sort();
  for (const file of files) {
    const expected = listed.get(file);
    if (!expected) problems.push(`${file}: not listed in ${APPROVED_FILE}`);
    else if (sha256(readFileSync(join(folder, file))) !== expected) problems.push(`${file}: SHA-256 differs from the approved fingerprint`);
    problems.push(...checkFile(join(folder, file)));
  }
  for (const file of listed.keys()) {
    if (!files.includes(file)) problems.push(`${file}: listed in ${APPROVED_FILE} but missing`);
  }
  return { files, problems };
}

/**
 * Every image and model in a build folder, checked for metadata (and size).
 * @param {string} dir
 */
export function checkBuiltFiles(dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && (IMAGE_TYPES.has(extname(entry.name).toLowerCase()) || MODEL_TYPES.has(extname(entry.name).toLowerCase())))
    .map((entry) => join(entry.parentPath, entry.name));
  return { files, problems: files.flatMap((file) => checkFile(file).map((problem) => `${relative(dir, file)}: ${problem}`)) };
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
  for (const file of args) {
    const bytes = readFileSync(file);
    const problems = checkFile(file);
    const size = imageSize(bytes);
    console.log(`${file}\n  SHA-256: ${sha256(bytes)}\n  bytes: ${statSync(file).size}${size ? `\n  size: ${size.width}×${size.height} px` : ''}`);
    for (const problem of problems) console.log(`  problem: ${problem}`);
    if (problems.length === 0) console.log('  no metadata found, within size');
    failed ||= problems.length > 0;
  }
  process.exit(failed ? 1 : 0);
}
