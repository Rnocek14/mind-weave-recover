import { Link } from "react-router-dom";
import { patientReviewUrl } from "@/lib/clinical/patientReviewUrl";
import { useQuery } from "@tanstack/react-query";
import { CLINICAL_LADDER_REGISTRY } from "@/lib/clinicalLadderRegistry";
import { Layers } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readAllById } from "@/lib/clinical/readAllById";
import { toProgressionSlug } from "@/lib/exerciseSlugNormalizer";
import { getGameClinicalProfile } from "@/lib/leveling/clinicalRungs";

const logFields = "id, session_id, cue_level, correct, graded_score, difficulty_change_reason, escalation_block_reason, exercise_slug, trial_index, created_at, difficulty, difficulty_change_direction, difficulty_change_from, difficulty_change_to, escalation_blocked, success_rate" as const;
type Trial = { id: string; session_id: string | null; cue_level: number | null; correct: boolean | null; graded_score: number | null;
  difficulty_change_reason: string | null; escalation_block_reason: string | null; exercise_slug: string; trial_index: number; created_at: string; difficulty: number;
  difficulty_change_direction: string | null; difficulty_change_from: number | null; difficulty_change_to: number | null;
  escalation_blocked: boolean; success_rate: number | null };
type Stage = { exercise_slug: string; current_level: number; progress_pct?: number; consecutive_success_sessions?: number; last_updated_at: string };

async function readRecentTrials(profileId: string, since: string) {
  const [tagged, sessions] = await Promise.all([
    readAllById(after => {
      let q = supabase.from("adaptation_trial_logs").select(logFields).eq("profile_id", profileId)
        .gte("created_at", since).order("id").limit(500);
      if (after) q = q.gt("id", after);
      return q;
    }),
    readAllById(after => {
      let q = supabase.from("sessions").select("id").eq("profile_id", profileId)
        .or(`ended_at.is.null,ended_at.gte.${since},started_at.gte.${since}`).order("id").limit(500);
      if (after) q = q.gt("id", after);
      return q;
    }),
  ]);
  // Some older log rows identify the patient only through their session.
  // There is no PostgREST foreign key from adaptation_trial_logs to sessions.
  for (let i = 0; i < sessions.length; i += 100) {
    const ids = sessions.slice(i, i + 100).map(session => session.id);
    const legacy = await readAllById(after => {
      let q = supabase.from("adaptation_trial_logs").select(logFields)
        .is("profile_id", null).in("session_id", ids).gte("created_at", since).order("id").limit(500);
      if (after) q = q.gt("id", after);
      return q;
    });
    tagged.push(...legacy);
  }
  return tagged;
}

function presentedDifficulty(trial: Trial) {
  return trial.difficulty_change_from ?? (["up", "down"].includes(trial.difficulty_change_direction ?? "") ? null : trial.difficulty);
}

export function latestDecision(trials: Trial[]) {
  const ordered = [...trials].sort((a,b) => b.created_at.localeCompare(a.created_at) || b.trial_index - a.trial_index || b.id.localeCompare(a.id));
  const decision = ordered.find(t => t.escalation_blocked || ["up","down"].includes(t.difficulty_change_direction ?? ""));
  if (!decision) return null;
  const matches = decision.session_id ? ordered.filter(t => t.session_id === decision.session_id &&
    t.created_at >= decision.created_at && t.trial_index === decision.trial_index + 1) : [];
  return { decision, next: matches.length === 1 ? matches[0] : null };
}

export function groupPracticeLevels(stages: Stage[], trials: Trial[]) {
  const rows = new Map<string, { slug: string; stage?: Stage; latest?: Trial; history: Trial[]; count: number }>();
  function game(raw: string) {
    const slug = toProgressionSlug(raw);
    const row = rows.get(slug) ?? { slug, history: [], count: 0 };
    rows.set(slug, row);
    return row;
  }
  for (const stage of stages) {
    const row = game(stage.exercise_slug);
    if (!row.stage || stage.last_updated_at > row.stage.last_updated_at) row.stage = stage;
  }
  for (const trial of trials) {
    const row = game(trial.exercise_slug);
    row.history.push(trial);
    row.count++;
    const last = row.latest;
    if (!last || trial.created_at > last.created_at || (trial.created_at === last.created_at &&
      (trial.trial_index > last.trial_index || (trial.trial_index === last.trial_index && trial.id > last.id)))) row.latest = trial;
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
}

export function ClinicianLevelsCard({ userId, profileId }: { userId: string; profileId: string }) {
  const stages = useQuery({
    queryKey: ["clinician-saved-stage", userId, profileId], retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("clinical_progression_state")
        .select("exercise_slug, current_level, last_updated_at, progress_pct, consecutive_success_sessions").eq("profile_id", profileId);
      if (error) throw error;
      return data;
    },
  });
  const trials = useQuery({ queryKey: ["clinician-task-difficulty", userId, profileId], retry: false,
    queryFn: () => readRecentTrials(profileId, new Date(Date.now() - 14 * 86400000).toISOString()) });
  const rows = groupPracticeLevels(stages.data ?? [], trials.data ?? []);
  return <Card className="space-y-3 p-5">
    <h2 className="flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4 text-primary" />Skill level and task difficulty</h2>
    <p className="text-xs text-muted-foreground">Saved stage across sessions and the latest practice difficulty in the past 14 days.</p>
    {stages.isError && <p role="alert" className="text-sm">Saved stages unavailable. <Button variant="link" size="sm" onClick={() => stages.refetch()}>Retry stages</Button></p>}
    {trials.isError && <p role="alert" className="text-sm">Practice difficulty unavailable. <Button variant="link" size="sm" onClick={() => trials.refetch()}>Retry practice</Button></p>}
    {stages.isPending || trials.isPending ? <p role="status" className="text-sm">Loading practice levels…</p> :
      !rows.length && !stages.isError && !trials.isError ? <p className="text-sm text-muted-foreground">No saved stage or recent adaptation trials for this patient.</p> :
      <ul className="divide-y">{rows.map(({ slug, stage, latest, history, count }) => {
        // Some engines store the post-decision difficulty on the row. The explicit
        // from/to pair preserves the challenge the person actually received.
        const evidence = latestDecision(history);
        const presented = latest ? presentedDifficulty(latest) : null;
        const profile = getGameClinicalProfile(slug);
        const ladder = CLINICAL_LADDER_REGISTRY[slug];
        const rung = stage && ladder?.status === "full" ? ladder.rows?.find(row => row.level === stage.current_level) : undefined;
        return <li key={slug} className="space-y-1.5 py-2">
          <div className="text-sm font-medium">{profile?.title ?? slug.replace(/-/g, " ")}</div>
          {profile?.dominantAxis && <p className="text-xs text-muted-foreground">Practice target · {profile.dominantAxis}</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-semibold text-primary">{stage ? `Saved L${stage.current_level}` : stages.isError ? "Stage unavailable" : "No saved stage"}</span>
            {latest && <span>{presented == null ? "Presented difficulty unknown" : `Presented D${presented}`}</span>}
            {latest?.difficulty_change_to != null && <span>Next D{latest.difficulty_change_to}</span>}
          </div>
          {evidence && <details className="text-sm">
            <summary className="cursor-pointer">Latest difficulty decision · {evidence.decision.escalation_blocked ? "increase held" : evidence.decision.difficulty_change_direction === "up" ? "increased" : "reduced"}</summary>
            <p>Reason · {(evidence.decision.escalation_block_reason || evidence.decision.difficulty_change_reason || "Unrecorded").replace(/_/g, " ")}</p>
            {evidence.decision.cue_level != null && <p>Recorded cue level on this attempt · {evidence.decision.cue_level}</p>}
            {evidence.next ? <p>Next recorded attempt · engine difficulty {presentedDifficulty(evidence.next) ?? "unknown"} · {evidence.next.correct == null ? "outcome unrecorded" : evidence.next.correct ? "met task criterion" : "below task criterion"}
              {evidence.next.cue_level != null && ` · recorded cue level ${evidence.next.cue_level}`}
              {slug === "narrative-retell" && evidence.next.graded_score != null && ` · ${Math.round(evidence.next.graded_score * 100)}% story coverage`}</p>
              : <p>Next attempt unconfirmed in this session.</p>}
            {evidence.decision.session_id && <Link className="underline" to={patientReviewUrl(profileId, evidence.decision.session_id)}>Review session</Link>}
          </details>}
          {rung && <p className="text-sm">Stage goal: {rung.description}</p>}
          {stage && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer py-1">Saved stage details</summary>
            {stage.current_level < 8 && stage.progress_pct != null && <p>Recorded progress toward the next stage: {Math.round(stage.progress_pct)}%.</p>}
            {stage.consecutive_success_sessions != null && <p>Consecutive sessions recorded as successful: {stage.consecutive_success_sessions}.</p>}
            <p>Last saved {new Date(stage.last_updated_at).toLocaleDateString()}.</p>
            {rung && <p>{rung.tierStatusDetail}</p>}
            {!rung && <p>A reviewed stage description is unavailable for this game and level.</p>}
          </details>}
          <div className="text-xs text-muted-foreground">{trials.isError ? "Trial count unavailable" : `${count} recorded adaptation ${count === 1 ? "trial" : "trials"}`}
            {latest?.escalation_blocked && " · Increase held on last trial"}
            {latest?.success_rate != null && ` · Last recorded success rate ${Math.round(latest.success_rate * 100)}%`}
          </div>
        </li>;
      })}</ul>}
  </Card>;
}
