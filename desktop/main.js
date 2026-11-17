const { app, BrowserWindow, ipcMain, Tray, Menu, desktopCapturer, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

// Disable hardware acceleration to eliminate black screen bugs on Windows
app.disableHardwareAcceleration();

// Enforce single instance - strictly prevent duplicate app processes and multiple tray icons
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.log('⚠️ [Steady Rabbit] Another instance is already running. Exiting duplicate...');
  app.quit();
  process.exit(0);
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

const PUBLIC_SERVER_URL = 'https://steadyrabbit.duckdns.org';
const API_BASE = app.isPackaged ? PUBLIC_SERVER_URL : (process.env.API_BASE || 'http://localhost:5000');
const WEB_URL = app.isPackaged ? PUBLIC_SERVER_URL : (process.env.WEB_URL || 'http://localhost:5173');

let mainWindow = null;
let tray = null;
let token = null;
let userRole = 'EMPLOYEE';
let isClockedIn = false;
let userManuallyPaused = false;
let isOnBreak = false;
let trackingInterval = null;
let offlineLogQueue = [];

// Persistent local config path for session token and auto-login
const configPath = path.join(app.getPath('userData'), 'steady_rabbit_config.json');

// Desktop Native Notification Utility
function showDesktopNotification(title, body) {
  try {
    const { Notification } = require('electron');
    if (Notification.isSupported()) {
      new Notification({
        title: title || 'SR TRACK',
        body: body || '',
        icon: path.join(__dirname, 'assets', 'icon.png'),
      }).show();
    }
  } catch (e) {
    console.warn('Failed to display native notification:', e.message);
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
      if (data && data.token) {
        token = data.token;
        userRole = data.role || 'EMPLOYEE';
        const todayDate = new Date().toDateString();
        userManuallyPaused = data.userManuallyPausedDate === todayDate;
        isOnBreak = !!data.isOnBreak;
        console.log(`🔑 [Steady Rabbit] Stored authentication session restored (Role: ${userRole}, userManuallyPaused: ${userManuallyPaused}, isOnBreak: ${isOnBreak}).`);
      }
    }
  } catch (err) {
    console.warn('Failed to read stored session config:', err.message);
  }
}

function saveStoredSession(newToken, newRole = 'EMPLOYEE') {
  try {
    const todayDate = new Date().toDateString();
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        token: newToken,
        role: newRole,
        userManuallyPausedDate: userManuallyPaused ? todayDate : null,
        isOnBreak,
        savedAt: new Date().toISOString(),
      }),
      'utf8'
    );
  } catch (err) {
    console.warn('Failed to save session config:', err.message);
  }
}

function setUserManuallyPaused(paused) {
  userManuallyPaused = paused;
  if (token) {
    saveStoredSession(token, userRole);
  }
}

function clearStoredSession() {
  try {
    if (fs.existsSync(configPath)) {
      fs.unlinkSync(configPath);
    }
  } catch (err) {}
}

// Active window tracking script path (Windows)
const activeWindowPs1 = path.join(__dirname, 'active_window.ps1');

// Ensure active_window.ps1 exists on Windows
if (process.platform === 'win32' && !fs.existsSync(activeWindowPs1)) {
  const psScript = `
$sig = @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
'@
if (-not ([System.Management.Automation.PSTypeName]'Win32ActiveWindow').Type) {
    Add-Type -MemberDefinition $sig -Name "Win32ActiveWindow" -Namespace "Win32Functions"
}
$hwnd = [Win32Functions.Win32ActiveWindow]::GetForegroundWindow()
$title = New-Object System.Text.StringBuilder 256
[Win32Functions.Win32ActiveWindow]::GetWindowText($hwnd, $title, 256) | Out-Null
$title.ToString()
`;
  fs.writeFileSync(activeWindowPs1, psScript.trim(), 'utf8');
}

// Cross-Platform Active Window Title Extractor (Windows & macOS)
function getActiveWindowTitle() {
  try {
    if (process.platform === 'win32') {
      const output = execSync(`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${activeWindowPs1}"`, {
        encoding: 'utf8',
        timeout: 3000,
      });
      return output.trim();
    } else if (process.platform === 'darwin') {
      // macOS: Use osascript (AppleScript) to read frontmost application and window title
      const script = `
        tell application "System Events"
          set frontApp to first application process whose frontmost is true
          set frontAppName to name of frontApp
          set windowTitle to ""
          try
            tell frontApp to set windowTitle to name of front window
          end try
          return frontAppName & " - " & windowTitle
        end tell
      `;
      const output = execSync(`osascript -e '${script.replace(/\n/g, ' ')}'`, { encoding: 'utf8', timeout: 3000 });
      return output.trim();
    }
  } catch (err) {
    return '';
  }
  return '';
}

function parseAppDetails(title) {
  let appName = 'Desktop Application';
  let category = 'NEUTRAL';

  if (!title) {
    return { appName: 'Idle', category: 'NEUTRAL' };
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

  const currentTitle = getActiveWindowTitle();
  if (isSensitiveWindow(currentTitle)) {
    console.log(`🛡️ [Steady Rabbit Security Shield] Sensitive window detected ("${currentTitle}"). Skipping screenshot capture.`);
    return;
  }

  try {
    console.log('📸 [Steady Rabbit] Capturing system screenshot...');
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1280, height: 720 },
    });

    if (sources.length === 0) {
      console.warn('No screens found to capture.');
      return;
    }

    const imgBuffer = sources[0].thumbnail.toPNG();
    const appInfo = parseAppDetails(currentTitle);
    const appName = appInfo.appName || 'Desktop Application';

    const boundary = '----WebKitFormBoundarySteadyRabbit' + Math.random().toString(36).substring(2);
    const header = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="screenshot"; filename="screenshot.png"\r\n` +
      `Content-Type: image/png\r\n\r\n`
    );
    const appField = Buffer.from(
      `\r\n--${boundary}\r\n` +
      `Content-Disposition: form-data; name="appName"\r\n\r\n` +
      `${appName}`
    );
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
    const bodyBuffer = Buffer.concat([header, imgBuffer, appField, footer]);

    const uploadRes = await fetch(`${API_BASE}/api/time/screenshots`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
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
  screenshotTickCounter = 0;

  // Capture screenshot instantly on clock in
  captureAndUploadScreenshot();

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

      // Instant Lock Detection on Windows (freeze on Win+L immediately)
      try {
        const idleState = powerMonitor.getSystemIdleState(1);
        const title = getActiveWindowTitle();
        const isScreenLocked =
          idleState === 'locked' ||
          title === 'Windows Default Lock Screen' ||
          title === 'LogonUI' ||
          title === 'Windows Logon User Interface Host';

        if (isScreenLocked) {
          console.log('🔒 [Steady Rabbit] Instant Lock Detected. Auto-pausing attendance immediately...');
          triggerAutoClockOut('Workstation locked');
          return;
        }
      } catch (e) {}

      // Evening Passive Time safeguard: auto-pause after 15 minutes (900s) of inactivity outside core shift hours
      if (!isShiftActive()) {
        try {
          const idleSec = powerMonitor.getSystemIdleTime();
          if (idleSec >= 900) {
            console.log(`🌙 [Passive Time] Auto-pausing attendance due to ${idleSec}s of inactivity outside core shift.`);
            triggerAutoClockOut('Inactivity during evening passive time');
            showDesktopNotification('Steady Rabbit (Passive Time)', 'Attendance paused due to 15 minutes of inactivity outside core shift.');
            return;
          }
        } catch (e) {}
      }

      const title = getActiveWindowTitle();
      const { appName, category } = parseAppDetails(title);

      console.log(`[Active Window] App: ${appName} | Category: ${category} | Title: "${title}"`);

      // Queue log locally
      const currentLog = {
        appName,
        windowTitle: title,
        url: '',
        duration: 10, // 10 second log intervals
        category,
        timestamp: new Date().toISOString(),
      };
      offlineLogQueue.push(currentLog);

      // Submit activity logs with offline queue buffer resilience
      try {
        const logsToSend = [...offlineLogQueue];
        const logRes = await fetch(`${API_BASE}/api/time/log-activities`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ logs: logsToSend }),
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
async function triggerAutoClockIn() {
  if (isWeekend()) {
    console.log('🛑 [Steady Rabbit] Saturday / Sunday weekend detected. Auto clock-in is completely stopped.');
    return;
  }
  if (!token || isClockedIn) return;
  try {
    console.log('⚡ [Steady Rabbit] Triggering Automatic Clock-In...');
    const res = await fetch(`${API_BASE}/api/time/clock-in`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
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
  if (!token || !isClockedIn) return;
  try {
    console.log(`⏸️ [Steady Rabbit] Triggering Automatic Pause/Clock-Out (${reason})...`);
    const res = await fetch(`${API_BASE}/api/time/clock-out`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
    });
    if (res.ok) {
      isClockedIn = false;
      stopTrackingLoop();
      updateTrayStatus();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('timer:auto-clockout');
      }
      console.log(`✅ [Steady Rabbit] Auto Clock-Out successful (${reason}).`);
    }
  } catch (err) {
    console.error('Auto Clock-Out failed:', err.message);
  }
}

// Window creation
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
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

  mainWindow.loadURL(WEB_URL);

  mainWindow.webContents.on('did-fail-load', () => {
    console.warn(`⚠️ [Steady Rabbit] Failed to load ${WEB_URL}, retrying in 2 seconds...`);
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(WEB_URL);
      }
    }, 2000);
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

function updateTrayStatus() {
  if (!tray) return;

  const total = currentTrayInfo.totalSeconds || (currentTrayInfo.workSeconds + (currentTrayInfo.idleSeconds || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const timeFormatted = `${hrs}h ${mins.toString().padStart(2, '0')}m`;

  const workHrs = Math.floor(currentTrayInfo.workSeconds / 3600);
  const workMins = Math.floor((currentTrayInfo.workSeconds % 3600) / 60);

  let statusText = 'Paused ⏸️';
  if (isOnBreak) {
    statusText = 'On 30m Break ☕';
  } else if (isClockedIn) {
    statusText = currentTrayInfo.isIdle ? 'Idle / Break 🟡' : 'Active 🟢';
  }

  // Windows Hover Tooltip: Matches dashboard timer exactly!
  const tooltip = `Steady Rabbit (${statusText})\n⏱️ Tracked Today: ${timeFormatted}\n💼 Active: ${workHrs}h ${workMins}m | 📁 ${currentTrayInfo.projectName}`;
  try {
    tray.setToolTip(tooltip);
  } catch (e) {}

  // Context menu on right click with live stats, controls and quick access
  const menuItems = [
    { label: `Steady Rabbit • ${statusText}`, enabled: false },
    { label: `⏱️ Tracked Today: ${hrs}h ${mins}m ${secs}s`, enabled: false },
    { label: `💼 Active Work Time: ${workHrs}h ${workMins}m`, enabled: false },
    { label: `📁 Project: ${currentTrayInfo.projectName}`, enabled: false },
    { type: 'separator' },
  ];

  if (isOnBreak) {
    menuItems.push({
      label: '☕ Private Break Active (30m)',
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
    if (isClockedIn) {
      menuItems.push({
        label: '⏸️ Stop / Pause Tracking',
        click: async () => {
          console.log('⏸️ [Tray] User clicked Pause / Stop Tracking from system tray.');
          setUserManuallyPaused(true);
          await triggerAutoClockOut('User clicked Pause from System Tray');
          updateTrayStatus();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('timer:auto-clockout');
          }
        },
      });
    } else {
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

    menuItems.push({
      label: '☕ Take Short Break (30m)',
      click: () => {
        console.log('☕ [Tray] User clicked Take Short Break from system tray.');
        isOnBreak = true;
        if (token) saveStoredSession(token, userRole);
        updateTrayStatus();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('timer:start-break');
        }
      },
    });
  }

  menuItems.push({ type: 'separator' });
  menuItems.push({
    label: 'Open Dashboard',
    click: () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    },
  });

  try {
    tray.setContextMenu(Menu.buildFromTemplate(menuItems));
  } catch (e) {}
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const hasIcon = fs.existsSync(iconPath);

  tray = new Tray(hasIcon ? iconPath : path.join(__dirname, 'preload.js'));
  updateTrayStatus();

  tray.on('double-click', () => {
    if (mainWindow) {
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

// IPC Action to sync session from React Context
ipcMain.on('session:sync', async (event, data) => {
  const previousToken = token;
  const previousClockInState = isClockedIn;

  token = data.token;
  userRole = data.role || 'EMPLOYEE';
  isClockedIn = data.isClockedIn;
  if (data.isOnBreak !== undefined) {
    isOnBreak = !!data.isOnBreak;
  }

  // Track if this change was triggered manually by the user
  if (data.isManualAction === true) {
    setUserManuallyPaused(!isClockedIn);
    console.log(`👤 [Steady Rabbit] User manual action updated. userManuallyPaused = ${userManuallyPaused}`);
  }

  if (token) {
    saveStoredSession(token, userRole);
  }

  // If user is an ADMIN, supervisor mode: disable all tracking and screenshots
  if (userRole === 'ADMIN') {
    console.log('👑 [Steady Rabbit] Admin session active. Tracking and screenshots disabled for Admin.');
    stopTrackingLoop();
    isClockedIn = false;
    return;
  }

  if (isClockedIn && token && !isOnBreak) {
    if (!trackingInterval || previousToken !== token || previousClockInState !== isClockedIn) {
      startTrackingLoop();
    }
  } else {
    stopTrackingLoop();
  }
});

// Dedicated IPC Action to sync 30m Break state
ipcMain.on('break:sync', (event, data) => {
  isOnBreak = !!data?.isOnBreak;
  console.log(`☕ [Steady Rabbit] Break state synced: isOnBreak = ${isOnBreak}`);
  if (token) {
    saveStoredSession(token, userRole);
  }
  if (isOnBreak) {
    stopTrackingLoop();
  } else if (isClockedIn && token) {
    startTrackingLoop();
  }
});

// Silent Background Watchdog Supervisor (Windows)
function startWatchdogProcess() {
  if (process.platform !== 'win32') return;
  try {
    const watchdogScript = path.join(__dirname, 'watchdog.js');
    if (!fs.existsSync(watchdogScript)) return;

    const { spawn } = require('child_process');
    const child = spawn(process.execPath, [watchdogScript], {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true,
    });
    child.unref();
    console.log('🛡️ [Steady Rabbit] Watchdog supervisor active in background.');
  } catch (err) {
    console.warn('Could not launch watchdog process:', err.message);
  }
}

// App lifecycle hooks
app.whenReady().then(async () => {
  // 1. Auto-Start on Windows & macOS Boot
  app.setLoginItemSettings({
    openAtLogin: true,
    openAsHidden: true, // starts minimized in tray
  });

  // 2. Launch Silent Watchdog Supervisor
  startWatchdogProcess();

  // 3. Load any remembered session token
  loadStoredSession();

  // 3. Disable default top menu bar
  Menu.setApplicationMenu(null);

  // 4. Fetch dynamic tracking settings
  await fetchTrackingSettings();
  setInterval(fetchTrackingSettings, 5 * 60 * 1000); // refresh every 5m

  // 5. Power & Sleep Monitor (Cross-Platform Windows + macOS)
  powerMonitor.on('suspend', () => {
    console.log('💤 [PowerMonitor] Laptop suspended / lid closed. Auto-pausing attendance...');
    triggerAutoClockOut('Laptop lid closed / Sleep');
  });

  powerMonitor.on('resume', async () => {
    console.log('☀️ [PowerMonitor] Laptop resumed / lid opened. Checking auto-attendance resume...');
    await fetchTrackingSettings();
    if (!isWeekend() && userRole !== 'ADMIN' && !userManuallyPaused) {
      triggerAutoClockIn();
    }
  });

  powerMonitor.on('lock-screen', () => {
    console.log('🔒 [PowerMonitor] Screen locked (Win+L). Auto-pausing tracking instantly...');
    triggerAutoClockOut('Screen locked');
  });

  powerMonitor.on('unlock-screen', async () => {
    console.log('🔓 [PowerMonitor] Screen unlocked. Resuming tracking...');
    await fetchTrackingSettings();
    if (!isWeekend() && userRole !== 'ADMIN' && !userManuallyPaused) {
      triggerAutoClockIn();
    }
  });

  createWindow();
  createTray();

  // 6. If we have a saved token, employee role, weekday, and not manually paused, auto-start attendance
  if (!isWeekend() && token && userRole !== 'ADMIN' && !userManuallyPaused) {
    triggerAutoClockIn();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('browser-window-focus', async () => {
    if (!isWeekend() && token && userRole !== 'ADMIN' && !userManuallyPaused && !isOnBreak && !isClockedIn) {
      console.log('👀 [Steady Rabbit] App focused. Auto-resuming attendance...');
      triggerAutoClockIn();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  app.isQuitting = true;
  stopTrackingLoop();
  if (isClockedIn && token) {
    try {
      await triggerAutoClockOut('App closing / quit');
    } catch (e) {}
  }
});

process.on('SIGINT', async () => {
  console.log('🛑 [Steady Rabbit] SIGINT / Ctrl+C detected. Exiting gracefully...');
  app.isQuitting = true;
  stopTrackingLoop();
  if (isClockedIn && token) {
    try {
      await triggerAutoClockOut('Terminal SIGINT / Ctrl+C');
    } catch (e) {}
  }
  process.exit(0);
});
