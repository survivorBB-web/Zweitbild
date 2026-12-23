const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pc', {
  key: (fresh) => ipcRenderer.invoke('key', fresh),
  mode: (mode, size) => ipcRenderer.invoke('mode', mode, size),
  nudge: () => ipcRenderer.send('nudge'),
  relay: () => ipcRenderer.invoke('relay'),
  relayOn: () => ipcRenderer.invoke('relay-on'),
  setRelay: (values) => ipcRenderer.invoke('relay-set', values),
  usage: (bytes) => ipcRenderer.invoke('usage', bytes),
  openCloudflare: () => ipcRenderer.send('relay-open'),
  viewers: (n) => ipcRenderer.send('viewers', n),
  setClip: (text) => ipcRenderer.send('clip', text),
  onClip: (fn) => ipcRenderer.on('clip', (_e, text) => fn(text)),
});
