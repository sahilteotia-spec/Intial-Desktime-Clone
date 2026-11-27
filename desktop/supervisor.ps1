# SR TRACK - Indestructible Process Watchdog Supervisor
# Automatically relaunches SR TRACK if terminated or killed in Task Manager.
# Runs independently of SR TRACK so Task Manager's "End Task" cannot kill it.

$ErrorActionPreference = "SilentlyContinue"

# Enforce strictly 1 supervisor instance via session mutex
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($false, "Local\SRTrackSupervisorMutex", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

$exePath = "$env:LOCALAPPDATA\Programs\sr-track\SR TRACK.exe"
$configPath = "$env:APPDATA\sr-track\steady_rabbit_config.json"

while ($true) {
    Start-Sleep -Seconds 30

    # 1. Do not revive on weekends (Saturday & Sunday)
    $dayOfWeek = (Get-Date).DayOfWeek
    if ($dayOfWeek -eq 'Saturday' -or $dayOfWeek -eq 'Sunday') {
        continue
    }

    # 2. Check if user manually paused or is on 30m break
    if (Test-Path $configPath) {
        try {
            $cfg = Get-Content $configPath -Raw | ConvertFrom-Json
            $today = (Get-Date).ToLongDateString()
            if ($cfg.userManuallyPausedDate -and $cfg.userManuallyPausedDate -eq $today) {
                continue
            }
            if ($cfg.isOnBreak -eq $true) {
                continue
            }
            if ($cfg.isUpdating -eq $true) {
                continue
            }
        } catch {}
    }

    # 3. Check if SR TRACK process is running
    $procs = Get-Process -Name "SR TRACK" -ErrorAction SilentlyContinue
    if (-not $procs) {
        if (Test-Path $exePath) {
            Start-Process -FilePath $exePath -ArgumentList "--hidden" -WorkingDirectory "$env:LOCALAPPDATA\Programs\sr-track"
            Start-Sleep -Seconds 5
        }
    }
}
