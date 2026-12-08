// Checks a deployed copy of the site from the outside (AC-51). The deploy workflow runs it right after each upload.
// Usage: node tools/deploy/check-site.mjs <address> --preview      (a pull request's preview)
//        node tools/deploy/check-site.mjs <address> --production   (the real site)
// Exits 1 if any check fails. Plain Node: no packages.

const [address, mode] = process.argv.slice(2);
if (!address || !['--preview', '--production'].includes(mode ?? '')) {
  console.error('Usage: node tools/deploy/check-site.mjs <address> --preview|--production');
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
 * Fetches without following redirects. Retries network errors, and with `until`, also answers that don't pass it
 * (a fresh upload can take a few seconds to reach every Cloudflare location).
 * @param {string} path
 * @param {{ tries?: number, until?: (response: Response) => boolean }} [options]
 */
async function get(path, { tries = 3, until } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const response = await fetch(origin + path, {
        redirect: 'manual',
        headers: { 'user-agent': 'portfolio-deploy-check', 'cache-control': 'no-cache' },
      });
      if (!until || until(response) || attempt === tries) return response;
      await response.body?.cancel();
    } catch (error) {
      lastError = error;
      if (attempt === tries) throw error;
    }
    await sleep(5000);
  }
  throw lastError;
}

const failures = [];
/** @param {boolean} ok @param {string} message */
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

// 1. Wait for the upload to answer.
const home = await get('/', { tries: 12, until: (response) => response.status === 200 });
check(home.status === 200, `/ answers 200 (got ${home.status})`);
const robotsHeader = home.headers.get('x-robots-tag') ?? '';
if (isPreview) {
  check(/noindex/i.test(robotsHeader), `preview tells search engines not to list it (X-Robots-Tag: "${robotsHeader}")`);
} else {
  check(!/noindex/i.test(robotsHeader), `real site may be listed by search engines (X-Robots-Tag: "${robotsHeader}")`);
}
await home.body?.cancel();

// 2. Every page answers, as HTML, with a canonical link to its own address on this host.
for (const path of ['/', '/cv/', '/privacy/']) {
  const response = await get(path);
  const type = response.headers.get('content-type') ?? '';
  const html = await response.text();
  check(response.status === 200 && type.startsWith('text/html'), `${path} answers 200 text/html (got ${response.status} ${type})`);
  const canonical = `<link rel="canonical" href="${origin}${path}">`;
  check(html.includes(canonical), `${path} has ${canonical}`);
}

// 3. The files the pages link to.
const files = [
  ['/cv.pdf', 'application/pdf'],
  ['/map/vasastan.json', 'application/json'],
  ['/robots.txt', 'text/plain'],
  ['/favicon.svg', 'image/svg+xml'],
];
for (const [path, expected] of files) {
  const response = await get(path);
  const type = response.headers.get('content-type') ?? '';
  check(response.status === 200 && type.startsWith(expected), `${path} answers 200 ${expected} (got ${response.status} ${type})`);
  await response.body?.cancel();
}

// 4. /cv without the slash redirects to /cv/.
const bare = await get('/cv');
const location = bare.headers.get('location') ?? '';
check(
  [301, 307, 308].includes(bare.status) && new URL(location, origin).pathname === '/cv/',
  `/cv redirects to /cv/ (got ${bare.status} ${location})`,
);
await bare.body?.cancel();

// 5. An unknown address gets the site's own 404 page with status 404.
const missing = await get('/no-such-page/');
const missingHtml = await missing.text();
check(missing.status === 404, `/no-such-page/ answers 404 (got ${missing.status})`);
check(missingHtml.includes('<title>Page not found'), '/no-such-page/ shows the site’s 404 page');

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed on ${origin}`);
  process.exit(1);
}
console.log(`\nAll checks passed on ${origin}`);
