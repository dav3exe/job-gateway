const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('h0', {
  onStatus: (fn) => ipcRenderer.on('status', (_e, report) => fn(report)),
  openData: () => ipcRenderer.invoke('open-data'),
});
