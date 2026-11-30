import React, { useRef, useState } from "react";
import { request } from "./api";

// Section 15: the customer chatbot. Answers from the customer's own records and the product catalogue with its
// sources, refuses advice and changes, and hands off to a person. Runs on the mock language model until the insurer
// approves a model (D15); when the model is unavailable it points to the manual channels.
export default function AssistantChat({ session }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [log, setLog] = useState([
    { from: "assistant", text: "Hello! Ask me about your policies, premiums, claims or our products." },
  ]);
  const end = useRef(null);

  const send = async (e) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText("");
    setLog((l) => [...l, { from: "you", text: message }]);
    setBusy(true);
    try {
      const r = await request(session, "/portal/assistant/chat", { method: "POST", body: { message } });
      setLog((l) => [...l, { from: "assistant", text: r.data.answer, sources: r.data.sources, handedOff: r.data.handedOff }]);
    } catch (err) {
      setLog((l) => [...l, { from: "assistant", text: "Sorry, I could not answer that just now (" + err.message + ")." }]);
    } finally {
      setBusy(false);
      setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 0);
    }
  };

  return (
    <div className="assistant-chat" style={{ position: "fixed", right: 16, bottom: 16, zIndex: 50, maxWidth: "calc(100vw - 32px)" }}>
      {open && (
        <section
          aria-label="Assistant"
          style={{ width: 340, maxWidth: "100%", height: 420, display: "flex", flexDirection: "column", background: "var(--surface, #fff)", color: "var(--text, #1b1b1b)", border: "1px solid var(--border, #ddd)", borderRadius: 12, boxShadow: "0 8px 24px rgba(0,0,0,.18)", marginBottom: 8 }}
        >
          <header style={{ padding: "10px 12px", borderBottom: "1px solid var(--border, #ddd)", fontWeight: 600 }}>Nsure assistant</header>
          <div role="log" aria-live="polite" style={{ flex: 1, overflow: "auto", padding: 12, display: "grid", gap: 8, alignContent: "start" }}>
            {log.map((m, i) => (
              <div key={i} style={{ justifySelf: m.from === "you" ? "end" : "start", maxWidth: "85%", padding: "8px 10px", borderRadius: 10, background: m.from === "you" ? "var(--accent-soft, #e7f0e1)" : "var(--surface-2, #f3f3f3)" }}>
                <div>{m.text}</div>
                {m.sources?.length > 0 && <small style={{ opacity: 0.75 }}>Sources: {m.sources.join("; ")}</small>}
                {m.handedOff && <small style={{ display: "block" }}>A person will contact you.</small>}
              </div>
            ))}
            <div ref={end} />
          </div>
          <form onSubmit={send} style={{ display: "flex", gap: 6, padding: 8, borderTop: "1px solid var(--border, #ddd)" }}>
            <label htmlFor="assistant-input" className="sr-only" style={{ position: "absolute", left: -9999 }}>
              Your question
            </label>
            <input id="assistant-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question" style={{ flex: 1, minWidth: 0 }} />
            <button type="submit" disabled={busy}>
              {busy ? "…" : "Send"}
            </button>
          </form>
        </section>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ float: "right", borderRadius: 999, padding: "10px 16px" }}>
        {open ? "Close assistant" : "Ask the assistant"}
      </button>
    </div>
  );
}
