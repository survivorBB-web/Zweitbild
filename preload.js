const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pc', {
  key: (fresh) => ipcRenderer.invoke('key', fresh),
  mode: (mode, size) => ipcRenderer.invoke('mode', mode, size),
  relay: () => ipcRenderer.invoke('relay'),
  relayOn: () => ipcRenderer.invoke('relay-on'),
  setRelay: (values) => ipcRenderer.invoke('relay-set', values),
  openCloudflare: () => ipcRenderer.send('relay-open'),
  viewers: (n) => ipcRenderer.send('viewers', n),
  setClip: (text) => ipcRenderer.send('clip', text),
  copyLink: (text) => ipcRenderer.send('copy-link', text),
  onClip: (fn) => ipcRenderer.on('clip', (_e, text) => fn(text)),
});
