// Checks a deployed copy of the site from the outside (AC-51). The deploy workflow runs it right after each upload.
// Usage: node tools/deploy/check-site.mjs <address> --preview --dist dist      (a pull request's preview)
//        node tools/deploy/check-site.mjs <address> --production --dist dist   (the real site)
// <address> is a bare https address; dist is the folder that was just uploaded, so the check can tell this upload
// from an older one at the same address. Exits 1 if any check fails. Plain Node: no packages.
//
// A new upload, and above all a brand-new preview address, takes a while to reach every Cloudflare server, so
// right after an upload some requests still get an older copy or Cloudflare's own 404. The script therefore runs
// every check in rounds, up to ROUNDS times with PAUSE_MS between them, and passes only when one whole round passes.
//
// Pages are requested the way a browser opens them (Sec-Fetch-Mode: navigate). That matters for the 404 check on a
// preview: `wrangler preview` always adds an empty placeholder script, and Cloudflare sends a request that matches no
// file to that script unless it is a page being opened, which gets the site's 404 page. The real site has no script.
// Node's fetch() replaces Sec-Fetch-Mode with its own value, so the script uses node:https instead.
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';

const ROUNDS = 12;
const PAUSE_MS = 10_000;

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

const pageHeaders = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };

/**
 * Fetches without following redirects and reads the body. With `page`, asks the way a browser opens a page. A
 * network error counts as status 0, so it fails the round like any other wrong answer.
 * @param {string} path
 * @param {{ page?: boolean }} [options]
 * @returns {Promise<{ status: number, headers: Headers, body: Buffer, error?: string }>}
 */
async function get(path, { page = false } = {}) {
  const headers = { 'user-agent': 'portfolio-deploy-check', 'cache-control': 'no-cache', ...(page ? pageHeaders : {}) };
  try {
    return await new Promise((resolve, reject) => {
      // node:https follows no redirects and asks for no compression, so the body arrives as stored.
      const outgoing = request(origin + path, { headers }, (incoming) => {
        const chunks = [];
        incoming.on('data', (chunk) => chunks.push(chunk));
        incoming.on('error', reject);
        incoming.on('end', () => {
          const pairs = Object.entries(incoming.headers).flatMap(([name, value]) =>
            Array.isArray(value) ? value.map((item) => [name, item]) : [[name, String(value)]],
          );
          resolve({ status: incoming.statusCode ?? 0, headers: new Headers(pairs), body: Buffer.concat(chunks) });
        });
      });
      outgoing.on('error', reject);
      outgoing.setTimeout(30_000, () => outgoing.destroy(new Error('no answer within 30 s')));
      outgoing.end();
    });
  } catch (error) {
    return { status: 0, headers: new Headers(), body: Buffer.alloc(0), error: String(error) };
  }
}

/** The start of a body, for failure messages. @param {{ body: Buffer, error?: string }} answer */
function snippet({ body, error }) {
  if (error) return error;
  const text = body.toString('utf8').replace(/\s+/g, ' ').trim();
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

/** @param {string} file */
const local = (file) => readFile(join(dist, file));

/** Runs every check once. @returns {Promise<{ ok: boolean, message: string }[]>} */
async function runChecks() {
  /** @type {{ ok: boolean, message: string }[]} */
  const results = [];
  /** @param {boolean} ok @param {string} message */
  const check = (ok, message) => results.push({ ok, message });

  /** Previews must tell search engines not to list them; the real site must not. @param {string} path @param {Headers} headers */
  const checkRobots = (path, headers) => {
    const header = headers.get('x-robots-tag') ?? '';
    if (isPreview)
      check(/noindex/i.test(header), `${path} tells search engines not to list it (X-Robots-Tag: "${header}")`);
    else check(!/noindex/i.test(header), `${path} may be listed by search engines (X-Robots-Tag: "${header}")`);
  };

  // 1. Every page answers, as HTML, from this upload, with a canonical link to its own address on this host.
  const pages = [
    ['/', 'index.html'],
    ['/cv/', 'cv/index.html'],
    ['/privacy/', 'privacy/index.html'],
  ];
  for (const [path, file] of pages) {
    const answer = await get(path, { page: true });
    const type = answer.headers.get('content-type') ?? '';
    const ok = answer.status === 200 && type.startsWith('text/html');
    check(ok, `${path} answers 200 text/html (got ${answer.status} ${type}${ok ? '' : `: "${snippet(answer)}"`})`);
    check(answer.body.equals(await local(file)), `${path} is this run’s build (matches dist/${file})`);
    const canonical = `<link rel="canonical" href="${origin}${path}">`;
    check(answer.body.toString('utf8').includes(canonical), `${path} has ${canonical}`);
    checkRobots(path, answer.headers);
  }

  // 2. The files the pages link to. The PDF is compared too, since every build makes a new one.
  const files = [
    ['/cv.pdf', 'application/pdf', 'cv.pdf'],
    ['/map/vasastan.json', 'application/json'],
    ['/robots.txt', 'text/plain'],
    ['/favicon.svg', 'image/svg+xml'],
  ];
  for (const [path, expected, file] of files) {
    const answer = await get(path);
    const type = answer.headers.get('content-type') ?? '';
    const ok = answer.status === 200 && type.startsWith(expected);
    check(ok, `${path} answers 200 ${expected} (got ${answer.status} ${type}${ok ? '' : `: "${snippet(answer)}"`})`);
    if (file) check(answer.body.equals(await local(file)), `${path} matches dist/${file}`);
    checkRobots(path, answer.headers);
  }

  // 3. /cv without the slash redirects to /cv/.
  const bare = await get('/cv', { page: true });
  const location = bare.headers.get('location') ?? '';
  check(
    [301, 307, 308].includes(bare.status) && new URL(location, origin).href === `${origin}/cv/`,
    `/cv redirects to /cv/ (got ${bare.status} ${location})`,
  );
  checkRobots('/cv', bare.headers);

  // 4. Opening an unknown address gets this upload's 404 page with status 404.
  const missing = await get('/no-such-page/', { page: true });
  check(missing.status === 404, `/no-such-page/ answers 404 (got ${missing.status})`);
  const isOwn404 = missing.body.equals(await local('404.html'));
  check(
    isOwn404,
    `/no-such-page/ shows the site’s 404 page (matches dist/404.html${isOwn404 ? '' : `; got "${snippet(missing)}"`})`,
  );
  checkRobots('/no-such-page/', missing.headers);

  // 5. A missing file that isn't a page (a missing image, say) also answers 404. The real site shows its 404 page
  // here too; a preview answers with wrangler's placeholder script instead (see the top of this file).
  const missingFile = await get('/no-such-file.png');
  check(missingFile.status === 404, `/no-such-file.png answers 404 (got ${missingFile.status})`);
  if (!isPreview) {
    const isOwn = missingFile.body.equals(await local('404.html'));
    check(
      isOwn,
      `/no-such-file.png shows the site’s 404 page (matches dist/404.html${isOwn ? '' : `; got "${snippet(missingFile)}"`})`,
    );
  }
  checkRobots('/no-such-file.png', missingFile.headers);

  return results;
}

let results = [];
for (let round = 1; round <= ROUNDS; round++) {
  results = await runChecks();
  const failing = results.filter((result) => !result.ok);
  if (failing.length === 0 || round === ROUNDS) break;
  console.log(`Round ${round}: ${failing.length} check(s) not passing yet. Trying again in ${PAUSE_MS / 1000} s:`);
  for (const { message } of failing) console.log(`  - ${message}`);
  await sleep(PAUSE_MS);
}

for (const { ok, message } of results) console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
const failures = results.filter((result) => !result.ok);
if (failures.length) {
  console.error(`\n${failures.length} check(s) still failed on ${origin} after ${ROUNDS} rounds`);
  process.exit(1);
}
console.log(`\nAll checks passed on ${origin}`);
