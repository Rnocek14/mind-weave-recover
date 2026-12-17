# NeuroSpark Communities • development preview

Open NeuroSpark-Communities.html directly in a browser. Use the displayed demo code with fictional people only. The static page never connects to production. The three illustrated prompts exercise the handoff, hints and local browser speech synthesis. No recording, scoring or patient history. A completed handoff is not a completed clinical session.

## Isolated checks

Use Node 24. Install dependencies in a temporary copy of this directory, outside the application package.

    npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3 jsdom@20.0.3 playwright
    node test.mjs
    DOM=1 node test.mjs
    npx playwright install chromium
    TABLET=1 node test.mjs

Run the DOM and browser suites in separate processes. Both use the real schema with simulated auth.uid and an in-memory SQL bridge. The staff account is a fixture. These checks do not exercise GoTrue, PostgREST or an actual tablet.

## Local authentication integration

Only for a disposable local Supabase instance with synthetic profiles. Apply schema.sql once after the existing profiles schema. Seed organizations, sites, members and enrollments as the database owner. No self enrollment. Use one active site per resident. End an enrollment before inserting the next one. Observer has no roster access.

Serve this directory on 127.0.0.1. In a temporary HTML copy insert the following immediately before the module script, replacing the placeholder with the local publishable key.

    <script>window.communityLocalPublishableKey="sb_publishable_LOCAL"</script>
    <script src="./local-adapter.js"></script>

Verify the Isolated test banner. The adapter only targets the local Supabase endpoint on port 54321. No service credentials. Successful sign-in returns the staff member's authorized roster. The device identifier is a collision guard, not an authentication factor. A disconnect can leave a handoff reserved until the ten-minute lease expires. Lock on Stop, Finish, page hide or 90 seconds of inactivity. Access is checked every ten seconds during handoff. Browser suspension can delay timers.

## Release boundary

No changes to existing routes, dependencies, profiles, practice records or migrations. This directory is outside the main build. No deployment. Do not use real residents. Before integrating, implement protected provisioning, audit retention, verified device registration, immediate session termination and resident-scoped practice writes. Never impersonate a profile owner or switch the household active profile. Test two devices, offline retry, media cleanup, reassignment and physical iPad handoff. Require the existing full regression and isolated release gates before release. To remove the preview discard this directory and reset the disposable test database.
