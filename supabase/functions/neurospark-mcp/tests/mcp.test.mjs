import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { SignJWT, generateKeyPair } from "jose";
import { storageRepository, tokenVerifier } from "../access.mjs";
import { createHandler, scope } from "../server.mjs";

const id = (value) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
const [owner, stranger, clinician, family, caregiver, patient1, patient2,
  session1, session2, session3, attempt1, attempt2, attempt3, legacy, mislinked, otherOwner] =
  Array.from({ length: 16 }, (_, index) => id(index + 1));
const endpoint = "https://example.test/functions/v1/neurospark-mcp";
const issuer = "https://auth.example.test";
const origin = "https://db.example.test";
const clientId = "chatgpt-test";
const credential = "synthetic-service-credential";
const path1 = `${owner}/${session1}/earlier.wav`;
const path2 = `${owner}/${session2}/later.wav`;
const db = new PGlite();
const key = await generateKeyPair("ES256");
const ticketKey = crypto.getRandomValues(new Uint8Array(32));
let storageReads = 0;

function syntheticWave(freq) {
  const bytes = new Uint8Array(44 + 1600);
  const view = new DataView(bytes.buffer);
  for (const [offset, value] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]]) {
    bytes.set(new TextEncoder().encode(value), offset);
  }
  for (const [offset, value] of [[4, bytes.length - 8], [16, 16], [24, 8000], [28, 16000], [40, 1600]]) {
    view.setUint32(offset, value, true);
  }
  for (const [offset, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) {
    view.setUint16(offset, value, true);
  }
  for (let index = 0; index < 800; index++) {
    view.setInt16(44 + index * 2, Math.round(4500 * Math.sin(index * freq * Math.PI * 2 / 8000)), true);
  }
  return bytes;
}
const earlier = syntheticWave(330);
const later = syntheticWave(440);

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create table auth.users(id uuid primary key);
    create table public.profiles(id uuid primary key, user_id uuid, profile_name text, display_name text, care_account_id uuid, profile_kind text, is_active boolean);
    create table public.sessions(id uuid primary key, user_id uuid, profile_id uuid);
    create table public.care_account_members(user_id uuid, care_account_id uuid, status text, member_role text);
    create table public.clinician_recording_permissions(profile_id uuid);
    create table public.assignments(user_id uuid, profile_id uuid);
    create function public.is_assigned_clinician(uuid, uuid) returns boolean language sql
      as 'select exists (select 1 from public.assignments where user_id = $1 and profile_id = $2)';
    create table storage.objects(bucket_id text, name text, owner_id text, metadata jsonb);
    create table public.exercise_events(id uuid, attempt_id uuid, session_id uuid, profile_id uuid,
      exercise_slug text, created_at timestamptz, cue_level int, audio_storage_path text,
      reaction_time_ms int, clinician_validity_override text, validity_label text);
    create table public.utterance_analyses(attempt_id uuid, user_id uuid, session_id uuid, profile_id uuid,
      exercise_slug text, created_at timestamptz, target_word text, latency_ms int, is_correct boolean,
      counts_toward_score boolean, clinician_validity_override text, validity_label text,
      analysis_version text, analysis_status text, audio_storage_path text);
    grant usage on schema storage to service_role;
    grant select on all tables in schema public, storage to service_role;
  `);
  await db.exec(await readFile(new URL("../../../migrations/20261214172000_neurospark_mcp.sql", import.meta.url), "utf8"));
  await db.exec(`
    insert into auth.users values ('${owner}'), ('${stranger}'), ('${clinician}'), ('${caregiver}'), ('${otherOwner}');
    insert into profiles values
      ('${patient1}', '${owner}', 'Synthetic Patient A', null, '${family}', 'patient', true),
      ('${patient2}', '${otherOwner}', 'Synthetic Patient B', null, null, 'patient', true);
    insert into care_account_members values ('${caregiver}', '${family}', 'active', 'caregiver');
    insert into assignments values ('${clinician}', '${patient1}');
    insert into sessions values
      ('${session1}', '${owner}', '${patient1}'), ('${session2}', '${owner}', '${patient1}'),
      ('${session3}', '${otherOwner}', '${patient2}');
    insert into utterance_analyses values
      ('${attempt1}', '${owner}', '${session1}', null, 'photo-naming', '2026-01-01', 'Cat', 2100, false, true, null, 'valid', 'v1', 'complete', '${path1}'),
      ('${attempt2}', '${owner}', '${session2}', '${patient1}', 'photo-naming', '2026-02-01', 'cat', 1500, true, true, null, 'valid', 'v1', 'complete', null),
      ('${attempt3}', '${otherOwner}', '${session3}', '${patient2}', 'photo-naming', '2026-02-02', 'cat', 700, true, true, null, 'valid', 'v1', 'complete', '${otherOwner}/${session3}/other.wav'),
      ('${mislinked}', '${owner}', '${session2}', '${patient1}', 'photo-naming', '2026-02-02', 'dog', 700, true, true, null, 'valid', 'v1', 'complete', '${otherOwner}/${session3}/other.wav');
    insert into exercise_events values
      ('${id(101)}', '${attempt1}', '${session1}', '${patient1}', 'photo-naming', '2026-01-01', 0, '${path1}', 2500, null, 'valid'),
      ('${id(102)}', '${attempt2}', '${session2}', '${patient1}', 'photo-naming', '2026-02-01', 0, '${path2}', 1500, null, 'valid'),
      ('${id(103)}', '${legacy}', '${session1}', null, 'phrase-practice', '2026-01-05', null, '${owner}/${session1}/legacy.wav', null, null, null);
    insert into storage.objects values
      ('session-recordings', '${path1}', '${owner}', '{"mimetype":"audio/wav"}'),
      ('session-recordings', '${path2}', '${owner}', '{"mimetype":"audio/wav"}'),
      ('session-recordings', '${owner}/${session1}/legacy.wav', '${owner}', '{"mimetype":"audio/wav"}'),
      ('session-recordings', '${otherOwner}/${session3}/other.wav', '${otherOwner}', '{"mimetype":"audio/wav"}');
    insert into neurospark_mcp_grants values
      ('${issuer}', 'owner', '${owner}', '${patient1}', now() + interval '1 day'),
      ('${issuer}', 'stranger', '${stranger}', '${patient1}', now() + interval '1 day'),
      ('${issuer}', 'caregiver', '${caregiver}', '${patient1}', now() + interval '1 day'),
      ('${issuer}', 'clinician', '${clinician}', '${patient1}', now() + interval '1 day'),
      ('${issuer}', 'expired', '${owner}', '${patient1}', now() - interval '1 day');
  `);
});
after(() => db.close());

async function databaseFetch(url, init) {
  assert.equal(init.headers.apikey, credential);
  assert.equal(init.headers.Authorization, `Bearer ${credential}`);
  const path = new URL(url).pathname;
  if (path.startsWith("/storage/")) {
    storageReads++;
    const name = path.split("/session-recordings/")[1];
    const bytes = name === path1 ? earlier : name === path2 ? later : null;
    return bytes ? new Response(bytes, { headers: { "Content-Type": "audio/wav" } }) : new Response(null, { status: 404 });
  }
  const args = JSON.parse(init.body);
  return db.transaction(async (connection) => {
    await connection.exec("set local role service_role;");
    const result = path.endsWith("/neurospark_mcp_profiles")
      ? await connection.query("select * from public.neurospark_mcp_profiles($1,$2)", [args.p_issuer, args.p_subject])
      : await connection.query("select * from public.neurospark_mcp_samples($1,$2,$3,$4,$5,$6,$7,$8)", [
        args.p_issuer, args.p_subject, args.p_profile, args.p_from, args.p_to,
        args.p_exercise, args.p_attempt_ids, args.p_limit,
      ]);
    return Response.json(result.rows);
  });
}
const authenticate = tokenVerifier({ issuer, endpoint, jwks: async () => key.publicKey, clientId });
const handler = createHandler({
  endpoint, issuer, ticketKey, authenticate, repository: storageRepository({ origin, credential, fetcher: databaseFetch }),
});

async function token(subject, overrides = {}) {
  return new SignJWT({ client_id: clientId, scope, ...overrides })
    .setProtectedHeader({ alg: "ES256" }).setSubject(subject)
    .setAudience(overrides.aud ?? endpoint).setIssuer(overrides.iss ?? issuer)
    .setExpirationTime(overrides.exp ?? "5m").sign(key.privateKey);
}

async function rpc(method, params, bearer) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  const response = await handler(new Request(endpoint, {
    method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const json = await response.json();
  assert.ok(json.result, JSON.stringify(json));
  return json.result;
}

async function tool(name, args, bearer) {
  return rpc("tools/call", { name, arguments: args }, bearer);
}

test("MCP discovery exposes six OAuth tools and challenges invalid tokens", async () => {
  const metadata = await handler(new Request(`${endpoint}/.well-known/oauth-protected-resource`));
  assert.deepEqual(await metadata.json(), { resource: endpoint, authorization_servers: [issuer],
    bearer_methods_supported: ["header"], scopes_supported: [scope] });
  const discovery = await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(discovery.serverInfo.name, "NeuroSpark");
  const { tools } = await rpc("tools/list", {});
  assert.equal(tools.length, 6);
  for (const item of tools) assert.deepEqual(item._meta.securitySchemes, [{ type: "oauth2", scopes: [scope] }]);

  for (const bearer of [null, await token("owner", { scope: "openid" }),
    await token("owner", { client_id: "other-client" }),
    await token("owner", { aud: "wrong-audience" }),
    await token("owner", { iss: "https://another-issuer.example.test" }),
    await token("owner", { exp: 1 })]) {
    const result = await tool("search_patients", {}, bearer);
    assert.equal(result.isError, true);
    assert.match(result._meta["mcp/www_authenticate"][0], /resource_metadata/);
  }
});

test("SQL denies direct app/anon calls and enforces patient, membership and clinician permissions", async () => {
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(db.transaction(async (connection) => {
      await connection.exec(`set local role ${role};`);
      await connection.query("select * from public.neurospark_mcp_profiles($1,$2)", [issuer, "owner"]);
    }), /permission denied/);
  }
  for (const subject of ["owner", "caregiver"]) {
    const result = await tool("search_patients", { query: "patient A" }, await token(subject));
    assert.deepEqual(result.structuredContent.patients, [{ profile_id: patient1, label: "Synthetic Patient A" }]);
  }
  for (const subject of ["stranger", "clinician", "expired"]) {
    assert.deepEqual((await tool("search_patients", {}, await token(subject))).structuredContent.patients, []);
  }
  await db.query("insert into clinician_recording_permissions values ($1)", [patient1]);
  assert.equal((await tool("search_patients", {}, await token("clinician"))).structuredContent.patients.length, 1);
  await db.query("delete from clinician_recording_permissions where profile_id=$1", [patient1]);
  assert.equal((await tool("search_patients", {}, await token("clinician"))).structuredContent.patients.length, 0);

  const bearer = await token("owner");
  const denied = await tool("get_original_recording", { profile_id: patient1, attempt_id: attempt3 }, bearer);
  assert.equal(denied.isError, true);
  assert.equal((await tool("find_speech_samples", { profile_id: patient2 }, bearer)).structuredContent.samples.length, 0);
  assert.equal(storageReads, 0);
});

test("recording searches handle legacy rows, preserve cue level zero, and exclude mislinked objects", async () => {
  const bearer = await token("owner");
  const { samples } = (await tool("find_speech_samples", { profile_id: patient1 }, bearer)).structuredContent;
  assert.deepEqual(samples.map((sample) => sample.attempt_id), [attempt2, legacy, attempt1]);
  assert.equal(samples[0].cue_level, 0);
  assert.equal(samples[1].is_correct, null);
  assert.equal(JSON.stringify(samples).includes("storage_path"), false);
  const filtered = await tool("find_speech_samples", { profile_id: patient1, from: "2026-02-01T00:00:00Z", exercise: "photo-naming" }, bearer);
  assert.deepEqual(filtered.structuredContent.samples.map((sample) => sample.attempt_id), [attempt2]);
});

test("comparison and progress report use matched evidence without inventing results for legacy clips", async () => {
  const bearer = await token("owner");
  const { pairs } = (await tool("compare_speech_samples", { profile_id: patient1 }, bearer)).structuredContent;
  assert.deepEqual(pairs.map(({ earlier, later }) => [earlier.attempt_id, later.attempt_id]), [[attempt1, attempt2]]);
  const report = (await tool("clinical_progress_report", { profile_id: patient1 }, bearer)).structuredContent;
  assert.equal(report.coverage.attempts, 3);
  assert.equal(report.exercises.find((row) => row.exercise === "phrase-practice").scored_attempts, 0);
  await db.query("update exercise_events set cue_level=1 where attempt_id=$1", [attempt2]);
  assert.deepEqual((await tool("compare_speech_samples", { profile_id: patient1 }, bearer)).structuredContent.pairs, []);
  await db.query("update exercise_events set cue_level=0 where attempt_id=$1", [attempt2]);
});

test("original bytes and offline comparison download, with opaque, expiring, revocable links", async () => {
  const bearer = await token("owner");
  const original = (await tool("get_original_recording", { profile_id: patient1, attempt_id: attempt1 }, bearer)).structuredContent;
  assert.equal(original.download_url.includes(patient1), false);
  const audio = await handler(new Request(original.download_url));
  assert.match(audio.headers.get("Content-Disposition"), /attachment.*\.wav/);
  assert.deepEqual(new Uint8Array(await audio.arrayBuffer()), earlier);

  const comparison = (await tool("create_audio_comparison", { profile_id: patient1, attempt_ids: [attempt2, attempt1] }, bearer)).structuredContent;
  assert.deepEqual(comparison.evidence.map((sample) => sample.attempt_id), [attempt1, attempt2]);
  const downloadable = await handler(new Request(comparison.download_url));
  assert.match(downloadable.headers.get("Content-Disposition"), /attachment.*\.html/);
  const html = await downloadable.text();
  assert.ok(html.includes(Buffer.from(earlier).toString("base64")) && html.includes(Buffer.from(later).toString("base64")));
  const invalid = await handler(new Request(comparison.download_url + "a"));
  assert.equal(invalid.status, 404);

  const { EncryptJWT } = await import("jose");
  const expired = await new EncryptJWT({ identity: { issuer, subject: "owner" }, profileId: patient1, ids: [attempt1] })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setAudience(endpoint).setExpirationTime(1).encrypt(ticketKey);
  assert.equal((await handler(new Request(`${endpoint}/download/${expired}`))).status, 404);
  await db.query("delete from neurospark_mcp_grants where subject=$1", ["owner"]);
  const before = storageReads;
  assert.equal((await handler(new Request(original.download_url))).status, 404);
  assert.equal(storageReads, before);
});
