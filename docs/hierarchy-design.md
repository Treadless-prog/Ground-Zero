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
  active immediate children. ADR-006 approved this archive behavior.
  Lists hide descendants of archived ancestors, including if the old app
  archived an ancestor while rolled back.
- Migrations are additive and idempotent; old explicit-column project writes
  still work. Old versions do not display the hierarchy. The full release
  needs migration/rollback testing with the actual installed Windows app.
- The local API, stdio MCP and development web UI expose hierarchy controls.
  Sidebar expansion and pinned projects are stored per browser in localStorage.
  Projects can move via drag and drop or the location editor; areas and projects
  support context menus, breadcrumbs and archive/restore. The hosted ChatGPT
  Relay does not yet expose area creation or hierarchy moves.
- Task enhancements, progress, milestones and scoped full-text search are
  subsequent implementation steps.

Tests: npm test; hierarchy movement, scope, data migration, simulated
old-version write, cycle prevention, navigation logic and existing update/AI/store tests.
An optional browser smoke test is available as node scripts/test-hierarchy-ui.mjs
with Playwright and a Chromium browser installed (set CHROMIUM_PATH to its
executable if needed). Browser execution remains pending; the development
environment has a Chromium wrapper but no actual browser binary.
