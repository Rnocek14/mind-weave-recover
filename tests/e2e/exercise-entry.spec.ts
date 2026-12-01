/**
 * Phase 1B — Exercise entry routes.
 *
 * Read-only. Verifies the clinical-library catalog and exercise-entry
 * routes render without crashing. Does NOT start a session, submit
 * trials, or touch progression / mastery state.
 */
import { test, expect } from './fixtures/safeTest';

/**
 * Two different contracts, so they get two different assertions.
 *
 * The catalog routes are public and must render for a signed-out visitor.
 * `/exercise/*` sits behind RequireAuth on purpose — App.tsx: "Guarded by
 * RequireAuth so deep links can't reach a session without auth" — so for a
 * signed-out visitor the CORRECT outcome is a bounce to /auth. Asserting
 * "never /auth" for that route was asserting the guard is broken.
 */
const ENTRY_ROUTES = [
  { path: '/games', destination: '/games', heading: 'Activity Library' },
  { path: '/games/photo-naming/about', destination: '/games/photo-naming/about', heading: 'Name That Photo' },
  { path: '/exercise/photo-naming', destination: '/auth', heading: 'Welcome to NeuroSpark' },
];

test.describe('Exercise entry routes render', () => {
  for (const { path, destination, heading } of ENTRY_ROUTES) {
    test(`${path} loads without page errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));

      const resp = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(resp?.ok()).toBeTruthy();
      // Authentication and the lazy route can finish after the browser is idle.
      await expect(page).toHaveURL(url => url.pathname === destination, { timeout: 10_000 });
      await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();

      expect(errors, `${path} page errors:\n${errors.join('\n')}`).toEqual([]);
    });
  }

});
