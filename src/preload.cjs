'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// The renderer gets snapshots and controls, never the API key or Node.
contextBridge.exposeInMainWorld('slackwater', {
  hasKey: () => ipcRenderer.invoke('slackwater:has-key'),
  pickClip: () => ipcRenderer.invoke('slackwater:pick-clip'),
  start: (opts) => ipcRenderer.invoke('slackwater:start', opts),
  stop: () => ipcRenderer.invoke('slackwater:stop'),
  onSnapshot: (fn) => ipcRenderer.on('slackwater:snapshot', (_e, snap) => fn(snap)),
  onStatus: (fn) => ipcRenderer.on('slackwater:status', (_e, s) => fn(s)),
  onValidation: (fn) => ipcRenderer.on('slackwater:validation', (_e, v) => fn(v)),
  onError: (fn) => ipcRenderer.on('slackwater:error', (_e, err) => fn(err)),
});
