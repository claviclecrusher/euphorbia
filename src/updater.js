'use strict';

const { app, shell, BrowserWindow } = require('electron');
const { autoUpdater } = require('electron-updater');
const { notify } = require('./notify');

const RELEASES_URL = 'https://github.com/claviclecrusher/euphorbia/releases/latest';

// Installed NSIS builds and AppImages can replace themselves. Portable exes and
// .deb installs cannot, so they only get a notification with a download link.
function canSelfUpdate() {
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_DIR;
  if (process.platform === 'linux') return !!process.env.APPIMAGE;
  return false;
}

// File > Check for Updates: download, install and restart without asking.
// The check at startup downloads in the background and offers a restart in a
// notification at the bottom right (no dialog: work goes on meanwhile).
let manualCheck = false;
let installWhenReady = false;
let downloaded = null; // info of an update already downloaded

// One update notice at a time: a newer one replaces it.
const show = (opts) => notify({ key: 'update', ...opts });

// Download progress on the taskbar / dock icon instead of a dialog.
function progress(value) {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.setProgressBar(value);
}

// Silent install, then relaunch: the Windows installer runs without its wizard
// and reuses the existing install location.
function installNow() {
  progress(-1);
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
}

function init() {
  if (!app.isPackaged) return;

  // Test hook: point the updater at a plain HTTP directory instead of GitHub.
  if (process.env.EUPHORBIA_UPDATE_URL) {
    autoUpdater.setFeedURL({ provider: 'generic', url: process.env.EUPHORBIA_UPDATE_URL });
  }

  autoUpdater.autoDownload = canSelfUpdate();
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = console;

  autoUpdater.on('update-available', (info) => {
    if (autoUpdater.autoDownload) {
      if (manualCheck) {
        manualCheck = false;
        installWhenReady = true;
        progress(2); // indeterminate until progress arrives
      }
      return;
    }
    manualCheck = false;
    show({
      title: `Version ${info.version} is available`,
      text: `You have ${app.getVersion()}. This kind of install cannot update itself: download the new version from the releases page.`,
      actions: ['Open Download Page', 'Later'],
      onAction: (i) => i === 0 && shell.openExternal(RELEASES_URL),
    });
  });

  autoUpdater.on('download-progress', (p) => {
    if (installWhenReady && p && p.percent != null) progress(Math.max(0.01, p.percent / 100));
  });

  autoUpdater.on('update-not-available', () => {
    if (!manualCheck) return;
    installWhenReady = false;
    progress(-1);
    manualCheck = false;
    show({ text: `You are up to date (v${app.getVersion()}).` });
  });

  autoUpdater.on('update-downloaded', (info) => {
    downloaded = info;
    if (installWhenReady) return installNow();
    show({
      title: `Version ${info.version} is ready to install`,
      text: 'Restart now to apply it, or it is applied when you quit the app.',
      actions: ['Restart Now', 'Later'],
      onAction: (i) => i === 0 && installNow(),
    });
  });

  autoUpdater.on('error', (err) => {
    console.error('update error:', err);
    progress(-1);
    installWhenReady = false;
    if (!manualCheck) return;
    manualCheck = false;
    show({ kind: 'error', title: 'Could not check for updates', text: String((err && err.message) || err).slice(0, 300) });
  });

  check(false);
}

function check(manual) {
  if (!app.isPackaged) {
    if (manual) show({ text: 'Updates are not checked in development mode.' });
    return;
  }
  // Already downloaded in the background: install it right away.
  if (manual && downloaded && canSelfUpdate()) return installNow();
  // A download the startup check already started may finish without a new
  // update-available event: whatever finishes next is installed without asking.
  if (manual && canSelfUpdate()) {
    installWhenReady = true;
    progress(2);
  }
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(() => {
    /* reported through the error event */
  });
}

module.exports = { init, check };
