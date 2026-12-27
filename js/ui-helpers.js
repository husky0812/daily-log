import { icons } from './icons.js';

export function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmtCurrency(amount) {
  const n = Math.round(Number(amount || 0));
  return `NT$ ${n.toLocaleString('zh-TW')}`;
}

export function fmtNum(n) {
  return Number(n || 0).toLocaleString('zh-TW');
}

export function haptic(ms = 8) {
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch {
    // iOS Safari ignores vibrate gracefully
  }
}

let toastTimer = null;
export function showToast(message, durationMs = 2400) {
  let el = document.getElementById('toast-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast-banner';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
  }, durationMs);
}

export function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

let activeSheetCleanup = null;

export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (!root || !root.hasChildNodes()) return;
  const backdrop = root.querySelector('.sheet-backdrop');
  const panel = root.querySelector('.sheet-panel');
  if (backdrop && panel) {
    backdrop.classList.remove('is-open');
    panel.classList.remove('is-open');
    setTimeout(() => {
      root.innerHTML = '';
      document.body.classList.remove('sheet-open');
      if (activeSheetCleanup) {
        activeSheetCleanup();
        activeSheetCleanup = null;
      }
    }, 200);
  } else {
    root.innerHTML = '';
    document.body.classList.remove('sheet-open');
    if (activeSheetCleanup) {
      activeSheetCleanup();
      activeSheetCleanup = null;
    }
  }
}

export function openSheet({ title, subtitle = '', bodyHtml, footerHtml = '', onMount, onClose, tall = false }) {
  const root = document.getElementById('sheet-root');
  if (activeSheetCleanup) {
    activeSheetCleanup();
    activeSheetCleanup = null;
  }

  root.innerHTML = `
    <div class="sheet-backdrop" data-sheet-close="true"></div>
    <div class="sheet-panel ${tall ? 'sheet-panel--tall' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-header">
        <div>
          <h2 class="sheet-title">${esc(title)}</h2>
          ${subtitle ? `<p class="sheet-subtitle">${esc(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-sheet-close="true" aria-label="關閉">${icons.x()}</button>
      </div>
      <div class="sheet-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="sheet-footer">${footerHtml}</div>` : ''}
    </div>
  `;

  document.body.classList.add('sheet-open');

  const panel = root.querySelector('.sheet-panel');
  const backdrop = root.querySelector('.sheet-backdrop');

  const onKey = (e) => {
    if (e.key === 'Escape') closeSheet();
  };
  document.addEventListener('keydown', onKey);

  root.querySelectorAll('[data-sheet-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeSheet());
  });

  // Trigger smooth open transition on next frame
  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    panel.classList.add('is-open');
  });

  activeSheetCleanup = () => {
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };

  if (onMount) onMount(panel);
  return { panel, close: closeSheet };
}

export function confirmDialog({ title, message, confirmLabel = '確認', destructive = false }) {
  return new Promise((resolve) => {
    let decided = false;
    openSheet({
      title,
      bodyHtml: `<p class="confirm-copy">${esc(message)}</p>`,
      footerHtml: `
        <div class="sheet-actions">
          <button type="button" class="btn btn--secondary" data-act="cancel">取消</button>
          <button type="button" class="btn ${destructive ? 'btn--danger' : 'btn--primary'}" data-act="ok">${esc(confirmLabel)}</button>
        </div>
      `,
      onMount: (panel) => {
        panel.querySelector('[data-act="cancel"]').addEventListener('click', () => {
          decided = true;
          closeSheet();
          resolve(false);
        });
        panel.querySelector('[data-act="ok"]').addEventListener('click', () => {
          decided = true;
          closeSheet();
          resolve(true);
        });
      },
      onClose: () => {
        if (!decided) resolve(false);
      },
    });
  });
}
