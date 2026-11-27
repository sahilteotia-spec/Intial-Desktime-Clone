/**
 * SR TRACK - Silent Watchdog Supervisor (Windows)
 * Automatically and immediately relaunches SR TRACK if killed in Task Manager,
 * while strictly respecting manual user pauses and 30-minute private breaks.
 */

const { execSync, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Single-instance lock: Bind a local port (52943) to guarantee only one watchdog runs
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
  path.join(appData, 'sr-track', 'steady_rabbit_config.json'),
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

function isWeekend() {
  const day = new Date().getDay();
  return day === 0 || day === 6; // Saturday (6) & Sunday (0)
}

function isAppRunning() {
  try {
    const stdout = execSync('tasklist /FI "IMAGENAME eq SR TRACK.exe" /NH', { encoding: 'utf8', windowsHide: true });
    return (
      stdout.includes('SR TRACK.exe') ||
      stdout.includes('Steady Rabbit.exe') ||
      stdout.includes('electron.exe')
    );
  } catch (err) {
    return true; // Fail-safe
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
      $objNotifyIcon.ShowBalloonTip(5000);
    `;
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
  } catch (e) {}
}

let lastLaunchAttempt = 0;

function launchApp() {
  const now = Date.now();
  if (now - lastLaunchAttempt < 3000) return; // Prevent thrashing within 3s
  lastLaunchAttempt = now;

  console.log(`[Watchdog ${new Date().toLocaleTimeString()}] SR TRACK was terminated! Reviving process forcefully...`);

  const localAppData = process.env.LOCALAPPDATA || '';
  const possibleExePaths = [
    path.join(localAppData, 'Programs', 'sr-track', 'SR TRACK.exe'),
    path.join(localAppData, 'Programs', 'steady-rabbit', 'Steady Rabbit.exe'),
    path.join(__dirname, 'dist', 'win-unpacked', 'SR TRACK.exe'),
    path.join(__dirname, '..', 'desktop', 'dist', 'win-unpacked', 'SR TRACK.exe'),
    path.join(__dirname, 'SR TRACK.exe'),
    'C:\\Users\\Sahil\\AppData\\Local\\Programs\\sr-track\\SR TRACK.exe',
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
        'SR TRACK Auto-Recovered',
        'The tracking app was closed unexpectedly. The background supervisor has restarted tracking so your work hours are not lost.'
      );
    } catch (e) {
      console.error('[Watchdog] Failed to spawn exe:', e.message);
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
    } catch (e) {
      console.error('[Watchdog] Fallback dev launch failed:', e.message);
    }
  }
}

console.log('🛡️ [Watchdog] SR TRACK Process Watchdog supervisor started.');

// Rapid supervisor loop every 3 seconds
setInterval(() => {
  try {
    // 1. Weekend pause (Sat & Sun completely stopped)
    if (isWeekend()) {
      return;
    }

    const config = readConfig();
    const todayDate = new Date().toDateString();

    // 2. If user manually paused tracking today via app UI/tray, respect their pause
    if (config?.userManuallyPausedDate === todayDate) {
      return;
    }

    // 4. If employee is on their 30-minute private break, respect their privacy
    if (config?.isOnBreak) {
      return;
    }

    // 5. If process was killed / closed, forcefully restart it immediately!
    if (!isAppRunning()) {
      launchApp();
    }
  } catch (err) {
    console.error('[Watchdog Error]', err.message);
  }
}, 30000);
