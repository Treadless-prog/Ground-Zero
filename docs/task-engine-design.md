# v0.4 task engine — ADR-004, ADR-005, ADR-007

Development branch only. No production migration or release yet.

- Task status: backlog, todo, in-progress, blocked, review, done. A separate
  effective_status is blocked when unfinished prerequisites exist and have
  not been explicitly overridden. The stored workflow status remains intact.
- Task parents must belong to the same project. Dependency links can cross
  projects. Combined parent-completion and prerequisite edges form a DAG;
  cycles are rejected transactionally. The graph is checked by the store
  for both local API and MCP changes.
- When all nonarchived children finish, a parent completes automatically,
  except if its own unresolved prerequisites block completion. Reopening a
  child reopens a completed parent; these automatic changes are audited.
- A task's explicit dependency override remains in effect until reset or its
  dependency list changes. New overrides on unresolved prerequisites are
  audited. Already-completed leaf tasks stay completed if a prerequisite
  later reopens, preserving historical completion; unfinished work is flagged.
- Estimates are positive fractional hours or null. Actual hours are
  nonnegative fractional hours or null. Start/due dates are optional.
  Assignee is a free-text placeholder for later account IDs. Tags are trimmed
  and deduplicated. The actual hours entry is manual; no timer yet.
- Project progress is computed over unique active leaf tasks in the full
  project subtree. All estimates present -> effort weighting; otherwise
  equal weighting. No leaves -> unestimated. Manual override (0–100) changes
  only that project's displayed percentage, not underlying task statistics
  or ancestor calculations. Projects are never auto-marked complete.
- Milestones are separate project records with planned/achieved status and
  optional target date, not counted in progress. Archive and restore retain
  milestone identity and history.
- SQLite migrations are additive; existing v0.3 columns and IDs remain
  unchanged. New columns default to null/empty where appropriate. Old
  versions cannot understand the new workflow statuses or graph invariants;
  full Windows upgrade, rollback, re-upgrade testing (including edits while
  rolled back) is a release gate. Do not infer full rollback compatibility
  from the existing tests alone.
- Local REST and stdio MCP schemas accept new fields. The hosted relay still
  uses its original command schemas; extending them is separate work.
- Local browser UI: six-lane board, task parent and prerequisite selectors,
  fractional hour fields, tags, assignee, override checkbox/prompt, progress
  labels and milestone tab. Browser interaction verification remains pending
  because the available environment lacks the Chromium binary.

Tests: npm test (including graph, progress, milestone and HTTP tests).
