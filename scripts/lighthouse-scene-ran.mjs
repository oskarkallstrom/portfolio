// AC-13: reads the Lighthouse results of the last `lhci autorun` (the lhr-*.json files in .lighthouseci/, which lhci
// clears before each run, unlike the copies it uploads to .lighthouseci/reports/) and fails unless every run of
// About with the scene forced on (`/?scene=force`) drew the scene's first frame (the `scene-first-frame` mark) and
// requested the scene's files: the scene code, the background thread and the map file. Lighthouse's browser has no
// graphics card, so without this a forced run could score the still image instead of the scene. `npm run test:perf`
// runs it after Lighthouse.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
export const REPORTS = join(repo, '.lighthouseci');
export const FIRST_FRAME_MARK = 'scene-first-frame';
/** The scene's files, by address. */
export const SCENE_FILES = [
  { name: 'the scene code', pattern: /\/_astro\/scene\.[\w-]+\.js$/ },
  { name: 'the background thread', pattern: /\/_astro\/worker-[\w-]+\.js$/ },
  { name: 'the map file', pattern: /\/map\/vasastan\.json$/ },
];

/**
 * What went wrong in one Lighthouse report of a forced run; an empty list when the scene ran.
 * @param {any} lhr A Lighthouse result (the JSON report).
 * @returns {string[]}
 */
export function sceneProblems(lhr) {
  const problems = [];
  const marks = lhr.audits?.['user-timings']?.details?.items ?? [];
  if (!marks.some((/** @type {any} */ item) => item.name === FIRST_FRAME_MARK))
    problems.push(`no ${FIRST_FRAME_MARK} mark: the scene didn't draw its first frame`);
  const requests = (lhr.audits?.['network-requests']?.details?.items ?? []).map((/** @type {any} */ item) =>
    String(item.url),
  );
  for (const { name, pattern } of SCENE_FILES) {
    if (!requests.some((url) => pattern.test(new URL(url).pathname))) problems.push(`${name} was not requested`);
  }
  return problems;
}

/** Reads every saved report; returns one line per run of the forced page. */
export function checkReports(dir = REPORTS) {
  const reports = readdirSync(dir).filter((name) => /^lhr-.*\.json$/.test(name));
  const forced = reports
    .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(dir, name), 'utf8')) }))
    .filter(({ lhr }) => /[?&]scene=force(&|$)/.test(lhr.requestedUrl ?? ''));
  return { reports: reports.length, runs: forced.map(({ name, lhr }) => ({ name, problems: sceneProblems(lhr) })) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { reports, runs } = checkReports();
  if (!runs.length) {
    console.error(
      `No Lighthouse report of /?scene=force among ${reports} reports in ${REPORTS}. Did \`lhci autorun\` run?`,
    );
    process.exit(1);
  }
  let failed = false;
  for (const { name, problems } of runs) {
    if (problems.length) failed = true;
    console.log(
      `${problems.length ? 'FAIL' : 'ok  '} ${name}${problems.length ? `: ${problems.join('; ')}` : ': the scene drew its first frame and its files were requested'}`,
    );
  }
  if (failed) process.exit(1);
}
