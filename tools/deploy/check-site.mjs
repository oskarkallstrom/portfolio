// Checks a deployed copy of the site from the outside (AC-51). The deploy workflow runs it right after each upload.
// Usage: node tools/deploy/check-site.mjs <address> --preview --dist dist      (a pull request's preview)
//        node tools/deploy/check-site.mjs <address> --production --dist dist   (the real site)
// <address> is a bare https address; dist is the folder that was just uploaded, so the check can tell this upload
// from an older one at the same address. Exits 1 if any check fails. Plain Node: no packages.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const usage = 'Usage: node tools/deploy/check-site.mjs <address> --preview|--production --dist <folder>';
const args = process.argv.slice(2);
const address = args[0];
const mode = args.find((arg) => arg === '--preview' || arg === '--production');
const distIndex = args.indexOf('--dist');
const dist = distIndex > 0 ? args[distIndex + 1] : undefined;
if (!address || !mode || !dist) {
  console.error(usage);
  process.exit(2);
}
const base = new URL(address);
if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash) {
  console.error(`Expected a bare https address such as https://example.workers.dev, got ${address}`);
  process.exit(2);
}
const isPreview = mode === '--preview';
const origin = base.origin;

/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Fetches without following redirects and reads the body. Retries network errors, and with `until`, also answers
 * that don't pass it (a fresh upload can take a few seconds to reach every Cloudflare location).
 * @param {string} path
 * @param {{ tries?: number, until?: (response: Response, body: Buffer) => boolean }} [options]
 * @returns {Promise<{ response: Response, body: Buffer }>}
 */
async function get(path, { tries = 3, until } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(origin + path, {
        redirect: 'manual',
        headers: { 'user-agent': 'portfolio-deploy-check', 'cache-control': 'no-cache' },
      });
      const body = Buffer.from(await response.arrayBuffer());
      if (!until || until(response, body) || attempt >= tries) return { response, body };
    } catch (error) {
      if (attempt >= tries) throw error;
    }
    await sleep(5000);
  }
}

const failures = [];
/** @param {boolean} ok @param {string} message */
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

/** Previews must tell search engines not to list them; the real site must not. @param {string} path @param {Response} response */
function checkRobots(path, response) {
  const header = response.headers.get('x-robots-tag') ?? '';
  if (isPreview) check(/noindex/i.test(header), `${path} tells search engines not to list it (X-Robots-Tag: "${header}")`);
  else check(!/noindex/i.test(header), `${path} may be listed by search engines (X-Robots-Tag: "${header}")`);
}

/** @param {string} file */
const local = (file) => readFile(join(dist, file));

// 1. Wait until the address serves this upload's home page.
const homeFile = await local('index.html');
const home = await get('/', { tries: 24, until: (response, body) => response.status === 200 && body.equals(homeFile) });
check(home.response.status === 200, `/ answers 200 (got ${home.response.status})`);
check(home.body.equals(homeFile), '/ is this run’s build (matches dist/index.html)');

// 2. Every page answers, as HTML, from this upload, with a canonical link to its own address on this host.
const pages = [
  ['/', 'index.html'],
  ['/cv/', 'cv/index.html'],
  ['/privacy/', 'privacy/index.html'],
];
for (const [path, file] of pages) {
  const { response, body } = await get(path);
  const type = response.headers.get('content-type') ?? '';
  check(response.status === 200 && type.startsWith('text/html'), `${path} answers 200 text/html (got ${response.status} ${type})`);
  check(body.equals(await local(file)), `${path} matches dist/${file}`);
  const canonical = `<link rel="canonical" href="${origin}${path}">`;
  check(body.toString('utf8').includes(canonical), `${path} has ${canonical}`);
  checkRobots(path, response);
}

// 3. The files the pages link to. The PDF is compared too, since every build makes a new one.
const files = [
  ['/cv.pdf', 'application/pdf', 'cv.pdf'],
  ['/map/vasastan.json', 'application/json'],
  ['/robots.txt', 'text/plain'],
  ['/favicon.svg', 'image/svg+xml'],
];
for (const [path, expected, file] of files) {
  const { response, body } = await get(path);
  const type = response.headers.get('content-type') ?? '';
  check(response.status === 200 && type.startsWith(expected), `${path} answers 200 ${expected} (got ${response.status} ${type})`);
  if (file) check(body.equals(await local(file)), `${path} matches dist/${file}`);
  checkRobots(path, response);
}

// 4. /cv without the slash redirects to /cv/.
const bare = await get('/cv');
const location = bare.response.headers.get('location') ?? '';
check(
  [301, 307, 308].includes(bare.response.status) && new URL(location, origin).pathname === '/cv/',
  `/cv redirects to /cv/ (got ${bare.response.status} ${location})`,
);

// 5. An unknown address gets this upload's 404 page with status 404.
const missing = await get('/no-such-page/');
check(missing.response.status === 404, `/no-such-page/ answers 404 (got ${missing.response.status})`);
check(missing.body.equals(await local('404.html')), '/no-such-page/ shows the site’s 404 page (matches dist/404.html)');
checkRobots('/no-such-page/', missing.response);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed on ${origin}`);
  process.exit(1);
}
console.log(`\nAll checks passed on ${origin}`);
