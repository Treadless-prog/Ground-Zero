# Ground Zero — v0.4.0

## v0.4.0 highlights
- Command Center dashboard with customizable, scoped sections.
- Areas, nested projects, collapsible navigation, drag-and-drop, pinning and breadcrumbs.
- Tasks, subtasks, cross-project dependencies, effort-based progress, milestones and visible completion controls.
- Scoped full-text keyword search across project records.
- Expanded ChatGPT relay with local approval for bulk edits, dependency overrides and project completion; AI activity auditing.
- Signed update, database backup, migration and rollback tested with an isolated release candidate.
Your local-first project workspace. This initial release is designed for one person, running on Windows first and Linux later.

## Run on Windows
1. Install Node.js 24 LTS (https://nodejs.org/).
2. Extract this ZIP into a folder you own (e.g. Documents\Ground Zero).
3. Double-click `Start Ground Zero.cmd`, or open PowerShell in the extracted folder and run `npm start`.
4. Open http://127.0.0.1:8787 in your browser. Keep the terminal open while using the application.
No npm package installation, API key, online account, or paid service is needed. The app binds to loopback only. Stop it with Ctrl+C.

## Linux
Install Node.js 24, change into the extracted directory and run `npm start`. Open the same local address.

## What works
- Create/edit/archive/restore projects; project status, color, due date, progress.
- Project task boards with drag-and-drop, priorities, due dates, completion and editing.
- Markdown document editor and basic safe preview (headings, lists, emphasis, code blocks, blockquotes).
- Timestamped project logs including decisions, issues and milestones.
- Workspace search, recent activity, JSON data export.
- Local SQLite persistence in data/workspace.sqlite; no data leaves the app by default.
- Local MCP stdio client with read/write tools through the running app’s permission-controlled bridge.

## Optional local stdio MCP connection
The MCP service is a first implementation of the stdio JSON-RPC interface. It can be tested separately with a compatible MCP client. Configure a local MCP server with command `node`, arguments containing the full path to mcp.mjs, working directory set to the Ground Zero folder. Keep Ground Zero running and enable AI access locally. The stdio client reads the pairing configuration locally and sends commands only to the loopback server, using the same approval and permission boundary as the private hosted relay. Set PORT if using a non-default port. Do not expose the database or MCP service over the internet.

## Data
A new installation starts empty intentionally. Export all data as JSON from the sidebar. The JSON export is a readable snapshot; automated re-import is not implemented. For a complete restorable backup, stop both server and MCP, then copy the entire data directory. To restore, stop both processes and replace the data directory using your backup. Data migration to Linux works with the same database file.
The activity log records operations but is not tamper-proof. This is single-user software: no login, network binding, roles, cloud sync, file attachments, budget module, rich-text editing, full Markdown spec, or multi-user conflict handling yet.

## Validation
`npm test` runs the automated test suite. Node 24's built-in SQLite may display an experimental-feature notice on some builds.

## One-time upgrade from v0.1
Close your old Ground Zero terminal and any MCP process. Copy your current Ground Zero folder to a backup location. Extract the v0.2 ZIP over your existing folder, accepting replacements of application files. The ZIP contains no data or updates directory, so it does not replace your existing SQLite database. Launch with Start Ground Zero.cmd. The old direct server command will not support restarting for updates; use the launcher.

## GitHub release channel (one-time setup)
Choose a public repository named ground-zero under your GitHub account. Only application source/release packages belong there, never your actual workspace database or private signing key. A public repository means anyone can read the source; your private data stays on your PC.

**Guided Windows setup:** install Git for Windows and GitHub CLI, then double-click Configure GitHub Updates.cmd and follow prompts. It signs into GitHub, confirms public repo creation, sets up the local signing keypair, creates the repo, stores the private signing key as an Actions secret, stages only known source files, and pushes main. If any step fails, stop and follow the manual steps rather than re-running blindly. The script will refuse to overwrite an existing repository. You can use the GitHub web UI instead.

**Manual setup:**
1. Create an empty public GitHub repository called ground-zero (or another name).
2. From the Ground Zero folder run: `npm run configure-updates -- YOUR_USERNAME/ground-zero`. This creates `updates/signing-private.pem` and the corresponding public key and pins that public key in your updater configuration.
3. In the new GitHub repository, add an Actions repository secret named `GROUND_ZERO_SIGNING_KEY` containing the contents of `updates/signing-private.pem`. Do not paste the key into a chat or commit it. Preserve a secure offline copy of both signing key files.
4. Push the application source including hidden .github/workflows/release.yml and .gitignore to the main branch. Exclude data/, updates/, and any files containing personal information. Inspect staged files before pushing.
5. When main receives a new package.json version, GitHub Actions runs the tests and signs and publishes a release asset named ground-zero-release.json. The app checks the public release URL on launch. On a failed or missing release, the local app continues working.
6. Open Settings in Ground Zero and select Check for updates. An update notification appears only for a newer, correctly signed release. Accept and restart, or decline; a declined version remains available in Settings. The previous application version can be restored through Rollback.

## Update security and recovery
- The desktop launcher controls server restart. Packages are downloaded via HTTPS and checked against your pinned Ed25519 signing key, along with file SHA-256 hashes. Do not accept packages with invalid signatures.
- Only approved application paths are eligible for auto-update; data/ and updates/ are excluded. No arbitrary scripts or commands are run by the update protocol other than starting the signed app server for a health test.
- The updater makes a consistent SQLite snapshot and backs up application files before applying a release. It tests the new server using a temporary empty database. If the update fails or a journal is found on restart, it restores the backed-up application files. It never automatically overwrites your live database. Future schema migrations must be designed to remain compatible with rollback or explicitly migrate from a database backup.
- Rollback is available after the first managed update; it switches application versions and preserves the live database. Keep backups as a precaution.
- The stable launcher/updater and publishing scripts are not updated by release packages. If those themselves must change, a manual bootstrap update may be needed. Release packages currently support stable numeric versions only and a 30 MB download limit.
- The application does not check for updates until a signed GitHub release channel is configured. No remote repository has been provisioned by this ZIP.

## ChatGPT relay
Enable AI access in Settings (read-only by default). Copy the pairing code and open the private Ground Zero Relay on the computer running the app. Paste it into the relay page and keep that tab open; browser local-network permissions may be required. Read/write mode must be enabled explicitly. Disabling access or resetting the code disconnects old sessions. The PC stays on loopback only. Never paste the pairing code in chat or share it. Commands and results travel through the private Site temporarily; avoid PHI, payment-card data and secrets. The relay does not provide deletion, archiving, shell, or generic network tools. With bridge protocol v2, areas, nested projects, milestones, scoped search, progress and advanced task fields are available. Bulk edits (1–25 operations), dependency overrides and completing projects require explicit local approval in Settings → AI approvals. The preview expires after 10 minutes, is invalidated by workspace changes, and applies atomically only if approved. The hosted relay tab may need refreshing after the release; older app versions retain routine v1 operations. Browser background throttling may interrupt the connection; keep the relay visible in a separate window if needed.
