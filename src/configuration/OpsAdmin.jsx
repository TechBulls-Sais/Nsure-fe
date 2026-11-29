import React, { useState } from "react";
import { Download } from "lucide-react";
import { postForFile, request } from "../api";
import { clearFeatures } from "../features";
import { Badge, Button, DataTable, Drawer, Field, FormGrid, Panel, can, useAction, useResource, when } from "../ui/workspace";

const list = (text) =>
  text
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

// NS-REL-001: feature flags — on/off, limited to products and/or roles; the backend enforces them, the workspace and
// portal hide what is off. Changes need MANAGE_CONFIG and a reason, and are audit evidence.
export function FeatureFlagsPanel({ session, notify, profile }) {
  const flags = useResource(session, "/admin/feature-flags", []);
  const [edit, setEdit] = useState(null);
  const action = useAction(notify);
  const save = async () => {
    const r = await action.run(
      () =>
        request(session, `/admin/feature-flags/${encodeURIComponent(edit.key)}`, {
          method: "PUT",
          body: { enabled: edit.enabled, products: list(edit.products), roles: list(edit.roles), reason: edit.reason },
        }),
      "Feature flag saved",
    );
    if (r) {
      clearFeatures();
      setEdit(null);
      flags.reload();
    }
  };
  return (
    <Panel title="Feature flags" subtitle="Enforced by the backend and hidden in the workspace and portal. Empty products or roles means all. Part of the release manifest.">
      <DataTable
        rows={flags.data}
        loading={flags.loading}
        rowKey={(f) => f.key}
        searchFrom={99}
        columns={[
          { key: "key", label: "Flag", render: (f) => <span className="ws-mono">{f.key}</span> },
          { key: "description", label: "Controls" },
          { key: "enabled", label: "State", render: (f) => <Badge tone={f.enabled ? "green" : "amber"}>{f.enabled ? "On" : "Off"}</Badge> },
          { key: "products", label: "Products", render: (f) => (f.products?.length ? f.products.join(", ") : "All") },
          { key: "roles", label: "Roles", render: (f) => (f.roles?.length ? f.roles.join(", ") : "All") },
          { key: "updatedBy", label: "Changed", render: (f) => `${f.updatedBy} · ${when(f.updatedAt)}` },
          {
            key: "edit",
            label: "",
            render: (f) =>
              can(profile, "MANAGE_CONFIG") ? (
                <Button variant="secondary" onClick={() => setEdit({ key: f.key, enabled: f.enabled, products: (f.products || []).join(", "), roles: (f.roles || []).join(", "), reason: "" })}>
                  Change
                </Button>
              ) : null,
          },
        ]}
      />
      {edit && (
        <Drawer title={"Feature flag " + edit.key} description="Names must match a product or role exactly; separate them with commas." onClose={() => setEdit(null)}>
          <FormGrid submitLabel="Save flag" busy={action.busy} error={action.error} onSubmit={save}>
            <Field label="Switched on">
              <input type="checkbox" checked={edit.enabled} onChange={(e) => setEdit({ ...edit, enabled: e.target.checked })} />
            </Field>
            <Field label="Only for products" full>
              <input value={edit.products} onChange={(e) => setEdit({ ...edit, products: e.target.value })} placeholder="All products" />
            </Field>
            <Field label="Only for roles" full>
              <input value={edit.roles} onChange={(e) => setEdit({ ...edit, roles: e.target.value })} placeholder="All roles" />
            </Field>
            <Field label="Reason" full>
              <input value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} required minLength={10} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}

// NS-NFR-009: the insurer exit export — records, documents, relationships, configuration and audit in one ZIP with a
// SHA-256 per file (manifest.json) and a reconciliation report. Super Admin only (EXPORT_INSURER_DATA), with a reason.
export function ExitExportPanel({ session, notify }) {
  const runs = useResource(session, "/platform/exit-exports", []);
  const [form, setForm] = useState(null);
  const action = useAction(notify);
  const take = async () => {
    const body = {
      reason: form.reason,
      products: list(form.products),
      includeDocuments: form.documents,
      includeAudit: form.audit,
    };
    const r = await action.run(() => postForFile(session, "/platform/exit-export", body));
    if (!r) return;
    const ref = r.headers.get("X-Export-Ref") || "exit-export";
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ref + ".zip";
    a.click();
    URL.revokeObjectURL(url);
    notify?.(
      `${ref} downloaded · ${r.headers.get("X-Reconciled") === "true" ? "reconciled" : "NOT reconciled — see reconciliation.json"}`,
      r.headers.get("X-Reconciled") === "true" ? "success" : "error",
    );
    setForm(null);
    runs.reload();
  };
  return (
    <Panel
      title="Insurer exit export"
      subtitle="Everything needed to leave the platform: records, documents, relationships, configuration and audit, each file with its SHA-256, and a reconciliation of exported rows and money totals against the source."
      action={<Button icon={Download} onClick={() => setForm({ reason: "", products: "", documents: true, audit: true })}>Take an export</Button>}
    >
      <DataTable
        rows={runs.data}
        loading={runs.loading}
        rowKey={(r) => r.recordRef}
        searchFrom={99}
        empty="No exit export taken yet"
        columns={[
          { key: "recordRef", label: "Export", render: (r) => <span className="ws-mono">{r.recordRef}</span> },
          { key: "scope", label: "Scope" },
          { key: "fileCount", label: "Files", align: "right" },
          { key: "recordCount", label: "Records", align: "right" },
          { key: "documentCount", label: "Documents", align: "right" },
          { key: "reconciled", label: "Reconciled", render: (r) => <Badge tone={r.reconciled ? "green" : "red"}>{r.reconciled ? "Yes" : "No"}</Badge> },
          { key: "packageSha256", label: "Package SHA-256", render: (r) => <span className="ws-mono">{(r.packageSha256 || "").slice(0, 16)}…</span> },
          { key: "runBy", label: "By", render: (r) => `${r.runBy} · ${when(r.runAt)}` },
        ]}
      />
      {form && (
        <Drawer title="Take an insurer exit export" description="The ZIP downloads to this computer; its reference, hash and reconciliation are kept in the register and the audit evidence." onClose={() => setForm(null)}>
          <FormGrid submitLabel="Export" busy={action.busy} error={action.error} onSubmit={take}>
            <Field label="Only these products" full hint="Empty: the whole installation, group schemes included">
              <input value={form.products} onChange={(e) => setForm({ ...form, products: e.target.value })} placeholder="All business" />
            </Field>
            <Field label="Include documents">
              <input type="checkbox" checked={form.documents} onChange={(e) => setForm({ ...form, documents: e.target.checked })} />
            </Field>
            <Field label="Include audit evidence">
              <input type="checkbox" checked={form.audit} onChange={(e) => setForm({ ...form, audit: e.target.checked })} />
            </Field>
            <Field label="Reason" full>
              <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={10} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </Panel>
  );
}
