# NeuroSpark for ChatGPT

The MCP endpoint provides six tools for authorized patient search, recording history,
original audio download, matched speech examples, offline audio comparison, and
a practice report with attempt-level evidence. Source recordings stay in the private
`session-recordings` bucket. The comparison is a single downloadable HTML file
containing both unchanged recordings with separate playback controls.

## Verify with synthetic data

From `supabase/functions/neurospark-mcp`, run `deno task test`. The suite
uses disposable PostgreSQL in WebAssembly, generated WAV clips, signed test OAuth
tokens and an in-process MCP server. Supabase HTTP calls use a local test adapter.
No database, authorization provider or recording service credentials are required.

A hosted acceptance run requires a verified synthetic-only Supabase project.
Inspect its data counts in the exact target before deploying or authenticating.
Exercise the ChatGPT account-linking flow, try two unrelated patient profiles,
compare dates and cues, open both download formats on the supported devices, and
revoke the patient grant while a link is outstanding. Record the candidate commit
and run the existing repository release checks before enabling real access.

## Configure the private plugin

1. Provision a dedicated OAuth 2.1 issuer with PKCE, HTTPS discovery, a registered
   ChatGPT client, and explicit consent for `neurospark:recordings:read`. The
   issuer must honor the resource parameter and issue signed JWT access tokens
   with the endpoint as their audience, the same issuer as discovery, the approved
   scope, a stable subject, and the assigned client identifier as `client_id`
   or `azp`. The service accepts RS256 or ES256 signing keys from the configured JWKS.
   A general NeuroSpark login token has a different issuer or audience and is rejected.
2. Apply the migration and deploy `neurospark-mcp` to the isolated target.
   Configure `NEUROSPARK_MCP_RESOURCE` as the exact HTTPS function URL including
   its path and no trailing slash, `NEUROSPARK_MCP_ISSUER`, `NEUROSPARK_MCP_JWKS`,
   and `NEUROSPARK_MCP_CLIENT_ID`. Generate a dedicated random 32-byte
   `NEUROSPARK_MCP_DOWNLOAD_KEY` and store it as a base64-encoded function secret.
   The Supabase service credential remains inside the Edge Function. Gateway JWT
   verification is disabled for this function because it verifies the dedicated
   OAuth issuer itself and validates encrypted tickets on the download route.
3. In ChatGPT go to Plugins, choose Add custom MCP server, enter the HTTPS
   function URL and configure its OAuth client. Use the callback URI displayed
   by ChatGPT when registering the client with the issuer. Test connection with
   the synthetic account before giving any access to patient recordings.
4. After patient authorization for ChatGPT use, a trusted operator can insert
   one grant into `public.neurospark_mcp_grants` for the verified issuer and
   subject, the independently verified existing NeuroSpark user ID, the exact
   patient profile ID, and an explicit expiration. Initial rollout is manual
   and private. An OAuth connection alone provides no patient access.
   The existing owner, active caregiver membership, or assigned clinician
   with playback permission must also qualify at the time of each access.
5. Remove a grant to revoke access. Encrypted download links last up to two
   minutes and recheck the patient grant and recording mapping before returning
   data. The link is a temporary bearer credential. Local copies downloaded
   before revocation remain with their recipient.

## Evidence and compatibility

Reports cover the newest 100 recorded attempts in the chosen date range and say
when more were available. A matched example requires the same exercise, target,
cue level and analysis version in different sessions. Older recordings with only
an exercise event can be downloaded, with unknown scoring fields left empty.
App scores and selected examples describe those practice attempts.

Audio downloads are limited to 4 MiB per clip. The offline comparison supports
WAV, MP3, MP4, WebM, Ogg and AAC sources, with playback subject to the viewer's
browser codec support. No transcription, audio normalization, or new scoring runs
occur during export.
