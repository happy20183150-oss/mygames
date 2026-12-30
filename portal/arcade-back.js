(() => {
  'use strict';

  const META_KEY = 'arcade_portal_meta_v1';
  const scriptEl =
    document.currentScript ||
    document.querySelector('script[src*="arcade-back.js"]');

  const slug = scriptEl?.getAttribute('data-game-slug') || '';
  const posAttr = scriptEl?.getAttribute('data-pos') || 'bottom-left';
  const VALID_POS = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
  const pos = VALID_POS.has(posAttr) ? posAttr : 'bottom-left';
  const homeUrl = new URL('../../', window.location.href).href;

  function recordPlay() {
    if (!slug) return;
    try {
      const raw = window.localStorage.getItem(META_KEY);
      const data = raw ? JSON.parse(raw) : {};
      const playCounts =
        data && typeof data.playCounts === 'object' && data.playCounts !== null
          ? data.playCounts
          : {};
      playCounts[slug] = (Number(playCounts[slug]) || 0) + 1;
      const next = {
        ...data,
        lastSlug: slug,
        lastPlayedAt: new Date().toISOString(),
        playCounts,
      };
      window.localStorage.setItem(META_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures (e.g. private browsing restrictions).
    }
  }

  function mountPill() {
    if (document.getElementById('arcade-portal-return-root')) return;

    const host = document.createElement('div');
    host.id = 'arcade-portal-return-root';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483640;pointer-events:none;';

    const shadow = host.attachShadow({ mode: 'open' });

    const edgeRules = {
      'top-left': 'top:12px;left:12px;',
      'top-right': 'top:12px;right:12px;',
      'bottom-left': 'bottom:12px;left:12px;',
      'bottom-right': 'bottom:12px;right:12px;',
    };

    const tabEdgeRules = {
      'top-left': 'top:12px;left:0;border-radius:0 9px 9px 0;border-left:none;',
      'top-right': 'top:12px;right:0;border-radius:9px 0 0 9px;border-right:none;',
      'bottom-left': 'bottom:12px;left:0;border-radius:0 9px 9px 0;border-left:none;',
      'bottom-right': 'bottom:12px;right:0;border-radius:9px 0 0 9px;border-right:none;',
    };

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: ui-sans-serif, system-ui, -apple-system, 'Hiragino Sans', sans-serif;
      }
      .wrap {
        position: fixed;
        ${edgeRules[pos]}
        display: flex;
        align-items: center;
        gap: 2px;
        background: rgba(7, 10, 22, 0.88);
        border: 1px solid rgba(0, 245, 255, 0.52);
        border-radius: 999px;
        box-shadow: 0 0 12px rgba(0, 245, 255, 0.24), 0 4px 16px rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        padding: 2px;
        opacity: 0.62;
        transition: opacity 180ms ease, box-shadow 180ms ease, transform 180ms ease;
        pointer-events: auto;
      }
      .wrap:hover,
      .wrap:focus-within {
        opacity: 1;
        box-shadow: 0 0 18px rgba(0, 245, 255, 0.48), 0 6px 20px rgba(0, 0, 0, 0.55);
        transform: translateY(-1px);
      }
      .home-link {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px 5px 11px;
        color: #eafcff;
        text-decoration: none;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.11em;
        line-height: 1;
        white-space: nowrap;
        border-radius: 999px;
      }
      .home-link:hover {
        color: #00f5ff;
      }
      .arrow {
        color: #00f5ff;
        font-size: 10px;
      }
      .min-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: rgba(202, 222, 255, 0.72);
        font-size: 12px;
        line-height: 1;
        width: 22px;
        height: 22px;
        border-radius: 999px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        transition: background 150ms ease, color 150ms ease;
      }
      .min-btn:hover {
        background: rgba(255, 42, 157, 0.24);
        color: #ffffff;
      }
      .tab-btn {
        position: fixed;
        ${tabEdgeRules[pos]}
        appearance: none;
        border: 1px solid rgba(0, 245, 255, 0.58);
        background: rgba(7, 10, 22, 0.86);
        color: #00f5ff;
        width: 18px;
        height: 36px;
        font-size: 10px;
        font-weight: 800;
        line-height: 1;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 0;
        cursor: pointer;
        opacity: 0.65;
        box-shadow: 0 0 10px rgba(0, 245, 255, 0.28);
        transition: opacity 150ms ease, width 150ms ease;
        pointer-events: auto;
      }
      .tab-btn:hover {
        opacity: 1;
        width: 22px;
      }
      .wrap.minimized {
        display: none;
      }
      .tab-btn.visible {
        display: inline-flex;
      }
    `;

    const wrap = document.createElement('div');
    wrap.className = 'wrap';

    const link = document.createElement('a');
    link.className = 'home-link';
    link.href = homeUrl;
    link.setAttribute('data-arcade-home', '');
    link.setAttribute('title', 'NEON ARCADE 一覧に戻る');
    link.innerHTML = '<span class="arrow">◀</span><span>ARCADE</span>';

    const minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'min-btn';
    minBtn.setAttribute('aria-label', '戻るボタンを折りたたむ');
    minBtn.setAttribute('title', '折りたたむ');
    minBtn.textContent = '×';

    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = 'tab-btn';
    tabBtn.setAttribute('aria-label', '戻るボタンを表示');
    tabBtn.setAttribute('title', 'ARCADEに戻るボタンを表示');
    tabBtn.textContent = pos.includes('right') ? '◀' : '▶';

    wrap.append(link, minBtn);
    shadow.append(style, wrap, tabBtn);

    let isMinimized = false;

    const applyVisibility = () => {
      if (document.pointerLockElement) {
        host.style.display = 'none';
        return;
      }
      host.style.display = '';
      wrap.classList.toggle('minimized', isMinimized);
      tabBtn.classList.toggle('visible', isMinimized);
    };

    minBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      isMinimized = true;
      applyVisibility();
    });

    tabBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      isMinimized = false;
      applyVisibility();
    });

    document.addEventListener('pointerlockchange', applyVisibility);
    document.body.appendChild(host);
    applyVisibility();
  }

  recordPlay();
  if (document.body) {
    mountPill();
  } else {
    document.addEventListener('DOMContentLoaded', mountPill, { once: true });
  }
})();
