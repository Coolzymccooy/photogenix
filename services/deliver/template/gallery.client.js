/* PhotoGenix client gallery. Runs inside an exported gallery page: no libraries, no network, text set only as text. */
(function () {
  'use strict';

  var G = JSON.parse(document.getElementById('gallery-data').textContent);
  var STORE = 'photogenix-gallery-' + G.id;
  var money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: G.currency });
  var photoById = new Map(G.photos.map(function (p) { return [p.id, p]; }));
  var productById = new Map(G.products.map(function (p) { return [p.id, p]; }));
  var byId = function (id) { return document.getElementById(id); };

  /* ---------- building elements ---------- */

  function el(tag, props) {
    var node = document.createElement(tag);
    Object.entries(props || {}).forEach(function (e) {
      if (e[0] === 'text') node.textContent = e[1];
      else if (e[0] === 'on') Object.entries(e[1]).forEach(function (h) { node.addEventListener(h[0], h[1]); });
      else if (e[1] === true) node.setAttribute(e[0], '');
      else if (e[1] !== false && e[1] !== undefined) node.setAttribute(e[0], e[1]);
    });
    for (var i = 2; i < arguments.length; i += 1) if (arguments[i]) node.append(arguments[i]);
    return node;
  }

  var ICONS = {
    heart: 'M12 20.5 4.2 12.8a5 5 0 0 1 7.1-7l.7.7.7-.7a5 5 0 0 1 7.1 7Z',
    close: 'M6 6l12 12M18 6 6 18',
    prev: 'M15 5l-7 7 7 7',
    next: 'M9 5l7 7-7 7',
  };

  function icon(name) {
    var ns = 'http' + '://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    var attrs = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: name };
    Object.entries(attrs).forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  function say(text) {
    // Outside an open dialog nothing is announced, so each dialog carries its own live region.
    (document.querySelector('dialog[open] .live') || byId('live')).textContent = text;
  }

  var count = function (n, one, many) { return n + ' ' + (n === 1 ? one : many); };
  var price = function (minor) { return money.format(minor / 100); };
  var clampQuantity = function (v) { return Math.min(G.limits.quantity, Math.max(1, Math.round(Number(v)) || 1)); };

  /* ---------- the client's choices, kept in this browser ---------- */

  function newId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  function load() {
    var s = {};
    try {
      s = JSON.parse(localStorage.getItem(STORE)) || {};
    } catch (e) {
      s = {};
    }
    var known = function (id) { return photoById.has(id); };
    var comments = s.comments && typeof s.comments === 'object' ? s.comments : {};
    var client = s.client && typeof s.client === 'object' ? s.client : {};
    return {
      responseId: typeof s.responseId === 'string' && /^[a-z0-9-]{8,64}$/i.test(s.responseId) ? s.responseId : newId(),
      open: s.open === true,
      favourites: new Set((Array.isArray(s.favourites) ? s.favourites : []).filter(known)),
      comments: new Map(Object.entries(comments).filter(function (c) { return known(c[0]) && typeof c[1] === 'string'; })),
      order: (Array.isArray(s.order) ? s.order : []).filter(function (l) { return l && known(l.photo) && productById.has(l.product) && Number.isInteger(l.quantity) && l.quantity > 0 && l.quantity <= G.limits.quantity; }).slice(0, G.limits.orderLines),
      client: { name: String(client.name || G.client).slice(0, G.limits.name), email: String(client.email || '').slice(0, G.limits.email), note: String(client.note || '').slice(0, G.limits.note) },
    };
  }

  var state = load();
  var onlyFavourites = false;

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ responseId: state.responseId, open: state.open, favourites: Array.from(state.favourites), comments: Object.fromEntries(state.comments), order: state.order, client: state.client }));
    } catch (e) {
      /* Private window or full storage: choices last until the page closes. */
    }
    drawBar();
  }

  function lineTotal(l) {
    return productById.get(l.product).price * l.quantity;
  }

  function orderTotal() {
    return state.order.reduce(function (sum, l) { return sum + lineTotal(l); }, 0);
  }

  function buildResponse() {
    return {
      format: G.format,
      version: G.version,
      galleryId: G.id,
      responseId: state.responseId,
      createdAt: new Date().toISOString(),
      client: { name: state.client.name, email: state.client.email, note: state.client.note },
      favourites: G.photos.filter(function (p) { return state.favourites.has(p.id); }).map(function (p) { return p.id; }),
      comments: G.photos.filter(function (p) { return state.comments.has(p.id); }).map(function (p) { return { photo: p.id, text: state.comments.get(p.id) }; }),
      order: state.order.map(function (l) { return { photo: l.photo, product: l.product, quantity: l.quantity }; }),
    };
  }

  /* ---------- favourites ---------- */

  function favouriteButton(photo, label) {
    var on = function () { return state.favourites.has(photo.id); };
    var b = el('button', { type: 'button', class: label ? 'labelled' : 'icon', 'aria-pressed': String(on()), 'data-favourite': photo.id, 'aria-label': label ? undefined : 'Favourite ' + photo.name }, icon('heart'), label && el('span', { text: label }));
    b.addEventListener('click', function () {
      if (on()) state.favourites.delete(photo.id);
      else state.favourites.add(photo.id);
      document.querySelectorAll('[data-favourite]').forEach(function (x) {
        x.setAttribute('aria-pressed', String(state.favourites.has(x.getAttribute('data-favourite'))));
      });
      save();
    });
    return b;
  }

  /* ---------- dialogs ---------- */

  function dialog(title, className) {
    var close = el('button', { type: 'button', class: 'icon', 'aria-label': 'Close', on: { click: function () { d.close(); } } }, icon('close'));
    var heading = el('h2', { text: title, id: 'dialog-title' });
    var head = el('div', { class: 'dialog-head' }, heading, close);
    var d = el('dialog', { class: className, 'aria-labelledby': 'dialog-title' }, el('p', { class: 'sr-only live', role: 'status' }));
    d.addEventListener('close', function () { d.remove(); });
    document.body.append(d);
    return { root: d, head: head, heading: heading };
  }

  function field(label, control) {
    return el('label', { class: 'field' }, el('span', { text: label }), control);
  }

  /* ---------- one photo ---------- */

  function shown() {
    return onlyFavourites ? G.photos.filter(function (p) { return state.favourites.has(p.id); }) : G.photos;
  }

  function addToOrder(photo, productId, quantity) {
    var same = state.order.find(function (l) { return l.photo === photo.id && l.product === productId; });
    if (!same && state.order.length >= G.limits.orderLines) {
      say('Order is full');
      return false;
    }
    state.order = same
      ? state.order.map(function (l) { return l === same ? { photo: l.photo, product: l.product, quantity: clampQuantity(l.quantity + quantity) } : l; })
      : state.order.concat([{ photo: photo.id, product: productId, quantity: quantity }]);
    save();
    return true;
  }

  function printForm(photo) {
    var product = el('select', {});
    G.products.forEach(function (p) { product.append(el('option', { value: p.id, text: p.label + ', ' + price(p.price) })); });
    var quantity = el('input', { type: 'number', min: '1', max: String(G.limits.quantity), value: '1', inputmode: 'numeric' });
    var add = el('button', { type: 'button', text: 'Add to order' });
    add.addEventListener('click', function () {
      if (!addToOrder(photo, product.value, clampQuantity(quantity.value))) {
        add.textContent = 'Order is full';
        return;
      }
      quantity.value = '1';
      add.textContent = 'Added';
      say('Added to order');
      setTimeout(function () { add.textContent = 'Add to order'; }, 1500);
    });
    return el('div', { class: 'add' }, field('Print', product), field('Quantity', quantity), add);
  }

  function openPhoto(id) {
    var photos = shown();
    var index = photos.findIndex(function (p) { return p.id === id; });
    if (index < 0) return;
    var d = dialog('', 'viewer');
    var img = el('img', { alt: '' });
    var prev = el('button', { type: 'button', class: 'icon prev', 'aria-label': 'Previous photo' }, icon('prev'));
    var next = el('button', { type: 'button', class: 'icon next', 'aria-label': 'Next photo' }, icon('next'));
    var side = el('div', { class: 'side dialog-body' });

    function show(i) {
      index = i;
      var p = photos[i];
      img.src = p.src;
      img.alt = 'Photo ' + p.name;
      d.heading.textContent = p.name + ' (' + (i + 1) + ' of ' + photos.length + ')';
      prev.disabled = i === 0;
      next.disabled = i === photos.length - 1;
      var comment = el('textarea', { maxlength: String(G.limits.comment) });
      comment.value = state.comments.get(p.id) || '';
      comment.addEventListener('input', function () {
        if (comment.value.trim()) state.comments.set(p.id, comment.value);
        else state.comments.delete(p.id);
        save();
      });
      side.replaceChildren(favouriteButton(p, 'Favourite'), field('Comment', comment));
      if (G.products.length) side.append(printForm(p));
    }
    function go(step) {
      var i = index + step;
      if (i < 0 || i >= photos.length) return;
      show(i);
      say(d.heading.textContent);
    }
    prev.addEventListener('click', function () { go(-1); });
    next.addEventListener('click', function () { go(1); });
    // On the document: moving to another photo replaces the side panel, and focus with it.
    function onKey(e) {
      if (/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    }
    document.addEventListener('keydown', onKey);
    d.root.addEventListener('close', function () {
      document.removeEventListener('keydown', onKey);
      drawGrid();
      var back = document.querySelector('[data-open="' + photos[index].id + '"]');
      if (back) back.focus();
    });
    d.root.append(el('div', { class: 'viewer-layout' }, d.head, el('div', { class: 'stage' }, img, prev, next), side));
    show(index);
    d.root.showModal();
  }

  /* ---------- order ---------- */

  function openOrder() {
    var d = dialog('Your order');
    var body = el('div', { class: 'dialog-body' });
    function draw() {
      if (state.order.length === 0) {
        body.replaceChildren(el('p', { text: 'No prints yet. Open a photo to add one.' }));
        return;
      }
      var total = el('span', { text: price(orderTotal()) });
      var lines = el('ul', { class: 'lines' });
      state.order.forEach(function (l, i) {
        var photo = photoById.get(l.photo);
        var what = photo.name + ', ' + productById.get(l.product).label;
        var cost = el('span', { class: 'price', text: price(lineTotal(l)) });
        var quantity = el('input', { type: 'number', min: '1', max: String(G.limits.quantity), value: String(l.quantity), inputmode: 'numeric', 'aria-label': 'Quantity, ' + what });
        quantity.addEventListener('change', function () {
          var n = clampQuantity(quantity.value);
          quantity.value = String(n);
          state.order = state.order.map(function (x, j) { return j === i ? { photo: x.photo, product: x.product, quantity: n } : x; });
          save();
          cost.textContent = price(lineTotal(state.order[i]));
          total.textContent = price(orderTotal());
        });
        var remove = el('button', { type: 'button', class: 'icon', 'aria-label': 'Remove ' + what }, icon('close'));
        remove.addEventListener('click', function () {
          state.order = state.order.filter(function (_, j) { return j !== i; });
          save();
          draw();
          d.head.querySelector('button').focus();
        });
        lines.append(el('li', {}, el('img', { src: photo.thumb, alt: '' }), el('span', { class: 'what', text: what }), quantity, cost, remove));
      });
      body.replaceChildren(
        lines,
        el('p', { class: 'total' }, el('span', { text: 'Total' }), total),
        el('p', { class: 'small', text: 'No payment is taken here. Your photographer will confirm the order with you.' }),
        el('div', { class: 'actions' }, el('button', { type: 'button', class: 'primary', text: 'Send choices', on: { click: function () { d.root.close(); openSend(); } } })),
      );
    }
    draw();
    d.root.append(d.head, body);
    d.root.showModal();
  }

  /* ---------- sending choices ---------- */

  function download(json) {
    var url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    var a = el('a', { href: url, download: G.file });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function openSend() {
    var d = dialog('Send your choices');
    var detail = function (key, label, control) {
      control.value = state.client[key];
      control.setAttribute('maxlength', String(G.limits[key]));
      control.addEventListener('input', function () {
        state.client = Object.assign({}, state.client, { [key]: control.value });
        save();
      });
      return field(label, control);
    };
    var json = function () { return JSON.stringify(buildResponse()); };
    var status = el('p', { class: 'small', role: 'status' });
    var manual = el('textarea', { readonly: true, hidden: true, 'aria-label': 'Choices to copy' });

    var saveButton = el('button', { type: 'button', class: 'primary', text: 'Download file' });
    saveButton.addEventListener('click', function () {
      download(json());
      status.textContent = 'Saved as ' + G.file;
    });

    var email = el('button', { type: 'button', text: 'Email' });
    email.addEventListener('click', function () {
      var body = json();
      // Long mailto links are cut short by many mail apps: past this size the file is saved to attach instead.
      if (encodeURIComponent(body).length > 1800) {
        download(body);
        status.textContent = 'Attach ' + G.file;
        body = 'My choices are in the attached file.';
      }
      el('a', { href: 'mailto:' + encodeURIComponent(G.replyEmail).replace('%40', '@') + '?subject=' + encodeURIComponent('My choices: ' + G.title) + '&body=' + encodeURIComponent(body) }).click();
    });

    var copy = el('button', { type: 'button', text: 'Copy' });
    copy.addEventListener('click', function () {
      var text = json();
      var fallback = function () {
        manual.value = text;
        manual.hidden = false;
        manual.focus();
        manual.select();
        status.textContent = 'Copy the text above';
      };
      if (!navigator.clipboard) return fallback();
      navigator.clipboard.writeText(text).then(function () { status.textContent = 'Copied'; }, fallback);
    });

    d.root.append(
      d.head,
      el('div', { class: 'dialog-body' },
        el('p', { text: summary() }),
        detail('name', 'Your name', el('input', { type: 'text', autocomplete: 'name' })),
        detail('email', 'Your email', el('input', { type: 'email', autocomplete: 'email' })),
        detail('note', 'Message', el('textarea', {})),
        el('p', { class: 'small', text: 'Nothing is sent from this page. Download the file, or copy or email it, to your photographer.' }),
        el('div', { class: 'actions' }, saveButton, email, copy),
        manual,
        status),
    );
    d.root.showModal();
  }

  /* ---------- the page ---------- */

  function summary() {
    var parts = [count(state.favourites.size, 'favourite', 'favourites')];
    if (state.comments.size) parts.push(count(state.comments.size, 'comment', 'comments'));
    var prints = state.order.reduce(function (n, l) { return n + l.quantity; }, 0);
    if (prints) parts.push(count(prints, 'print', 'prints') + ', ' + price(orderTotal()));
    return parts.join(' · ');
  }

  function drawBar() {
    var text = byId('summary');
    if (text) text.textContent = summary();
  }

  function drawGrid() {
    var photos = shown();
    var grid = el('ul', { class: 'grid', 'aria-label': 'Photos' });
    photos.forEach(function (p) {
      var open = el('button', { type: 'button', class: 'thumb', 'data-open': p.id, 'aria-label': 'Open ' + p.name, on: { click: function () { openPhoto(p.id); } } },
        el('img', { src: p.thumb, alt: '', loading: 'lazy', width: String(p.width), height: String(p.height) }));
      grid.append(el('li', { class: 'photo' }, open, el('div', { class: 'photo-row' }, el('span', { class: 'photo-name', text: p.name }), favouriteButton(p))));
    });
    byId('main').replaceChildren(photos.length ? grid : el('p', { class: 'notice', text: 'No favourites yet' }));
  }

  function start() {
    var all = byId('show-all');
    var favourites = byId('show-favourites');
    var filter = function (only) {
      onlyFavourites = only;
      all.setAttribute('aria-pressed', String(!only));
      favourites.setAttribute('aria-pressed', String(only));
      drawGrid();
    };
    all.addEventListener('click', function () { filter(false); });
    favourites.addEventListener('click', function () { filter(true); });
    byId('filters').hidden = false;
    byId('bar').append(
      el('p', { id: 'summary', role: 'status' }),
      G.products.length ? el('button', { type: 'button', text: 'Order', on: { click: openOrder } }) : '',
      el('button', { type: 'button', class: 'primary', text: 'Send choices', on: { click: openSend } }),
    );
    byId('bar').hidden = false;
    drawGrid();
    drawBar();
  }

  function accessHash(galleryId, code) {
    var s = galleryId + '\n' + code.trim().normalize('NFC');
    var h1 = 0xdeadbeef;
    var h2 = 0x41c6ce57;
    for (var i = 0; i < s.length; i += 1) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }

  function askCode() {
    var code = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', required: true });
    var problem = el('p', { class: 'small', role: 'alert' });
    var form = el('form', { class: 'gate' }, field('Access code', code), el('button', { type: 'submit', class: 'primary', text: 'Open gallery' }), problem);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (accessHash(G.id, code.value) !== G.codeHash) {
        problem.textContent = 'That code did not work';
        code.focus();
        return;
      }
      state.open = true;
      save();
      start();
    });
    byId('main').replaceChildren(form);
  }

  var now = new Date();
  var today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  if (G.expires && today > G.expires) byId('main').replaceChildren(el('p', { class: 'notice', text: 'This gallery has closed. Please ask your photographer for a new one.' }));
  else if (G.codeHash && !state.open) askCode();
  else start();
})();
