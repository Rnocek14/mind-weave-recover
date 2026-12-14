/**
 * Read-only, patient-scoped clinical evidence contract.
 * This is a retrieval aid, not a clinical outcome measure or an AI diagnosis.
 * No model, privileged key, or external provider is used.
 */
export interface EvidenceScope {
  profileId: string;
  userId: string;
}

export interface RecordingRow {
  id: string;
  attempt_id: string | null;
  profile_id: string | null;
  user_id: string;
  session_id: string | null;
  session: { id: string; profile_id: string | null; user_id: string } | null;
  exercise_slug: string;
  target_word: string | null;
  transcript: string | null;
  transcript_source: string | null;
  created_at: string;
  recording_duration_ms: number | null;
  audio_storage_path: string | null;
  attempt_number: number | null;
  cue_type_given: string | null;
  is_correct: boolean | null;
  analysis_status: string | null;
  did_speak: boolean | null;
  counts_toward_score: boolean | null;
  validity_label: string | null;
  clinician_validity_override: string | null;
}

export interface EvidenceClip {
  id: string;
  sessionId: string;
  attemptId: string | null;
  date: string;
  transcript: string;
  transcriptSource: string | null;
  durationMs: number;
  support: string | null;
  recordedCorrect: boolean | null;
  validity: "clinician-confirmed" | "recorded-valid" | "unverified";
}

export type ComparisonDirection = "later_correct" | "earlier_correct" | "same_recorded_outcome" | "unscored";
export interface EvidencePair {
  exercise: string;
  target: string;
  earlier: EvidenceClip;
  later: EvidenceClip;
  daysApart: number;
  direction: ComparisonDirection;
}

export interface EvidenceResult {
  profileId: string;
  days: number;
  from: string;
  through: string;
  scanned: number;
  eligible: number;
  truncated: boolean;
  pairCount: number;
  directions: Record<ComparisonDirection, number>;
  pairs: EvidencePair[];
}

export type EvidenceQuestion = "compare" | "changes";
export const MAX_ROWS = 3000;
export const MAX_PAIRS = 12;
export const DAY_MS = 86_400_000;
export const PLAYBACK_TTL_SECONDS = 60;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && uuidPattern.test(v);

function safePath(row: RecordingRow, scope: EvidenceScope): boolean {
  if (row.profile_id !== scope.profileId || row.user_id !== scope.userId ||
      !isId(row.session_id) || row.session?.id !== row.session_id ||
      row.session.profile_id !== scope.profileId || row.session.user_id !== scope.userId) return false;
  const parts = row.audio_storage_path?.split("/") ?? [];
  return parts.length === 3 && parts[0] === scope.userId && parts[1] === row.session_id &&
    /^[a-zA-Z0-9_-]+\.(webm|wav|ogg|mp4|m4a|mp3)$/i.test(parts[2]);
}

function eligible(row: RecordingRow, scope: EvidenceScope): boolean {
  if (!safePath(row, scope) || !isId(row.id) || row.analysis_status !== "complete" ||
      row.attempt_number !== 1 || row.did_speak === false ||
      !row.target_word?.trim() || !row.transcript?.trim() ||
      !Number.isFinite(Date.parse(row.created_at)) ||
      typeof row.recording_duration_ms !== "number" ||
      !Number.isFinite(row.recording_duration_ms) || row.recording_duration_ms < 500) return false;
  // A minimum capture-length filter excludes obvious clipped captures; it is
  // not a clinical threshold. Absence of validity metadata is not validation.
  if (row.clinician_validity_override && row.clinician_validity_override !== "patient") return false;
  if (row.clinician_validity_override !== "patient" &&
      (row.counts_toward_score === false ||
       (row.validity_label && row.validity_label !== "valid_attempt"))) return false;
  return true;
}

function clip(row: RecordingRow): EvidenceClip {
  return {
    id: row.id, sessionId: row.session_id!, attemptId: row.attempt_id,
    date: row.created_at, transcript: row.transcript!,
    transcriptSource: row.transcript_source, durationMs: row.recording_duration_ms!,
    support: row.cue_type_given?.trim().toLowerCase() || null,
    recordedCorrect: typeof row.is_correct === "boolean" ? row.is_correct : null,
    validity: row.clinician_validity_override === "patient" ? "clinician-confirmed"
      : row.validity_label === "valid_attempt" ? "recorded-valid" : "unverified",
  };
}

function direction(earlier: EvidenceClip, later: EvidenceClip): ComparisonDirection {
  if (earlier.recordedCorrect === null || later.recordedCorrect === null) return "unscored";
  if (!earlier.recordedCorrect && later.recordedCorrect) return "later_correct";
  if (earlier.recordedCorrect && !later.recordedCorrect) return "earlier_correct";
  return "same_recorded_outcome";
}

export function matchRecordings(
  rows: RecordingRow[], scope: EvidenceScope, question: EvidenceQuestion,
  days: number, from: string, through: string, truncated: boolean,
): EvidenceResult {
  const groups = new Map<string, RecordingRow[]>();
  const seen = new Set<string>();
  const seenPaths = new Set<string>();
  // Sort first, then deduplicate deterministically. Do not count retries or
  // duplicate references to the same audio as independent observations.
  const ordered = [...rows].sort((a, b) =>
    Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
  for (const row of ordered) {
    if (!eligible(row, scope) || seen.has(row.id) || seenPaths.has(row.audio_storage_path!) ||
        Date.parse(row.created_at) < Date.parse(from) || Date.parse(row.created_at) > Date.parse(through)) continue;
    seen.add(row.id);
    seenPaths.add(row.audio_storage_path!);
    const key = JSON.stringify([row.exercise_slug, row.target_word!.trim().toLowerCase(),
      row.cue_type_given?.trim().toLowerCase() || null]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const pairs: EvidencePair[] = [];
  for (const group of groups.values()) {
    const a = group[0];
    const b = group[group.length - 1];
    const daysApart = Math.floor((Date.parse(b.created_at) - Date.parse(a.created_at)) / DAY_MS);
    if (a.session_id === b.session_id || daysApart < 1) continue;
    const earlier = clip(a);
    const later = clip(b);
    pairs.push({
      exercise: a.exercise_slug, target: a.target_word!, earlier, later, daysApart,
      direction: direction(earlier, later),
    });
  }
  const directions: EvidenceResult["directions"] = {
    later_correct: 0, earlier_correct: 0, same_recorded_outcome: 0, unscored: 0,
  };
  for (const pair of pairs) directions[pair.direction]++;
  const changed = (p: EvidencePair) => p.direction === "later_correct" || p.direction === "earlier_correct";
  pairs.sort((a, b) =>
    (question === "changes" ? Number(changed(b)) - Number(changed(a)) : 0) ||
    b.daysApart - a.daysApart || a.earlier.id.localeCompare(b.earlier.id));
  return {
    profileId: scope.profileId, days, from, through, scanned: rows.length, eligible: seen.size,
    truncated, pairCount: pairs.length, directions, pairs: pairs.slice(0, MAX_PAIRS),
  };
}

// Deliberately narrow transport contract. The production adapter uses only the
// caller's JWT and existing RLS; it must never instantiate an admin client.
export interface EvidenceAccess {
  actor(): Promise<string | null>;
  scope(actor: string, profileId: string): Promise<EvidenceScope | null>;
  history(scope: EvidenceScope, from: string, through: string): Promise<{ rows: RecordingRow[]; truncated: boolean }>;
  recording(scope: EvidenceScope, id: string): Promise<RecordingRow | null>;
  sign(path: string, seconds: number): Promise<string | null>;
}

const headers = {
  "Content-Type": "application/json", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

export async function handleClinicalEvidence(
  request: Request, access: EvidenceAccess, now = new Date(),
): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return respond(405, { error: "method_not_allowed" });
  try {
    const actor = await access.actor();
    if (!actor) return respond(401, { error: "unauthorized" });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return respond(400, { error: "invalid_request" });
      body = parsed as Record<string, unknown>;
    } catch {
      return respond(400, { error: "invalid_request" });
    }
    if (!isId(body.profileId)) return respond(400, { error: "invalid_profile" });
    const search = body.operation === "search";
    const playback = body.operation === "play";
    if ((!search && !playback) ||
        (search && (!(body.question === "compare" || body.question === "changes") ||
          typeof body.days !== "number" || ![30, 90, 180, 365].includes(body.days))) ||
        (playback && !isId(body.recordingId))) return respond(400, { error: "invalid_request" });
    const scope = await access.scope(actor, body.profileId);
    if (!scope || scope.profileId !== body.profileId) return respond(403, { error: "recording_access_required" });
    const stillAllowed = async () => {
      const current = await access.scope(actor, scope.profileId);
      return current?.profileId === scope.profileId && current?.userId === scope.userId;
    };

    if (search) {
      const days = body.days as number;
      const through = now.toISOString();
      const from = new Date(now.getTime() - days * DAY_MS).toISOString();
      const { rows, truncated } = await access.history(scope, from, through);
      if (!await stillAllowed()) return respond(403, { error: "recording_access_required" });
      const result = matchRecordings(rows.slice(0, MAX_ROWS), scope, body.question as EvidenceQuestion,
        days, from, through, truncated || rows.length > MAX_ROWS);
      return respond(200, result);
    }

    const row = await access.recording(scope, body.recordingId as string);
    if (!row || row.id !== body.recordingId || !eligible(row, scope)) {
      return respond(404, { error: "recording_unavailable" });
    }
    if (!await stillAllowed()) return respond(403, { error: "recording_access_required" });
    const url = await access.sign(row.audio_storage_path!, PLAYBACK_TTL_SECONDS);
    if (!url) return respond(404, { error: "recording_unavailable" });
    return respond(200, { profileId: scope.profileId, recordingId: row.id, signedUrl: url, expiresIn: PLAYBACK_TTL_SECONDS });
  } catch {
    // Do not echo request content, transcripts, identifiers, or raw DB errors.
    return respond(503, { error: "evidence_unavailable" });
  }
}
