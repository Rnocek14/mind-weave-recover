import { expect, it } from "vitest";
import { cueEvidence, cueObservation, dailyDoseEvidence } from "../queueEvidence";
const domain = {slug:"speech",display_name:"Speech",dose_unit:"minutes"};
const target = {domain_slug:"speech",target_frequency:"daily",target_value:20,prescribed_by:"clinician"};
const log = {domain_slug:"speech",dose_value:12};
it("requires a recorded dose and one applicable prescribed minute target", () => {
  const compare = (targets = [target], logs = [log], domains = [domain]) => dailyDoseEvidence(targets,logs,domains,"2026-12-01");
  expect(compare()[0]).toContain("12 of 20");
  expect(compare([target],[])).toEqual([]);
  expect(compare([target,target])).toEqual([]);
  expect(compare([{...target,target_frequency:"weekly"}])).toEqual([]);
  expect(compare([target],[log],[{...domain,dose_unit:"reps"}])).toEqual([]);
});
it("compares only like production trials with explicit support and enough observations", () => {
  const params = {unified_trial_v1:true,trial_mode:"production",trial_mode_source:"response_input",interaction_mode:"independent",game_level:4,support_used:"independent"};
  const a=cueObservation("photo-naming",params)!;
  const b=cueObservation("photo-naming",{...params,support_used:"semantic_cue"})!;
  expect(cueObservation("photo-naming",{...params,support_used:null})).toBeNull();
  expect(cueObservation("photo-naming",{...params,trial_mode:"recognition"})).toBeNull();
  const past=Array.from({length:10},()=>({trial:a,recent:false}));
  const now=Array.from({length:10},()=>({trial:b,recent:true}));
  const example = {sessionId:"session", attemptId:"matched", at:10};
  const examples = {};
  const [reason] = cueEvidence([...past, ...now, {trial:b,recent:true,example},
    {trial:b,recent:true,example:{...example,attemptId:"older",at:5}},
    {trial:a,recent:true,example:{...example,attemptId:"independent",at:20}}], examples);
  expect(examples).toEqual({[reason]:example});
  expect(cueEvidence([...past,...now])[0]).toContain("10/10 scored production attempts this week vs 0/10");
  expect(cueEvidence([...past,...now.slice(1)])).toEqual([]);
  expect(cueEvidence([...past,...now.map(row=>({...row,trial:{...b,key:"another level"}}))])).toEqual([]);
});
