import { Buffer } from "node:buffer";

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const audioTypes = new Set(["audio/webm", "audio/mp4", "audio/wav", "audio/x-wav", "audio/mpeg", "audio/ogg", "audio/aac", "video/webm", "video/mp4"]);

export const escapeHtml = (value) => String(value ?? "").replace(
  /[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character],
);

export function audioType(value) {
  const type = value?.split(";")[0].trim().toLowerCase();
  if (!audioTypes.has(type)) return "application/octet-stream";
  return type.replace(/^video\//, "audio/");
}

export async function readAudio(response) {
  if (!response.ok || !response.body) throw new Error("Audio unavailable");
  if (Number(response.headers.get("content-length")) > MAX_AUDIO_BYTES) {
    await response.body.cancel();
    throw new Error("Audio exceeds export limit");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_AUDIO_BYTES) {
        await reader.cancel();
        throw new Error("Audio exceeds export limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!length) throw new Error("Audio unavailable");
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export function summary(samples) {
  return samples.map(({ storage_path, mime_type, ...evidence }) => evidence);
}

export function compare(samples) {
  const eligible = samples.filter((sample) =>
    sample.target?.trim() && sample.analysis_version && sample.cue_level != null &&
    sample.analysis_status === "complete" && sample.counts_toward_score === true &&
    typeof sample.is_correct === "boolean"
  );
  const groups = new Map();
  for (const sample of eligible) {
    const key = JSON.stringify([sample.exercise_slug, sample.target.trim().toLowerCase(), sample.cue_level, sample.analysis_version]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sample);
  }
  return [...groups.values()].flatMap((group) => {
    const earlier = [...group].reverse().find((sample) => !sample.is_correct);
    const later = earlier && group.find((sample) =>
      sample.is_correct && Date.parse(sample.recorded_at) > Date.parse(earlier.recorded_at) &&
      sample.session_id !== earlier.session_id && sample.storage_path !== earlier.storage_path
    );
    return later ? [{ earlier: summary([earlier])[0], later: summary([later])[0] }] : [];
  }).slice(0, 10);
}

export function progressReport(samples) {
  const exercises = new Map();
  for (const sample of samples) {
    if (!exercises.has(sample.exercise_slug)) {
      exercises.set(sample.exercise_slug, { exercise: sample.exercise_slug, recorded_attempts: 0, scored_attempts: 0, scored_correct: 0 });
    }
    const row = exercises.get(sample.exercise_slug);
    row.recorded_attempts++;
    if (sample.analysis_status === "complete" && sample.counts_toward_score === true && typeof sample.is_correct === "boolean") {
      row.scored_attempts++;
      if (sample.is_correct) row.scored_correct++;
    }
  }
  return {
    exercises: [...exercises.values()],
    matched_examples: compare(samples),
    interpretation: "Recorded practice evidence only. Scored attempts require completed analysis and scoring eligibility. Matched examples share exercise, target, cue level and analysis version across sessions. Examples are selected for review and do not measure overall recovery.",
  };
}

export function comparisonHtml(samples, recordings) {
  const panels = samples.map((sample, index) => {
    const { bytes, type } = recordings[index];
    if (!audioTypes.has(type)) throw new Error("Unsupported audio format");
    const base64 = Buffer.from(bytes).toString("base64");
    const extension = type.split("/")[1].replace("x-wav", "wav").replace("mpeg", "mp3");
    return `<section><h2>${index === 0 ? "Earlier" : "Later"}</h2>
      <p>${escapeHtml(sample.recorded_at)} · ${escapeHtml(sample.exercise_slug)} · ${escapeHtml(sample.target)}</p>
      <p>Recorded cue level ${escapeHtml(sample.cue_level ?? "Unavailable")} · Attempt ${escapeHtml(sample.attempt_id)}</p>
      <audio controls preload="none"><source src="data:${type};base64,${base64}" type="${type}"></audio>
      <p><a download="recording-${index + 1}.${extension}" href="data:${type};base64,${base64}">Download original recording</a></p></section>`;
  }).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src data:; style-src 'unsafe-inline'">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>NeuroSpark audio comparison</title>
    <style>body{font:1rem system-ui;margin:2rem auto;padding:0 1rem;max-width:48rem;color:#15282b}section{padding:1rem;margin:1rem 0;background:#eef5f5;border-radius:.5rem}audio{width:100%}</style>
    <h1>NeuroSpark audio comparison</h1>
    <p>Two original practice recordings. Compare prompt, cue level and session context before interpreting the difference.</p>
    ${panels}</html>`;
}
