import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";
import { audioType, compare, comparisonHtml, progressReport, readAudio, summary } from "./evidence.mjs";

export const scope = "neurospark:recordings:read";
const uuid = z.string().uuid();
const date = z.string().datetime({ offset: true });
const filters = {
  profile_id: uuid,
  from: date.optional(),
  to: date.optional(),
  exercise: z.string().min(1).max(80).optional(),
};
const attemptIdsSchema = z.array(uuid).min(1).max(2).refine((ids) => new Set(ids).size === ids.length);
const ticketSchema = z.object({
  identity: z.object({ issuer: z.string(), subject: z.string() }),
  profileId: uuid,
  ids: attemptIdsSchema,
});
const responseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

class Unavailable extends Error {}

function json(payload, status = 200, headers = {}) {
  return Response.json(payload, { status, headers: { ...responseHeaders, ...headers } });
}

export function createHandler({ endpoint, issuer, ticketKey, authenticate, repository }) {
  const route = new URL(endpoint).pathname.replace(/\/$/, "");
  const resourceMetadata = `${endpoint}/.well-known/oauth-protected-resource`;
  const scheme = [{ type: "oauth2", scopes: [scope] }];
  const challenge = `Bearer resource_metadata="${resourceMetadata}", scope="${scope}"`;

  async function listSamples(identity, input, limit = 101) {
    if (input.from && input.to && Date.parse(input.from) >= Date.parse(input.to)) {
      throw new Unavailable("Choose a starting date before the ending date.");
    }
    return repository.samples(identity, input, limit);
  }

  async function selectClips(identity, profileId, ids) {
    const samples = await listSamples(identity, { profile_id: profileId, ids });
    if (samples.length !== ids.length || new Set(samples.map((sample) => sample.storage_path)).size !== ids.length) {
      throw new Unavailable("These recordings are unavailable for the selected patient.");
    }
    return samples.sort((left, right) => Date.parse(left.recorded_at) - Date.parse(right.recorded_at));
  }

  async function downloadLink(identity, profileId, ids, tokenExpiry) {
    const now = Math.floor(Date.now() / 1000);
    const expires = Math.min(now + 120, tokenExpiry);
    if (expires <= now) throw new Unavailable("Reconnect NeuroSpark to create a download.");
    const ticket = await new EncryptJWT({ identity, profileId, ids })
      .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
      .setAudience(endpoint)
      .setExpirationTime(expires)
      .encrypt(ticketKey);
    return { download_url: `${endpoint}/download/${ticket}`, expires_at: new Date(expires * 1000).toISOString() };
  }

  function makeServer(principal) {
    const server = new McpServer({ name: "NeuroSpark", version: "0.1.0" });
    function tool(name, description, inputSchema, run, download = false) {
      server.registerTool(name, {
        description,
        inputSchema,
        securitySchemes: scheme,
        annotations: { readOnlyHint: !download, destructiveHint: false, idempotentHint: !download, openWorldHint: false },
        _meta: { securitySchemes: scheme },
      }, async (input) => {
        if (!principal) {
          return {
            isError: true,
            content: [{ type: "text", text: "Connect your NeuroSpark account to use this tool." }],
            _meta: { "mcp/www_authenticate": [`${challenge}, error="invalid_token", error_description="Connect your NeuroSpark account"`] },
          };
        }
        try {
          const result = await run(input, principal.identity, principal.expires);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text", text: error instanceof Unavailable ? error.message : "NeuroSpark could not complete this request." }],
          };
        }
      });
    }

    tool("search_patients", "Search patients explicitly authorized for this connected account.", {
      query: z.string().trim().max(80).optional(),
    }, async ({ query }, identity) => {
      const profiles = await repository.profiles(identity);
      const matches = profiles.filter(({ label }) => !query || label.toLowerCase().includes(query.toLowerCase()));
      return { patients: matches.slice(0, 20), more_results: matches.length > 20 };
    });

    tool("find_speech_samples", "Find recorded attempts by patient, exercise and date. Returns evidence IDs without audio.", {
      ...filters, limit: z.number().int().min(1).max(50).default(20),
    }, async (input, identity) => {
      const samples = await listSamples(identity, input, input.limit + 1);
      return { samples: summary(samples.slice(0, input.limit)), more_results: samples.length > input.limit };
    });

    tool("get_original_recording", "Create a temporary download for one original recording from the selected patient.", {
      profile_id: uuid, attempt_id: uuid,
    }, async ({ profile_id, attempt_id }, identity, expires) => {
      const clips = await selectClips(identity, profile_id, [attempt_id]);
      return { evidence: summary(clips)[0], ...await downloadLink(identity, profile_id, [attempt_id], expires) };
    }, true);

    tool("compare_speech_samples", "Find earlier/later practice examples matched on exercise, target, cue level and analysis version, with an incorrect-to-correct result.", filters,
      async (input, identity) => {
        const samples = await listSamples(identity, input);
        return { pairs: compare(samples.slice(0, 100)), newest_attempts_reviewed: Math.min(samples.length, 100), truncated: samples.length > 100 };
      });

    tool("create_audio_comparison", "Create a downloadable, offline comparison with two original audio clips and their practice context.", {
      profile_id: uuid, attempt_ids: z.array(uuid).length(2).refine((ids) => ids[0] !== ids[1]),
    }, async ({ profile_id, attempt_ids }, identity, expires) => {
      const clips = await selectClips(identity, profile_id, attempt_ids);
      return { evidence: summary(clips), ...await downloadLink(identity, profile_id, attempt_ids, expires) };
    }, true);

    tool("clinical_progress_report", "Summarize recorded attempts and include attempt-level evidence. This describes app practice and must not be presented as a clinical outcome.", filters,
      async (input, identity) => {
        const samples = await listSamples(identity, input);
        const reviewed = samples.slice(0, 100);
        return {
          ...progressReport(reviewed),
          coverage: { attempts: reviewed.length, truncated: samples.length > 100 },
          evidence: summary(reviewed.slice(0, 10)),
        };
      });
    return server;
  }

  async function download(ticket) {
    let data;
    try {
      const { payload } = await jwtDecrypt(ticket, ticketKey, {
        audience: endpoint,
        requiredClaims: ["exp", "aud"],
        keyManagementAlgorithms: ["dir"],
        contentEncryptionAlgorithms: ["A256GCM"],
      });
      data = ticketSchema.parse(payload);
      if (data.identity.issuer !== issuer) throw new Error("Issuer mismatch");
      const samples = await selectClips(data.identity, data.profileId, data.ids);
      const recordings = [];
      for (const { storage_path, mime_type } of samples) {
        const response = await repository.recording(storage_path);
        const declared = audioType(response.headers.get("content-type"));
        const type = declared === "application/octet-stream" ? audioType(mime_type) : declared;
        recordings.push({ type, bytes: await readAudio(response) });
      }
      const current = await selectClips(data.identity, data.profileId, data.ids);
      if (samples.some((sample, index) => sample.storage_path !== current[index]?.storage_path)) {
        throw new Error("Recording changed");
      }
      if (Date.now() >= payload.exp * 1000) throw new Error("Link expired");
      if (samples.length === 2) {
        return new Response(comparisonHtml(samples, recordings), {
          headers: { ...responseHeaders, "Content-Type": "text/html; charset=utf-8",
            "Content-Disposition": 'attachment; filename="neurospark-comparison.html"',
            "Content-Security-Policy": "default-src 'none'; media-src data:; style-src 'unsafe-inline'" },
        });
      }
      const [{ type, bytes }] = recordings;
      const extension = type === "application/octet-stream" ? "bin" : type.split("/")[1].replace("x-wav", "wav").replace("mpeg", "mp3");
      return new Response(bytes, {
        headers: { ...responseHeaders, "Content-Type": type,
          "Content-Disposition": `attachment; filename="neurospark-recording.${extension}"` },
      });
    } catch {
      return json({ error: "Recording unavailable or link expired." }, 404);
    }
  }

  return async (request) => {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === `${route}/.well-known/oauth-protected-resource`) {
      return json({ resource: endpoint, authorization_servers: [issuer], bearer_methods_supported: ["header"], scopes_supported: [scope] });
    }
    if (request.method === "GET" && path.startsWith(`${route}/download/`)) {
      const ticket = path.slice(`${route}/download/`.length);
      if (ticket.length <= 4096) return download(ticket);
    }
    if (path !== route && path !== `${route}/`) return json({ error: "Not found" }, 404);
    if (request.method === "GET" && !request.headers.has("authorization")) {
      return json({ error: "Connect your NeuroSpark account." }, 401, { "WWW-Authenticate": challenge });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { Allow: "POST" });
    try {
      const principal = await authenticate(request.headers.get("authorization")).catch(() => null);
      const server = makeServer(principal);
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
      await server.connect(transport);
      try {
        const response = await transport.handleRequest(request);
        const headers = new Headers(response.headers);
        for (const [name, value] of Object.entries(responseHeaders)) headers.set(name, value);
        return new Response(response.body, { status: response.status, headers });
      } finally {
        await server.close();
      }
    } catch {
      return json({ error: "Request failed." }, 500);
    }
  };
}
