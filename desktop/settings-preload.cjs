const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('settings', {
  load: () => ipcRenderer.invoke('settings:load'),
  setup: (target) => ipcRenderer.invoke('settings:setup-worker', target),
  onSetupProgress: (listener) => { ipcRenderer.on('settings:setup-progress', (_event, message) => listener(message)); },
  save: (values) => ipcRenderer.invoke('settings:save', values),
});
