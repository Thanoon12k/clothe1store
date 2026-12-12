// KALDR — application shell: loader, scroll story, shop, product drawer, bag & checkout.
import { audio } from './audio.js';
import { Stage, Viewer, renderThumbnails } from './scene.js';

const DATA = window.__KALDR__ || { products: [] };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isTouch = matchMedia('(pointer: coarse)').matches;
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const HEART = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.2 5.2 3 1.6-1.8 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode */ } },
};

const state = {
  products: DATA.products,
  bySlug: new Map(DATA.products.map((p) => [p.slug, p])),
  thumbs: {},
  cart: store.get('kaldr-cart', []),
  liked: new Set(store.get('kaldr-liked', [])),
  filter: { cat: 'all', q: '', sort: '', fit: '' },
  drop: { colorIdx: 0, size: null },
  pdp: null,
  cardColor: {},
  entered: false,
};
const featured = DATA.featured || DATA.products[0];
let stage = null, viewer = null;
window.__kaldr = { get stage() { return stage; } };

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Something went wrong — try again.');
  return json;
}

function thumb(slug, colorKey) {
  const t = state.thumbs[slug];
  if (!t) return '';
  return t[colorKey] || Object.values(t)[0] || '';
}

/* ================================================================ */
/* Split text                                                        */
/* ================================================================ */
function splitText(root = document) {
  $$('[data-split]', root).forEach((el) => {
    if (el.dataset.splitDone) return;
    el.dataset.splitDone = '1';
    let i = 0;
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            const w = document.createElement('span');
            w.className = 'w';
            const wi = document.createElement('span');
            wi.className = 'wi';
            wi.style.setProperty('--i', i++);
            wi.textContent = part;
            w.appendChild(wi);
            frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      });
    };
    walk(el);
  });
}

const revealIO = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
  });
}, { threshold: 0.25 });

/* ================================================================ */
/* Smooth scroll (desktop wheel)                                     */
/* ================================================================ */
const scroller = {
  enabled: false, target: 0, current: 0, active: false, locked: false, vel: 0, last: 0,
  init() {
    this.target = this.current = this.last = scrollY;
    if (isTouch || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.enabled = true;
    document.documentElement.classList.add('has-smooth');
    addEventListener('wheel', (e) => {
      if (e.ctrlKey || this.locked) return;
      if (e.target.closest('.pdp, .cart, select')) return;
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      this.target = clamp(this.target + d, 0, this.max());
      this.active = true;
    }, { passive: false });
    addEventListener('scroll', () => { if (!this.active) this.target = this.current = scrollY; }, { passive: true });
    addEventListener('keydown', () => { this.active = false; });
  },
  max() { return document.documentElement.scrollHeight - innerHeight; },
  to(y) {
    y = clamp(y, 0, this.max());
    if (!this.enabled) { scrollTo({ top: y, behavior: 'smooth' }); return; }
    this.target = y; this.active = true;
  },
  step(dt) {
    if (this.enabled && this.active && !this.locked) {
      this.current = damp(this.current, this.target, 7.5, dt);
      if (Math.abs(this.target - this.current) < 0.4) { this.current = this.target; this.active = false; }
      scrollTo(0, this.current);
    }
    const y = scrollY;
    this.vel = damp(this.vel, (y - this.last) / Math.max(dt, 0.001), 6, dt);
    this.last = y;
  },
};

function lockScroll(on) {
  scroller.locked = on;
  document.body.style.overflow = on ? 'hidden' : '';
  if (!on) scroller.target = scroller.current = scrollY;
}

/* ================================================================ */
/* Cursor + magnetic + hover sounds                                  */
/* ================================================================ */
const cursor = {
  el: $('#cursor'), label: $('#cursorLabel'), x: innerWidth / 2, y: innerHeight / 2, rx: innerWidth / 2, ry: innerHeight / 2, mode: '',
  set(mode, label) {
    if (mode === this.mode && (!label || label === this.label.textContent)) return;
    this.el.classList.remove('is-link', 'is-view', 'is-drag');
    if (mode) this.el.classList.add('is-' + mode);
    if (label) this.label.textContent = label;
    this.mode = mode;
  },
  step(dt) {
    this.rx = damp(this.rx, this.x, 14, dt);
    this.ry = damp(this.ry, this.y, 14, dt);
    this.el.firstElementChild.style.transform = `translate3d(${this.rx}px, ${this.ry}px, 0)`;
    this.el.lastElementChild.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
  },
};
addEventListener('pointermove', (e) => { cursor.x = e.clientX; cursor.y = e.clientY; }, { passive: true });
document.addEventListener('pointerleave', () => cursor.el.classList.add('is-hidden'));
document.addEventListener('pointerenter', () => cursor.el.classList.remove('is-hidden'));

function bindMagnetic(root = document) {
  if (isTouch) return;
  $$('[data-magnetic]', root).forEach((el) => {
    if (el.dataset.magBound) return;
    el.dataset.magBound = '1';
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      el.style.transform = `translate(${dx * 0.22}px, ${dy * 0.35}px)`;
    });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  });
}

document.addEventListener('pointerover', (e) => {
  const t = e.target.closest('a, button, .card, select, input, label');
  if (!t) return;
  if (t.closest('.loader')) return;
  if (t.matches('a, button, select')) audio.hover();
}, { passive: true });

document.addEventListener('click', (e) => {
  const t = e.target.closest('a, button');
  if (t && !t.closest('[data-quiet]')) audio.click();
});

/* ================================================================ */
/* Toasts + confetti + fly-to-bag                                    */
/* ================================================================ */
function toast(html, { type = '', img = '', icon = '', timeout = 4200, onClick } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' toast--' + type : '');
  el.innerHTML = `<div class="toast__img">${img ? `<img src="${img}" alt="">` : icon}</div><div>${html}</div>`;
  if (onClick) { el.style.cursor = 'pointer'; el.addEventListener('click', () => { onClick(); dismiss(); }); }
  const box = $('#toasts');
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  const dismiss = () => { el.classList.add('out'); setTimeout(() => el.remove(), 500); };
  setTimeout(dismiss, timeout);
  return el;
}

const confetti = (() => {
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  let parts = [], running = false;
  const colors = ['#e8642c', '#2c6fd1', '#3c7d55', '#f2c230', '#b9a3d9', '#111113', '#ff7eb6'];
  const tick = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    parts = parts.filter((p) => p.y < cv.height + 40 && p.life > 0);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.99; p.vy *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= 1;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      ctx.restore();
    }
    if (parts.length) requestAnimationFrame(tick); else { running = false; ctx.clearRect(0, 0, cv.width, cv.height); }
  };
  return (n = 160, x = innerWidth / 2, y = innerHeight * 0.4) => {
    cv.width = innerWidth; cv.height = innerHeight;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 6 + Math.random() * 12;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 8, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, w: 6 + Math.random() * 8, h: 10 + Math.random() * 10, c: colors[i % colors.length], life: 260 });
    }
    if (!running) { running = true; tick(); }
  };
})();

function flyToBag(src, from) {
  const target = $('#cartBtn').getBoundingClientRect();
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  Object.assign(img.style, {
    position: 'fixed', zIndex: 500, left: 0, top: 0, width: '120px', borderRadius: '18px', pointerEvents: 'none',
    background: 'radial-gradient(120% 90% at 50% 10%, #fbfaf7, #e2dfd8)', boxShadow: '0 20px 40px -10px rgba(0,0,0,.35)',
  });
  document.body.appendChild(img);
  const sx = from.left + from.width / 2 - 60, sy = from.top + from.height / 2 - 75;
  const ex = target.left + target.width / 2 - 60, ey = target.top + target.height / 2 - 75;
  const mx = (sx + ex) / 2, my = Math.min(sy, ey) - 160;
  const anim = img.animate([
    { transform: `translate(${sx}px, ${sy}px) scale(0.6) rotate(0deg)`, opacity: 0 },
    { transform: `translate(${sx}px, ${sy - 30}px) scale(1) rotate(-6deg)`, opacity: 1, offset: 0.18 },
    { transform: `translate(${mx}px, ${my}px) scale(0.75) rotate(8deg)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${ex}px, ${ey}px) scale(0.12) rotate(20deg)`, opacity: 0.4 },
  ], { duration: 1000, easing: 'cubic-bezier(.5,0,.3,1)' });
  anim.onfinish = () => {
    img.remove();
    const b = $('#cartBtn');
    b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
  };
}

/* ================================================================ */
/* Bag                                                               */
/* ================================================================ */
const cart = {
  save() { store.set('kaldr-cart', state.cart); this.render(); },
  count() { return state.cart.reduce((n, i) => n + i.qty, 0); },
  subtotal() { return state.cart.reduce((n, i) => n + (state.bySlug.get(i.slug)?.price || 0) * i.qty, 0); },
  add(slug, colorKey, size, qty = 1, fromEl) {
    const p = state.bySlug.get(slug);
    if (!p) return;
    const stock = p.stock?.[colorKey]?.[size] ?? 99;
    const id = `${slug}|${colorKey}|${size}`;
    const line = state.cart.find((l) => l.id === id);
    const have = line ? line.qty : 0;
    if (have + qty > stock) {
      audio.error();
      toast(`Only <b>${stock}</b> left in ${esc(size)} — you already have ${have}.`, { type: 'err', icon: '!' });
      return false;
    }
    if (line) line.qty += qty; else state.cart.push({ id, slug, color: colorKey, size, qty });
    this.save();
    audio.addToCart();
    const color = p.colors.find((c) => c.key === colorKey);
    const src = thumb(slug, colorKey);
    if (fromEl && src) flyToBag(src, fromEl.getBoundingClientRect());
    toast(`<b>${esc(p.name)}</b> added to your bag<small>${esc(color?.name || '')} · ${esc(size)}${qty > 1 ? ' · ×' + qty : ''}</small>`, { img: src, type: 'ok', onClick: () => openCart() });
    return true;
  },
  setQty(id, qty) {
    const l = state.cart.find((x) => x.id === id);
    if (!l) return;
    const p = state.bySlug.get(l.slug);
    const max = p?.stock?.[l.color]?.[l.size] ?? 10;
    if (qty > max) { audio.error(); toast(`That's all we have in ${esc(l.size)}.`, { type: 'err', icon: '!' }); return; }
    if (qty <= 0) { state.cart = state.cart.filter((x) => x.id !== id); audio.remove(); } else { l.qty = qty; audio.tick(); }
    this.save();
  },
  render() {
    const n = this.count();
    $('#cartCount').textContent = n;
    $('#cartHeadCount').textContent = n ? `(${n})` : '';
    const sub = this.subtotal();
    const free = DATA.freeShipping || 250;
    const ship = $('#cartShip');
    ship.querySelector('p').innerHTML = sub >= free ? '🎉 <b>Free express shipping</b> unlocked.' : `You're <b>${money(free - sub)}</b> away from free express shipping.`;
    ship.querySelector('span').style.width = Math.min(100, (sub / free) * 100) + '%';
    const items = $('#cartItems');
    if (!state.cart.length) {
      items.innerHTML = `<div class="cart__empty"><b>Your bag is empty</b>The rail is waiting. Go find your colour.<br><br><a class="btn btn--dark" href="#shop" data-close-cart>Browse the rail</a></div>`;
      $('#cartFoot').innerHTML = '';
      ship.hidden = true;
      return;
    }
    ship.hidden = false;
    items.innerHTML = state.cart.map((l) => {
      const p = state.bySlug.get(l.slug);
      if (!p) return '';
      const c = p.colors.find((x) => x.key === l.color);
      return `<div class="line" data-id="${esc(l.id)}">
        <div class="line__img">${thumb(l.slug, l.color) ? `<img src="${thumb(l.slug, l.color)}" alt="">` : ''}</div>
        <div><h4>${esc(p.name)}</h4><small>${esc(c?.name || l.color)} · ${esc(l.size)}</small>
          <div class="qty"><button type="button" data-q="-1" aria-label="Less">−</button><span>${l.qty}</span><button type="button" data-q="1" aria-label="More">+</button></div></div>
        <div class="line__price">${money(p.price * l.qty)}<button class="line__rm" type="button" data-rm>Remove</button></div>
      </div>`;
    }).join('');
    const shipping = sub >= free ? 0 : 12;
    const saved = store.get('kaldr-checkout', {});
    $('#cartFoot').innerHTML = `
      <div class="cart__sum"><span>Subtotal</span><span>${money(sub)}</span></div>
      <div class="cart__sum"><span>Shipping</span><span>${shipping ? money(shipping) : 'Free'}</span></div>
      <div class="cart__sum total"><span>Total</span><span>${money(sub + shipping)}</span></div>
      <form class="checkout" id="checkout" novalidate>
        <input name="name" placeholder="Full name" autocomplete="name" value="${esc(saved.name || '')}" required>
        <input name="email" type="email" placeholder="Email" autocomplete="email" value="${esc(saved.email || '')}" required>
        <input name="city" placeholder="City" autocomplete="address-level2" value="${esc(saved.city || '')}">
        <p class="checkout__err" id="checkoutErr"></p>
        <button class="btn btn--dark btn--block btn--lg" type="submit">Place order — ${money(sub + shipping)}</button>
      </form>
      <p class="muted" style="text-align:center;margin:0">Demo checkout · no payment is taken</p>`;
  },
};

function openCart() {
  closeProduct(true);
  $('#cart').classList.add('is-open');
  $('#cart').setAttribute('aria-hidden', 'false');
  $('#scrim').classList.add('is-on');
  lockScroll(true);
  audio.open();
  audio.setMuffle(true);
  cart.render();
}
function closeCart() {
  if (!$('#cart').classList.contains('is-open')) return;
  $('#cart').classList.remove('is-open');
  $('#cart').setAttribute('aria-hidden', 'true');
  if (!$('#pdp').classList.contains('is-open')) { $('#scrim').classList.remove('is-on'); lockScroll(false); audio.setMuffle(false); }
  audio.close();
}

$('#cartBtn').addEventListener('click', openCart);
$('#cartClose').addEventListener('click', closeCart);
$('#cartItems').addEventListener('click', (e) => {
  const line = e.target.closest('.line');
  if (e.target.closest('[data-close-cart]')) { e.preventDefault(); closeCart(); setTimeout(() => scroller.to($('#shop').offsetTop), 300); return; }
  if (!line) return;
  const id = line.dataset.id;
  const l = state.cart.find((x) => x.id === id);
  if (!l) return;
  if (e.target.closest('[data-rm]')) {
    line.classList.add('out');
    setTimeout(() => cart.setQty(id, 0), 300);
  } else if (e.target.closest('[data-q]')) {
    cart.setQty(id, l.qty + Number(e.target.closest('[data-q]').dataset.q));
  }
});
$('#cartFoot').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button[type=submit]');
  const err = $('#checkoutErr');
  const body = { name: f.name.value.trim(), email: f.email.value.trim(), city: f.city.value.trim(), items: state.cart.map(({ slug, color, size, qty }) => ({ slug, color, size, qty })) };
  store.set('kaldr-checkout', { name: body.name, email: body.email, city: body.city });
  btn.classList.add('is-busy');
  err.textContent = '';
  try {
    const { order } = await api('/api/orders', { method: 'POST', body });
    state.cart = [];
    store.set('kaldr-cart', []);
    $('#cartCount').textContent = '0';
    $('#cartHeadCount').textContent = '';
    $('#cartShip').hidden = true;
    $('#cartItems').innerHTML = `<div class="success">
      <div class="success__badge">✓</div>
      <h4>Thank you, ${esc(order.name)}!</h4>
      <p class="muted">Your order is confirmed and already being packed.</p>
      <code>${esc(order.code)}</code>
      <p class="muted">${order.items.length} item${order.items.length > 1 ? 's' : ''} · ${money(order.total)}${order.shipping ? '' : ' · free express shipping'}</p>
      <button class="btn btn--dark" type="button" data-close-cart>Keep exploring</button></div>`;
    $('#cartFoot').innerHTML = '';
    audio.success();
    confetti(220, innerWidth - 230, innerHeight * 0.35);
    refreshProducts();
  } catch (ex) {
    err.textContent = ex.message;
    audio.error();
  } finally {
    btn.classList.remove('is-busy');
  }
});

/* ================================================================ */
/* Likes / saved                                                     */
/* ================================================================ */
function renderWishCount() {
  const b = $('#wishCount');
  b.textContent = state.liked.size;
  b.classList.toggle('has', state.liked.size > 0);
}
async function toggleLike(slug, btn) {
  const p = state.bySlug.get(slug);
  if (!p) return;
  const on = !state.liked.has(slug);
  if (on) state.liked.add(slug); else state.liked.delete(slug);
  store.set('kaldr-liked', [...state.liked]);
  renderWishCount();
  p.likes = Math.max(0, p.likes + (on ? 1 : -1));
  $$(`[data-like="${slug}"]`).forEach((el) => {
    el.classList.toggle('is-on', on);
    const c = el.querySelector('.n');
    if (c) c.textContent = p.likes.toLocaleString('en-US');
  });
  if (btn) { btn.classList.remove('burst'); void btn.offsetWidth; btn.classList.add('burst'); }
  if (on) {
    audio.like();
    if (btn) { const r = btn.getBoundingClientRect(); confetti(24, r.left + r.width / 2, r.top + r.height / 2); }
  } else audio.remove();
  try {
    const j = await api(`/api/products/${slug}/like`, { method: 'POST', body: on ? {} : { unlike: true } });
    p.likes = j.likes;
  } catch (_) { /* offline: keep optimistic */ }
}
$('#wishBtn').addEventListener('click', () => {
  setFilter({ cat: 'saved' });
  scroller.to($('#shop').offsetTop);
});

/* ================================================================ */
/* The Drop card                                                     */
/* ================================================================ */
function renderDropSizes() {
  const c = featured.colors[state.drop.colorIdx];
  const stock = featured.stock?.[c.key] || {};
  $('#dropSizes').innerHTML = SIZES.map((s) => {
    const n = stock[s] ?? 0;
    return `<button class="size${state.drop.size === s ? ' is-active' : ''}" type="button" data-size="${s}" ${n ? '' : 'disabled'}>${s}${n && n <= 3 ? `<small>${n} left</small>` : ''}</button>`;
  }).join('');
}
function initDrop() {
  renderDropSizes();
  $('#dropSwatches').addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b) return;
    const i = $$('.swatch', $('#dropSwatches')).indexOf(b);
    state.drop.colorIdx = i;
    $$('.swatch', $('#dropSwatches')).forEach((x) => x.classList.toggle('is-active', x === b));
    $('#dropColorName').textContent = b.dataset.name;
    stage?.setUserColor(b.dataset.hex);
    audio.bloop(i);
    if (state.drop.size && !(featured.stock?.[b.dataset.color]?.[state.drop.size])) state.drop.size = null;
    renderDropSizes();
  });
  $('#dropSizes').addEventListener('click', (e) => {
    const b = e.target.closest('.size');
    if (!b) return;
    state.drop.size = b.dataset.size;
    audio.tick();
    renderDropSizes();
  });
  $('#dropAdd').addEventListener('click', (e) => {
    if (!state.drop.size) {
      audio.error();
      $('#dropSizes').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 320 });
      toast('Pick a size first ✋', { icon: '📏' });
      return;
    }
    cart.add(featured.slug, featured.colors[state.drop.colorIdx].key, state.drop.size, 1, e.currentTarget);
  });
  const like = $('#dropLike');
  like.dataset.like = featured.slug;
  like.classList.toggle('is-on', state.liked.has(featured.slug));
  like.addEventListener('click', () => toggleLike(featured.slug, like));
  $('#dropDetails').addEventListener('click', () => openProduct(featured.slug, state.drop.colorIdx));
}

/* ================================================================ */
/* Colourway chapter                                                 */
/* ================================================================ */
const PALETTE_KEYS = ['glacier', 'ember', 'fjord', 'lilac', 'sun', 'crimson', 'pink', 'lagoon'];
const PALETTE = (() => {
  const all = new Map();
  DATA.products.forEach((p) => p.colors.forEach((c) => all.set(c.key, c)));
  return PALETTE_KEYS.map((k) => all.get(k)).filter(Boolean);
})();
let colorIdx = -1;
function initColorway() {
  $('#colorTotal').textContent = String(PALETTE.length).padStart(2, '0');
  $('#colorSwatches').innerHTML = PALETTE.map((c, i) => `<button class="swatch" type="button" style="--c:${c.hex}" data-i="${i}" aria-label="${esc(c.name)}"></button>`).join('');
  $('#colorSwatches').addEventListener('click', (e) => {
    const b = e.target.closest('.swatch');
    if (!b) return;
    const sec = $('#colors');
    const i = Number(b.dataset.i);
    const p = (i + 0.5) / PALETTE.length;
    const y = sec.offsetTop - innerHeight * 0.3 + p * (sec.offsetHeight + innerHeight * 0.2);
    scroller.to(y);
  });
}
function updateColorway() {
  if (!stage || !stage.currentPalette) return;
  const i = stage.currentPalette.index;
  if (i === colorIdx) return;
  colorIdx = i;
  const c = PALETTE[i];
  if (!c) return;
  const el = $('#colorName');
  el.style.setProperty('--cw', c.hex);
  el.innerHTML = [...c.name].map((ch, k) => ch === ' ' ? ' ' : `<span class="ch" style="--i:${k}">${esc(ch)}</span>`).join('');
  $('#colorIndex').textContent = String(i + 1).padStart(2, '0');
  $$('.swatch', $('#colorSwatches')).forEach((s, k) => s.classList.toggle('is-active', k === i));
  const inView = Math.abs(stage.sceneState.smooth - 3) < 0.6;
  if (inView) audio.bloop(i);
}

/* ================================================================ */
/* Shop grid                                                         */
/* ================================================================ */
const cardIO = new IntersectionObserver((entries) => {
  entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); cardIO.unobserve(e.target); } });
}, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });

function cardHTML(p, i) {
  const ck = state.cardColor[p.slug] || p.colors[0].key;
  const badge = p.badge ? `<span class="card__badge${/^-/.test(p.badge) ? ' card__badge--sale' : ''}">${esc(p.badge)}</span>` : '';
  const low = p.stock_total < 40 ? ' · <span class="card__low">Low stock</span>' : '';
  const src = thumb(p.slug, ck);
  return `<article class="card" data-slug="${p.slug}" style="--i:${i % 8}">
    <div class="card__media">
      ${src ? `<img src="${src}" alt="${esc(p.name)}" loading="lazy" draggable="false">` : ''}
      <span class="glare"></span>
      ${badge}
      <button class="card__like${state.liked.has(p.slug) ? ' is-on' : ''}" type="button" data-like="${p.slug}" aria-label="Like">${HEART}<span class="n">${p.likes.toLocaleString('en-US')}</span></button>
      <div class="card__quick"><button type="button" data-quick>Quick add · M</button><button type="button" data-view>View in 3D</button></div>
    </div>
    <div class="card__body">
      <h3>${esc(p.name)}</h3>
      <span class="p">${p.compare_at ? `<s>${money(p.compare_at)}</s>` : ''}${money(p.price)}</span>
      <span class="meta">${esc(p.style)} · ★ ${p.rating.toFixed(1)} (${p.reviews_count})${low}</span>
      <span class="card__dots">${p.colors.map((c) => `<i style="--c:${c.hex}" data-ck="${c.key}" class="${c.key === ck ? 'is-active' : ''}" title="${esc(c.name)}"></i>`).join('')}</span>
    </div>
  </article>`;
}

function renderGrid(list) {
  const grid = $('#grid');
  grid.innerHTML = list.map(cardHTML).join('');
  $('#empty').hidden = list.length > 0;
  $('#shopCount').textContent = list.length;
  $$('.card', grid).forEach((c) => cardIO.observe(c));
}

let gridReq = 0;
async function loadGrid() {
  const f = state.filter;
  const id = ++gridReq;
  if (f.cat === 'saved') {
    renderGrid(state.products.filter((p) => state.liked.has(p.slug)));
    $('#empty').textContent = 'Nothing saved yet — tap ♡ on anything you love.';
    return;
  }
  $('#empty').textContent = 'Nothing on this rail yet. Try another filter.';
  const qs = new URLSearchParams();
  if (f.cat !== 'all') qs.set('category', f.cat);
  if (f.q) qs.set('q', f.q);
  if (f.sort) qs.set('sort', f.sort);
  if (f.fit) qs.set('fit', f.fit);
  try {
    const { products } = await api('/api/products?' + qs);
    if (id !== gridReq) return;
    products.forEach((p) => state.bySlug.set(p.slug, p));
    renderGrid(products);
  } catch (_) {
    renderGrid(state.products);
  }
}

function setFilter(patch) {
  Object.assign(state.filter, patch);
  $$('.chip').forEach((c) => c.classList.toggle('is-active', c.dataset.cat === state.filter.cat));
  loadGrid();
}

async function refreshProducts() {
  try {
    const { products } = await api('/api/products');
    state.products = products;
    products.forEach((p) => state.bySlug.set(p.slug, p));
    Object.assign(featured, state.bySlug.get(featured.slug) || {});
    renderDropSizes();
    loadGrid();
  } catch (_) { /* ignore */ }
}

function initShop() {
  $('#chips').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    setFilter({ cat: c.dataset.cat });
    audio.tick();
  });
  let t;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { setFilter({ q: e.target.value.trim() }); }, 220);
    audio.tick();
  });
  $('#sort').addEventListener('change', (e) => setFilter({ sort: e.target.value }));
  $('#fit').addEventListener('change', (e) => setFilter({ fit: e.target.value }));
  $$('[data-cat-link]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    setFilter({ cat: a.dataset.catLink });
    scroller.to($('#shop').offsetTop);
  }));

  const grid = $('#grid');
  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const slug = card.dataset.slug;
    const p = state.bySlug.get(slug);
    e.preventDefault();
    if (e.target.closest('[data-like]')) { toggleLike(slug, e.target.closest('[data-like]')); return; }
    const dot = e.target.closest('[data-ck]');
    if (dot) { setCardColor(card, dot.dataset.ck); return; }
    const ck = state.cardColor[slug] || p.colors[0].key;
    if (e.target.closest('[data-quick]')) {
      const st = p.stock?.[ck] || {};
      const size = st.M ? 'M' : SIZES.find((s) => st[s]);
      if (!size) { audio.error(); toast('Sold out in this colour.', { type: 'err', icon: '!' }); return; }
      cart.add(slug, ck, size, 1, card.querySelector('.card__media'));
      return;
    }
    openProduct(slug, p.colors.findIndex((c) => c.key === ck));
  });
  grid.addEventListener('pointerover', (e) => {
    const dot = e.target.closest('[data-ck]');
    if (dot) setCardColor(dot.closest('.card'), dot.dataset.ck, true);
  });
  if (!isTouch) {
    grid.addEventListener('pointermove', (e) => {
      const media = e.target.closest('.card__media');
      if (!media) return;
      const r = media.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      media.style.setProperty('--ry', ((x - 0.5) * 10).toFixed(2) + 'deg');
      media.style.setProperty('--rx', ((0.5 - y) * 8).toFixed(2) + 'deg');
      media.style.setProperty('--gx', (x * 100).toFixed(1) + '%');
      media.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
      cursor.set('view', 'View');
    });
    grid.addEventListener('pointerout', (e) => {
      const media = e.target.closest('.card__media');
      if (media && !media.contains(e.relatedTarget)) {
        media.style.setProperty('--rx', '0deg');
        media.style.setProperty('--ry', '0deg');
        cursor.set('');
      }
    });
    grid.addEventListener('pointerenter', () => {}, true);
  }
}

function setCardColor(card, ck, quiet) {
  if (!card) return;
  const slug = card.dataset.slug;
  if (state.cardColor[slug] === ck) return;
  state.cardColor[slug] = ck;
  const img = card.querySelector('.card__media img');
  const src = thumb(slug, ck);
  if (img && src) {
    img.style.opacity = '0.25';
    setTimeout(() => { img.src = src; img.style.opacity = ''; }, 120);
  }
  $$('[data-ck]', card).forEach((d) => d.classList.toggle('is-active', d.dataset.ck === ck));
  const p = state.bySlug.get(slug);
  audio.bloop(p.colors.findIndex((c) => c.key === ck));
}

/* ================================================================ */
/* Product drawer                                                    */
/* ================================================================ */
function stars(r) { return `<span class="stars" style="--r:${r}">★★★★★</span>`; }
function timeAgo(t) {
  const s = Date.now() / 1000 - t;
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}

function renderPdp() {
  const st = state.pdp;
  if (!st) return;
  const p = st.product;
  const c = p.colors[st.colorIdx] || p.colors[0];
  const stock = p.stock?.[c.key] || {};
  const left = st.size ? stock[st.size] : null;
  const reviews = p.reviews || [];
  let k = 0;
  const I = () => `style="--i:${k++}"`;
  $('#pdpInfo').innerHTML = `
    <p class="eyebrow" ${I()}>${esc(p.style)} · ${esc(p.fit)}${p.badge ? ` · <b style="color:var(--accent)">${esc(p.badge)}</b>` : ''}</p>
    <h2 ${I()}>${esc(p.name)}</h2>
    <div class="drop-card__row" ${I()}>
      <span class="price">${money(p.price)}${p.compare_at ? ` <s>${money(p.compare_at)}</s>` : ''}</span>
      ${stars(p.rating)} <span class="muted">${p.rating.toFixed(1)} · ${p.reviews_count} reviews</span>
    </div>
    <p class="drop-card__tag" ${I()}>${esc(p.tagline)}</p>
    <div class="field" ${I()}>
      <span class="field__label">Colour — <b>${esc(c.name)}</b></span>
      <div class="swatches">${p.colors.map((x, i) => `<button class="swatch${i === st.colorIdx ? ' is-active' : ''}" type="button" style="--c:${x.hex}" data-ci="${i}" aria-label="${esc(x.name)}"></button>`).join('')}</div>
    </div>
    <div class="field" ${I()}>
      <span class="field__label">Size ${st.size ? '— <b>' + st.size + '</b>' : ''}</span>
      <div class="sizes">${SIZES.map((s) => { const n = stock[s] ?? 0; return `<button class="size${st.size === s ? ' is-active' : ''}" type="button" data-size="${s}" ${n ? '' : 'disabled'}>${s}${n && n <= 3 ? `<small>${n} left</small>` : ''}</button>`; }).join('')}</div>
    </div>
    <div class="pdp__buy" ${I()}>
      <div class="qty"><button type="button" data-pq="-1" aria-label="Less">−</button><span>${st.qty}</span><button type="button" data-pq="1" aria-label="More">+</button></div>
      <button class="btn btn--dark" type="button" data-padd>Add to bag — ${money(p.price * st.qty)}</button>
      <button class="btn btn--icon${state.liked.has(p.slug) ? ' is-on' : ''}" type="button" data-like="${p.slug}" aria-label="Like">${HEART.replace('16', '20').replace('16', '20')}</button>
    </div>
    <p class="pdp__stock" ${I()}>${left != null ? (left <= 3 ? `🔥 Hurry — only <b>${left} left</b> in ${st.size}.` : `✓ In stock in ${st.size}, ships within 24 h.`) : `${p.sold.toLocaleString('en-US')} sold · ${p.likes.toLocaleString('en-US')} people love this`}</p>
    <div class="perks" ${I()}><div><b>Free shipping</b>over ${money(DATA.freeShipping || 250)}</div><div><b>60-day</b>free returns</div><div><b>Lifetime</b>repairs</div></div>
    <p class="pdp__desc" ${I()}>${esc(p.description || '')}</p>
    <dl class="pdp__specs" ${I()}>${Object.entries(p.specs || {}).map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
    <section class="pdp__reviews" ${I()}>
      <h3>Reviews <span class="muted">${stars(p.rating)} ${p.rating.toFixed(1)} / 5</span></h3>
      ${reviews.length ? reviews.slice(0, 6).map((r) => `<div class="rv">${stars(r.rating)}<h5>${esc(r.title || '')}</h5><p>${esc(r.body)}</p><small>${esc(r.name)}${r.city ? ', ' + esc(r.city) : ''} · ${timeAgo(r.created)}</small></div>`).join('') : (p.reviews ? '<p class="muted">Be the first to review.</p>' : '<p class="muted">Loading reviews…</p>')}
      <form class="rv-form" id="rvForm" novalidate>
        <b>Write a review</b>
        <div class="rate" id="rate">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-r="${n}" class="${n <= (st.rating || 0) ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('')}</div>
        <input name="name" placeholder="Your name" maxlength="40">
        <input name="title" placeholder="Headline" maxlength="80">
        <textarea name="body" rows="3" placeholder="How does it feel, fit, perform?" maxlength="600"></textarea>
        <p class="checkout__err" id="rvErr"></p>
        <button class="btn btn--dark" type="submit">Post review</button>
      </form>
    </section>`;
}

async function openProduct(slug, colorIdx = 0) {
  const p = state.bySlug.get(slug);
  if (!p) return;
  closeCart();
  const wasOpen = $('#pdp').classList.contains('is-open');
  state.pdp = { slug, product: p, colorIdx: Math.max(0, colorIdx), size: null, qty: 1, rating: 0 };
  renderPdp();
  $('#pdp').classList.add('is-open');
  $('#pdp').setAttribute('aria-hidden', 'false');
  $('#scrim').classList.add('is-on');
  lockScroll(true);
  audio.zip(true);
  audio.setMuffle(true);
  $('#pdpViewers').textContent = 4 + Math.floor(Math.random() * 30);
  if (!viewer) { try { viewer = new Viewer($('#viewer')); } catch (_) { viewer = null; } }
  setTimeout(() => viewer?.show(p, p.colors[state.pdp.colorIdx].hex), wasOpen ? 0 : 200);
  if (location.pathname !== '/product/' + slug) history.pushState({ pdp: slug }, '', '/product/' + slug);
  document.title = `${p.name} — KALDR`;
  try {
    const { product } = await api('/api/products/' + slug);
    if (state.pdp?.slug !== slug) return;
    state.bySlug.set(slug, product);
    state.pdp.product = product;
    // keep the open-animation state; just re-render content
    renderPdp();
  } catch (_) { /* keep what we have */ }
}

function closeProduct(silent) {
  if (!$('#pdp').classList.contains('is-open')) return;
  $('#pdp').classList.remove('is-open');
  $('#pdp').setAttribute('aria-hidden', 'true');
  if (!$('#cart').classList.contains('is-open')) { $('#scrim').classList.remove('is-on'); lockScroll(false); audio.setMuffle(false); }
  if (!silent) audio.close();
  setTimeout(() => { if (!$('#pdp').classList.contains('is-open')) viewer?.stop(); }, 900);
  if (location.pathname.startsWith('/product/')) history.pushState({}, '', '/');
  document.title = 'KALDR — Technical Outerwear · FW26';
  state.pdp = null;
}

function initPdp() {
  $('#pdpClose').addEventListener('click', () => closeProduct());
  $('#scrim').addEventListener('click', () => { closeProduct(); closeCart(); });
  addEventListener('popstate', () => {
    const m = location.pathname.match(/^\/product\/([\w-]+)/);
    if (m) openProduct(m[1]); else closeProduct();
  });
  const info = $('#pdpInfo');
  info.addEventListener('click', (e) => {
    const st = state.pdp;
    if (!st) return;
    const p = st.product;
    const sw = e.target.closest('[data-ci]');
    if (sw) {
      st.colorIdx = Number(sw.dataset.ci);
      const ck = p.colors[st.colorIdx].key;
      if (st.size && !(p.stock?.[ck]?.[st.size])) st.size = null;
      viewer?.setColor(p.colors[st.colorIdx].hex);
      audio.bloop(st.colorIdx);
      renderPdp();
      return;
    }
    const sz = e.target.closest('[data-size]');
    if (sz) { st.size = sz.dataset.size; st.qty = 1; audio.tick(); renderPdp(); return; }
    const q = e.target.closest('[data-pq]');
    if (q) { st.qty = clamp(st.qty + Number(q.dataset.pq), 1, 10); audio.tick(); renderPdp(); return; }
    const like = e.target.closest('[data-like]');
    if (like) { toggleLike(p.slug, like); return; }
    const r = e.target.closest('[data-r]');
    if (r) { st.rating = Number(r.dataset.r); $$('#rate button').forEach((b, i) => b.classList.toggle('on', i < st.rating)); audio.bloop(st.rating - 1); return; }
    if (e.target.closest('[data-padd]')) {
      if (!st.size) {
        audio.error();
        const s = info.querySelector('.sizes');
        s.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 320 });
        toast('Pick a size first ✋', { icon: '📏' });
        return;
      }
      if (cart.add(p.slug, p.colors[st.colorIdx].key, st.size, st.qty, $('#viewer'))) {
        viewer && (viewer.vel += 6);
      }
    }
  });
  info.addEventListener('submit', async (e) => {
    if (e.target.id !== 'rvForm') return;
    e.preventDefault();
    const st = state.pdp;
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    btn.classList.add('is-busy');
    try {
      const { product } = await api(`/api/products/${st.slug}/reviews`, { method: 'POST', body: { name: f.name.value, title: f.title.value, body: f.body.value, rating: st.rating } });
      state.bySlug.set(product.slug, product);
      st.product = product;
      st.rating = 0;
      renderPdp();
      audio.success();
      toast('Thanks! Your review is live.', { type: 'ok', icon: '★' });
    } catch (ex) {
      $('#rvErr').textContent = ex.message;
      audio.error();
    } finally { btn.classList.remove('is-busy'); }
  });
}

/* ================================================================ */
/* Social proof, stats, newsletter, counters                         */
/* ================================================================ */
function animateCount(el, to, { suffix = '', duration = 1800 } = {}) {
  const t0 = performance.now();
  const from = 0;
  const step = () => {
    const t = clamp((performance.now() - t0) / duration, 0, 1);
    const e = 1 - Math.pow(1 - t, 4);
    el.textContent = Math.round(from + (to - from) * e).toLocaleString('en-US') + suffix;
    if (t < 1) requestAnimationFrame(step);
  };
  step();
}
const countIO = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    const el = e.target;
    animateCount(el, Number(el.dataset.count), { suffix: el.dataset.suffix || '' });
    countIO.unobserve(el);
  });
}, { threshold: 0.5 });

let statsLoaded = false;
async function loadStats() {
  if (statsLoaded) return;
  statsLoaded = true;
  try {
    const s = await api('/api/stats');
    $('#statSold').dataset.count = s.sold;
    $('#statMembers').dataset.count = s.members;
    $('#statRating').textContent = s.rating.toFixed(1) + '★';
    [$('#statSold'), $('#statMembers')].forEach((el) => countIO.observe(el));
    const cards = s.reviews.map((r) => `<article class="review">${stars(r.rating)}<h4>${esc(r.title || '')}</h4><p>${esc(r.body)}</p><footer><span>${esc(r.name)}${r.city ? ' · ' + esc(r.city) : ''}</span><a href="/product/${r.slug}" data-open="${r.slug}">${esc(r.product)}</a></footer></article>`).join('');
    $('#reviews').innerHTML = cards + cards;
  } catch (_) { /* ignore */ }
}
$('#reviews').addEventListener('click', (e) => {
  const a = e.target.closest('[data-open]');
  if (!a) return;
  e.preventDefault();
  openProduct(a.dataset.open);
});

let activity = [], activityI = 0;
async function activityTick() {
  try {
    if (activityI % 6 === 0 || !activity.length) {
      const j = await api('/api/activity');
      activity = j.events;
      $('#viewers').textContent = j.viewers;
    }
  } catch (_) { return; }
  const ev = activity[activityI++ % activity.length];
  if (!ev || document.hidden || state.pdp || $('#cart').classList.contains('is-open')) return;
  const p = state.bySlug.get(ev.slug);
  toast(`<b>${esc(ev.name)}</b> in ${esc(ev.city)} just bought <b>${esc(ev.product)}</b><small>${ev.ago} min ago · verified purchase</small>`, {
    img: thumb(ev.slug, ev.color), timeout: 5200, onClick: () => p && openProduct(ev.slug, p.colors.findIndex((c) => c.key === ev.color)),
  });
  audio.tick();
}

function initJoin() {
  $('#joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const note = $('#joinNote');
    const btn = f.querySelector('button');
    btn.classList.add('is-busy');
    note.className = 'join__note';
    try {
      const j = await api('/api/subscribe', { method: 'POST', body: { email: f.email.value } });
      note.textContent = j.new ? `Welcome to the club — you're member #${j.members.toLocaleString('en-US')}. ❄️` : "You're already in the club. See you at the next drop.";
      note.classList.add('ok');
      f.reset();
      audio.success();
      const r = btn.getBoundingClientRect();
      confetti(120, r.left + r.width / 2, r.top);
    } catch (ex) {
      note.textContent = ex.message;
      note.classList.add('err');
      audio.error();
    } finally { btn.classList.remove('is-busy'); }
  });
}

/* ================================================================ */
/* Sound button                                                      */
/* ================================================================ */
function initSound() {
  const btn = $('#soundBtn');
  const sync = (on) => {
    btn.setAttribute('aria-pressed', String(on));
    $('#soundLabel').textContent = on ? 'Sound on' : 'Sound off';
  };
  audio.onChange(sync);
  btn.addEventListener('click', () => audio.toggle());
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'm' || e.key === 'M') audio.toggle();
    if (e.key === 'Escape') { closeProduct(); closeCart(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!audio.ctx) return;
    if (document.hidden) audio.ctx.suspend(); else if (audio.enabled) audio.ctx.resume();
  });
}
const bars = $$('.sound__bars i');
function updateBars(t) {
  const lv = audio.levels(bars.length);
  bars.forEach((b, i) => {
    const v = lv ? 0.15 + lv[i] * 0.95 : 0.18 + (audio.enabled ? 0 : 0.04 * Math.sin(t / 300 + i));
    b.style.transform = `scaleY(${Math.min(1, v).toFixed(3)})`;
  });
}

/* ================================================================ */
/* Hotspots (tech chapter)                                           */
/* ================================================================ */
function initHotspots(THREE) {
  const spots = [
    { p: [0, -0.33, -0.36], n: [0, 0.4, -1], t: 'Storm hood', s: 'Insulated, 3-way adjustable' },
    { p: [0.43, -0.5, 0.12], n: [0.7, 0.4, 0.6], t: 'Box-wall baffles', s: '800 FP responsibly sourced down' },
    { p: [0, -0.86, 0.255], n: [0, 0, 1], t: 'Two-way YKK® zip', s: 'Glove-friendly pulls' },
    { p: [0.56, -1.36, 0.12], n: [0.6, 0, 0.8], t: 'Stretch cuffs', s: 'Seal in heat, no draughts' },
    { p: [0.25, -1.52, 0.2], n: [0.2, -0.2, 1], t: 'Drop-tail hem', s: 'Elastic binding' },
  ];
  const box = $('#hotspots');
  return spots.map((h) => {
    const el = document.createElement('div');
    el.className = 'hotspot';
    el.innerHTML = `<span class="hotspot__pin"></span><span class="hotspot__label"><b>${h.t}</b><span>${h.s}</span></span>`;
    box.appendChild(el);
    return { el, local: new THREE.Vector3(...h.p), normal: new THREE.Vector3(...h.n).normalize() };
  });
}

/* ================================================================ */
/* Main loop                                                         */
/* ================================================================ */
let lastBg = '', lastScene = -1, lastT = performance.now();
const navLinks = $$('.nav__links a');
const hoverTag = $('#hoverTag');
let hoverProduct = null;

function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  scroller.step(dt);
  cursor.step(dt);
  updateBars(t);
  if (stage && state.entered) {
    stage.update();
    if (stage.bgColor) {
      const hex = '#' + stage.bgColor.getHexString();
      if (hex !== lastBg) { document.body.style.backgroundColor = hex; lastBg = hex; }
    }
    const si = Math.round(stage.sceneState.smooth);
    if (si !== lastScene) {
      if (lastScene !== -1) audio.whoosh();
      lastScene = si;
      audio.setIntensity(si === 2 ? 0.25 : 1);
      const ids = ['hero', 'drop', 'tech', 'colors', 'shop'];
      navLinks.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === '#' + ids[si]));
      document.body.dataset.scene = ids[si] || '';
    }
    updateColorway();
    // hover tag + cursor over the rail
    if (hoverProduct && !isTouch) {
      hoverTag.style.transform = `translate3d(${cursor.x + 26}px, ${cursor.y + 22}px, 0)`;
    }
    if (!isTouch && !cursor.el.matches('.is-view') && stage.sceneState.smooth < 0.3) {
      const overUI = document.elementFromPoint(cursor.x, cursor.y)?.closest('a, button, .hero__copy, .eyebrow');
      if (!overUI && cursor.y > innerHeight * 0.18 && cursor.y < innerHeight * 0.78) cursor.set('drag', 'Drag'); else if (cursor.mode === 'drag') cursor.set('');
    } else if (cursor.mode === 'drag' && stage.sceneState.smooth >= 0.3) cursor.set('');
  }
  // marquee skew from scroll velocity
  const sk = clamp(scroller.vel / 220, -10, 10);
  $('#marquee')?.style.setProperty('--skew', sk.toFixed(2) + 'deg');
}

document.addEventListener('pointerover', (e) => {
  if (isTouch || cursor.mode === 'view') return;
  const t = e.target.closest('a, button, select, input, .swatch, .size');
  if (t) cursor.set('link'); else if (cursor.mode === 'link') cursor.set('');
}, { passive: true });

function onStageHover(p) {
  hoverProduct = p;
  if (p) {
    hoverTag.querySelector('b').textContent = p.name;
    hoverTag.querySelector('span').textContent = `${p.style} · ${money(p.price)} · Click to try on`;
    hoverTag.classList.add('is-on');
    cursor.set('view', 'View');
  } else {
    hoverTag.classList.remove('is-on');
    if (cursor.mode === 'view') cursor.set('');
  }
}

/* ================================================================ */
/* Boot                                                              */
/* ================================================================ */
const loader = $('#loader');
let shownPct = 0, targetPct = 0;
function setProgress(p, msg) {
  targetPct = Math.max(targetPct, p);
  if (msg) $('#loaderMsg').textContent = msg;
}
(function pctLoop() {
  shownPct += (targetPct - shownPct) * 0.12;
  if (targetPct - shownPct < 0.002) shownPct = targetPct;
  if (!loader.isConnected) return;
  $('#loaderPct').textContent = String(Math.round(shownPct * 100)).padStart(3, '0');
  $('#loaderBar').style.transform = `scaleX(${shownPct})`;
  requestAnimationFrame(pctLoop);
})();

async function boot() {
  splitText();
  $$('[data-split]').forEach((el) => { if (!el.closest('.hero')) revealIO.observe(el.closest('.drop-card, .tech__copy, .join__inner, .shop__head') || el); });
  $$('.reveal').forEach((el) => revealIO.observe(el));
  $$('[data-count]').forEach((el) => { if (Number(el.dataset.count)) countIO.observe(el); });
  $$('.hero__giant span').forEach((s, i) => s.style.setProperty('--i', i));
  cart.render();
  renderWishCount();
  initDrop();
  initColorway();
  initShop();
  initPdp();
  initJoin();
  initSound();
  bindMagnetic();
  scroller.init();
  if (store.get('kaldr-sound', null) === 0) $('[data-enter="silent"]').classList.add('is-pref');

  setProgress(0.06, 'Warming up the studio…');
  await Promise.race([document.fonts?.ready || Promise.resolve(), wait(2500)]);
  setProgress(0.14, 'Cutting patterns…');
  await frame();

  let THREE = null;
  try {
    THREE = await import('three');
    // interleave silhouettes along the rail so neighbours always differ
    const railPool = state.products.filter((p) => p.rail);
    const byType = {};
    railPool.forEach((p) => (byType[p.category] ||= []).push(p));
    const railList = [];
    while (railList.length < railPool.length) Object.values(byType).forEach((g) => g.length && railList.push(g.shift()));
    stage = new Stage($('#stage'), {
      products: railList.length >= 8 ? railList : state.products,
      featured,
      palette: PALETTE,
      onPick: (p, ci) => openProduct(p.slug, ci),
      onHover: onStageHover,
    });
    stage.setSections($$('[data-scene]').map((el) => ({ el, scene: el.dataset.scene })));
    stage.setHotspots(initHotspots(THREE));
    setProgress(0.3, 'Stitching baffles…');
    await frame();
    stage.update(); // compile shaders while hidden
    setProgress(0.38, 'Hanging the rail…');
    await frame();
    if (!location.search.includes('nothumbs')) state.thumbs = await renderThumbnails(state.products, {
      which: 'primary',
      onProgress: (f) => setProgress(0.38 + f * 0.57, `Rendering ${state.products.length} pieces in 3D… ${Math.round(f * state.products.length)}/${state.products.length}`),
    });
  } catch (err) {
    console.warn('3D disabled:', err);
    $('#stage').style.display = 'none';
    document.body.classList.add('no-webgl');
  }
  loadGrid();
  setProgress(1, 'Ready. Put your headphones on.');
  await wait(450);
  loader.classList.add('is-ready');
  $$('[data-enter]', loader).forEach((b) => b.addEventListener('click', () => enter(b.dataset.enter === 'sound'), { once: true }));
  requestAnimationFrame(loop);
}

async function enter(withSound) {
  if (state.entered) return;
  if (withSound) { await audio.enable(); audio.riser(); } else audio.disable();
  state.entered = true;
  loader.classList.add('is-out');
  document.body.classList.remove('is-loading');
  scrollTo(0, 0);
  scroller.target = scroller.current = 0;
  setTimeout(() => {
    document.body.classList.add('is-entered');
    stage?.startIntro();
    $$('.hero [data-split]').forEach((el) => el.classList.add('in'));
  }, 250);
  setTimeout(() => loader.remove(), 1700);
  // remaining colourway thumbnails render quietly in the background
  setTimeout(async () => {
    try {
      const rest = await renderThumbnails(state.products, { which: 'rest' });
      for (const [slug, m] of Object.entries(rest)) state.thumbs[slug] = { ...state.thumbs[slug], ...m };
    } catch (_) { /* ignore */ }
  }, 3500);
  const open = DATA.openSlug || (location.pathname.match(/^\/product\/([\w-]+)/) || [])[1];
  if (open) setTimeout(() => openProduct(open), 2400);
  setTimeout(activityTick, 9000);
  setInterval(activityTick, 24000);
  const proofIO = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { loadStats(); proofIO.disconnect(); } }, { rootMargin: '400px' });
  proofIO.observe($('#proof'));
}

// in-page anchors use the smooth scroller
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.hasAttribute('data-cat-link')) return;
  const id = a.getAttribute('href').slice(1);
  const el = id === 'top' ? document.body : document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  closeCart();
  closeProduct(true);
  let y = id === 'top' ? 0 : el.offsetTop;
  if (id === 'drop' || id === 'tech') y += innerHeight * 0.35;
  scroller.to(y);
});

boot();
