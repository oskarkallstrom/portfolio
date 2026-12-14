// AC-48: images and models of the owner are approved, small and carry no metadata, in the repo and in the build.
// The checker's own test uses made-up files in tests/fixtures/personal-images/ (none is a photo of anyone;
// make-fixtures.mjs there makes them).
import { expect, test } from '@playwright/test';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  checkBuiltFiles,
  checkFile,
  checkPersonalFolder,
  contentImages,
  MODEL_BYTES,
  MODEL_TRIANGLES,
  portraitFromProfile,
  sha256,
} from '../scripts/personal-images.mjs';
import { loadProfile } from './helpers';
import { isInPersonalFolder } from '../src/lib/schemas';
import { MODEL_LIMITS } from '../src/scene/head';

const FIXTURES = 'tests/fixtures/personal-images';

test('personal images are approved, small and carry no metadata', () => {
  const folder = checkPersonalFolder();
  expect(folder.problems, `src/assets/personal/ (${folder.files.length} file(s))`).toEqual([]);

  // The checker gives 1600 px to the file the portrait field names, read the same way as the site's own schema reads it.
  const portrait = loadProfile().portrait?.image ?? '';
  expect(
    portraitFromProfile(readFileSync('src/content/profile.md', 'utf8')),
    'the portrait field, as the checker reads it',
  ).toBe(portrait ? portrait.replace(/^\.\.\/assets\/personal\//, '') : null);

  // The schema takes a portrait only from that folder (tested in full in content-schema.spec.ts).
  expect(isInPersonalFolder('../assets/personal/portrait.webp')).toBe(true);
  expect(isInPersonalFolder('../assets/portrait.webp')).toBe(false);

  // The scene takes images and models only from that folder: every image or model file its code names is in
  // src/assets/personal/ (the head model, through src/scene/head-url.ts).
  const sceneImages = readdirSync('src/scene')
    .filter((name) => name.endsWith('.ts'))
    .flatMap((name) =>
      [
        ...readFileSync(join('src/scene', name), 'utf8').matchAll(
          /['"`]([^'"`]*\.(?:\{[^}]*\}|webp|avif|jpe?g|png|gif|svg|glb|gltf)(?:\?[^'"`]*)?)['"`]/gi,
        ),
      ].map((match) => `${name}: ${match[1]}`),
    );
  expect(sceneImages, 'image and model files the scene names').toEqual(['head-url.ts: ../assets/personal/head.glb']);
  // The checker holds a model to the same limits as the scene's reader.
  expect({ bytes: MODEL_BYTES, triangles: MODEL_TRIANGLES }, "the checker's and the reader's model limits").toEqual(
    MODEL_LIMITS,
  );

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
    // Every image other than the portrait: at most 512 px on its long side and 50 KB, whatever its name (from PR 4).
    'too-large.png': ['too-large.png: 1700×4 px is larger than 512 px on its long side'],
    'over-512-px.png': ['over-512-px.png: 600×4 px is larger than 512 px on its long side'],
    'over-50-kb.png': ['over-50-kb.png: 50,898 bytes is more than 50 KB (50,000 bytes)'],
    'extras.gltf': [
      'extras.gltf: carries metadata: glTF name at nodes[0].name',
      'extras.gltf: carries metadata: glTF extras at nodes[0].extras',
    ],
    'texture-exif-gps.glb': [
      'texture-exif-gps.glb texture 0: carries metadata: EXIF',
      'texture-exif-gps.glb texture 0: carries metadata: GPS',
    ],
    // A model's packed textures: at most 512 px (from PR 4).
    'texture-too-large.glb': ['texture-too-large.glb texture 0: 1100×4 px is larger than 512 px on its long side'],
    // Models (from PR 4): names, extensions (XMP data among them), `asset` fields, extra chunks, data after the stated
    // length, unused bytes, and the limits of 100 KB and 8,000 triangles.
    'clean-model.glb': [],
    'name.gltf': ['name.gltf: carries metadata: glTF name at nodes[0].name'],
    'extension.gltf': [
      'extension.gltf: carries metadata: glTF extensions listed in extensionsUsed: KHR_materials_unlit',
      'extension.gltf: carries metadata: glTF extension at materials[0].extensions.KHR_materials_unlit',
    ],
    'xmp.gltf': [
      'xmp.gltf: carries metadata: XMP (KHR_xmp_json_ld) at asset.extensions.KHR_xmp_json_ld',
      'xmp.gltf: carries metadata: glTF extensions listed in extensionsUsed: KHR_xmp_json_ld',
      'xmp.gltf: carries metadata: XMP (KHR_xmp_json_ld) at extensions.KHR_xmp_json_ld',
    ],
    'asset-field.gltf': [
      'asset-field.gltf: carries metadata: glTF asset field generator',
      'asset-field.gltf: carries metadata: glTF asset field copyright',
    ],
    'extra-chunk.glb': ['extra-chunk.glb: carries metadata: extra chunk "XTRA"'],
    'trailing-data.glb': ['trailing-data.glb: carries metadata: data after its stated length'],
    'unused-bytes.glb': ['unused-bytes.glb: carries metadata: 40 unused bytes in the binary chunk'],
    'unused-buffer-view.glb': ['unused-buffer-view.glb: carries metadata: 36 unused bytes in the binary chunk'],
    'stray-bytes.glb': ['stray-bytes.glb: carries metadata: 4 bytes after the last chunk'],
    'unknown-field.glb': [
      'unknown-field.glb: carries metadata: glTF attribute not in the glTF standard at meshes[0].primitives[0].attributes._NOTE',
      'unknown-field.glb: carries metadata: glTF field not in the glTF standard at note',
    ],
    'field-in-wrong-place.glb': [
      'field-in-wrong-place.glb: carries metadata: glTF field not in the glTF standard at copyright',
    ],
    'odd-values.glb': [
      'odd-values.glb: carries metadata: glTF value not in the glTF standard at asset.version',
      'odd-values.glb: carries metadata: glTF value not in the glTF standard at meshes[0].primitives[0].attributes.TEXCOORD_0',
      'odd-values.glb: carries metadata: glTF extensions listed in extensionsUsed: Made-up note',
    ],
    'repeated-key.gltf': ['repeated-key.gltf: carries metadata: glTF key written twice in one object: asset'],
    'unread-accessor.glb': ['unread-accessor.glb: carries metadata: 40 unused bytes in the binary chunk'],
    'second-buffer.glb': ['second-buffer.glb: carries metadata: 38 unused bytes in buffer 1'],
    'buffer-file.gltf': ['buffer-file.gltf: buffer 0 is a separate file, not in the model (made-up.bin)'],
    'morph-targets.glb': [],
    'chunk-past-end.glb': ['chunk-past-end.glb: a chunk runs past the stated length'],
    'over-100-kb.glb': ['over-100-kb.glb: 101,556 bytes is more than 100 KB (100,000 bytes)'],
    'over-8000-triangles.glb': ['over-8000-triangles.glb: 8,001 triangles is more than 8,000'],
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
  // The file the portrait field names: at most 1600 px on its long side, with no limit on bytes. Metadata is checked
  // the same way.
  const asPortrait: Record<string, string[]> = {
    'too-large.png': ['too-large.png: 1700×4 px is larger than 1600 px on its long side'],
    'over-512-px.png': [],
    'over-50-kb.png': [],
    'clean.jpg': [],
    'exif-gps.jpg': ['exif-gps.jpg: carries metadata: EXIF', 'exif-gps.jpg: carries metadata: GPS'],
  };
  for (const [file, problems] of Object.entries(asPortrait)) {
    expect(checkFile(join(FIXTURES, file), { portrait: true }), `${file} as the portrait`).toEqual(problems);
  }

  // The portrait field, read from made-up content files.
  const profile = (portraitBlock: string) =>
    `---\nname: "Made-up Name"\n${portraitBlock}\nemail: ""\n---\n\nMade-up bio.\n`;
  expect(portraitFromProfile(profile('portrait:\n  image: "../assets/personal/me.webp"\n  alt: "Made-up alt"'))).toBe(
    'me.webp',
  );
  expect(
    portraitFromProfile(
      profile("portrait:\n  alt: 'Made-up alt'\n  image: '../assets/personal/sub/me.jpg' # a comment"),
    ),
  ).toBe('sub/me.jpg');
  expect(portraitFromProfile(profile('portrait:\n  image: ""\n  alt: ""')), 'an empty field').toBe(null);
  expect(
    portraitFromProfile(profile('portrait:\n  # image: "../assets/personal/me.webp"\n  alt: ""')),
    'a commented-out field',
  ).toBe(null);
  expect(portraitFromProfile(profile('')), 'no portrait block').toBe(null);
  expect(portraitFromProfile(profile('portrait:\n  image: "../assets/me.webp"')), 'outside the personal folder').toBe(
    null,
  );
  expect(
    portraitFromProfile(profile('cover:\n  image: "../assets/personal/me.webp"')),
    'an image field in another block',
  ).toBe(null);
  expect(
    portraitFromProfile('No front matter.\nportrait:\n  image: "../assets/personal/me.webp"'),
    'outside the front matter',
  ).toBe(null);

  // Images written into a content file's text (made-up text).
  expect(contentImages('A bio with ![Me at work](../assets/me.jpg) inside.')).toEqual([
    '![Me at work](../assets/me.jpg)',
  ]);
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
    expect(checkPersonalFolder(folder).problems, 'a file missing from the list').toEqual([
      'portrait.jpg: not listed in approved.json',
    ]);

    approve([{ file: 'portrait.jpg', sha256: fingerprint }]);
    expect(checkPersonalFolder(folder).problems, 'an approved, clean file').toEqual([]);

    // The size limit follows the portrait field, never the file's name (AC-48).
    const sized = join(dir, 'sized');
    mkdirSync(sized);
    copyFileSync(join(FIXTURES, 'over-512-px.png'), join(sized, 'portrait.png'));
    copyFileSync(join(FIXTURES, 'over-50-kb.png'), join(sized, 'me.png'));
    const list = ['portrait.png', 'me.png'].map((file) => ({ file, sha256: sha256(readFileSync(join(sized, file))) }));
    writeFileSync(join(sized, 'approved.json'), JSON.stringify({ files: list }));
    expect(
      checkPersonalFolder(sized, { portrait: 'portrait.png' }).problems,
      'the portrait field names portrait.png',
    ).toEqual(['me.png: 50,898 bytes is more than 50 KB (50,000 bytes)']);
    expect(checkPersonalFolder(sized, { portrait: 'me.png' }).problems, 'the portrait field names me.png').toEqual([
      'portrait.png: 600×4 px is larger than 512 px on its long side',
    ]);
    expect(checkPersonalFolder(sized, { portrait: null }).problems, 'no portrait set').toEqual([
      'me.png: 50,898 bytes is more than 50 KB (50,000 bytes)',
      'portrait.png: 600×4 px is larger than 512 px on its long side',
    ]);

    // A model gets a model's limits in the folder, whatever its name.
    const models = join(dir, 'models');
    mkdirSync(models);
    copyFileSync(join(FIXTURES, 'over-8000-triangles.glb'), join(models, 'head.glb'));
    copyFileSync(join(FIXTURES, 'clean-model.glb'), join(models, 'other.glb'));
    writeFileSync(
      join(models, 'approved.json'),
      JSON.stringify({
        files: ['head.glb', 'other.glb'].map((file) => ({ file, sha256: sha256(readFileSync(join(models, file))) })),
      }),
    );
    expect(checkPersonalFolder(models, { portrait: null }).problems, 'a model over its triangle limit').toEqual([
      'head.glb: 8,001 triangles is more than 8,000',
    ]);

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
    copyFileSync(join(FIXTURES, 'over-100-kb.glb'), join(build, '_astro', 'large.glb'));
    expect(checkBuiltFiles(build).problems, "a model's limits apply to the source files only").toEqual([]);
    rmSync(join(build, '_astro', 'large.glb'));
    copyFileSync(join(FIXTURES, 'texture-exif-gps.glb'), join(build, '_astro', 'model.glb'));
    expect(checkBuiltFiles(build).problems).toEqual([
      join('_astro', 'model.glb') + ': model.glb texture 0: carries metadata: EXIF',
      join('_astro', 'model.glb') + ': model.glb texture 0: carries metadata: GPS',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
