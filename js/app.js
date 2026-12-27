import { STR, JA_CITY } from './i18n.js';
import { parts, offset, zonedToUtc, offsetLabel, pad } from './time.js';
import { Globe, vec } from './globe.js';

const $ = s => document.querySelector(s);
const SLOT = 30 * 60000, MAX = 3, STORE = 'timelaps:v1';
const WD_JA = { Sun: '日', Mon: '月', Tue: '火', Wed: '水', Thu: '木', Fri: '金', Sat: '土' };

let lang = (navigator.language || '').startsWith('ja') ? 'ja' : 'en';
let CITIES = [], TZ = [], byKey = new Map(), countryName = { ja: {}, en: {} };
const S = { cities: [], base: 0, date: null, sel: 0, slots: 48, start: 0 };
let globe, activeRow = -1, sheetMode = null;

const T = k => STR[lang][k];
const norm = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s・'’.\-]/g, '');

// ---------- data ----------
async function loadData() {
  const r = await fetch('data/cities.json'); const j = await r.json(); TZ = j.tz;
  const dnJa = new Intl.DisplayNames(['ja'], { type: 'region' }), dnEn = new Intl.DisplayNames(['en'], { type: 'region' });
  const jaUsed = new Set();
  CITIES = j.c.map(([name, ascii, prov, iso2, lat, lng, ti, pop]) => {
    ascii = ascii || name; const k2 = ascii + '|' + iso2; let ja = null;
    if (JA_CITY[k2] && !jaUsed.has(k2)) { ja = JA_CITY[k2]; jaUsed.add(k2); }
    if (iso2 && !countryName.en[iso2]) { try { countryName.en[iso2] = dnEn.of(iso2); countryName.ja[iso2] = dnJa.of(iso2); } catch { countryName.en[iso2] = countryName.ja[iso2] = iso2; } }
    const c = { key: k2 + '|' + prov, name, ascii, prov, iso2, lat, lng, tz: TZ[ti], pop, ja };
    c.s = [norm(name), norm(ascii), norm(ja)].filter(Boolean);
    c.cs = [norm(countryName.en[iso2]), norm(countryName.ja[iso2])];
    return c;
  });
  CITIES.forEach(c => { if (!byKey.has(c.key)) byKey.set(c.key, c); });
}
const cityName = c => (lang === 'ja' && c.ja) || c.name;
const countryOf = c => countryName[lang][c.iso2] || c.iso2;
const mk = c => ({ ...c, ws: 9, we: 18 });

// ---------- state ----------
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ c: S.cities.map(c => [c.key, c.ws, c.we]), b: S.base, lang })); } catch {}
}
function restore() {
  try {
    const o = JSON.parse(localStorage.getItem(STORE) || 'null'); if (!o) return false;
    const cs = o.c.map(([k, ws, we]) => { const c = byKey.get(k); return c && { ...mk(c), ws, we }; }).filter(Boolean);
    if (cs.length < 1) return false; S.cities = cs.slice(0, MAX); S.base = Math.min(o.b || 0, S.cities.length - 1); if (o.lang) lang = o.lang; return true;
  } catch { return false; }
}
function defaults() {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const home = CITIES.find(c => c.tz === here) || byKey.get('Tokyo|JP|Tokyo') || CITIES[0];
  const picks = ['New York|US', 'London|GB', 'Tokyo|JP'].map(k => CITIES.find(c => c.ascii + '|' + c.iso2 === k)).filter(c => c && c.tz !== home.tz);
  S.cities = [mk(home), ...picks.slice(0, 2).map(mk)]; S.base = 0;
}

function setDayFromInstant(ms) {
  const p = parts(ms, S.cities[S.base].tz); S.date = { y: p.y, mo: p.mo, d: p.d };
}
function computeDay() {
  const tz = S.cities[S.base].tz, { y, mo, d } = S.date;
  S.start = zonedToUtc(y, mo, d, 0, 0, tz);
  const n = new Date(Date.UTC(y, mo - 1, d + 1));
  const end = zonedToUtc(n.getUTCFullYear(), n.getUTCMonth() + 1, n.getUTCDate(), 0, 0, tz);
  S.slots = Math.round((end - S.start) / SLOT);
}
function clampSel() {
  const i = Math.round((S.sel - S.start) / SLOT);
  S.sel = S.start + Math.max(0, Math.min(S.slots - 1, i)) * SLOT;
}

// per-slot local info for each city
function grid() {
  return S.cities.map(c => {
    const arr = [];
    for (let i = 0; i < S.slots; i++) {
      const ms = S.start + i * SLOT, p = parts(ms, c.tz), h = p.h + p.mi / 60;
      const cls = h >= c.ws && h < c.we ? 'w' : (h >= 7 && h < 22 ? 'e' : 'n');
      arr.push({ p, h, cls });
    }
    return arr;
  });
}

// ---------- render ----------
function fmtDate(p) { return lang === 'ja' ? `${p.mo}/${p.d}（${WD_JA[p.wd]}）` : `${p.wd} ${p.mo}/${p.d}`; }
function fmtTime(p) { return pad(p.h) + ':' + pad(p.mi); }
function rangeText(a, b) { return a + '–' + b; }

function render() {
  computeDay(); clampSel();
  const G = grid(), shared = [];
  for (let i = 0; i < S.slots; i++) shared.push(G.every(r => r[i].cls === 'w'));
  const selI = Math.round((S.sel - S.start) / SLOT);

  // summary
  const n = shared.filter(Boolean).length;
  $('#sharedLabel').textContent = T('shared');
  $('#sharedHours').textContent = n ? (n / 2).toFixed(1) + (lang === 'ja' ? ' 時間' : ' h') : T('none');
  let best = -1, bestScore = 1e9, first = shared.indexOf(true), last = shared.lastIndexOf(true);
  shared.forEach((ok, i) => { if (!ok) return; const sc = G.reduce((s, r, k) => s + Math.abs(r[i].h + 0.25 - (S.cities[k].ws + S.cities[k].we) / 2), 0); if (sc < bestScore) { bestScore = sc; best = i; } });
  const B = G[S.base];
  $('#sharedRange').textContent = n ? `★ ${cityName(S.cities[S.base])} ${rangeText(fmtTime(B[first].p), fmtTime(parts(S.start + (last + 1) * SLOT, S.cities[S.base].tz)))}` : '';
  const bb = $('#bestBtn'); bb.textContent = T('best'); bb.disabled = best < 0; bb.onclick = () => { if (best >= 0) { S.sel = S.start + best * SLOT; render(); } };
  $('#nowBtn').textContent = T('now');

  // date bar
  const bp = parts(S.start + 12 * 3600000, S.cities[S.base].tz);
  $('#dateInput').value = `${S.date.y}-${pad(S.date.mo)}-${pad(S.date.d)}`;
  $('#dateText').textContent = `★ ${cityName(S.cities[S.base])}　${S.date.y}/${fmtDate(bp)}`;

  // rows
  const rows = $('#rows'); rows.innerHTML = '';
  rows.style.setProperty('--slots', S.slots);
  const sh = document.createElement('div'); sh.className = 'strip shared';
  sh.innerHTML = shared.map((ok, i) => `<i class="${ok ? 'on' : ''}${i === best ? ' best' : ''}"></i>`).join('') + `<span class="mark" style="--i:${selI}"></span>`;
  rows.append(sh);

  S.cities.forEach((c, k) => {
    const r = G[k], sp = r[selI].p, off = offset(S.sel, c.tz), isBase = k === S.base;
    const el = document.createElement('div'); el.className = 'row' + (isBase ? ' base' : '') + (k === activeRow ? ' active' : '');
    const dayDiff = Math.round((Date.UTC(sp.y, sp.mo - 1, sp.d) - Date.UTC(bp.y, bp.mo - 1, bp.d)) / 864e5);
    const rel = isBase ? '' : (() => { const d = (off - offset(S.sel, S.cities[S.base].tz)) / 60; return (d >= 0 ? '+' : '−') + Math.abs(d) + (lang === 'ja' ? '時間' : 'h'); })();
    el.innerHTML = `
      <div class="row-head">
        <button class="star" type="button" aria-label="${T('setBase')}" title="${T('setBase')}">${isBase ? '★' : '☆'}</button>
        <button class="name" type="button"><b>${cityName(c)}</b></button>
        <b class="time">${fmtTime(sp)}</b>
        ${S.cities.length > 1 ? `<button class="x" type="button" aria-label="${T('remove')}">×</button>` : ''}
      </div>
      <div class="meta">${countryOf(c)} · ${fmtDate(sp)}${dayDiff ? ` <em>${dayDiff > 0 ? T('nextDay') : T('prevDay')}</em>` : ''} · ${offsetLabel(off)}${rel ? ' · ' + rel : ''}</div>
      <div class="strip" data-k="${k}">${r.map((s, i) => {
        const lab = s.p.mi < 30 && (i === 0 || r[i - 1].p.h !== s.p.h);
        const day = s.p.h === 0 && lab && i > 0;
        return `<i class="${s.cls}${shared[i] ? ' sh' : ''}${day ? ' day' : ''}">${lab ? `<span class="h${s.p.h % 3 ? ' m' : ''}">${day ? (lang === 'ja' ? s.p.d + '日' : s.p.mo + '/' + s.p.d) : s.p.h}</span>` : ''}</i>`;
      }).join('')}<span class="mark" style="--i:${selI}"></span></div>
      <button class="work" type="button">${T('work')} ${c.ws}–${c.we}</button>`;
    el.querySelector('.star').onclick = () => { const keep = S.sel; S.base = k; setDayFromInstant(keep); S.sel = keep; save(); update(); };
    el.querySelector('.name').onclick = () => openSearch(k);
    const x = el.querySelector('.x'); if (x) x.onclick = () => removeCity(k);
    el.querySelector('.work').onclick = e => editWork(k, e.currentTarget);
    rows.append(el);
  });

  const sl = $('#slider'); sl.max = S.slots - 1; sl.value = selI;
  const ab = $('#addBtn'); ab.textContent = '＋ ' + T('addCity'); ab.hidden = S.cities.length >= MAX;
  bindStrips();
}

function update() { // full refresh incl. globe
  render();
  globe.setPins(S.cities.map(c => ({ lat: c.lat, lng: c.lng, label: cityName(c) })), S.base);
}

function texts() {
  document.documentElement.lang = lang;
  $('#langBtn').textContent = T('lang');
  $('#pickHint').textContent = T('pickHint');
  $('#credit').textContent = T('credit');
  $('#searchInput').placeholder = T('searchPh');
  $('#sheetClose').textContent = T('close');
  $('#helpTitle').textContent = T('help'); $('#helpBody').textContent = T('helpBody'); $('#helpClose').textContent = T('close');
  $('#helpBtn').setAttribute('aria-label', T('help'));
}

// ---------- interactions ----------
function bindStrips() {
  document.querySelectorAll('#rows .strip').forEach(st => {
    const at = e => { const r = st.getBoundingClientRect(); const i = Math.floor((e.clientX - r.left) / r.width * S.slots); S.sel = S.start + Math.max(0, Math.min(S.slots - 1, i)) * SLOT; render(); };
    st.onpointerdown = e => { st.setPointerCapture(e.pointerId); at(e); st.onpointermove = ev => { if (ev.buttons || ev.pointerType === 'touch') at(ev); }; };
    st.onpointerup = st.onpointercancel = () => { st.onpointermove = null; };
  });
}

function removeCity(k) {
  S.cities.splice(k, 1); if (S.base >= S.cities.length || S.base === k) { S.base = 0; } else if (k < S.base) S.base--;
  activeRow = -1; const keep = S.sel; setDayFromInstant(keep); S.sel = keep; save(); update();
}
function putCity(c, k) {
  if (S.cities.some((x, i) => x.key === c.key && i !== k)) { closeSheet(); return; }
  const keep = S.sel;
  if (k == null || k >= S.cities.length) { if (S.cities.length >= MAX) return; S.cities.push(mk(c)); }
  else S.cities[k] = { ...mk(c), ws: S.cities[k].ws, we: S.cities[k].we };
  setDayFromInstant(keep); S.sel = keep; save(); closeSheet(); update();
}

function editWork(k, btn) {
  const c = S.cities[k], opts = (v, lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map(h => `<option${h === v ? ' selected' : ''}>${h}</option>`).join('');
  const box = document.createElement('div'); box.className = 'workedit';
  box.innerHTML = `<label>${T('from')} <select>${opts(c.ws, 0, 23)}</select></label><label>${T('to')} <select>${opts(c.we, 1, 24)}</select></label><button class="chip" type="button">OK</button>`;
  btn.replaceWith(box);
  const [a, b] = box.querySelectorAll('select');
  box.querySelector('button').onclick = () => { let ws = +a.value, we = +b.value; if (we <= ws) we = Math.min(24, ws + 1); c.ws = ws; c.we = we; save(); render(); };
}

// search sheet
function openSearch(k) {
  sheetMode = k; $('#sheet').hidden = false; const inp = $('#searchInput'); inp.value = ''; showResults(''); setTimeout(() => inp.focus(), 30);
}
function closeSheet() { $('#sheet').hidden = true; sheetMode = null; }
function search(q) {
  q = norm(q); if (!q) return CITIES.slice(0, 30);
  const out = [];
  for (const c of CITIES) {
    let sc = 0;
    for (const s of c.s) { if (s === q) sc = Math.max(sc, 4); else if (s.startsWith(q)) sc = Math.max(sc, 3); else if (q.length > 1 && s.includes(q)) sc = Math.max(sc, 2); }
    if (!sc && c.cs.some(s => s && s.startsWith(q))) sc = 1;
    if (sc) out.push([sc, c.pop, c]);
    if (out.length > 4000) break;
  }
  return out.sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, 40).map(x => x[2]);
}
function showResults(q) {
  const list = search(q), ul = $('#results'); const now = Date.now();
  ul.innerHTML = list.length ? '' : `<li class="empty">${T('noResult')}</li>`;
  list.forEach(c => {
    const li = document.createElement('li'); const p = parts(now, c.tz);
    li.innerHTML = `<button type="button"><b>${cityName(c)}</b><small>${countryOf(c)}${c.prov && c.prov !== c.name ? ' · ' + c.prov : ''}</small><span>${fmtTime(p)} · ${offsetLabel(offset(now, c.tz))}</span></button>`;
    li.firstChild.onclick = () => putCity(c, sheetMode);
    ul.append(li);
  });
}

// globe pick
function nearest({ lat, lng }) {
  const v = vec(lat, lng); let bestD = 9, cand = [];
  for (const c of CITIES) { const w = vec(c.lat, c.lng), d = Math.acos(Math.min(1, v[0] * w[0] + v[1] * w[1] + v[2] * w[2])); cand.push([d, c]); if (d < bestD) bestD = d; }
  const lim = Math.max(150 / 6371, bestD * 2.5);
  return cand.filter(x => x[0] <= lim).sort((a, b) => b[1].pop - a[1].pop)[0]?.[1];
}
function showPick(c) {
  const t = $('#pickToast'); t.hidden = false;
  $('#pickLabel').textContent = T('picked'); $('#pickName').textContent = cityName(c);
  $('#pickMeta').textContent = `${countryOf(c)} · ${fmtTime(parts(S.sel, c.tz))} · ${offsetLabel(offset(S.sel, c.tz))}`;
  const acts = $('#pickActions'); acts.innerHTML = '';
  const btn = (txt, fn, cls = '') => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.type = 'button'; b.textContent = txt; b.onclick = () => { t.hidden = true; fn(); }; acts.append(b); };
  if (S.cities.length < MAX) btn(T('add'), () => putCity(c, null), 'accent');
  S.cities.forEach((x, k) => { if (S.cities.length >= MAX || k === S.base) btn(`${cityName(x)} → ${cityName(c)}`, () => putCity(c, k)); });
  btn(T('cancel'), () => {}, 'ghost');
}

// ---------- boot ----------
async function boot() {
  globe = new Globe($('#globe'), 'img/earth.jpg');
  await loadData();
  if (!restore()) defaults();
  S.sel = Math.floor(Date.now() / SLOT) * SLOT; setDayFromInstant(S.sel);
  texts(); update();

  globe.onPick = ll => { const c = nearest(ll); if (c) showPick(c); };
  $('#slider').oninput = e => { S.sel = S.start + +e.target.value * SLOT; render(); };
  $('#nowBtn').onclick = () => { S.sel = Math.floor(Date.now() / SLOT) * SLOT; setDayFromInstant(S.sel); render(); };
  const shift = dd => { const n = new Date(Date.UTC(S.date.y, S.date.mo - 1, S.date.d + dd)); const off = S.sel - S.start; S.date = { y: n.getUTCFullYear(), mo: n.getUTCMonth() + 1, d: n.getUTCDate() }; computeDay(); S.sel = S.start + off; render(); };
  $('#prevDay').onclick = () => shift(-1); $('#nextDay').onclick = () => shift(1);
  $('#dateInput').onchange = e => { const [y, mo, d] = e.target.value.split('-').map(Number); if (!y) return; const off = S.sel - S.start; S.date = { y, mo, d }; computeDay(); S.sel = S.start + off; render(); };
  $('#addBtn').onclick = () => openSearch(null);
  $('#searchInput').oninput = e => showResults(e.target.value);
  $('#sheetClose').onclick = closeSheet;
  $('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
  $('#helpBtn').onclick = () => $('#helpSheet').hidden = false;
  $('#helpClose').onclick = () => $('#helpSheet').hidden = true;
  $('#helpSheet').onclick = e => { if (e.target.id === 'helpSheet') $('#helpSheet').hidden = true; };
  $('#langBtn').onclick = () => { lang = lang === 'ja' ? 'en' : 'ja'; save(); texts(); update(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); $('#helpSheet').hidden = true; $('#pickToast').hidden = true; } });

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
