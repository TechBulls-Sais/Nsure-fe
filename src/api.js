
// NS-SH12-001 / API-EX: the workspace and portals call version 1 of the API. The dev proxy and the production
// gateway strip /api; the server serves every endpoint under /v1 (the unversioned paths stay for older clients).
export const API_BASE = "/api/v1";
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The session layer registers this while someone is signed in. A 401 on any call made with their credentials means
// the sign-in no longer holds (password changed, user disabled or deleted), so the app signs them out in one place
// instead of every page showing its own "Unauthorized".
let unauthorizedHandler = null;

/** Registers the sign-out to run on a 401; returns the function that unregisters it. */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

function signedOut(session, response) {
  if (response.status === 401) clearRequestCache();
  if (response.status === 401 && session && unauthorizedHandler) unauthorizedHandler(response);
}

// A signed-in browser holds only a session token (NS-SH11-001); the password is sent once, to openSession.
function authorization(session) {
  if (session.token) return `Bearer ${session.token}`;
  return `Basic ${btoa(`${session.username}:${session.password}`)}`;
}

/**
 * Signs in: exchanges the username and password for a session token. The result is the session to keep; it holds
 * no password. The token ends after idle time, at its expiry, on sign-out, or when the password changes.
 *
 * Staff and partner accounts get no token here: the server answers with a challenge
 * ({ secondFactorRequired: true, challenge, attemptsAllowed, demoCode? }) and issues the session only once
 * verifySignInCode sends the right one-time code. demoCode is set only by a dev or demo server.
 */
export async function openSession(username, password) {
  const { data } = await request({ username, password }, "/auth/session", { method: "POST" });
  if (data.secondFactorRequired) {
    return {
      secondFactorRequired: true,
      username: data.username,
      challenge: data.challenge,
      expiresAt: data.expiresAt,
      attemptsAllowed: data.attemptsAllowed,
      demoCode: data.demoCode || null,
    };
  }
  return { username: data.username, token: data.token, expiresAt: data.expiresAt };
}

/** The second sign-in step for staff and partners: the server checks the code, then issues the session token. */
export async function verifySignInCode(challenge, code) {
  const { data } = await request(null, "/auth/session/verify", { method: "POST", body: { challenge, code } });
  return { username: data.username, token: data.token, expiresAt: data.expiresAt };
}

/** Signs out on the server so the token stops working at once; the browser forgets it either way. */
export async function closeSession(session) {
  clearRequestCache();
  if (!session?.token) return;
  try {
    await fetch(API_BASE + "/auth/session", { method: "DELETE", headers: { Authorization: authorization(session) } });
  } catch {
    // The server is unreachable; the token still expires on its own.
  }
}

// The backend is down or restarting: no response at all, a gateway error (502/503/504 from a proxy), or the
// dev server's own empty 500 (Vite answers that way when nothing listens on the API port). A real backend error
// always carries a JSON body with its own message, so it never lands here.
const UNREACHABLE =
  "The Nsure server is not responding. Please try again in a moment." +
  (import.meta.env.DEV ? " (Start the Nsure backend on port 8091.)" : "");

function unreachable(response, data) {
  return [502, 503, 504].includes(response.status) || (response.status >= 500 && data == null);
}

/** The error to throw for a failed response: the server's own message, or why the server could not answer. */
function failure(response, data, fallback) {
  if (unreachable(response, data)) return new ApiError(response.status, UNREACHABLE);
  // A server fault carries a reference support can find in the logs (NS-API-001).
  const reference = response.status >= 500 && data?.correlationId ? ` (reference ${data.correlationId})` : "";
  const error = new ApiError(response.status, (data?.message || fallback) + reference);
  error.code = data?.code;
  return error;
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

/**
 * A fresh Idempotency-Key for one user action (NS-API-002): send it with a money-moving command so a repeat of the
 * same request (a double click, a retry after a lost answer) returns the first result instead of acting twice.
 */
export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

// ── Read cache (performance) ─────────────────────────────────────────────────────────────────────────────────────
//
// GETs are answered from a small in-memory cache, per signed-in session:
// - the same read already on its way is shared, not sent twice (a page and its panels often ask at once);
// - a read answered in the last FRESH_MS is reused without asking the server;
// - after that (or with options.fresh) the server is asked conditionally (If-None-Match with the ETag it gave): an unchanged answer comes back
//   as 304 with no body and the kept copy is used. A caller that can take a later update (options.onUpdate, as
//   useResource does) gets the kept copy at once while it is younger than STALE_MS and the fresh one when it arrives
//   (stale-while-revalidate). options.cache === false skips all of this.
// Any write (POST, PUT, PATCH, DELETE, upload) clears the whole cache: a change in one module often shows in another's
// lists (a premium paid changes receipts, policies and dashboards), so clearing more than the written resource is
// the safe superset of invalidating its prefix. Sign-out, a different session and a 401 clear it too, so nothing is
// ever served to another user. Each caller gets its own copy of the data, so a screen that sorts or edits its list
// cannot change what another screen is given. Nothing here is written to disk; the service worker never caches /api.
const FRESH_MS = 5000;
const STALE_MS = 60000;
const MAX_ENTRIES = 150;
const cache = new Map(); // path -> { at, data, status, etag, inflight }
let cacheOwner = null;
let generation = 0;

/** Forgets every kept answer (sign-out, a write, a different user). */
export function clearRequestCache() {
  cache.clear();
  generation += 1;
}

function ownerOf(session) {
  return session ? session.token || "basic:" + session.username : "anonymous";
}

function copy(data) {
  if (data == null || typeof data !== "object") return data;
  try {
    return structuredClone(data);
  } catch {
    return JSON.parse(JSON.stringify(data));
  }
}

function remember(path, entry) {
  cache.delete(path);
  cache.set(path, entry);
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

/** One network read of `path`, conditional when a copy with an ETag is kept; shared by everyone asking meanwhile. */
function revalidate(session, path) {
  const kept = cache.get(path);
  if (kept?.inflight) return kept.inflight;
  const started = generation;
  const inflight = send(session, path, {
    method: "GET",
    headers: { Accept: "application/json", ...(kept?.etag ? { "If-None-Match": kept.etag } : {}) },
  })
    .then(async (response) => {
      signedOut(session, response);
      if (response.status === 304 && kept) {
        const entry = { ...kept, at: Date.now(), inflight: null };
        if (started === generation) remember(path, entry);
        return { status: kept.status, data: entry.data, changed: false };
      }
      const data = await readBody(response);
      if (!response.ok) {
        if (cache.get(path)?.inflight === inflight) cache.delete(path);
        throw failure(response, data, "Request failed");
      }
      const entry = { at: Date.now(), data, status: response.status, etag: response.headers.get("ETag"), inflight: null };
      if (started === generation) remember(path, entry);
      return { status: response.status, data, changed: true };
    })
    .catch((error) => {
      const current = cache.get(path);
      if (current?.inflight === inflight) {
        if (current.data === undefined) cache.delete(path);
        else current.inflight = null;
      }
      throw error;
    });
  remember(path, { ...(kept || { at: 0, data: undefined }), inflight });
  return inflight;
}

async function cachedGet(session, path, options) {
  const owner = ownerOf(session);
  if (owner !== cacheOwner) {
    clearRequestCache();
    cacheOwner = owner;
  }
  const kept = cache.get(path);
  // options.fresh (a Refresh button): always ask the server, still conditionally.
  const age = kept && kept.data !== undefined && !options.fresh ? Date.now() - kept.at : Infinity;
  if (age < FRESH_MS) return { status: kept.status, data: copy(kept.data) };
  if (age < STALE_MS && typeof options.onUpdate === "function") {
    revalidate(session, path)
      .then((next) => next.changed && options.onUpdate({ status: next.status, data: copy(next.data) }))
      .catch(() => {});
    return { status: kept.status, data: copy(kept.data), stale: true };
  }
  const result = await revalidate(session, path);
  return { status: result.status, data: copy(result.data) };
}

export async function request(session, path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  if (method === "GET" && options.cache !== false && options.body === undefined) {
    return cachedGet(session, path, options);
  }
  // A write: what was read before it may no longer hold, here or in another module.
  if (method !== "GET") clearRequestCache();
  try {
    return await sendRequest(session, path, options);
  } finally {
    if (method !== "GET") clearRequestCache();
  }
}

async function sendRequest(session, path, options) {
  const headers = { Accept: "application/json" };
  if (session) headers.Authorization = authorization(session);
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  // The version the screen showed (NS-TXN-001): a record changed meanwhile is refused with 409 STALE_VERSION.
  if (options.version !== undefined && options.version !== null) headers["If-Match"] = String(options.version);

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }

  signedOut(session, response);
  const data = await readBody(response);
  if (!response.ok) {
    throw failure(response, data, "Request failed");
  }
  return { status: response.status, data };
}

async function send(session, path, init) {
  try {
    return await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...(session ? { Authorization: authorization(session) } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
}

/** Uploads one file as multipart/form-data (the browser sets the boundary); extra fields go alongside it. */
export async function uploadFile(session, path, file, fields = {}) {
  clearRequestCache();
  try {
    return await upload(session, path, file, fields);
  } finally {
    clearRequestCache();
  }
}

async function upload(session, path, file, fields) {
  const form = new FormData();
  form.append("file", file);
  Object.entries(fields).forEach(([key, value]) => value && form.append(key, value));
  const response = await send(session, path, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: form,
  });
  signedOut(session, response);
  const data = await readBody(response);
  if (!response.ok) {
    throw failure(response, data, "Upload failed");
  }
  return { status: response.status, data };
}

/** Fetches a protected file as a Blob, since a plain link cannot send the Authorization header. */
export async function fetchFile(session, path) {
  const response = await send(session, path, { method: "GET", headers: {} });
  signedOut(session, response);
  if (!response.ok) {
    const data = await readBody(response);
    throw failure(response, data, "Could not open the file");
  }
  return response.blob();
}

/** POSTs JSON and receives a file (e.g. the exit export ZIP): the Blob and the response headers. */
export async function postForFile(session, path, body) {
  const response = await send(session, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  signedOut(session, response);
  if (!response.ok) {
    const data = await readBody(response);
    throw failure(response, data, "Could not produce the file");
  }
  return { blob: await response.blob(), headers: response.headers };
}

/** A maker-checker write (202, status AWAITING_APPROVAL): accepted, but it only takes effect once a second person approves it. */
export function awaitingApproval(result) {
  return Boolean(result && (result.status === 202 || result.data?.status === "AWAITING_APPROVAL"));
}

export const AWAITING_APPROVAL_MESSAGE = "Submitted for approval by a second person.";

export function commandMessage(result, saved = "Saved.") {
  return awaitingApproval(result) ? AWAITING_APPROVAL_MESSAGE : saved;
}
