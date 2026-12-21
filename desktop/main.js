const { app, BrowserWindow, ipcMain, Tray, Menu, desktopCapturer, powerMonitor, systemPreferences, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execSync, execFile, execFileSync } = require('child_process');

// Disable hardware acceleration to eliminate black screen bugs and GPU driver RAM bloat
app.disableHardwareAcceleration();

// Low-memory & smooth multitasking flags for background desktop tracking
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=64 --lite-mode');
app.commandLine.appendSwitch('disable-site-isolation-trials');
if (process.platform === 'linux') {
  // Prevent Ubuntu 24.04+ unprivileged user namespace AppImage sandbox crashes and Mesa/Zink EGL aborts
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
}

// Set App User Model ID so Windows Notification Center displays native toasts properly
if (process.platform === 'win32') {
  app.setAppUserModelId('electron.app.SR TRACK');
}

// Enforce single instance - strictly prevent duplicate app processes and multiple tray icons
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.log('⚠️ [Steady Rabbit] Another instance is already running. Exiting duplicate...');
  app.quit();
  process.exit(0);
} else {
  app.on('second-instance', (event, commandLine) => {
    // Only show window if user explicitly launched the app (NOT background supervisor)
    if (commandLine && commandLine.some(arg => arg.includes('--hidden') || arg.includes('--background'))) {
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

const PUBLIC_SERVER_URL = 'https://steadyrabbit.duckdns.org';
const API_BASE = process.env.API_BASE || PUBLIC_SERVER_URL;
const WEB_URL = process.env.WEB_URL || PUBLIC_SERVER_URL;

let mainWindow = null;
let tray = null;
let token = null;
let refreshToken = null;
let userRole = 'EMPLOYEE';
let savedUser = null;
let isClockedIn = false;
let userManuallyPaused = false;
let isOnBreak = false;
let breakDurationMinutes = 30;
let trackingInterval = null;
let selfHealingInterval = null;
let settingsRefreshInterval = null;
let loggedOutReminderInterval = null;
let autoUpdateInterval = null;
let offlineLogQueue = [];

// Persistent local config path for session token and auto-login
const configPath = path.join(app.getPath('userData'), 'steady_rabbit_config.json');
const debugLogFile = path.join(app.getPath('userData'), 'debug.log');

// Seamless test build session inheritance: copy saved login from installed app if empty
try {
  if (!fs.existsSync(configPath)) {
    const installedConfig = path.join(app.getPath('appData'), 'sr-track', 'steady_rabbit_config.json');
    if (fs.existsSync(installedConfig)) {
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      fs.copyFileSync(installedConfig, configPath);
    }
  }
} catch (e) {}

const origLog = console.log;
const origInfo = console.info;
const origWarn = console.warn;
const origError = console.error;
function appendLog(level, ...args) {
  try {
    const msg = `[${new Date().toISOString()}] [${level}] ${args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ')}\n`;
    fs.appendFileSync(debugLogFile, msg, 'utf8');
  } catch (e) {}
}
console.log = (...args) => { appendLog('INFO', ...args); origLog(...args); };
console.info = (...args) => { appendLog('INFO', ...args); origInfo(...args); };
console.warn = (...args) => { appendLog('WARN', ...args); origWarn(...args); };
console.error = (...args) => { appendLog('ERROR', ...args); origError(...args); };

// Desktop Native Notification Utility
function showDesktopNotification(title, body) {
  try {
    const { Notification } = require('electron');
    if (Notification.isSupported()) {
      const notif = new Notification({
        title: title || 'SR TRACK',
        body: body || '',
        icon: path.join(__dirname, 'assets', 'icon.png'),
        silent: false,
      });
      notif.on('click', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      });
      notif.show();
      console.log(`🔔 [Notification] Dispatched: "${title}" - "${body}"`);
    } else {
      console.warn('⚠️ [Notification] Electron Notification is not supported on this OS');
    }
  } catch (e) {
    console.warn('Failed to display native notification:', e.message);
  }
}

// PERMANENT SILENT AUTO-UPDATER (NEVER REMOVE OR DISABLE)
// Ensures every employee automatically stays on the latest build silently in background without interrupting work.
let autoUpdater = null;
let isUpdating = false;
let installHandoffInProgress = false;
let forceInstallInProgress = false;
let downloadedUpdateReady = false;
let downloadedUpdateFilePath = null;
let downloadedUpdateVersion = null;
let lastUpdateDownloadedAt = 0;
let updateInstallPendingFocusRelease = false;
let shouldStartSilentFromUpdate = false;

function persistUpdateFlags(isUpdatingFlag, silentRelaunchFlag) {
  try {
    let existing = {};
    if (fs.existsSync(configPath)) {
      existing = JSON.parse(fs.readFileSync(configPath, 'utf8')) || {};
    }
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        ...existing,
        isUpdating: isUpdatingFlag,
        silentRelaunch: silentRelaunchFlag,
      }),
      'utf8'
    );
  } catch (err) {
    console.warn('Failed to persist update flags:', err.message);
  }
}

function forceFastAppShutdownForUpdate() {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.destroy();
    }
  } catch (e) {}
  try {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  } catch (e) {}
  // Guarantee Electron exits cleanly so the detached updater can swap binaries
  setTimeout(() => {
    try {
      app.exit(0);
    } catch (e) {}
  }, 400);
}

function prepareForInstallerHandoff(windowIsActivelyFocused) {
  isUpdating = true;
  app.isQuitting = true;
  // Keep relaunch silent in system tray if user wasn't actively interacting with SR TRACK window
  persistUpdateFlags(true, !windowIsActivelyFocused);

  if (selfHealingInterval) { clearInterval(selfHealingInterval); selfHealingInterval = null; }
  if (settingsRefreshInterval) { clearInterval(settingsRefreshInterval); settingsRefreshInterval = null; }
  if (loggedOutReminderInterval) { clearInterval(loggedOutReminderInterval); loggedOutReminderInterval = null; }
  if (autoUpdateInterval) { clearInterval(autoUpdateInterval); autoUpdateInterval = null; }

  // Ensure the AppData watchdog is running outside Programs\sr-track without blocking on PowerShell
  startWatchdogProcess(false);

  stopWindowWatcherProcess();
  stopTrackingLoop();
}

function resolvePendingWindowsInstallerPath() {
  if (downloadedUpdateFilePath && fs.existsSync(downloadedUpdateFilePath)) {
    return downloadedUpdateFilePath;
  }
  const pendingDir = path.join(process.env.LOCALAPPDATA || '', 'sr-track-updater', 'pending');
  const updateInfoFile = path.join(pendingDir, 'update-info.json');
  try {
    if (fs.existsSync(updateInfoFile)) {
      const info = JSON.parse(fs.readFileSync(updateInfoFile, 'utf8'));
      if (info?.fileName) {
        const candidate = path.join(pendingDir, path.basename(info.fileName));
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  } catch (e) {}
  const defaultExe = path.join(pendingDir, 'SR-TRACK-Setup.exe');
  return fs.existsSync(defaultExe) ? defaultExe : null;
}

async function waitForInstallerReady(installerPath, minCooldownMs = 2500, timeoutMs = 15000) {
  const sinceDownload = Date.now() - lastUpdateDownloadedAt;
  if (lastUpdateDownloadedAt > 0 && sinceDownload < minCooldownMs) {
    await new Promise((r) => setTimeout(r, minCooldownMs - sinceDownload));
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const fd = fs.openSync(installerPath, 'r');
      fs.closeSync(fd);
      return true;
    } catch (err) {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return false;
}

async function runDetachedWindowsInstallerScript(installerPath, windowIsActivelyFocused) {
  const watchdogDir = app.getPath('userData');
  fs.mkdirSync(watchdogDir, { recursive: true });
  const scriptPath = path.join(watchdogDir, 'apply_update.ps1');
  const flagPath = path.join(watchdogDir, 'updater_started.flag');
  const logPath = path.join(watchdogDir, 'updater.log');
  const spawnLogPath = path.join(watchdogDir, 'updater_spawn.log');
  const localAppDir = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'sr-track');
  const exePath = path.join(localAppDir, 'SR TRACK.exe');

  try { if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath); } catch (e) {}
  try { if (fs.existsSync(spawnLogPath)) fs.unlinkSync(spawnLogPath); } catch (e) {}

  const psEscape = (str) => String(str).replace(/'/g, "''");
  const psScript = `$ErrorActionPreference = 'SilentlyContinue'
$installerPath = '${psEscape(installerPath)}'
$flagFile = '${psEscape(flagPath)}'
$logFile = '${psEscape(logPath)}'
$configPath = '${psEscape(configPath)}'
$localDir = '${psEscape(localAppDir)}'
$exePath = '${psEscape(exePath)}'
$silentRelaunch = ${!windowIsActivelyFocused ? '$true' : '$false'}

function Write-UpdateLog($msg) {
  try {
    if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 204800)) {
      Move-Item $logFile ($logFile + '.bak') -Force
    }
    Add-Content -Path $logFile -Value ("[" + (Get-Date).ToString("o") + "] " + $msg)
  } catch {}
}

[System.IO.File]::WriteAllText($flagFile, [DateTime]::UtcNow.ToString("o"), [System.Text.UTF8Encoding]::new($false))
Write-UpdateLog "Detached updater started for $installerPath (silentRelaunch=$silentRelaunch)"

for ($w = 0; $w -lt 16; $w++) {
  $procs = Get-Process -Name 'SR TRACK' -ErrorAction SilentlyContinue
  if (-not $procs) { break }
  if ($w -ge 6) {
    foreach ($p in $procs) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  }
  Start-Sleep -Milliseconds 500
}

$installedOk = $false
if (Test-Path $installerPath) {
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    Write-UpdateLog "Launching installer attempt $attempt..."
    try {
      $proc = Start-Process -FilePath $installerPath -ArgumentList '--updated','/S','--force-run' -WorkingDirectory '${psEscape(watchdogDir)}' -PassThru -Wait
      $code = if ($proc) { $proc.ExitCode } else { -1 }
      Write-UpdateLog "Installer attempt $attempt exited with code $code"
      if ($code -eq 0) {
        $installedOk = $true
        break
      }
    } catch {
      Write-UpdateLog "Installer attempt $attempt threw: $($_.Exception.Message)"
    }
    Start-Sleep -Seconds 3
  }
} else {
  Write-UpdateLog "Installer missing at $installerPath"
}

Start-Sleep -Seconds 3
$runningMain = Get-CimInstance Win32_Process -Filter "Name='SR TRACK.exe'" | Where-Object { $_.CommandLine -notlike '*--type=*' }
if (-not $runningMain -and (Test-Path $exePath)) {
  Write-UpdateLog "Main process not running after installer (installedOk=$installedOk). Recovering SR TRACK..."
  try {
    if (Test-Path $configPath) {
      $cfg = Get-Content $configPath -Raw | ConvertFrom-Json
      $cfg | Add-Member -NotePropertyName isUpdating -NotePropertyValue $false -Force
      $cfg | Add-Member -NotePropertyName silentRelaunch -NotePropertyValue $false -Force
      [System.IO.File]::WriteAllText($configPath, ($cfg | ConvertTo-Json -Depth 6), [System.Text.UTF8Encoding]::new($false))
    }
  } catch {}
  $launchArg = if ($silentRelaunch) { '--hidden' } else { '--updated' }
  Start-Process -FilePath $exePath -ArgumentList $launchArg -WorkingDirectory $localDir
  Write-UpdateLog "Recovered SR TRACK with arg: $launchArg"
} else {
  Write-UpdateLog "SR TRACK confirmed running cleanly after update."
}
`;

  fs.writeFileSync(scriptPath, psScript, 'utf8');

  const { spawn } = require('child_process');
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const cmdExe = process.env.ComSpec || path.join(systemRoot, 'System32', 'cmd.exe');
  const psExe = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

  const waitForUpdaterFlag = async (timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (fs.existsSync(flagPath)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };

  const launchViaCmdStart = () => {
    let outFd = null;
    try {
      outFd = fs.openSync(spawnLogPath, 'a');
      // Spawn cmd.exe detached to launch PowerShell via `start /B` (CREATE_NO_WINDOW).
      // Spawning powershell.exe directly with detached:true (DETACHED_PROCESS) causes it to exit 0 immediately without running -File.
      const child = spawn(
        cmdExe,
        [
          '/d',
          '/c',
          'start',
          '""',
          '/B',
          psExe,
          '-NoProfile',
          '-NonInteractive',
          '-WindowStyle',
          'Hidden',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
        ],
        {
          detached: true,
          stdio: ['ignore', outFd, outFd],
          windowsHide: true,
          cwd: watchdogDir,
        }
      );
      child.on('error', (err) => {
        console.warn('⚠️ [Auto-Updater] cmd.exe spawn error:', err.message);
      });
      child.on('exit', (code, signal) => {
        if (code !== 0 && code !== null) {
          console.warn(`⚠️ [Auto-Updater] cmd.exe launcher exited with code ${code} (signal: ${signal})`);
        }
      });
      child.unref();
    } finally {
      if (outFd !== null) {
        try { fs.closeSync(outFd); } catch (e) {}
      }
    }
  };

  const launchViaPowerShellStartProcess = () => {
    let outFd = null;
    try {
      outFd = fs.openSync(spawnLogPath, 'a');
      const psCmd = `Start-Process -FilePath '${psEscape(psExe)}' -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File','${psEscape(scriptPath)}' -WorkingDirectory '${psEscape(watchdogDir)}' -WindowStyle Hidden`;
      const child = spawn(
        psExe,
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psCmd],
        {
          detached: false,
          stdio: ['ignore', outFd, outFd],
          windowsHide: true,
          cwd: watchdogDir,
        }
      );
      child.on('error', (err) => {
        console.warn('⚠️ [Auto-Updater] fallback powershell spawn error:', err.message);
      });
      child.on('exit', (code, signal) => {
        if (code !== 0 && code !== null) {
          console.warn(`⚠️ [Auto-Updater] fallback powershell launcher exited with code ${code} (signal: ${signal})`);
        }
      });
      child.unref();
    } finally {
      if (outFd !== null) {
        try { fs.closeSync(outFd); } catch (e) {}
      }
    }
  };

  launchViaCmdStart();
  let started = await waitForUpdaterFlag(6000);

  if (!started) {
    console.warn('⚠️ [Auto-Updater] Primary cmd/start detached launcher did not create flag within 6s; trying Start-Process fallback...');
    launchViaPowerShellStartProcess();
    started = await waitForUpdaterFlag(6000);
  }

  if (started) {
    console.log('🚀 [Auto-Updater] Detached updater confirmed active; exiting app for silent update...');
    prepareForInstallerHandoff(windowIsActivelyFocused);
    forceFastAppShutdownForUpdate();
    return true;
  }

  try {
    if (fs.existsSync(spawnLogPath)) {
      const spawnOutput = fs.readFileSync(spawnLogPath, 'utf8').trim();
      if (spawnOutput) {
        console.warn('⚠️ [Auto-Updater] Spawn diagnostic output:', spawnOutput);
      }
    }
  } catch (e) {}

  throw new Error('Detached updater did not start within 12 seconds');
}

async function executeSilentInstallNow() {
  if (!autoUpdater || !downloadedUpdateReady || installHandoffInProgress || isUpdating) return;
  installHandoffInProgress = true;
  try {
    const windowIsActivelyFocused = Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()
    );

    if (process.platform === 'win32') {
      const installerPath = resolvePendingWindowsInstallerPath();
      if (!installerPath) {
        throw new Error('Downloaded Windows installer path not found');
      }
      console.log('⏳ [Auto-Updater] Waiting for AV scan lock release on:', installerPath);
      const unlocked = await waitForInstallerReady(installerPath);
      if (!unlocked) {
        throw new Error('Installer remained locked by OS/AV scan after 15s');
      }
      await runDetachedWindowsInstallerScript(installerPath, windowIsActivelyFocused);
      return;
    }

    if (
      process.platform === 'linux' &&
      downloadedUpdateFilePath &&
      fs.existsSync(path.join(process.resourcesPath, 'package-type')) &&
      fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8').trim() === 'deb' &&
      fs.existsSync('/usr/lib/sr-track/apply-update') &&
      fs.existsSync('/usr/share/polkit-1/actions/com.steadyrabbit.srtrack.policy')
    ) {
      const targetVerLabel = downloadedUpdateVersion ? `v${downloadedUpdateVersion}` : 'new update';
      showDesktopNotification(
        `SR TRACK ${targetVerLabel} Update Ready`,
        `Enter your Ubuntu password in the prompt to update SR TRACK (v${app.getVersion()} → ${targetVerLabel}).`
      );
      prepareForInstallerHandoff(windowIsActivelyFocused);
      console.log(`🚀 [Auto-Updater] Launching branded Polkit .deb updater for ${targetVerLabel}...`);
      const { execFile } = require('child_process');
      execFile('pkexec', ['/usr/lib/sr-track/apply-update', downloadedUpdateFilePath], (err) => {
        if (err) {
          console.warn('⚠️ [Auto-Updater] .deb Polkit update cancelled or failed:', err.message);
          installHandoffInProgress = false;
          forceInstallInProgress = false;
          isUpdating = false;
          app.isQuitting = false;
          persistUpdateFlags(false, false);
          return;
        }
        console.log(`✅ [Auto-Updater] SR TRACK updated to ${targetVerLabel}; relaunching...`);
        try {
          app.releaseSingleInstanceLock();
        } catch (e) {}
        app.relaunch();
        forceFastAppShutdownForUpdate();
      });
      return;
    }

    let updateHandedOff = false;
    const { autoUpdater: electronCoreAutoUpdater } = require('electron');
    const markHandedOff = () => {
      updateHandedOff = true;
    };
    electronCoreAutoUpdater.once('before-quit-for-update', markHandedOff);
    prepareForInstallerHandoff(windowIsActivelyFocused);
    console.log('🚀 [Auto-Updater] Applying silent background update and relaunching...');
    setTimeout(() => {
      try {
        app.releaseSingleInstanceLock();
      } catch (e) {}
      autoUpdater.quitAndInstall(true, true);
      setTimeout(() => {
        try {
          electronCoreAutoUpdater.removeListener('before-quit-for-update', markHandedOff);
        } catch (e) {}
        if (!updateHandedOff) {
          console.warn('⚠️ [Auto-Updater] Installer did not complete or was cancelled; keeping app running.');
          installHandoffInProgress = false;
          forceInstallInProgress = false;
          isUpdating = false;
          app.isQuitting = false;
          persistUpdateFlags(false, false);
          return;
        }
        forceFastAppShutdownForUpdate();
      }, 250);
    }, 150);
  } catch (err) {
    installHandoffInProgress = false;
    forceInstallInProgress = false;
    isUpdating = false;
    app.isQuitting = false;
    persistUpdateFlags(false, false);
    console.warn('⚠️ [Auto-Updater] Silent install handoff failed, keeping app running:', err.message);
  }
}

function applyDownloadedUpdateSilently(forceImmediate = false) {
  if (!downloadedUpdateReady || isUpdating || installHandoffInProgress) return;
  const windowIsActivelyFocused = Boolean(
    mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()
  );

  // If user is actively looking/clicking inside SR TRACK window (unless forced), wait until they blur/hide it
  if (!forceImmediate && windowIsActivelyFocused) {
    if (!updateInstallPendingFocusRelease) {
      updateInstallPendingFocusRelease = true;
      console.log('⏳ [Auto-Updater] Update ready — waiting for window blur/hide so active work is not interrupted...');
      const triggerOnce = () => {
        if (updateInstallPendingFocusRelease) {
          updateInstallPendingFocusRelease = false;
          setTimeout(() => executeSilentInstallNow(), 800);
        }
      };
      mainWindow.once('blur', triggerOnce);
      mainWindow.once('hide', triggerOnce);
      // Safety cap: apply in background after 2 minutes max if window stays open
      setTimeout(triggerOnce, 120000);
    }
    return;
  }

  executeSilentInstallNow();
}

try {
  const updaterModule = require('electron-updater');
  autoUpdater = updaterModule.autoUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = console;

  autoUpdater.on('checking-for-update', () => {
    console.log('🔍 [Auto-Updater] Checking for updates on server...');
  });

  autoUpdater.on('update-available', (info) => {
    console.log(`🚀 [Auto-Updater] New version v${info.version} found! Downloading silently in background...`);
  });

  autoUpdater.on('update-not-available', (info) => {
    console.log(`✅ [Auto-Updater] App is up to date (v${app.getVersion()}).`);
  });

  autoUpdater.on('error', (err) => {
    console.warn('⚠️ [Auto-Updater] Update check error:', err.message);
  });

  autoUpdater.on('download-progress', (progressObj) => {
    console.log(`📥 [Auto-Updater] Downloading update: ${Math.round(progressObj.percent)}%`);
  });

  autoUpdater.on('update-downloaded', (info) => {
    downloadedUpdateReady = true;
    downloadedUpdateFilePath = info?.downloadedFile || downloadedUpdateFilePath;
    downloadedUpdateVersion = info?.version || downloadedUpdateVersion;
    lastUpdateDownloadedAt = Date.now();
    console.log(`🎉 [Auto-Updater] Version v${info.version} downloaded silently. Applying update cleanly in background...`);
    applyDownloadedUpdateSilently(false);
  });
} catch (e) {
  console.warn('⚠️ [Auto-Updater] electron-updater module initialization failed:', e.message);
}

function checkForAppUpdates(forceImmediateOnReady = false) {
  if (!app.isPackaged || !autoUpdater || isUpdating || installHandoffInProgress) return;
  if (downloadedUpdateReady) {
    applyDownloadedUpdateSilently(forceImmediateOnReady);
    return;
  }
  try {
    console.log('🔍 [Auto-Updater] Triggering background update check...');
    autoUpdater.checkForUpdates().catch((err) => {
      console.warn('⚠️ [Auto-Updater] Check failed:', err.message);
    });
  } catch (err) {
    console.warn('⚠️ [Auto-Updater] Update check error:', err.message);
  }
}

let lastCrashReportTimestamp = 0;

// Global Crash Reporting to Backend
async function reportCrashToServer(error, type = 'uncaughtException') {
  try {
    const now = Date.now();
    // Throttle client crash reports to at most 1 every 10 minutes
    if (now - lastCrashReportTimestamp < 10 * 60 * 1000) {
      console.warn('Crash report throttled locally (reported within last 10m).');
      return;
    }
    lastCrashReportTimestamp = now;

    const errorDetails = {
      reason: `${type}: ${error?.message || error}`,
      stack: error?.stack || String(error),
      timestamp: new Date().toISOString(),
    };
    console.error(`💥 [Steady Rabbit] Crash detected:`, errorDetails);

    if (token) {
      await fetch(`${API_BASE}/api/time/report-crash`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(errorDetails),
      });
    }
  } catch (err) {
    console.error('Failed to dispatch crash report to server:', err.message);
  }
}

process.on('uncaughtException', async (error) => {
  showDesktopNotification(
    '⚠️ Steady Rabbit Alert',
    'The tracking app encountered an unexpected issue and is recovering...'
  );
  await reportCrashToServer(error, 'uncaughtException');
  process.exit(1);
});

process.on('unhandledRejection', async (reason) => {
  await reportCrashToServer(reason, 'unhandledRejection');
});

function loadStoredSession() {
  try {
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      shouldStartSilentFromUpdate = !!data?.silentRelaunch;
      // Always clear update flags on launch so supervisor.vbs stays active
      if (data?.isUpdating || data?.silentRelaunch) {
        persistUpdateFlags(false, false);
      }
      if (data && data.token) {
        token = data.token;
        refreshToken = data.refreshToken || null;
        userRole = data.role || 'EMPLOYEE';
        savedUser = data.user || null;
        const todayDate = new Date().toDateString();
        userManuallyPaused = data.userManuallyPausedDate === todayDate;
        isOnBreak = !!data.isOnBreak;
        console.log(`🔑 [Steady Rabbit] Stored authentication session restored (Role: ${userRole}, userManuallyPaused: ${userManuallyPaused}, isOnBreak: ${isOnBreak}).`);
        // Proactively refresh token if refresh token is present
        if (refreshToken) {
          refreshAuthToken().then(() => syncServerTimeStats()).catch(() => {});
        } else {
          syncServerTimeStats().catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn('Failed to read stored session config:', err.message);
  }
}

function saveStoredSession(newToken, newRole = 'EMPLOYEE', newRefreshToken = null, newUser = null, isUpdatingStatus = isUpdating) {
  try {
    const todayDate = new Date().toDateString();
    if (newRefreshToken) refreshToken = newRefreshToken;
    if (newUser) savedUser = newUser;
    let existing = {};
    if (fs.existsSync(configPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(configPath, 'utf8')) || {};
      } catch (e) {}
    }
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        ...existing,
        token: newToken,
        refreshToken: refreshToken,
        role: newRole,
        user: savedUser,
        userManuallyPausedDate: userManuallyPaused ? todayDate : null,
        isOnBreak,
        isUpdating: Boolean(isUpdating || isUpdatingStatus),
        savedAt: new Date().toISOString(),
      }),
      'utf8'
    );
  } catch (err) {
    console.warn('Failed to save session config:', err.message);
  }
}

let isRefreshing = false;
async function refreshAuthToken() {
  if (!refreshToken || isRefreshing) return token;
  isRefreshing = true;
  try {
    console.log('🔄 [Steady Rabbit] Refreshing access token via API...');
    const res = await fetch(`${API_BASE}/api/auth/refresh-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.accessToken) {
        token = data.accessToken;
        if (data.refreshToken) {
          refreshToken = data.refreshToken;
        }
        saveStoredSession(token, userRole, refreshToken);
        console.log('✅ [Steady Rabbit] Access token refreshed successfully.');
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('session:token-refreshed', { token, refreshToken });
        }
        return token;
      }
    } else {
      console.warn('⚠️ [Steady Rabbit] Token refresh returned status:', res.status);
    }
  } catch (e) {
    console.warn('Failed to refresh token:', e.message);
  } finally {
    isRefreshing = false;
  }
  return token;
}

// Proactive refresh every 10 minutes so tokens never expire
setInterval(refreshAuthToken, 10 * 60 * 1000);

async function fetchWithAuth(url, options = {}) {
  let headers = { ...(options.headers || {}) };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  let res = await fetch(url, { ...options, headers });
  if (res.status === 401 && refreshToken) {
    console.log('⚠️ [Steady Rabbit] 401 encountered. Attempting automatic token refresh...');
    const newToken = await refreshAuthToken();
    if (newToken) {
      headers['Authorization'] = `Bearer ${newToken}`;
      res = await fetch(url, { ...options, headers });
    }
  }
  return res;
}

function setUserManuallyPaused(paused) {
  userManuallyPaused = paused;
  if (token) {
    saveStoredSession(token, userRole, refreshToken);
  }
}

function clearStoredSession() {
  try {
    if (fs.existsSync(configPath)) {
      fs.unlinkSync(configPath);
    }
  } catch (err) {}
}

// Windows Native Background Window Watcher (0.00% CPU, Windows-signed PowerShell engine)
let windowWatcherProcess = null;

function getWindowWatcherScriptPath() {
  if (!app.isPackaged) {
    return path.join(__dirname, 'bin', 'window_watcher.ps1');
  }
  const unpackedPath = path.join(process.resourcesPath, 'app.asar.unpacked', 'bin', 'window_watcher.ps1');
  if (fs.existsSync(unpackedPath)) return unpackedPath;
  const directPath = path.join(path.dirname(app.getPath('exe')), 'resources', 'bin', 'window_watcher.ps1');
  if (fs.existsSync(directPath)) return directPath;
  return path.join(__dirname, 'bin', 'window_watcher.ps1');
}

function startWindowWatcherProcess() {
  if (process.platform !== 'win32') return;
  if (windowWatcherProcess && !windowWatcherProcess.killed) return;

  const scriptPath = getWindowWatcherScriptPath();
  if (!fs.existsSync(scriptPath)) {
    console.warn('⚠️ [WindowWatcher] Script not found at', scriptPath, '- using fallback.');
    return;
  }

  try {
    const { spawn } = require('child_process');
    // Launch persistent PowerShell engine (signed by Microsoft - zero Defender/SmartAppControl warnings)
    windowWatcherProcess = spawn('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-File', scriptPath,
    ], {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      detached: false,
    });

    let buffer = '';
    windowWatcherProcess.stdout.on('data', (data) => {
      buffer += data.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
          cachedWindowTitle = trimmed;
          lastWindowTitleFetch = Date.now();
        }
      }
    });

    windowWatcherProcess.on('exit', (code) => {
      windowWatcherProcess = null;
      if (!app.isQuitting) {
        setTimeout(startWindowWatcherProcess, 10000);
      }
    });

    console.log('⚡ [WindowWatcher] Native PowerShell helper running (0.00% CPU mode, Windows-signed).');
  } catch (err) {
    console.warn('Failed to start native WindowWatcher:', err.message);
  }
}

function stopWindowWatcherProcess() {
  if (windowWatcherProcess) {
    const watcherPid = windowWatcherProcess.pid;
    try {
      windowWatcherProcess.kill();
    } catch (e) {}
    if (process.platform === 'win32' && watcherPid) {
      try {
        execSync(`taskkill /f /t /pid ${watcherPid}`, { stdio: 'ignore', timeout: 2000 });
      } catch (e) {}
    }
    windowWatcherProcess = null;
  }
}

// Active window tracking script path (Windows fallback)
function getActiveWindowPs1Path() {
  try {
    const userData = app.getPath('userData');
    return path.join(userData, 'active_window.ps1');
  } catch (e) {
    return path.join(os.tmpdir(), 'sr_active_window.ps1');
  }
}

function ensureActiveWindowScript() {
  if (process.platform !== 'win32') return;
  const scriptPath = getActiveWindowPs1Path();
  try {
    const psScript = `
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win32Active {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
}
'@ -ErrorAction SilentlyContinue

$hwnd = [Win32Active]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) {
    [Console]::Out.Write("")
    exit
}

$sb = New-Object System.Text.StringBuilder 512
[Win32Active]::GetWindowText($hwnd, $sb, 512) | Out-Null
$title = $sb.ToString().Trim()

$procId = [uint32]0
[Win32Active]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
$procName = ""
if ($procId -gt 0) {
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($proc) {
        $procName = $proc.ProcessName
    }
}

if ($title -and $procName) {
    [Console]::Out.Write("$title - $procName")
} elseif ($title) {
    [Console]::Out.Write($title)
} elseif ($procName) {
    [Console]::Out.Write($procName)
} else {
    [Console]::Out.Write("")
}
`;
    fs.writeFileSync(scriptPath, psScript.trim(), 'utf8');
  } catch (err) {
    console.warn('Failed to write active window script:', err.message);
  }
  return scriptPath;
}

// Cross-Platform Active Window Title Extractor (Windows, macOS & Linux X11)
let cachedWindowTitle = '';
let lastWindowTitleFetch = 0;

function isLinuxWaylandSession() {
  return process.platform === 'linux' && Boolean(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland');
}

function getLinuxActiveWindowTitle() {
  const isWayland = isLinuxWaylandSession();

  // Check native Wayland compositors first when running under Wayland
  if (isWayland) {
    if (process.env.HYPRLAND_INSTANCE_SIGNATURE) {
      try {
        const out = execSync('hyprctl activewindow -j', { encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] });
        const win = JSON.parse(out);
        if (win && (win.title || win.class)) {
          const title = String(win.title || '').trim();
          const cls = String(win.class || '').trim();
          return title && cls && !title.toLowerCase().includes(cls.toLowerCase()) ? `${title} - ${cls}` : (title || cls);
        }
      } catch (e) {}
    }

    if (process.env.SWAYSOCK) {
      try {
        const out = execSync('swaymsg -t get_tree', { encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] });
        const stack = [JSON.parse(out)];
        while (stack.length > 0) {
          const node = stack.pop();
          if (node?.focused && (node.name || node.app_id)) {
            const title = String(node.name || '').trim();
            const appId = String(node.app_id || '').trim();
            return title && appId && !title.toLowerCase().includes(appId.toLowerCase()) ? `${title} - ${appId}` : (title || appId);
          }
          if (Array.isArray(node?.nodes)) stack.push(...node.nodes);
          if (Array.isArray(node?.floating_nodes)) stack.push(...node.floating_nodes);
        }
      } catch (e) {}
    }
  }

  // Try xdotool first, then fall back to xprop (works on X11 desktops and XWayland apps)
  let xTitle = '';
  try {
    const winId = execSync('xdotool getactivewindow', { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (winId) {
      const winName = execSync(`xdotool getwindowname ${winId}`, { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      let winClass = '';
      try {
        winClass = execSync(`xdotool getwindowclassname ${winId}`, { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      } catch (e) {}
      if (winName && winClass && !winName.toLowerCase().includes(winClass.toLowerCase())) {
        xTitle = `${winName} - ${winClass}`;
      } else {
        xTitle = winName || winClass || '';
      }
    }
  } catch (e) {}

  if (!xTitle) {
    try {
      const rootOut = execSync('xprop -root _NET_ACTIVE_WINDOW', { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] });
      const idMatch = rootOut.match(/0x[0-9a-fA-F]+/);
      if (idMatch && idMatch[0] !== '0x0') {
        const winId = idMatch[0];
        const propsOut = execSync(`xprop -id ${winId} _NET_WM_NAME WM_NAME WM_CLASS`, {
          encoding: 'utf8',
          timeout: 1000,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        const utf8Match = propsOut.match(/_NET_WM_NAME\([^)]+\)\s*=\s*"((?:[^"\\]|\\.)*)"/);
        const legacyMatch = propsOut.match(/WM_NAME\([^)]+\)\s*=\s*"((?:[^"\\]|\\.)*)"/);
        const rawName = (utf8Match?.[1] || legacyMatch?.[1] || '').replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();

        let className = '';
        const classMatch = propsOut.match(/WM_CLASS\([^)]+\)\s*=\s*(.+)/);
        if (classMatch) {
          const quoted = [...classMatch[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
          if (quoted.length > 0) {
            className = quoted[quoted.length - 1].trim();
          }
        }

        if (rawName && className && !rawName.toLowerCase().includes(className.toLowerCase())) {
          xTitle = `${rawName} - ${className}`;
        } else {
          xTitle = rawName || className || '';
        }
      }
    } catch (e) {}
  }

  // On Wayland, XWayland keeps reporting our own Electron window after user switches to a native Wayland window
  if (isWayland && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
    const lower = xTitle.toLowerCase();
    if (!xTitle || lower.includes('sr track') || lower.includes('sr-track')) {
      return 'Ubuntu Desktop';
    }
  }

  return xTitle;
}

function getActiveWindowTitle() {
  // 1. If native Win32 stream helper is running, return cached title in 0.00ms!
  if (cachedWindowTitle && (windowWatcherProcess || Date.now() - lastWindowTitleFetch < 5000)) {
    return cachedWindowTitle;
  }
  const now = Date.now();
  if (now - lastWindowTitleFetch < 3000 && cachedWindowTitle) {
    return cachedWindowTitle;
  }
  try {
    if (process.platform === 'win32') {
      const scriptPath = getActiveWindowPs1Path();
      if (!fs.existsSync(scriptPath)) {
        ensureActiveWindowScript();
      }
      const output = execSync(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}"`, {
        encoding: 'utf8',
        timeout: 2000,
      });
      const title = output.trim();
      if (title) {
        cachedWindowTitle = title;
        lastWindowTitleFetch = now;
      }
      return cachedWindowTitle || '';
    } else if (process.platform === 'darwin') {
      const script = [
        'tell application "System Events"',
        '  set frontApp to first application process whose frontmost is true',
        '  set frontAppName to name of frontApp',
        '  set windowTitle to ""',
        '  try',
        '    tell frontApp to set windowTitle to name of front window',
        '  end try',
        '  if windowTitle is "" then',
        '    return frontAppName',
        '  else',
        '    return frontAppName & " - " & windowTitle',
        '  end if',
        'end tell',
      ].join('\n');
      const output = execFileSync('osascript', ['-'], { input: script, encoding: 'utf8', timeout: 2000 });
      const title = output.trim();
      if (title) {
        cachedWindowTitle = title;
        lastWindowTitleFetch = now;
      }
      return cachedWindowTitle || '';
    } else if (process.platform === 'linux') {
      const title = getLinuxActiveWindowTitle();
      if (title) {
        cachedWindowTitle = title;
        lastWindowTitleFetch = now;
      }
      return cachedWindowTitle || '';
    }
  } catch (err) {
    return cachedWindowTitle || '';
  }
  return cachedWindowTitle || '';
}

function parseAppDetails(title) {
  let appName = 'Desktop Application';
  let category = 'PRODUCTIVE';

  if (!title) {
    return { appName: 'Desktop Application', category: 'PRODUCTIVE' };
  }

  const lowercaseTitle = title.toLowerCase();

  if (lowercaseTitle.includes('visual studio code') || lowercaseTitle.includes('code') || lowercaseTitle.includes('vscode')) {
    appName = 'Visual Studio Code';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('antigravity')) {
    appName = 'Antigravity';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('steady rabbit') || lowercaseTitle.includes('desktime')) {
    appName = 'Steady Rabbit';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('chrome')) {
    appName = 'Google Chrome';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('edge')) {
    appName = 'Microsoft Edge';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('firefox')) {
    appName = 'Mozilla Firefox';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('safari')) {
    appName = 'Safari';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('youtube') || lowercaseTitle.includes('netflix') || lowercaseTitle.includes('facebook') || lowercaseTitle.includes('instagram') || lowercaseTitle.includes('tiktok') || lowercaseTitle.includes('twitter') || lowercaseTitle.includes('reddit')) {
    appName = 'Social Media / Entertainment';
    category = 'UNPRODUCTIVE';
  } else if (lowercaseTitle.includes('slack')) {
    appName = 'Slack';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('teams')) {
    appName = 'Microsoft Teams';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('discord')) {
    appName = 'Discord';
    category = 'NEUTRAL';
  } else if (lowercaseTitle.includes('zoom')) {
    appName = 'Zoom';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('postman')) {
    appName = 'Postman';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('figma')) {
    appName = 'Figma';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('notion')) {
    appName = 'Notion';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('excel')) {
    appName = 'Microsoft Excel';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('word')) {
    appName = 'Microsoft Word';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('powershell') || lowercaseTitle.includes('cmd') || lowercaseTitle.includes('terminal') || lowercaseTitle.includes('bash') || lowercaseTitle.includes('iterm')) {
    appName = 'Terminal Console';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('explorer') || lowercaseTitle.includes('finder')) {
    appName = 'File Explorer';
    category = 'NEUTRAL';
  } else {
    // If the window title contains a standard separator like " - " or " | ", extract the trailing app name
    const parts = title.split(/ - | \| /);
    if (parts.length > 1) {
      const candidate = parts[parts.length - 1].trim();
      if (candidate.length > 1 && candidate.length < 35) {
        appName = candidate;
      }
    }
  }

  return { appName, category };
}

// Sensitive window blacklist: skip screenshot capture entirely on these!
const SENSITIVE_PATTERNS = [
  'bank',
  'netbanking',
  'banking',
  'hdfc',
  'icici',
  'sbi',
  'state bank',
  'axis bank',
  'kotak',
  'pnb',
  'punjab national',
  'bank of baroda',
  'canara bank',
  'citi bank',
  'citibank',
  'chase',
  'wells fargo',
  'hsbc',
  'barclays',
  'paypal',
  'stripe',
  'razorpay',
  'paytm',
  'phonepe',
  'gpay',
  'google pay',
  'cred',
  'credit card',
  'debit card',
  'cvv',
  'checkout',
  'payment gateway',
  '1password',
  'bitwarden',
  'lastpass',
  'keepass',
  'password',
  'passwords',
  'authenticator',
  'two-factor',
  '2fa',
  'mfa',
  'otp',
  'incognito',
  'private browsing',
  'inprivate',
  'login - google accounts',
];

function isSensitiveWindow(title) {
  if (!title) return false;
  const lower = title.toLowerCase();
  return SENSITIVE_PATTERNS.some((pattern) => lower.includes(pattern));
}

function isWeekend() {
  const day = new Date().getDay();
  return day === 0 || day === 6; // Sunday (0) or Saturday (6)
}

let lastScreenshotTime = 0;

function runExecFile(cmd, args, timeout = 8000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: 'utf8', timeout }, (err, stdout, stderr) => {
      if (err) return reject(err);
      resolve({ stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

function pngBufferToScaledJpeg(rawBuffer) {
  const { nativeImage } = require('electron');
  const img = nativeImage.createFromBuffer(rawBuffer);
  if (img.isEmpty()) return null;
  const size = img.getSize();
  const resized = size.width > 1280 ? img.resize({ width: 1280 }) : img;
  return resized.toJPEG(75);
}

async function captureLinuxScreenshotBuffer() {
  const tmpFile = path.join(os.tmpdir(), `srtrack_shot_${Date.now()}.png`);
  const cleanupFile = (filePath) => {
    try {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (e) {}
  };

  if (isLinuxWaylandSession()) {
    const cliAttempts = [];
    if (process.env.SWAYSOCK || process.env.HYPRLAND_INSTANCE_SIGNATURE) {
      cliAttempts.push(['grim', [tmpFile]]);
    }
    if ((process.env.XDG_CURRENT_DESKTOP || '').toLowerCase().includes('kde')) {
      cliAttempts.push(['spectacle', ['-b', '-n', '-o', tmpFile]]);
    }
    cliAttempts.push(['gnome-screenshot', ['-f', tmpFile]]);

    for (const [cmd, args] of cliAttempts) {
      try {
        await runExecFile(cmd, args, 6000);
        if (fs.existsSync(tmpFile)) {
          const jpg = pngBufferToScaledJpeg(fs.readFileSync(tmpFile));
          cleanupFile(tmpFile);
          if (jpg && jpg.length > 0) return jpg;
        }
      } catch (e) {
        cleanupFile(tmpFile);
      }
    }

    // Use XDG Screenshot Portal in an isolated Python child process instead of Electron's PipeWire ScreenCast
    // so GNOME Wayland doesn't repeatedly pop up "An app wants to share your screen" or crash Mesa/Zink EGL.
    const portalScript = [
      'import os, sys, urllib.parse, gi',
      'gi.require_version("Gio", "2.0")',
      'from gi.repository import Gio, GLib',
      'loop = GLib.MainLoop()',
      'bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)',
      'token = f"srtrack_{os.getpid()}"',
      'sender = bus.get_unique_name()[1:].replace(".", "_")',
      'req_path = f"/org/freedesktop/portal/desktop/request/{sender}/{token}"',
      'out_uri = ""',
      'res_done = False',
      'def on_res(_c, _s, _p, _i, _sig, params):',
      '    global out_uri, res_done',
      '    code, results = params.unpack()',
      '    if code == 0 and isinstance(results, dict):',
      '        out_uri = results.get("uri", "")',
      '    else:',
      '        sys.stderr.write(f"portal response code={code}\\n")',
      '    res_done = True',
      '    if loop.is_running():',
      '        loop.quit()',
      'sub = bus.signal_subscribe("org.freedesktop.portal.Desktop", "org.freedesktop.portal.Request", "Response", req_path, None, Gio.DBusSignalFlags.NONE, on_res)',
      'GLib.timeout_add_seconds(45, loop.quit)',
      'bus.call_sync("org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop", "org.freedesktop.portal.Screenshot", "Screenshot", GLib.Variant("(sa{sv})", ("", {"handle_token": GLib.Variant("s", token), "interactive": GLib.Variant("b", False)})), None, Gio.DBusCallFlags.NONE, -1, None)',
      'if not res_done:',
      '    loop.run()',
      'bus.signal_unsubscribe(sub)',
      'if out_uri.startswith("file://"):',
      '    print(urllib.parse.unquote(urllib.parse.urlparse(out_uri).path))',
    ].join('\n');

    try {
      const { stdout } = await runExecFile('python3', ['-c', portalScript], 48000);
      const savedPath = stdout.trim().split('\n').pop()?.trim();
      if (savedPath && fs.existsSync(savedPath)) {
        const jpg = pngBufferToScaledJpeg(fs.readFileSync(savedPath));
        cleanupFile(savedPath);
        if (jpg && jpg.length > 0) return jpg;
      }
    } catch (e) {}

    console.warn('⚠️ [Steady Rabbit] Wayland screenshot skipped (no silent portal permission or Wayland screenshot CLI).');
    return null;
  }

  // X11 / Xorg: standard Electron desktopCapturer works silently without popups
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1280, height: 720 },
  });
  if (sources.length > 0) {
    return sources[0].thumbnail.toJPEG(75);
  }
  return null;
}

// Screenshot capturing & upload utility
async function captureAndUploadScreenshot() {
  if (isWeekend()) {
    return;
  }

  if (!isClockedIn || !token) return;

  if (isOnBreak) {
    console.log('☕ [Steady Rabbit Privacy] Employee on 30m break. Screenshots strictly disabled for privacy.');
    return;
  }

  // Minimum interval guard: never capture screenshots closer than 3 minutes (180s) apart
  const now = Date.now();
  if (now - lastScreenshotTime < 180000) {
    console.log(`⏳ [Steady Rabbit] Skipping screenshot: only ${Math.round((now - lastScreenshotTime) / 1000)}s since last screenshot.`);
    return;
  }

  const currentTitle = getActiveWindowTitle();
  if (isSensitiveWindow(currentTitle)) {
    console.log(`🛡️ [Steady Rabbit Security Shield] Sensitive window detected ("${currentTitle}"). Skipping screenshot capture.`);
    return;
  }

  if (process.platform === 'darwin') {
    try {
      const screenStatus = systemPreferences.getMediaAccessStatus('screen');
      if (screenStatus === 'denied' || screenStatus === 'restricted') {
        console.warn(`⚠️ [macOS Privacy] Screen Recording access is "${screenStatus}". Grant permission in System Settings → Privacy & Security → Screen Recording.`);
        return;
      }
    } catch (e) {}
  }

  try {
    lastScreenshotTime = now;
    console.log('📸 [Steady Rabbit] Capturing system screenshot...');
    let imgBuffer = null;

    if (process.platform === 'linux') {
      imgBuffer = await captureLinuxScreenshotBuffer();
      if (!imgBuffer) return;
    } else {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1280, height: 720 },
      });

      if (sources.length === 0) {
        console.warn('No screens found to capture.');
        return;
      }

      // High-efficiency JPEG compression (~70KB vs 2.5MB PNG): 97% bandwidth savings for smooth Google Meet calls
      imgBuffer = sources[0].thumbnail.toJPEG(75);
    }
    const appInfo = parseAppDetails(currentTitle);
    const appName = appInfo.appName || 'Desktop Application';

    const boundary = '----WebKitFormBoundarySteadyRabbit' + Math.random().toString(36).substring(2);
    const header = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="screenshot"; filename="screenshot.jpg"\r\n` +
      `Content-Type: image/jpeg\r\n\r\n`
    );
    const appField = Buffer.from(
      `\r\n--${boundary}\r\n` +
      `Content-Disposition: form-data; name="appName"\r\n\r\n` +
      `${appName}`
    );
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
    const bodyBuffer = Buffer.concat([header, imgBuffer, appField, footer]);

    const uploadRes = await fetchWithAuth(`${API_BASE}/api/time/screenshots`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': bodyBuffer.length.toString(),
      },
      body: bodyBuffer,
    });

    if (uploadRes.ok) {
      console.log('✅ [Steady Rabbit] Screenshot uploaded successfully!');
    } else {
      const errText = await uploadRes.text();
      console.warn('Failed to upload screenshot:', uploadRes.statusText, errText);
    }
  } catch (err) {
    console.error('Failed to capture or upload screenshot:', err.message);
  }
}

let trackingSettings = {
  workStartHour: '09:00',
  workEndHour: '18:00',
};

async function fetchTrackingSettings() {
  try {
    const res = await fetch(`${API_BASE}/api/time/settings/tracking`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.settings) {
        trackingSettings = { ...trackingSettings, ...data.settings };
        console.log(`⚙️ [Steady Rabbit] Synced settings: Shift ${trackingSettings.workStartHour} - ${trackingSettings.workEndHour}`);
      }
    }
  } catch (e) {
    console.warn('Failed to fetch tracking settings:', e.message);
  }
}

// Core Shift hours check (Dynamic from server settings, default 09:00 - 20:00 Monday to Friday)
function isCoreShiftActive() {
  const now = new Date();
  const day = now.getDay();
  // Saturday (6) and Sunday (0) are weekends -> Always treated as Passive Time
  if (day === 0 || day === 6) {
    return false;
  }

  const currentHours = now.getHours() + now.getMinutes() / 60;
  const [startH, startM] = (trackingSettings.workStartHour || '09:00').split(':').map(Number);
  const [endH, endM] = (trackingSettings.workEndHour || '20:00').split(':').map(Number);
  const workStart = startH + (startM || 0) / 60;
  const workEnd = endH + (endM || 0) / 60;

  if (workStart <= workEnd) {
    return currentHours >= workStart && currentHours <= workEnd;
  } else {
    // Overnight shift crossing midnight
    return currentHours >= workStart || currentHours <= workEnd;
  }
}

function isShiftActive() {
  return isCoreShiftActive();
}

function isWithinWorkingHours() {
  return isCoreShiftActive();
}

let screenshotTickCounter = 0;

// Background window tracking loops
function startTrackingLoop() {
  if (isWeekend()) {
    console.log('🛑 [Steady Rabbit] Saturday / Sunday weekend detected. Tracking is completely stopped.');
    stopTrackingLoop();
    return;
  }

  if (trackingInterval) clearInterval(trackingInterval);

  console.log('🚀 [Steady Rabbit] Work tracking started...');
  // Set screenshot tick counter so initial capture occurs 20s after tracking starts, then every interval
  const reqTicks = Math.max(1, Math.round((trackingSettings.screenshotInterval || 600) / 10));
  screenshotTickCounter = Math.max(0, reqTicks - 2);

  trackingInterval = setInterval(async () => {
    try {
      if (isWeekend()) {
        console.log('🛑 [Steady Rabbit] Saturday / Sunday weekend reached. Auto-stopping tracking.');
        triggerAutoClockOut('Weekend stop');
        return;
      }

      if (!isClockedIn || !token) {
        stopTrackingLoop();
        return;
      }

      if (isOnBreak) {
        console.log('☕ [Steady Rabbit Privacy] 30m break active. Window logging & screenshots suspended.');
        return;
      }

      // Instant Lock Detection on Windows (Win+L / Screen Saver)
      let isScreenLocked = false;
      try {
        const idleState = powerMonitor.getSystemIdleState(1);
        const title = getActiveWindowTitle();
        isScreenLocked =
          idleState === 'locked' ||
          title === 'Windows Default Lock Screen' ||
          title === 'LogonUI' ||
          title === 'Windows Logon User Interface Host';
      } catch (e) {}

      // Hardware System-Wide Inactivity Detection (OS Level across ALL apps 24/7)
      const idleThreshold = trackingSettings.idleThreshold || 300; // default 5 minutes (300s)
      let osIdleSec = 0;
      try {
        osIdleSec = powerMonitor.getSystemIdleTime();
      } catch (e) {}

      // If screen is locked or untouched beyond threshold, mark as hardware idle
      const isHardwareIdle = isScreenLocked || osIdleSec >= idleThreshold;

      // Notify the React UI of the TRUE hardware idle state so typing in Antigravity/VS Code NEVER triggers false idle!
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('system:idle-state', {
          isIdle: isHardwareIdle,
          idleSeconds: osIdleSec,
        });
      }

      // Update system tray tooltip status
      currentTrayInfo.isIdle = isHardwareIdle;
      updateTrayStatus();

      // Evening Passive Time safeguard: auto-pause after 15 minutes (900s) of inactivity outside core shift hours
      if (!isShiftActive() && osIdleSec >= 900) {
        console.log(`🌙 [Passive Time] Auto-pausing attendance due to ${osIdleSec}s of inactivity outside core shift.`);
        triggerAutoClockOut('Inactivity during evening passive time');
        showDesktopNotification('Steady Rabbit (Passive Time)', 'Attendance paused due to 15 minutes of inactivity outside core shift.');
        return;
      }

      // Log Activity: If hardware idle or screen locked, log as "Away / Idle", otherwise log active application
      let appName = 'Idle / Away';
      let category = 'NEUTRAL';
      let windowTitle = isScreenLocked ? 'Workstation Locked / Away' : 'System Inactivity / Away';

      if (!isHardwareIdle) {
        const title = getActiveWindowTitle();
        const details = parseAppDetails(title);
        appName = details.appName;
        category = details.category;
        windowTitle = title;
        console.log(`[Active Window] App: ${appName} | Category: ${category} | Title: "${windowTitle}"`);
      } else {
        console.log(`⏳ [Inactivity / Lock Detected] System idle for ${osIdleSec}s (Locked: ${isScreenLocked}). Logging as Idle.`);
      }

      // Queue log locally
      const currentLog = {
        appName,
        windowTitle,
        url: '',
        duration: 10, // 10 second log intervals
        category,
        isIdle: isHardwareIdle,
        timestamp: new Date().toISOString(),
      };
      offlineLogQueue.push(currentLog);

      // Submit activity logs with offline queue buffer resilience
      try {
        const logsToSend = [...offlineLogQueue];
        const logRes = await fetchWithAuth(`${API_BASE}/api/time/log-activities`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-app-version': app.getVersion(),
          },
          body: JSON.stringify({
            logs: logsToSend,
            appVersion: app.getVersion(),
          }),
        });

        if (logRes.ok) {
          // Success: drop sent logs from queue
          offlineLogQueue = offlineLogQueue.slice(logsToSend.length);
          if (logsToSend.length > 1) {
            console.log(`📡 [Offline Recovery] Flushed ${logsToSend.length} queued logs to server!`);
          }
        } else {
          console.warn('Server returned non-200 for activity logs, retaining offline queue.');
          if (offlineLogQueue.length > 360) {
            offlineLogQueue = offlineLogQueue.slice(-360);
          }
        }
      } catch (err) {
        console.warn('Network offline, buffered activity log locally. Total queued:', offlineLogQueue.length);
        // Retain up to 1 hour of offline buffer (360 logs * 10s = 3600s = 1 hour)
        if (offlineLogQueue.length > 360) {
          offlineLogQueue = offlineLogQueue.slice(-360);
        }
      }

      // Capture screenshot based on company settings (default 10 mins = 600s = 60 ticks)
      const requiredTicks = Math.max(1, Math.round((trackingSettings.screenshotInterval || 600) / 10));
      screenshotTickCounter++;
      if (screenshotTickCounter >= requiredTicks) {
        screenshotTickCounter = 0;
        await captureAndUploadScreenshot();
      }
    } catch (tickErr) {
      console.error('⚠️ [Steady Rabbit] Error during tracking interval tick:', tickErr.message);
    }
  }, 10000);
}

function stopTrackingLoop() {
  if (trackingInterval) {
    clearInterval(trackingInterval);
    trackingInterval = null;
    console.log('🛑 [Steady Rabbit] Work tracking stopped.');
  }
}

// Automatic Clock-In / Clock-Out Server API Calls
async function triggerAutoClockIn(force = false) {
  if (isWeekend()) {
    console.log('🛑 [Steady Rabbit] Saturday / Sunday weekend detected. Auto clock-in is completely stopped.');
    return;
  }
  if (!token) return;
  if (isClockedIn && !force && trackingInterval) return;
  try {
    console.log('⚡ [Steady Rabbit] Triggering Automatic Clock-In...');
    const res = await fetchWithAuth(`${API_BASE}/api/time/clock-in`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    if (res.ok) {
      isClockedIn = true;
      startTrackingLoop();
      updateTrayStatus();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('timer:auto-clockin');
      }
      console.log('✅ [Steady Rabbit] Auto Clock-In successful.');
    }
  } catch (err) {
    console.error('Auto Clock-In failed:', err.message);
  }
}

async function triggerAutoClockOut(reason = 'System Sleep / Lock') {
  if (!token) return;
  try {
    console.log(`⏸️ [Steady Rabbit] Triggering Automatic Pause/Clock-Out (${reason})...`);
    isClockedIn = false;
    stopTrackingLoop();
    updateTrayStatus();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('timer:auto-clockout');
    }
    await fetchWithAuth(`${API_BASE}/api/time/clock-out`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    console.log(`✅ [Steady Rabbit] Auto Clock-Out successful (${reason}).`);
  } catch (err) {
    console.error('Auto Clock-Out network notification failed (offline/sleep):', err.message);
  }
}

async function syncAttendanceWithServer() {
  if (!token || isWeekend()) return;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/time/status`);
    if (res.ok) {
      const data = await res.json();
      if (!data.isClockedIn && !userManuallyPaused && !isOnBreak && isShiftActive()) {
        console.log('⚡ [Steady Rabbit] Server indicates clocked-out. Auto-syncing clock-in...');
        isClockedIn = false;
        await triggerAutoClockIn(true);
      } else if (data.isClockedIn) {
        isClockedIn = true;
        if (!trackingInterval) {
          startTrackingLoop();
        }
      }
    }
  } catch (e) {
    console.warn('Sync with server failed:', e.message);
  }
}

// Window creation
function createWindow() {
  // Start hidden if started by supervisor, macOS login item, OR if relaunched silently after a background auto-update
  const openedAsHiddenOnMac =
    process.platform === 'darwin' && Boolean(app.getLoginItemSettings?.().wasOpenedAsHidden);
  const isHidden =
    openedAsHiddenOnMac ||
    process.argv.some(arg => arg.includes('--hidden') || arg.includes('--background'));
  const shouldShow = !isHidden && !shouldStartSilentFromUpdate;
  shouldStartSilentFromUpdate = false;

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: shouldShow,
    resizable: true,
    maximizable: true,
    title: 'SR TRACK',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'persist:steadyrabbit',
    },
  });

  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault();
    mainWindow.setTitle('SR TRACK');
  });

  // Enable F5 and Ctrl+R / Cmd+R reload shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown') {
      if (input.key === 'F5' || ((input.control || input.meta) && (input.key === 'r' || input.key === 'R'))) {
        mainWindow.webContents.reloadIgnoringCache();
        event.preventDefault();
      }
    }
  });

  // Clear HTTP cache, Service Workers, and Cache Storage BEFORE loading WEB_URL so stale HTML never loads deleted assets
  const loadFreshApp = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(WEB_URL);
    }
  };

  Promise.allSettled([
    mainWindow.webContents.session.clearCache(),
    mainWindow.webContents.session.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }),
  ])
    .catch(() => {})
    .finally(loadFreshApp);

  mainWindow.webContents.on('did-fail-load', () => {
    console.warn(`⚠️ [Steady Rabbit] Failed to load ${WEB_URL}, retrying in 2 seconds...`);
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(WEB_URL);
      }
    }, 2000);
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.warn(`⚠️ [Steady Rabbit] Renderer process gone (${details?.reason}). Reloading window...`);
    if (details?.reason !== 'clean-exit') {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.reloadIgnoringCache();
        }
      }, 1000);
    }
  });

  let blankRecoveryAttempts = 0;
  mainWindow.webContents.on('did-finish-load', () => {
    if (token && refreshToken) {
      mainWindow.webContents.executeJavaScript(`
        try {
          localStorage.setItem('desktime_auth_token', ${JSON.stringify(token)});
          localStorage.setItem('desktime_refresh_token', ${JSON.stringify(refreshToken)});
          ${savedUser ? `localStorage.setItem('desktime_auth_user', ${JSON.stringify(JSON.stringify(savedUser))});` : ''}
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
      `).catch(() => {});
    }

    // Self-heal blank white screen if #root failed to mount within 4s
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed() || blankRecoveryAttempts >= 2) return;
      mainWindow.webContents
        .executeJavaScript(`Boolean(document.getElementById('root') && document.getElementById('root').children.length > 0)`)
        .then((hasMounted) => {
          if (!hasMounted && mainWindow && !mainWindow.isDestroyed()) {
            blankRecoveryAttempts += 1;
            console.warn(`⚠️ [Steady Rabbit] Blank root detected; clearing cache and reloading (attempt ${blankRecoveryAttempts})...`);
            mainWindow.webContents.session
              .clearCache()
              .catch(() => {})
              .finally(() => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                  mainWindow.webContents.reloadIgnoringCache();
                }
              });
          }
        })
        .catch(() => {});
    }, 4000);
  });

  // Minimize to tray on close
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
    return false;
  });
}

// System tray integration (Cross-Platform with Live Dynamic Tooltip)
let currentTrayInfo = {
  totalSeconds: 0,
  workSeconds: 0,
  idleSeconds: 0,
  isIdle: false,
  projectName: 'Internal',
  taskName: 'General Work',
};

// Native Background Timer Ticker (ticks every second independently of webview)
setInterval(() => {
  if (isClockedIn && token && !isOnBreak) {
    if (currentTrayInfo.isIdle) {
      currentTrayInfo.idleSeconds += 1;
    } else {
      currentTrayInfo.workSeconds += 1;
    }
    currentTrayInfo.totalSeconds = currentTrayInfo.workSeconds + currentTrayInfo.idleSeconds;
  }
}, 1000);

async function syncServerTimeStats() {
  if (!token) return;
  try {
    const res = await fetchWithAuth(`${API_BASE}/api/time/status`);
    if (res && res.ok) {
      const data = await res.json();
      if (data && data.todayWorkSeconds !== undefined) {
        currentTrayInfo.workSeconds = data.todayWorkSeconds;
        currentTrayInfo.idleSeconds = data.todayIdleSeconds || 0;
        currentTrayInfo.totalSeconds = currentTrayInfo.workSeconds + currentTrayInfo.idleSeconds;
        updateTrayStatus();
      }
    }
  } catch (e) {}
}

// Proactive timer sync with server every 2 minutes
setInterval(syncServerTimeStats, 2 * 60 * 1000);

function updateTrayStatus() {
  if (!tray) return;

  const total = currentTrayInfo.totalSeconds || (currentTrayInfo.workSeconds + (currentTrayInfo.idleSeconds || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const timeFormatted = `${hrs}h ${mins.toString().padStart(2, '0')}m`;

  const workHrs = Math.floor(currentTrayInfo.workSeconds / 3600);
  const workMins = Math.floor((currentTrayInfo.workSeconds % 3600) / 60);

  const activeBreakTag = breakDurationMinutes === 60 ? '1h' : `${breakDurationMinutes}m`;

  let statusText = 'Paused ⏸️';
  if (!token) {
    statusText = 'Logged Out ⚪';
  } else if (isOnBreak) {
    statusText = `On ${activeBreakTag} Break ☕`;
  } else if (isClockedIn) {
    statusText = currentTrayInfo.isIdle ? 'Idle / Break 🟡' : 'Active 🟢';
  }

  // Windows Hover Tooltip: Matches dashboard timer exactly!
  const tooltip = !token
    ? `SR TRACK v${app.getVersion()} (Logged Out)\nSign in to start tracking`
    : `SR TRACK • ${statusText}\n⏱️ Tracked Today: ${timeFormatted}\n💼 Active: ${workHrs}h ${workMins}m | 📁 ${currentTrayInfo.projectName}`;
  try {
    tray.setToolTip(tooltip);
  } catch (e) {}

  // Context menu on right click with live stats, controls and quick access
  const menuItems = [
    { label: `📊 SR TRACK • ${statusText}`, enabled: false },
  ];

  if (!token) {
    menuItems.push({ label: '⚪ Logged Out - Sign in to track work', enabled: false });
    menuItems.push({ type: 'separator' });
    menuItems.push({
      label: '🔑 Open & Sign In',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createWindow();
        } else {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      },
    });
  } else {
    if (savedUser?.firstName) {
      menuItems.push({
        label: `🟢 User: ${savedUser.firstName} ${savedUser.lastName || ''}`.trim(),
        enabled: false,
      });
    }
    menuItems.push(
      { label: `🕒 Tracked Today: ${hrs}h ${mins}m ${secs}s`, enabled: false },
      { label: `🔥 Active Work Time: ${workHrs}h ${workMins}m`, enabled: false },
      { label: `📁 Project: ${currentTrayInfo.projectName}`, enabled: false },
    );
  }
  menuItems.push({ type: 'separator' });

  const triggerTrayBreak = (durationMinutes) => {
    console.log(`☕ [Tray] User clicked Take Break (${durationMinutes}m) from system tray.`);
    isOnBreak = true;
    breakDurationMinutes = durationMinutes;
    if (token) saveStoredSession(token, userRole);
    updateTrayStatus();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('timer:start-break', durationMinutes);
    }
  };

  const trayBreakOptions = [
    { minutes: 30, label: '☕ Short Break — 30 min' },
    { minutes: 45, label: '☕ Break — 45 min' },
    { minutes: 60, label: '☕ Break — 1 hour' },
  ];

  if (isOnBreak) {
    menuItems.push({
      label: `☕ Private Break Active (${activeBreakTag})`,
      enabled: false,
    });
    menuItems.push({
      label: '▶️ End Break Early & Resume Work',
      click: () => {
        console.log('☕ [Tray] User clicked End Break Early from system tray.');
        isOnBreak = false;
        if (token) saveStoredSession(token, userRole);
        updateTrayStatus();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('timer:end-break');
        }
      },
    });
  } else {
    if (!isClockedIn) {
      menuItems.push({
        label: '▶️ Resume / Start Tracking',
        click: async () => {
          console.log('▶️ [Tray] User clicked Resume / Start Tracking from system tray.');
          setUserManuallyPaused(false);
          await triggerAutoClockIn();
          updateTrayStatus();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('timer:auto-clockin');
          }
        },
      });
    }

    for (const opt of trayBreakOptions) {
      menuItems.push({
        label: opt.label,
        click: () => triggerTrayBreak(opt.minutes),
      });
    }
  }

  menuItems.push({ type: 'separator' });
  menuItems.push({
    label: '🖥️ Open SR TRACK Dashboard',
    click: () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    },
  });
  menuItems.push({
    label: '🔄 Reload App Window',
    click: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.session
          .clearCache()
          .catch(() => {})
          .finally(() => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.reloadIgnoringCache();
            }
          });
      }
    },
  });
  menuItems.push({
    label: '✨ Check for Updates',
    click: () => {
      console.log('✨ [Tray] User clicked Check for Updates.');
      checkForAppUpdates(true);
    },
  });
  menuItems.push({ type: 'separator' });
  menuItems.push({
    label: `🛡️ SR TRACK v${app.getVersion()} • Auto-Sync Active`,
    enabled: false,
  });

  try {
    tray.setContextMenu(Menu.buildFromTemplate(menuItems));
  } catch (e) {}
}

function createTray() {
  try {
    const icoPath = path.join(__dirname, 'assets', 'icon.ico');
    const pngPath = path.join(__dirname, 'assets', 'icon.png');
    let iconPath = process.platform === 'win32' && fs.existsSync(icoPath) ? icoPath : (fs.existsSync(pngPath) ? pngPath : null);

    if (iconPath) {
      if (process.platform === 'darwin') {
        const macTrayImg = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
        tray = new Tray(macTrayImg);
      } else {
        tray = new Tray(iconPath);
      }
    } else {
      tray = new Tray(nativeImage.createEmpty());
    }
  } catch (err) {
    try {
      tray = new Tray(nativeImage.createEmpty());
    } catch (e) {}
  }
  updateTrayStatus();

  if (process.platform !== 'darwin') {
    tray.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        if (mainWindow.isVisible()) {
          mainWindow.focus();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    });
  }

  tray.on('double-click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// IPC listener for live tray updates from React
ipcMain.on('tray:update', (event, info) => {
  if (info) {
    currentTrayInfo = { ...currentTrayInfo, ...info };
    updateTrayStatus();
  }
});

// IPC listener for desktop native notification requests
ipcMain.on('notify:show', (event, { title, body }) => {
  showDesktopNotification(title || 'Steady Rabbit', body || '');
});

// IPC listener to hard-reload and clear cache from within React
ipcMain.on('app:reload', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    console.log('🔄 [Steady Rabbit] User requested app reload. Clearing session cache and reloading webContents...');
    mainWindow.webContents.session.clearCache().then(() => {
      mainWindow.webContents.reloadIgnoringCache();
    }).catch(() => {
      mainWindow.webContents.reloadIgnoringCache();
    });
  }
});

// Synchronous IPC: return native desktop Electron app version
ipcMain.on('app:get-version', (event) => {
  event.returnValue = app.getVersion();
});

// IPC listener: immediate / forced silent update requested by user click or Admin Force Update command
async function fallbackSilentSetupInstall() {
  if (process.platform !== 'win32' || isUpdating || installHandoffInProgress) return;
  installHandoffInProgress = true;
  try {
    const setupUrl = `${PUBLIC_SERVER_URL}/updates/SR-TRACK-Setup.exe`;
    const tmpSetup = path.join(os.tmpdir(), `SR-TRACK-Setup-${Date.now()}.exe`);
    console.log('⬇️ [Auto-Updater Fallback] Downloading direct installer cleanly to temp:', tmpSetup);
    const res = await fetch(setupUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const arrayBuffer = await res.arrayBuffer();
    fs.writeFileSync(tmpSetup, Buffer.from(arrayBuffer));
    lastUpdateDownloadedAt = Date.now();
    await waitForInstallerReady(tmpSetup, 2000, 15000);

    const windowIsActivelyFocused = Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()
    );
    await runDetachedWindowsInstallerScript(tmpSetup, windowIsActivelyFocused);
  } catch (err) {
    installHandoffInProgress = false;
    forceInstallInProgress = false;
    isUpdating = false;
    app.isQuitting = false;
    persistUpdateFlags(false, false);
    console.warn('⚠️ [Auto-Updater Fallback] Direct silent update failed:', err.message);
  }
}

ipcMain.on('app:install-update', async () => {
  if (!app.isPackaged || forceInstallInProgress || isUpdating || installHandoffInProgress) return;
  forceInstallInProgress = true;
  console.log('🚀 [Auto-Updater] Force / manual update triggered from app.');

  if (downloadedUpdateReady) {
    applyDownloadedUpdateSilently(true);
    return;
  }

  checkForAppUpdates(true);

  // If electron-updater still hasn't finished downloading/applying after 45s, trigger direct fallback installer
  setTimeout(() => {
    if (!isUpdating && !installHandoffInProgress) {
      if (downloadedUpdateReady) {
        applyDownloadedUpdateSilently(true);
      } else {
        fallbackSilentSetupInstall();
      }
    }
  }, 45000);
});

function handleAppLogout() {
  if (!token && !refreshToken) {
    return;
  }
  console.log('🚪 [Steady Rabbit] User logged out. Stopping tracking loop and clearing session.');
  stopTrackingLoop();
  clearStoredSession();
  token = null;
  refreshToken = null;
  isClockedIn = false;
  isOnBreak = false;
  userManuallyPaused = false;
  currentTrayInfo = {
    totalSeconds: 0,
    workSeconds: 0,
    idleSeconds: 0,
    isIdle: false,
    projectName: 'Logged Out',
    taskName: 'Sign in to track',
  };
  updateTrayStatus();
  showDesktopNotification(
    'SR TRACK — Signed Out',
    'You have been signed out. Tracking and attendance are paused.'
  );
  if (mainWindow && !mainWindow.isDestroyed()) {
    const currentURL = mainWindow.webContents.getURL();
    if (!currentURL.includes('/login')) {
      mainWindow.loadURL(`${WEB_URL}/login`);
    }
  }
}

ipcMain.on('session:get-initial', (event) => {
  event.returnValue = token && refreshToken ? { token, refreshToken, role: userRole, user: savedUser } : null;
});

function notifyIfLoggedOut() {
  if (!token) {
    showDesktopNotification(
      'SR TRACK — Sign In Required ⚠️',
      'You are currently logged out. Please sign in so your work hours and productivity are tracked today.'
    );
  }
}

ipcMain.on('session:logout', () => {
  handleAppLogout();
});

// IPC Action to sync session from React Context
ipcMain.on('session:sync', async (event, data) => {
  if (!data || !data.token) {
    // Only synchronize if token is provided. Explicit logout is handled exclusively by 'session:logout'
    return;
  }

  const previousToken = token;
  const previousClockInState = isClockedIn;

  function isTokenExpired(jwtStr) {
    try {
      const parts = jwtStr.split('.');
      if (parts.length < 2) return true;
      const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
      return !payload.exp || (payload.exp * 1000) <= Date.now();
    } catch (e) {
      return true;
    }
  }

  if (data.token && !isTokenExpired(data.token)) {
    token = data.token;
  }
  if (data.refreshToken && !isTokenExpired(data.refreshToken)) {
    refreshToken = data.refreshToken;
  }
  userRole = data.role || userRole || 'EMPLOYEE';
  isClockedIn = data.isClockedIn;
  if (data.isOnBreak !== undefined) {
    isOnBreak = !!data.isOnBreak;
  }
  if (data.user) {
    savedUser = data.user;
  }

  // Track if this change was triggered manually by the user
  if (data.isManualAction === true) {
    setUserManuallyPaused(!isClockedIn);
    console.log(`👤 [Steady Rabbit] User manual action updated. userManuallyPaused = ${userManuallyPaused}`);
  }

  if (token) {
    saveStoredSession(token, userRole, refreshToken, savedUser);
  }

  // Admins and employees are both actively tracked for attendance and screenshots
  if (isClockedIn && token && !isOnBreak) {
    if (!trackingInterval || previousToken !== token || previousClockInState !== isClockedIn) {
      startTrackingLoop();
    }
  } else {
    stopTrackingLoop();
    // Auto-resume attendance if user is logged in, not on break, on weekday, and did not manually pause!
    if (!isWeekend() && token && !userManuallyPaused && !isOnBreak && !isClockedIn) {
      console.log('🔄 [Steady Rabbit] Attendance auto-resuming from background...');
      triggerAutoClockIn();
    }
  }
});

// Dedicated IPC Action to sync Break state
ipcMain.on('break:sync', (event, data) => {
  isOnBreak = !!data?.isOnBreak;
  if (typeof data?.durationMinutes === 'number' && data.durationMinutes > 0) {
    breakDurationMinutes = data.durationMinutes;
  }
  console.log(`☕ [Steady Rabbit] Break state synced: isOnBreak = ${isOnBreak} (${breakDurationMinutes}m)`);
  if (token) {
    saveStoredSession(token, userRole);
  }
  if (isOnBreak) {
    stopTrackingLoop();
  } else if (isClockedIn && token) {
    startTrackingLoop();
  }
  updateTrayStatus();
});

// Silent Background Watchdog Supervisor (Windows)
function startWatchdogProcess(retireLegacy = true) {
  if (process.platform !== 'win32') return;
  // Strictly skip watchdog launch for test builds so it never revives the old installed app
  if (app.getName().includes('test') || process.execPath.includes('win-unpacked') || !app.isPackaged) {
    console.log('🧪 [Test Mode] Skipping background watchdog supervisor launch.');
    return;
  }
  try {
    // Store supervisor scripts in %APPDATA%\sr-track (outside Programs\sr-track) so installer updates never lock them
    const watchdogDir = app.getPath('userData');
    fs.mkdirSync(watchdogDir, { recursive: true });
    const supervisorPs1 = path.join(__dirname, 'supervisor.ps1');
    const supervisorVbs = path.join(__dirname, 'supervisor.vbs');

    const destPs1 = path.join(watchdogDir, 'supervisor.ps1');
    const destVbs = path.join(watchdogDir, 'supervisor.vbs');

    if (fs.existsSync(supervisorPs1)) {
      try { fs.writeFileSync(destPs1, fs.readFileSync(supervisorPs1, 'utf8'), 'utf8'); } catch (e) {}
    }
    if (fs.existsSync(supervisorVbs)) {
      try { fs.writeFileSync(destVbs, fs.readFileSync(supervisorVbs, 'utf8'), 'utf8'); } catch (e) {}
    }

    // Retire any legacy watchdog still running from the old Programs\sr-track directory (startup only)
    if (retireLegacy) {
      try {
        const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        execSync(
          `"${psExe}" -NoProfile -NonInteractive -WindowStyle Hidden -Command "Get-CimInstance Win32_Process -Filter \\"Name='wscript.exe'\\" | Where-Object { $_.CommandLine -like '*\\Programs\\sr-track\\supervisor.vbs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`,
          { stdio: 'ignore', timeout: 3000, windowsHide: true }
        );
      } catch (e) {}
    }

    // Launch invisible supervisor via Windows built-in wscript.exe from %APPDATA% (never lock Programs\sr-track as cwd)
    const targetVbs = fs.existsSync(destVbs) ? destVbs : supervisorVbs;
    if (fs.existsSync(targetVbs)) {
      const { spawn, execFile } = require('child_process');
      const child = spawn('wscript.exe', [targetVbs], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        cwd: watchdogDir,
      });
      child.unref();
      if (retireLegacy) {
        // Ensure a 1-minute per-user Task Scheduler failsafe revives supervisor.vbs even if an installer kills wscript.exe
        execFile(
          'schtasks.exe',
          ['/Create', '/TN', 'SRTrackWatchdog', '/TR', `wscript.exe "${targetVbs}"`, '/SC', 'MINUTE', '/MO', '1', '/F'],
          { windowsHide: true, timeout: 5000 },
          () => {}
        );
      }
      console.log('🛡️ [Steady Rabbit] Indestructible watchdog supervisor active in %APPDATA%.');
    }
  } catch (err) {
    console.warn('Could not launch watchdog supervisor:', err.message);
  }
}

// Auto-start on Linux/Ubuntu via XDG ~/.config/autostart/*.desktop
function configureLinuxAutoStart() {
  if (process.platform !== 'linux') return;
  try {
    const configRoot = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    const autostartDir = path.join(configRoot, 'autostart');
    fs.mkdirSync(autostartDir, { recursive: true });
    const execTarget = process.env.APPIMAGE || process.execPath;
    const desktopEntry = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=SR TRACK',
      'Comment=Steady Rabbit Desktop Companion Agent',
      `Exec="${execTarget}" --no-sandbox --hidden`,
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(autostartDir, 'sr-track.desktop'), desktopEntry, 'utf8');
    console.log('🐧 [Steady Rabbit] Configured Linux login autostart entry.');
  } catch (err) {
    console.warn('Could not configure Linux autostart:', err.message);
  }
}

// App lifecycle hooks
app.whenReady().then(async () => {
  // 1. Auto-Start on Boot (Production only)
  if (app.isPackaged && !app.getName().includes('test')) {
    if (process.platform === 'linux') {
      configureLinuxAutoStart();
    } else {
      app.setLoginItemSettings({
        openAtLogin: true,
        openAsHidden: true, // starts minimized in tray
      });
    }
  }

  // 2. Launch Silent Watchdog Supervisor
  startWatchdogProcess();

  // 3. Load any remembered session token
  loadStoredSession();

  // 3. Disable top menu bar on Windows/Linux; keep minimal Edit/Window menu on macOS so Cmd+C/Cmd+V work
  if (process.platform === 'darwin') {
    const macMenu = Menu.buildFromTemplate([
      {
        label: app.name || 'SR TRACK',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'close' }],
      },
    ]);
    Menu.setApplicationMenu(macMenu);

    try {
      const screenStatus = systemPreferences.getMediaAccessStatus('screen');
      if (screenStatus !== 'granted') {
        setTimeout(() => {
          showDesktopNotification(
            'SR TRACK • macOS Permissions Needed',
            'Allow Screen Recording & Automation in System Settings → Privacy & Security so activity tracking and screenshots work properly.'
          );
        }, 4000);
      }
    } catch (e) {}
  } else {
    Menu.setApplicationMenu(null);
  }

  // 4. Fetch dynamic tracking settings
  await fetchTrackingSettings();
  settingsRefreshInterval = setInterval(fetchTrackingSettings, 5 * 60 * 1000); // refresh every 5m

  // 5. Power & Sleep Monitor (Cross-Platform Windows + macOS)
  powerMonitor.on('suspend', () => {
    if (isUpdating || app.isQuitting) return;
    console.log('💤 [PowerMonitor] Laptop suspended / lid closed. Auto-pausing attendance...');
    triggerAutoClockOut('Laptop lid closed / Sleep');
  });

  powerMonitor.on('resume', async () => {
    if (isUpdating || app.isQuitting) return;
    console.log('☀️ [PowerMonitor] Laptop resumed / lid opened. Checking auto-attendance resume...');
    await fetchTrackingSettings();
    if (isUpdating || app.isQuitting) return;
    if (!isWeekend() && !userManuallyPaused && !isOnBreak) {
      await syncAttendanceWithServer();
      if (!isUpdating && !app.isQuitting && !isClockedIn) {
        await triggerAutoClockIn(true);
      }
    }
    if (!token && !isUpdating && !app.isQuitting) {
      notifyIfLoggedOut();
    }
    // Wait 15 seconds after wake so Wi-Fi, DNS, and AV services settle before checking updates
    setTimeout(() => {
      if (!isUpdating && !installHandoffInProgress && !app.isQuitting) checkForAppUpdates(false);
    }, 15000);
  });

  powerMonitor.on('lock-screen', () => {
    if (isUpdating || app.isQuitting) return;
    console.log('🔒 [PowerMonitor] Screen locked (Win+L). Auto-pausing tracking instantly...');
    triggerAutoClockOut('Screen locked');
  });

  powerMonitor.on('unlock-screen', async () => {
    if (isUpdating || app.isQuitting) return;
    console.log('🔓 [PowerMonitor] Screen unlocked. Resuming tracking...');
    await fetchTrackingSettings();
    if (isUpdating || app.isQuitting) return;
    if (!isWeekend() && !userManuallyPaused && !isOnBreak) {
      await syncAttendanceWithServer();
      if (!isUpdating && !app.isQuitting && !isClockedIn) {
        await triggerAutoClockIn(true);
      }
    }
    if (!token && !isUpdating && !app.isQuitting) {
      notifyIfLoggedOut();
    }
  });

  // Start native Win32 helper process immediately
  startWindowWatcherProcess();

  createWindow();
  createTray();

  // 6. If we have a saved token, weekday, and not manually paused, auto-start attendance
  if (!isWeekend() && token && !userManuallyPaused) {
    triggerAutoClockIn();
  } else if (!token) {
    setTimeout(notifyIfLoggedOut, 3000);
  }

  // Periodic logged-out reminder during core work shift (every 45 minutes)
  loggedOutReminderInterval = setInterval(() => {
    if (!isUpdating && !app.isQuitting && !token && !isWeekend() && isShiftActive()) {
      notifyIfLoggedOut();
    }
  }, 45 * 60 * 1000);

  // Self-Healing Attendance: If user is actively typing/moving mouse during work shift, verify and auto-resume within 5 seconds
  selfHealingInterval = setInterval(async () => {
    try {
      if (isUpdating || app.isQuitting) return;
      if (!userManuallyPaused && !isOnBreak && !isWeekend() && token && isShiftActive()) {
        const osIdleSec = powerMonitor.getSystemIdleTime();
        const title = getActiveWindowTitle();
        const isLocked = title === 'Windows Default Lock Screen' || title === 'LogonUI' || title === 'Windows Logon User Interface Host';
        if (osIdleSec < 15 && !isLocked) {
          if (!isClockedIn || !trackingInterval) {
            console.log('⚡ [Self-Healing Attendance] User active on workstation. Auto-resuming attendance...');
            await triggerAutoClockIn(true);
          }
        }
      }
    } catch (e) {}
  }, 5000);

  // 7. Permanent silent background auto-update checks (startup + every 60 minutes)
  setTimeout(() => {
    if (!isUpdating && !app.isQuitting) checkForAppUpdates(false);
  }, 15000);
  autoUpdateInterval = setInterval(() => {
    if (!isUpdating && !app.isQuitting) checkForAppUpdates(false);
  }, 60 * 60 * 1000);

  app.on('activate', () => {
    if (isUpdating || app.isQuitting) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('browser-window-focus', async () => {
    if (!isUpdating && !app.isQuitting && !isWeekend() && token && !userManuallyPaused && !isOnBreak && !isClockedIn) {
      console.log('👀 [Steady Rabbit] App focused. Auto-resuming attendance...');
      triggerAutoClockIn();
    }
  });
});

app.on('child-process-gone', (event, details) => {
  console.warn(`⚠️ [Steady Rabbit] Child process gone (${details?.type || 'unknown'}: ${details?.reason || 'unknown'}).`);
});

app.on('window-all-closed', () => {
  // Keep background tracking and system tray icon alive
});

app.on('before-quit', async () => {
  app.isQuitting = true;
  stopWindowWatcherProcess();
  stopTrackingLoop();
  if (!isUpdating && isClockedIn && token) {
    try {
      await triggerAutoClockOut('App closing / quit');
    } catch (e) {}
  }
});

process.on('SIGINT', async () => {
  console.log('🛑 [Steady Rabbit] SIGINT / Ctrl+C detected. Exiting gracefully...');
  app.isQuitting = true;
  stopWindowWatcherProcess();
  stopTrackingLoop();
  if (isClockedIn && token) {
    try {
      await triggerAutoClockOut('Terminal SIGINT / Ctrl+C');
    } catch (e) {}
  }
  process.exit(0);
});
