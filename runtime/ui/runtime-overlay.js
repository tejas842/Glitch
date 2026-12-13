/**
 * Minimalist Nothing-OS AMOLED update status overlay for GLITCH RUNTIME.
 * Never interrupts active gameplay; surfaces progress & safe restart actions.
 */

export class RuntimeStatusOverlay {
  constructor(mountNode, onRestartToApply) {
    this.mountNode = mountNode;
    this.onRestartToApply = onRestartToApply;
    this.el = null;
    this.hideTimer = null;

    if (typeof document !== 'undefined' && this.mountNode) {
      this._createDOM();
    }
  }

  _createDOM() {
    const style = document.createElement('style');
    style.textContent = [
      '.gr-rt-pill{position:fixed;left:16px;bottom:16px;z-index:40;display:none;align-items:center;gap:10px;padding:8px 12px;background:#050505;border:1px solid rgba(255,255,255,0.18);border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;letter-spacing:0.14em;color:#FFFFFF;max-width:340px;}',
      '.gr-rt-pill.visible{display:flex;}',
      '.gr-rt-dot{width:6px;height:6px;border-radius:50%;background:#B6FF00;flex-shrink:0;}',
      '.gr-rt-dot.error{background:#FF3B3B;}',
      '.gr-rt-dot.offline{background:#8C8C94;}',
      '.gr-rt-body{display:flex;flex-direction:column;gap:4px;min-width:0;}',
      '.gr-rt-state{font-weight:700;color:#FFFFFF;white-space:nowrap;}',
      '.gr-rt-detail{font-size:9px;color:#8C8C94;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.gr-rt-bar{width:100%;height:2px;background:rgba(255,255,255,0.14);overflow:hidden;display:none;}',
      '.gr-rt-bar.show{display:block;}',
      '.gr-rt-fill{height:100%;width:0%;background:#B6FF00;transition:width 0.15s linear;}',
      '.gr-rt-btn{margin-left:6px;padding:4px 8px;border:1px solid #B6FF00;background:rgba(182,255,0,0.12);color:#B6FF00;font-family:inherit;font-size:9px;font-weight:700;letter-spacing:0.12em;border-radius:4px;cursor:pointer;display:none;}',
      '.gr-rt-btn.show{display:inline-block;}',
    ].join('');
    document.head.appendChild(style);

    const pill = document.createElement('div');
    pill.className = 'gr-rt-pill';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.innerHTML =
      '<span class="gr-rt-dot"></span>' +
      '<div class="gr-rt-body">' +
      '<span class="gr-rt-state"></span>' +
      '<span class="gr-rt-detail"></span>' +
      '<div class="gr-rt-bar"><div class="gr-rt-fill"></div></div>' +
      '</div>' +
      '<button class="gr-rt-btn" type="button">APPLY</button>';

    this.mountNode.appendChild(pill);
    this.el = pill;
    this.dotEl = pill.querySelector('.gr-rt-dot');
    this.stateEl = pill.querySelector('.gr-rt-state');
    this.detailEl = pill.querySelector('.gr-rt-detail');
    this.barEl = pill.querySelector('.gr-rt-bar');
    this.fillEl = pill.querySelector('.gr-rt-fill');
    this.btnEl = pill.querySelector('.gr-rt-btn');

    this.btnEl.addEventListener('click', () => {
      if (this.onRestartToApply) this.onRestartToApply();
    });
  }

  update({ state, detail, progress }) {
    if (!this.el) return;
    clearTimeout(this.hideTimer);

    this.el.classList.add('visible');
    this.stateEl.textContent = state;
    this.detailEl.textContent = detail || '';

    this.dotEl.className = 'gr-rt-dot';
    if (state === 'UPDATE FAILED' || state === 'RESTORING PREVIOUS VERSION') {
      this.dotEl.classList.add('error');
    } else if (state === 'RUNNING OFFLINE') {
      this.dotEl.classList.add('offline');
    }

    if (typeof progress === 'number') {
      this.barEl.classList.add('show');
      this.fillEl.style.width = Math.max(0, Math.min(100, progress)) + '%';
    } else {
      this.barEl.classList.remove('show');
    }

    if (state === 'UPDATE READY') {
      this.btnEl.classList.add('show');
    } else {
      this.btnEl.classList.remove('show');
    }

    if (state === 'RUNNING OFFLINE' || state === 'UPDATE FAILED') {
      this.hideTimer = setTimeout(() => {
        this.el.classList.remove('visible');
      }, 4500);
    }
  }

  hide() {
    if (this.el) this.el.classList.remove('visible');
  }
}
