// Makes the made-up test files for tests/personal-images.spec.ts (AC-48). None is a photo of anyone: the base images
// are a 16 × 16 px grey-green gradient drawn in a browser canvas, or a plain grey-green square saved by sharp, the
// models are a small pyramid (not anyone's head), and every piece of metadata is made up.
// Run from the repo root: node tests/fixtures/personal-images/make-fixtures.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));

// A 16 × 16 px gradient, saved by Chromium's canvas as JPEG (with a colour profile, which is allowed) and as WebP.
const BASE_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABh' +
  'Y3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAAB' +
  'UAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAA' +
  'AAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9Y' +
  'WVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAM' +
  'ZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQ' +
  'FxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgo' +
  'KCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAABQD/' +
  'xAAYEAACAwAAAAAAAAAAAAAAAAAAAwQhMf/EABUBAQEAAAAAAAAAAAAAAAAAAAME/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwD' +
  'AQACEQMRAD8AXjoyhSOjKKOjKE46MoFO/9k=',
  'base64',
);
const BASE_WEBP = Buffer.from(
  'UklGRhoCAABXRUJQVlA4WAoAAAAgAAAADwAADwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABh' +
  'Y3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAAB' +
  'UAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAA' +
  'AAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9Y' +
  'WVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAM' +
  'ZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggLAAAADACAJ0BKhAAEAABQCYllAJ0AR9uobiE' +
  'zm7kAPzSkqMqtLjX097dhGGdYAAA',
  'base64',
);

// A plain 16 × 16 px grey-green square saved by sharp: a progressive JPEG (several scans), an AVIF, and an AVIF with a
// made-up EXIF copyright line.
const BASE_PROGRESSIVE_JPEG = Buffer.from(
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBD' +
  'AQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAQABAD' +
  'ASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAVAQEBAAAAAAAAAAAAAAAAAAACBP/aAAwDAQACEAMQAAABuBP/AP/E' +
  'ABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAQUCH//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAA' +
  'AAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEABj8CH//EABQQAQAAAAAAAAAAAAAAAAAA' +
  'ACD/2gAIAQEAAT8hH//aAAwDAQACAAMAAAAQ9//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Qf//EABQRAQAAAAAAAAAA' +
  'AAAAAAAAAAD/2gAIAQIBAT8Qf//EABQQAQAAAAAAAAAAAAAAAAAAACD/2gAIAQEAAT8QH//Z',
  'base64',
);
const BASE_AVIF = Buffer.from(
  'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAA' +
  'ACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAACEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRt' +
  'AAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAABAAAAAQAAAAEHBpeGkAAAAAAwgICAAAABZp' +
  'cG1hAAAAAAAAAAEAAQOBAgMAAAApbWRhdBIACgg4DP/aQENBpDITGUJjBMAANAAEokw8q7Bg9YPNow==',
  'base64',
);
const EXIF_AVIF = Buffer.from(
  'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAARdtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAA' +
  'ADRpbG9jAAAAAERAAAIAAQAAAAABOwABAAAAAAAAACEAAgAAAAABXAABAAAAAAAAANIAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAA' +
  'AAABAABhdjAxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAA' +
  'ABRpc3BlAAAAAAAAABAAAAAQAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAaaXJlZgAAAAAAAAAOY2Rz' +
  'YwACAAEAAQAAAPttZGF0EgAKCDgM/9pAQ0GkMhMZQmMEwAA0AASiTDyrsGD1g82jAAAABkV4aWYAAElJKgAIAAAABwASAQMAAQAA' +
  'AAEAAAAaAQUAAQAAAGIAAAAbAQUAAQAAAGoAAAAoAQMAAQAAAAIAAAATAgMAAQAAAAEAAACYggIACAAAAHIAAABphwQAAQAAAHoA' +
  'AAAAAAAAOGMAAOgDAAA4YwAA6AMAAG1hZGUtdXAABgAAkAcABAAAADAyMTABkQcABAAAAAECAwAAoAcABAAAADAxMDABoAMAAQAA' +
  'AP//AAACoAQAAQAAABAAAAADoAQAAQAAABAAAAAAAAAA',
  'base64',
);

/** EXIF data (TIFF, little-endian): a made-up camera make and, if `gps`, a made-up GPS position. */
function exif(gps) {
  const tiff = Buffer.alloc(100);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 at 8
  tiff.writeUInt16LE(gps ? 2 : 1, 8);
  // Make (0x010F), ASCII, 8 bytes at 38
  tiff.writeUInt16LE(0x010f, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(8, 14);
  tiff.writeUInt32LE(38, 18);
  if (gps) {
    // GPSInfo (0x8825), LONG, pointer to the GPS IFD at 46
    tiff.writeUInt16LE(0x8825, 22);
    tiff.writeUInt16LE(4, 24);
    tiff.writeUInt32LE(1, 26);
    tiff.writeUInt32LE(46, 30);
  }
  tiff.writeUInt32LE(0, 34); // no next IFD
  tiff.write('TestCam\0', 38, 'latin1');
  // GPS IFD: latitude reference "N" and latitude 1° 2' 3"
  tiff.writeUInt16LE(2, 46);
  tiff.writeUInt16LE(0x0001, 48);
  tiff.writeUInt16LE(2, 50);
  tiff.writeUInt32LE(2, 52);
  tiff.write('N\0', 56, 'latin1');
  tiff.writeUInt16LE(0x0002, 60);
  tiff.writeUInt16LE(5, 62);
  tiff.writeUInt32LE(3, 64);
  tiff.writeUInt32LE(76, 68);
  tiff.writeUInt32LE(0, 72);
  [1, 1, 2, 1, 3, 1].forEach((value, index) => tiff.writeUInt32LE(value, 76 + index * 4));
  return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), gps ? tiff : tiff.subarray(0, 46)]);
}

const XMP = Buffer.from(
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:creator="Made-up test creator"/></rdf:RDF></x:xmpmeta>',
);

/** A JPEG segment: marker, length, body. */
function segment(marker, body) {
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = marker;
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** The base JPEG with `segments` inserted right after its start marker. */
function jpegWith(...segments) {
  return Buffer.concat([BASE_JPEG.subarray(0, 2), ...segments, BASE_JPEG.subarray(2)]);
}

function iptc() {
  const caption = Buffer.from('Made-up test caption', 'latin1');
  const record = Buffer.concat([Buffer.from([0x1c, 0x02, 0x78, 0x00, caption.length]), caption]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(record.length);
  const padding = Buffer.alloc(record.length % 2);
  return Buffer.concat([Buffer.from('Photoshop 3.0\0', 'latin1'), Buffer.from('8BIM', 'latin1'), Buffer.from([0x04, 0x04, 0x00, 0x00]), size, record, padding]);
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A grey PNG of width × height, with `extra` chunks before the image data. `level` 0 stores the pixels uncompressed. */
function png(width, height, extra = [], level = undefined) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height, 150);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    ...extra,
    pngChunk('IDAT', deflateSync(rows, level === undefined ? {} : { level })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The base WebP with EXIF and XMP chunks added, and the extended header's flags set to match. */
function webpWithExifAndXmp() {
  const file = Buffer.concat([BASE_WEBP, webpChunk('EXIF', exif(false).subarray(6)), webpChunk('XMP ', XMP)]);
  if (file.toString('latin1', 12, 16) !== 'VP8X') throw new Error('The base WebP needs an extended header');
  file[20] |= 0x08 | 0x04; // EXIF and XMP flags
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}

/** A WebP chunk: type, length, data and padding. */
function webpChunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

/** The base WebP with `chunks` added and its RIFF size set to match. */
function webpWith(...chunks) {
  const file = Buffer.concat([BASE_WEBP, ...chunks]);
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}

/** A JFIF header (APP0) with a 2 × 2 px thumbnail. */
function jfifWithThumbnail() {
  const header = Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x02, 0x02]);
  return Buffer.concat([header, Buffer.alloc(2 * 2 * 3, 0x80)]);
}

/** An ISO-BMFF box: size, type, data. */
function box(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, data]);
}

/** A binary glTF (.glb) with one packed texture image. */
function glb(texture, mimeType) {
  const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)]);
  const bin = pad(texture, 0);
  const json = pad(
    Buffer.from(
      JSON.stringify({
        asset: { version: '2.0' },
        images: [{ bufferView: 0, mimeType }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: texture.length }],
        buffers: [{ byteLength: bin.length }],
      }),
    ),
    0x20,
  );
  const chunkHead = (length, type) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(length, 0);
    head.write(type, 4, 'latin1');
    return head;
  };
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'latin1');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  return Buffer.concat([header, chunkHead(json.length, 'JSON'), json, chunkHead(bin.length, 'BIN\0'), bin]);
}

/**
 * A binary glTF (.glb) model in the head model's own layout: corner positions, colours and triangles. The pyramid's
 * 4 corners are repeated to make `corners`, and its 4 faces to make `triangles`. `unused` adds bytes to the binary chunk
 * that no buffer view covers, or, with `unusedView`, that a buffer view covers but no accessor reads; `chunks` adds
 * chunks after the binary chunk; `stray` adds bytes after the last chunk that the stated length includes; `attributes`,
 * `primitive`, `accessors`, `buffers` and `fields` add to the mesh's attributes, to its primitive, to the accessors, to
 * the buffers and to the top level of its JSON.
 */
function modelGlb({
  corners = 4,
  triangles = 4,
  unused = Buffer.alloc(0),
  unusedView = false,
  chunks = [],
  stray = Buffer.alloc(0),
  attributes = {},
  primitive = {},
  accessors = [],
  buffers = [],
  fields = {},
} = {}) {
  const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)]);
  const pyramid = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
  const positions = Buffer.from(new Float32Array(Array.from({ length: corners * 3 }, (_, k) => pyramid[k % 12])).buffer);
  const colours = Buffer.alloc(corners * 4, 0xc8);
  const faces = [0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3];
  const indices = Buffer.from(new Uint16Array(Array.from({ length: triangles * 3 }, (_, k) => faces[k % 12])).buffer);
  const used = pad(Buffer.concat([positions, colours, indices]), 0);
  const bin = pad(Buffer.concat([used, unused]), 0);
  const json = pad(
    Buffer.from(
      JSON.stringify({
        asset: { version: '2.0' },
        buffers: [{ byteLength: bin.length }, ...buffers],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: positions.length, byteStride: 12, target: 34962 },
          { buffer: 0, byteOffset: positions.length, byteLength: colours.length, byteStride: 4, target: 34962 },
          { buffer: 0, byteOffset: positions.length + colours.length, byteLength: indices.length, target: 34963 },
          ...(unusedView ? [{ buffer: 0, byteOffset: used.length, byteLength: unused.length }] : []),
        ],
        accessors: [
          { bufferView: 0, componentType: 5126, count: corners, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] },
          { bufferView: 1, componentType: 5121, normalized: true, count: corners, type: 'VEC4' },
          { bufferView: 2, componentType: 5123, count: triangles * 3, type: 'SCALAR' },
          ...accessors,
        ],
        meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1, ...attributes }, indices: 2, mode: 4, ...primitive }] }],
        nodes: [{ mesh: 0 }],
        scenes: [{ nodes: [0] }],
        scene: 0,
        ...fields,
      }),
    ),
    0x20,
  );
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, data]);
  };
  const body = Buffer.concat([chunk('JSON', json), chunk('BIN\0', bin), ...chunks.map(([type, data]) => chunk(type, pad(data, 0))), stray]);
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'latin1');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

/** A glTF (JSON) model with one mesh's worth of structure and `extra` fields merged in. */
function gltfWith(extra) {
  const model = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{}], ...extra };
  return Buffer.from(`${JSON.stringify(model, null, 2)}\n`);
}

const exifGpsJpeg = jpegWith(segment(0xe1, exif(true)));

const files = {
  'clean.jpg': BASE_JPEG,
  'exif-gps.jpg': exifGpsJpeg,
  'xmp.jpg': jpegWith(segment(0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), XMP]))),
  'iptc.jpg': jpegWith(segment(0xed, iptc())),
  'comment.jpg': jpegWith(segment(0xfe, Buffer.from('Made-up test comment', 'latin1'))),
  'text.png': png(8, 8, [pngChunk('tEXt', Buffer.from('Comment\0Made-up test text', 'latin1'))]),
  'exif-xmp.webp': webpWithExifAndXmp(),
  'too-large.png': png(1700, 4),
  // Within the portrait's 1600 px, but over the 512 px that every other image of the owner gets (AC-48, from PR 4).
  'over-512-px.png': png(600, 4),
  // Within 512 px, but over 50 KB (50,000 bytes): plain grey, stored without compression.
  'over-50-kb.png': png(130, 130, [], 0),
  'extras.gltf': Buffer.from(
    `${JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'head', extras: { note: 'Made-up test extras' } }] }, null, 2)}\n`,
  ),
  'texture-exif-gps.glb': glb(exifGpsJpeg, 'image/jpeg'),
  'texture-too-large.glb': glb(png(1100, 4), 'image/png'),
  // Like a phone photo with a second picture: a Multi-Picture Format index in APP2, and after the end of the image a
  // whole second JPEG with its own EXIF and GPS data.
  'mpf-extra-picture.jpg': Buffer.concat([
    jpegWith(segment(0xe2, Buffer.concat([Buffer.from('MPF\0', 'latin1'), Buffer.from('II*\0\x08\0\0\0', 'latin1')]))),
    exifGpsJpeg,
  ]),
  'trailing-data.png': Buffer.concat([png(8, 8), Buffer.from('Made-up hidden data after the end', 'latin1')]),
  'unknown-chunk.png': png(8, 8, [pngChunk('caBX', Buffer.from('Made-up content credentials', 'latin1'))]),
  // A JPEG is read past its image data: a comment between the last scan and the end marker is found.
  'clean-progressive.jpg': BASE_PROGRESSIVE_JPEG,
  'comment-after-image-data.jpg': Buffer.concat([
    BASE_JPEG.subarray(0, -2),
    segment(0xfe, Buffer.from('Made-up comment after the image data', 'latin1')),
    BASE_JPEG.subarray(-2),
  ]),
  'jfif-thumbnail.jpg': jpegWith(segment(0xe0, jfifWithThumbnail())),
  'unknown-chunk.webp': webpWith(webpChunk('META', Buffer.from('Made-up metadata chunk', 'latin1'))),
  'trailing-data.webp': Buffer.concat([BASE_WEBP, Buffer.from('Made-up hidden data after the end', 'latin1')]),
  'clean.avif': BASE_AVIF,
  'exif.avif': EXIF_AVIF,
  'unknown-box.avif': Buffer.concat([BASE_AVIF, box('uuid', Buffer.from('0123456789abcdefMade-up box data', 'latin1'))]),
  'trailing-data.avif': Buffer.concat([BASE_AVIF, Buffer.from('Made-up hidden data after the end', 'latin1')]),
  // Models (from PR 4): one in the head model's layout with nothing else, then one problem each.
  'clean-model.glb': modelGlb(),
  'name.gltf': gltfWith({ nodes: [{ name: 'Made-up node name' }] }),
  'extension.gltf': gltfWith({ extensionsUsed: ['KHR_materials_unlit'], materials: [{ extensions: { KHR_materials_unlit: {} } }] }),
  'xmp.gltf': gltfWith({
    asset: { version: '2.0', extensions: { KHR_xmp_json_ld: { packet: 0 } } },
    extensionsUsed: ['KHR_xmp_json_ld'],
    extensions: { KHR_xmp_json_ld: { packets: [{ '@context': { dc: 'http://purl.org/dc/elements/1.1/' }, 'dc:creator': ['Made-up test creator'] }] } },
  }),
  'asset-field.gltf': gltfWith({ asset: { version: '2.0', generator: 'Made-up test generator', copyright: 'Made-up test copyright' } }),
  'extra-chunk.glb': modelGlb({ chunks: [['XTRA', Buffer.from('Made-up extra chunk', 'latin1')]] }),
  'trailing-data.glb': Buffer.concat([modelGlb(), Buffer.from('Made-up hidden data after the end', 'latin1')]),
  'unused-bytes.glb': modelGlb({ unused: Buffer.from('Made-up hidden data in the binary chunk', 'latin1') }),
  // A buffer view that no accessor reads can hold anything too.
  'unused-buffer-view.glb': modelGlb({ unused: Buffer.from('Made-up hidden data in a buffer view', 'latin1'), unusedView: true }),
  // Fewer than 8 bytes after the last chunk, inside the stated length: too few for a chunk, but still hidden data.
  'stray-bytes.glb': modelGlb({ stray: Buffer.from('Made', 'latin1') }),
  // A field and an attribute that glTF doesn't define; a viewer ignores them, so they can carry anything.
  'unknown-field.glb': modelGlb({ attributes: { _NOTE: 1 }, fields: { note: 'Made-up hidden note' } }),
  // A field glTF defines, but on another object (copyright belongs in asset).
  'field-in-wrong-place.glb': modelGlb({ fields: { copyright: 'Made-up copyright' } }),
  // Values glTF doesn't allow: a version with a note, a note where a list of extensions goes, an attribute that is a note.
  'odd-values.glb': modelGlb({
    attributes: { TEXCOORD_0: { note: 'Made-up note' } },
    fields: { asset: { version: '2.0 Made-up note' }, extensionsUsed: 'Made-up note' },
  }),
  // A key written twice: a reader keeps only the last, so the first asset's copyright goes unseen.
  'repeated-key.gltf': Buffer.from('{"asset":{"version":"2.0","copyright":"Made-up copyright"},"asset":{"version":"2.0"}}\n'),
  // An accessor that reads the extra bytes, but that no mesh uses.
  'unread-accessor.glb': modelGlb({
    unused: Buffer.from('Made-up hidden data behind an accessor', 'latin1'),
    unusedView: true,
    accessors: [{ bufferView: 3, componentType: 5121, count: 38, type: 'SCALAR' }],
  }),
  // A second buffer embedded as a data link, that nothing reads.
  'second-buffer.glb': modelGlb({
    buffers: [{ uri: `data:application/octet-stream;base64,${Buffer.from('Made-up hidden data in a second buffer').toString('base64')}`, byteLength: 38 }],
  }),
  // A buffer in a separate file, which the check can't see.
  'buffer-file.gltf': gltfWith({ buffers: [{ uri: 'made-up.bin', byteLength: 4 }] }),
  // Morph targets name standard attributes: nothing to report.
  'morph-targets.glb': modelGlb({ primitive: { targets: [{ POSITION: 0 }] } }),
  // Over 100 KB (100,000 bytes) with few triangles: 6,300 corners of 16 bytes each.
  'over-100-kb.glb': modelGlb({ corners: 6300 }),
  // Over 8,000 triangles, within 100 KB.
  'over-8000-triangles.glb': modelGlb({ triangles: 8001 }),
};

// The binary chunk says it is 4 bytes longer than the file has room for.
const chunkPastEnd = modelGlb();
const binAt = 12 + 8 + chunkPastEnd.readUInt32LE(12);
chunkPastEnd.writeUInt32LE(chunkPastEnd.readUInt32LE(binAt) + 4, binAt);
files['chunk-past-end.glb'] = chunkPastEnd;

for (const [name, bytes] of Object.entries(files)) writeFileSync(join(here, name), bytes);
console.log(`Wrote ${Object.keys(files).length} files to ${here}`);
