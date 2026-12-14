// AC-46: the owner's head model on the figure at the window. It is on the site itself, served exactly as approved, and
// requested at most once per page load: when the scroll progress first reaches ROOM_AT (where the room comes into
// view), or right after the first frame if the page opens past that point. If it fails to load or can't be read, it
// isn't asked for again, the stand-in head stays and no error appears. The canvas says which head is on the figure
// (data-head: stand-in or model).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ROOM_AT } from '../src/scene/face';
import { storageEntries } from './helpers';
import { pauseButton, recordPageErrors, SCENE_PAGE, sceneCanvas, SMALL, waitForFirstFrame } from './scene-helpers';

/** The head model's address in the build. */
const HEAD = /\/_astro\/head\.[\w-]+\.glb$/;

/** The head model's approved fingerprint (src/assets/personal/approved.json). */
function approvedHead() {
  const { files } = JSON.parse(readFileSync('src/assets/personal/approved.json', 'utf8')) as {
    files: { file: string; sha256: string }[];
  };
  const heads = files.filter(({ file }) => file === 'head.glb');
  expect(heads, 'approved.json lists the head model').toHaveLength(1);
  return heads[0]!;
}

/** Every request for the head model, with its response body once it arrives (null if it failed). */
function recordHead(page: Page) {
  const found: { url: string; body: Promise<Buffer | null> }[] = [];
  page.on('request', (request) => {
    if (!HEAD.test(new URL(request.url()).pathname)) return;
    found.push({
      url: request.url(),
      body: request.response().then(
        (response) => response?.body() ?? null,
        () => null,
      ),
    });
  });
  return found;
}

/** Scrolls the page to a scroll progress (0 at the top, 1 at the bottom). */
const scrollTo = (page: Page, progress: number) =>
  page.evaluate(
    (p) => window.scrollTo(0, Math.ceil(p * (document.documentElement.scrollHeight - window.innerHeight))),
    progress,
  );

const progressOf = (page: Page) =>
  page.evaluate(() => window.scrollY / (document.documentElement.scrollHeight - window.innerHeight));

test.describe.configure({ timeout: 240_000 });

test('head model loads late, once, and falls back to the stand-in head', async ({ browser, baseURL }) => {
  const { sha256: approved } = approvedHead();

  await test.step('requested once, when the scroll first reaches the room', async () => {
    const context = await browser.newContext({ baseURL, viewport: SMALL });
    const page = await context.newPage();
    const errors = recordPageErrors(page);
    const requests = recordHead(page);
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    await expect(sceneCanvas(page)).toHaveAttribute('data-head', 'stand-in');
    expect(requests, 'not at the top of the page').toHaveLength(0);

    await scrollTo(page, ROOM_AT - 0.05);
    await page.waitForTimeout(1500);
    expect(requests, 'not before the room').toHaveLength(0);

    await scrollTo(page, ROOM_AT);
    expect(await progressOf(page), 'scrolled to the room').toBeGreaterThanOrEqual(ROOM_AT);
    await expect.poll(() => requests.length, { message: 'requested at the room' }).toBe(1);
    await expect(sceneCanvas(page), 'the model is on the figure').toHaveAttribute('data-head', 'model', {
      timeout: 60_000,
    });

    // Scrolling on, back up and down again asks for nothing more.
    for (const progress of [1, 0, 1, ROOM_AT]) {
      await scrollTo(page, progress);
      await page.waitForTimeout(500);
    }
    expect(requests, 'requested once per page load').toHaveLength(1);
    const [request] = requests;
    expect(new URL(request!.url).origin, 'from the site itself').toBe(new URL(baseURL ?? '').origin);
    const body = await request!.body;
    expect(body, 'the model downloaded').not.toBeNull();
    expect(createHash('sha256').update(body!).digest('hex'), 'the served model is the approved file').toBe(approved);
    expect(errors).toEqual([]);
    await context.close();
  });

  await test.step('right after the first frame, on a page opened past the room', async () => {
    const context = await browser.newContext({ baseURL, viewport: SMALL });
    const page = await context.newPage();
    const errors = recordPageErrors(page);
    const requests = recordHead(page);
    // A link to a section further down opens the page past the room.
    await page.goto(`${SCENE_PAGE}#contact-heading`, { waitUntil: 'load' });
    expect(await progressOf(page), 'the page opens past the room').toBeGreaterThanOrEqual(ROOM_AT);
    await waitForFirstFrame(page);
    await expect.poll(() => requests.length, { message: 'requested after the first frame' }).toBe(1);
    await expect(sceneCanvas(page)).toHaveAttribute('data-head', 'model', { timeout: 60_000 });
    const timing = await page.evaluate(() => ({
      firstFrame: performance.getEntriesByName('scene-first-frame')[0]?.startTime ?? -1,
      model:
        performance.getEntriesByType('resource').find((entry) => /\/_astro\/head\./.test(entry.name))?.startTime ?? -1,
    }));
    expect(timing.firstFrame, 'the first frame was drawn').toBeGreaterThan(0);
    expect(timing.model, 'the model is asked for after the first frame').toBeGreaterThanOrEqual(timing.firstFrame);
    expect(requests).toHaveLength(1);
    expect(errors).toEqual([]);
    await context.close();
  });

  // A model that fails: blocked or offline, one the server answers with an error, and one that arrives but can't be read.
  for (const failure of ['fails to download', 'is answered with an error', "can't be read"] as const) {
    await test.step(`the stand-in head stays when the model ${failure}`, async () => {
      const context = await browser.newContext({ baseURL, viewport: SMALL });
      const page = await context.newPage();
      const errors = recordPageErrors(page);
      const requests = recordHead(page);
      await page.route(HEAD, (route) =>
        failure === 'fails to download'
          ? route.abort()
          : failure === 'is answered with an error'
            ? route.fulfill({ status: 500, contentType: 'text/plain', body: 'server error' })
            : route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: Buffer.from('not a model') }),
      );
      await page.goto(SCENE_PAGE);
      await waitForFirstFrame(page);
      await scrollTo(page, 1);
      await expect.poll(() => requests.length, { message: `requested once: ${failure}` }).toBe(1);
      for (const progress of [0, 1, ROOM_AT, 1]) {
        await scrollTo(page, progress);
        await page.waitForTimeout(750);
      }
      expect(requests, `not asked for again: ${failure}`).toHaveLength(1);
      await expect(sceneCanvas(page), `the stand-in head stays: ${failure}`).toHaveAttribute('data-head', 'stand-in');
      await expect(sceneCanvas(page), `the scene goes on: ${failure}`).toHaveAttribute('data-shown', '');
      await expect(pauseButton(page)).toBeVisible();
      expect(await storageEntries(page), `nothing stored: ${failure}`).toEqual({
        local: [],
        session: [],
        indexedDB: 0,
      });
      expect(errors, `no error: ${failure}`).toEqual([]);
      await context.close();
    });
  }
});
