// AC-34: the season follows the visitor's local date: winter December–February, spring March–May, summer June–August,
// autumn September–November, with Christmas decorations from 1 December to 13 January. The browser's clock is fixed
// (the scene asks no server for the time), and each case sits half an hour on either side of a local midnight, at a
// moment when the date in UTC is still the day before, so a scene that used UTC dates would fail.
import { expect, test } from '@playwright/test';
import { SCENE_PAGE, SMALL, sceneCanvas, waitForFirstFrame } from './scene-helpers';

test.describe.configure({ timeout: 300_000 });

const CASES = [
  // [time zone, the moment in UTC, local date and time, season, Christmas]
  ['Europe/Stockholm', '2026-02-28T22:30:00Z', '2026-02-28 23:30', 'winter', false],
  ['Europe/Stockholm', '2026-02-28T23:30:00Z', '2026-03-01 00:30', 'spring', false],
  ['Europe/Stockholm', '2026-05-31T21:30:00Z', '2026-05-31 23:30', 'spring', false],
  ['Europe/Stockholm', '2026-05-31T22:30:00Z', '2026-06-01 00:30', 'summer', false],
  ['Europe/Stockholm', '2026-08-31T21:30:00Z', '2026-08-31 23:30', 'summer', false],
  ['Europe/Stockholm', '2026-08-31T22:30:00Z', '2026-09-01 00:30', 'autumn', false],
  ['Europe/Stockholm', '2026-11-30T22:30:00Z', '2026-11-30 23:30', 'autumn', false],
  ['Europe/Stockholm', '2026-11-30T23:30:00Z', '2026-12-01 00:30', 'winter', true],
  ['Europe/Stockholm', '2027-01-13T22:30:00Z', '2027-01-13 23:30', 'winter', true],
  ['Europe/Stockholm', '2027-01-13T23:30:00Z', '2027-01-14 00:30', 'winter', false],
  // The same moment is 30 November in Stockholm but 1 December in Auckland.
  ['Pacific/Auckland', '2026-11-30T12:00:00Z', '2026-12-01 01:00', 'winter', true],
] as const;

test('season follows the visitor\'s date', async ({ browser, baseURL }) => {
  for (const [timezoneId, moment, local, season, christmas] of CASES) {
    const context = await browser.newContext({ baseURL, viewport: SMALL, timezoneId });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(moment));
    await page.goto(SCENE_PAGE);
    const label = `${local} in ${timezoneId}`;
    const clock = await page.evaluate(() => {
      const now = new Date();
      const two = (value: number) => String(value).padStart(2, '0');
      return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
    });
    expect(clock, `the browser's local clock: ${label}`).toBe(local);
    // The scene is built for the season before its first frame.
    await waitForFirstFrame(page);
    await expect(sceneCanvas(page), label).toHaveAttribute('data-season', season);
    if (christmas) await expect(sceneCanvas(page), `Christmas: ${label}`).toHaveAttribute('data-christmas', '');
    else await expect(sceneCanvas(page), `no Christmas: ${label}`).not.toHaveAttribute('data-christmas');
    await context.close();
  }
});
