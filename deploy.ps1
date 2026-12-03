param(
    [string]$Message = "chore: update Ragic"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Error "Git is not installed or not on PATH. Install Git for Windows first."
    exit 1
}

$changes = git status --porcelain
if ($LASTEXITCODE -ne 0) {
    throw "git status failed. Make sure this folder is a git repository."
}

if ($changes) {
    git add -A
    if ($LASTEXITCODE -ne 0) { throw "git add failed." }

    $stamp = Get-Date -Format "yyyy-MM-dd HH:mm"
    git commit -m "$Message ($stamp)"
    if ($LASTEXITCODE -ne 0) { throw "git commit failed." }
} else {
    Write-Host "No local changes. Checking for commits to push..."
}

git push -u origin main
if ($LASTEXITCODE -ne 0) { throw "git push failed." }

Write-Host "Done. GitHub Actions will deploy the site to the server."
