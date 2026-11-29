// Unit checks for the read cache in src/api.js (no browser or backend needed): `node scripts/request-cache-test.mjs`.
// A fake fetch stands in for the server, so each rule is checked exactly: shared in-flight reads, reuse within the
// fresh window, conditional re-reads (304), a write is visible on the very next read, and nothing crosses users.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// api.js reads import.meta.env (a Vite build-time value); plain Node has none, so load a copy with it filled in.
const source = readFileSync(
  new URL("../src/api.js", import.meta.url),
  "utf8",
).replaceAll("import.meta.env.DEV", "false");
const dir = mkdtempSync(join(tmpdir(), "nsure-api-"));
writeFileSync(join(dir, "api.mjs"), source);
const api = await import(pathToFileURL(join(dir, "api.mjs")).href);

let now = 1_000_000;
Date.now = () => now;
const server = {
  version: 1,
  calls: [],
  etag: () => '"v' + server.version + '"',
};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method || "GET";
  const auth = init.headers?.Authorization || "";
  server.calls.push({
    url,
    method,
    auth,
    ifNoneMatch: init.headers?.["If-None-Match"],
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  if (method !== "GET") {
    server.version += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }
  if (init.headers?.["If-None-Match"] === server.etag())
    return new Response(null, { status: 304 });
  const body = JSON.stringify({ items: ["v" + server.version], user: auth });
  return new Response(body, {
    status: 200,
    headers: { ETag: server.etag(), "Content-Type": "application/json" },
  });
};
const gets = () => server.calls.filter((c) => c.method === "GET").length;
const alice = { username: "alice", token: "token-alice" };
const bob = { username: "bob", token: "token-bob" };

// 1. Reads of the same path made at the same time share one request.
const [a, b] = await Promise.all([
  api.request(alice, "/portfolio/policies"),
  api.request(alice, "/portfolio/policies"),
]);
assert.equal(gets(), 1, "concurrent reads are de-duplicated");
assert.deepEqual(a.data, b.data);

// 2. Each caller gets its own copy: one screen changing its list does not change another's.
a.data.items.push("mutated");
assert.deepEqual((await api.request(alice, "/portfolio/policies")).data.items, [
  "v1",
]);
assert.equal(
  gets(),
  1,
  "a read inside the fresh window is answered from memory",
);

// 3. After the fresh window the server is asked conditionally and a 304 reuses the kept copy.
now += 6000;
const revalidated = await api.request(alice, "/portfolio/policies");
assert.equal(gets(), 2);
assert.equal(
  server.calls.at(-1).ifNoneMatch,
  '"v1"',
  "the re-read carries If-None-Match",
);
assert.deepEqual(revalidated.data.items, ["v1"]);

// 4. A write is visible on the next read: any non-GET clears the cache.
await api.request(alice, "/portfolio/policies/POL-1/pay", {
  method: "POST",
  body: {},
});
const afterWrite = await api.request(alice, "/portfolio/policies");
assert.deepEqual(
  afterWrite.data.items,
  ["v2"],
  "the read after a write sees the change",
);
assert.equal(
  server.calls.at(-1).ifNoneMatch,
  undefined,
  "nothing kept from before the write",
);

// 5. Never across users: another session's read goes to the server with its own credentials.
const bobs = await api.request(bob, "/portfolio/policies");
assert.equal(server.calls.at(-1).auth, "Bearer token-bob");
assert.equal(bobs.data.user, "Bearer token-bob");
// ...and switching back to alice does not reuse bob's answer either.
const alicesAgain = await api.request(alice, "/portfolio/policies");
assert.equal(alicesAgain.data.user, "Bearer token-alice");

// 6. Stale-while-revalidate for callers that take an update: the kept copy now, the server's change after.
now += 6000;
server.version += 1; // changed on the server by someone else
let updated = null;
const stale = await api.request(alice, "/portfolio/policies", {
  onUpdate: (next) => (updated = next),
});
assert.deepEqual(
  stale.data.items,
  ["v2"],
  "answered at once from the kept copy",
);
await new Promise((resolve) => setTimeout(resolve, 30));
assert.deepEqual(
  updated?.data.items,
  ["v3"],
  "then given the server's newer answer",
);

// 7. Sign-out forgets everything; options.cache === false always goes to the server.
api.clearRequestCache();
const before = gets();
await api.request(alice, "/portfolio/policies");
await api.request(alice, "/portfolio/policies", { cache: false });
assert.equal(gets(), before + 2);

console.log(
  "PASS: request cache: de-duplication, copies, fresh window, 304 re-read, write invalidation, per-user, stale-while-revalidate",
);
