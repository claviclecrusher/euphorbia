// Notifications at the bottom right (the queue is kept by the app: notify.js).
// Every pane can post one with window.__euphorbiaNotify(kind, text, extra);
// only the main pane shows them.
(() => {
  if (window.__euphorbiaNotifyReady) return;
  window.__euphorbiaNotifyReady = true;
  const bridge = window.euphorbia && window.euphorbia.notify;
  if (!bridge) return;

  // kind: 'info' | 'warn' | 'error'; extra: { title, lines, key }.
  window.__euphorbiaNotify = (kind, text, extra = {}) => bridge.post({ kind, text, ...extra });

  if ((window.__olDesktopPane || 0) !== 1) return;

  let box = null;
  let state = { shown: [], waiting: 0 };

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function render() {
    if (!document.body) return;
    if (!box) {
      box = el('div', 'ol-notify');
      const style = el('style');
      style.textContent = `
        .ol-notify { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; display: flex; flex-direction: column;
          gap: 8px; align-items: flex-end; pointer-events: none; font: 12px/1.45 system-ui, "Segoe UI", sans-serif; }
        .ol-notify-card { pointer-events: auto; position: relative; width: 340px; box-sizing: border-box; padding: 10px 28px 10px 12px;
          border-radius: 8px; background: #1f2733; color: #e7e9ee; box-shadow: 0 6px 18px rgba(0,0,0,.28); border-left: 4px solid #3b82f6; }
        .ol-notify-card.warn { border-left-color: #e0a526; }
        .ol-notify-card.error { border-left-color: #e5484d; }
        .ol-notify-title { font-weight: 600; margin-bottom: 2px; }
        .ol-notify-text { white-space: pre-wrap; word-break: break-word; }
        .ol-notify-line { color: #c3c8d2; }
        .ol-notify-x { position: absolute; top: 4px; right: 6px; border: 0; background: none; color: #9aa3b2; font-size: 16px;
          line-height: 1; cursor: pointer; padding: 2px; }
        .ol-notify-x:hover { color: #fff; }
        .ol-notify-actions { display: flex; gap: 6px; margin-top: 8px; }
        .ol-notify-actions button { border: 0; border-radius: 14px; padding: 4px 12px; font-size: 12px; cursor: pointer;
          background: #2f3a4a; color: #e7e9ee; }
        .ol-notify-actions button:first-child { background: #098842; color: #fff; }
        .ol-notify-more { pointer-events: none; color: #6b7280; font-size: 11px; background: rgba(255,255,255,.85);
          border-radius: 10px; padding: 1px 8px; }
      `;
      document.head.appendChild(style);
      document.body.appendChild(box);
    }
    box.textContent = '';
    if (state.waiting) box.appendChild(el('div', 'ol-notify-more', `${state.waiting} more waiting`));
    for (const n of state.shown) {
      const card = el('div', `ol-notify-card ${n.kind}`);
      if (n.title) card.appendChild(el('div', 'ol-notify-title', n.title));
      if (n.text) card.appendChild(el('div', 'ol-notify-text', n.text));
      for (const l of n.lines || []) card.appendChild(el('div', 'ol-notify-line', `\u2022 ${l}`));
      if (n.actions && n.actions.length) {
        const row = el('div', 'ol-notify-actions');
        n.actions.forEach((label, i) => {
          const b = el('button', '', label);
          b.type = 'button';
          b.addEventListener('click', () => bridge.action(n.id, i));
          row.appendChild(b);
        });
        card.appendChild(row);
      }
      const x = el('button', 'ol-notify-x', '\u00d7');
      x.type = 'button';
      x.title = 'Close';
      x.addEventListener('click', () => bridge.dismiss(n.id));
      card.appendChild(x);
      card.addEventListener('mousedown', (e) => e.stopPropagation());
      box.appendChild(card);
    }
  }

  bridge.onState((s) => {
    state = s || { shown: [], waiting: 0 };
    render();
  });
  const start = () => {
    render();
    bridge.ready();
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
