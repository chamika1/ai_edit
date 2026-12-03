const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktopEditor', {
  chooseMedia: () => ipcRenderer.invoke('editor:choose-media'),
  importDroppedFile: (file) => ipcRenderer.invoke('editor:import-file', webUtils.getPathForFile(file)),
  settings: () => ipcRenderer.invoke('editor:settings'),
  loadProject: () => ipcRenderer.invoke('editor:project-load'),
  saveProject: (json) => ipcRenderer.invoke('editor:project-save', json),
});
