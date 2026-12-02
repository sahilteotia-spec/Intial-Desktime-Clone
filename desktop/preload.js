const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getInitialSession: () => ipcRenderer.sendSync('session:get-initial'),
  logout: () => ipcRenderer.send('session:logout'),
  syncSession: (token, isClockedIn, role, isManualAction, isOnBreak, refreshToken, user) =>
    ipcRenderer.send('session:sync', { token, isClockedIn, role, isManualAction, isOnBreak, refreshToken, user }),
  syncBreak: (isOnBreak, durationMinutes) => ipcRenderer.send('break:sync', { isOnBreak, durationMinutes }),
  updateTrayInfo: (info) => ipcRenderer.send('tray:update', info),
  onAutoClockIn: (callback) => {
    ipcRenderer.removeAllListeners('timer:auto-clockin');
    ipcRenderer.on('timer:auto-clockin', callback);
  },
  onAutoClockOut: (callback) => {
    ipcRenderer.removeAllListeners('timer:auto-clockout');
    ipcRenderer.on('timer:auto-clockout', callback);
  },
  onStartBreak: (callback) => {
    ipcRenderer.removeAllListeners('timer:start-break');
    ipcRenderer.on('timer:start-break', (event, durationMinutes) => callback(durationMinutes));
  },
  onEndBreak: (callback) => {
    ipcRenderer.removeAllListeners('timer:end-break');
    ipcRenderer.on('timer:end-break', callback);
  },
  onSystemIdleState: (callback) => {
    ipcRenderer.removeAllListeners('system:idle-state');
    ipcRenderer.on('system:idle-state', (event, data) => callback(data));
  },
  showNotification: (title, body) => ipcRenderer.send('notify:show', { title, body }),
  onTokenRefreshed: (callback) => {
    ipcRenderer.removeAllListeners('session:token-refreshed');
    ipcRenderer.on('session:token-refreshed', (event, data) => callback(data));
  },
  reloadApp: () => ipcRenderer.send('app:reload'),
  getAppVersion: () => ipcRenderer.sendSync('app:get-version'),
  installUpdate: (targetVersion) => ipcRenderer.send('app:install-update', { targetVersion }),
});
