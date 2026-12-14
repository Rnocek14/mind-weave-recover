import { createRemoteJWKSet, jwtVerify } from "jose";
import { scope } from "./server.mjs";

export function tokenVerifier({ issuer, endpoint, jwks, clientId }) {
  const keys = typeof jwks === "function" ? jwks : createRemoteJWKSet(new URL(jwks));
  return async (authorization) => {
    const match = /^Bearer ([^\s,]+)$/i.exec(authorization ?? "");
    if (!match) return null;
    const { payload } = await jwtVerify(match[1], keys, {
      issuer,
      audience: endpoint,
      algorithms: ["RS256", "ES256"],
      requiredClaims: ["exp", "sub", "iss", "aud"],
    });
    if ((payload.client_id ?? payload.azp) !== clientId ||
        typeof payload.scope !== "string" || !payload.scope.split(" ").includes(scope) ||
        !payload.sub || payload.sub.length > 255) return null;
    return { identity: { issuer, subject: payload.sub }, expires: payload.exp };
  };
}

export function storageRepository({ origin, credential, fetcher = fetch }) {
  const headers = { apikey: credential, Authorization: `Bearer ${credential}` };
  const args = (identity) => ({ p_issuer: identity.issuer, p_subject: identity.subject });
  async function rpc(name, parameters) {
    const response = await fetcher(`${origin}/rest/v1/rpc/${name}`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(parameters), redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Database request failed");
    return response.json();
  }
  return {
    profiles: (identity) => rpc("neurospark_mcp_profiles", args(identity)),
    samples: (identity, input, limit) => rpc("neurospark_mcp_samples", {
      ...args(identity), p_profile: input.profile_id, p_from: input.from ?? null, p_to: input.to ?? null,
      p_exercise: input.exercise ?? null, p_attempt_ids: input.ids ?? null, p_limit: limit,
    }),
    recording: (path) => {
      const segments = path.split("/");
      if (segments.length !== 3 || segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\\"))) {
        throw new Error("Unexpected recording path");
      }
      const objectName = segments.map(encodeURIComponent).join("/");
      return fetcher(`${origin}/storage/v1/object/authenticated/session-recordings/${objectName}`, {
        headers, redirect: "error", signal: AbortSignal.timeout(8000),
      });
    },
  };
}
