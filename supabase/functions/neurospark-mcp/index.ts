import { Buffer } from "node:buffer";
import { storageRepository, tokenVerifier } from "./access.mjs";
import { createHandler } from "./server.mjs";

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required configuration: ${name}`);
  return value;
}

function httpsUrl(name: string): string {
  const value = required(name);
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) {
    throw new Error(`Invalid HTTPS URL: ${name}`);
  }
  return value;
}

const endpoint = httpsUrl("NEUROSPARK_MCP_RESOURCE");
const issuer = httpsUrl("NEUROSPARK_MCP_ISSUER");
const origin = httpsUrl("SUPABASE_URL");
if (new URL(issuer).origin === new URL(origin).origin || endpoint.endsWith("/")) {
  throw new Error("NeuroSpark MCP requires a dedicated OAuth issuer and a canonical endpoint.");
}

const ticketKey = Buffer.from(required("NEUROSPARK_MCP_DOWNLOAD_KEY"), "base64");
if (ticketKey.length !== 32) throw new Error("NeuroSpark MCP requires a 32-byte download key.");

Deno.serve(createHandler({
  endpoint,
  issuer,
  ticketKey,
  authenticate: tokenVerifier({
    issuer,
    endpoint,
    jwks: httpsUrl("NEUROSPARK_MCP_JWKS"),
    clientId: required("NEUROSPARK_MCP_CLIENT_ID"),
  }),
  repository: storageRepository({ origin, credential: required("SUPABASE_SERVICE_ROLE_KEY") }),
}));
