import { describe, expect, it } from "vitest";
import { latestDecision } from "./ClinicianLevelsCard";
const row = {id:"a", session_id:"s", exercise_slug:"game", trial_index:0, created_at:"2026-12-01", difficulty:2, correct:true,
  graded_score:null, cue_level:null, difficulty_change_direction:null, difficulty_change_from:null, difficulty_change_to:null,
  difficulty_change_reason:null, escalation_block_reason:null, escalation_blocked:false, success_rate:null};
describe.each(["up", "down", "held"])("follow-up for %s", direction => {
  const decision = {...row, escalation_blocked:direction === "held", difficulty_change_direction:direction === "held" ? null : direction};
  const next = {...row, id:"b",trial_index:1};
  it("matches the next observed trial only within the same session", () => {
    expect(latestDecision([next,decision])?.next).toEqual(next);
    expect(latestDecision([decision,{...next,session_id:"other"}])?.next).toBeNull();
    expect(latestDecision([decision,next,{...next,id:"duplicate"}])?.next).toBeNull();
  });
});
