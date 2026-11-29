import React, { useState } from "react";
import { request } from "./api";
import { Badge, Button, DataTable, Drawer, ErrorNote, Field, FormGrid, Panel, Stat, can, useAction, useResource, when } from "./ui/workspace";

// NS-OPS-001: every scheduled job with its schedule, owner and last run; a failed job is restarted with a reason.
export default function Jobs({ session, notify, profile }) {
  const board = useResource(session, "/ops/jobs");
  const [job, setJob] = useState(null);
  const runs = useResource(session, job ? "/ops/jobs/runs?job=" + encodeURIComponent(job) + "&limit=50" : null, []);
  const [rerun, setRerun] = useState(null);
  const action = useAction(notify);
  const d = board.data;
  const run = async () => {
    const r = await action.run(
      () => request(session, `/ops/jobs/${encodeURIComponent(rerun.job)}/run`, { method: "POST", body: { reason: rerun.reason } }),
      "Job run recorded",
    );
    if (r) {
      setRerun(null);
      board.reload();
      runs.reload();
    }
  };
  return (
    <>
      {d && (
        <div className="stat-grid">
          <Stat label="Scheduled jobs" value={d.jobs.length} />
          <Stat label="Runs today" value={d.runsToday} tone="blue" />
          <Stat label="Failing now" value={d.jobsFailing} tone={d.jobsFailing ? "red" : "green"} note={"Business date " + d.asOf} />
        </div>
      )}
      <Panel title="Scheduled jobs" subtitle="One run of a job at a time (a lock per job); fast polling loops are recorded only when they fail.">
        <ErrorNote error={board.error} />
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
              render: (j) =>
                j.lastRun ? <Badge tone={j.lastRun.status === "FAILED" ? "red" : j.lastRun.status === "SUCCEEDED" ? "green" : "amber"}>{j.lastRun.status.replace("_", " ")}</Badge> : "—",
            },
            { key: "failuresToday", label: "Failures today", align: "right" },
            {
              key: "run",
              label: "",
              render: (j) =>
                can(profile, "MANAGE_INTEGRATION") ? (
                  <Button variant="secondary" onClick={(e) => { e.stopPropagation(); setRerun({ job: j.job, reason: "" }); }}>Run now</Button>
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
              { key: "status", label: "Outcome", render: (r) => <Badge tone={r.status === "FAILED" ? "red" : "green"}>{r.status.replace("_", " ")}</Badge> },
              { key: "detail", label: "Detail", render: (r) => r.errorMessage || r.reason || "—" },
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
          </FormGrid>
        </Drawer>
      )}
    </>
  );
}
