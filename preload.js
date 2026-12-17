// Gives the page a small, fixed API to the low-latency (ASIO) audio engine. Nothing else from Electron is exposed.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lowLatency', {
  list: () => ipcRenderer.invoke('ll:list'),
  start: opts => ipcRenderer.invoke('ll:start', opts),
  stop: () => ipcRenderer.invoke('ll:stop'),
  params: p => ipcRenderer.send('ll:params', p),
  onEvent: cb => {
    const h = (_e, m) => cb(m);
    ipcRenderer.on('ll:event', h);
    return () => ipcRenderer.removeListener('ll:event', h);
  },
});
