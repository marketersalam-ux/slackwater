'use strict';
const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { SmartSpectraAdapter } = require('./sdk/adapter.cjs');

/* Minimal .env loader: KEY=value lines, no dependency, no logging. */
function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  try {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no .env: simulated mode still works */ }
}
loadEnv();

let win = null;
let adapter = null;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640,
    backgroundColor: '#0b1622',
    title: 'Slackwater — load the ship before the tide turns',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', async () => { win = null; if (adapter) await adapter.stop(); });
}

app.whenReady().then(() => {
  // Camera only, only for our own bundled page. The SDK opens the camera
  // in this process; the renderer never gets media permissions.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    callback(permission === 'media' && url.startsWith('file://'));
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', async () => {
  if (adapter) await adapter.stop();
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('slackwater:has-key', () => Boolean(process.env.SMARTSPECTRA_API_KEY));

ipcMain.handle('slackwater:pick-clip', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Choose a sample clip (30–60 s, face and chest in frame)',
    properties: ['openFile'],
    filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv'] }],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('slackwater:start', async (_event, { mode, filePath }) => {
  if (!adapter) {
    adapter = new SmartSpectraAdapter({
      apiKey: process.env.SMARTSPECTRA_API_KEY,
      onSnapshot: (snap) => send('slackwater:snapshot', snap),
      onStatus: (status) => send('slackwater:status', status),
      onValidation: (v) => send('slackwater:validation', v),
      onError: (e) => send('slackwater:error', e),
    });
  }
  await adapter.start({ mode, filePath });
  return { ok: true };
});

ipcMain.handle('slackwater:stop', async () => {
  if (adapter) await adapter.stop();
  return { ok: true };
});
