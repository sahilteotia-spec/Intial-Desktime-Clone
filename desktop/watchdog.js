/**
 * Steady Rabbit - Silent Watchdog Supervisor (Windows)
 * Automatically restarts Steady Rabbit if killed in Task Manager during work hours (09:00 - 20:00),
 * while respecting manual pauses and 30-minute private breaks.
 */

const { execSync, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Single-instance lock: Bind a local port (e.g. 52943) to guarantee only one watchdog runs
const LOCK_PORT = 52943;
const lockServer = http.createServer();
lockServer.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    // Another watchdog instance is already active
    process.exit(0);
  }
});
lockServer.listen(LOCK_PORT, '127.0.0.1');

// Locate userData config directory on Windows
const appData = process.env.APPDATA || (process.platform === 'darwin' ? process.env.HOME + '/Library/Application Support' : '/var/local');
const configPaths = [
  path.join(appData, 'steady_rabbit', 'steady_rabbit_config.json'),
  path.join(appData, 'Steady Rabbit', 'steady_rabbit_config.json'),
  path.join(__dirname, 'steady_rabbit_config.json'),
];

function readConfig() {
  for (const p of configPaths) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch (e) {}
    }
  }
  return null;
}

// Check if currently within Shift Hours (09:00 - 20:00) on Weekdays
function isShiftHours() {
  const now = new Date();
  const day = now.getDay();
  if (day === 0 || day === 6) return false; // Completely stopped on Saturdays and Sundays
  const currentHours = now.getHours() + now.getMinutes() / 60;
  return currentHours >= 9 && currentHours <= 20;
}

function isAppRunning() {
  try {
    const stdout = execSync('tasklist /NH', { encoding: 'utf8', windowsHide: true });
    const isPackagedRunning = stdout.includes('SR TRACK.exe') || stdout.includes('Steady Rabbit.exe');
    const isDevRunning = stdout.includes('electron.exe');
    return isPackagedRunning || isDevRunning;
  } catch (err) {
    return true; // Fail safe to avoid infinite restarts
  }
}

function showWindowsNotification(title, message) {
  try {
    const ps = `
      [void] [System.Reflection.Assembly]::LoadWithPartialName("System.Windows.Forms");
      $objNotifyIcon = New-Object System.Windows.Forms.NotifyIcon;
      $objNotifyIcon.Icon = [System.Drawing.SystemIcons]::Information;
      $objNotifyIcon.BalloonTipIcon = "Warning";
      $objNotifyIcon.BalloonTipTitle = "${title}";
      $objNotifyIcon.BalloonTipText = "${message}";
      $objNotifyIcon.Visible = $True;
      $objNotifyIcon.ShowBalloonTip(7000);
    `;
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
  } catch (e) {}
}

function launchApp() {
  console.log(`[Watchdog ${new Date().toLocaleTimeString()}] Steady Rabbit was terminated during shift hours! Reviving process...`);

  // Check installed location in %LOCALAPPDATA%/Programs/steady-rabbit or relative dist
  const localAppData = process.env.LOCALAPPDATA || '';
  const possibleExePaths = [
    path.join(localAppData, 'Programs', 'steady-rabbit', 'Steady Rabbit.exe'),
    path.join(localAppData, 'Programs', 'Steady Rabbit', 'Steady Rabbit.exe'),
    path.join(__dirname, 'dist', 'win-unpacked', 'Steady Rabbit.exe'),
    path.join(__dirname, '..', 'desktop', 'dist', 'win-unpacked', 'Steady Rabbit.exe'),
  ];

  let targetExe = possibleExePaths.find((p) => fs.existsSync(p));

  if (targetExe) {
    try {
      const child = spawn(targetExe, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      console.log(`[Watchdog] Resurrected: ${targetExe}`);
      showWindowsNotification(
        'Steady Rabbit Auto-Recovered',
        'The tracking app was closed unexpectedly. The background supervisor has restarted tracking so your work hours aren\'t lost.'
      );
    } catch (e) {
      console.error('[Watchdog] Failed to spawn exe:', e.message);
      showWindowsNotification(
        'Steady Rabbit Offline',
        'Could not restart the tracker automatically. Please open Steady Rabbit from your Start Menu to resume tracking.'
      );
    }
  } else {
    // Development fallback
    try {
      const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
      const child = spawn(npxCmd, ['electron', '.'], {
        cwd: __dirname,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      console.log('[Watchdog] Resurrected via electron dev runner.');
      showWindowsNotification(
        'Steady Rabbit Auto-Recovered',
        'The tracking app was closed unexpectedly. The background supervisor has restarted tracking.'
      );
    } catch (e) {
      console.error('[Watchdog] Fallback dev launch failed:', e.message);
    }
  }
}

console.log('🛡️ [Watchdog] Steady Rabbit Process Watchdog daemon started.');

// Heartbeat loop every 10 seconds
setInterval(() => {
  try {
    // 1. Shift hours check (09:00 - 20:00)
    if (!isShiftHours()) {
      return;
    }

    const config = readConfig();
    const todayDate = new Date().toDateString();

    // 2. If user is ADMIN, supervisor mode: do not force app
    if (config?.role === 'ADMIN') {
      return;
    }

    // 3. If user manually paused tracking today, respect their pause
    if (config?.userManuallyPausedDate === todayDate) {
      return;
    }

    // 4. If employee is on their 30-minute private break, respect their privacy
    if (config?.isOnBreak) {
      return;
    }

    // 5. Check if process is running
    if (!isAppRunning()) {
      launchApp();
    }
  } catch (err) {
    console.error('[Watchdog Error]', err.message);
  }
}, 10000);
