(() => {
  'use strict';

  const META_KEY = 'arcade_portal_meta_v1';
  const SFX_KEY = 'arcade_portal_sfx_v1';
  const CREDIT_KEY = 'arcade_portal_credits_v1';

  const state = {
    categories: [],
    platforms: [],
    games: [],
    activeCategory: 'all',
    credits: 6,
    sfxOn: true,
    isSpinning: false,
    pickedSlug: null,
    meta: { lastSlug: null, lastPlayedAt: null, playCounts: {} },
    modalGame: null,
    lastFocused: null,
  };

  let audioCtx = null;

  function loadPrefs() {
    try {
      const sfxRaw = window.localStorage.getItem(SFX_KEY);
      if (sfxRaw === '0' || sfxRaw === 'false') state.sfxOn = false;
    } catch {
      // ignore
    }
    try {
      const creditRaw = Number(window.localStorage.getItem(CREDIT_KEY));
      if (Number.isFinite(creditRaw) && creditRaw >= 0 && creditRaw <= 99) {
        state.credits = Math.floor(creditRaw);
      }
    } catch {
      // ignore
    }
    try {
      const raw = window.localStorage.getItem(META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          state.meta = {
            lastSlug: typeof parsed.lastSlug === 'string' ? parsed.lastSlug : null,
            lastPlayedAt: typeof parsed.lastPlayedAt === 'string' ? parsed.lastPlayedAt : null,
            playCounts: parsed.playCounts && typeof parsed.playCounts === 'object' ? parsed.playCounts : {},
          };
        }
      }
    } catch {
      // ignore
    }
  }

  function hasGameSave(storageKey) {
    if (!storageKey) return false;
    try {
      return window.localStorage.getItem(storageKey) !== null;
    } catch {
      return false;
    }
  }

  function ensureAudio() {
    if (!state.sfxOn) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, { type = 'square', gain = 0.055, delay = 0, slideTo = null } = {}) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.linearRampToValueAtTime(gain, now + 0.01);
    vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(vol).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const sfx = {
    coin() {
      playTone(987.77, 0.08, { type: 'square', gain: 0.06, delay: 0 });
      playTone(1318.51, 0.28, { type: 'square', gain: 0.06, delay: 0.075 });
    },
    click() {
      playTone(620, 0.05, { type: 'triangle', gain: 0.05, slideTo: 820 });
    },
    tick(step) {
      const freq = 360 + (step % 8) * 65;
      playTone(freq, 0.045, { type: 'square', gain: 0.035 });
    },
    pick() {
      playTone(523.25, 0.08, { type: 'square', gain: 0.05, delay: 0 });
      playTone(659.25, 0.08, { type: 'square', gain: 0.05, delay: 0.08 });
      playTone(783.99, 0.09, { type: 'square', gain: 0.055, delay: 0.16 });
      playTone(1046.5, 0.25, { type: 'square', gain: 0.06, delay: 0.24 });
    },
    modal() {
      playTone(440, 0.06, { type: 'triangle', gain: 0.05 });
      playTone(660, 0.09, { type: 'triangle', gain: 0.05, delay: 0.05 });
    },
    start() {
      playTone(587.33, 0.07, { type: 'square', gain: 0.055, delay: 0 });
      playTone(880, 0.16, { type: 'square', gain: 0.055, delay: 0.07 });
    },
  };

  function formatDate(iso) {
    if (!iso) return '----.--.--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '----.--.--';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}.${m}.${day}`;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function getFilteredGames() {
    if (state.activeCategory === 'all') return state.games;
    if (state.activeCategory === 'mobile' || state.activeCategory === 'pc') {
      return state.games.filter((g) => g.platform === state.activeCategory);
    }
    if (state.activeCategory === 'updating') {
      return state.games.filter((g) => g.status === 'updating');
    }
    return state.games.filter((g) => g.category === state.activeCategory);
  }

  function countForCategory(id) {
    if (id === 'all') return state.games.length;
    if (id === 'mobile' || id === 'pc') {
      return state.games.filter((g) => g.platform === id).length;
    }
    if (id === 'updating') return state.games.filter((g) => g.status === 'updating').length;
    return state.games.filter((g) => g.category === id).length;
  }

  function renderCredits() {
    const creditEl = document.getElementById('credit-value');
    if (creditEl) creditEl.textContent = String(state.credits).padStart(2, '0');
  }

  function renderSfx() {
    const btn = document.getElementById('btn-sfx');
    const label = document.getElementById('sfx-label');
    if (btn) btn.setAttribute('aria-pressed', String(state.sfxOn));
    if (label) label.textContent = state.sfxOn ? 'SFX: ON' : 'SFX: OFF';
  }

  function renderStatus() {
    const total = state.games.length;
    const pcCount = state.games.filter((g) => g.platform === 'pc').length;
    const mobileCount = state.games.filter((g) => g.platform === 'mobile').length;
    const updating = state.games.filter((g) => g.status === 'updating').length;
    const saved = state.games.filter((g) => hasGameSave(g.storageKey)).length;

    const onlineEl = document.getElementById('cabinet-online-count');
    const pcEl = document.getElementById('stat-pc');
    const mobileEl = document.getElementById('stat-mobile');
    const updatingEl = document.getElementById('stat-updating');
    const savesEl = document.getElementById('stat-saves');

    if (onlineEl) onlineEl.textContent = String(total);
    if (pcEl) pcEl.textContent = String(pcCount);
    if (mobileEl) mobileEl.textContent = String(mobileCount);
    if (updatingEl) updatingEl.textContent = String(updating);
    if (savesEl) savesEl.textContent = `${saved}/${total}`;
  }

  function renderFilters() {
    const group = document.getElementById('filter-group');
    if (!group) return;
    group.replaceChildren();

    for (const cat of state.categories) {
      const btn = el('button', 'filter-btn');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-category', cat.id);
      btn.setAttribute('aria-selected', String(cat.id === state.activeCategory));

      const labelSpan = el('span', '', cat.label);
      const countSpan = el('span', 'filter-count', String(countForCategory(cat.id)));
      btn.append(labelSpan, countSpan);

      btn.addEventListener('click', () => {
        if (state.isSpinning) return;
        state.activeCategory = cat.id;
        state.pickedSlug = null;
        hidePickBanner();
        sfx.click();
        renderFilters();
        renderFloor();
      });
      group.append(btn);
    }
  }

  function createBadges(game) {
    const badges = [];
    if (game.status === 'updating') {
      badges.push(el('span', 'badge badge-updating', 'UPDATING'));
    }
    if (hasGameSave(game.storageKey)) {
      badges.push(el('span', 'badge badge-save', 'SAVE'));
    }
    if (state.meta.lastSlug === game.slug) {
      badges.push(el('span', 'badge badge-last', 'LAST PLAYED'));
    }
    if (badges.length === 0) {
      badges.push(el('span', 'badge badge-playable', 'READY'));
    }
    return badges;
  }

  function buildCabinetCard(game) {
    const card = el('article', 'cabinet');
    card.setAttribute('data-slug', game.slug);
    card.setAttribute('data-status', game.status);
    card.style.setProperty('--cab-accent', game.accent || '#00f5ff');
    card.style.setProperty('--cab-accent-2', game.accent2 || '#ff2a9d');
    if (state.pickedSlug === game.slug) card.classList.add('is-picked');

    // 1. Marquee strip
    const marquee = el('div', 'cab-marquee');
    const idGroup = el('div', 'cab-id-group');
    idGroup.append(el('span', 'cab-no', `CAB-${game.cabinetNo}`), el('span', 'cab-genre', game.genre));
    const badgeWrap = el('div', 'cab-badges');
    badgeWrap.append(...createBadges(game));
    marquee.append(idGroup, badgeWrap);

    // 2. CRT Monitor bezel
    const screenWrap = el('div', 'cab-screen-wrap');
    const screenLink = el('a', 'cab-screen');
    screenLink.href = game.url;
    screenLink.setAttribute('aria-label', `${game.title} をプレイ`);
    screenLink.addEventListener('click', () => sfx.start());

    if (game.hasThumb) {
      const img = document.createElement('img');
      img.src = game.thumbUrl;
      img.alt = `${game.title} のゲーム画面`;
      img.loading = 'eager';
      img.decoding = 'async';
      screenLink.append(img);
    } else {
      const fallback = el('div', 'cab-screen-fallback');
      fallback.append(el('strong', '', game.title), el('span', '', game.subtitle));
      screenLink.append(fallback);
    }

    const sheen = el('div', 'cab-screen-sheen');
    sheen.setAttribute('aria-hidden', 'true');
    const overlay = el('div', 'cab-screen-overlay');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.append(
      el('span', 'cab-screen-overlay-top', 'INSERT COIN'),
      el('span', 'cab-screen-overlay-main', 'PRESS START'),
    );
    screenLink.append(sheen, overlay);
    screenWrap.append(screenLink);

    // 3. Control Deck
    const deck = el('div', 'cab-deck');
    deck.append(
      el('p', 'cab-subtitle', game.subtitle),
      el('h2', 'cab-title', game.title),
      el('p', 'cab-desc', game.description),
    );

    const controls = el('div', 'cab-controls');
    for (const c of game.controls || []) {
      controls.append(el('span', 'keycap', c));
    }
    deck.append(controls);

    const metaRow = el('div', 'cab-meta-row');
    const deviceClass =
      game.platform === 'mobile'
        ? 'cab-device cab-device-mobile'
        : game.platform === 'pc'
          ? 'cab-device cab-device-pc'
          : 'cab-device';
    metaRow.append(
      el('span', deviceClass, game.device || 'PC'),
      el('span', 'cab-updated', `UPD ${formatDate(game.updatedAt)}`),
    );
    deck.append(metaRow);

    const actions = el('div', 'cab-actions');
    const playBtn = el('a', 'arcade-btn arcade-btn-primary', 'PLAY ▶');
    playBtn.href = game.url;
    playBtn.addEventListener('click', () => sfx.start());

    const detailBtn = el('button', 'arcade-btn arcade-btn-ghost', '詳細');
    detailBtn.type = 'button';
    detailBtn.setAttribute('data-detail-btn', game.slug);
    detailBtn.addEventListener('click', () => openModal(game, detailBtn));

    actions.append(playBtn, detailBtn);
    deck.append(actions);

    card.append(marquee, screenWrap, deck);
    return card;
  }

  function renderFloor() {
    const floor = document.getElementById('arcade-floor');
    if (!floor) return;
    floor.replaceChildren();

    const list = getFilteredGames();
    if (list.length === 0) {
      floor.append(el('div', 'floor-loading', 'NO CABINETS IN THIS CATEGORY'));
      return;
    }

    const platformDefs =
      state.platforms.length > 0
        ? state.platforms
        : [
            { id: 'pc', badge: 'PC FLOOR', icon: '🖥', title: 'パソコン向きゲーム', description: '' },
            { id: 'mobile', badge: 'MOBILE FLOOR', icon: '📱', title: 'スマホ向きゲーム', description: '' },
          ];

    for (const platform of platformDefs) {
      const groupGames = list.filter((g) => g.platform === platform.id);
      if (groupGames.length === 0) continue;

      const section = el('section', 'floor-section');
      section.setAttribute('data-platform', platform.id);
      section.setAttribute('aria-label', platform.title);

      const header = el('div', 'floor-header');
      const headerMain = el('div', 'floor-header-main');
      headerMain.append(el('span', 'floor-badge', `${platform.icon} ${platform.badge}`));

      const headingGroup = el('div', 'floor-heading-group');
      headingGroup.append(el('h2', 'floor-title', platform.title));
      if (platform.description) {
        headingGroup.append(el('p', 'floor-desc', platform.description));
      }
      headerMain.append(headingGroup);

      header.append(
        headerMain,
        el('span', 'floor-count', `${groupGames.length} ${groupGames.length === 1 ? 'CABINET' : 'CABINETS'}`),
      );

      const grid = el('div', 'cabinet-grid');
      for (const game of groupGames) {
        grid.append(buildCabinetCard(game));
      }

      section.append(header, grid);
      floor.append(section);
    }
  }

  function showPickBanner(game) {
    const banner = document.getElementById('pick-banner');
    const title = document.getElementById('pick-title');
    const sub = document.getElementById('pick-sub');
    const link = document.getElementById('pick-play-link');
    if (!banner || !title || !sub || !link) return;
    title.textContent = `CAB-${game.cabinetNo} ${game.title}`;
    sub.textContent = game.genre;
    link.href = game.url;
    banner.hidden = false;
  }

  function hidePickBanner() {
    const banner = document.getElementById('pick-banner');
    if (banner) banner.hidden = true;
  }

  function runRoulette() {
    const list = getFilteredGames();
    if (state.isSpinning || list.length === 0) return;

    const btn = document.getElementById('btn-random');
    state.isSpinning = true;
    if (btn) btn.disabled = true;
    hidePickBanner();

    const gamesBySlug = new Map(list.map((g) => [g.slug, g]));
    const cards = Array.from(document.querySelectorAll('#arcade-floor .cabinet'));
    const entries = cards
      .map((card) => ({ card, game: gamesBySlug.get(card.getAttribute('data-slug') || '') }))
      .filter((entry) => Boolean(entry.game));
    entries.forEach(({ card }) => card.classList.remove('is-picked', 'is-roulette'));

    if (entries.length === 0) {
      state.isSpinning = false;
      if (btn) btn.disabled = false;
      return;
    }

    if (entries.length === 1) {
      const { card, game } = entries[0];
      state.pickedSlug = game.slug;
      card.classList.add('is-picked');
      sfx.pick();
      showPickBanner(game);
      state.isSpinning = false;
      if (btn) btn.disabled = false;
      return;
    }

    const winnerIdx = Math.floor(Math.random() * entries.length);
    const totalSteps = 12 + winnerIdx;
    let step = 0;

    function tick() {
      const activeIdx = step % entries.length;
      entries.forEach(({ card }, idx) => card.classList.toggle('is-roulette', idx === activeIdx));
      sfx.tick(step);

      if (step >= totalSteps) {
        entries.forEach(({ card }) => card.classList.remove('is-roulette'));
        const { card: winnerCard, game: winnerGame } = entries[winnerIdx];
        state.pickedSlug = winnerGame.slug;
        winnerCard.classList.add('is-picked');
        winnerCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        sfx.pick();
        showPickBanner(winnerGame);
        state.isSpinning = false;
        if (btn) btn.disabled = false;
        return;
      }

      step += 1;
      const progress = step / totalSteps;
      const delay = 55 + Math.round(progress * progress * 120);
      window.setTimeout(tick, delay);
    }

    tick();
  }

  function openModal(game, triggerEl) {
    const backdrop = document.getElementById('detail-modal');
    const card = backdrop?.querySelector('.modal-card');
    if (!backdrop || !card) return;

    state.modalGame = game;
    state.lastFocused = triggerEl || document.activeElement;
    card.style.setProperty('--cab-accent', game.accent || '#00f5ff');
    card.style.setProperty('--cab-accent-2', game.accent2 || '#ff2a9d');

    const badgesWrap = document.getElementById('modal-badges');
    if (badgesWrap) {
      badgesWrap.replaceChildren(
        el('span', 'cab-no', `CAB-${game.cabinetNo}`),
        el('span', 'badge badge-playable', game.genre),
        ...createBadges(game),
      );
    }

    const thumb = document.getElementById('modal-thumb');
    if (thumb) {
      if (game.hasThumb) {
        thumb.src = game.thumbUrl;
        thumb.alt = `${game.title} の画面プレビュー`;
        thumb.hidden = false;
      } else {
        thumb.removeAttribute('src');
        thumb.alt = '';
        thumb.hidden = true;
      }
    }

    const subtitleEl = document.getElementById('modal-subtitle');
    const titleEl = document.getElementById('modal-title');
    const descEl = document.getElementById('modal-desc');
    const noteEl = document.getElementById('modal-update-note');
    const controlsEl = document.getElementById('modal-controls');
    const deviceEl = document.getElementById('modal-device');
    const saveEl = document.getElementById('modal-save');
    const updatedEl = document.getElementById('modal-updated');
    const playLink = document.getElementById('modal-play-link');

    if (subtitleEl) subtitleEl.textContent = game.subtitle;
    if (titleEl) titleEl.textContent = game.title;
    if (descEl) descEl.textContent = game.description;

    if (noteEl) {
      if (game.status === 'updating') {
        noteEl.textContent = `🛠 ${game.statusNote || '継続アップデート予定 — 新機能やバランス調整を随時反映中'}`;
        noteEl.hidden = false;
      } else {
        noteEl.hidden = true;
      }
    }

    if (controlsEl) {
      controlsEl.replaceChildren(...(game.controls || []).map((c) => el('span', 'keycap', c)));
    }
    if (deviceEl) deviceEl.textContent = game.device || 'PC';
    if (saveEl) {
      const saved = hasGameSave(game.storageKey);
      const count = Number(state.meta.playCounts?.[game.slug]) || 0;
      saveEl.textContent = saved
        ? count > 0
          ? `ローカルセーブあり（起動${count}回）`
          : 'ローカルセーブあり'
        : '未プレイ';
    }
    if (updatedEl) updatedEl.textContent = formatDate(game.updatedAt);
    if (playLink) playLink.href = game.url;

    backdrop.hidden = false;
    sfx.modal();
    card.focus();
  }

  function closeModal() {
    const backdrop = document.getElementById('detail-modal');
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;
    state.modalGame = null;
    if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
      state.lastFocused.focus();
    }
  }

  function wireEvents() {
    const coinBtn = document.getElementById('btn-coin');
    if (coinBtn) {
      coinBtn.addEventListener('click', () => {
        state.credits = state.credits >= 99 ? 1 : state.credits + 1;
        try {
          window.localStorage.setItem(CREDIT_KEY, String(state.credits));
        } catch {
          // ignore
        }
        renderCredits();
        coinBtn.classList.remove('coin-flash');
        void coinBtn.offsetWidth;
        coinBtn.classList.add('coin-flash');
        sfx.coin();
      });
    }

    const sfxBtn = document.getElementById('btn-sfx');
    if (sfxBtn) {
      sfxBtn.addEventListener('click', () => {
        state.sfxOn = !state.sfxOn;
        try {
          window.localStorage.setItem(SFX_KEY, state.sfxOn ? '1' : '0');
        } catch {
          // ignore
        }
        renderSfx();
        if (state.sfxOn) sfx.click();
      });
    }

    const randomBtn = document.getElementById('btn-random');
    if (randomBtn) randomBtn.addEventListener('click', runRoulette);

    const pickClose = document.getElementById('btn-pick-close');
    if (pickClose) {
      pickClose.addEventListener('click', () => {
        hidePickBanner();
        state.pickedSlug = null;
        document.querySelectorAll('#arcade-floor .cabinet.is-picked').forEach((c) => c.classList.remove('is-picked'));
      });
    }

    const pickPlay = document.getElementById('pick-play-link');
    if (pickPlay) pickPlay.addEventListener('click', () => sfx.start());

    const modalPlay = document.getElementById('modal-play-link');
    if (modalPlay) modalPlay.addEventListener('click', () => sfx.start());

    const modalBackdrop = document.getElementById('detail-modal');
    const modalClose = document.getElementById('btn-modal-close');
    const modalCancel = document.getElementById('btn-modal-cancel');

    modalClose?.addEventListener('click', closeModal);
    modalCancel?.addEventListener('click', closeModal);
    modalBackdrop?.addEventListener('click', (e) => {
      if (e.target === modalBackdrop) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  async function init() {
    loadPrefs();
    renderCredits();
    renderSfx();
    wireEvents();

    try {
      const res = await fetch('./games-manifest.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = await res.json();
      state.categories = Array.isArray(manifest.categories) ? manifest.categories : [];
      state.platforms = Array.isArray(manifest.platforms) ? manifest.platforms : [];
      state.games = Array.isArray(manifest.games) ? manifest.games : [];
      renderStatus();
      renderFilters();
      renderFloor();
    } catch (err) {
      const floor = document.getElementById('arcade-floor');
      if (floor) {
        floor.replaceChildren(el('div', 'floor-loading', `マニフェスト読み込みエラー: ${err instanceof Error ? err.message : String(err)}`));
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
