# NeuroSpark Communities • development preview

Build the daily lesson preview from the repository root with the application dependencies installed. Use Node 24 and esbuild 0.25.0. Keep the generated HTML outside the application.

    node communities/build.mjs /tmp/Communities-Preview.html
    node communities/parity.mjs

Open the generated HTML directly. Use 2468 with fictional profiles only. The original NeuroSpark-Communities.html remains the standalone V1 demo. The new template requires the build step.

The new preview calls generateDailyLesson, getAccessibleExercises and buildProgressionPlanningSignals directly. It uses a restricted exercise list, current readiness, assessment scores and a severity flag. Only the pure progression reducer is used. Bundling replaces its Supabase import with an inert module to prevent household auth initialization. The four synthetic scenarios exercise different activity mixes. Robert's prior struggle changes which exercise comes first.

Choose Margaret for both interactive exercises. Minimal Pairs uses the application’s useMinimalPairsGame hook and photo bank with an adult-only wrapper, browser speech synthesis and three trials. The preview bundle disables cross-user word recency storage. Picture Naming draws three training items using getTrialsForLevel. Reveals and hints are observations only. No voice recording or speech recognition. Other blocks use illustrative prompts. Timing, difficulty and cue values are checked for parity but the preview does not implement the full exercise players. It uses neutral trial history, no learning rates or recency adjustments, and no full clinical profile. Only picture selections are scored. No audio retention or clinical writes. The handoff outcome tracks the preview only.

## Isolated checks

Use Node 24. Install dependencies in a temporary copy of this directory, outside the application package.

    cp /tmp/Communities-Preview.html .
    npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3 jsdom@20.0.3 playwright
    node test.mjs
    DOM=1 node test.mjs
    npx playwright install chromium
    TABLET=1 node test.mjs

Run the DOM and browser suites in separate processes. Both use the real schema with simulated auth.uid and an in-memory SQL bridge. The staff account is a fixture. These checks do not exercise GoTrue, PostgREST or an actual tablet.

## Local authentication integration

Only for a disposable local Supabase instance with synthetic profiles. Apply schema.sql, lesson.sql, attempts.sql, review.sql and catalog.sql in sequence after the app schema. Seed organizations, sites, members and enrollments as the database owner. Seed lesson_access with an enrollment ID, nonempty approved exercise slugs, IANA time zone and future expiry. Require an explicit severe_aphasia_mode boolean, a completed assessment without a retry flag, and current local readiness. A missing input blocks the preview. No self enrollment. Use one active site per resident. End an enrollment before inserting the next one. Observer has no roster access.

Serve this directory on 127.0.0.1. In a temporary copy of the generated preview insert the following immediately before the module script, replacing the placeholder with the local publishable key.

    <script>window.communityLocalPublishableKey="sb_publishable_LOCAL"</script>
    <script src="./local-adapter.js"></script>

Verify the Isolated test banner. The adapter only targets the local Supabase endpoint on port 54321. No service credentials. Successful sign-in returns the staff member's authorized roster. The device identifier is a collision guard, not an authentication factor. A disconnect can leave a handoff reserved until the ten-minute lease expires. Lock on Stop, Finish, page hide or 90 seconds of inactivity. Access is checked every ten seconds during handoff. Browser suspension can delay timers.

## Release boundary

No changes to existing routes, dependencies, profiles, practice records or migrations. This directory is outside the main build. No deployment. Do not use real residents. Before integrating, implement protected provisioning, audit retention, verified device registration, immediate session termination and resident-scoped practice writes. Never impersonate a profile owner or switch the household active profile. Test two devices, offline retry, media cleanup, reassignment and physical iPad handoff. Require the existing full regression and isolated release gates before release. To remove the preview discard this directory and reset the disposable test database.

## V4 boundaries and verification

After item bank changes run node communities/catalog.mjs and review the SQL diff. Seed only a disposable database. The isolated adapter validates item membership, handoff, game and slot. The server picks a side, binds the prompt and derives the outcome from the selection. Invalid item IDs, overwritten retries and legacy direct writes are denied. The client still proposes items, slots and exercise order. Production needs a trusted plan manifest and verified device controls.

Staff see seven-day participation by enrollment. A practice day includes any non-skipped observation, even a reveal. Finishes count handoffs marked finished with at least one such observation. Interruptions include stopped, revoked and expired handoffs. A clinician needs observer membership, a clinician role and a current profile assignment for the 30-day finished-session summary. Offline demo code 2468 deliberately combines both views for fictional data. Its seeded illustrative counts and interactions reset on reload.

Only two finished sets of three scored sound choices influence the preview starting difficulty. Two perfect sets suggest +1 and two sets with at most one match each suggest -1, relative to the planner. This bounded preview heuristic does not alter clinical levels or mastery. Exclude severe profiles, suppress increases with high fatigue or limited practice. No outcome from a spoken word or a hint drives this adjustment.

Picture naming uses the app recognition hook only after explicit microphone controls. The transcript is ephemeral and ignored for scoring. The browser provider may process audio externally. Use synthetic examples only. Voice prompts use the application guidance map with device synthesis, not the production voice service. DOM checks simulate recognition and synthesis. Physical-device and authenticated provider checks remain required.

## V5 site management and application entry

Build with node communities/build.mjs from the repository root. Run the local app in development with VITE_COMMUNITIES_PREVIEW=true. The existing administrator guard protects /admin/communities. The admin hub links there only when the flag is on. The iframe is a synthetic demo with separate storage and no microphone permission. The production build omits the route and lazy component. Do not use a platform admin session as a shared resident kiosk.

Open the standalone HTML for the fictional walkthrough. Code 2468 combines roles for demonstration only. Choose Manage sites, then Meadow Ridge, enroll Louise, and select Pictures under Assigned practice. Return to the roster to launch her lesson. Joseph opens the existing FunctionalScenePlayer with unscored tap and voice commands. Reload to reset. No invitation is sent externally.

In the local Supabase environment, apply management.sql after the V4 scripts. A trusted operator must create the organization, sites, first lead and scoped directory entries for existing accounts or profiles. Never seed from a real patient account. Staff receive in-app invitations valid for seven days and accept while authenticated as the named recipient. No platform role or clinician assignment is created. Only a clinician with current observer membership and a separate active assignment can set or pause the activity list. The 30-day approval review window does not terminate enrollment. New assignments default to America/Chicago. A new resident still needs the assessment and readiness inputs described above. Editing a plan invalidates an open handoff. The test adapter can request the existing Maya voice from the local text-to-speech-stream function. Use a synthetic voice stub in isolation. Browser synthesis remains the offline fallback.

This release does not write to household sessions or clinical progression tables. The community preview remains a separate exercise context. Complete the remaining player integrations, provider checks, field-level auditing and real-device release gates before resident use.
