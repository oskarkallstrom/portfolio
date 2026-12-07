// Makes the made-up test files for tests/personal-images.spec.ts (AC-48). None is a photo of anyone: the base images
// are a 16 × 16 px grey-green gradient drawn in a browser canvas, and every piece of metadata is made up.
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

/** A grey PNG of width × height, with `extra` chunks before the image data. */
function png(width, height, extra = []) {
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
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The base WebP with EXIF and XMP chunks added, and the extended header's flags set to match. */
function webpWithExifAndXmp() {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const file = Buffer.concat([BASE_WEBP, chunk('EXIF', exif(false).subarray(6)), chunk('XMP ', XMP)]);
  if (file.toString('latin1', 12, 16) !== 'VP8X') throw new Error('The base WebP needs an extended header');
  file[20] |= 0x08 | 0x04; // EXIF and XMP flags
  file.writeUInt32LE(file.length - 8, 4);
  return file;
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
};

for (const [name, bytes] of Object.entries(files)) writeFileSync(join(here, name), bytes);
console.log(`Wrote ${Object.keys(files).length} files to ${here}`);
