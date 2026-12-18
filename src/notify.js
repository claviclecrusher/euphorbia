'use strict';

// Notifications at the bottom right of the main window, instead of dialogs
// that stop the work until they are answered.
//
// The queue lives here, in the main process, so that notices from the main
// process (updates, project copy) and from any page (the editor, the split
// pane) share it and survive a page reload. At most VISIBLE are shown at once,
// newest last; the rest wait. A notice without buttons closes by itself after
// a while; one with buttons stays until a button or its × is clicked.
//
// notify({ kind: 'info' | 'error' | 'warn', title, text, lines, actions: [label], key,
//          timeout, onAction(index) })  -> id
// `key` replaces a waiting or shown notice with the same key (e.g. updates).

const { ipcMain } = require('electron');

const VISIBLE = 3;
const TIMEOUT_MS = 10000;

let ctx = null;
let nextId = 1;
const queue = []; // { id, kind, title, text, lines, actions, timeout, onAction, timer }

const visible = () => queue.slice(0, VISIBLE);

function push() {
  // Timers run only for shown notices, so a waiting one gets its full time.
  for (const n of visible()) {
    if (!n.timer && !n.actions.length && n.timeout > 0) n.timer = setTimeout(() => close(n.id), n.timeout);
  }
  const win = ctx && ctx.getMainWindow();
  if (!win || win.isDestroyed()) return;
  const state = {
    shown: visible().map(({ id, kind, title, text, lines, actions }) => ({ id, kind, title, text, lines, actions })),
    waiting: Math.max(0, queue.length - VISIBLE),
  };
  win.webContents.send('notify:state', state);
}

function close(id) {
  const i = queue.findIndex((n) => n.id === id);
  if (i < 0) return null;
  const [n] = queue.splice(i, 1);
  clearTimeout(n.timer);
  push();
  return n;
}

function notify(opts = {}) {
  const n = {
    id: nextId++,
    kind: ['error', 'warn'].includes(opts.kind) ? opts.kind : 'info',
    title: String(opts.title || '').slice(0, 200),
    text: String(opts.text || '').slice(0, 1000),
    lines: Array.isArray(opts.lines) ? opts.lines.map((l) => String(l).slice(0, 300)).slice(0, 8) : [],
    actions: Array.isArray(opts.actions) ? opts.actions.map((a) => String(a).slice(0, 60)).slice(0, 3) : [],
    timeout: opts.timeout == null ? TIMEOUT_MS : Number(opts.timeout) || 0,
    onAction: typeof opts.onAction === 'function' ? opts.onAction : null,
    key: opts.key || null,
    timer: null,
  };
  if (n.key) {
    const old = queue.findIndex((x) => x.key === n.key);
    if (old >= 0) {
      clearTimeout(queue[old].timer);
      queue.splice(old, 1, n);
      push();
      return n.id;
    }
  }
  queue.push(n);
  push();
  return n.id;
}

function init(context) {
  ctx = context;
  const fromMain = (event) => {
    const win = ctx.getMainWindow();
    return win && !win.isDestroyed() && event.sender === win.webContents;
  };
  const fromServer = (event) => ctx.isServerUrl(event.senderFrame ? event.senderFrame.url : '');

  // The page (re)loaded: send what is shown.
  ipcMain.on('notify:ready', (event) => {
    if (fromMain(event)) push();
  });
  ipcMain.on('notify:dismiss', (event, id) => {
    if (fromMain(event)) close(Number(id));
  });
  ipcMain.on('notify:action', (event, id, index) => {
    if (!fromMain(event)) return;
    const n = close(Number(id));
    if (n && n.onAction && Number.isInteger(index) && index >= 0 && index < n.actions.length) {
      try {
        n.onAction(index);
      } catch (err) {
        console.error('[notify] action failed:', err);
      }
    }
  });
  // From any server page (main or split pane): a notice without buttons.
  ipcMain.on('notify:post', (event, opts) => {
    if (!fromServer(event) || !opts || typeof opts !== 'object') return;
    notify({ kind: opts.kind, title: opts.title, text: opts.text, lines: opts.lines, key: opts.key ? `page:${String(opts.key).slice(0, 60)}` : null });
  });
}

module.exports = { init, notify };
