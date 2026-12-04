import type { TrialData } from "@/hooks/useSessionDetail";
import { isScoredClinicalEvidence } from "@/lib/clinical/scoredEvidence";

export function recordedMode(t: TrialData) {
  const task = t.taskParameters;
  if (t.exercise_slug?.replace(/-/g, "_") === "photo_naming" && task?.trial_mode_source !== "response_input") return;
  if (task?.unified_trial_v1 === true) return task.trial_mode;
}

type Sound = { word: string; sound: string; position: string; score: number };

function measuredSounds(t: TrialData): Sound[] {
  const mode = recordedMode(t);
  if (mode !== "production" && mode !== "scaffolded") return [];
  if (!isScoredClinicalEvidence(t) || t.gop_data?.source !== "azure" || !Array.isArray(t.gop_data.words)) return [];
  const sounds: Sound[] = [];
  for (const word of t.gop_data.words) {
    if (typeof word?.word !== "string" || !Array.isArray(word.phonemes)) continue;
    word.phonemes.forEach((phone: { phoneme?: string; accuracyScore?: number } | null, index: number) => {
      const score = phone?.accuracyScore;
      if (typeof phone?.phoneme !== "string" || !phone.phoneme.trim() || typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) return;
      const position = word.phonemes.length === 1 ? "only sound" : index === 0 ? "initial" : index === word.phonemes.length - 1 ? "final" : "medial";
      sounds.push({ word: word.word, sound: phone.phoneme, position, score });
    });
  }
  return sounds.sort((a, b) => a.score - b.score);
}

function recurringSounds(rows: { trial: TrialData; sounds: Sound[] }[]) {
  const groups = new Map<string, { label: string; words: Set<string>; attempts: Set<string>; sum: number; count: number }>();
  for (const { trial, sounds } of rows) {
    if (!trial.attempt_id) continue;
    for (const s of sounds) {
      const mode = recordedMode(trial) === "scaffolded" ? "supported" : "production";
      const label = `${s.position} ${s.sound} · ${mode}`;
      const group = groups.get(label) ?? { label, words: new Set<string>(), attempts: new Set<string>(), sum: 0, count: 0 };
      group.words.add(s.word.trim().toLowerCase());
      group.attempts.add(trial.attempt_id);
      group.sum += s.score;
      group.count++;
      groups.set(label, group);
    }
  }
  return [...groups.values()].filter(g => g.words.size >= 2 && g.attempts.size >= 2)
    .sort((a, b) => a.sum / a.count - b.sum / b.count).slice(0, 3);
}

export function AttemptScores({ trials }: { trials: TrialData[] }) {
  if (!trials.length) return null;
  const rows = trials.map(trial => ({ trial, sounds: measuredSounds(trial) }));
  const recurring = recurringSounds(rows);
  return <div>
    {recurring.length > 0 && <div className="mb-3 text-sm">
      <p className="font-medium">Lowest average sound scores across words this session</p>
      <ul>{recurring.map(g => <li key={g.label}>{g.label} · {Math.round(g.sum / g.count)}/100 · {g.attempts.size} attempts · {[...g.words].join(", ")}</li>)}</ul>
    </div>}
    <details className="mb-4 rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Task results and sound scores by attempt</summary>
    <ol className="mt-3 space-y-3">
      {rows.map(({ trial, sounds }, index) => {
        const mode = recordedMode(trial);
        const label = mode === "recognition" ? "Recognize the answer" : mode === "production" ? "Produce the answer" : mode === "scaffolded" ? "Respond with support" : "Response mode unrecorded";
        const result = !isScoredClinicalEvidence(trial) ? "Excluded from scoring" : trial.is_correct == null ? "Result unavailable" : trial.is_correct ? "Correct" : "Incorrect";
        return <li key={trial.attempt_id || index} className="border-t pt-2">
          <p className="font-medium">{index + 1}. {trial.target_word || trial.exercise_slug || "Attempt"}</p>
          <p>{label} · {result}</p>
          {sounds.length ? <details className="mt-1">
            <summary className="cursor-pointer">Lowest measured sound · {sounds[0].word} · {sounds[0].position} {sounds[0].sound} · {sounds[0].score}/100</summary>
            <p className="my-1 text-muted-foreground">Azure pronunciation estimates for this attempt, lowest first.</p>
            <ul>{sounds.map((s, i) => <li key={i}>{s.word} · {s.position} {s.sound} · {s.score}/100</li>)}</ul>
          </details> : mode !== "recognition" && <p className="text-muted-foreground">No eligible sound score.</p>}
        </li>;
      })}
    </ol>
  </details></div>;
}
