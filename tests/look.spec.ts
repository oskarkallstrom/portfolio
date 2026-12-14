// AC-26: the design's look. Exact palette in each theme, serif headings, system-ui body text, frosted-glass cards,
// and no font downloads.
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';

const PALETTE = {
  light: {
    bg: '#f1f3ef',
    panel: '#e7ebe5',
    raised: '#dce2db',
    text: '#0e1712',
    muted: '#3b4640',
    accent: '#0c4d36',
    line: '#c9d1ca',
  },
  dark: {
    bg: '#0a0e13',
    panel: '#0f151c',
    raised: '#16202a',
    text: '#d9e2ea',
    muted: '#bcc3cb',
    accent: '#5fe3b5',
    line: '#1e2833',
  },
} as const;

/** The frosted glass the owner chose on 2026-12-10 (SPEC.md, "The look"): how opaque it is, and its backdrop filter
 *  (the blur halved to 8px the same day, in `claude/thinner-glass`). */
const GLASS = { light: 0.76, dark: 0.75, filter: 'blur(8px) saturate(1.7)' } as const;

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const SANS = 'system-ui, sans-serif';
/** Headings and the design's display lines, set in the serif stack (see SPEC.md, "The look"). */
const SERIF_LINES = 'h1, h2, h3, h4, h5, h6, .role, .monogram, .key-skills, .company, .languages dd, figcaption';

// Dark is checked twice: set by the device, and chosen with the switch on a light device (separate CSS rules).
const THEMES = [
  { label: 'light', device: 'light', saved: null, palette: PALETTE.light, opacity: GLASS.light },
  { label: 'dark', device: 'dark', saved: null, palette: PALETTE.dark, opacity: GLASS.dark },
  { label: 'chosen dark', device: 'light', saved: 'dark', palette: PALETTE.dark, opacity: GLASS.dark },
] as const;

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Reads a computed CSS colour: rgb(), rgba() or color(srgb …), as browsers write color-mix() results. */
function parseColor(css: string): Rgba {
  const srgb = css.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/);
  if (srgb) {
    const [r, g, b] = srgb.slice(1, 4).map((value) => Number(value) * 255) as [number, number, number];
    return { r, g, b, a: srgb[4] === undefined ? 1 : Number(srgb[4]) };
  }
  const rgb = css.match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/);
  if (rgb) {
    const [r, g, b] = rgb.slice(1, 4).map(Number) as [number, number, number];
    return { r, g, b, a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  }
  throw new Error(`Can't read the colour ${css}`);
}

function hex(value: string): Rgba {
  const number = parseInt(value.slice(1), 16);
  return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255, a: 1 };
}

/** True when two colours match to within one step per channel. */
function sameRgb(actual: Rgba, expected: Rgba) {
  return ['r', 'g', 'b'].every((channel) => Math.abs(actual[channel as 'r'] - expected[channel as 'r']) <= 1);
}

async function computed(page: Page, selector: string, property: string): Promise<string[]> {
  return page
    .locator(selector)
    .evaluateAll(
      (elements, name) => elements.map((element) => getComputedStyle(element).getPropertyValue(name)),
      property,
    );
}

for (const theme of THEMES) {
  test(`palette, fonts and glass match the design (${theme.label} theme)`, async ({ page }) => {
    const fontRequests: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font' || /\.(woff2?|ttf|otf|eot)(\?|$)/i.test(request.url()))
        fontRequests.push(request.url());
    });
    await page.emulateMedia({ colorScheme: theme.device });
    if (theme.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), theme.saved);

    for (const { name, path } of PAGES) {
      await page.goto(path, { waitUntil: 'networkidle' });
      const palette = theme.palette;

      await test.step(`${name}: the palette's exact values`, async () => {
        const tokens = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          return Object.fromEntries(
            ['bg', 'panel', 'raised', 'text', 'muted', 'accent', 'line'].map((token) => [
              token,
              style.getPropertyValue(`--${token}`).trim().toLowerCase(),
            ]),
          );
        });
        expect(tokens, `${name} colour tokens`).toEqual(palette);
      });

      await test.step(`${name}: the page uses them`, async () => {
        const check = async (selector: string, property: string, expected: string, what: string) => {
          const values = await computed(page, selector, property);
          expect(values.length, `${what} (${selector}) on ${name}`).toBeGreaterThan(0);
          for (const value of values) {
            expect(
              sameRgb(parseColor(value), hex(expected)),
              `${what} on ${name}: ${value} should be ${expected}`,
            ).toBe(true);
          }
        };
        await check('body', 'background-color', palette.bg, 'page background');
        await check('body', 'color', palette.text, 'text');
        await check('main h1', 'color', palette.text, 'heading text');
        await check('.site-footer p', 'color', palette.muted, 'secondary text');
        await check('.site-footer a', 'color', palette.accent, 'accent (links)');
        await check('.glass', 'border-top-color', palette.line, 'card line');
        await check('.theme-toggle__track', 'background-color', palette.raised, 'raised panel (switch track)');
        if (path === '/cv/') await check('.chips li', 'background-color', palette.raised, 'raised panel (skill chips)');
      });

      await test.step(`${name}: cards are frosted glass`, async () => {
        const cards = await page.locator('.glass').evaluateAll((elements) =>
          elements.map((element) => {
            const style = getComputedStyle(element);
            const rim = getComputedStyle(element, '::before');
            return {
              background: style.backgroundColor,
              filter: style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter'),
              shadow: style.boxShadow,
              rim: rim.display === 'none' ? 'none' : rim.backgroundImage,
            };
          }),
        );
        expect(cards.length, `cards on ${name}`).toBeGreaterThan(1);
        for (const [index, card] of cards.entries()) {
          const colour = parseColor(card.background);
          expect(
            sameRgb(colour, hex(palette.panel)),
            `card ${index + 1} on ${name} is the panel colour: ${card.background}`,
          ).toBe(true);
          expect(colour.a, `card ${index + 1} on ${name} is see-through`).toBeLessThan(1);
          expect(colour.a, `card ${index + 1} on ${name} is not invisible`).toBeGreaterThan(0);
          expect(card.filter, `card ${index + 1} on ${name} blurs what's behind it`).toMatch(/blur\(\s*[1-9]/);
          // The glass the owner chose: its opacity in this theme, its filter, and its light (a rim and a shadow).
          expect(colour.a, `card ${index + 1} on ${name} is ${theme.opacity * 100}% opaque`).toBeCloseTo(
            theme.opacity,
            2,
          );
          expect(card.filter, `card ${index + 1} on ${name} has the chosen filter`).toBe(GLASS.filter);
          expect(card.rim, `card ${index + 1} on ${name} has a lit rim`).toMatch(/^linear-gradient\(/);
          expect(card.shadow, `card ${index + 1} on ${name} has a shadow`).not.toBe('none');
        }
      });

      await test.step(`${name}: fonts`, async () => {
        for (const family of await computed(page, 'h1, h2, h3', 'font-family')) {
          expect(family, `heading font on ${name}`).toBe(SERIF);
        }
        expect((await computed(page, 'body', 'font-family'))[0], `body font on ${name}`).toBe(SANS);
        // Every piece of text: the serif stack for headings and the design's display lines, system-ui for the rest.
        const texts = await page.evaluate((serifLines) => {
          const result: { text: string; serif: boolean; family: string }[] = [];
          for (const element of document.body.querySelectorAll('*')) {
            const own = [...element.childNodes]
              .filter((node) => node.nodeType === Node.TEXT_NODE)
              .map((node) => node.textContent ?? '')
              .join('')
              .trim();
            if (!own || !(element as HTMLElement).offsetParent) continue;
            result.push({
              text: own.slice(0, 40),
              serif: Boolean(element.closest(serifLines)),
              family: getComputedStyle(element).fontFamily,
            });
          }
          return result;
        }, SERIF_LINES);
        expect(texts.length, `text on ${name}`).toBeGreaterThan(5);
        if (path === '/' || path === '/cv/') {
          // The headline sits right under the name, in italic at the name's size.
          const [nameStyle, roleStyle] = await Promise.all(
            ['hgroup h1', 'hgroup .role'].map((selector) =>
              page.locator(selector).evaluate((element) => {
                const style = getComputedStyle(element);
                return {
                  size: style.fontSize,
                  style: style.fontStyle,
                  top: element.getBoundingClientRect().top,
                  bottom: element.getBoundingClientRect().bottom,
                };
              }),
            ),
          );
          expect(roleStyle?.style, 'the headline is italic').toBe('italic');
          expect(nameStyle?.style, 'the name is upright').toBe('normal');
          expect(roleStyle?.size, 'the headline is the size of the name').toBe(nameStyle?.size);
          expect(
            (roleStyle?.top ?? 0) - (nameStyle?.bottom ?? 0),
            'the headline sits right under the name',
          ).toBeLessThan(8);
        }
        const wrong = texts
          .filter((text) => text.family !== (text.serif ? SERIF : SANS))
          .map((text) => `"${text.text}": ${text.family}`);
        expect(wrong, `text in the wrong font on ${name}`).toEqual([]);
        expect(await page.evaluate(() => document.fonts.size), `no web fonts declared on ${name}`).toBe(0);
      });
    }
    expect(fontRequests, 'no font file is requested').toEqual([]);
  });
}

// The glass's light is for the screen: print and the PDF have no glass at all, and high-contrast modes (forced colours)
// draw their own colours, so the rim, the sheen and the shadow are off there (SPEC.md, "The look").
test('the glass has no light in print or in high-contrast mode', async ({ page }) => {
  const light = () =>
    page.locator('.glass').evaluateAll((elements) =>
      elements.map((element) => ({
        shadow: getComputedStyle(element).boxShadow,
        rim: getComputedStyle(element, '::before').display,
        sheen: getComputedStyle(element, '::after').display,
      })),
    );
  for (const { name, path } of PAGES) {
    await page.emulateMedia({ media: 'screen', forcedColors: 'none' });
    await page.goto(path);
    const onScreen = await light();
    expect(onScreen.length, `glass on ${name}`).toBeGreaterThan(1);
    expect(
      onScreen.every((card) => card.shadow !== 'none' && card.rim !== 'none' && card.sheen !== 'none'),
      `${name} has the light on screen`,
    ).toBe(true);
    for (const [label, media] of [
      ['print', { media: 'print', forcedColors: 'none' }],
      ['high-contrast mode', { media: 'screen', forcedColors: 'active' }],
    ] as const) {
      await page.emulateMedia(media);
      for (const [index, card] of (await light()).entries()) {
        expect(card, `card ${index + 1} on ${name} in ${label}`).toEqual({
          shadow: 'none',
          rim: 'none',
          sheen: 'none',
        });
      }
    }
  }
});
