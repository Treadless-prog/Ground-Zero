# v0.4 — Hierarchy foundation (development)

This is an additive database/API foundation, not a release. Existing v0.3
records retain their IDs and receive nullable hierarchy fields.

- Areas are optional, and root projects may link to one area.
- Subprojects are projects with a parent ID; they inherit their root's area.
  Moving a root moves its descendants without rewriting task/document/log IDs.
- Parent chains are checked for cycles; parent/area IDs must reference active
  records. There is no app-imposed nesting depth.
- Scoped lists can use area_id or scope_project_id (including descendants);
  existing project_id remains an exact project filter for child records.
- The draft refuses archiving an area with active roots or a project with
  active immediate children. This archive UX is subject to design review.
  Lists hide descendants of archived ancestors, including if the old app
  archived an ancestor while rolled back.
- Migrations are additive and idempotent; old explicit-column project writes
  still work. Old versions do not display the hierarchy. The full release
  needs migration/rollback testing with the actual installed Windows app.
- The local API and stdio MCP expose hierarchy foundations. The web UI and
  hosted ChatGPT Relay don't yet expose area creation or hierarchy moves.
- Task enhancements, progress, milestones and scoped full-text search are
  subsequent implementation steps.

Tests: npm test; hierarchy movement, scope, data migration, simulated
old-version write, cycle prevention and existing update/AI/store tests.
