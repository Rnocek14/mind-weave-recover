import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.81.1";
import { handleClinicalEvidence, MAX_ROWS, type EvidenceAccess, type RecordingRow, type EvidenceScope } from "./handler.ts";

const columns = "id,attempt_id,profile_id,user_id,session_id,session:sessions!utterance_analyses_session_id_fkey!inner(id,profile_id,user_id),exercise_slug,target_word,transcript,transcript_source,created_at,recording_duration_ms,audio_storage_path,attempt_number,cue_type_given,is_correct,analysis_status,did_speak,counts_toward_score,validity_label,clinician_validity_override";

serve(async (request) => {
  const auth = request.headers.get("Authorization") ?? "";
  // No service role. Database and private Storage enforce the actual caller's RLS.
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const scopedQuery = (scope: EvidenceScope) => client.from("utterance_analyses")
    .select(columns)
    .eq("profile_id", scope.profileId).eq("user_id", scope.userId)
    .eq("session.profile_id", scope.profileId).eq("session.user_id", scope.userId)
    .not("audio_storage_path", "is", null);
  const access: EvidenceAccess = {
    async actor() {
      if (!/^Bearer\s+\S+$/i.test(auth)) return null;
      const { data, error } = await client.auth.getUser();
      return error ? null : data.user?.id ?? null;
    },
    async scope(actor, profileId) {
      // Even an administrator must have an active clinician assignment and
      // explicit recording opt-in in this new workflow.
      const assigned = await client.rpc("is_assigned_clinician", {
        _clinician_id: actor, _profile_id: profileId,
      });
      if (assigned.error || assigned.data !== true) return null;
      const permission = await client.from("clinician_recording_permissions")
        .select("profile_id").eq("profile_id", profileId).maybeSingle();
      if (permission.error || permission.data?.profile_id !== profileId) return null;
      const profile = await client.from("profiles").select("id,user_id")
        .eq("id", profileId).eq("profile_kind", "patient").maybeSingle();
      if (profile.error || !profile.data?.user_id) return null;
      return { profileId, userId: profile.data.user_id };
    },
    async history(scope, from, through) {
      const rows: RecordingRow[] = [];
      const pageSize = 500;
      // Fetch one additional row to disclose incomplete history. Use stable
      // ordering and bounded pages under the user's row permissions.
      for (let offset = 0; offset <= MAX_ROWS; offset += pageSize) {
        const limit = Math.min(pageSize, MAX_ROWS + 1 - offset);
        const { data, error } = await scopedQuery(scope)
          .gte("created_at", from).lte("created_at", through)
          .eq("attempt_number", 1).eq("analysis_status", "complete")
          .order("created_at", { ascending: true }).order("id", { ascending: true })
          .range(offset, offset + limit - 1);
        if (error || !data) throw new Error("History unavailable");
        rows.push(...data as unknown as RecordingRow[]);
        if (data.length < limit || rows.length > MAX_ROWS) break;
      }
      return { rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS };
    },
    async recording(scope, id) {
      const { data, error } = await scopedQuery(scope).eq("id", id).maybeSingle();
      if (error) throw new Error("Recording lookup failed");
      return data as unknown as RecordingRow | null;
    },
    async sign(path, seconds) {
      // This Storage policy independently checks assignment, permission, owner
      // and session linkage. Do not use the existing admin-review signer here.
      const { data, error } = await client.storage.from("session-recordings").createSignedUrl(path, seconds);
      return error ? null : data?.signedUrl ?? null;
    },
  };
  return handleClinicalEvidence(request, access);
});
