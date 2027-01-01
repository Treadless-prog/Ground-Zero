# v0.4 acceptance follow-up
Darius reported all seven Windows acceptance items passed on the first isolated candidate (automatic validation, Command Center, hierarchy navigation, drag/drop, search, dashboard customization, tasks/subtasks/milestones). User noted stuttering while scrolling a task and no obvious complete button.

Changes: labeled Complete/Reopen in lists and independent board card controls; Save & complete/Reopen in existing leaf-task editor. Parent tasks show completion controlled by subtasks rather than offering a misleading manual toggle. Preserve board horizontal scroll on same-project rerender. Fixed editor header/footer, one scrollable field pane, no backdrop blur during modal, no polling UI while modal is open. These targeted mitigations passed the owner's RC2 Windows retest: completion/reopening, smooth editor scrolling and persistent footer controls.

## Stable release acceptance — 2027-01-01

- Automated suite: 32/32 passed. Isolated signed update, database backup, upgrade, rollback, edits across both versions and re-upgrade passed. The owner also validated a read-only backup of their existing database; all original records were retained and the source remained unchanged. No private workspace data is included here.
- Windows RC1 acceptance: all seven checks passed. RC2 UI follow-up: both checks passed.
- Live hosted protocol 2: reads and scoped search, read-only write rejection, direct create/update of areas, projects, tasks, documents, milestones and logs; moving/nesting projects, cross-project dependencies and fractional effort. Invalid cycles, cross-project subtasks, blocked start without override, and an invalid transactional batch were rejected; the first edit in the invalid batch was unchanged.
- Local approvals: project completion and standalone dependency override declined; two-operation batch (approved dependency override and document rename) applied. Verified parent auto-completion, 100% progress without double-counting and ai-relay audit entries, including the dependency override.
- Known limitation: browser background throttling can interrupt the relay; a separate visible relay window can help. Approval requests expire after ten minutes.
- The system design lead explicitly authorized stable publication on 2027-01-01. This records release acceptance, not a claim that the production update has already been installed.
