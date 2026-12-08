import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  logExerciseEvent: vi.fn(),
  startTrial: vi.fn(),
  calculateReactionTime: vi.fn(),
  logAdaptationTrial: vi.fn(),
  flushAdaptation: vi.fn(),
  flushMasteryShadow: vi.fn(),
  recordLastTrial: vi.fn(),
}));

vi.mock('@/hooks/useExerciseTelemetry', () => ({
  useExerciseTelemetry: () => ({
    logTrial: mocks.logExerciseEvent,
    startTrial: mocks.startTrial,
    calculateReactionTime: mocks.calculateReactionTime,
  }),
}));

vi.mock('@/hooks/useAdaptationTrialLogger', () => ({
  useAdaptationTrialLogger: () => ({
    logTrial: mocks.logAdaptationTrial,
    flush: mocks.flushAdaptation,
  }),
}));

vi.mock('@/lib/mastery/flushMasteryShadow', () => ({
  flushMasteryShadow: mocks.flushMasteryShadow,
}));

vi.mock('@/lib/feedback/lastTrial', () => ({
  recordLastTrial: mocks.recordLastTrial,
}));

import { useTrialSubmission, type ProgressionAdapter } from './useTrialSubmission';
import type { UnifiedTrialInput, UnifiedTrialSummary } from '@/lib/trial/types';

const input: UnifiedTrialInput = {
  profileId: 'profile-1',
  sessionId: 'session-1',
  gameId: 'photo-naming',
  level: 1,
  isCorrect: true,
  supportUsed: 'independent',
  latencyMs: 500,
  taskParameters: {
    unified_route_adaptation_log: true,
  },
};

function progression(): ProgressionAdapter {
  return {
    recordTrialOutcome: vi.fn(),
    flushAtSessionEnd: vi.fn(async () => ({ ok: true })),
    state: { currentLevel: 1, progressPct: 25, supportBaseline: 0 },
    __bufferedTrialCount: vi.fn(() => 1),
  };
}

describe('useTrialSubmission persistence gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.flushAdaptation.mockResolvedValue(undefined);
    mocks.flushMasteryShadow.mockResolvedValue(undefined);
  });

  it('does not route adaptation or progression when the raw clinical event was not persisted', async () => {
    mocks.logExerciseEvent.mockResolvedValue(false);
    const p = progression();

    const { result } = renderHook(() =>
      useTrialSubmission({
        userId: 'user-1',
        profileId: 'profile-1',
        sessionId: 'session-1',
        exerciseSlug: 'photo-naming',
        progression: p,
        debug: false,
      }),
    );

    let summary: UnifiedTrialSummary | undefined;
    await act(async () => {
      summary = await result.current.submitTrial(input);
    });

    expect(mocks.logExerciseEvent).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({
      ok: false,
      routed: {
        exerciseEvents: false,
        adaptationTrialLogs: false,
        progressionBuffered: false,
      },
    });
    expect(mocks.logAdaptationTrial).not.toHaveBeenCalled();
    expect(p.recordTrialOutcome).not.toHaveBeenCalled();
  });

  it('routes each downstream layer once after the raw clinical event is persisted', async () => {
    mocks.logExerciseEvent.mockResolvedValue(true);
    const p = progression();

    const { result } = renderHook(() =>
      useTrialSubmission({
        userId: 'user-1',
        profileId: 'profile-1',
        sessionId: 'session-1',
        exerciseSlug: 'photo-naming',
        progression: p,
        debug: false,
      }),
    );

    let summary: UnifiedTrialSummary | undefined;
    await act(async () => {
      summary = await result.current.submitTrial(input);
    });

    expect(mocks.logExerciseEvent).toHaveBeenCalledTimes(1);
    expect(mocks.logAdaptationTrial).toHaveBeenCalledTimes(1);
    expect(p.recordTrialOutcome).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({
      ok: true,
      routed: {
        exerciseEvents: true,
        adaptationTrialLogs: true,
        progressionBuffered: true,
      },
    });
  });
  it('waits for the final accepted trial to persist and buffer before flushing progression', async () => {
    let resolveWrite!: (value: boolean) => void;
    mocks.logExerciseEvent.mockImplementation(() => new Promise<boolean>(resolve => { resolveWrite = resolve; }));
    const p = progression();
    const { result } = renderHook(() => useTrialSubmission({
      userId: 'user-1', profileId: 'profile-1', sessionId: 'session-1',
      exerciseSlug: 'photo-naming', progression: p, debug: false,
    }));

    const pending = result.current.submitTrial(input);
    const commit = result.current.commitSession();
    await act(async () => { await Promise.resolve(); });
    expect(p.flushAtSessionEnd).not.toHaveBeenCalled();
    expect(mocks.flushAdaptation).not.toHaveBeenCalled();

    await act(async () => {
      resolveWrite(true);
      await pending;
      await commit;
    });
    expect(p.recordTrialOutcome).toHaveBeenCalledTimes(1);
    expect(p.flushAtSessionEnd).toHaveBeenCalledTimes(1);
    expect(vi.mocked(p.recordTrialOutcome).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(p.flushAtSessionEnd).mock.invocationCallOrder[0]);
  });

  it('waits for a failed final write but does not credit it', async () => {
    let resolveWrite!: (value: boolean) => void;
    mocks.logExerciseEvent.mockImplementation(() => new Promise<boolean>(resolve => { resolveWrite = resolve; }));
    const p = progression();
    const { result } = renderHook(() => useTrialSubmission({
      userId: 'user-1', profileId: 'profile-1', sessionId: 'session-1',
      exerciseSlug: 'photo-naming', progression: p, debug: false,
    }));
    const pending = result.current.submitTrial(input);
    const commit = result.current.commitSession();
    await act(async () => { await Promise.resolve(); });
    expect(p.flushAtSessionEnd).not.toHaveBeenCalled();
    await act(async () => {
      resolveWrite(false);
      await pending;
      await commit;
    });
    expect(p.recordTrialOutcome).not.toHaveBeenCalled();
    expect(p.flushAtSessionEnd).toHaveBeenCalledTimes(1);
  });
});
