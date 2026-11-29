// BP-OFFLINE / RFP-MOBILE (the parts that need no app store): the installable web app's service worker, an offline
// banner and unsent form drafts kept on this device. Nothing here keeps API data: the service worker caches only the
// app's own code, styles, images and fonts, so authenticated records never reach a browser cache.
import React, { useCallback, useEffect, useRef, useState } from "react";
import "./offline.css";

/** Registers the service worker (production builds only; the dev server serves modules it must not cache). */
export function registerServiceWorker() {
  if (
    !import.meta.env.PROD ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  )
    return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // No service worker (private window, blocked): the app works online as before.
    });
  });
}

/** True while the browser reports a network connection. */
export function useOnline() {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

/** A banner across every screen while the device is offline. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <strong>You are offline.</strong> Pages you already opened stay on screen,
      but nothing can be saved or sent until the connection is back. Forms you
      are filling in are kept on this device until you send them.
    </div>
  );
}

const DRAFT_PREFIX = "nsure-draft:";
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Never kept: passwords, one-time codes, files, hidden fields, or any field marked data-no-draft.
const SKIPPED_TYPES = new Set([
  "password",
  "file",
  "hidden",
  "submit",
  "button",
  "reset",
]);

function draftOwner() {
  try {
    return (
      JSON.parse(sessionStorage.getItem("nsure-session") || "null")?.username ||
      "guest"
    );
  } catch {
    return "guest";
  }
}

function keptFields(form) {
  return Array.from(form.elements).filter(
    (el) =>
      el.name &&
      !el.disabled &&
      !SKIPPED_TYPES.has(el.type) &&
      el.autocomplete !== "one-time-code" &&
      !el.closest("[data-no-draft]"),
  );
}

function readDraft(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (!saved || Date.now() - saved.savedAt > DRAFT_MAX_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

function removeDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** Sets a field as typing would, so React's own state (a controlled field) follows too. */
function restoreField(el, value) {
  if (el.type === "checkbox" || el.type === "radio") {
    const want = el.type === "checkbox" ? Boolean(value) : el.value === value;
    if (el.checked !== want) el.click();
    return;
  }
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value ?? "");
  el.dispatchEvent(
    new Event(el instanceof HTMLSelectElement ? "change" : "input", {
      bubbles: true,
    }),
  );
}

/**
 * Keeps what is typed into a form on this device (per signed-in user, for a day) until it is sent: a lost
 * connection, a closed tab or a cancelled dialog does not lose it, and the form offers it back next time.
 * Returns { formRef, restored, discard }. The draft is dropped once the form was submitted while online and then
 * closed (the save went through), or when the user discards it.
 */
export function useFormDraft(name) {
  const key = DRAFT_PREFIX + draftOwner() + ":" + name;
  const formRef = useRef(null);
  const [restored, setRestored] = useState(false);
  const submitted = useRef(false);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return undefined;
    const saved = readDraft(key);
    if (saved?.values) {
      // Restore in field order, after first paint, so dependent fields (a policy, then its lives) can appear first.
      const timer = setTimeout(() => {
        keptFields(form).forEach((el) => {
          if (Object.prototype.hasOwnProperty.call(saved.values, el.name)) {
            restoreField(el, saved.values[el.name]);
          }
        });
        setRestored(true);
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [key]);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return undefined;
    let pending = null;
    const save = () => {
      pending = null;
      const values = {};
      keptFields(form).forEach((el) => {
        if (el.type === "checkbox") values[el.name] = el.checked;
        else if (el.type === "radio") {
          if (el.checked) values[el.name] = el.value;
        } else values[el.name] = el.value;
      });
      try {
        localStorage.setItem(
          key,
          JSON.stringify({ savedAt: Date.now(), values }),
        );
      } catch {
        // Storage full or blocked: the form still works, only the draft is not kept.
      }
    };
    const onInput = () => {
      submitted.current = false;
      if (pending) clearTimeout(pending);
      pending = setTimeout(save, 400);
    };
    const onSubmit = () => {
      if (pending) {
        clearTimeout(pending);
        save();
      }
      submitted.current = navigator.onLine !== false;
    };
    form.addEventListener("input", onInput);
    form.addEventListener("change", onInput);
    form.addEventListener("submit", onSubmit);
    return () => {
      if (pending) {
        clearTimeout(pending);
        save();
      }
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onInput);
      form.removeEventListener("submit", onSubmit);
      // Closed right after a submit that could reach the server: it was sent, so the draft has done its job.
      if (submitted.current) removeDraft(key);
    };
  }, [key]);

  const discard = useCallback(() => {
    removeDraft(key);
    setRestored(false);
    formRef.current?.reset();
  }, [key]);

  return { formRef, restored, discard };
}

/** The note a form shows when it was filled from a kept draft. */
export function DraftNotice({ draft }) {
  if (!draft.restored) return null;
  return (
    <div className="draft-notice" role="status">
      <span>Restored what you had typed here before it was sent.</span>
      <button type="button" className="draft-discard" onClick={draft.discard}>
        Discard draft
      </button>
    </div>
  );
}
