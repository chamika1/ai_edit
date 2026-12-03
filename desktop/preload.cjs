const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('desktopEditor', {
  chooseMedia: () => ipcRenderer.invoke('editor:choose-media'),
  importDroppedFile: (file) => ipcRenderer.invoke('editor:import-file', webUtils.getPathForFile(file)),
  settings: () => ipcRenderer.invoke('editor:settings'),
  exportFolder: () => ipcRenderer.invoke('editor:export-folder'),
  chooseExportFolder: () => ipcRenderer.invoke('editor:choose-export-folder'),
  chooseExportFile: (format) => ipcRenderer.invoke('editor:choose-export-file', format),
  writeExport: (selection, download) => ipcRenderer.invoke('editor:write-export', selection, download),
  loadProject: () => ipcRenderer.invoke('editor:project-load'),
  saveProject: (json) => ipcRenderer.invoke('editor:project-save', json),
});
