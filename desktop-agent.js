const { execSync } = require('child_process');

const API_BASE = 'http://localhost:5000';
let token = null;

// PowerShell script to get foreground window title
const psCommand = `
Add-Type @"
  using System;
  using System.Runtime.InteropServices;
  public class Win32 {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
  }
"@
$hwnd = [Win32]::GetForegroundWindow()
$title = New-Object System.Text.StringBuilder 256
[Win32]::GetWindowText($hwnd, $title, 256) | Out-Null
$title.ToString()
`;

function getActiveWindowTitle() {
  try {
    const output = execSync(`powershell -Command "${psCommand.replace(/\n/g, ' ')}"`, { encoding: 'utf8' });
    return output.trim();
  } catch (err) {
    return 'Unknown';
  }
}

function parseAppDetails(title) {
  let appName = 'Other Application';
  let category = 'NEUTRAL';

  if (!title) {
    return { appName: 'Idle', category: 'NEUTRAL' };
  }

  const lowercaseTitle = title.toLowerCase();

  if (lowercaseTitle.includes('visual studio code') || lowercaseTitle.includes('code') || lowercaseTitle.includes('vscode')) {
    appName = 'VS Code';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('youtube') || lowercaseTitle.includes('netflix') || lowercaseTitle.includes('facebook') || lowercaseTitle.includes('instagram')) {
    appName = 'Social Media / Entertainment';
    category = 'UNPRODUCTIVE';
  } else if (lowercaseTitle.includes('chrome') || lowercaseTitle.includes('edge') || lowercaseTitle.includes('firefox')) {
    appName = 'Web Browser';
    category = 'NEUTRAL';
  } else if (lowercaseTitle.includes('slack') || lowercaseTitle.includes('teams') || lowercaseTitle.includes('discord')) {
    appName = 'Collaboration / Chat';
    category = 'PRODUCTIVE';
  } else if (lowercaseTitle.includes('cmd') || lowercaseTitle.includes('powershell') || lowercaseTitle.includes('terminal')) {
    appName = 'Terminal Console';
    category = 'PRODUCTIVE';
  }

  return { appName, category };
}

async function login(email, password) {
  try {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, rememberMe: true })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Login failed');
    }
    token = data.accessToken;
    console.log(`Successfully authenticated as ${data.user.firstName} ${data.user.lastName}!`);
  } catch (err) {
    console.error('Authentication failed:', err.message);
    process.exit(1);
  }
}

async function startAgent() {
  const email = process.argv[2];
  const password = process.argv[3];

  if (!email || !password) {
    console.log('\n❌ Missing credentials!');
    console.log('Usage: node desktop-agent.js <your-email> <your-password>\n');
    process.exit(1);
  }

  console.log('Connecting to local DeskTime server...');
  await login(email, password);

  console.log('\n🚀 DeskTime Desktop Agent is active and tracking your active app! Press Ctrl+C to stop.');
  
  // Track every 10 seconds
  setInterval(async () => {
    const title = getActiveWindowTitle();
    const { appName, category } = parseAppDetails(title);
    
    console.log(`[Active App] Window: "${title}" | App: ${appName} (${category})`);

    try {
      const res = await fetch(`${API_BASE}/api/time/log-activities`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          logs: [
            {
              appName,
              windowTitle: title,
              url: '',
              duration: 10, // 10 seconds log duration
              category,
              timestamp: new Date().toISOString()
            }
          ]
        })
      });

      if (!res.ok) {
        console.warn('Failed to submit log to server:', res.statusText);
      }
    } catch (err) {
      console.warn('Network error reporting logs:', err.message);
    }
  }, 10000);
}

startAgent();
