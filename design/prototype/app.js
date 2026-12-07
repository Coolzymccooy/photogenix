/* State and interactive controllers for PhotoGenix Phase A prototype. */

(function () {
  const params = new URLSearchParams(window.location.search);
  const initialViewParam = params.get('view') || 'develop';

  const state = {
    project: { ...window.PG_DATA.project },
    photos: window.PG_DATA.photos.map(p => ({ ...p, flags: [...p.flags], people: [...p.people] })),
    faces: window.PG_DATA.retouchFaces.map(f => ({ ...f, sliders: { ...f.sliders } })),
    layers: window.PG_DATA.compositeLayers.map(l => ({ ...l })),
    recipes: window.PG_DATA.exportRecipes.map(r => ({ ...r })),
    develop: { ...window.PG_DATA.developDefaults },

    view: initialViewParam === 'nl-edit' || initialViewParam === 'export' ? 'develop' : initialViewParam,
    selectedPhotoId: initialViewParam === 'retouch' || initialViewParam === 'composite' ? 'pg-02' : 'pg-01',

    libCollection: 'all',
    libMinRating: 0,
    libTag: null,
    libQuery: '',

    cullGroupId: 'grp-2',
    cullFaceZoom: false,

    beforeAfter: true,
    splitPos: 50,
    viewerBg: 'dark',

    activeFaceId: 'face-1',
    showMask: true,

    activeLayerId: 'lyr-ai-1',

    nlOpen: initialViewParam === 'nl-edit',
    nlPrompt: window.PG_DATA.nlDefaultPrompt,
    nlPlan: window.PG_DATA.nlDefaultPlan.map(c => ({ ...c })),
    nlApplied: false,

    exportOpen: initialViewParam === 'export',
    activeRecipeId: 'rec-web',

    cgFindMe: params.get('findme') === '1',
    cgFilter: 'all',
    capture: params.get('capture') === '1'
  };

  const root = document.getElementById('app');

  function render() {
    root.innerHTML = window.PG_VIEWS.renderApp(state);
    bindDragHandle();
  }

  function parseNaturalLanguage(prompt) {
    const p = prompt.toLowerCase();
    const plan = [];
    if (p.includes('warm') || p.includes('350')) {
      plan.push({ id: 'nl-1', target: 'Develop', control: 'White balance', delta: '+350 K', kind: 'Local slider', checked: true, apply: { temp: 6000 } });
    } else if (p.includes('cool')) {
      plan.push({ id: 'nl-1', target: 'Develop', control: 'White balance', delta: '-400 K', kind: 'Local slider', checked: true, apply: { temp: 5100 } });
    }
    if (p.includes('shadow') || p.includes('lift')) {
      plan.push({ id: 'nl-2', target: 'Develop', control: 'Shadows', delta: '+18', kind: 'Local slider', checked: true, apply: { shadows: 42 } });
    }
    if (p.includes('contrast') || p.includes('punch')) {
      plan.push({ id: 'nl-c', target: 'Develop', control: 'Contrast', delta: '+16', kind: 'Local slider', checked: true, apply: { contrast: 28 } });
    }
    if (p.includes('skin') || p.includes('soften')) {
      plan.push({ id: 'nl-3', target: 'Retouch · Person 1', control: 'Even skin', delta: '+22', kind: 'Face mask', checked: true, apply: null });
    }
    if (p.includes('remove') || p.includes('exit')) {
      plan.push({ id: 'nl-4', target: 'Composite', control: 'Remove exit sign', delta: '1 credit', kind: 'AI layer', checked: true, apply: null });
    }
    if (p.includes('vignette')) {
      plan.push({ id: 'nl-v', target: 'Develop', control: 'Vignette', delta: '-18', kind: 'Local slider', checked: true, apply: { vignette: -32 } });
    }
    return plan.length > 0 ? plan : window.PG_DATA.nlDefaultPlan.map(c => ({ ...c }));
  }

  function bindDragHandle() {
    const handle = root.querySelector('[data-ba-handle]');
    const frame = root.querySelector('[data-ba-frame]');
    if (!handle || !frame) return;

    const updatePos = (clientX) => {
      const rect = frame.getBoundingClientRect();
      const pct = Math.max(5, Math.min(95, ((clientX - rect.left) / rect.width) * 100));
      state.splitPos = pct;
      const before = frame.querySelector('.ba-before-layer');
      if (before) before.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      handle.style.left = `${pct}%`;
      handle.setAttribute('aria-valuenow', String(Math.round(pct)));
    };

    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const onMove = (ev) => updatePos(ev.clientX);
      const onUp = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
    });
  }

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'toggle-tip') {
      const wrap = el.closest('[data-infotip]');
      const pinned = wrap.classList.toggle('is-pinned');
      el.setAttribute('aria-expanded', String(pinned));
      return;
    }

    if (action === 'nav') {
      if (el.dataset.view === 'shoot') return;
      state.view = el.dataset.view;
      state.exportOpen = false;
      render();
    } else if (action === 'select-photo') {
      state.selectedPhotoId = el.dataset.photo;
      render();
    } else if (action === 'set-rating') {
      e.stopPropagation();
      const p = state.photos.find(x => x.id === el.dataset.photo);
      if (p) p.rating = Number(el.dataset.rating);
      render();
    } else if (action === 'lib-collection') {
      state.libCollection = el.dataset.collection;
      render();
    } else if (action === 'lib-rating') {
      state.libMinRating = Number(el.dataset.rating);
      render();
    } else if (action === 'lib-tag') {
      state.libTag = state.libTag === el.dataset.tag ? null : el.dataset.tag;
      render();
    } else if (action === 'lib-clear') {
      state.libCollection = 'all';
      state.libMinRating = 0;
      state.libTag = null;
      state.libQuery = '';
      render();
    } else if (action === 'cull-group') {
      state.cullGroupId = el.dataset.group;
      render();
    } else if (action === 'toggle-face-zoom') {
      state.cullFaceZoom = !state.cullFaceZoom;
      render();
    } else if (action === 'toggle-pick') {
      const p = state.photos.find(x => x.id === el.dataset.photo);
      if (p) p.pick = !p.pick;
      render();
    } else if (action === 'toggle-ba') {
      state.beforeAfter = !state.beforeAfter;
      render();
    } else if (action === 'viewer-bg') {
      state.viewerBg = el.dataset.bg;
      render();
    } else if (action === 'reset-develop') {
      state.develop = { ...window.PG_DATA.developDefaults };
      render();
    } else if (action === 'reset-slider') {
      const { group, key, default: defVal } = el.dataset;
      if (group === 'develop') state.develop[key] = Number(defVal);
      if (group === 'retouch') {
        const f = state.faces.find(x => x.id === state.activeFaceId);
        if (f) f.sliders[key] = Number(defVal);
      }
      if (group === 'layer') {
        const l = state.layers.find(x => x.id === state.activeLayerId);
        if (l) l.opacity = Number(defVal);
      }
      render();
    } else if (action === 'select-face') {
      state.activeFaceId = el.dataset.face;
      const f = state.faces.find(x => x.id === state.activeFaceId);
      if (f) state.selectedPhotoId = f.photoId;
      render();
    } else if (action === 'toggle-mask') {
      state.showMask = !state.showMask;
      render();
    } else if (action === 'select-layer') {
      state.activeLayerId = el.dataset.layer;
      render();
    } else if (action === 'toggle-layer') {
      e.stopPropagation();
      const l = state.layers.find(x => x.id === el.dataset.layer);
      if (l) l.visible = !l.visible;
      render();
    } else if (action === 'toggle-nl') {
      state.nlOpen = !state.nlOpen;
      if (state.nlOpen && !['develop', 'retouch', 'composite'].includes(state.view)) {
        state.view = 'develop';
      }
      render();
    } else if (action === 'nl-parse') {
      state.nlPlan = parseNaturalLanguage(state.nlPrompt);
      state.nlApplied = false;
      render();
    } else if (action === 'nl-apply') {
      state.nlPlan.forEach(item => {
        if (item.checked && item.apply) Object.assign(state.develop, item.apply);
      });
      state.nlApplied = true;
      render();
    } else if (action === 'open-export') {
      state.exportOpen = true;
      render();
    } else if (action === 'close-export') {
      state.exportOpen = false;
      render();
    } else if (action === 'select-recipe') {
      state.activeRecipeId = el.dataset.recipe;
      render();
    } else if (action === 'cg-findme') {
      state.cgFindMe = !state.cgFindMe;
      render();
    } else if (action === 'cg-filter') {
      state.cgFilter = el.dataset.filter;
      render();
    } else if (action === 'cg-fav') {
      const p = state.photos.find(x => x.id === el.dataset.photo);
      if (p) p.favourite = !p.favourite;
      render();
    }
  });

  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.action === 'nl-toggle') {
      const item = state.nlPlan.find(x => x.id === el.dataset.id);
      if (item) item.checked = el.checked;
      state.nlApplied = false;
      render();
    } else if (el.dataset.action === 'toggle-recipe') {
      e.stopPropagation();
      const r = state.recipes.find(x => x.id === el.dataset.recipe);
      if (r) r.enabled = el.checked;
      render();
    } else if (el.dataset.action === 'toggle-c2pa') {
      const r = state.recipes.find(x => x.id === el.dataset.recipe);
      if (r) r.c2pa = el.checked;
      render();
    }
  });

  function updateSliderLive(el, sliderGroup, sliderKey, val) {
    const min = Number(el.min);
    const unit = el.dataset.sliderUnit || '';
    const defVal = Number(el.dataset.sliderDefault);

    const valBtn = root.querySelector(`[data-val-for="${sliderGroup}:${sliderKey}"]`);
    if (valBtn) valBtn.textContent = window.PG_VIEWS.formatSliderValue(val, min, unit);

    const dot = root.querySelector(`[data-dot-for="${sliderGroup}:${sliderKey}"]`);
    if (dot) dot.style.visibility = val !== defVal ? 'visible' : 'hidden';

    if (sliderGroup === 'develop') {
      const img = root.querySelector('[data-develop-img]');
      if (img) img.style.filter = window.PG_VIEWS.buildFilterCss(state.develop);
      const vig = root.querySelector('[data-develop-vignette]');
      if (vig) {
        const alpha = Math.max(0, -state.develop.vignette) * 0.008;
        vig.style.boxShadow = alpha > 0 ? `inset 0 0 90px rgba(0,0,0,${alpha.toFixed(2)})` : 'none';
      }
      const histSlot = root.querySelector('[data-histogram-slot]');
      if (histSlot) histSlot.innerHTML = window.PG_VIEWS.renderHistogramSvg(state.develop);
    } else if (sliderGroup === 'layer') {
      const activeLayer = state.layers.find(x => x.id === state.activeLayerId);
      if (!activeLayer) return;
      const chip = root.querySelector('[data-active-layer-opacity]');
      if (chip) chip.textContent = activeLayer.visible ? `${val}%` : 'Hidden';
      const rowVal = root.querySelector(`[data-layer-opacity-row="${activeLayer.id}"]`);
      if (rowVal) rowVal.textContent = `${val}%`;
      if (activeLayer.id === 'lyr-ai-1') {
        const patch = root.querySelector('[data-ai-patch]');
        if (patch) patch.style.background = `rgba(78,184,196,${(val / 100 * 0.16).toFixed(2)})`;
        const patchLabel = root.querySelector('[data-ai-patch-label]');
        if (patchLabel) patchLabel.textContent = `AI patch · ${val}%`;
      } else if (activeLayer.id === 'lyr-ai-2') {
        const compImg = root.querySelector('[data-composite-img]');
        if (compImg && activeLayer.visible) {
          compImg.style.filter = `brightness(${(1 + val * 0.0018).toFixed(3)}) sepia(${(val * 0.0015).toFixed(3)})`;
        }
      }
    }
  }

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.input === 'lib-query') {
      state.libQuery = el.value;
      render();
      const input = root.querySelector('[data-input="lib-query"]');
      if (input) { input.focus(); input.setSelectionRange(state.libQuery.length, state.libQuery.length); }
      return;
    }
    if (el.dataset.input === 'nl-prompt') {
      state.nlPrompt = el.value;
      return;
    }
    if (el.dataset.sliderGroup) {
      const val = Number(el.value);
      const { sliderGroup, sliderKey } = el.dataset;
      if (sliderGroup === 'develop') state.develop[sliderKey] = val;
      if (sliderGroup === 'retouch') {
        const f = state.faces.find(x => x.id === state.activeFaceId);
        if (f) f.sliders[sliderKey] = val;
      }
      if (sliderGroup === 'layer') {
        const l = state.layers.find(x => x.id === state.activeLayerId);
        if (l) l.opacity = val;
      }
      updateSliderLive(el, sliderGroup, sliderKey, val);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      let changed = false;
      root.querySelectorAll('[data-infotip].is-pinned').forEach(w => {
        w.classList.remove('is-pinned');
        const b = w.querySelector('.infotip-btn');
        if (b) b.setAttribute('aria-expanded', 'false');
      });
      if (state.exportOpen) { state.exportOpen = false; changed = true; }
      else if (state.nlOpen) { state.nlOpen = false; changed = true; }
      if (changed) render();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      state.nlOpen = !state.nlOpen;
      if (state.nlOpen && !['develop', 'retouch', 'composite'].includes(state.view)) {
        state.view = 'develop';
      }
      render();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      state.exportOpen = !state.exportOpen;
      render();
    }
  });

  render();
})();
