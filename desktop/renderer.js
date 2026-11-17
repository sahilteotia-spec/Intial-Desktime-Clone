// HTML View Elements
const loginView = document.getElementById('login-view');
const dashboardView = document.getElementById('dashboard-view');

// Login Form Elements
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const loginBtn = document.getElementById('login-btn');
const errorMessage = document.getElementById('error-message');

// Dashboard Elements
const timerDisplay = document.getElementById('timer-display');
const statusBadge = document.getElementById('status-badge');
const statusText = document.getElementById('status-text');
const clockBtn = document.getElementById('clock-btn');
const activeAppContainer = document.getElementById('active-app-container');
const activeAppTitle = document.getElementById('active-app-title');
const activeAppCategory = document.getElementById('active-app-category');

// Footer Elements
const avatar = document.getElementById('avatar');
const userDisplayName = document.getElementById('user-display-name');
const logoutBtn = document.getElementById('logout-btn');

// Local Tracking State
let isClockedIn = false;
let workSeconds = 0;
let clockInterval = null;

// Format seconds into HH:MM:SS
function formatTime(totalSecs) {
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

// Timer loops
function startTimer() {
  if (clockInterval) clearInterval(clockInterval);
  
  clockInterval = setInterval(() => {
    workSeconds++;
    timerDisplay.textContent = formatTime(workSeconds);
  }, 1000);
}

function stopTimer() {
  if (clockInterval) {
    clearInterval(clockInterval);
    clockInterval = null;
  }
}

// Update views and indicators
function updateDashboardState(status) {
  isClockedIn = status.isClockedIn;
  
  if (isClockedIn) {
    // Clocked In State
    statusBadge.className = 'status-badge tracking';
    statusText.textContent = 'Tracking Active';
    clockBtn.textContent = '⏸️ Stop / Pause Tracking';
    clockBtn.className = 'btn btn-red';
    activeAppContainer.style.visibility = 'visible';
    startTimer();
  } else {
    // Clocked Out State
    statusBadge.className = 'status-badge clocked-out';
    statusText.textContent = 'Paused / Stopped';
    clockBtn.textContent = '▶️ Resume / Start Tracking';
    clockBtn.className = 'btn';
    activeAppContainer.style.visibility = 'hidden';
    activeAppTitle.textContent = '-';
    activeAppCategory.textContent = '';
    stopTimer();
  }
}

function showDashboard(user, statusData) {
  loginView.classList.remove('active');
  dashboardView.classList.add('active');
  
  // Set User Details
  userDisplayName.textContent = `${user.firstName} ${user.lastName}`;
  avatar.textContent = `${user.firstName[0]}${user.lastName[0]}`;
  
  workSeconds = statusData.todayTrackedSec || 0;
  timerDisplay.textContent = formatTime(workSeconds);
  
  updateDashboardState({ isClockedIn: statusData.isClockedIn });
}

function showLogin() {
  dashboardView.classList.remove('active');
  loginView.classList.add('active');
  stopTimer();
}

// Action Button Listeners
loginBtn.addEventListener('click', async () => {
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  
  if (!email || !password) {
    errorMessage.textContent = 'Please enter email and password';
    errorMessage.style.display = 'block';
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = 'Logging in...';
  errorMessage.style.display = 'none';

  const res = await window.electronAPI.login(email, password);
  
  loginBtn.disabled = false;
  loginBtn.textContent = 'Log In';

  if (res.success) {
    showDashboard(res.user, res);
  } else {
    errorMessage.textContent = res.error || 'Authentication failed';
    errorMessage.style.display = 'block';
  }
});

clockBtn.addEventListener('click', async () => {
  clockBtn.disabled = true;
  
  // Fetch mock desktop coordinates (New Delhi) or use native geolocation in main
  const coords = { latitude: 28.6139, longitude: 77.2090 };
  
  if (isClockedIn) {
    // Clock Out
    const res = await window.electronAPI.clockOut(coords);
    if (res.success) {
      workSeconds = res.todayTrackedSec || workSeconds;
      timerDisplay.textContent = formatTime(workSeconds);
      updateDashboardState({ isClockedIn: false });
    } else {
      alert('Clock out failed: ' + res.error);
    }
  } else {
    // Clock In
    const res = await window.electronAPI.clockIn(coords);
    if (res.success) {
      workSeconds = res.data.todayTrackedSec || 0;
      updateDashboardState({ isClockedIn: true });
    } else {
      alert('Clock in failed: ' + res.error);
    }
  }
  
  clockBtn.disabled = false;
});

logoutBtn.addEventListener('click', async () => {
  const res = await window.electronAPI.logout();
  if (res.success) {
    showLogin();
  }
});

// Listen to System Tray status updates
window.electronAPI.onStatusChange((data) => {
  if (data.user) {
    updateDashboardState({ isClockedIn: data.isClockedIn });
  } else {
    showLogin();
  }
});

// Listen to Active Application Window Ticks from Main Process powershell loop
window.electronAPI.onTrackingTick((data) => {
  activeAppTitle.textContent = data.windowTitle || 'Idle / Desktop';
  activeAppCategory.textContent = data.category || 'NEUTRAL';
  if (data.category === 'PRODUCTIVE') {
    activeAppCategory.style.color = '#3ca95a';
  } else if (data.category === 'UNPRODUCTIVE') {
    activeAppCategory.style.color = '#ea5455';
  } else {
    activeAppCategory.style.color = '#8c9ba5';
  }
});

// Self-initialization checking on startup
async function init() {
  const res = await window.electronAPI.getStatus();
  if (res.user) {
    showDashboard(res.user, res);
  } else {
    showLogin();
  }
}

init();
