const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('settings', {
  load: () => ipcRenderer.invoke('settings:load'),
  setup: () => ipcRenderer.invoke('settings:setup-worker'),
  save: (values) => ipcRenderer.invoke('settings:save', values),
});
