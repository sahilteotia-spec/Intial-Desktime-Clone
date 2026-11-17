const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  syncSession: (token, isClockedIn, role, isManualAction, isOnBreak) =>
    ipcRenderer.send('session:sync', { token, isClockedIn, role, isManualAction, isOnBreak }),
  syncBreak: (isOnBreak) => ipcRenderer.send('break:sync', { isOnBreak }),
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
    ipcRenderer.on('timer:start-break', callback);
  },
  onEndBreak: (callback) => {
    ipcRenderer.removeAllListeners('timer:end-break');
    ipcRenderer.on('timer:end-break', callback);
  },
  showNotification: (title, body) => ipcRenderer.send('notify:show', { title, body }),
});
