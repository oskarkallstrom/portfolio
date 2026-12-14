// AC-13: the check that `npm run test:perf` runs after Lighthouse (scripts/lighthouse-scene-ran.mjs) fails a forced run
// that didn't draw the scene, so a score of the still image can't pass as the scene's.
import { expect, test } from '@playwright/test';
import { sceneProblems as check } from '../scripts/lighthouse-scene-ran.mjs';

function report({
  mark = true,
  files = ['/_astro/scene.Ab12-c.js', '/_astro/worker-Xy_9.js', '/map/vasastan.json'],
} = {}) {
  return {
    requestedUrl: 'http://localhost:9000/?scene=force',
    audits: {
      'user-timings': {
        details: { items: mark ? [{ name: 'scene-first-frame', startTime: 1300 }] : [{ name: 'other-mark' }] },
      },
      'network-requests': {
        details: {
          items: ['/', '/_astro/day-tall.Q1.avif', ...files].map((path) => ({ url: `http://localhost:9000${path}` })),
        },
      },
    },
  };
}

test('the Lighthouse check finds forced runs that did not draw the scene', () => {
  expect(check(report()), 'a run that drew the scene').toEqual([]);
  expect(check(report({ mark: false })).join(' '), 'no first-frame mark').toMatch(/scene-first-frame/);
  expect(check(report({ files: ['/_astro/worker-Xy_9.js', '/map/vasastan.json'] })).join(' ')).toMatch(/scene code/);
  expect(check(report({ files: ['/_astro/scene.Ab12-c.js', '/map/vasastan.json'] })).join(' ')).toMatch(
    /background thread/,
  );
  expect(check(report({ files: ['/_astro/scene.Ab12-c.js', '/_astro/worker-Xy_9.js'] })).join(' ')).toMatch(/map file/);
  expect(check({ requestedUrl: 'http://localhost:9000/?scene=force', audits: {} }), 'an empty report').toHaveLength(4);
});
