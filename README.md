# School App

School management system with a React/Vite frontend and Node/Express/MongoDB backend.

## Platform-wide MongoDB backups

The in-app **Backup & Restore** feature is tenant-scoped. Super Admins must separately
back up the complete MongoDB database using MongoDB Database Tools. Keep backup
archives outside the repository and restrict access to the backup location.

Set `MONGO_URI` and `BACKUP_ROOT` in the operator's secure environment; do not put
database credentials in scripts or commit them. In PowerShell:

```powershell
if (-not $env:MONGO_URI -or -not $env:BACKUP_ROOT) {
  throw "Set MONGO_URI and BACKUP_ROOT in the secure environment first."
}
New-Item -ItemType Directory -Force -Path $env:BACKUP_ROOT | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$archive = Join-Path $env:BACKUP_ROOT "school-app-$stamp.archive.gz"
mongodump --uri="$env:MONGO_URI" --archive="$archive" --gzip
if ($LASTEXITCODE -ne 0) { throw "mongodump failed." }
```

For a full restore, schedule maintenance, verify the destination URI and archive,
and take a fresh backup first. `--drop` replaces matching collections in the
target database:

```powershell
mongorestore --uri="$env:MONGO_URI" --archive="$archive" --gzip --drop
if ($LASTEXITCODE -ne 0) { throw "mongorestore failed." }
```

Use the tenant-level restore workflow for one organization; do not use a
platform-wide restore command to repair a single school's data.
