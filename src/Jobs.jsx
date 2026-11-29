import React, { useState } from "react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Panel, Stat, can, pula, useAction, useResource, when } from "./ui/workspace";

const tone = (status) =>
  status === "FAILED" || status === "ESCALATED" ? "red" : status === "SUCCEEDED" || status === "RESOLVED" ? "green" : status === "ACKNOWLEDGED" ? "blue" : "amber";
const label = (status) => (status || "").replaceAll("_", " ");

// NS-OPS-001: every scheduled job with its schedule, owner and last run; the daily chain in dependency order with its
// input cut-off, counts, control total and checkpoint; transactions not yet posted and approvals waiting; a failed
// job is restarted with a reason. NS-NFR-007: alert rules with threshold, owner and escalation; live alerts; backups.
export default function Jobs({ session, notify, profile }) {
  const board = useResource(session, "/ops/jobs");
  const alerts = useResource(session, "/ops/alerts");
  const [job, setJob] = useState(null);
  const runs = useResource(session, job ? "/ops/jobs/runs?job=" + encodeURIComponent(job) + "&limit=50" : null, []);
  const [rerun, setRerun] = useState(null);
  const [rule, setRule] = useState(null);
  const action = useAction(notify);
  const d = board.data;
  const a = alerts.data;
  const manage = can(profile, "MANAGE_INTEGRATION");
  const reload = () => {
    board.reload();
    alerts.reload();
    runs.reload();
  };
  const run = async () => {
    const r = await action.run(
      () =>
        request(session, `/ops/jobs/${encodeURIComponent(rerun.job)}/run`, {
          method: "POST",
          body: { reason: rerun.reason, overrideDependencies: rerun.override },
        }),
      "Job run recorded",
    );
    if (r) {
      setRerun(null);
      reload();
    }
  };
  const check = async () => {
    if (await action.run(() => request(session, "/ops/alerts/check", { method: "POST" }), "Alert rules checked")) reload();
  };
  const acknowledge = async (id) => {
    if (await action.run(() => request(session, `/ops/alerts/${id}/acknowledge`, { method: "POST" }), "Alert acknowledged")) reload();
  };
  const saveRule = async () => {
    const r = await action.run(
      () =>
        request(session, `/ops/alerts/rules/${rule.code}`, {
          method: "PUT",
          body: {
            threshold: rule.threshold,
            ownerTeam: rule.ownerTeam,
            notifyPermission: rule.notifyPermission,
            escalateAfterMinutes: Number(rule.escalateAfterMinutes),
            escalatePermission: rule.escalatePermission,
            enabled: rule.enabled,
            reason: rule.reason,
          },
        }),
      "Alert rule saved",
    );
    if (r) {
      setRule(null);
      alerts.reload();
    }
  };
  const liveAlerts = (a?.alerts || []).filter((x) => x.status !== "RESOLVED");
  return (
    <>
      {d && (
        <div className="stat-grid">
          <Stat label="Scheduled jobs" value={d.jobs.length} />
          <Stat label="Runs today" value={d.runsToday} tone="blue" />
          <Stat label="Failing now" value={d.jobsFailing} tone={d.jobsFailing ? "red" : "green"} note={"Business date " + d.asOf} />
          <Stat
            label="Unposted finance events"
            value={(d.unposted?.subledgerOutstanding ?? 0) + (d.unposted?.postingExceptions ?? 0)}
            tone={(d.unposted?.subledgerOutstanding || d.unposted?.postingExceptions) ? "amber" : "green"}
            note={d.unposted?.subledgerOldest ? "Oldest " + when(d.unposted.subledgerOldest) : "Subledger up to date"}
          />
          <Stat label="Approvals waiting" value={d.pendingApprovals?.total ?? 0} tone="blue" />
          <Stat label="Open alerts" value={liveAlerts.length} tone={liveAlerts.length ? "red" : "green"} />
        </div>
      )}

      <Panel
        title="Daily chain"
        subtitle={
          d?.chainEnforced === false
            ? "Dependencies are not enforced on this installation (nsure.jobs.chain.enforce=false)."
            : "Each step runs only after its predecessors succeeded today; input recorded after the cut-off goes to the next business day."
        }
      >
        <ErrorNote error={board.error} />
        <DataTable
          rows={d?.chain || []}
          loading={board.loading}
          rowKey={(s) => s.job}
          searchFrom={99}
          onRowClick={(s) => setJob(s.job)}
          columns={[
            { key: "step", label: "Step", align: "right" },
            { key: "job", label: "Job", render: (s) => <span className="ws-mono">{s.job}</span> },
            { key: "dependsOn", label: "After", render: (s) => (s.dependsOn?.length ? s.dependsOn.join(", ") : "—") },
            { key: "inputCutoff", label: "Input cut-off", render: (s) => when(s.inputCutoff) + (s.requiresPostedInput ? " · needs posted input" : "") },
            {
              key: "todayRun",
              label: "Today",
              render: (s) =>
                s.todayRun ? <Badge tone={tone(s.todayRun.status)}>{label(s.todayRun.status)}</Badge> : s.readyToRun ? <Badge tone="blue">Ready</Badge> : <Badge tone="amber">Waiting</Badge>,
            },
            {
              key: "counts",
              label: "Read / processed / failed",
              render: (s) => (s.todayRun && s.todayRun.recordsProcessed != null ? `${s.todayRun.recordsRead ?? "—"} / ${s.todayRun.recordsProcessed} / ${s.todayRun.recordsFailed ?? 0}` : "—"),
            },
            { key: "total", label: "Control total", align: "right", render: (s) => (s.todayRun?.controlTotal != null ? pula(s.todayRun.controlTotal) : "—") },
            {
              key: "waitingFor",
              label: "Detail",
              render: (s) => s.waitingFor || (s.checkpoint ? "Checkpoint " + s.checkpoint.checkpointKey + " — a restart resumes after it" : s.todayRun?.errorMessage || "—"),
            },
          ]}
        />
      </Panel>

      <div className="ws-grid-2">
        <Panel title="Transactions not posted" subtitle="Finance events and payments still to reach the ledgers or a known outcome.">
          {d?.unposted && (
            <div className="detail-grid">
              {[
                ["Subledger deliveries outstanding", d.unposted.subledgerOutstanding],
                ["Dead-lettered deliveries", d.unposted.deadLettered],
                ["Posting exceptions", `${d.unposted.postingExceptions ?? "—"} (${pula(d.unposted.postingExceptionAmount || 0)})`],
                ["GL batches not accepted", d.unposted.glBatchesNotAccepted],
                ["Payment outcomes unknown", d.unposted.paymentsUnknown],
              ].map(([k, v]) => (
                <div className="detail-item" key={k}>
                  <small>{k}</small>
                  <strong>{v ?? "—"}</strong>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Approvals waiting" subtitle="Work held for a second person, across the installation.">
          <DataTable
            rows={d?.pendingApprovals?.byKind || []}
            loading={board.loading}
            rowKey={(k) => k.kind}
            searchFrom={99}
            columns={[
              { key: "kind", label: "Kind" },
              { key: "count", label: "Waiting", align: "right", render: (k) => (k.count ? <Badge tone="amber">{k.count}</Badge> : "0") },
            ]}
          />
        </Panel>
      </div>

      <Panel
        title="Operational alerts"
        subtitle="Raised to the owning team at the threshold; escalated if nobody acknowledges in time; resolved when the measure recovers."
        action={manage ? <Button variant="secondary" onClick={check}>Check now</Button> : null}
      >
        <ErrorNote error={alerts.error} />
        <DataTable
          rows={a?.alerts || []}
          loading={alerts.loading}
          rowKey={(x) => x.id}
          searchFrom={99}
          columns={[
            { key: "ruleCode", label: "Rule", render: (x) => <span className="ws-mono">{x.ruleCode}</span> },
            { key: "status", label: "Status", render: (x) => <Badge tone={tone(x.status)}>{label(x.status)}</Badge> },
            { key: "ownerTeam", label: "Owner" },
            { key: "raisedAt", label: "Raised", render: (x) => when(x.raisedAt) },
            { key: "detail", label: "Detail" },
            {
              key: "ack",
              label: "",
              render: (x) =>
                x.status === "OPEN" || x.status === "ESCALATED" ? (
                  <Button variant="secondary" onClick={() => acknowledge(x.id)}>Acknowledge</Button>
                ) : x.acknowledgedBy ? (
                  "by " + x.acknowledgedBy
                ) : null,
            },
          ]}
        />
      </Panel>

      <Panel title="Alert rules" subtitle="Thresholds, owner and escalation are installation settings; demo defaults await the insurer's operations decisions.">
        <DataTable
          rows={a?.rules || []}
          loading={alerts.loading}
          rowKey={(r) => r.code}
          searchFrom={99}
          columns={[
            { key: "code", label: "Rule", render: (r) => <span className="ws-mono">{r.code}</span> },
            { key: "description", label: "Measures" },
            { key: "observed", label: "Now", align: "right" },
            { key: "threshold", label: "Threshold", align: "right", render: (r) => `${r.threshold} ${r.unit}` },
            { key: "ownerTeam", label: "Owner" },
            { key: "escalation", label: "Escalation", render: (r) => `${r.escalatePermission} after ${r.escalateAfterMinutes} min` },
            { key: "enabled", label: "On", render: (r) => <Badge tone={r.enabled ? "green" : "amber"}>{r.enabled ? "On" : "Off"}</Badge> },
            {
              key: "edit",
              label: "",
              render: (r) => (manage ? <Button variant="secondary" onClick={() => setRule({ ...r, reason: "" })}>Edit</Button> : null),
            },
          ]}
        />
      </Panel>

      <Panel title="Backups, binlog shipping and restore drills" subtitle={a ? "Reported by ops/recovery scripts into " + a.backupStatusDir : ""}>
        <DataTable
          rows={a?.backups || []}
          loading={alerts.loading}
          rowKey={(b) => b.runRef}
          searchFrom={99}
          columns={[
            { key: "runRef", label: "Run", render: (b) => <span className="ws-mono">{b.runRef}</span> },
            { key: "kind", label: "Kind" },
            { key: "status", label: "Outcome", render: (b) => <Badge tone={tone(b.status)}>{label(b.status)}</Badge> },
            { key: "finishedAt", label: "Finished", render: (b) => when(b.finishedAt) },
            { key: "detail", label: "Detail" },
          ]}
        />
      </Panel>

      <Panel title="Scheduled jobs" subtitle="One run of a job at a time (a lock per job); fast polling loops are recorded only when they fail.">
        <DataTable
          rows={d?.jobs || []}
          loading={board.loading}
          rowKey={(j) => j.job}
          onRowClick={(j) => setJob(j.job)}
          columns={[
            { key: "job", label: "Job", render: (j) => <span className="ws-mono">{j.job}</span> },
            { key: "schedule", label: "Schedule" },
            { key: "owner", label: "Owner" },
            { key: "lastRun", label: "Last run", render: (j) => (j.lastRun ? when(j.lastRun.startedAt) : "—") },
            {
              key: "status",
              label: "Outcome",
              render: (j) => (j.lastRun ? <Badge tone={tone(j.lastRun.status)}>{label(j.lastRun.status)}</Badge> : "—"),
            },
            { key: "failuresToday", label: "Failures today", align: "right" },
            {
              key: "run",
              label: "",
              render: (j) =>
                manage ? (
                  <Button
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRerun({ job: j.job, reason: "", override: false });
                    }}
                  >
                    Run now
                  </Button>
                ) : null,
            },
          ]}
        />
      </Panel>
      {job && (
        <Panel title={"Run history · " + job}>
          <DataTable
            rows={runs.data}
            loading={runs.loading}
            rowKey={(r) => r.runRef}
            searchFrom={99}
            columns={[
              { key: "runRef", label: "Run", render: (r) => <span className="ws-mono">{r.runRef}</span> },
              { key: "runTrigger", label: "Trigger" },
              { key: "asOf", label: "Business date" },
              { key: "startedAt", label: "Started", render: (r) => when(r.startedAt) },
              { key: "durationMs", label: "ms", align: "right" },
              { key: "recordsProcessed", label: "Processed", align: "right", render: (r) => r.recordsProcessed ?? "—" },
              { key: "controlTotal", label: "Control total", align: "right", render: (r) => (r.controlTotal != null ? pula(r.controlTotal) : "—") },
              { key: "status", label: "Outcome", render: (r) => <Badge tone={tone(r.status)}>{label(r.status)}</Badge> },
              {
                key: "detail",
                label: "Detail",
                render: (r) => [r.errorMessage || r.reason, r.resumedAfter && "resumed after " + r.resumedAfter].filter(Boolean).join(" · ") || "—",
              },
            ]}
          />
        </Panel>
      )}
      {rerun && (
        <Drawer title={"Run " + rerun.job + " now"} description="Recorded as a manual run with your name and reason, under the same lock as a scheduled run." onClose={() => setRerun(null)}>
          <FormGrid submitLabel="Run now" busy={action.busy} error={action.error} onSubmit={run}>
            <Field label="Reason" full>
              <input value={rerun.reason} onChange={(e) => setRerun({ ...rerun, reason: e.target.value })} required minLength={10} />
            </Field>
            <Field label="Run even though a predecessor has not succeeded today" full hint="Only for a recovery you have checked; the override and your reason are recorded on the run.">
              <input type="checkbox" checked={rerun.override} onChange={(e) => setRerun({ ...rerun, override: e.target.checked })} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
      {rule && (
        <Drawer title={"Alert rule " + rule.code} description={rule.description} onClose={() => setRule(null)}>
          <FormGrid submitLabel="Save rule" busy={action.busy} error={action.error} onSubmit={saveRule}>
            <Field label={"Threshold (" + rule.unit + ")"}>
              <input type="number" min="0.01" step="0.01" value={rule.threshold} onChange={(e) => setRule({ ...rule, threshold: e.target.value })} required />
            </Field>
            <Field label="Owner team">
              <input value={rule.ownerTeam} onChange={(e) => setRule({ ...rule, ownerTeam: e.target.value })} required />
            </Field>
            <Field label="Notify holders of">
              <input className="ws-mono" value={rule.notifyPermission} onChange={(e) => setRule({ ...rule, notifyPermission: e.target.value })} required />
            </Field>
            <Field label="Escalate to holders of">
              <input className="ws-mono" value={rule.escalatePermission} onChange={(e) => setRule({ ...rule, escalatePermission: e.target.value })} required />
            </Field>
            <Field label="Escalate after (minutes)">
              <input type="number" min="5" max="1440" value={rule.escalateAfterMinutes} onChange={(e) => setRule({ ...rule, escalateAfterMinutes: e.target.value })} required />
            </Field>
            <Field label="Rule switched on">
              <input type="checkbox" checked={!!rule.enabled} onChange={(e) => setRule({ ...rule, enabled: e.target.checked })} />
            </Field>
            <Field label="Reason for the change" full>
              <input value={rule.reason} onChange={(e) => setRule({ ...rule, reason: e.target.value })} required minLength={10} />
            </Field>
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}
