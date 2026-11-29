import { useEffect, useState } from "react";
import { request } from "./api";

// NS-REL-001: feature flags for the signed-in user (GET /me/features). The backend refuses a flagged action outside
// its scope; this only hides what the user could not use. Until the flags arrive (or if the call fails) everything
// shows, so an older backend without flags behaves as before.
const cache = new Map();

export function useFeatures(session) {
  const key = session?.token || session?.username || "";
  const [flags, setFlags] = useState(() => cache.get(key) || null);
  useEffect(() => {
    if (!session || cache.has(key)) return undefined;
    let live = true;
    request(session, "/me/features")
      .then(({ data }) => {
        cache.set(key, data?.flags || {});
        if (live) setFlags(data?.flags || {});
      })
      .catch(() => {
        if (live) setFlags({});
      });
    return () => {
      live = false;
    };
  }, [key]);
  return flags;
}

/** Whether a feature is on for this user and, when the flag is limited to products, for this product. */
export function featureOn(flags, key, product) {
  const f = flags?.[key];
  if (!f) return true;
  if (!f.enabled) return false;
  if (product && Array.isArray(f.products) && f.products.length) return f.products.includes(product);
  return true;
}

/** Forgets cached flags (after an administrator changes one). */
export function clearFeatures() {
  cache.clear();
}
