/* Yağ Pusulası — doymuş yağ odaklı ürün karşılaştırma
 * Veri: Open Food Facts (https://world.openfoodfacts.org), ODbL lisansı.
 */
'use strict';

const APP_VERSION = '1.0.0';
const OFF = 'https://world.openfoodfacts.org';
const SAL = 'https://search.openfoodfacts.org';
const FIELDS = [
  'code', 'product_name', 'product_name_tr', 'generic_name', 'brands', 'quantity',
  'serving_size', 'serving_quantity', 'image_front_small_url', 'image_front_url',
  'categories_tags', 'categories_hierarchy', 'countries_tags', 'nutriments'
].join(',');

const Cap = window.Capacitor;
const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const Plugins = (Cap && Cap.Plugins) || {};

/* ---------- Yardımcılar ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const fmt = (v, d = 1) => v === null || v === undefined ? '—' : v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const store = {
  get(k, def) { try { const v = localStorage.getItem('yp_' + k); return v ? JSON.parse(v) : def; } catch { return def; } },
  set(k, v) { try { localStorage.setItem('yp_' + k, JSON.stringify(v)); } catch { /* dolu */ } }
};
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- Ayarlar ---------- */
const DEFAULT_SETTINGS = { kcal: 2000, pct: 6, manualLimit: null, onlyTR: true };
let settings = { ...DEFAULT_SETTINGS, ...store.get('settings', {}) };
function satLimit() {
  if (num(settings.manualLimit)) return num(settings.manualLimit);
  return Math.round((settings.kcal * settings.pct / 100 / 9) * 10) / 10;
}

/* ---------- Sınıflandırma ---------- */
function isDrink(p) { return (p.categories || []).some(c => c === 'en:beverages' || c === 'en:milks' || c.startsWith('en:plant-based-beverages')); }
function satLevel(p) {
  const s = p.n.sat;
  if (s === null) return { cls: 'n', label: 'Doymuş yağ bilinmiyor' };
  const [lo, hi] = isDrink(p) ? [0.75, 2.5] : [1.5, 5];
  if (s <= lo) return { cls: 'g', label: 'Doymuş yağ düşük' };
  if (s <= hi) return { cls: 'a', label: 'Doymuş yağ orta' };
  return { cls: 'r', label: 'Doymuş yağ yüksek' };
}
const levelColor = cls => ({ g: 'var(--g)', a: 'var(--a)', r: 'var(--r)', n: 'var(--muted)' }[cls]);

/* ---------- Ürün normalizasyonu ---------- */
function normalize(raw) {
  const n = raw.nutriments || {};
  const g = k => num(n[k + '_100g']);
  let kcal = g('energy-kcal');
  if (kcal === null && g('energy') !== null) kcal = Math.round(g('energy') / 4.184);
  const chol = g('cholesterol');
  const p = {
    code: String(raw.code || ''),
    name: (raw.product_name_tr || raw.product_name || raw.generic_name || '').trim() || 'İsimsiz ürün',
    brand: (raw.brands || '').split(',')[0].trim(),
    quantity: raw.quantity || '',
    image: raw.image_front_small_url || raw.image_front_url || '',
    servingG: num(raw.serving_quantity),
    servingText: raw.serving_size || '',
    categories: raw.categories_hierarchy?.length ? raw.categories_hierarchy : (raw.categories_tags || []),
    inTR: (raw.countries_tags || []).includes('en:turkey'),
    source: 'off',
    n: {
      kcal, fat: g('fat'), sat: g('saturated-fat'), trans: g('trans-fat'),
      mono: g('monounsaturated-fat'), poly: g('polyunsaturated-fat'),
      chol: chol === null ? null : Math.round(chol * 1000),
      fiber: g('fiber'), salt: g('salt'), sugar: g('sugars'), protein: g('proteins'), carbs: g('carbohydrates')
    }
  };
  return applyOverride(p);
}
function myProducts() { return store.get('my', {}); }
function applyOverride(p) {
  const my = myProducts();
  const o = p.code && my[p.code];
  if (!o) return p;
  return { ...p, ...o, image: p.image || o.image, categories: p.categories?.length ? p.categories : (o.categories || []), inTR: p.inTR, source: 'my' };
}

/* ---------- Ağ ---------- */
const memCache = new Map();
async function getJSON(url) {
  if (memCache.has(url)) return memCache.get(url);
  let data;
  if (isNative && Plugins.CapacitorHttp) {
    const r = await Plugins.CapacitorHttp.get({
      url, headers: { 'User-Agent': `YagPusulasi/${APP_VERSION} (Android; kisisel kullanim)` },
      connectTimeout: 15000, readTimeout: 20000
    });
    if (r.status === 429) throw new Error('rate');
    if (r.status >= 400) throw new Error('http ' + r.status);
    data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  } else {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (r.status === 429) throw new Error('rate');
      if (!r.ok) throw new Error('http ' + r.status);
      data = await r.json();
    } finally { clearTimeout(t); }
  }
  memCache.set(url, data);
  return data;
}
function netErrorText(e) {
  if (String(e?.message) === 'rate') return 'Veritabanı kısa süreliğine sorgu sınırına ulaştı. Bir dakika sonra tekrar dene.';
  return 'Bağlantı kurulamadı. İnternet bağlantını kontrol edip tekrar dene.';
}

async function fetchProduct(code) {
  const my = myProducts();
  try {
    const d = await getJSON(`${OFF}/api/v2/product/${encodeURIComponent(code)}?fields=${FIELDS}`);
    if (d && d.status === 1 && d.product) return normalize({ ...d.product, code: d.product.code || code });
  } catch (e) {
    if (my[code]) return { ...my[code], source: 'my' };
    throw e;
  }
  if (my[code]) return { ...my[code], source: 'my' };
  return null;
}

async function searchProducts(q, onlyTR) {
  const base = new URLSearchParams({
    search_terms: q, search_simple: '1', action: 'process', json: '1',
    page_size: '30', sort_by: 'unique_scans_n', fields: FIELDS
  });
  const urls = [];
  if (onlyTR) {
    const p = new URLSearchParams(base);
    p.set('tagtype_0', 'countries'); p.set('tag_contains_0', 'contains'); p.set('tag_0', 'en:turkey');
    urls.push(`${OFF}/cgi/search.pl?${p}`);
  }
  urls.push(`${OFF}/cgi/search.pl?${base}`);

  const seen = new Map();
  let lastErr = null;
  for (const u of urls) {
    try {
      const d = await getJSON(u);
      (d.products || []).forEach(r => { const p = normalize(r); if (p.code && !seen.has(p.code)) seen.set(p.code, p); });
    } catch (e) { lastErr = e; }
    if (seen.size >= 12) break;
  }
  // Yedek: yeni arama servisi
  if (seen.size === 0) {
    try {
      const qq = onlyTR ? `${q} countries_tags:"en:turkey"` : q;
      const d = await getJSON(`${SAL}/search?${new URLSearchParams({ q: qq, page_size: '30', fields: FIELDS })}`);
      (d.hits || []).forEach(r => { const p = normalize(r); if (p.code && !seen.has(p.code)) seen.set(p.code, p); });
      lastErr = null;
    } catch (e) { lastErr = lastErr || e; }
  }
  if (seen.size === 0 && lastErr) throw lastErr;
  return [...seen.values()];
}

function localMatches(q) {
  const t = q.toLocaleLowerCase('tr');
  return Object.values(myProducts())
    .filter(p => `${p.name} ${p.brand}`.toLocaleLowerCase('tr').includes(t))
    .map(p => ({ ...p, source: 'my' }));
}

/* Alternatif bulma: aynı (en özgül) kategoride, doymuş yağı daha düşük ürünler */
const catLabel = c => c.replace(/^[a-z]{2}:/, '').replace(/-/g, ' ');
async function findAlternatives(p) {
  const cats = (p.categories || []).filter(c => /^[a-z]{2}:/.test(c));
  if (!cats.length) return { items: [], cat: null, reason: 'nocat' };
  const levels = cats.slice(-2).reverse(); // önce en özgül kategori
  const pool = new Map();
  let usedCat = levels[0];
  const better = () => [...pool.values()].filter(x =>
    x.code !== p.code && x.n.sat !== null && x.name !== 'İsimsiz ürün' &&
    (p.n.sat === null || x.n.sat < p.n.sat - 0.05));

  outer:
  for (const cat of levels) {
    usedCat = cat;
    const countries = settings.onlyTR ? ['en:turkey', null] : [null];
    for (const c of countries) {
      const params = new URLSearchParams({ categories_tags: cat, fields: FIELDS, page_size: '100', sort_by: 'unique_scans_n' });
      if (c) params.set('countries_tags', c);
      try {
        const d = await getJSON(`${OFF}/api/v2/search?${params}`);
        (d.products || []).forEach(r => { const x = normalize(r); if (x.code && !pool.has(x.code)) pool.set(x.code, x); });
      } catch (e) { if (!pool.size) throw e; }
      if (better().length >= 6) break outer;
    }
  }
  // Kendi eklediğin ürünler de aday olsun
  Object.values(myProducts()).forEach(m => {
    if (m.code !== p.code && (m.categories || []).some(c => levels.includes(c))) pool.set(m.code, { ...m, source: 'my' });
  });
  const items = better()
    .sort((a, b) => (settings.onlyTR ? (b.inTR - a.inTR) : 0) || (a.n.sat - b.n.sat) || ((a.n.fat ?? 99) - (b.n.fat ?? 99)))
    .slice(0, 20);
  return { items, cat: usedCat, reason: items.length ? null : 'none' };
}

/* ---------- Son bakılanlar & karşılaştırma ---------- */
function pushRecent(p) {
  const r = store.get('recent', []).filter(x => x.code !== p.code);
  r.unshift(p); store.set('recent', r.slice(0, 15));
}
function getCompare() { return store.get('compare', []); }
function setCompare(list) { store.set('compare', list); updateCmpCount(); }
function updateCmpCount() { const n = getCompare().length; $('#cmpCount').textContent = n ? n : ''; }
function addToCompare(p) {
  const list = getCompare();
  if (list.some(x => x.code === p.code)) { toast('Zaten karşılaştırma listesinde'); return; }
  if (list.length >= 4) { toast('En fazla 4 ürün karşılaştırılabilir. Önce birini çıkar.'); return; }
  list.push({ ...p, portion: p.servingG || 100 }); setCompare(list);
  toast(`Karşılaştırmaya eklendi (${list.length}/4)`);
}

/* ---------- Liste öğesi ---------- */
function itemHTML(p, extra = '') {
  const lv = satLevel(p);
  const img = p.image ? `style="background-image:url('${esc(p.image)}')"` : '';
  return `<div class="item" data-code="${esc(p.code)}">
    <div class="thumb" ${img}>${p.image ? '' : '🧀'}</div>
    <div class="meta">
      <div class="name">${esc(p.name)}</div>
      <div class="sub">${esc([p.brand, p.quantity].filter(Boolean).join(' · ')) || '&nbsp;'}</div>
      <div class="sub">Toplam yağ ${fmt(p.n.fat)} g · <span class="badge ${lv.cls}">${lv.cls === 'n' ? 'bilinmiyor' : lv.label.replace('Doymuş yağ ', '')}</span>
        ${p.source === 'my' ? '<span class="badge my">senin kaydın</span>' : ''}</div>
    </div>
    <div class="right">
      <div class="big-num" style="color:${levelColor(lv.cls)}">${fmt(p.n.sat)}</div>
      <div class="unit">doymuş g/100g</div>
      ${extra}
    </div>
  </div>`;
}
const productCache = new Map();
function bindItems(container, list) {
  list.forEach(p => productCache.set(p.code, p));
  $$('.item[data-code]', container).forEach(el => el.addEventListener('click', () => {
    const p = productCache.get(el.dataset.code); if (p) openDetail(p);
  }));
}

/* ---------- Arama ---------- */
async function doSearch(q) {
  q = q.trim();
  if (!q) return;
  if (/^\d{8,14}$/.test(q)) { openByBarcode(q); return; }
  $('#homeBlock').hidden = true;
  $('#results').innerHTML = '<div class="spinner"></div>';
  $('#searchStatus').textContent = '';
  try {
    const local = localMatches(q);
    const remote = await searchProducts(q, settings.onlyTR);
    const list = [...local, ...remote.filter(r => !local.some(l => l.code === r.code))];
    // Yağ bilgisi olanlar üstte
    list.sort((a, b) => (a.n.sat === null) - (b.n.sat === null));
    $('#searchStatus').textContent = list.length ? `${list.length} ürün bulundu. Doymuş yağ değeri 100 g içindir.` : '';
    $('#results').innerHTML = list.length ? list.map(p => itemHTML(p)).join('') :
      `<div class="empty">“${esc(q)}” için ürün bulunamadı.<br>Marka adıyla ya da barkodla dene, veya ürünü etiketten kendin ekle.</div>`;
    bindItems($('#results'), list);
  } catch (e) {
    $('#results').innerHTML = `<div class="empty">${esc(netErrorText(e))}</div>`;
  }
}

async function openByBarcode(code) {
  $('#results').innerHTML = '<div class="spinner"></div>';
  $('#homeBlock').hidden = true;
  try {
    const p = await fetchProduct(code);
    $('#results').innerHTML = '';
    if (!p) {
      $('#results').innerHTML = `<div class="empty">${esc(code)} barkodlu ürün veritabanında yok.<br><br>
        <button class="btn primary" id="btnAddThis">Etiketten ekle</button></div>`;
      $('#btnAddThis').onclick = () => openEditor({ code });
      return;
    }
    $('#homeBlock').hidden = false;
    renderRecent();
    openDetail(p);
  } catch (e) {
    $('#results').innerHTML = `<div class="empty">${esc(netErrorText(e))}</div>`;
  }
}

async function scanBarcode() {
  const BS = Plugins.BarcodeScanner;
  if (!isNative || !BS) { askManualBarcode(); return; }
  try {
    const { available } = await BS.isGoogleBarcodeScannerModuleAvailable();
    if (!available) {
      await BS.installGoogleBarcodeScannerModule();
      toast('Barkod okuyucu modülü indiriliyor. Birkaç saniye sonra tekrar dene.', 4000);
      return;
    }
    const { barcodes } = await BS.scan({ formats: ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'] });
    const code = barcodes?.[0]?.rawValue;
    if (code) { $('#q').value = code; openByBarcode(code); }
  } catch (e) {
    const m = String(e?.message || e);
    if (/cancel/i.test(m)) return;
    toast('Barkod okunamadı: ' + m, 4000);
  }
}

function askManualBarcode() {
  openSheet(`<h3>Barkod numarası</h3>
    <p class="muted small">Ambalajdaki çizgilerin altındaki 8–13 haneli numara.</p>
    <input id="bcIn" inputmode="numeric" placeholder="869…" />
    <button class="btn primary full" id="bcGo">Ürünü getir</button>`);
  const inp = $('#bcIn'); setTimeout(() => inp.focus(), 50);
  $('#bcGo').onclick = () => { const v = inp.value.replace(/\D/g, ''); if (v.length < 8) { toast('Barkod en az 8 haneli olmalı'); return; } closeSheet(); openByBarcode(v); };
}

function renderRecent() {
  const r = store.get('recent', []).map(applyOverride);
  $('#recent').innerHTML = r.length ? r.map(p => itemHTML(p)).join('') : '<p class="muted small">Henüz ürün bakmadın. Ara ya da barkod okut.</p>';
  bindItems($('#recent'), r);
}

/* ---------- Detay ---------- */
function fatComposition(p) {
  const { fat, sat, mono, poly, trans } = p.n;
  if (!fat) return '';
  const pc = v => Math.max(0, Math.min(100, (v || 0) / fat * 100));
  const known = (sat || 0) + (mono || 0) + (poly || 0) + (trans || 0);
  const other = Math.max(0, fat - known);
  const satShare = sat !== null ? Math.round(sat / fat * 100) : null;
  return `<h3 class="section-h">Yağın bileşimi</h3>
    <div class="card">
      <div class="fatbar">
        <span style="width:${pc(sat)}%;background:var(--sat)"></span>
        <span style="width:${pc(trans)}%;background:#7d1d14"></span>
        <span style="width:${pc(mono)}%;background:var(--mono)"></span>
        <span style="width:${pc(poly)}%;background:var(--poly)"></span>
        <span style="width:${pc(other)}%;background:var(--other)"></span>
      </div>
      <div class="legend">
        <span><i style="background:var(--sat)"></i>Doymuş ${fmt(sat)} g</span>
        ${trans ? `<span><i style="background:#7d1d14"></i>Trans ${fmt(trans)} g</span>` : ''}
        <span><i style="background:var(--mono)"></i>Tekli doymamış ${fmt(mono)} g</span>
        <span><i style="background:var(--poly)"></i>Çoklu doymamış ${fmt(poly)} g</span>
        ${other > 0.05 ? `<span><i style="background:var(--other)"></i>Belirtilmemiş ${fmt(other)} g</span>` : ''}
      </div>
      ${satShare !== null ? `<p class="small" style="margin:10px 0 0">Bu ürünün yağının <b>%${satShare}</b>'i doymuş yağ.
        ${satShare >= 50 ? 'Yağ profili LDL açısından olumsuz.' : satShare <= 25 ? 'Yağın çoğu doymamış; profil LDL açısından görece iyi.' : ''}</p>` : ''}
    </div>`;
}

function nutritionTable(p) {
  const portion = p.servingG;
  const f = portion ? portion / 100 : null;
  const row = (label, v, unit, cls = '', d = 1) => `<tr class="${cls}"><td class="${cls === 'sub' ? 'ind' : ''}">${label}</td>
    <td>${v === null ? '—' : fmt(v, d) + ' ' + unit}</td>
    ${f ? `<td>${v === null ? '—' : fmt(v * f, d) + ' ' + unit}</td>` : ''}</tr>`;
  const n = p.n;
  return `<h3 class="section-h">Besin değerleri</h3>
    <div class="card"><table class="nt">
      <thead><tr><th></th><th>100 g</th>${f ? `<th>Porsiyon (${fmt(portion, 0)} g)</th>` : ''}</tr></thead>
      <tbody>
        ${row('Enerji', n.kcal, 'kcal', '', 0)}
        ${row('Toplam yağ', n.fat, 'g', 'key')}
        ${row('Doymuş yağ', n.sat, 'g', 'key')}
        ${row('Trans yağ', n.trans, 'g', 'sub')}
        ${row('Tekli doymamış', n.mono, 'g', 'sub')}
        ${row('Çoklu doymamış', n.poly, 'g', 'sub')}
        ${row('Kolesterol', n.chol, 'mg', '', 0)}
        ${row('Lif', n.fiber, 'g')}
        ${row('Tuz', n.salt, 'g')}
        ${row('Protein', n.protein, 'g')}
      </tbody></table>
      ${!portion ? '<p class="muted small" style="margin:8px 0 0">Porsiyon bilgisi yok; “Değerleri düzelt” ile ekleyebilirsin.</p>' : ''}
    </div>`;
}

function openDetail(p) {
  pushRecent(p);
  productCache.set(p.code, p);
  const lv = satLevel(p);
  const limit = satLimit();
  const portionSat = p.servingG && p.n.sat !== null ? p.n.sat * p.servingG / 100 : null;
  const transWarn = p.n.trans !== null && p.n.trans > 0.1;
  $('#detailBody').innerHTML = `
    <div class="d-head">
      <div class="d-img" ${p.image ? `style="background-image:url('${esc(p.image.replace('.200.', '.400.'))}')"` : ''}>${p.image ? '' : '🧀'}</div>
      <div>
        <div class="d-title">${esc(p.name)}</div>
        <div class="muted small">${esc([p.brand, p.quantity].filter(Boolean).join(' · '))}${p.code ? ` · ${esc(p.code)}` : ''}</div>
        <div class="d-badges">
          <span class="badge ${lv.cls}">${lv.label}</span>
          ${transWarn ? '<span class="badge tr">Trans yağ içeriyor</span>' : ''}
          ${p.source === 'my' ? '<span class="badge my">Senin kaydın</span>' : ''}
          ${p.inTR ? '<span class="badge n">Türkiye</span>' : ''}
        </div>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi hl" style="color:${levelColor(lv.cls)}"><div class="v">${fmt(p.n.sat)}</div><div class="l">Doymuş yağ g/100 g</div></div>
      <div class="kpi"><div class="v">${fmt(p.n.fat)}</div><div class="l">Toplam yağ g/100 g</div></div>
      <div class="kpi"><div class="v">${portionSat !== null ? '%' + Math.round(portionSat / limit * 100) : '—'}</div><div class="l">1 porsiyon, günlük ${fmt(limit)} g hedefin</div></div>
    </div>
    <div class="actions">
      <button class="btn primary wide" id="dAlt">Daha az doymuş yağlı alternatifleri bul</button>
      <button class="btn" id="dCmp">Karşılaştırmaya ekle</button>
      <button class="btn" id="dLog">Günlüğe ekle</button>
    </div>
    <div id="altBox"></div>
    ${fatComposition(p)}
    ${nutritionTable(p)}
    <button class="btn ghost full" id="dEdit">Değerleri düzelt (etiketten)</button>
    ${p.source !== 'my' && p.code ? `<p class="muted small center">Kaynak: Open Food Facts · <span style="text-decoration:underline" id="dOff">ürün sayfası</span></p>` : ''}
  `;
  $('#dAlt').onclick = () => renderAlternatives(p);
  $('#dCmp').onclick = () => addToCompare(p);
  $('#dLog').onclick = () => openLogSheet(p);
  $('#dEdit').onclick = () => openEditor(p);
  const offLink = $('#dOff');
  if (offLink) offLink.onclick = () => window.open(`${OFF}/product/${p.code}`, '_system');
  showOverlay('detail');
  $('#detailBody').scrollTop = 0;
}

async function renderAlternatives(p) {
  const box = $('#altBox');
  $('#dAlt').disabled = true;
  box.innerHTML = '<div class="spinner"></div><p class="muted small center">Aynı kategorideki ürünler taranıyor…</p>';
  try {
    const { items, cat, reason } = await findAlternatives(p);
    if (reason === 'nocat') {
      box.innerHTML = '<div class="empty">Bu ürünün kategorisi veritabanında yok, otomatik alternatif aranamıyor. Ürün türünü (ör. “light labne”, “lor”) arayarak karşılaştırabilirsin.</div>';
      return;
    }
    if (!items.length) {
      box.innerHTML = `<div class="empty">“${esc(catLabel(cat))}” kategorisinde bundan daha düşük doymuş yağlı ürün bulunamadı. ${p.n.sat !== null && p.n.sat <= 1.5 ? 'Bu ürün zaten düşük doymuş yağlı.' : ''}</div>`;
      return;
    }
    box.innerHTML = `<div class="alt-head"><h3 class="section-h">Daha düşük doymuş yağlı ${items.length} ürün</h3><span class="muted small">kategori: ${esc(catLabel(cat))}</span></div>
      <div class="list">${items.map(x => {
        const d = p.n.sat !== null ? x.n.sat - p.n.sat : null;
        const pct = d !== null && p.n.sat > 0 ? Math.round(d / p.n.sat * 100) : null;
        return itemHTML(x, d !== null ? `<div class="delta">${fmt(d)} g${pct !== null ? ` (%${pct})` : ''}</div>` : '');
      }).join('')}</div>
      <p class="muted small">Sıralama 100 g'daki doymuş yağa göredir. Ürünü açıp karşılaştırmaya ekleyebilirsin.</p>`;
    bindItems(box, items);
  } catch (e) {
    box.innerHTML = `<div class="empty">${esc(netErrorText(e))}</div>`;
  } finally {
    const b = $('#dAlt'); if (b) b.disabled = false;
  }
}

/* ---------- Elle ekleme / düzeltme ---------- */
let editingBase = null;
function openEditor(p = {}) {
  editingBase = p;
  const f = $('#editorForm');
  $('#editorTitle').textContent = p.name ? 'Değerleri düzelt' : 'Etiketten ürün ekle';
  const n = p.n || {};
  const vals = { name: p.name, brand: p.brand, code: p.code, servingG: p.servingG, ...n };
  ['name', 'brand', 'code', 'kcal', 'fat', 'sat', 'trans', 'mono', 'poly', 'chol', 'fiber', 'salt', 'servingG'].forEach(k => {
    f.elements[k].value = vals[k] === null || vals[k] === undefined ? '' : String(vals[k]).replace('.', ',');
  });
  f.elements.code.readOnly = !!(p.code && p.source !== undefined);
  showOverlay('editor');
}
$('#editorForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const f = ev.target.elements;
  const v = k => num(f[k].value);
  const fat = v('fat'), sat = v('sat');
  if (fat !== null && sat !== null && sat > fat + 0.05) { toast('Doymuş yağ toplam yağdan büyük olamaz'); return; }
  const code = f.code.value.trim() || ('my-' + Date.now());
  const base = editingBase || {};
  const p = {
    code, name: f.name.value.trim(), brand: f.brand.value.trim(), quantity: base.quantity || '',
    image: base.image || '', servingG: v('servingG'), categories: base.categories || [], inTR: !!base.inTR, source: 'my',
    n: { kcal: v('kcal'), fat, sat, trans: v('trans'), mono: v('mono'), poly: v('poly'), chol: v('chol'), fiber: v('fiber'), salt: v('salt'),
         sugar: base.n?.sugar ?? null, protein: base.n?.protein ?? null, carbs: base.n?.carbs ?? null }
  };
  const my = myProducts(); my[code] = p; store.set('my', my);
  // Karşılaştırma ve son bakılanlarda güncelle
  setCompare(getCompare().map(x => x.code === code ? { ...p, portion: x.portion } : x));
  store.set('recent', store.get('recent', []).map(x => x.code === code ? p : x));
  hideOverlay('editor');
  toast('Kaydedildi');
  renderRecent();
  openDetail(p);
});

/* ---------- Karşılaştırma ---------- */
let cmpMode = '100';
function renderCompare() {
  const list = getCompare();
  const box = $('#compareBox');
  if (!list.length) {
    box.innerHTML = '<div class="empty">Karşılaştırma listesi boş.<br>Bir ürünü açıp “Karşılaştırmaya ekle”ye dokun (en fazla 4).</div>';
    return;
  }
  const factor = p => cmpMode === 'portion' ? (num(p.portion) || 100) / 100 : 1;
  const val = (p, k) => p.n[k] === null || p.n[k] === undefined ? null : p.n[k] * factor(p);
  const rows = [
    ['Enerji (kcal)', 'kcal', 0, 'low'],
    ['Toplam yağ (g)', 'fat', 1, 'low'],
    ['Doymuş yağ (g)', 'sat', 1, 'low'],
    ['Trans yağ (g)', 'trans', 1, 'low'],
    ['Tekli doymamış (g)', 'mono', 1, null],
    ['Çoklu doymamış (g)', 'poly', 1, null],
    ['Kolesterol (mg)', 'chol', 0, 'low'],
    ['Tuz (g)', 'salt', 1, 'low'],
    ['Lif (g)', 'fiber', 1, 'high']
  ];
  const head = `<tr><th></th>${list.map((p, i) => `<th><div class="cmp-name">${esc(p.name)}</div>
      <div class="muted small">${esc(p.brand || '')}</div>
      ${cmpMode === 'portion' ? `<div><input class="cmp-portion" data-i="${i}" inputmode="decimal" value="${fmt(num(p.portion) || 100, 0)}" /> g</div>` : ''}
      <button class="cmp-x" data-rm="${i}">çıkar</button></th>`).join('')}</tr>`;
  const body = rows.map(([label, k, d, better]) => {
    const vals = list.map(p => val(p, k));
    const known = vals.filter(v => v !== null);
    let best = null, worst = null;
    if (better && known.length >= 2) {
      const mn = Math.min(...known), mx = Math.max(...known);
      if (mn !== mx) { best = better === 'low' ? mn : mx; worst = better === 'low' ? mx : mn; }
    }
    return `<tr><td>${label}</td>${vals.map(v => `<td class="${v !== null && v === best ? 'best' : v !== null && v === worst ? 'worst' : ''}">${fmt(v, d)}</td>`).join('')}</tr>`;
  }).join('');
  const ratioRow = `<tr><td>Yağın doymuş payı</td>${list.map(p => `<td>${p.n.fat && p.n.sat !== null ? '%' + Math.round(p.n.sat / p.n.fat * 100) : '—'}</td>`).join('')}</tr>`;
  const limit = satLimit();
  const limitRow = `<tr><td>Günlük hedefin (${fmt(limit)} g)</td>${list.map(p => { const s = val(p, 'sat'); return `<td>${s === null ? '—' : '%' + Math.round(s / limit * 100)}</td>`; }).join('')}</tr>`;

  const maxSat = Math.max(0.1, ...list.map(p => val(p, 'sat') || 0));
  const bars = list.map(p => {
    const s = val(p, 'sat'); const lv = satLevel(p);
    return `<div class="satbar-row"><div class="lbl">${esc(p.name)}</div>
      <div class="satbar-track"><div class="satbar-fill" style="width:${s === null ? 0 : s / maxSat * 100}%;background:${levelColor(lv.cls)}"></div></div>
      <div><b>${fmt(s)}</b> g</div></div>`;
  }).join('');

  box.innerHTML = `<div class="cmp-wrap"><table class="cmp" style="min-width:${118 + list.length * 96}px"><colgroup><col class="lab">${list.map(() => '<col class="p">').join('')}</colgroup><thead>${head}</thead><tbody>${body}${ratioRow}${limitRow}</tbody></table></div>
    <h3 class="section-h">Doymuş yağ (${cmpMode === 'portion' ? 'porsiyon' : '100 g'})</h3>
    <div class="card satbars">${bars}</div>
    <p class="muted small">Yeşil hücre o satırdaki en iyi değer, kırmızı yazı en kötüsüdür. Doymamış yağ satırları renklendirilmez.</p>`;

  $$('[data-rm]', box).forEach(b => b.onclick = () => { const l = getCompare(); l.splice(+b.dataset.rm, 1); setCompare(l); renderCompare(); });
  $$('.cmp-portion', box).forEach(inp => inp.onchange = () => {
    const l = getCompare(); const v = num(inp.value); if (v && v > 0) { l[+inp.dataset.i].portion = v; setCompare(l); }
    renderCompare();
  });
}
$$('#cmpMode button').forEach(b => b.onclick = () => {
  cmpMode = b.dataset.mode; $$('#cmpMode button').forEach(x => x.classList.toggle('on', x === b)); renderCompare();
});
$('#btnClearCompare').onclick = () => { setCompare([]); renderCompare(); };

/* ---------- Günlük ---------- */
let logDay = todayKey();
function getLog() { return store.get('log', []); }
function setLog(l) { store.set('log', l); }
function dayEntries(day) { return getLog().filter(e => e.day === day); }
function sumEntries(entries) {
  const t = { sat: 0, fat: 0, trans: 0, kcal: 0, unknownSat: 0 };
  entries.forEach(e => {
    const f = e.grams / 100;
    if (e.n.sat === null) t.unknownSat++; else t.sat += e.n.sat * f;
    t.fat += (e.n.fat || 0) * f; t.trans += (e.n.trans || 0) * f; t.kcal += (e.n.kcal || 0) * f;
  });
  return t;
}

function openLogSheet(p) {
  let grams = p.servingG || 100;
  const opts = [...new Set([p.servingG, 30, 50, 100, 150, 200].filter(Boolean).map(Math.round))].sort((a, b) => a - b);
  openSheet(`<h3>${esc(p.name)}</h3>
    <p class="muted small">Ne kadar yedin? (gram)</p>
    <div class="chips">${opts.map(g => `<button class="chip${g === Math.round(grams) ? ' on' : ''}" data-g="${g}">${g} g${g === Math.round(p.servingG || -1) ? ' (porsiyon)' : ''}</button>`).join('')}</div>
    <input id="gIn" inputmode="decimal" value="${Math.round(grams)}" />
    <div class="preview" id="gPrev"></div>
    <button class="btn primary full" id="gSave">${logDay === todayKey() ? 'Bugüne ekle' : 'Seçili güne ekle'}</button>`);
  const inp = $('#gIn');
  const upd = () => {
    grams = num(inp.value) || 0;
    $$('.chip', $('#sheet')).forEach(c => c.classList.toggle('on', +c.dataset.g === grams));
    const s = p.n.sat !== null ? p.n.sat * grams / 100 : null;
    $('#gPrev').innerHTML = s === null ? 'Bu ürünün doymuş yağ değeri bilinmiyor.' :
      `Doymuş yağ: <b>${fmt(s)} g</b> · günlük hedefinin %${Math.round(s / satLimit() * 100)}'i · toplam yağ ${fmt((p.n.fat || 0) * grams / 100)} g`;
  };
  $$('.chip', $('#sheet')).forEach(c => c.onclick = () => { inp.value = c.dataset.g; upd(); });
  inp.oninput = upd; upd();
  $('#gSave').onclick = () => {
    if (!(grams > 0)) { toast('Gram gir'); return; }
    const l = getLog();
    l.push({ id: Date.now() + Math.random().toString(36).slice(2, 6), day: logDay, time: new Date().toTimeString().slice(0, 5),
      code: p.code, name: p.name, brand: p.brand, grams, n: { sat: p.n.sat, fat: p.n.fat, trans: p.n.trans, kcal: p.n.kcal } });
    setLog(l); closeSheet(); toast('Günlüğe eklendi');
    renderLog();
  };
}

function dayLabel(day) {
  const t = todayKey(); const y = new Date(); y.setDate(y.getDate() - 1);
  if (day === t) return 'Bugün';
  if (day === todayKey(y)) return 'Dün';
  const [Y, M, D] = day.split('-').map(Number);
  return new Date(Y, M - 1, D).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
}
function shiftDay(day, delta) { const [Y, M, D] = day.split('-').map(Number); const d = new Date(Y, M - 1, D); d.setDate(d.getDate() + delta); return todayKey(d); }

function renderLog() {
  $('#dayLabel').textContent = dayLabel(logDay);
  $('#dayNext').disabled = logDay >= todayKey();
  const entries = dayEntries(logDay);
  const t = sumEntries(entries);
  const limit = satLimit();
  const pct = t.sat / limit * 100;
  const color = pct <= 80 ? 'var(--g)' : pct <= 100 ? 'var(--a)' : 'var(--r)';
  $('#dayTotals').innerHTML = `
    <div class="muted small">Doymuş yağ</div>
    <div class="tot-main"><span class="v" style="color:${color}">${fmt(t.sat)}</span><span class="muted">/ ${fmt(limit)} g</span></div>
    <div class="progress"><span style="width:${Math.min(100, pct)}%;background:${color}"></span></div>
    <div class="small muted">${pct > 100 ? `Hedefi ${fmt(t.sat - limit)} g aştın.` : `Kalan: ${fmt(Math.max(0, limit - t.sat))} g`}
      ${t.unknownSat ? ` · ${t.unknownSat} kayıtta doymuş yağ bilgisi yok` : ''}</div>
    <div class="tot-grid">
      <div><b>${fmt(t.fat)} g</b><small>Toplam yağ</small></div>
      <div><b style="color:${t.trans > 1 ? 'var(--r)' : 'inherit'}">${fmt(t.trans)} g</b><small>Trans yağ</small></div>
      <div><b>${fmt(t.kcal, 0)}</b><small>kcal (kayıtlı)</small></div>
    </div>`;

  $('#logList').innerHTML = entries.length ? entries.slice().reverse().map(e => {
    const s = e.n.sat === null ? null : e.n.sat * e.grams / 100;
    return `<div class="item" style="cursor:default">
      <div class="meta"><div class="name">${esc(e.name)}</div>
      <div class="sub">${e.time} · ${fmt(e.grams, 0)} g${e.brand ? ' · ' + esc(e.brand) : ''}</div></div>
      <div class="right"><div class="big-num">${fmt(s)}</div><div class="unit">doymuş g</div></div>
      <button class="log-del" data-del="${e.id}" aria-label="Sil">×</button></div>`;
  }).join('') : '<p class="muted small center">Bu gün için kayıt yok.</p>';
  $$('[data-del]', $('#logList')).forEach(b => b.onclick = () => { setLog(getLog().filter(e => e.id !== b.dataset.del)); renderLog(); });

  // 7 gün grafiği
  const days = []; for (let i = 6; i >= 0; i--) days.push(shiftDay(todayKey(), -i));
  const sums = days.map(d => sumEntries(dayEntries(d)).sat);
  const max = Math.max(limit * 1.25, ...sums);
  $('#weekChart').innerHTML = `<div class="week">
    <div class="limit" style="bottom:${18 + limit / max * 0.78 * 120}px" title="Hedef"></div>
    ${days.map((d, i) => {
      const s = sums[i]; const c = s <= limit * 0.8 ? 'var(--g)' : s <= limit ? 'var(--a)' : 'var(--r)';
      const [Y, M, D] = d.split('-').map(Number);
      const wd = new Date(Y, M - 1, D).toLocaleDateString('tr-TR', { weekday: 'short' });
      return `<div class="col${d === todayKey() ? ' today' : ''}"><span>${s ? fmt(s, 0) : ''}</span>
        <div class="bar" style="height:${s / max * 78}%;background:${s ? c : '#e6ebe9'}"></div><span>${wd}</span></div>`;
    }).join('')}</div>
    <p class="muted small" style="margin:8px 0 0">Kesikli çizgi: günlük hedefin (${fmt(limit)} g)</p>`;
}
$('#dayPrev').onclick = () => { logDay = shiftDay(logDay, -1); renderLog(); };
$('#dayNext').onclick = () => { if (logDay < todayKey()) { logDay = shiftDay(logDay, 1); renderLog(); } };

/* ---------- Ayarlar ---------- */
function fillSettings() {
  const f = $('#settingsForm').elements;
  f.kcal.value = settings.kcal; f.pct.value = String(settings.pct); f.manualLimit.value = settings.manualLimit ?? '';
  previewLimit();
}
function previewLimit() {
  const f = $('#settingsForm').elements;
  const kcal = num(f.kcal.value) || 2000, pct = num(f.pct.value) || 6, man = num(f.manualLimit.value);
  const calc = Math.round(kcal * pct / 100 / 9 * 10) / 10;
  $('#limitPreview').innerHTML = man ? `Günlük hedef: <b>${fmt(man)} g</b> doymuş yağ (elle girildi).`
    : `${fmt(kcal, 0)} kcal × %${pct} ÷ 9 = <b>${fmt(calc)} g</b> doymuş yağ / gün`;
}
$('#settingsForm').addEventListener('input', previewLimit);
$('#settingsForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const f = ev.target.elements;
  settings.kcal = num(f.kcal.value) || 2000; settings.pct = num(f.pct.value) || 6; settings.manualLimit = num(f.manualLimit.value);
  store.set('settings', settings); hideOverlay('settings'); toast('Ayarlar kaydedildi'); renderLog();
});
$('#btnExport').onclick = async () => {
  const rows = [['tarih', 'saat', 'urun', 'marka', 'barkod', 'gram', 'doymus_yag_g', 'toplam_yag_g', 'trans_yag_g', 'kcal']];
  getLog().forEach(e => { const f = e.grams / 100; const r = v => v === null || v === undefined ? '' : (v * f).toFixed(2);
    rows.push([e.day, e.time, e.name, e.brand || '', e.code || '', e.grams, r(e.n.sat), r(e.n.fat), r(e.n.trans), r(e.n.kcal)]); });
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  try {
    if (navigator.clipboard) { await navigator.clipboard.writeText(csv); toast('CSV panoya kopyalandı; Excel ya da Sheets\'e yapıştırabilirsin.', 4000); return; }
  } catch { /* geç */ }
  openSheet(`<h3>Günlük (CSV)</h3><textarea style="width:100%;height:220px">${esc(csv)}</textarea>`);
};

/* ---------- Gezinme ---------- */
const overlayStack = [];
function showOverlay(id) { const el = $('#' + id); el.hidden = false; if (!overlayStack.includes(id)) overlayStack.push(id); }
function hideOverlay(id) { $('#' + id).hidden = true; const i = overlayStack.indexOf(id); if (i >= 0) overlayStack.splice(i, 1); }
$$('[data-close]').forEach(b => b.onclick = () => hideOverlay(b.dataset.close));
function openSheet(html) { $('#sheet').innerHTML = html; $('#sheetBg').hidden = false; }
function closeSheet() { $('#sheetBg').hidden = true; }
$('#sheetBg').addEventListener('click', e => { if (e.target.id === 'sheetBg') closeSheet(); });

let currentTab = 'search';
function switchTab(tab) {
  currentTab = tab;
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + tab));
  $$('.bottomnav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#pageTitle').textContent = { search: 'Yağ Pusulası', compare: 'Karşılaştır', log: 'Günlük' }[tab];
  if (tab === 'compare') renderCompare();
  if (tab === 'log') renderLog();
  window.scrollTo(0, 0);
}
$$('.bottomnav button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

$('#searchForm').addEventListener('submit', e => { e.preventDefault(); $('#q').blur(); doSearch($('#q').value); });
$('#q').addEventListener('input', () => {
  if (!$('#q').value.trim()) { $('#results').innerHTML = ''; $('#searchStatus').textContent = ''; $('#homeBlock').hidden = false; renderRecent(); }
});
$('#btnScan').onclick = scanBarcode;
$('#btnManualBarcode').onclick = askManualBarcode;
$('#btnAddManual').onclick = () => openEditor({});
$('#btnSettings').onclick = () => { fillSettings(); showOverlay('settings'); };
$('#onlyTR').checked = settings.onlyTR;
$('#onlyTR').onchange = e => { settings.onlyTR = e.target.checked; store.set('settings', settings); };

// Android geri tuşu
if (isNative && Plugins.App) {
  Plugins.App.addListener('backButton', () => {
    if (!$('#sheetBg').hidden) { closeSheet(); return; }
    if (overlayStack.length) { hideOverlay(overlayStack[overlayStack.length - 1]); return; }
    if (currentTab !== 'search') { switchTab('search'); return; }
    Plugins.App.exitApp();
  });
}

/* ---------- Başlat ---------- */
updateCmpCount();
renderRecent();

// Test için dışa açık (tarayıcıda)
window.__yp = { normalize, satLevel, satLimit, sumEntries, findAlternatives, searchProducts, fetchProduct, openDetail, addToCompare, switchTab, store };
