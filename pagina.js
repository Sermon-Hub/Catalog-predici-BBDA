// Pagina publică a predicilor. Doar citire: catalog.json + sumar/<id>.json (publicare.py). Fără chei, fără /api.
'use strict';
const $ = id => document.getElementById(id);
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const DAYS = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
const NEW_TESTAMENT = 'Matei';
const SITE_TITLE = document.title;
const PAGE_SIZE = 50;
const FILTERS = ['predicator', 'tema', 'an', 'tip'];
const TYPES = {predici: 'Predici', studii: 'Studii biblice'};
const ICONS = '<svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg><svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM13 5h3v14h-3z"/></svg>';

const icon = (cls, paths) => { const s = el('span', 'ico ' + cls); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>'; return s; };
const SCREEN = '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path class="solid" d="M10 8.8v6.4l5.4-3.2z"/>';
const BOOK = '<path d="M12 6.5C10 5 7 4.5 3.5 4.7v13.6c3.5-.2 6.5.3 8.5 1.8 2-1.5 5-2 8.5-1.8V4.7C17 4.5 14 5 12 6.5zM12 6.5v13.6"/>';
const DOWN = '<path d="m6 9.5 6 6 6-6"/>';

let rows = [], bookOrder = [], byId = new Map();
let filter = {q: '', carte: '', predicator: '', tema: '', an: '', tip: ''};
let shown = PAGE_SIZE;
let listScroll = 0;
const outlines = new Map(), texts = new Map();
let reading = 'sumar';                     // ce se vede în pagina predicii: 'sumar' sau 'text'
let scene = null;                          // pagina predicii deschise: {r, chosen: 'imagine' | 'sunet', chapters}

// --- utilitare ---------------------------------------------------------------------------------
const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const capital = s => s.charAt(0).toUpperCase() + s.slice(1);
function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children.filter(c => c !== null && c !== undefined));
  return e;
}
function button(cls, onClick, ...children) {
  const b = el('button', cls, ...children);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
function clock(value) {
  const n = Math.max(0, Math.floor(value || 0)), two = x => String(x).padStart(2, '0');
  return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + two(Math.floor(n % 3600 / 60)) + ':' + two(n % 60);
}
function length(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '');
}
function recordings(n) {
  if (n === 1) return 'O înregistrare';
  return n + (n % 100 >= 1 && n % 100 <= 19 ? ' înregistrări' : ' de înregistrări');
}
function when(r) {
  const [y, m, d] = r.date.split('-').map(Number);
  const half = DAYS[new Date(y, m - 1, d).getDay()] + (r.period === 'PM' ? ' seara' : ' dimineața');
  return {day: d, half, month: MONTHS[m - 1] + ' ' + y, full: half + ', ' + d + ' ' + MONTHS[m - 1] + ' ' + y};
}
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* stocare indisponibilă */ } },
};
function youtubeLink(r) {
  const a = el('a', 'yt', icon('', SCREEN), 'Deschide pe YouTube');
  a.href = r.youtube;
  a.rel = 'noopener';
  return a;
}
function setHeading(h, text) { h.textContent = text; h.classList.toggle('long', text.length > 34); }

// --- adrese: ?predica=<id> sau filtrele ----------------------------------------------------------
const sermonUrl = (r, text = false) => './?predica=' + encodeURIComponent(r.id) + (text ? '&text=1' : '');
function listUrl() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v) p.set(k, v);
  const s = p.toString();
  return './' + (s ? '?' + s : '');
}
function sermonLink(cls, r, text) {
  const a = el('a', cls, text);
  a.href = sermonUrl(r);
  a.addEventListener('click', event => follow(event, a.href));
  return a;
}
function follow(event, url) {              // navigare în pagină, ca redarea să nu se oprească
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (!$('home').hidden) listScroll = scrollY;
  history.pushState(null, '', url);
  route(false);
}
function route(restore) {
  const p = new URLSearchParams(location.search), id = p.get('predica');
  $('notice').hidden = true;
  $('top-nav').hidden = id === null;
  scene = null;
  reader.clear();
  if (id !== null) {
    $('home').hidden = true;
    $('detail').hidden = false;
    reading = p.has('text') ? 'text' : store.get('predici-citire', 'sumar');
    showDetail(byId.get(id));
    scrollTo(0, 0);
    return;
  }
  for (const k of Object.keys(filter)) filter[k] = p.get(k) || '';
  $('detail').hidden = true;
  $('detail').replaceChildren();
  $('home').hidden = false;
  document.title = SITE_TITLE;
  syncPlaying();
  syncControls();
  showList();
  scrollTo(0, restore ? listScroll : 0);
}

// --- filtrare ------------------------------------------------------------------------------------
// „Ioan 3” sau „1 Corinteni 13:4”: capitolul din pasaj, nu cuvinte răzlețe („Ioan 3” nu înseamnă 1 Ioan 3)
function passageTest(q) {
  const m = q.match(/^((?:[1-3]\s+)?[a-z]{3,}(?:\s+[a-z]+)*)\s+(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?$/);
  if (!m) return null;
  const start = new RegExp('(?<![0-9]\\s)(?<![a-z0-9])' + m[1].replace(/\s+/g, '\\s+') + '[a-z]*\\s+(.*)', 'g');
  return r => {
    for (const part of r.find.passage.split(';')) for (const hit of part.matchAll(start)) {
      const range = hit[1].match(/^(\d+)\s*[–-]\s*(\d+)(?![\d:])/);
      if (range && +range[1] <= +m[2] && +m[2] <= +range[2]) return true;
      const c = hit[1].match(/^(\d+)(?::(\d+)(?:\s*[–-]\s*(\d+)(?!\d*:))?)?/);
      if (c && c[1] === m[2] && (!m[3] || !c[2] || (+c[2] <= +m[3] && +m[3] <= +(c[3] || c[2])))) return true;
    }
    return false;
  };
}
function queryTest(text) {
  const q = plain(text).trim();
  if (!q) return () => true;
  const passage = passageTest(q);
  if (passage && rows.some(passage)) return passage;
  const words = q.split(/[^a-z0-9]+/).filter(Boolean);
  return r => words.every(w => /^\d+$/.test(w) ? r.find.words.has(w) : r.find.text.includes(' ' + w));
}
function matching(skip) {
  const test = queryTest(filter.q);
  return rows.filter(r => (skip === 'carte' || !filter.carte || r.books.includes(filter.carte)) &&
    (skip === 'predicator' || !filter.predicator || r.speaker === filter.predicator) &&
    (skip === 'tema' || !filter.tema || r.tags.includes(filter.tema)) &&
    (skip === 'an' || !filter.an || r.date.startsWith(filter.an)) &&
    (skip === 'tip' || !filter.tip || r.category === filter.tip) && test(r));
}
function tally(list, values) {
  const n = new Map();
  for (const r of list) for (const v of values(r)) n.set(v, (n.get(v) || 0) + 1);
  return n;
}
function changeFilter(key, value) {
  filter[key] = value;
  shown = PAGE_SIZE;
  history.replaceState(null, '', listUrl());
  syncControls();
  showList();
}
function openFiltered(key, value) {        // din pagina unei predici: lista cu un singur filtru
  history.pushState(null, '', './?' + new URLSearchParams({[key]: value}));
  shown = PAGE_SIZE;
  route(false);
  $('finder-title').scrollIntoView();
}

function syncControls() {
  if ($('q').value !== filter.q) $('q').value = filter.q;
  const collate = new Intl.Collator('ro').compare;
  const options = {
    predicator: [r => [r.speaker], (a, b) => collate(a, b), 'Toți'],
    tema: [r => r.tags, (a, b) => collate(a, b), 'Toate'],
    an: [r => [r.date.slice(0, 4)], (a, b) => b - a, 'Toți'],
    tip: [r => [r.category], (a, b) => collate(a, b), 'Toate'],
  };
  for (const [key, [values, order, all]] of Object.entries(options)) {
    const counts = tally(matching(key), values);
    if (filter[key] && !counts.has(filter[key])) counts.set(filter[key], 0);
    const select = $(key);
    select.replaceChildren(new Option(all, ''), ...[...counts.keys()].sort(order).map(v => new Option((TYPES[v] || v) + ' (' + counts.get(v) + ')', v)));
    select.value = filter[key];
    select.classList.toggle('on', !!filter[key]);
  }
  const counts = tally(matching('carte'), r => r.books);
  const top = Math.max(1, ...counts.values());
  for (const b of $('shelf').querySelectorAll('.book')) {
    const n = counts.get(b.value) || 0, picked = filter.carte === b.value;
    b.querySelector('i').style.height = n ? Math.round(16 + 78 * Math.sqrt(n / top)) + 'px' : '0';
    b.disabled = !n && !picked;
    b.setAttribute('aria-pressed', picked);
    b.title = b.value + ': ' + recordings(n).toLowerCase();
    b.setAttribute('aria-label', b.title);
  }
}
function buildShelf() {
  const used = new Set(rows.flatMap(r => r.books));
  const shelf = $('shelf');
  for (const name of bookOrder) {
    if (name === NEW_TESTAMENT) shelf.append(el('span', 'gap nt'));
    if (!used.has(name)) { shelf.append(el('span', 'gap')); continue; }     // carte din care nu s-a predicat încă
    const b = button('book', () => changeFilter('carte', filter.carte === name ? '' : name),
      el('span', 'bar', el('i')), el('span', 'name', name));
    b.value = name;
    shelf.append(b);
  }
}

// --- lista ---------------------------------------------------------------------------------------
function buildRow(r) {
  const w = when(r);
  const meta = el('p', 'meta', el('b', '', r.speaker));
  if (r.passage) meta.append(el('span', '', r.passage));
  if (r.category === 'studii') meta.append(el('span', '', 'studiu biblic'));
  const row = el('div', 'row', el('p', 'day', el('b', '', String(w.day)), w.half), el('div', 'what', sermonLink('t', r, r.title), meta),
    el('span', 'len', length(r.duration)), playButton('go', r));
  row.dataset.id = r.id;
  return row;
}
function showList() {
  const found = matching();
  const active = Object.values(filter).some(Boolean);
  $('count').textContent = found.length ? recordings(found.length) + (filter.carte ? ' din ' + filter.carte : '') + '.'
    : 'Nicio înregistrare nu se potrivește. Încearcă alt cuvânt sau renunță la un filtru.';
  $('reset').hidden = !active;
  const out = [];
  let month = '', group = null;
  for (const r of found.slice(0, shown)) {
    const w = when(r);
    if (w.month !== month) { month = w.month; group = el('section', 'month', el('h3', '', capital(month))); out.push(group); }
    group.append(buildRow(r));
  }
  $('list').replaceChildren(...out);
  const rest = found.length - shown;
  $('more').hidden = rest <= 0;
  $('more').textContent = 'Arată încă ' + Math.min(rest, PAGE_SIZE);
  syncPlaying();
}

// --- cea mai recentă predică -----------------------------------------------------------------------
async function showLatest() {
  const r = rows.find(x => x.category === 'predici') || rows[0];
  if (!r) return;
  const h = el('h1');
  setHeading(h, r.title);
  h.id = 'latest-title';
  h.replaceChildren(sermonLink('', r, r.title));
  const inside = el('div', 'inside');
  $('latest').replaceChildren(el('div', 'wrap latest-inner',
    el('div', '', el('p', 'when', 'Cea mai recentă predică, ' + when(r).full), h, el('p', 'who', r.speaker + (r.passage ? ', ' + r.passage : '')),
      el('p', 'about', r.description), actions(r)), inside));
  const o = await outline(r).catch(() => null);
  const points = o ? o.points.filter(p => p.time !== null) : [];
  if (!points.length) return;
  const list = el('ol', 'moments');
  for (const p of points.slice(0, 5)) list.append(el('li', '', button('moment', () => play(r, p.time), el('time', '', clock(p.time)), el('span', '', p.title))));
  inside.append(el('h2', '', 'Ascultă de la'), list);
}
function actions(r) {
  return el('div', 'acts', playButton('listen', r), r.video ? playButton('watch', r, 'imagine') : null, youtubeLink(r));
}

// --- pagina unei predici -----------------------------------------------------------------------------
async function part(cache, folder, r) {
  if (!cache.has(r.id)) {
    const response = await fetch(folder + '/' + encodeURIComponent(r.id) + '.json');
    if (!response.ok && response.status !== 404) throw new Error('HTTP ' + response.status);
    cache.set(r.id, response.ok ? await response.json() : null);
  }
  return cache.get(r.id);
}
const outline = r => part(outlines, 'sumar', r);
async function showDetail(r) {
  const box = $('detail');
  $('to-list').href = listUrl();
  if (!r) {
    document.title = SITE_TITLE;
    box.replaceChildren(el('div', 'wrap missing', el('h1', '', 'Predica nu mai este aici'), el('p', '', 'Linkul e greșit sau predica a fost retrasă. O poți căuta în lista completă.')));
    syncPlaying();
    return;
  }
  document.title = r.title + ' · ' + r.speaker;
  scene = {r, chosen: !r.video ? 'sunet' : current === r ? mode : store.get('predici-mod', 'imagine'), chapters: []};
  const h = el('h1');
  setHeading(h, r.title);
  h.tabIndex = -1;
  const facts = buildFacts(r);
  const similar = el('section', 'related'), strip = el('div', 'chapters-scroll'), body = el('div', 'reading'), day = when(r);
  box.replaceChildren(buildScene(r, strip),
    el('header', 'head', el('p', '', capital(day.half) + ', ' + day.day + ' ' + day.month + (r.category === 'studii' ? ', studiu biblic' : '')), h, el('p', 'about', r.description), facts),
    body, similar);
  fillRelated(similar, r);
  h.focus({preventScroll: true});
  syncPlaying();
  let o = null, lost = false;
  try { o = await outline(r); } catch { lost = true; }
  if (!body.isConnected) return;           // între timp s-a deschis altă predică
  buildChapters(strip, r, o);
  buildReading(body, r, lost ? [el('p', '', 'Sumarul nu s-a încărcat. Verifică legătura la internet și reîncarcă pagina.')] : buildSummary(r, o));
}
// Predicatorul, textul biblic și temele: fiecare duce la lista filtrată după el
function buildFacts(r) {
  const words = r.speaker.split(/\s+/).filter(w => /^\p{L}/u.test(w));
  const initials = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] || '?')[0];
  const cell = (mark, label, value, go) => {
    const inside = [mark, el('span', 'sr', label + ': '), el('b', '', value)];
    if (!go) return el('div', 'fact', ...inside);
    const b = button('fact', go, ...inside);
    b.title = 'Vezi toate predicile';
    return b;
  };
  const facts = el('div', 'facts', cell(el('span', 'ico who', initials.toUpperCase()), 'Predicator', r.speaker, () => openFiltered('predicator', r.speaker)));
  if (r.passage) facts.append(cell(icon('', BOOK), 'Text biblic', r.passage, r.books.length ? () => openFiltered('carte', r.books[0]) : null));
  if (r.tags.length) facts.append(el('div', 'fact themes', el('span', 'sr', 'Teme: '),
    el('span', 'chips', ...r.tags.map(t => button('chip', () => openFiltered('tema', t), t)))));
  return facts;
}
const playHere = (r, t) => play(r, t, scene && scene.r === r ? scene.chosen : mode);
// scena: imaginea sau, până pornește, turnurile din siglă și butonul de redare
function buildScene(r, strip) {
  const image = r.poster ? el('img', 'poster') : null;        // un cadru din predică; fără el, turnurile din siglă
  if (image) { image.src = r.poster; image.alt = ''; image.addEventListener('error', () => image.replaceWith(el('span', 'towers'))); }
  const slot = el('div', 'slot', image || el('span', 'towers'), playButton('start', r), el('p', 'start-note'));
  slot.dataset.id = r.id;
  // la Audio, fereastra video e strânsă; butonul mic de aici îi ține locul
  const row = el('div', 'scene-row', el('span', 'scene-left', playButton('start mini', r), el('span', 'scene-time')), el('span', 'links', youtubeLink(r)));
  if (r.video) {
    const pick = el('div', 'pick');
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', 'Mod de redare');
    for (const [key, label] of [['imagine', 'Video'], ['sunet', 'Audio']]) {
      const b = button('', () => {
        scene.chosen = key;
        store.set('predici-mod', key);
        if (current === r && mode !== key) play(r, undefined, key); else syncPlaying();
      }, label);
      b.dataset.source = key;
      pick.append(b);
    }
    row.firstChild.after(pick);
  }
  const canvas = el('canvas', 'glow');
  canvas.width = canvas.height = 16;
  canvas.setAttribute('aria-hidden', 'true');
  ambient.attach(r, canvas, image);
  return el('section', 'scene', el('div', 'scene-in', el('div', 'screen', canvas, el('div', 'fold', slot)), strip, row));
}
// Lumina din jurul playerului, cât rulează video: culorile imaginii, întinse și estompate. Iframe-ul YouTube nu poate fi citit,
// deci culorile vin dintr-o planșă făcută din aceeași transmisiune (r.glow: un petic de 16×16 la fiecare `step` secunde).
// Fără planșă: culorile imaginii predicii.
const ambient = {
  r: null, canvas: null, sheet: null, ready: false,
  attach(r, canvas, image) {
    Object.assign(ambient, {r, canvas, sheet: null, ready: false});
    const sheet = r.glow ? new Image() : image;
    if (!sheet) return;
    const done = () => { if (ambient.canvas === canvas) { ambient.sheet = sheet; ambient.ready = true; } };
    if (sheet.complete && sheet.naturalWidth) done(); else sheet.addEventListener('load', done);
    if (r.glow) sheet.src = r.glow.file;
  },
  draw() {
    const {r, canvas, sheet} = ambient;
    if (!canvas || !canvas.isConnected) return;
    const on = ambient.ready && current === r && mode === 'imagine' && $('stage').classList.contains('inline') && (film.on || canvas.classList.contains('on'));
    canvas.classList.toggle('on', on);
    if (!on || document.hidden) return;
    const c = canvas.getContext('2d');
    c.globalAlpha = 1;
    if (!r.glow) { c.drawImage(sheet, 0, 0, 16, 16); return; }
    const at = Math.min(r.glow.count - 1, Math.max(0, (film.live() - r.glow.start) / r.glow.step)), n = Math.floor(at);
    const tile = i => c.drawImage(sheet, i % 16 * 16, Math.floor(i / 16) * 16, 16, 16, 0, 0, 16, 16);
    tile(n);
    if (n + 1 < r.glow.count) { c.globalAlpha = at - n; tile(n + 1); }
  },
};
setInterval(() => ambient.draw(), 200);
// Punctele predicii pe linia de timp, cu lățimea proporțională cu durata lor. Pe bară se alege orice moment (clic sau tragere);
// titlul pornește secțiunea de la început.
function buildChapters(strip, r, o) {
  const points = o ? o.points.filter(p => p.time !== null && p.time < r.duration).sort((x, y) => x.time - y.time) : [];
  if (points.length < 2) return;
  if (points[0].time > 20) points.unshift({time: 0, title: 'Introducere'});
  const list = el('div', 'chapters');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Punctele predicii');
  scene.chapters = points.map((p, i) => {
    const end = i + 1 < points.length ? points[i + 1].time : r.duration, fill = el('i');
    const b = button('', () => playHere(r, p.time), el('time', '', clock(p.time)), el('span', '', p.title.replace(/^\d{1,2}[.)]\s+/, '')));
    const line = el('span', 'line', el('span', '', fill)), box = el('div', 'chapter', line, b);
    box.style.flexGrow = Math.max(1, end - p.time);
    list.append(box);
    return {b, fill, line, start: p.time, end};
  });
  const tip = el('span', 'tip');
  tip.hidden = true;
  list.append(tip);
  scrubLine(list, tip, r);
  strip.append(list);
  if (current === r) progress();
}
// Mausul pe bară arată ora; apăsat și tras, mută și umplerea. Redarea pornește de acolo la ridicare.
function scrubLine(list, tip, r) {
  const chapters = scene.chapters;
  let held = null;                          // pointerul apăsat
  const place = e => {
    let c = chapters[0];
    for (const x of chapters) if (e.clientX >= x.line.getBoundingClientRect().left) c = x;
    const q = c.line.getBoundingClientRect(), k = Math.min(1, Math.max(0, (e.clientX - q.left) / q.width));
    const at = Math.min(c.end - 1, c.start + k * (c.end - c.start)), home = list.getBoundingClientRect();
    tip.textContent = clock(at);
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(home.width - half, Math.max(half, q.left - home.left + k * q.width)) + 'px';
    return at;
  };
  const drop = () => { held = null; tip.hidden = true; list.classList.remove('held'); if (scene) scene.scrub = false; };
  list.addEventListener('pointerdown', e => {
    if (e.button || !e.target.closest('.line')) return;
    e.preventDefault();
    held = e.pointerId;
    list.setPointerCapture(held);
    list.classList.add('held');
    scene.scrub = true;
    paintChapters(chapters, place(e));
  });
  list.addEventListener('pointermove', e => {
    if (held === e.pointerId) paintChapters(chapters, place(e));
    else if (held === null && e.target.closest('.line')) place(e);
    else if (held === null) tip.hidden = true;
  });
  list.addEventListener('pointerup', e => { if (held !== e.pointerId) return; const at = place(e); drop(); playHere(r, at); });
  list.addEventListener('pointercancel', () => { drop(); paintChapters(chapters, current === r ? engine().time() : 0); });
  list.addEventListener('pointerleave', () => { if (held === null) tip.hidden = true; });
}
function syncChapters(at) {
  if (!scene || scene.r !== current || scene.scrub) return;
  paintChapters(scene.chapters, at);
}
function paintChapters(chapters, at) {
  for (const c of chapters) {
    c.fill.style.transform = 'scaleX(' + Math.min(1, Math.max(0, (at - c.start) / (c.end - c.start))) + ')';
    if (at >= c.start && at < c.end) c.b.setAttribute('aria-current', 'true'); else c.b.removeAttribute('aria-current');
  }
}
// Asemănarea se calculează pe tot catalogul (asemanare.py). Predicile nepublicate aici se deschid pe YouTube, la începutul lor.
async function fillRelated(section, r) {
  let found = [];
  try {
    const response = await fetch('inrudite/' + encodeURIComponent(r.id) + '.json');
    if (response.ok) found = (await response.json()).rows;
  } catch { /* fără sugestii */ }
  if (!found.length || !section.isConnected) return;
  const card = (x, big) => {
    const own = x.id && rows.find(y => y.id === x.id);
    let link;
    if (own) link = sermonLink('t', own, x.title);
    else { link = el('a', 't', x.title); link.href = x.youtube; link.rel = 'noopener'; link.target = '_blank'; }
    const facts = [el('p', '', x.speaker + (x.passage ? ', ' + x.passage : '')), el('p', '', capital(when(x).full) + ', ' + length(x.duration) + (own ? '' : ', pe YouTube'))];
    if (!big) return el('li', '', link, ...facts);
    const thumb = el('span', 'thumb');
    if (x.image) {
      const image = el('img');
      image.src = x.image; image.alt = ''; image.loading = 'lazy';
      image.addEventListener('error', () => image.replaceWith(el('span', 'towers')));
      thumb.append(image);
    } else thumb.append(el('span', 'towers'));
    link.prepend(thumb);
    return el('li', '', link, ...facts);
  };
  const box = el('div', 'related-in', el('h2', '', 'Predici pe teme similare'), el('ul', 'related-top', ...found.slice(0, 4).map(x => card(x, true))));
  if (found.length > 4) {
    const rest = el('ul', 'related-rest', ...found.slice(4).map(x => card(x, false)));
    rest.hidden = true;
    const more = button('more', () => { rest.hidden = false; more.remove(); rest.querySelector('a').focus({preventScroll: true}); }, 'Mai multe predici');
    box.append(more, rest);
  }
  section.append(box);
}
// „Sumar” sau „Textul predicii”: apare doar la predicile cu text aprobat. Alegerea rămâne și pentru predicile următoare.
function buildReading(main, r, summary) {
  const panel = el('div', 'panel');
  if (!r.text) { panel.append(...summary); main.append(panel); return; }
  const buttons = {};
  const track = button('follow', () => { reader.enable(!reader.on); track.setAttribute('aria-pressed', String(reader.on)); }, el('i'), 'Urmărește textul');
  track.setAttribute('aria-pressed', String(reader.on));
  track.title = 'Luminează cuvintele pe măsură ce sunt rostite și derulează textul odată cu predica';
  track.hidden = true;
  async function choose(view, remember) {
    reading = view;
    for (const [key, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(key === view));
    if (remember) {
      store.set('predici-citire', view);
      history.replaceState(null, '', sermonUrl(r, view === 'text'));
    }
    reader.clear();
    track.hidden = true;
    if (view === 'sumar') { panel.replaceChildren(...summary); return; }
    let value = null;
    try { value = await part(texts, 'text', r); } catch { /* mesajul de mai jos */ }
    if (reading !== 'text' || !panel.isConnected) return;        // între timp s-a revenit la sumar sau s-a deschis altă predică
    const box = value ? buildText(r, value) : el('p', '', 'Textul nu s-a încărcat. Verifică legătura la internet și încearcă din nou.');
    panel.replaceChildren(box);
    track.hidden = !value || !reader.attach(r, box);
  }
  const pick = el('div', 'tabs');
  pick.setAttribute('role', 'group');
  pick.setAttribute('aria-label', 'Ce vrei să citești');
  for (const [key, label] of [['sumar', 'Sumar'], ['text', 'Textul predicii']]) pick.append(buttons[key] = button('', () => choose(key, true), label));
  main.append(el('div', 'reading-bar', pick, track), panel);
  choose(reading === 'text' ? 'text' : 'sumar', false);
}
// referințele biblice din frază, discrete: „text” (Ioan 3:16)
function withRefs(p, text) {
  let last = 0;
  for (const m of text.matchAll(/\((?:cf\. )?(?:[1-3] )?[A-ZȘȚÎ][^()\d]{2,30} \d+(?::[\d–, -]+)?\)/g)) {
    p.append(text.slice(last, m.index), el('span', 'ref', m[0]));
    last = m.index + m[0].length;
  }
  p.append(text.slice(last));
  return p;
}
// Pasajul biblic în chenar, cu referința așezată pe linia lui de sus. VDCC, apoi textele numite de predicator (NTR, greaca).
function buildVerses({ref, ver, verses = [], text = '', also = [], read = ''}) {
  const passage = found => {
    const p = el('p');
    let chapter = null;
    for (const [c, v, words] of found) {
      p.append(el('sup', '', (chapter !== null && c !== chapter ? c + ':' : '') + v), '\u00a0', el('span', 'v', words), ' ');
      chapter = c;
    }
    return p;
  };
  const main = verses.length ? passage(verses) : el('p', '', el('span', 'v', text));
  const quote = el('blockquote', '', el('cite', '', el('b', '', ref), ver ? ', ' + ver : ''), main);
  let spoken = main;
  for (const other of also) {
    const p = passage(other.verses);
    if (other.ver.startsWith('greac')) p.lang = 'grc';
    p.className = 'also';
    p.prepend(el('span', 'ver', other.ver));
    if (other.ver === read) spoken = p;
    quote.append(p);
  }
  quote.spokenParts = [...spoken.querySelectorAll('.v')];        // versiunea citită, pentru „Urmărește textul”
  return quote;
}
function buildText(r, value) {
  const box = el('div', 'sermon');
  if (value.sections.some(s => s.blocks.some(b => b.notes))) box.append(el('h2', 'notes-title', 'Referințe biblice'));      // capul coloanei din dreapta
  // inițiala mare: primul paragraf care începe cu o literă
  const opening = value.sections.flatMap(s => s.blocks).find(b => b.type === 'paragraph' && /^\p{L}/u.test(b.text) && b.text.length > 160);
  for (const s of value.sections) {
    if (s.heading) {
      const m = /^(\d{1,2}[.)])\s+(?=\S)/.exec(s.heading);
      const h = m ? el('h2', '', el('span', 'no', m[1]), ' ' + s.heading.slice(m[0].length)) : el('h2', '', s.heading);
      const first = s.blocks.flatMap(b => b.t || []).find(t => t !== null);
      if (first !== undefined) {
        const at = button('at', () => playHere(r, first), clock(first));
        at.setAttribute('aria-label', 'Ascultă de la ' + clock(first));
        h.prepend(at);
      }
      box.append(h);
    }
    for (const b of s.blocks) {
      for (const n of b.notes || []) box.append(el('aside', 'note', n.ref));       // pe margine, în dreptul blocului
      if (b.type === 'scripture') {
        const quote = buildVerses(b);
        reader.time(quote, b.t, quote.spokenParts);
        box.append(quote);
      } else if (b.type === 'list') {
        const list = el('ol', '', ...b.items.map(t => el('li', '', t)));
        reader.time(list, b.t, [...list.children]);
        box.append(list);
      }
      else if (b.type === 'insert') box.append(el('p', 'key', ...('„' + b.text.replace(/^[„"]|[”"]$/g, '') + '”').split(/(\S*\p{L}-\p{L}\S*)/u).map((t, i) => i % 2 ? el('span', '', t) : t)));      // „ne-a” nu se rupe la capăt de rând
      else {
        const p = withRefs(el('p', b === opening ? 'lead' : ''), b.text);
        reader.time(p, b.t, [p]);
        box.append(p);
      }
      const whole = (b.notes || []).filter(n => n.verses);       // citate pe scurt în paragraf: versetul întreg, în chenar
      if (whole.length) box.append(el('div', 'whole', ...whole.map(buildVerses)));
    }
  }
  return box;
}
// o secțiune strânsă, care se deschide la apăsarea titlului ei
function disclosure(title, count, content) {
  const drop = el('div', 'drop', el('div', '', content));
  drop.inert = true;
  const b = button('disclose', () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    drop.inert = !open;
  }, icon('', BOOK), el('span', '', title), el('span', 'tally', String(count)), icon('down', DOWN));
  b.setAttribute('aria-expanded', 'false');
  return el('section', 'cited', el('h2', '', b), drop);
}
function buildSummary(r, o) {
  if (!o) return [el('p', '', 'Predica nu are încă un sumar.')];
  const at = t => { const b = button('at', () => playHere(r, t), clock(t)); b.setAttribute('aria-label', 'Ascultă de la ' + clock(t)); return b; };
  const refs = list => list.length ? el('span', 'refs', ' (' + list.join('; ') + ')') : null;
  const text = (title, items) => items.length ? el('section', 'text', el('h2', '', title), ...items.map(t => el('p', '', t))) : null;
  const points = el('ol', 'points');
  for (const p of o.points) {
    const ul = el('ul', '', ...p.subpoints.map(s => el('li', '', s.text, refs(s.references))));
    points.append(el('li', '', p.time === null ? el('span') : at(p.time), el('div', '', el('h3', '', p.title), p.subpoints.length ? ul : null)));
  }
  const quoted = el('ul', 'refs-list');
  for (const x of o.references) quoted.append(el('li', '', el('span', '', x.label), x.time === null ? el('span') : at(x.time), x.context ? el('small', '', x.context) : null));
  return [text('Introducere', o.intro), o.points.length ? el('section', '', el('h2', '', 'Ideile predicii'), points) : null,
    text('Încheiere', o.conclusion), o.references.length ? disclosure('Referințe biblice', o.references.length, quoted) : null].filter(Boolean);
}

// --- urmărirea textului ----------------------------------------------------------------------------------
// O lumină caldă alunecă în spatele cuvintelor rostite: poziția ei e o distanță de-a lungul rândurilor blocului, deci la
// capăt de rând iese printr-o margine și intră prin cealaltă. Între două cuvinte cu pauză lungă (sau unde predicatorul
// spune ceva ce nu e în textul redactat) așteaptă pe ultimul cuvânt până când textul continuă. Orele vin din text/<id>.json: `t`, câte una pe cuvânt.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const TAIL = 200, HEAD = 60, HOLD = 1.6;       // px în urma și în fața cuvântului; secunde: la o pauză mai lungă, așteaptă la capătul cuvântului
const reader = {
  on: store.get('predici-urmarire', true), r: null, box: null, blocks: [], words: [], lights: [], lit: null, at: -1, frame: 0, last: 0,
  seen: false, userAt: -1e9,
  time(node, t, parts) { if (t && t.some(x => x !== null)) node.spoken = {t, parts}; },
  clear() {
    cancelAnimationFrame(reader.frame);
    Object.assign(reader, {r: null, box: null, blocks: [], words: [], lights: [], lit: null, at: -1, frame: 0, seen: false});
    $('to-line').hidden = true;
  },
  // false = textul nu are ore (transcrierea lipsește)
  attach(r, box) {
    const blocks = [...box.children].filter(node => node.spoken);
    if (!blocks.length) return false;
    reader.r = r; reader.box = box;
    reader.blocks = blocks.map(node => ({node, ...node.spoken, lines: null}));
    reader.words = reader.blocks.flatMap((block, b) => block.t.map((t, i) => ({t, b, i})).filter(w => w.t !== null)).sort((x, y) => x.t - y.t);
    reader.lights = [0, 1].map(() => {
      const light = el('div', 'light', ...[0, 1, 2].map(() => el('div', 'beam', el('i'))));
      light.setAttribute('aria-hidden', 'true');
      box.append(light);
      return light;
    });
    reader.run();
    return true;
  },
  enable(on) {
    reader.on = on;
    store.set('predici-urmarire', on);
    reader.seen = false;
    if (on) reader.run(); else { reader.off(); $('to-line').hidden = true; }
  },
  measure() { for (const block of reader.blocks) block.lines = null; },
  // rândurile unui bloc și locul fiecărui cuvânt pe ele
  lay(block) {
    const base = reader.box.getBoundingClientRect(), lines = [], places = [];
    let n = 0;
    for (const part of block.parts) {
      const nodes = [], walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
      let text = '';
      while (walk.nextNode()) { nodes.push([text.length, walk.currentNode]); text += walk.currentNode.data; }
      const point = (at, end) => { const k = nodes.findLastIndex(x => end ? x[0] < at : x[0] <= at); return [nodes[k][1], at - nodes[k][0]]; };
      for (const m of text.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(...point(m.index));
        range.setEnd(...point(m.index + m[0].length, true));
        const pieces = [];
        for (const q of range.getClientRects()) {
          if (q.width < 1) continue;
          let line = lines[lines.length - 1];
          const mid = (q.top + q.bottom) / 2 - base.top, left = q.left - base.left, right = q.right - base.left;
          // inițiala mare e mai înaltă decât rândul: nu deschide un rând nou
          if (!line || (mid > line.mid + line.height * .6 && left < line.right)) {
            line = {mid, height: Math.min(q.height, 40), left, right, from: line ? line.from + line.right - line.left : 0};
            lines.push(line);
          }
          if (q.height < 45) { line.mid = mid; line.height = q.height; }
          line.right = Math.max(line.right, right);
          pieces.push([line, left, right]);
        }
        places[n++] = pieces;
      }
    }
    block.lines = lines;
    block.places = places.map(p => p.length ? [p[0][0].from + p[0][1] - p[0][0].left, p[p.length - 1][0].from + p[p.length - 1][2] - p[p.length - 1][0].left] : null);
  },
  run() {
    if (reader.frame || !reader.on || !reader.box || !current || current !== reader.r || !engine().playing()) return;
    reader.last = performance.now();
    reader.frame = requestAnimationFrame(reader.step);
  },
  off() { for (const light of reader.lights) light.classList.remove('on'); reader.lit = null; },
  find(t) {
    let lo = 0, hi = reader.words.length - 1, found = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (reader.words[mid].t <= t) { found = mid; lo = mid + 1; } else hi = mid - 1; }
    return found;
  },
  step(now) {
    reader.frame = 0;
    if (!reader.box || !reader.on || current !== reader.r) return;
    if (!engine().playing()) return;       // la pauză lumina rămâne pe ultimul cuvânt
    reader.show(engine().time(), Math.min(.1, (now - reader.last) / 1000));
    reader.last = now;
    reader.frame = requestAnimationFrame(reader.step);
  },
  show(t, dt) {
    const k = reader.find(t + .05), word = reader.words[k], next = reader.words[k + 1];
    if (!word) { reader.off(); return; }
    const block = reader.blocks[word.b];
    if (!block.lines) reader.lay(block);
    const place = block.places[word.i];
    if (!place) return;
    const until = next ? next.t : word.t + 1, spoken = Math.min(until - word.t, .25 + (place[1] - place[0]) / 160);
    let to = place[1];
    if (next && next.b === word.b && block.places[next.i] && until - word.t < HOLD) to = Math.max(to, block.places[next.i][0]);
    const goal = place[0] + (to - place[0]) * Math.min(1, Math.max(0, (t - word.t) / Math.max(.05, spoken)));
    let lit = reader.lit;
    // alt bloc sau un salt: lumina veche se stinge pe loc, cealaltă se aprinde unde s-a ajuns
    if (!lit || lit.block !== block || Math.abs(goal - lit.x) > 1200) {
      if (lit) lit.light.classList.remove('on');
      lit = reader.lit = {block, light: reader.lights[lit && lit.light === reader.lights[0] ? 1 : 0], x: goal};
    }
    lit.x += (goal - lit.x) * (1 - Math.exp(-dt / .16));
    lit.light.classList.add('on');
    reader.paint(lit);
    if (reader.at !== k) { reader.at = k; reader.keep(block, goal); }
  },
  paint({block, light, x}) {
    const from = x - TAIL, to = x + HEAD, lines = block.lines;
    const now = Math.max(0, lines.findLastIndex(l => l.from <= x));
    const near = calm.matches ? [lines[now]] : lines.filter(l => l.from < to && l.from + l.right - l.left > from).slice(-3);
    [...light.children].forEach((beam, i) => {
      const line = near[i];
      beam.hidden = !line;
      if (!line) return;
      const height = line.height * 1.2;
      beam.style.transform = 'translate(' + (line.left - 14) + 'px,' + (line.mid - height / 2) + 'px)';
      beam.style.width = line.right - line.left + 28 + 'px';
      beam.style.height = height + 'px';
      beam.firstChild.style.transform = calm.matches ? 'none' : 'translateX(' + (from - line.from + 14) + 'px)';
    });
  },
  // rândul rostit rămâne în zona de citit; dacă cititorul a plecat în altă parte, nu e tras înapoi, ci primește un buton
  where(block, x) {
    const line = block.lines[Math.max(0, block.lines.findLastIndex(l => l.from <= x))];
    return reader.box.getBoundingClientRect().top + line.mid;
  },
  keep(block, x) {
    const y = reader.where(block, x), floor = innerHeight - $('player').offsetHeight, busy = performance.now() - reader.userAt < 6000;
    const visible = y > 20 && y < floor - 20;
    if (visible) reader.seen = true;
    else if (busy) reader.seen = false;
    // pe ecrane înguste butonul ar acoperi comenzile scenei
    $('to-line').hidden = visible || reader.seen || (!wide.matches && document.querySelector('.scene').getBoundingClientRect().bottom > innerHeight / 3);
    if (reader.seen && !busy && (y < 60 || y > floor * .66)) reader.go(y);
  },
  go(y) { scrollBy({top: y - innerHeight * .34, behavior: calm.matches ? 'auto' : 'smooth'}); },
  back() {                                 // „Mergi la textul rostit”
    const word = reader.words[Math.max(0, reader.find(engine().time()))], block = reader.blocks[word.b];
    if (!block.lines) reader.lay(block);
    reader.userAt = -1e9;
    reader.seen = true;
    $('to-line').hidden = true;
    reader.go(reader.where(block, (block.places[word.i] || [0])[0]));
  },
};
for (const name of ['wheel', 'touchmove']) addEventListener(name, () => { reader.userAt = performance.now(); }, {passive: true});
addEventListener('keydown', event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) reader.userAt = performance.now(); });
addEventListener('pointerdown', event => { if (event.clientX >= document.documentElement.clientWidth) reader.userAt = performance.now(); });      // bara de derulare
$('to-line').addEventListener('click', () => reader.back());
new ResizeObserver(() => reader.measure()).observe($('detail'));
document.fonts.addEventListener('loadingdone', () => reader.measure());

// --- player ------------------------------------------------------------------------------------------
// Două surse, o singură linie de timp (cea a MP3-ului publicat): MP3-ul („sunet”) sau YouTube („imagine”).
// r.video.parts = [[t în MP3, t în transmisiune, durata]…]; între părți e ce s-a tăiat în Editare, deci se sare.
const audio = new Audio();
audio.preload = 'metadata';
let current = null, mode = 'sunet', seeking = false, lastSave = 0, pendingSeek = null, failed = '';
const positions = store.get('predici-pozitii', {});
let speed = store.get('predici-viteza', 1);

const sound = {
  open(r, at) { pendingSeek = at || null; audio.src = r.audio; },
  close() { audio.pause(); audio.removeAttribute('src'); audio.load(); },
  play() { audio.play().catch(error => { if (error.name === 'NotAllowedError') syncPlaying(); }); },
  pause() { audio.pause(); },
  playing: () => !audio.paused && !audio.ended && !audio.error,
  time: () => pendingSeek ?? audio.currentTime,
  seek(t) { if (audio.readyState) audio.currentTime = t; else pendingSeek = t; },
  rate() { audio.playbackRate = speed; },
};

let api = null;
function youtubeApi() {                    // se încarcă doar la prima alegere a imaginii
  return api ??= new Promise((ok, fail) => {
    window.onYouTubeIframeAPIReady = () => ok(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { api = null; s.remove(); fail(new Error('youtube')); };
    document.head.append(s);
  });
}
const film = {
  yt: null, ready: false, on: false, want: 0, wantAt: 0, seen: 0, seenAt: 0, turn: 0, timer: 0,
  parts: () => current.video.parts,
  toLive(t) {
    const parts = film.parts();
    const p = parts.find(x => t < x[0] + x[2]) || parts[parts.length - 1];
    return p[1] + Math.min(p[2], Math.max(0, t - p[0]));
  },
  toMp3(live) {
    let last = film.parts()[0][0];
    for (const [t, from, length] of film.parts()) {
      if (live < from) return last;
      last = t + Math.min(length, live - from);
    }
    return last;
  },
  // YouTube raportează poziția de câteva ori pe secundă; între rapoarte o prelungim cu ceasul
  live() {
    if (film.want) return film.want;
    const raw = film.ready ? film.yt.getCurrentTime() || 0 : 0, now = performance.now();
    if (raw !== film.seen) { film.seen = raw; film.seenAt = now; }
    return raw + (film.on ? Math.min(.6, (now - film.seenAt) / 1000 * speed) : 0);
  },
  jump(live) {
    film.want = live; film.wantAt = performance.now();
    if (film.ready) film.yt.seekTo(live, true);
  },
  async open(r, at) {
    const turn = ++film.turn;
    film.want = film.toLive(at || 0); film.wantAt = Infinity;
    $('stage').hidden = false;
    placeStage();
    try {
      const YT = await youtubeApi();
      if (turn !== film.turn) return;
      if (film.yt) { if (film.ready) film.load(); return; }      // încă se pregătește: onReady încarcă predica aleasă
      film.yt = new YT.Player($('screen'), {
        host: 'https://www.youtube-nocookie.com', videoId: r.video.id, width: '100%', height: '100%',
        playerVars: {controls: 0, disablekb: 1, fs: 0, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin},
        events: {
          onReady() { film.ready = true; if (current && mode === 'imagine') film.load(); },
          onStateChange(e) {
            film.on = e.data === 1;
            if (e.data === 1) { film.rate(); film.plain(); }
            if (e.data === 0) finished(); else syncPlaying();
          },
          onApiChange() { film.plain(); },               // modulul de subtitrare tocmai s-a încărcat
          onError() { fallback('YouTube nu permite redarea acestui video aici. Continui doar cu sunetul.'); },
        },
      });
    } catch { if (turn === film.turn) fallback('YouTube nu răspunde. Continui doar cu sunetul.'); }
  },
  load() { film.wantAt = performance.now(); film.yt.loadVideoById({videoId: current.video.id, startSeconds: film.want}); film.rate(); },
  // fără subtitrarea YouTube (apare după preferința vizitatorului). Rezistă la salturi, dar revine la fiecare video încărcat.
  // `unloadModule('captions')` nu ajunge: subtitrarea reapare după primul salt.
  plain() { try { film.yt.setOption('captions', 'track', {}); } catch { /* video fără subtitrare */ } },
  close() { film.turn++; film.on = false; if (film.ready) film.yt.stopVideo(); $('stage').hidden = true; },
  play() {
    if (!film.ready) return;
    const last = film.parts()[film.parts().length - 1];
    if (film.live() >= last[1] + last[2] - .1) film.jump(film.parts()[0][1]);      // după sfârșit: de la început
    film.yt.playVideo();
  },
  pause() { if (film.ready) film.yt.pauseVideo(); },
  playing: () => film.on,
  time: () => film.toMp3(film.live()),
  seek(t) { film.jump(film.toLive(t)); },
  rate() { if (film.ready) film.yt.setPlaybackRate(speed); },
  // la fiecare 40 ms: sare peste tăieturi și se oprește la sfârșitul predicii, nu al transmisiunii
  tick() {
    if (!current || mode !== 'imagine' || !film.ready) return;
    if (film.want) {
      const raw = film.yt.getCurrentTime() || 0;
      if ((raw > film.want - .15 && raw < film.want + 1.5) || performance.now() - film.wantAt > 4000) film.want = 0;
      else return;
    }
    const live = film.live(), parts = film.parts();
    if (film.on) {
      const i = parts.findIndex(([, from, length]) => live < from + length - .03);
      if (i < 0) { film.yt.pauseVideo(); finished(); return; }
      if (live < parts[i][1] - .25) film.jump(parts[i][1]);
    }
    progress();
  },
};
setInterval(film.tick, 40);
const engine = () => mode === 'imagine' ? film : sound;
function fallback(message) {
  const at = film.time();
  film.close();
  mode = 'sunet';
  sound.open(current, at);
  sound.play();
  $('now').textContent = message;            // doar o înștiințare: sunetul merge mai departe
  syncPlaying();
}

// Imaginea stă în scena predicii; când scena iese din ecran (pe ecrane late) sau pe altă pagină, într-un colț, deasupra
// playerului. Iframe-ul nu se mută în DOM: s-ar reîncărca.
const wide = matchMedia('(min-width:1440px)');
function placeStage() {
  const slot = document.querySelector('.slot'), stage = $('stage');
  const here = Boolean(!stage.hidden && slot && current && slot.dataset.id === current.id);
  const box = here ? slot.getBoundingClientRect() : null, seen = here ? slot.parentElement.getBoundingClientRect().height : 0;      // seen: cât s-a desfăcut fereastra
  const docked = here && wide.matches && box.bottom < 40;
  const inline = here && !docked;
  stage.classList.toggle('inline', inline);
  stage.classList.toggle('margin', docked);
  stage.style.top = inline ? box.top + scrollY + 'px' : '';
  stage.style.left = inline ? box.left + scrollX + 'px' : '';
  stage.style.width = inline ? box.width + 'px' : '';
  stage.style.clipPath = inline && seen < box.height - 1 ? 'inset(0 0 ' + (box.height - seen) + 'px round 6px)' : '';
}
new ResizeObserver(placeStage).observe(document.documentElement);
new ResizeObserver(placeStage).observe($('detail'));
addEventListener('scroll', () => { if (!$('stage').hidden) placeStage(); }, {passive: true});

function playButton(cls, r, wanted = 'sunet') {
  const b = button(cls, () => play(r, undefined, cls === 'go' ? mode : cls.startsWith('start') ? scene.chosen : wanted));      // din listă: rămâne sursa în uz
  b.innerHTML = ICONS;
  if (cls !== 'go' && !cls.startsWith('start')) b.append(el('span'));
  b.dataset.play = r.id;
  b.dataset.mode = wanted;
  return b;
}
function save(done) {
  if (!current) return;
  const t = engine().time();
  if (done || t < 10 || t > current.duration - 15) delete positions[current.id];
  else positions[current.id] = Math.floor(t);
  store.set('predici-pozitii', positions);
}
function say(text) { failed = text; $('now').textContent = text || current.title + ', ' + current.speaker; }
// from nedefinit = pauză / reia de unde a rămas; număr = de la acel moment. Schimbarea sursei păstrează momentul.
function play(r, from, wanted = mode) {
  if (wanted === 'imagine' && !r.video) wanted = 'sunet';
  const same = current === r && !failed;
  if (same && wanted === mode) {
    if (from !== undefined) engine().seek(from);
    else if (engine().playing()) { engine().pause(); return; }
    engine().play();
    syncPlaying();
    return;
  }
  const at = from ?? (current === r ? engine().time() : positions[r.id] ?? 0);
  if (current !== r) save();
  if (current && wanted !== mode) engine().close();
  current = r;
  mode = wanted;
  say('');
  $('now').href = sermonUrl(r);
  $('seek').max = r.duration;
  $('t-all').textContent = clock(r.duration);
  $('player').hidden = false;
  document.body.classList.add('has-player');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({title: r.title, artist: r.speaker, album: 'Biserica Creștină Baptistă Dragostea Arad'});
  engine().open(r, at);
  engine().play();
  progress(at);
  syncPlaying();
}
function skip(seconds) { if (current) engine().seek(Math.min(Math.max(0, engine().time() + seconds), current.duration)); }
function progress(at = engine().time()) {
  if (!seeking) { $('seek').value = at; $('t-now').textContent = clock(at); }
  syncChapters(at);
  if (Date.now() - lastSave > 5000 && engine().playing()) { lastSave = Date.now(); save(); }
}
function finished() { save(true); film.on = false; syncPlaying(); }
function syncPlaying() {
  const on = Boolean(current) && !failed && engine().playing();
  $('player').classList.toggle('playing', on);
  $('player').classList.toggle('failed', Boolean(failed));
  $('toggle').setAttribute('aria-label', on ? 'Pauză' : 'Redă');
  $('picture').hidden = !current || !current.video;
  $('picture').setAttribute('aria-pressed', String(mode === 'imagine'));
  $('picture').title = mode === 'imagine' ? 'Treci pe Audio' : 'Treci pe Video (YouTube)';
  syncScene(on);
  for (const b of document.querySelectorAll('[data-play]')) {
    const r = byId.get(b.dataset.play), here = current === r, mine = here && (b.dataset.mode === mode || b.classList.contains('go')), playing = mine && on;
    b.classList.toggle('playing', playing);
    if (b.classList.contains('watch')) { b.lastChild.textContent = playing ? 'Pauză' : 'Video'; continue; }
    if (b.classList.contains('start')) continue;
    const saved = here ? 0 : positions[r.id];
    const label = playing ? 'Pauză' : mine ? 'Continuă' : here ? 'Audio' : saved ? 'Continuă de la ' + clock(saved) : 'Ascultă';
    if (b.classList.contains('listen')) b.lastChild.textContent = label + (label === 'Ascultă' ? ' (' + length(r.duration) + ')' : '');
    else { b.setAttribute('aria-label', label + ': ' + r.title); b.closest('.row').classList.toggle('current', mine); b.parentNode.classList.toggle('playing', playing); }
  }
  placeStage();
  if (current !== reader.r) { reader.off(); $('to-line').hidden = true; }
  reader.run();
}
function syncScene(on) {
  if (!scene) return;
  const {r} = scene, here = current === r, saved = positions[r.id];
  if (here) scene.chosen = mode;
  for (const b of document.querySelectorAll('[data-source]')) b.setAttribute('aria-pressed', String(b.dataset.source === scene.chosen));
  const label = here && on ? 'Pauză' : here || saved ? 'Continuă' : scene.chosen === 'imagine' ? 'Redă video' : 'Redă audio';
  if (!document.querySelector('.scene')) return;
  for (const b of document.querySelectorAll('.start')) {
    b.classList.toggle('playing', here && on);
    b.setAttribute('aria-label', label + ': ' + r.title);
  }
  document.querySelector('.scene-time').textContent = scene.chosen === 'sunet' && !here && saved ? 'Continuă de la ' + clock(saved) : length(r.duration);
  document.querySelector('.scene').classList.toggle('sound', scene.chosen === 'sunet');
  document.querySelector('.start-note').textContent = !here && saved ? 'Continuă de la ' + clock(saved) : '';
}
audio.addEventListener('loadedmetadata', () => {
  audio.playbackRate = speed;
  if (pendingSeek !== null && pendingSeek < audio.duration - 1) audio.currentTime = pendingSeek;
  pendingSeek = null;
});
audio.addEventListener('timeupdate', () => { if (current && mode === 'sunet' && pendingSeek === null) progress(); });
audio.addEventListener('play', syncPlaying);
audio.addEventListener('playing', () => reader.run());
audio.addEventListener('pause', () => { if (mode === 'sunet') save(); syncPlaying(); });
audio.addEventListener('ended', finished);
audio.addEventListener('error', () => {
  if (!current || mode !== 'sunet' || !audio.getAttribute('src')) return;
  say('Înregistrarea nu s-a putut deschide. Încearcă din nou sau ascult-o pe YouTube.');
  syncPlaying();
});
$('toggle').addEventListener('click', () => { if (current) play(current); });
$('picture').addEventListener('click', () => { if (current) play(current, undefined, mode === 'imagine' ? 'sunet' : 'imagine'); });
$('back').addEventListener('click', () => skip(-15));
$('forward').addEventListener('click', () => skip(30));
$('seek').addEventListener('input', () => { seeking = true; $('t-now').textContent = clock($('seek').value); });
$('seek').addEventListener('change', () => { seeking = false; if (current) engine().seek(Number($('seek').value)); });
$('now').addEventListener('click', event => follow(event, $('now').href));
$('full').hidden = !document.fullscreenEnabled;
$('full').addEventListener('click', () => { document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen().catch(() => {}); });
$('close').addEventListener('click', () => {
  save();
  engine().close();
  current = null; failed = '';
  $('player').hidden = true;
  document.body.classList.remove('has-player');
  syncPlaying();
});
$('speed').value = String(speed);
if (!$('speed').value) { speed = 1; $('speed').value = '1'; }
$('speed').addEventListener('change', () => { speed = Number($('speed').value); store.set('predici-viteza', speed); if (current) engine().rate(); });
if ('mediaSession' in navigator) {
  for (const [name, fn] of [['play', () => current && engine().play()], ['pause', () => current && engine().pause()], ['seekbackward', () => skip(-15)], ['seekforward', () => skip(30)]]) {
    try { navigator.mediaSession.setActionHandler(name, fn); } catch { /* acțiune nesuportată */ }
  }
}
addEventListener('pagehide', () => { if (current && !failed) save(); });

// --- pornire -------------------------------------------------------------------------------------------
let typing = null;
$('q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => changeFilter('q', $('q').value.trim()), 180); });
for (const key of FILTERS) $(key).addEventListener('change', () => changeFilter(key, $(key).value));
$('reset').addEventListener('click', () => { for (const k of Object.keys(filter)) filter[k] = ''; changeFilter('q', ''); $('q').focus({preventScroll: true}); });
$('more').addEventListener('click', () => {
  const next = shown;
  shown += PAGE_SIZE;
  showList();
  $('list').querySelectorAll('.t')[next]?.focus({preventScroll: true});
});
document.querySelector('[data-home]').addEventListener('click', event => follow(event, './'));
$('to-list').addEventListener('click', event => {
  follow(event, $('to-list').href);
  if (event.defaultPrevented) scrollTo(0, listScroll);
});
$('to-search').addEventListener('click', () => {
  history.pushState(null, '', './');
  route(false);
  $('q').scrollIntoView({block: 'center'});
  $('q').focus({preventScroll: true});
});
addEventListener('popstate', () => route(true));
history.scrollRestoration = 'manual';

(async () => {
  try {
    const response = await fetch('catalog.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    rows = data.rows;
    bookOrder = data.book_order;
  } catch {
    $('notice').textContent = 'Lista predicilor nu s-a încărcat. Verifică legătura la internet și reîncarcă pagina.';
    return;
  }
  for (const r of rows) {
    const text = plain([r.title, r.speaker, r.passage, r.books.join(' '), r.tags.join(' '), r.description].join(' ')).split(/[^a-z0-9]+/);
    r.find = {text: ' ' + text.join(' '), words: new Set(text), passage: plain(r.passage)};
    byId.set(r.id, r);
  }
  if (!rows.length) { $('notice').textContent = 'Nu este publicată nicio predică încă.'; return; }
  buildShelf();
  showLatest();
  route(false);
})();
