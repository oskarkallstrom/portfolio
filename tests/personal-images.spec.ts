// AC-48: images and models of the owner are approved, small and carry no metadata, in the repo and in the build.
// The checker's own test uses made-up files in tests/fixtures/personal-images/ (none is a photo of anyone;
// make-fixtures.mjs there makes them).
import { expect, test } from '@playwright/test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkBuiltFiles, checkFile, checkPersonalFolder, contentImages, sha256 } from '../scripts/personal-images.mjs';
import { isInPersonalFolder } from '../src/lib/schemas';

const FIXTURES = 'tests/fixtures/personal-images';

test('personal images are approved, small and carry no metadata', () => {
  const folder = checkPersonalFolder();
  expect(folder.problems, `src/assets/personal/ (${folder.files.length} file(s))`).toEqual([]);

  // The schema takes a portrait only from that folder (tested in full in content-schema.spec.ts).
  expect(isInPersonalFolder('../assets/personal/portrait.webp')).toBe(true);
  expect(isInPersonalFolder('../assets/portrait.webp')).toBe(false);

  // The portrait field is the only way into the pages: the content files' text holds no images of its own.
  for (const file of readdirSync('src/content').filter((name) => name.endsWith('.md'))) {
    expect(contentImages(readFileSync(join('src/content', file), 'utf8')), `images in ${file}`).toEqual([]);
  }

  // The built copies: every image and model in dist/.
  const built = checkBuiltFiles('dist');
  expect(built.problems, `${built.files.length} image(s) and model(s) in dist/`).toEqual([]);
});

test('checker rejects files with metadata, unlisted files and changed files', () => {
  test.slow();

  const expected: Record<string, string[]> = {
    'clean.jpg': [],
    'exif-gps.jpg': ['exif-gps.jpg: carries metadata: EXIF', 'exif-gps.jpg: carries metadata: GPS'],
    'xmp.jpg': ['xmp.jpg: carries metadata: XMP'],
    'iptc.jpg': ['iptc.jpg: carries metadata: IPTC'],
    'comment.jpg': ['comment.jpg: carries metadata: comment'],
    'text.png': ['text.png: carries metadata: text (tEXt)'],
    'exif-xmp.webp': ['exif-xmp.webp: carries metadata: EXIF', 'exif-xmp.webp: carries metadata: XMP'],
    'too-large.png': ['too-large.png: 1700×4 px is larger than 1600 px on its long side'],
    'extras.gltf': ['extras.gltf: carries metadata: glTF extras at nodes[0].extras'],
    'texture-exif-gps.glb': ['texture-exif-gps.glb texture 0: carries metadata: EXIF', 'texture-exif-gps.glb texture 0: carries metadata: GPS'],
    'texture-too-large.glb': ['texture-too-large.glb texture 0: 1100×4 px is larger than 1024 px on its long side'],
    'mpf-extra-picture.jpg': [
      'mpf-extra-picture.jpg: carries metadata: APP2 segment (not a colour profile)',
      'mpf-extra-picture.jpg: carries metadata: data after the end of the image',
    ],
    'trailing-data.png': ['trailing-data.png: carries metadata: data after the end of the image'],
    'unknown-chunk.png': ['unknown-chunk.png: carries metadata: chunk caBX'],
    'clean-progressive.jpg': [],
    'comment-after-image-data.jpg': ['comment-after-image-data.jpg: carries metadata: comment'],
    'jfif-thumbnail.jpg': ['jfif-thumbnail.jpg: carries metadata: thumbnail (APP0)'],
    'unknown-chunk.webp': ['unknown-chunk.webp: carries metadata: chunk META'],
    'trailing-data.webp': ['trailing-data.webp: carries metadata: data after the end of the image'],
    'clean.avif': [],
    'exif.avif': ['exif.avif: carries metadata: EXIF'],
    'unknown-box.avif': ['unknown-box.avif: carries metadata: box uuid'],
    'trailing-data.avif': ['trailing-data.avif: carries metadata: data after the end of the image'],
  };
  for (const [file, problems] of Object.entries(expected)) {
    expect(checkFile(join(FIXTURES, file)), file).toEqual(problems);
  }

  // Images written into a content file's text (made-up text).
  expect(contentImages('A bio with ![Me at work](../assets/me.jpg) inside.')).toEqual(['![Me at work](../assets/me.jpg)']);
  expect(contentImages('A bio with ![Me][photo] as a reference.')).toEqual(['![Me][photo]']);
  expect(contentImages('Text <img src="me.jpg" alt="Me"> and <picture><source srcset="me.webp"></picture>.')).toEqual([
    '<img src="me.jpg" alt="Me">',
    '<picture>',
    '<source srcset="me.webp">',
  ]);
  expect(contentImages('A plain bio [with a link](https://example.com) and an exclamation! [note]')).toEqual([]);

  const dir = mkdtempSync(join(tmpdir(), 'personal-'));
  try {
    const folder = join(dir, 'personal');
    mkdirSync(folder);
    const approve = (files: { file: string; sha256: string }[]) =>
      writeFileSync(join(folder, 'approved.json'), JSON.stringify({ files }));
    copyFileSync(join(FIXTURES, 'clean.jpg'), join(folder, 'portrait.jpg'));
    const fingerprint = sha256(readFileSync(join(folder, 'portrait.jpg')));

    approve([]);
    expect(checkPersonalFolder(folder).problems, 'a file missing from the list').toEqual(['portrait.jpg: not listed in approved.json']);

    approve([{ file: 'portrait.jpg', sha256: fingerprint }]);
    expect(checkPersonalFolder(folder).problems, 'an approved, clean file').toEqual([]);

    const changed = readFileSync(join(folder, 'portrait.jpg'));
    changed[changed.length - 3] = (changed[changed.length - 3] ?? 0) ^ 0xff;
    writeFileSync(join(folder, 'portrait.jpg'), changed);
    expect(checkPersonalFolder(folder).problems, 'a file changed after approval').toEqual([
      'portrait.jpg: SHA-256 differs from the approved fingerprint',
    ]);

    copyFileSync(join(FIXTURES, 'exif-gps.jpg'), join(folder, 'portrait.jpg'));
    approve([{ file: 'portrait.jpg', sha256: sha256(readFileSync(join(folder, 'portrait.jpg'))) }]);
    expect(checkPersonalFolder(folder).problems, 'an approved file with metadata').toEqual([
      'portrait.jpg: carries metadata: EXIF',
      'portrait.jpg: carries metadata: GPS',
    ]);

    rmSync(join(folder, 'portrait.jpg'));
    writeFileSync(join(folder, 'original.heic'), 'not an allowed type');
    approve([{ file: 'portrait.jpg', sha256: fingerprint }]);
    expect(checkPersonalFolder(folder).problems, 'an unknown file type, and a listed file that is gone').toEqual([
      'original.heic: not listed in approved.json',
      'original.heic: not an allowed type (.jpg, .jpeg, .png, .webp, .avif, .glb, .gltf)',
      'portrait.jpg: listed in approved.json but missing',
    ]);

    // A link could point at an original elsewhere, which the build would follow.
    rmSync(join(folder, 'original.heic'));
    symlinkSync(resolve(FIXTURES, 'clean.jpg'), join(folder, 'linked.jpg'));
    approve([]);
    expect(checkPersonalFolder(folder).problems, 'a link instead of a file').toEqual([
      "linked.jpg: not a plain file (links aren't allowed)",
    ]);

    rmSync(join(folder, 'approved.json'));
    expect(checkPersonalFolder(folder).problems).toEqual([`approved.json is missing from ${folder}`]);

    // The build check looks in every folder of the build.
    const build = join(dir, 'dist');
    mkdirSync(join(build, '_astro'), { recursive: true });
    copyFileSync(join(FIXTURES, 'clean.jpg'), join(build, '_astro', 'clean.jpg'));
    expect(checkBuiltFiles(build).problems).toEqual([]);
    // Sizes apply to the owner's source files only; the build also holds other, larger images.
    copyFileSync(join(FIXTURES, 'too-large.png'), join(build, '_astro', 'background.png'));
    expect(checkBuiltFiles(build).problems).toEqual([]);
    copyFileSync(join(FIXTURES, 'texture-exif-gps.glb'), join(build, '_astro', 'head.glb'));
    expect(checkBuiltFiles(build).problems).toEqual([
      join('_astro', 'head.glb') + ': head.glb texture 0: carries metadata: EXIF',
      join('_astro', 'head.glb') + ': head.glb texture 0: carries metadata: GPS',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
