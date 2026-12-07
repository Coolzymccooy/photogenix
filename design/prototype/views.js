/* Pure view renderers for PhotoGenix Phase A prototype.
 * Strictly follows DESIGN_QUALITY_STANDARD.md §5a:
 * controls show label + 1–3 word state only; explanations live in info tooltips.
 */

(function () {
  const ICONS = {
    info: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 7.25v3.5"/><circle cx="8" cy="4.75" r="0.5" fill="currentColor" stroke="none"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.75"/><path d="M10.75 10.75L14 14"/></svg>',
    spark: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z"/></svg>',
    export: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10V2.5M5 5.25L8 2.25l3 3M3 10.5v2.25h10V10.5"/></svg>',
    eye: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.75 8s2.25-4 6.25-4 6.25 4 6.25 4-2.25 4-6.25 4-6.25-4-6.25-4z"/><circle cx="8" cy="8" r="1.75"/></svg>',
    eyeOff: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l12 12M6.2 6.3a2 2 0 002.8 2.8M3.3 5.2C2.3 6.2 1.75 8 1.75 8s2.25 4 6.25 4c1.2 0 2.3-.3 3.2-.8M12.7 10.8c1-.9 1.55-2.8 1.55-2.8s-2.25-4-6.25-4c-.7 0-1.35.1-1.95.3"/></svg>',
    check: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.25 8.5l3 3 6.5-7"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    heart: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5S2.25 9.9 2.25 5.8a3.1 3.1 0 015.75-1.6 3.1 3.1 0 015.75 1.6C13.75 9.9 8 13.5 8 13.5z"/></svg>',
    heartFill: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="M8 13.5S2.25 9.9 2.25 5.8a3.1 3.1 0 015.75-1.6 3.1 3.1 0 015.75 1.6C13.75 9.9 8 13.5 8 13.5z"/></svg>',
    face: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2.5 5.5V3.5a1 1 0 011-1h2M10.5 2.5h2a1 1 0 011 1v2M13.5 10.5v2a1 1 0 01-1 1h-2M5.5 13.5h-2a1 1 0 01-1-1v-2"/><circle cx="6.25" cy="7" r="0.6" fill="currentColor" stroke="none"/><circle cx="9.75" cy="7" r="0.6" fill="currentColor" stroke="none"/><path d="M6 10c.5.7 1.2 1 2 1s1.5-.3 2-1"/></svg>',
    split: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M8 2v12"/></svg>',
    mask: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.5"/><circle cx="8" cy="8" r="2.75"/></svg>',
    refresh: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 11-1.4-3.5M13 2.75v2.75h-2.75"/></svg>',
    sidebar: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6 2.5v11"/></svg>'
  };

  const TAG_COLOURS = {
    red: 'var(--tag-red)',
    orange: 'var(--tag-orange)',
    yellow: 'var(--tag-yellow)',
    green: 'var(--tag-green)',
    blue: 'var(--tag-blue)',
    purple: 'var(--tag-purple)'
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function infoTip(label, text, alignRight = false) {
    return `<span class="infotip-wrap ${alignRight ? 'align-right' : ''}" data-infotip>
      <button type="button" class="infotip-btn" aria-label="About ${esc(label)}" aria-expanded="false" data-action="toggle-tip">${ICONS.info}</button>
      <span class="infotip-pop" role="tooltip">${esc(text)}</span>
    </span>`;
  }

  function renderStars(rating, photoId) {
    let html = '<span class="stars" aria-label="' + rating + ' stars">';
    for (let i = 1; i <= 5; i++) {
      html += `<button type="button" class="${i <= rating ? 'is-on' : ''}" data-action="set-rating" data-photo="${photoId}" data-rating="${i}" aria-label="Rate ${i} stars">★</button>`;
    }
    html += '</span>';
    return html;
  }

  function buildFilterCss(dev) {
    const brightness = 1 + dev.exposure * 0.28 + dev.shadows * 0.002 + dev.whites * 0.001;
    const contrast = 1 + dev.contrast * 0.007 + dev.clarity * 0.004 + dev.dehaze * 0.005;
    const saturate = 1 + dev.saturation * 0.01 + dev.vibrance * 0.006;
    const warmDelta = (dev.temp - 5500) / 2500;
    const sepia = warmDelta > 0 ? Math.min(0.28, warmDelta * 0.22) : 0;
    const hue = dev.tint * 0.35 + (warmDelta < 0 ? warmDelta * 12 : 0);
    return `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)}) sepia(${sepia.toFixed(3)}) hue-rotate(${hue.toFixed(1)}deg)`;
  }

  function renderHistogramSvg(dev) {
    const shift = Math.round(dev.exposure * 18 + (dev.temp - 5500) / 160);
    const pts = (offset, amp) => {
      const coords = [];
      for (let i = 0; i <= 24; i++) {
        const x = (i / 24) * 240;
        const t = (i - 12 - shift * 0.14 - offset) / 5.2;
        const y = 64 - Math.max(2, Math.min(58, Math.exp(-t * t) * amp + Math.sin(i * 0.7 + offset) * 5 + 6));
        coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      return `M0,66 L${coords.join(' L')} L240,66 Z`;
    };
    return `<svg class="histogram-svg" viewBox="0 0 240 66" preserveAspectRatio="none" aria-label="RGB Histogram">
      <path d="${pts(-1.4, 44)}" fill="rgba(220, 82, 82, 0.35)"/>
      <path d="${pts(0, 50)}" fill="rgba(92, 201, 123, 0.35)"/>
      <path d="${pts(1.2, 42)}" fill="rgba(78, 184, 196, 0.35)"/>
      <path d="${pts(0, 48)}" fill="none" stroke="rgba(242, 242, 242, 0.7)" stroke-width="1"/>
    </svg>`;
  }

  function formatSliderValue(value, min, unit) {
    const sign = min < 0 && value > 0 ? '+' : '';
    return unit === 'K' ? `${Math.round(value)} K`
      : unit === 'EV' ? `${value > 0 ? '+' : ''}${Number(value).toFixed(2)}`
      : `${sign}${value}${unit}`;
  }

  function renderSlider(id, label, value, min, max, step, unit, defaultVal, group) {
    const changed = Number(value) !== Number(defaultVal);
    const display = formatSliderValue(value, min, unit);
    return `<div class="slider-row">
      <div class="slider-top">
        <label class="slider-label" for="sl-${id}">
          ${esc(label)}
          <span class="slider-changed-dot" data-dot-for="${group}:${id}" style="${changed ? '' : 'visibility:hidden'}" title="Modified"></span>
        </label>
        <button type="button" class="slider-val" data-val-for="${group}:${id}" data-action="reset-slider" data-group="${group}" data-key="${id}" data-default="${defaultVal}" title="Reset ${esc(label)}">${esc(display)}</button>
      </div>
      <input id="sl-${id}" class="pg-slider" type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-slider-group="${group}" data-slider-key="${id}" data-slider-unit="${esc(unit)}" data-slider-default="${defaultVal}">
    </div>`;
  }

  function renderFilmstrip(state) {
    return `<aside class="panel-right" aria-label="Filmstrip">
      <div class="panel-header">
        <span class="panel-title">Filmstrip</span>
        <span class="section-meta mono">${state.photos.length}</span>
      </div>
      <div class="filmstrip-list">
        ${state.photos.map(p => `
          <button type="button" class="filmstrip-item ${p.id === state.selectedPhotoId ? 'is-selected' : ''}" data-action="select-photo" data-photo="${p.id}">
            <span class="filmstrip-thumb"><img src="${p.src}" alt="${esc(p.filename)}"></span>
            <span class="filmstrip-info">
              <span class="photo-name">${esc(p.filename)}</span>
              <span class="photo-meta-row">
                <span class="badge-fmt">${esc(p.format)}</span>
                ${p.pick ? '<span class="chip chip-ok">Pick</span>' : `<span class="section-meta mono">${p.rating}★</span>`}
              </span>
            </span>
          </button>
        `).join('')}
      </div>
    </aside>`;
  }

  function renderTopBar(state) {
    const modules = [
      { id: 'shoot', label: 'Shoot', muted: true },
      { id: 'library', label: 'Library' },
      { id: 'cull', label: 'Cull' },
      { id: 'develop', label: 'Develop' },
      { id: 'retouch', label: 'Retouch' },
      { id: 'composite', label: 'Composite' },
      { id: 'deliver', label: 'Deliver' }
    ];
    return `<header class="topbar">
      <div class="topbar-left">
        <span class="brand-mark"><span class="brand-dot"></span>PhotoGenix</span>
        <span class="project-pill" title="${esc(state.project.name)}">${esc(state.project.name)}</span>
      </div>
      <nav class="module-nav" aria-label="Workflow modules">
        ${modules.map(m => `
          <button type="button" class="module-tab ${m.muted ? 'is-muted' : ''}"
            aria-current="${state.view === m.id ? 'page' : 'false'}"
            data-action="nav" data-view="${m.id}">${esc(m.label)}</button>
        `).join('')}
      </nav>
      <div class="topbar-right">
        <button type="button" class="btn btn-ghost" aria-pressed="${state.nlOpen}" data-action="toggle-nl" title="Natural-language edit (Cmd+K)">
          ${ICONS.spark}<span>Prompt edit</span>
        </button>
        <button type="button" class="btn btn-primary" data-action="open-export">
          ${ICONS.export}<span>Export</span>
        </button>
      </div>
    </header>`;
  }

  function renderStatusBar(state, photo) {
    const likenessChip = photo.likeness.status === 'ok'
      ? `<span class="status-item"><span class="dot dot-ok"></span>${esc(photo.likeness.label)}</span>`
      : `<span class="status-item">${esc(photo.likeness.label)}</span>`;
    return `<footer class="statusbar">
      <div class="status-group mono">
        <span class="status-item" style="color:var(--pg-text)">${esc(photo.filename)}</span>
        <span class="status-item">${esc(photo.format)} · ${esc(photo.bitDepth)}</span>
        <span class="status-item">${esc(photo.exif)}</span>
        <span class="status-item">${esc(photo.variant)}</span>
      </div>
      <div class="status-group">
        ${likenessChip}
        <span class="status-item"><span class="dot dot-accent"></span>Local engine</span>
        <span class="status-item mono">${state.project.creditsRemaining} credits</span>
      </div>
    </footer>`;
  }

  /* ---------- 1. LIBRARY ---------- */
  function renderLibrary(state, activePhoto) {
    const filtered = state.photos.filter(p => {
      if (state.libCollection === 'picks' && !p.pick) return false;
      if (state.libCollection === 'five-star' && p.rating < 5) return false;
      if (state.libCollection === 'ai-edited' && !p.hasAiLayer) return false;
      if (state.libCollection === 'flagged' && p.flags.length === 0) return false;
      if (['ceremony', 'portraits', 'reception'].includes(state.libCollection) && p.collection !== state.libCollection) return false;
      if (p.rating < state.libMinRating) return false;
      if (state.libTag && p.tag !== state.libTag) return false;
      if (state.libQuery) {
        const q = state.libQuery.toLowerCase();
        const hay = `${p.filename} ${p.collection} ${p.people.join(' ')} ${p.flags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return `<div class="workspace">
      <aside class="panel-left" aria-label="Catalog and filters">
        <div class="panel-header">
          <span class="panel-title">Library</span>
          ${infoTip('Library', 'Non-destructive catalog. All ratings, tags and smart albums sync with local SQLite and XMP sidecars.')}
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            <div class="section-head"><span>Search</span></div>
            <input type="search" class="pg-input" placeholder="Search photos or people…" value="${esc(state.libQuery)}" data-input="lib-query" aria-label="Search library">
          </div>

          <div class="section-block">
            <div class="section-head"><span>Collections</span></div>
            ${window.PG_DATA.collections.map(c => `
              <button type="button" class="list-row ${state.libCollection === c.id ? 'is-active' : ''}" data-action="lib-collection" data-collection="${c.id}">
                <span class="list-row-left">${esc(c.label)}</span>
                <span class="row-count">${c.count}</span>
              </button>
            `).join('')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Smart albums</span></div>
            ${window.PG_DATA.smartAlbums.map(c => `
              <button type="button" class="list-row ${state.libCollection === c.id ? 'is-active' : ''}" data-action="lib-collection" data-collection="${c.id}">
                <span class="list-row-left">${esc(c.label)}</span>
                <span class="row-count">${c.count}</span>
              </button>
            `).join('')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Minimum rating</span><span class="section-meta mono">${state.libMinRating}★+</span></div>
            <div class="segmented" role="group" aria-label="Minimum star rating">
              ${[0, 3, 4, 5].map(r => `
                <button type="button" aria-pressed="${state.libMinRating === r}" data-action="lib-rating" data-rating="${r}">${r === 0 ? 'All' : r + '★'}</button>
              `).join('')}
            </div>
          </div>

          <div class="section-block">
            <div class="section-head"><span>Colour tag</span></div>
            <div class="tag-row">
              ${Object.entries(TAG_COLOURS).map(([name, val]) => `
                <button type="button" class="tag-swatch" aria-label="Filter ${name}" aria-pressed="${state.libTag === name}" data-action="lib-tag" data-tag="${name}">
                  <span class="dot" style="background:${val};width:10px;height:10px"></span>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      </aside>

      <main class="stage">
        <div class="stage-toolbar">
          <div class="toolbar-group">
            <span class="panel-title">${filtered.length} photos</span>
            ${state.libTag || state.libMinRating > 0 || state.libCollection !== 'all' || state.libQuery
              ? '<button type="button" class="btn btn-ghost" data-action="lib-clear">Clear filters</button>'
              : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary" data-action="nav" data-view="cull">Cull view</button>
            <button type="button" class="btn btn-primary" data-action="nav" data-view="develop">Open in Develop</button>
          </div>
        </div>

        <div class="library-grid">
          ${filtered.map(p => `
            <div class="photo-card ${p.id === state.selectedPhotoId ? 'is-selected' : ''}" tabindex="0" data-action="select-photo" data-photo="${p.id}">
              <div class="photo-thumb-wrap">
                <img src="${p.src}" alt="${esc(p.filename)}">
                <div class="thumb-top-badges">
                  <span class="thumb-pill mono">${esc(p.format)}</span>
                  ${p.hasAiLayer ? '<span class="thumb-pill" style="color:var(--pg-accent-line)">AI layer</span>' : ''}
                </div>
              </div>
              <div class="photo-meta">
                <div class="photo-meta-row">
                  <span class="photo-name mono">${esc(p.filename)}</span>
                  <span class="dot" style="background:${TAG_COLOURS[p.tag]}" title="${esc(p.tag)} tag"></span>
                </div>
                <div class="photo-meta-row">
                  ${renderStars(p.rating, p.id)}
                  <span class="section-meta">${p.pick ? 'Pick' : esc(p.variant)}</span>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </main>

      <aside class="panel-right" aria-label="Metadata inspector">
        <div class="panel-header">
          <span class="panel-title">Metadata</span>
          <span class="badge-fmt">${esc(activePhoto.format)}</span>
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            <div class="section-head"><span>Capture</span></div>
            <div class="kv-row"><span class="kv-key">File</span><span class="kv-val mono">${esc(activePhoto.filename)}</span></div>
            <div class="kv-row"><span class="kv-key">Camera</span><span class="kv-val">${esc(activePhoto.camera)}</span></div>
            <div class="kv-row"><span class="kv-key">Exposure</span><span class="kv-val mono">${esc(activePhoto.exif)}</span></div>
            <div class="kv-row"><span class="kv-key">Dimensions</span><span class="kv-val mono">${esc(activePhoto.dims)}</span></div>
          </div>
          <div class="section-block">
            <div class="section-head"><span>Status</span></div>
            <div class="kv-row"><span class="kv-key">Variant</span><span class="kv-val mono">${esc(activePhoto.variant)}</span></div>
            <div class="kv-row"><span class="kv-key">Likeness</span><span class="kv-val">${esc(activePhoto.likeness.label)}</span></div>
            <div class="kv-row"><span class="kv-key">People</span><span class="kv-val">${esc(activePhoto.people.join(', '))}</span></div>
          </div>
        </div>
      </aside>
    </div>`;
  }

  /* ---------- 2. CULL ---------- */
  function renderCull(state) {
    const group = window.PG_DATA.cullGroups.find(g => g.id === state.cullGroupId) || window.PG_DATA.cullGroups[0];
    const members = group.memberIds.map(id => state.photos.find(p => p.id === id)).filter(Boolean);

    return `<div class="workspace">
      <aside class="panel-left" aria-label="Similarity groups">
        <div class="panel-header">
          <span class="panel-title">Similarity groups</span>
          ${infoTip('Assisted culling', 'Local face and sharpness models flag closed eyes, blur and exposure drift. Override any pick with P.')}
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            <div class="section-head"><span>Groups</span><span class="section-meta mono">4 groups</span></div>
            ${window.PG_DATA.cullGroups.map(g => {
              const pickCount = g.memberIds.filter(id => state.photos.find(p => p.id === id)?.pick).length;
              return `<button type="button" class="list-row ${g.id === group.id ? 'is-active' : ''}" data-action="cull-group" data-group="${g.id}">
                <span class="list-row-left">${esc(g.label)}</span>
                <span class="row-count">${pickCount}/${g.count}</span>
              </button>`;
            }).join('')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Checks</span><span class="section-meta">Local</span></div>
            <div class="kv-row"><span class="kv-key">Closed eyes</span><span class="chip chip-danger">2 flagged</span></div>
            <div class="kv-row"><span class="kv-key">Soft focus</span><span class="chip chip-warn">2 flagged</span></div>
            <div class="kv-row"><span class="kv-key">Exposure</span><span class="chip chip-warn">2 flagged</span></div>
            <div class="kv-row"><span class="kv-key">Best picks</span><span class="chip chip-ok">${state.photos.filter(p => p.pick).length} selected</span></div>
          </div>

          <div class="section-block">
            <div class="section-head"><span>Tolerance</span></div>
            ${renderSlider('cullBlur', 'Sharpness floor', 72, 0, 100, 1, '%', 72, 'cull')}
            ${renderSlider('cullBlink', 'Ignore laughing squint', 80, 0, 100, 1, '%', 80, 'cull')}
          </div>
        </div>
      </aside>

      <main class="stage">
        <div class="stage-toolbar">
          <div class="toolbar-group">
            <span class="panel-title">${esc(group.label)}</span>
            <span class="chip">${members.length} similar</span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-ghost" aria-pressed="${state.cullFaceZoom}" data-action="toggle-face-zoom">
              ${ICONS.face}<span>Face zoom</span>
            </button>
            <button type="button" class="btn btn-primary" data-action="nav" data-view="develop">Develop pick</button>
          </div>
        </div>

        <div class="cull-compare">
          ${members.map(p => `
            <div class="cull-frame ${p.pick ? 'is-pick' : ''}">
              <div class="cull-img-box ${state.cullFaceZoom ? 'face-zoom' : ''}">
                <img src="${p.src}" alt="${esc(p.filename)}" style="${p.flags.includes('Exposure -1.4') ? 'filter:brightness(0.62)' : p.flags.includes('Soft focus') ? 'filter:blur(1.4px)' : ''}">
              </div>
              <div class="cull-footer">
                <div>
                  <div class="photo-name mono">${esc(p.filename)}</div>
                  <div class="cull-flags" style="margin-top:4px">
                    ${p.pick ? '<span class="chip chip-ok"><span class="dot dot-ok"></span>Best pick</span>' : ''}
                    ${p.flags.length === 0 ? '<span class="chip chip-ok">Sharp · Eyes open</span>' : p.flags.map(f => `<span class="chip ${f === 'Closed eyes' ? 'chip-danger' : 'chip-warn'}">${esc(f)}</span>`).join('')}
                  </div>
                </div>
                <button type="button" class="btn ${p.pick ? 'btn-primary' : 'btn-secondary'}" data-action="toggle-pick" data-photo="${p.id}">
                  ${p.pick ? `${ICONS.check}<span>Picked</span>` : 'Mark pick'}
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </main>

      ${renderFilmstrip(state)}
    </div>`;
  }

  /* ---------- 3. DEVELOP (+ NL Edit Dock) ---------- */
  function renderDevelop(state, activePhoto) {
    const d = state.develop;
    const def = window.PG_DATA.developDefaults;
    const filterCss = buildFilterCss(d);
    const vigAlpha = Math.max(0, -d.vignette) * 0.008;

    return `<div class="workspace">
      <aside class="panel-left" aria-label="Develop adjustments">
        <div class="panel-header">
          <span class="panel-title">Develop</span>
          <div class="toolbar-group">
            <button type="button" class="btn btn-ghost" data-action="reset-develop">Reset</button>
            ${infoTip('Develop engine', 'Parametric 16-bit linear adjustments rendered by the local Rust engine. Zero credits used.', true)}
          </div>
        </div>
        <div class="panel-scroll">
          <div class="histogram-box">
            <div data-histogram-slot>${renderHistogramSvg(d)}</div>
            <div class="histogram-stats">
              <span>${esc(activePhoto.exif)}</span>
              <span>16-bit</span>
            </div>
          </div>

          <div class="section-block">
            <div class="section-head"><span>White balance</span><span class="section-meta">As shot</span></div>
            ${renderSlider('temp', 'Temperature', d.temp, 2800, 9000, 50, 'K', def.temp, 'develop')}
            ${renderSlider('tint', 'Tint', d.tint, -50, 50, 1, '', def.tint, 'develop')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Exposure</span></div>
            ${renderSlider('exposure', 'Exposure', d.exposure, -2, 2, 0.05, 'EV', def.exposure, 'develop')}
            ${renderSlider('contrast', 'Contrast', d.contrast, -50, 50, 1, '', def.contrast, 'develop')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>High dynamic range</span></div>
            ${renderSlider('highlights', 'Highlights', d.highlights, -100, 100, 1, '', def.highlights, 'develop')}
            ${renderSlider('shadows', 'Shadows', d.shadows, -100, 100, 1, '', def.shadows, 'develop')}
            ${renderSlider('whites', 'Whites', d.whites, -50, 50, 1, '', def.whites, 'develop')}
            ${renderSlider('blacks', 'Blacks', d.blacks, -50, 50, 1, '', def.blacks, 'develop')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Colour & detail</span></div>
            ${renderSlider('saturation', 'Saturation', d.saturation, -50, 50, 1, '', def.saturation, 'develop')}
            ${renderSlider('vibrance', 'Vibrance', d.vibrance, -50, 50, 1, '', def.vibrance, 'develop')}
            ${renderSlider('clarity', 'Clarity', d.clarity, -50, 50, 1, '', def.clarity, 'develop')}
            ${renderSlider('dehaze', 'Dehaze', d.dehaze, -50, 50, 1, '', def.dehaze, 'develop')}
            ${renderSlider('vignette', 'Vignette', d.vignette, -60, 40, 1, '', def.vignette, 'develop')}
          </div>
        </div>
      </aside>

      <main class="stage">
        <div class="stage-toolbar">
          <div class="toolbar-group">
            <button type="button" class="btn btn-ghost" aria-pressed="${state.beforeAfter}" data-action="toggle-ba">
              ${ICONS.split}<span>Before / After</span>
            </button>
            <div class="toolbar-sep"></div>
            <div class="segmented" role="group" aria-label="Viewer surround">
              <button type="button" aria-pressed="${state.viewerBg === 'dark'}" data-action="viewer-bg" data-bg="dark">Dark</button>
              <button type="button" aria-pressed="${state.viewerBg === 'mid'}" data-action="viewer-bg" data-bg="mid">Mid</button>
              <button type="button" aria-pressed="${state.viewerBg === '50'}" data-action="viewer-bg" data-bg="50">50%</button>
            </div>
          </div>
          <div class="toolbar-group">
            <span class="chip mono">Fit 100%</span>
            <span class="chip chip-ok"><span class="dot dot-ok"></span>${esc(activePhoto.variant)}</span>
          </div>
        </div>

        <div class="viewer-canvas ${state.viewerBg === 'mid' ? 'bg-mid' : state.viewerBg === '50' ? 'bg-50' : ''}">
          <div class="photo-stage-frame" data-ba-frame>
            <img src="${activePhoto.src}" alt="${esc(activePhoto.filename)} edited" data-develop-img style="filter:${filterCss}">
            <div data-develop-vignette style="position:absolute;inset:0;pointer-events:none;box-shadow:${vigAlpha > 0 ? `inset 0 0 90px rgba(0,0,0,${vigAlpha.toFixed(2)})` : 'none'}"></div>
            ${state.beforeAfter ? `
              <div class="ba-before-layer" style="clip-path: inset(0 ${100 - state.splitPos}% 0 0)">
                <img src="${activePhoto.src}" alt="${esc(activePhoto.filename)} original">
              </div>
              <div class="ba-divider" style="left:${state.splitPos}%" data-ba-handle role="slider" aria-label="Before and after split" aria-valuemin="5" aria-valuemax="95" aria-valuenow="${Math.round(state.splitPos)}" tabindex="0">
                <span class="ba-handle">⇄</span>
              </div>
              <span class="ba-tag ba-tag-left">Original</span>
              <span class="ba-tag ba-tag-right">Edited · ${esc(activePhoto.variant)}</span>
            ` : ''}
          </div>
        </div>

        ${state.nlOpen ? renderNlDock(state) : ''}

        <div class="tablet-filmstrip" aria-label="Quick filmstrip">
          ${state.photos.map(p => `
            <button type="button" class="tablet-strip-btn ${p.id === state.selectedPhotoId ? 'is-selected' : ''}" data-action="select-photo" data-photo="${p.id}">
              <img src="${p.src}" alt="${esc(p.filename)}">
            </button>
          `).join('')}
        </div>
      </main>

      ${renderFilmstrip(state)}
    </div>`;
  }

  function renderNlDock(state) {
    const selectedCount = state.nlPlan.filter(c => c.checked).length;
    return `<section class="nl-dock" aria-label="Natural-language edit bar">
      <div class="nl-input-row">
        <span style="color:var(--pg-accent-line);display:inline-flex">${ICONS.spark}</span>
        <input type="text" class="nl-input" value="${esc(state.nlPrompt)}" data-input="nl-prompt" aria-label="Describe edit">
        <button type="button" class="btn btn-secondary" data-action="nl-parse">Update plan</button>
        ${infoTip('Natural-language edit', 'Translates plain instructions into inspectable slider values, face masks, and editable AI layers before anything runs.', true)}
        <button type="button" class="icon-btn" data-action="toggle-nl" aria-label="Close prompt bar">${ICONS.close}</button>
      </div>
      <div class="nl-plan-grid">
        ${state.nlPlan.map(item => `
          <label class="nl-change-item ${item.checked ? 'is-checked' : ''}">
            <span class="nl-change-left">
              <input type="checkbox" class="pg-checkbox" ${item.checked ? 'checked' : ''} data-action="nl-toggle" data-id="${item.id}">
              <span>
                <strong style="font-weight:500;color:var(--pg-text)">${esc(item.control)}</strong>
                <span class="section-meta"> · ${esc(item.target)}</span>
              </span>
            </span>
            <span class="mono" style="color:${item.kind === 'AI layer' ? 'var(--pg-warn)' : 'var(--pg-accent-line)'}">${esc(item.delta)}</span>
          </label>
        `).join('')}
      </div>
      <div class="layer-row">
        <span class="section-meta">${state.nlApplied ? 'Applied to sliders' : `${selectedCount} changes ready · 1 cloud credit`}</span>
        <div class="toolbar-group">
          <button type="button" class="btn btn-ghost" data-action="toggle-nl">Discard</button>
          <button type="button" class="btn btn-primary" data-action="nl-apply">${state.nlApplied ? 'Applied' : `Apply ${selectedCount} changes`}</button>
        </div>
      </div>
    </section>`;
  }

  /* ---------- 4. RETOUCH ---------- */
  function renderRetouch(state) {
    const face = state.faces.find(f => f.id === state.activeFaceId) || state.faces[0];
    const photo = state.photos.find(p => p.id === face.photoId) || state.photos[1];
    const samePhotoFaces = state.faces.filter(f => f.photoId === photo.id);

    return `<div class="workspace">
      <aside class="panel-left" aria-label="Per-face retouch">
        <div class="panel-header">
          <span class="panel-title">Retouch</span>
          ${infoTip('Per-face retouch', 'Each detected person receives independent non-destructive sliders and editable landmark masks. Runs locally.')}
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            <div class="section-head"><span>Detected people</span><span class="section-meta mono">${state.faces.length}</span></div>
            ${state.faces.map(f => {
              const fp = state.photos.find(p => p.id === f.photoId);
              return `<button type="button" class="face-card ${f.id === face.id ? 'is-active' : ''}" data-action="select-face" data-face="${f.id}">
                <span class="face-avatar"><img src="${fp.src}" alt="${esc(f.name)}"></span>
                <span style="min-width:0;flex:1">
                  <span style="display:block;font-weight:500;color:var(--pg-text)">${esc(f.name)}</span>
                  <span class="section-meta mono">${esc(fp.filename)}</span>
                </span>
                ${f.id === face.id ? '<span class="dot dot-accent"></span>' : ''}
              </button>`;
            }).join('')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Skin</span><span class="section-meta">Texture kept</span></div>
            ${renderSlider('blemishes', 'Blemishes', face.sliders.blemishes, 0, 100, 1, '', 0, 'retouch')}
            ${renderSlider('evenSkin', 'Even skin', face.sliders.evenSkin, 0, 100, 1, '', 0, 'retouch')}
            ${renderSlider('darkCircles', 'Dark circles', face.sliders.darkCircles, 0, 100, 1, '', 0, 'retouch')}
          </div>

          <div class="section-block">
            <div class="section-head"><span>Eyes, teeth & glare</span></div>
            ${renderSlider('eyeBrighten', 'Eye brighten', face.sliders.eyeBrighten, 0, 100, 1, '', 0, 'retouch')}
            ${renderSlider('teethWhiten', 'Teeth whiten', face.sliders.teethWhiten, 0, 100, 1, '', 0, 'retouch')}
            ${renderSlider('glassesGlare', 'Glasses glare', face.sliders.glassesGlare, 0, 100, 1, '', 0, 'retouch')}
          </div>
        </div>
      </aside>

      <main class="stage">
        <div class="stage-toolbar">
          <div class="toolbar-group">
            <span class="panel-title">${esc(face.name)}</span>
            <span class="chip chip-ok"><span class="dot dot-ok"></span>Local mask</span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-ghost" aria-pressed="${state.showMask}" data-action="toggle-mask">
              ${ICONS.mask}<span>Mask overlay</span>
            </button>
          </div>
        </div>

        <div class="viewer-canvas">
          <div class="photo-stage-frame">
            <img src="${photo.src}" alt="${esc(photo.filename)}">
            ${state.showMask ? `
              <svg class="mask-overlay-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <ellipse cx="${face.box.left + face.box.width / 2}" cy="${face.box.top + face.box.height * 0.52}" rx="${face.box.width * 0.36}" ry="${face.box.height * 0.4}" fill="rgba(78, 184, 196, 0.28)" stroke="#4EB8C4" stroke-width="0.35"/>
              </svg>
            ` : ''}
            ${samePhotoFaces.map(f => `
              <button type="button" class="face-box ${f.id === face.id ? 'is-selected' : ''}"
                style="left:${f.box.left}%;top:${f.box.top}%;width:${f.box.width}%;height:${f.box.height}%"
                data-action="select-face" data-face="${f.id}" aria-label="Select ${esc(f.name)}">
                <span class="face-box-label">${esc(f.name)}</span>
              </button>
            `).join('')}
          </div>
        </div>
        ${state.nlOpen ? renderNlDock(state) : ''}
      </main>

      ${renderFilmstrip(state)}
    </div>`;
  }

  /* ---------- 5. COMPOSITE ---------- */
  function renderComposite(state) {
    const photo = state.photos.find(p => p.id === 'pg-02') || state.photos[0];
    const activeLayer = state.layers.find(l => l.id === state.activeLayerId) || state.layers[0];
    const aiLayer = state.layers.find(l => l.id === 'lyr-ai-1');
    const relightLayer = state.layers.find(l => l.id === 'lyr-ai-2');

    return `<div class="workspace">
      <aside class="panel-left" aria-label="Mask and composite tools">
        <div class="panel-header">
          <span class="panel-title">Selections & tools</span>
          ${infoTip('Composite', 'All generative edits land as reversible layers with saved prompts, model choice, and automated identity checks.')}
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            <div class="section-head"><span>Quick masks</span><span class="section-meta">Local</span></div>
            <button type="button" class="list-row is-active" data-action="noop"><span class="list-row-left">Subject mask</span><span class="row-count">Active</span></button>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Background</span><span class="row-count">Ready</span></button>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Sky</span><span class="row-count">Ready</span></button>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Object hover</span><span class="row-count">Ready</span></button>
          </div>
          <div class="section-block">
            <div class="section-head"><span>Generative actions</span></div>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Remove object</span><span class="row-count">1 cr</span></button>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Generative fill</span><span class="row-count">1 cr</span></button>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Relight scene</span><span class="row-count">Local</span></button>
            <button type="button" class="list-row" data-action="noop"><span class="list-row-left">Harmonize subject</span><span class="row-count">1 cr</span></button>
          </div>
        </div>
      </aside>

      <main class="stage">
        <div class="stage-toolbar">
          <div class="toolbar-group">
            <span class="panel-title">${esc(activeLayer.name)}</span>
            <span class="chip">${esc(activeLayer.type)}</span>
          </div>
          <div class="toolbar-group">
            ${activeLayer.likeness ? `<span class="chip chip-ok"><span class="dot dot-ok"></span>${esc(activeLayer.likeness.label)}</span>` : ''}
            <span class="chip mono" data-active-layer-opacity>${activeLayer.visible ? `${activeLayer.opacity}%` : 'Hidden'}</span>
          </div>
        </div>

        <div class="viewer-canvas">
          <div class="photo-stage-frame">
            <img src="${photo.src}" alt="${esc(photo.filename)}" data-composite-img
              style="filter:${relightLayer && relightLayer.visible ? `brightness(${(1 + relightLayer.opacity * 0.0018).toFixed(3)}) sepia(${(relightLayer.opacity * 0.0015).toFixed(3)})` : 'none'}">
            ${aiLayer && aiLayer.visible ? `
              <div data-ai-patch style="position:absolute;top:10%;right:8%;width:16%;height:14%;border:1.5px dashed var(--pg-accent-line);border-radius:4px;background:rgba(78,184,196,${(aiLayer.opacity / 100 * 0.16).toFixed(2)});pointer-events:none">
                <span data-ai-patch-label style="position:absolute;bottom:-22px;right:0;padding:1px 6px;background:var(--pg-ground);border:1px solid var(--pg-accent-line);border-radius:4px;font-size:11px;color:var(--pg-text);white-space:nowrap">AI patch · ${aiLayer.opacity}%</span>
              </div>
            ` : ''}
          </div>
        </div>
        ${state.nlOpen ? renderNlDock(state) : ''}
      </main>

      <aside class="panel-right" aria-label="Layers panel">
        <div class="panel-header">
          <span class="panel-title">Layers</span>
          <span class="section-meta mono">${state.layers.length}</span>
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            ${state.layers.map(l => `
              <div class="layer-item ${l.id === activeLayer.id ? 'is-selected' : ''}" data-action="select-layer" data-layer="${l.id}">
                <div class="layer-row">
                  <span style="font-weight:500;color:${l.visible ? 'var(--pg-text)' : 'var(--pg-text-3)'}">${esc(l.name)}</span>
                  <button type="button" class="icon-btn" data-action="toggle-layer" data-layer="${l.id}" aria-label="${l.visible ? 'Hide' : 'Show'} ${esc(l.name)}" aria-pressed="${l.visible}">
                    ${l.visible ? ICONS.eye : ICONS.eyeOff}
                  </button>
                </div>
                <div class="layer-row">
                  <span class="section-meta">${esc(l.type)} · ${esc(l.blend)}</span>
                  <span class="mono section-meta" data-layer-opacity-row="${l.id}">${l.opacity}%</span>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="section-block">
            <div class="section-head">
              <span>Layer inspector</span>
              ${infoTip('Likeness check', 'Face embeddings before and after generative edits are compared automatically. Any identity drift is flagged.', true)}
            </div>
            ${renderSlider('layerOpacity', 'Fade / Opacity', activeLayer.opacity, 0, 100, 1, '%', 100, 'layer')}
            <div class="layer-meta-box">
              <div class="kv-row"><span class="kv-key">Model</span><span class="kv-val">${esc(activeLayer.model)}</span></div>
              <div class="kv-row"><span class="kv-key">Mask</span><span class="kv-val">${esc(activeLayer.mask || 'Full frame')}</span></div>
              ${activeLayer.likeness ? `<div class="kv-row"><span class="kv-key">Likeness</span><span class="kv-val" style="color:var(--pg-ok)">${esc(activeLayer.likeness.label)}</span></div>` : ''}
              ${activeLayer.prompt ? `
                <div class="field">
                  <span class="field-label">Saved prompt</span>
                  <div class="prompt-quote">${esc(activeLayer.prompt)}</div>
                </div>
                <button type="button" class="btn btn-secondary" data-action="noop">${ICONS.refresh}<span>Re-run layer</span></button>
              ` : ''}
            </div>
          </div>
        </div>
      </aside>
    </div>`;
  }

  /* ---------- 6. EXPORT RECIPES DIALOG ---------- */
  function renderExportDialog(state) {
    const active = state.recipes.find(r => r.id === state.activeRecipeId) || state.recipes[0];
    const enabledCount = state.recipes.filter(r => r.enabled).length;
    return `<div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="export-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 id="export-title" class="modal-title">
            Export recipes
            ${infoTip('Export recipes', 'Select multiple recipes to render web, print, and proof outputs in one pass from the 16-bit Rust engine.')}
          </h2>
          <button type="button" class="icon-btn" data-action="close-export" aria-label="Close export dialog">${ICONS.close}</button>
        </div>

        <div class="modal-body">
          <div class="modal-recipes">
            <div class="section-head"><span>Recipes</span><span class="section-meta mono">${enabledCount} active</span></div>
            ${state.recipes.map(r => `
              <div class="recipe-row ${r.id === active.id ? 'is-active' : ''}" data-action="select-recipe" data-recipe="${r.id}">
                <label class="nl-change-left" style="cursor:pointer">
                  <input type="checkbox" class="pg-checkbox" ${r.enabled ? 'checked' : ''} data-action="toggle-recipe" data-recipe="${r.id}">
                  <span style="font-weight:500;color:var(--pg-text)">${esc(r.name)}</span>
                </label>
                <span class="badge-fmt">${esc(r.format)}</span>
              </div>
            `).join('')}
          </div>

          <div class="modal-settings">
            <div class="section-head"><span>${esc(active.name)}</span><span class="section-meta">${esc(active.bitDepth)}</span></div>
            <div class="form-grid">
              <div class="field">
                <label class="field-label" for="exp-fmt">Format</label>
                <select id="exp-fmt" class="pg-select"><option selected>${esc(active.format)} (${esc(active.bitDepth)})</option><option>PNG (16-bit)</option><option>PSD (16-bit)</option></select>
              </div>
              <div class="field">
                <label class="field-label" for="exp-icc">Colour profile</label>
                <select id="exp-icc" class="pg-select"><option selected>${esc(active.icc)}</option><option>Display P3</option><option>ProPhoto RGB</option></select>
              </div>
              <div class="field">
                <label class="field-label" for="exp-scale">Scale</label>
                <input id="exp-scale" class="pg-input" value="${esc(active.scale)}">
              </div>
              <div class="field">
                <label class="field-label" for="exp-sharp">Output sharpening</label>
                <input id="exp-sharp" class="pg-input" value="${esc(active.sharpen)}">
              </div>
              <div class="field">
                <label class="field-label" for="exp-wm">Watermark</label>
                <input id="exp-wm" class="pg-input" value="${esc(active.watermark)}">
              </div>
              <div class="field">
                <label class="field-label" for="exp-dir">Destination</label>
                <input id="exp-dir" class="pg-input mono" value="${esc(active.folder)}">
              </div>
            </div>

            <div class="field">
              <label class="field-label" for="exp-name">Naming tokens</label>
              <input id="exp-name" class="pg-input mono" value="${esc(active.naming)}">
              <div class="token-preview">Preview: Kew_Gardens_0412_V2.${active.format.toLowerCase()}</div>
            </div>

            <label class="nl-change-item ${active.c2pa ? 'is-checked' : ''}" style="cursor:pointer">
              <span class="nl-change-left">
                <input type="checkbox" class="pg-checkbox" ${active.c2pa ? 'checked' : ''} data-action="toggle-c2pa" data-recipe="${active.id}">
                <span>Content Credentials (<span class="mono">C2PA</span>)</span>
              </span>
              <span class="chip ${active.c2pa ? 'chip-ok' : ''}">${active.c2pa ? 'Signed' : 'Off'}</span>
            </label>
          </div>
        </div>

        <div class="modal-footer">
          <span class="section-meta mono">4 selected photos · ${enabledCount} recipes · 0 credits</span>
          <div class="toolbar-group">
            <button type="button" class="btn btn-secondary" data-action="close-export">Cancel</button>
            <button type="button" class="btn btn-primary" data-action="close-export">Export ${4 * enabledCount} files</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  /* ---------- 7. CLIENT GALLERY (Daylight Phone View) ---------- */
  function renderClientGalleryInner(state) {
    let photos = state.photos.slice(0, 6);
    if (state.cgFindMe) photos = photos.filter(p => p.people.includes('Bride'));
    if (state.cgFilter === 'fav') photos = photos.filter(p => p.favourite);
    const favCount = state.photos.slice(0, 6).filter(p => p.favourite).length;

    return `<div class="cg-app">
      <header class="cg-header">
        <div>
          <div class="cg-title">Kemi & Dev</div>
          <div class="cg-sub">Kew Gardens · ${photos.length} photos · AI edits disclosed</div>
        </div>
        <span class="badge-fmt" style="background:var(--cg-sunken);border-color:var(--cg-hairline);color:var(--cg-text-2)">Live</span>
      </header>

      <div class="cg-controls">
        <button type="button" class="cg-findme-btn ${state.cgFindMe ? 'is-active' : ''}" data-action="cg-findme">
          ${ICONS.face}
          <span>${state.cgFindMe ? 'Find me: 3 matches (Clear)' : 'Find me in this gallery'}</span>
        </button>
        <div class="cg-pills" role="group" aria-label="Gallery filter">
          <button type="button" class="cg-pill" aria-pressed="${state.cgFilter === 'all'}" data-action="cg-filter" data-filter="all">All</button>
          <button type="button" class="cg-pill" aria-pressed="${state.cgFilter === 'fav'}" data-action="cg-filter" data-filter="fav">Favourites (${favCount})</button>
        </div>
      </div>

      <div class="cg-grid">
        ${photos.map(p => `
          <article class="cg-photo">
            <img src="${p.src}" alt="${esc(p.filename)}">
            <button type="button" class="cg-fav-btn" aria-pressed="${p.favourite}" aria-label="${p.favourite ? 'Remove favourite' : 'Favourite'} ${esc(p.filename)}" data-action="cg-fav" data-photo="${p.id}">
              ${p.favourite ? ICONS.heartFill : ICONS.heart}
            </button>
            <div class="cg-photo-foot mono">
              <span>${esc(p.filename.replace('.ARW', ''))}</span>
              <span>${esc(p.price)}</span>
            </div>
          </article>
        `).join('')}
      </div>

      <footer class="cg-footer">
        <div>
          <div style="font-weight:600;color:var(--cg-text)" class="tnum">${favCount} selected · £${favCount * 12}</div>
          <div class="cg-sub">Full-res downloads</div>
        </div>
        <button type="button" class="cg-cta" data-action="noop">Unlock gallery</button>
      </footer>
    </div>`;
  }

  function renderDeliverWorkstation(state) {
    return `<div class="workspace">
      <aside class="panel-left" aria-label="Delivery settings">
        <div class="panel-header">
          <span class="panel-title">Deliver</span>
          ${infoTip('Live client gallery', 'Guests find their own photos with a selfie, mark favourites, and unlock prints or digital downloads.')}
        </div>
        <div class="panel-scroll">
          <div class="section-block">
            <div class="section-head"><span>Gallery status</span><span class="chip chip-ok"><span class="dot dot-ok"></span>Live</span></div>
            <div class="kv-row"><span class="kv-key">Link</span><span class="kv-val mono">kemi-dev</span></div>
            <div class="kv-row"><span class="kv-key">Find Me search</span><span class="kv-val">On</span></div>
            <div class="kv-row"><span class="kv-key">AI disclosure</span><span class="kv-val">Shown</span></div>
          </div>
          <div class="section-block">
            <div class="section-head"><span>Sales</span></div>
            <div class="kv-row"><span class="kv-key">Single photo</span><span class="kv-val mono">£12</span></div>
            <div class="kv-row"><span class="kv-key">Full gallery</span><span class="kv-val mono">£149</span></div>
            <a class="btn btn-secondary" href="?view=gallery" style="text-decoration:none;margin-top:4px">Open phone view</a>
          </div>
        </div>
      </aside>
      <main class="deliver-stage">
        <div class="phone-frame">${renderClientGalleryInner(state)}</div>
      </main>
      <aside class="panel-right" aria-label="Guest activity">
        <div class="panel-header"><span class="panel-title">Activity</span></div>
        <div class="panel-scroll">
          <div class="kv-row"><span class="kv-key">Guests</span><span class="kv-val mono">42</span></div>
          <div class="kv-row"><span class="kv-key">Find Me scans</span><span class="kv-val mono">31</span></div>
          <div class="kv-row"><span class="kv-key">Favourites</span><span class="kv-val mono">118</span></div>
          <div class="kv-row"><span class="kv-key">Orders</span><span class="kv-val mono">£468</span></div>
        </div>
      </aside>
    </div>`;
  }

  window.PG_VIEWS = {
    buildFilterCss,
    renderHistogramSvg,
    formatSliderValue,
    renderApp(state) {
      if (state.view === 'gallery') {
        return `<div class="gallery-page ${state.capture ? 'is-capture' : ''}">${renderClientGalleryInner(state)}</div>`;
      }
      const activePhoto = state.photos.find(p => p.id === state.selectedPhotoId) || state.photos[0];
      let body = '';
      if (state.view === 'library') body = renderLibrary(state, activePhoto);
      else if (state.view === 'cull') body = renderCull(state);
      else if (state.view === 'retouch') body = renderRetouch(state);
      else if (state.view === 'composite') body = renderComposite(state);
      else if (state.view === 'deliver') body = renderDeliverWorkstation(state);
      else body = renderDevelop(state, activePhoto);

      return `<div class="app-shell">
        ${renderTopBar(state)}
        ${body}
        ${renderStatusBar(state, activePhoto)}
        ${state.exportOpen ? renderExportDialog(state) : ''}
      </div>`;
    }
  };
})();
