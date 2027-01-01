# ADR-008 — Scoped keyword search implementation

- SQLite FTS5 indexes titles, full descriptions and Markdown bodies, task tags
  and assignees across areas, projects, tasks, documents, logs and milestones.
  No remote search provider or paid dependency. Initial indexing occurs on
  migration. Transactional SQLite triggers update the derived index on
  record insert/update/delete, including compatible old-store writes after
  code rollback. Archive and move filters use the current source records.
- Unquoted words are ANDed, with prefix matching; quoted phrases match
  consecutive whole words. Unicode word tokenization is case-insensitive
  and removes common diacritics. Punctuation separates words; this is not
  arbitrary substring search or regular expression search.
- Search terms are quoted/parameterized rather than passed as raw FTS
  operators. Limits: 240 characters, 24 words, 1–100 results per request.
  UI uses 50 and indicates when more results exist.
- Workspace, area, recursive project and uncategorized scopes are supported.
  Area and project paths are resolved against live hierarchy records.
- Title hits rank above body-only hits; FTS5 BM25 breaks ties. Optional record
  type, effective task status/record status, priority and exact tag filters.
  Archive toggle includes items archived directly or via project/area ancestry.
- Snippets and title matches are structured text segments and HTML escaped in
  the UI. Archived hits open a read-only preview. Active docs open their
  project documentation view; other active records navigate or open editors.
- Ctrl+K/Cmd+K opens search from any normal page; current project/area is the
  default scope, and the entire workspace remains selectable. An unsaved
  editor is not discarded by the shortcut. Debounced requests are cancelled
  and stale responses ignored. Keyboard navigation is supported.
- If SQLite lacks FTS5, a local scanning fallback supports the same scope,
  filters, phrase/prefix matching and highlighting. Its ranking/snippets are
  simpler and it may be slower for large databases. The index rebuilds if FTS5
  becomes available again.
- Local API and stdio MCP expose search; the hosted relay schema remains
  unchanged until its dedicated update. Browser interaction and Windows
  deployment/release tests are still pending.

Tests: npm test, covering FTS5 and forced fallback, initial indexing, ranking,
phrase/prefix, scope, filters, archive/move/restore, HTTP, escaping, and
fallback reindex. Additional actual v0.3 store write during rollback smoke
tested against the v0.4 search index.
