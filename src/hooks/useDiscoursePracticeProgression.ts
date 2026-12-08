import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadProgressionState, saveProgressionState, type ClinicalProgressionState } from '@/lib/progression/clinicalProgression';
import { applyDiscoursePracticeSession, practiceTier, startingPracticeTier, type DiscoursePracticeOutcome, type DiscoursePracticeSlug } from '@/lib/progression/discoursePracticeProgression';

interface Args {
  userId?: string | null;
  profileId?: string | null;
  sessionId?: string | null;
  exerciseSlug: DiscoursePracticeSlug;
}
interface Snapshot { scope: string; state: ClinicalProgressionState | null }
interface FlushResult { ok: boolean; leveledUp?: boolean; skipped?: boolean; error?: string }

function deadline<T>(promise: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Progression read timed out')), 5000);
    promise.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

export function useDiscoursePracticeProgression({ userId, profileId, sessionId, exerciseSlug }: Args) {
  const scope = JSON.stringify([userId, profileId, exerciseSlug]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const buffer = useMemo(() => ({
    outcomes: new Map<string, DiscoursePracticeOutcome>(),
    pending: new Set<Promise<void>>(),
    commit: null as Promise<FlushResult> | null,
  }), [scope, sessionId]);

  useEffect(() => {
    let cancelled = false;
    if (!userId || !profileId) return;
    deadline(loadProgressionState({ userId, profileId, exerciseSlug, strict: true })).then(
      state => { if (!cancelled) setSnapshot({ scope, state }); },
      error => {
        console.warn('[DiscoursePractice] read failed; practice available without progression writes', error);
        if (!cancelled) setSnapshot({ scope, state: null });
      },
    );
    return () => { cancelled = true; };
  }, [scope, userId, profileId, exerciseSlug]);

  const loaded = !userId || !profileId || snapshot?.scope === scope;
  const state = snapshot?.scope === scope ? snapshot.state : null;

  // Only accepted evidence with a successful raw event write is eligible.
  // Retries or duplicate callbacks cannot add the same stimulus twice.
  const track = useCallback((outcome: DiscoursePracticeOutcome | null, persisted: boolean | Promise<boolean>) => {
    if (!outcome || !sessionId || !userId || !profileId || buffer.commit) return;
    const pending = Promise.resolve(persisted).then(ok => {
      if (ok && !buffer.outcomes.has(outcome.key)) buffer.outcomes.set(outcome.key, outcome);
    }, () => {});
    buffer.pending.add(pending);
    void pending.then(() => buffer.pending.delete(pending));
  }, [buffer, sessionId, userId, profileId]);

  const flush = useCallback((): Promise<FlushResult> => {
    if (buffer.commit) return buffer.commit;
    if (!userId || !profileId || !sessionId || !state) return Promise.resolve({ ok: true, skipped: true });
    buffer.commit = (async () => {
      try {
        await Promise.allSettled([...buffer.pending]);
        if (!buffer.outcomes.size) return { ok: true, skipped: true };
        // Read again before writing so a failed initial read or a stale mount
        // cannot reset a patient's existing level. Never save fallback state.
        const previous = await deadline(loadProgressionState({ userId, profileId, exerciseSlug, strict: true }));
        const next = applyDiscoursePracticeSession(previous, [...buffer.outcomes.values()], sessionId);
        if (next === previous) return { ok: true, skipped: true };
        const saved = await saveProgressionState(next);
        if (!saved.ok) return saved;
        setSnapshot(current => current?.scope === scope ? { scope, state: next } : current);
        return { ok: true, leveledUp: next.currentLevel > previous.currentLevel };
      } catch (error) {
        console.warn('[DiscoursePractice] progression save failed', error);
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    })();
    return buffer.commit;
  }, [buffer, userId, profileId, sessionId, exerciseSlug, scope, state]);

  return { loaded, state, tier: practiceTier(state?.currentLevel), startingTier: startingPracticeTier(state), track, flush };
}
