// Builds the live scene (src/scene/main.ts) as its own file in the client build, and tells About's inline loader
// (src/components/SceneLoader.astro) its address. Astro would otherwise only bundle a script that the page itself
// loads with <script src>, and AC-3 allows About only inline scripts. Astro builds the client files before it renders
// the pages, in the same process, so the file name is handed over through a global.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SCENE_MAIN = fileURLToPath(new URL('../src/scene/main.ts', import.meta.url));
const KEY = Symbol.for('portfolio.sceneEntry');

/** The built scene file's address, such as /_astro/scene.Ab12Cd34.js. Throws if the build hasn't made it. */
export function sceneEntryUrl() {
  const file = /** @type {string | undefined} */ (/** @type {any} */ (globalThis)[KEY]);
  if (!file)
    throw new Error('scene-entry: the scene file was not built (is the sceneEntry integration in astro.config.mjs?)');
  return `/${file}`;
}

/** @returns {import('astro').AstroIntegration} */
export function sceneEntry() {
  /** @type {string | undefined} */
  let reference;
  return {
    name: 'scene-entry',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'scene-entry',
                apply: 'build',
                applyToEnvironment: (environment) => environment.name === 'client',
                buildStart() {
                  reference = this.emitFile({ type: 'chunk', id: SCENE_MAIN, name: 'scene' });
                },
                generateBundle() {
                  if (reference) /** @type {any} */ (globalThis)[KEY] = this.getFileName(reference);
                },
              },
            ],
          },
        });
      },
      'astro:build:done': ({ dir }) => {
        const file = /** @type {any} */ (globalThis)[KEY];
        if (!file || !existsSync(fileURLToPath(new URL(file, dir))))
          throw new Error(`scene-entry: the scene file ${file ?? ''} is not in the build`);
      },
    },
  };
}
