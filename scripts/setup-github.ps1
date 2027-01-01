# One-time publishing setup. Run only from your Ground Zero v0.2 folder.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
function Assert-Success($Label) { if ($LASTEXITCODE -ne 0) { throw "$Label failed. See the message above." } }
if (!(Get-Command git -ErrorAction SilentlyContinue) -or !(Get-Command gh -ErrorAction SilentlyContinue)) {
    throw 'Install Git for Windows and GitHub CLI, then reopen PowerShell and run this file again.'
}
gh auth status
if ($LASTEXITCODE -ne 0) { gh auth login; Assert-Success 'GitHub sign-in' }
$owner = (gh api user --jq '.login').Trim()
Assert-Success 'GitHub account lookup'
$name = Read-Host 'Repository name (press Enter for ground-zero)'
if (!$name) { $name = 'ground-zero' }
if ($name -notmatch '^[A-Za-z0-9_.-]+$') { throw 'Invalid repository name.' }
$repo = "$owner/$name"
Write-Host "This will create PUBLIC repository $repo with application source only. Your data and signing key are excluded."
if ((Read-Host 'Type YES to continue') -ne 'YES') { Write-Host 'Cancelled.'; exit 0 }
gh repo view $repo *> $null
if ($LASTEXITCODE -eq 0) { throw 'That repository already exists. Choose a new repository name or complete the existing setup manually using README.md.' }
if (Test-Path .git) { throw 'A Git repository already exists in this folder. Follow the manual setup in README.md to avoid changing an existing repository.' }
node scripts/setup-updates.mjs $repo
Assert-Success 'Signing key setup'
gh repo create $repo --public --description 'Ground Zero local-first project workspace'
Assert-Success 'Repository creation'
Get-Content -Raw 'updates/signing-private.pem' | gh secret set GROUND_ZERO_SIGNING_KEY --repo $repo
Assert-Success 'Release signing secret setup'
git init -b main
Assert-Success 'Git initialization'
git add -- .gitignore package.json README.md 'Start Ground Zero.cmd' 'Configure GitHub Updates.cmd' server.mjs store.mjs mcp.mjs launcher.mjs updater.mjs public/index.html public/style.css public/app.js tests/store.test.mjs tests/updater.test.mjs scripts/setup-updates.mjs scripts/create-release.mjs scripts/setup-github.ps1 .github/workflows/release.yml
Assert-Success 'Source staging'
git diff --cached --stat
git commit -m 'Ground Zero v0.2.0 with signed releases'
Assert-Success 'Source commit (configure Git name/email first if requested)'
git remote add origin "https://github.com/$repo.git"
Assert-Success 'GitHub remote configuration'
gh auth setup-git
Assert-Success 'Git authentication setup'
git push -u origin main
Assert-Success 'Publishing source'
Write-Host "Setup complete. GitHub Actions will test and publish the initial signed release at https://github.com/$repo/releases."
