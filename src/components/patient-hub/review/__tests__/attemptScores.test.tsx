import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AttemptScores } from "../AttemptScores";
import type { TrialData } from "@/hooks/useSessionDetail";

it("keeps naming credit distinct from sound accuracy and excludes taps, noise and ambiguous legacy modes", () => {
  const trial = {
    target_word: "sun", exercise_slug: "photo_naming", is_correct: true,
    taskParameters: { unified_trial_v1: true, trial_mode: "production", trial_mode_source: "response_input" },
    gop_data: { source: "azure", words: [{ word: "sun", phonemes: [{ phoneme: "s", accuracyScore: 0 }, { phoneme: "n", accuracyScore: null }] }] },
  } as TrialData;
  render(<AttemptScores trials={[trial, { ...trial, counts_toward_score: false },
    { ...trial, taskParameters: { ...trial.taskParameters, trial_mode: "recognition" } },
    { ...trial, taskParameters: { ...trial.taskParameters, trial_mode_source: null } }]} />);
  expect(screen.getAllByText(/Lowest measured sound.*initial s.*0\/100/)).toHaveLength(1);
  expect(screen.getByText("Produce the answer · Correct")).toBeTruthy();
  expect(screen.getByText("Recognize the answer · Correct")).toBeTruthy();
  expect(screen.getByText("Response mode unrecorded · Correct")).toBeTruthy();
});

it("compares the same sound position across distinct words and attempts", () => {
  const trials = ["sun", "soap", "house"].map((word, i) => ({
    target_word: word, attempt_id: String(i), exercise_slug: "photo_naming", is_correct: true,
    taskParameters: { unified_trial_v1: true, trial_mode: "production", trial_mode_source: "response_input" },
    gop_data: { source: "azure", words: [{word, phonemes: (i === 2 ? ["h","s"] : ["s","x"]).map((phoneme,j) => ({phoneme,accuracyScore:j === 0 ? 30 + i * 20 : 90}))}] },
  } as TrialData));
  render(<AttemptScores trials={trials} />);
  expect(screen.getByText("initial s · production · 40/100 · 2 attempts · sun, soap")).toBeTruthy();
});
