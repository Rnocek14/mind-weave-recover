// Visual support uses the game's 0–3 reveal scale. A spoken or written stall
// prompt is still assistance when the visual-fading feature is disabled.
export function retellEvidence(coverage: number, skipped: boolean, maxReveal: number, stallCount: number) {
  return {
    correct: !skipped && coverage >= 0.6,
    cueLevel: Math.max(maxReveal, stallCount > 0 ? 1 : 0),
    gradedScore: coverage,
    timedOut: skipped,
  };
}
