/** Real browser answers and real persistence, only in the isolated staging suite. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/integrations/supabase/types';
import { test, expect } from './fixtures/anonSession';
import { MEANING_MATCH_ITEMS } from '../../src/data/meaningMatchItems';

async function readPatient(client: SupabaseClient<Database>, userId: string) {
  const { data, error } = await client.from('profiles').select('id')
    .eq('user_id', userId).eq('profile_kind', 'patient').single();
  if (error || !data) throw new Error('Cannot verify the fresh patient profile');
  return data;
}

async function readFirstCues(client: SupabaseClient<Database>, userId: string, trigger: 'stall' | 'user_request') {
  const { data, error } = await client.from('adaptation_events')
    .select('profile_id, session_id, trial_index, evidence, sessions!inner(user_id, profile_id)')
    .eq('user_id', userId).eq('exercise_slug', 'photo_naming')
    .eq('trial_index', 1).eq('adaptation_type', 'cue_delivered').eq('trigger_condition', trigger);
  if (error) throw new Error(`Cannot read recorded cues: ${error.message}`);
  return data ?? [];
}

test.describe('Core loop — Photo Naming trials persist', () => {
  test('answer three trials and verify their session ownership and persistence', async ({ anonPage: page, isolatedSession }) => {
    test.slow();
    const { session, client } = isolatedSession;
    // exercise_events has no user_id. Ownership is through its sessions FK.
    const readEvents = async () => {
      const { data, error } = await client
        .from('exercise_events')
        .select('id, profile_id, session_id, exercise_slug, trial_index, attempt_id, reaction_time_ms, task_parameters, sessions!inner(user_id, profile_id)')
        .eq('sessions.user_id', session.user.id)
        .eq('exercise_slug', 'photo_naming')
        .order('trial_index');
      if (error) throw new Error(`Cannot verify saved exercise events: ${error.message}`);
      return data ?? [];
    };
    const readUtterances = async () => {
      const { data, error } = await client
        .from('utterance_analyses')
        .select('id, user_id, attempt_id, session_id, trial_index, audio_meta')
        .eq('user_id', session.user.id)
        .eq('exercise_slug', 'photo_naming')
        .order('trial_index');
      if (error) throw new Error(`Cannot verify saved utterance analyses: ${error.message}`);
      return data ?? [];
    };
    // Every test receives a new anonymous user, so old data cannot make it pass.
    const patient = await readPatient(client, session.user.id);
    const practiceRequests = new Map<string, number>();
    page.on('response', response => {
      const url = new URL(response.url());
      if (!url.pathname.startsWith('/rest/v1/')) return;
      const table = url.pathname.slice('/rest/v1/'.length);
      const method = response.request().method();
      if (method === 'GET' && (table === 'photos' || table === 'user_adaptation_profiles') &&
        url.searchParams.get('profile_id') === `eq.${patient.id}`) practiceRequests.set(table, response.status());
      if (method === 'POST' && table === 'app_events') practiceRequests.set(table, response.status());
    });
    expect(await readEvents()).toHaveLength(0);
    expect(await readUtterances()).toHaveLength(0);
    const startButton = page.getByRole('button', { name: /^(start|begin|let'?s go)/i }).first();
    const hearChoice = page.locator('button[aria-label^="Hear "]').first();
    // Hold the real insert while the page loads, then forward it unchanged.
    // A fast answer must never be accepted before there is a session to own it.
    let releaseSession!: () => void;
    const sessionHeld = new Promise<void>((resolve) => { releaseSession = resolve; });
    await page.route('**/rest/v1/sessions*', async (route) => {
      if (route.request().method() === 'POST') await sessionHeld;
      await route.fallback();
    });
    try {
      await Promise.all([
        page.waitForRequest((request) => request.method() === 'POST' &&
          new URL(request.url()).pathname === '/rest/v1/sessions'),
        page.goto('/exercise/photo-naming'),
      ]);
      await expect(page).toHaveURL(/\/exercise\/photo-naming/);
      await expect(page.getByText('Starting your practice...', { exact: true })).toBeVisible();
      await expect(startButton).toHaveCount(0);
      await expect(hearChoice).toHaveCount(0);
    } finally {
      releaseSession();
    }
    await expect(startButton.or(hearChoice).first()).toBeVisible({ timeout: 20_000 });
    if (await startButton.isVisible()) await startButton.click();

    // The visible trial counter changes after feedback, so waiting on it avoids
    // arbitrary sleeps and accidental second taps on the previous trial.
    const trialCounter = page.getByText('Trial', { exact: true }).locator('..');
    const expectedTrials = 3;
    for (let index = 1; index <= expectedTrials; index++) {
      await expect(trialCounter).toHaveText(new RegExp(`^Trial\\s*${index}\\s*/\\s*\\d+$`), { timeout: 20_000 });
      await expect(hearChoice).toBeVisible();
      if (index === 1) {
        await expect.poll(() => readFirstCues(client, session.user.id, 'stall'), {
          timeout: 25_000, message: 'Waiting on the first trial must produce one automatic cue',
        }).toHaveLength(1);
      }
      const spokenLabel = await hearChoice.getAttribute('aria-label');
      expect(spokenLabel).toMatch(/^Hear .+/);
      const answer = page.getByRole('button', { name: spokenLabel!.slice(5), exact: true });
      await expect(answer).toBeEnabled();
      await answer.click();
      await expect.poll(readEvents, {
        timeout: 20_000,
        message: `Trial ${index} must persist exactly once before the test advances`,
      }).toHaveLength(index);
      await expect.poll(readUtterances, {
        timeout: 20_000,
        message: `Trial ${index} must persist its accepted-answer timing exactly once`,
      }).toHaveLength(index);
    }

    const events = await readEvents();
    const utterances = await readUtterances();
    await expect.poll(() => Object.fromEntries(practiceRequests), { timeout: 10_000 })
      .toMatchObject({ photos: 200, user_adaptation_profiles: 200, app_events: 201 });
    expect(await readFirstCues(client, session.user.id, 'stall')).toMatchObject([{
      profile_id: patient.id, session_id: events[0].session_id, trial_index: 1,
      evidence: { cueLevel: 1, trigger: 'stall' },
      sessions: { user_id: session.user.id, profile_id: patient.id },
    }]);
    expect(events).toHaveLength(expectedTrials);
    expect(utterances).toHaveLength(expectedTrials);
    expect(events.map((event) => event.trial_index)).toEqual([1, 2, 3]);
    expect(utterances.map((utterance) => utterance.trial_index)).toEqual([1, 2, 3]);
    expect(new Set(events.map((event) => event.id)).size).toBe(expectedTrials);
    expect(new Set(events.map((event) => event.attempt_id)).size).toBe(expectedTrials);
    expect(new Set(events.map((event) => event.session_id)).size).toBe(1);
    expect(new Set(utterances.map((utterance) => utterance.id)).size).toBe(expectedTrials);
    expect(new Set(utterances.map((utterance) => utterance.attempt_id)).size).toBe(expectedTrials);
    for (const [index, event] of events.entries()) {
      expect(event.attempt_id).toBeTruthy();
      expect(event.session_id).toBeTruthy();
      expect(event.exercise_slug).toBe('photo_naming');
      expect(event.profile_id).toBe(patient.id);
      expect(event.sessions).toMatchObject({ user_id: session.user.id, profile_id: patient.id });
      expect(event.task_parameters).toMatchObject({ trial_mode: 'recognition', trial_mode_source: 'response_input' });
      expect(Number.isFinite(event.reaction_time_ms)).toBe(true);
      expect(event.reaction_time_ms).toBeGreaterThanOrEqual(0);
      // Independent contract: both real writes must retain the same captured
      // answer time. This verifies persistence, not live ASR or pronunciation.
      expect(utterances[index]).toMatchObject({
        user_id: session.user.id,
        attempt_id: event.attempt_id,
        session_id: event.session_id,
        trial_index: event.trial_index,
        audio_meta: { responseTiming: {
          version: 1,
          basis: 'trial_start_to_answer_acceptance',
          elapsedMs: event.reaction_time_ms,
        } },
      });
    }
    // All selected identities and timing values must survive a real reload.
    await page.reload();
    await expect(page).toHaveURL(/\/exercise\/photo-naming/);
    expect(await readEvents()).toEqual(events);
    expect(await readUtterances()).toEqual(utterances);
  });

  test('a patient at saved Level 5 can request a hint and have it recorded for the active trial', async ({ anonPage: page, isolatedSession }) => {
    test.slow();
    const { session, client } = isolatedSession;
    const patient = await readPatient(client, session.user.id);
    const { error } = await client.from('clinical_progression_state').upsert({
      user_id: session.user.id, profile_id: patient.id, exercise_slug: 'photo-naming',
      current_level: 5, stable_level: 5, support_baseline: 0,
    }, { onConflict: 'profile_id,exercise_slug' });
    if (error) throw new Error(`Cannot set the synthetic patient's saved level: ${error.message}`);

    await page.goto('/exercise/photo-naming');
    const start = page.getByRole('button', { name: /^(start|begin|let'?s go)/i }).first();
    const hint = page.getByRole('button', { name: 'Need a hint?' });
    await expect(start.or(hint).first()).toBeVisible({ timeout: 30_000 });
    if (await start.isVisible()) await start.click();
    await expect(page.getByText(/^Level 5(?:\s|$)/)).toBeVisible();
    await hint.click();

    await expect.poll(() => readFirstCues(client, session.user.id, 'user_request'), {
      timeout: 15_000, message: 'A requested hint must be saved once with its patient and session',
    }).toMatchObject([{
      profile_id: patient.id, session_id: expect.any(String), trial_index: 1,
      evidence: { cueType: expect.any(String), cueLevel: expect.any(Number), trigger: 'user_request' },
      sessions: { user_id: session.user.id, profile_id: patient.id },
    }]);
  });
});

test('Meaning Match earns a persisted level-up and starts the next session at the higher tier', async ({ anonPage: page, isolatedSession }) => {
  test.slow();
  const { session, client } = isolatedSession;
  const patient = await readPatient(client, session.user.id);
  // Seed only the boundary in a fresh isolated patient. Real browser answers
  // must earn the promotion through the production progression hook.
  const { error } = await client.from('clinical_progression_state').upsert({
    user_id: session.user.id, profile_id: patient.id, exercise_slug: 'meaning-match',
    current_level: 3, stable_level: 3, progress_pct: 99, support_baseline: 0,
  }, { onConflict: 'profile_id,exercise_slug' });
  if (error) throw new Error('Cannot seed isolated progression: ' + error.message);
  const readLevel = async () => {
    const { data, error } = await client.from('clinical_progression_state')
      .select('current_level,stable_level,progress_pct,support_baseline,last_session_id')
      .eq('profile_id', patient.id).eq('exercise_slug', 'meaning-match').single();
    if (error) throw new Error(error.message);
    return data;
  };
  const readEvents = async () => {
    const { data, error } = await client.from('exercise_events')
      .select('session_id,profile_id,task_parameters,trial_index')
      .eq('profile_id', patient.id).eq('exercise_slug', 'meaning_match')
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const answer = async () => {
    await expect(page.getByRole('heading', { name: 'Pick the best meaning:' })).toBeVisible({ timeout: 30_000 });
    const sentence = await page.locator('p.text-lg.leading-relaxed').innerText();
    const item = MEANING_MATCH_ITEMS.find(entry => entry.sentence === sentence.trim());
    expect(item, 'Displayed stimulus must match the shipped bank').toBeTruthy();
    const option = item!.options[item!.correctIndex];
    const choice = page.getByRole('button').filter({ hasText: option });
    await expect(choice).toHaveCount(1);
    await choice.click();
    await expect(page.getByText('Correct', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Next/ }).click();
  };
  await page.goto('/exercise/meaning-match');
  for (let index = 1; index <= 10; index++) {
    await answer();
    await expect.poll(readEvents, { timeout: 20_000 }).toHaveLength(index);
  }
  await expect.poll(readLevel, { timeout: 30_000 }).toMatchObject({
    current_level: 4, stable_level: 4, progress_pct: 0, support_baseline: 0,
  });
  const events = await readEvents();
  expect(new Set(events.map(e => e.session_id)).size).toBe(1);
  for (const event of events) {
    expect(event.task_parameters).toMatchObject({ clinical_level: 3, clinical_floor: 3 });
  }
  const previous = events[0].session_id;
  await expect.poll(async () => {
    const { data, error } = await client.from('sessions').select('ended_at').eq('id', previous).single();
    if (error) throw new Error(error.message);
    return !!data.ended_at;
  }, { timeout: 30_000 }).toBe(true);
  await page.reload();
  await answer();
  await expect.poll(readEvents, { timeout: 20_000 }).toHaveLength(11);
  const latest = (await readEvents())[10];
  expect(latest.session_id).not.toBe(previous);
  expect(latest.task_parameters).toMatchObject({ clinical_level: 4, clinical_floor: 4 });
  expect(await readLevel()).toMatchObject({ current_level: 4, last_session_id: previous });
});

// Isolated real database and rendered content: seed the saved level, not the
// game response. Actual promotion evidence is tested by the production hook.
for (const { slug, testId } of [
  { slug: 'describe-guess', testId: 'describe-practice-item' },
  { slug: 'narrative-retell', testId: 'retell-practice-item' },
  { slug: 'thought-continuation', testId: 'thought-practice-item' },
]) {
  test(`${slug} restores the saved advanced practice tier into actual content`, async ({ anonPage: page, isolatedSession }) => {
    test.slow();
    const { session, client } = isolatedSession;
    const patient = await readPatient(client, session.user.id);
    const { error } = await client.from('clinical_progression_state').upsert({
      user_id: session.user.id, profile_id: patient.id, exercise_slug: slug,
      current_level: 3, stable_level: 3, progress_pct: 0, support_baseline: 0,
    }, { onConflict: 'profile_id,exercise_slug' });
    if (error) throw new Error('Cannot seed saved practice tier: ' + error.message);
    await page.goto('/exercise/' + slug);
    if (slug === 'thought-continuation') await page.getByRole('button', { name: 'Start Practice', exact: true }).click();
    const stimulus = page.getByTestId(testId);
    await expect(stimulus).toBeVisible({ timeout: 30000 });
    await expect(stimulus).toHaveAttribute('data-content-tier', '3');
    await expect(stimulus).toHaveAttribute('data-stimulus-id', /.+/);
    await expect(page.getByText(/Practice level 3 of 3/).first()).toBeVisible();
  });
}
