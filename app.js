'use strict';
const METERS = [['funny', 'Funny', 'Does it make you laugh?'], ['adventure', 'Adventure', 'Is there a quest, a journey or a big challenge?'], ['mystery', 'Mystery', 'Is there a secret or a puzzle to work out?'], ['thriller', 'Page-turner', 'Is it hard to stop at the end of a chapter?'], ['magic', 'Magic, myth', 'How much magic, or gods and legends?'], ['characters', 'Characters', 'Do they feel like real people to you?']];
/* Each genre and the symbol a new series starts with. */
const GENRES = { 'Fantasy': 'wand', 'Adventure and mystery': 'compass', 'Graphic novel or comic': 'bolt', 'Classic': 'book', 'Myth and epic': 'temple', 'Humour': 'laugh', 'Real life': 'heart', 'Non-fiction': 'bulb', 'Picture book': 'rainbow' };
const COLOURS = ['#f9c9d9', '#bfe3cd', '#fae0a3', '#cbb8f8', '#fbcfae', '#b9dcf3', '#f7bfb5', '#e0d3fb', '#c6cdfa', '#b5e4df', '#e9dcc6'];
const TAGS = {
  'What happens': ['Quest', 'Treasure hunt', 'Survival', 'Spies', 'Detectives', 'Puzzles and codes', 'Time travel', 'Battles', 'Heist'],
  'Who is in it': ['Girl hero', 'Found family', 'Brothers and sisters', 'Talking animals', 'Dragons', 'Gods and monsters', 'Great villain'],
  'Where it happens': ['Magic school', 'School story', 'Hidden world', 'Other worlds', 'Indian stories', 'Real history', 'Space and science', 'At sea'],
  'How it reads': ['Quick read', 'Big book', 'Diary style', 'Lots of pictures', 'Sarcastic narrator', 'Read together']
};
const PLACES = { A: 'Left cabinet', B: 'Right cabinet', C: 'Consultation room' };
const CASES = ['A', 'B'];
const STATES = ['Unread', 'Reading', 'Read', 'Stopped'];
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const split = (v) => String(v ?? '').split(';').map((x) => x.trim()).filter(Boolean);

/* ---------- storage ---------- */
// shortcut: the whole library is one localStorage entry (about 0.3 MB of 5 MB), move to IndexedDB when covers are saved
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('library.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('library.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
let link = store.get('link');          // {url, code}
let rev = store.get('rev');
let queue = store.get('queue') || [];  // changes the sheet has not confirmed yet
let db = null;                         // {Books: Map(id -> row), ...}
let heads = {};

function load(data) {
  db = {}; heads = {};
  for (const [name, t] of Object.entries(data)) {
    heads[name] = t.h;
    db[name] = new Map(t.r.map((r) => { const o = Object.fromEntries(t.h.map((h, i) => [h, r[i] ?? null])); return [String(o.id), o]; }));
  }
  for (const c of queue) put(c);
}
function put(c) {
  const t = db[c.t];
  if (!t) return;
  if (!t.has(c.id)) t.set(c.id, { id: c.id });
  t.get(c.id)[c.f] = c.v;
}
function save() {
  const data = {};
  for (const [name, t] of Object.entries(db)) data[name] = { h: heads[name], r: [...t.values()].map((o) => heads[name].map((h) => o[h] ?? null)) };
  const ok = store.set('data', data) && store.set('queue', queue) && store.set('rev', rev);
  if (!ok) say('This device could not save. Keep this page open until the sheet is up to date.');
}

/* ---------- changes and undo ---------- */
let undos = []; // the last 20 actions, newest at the end, for as long as the app stays open
/** Every row given changes together, so one Undo puts all of them back. */
const change = (t, id, fields, words, also) => changeAll([[t, id, fields], ...(also ? [also] : [])], words);
function changeAll(rows, words) {
  const old = db[rows[0][0]].get(rows[0][1]);
  const was = rows.map(([t, id, fields]) => [t, id, Object.fromEntries(Object.keys(fields).map((f) => [f, db[t].get(id)?.[f] ?? null]))]);
  for (const r of rows) write(...r);
  if (words && old) undos = [...undos, { words, was, set: rows }].slice(-20);
  if (words) say(words, !!old);
}
function write(t, id, fields) {
  const at = Date.now();
  for (const [f, v] of Object.entries(fields)) {
    const c = { t, id, f, v, at };
    queue = queue.filter((q) => !(q.t === t && q.id === id && q.f === f));
    queue.push(c); put(c);
  }
  save(); draw(); syncSoon();
}
let toastTimer;
function say(words, canUndo) {
  clearTimeout(toastTimer);
  $('#toast').innerHTML = `<span>${esc(words)}</span>${canUndo ? `<button type="button" data-do="undo">${words.startsWith('Undone') ? 'Undo one more' : 'Undo'}</button>` : ''}`;
  const last = undos.at(-1), b = $('#undobtn'); b.hidden = !last; b.title = last ? `Undo: ${last.words}` : ''; b.setAttribute('aria-label', b.title || 'Undo');
  toastTimer = setTimeout(() => { $('#toast').innerHTML = ''; }, 7000);
}

/* ---------- the sheet ---------- */
let timer, busy = false, problem = '', stale = false;
const typing = () => !!document.activeElement?.matches('input:not([type=search])');
document.addEventListener('focusout', () => setTimeout(() => { if (stale && !typing()) { stale = false; draw(); } }));
const syncSoon = () => { clearTimeout(timer); timer = setTimeout(sync, 1200); status(); };
/** Tables and columns the app needs. The sheet adds any that are missing, so its script never has to change. */
const SCHEMA = { Books: ['before', 'fit', 'symbol', 'colour'], Reads: ['book_id', 'started', 'finished'], Series: ['code', 'symbol', 'colour'] };
async function ask(body, to = link) {
  // text/plain keeps this a simple request, which Google's web apps need
  const r = await fetch(to.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ code: to.code, ...body }) });
  if (!r.ok) throw new Error('The sheet answered ' + r.status);
  return r.json();
}
/** 'Thriller' was read as crime stories, so scores given before the meter became 'Page-turner' go, once.
    Dated then, they lose to any newer score, whichever device sends them. */
const RENAMED = 1798453806151;
function clearOldThriller() {
  if (store.get('renamed')) return;
  const old = [...db.Books.values()].filter((b) => b.her_thriller != null && b.her_thriller !== '' && !queue.some((q) => q.id === b.id && q.f === 'her_thriller'));
  queue.push(...old.map((b) => ({ t: 'Books', id: b.id, f: 'her_thriller', v: null, at: RENAMED })));
  if (old.length) rev = null; // the sheet decides, then sends back what stands
  store.set('renamed', true);
}
let lastSync = store.get('synced'), retry;
async function sync() {
  if (!link || busy) return;
  busy = true; status();
  const sent = queue.slice();
  try {
    const a = await ask({ rev, changes: sent, schema: SCHEMA });
    if (a.error) problem = a.error === 'code' ? 'This device is locked out. Link it again from a device that still works.' : 'The sheet had a problem. Your changes are safe here.';
    else {
      problem = '';
      queue = queue.filter((q) => !sent.includes(q));
      rev = a.rev;
      if (a.data) load(a.data);
      clearOldThriller();
      save(); store.set('synced', lastSync = Date.now());
      if (typing()) stale = true; else draw();
    }
  } catch { problem = navigator.onLine ? 'Could not reach the sheet. Trying again soon.' : ''; if (problem) { clearTimeout(retry); retry = setTimeout(sync, 6000); } }
  busy = false;
  if (queue.length && !problem && navigator.onLine) syncSoon();
  status();
}
function status() {
  const n = new Set(queue.map((q) => q.t + q.id)).size;
  let s = '';
  if (window.SEED) s = 'Trial copy. Changes stay in this browser only.';
  else if (problem) s = problem;
  else if (link && n) s = `${n} ${n === 1 ? 'change' : 'changes'} waiting to be saved to the sheet${navigator.onLine ? '' : ', once you are online'}.`;
  $('#syncbtn').hidden = !link || !!window.SEED; $('#syncbtn').classList.toggle('busy', busy);
  if ($('#sync').textContent !== s) $('#sync').textContent = s;
}
async function connect(url, code) {
  const to = { url: url.trim(), code: code || link?.code || Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('') };
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(to.url) && !window.TEST_LINK) throw new Error('That is not the web app link. It starts with https://script.google.com/macros/s/ and ends with /exec.');
  let a;
  try { a = await ask({ schema: SCHEMA }, to); } catch { throw new Error('No answer from that link. Check that "Who has access" is set to Anyone, then try again.'); }
  if (a.error === 'code') throw new Error('Another device already holds the key to this library. On that device, open For Dad and tap "Add another device".');
  if (a.error || !a.data) throw new Error('The script answered, but could not read the sheet. ' + (a.detail || ''));
  link = to; rev = a.rev; problem = ''; store.set('link', link);
  load(a.data); save();
}

/* ---------- reading values ---------- */
const val = (b, m) => m === 'rating' ? b.rating ?? b.guess : b['her_' + m] ?? b[m];
const tagsOf = (b) => { const off = split(b.tags_removed); return [...new Set([...split(b.tags), ...split(b.tags_added)])].filter((t) => !off.includes(t)); };
const books = () => [...db.Books.values()].filter((b) => b.title && b.status !== 'Passed on');
let rowsFrom, byName;
/** The sheet's row for a series. */
function seriesRow(name) {
  if (rowsFrom !== db.Series || byName.n !== db.Series.size) { rowsFrom = db.Series; byName = new Map([...db.Series.values()].map((s) => [s.name, s])); byName.n = db.Series.size; }
  return byName.get(name);
}
const lookOf = (b) => (b.series && seriesRow(b.series)) || b;
const symbol = (b) => { const s = lookOf(b).symbol; return KINDS[s] ? s : GENRES[b.genre] || 'book'; };
const paint = (b) => `--g:${COLOURS[lookOf(b).colour ?? [...String(b.series || b.title)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % COLOURS.length, 7)] || COLOURS[0]}`;
const shortShelf = (s) => (s || '').replace('-F', '').replace('-B', 'B');
const letters = (w) => plain(w).toUpperCase().replace(/[^A-Z0-9 ]/g, '');
/** PJ for Percy Jackson. A new series gets its first letters; a book on its own uses its library number instead. */
function mark(b) {
  const own = seriesRow(b.series)?.code;
  if (own) return own;
  const all = [...db.Series.values()];
  const n = letters(b.series), one = n.replace(/ /g, '');
  return [n.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 3), one.slice(0, 3), one.slice(0, 4), one.slice(0, 5)].find((c) => c.length > 1 && !all.some((s) => s.code === c)) || one;
}
const codeOf = (b) => [shortShelf(b.shelf), ...(b.series ? [mark(b), b.num] : [b.no && String(b.no).padStart(3, '0')])].filter((x) => x != null && x !== '').join('-');
const place = (s) => !s ? 'No shelf yet' : `${PLACES[s[0]] || s[0]}, shelf ${s[1]}, ${s[3] === 'B' ? 'behind the front row' : 'front row'}`;
const state = (b) => STATES.includes(b.state) ? b.state : 'Unread';
const ownTags = () => { const known = new Set(Object.values(TAGS).flat()); return [...new Set(books().flatMap((b) => tagsOf(b)))].filter((t) => !known.has(t)).sort(); };
const seriesNames = () => [...new Set(books().map((b) => b.series).filter(Boolean))].sort((a, b) => a.localeCompare(b));
function onShelf(code) {
  // a new book joins its series; everything else keeps the order it was catalogued in
  const list = books().filter((b) => b.shelf === code), first = {}, n = (b) => b.no ?? 1e9;
  for (const b of list) if (b.series) first[b.series] = Math.min(first[b.series] ?? 1e9, n(b));
  const key = (b) => b.series ? first[b.series] : n(b);
  return list.sort((a, b) => key(a) - key(b) || n(a) - n(b));
}

/** Spine words: leaves out a start that at least half the series shares, such as "Harry Potter and the". */
function spineWords(b, all) {
  if (!b.series) return b.title;
  const kin = all.filter((x) => x.series === b.series).map((x) => x.title.split(' ')), w = b.title.split(' ');
  // never cut a title down to a bare number or "Collection 1", as in Malory Towers Collection 1
  for (let n = Math.min(w.length - 1, 6); n > 1; n--) if (!/^(collection|book|volume|part)?\W*\d*$/i.test(w.slice(n).join(' ')) && kin.length > 2 && kin.filter((k) => w.slice(0, n).every((x, i) => k[i] === x)).length >= kin.length / 2) return w.slice(n).join(' ').replace(/^\d+[:.] /, '').replace(/^and /, '').replace(/^./, (c) => c.toUpperCase());
  return b.title;
}

/* ---------- filters ---------- */
const blank = () => ({ q: '', m: {}, tags: [], any: false, genres: [], states: [], series: '', shelf: '', kind: '' });
let f = blank(), sort = 'match', cab = 'A', back = false, panel = false, editTags = false;
const flipped = new Set(); // shelves turned round on their own, such as A1
const OPS = { min: ['at least', (a, b) => a >= b], is: ['exactly', (a, b) => a === b], max: ['at most', (a, b) => a <= b] };
const SAID = { min: (n) => `${n} or more`, max: (n) => `${n} or less`, is: (n) => `just ${n}` };
/** Tapping the same level again takes the filter off. */
function want(m, n) { const [op, was] = f.m[m] || ['min']; if (!n || was === n) delete f.m[m]; else f.m[m] = [op, n]; draw(); showFirst(); }
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function fits(b, x = f) {
  if (x.q && !plain([b.title, b.series, b.author, b.no, codeOf(b)].join(' ')).includes(plain(x.q.trim()))) return false;
  for (const [m, [op, n]] of Object.entries(x.m)) { const v = val(b, m); if (v == null || !OPS[op][1](v, n)) return false; }
  if (x.tags.length) { const t = tagsOf(b); if (!x.tags[x.any ? 'some' : 'every']((g) => t.includes(g))) return false; }
  if (x.genres.length && !x.genres.includes(b.genre)) return false;
  if (x.states.length && !x.states.includes(state(b)) && !(b.check && x.states.includes('To check'))) return false;
  if (x.series && b.series !== x.series) return false;
  if (x.kind && symbol(b) !== x.kind) return false;
  if (x.shelf && !String(b.shelf ?? '')[x.shelf[0] === '-' ? 'endsWith' : 'startsWith'](x.shelf)) return false;
  return true;
}
const active = () => JSON.stringify(f) !== JSON.stringify(blank());
const LIKED = 'All in all, how much did you like it?';
const label = (m) => m === 'rating' ? 'Overall' : METERS.find((x) => x[0] === m)[1];
/** When nothing fits, the smallest single change that brings books back. */
function loosen() {
  const all = books(), n = (x) => all.filter((b) => fits(b, x)).length, out = [];
  const words = (c) => `${c} ${c === 1 ? 'book' : 'books'}`;
  for (const [m, [op, want]] of Object.entries(f.m)) {
    const unscored = all.filter((b) => val(b, m) == null).length;
    if (unscored === all.length) return `No book has a score for ${label(m)} yet.`;
    if (op !== 'is') for (let k = want + (op === 'min' ? -1 : 1); k >= 0 && k <= 10; k += op === 'min' ? -1 : 1) {
      const c = n({ ...f, m: { ...f.m, [m]: [op, k] } });
      if (c) { out.push([Math.abs(k - want), `${words(c)} if ${label(m)} is ${OPS[op][0]} ${k}.`]); break; }
    }
    const rest = { ...f.m }; delete rest[m];
    const c = n({ ...f, m: rest }); if (c) out.push([20, `${words(c)} without the ${label(m)} filter.`]);
  }
  for (const [k, w] of [['tags', 'the tags'], ['genres', 'the genre'], ['states', 'the read filter'], ['series', 'the series'], ['shelf', 'the shelf'], ['kind', 'the kind of story']]) {
    if (f[k].length) { const c = n({ ...f, [k]: blank()[k] }); if (c) out.push([20, `${words(c)} without ${w}.`]); }
  }
  if (f.q && n({ ...f, q: '' })) out.push([10, 'Clear the search?']);
  return out.sort((a, b) => a[0] - b[0])[0]?.[1] || 'Try clearing the filters.';
}
const SORTS = {
  match: ['Best match', (b) => { const ms = Object.entries(f.m).filter(([, [op]]) => op !== 'max'); return -ms.reduce((s, [m]) => s + (val(b, m) ?? 0), 0); }],
  title: ['Title', () => 0], reads: ['Most read', (b) => -timesRead(b)], rating: ['Highest rated', (b) => -(val(b, 'rating') ?? -1)],
  series: ['Series', (b) => plain(b.series || '\uffff')], shelf: ['Shelf', (b) => b.shelf || 'Z'], ...Object.fromEntries(METERS.map(([m, w]) => [m, ['Most: ' + w, (b) => -(val(b, m) ?? -1)]]))
};
const searches = () => { try { return JSON.parse(db.Settings.get('searches')?.value || '{}'); } catch { return {}; } };

/* ---------- drawing ---------- */
const route = () => { const [v, id] = location.hash.slice(1).split('/'); return { view: ['shelves', 'books', 'dad', 'add'].includes(v) ? v : 'shelves', id: id ? decodeURIComponent(id) : '' }; };
const options = (list, now) => list.map(([v, w]) => `<option value="${esc(v)}"${String(now) === String(v) ? ' selected' : ''}>${esc(w)}</option>`).join('');
const press = (on) => `aria-pressed="${!!on}"`;

function draw() {
  const r = route(), a = document.activeElement, keep = a?.dataset?.k, at = a?.selectionStart;
  const scrolls = [...document.querySelectorAll('.books')].map((el) => [el.dataset.code, el.scrollLeft]);
  for (const n of document.querySelectorAll('nav a,#dadlink')) n.toggleAttribute('aria-current', n.hash === '#' + r.view);
  $('header .main').hidden = !db;
  if (!db && r.view !== 'dad') $('#main').innerHTML = welcome();
  else if (r.view === 'dad') { if (!a?.closest?.('#connect')) $('#main').innerHTML = dad(); }
  else if (r.view === 'add') { if (!$('#edit')) $('#main').innerHTML = `<div class="panel">${form(null)}</div>`; }
  else {
    // the search box is left alone while she types, or phone keyboards lose their place
    if (!$('#find') || a?.dataset?.k !== 'q') $('#main').innerHTML = `<div id="find">${findBar()}</div><div id="filters"></div><div id="view"></div><div id="now"></div>`;
    $('#now').innerHTML = r.view === 'shelves' && !active() && !panel ? now() : '';
    $('#filters').innerHTML = tools(); $('#view').innerHTML = r.view === 'books' ? list() : shelves();
  }
  const name = db?.Settings.get('library_name')?.value || 'Her Library';
  $('#name').textContent = name; document.title = name;
  for (const [code, x] of scrolls) { const el = $(`.books[data-code="${code}"]`); if (el) el.scrollLeft = x; }
  drawCard(r);
  if (keep) { const el = $(`[data-k="${CSS.escape(keep)}"]`); if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (at != null && el.type === 'search') el.setSelectionRange(at, at); } }
  floor(); status();
}
const welcome = () => `<div class="panel stack"><h2>This library is empty</h2><p>Connect it to the Google Sheet and the books appear here. It takes one link, pasted once.</p><p><a href="#dad">Connect the library</a></p></div>`;

const findBar = () => `<div class="tools"><label class="find">${icon('search')}<input aria-label="Find" type="search" data-k="q" data-in="q" value="${esc(f.q)}" placeholder="Title, series, author or number"></label>
<button type="button" data-k="panel" data-do="panel" aria-expanded="${panel}">${icon('sliders')}Filters</button></div>`;
function tools() {
  const n = books().filter((b) => fits(b)).length, on = active();
  return `${panel ? filters() : ''}${on ? `<div class="row count${panel ? ' stuck' : ''}"><p role="status">${n ? count(n) : `Nothing matches. ${esc(loosen())}`}</p><button type="button" class="plain" data-do="clear">Clear all</button>${panel && n ? '<button type="button" class="main" data-k="showthem" data-do="panel">Show them</button>' : ''}</div>` : ''}`;
}
function filters() {
  const saved = searches(), names = Object.keys(saved), own = ownTags();
  const meter = ([m, w]) => { const [op, n] = f.m[m] || ['', 0], said = op ? SAID[op](n) : 'any'; return `<div class="meterf"><span>${w}</span><div class="bar" role="slider" tabindex="0" data-k="n-${m}" data-f="${m}" aria-label="${w}" aria-valuemin="0" aria-valuemax="10" aria-valuenow="${n}" aria-valuetext="${said}"><i><b class="h" style="width:${n * 10}%"></b></i></div><button type="button" data-k="op-${m}" data-do="fop" data-v="${m}"${op ? '' : ' disabled'} aria-label="${w}: ${said}. Change to more, less or exactly">${said}</button></div>`; };
  const tag = (t) => `<button type="button" class="chip" data-k="ft-${esc(t)}" data-do="ftag" data-v="${esc(t)}" ${press(f.tags.includes(t))}>${esc(t)}</button>`;
  return `<section class="filters" aria-label="Filters">
${names.length ? `<h3 style="margin-top:0">Saved searches</h3><div class="row">${names.map((x) => `<button type="button" class="chip" data-do="use" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
<div class="cols"><div><h3>How much of each?</h3><p class="soft" style="margin-bottom:6px">Tap or drag a bar to set the least you want.</p>${[['rating', 'Overall'], ...METERS].map(meter).join('')}</div>
<div><h3>Have you read it?</h3><div class="row">${[...STATES, 'To check'].map((s) => `<button type="button" class="chip" data-k="fs-${s}" data-do="fstate" data-v="${s}" ${press(f.states.includes(s))}>${s}</button>`).join('')}</div>
<h3>Genre</h3><div class="row">${Object.keys(GENRES).map((g) => `<button type="button" class="chip" data-k="fg-${g}" data-do="fgenre" data-v="${g}" ${press(f.genres.includes(g))}>${g}</button>`).join('')}</div>
</div><div><h3>Series</h3><select data-k="series" data-in="series" aria-label="Series">${options([['', 'Any series'], ...seriesNames().map((s) => [s, s])], f.series)}</select>
<h3>Kind of story</h3><select data-k="kind" data-in="kind" aria-label="Kind of story">${options([['', 'Any kind'], ...Object.entries(KINDS)], f.kind)}</select>
<h3>Where</h3><select data-k="shelf" data-in="shelf" aria-label="Cabinet or shelf">${options([['', 'Anywhere'], ['-F', 'All front rows'], ['-B', 'All back rows'], ...Object.entries(PLACES), ...shelfCodes().map((s) => [s, shortShelf(s)])], f.shelf)}</select></div></div>
<h3>Tags</h3>${Object.entries({ ...TAGS, ...(own.length ? { 'Your own': own } : {}) }).map(([g, ts]) => `<p class="soft" style="margin:10px 0 4px">${g}</p><div class="row">${ts.map(tag).join('')}</div>`).join('')}
${f.tags.length > 1 ? `<div class="row" style="margin-top:12px"><span>Books with</span><div class="group"><button type="button" data-k="all" data-do="any" data-v="" ${press(!f.any)}>all of them</button><button type="button" data-k="any" data-do="any" data-v="1" ${press(f.any)}>any of them</button></div></div>` : ''}
${active() ? `<h3>Save this search</h3><form id="savesearch" class="row"><input name="name" maxlength="30" required aria-label="Name for this search" placeholder="Funny adventures" style="flex:1 1 180px;width:auto"><button>Save</button></form>` : ''}</section>`;
}
const shelfCodes = () => [...new Set([...CASES.flatMap((c) => [1, 2, 3, 4, 5].flatMap((n) => [`${c}${n}-F`, `${c}${n}-B`])), ...books().map((b) => b.shelf).filter(Boolean)])].sort();

const wide = matchMedia('(min-width:1600px)');
wide.addEventListener('change', () => db && draw());
function shelves() {
  const on = active(), sel = route().id, seg = (k, now, list) => `<div class="group" role="group">${list.map(([v, w]) => `<button type="button" data-k="${k}${v}" data-do="${k}" data-v="${v}" ${press(now === v)}>${w}</button>`).join('')}</div>`;
  const hits = (c, r) => on ? books().filter((b) => fits(b) && String(b.shelf).startsWith(c) && (!r || b.shelf.endsWith(r))).length : 0;
  const tag = (w, n) => on ? `${w} (${n})` : w, row = back ? 'B' : 'F', show = wide.matches ? CASES : [cab], rows = (r) => show.reduce((n, c) => n + hits(c, r), 0), every = books();
  const spine = (b, i) => { const words = spineWords(b, every); return `<button type="button" class="spine ${state(b)}${words.length > 12 ? ' long' : ''}${on && !fits(b) ? ' dim' : ''}${timesRead(b) > 2 ? ' loved' : ''}" style="${paint(b)};height:${86 + (String(b.series || b.title).length * 5) % 15}%" data-k="b-${esc(b.id)}" data-do="open" data-v="${esc(b.id)}" tabindex="${i ? -1 : 0}"${b.id === sel ? ' aria-current="true"' : ''} aria-label="${esc(b.title)}, ${state(b).toLowerCase()}${timesRead(b) > 2 ? `, read ${times(timesRead(b))}` : ''}" title="${esc(b.title)}">${icon(symbol(b))}<span>${esc(words)}</span><em>${esc(b.num)}</em></button>`; };
  const tip = store.get('tip') ? '' : `<div class="tip"><div><p><strong>Hold a shelf</strong> for a moment, or tap its name, to see the row behind it.</p><div class="legend"><span><i></i>Read</span><span><i class="r"></i>Reading now</span><span><i class="u"></i>Not read yet</span></div></div><button type="button" class="main" data-k="tip" data-do="tip">Got it</button></div>`;
  return `<section aria-label="Bookcase">${tip}<div class="tools">${wide.matches ? '' : seg('cab', cab, CASES.map((c) => [c, tag(PLACES[c], hits(c))]))}${seg('back', row, [['F', tag('Front row', rows('F'))], ['B', tag('Behind it', rows('B'))]])}</div>
<div class="cases${wide.matches ? ' two-up' : ''}">${show.map((c) => `<div>${wide.matches ? `<h2>${tag(PLACES[c], hits(c))}</h2>` : ''}<div class="case">${[1, 2, 3, 4, 5].map((n) => { const s = c + n, behind = back !== flipped.has(s), code = `${s}-${behind ? 'B' : 'F'}`, l = onShelf(code); return `<div class="shelf${behind ? ' behind' : ''}" data-shelf="${s}"><button type="button" class="lab" data-k="flip-${s}" data-do="flip" data-v="${s}" aria-label="Shelf ${s}, ${behind ? 'back' : 'front'} row. Show the ${behind ? 'front' : 'back'} row">${s}<small>${behind ? 'back' : 'front'}</small></button><div class="books" data-code="${code}" role="group" aria-label="${place(code)}">${l.map(spine).join('') || '<p class="none">Nothing listed here yet.</p>'}</div></div>`; }).join('')}</div></div>`).join('')}</div>
<p class="soft hint">Hold a shelf for a moment, or tap its name, to see the row behind it.</p><div class="legend"><span><i></i>Read</span><span><i class="r"></i>Reading now</span><span><i class="u"></i>Not read yet</span><span><i class="s"></i>Stopped</span><span><i class="l"></i>Read 3 times or more</span></div></section>`;
}
/** The books of a series in order, one of each number. */
const inOrder = (s) => books().filter((b) => b.series === s && b.num != null).sort((a, b) => a.num - b.num || (a.no ?? 1e9) - (b.no ?? 1e9)).filter((b, i, l) => !i || l[i - 1].num !== b.num);
const nextOf = (b) => b.series && b.num != null ? inOrder(b.series).find((x) => x.num > b.num) : null;
/** Pinned along the bottom like a music player: this book on the left, what comes after it on the right. */
function now() {
  const l = books().filter((b) => state(b) === 'Reading');
  if (!l.length) return '<p class="now soft">Reading something? Open its card and tap Reading, and it stays pinned here.</p>';
  return `<button type="button" class="tab" data-k="tab" data-do="raise" style="${paint(l[0])}" aria-label="Show what you are reading now"><i>${icon(symbol(l[0]))}</i><span>${esc(l.length > 1 ? `${l.length} books on the go` : l[0].title)}</span>${icon('up')}</button><div class="dock">${l.map((b) => {
    const row = b.series ? inOrder(b.series) : [], n = nextOf(b), queue = n ? row.filter((x) => x.num > b.num).slice(0, 12) : [];
    const gap = n && Number.isInteger(b.num) && n.num > b.num + 1 ? `Book ${b.num + 1} isn't on your shelves` : '';
    return `<section class="now" aria-label="Reading now"><button type="button" class="cover" style="${paint(b)}" data-k="now-${esc(b.id)}" data-do="open" data-v="${esc(b.id)}" aria-label="Open ${esc(b.title)}">${icon(symbol(b))}<span>${esc(b.title)}</span></button>
<div class="playing"><h2>Reading now</h2><p><strong>${esc(b.title)}</strong></p><p class="soft">${esc([b.series && b.series + (b.num != null ? ' ' + b.num : ''), b.author].filter(Boolean).join(', '))}</p><div class="row"><button type="button" class="main" data-k="fin-${esc(b.id)}" data-do="finish" data-v="${esc(b.id)}">${icon('check')}I finished it</button>${row.length > 1 ? `<button type="button" class="plain" data-k="all-${esc(b.id)}" data-do="seriesfind" data-v="${esc(b.series)}">${row.length < 8 ? `<span class="dots" aria-hidden="true">${row.map((x) => `<i class="${state(x)}"></i>`).join('')}</span>` : ''}<span class="words">${row.filter((x) => state(x) === 'Read').length} of ${row.length} read</span></button>` : ''}</div></div>
<div class="rates" role="group" aria-label="What it's like">${miniBar(b, 'rating', 'Overall', LIKED)}${METERS.map(([m, w, ask]) => miniBar(b, m, w, ask)).join('')}</div>
<button type="button" class="lower" data-k="lower-${esc(b.id)}" data-do="lower" aria-label="Put this panel away">${icon('down')}</button>
<div class="next"><h2>Next${gap ? `<span>: ${esc(gap)}</span>` : ''}</h2>${n ? `<div class="queue">${queue.map((x) => `<button type="button" class="cover small ${state(x)}" style="${paint(x)}" data-k="nx-${esc(x.id)}" data-do="open" data-v="${esc(x.id)}" aria-label="${esc(x.num)}. ${esc(x.title)}, shelf ${esc(shortShelf(x.shelf))}" title="${esc(x.title)}"><b>${esc(x.num)}</b><span>${esc(spineWords(x, row))}</span></button>`).join('')}</div>` : `<p class="soft">${b.series ? 'Last one on your shelves' : 'Stands on its own'}</p>`}</div></section>`;
  }).join('')}</div>`;
}
/** The books in the All books list, in the order they stand there. */
function listed() {
  const l = books().filter((b) => fits(b)), by = SORTS[sort][1], num = (b) => b.num ?? 1e9;
  l.sort((a, b) => { const x = by(a), y = by(b); return x < y ? -1 : x > y ? 1 : sort === 'series' && a.series ? num(a) - num(b) : plain(a.title).localeCompare(plain(b.title)); });
  return l;
}
function pickBar(l) {
  const last = [...picked].slice(-3).map((id) => db.Books.get(id)), off = picked.size ? '' : ' disabled';
  return `<div class="pickbar" role="toolbar" aria-label="Chosen books"><div class="pile" aria-hidden="true">${last.map((b) => `<i style="${paint(b)}">${icon(symbol(b))}</i>`).join('')}</div><p role="status">${picked.size ? `${count(picked.size)} chosen` : 'Tap the books you want'}</p>
<button type="button" data-k="pickall" data-do="pickall">${picked.size === l.length && l.length ? 'None' : `All ${l.length}`}</button><button type="button" data-k="p-read" data-do="pickstate" data-v="Read"${off}>Read</button><button type="button" data-k="p-unread" data-do="pickstate" data-v="Unread"${off}>Not read</button><select data-k="p-move" aria-label="Move them to a shelf"${off}>${options([['', 'Move to…'], ...shelfCodes().map((s) => [s, shortShelf(s)])], '')}</select><button type="button" class="main" data-k="p-done" data-do="pickmode">Done</button></div>`;
}
function list() {
  const l = listed();
  const shown = Object.keys(f.m).filter((m) => m !== 'rating');
  const end = (b) => [...shown.map((m) => `${label(m)} ${val(b, m)}`), b.rating != null ? `Rated ${b.rating}` : '', shown.length ? '' : state(b) === 'Read' && timesRead(b) > 1 ? `Read ${times(timesRead(b))}` : state(b)].filter(Boolean).join('<br>');
  return `<section aria-label="All books"><div class="tools"><label class="row"><span>Sort by</span><select data-k="sort" data-in="sort" style="width:auto">${options(Object.entries(SORTS).filter(([k]) => active() || k !== 'match').map(([k, s]) => [k, s[0]]), sort === 'match' && !active() ? 'title' : sort)}</select></label>${active() ? '' : `<p class="soft">${l.length} books</p>`}<button type="button" data-k="pickmode" data-do="pickmode" ${press(picked)} style="margin-left:auto">${icon('select')}Select</button></div>
${l.length ? '' : `<div class="empty"><div aria-hidden="true">${COLOURS.slice(0, 5).map((c) => `<i style="--g:${c}"></i>`).join('')}</div><button type="button" class="main" data-do="clear">Show every book</button></div>`}<ul class="list">${l.map((b) => `<li><button type="button" data-k="b-${esc(b.id)}" ${picked ? press(picked.has(b.id)) : ''} data-do="${picked ? 'pick' : 'open'}" data-v="${esc(b.id)}" style="${paint(b)}"><i>${icon(symbol(b))}</i><span><strong>${esc(b.title)}</strong><span class="soft">${esc([b.series && b.series + (b.num != null ? ' ' + b.num : ''), b.author].filter(Boolean).join(', '))}</span></span><span class="end soft">${end(b)}<br>${esc(codeOf(b))}</span></button></li>`).join('')}</ul>${picked ? pickBar(l) : ''}</section>`;
}

let picked = null; // ids chosen in All books, or null when she is not choosing
const count = (n) => `${n} ${n === 1 ? 'book' : 'books'}`;
let lastCard = '', trail = [], stepping = false;
function drawCard(r) {
  const el = $('#card'), b = db && r.id ? db.Books.get(r.id) : null;
  document.body.classList.toggle('open', !!b);
  if (!b) { el.hidden = true; el.innerHTML = ''; lastCard = ''; return; }
  if (editing === b.id) { if (!$('#edit', el)) el.innerHTML = form(b); el.hidden = false; return; }
  const step = stepping, top = lastCard === b.id || step ? el.scrollTop : 0;
  stepping = false;
  // the arrows keep the order from when the card was opened, so a book that no longer fits the filter can't break the chain
  if (lastCard !== b.id && !step) trail = (r.view === 'books' ? listed() : onShelf(b.shelf).filter((x) => x.id === b.id || !active() || fits(x))).map((x) => x.id);
  el.innerHTML = card(b); const fresh = el.hidden; el.hidden = false; el.scrollTop = top;
  if (fresh) move(el, [{ transform: 'translateX(48px)', opacity: 0 }, {}]);
  if (lastCard !== b.id) el.querySelectorAll('.bar b').forEach((x, i) => move(x, [{ width: 0 }, {}], { duration: 600, delay: 80 + i * 40, fill: 'backwards' }));
  if (lastCard !== b.id) { lastCard = b.id; if (!step) el.focus({ preventScroll: true }); }
}
let editing = null;
function bar(b, m, w, ask) {
  const her = m === 'rating' ? b.rating : b['her_' + m], his = m === 'rating' ? b.guess : b[m], v = her ?? his;
  const who = her != null ? 'yours' : his != null ? "Claude's guess" : 'no score yet';
  return `<div class="meter${m === 'rating' ? ' overall' : ''}"><span id="l-${m}">${w}</span><div class="bar" role="slider" tabindex="0" data-k="m-${m}" data-b="${esc(b.id)}" data-m="${m}" aria-labelledby="l-${m}" ${ask ? `aria-describedby="q-${m}"` : ''} aria-valuemin="0" aria-valuemax="10" aria-valuenow="${v ?? 0}" aria-valuetext="${v == null ? who : `${v} out of 10, ${who}`}"><i><b class="${her != null ? 'h' : 'c'}" style="width:${(v ?? 0) * 10}%"></b></i></div><output>${v ?? '–'}</output>${ask ? `<small id="q-${m}">${ask}</small>` : ''}</div>`;
}
/** The same meter, small enough for the pinned bar. */
function miniBar(b, m, w, ask) {
  const her = m === 'rating' ? b.rating : b['her_' + m], v = val(b, m), who = her != null ? 'yours' : v != null ? "Claude's guess" : 'no score yet';
  return `<div class="bar mini${m === 'rating' ? ' overall' : ''}" role="slider" tabindex="0" data-k="d-${esc(b.id)}-${m}" data-b="${esc(b.id)}" data-m="${m}" aria-label="${w}" aria-valuemin="0" aria-valuemax="10" aria-valuenow="${v ?? 0}" aria-valuetext="${v == null ? who : `${v} out of 10, ${who}`}"><span>${w}</span><output>${v ?? '–'}</output><i><b class="${her != null ? 'h' : 'c'}" style="width:${(v ?? 0) * 10}%"></b></i>${ask ? `<small aria-hidden="true">${ask}</small>` : ''}</div>`;
}
const times = (n) => n === 1 ? 'once' : n === 2 ? 'twice' : n ? `${n} times` : 'not yet';
const niceDate = (d) => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function readLog(b) {
  const n = timesRead(b), l = finishes(b);
  return `<div class="times"><span id="l-times">Times read</span><button type="button" data-k="times-less" data-do="times" data-v="-1" aria-label="One fewer"${n <= l.length ? ' disabled' : ''}>−</button><input type="number" inputmode="numeric" min="${l.length}" max="99" data-k="times" aria-labelledby="l-times" value="${n}"><button type="button" data-k="times-more" data-do="times" data-v="1" aria-label="One more">+</button></div>`
    + (l.length ? `<ul class="log">${l.map((r) => `<li>Finished ${niceDate(r.finished)}<button type="button" class="plain" data-k="u-${esc(r.id)}" data-do="unlog" data-v="${esc(r.id)}" aria-label="Take ${niceDate(r.finished)} off the log">Remove</button></li>`).join('')}</ul>` : '');
}
const FITS = ['Too childish', 'A bit young', 'Just right', 'A bit hard', 'Too advanced'];
const fitBar = (b) => `<div class="fit"><input type="range" min="1" max="5" step="any" data-k="fit" aria-labelledby="l-fit" value="${b.fit ?? 3}"${b.fit ? '' : ' class="unset"'} aria-valuetext="${b.fit ? FITS[b.fit - 1] : 'Not set yet'}"><div class="ends" aria-hidden="true"><span>Too childish</span><span>Just right</span><span>Too advanced</span></div><p>${b.fit ? `<strong>${FITS[b.fit - 1]}</strong> <button type="button" class="plain" data-do="nofit">Clear</button>` : '<span class="soft">Tap to choose</span>'}</p></div>`;
function card(b) {
  const ts = tagsOf(b), blankMeters = METERS.every(([m]) => val(b, m) == null), any = METERS.some(([m]) => b['her_' + m] != null) || b.rating != null;
  const all = { ...TAGS, ...(ownTags().length ? { 'Your own': ownTags() } : {}) };
  const at = trail.indexOf(b.id), arrow = (k, id, w) => `<button type="button" data-k="step-${k}" data-do="step" data-v="${esc(id)}" aria-label="${w}"${id ? '' : ' disabled'}>${icon(k)}</button>`;
  return `<div class="cardbar">${arrow('prev', trail[at - 1], 'Previous book')}<span>${at < 0 ? '' : `${at + 1} of ${trail.length}`}</span>${arrow('next', at < 0 ? '' : trail[at + 1], 'Next book')}<button type="button" class="close" data-do="close" aria-label="Close">${icon('x')}</button></div><div class="top"><div class="cover" style="${paint(b)}">${icon(symbol(b))}<span>${esc(b.title)}</span></div><div><h2>${esc(b.title)}</h2><p class="soft">${esc(b.author || 'No author listed')}</p>${b.series ? `<p class="soft">${esc(b.num != null ? `${b.series}, book ${b.num}` : b.series)}</p>` : ''}</div></div>
<p style="margin-top:10px"><button type="button" class="chip kind" data-do="kindfind" data-v="${symbol(b)}" title="Show every book of this kind">${icon(symbol(b))}${KINDS[symbol(b)]}</button></p>
${b.check ? `<p style="margin-top:10px"><strong>To check:</strong> ${esc(b.check)} <button type="button" class="plain" data-do="checked">Done</button></p>` : ''}
<h3>Have you read it?</h3><div class="states" role="group">${STATES.map((s) => `<button type="button" data-k="s-${s}" data-do="state" data-v="${s}" ${press(state(b) === s)}>${s}</button>`).join('')}</div>
<h3>Your ratings</h3>${bar(b, 'rating', 'Overall', LIKED)}${METERS.map(([m, w, ask]) => bar(b, m, w, ask)).join('')}
<p class="soft" style="margin-top:8px">${blankMeters ? 'No scores yet. Tap a bar to give yours.' : "Light bars are Claude's. Tap to change one, and yours shows dark."}${any ? ' Tap your own score again to take it back.' : ''}</p>
<h3 id="l-fit">Is it right for you?</h3>${fitBar(b)}
<h3>How often?</h3>${readLog(b)}
<h3>Tags</h3><div class="row">${ts.map((t) => `<button type="button" class="chip" data-k="t-${esc(t)}" data-do="tagfind" data-v="${esc(t)}" title="Show every book with this tag">${esc(t)}</button>`).join('')}<button type="button" class="plain" data-k="edittags" data-do="edittags" aria-expanded="${editTags}">${editTags ? 'Done' : ts.length ? 'Change tags' : 'Add tags'}</button></div>
${editTags ? `<div>${Object.entries(all).map(([g, l]) => `<p class="soft" style="margin:12px 0 4px">${g}</p><div class="row">${l.map((t) => `<button type="button" class="chip" data-k="e-${esc(t)}" data-do="tag" data-v="${esc(t)}" ${press(ts.includes(t))}>${esc(t)}</button>`).join('')}</div>`).join('')}<form id="newtag" class="row"><input name="tag" maxlength="24" required aria-label="A tag of your own" placeholder="A tag of your own" style="flex:1;width:auto"><button>Add</button></form></div>` : ''}
<h3>Where it lives</h3><p class="code">${esc(codeOf(b))}</p><p class="soft">${esc(place(b.shelf))}. ${esc(b.genre || '')}. ${b.no ? 'No. ' + esc(String(b.no).padStart(4, '0')) : 'Its number comes from the sheet'}.</p>
<h3>Something wrong?</h3><button type="button" data-do="edit">Change the details</button>`;
}
function form(b) {
  const x = b || { genre: 'Fantasy', state: 'Unread', shelf: '' };
  return `<form id="edit"><h2>${b ? 'Change the details' : 'Add a book'}</h2><label>Title<input name="title" required maxlength="200" value="${esc(x.title)}"></label><label>Author<input name="author" maxlength="200" value="${esc(x.author)}"></label>
<label>Series<input name="series" list="serieslist" maxlength="120" value="${esc(x.series)}" placeholder="Leave empty if it has none"></label><datalist id="serieslist">${seriesNames().map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
<div class="two"><label>Number in series<input name="num" type="number" min="0" step="any" value="${esc(x.num)}"></label><label>Shelf<select name="shelf">${options([['', 'No shelf yet'], ...shelfCodes().map((s) => [s, shortShelf(s)])], x.shelf || '')}</select></label></div>
<div class="two"><label>Genre<select name="genre">${options(Object.keys(GENRES).map((g) => [g, g]), x.genre)}</select></label>${b ? '' : `<label>Read it?<select name="state">${options(STATES.map((s) => [s, s]), x.state)}</select></label>`}</div>
<p class="soft" style="margin-top:12px">Shelf codes: B3 is the right cabinet, shelf 3, front row. B3B is the row behind it.</p><div class="row"><button class="main">${b ? 'Save' : 'Add to the library'}</button><button type="button" data-do="cancel">Cancel</button></div></form>`;
}
/* ---------- linking devices and backups ---------- */
let offered = null, showQr = false, saves = null, sure = '', lastSave = null;
/** The newest dated copy, by the date at the end of its name. */
const newest = (l) => { const at = (n) => n.match(/\d{4}-\d\d-\d\d( \d\d\.\d\d)?$/)?.[0] || ''; return l.filter(at).sort((a, b) => at(a) < at(b) ? 1 : -1)[0] || ''; };
const findLastSave = () => { if (link && !window.SEED) ask({ backups: 1 }).then((a) => { if (!a.backups) return; lastSave = newest(a.backups); if (route().view === 'dad' && !typing()) draw(); }).catch(() => {}); };
const clock = (t) => { const d = new Date(t), day = d.toDateString() === new Date().toDateString() ? 'today' : niceDate([d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')); return `${day} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; };
/** The link and its key travel after the #, which browsers never send to a server. */
const pairLink = () => `${location.href.split('#')[0]}#pair=${encodeURIComponent(link.url)}~${link.code}`;
function takeOffer() {
  if (!location.hash.startsWith('#pair=')) return;
  try { const [url, code] = location.hash.slice(6).split('~'); offered = /^[0-9a-f]{48}$/.test(code) ? { url: decodeURIComponent(url), code } : null; } catch { offered = null; }
  const bad = !offered;
  history.replaceState(null, '', '#dad');
  if (bad) say('That link is incomplete. Scan the code again.');
  else if (link && link.url === offered.url && link.code === offered.code) { offered = null; history.replaceState(null, '', '#shelves'); say('This device is already linked.'); }
}
function qrCode(text) { const q = qrcode(0, 'L'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true, alt: 'Code to scan with the other device' }); }
const saveName = (n) => {
  const [, hand, day, time] = /^Backup (by hand )?(\d{4}-\d\d-\d\d)(?: (.+))?$/.exec(n) || [];
  return !day ? 'Just before the last restore' : hand ? `${niceDate(day)} at ${time.replace('.', ':')}, saved by you` : `${niceDate(day)}, before that day's changes`;
};
const linked = () => `<div class="row"><button type="button" class="main" data-k="sync" data-do="syncnow">${icon('sync')}Sync now</button></div>
<h3>Add another device</h3>${showQr ? `<div class="qr">${qrCode(pairLink())}</div><ol><li>On the tablet or phone, open the camera and point it at this code.</li><li>Open the link in Chrome.</li><li>Tap "Link this device".</li></ol><p class="soft">Anyone with this code can open the library, so don't share a picture of it.</p><div class="row"><button type="button" data-k="copy" data-do="copylink">Copy the link instead</button><button type="button" data-k="qr" data-do="qr">Hide the code</button></div>` : '<p>Show a code here, then scan it with the tablet or phone.</p><div class="row"><button type="button" data-k="qr" data-do="qr">Show the code</button></div>'}
<h3>Backups</h3><p id="lastsave"><strong>Last backup: ${lastSave ? esc(saveName(lastSave)) : lastSave === '' ? 'none yet' : 'checking the sheet…'}</strong></p><p>The sheet saves a copy before the first change of each day, and keeps the last 14.</p><div class="row"><button type="button" data-k="backup" data-do="backup">Back up now</button>${saves ? '' : '<button type="button" data-k="saves" data-do="saves">Show the backups</button>'}</div>
${saves ? saves.length ? `<ul class="saves">${saves.map((n) => `<li><span>${esc(saveName(n))}</span>${sure === n ? `<div class="stack"><p><strong>Put the whole library back to this copy?</strong> Changes made since then will be undone on every device. The library as it is now is saved first, so you can come back.</p><div class="row"><button type="button" class="main holdit" data-k="yes" data-hold="restore" data-do="held" data-v="${esc(n)}"><span>Hold to restore</span></button><button type="button" data-k="no" data-do="sure" data-v="">Cancel</button></div></div>` : `<button type="button" data-k="r-${esc(n)}" data-do="sure" data-v="${esc(n)}">Restore</button>`}</li>`).join('')}</ul>` : '<p class="soft">No backups yet. The first is made with the first change.</p>' : ''}`;
/** Asks the sheet for something only it can do, and says so plainly when it can't. */
async function request(body, done) {
  try { const a = await ask(body); if (a.error) throw new Error(a.detail); done(a); draw(); }
  catch { say(navigator.onLine ? 'The sheet could not do that. Nothing has changed here. Try again in a minute.' : 'This needs the internet. Try again when you are online.'); }
}
async function restore(name) {
  await sync();
  if (queue.length || problem || busy) return say('Some changes are still waiting to be saved. Sync first, then restore.');
  await request({ restore: name, schema: SCHEMA }, (a) => { sure = ''; saves = null; undos = []; rev = a.rev; load(a.data); save(); say(`Restored: ${saveName(name)}.`); });
}

const offer = () => `<div class="panel stack"><h2>Link this device?</h2><p>The library will open here with all its books, and changes will be shared with the other devices.</p><p class="error" role="alert"></p><div class="row"><button type="button" class="main" data-k="link" data-do="linkit">Link this device</button><button type="button" data-do="nolink">Not now</button></div></div>`;
const dad = () => offered && !window.SEED ? offer() : `<div class="panel stack"><h2>For Dad</h2>${window.SEED ? `<p>This is the trial copy. It holds all ${books().length} books, so you can both try the app before it is set up on her devices. Nothing here reaches the Google Sheet.</p><p><button type="button" data-do="reset">Start the trial again</button></p>` : `
<p>${link ? `Connected. ${queue.length ? 'Some changes are still waiting to go.' : 'Everything is saved to the sheet.'}${lastSync ? ` Last synced ${clock(lastSync)}.` : ''}` : 'Paste the web app link from Apps Script. This device then holds the key to the library.'}</p>
${link ? linked() : ''}${link ? '<details><summary>Change the web app link</summary>' : ''}<form id="connect"><label>Web app link<input name="url" type="url" required autocomplete="off" value="${esc(link?.url)}" placeholder="https://script.google.com/macros/s/.../exec"></label><p class="error" role="alert"></p><div class="row"><button class="main">${link ? 'Connect again' : 'Connect'}</button></div></form>${link ? '</details>' : ''}`}
${db ? '<h3>Name of the library</h3><form id="rename" class="row"><input name="name" maxlength="40" required aria-label="Name of the library" value="' + esc(db.Settings.get('library_name')?.value) + '" style="flex:1;width:auto"><button>Save</button></form>' : ''}</div>`;

/* ---------- actions ---------- */
const go = (h) => { if (location.hash === '#' + h) draw(); else location.hash = h; };
const current = () => db.Books.get(route().id);
const toggle = (l, v) => l.includes(v) ? l.filter((x) => x !== v) : [...l, v];
function score(b, m, n, from = (val(b, m) ?? 0) * 10) {
  const k = m === 'rating' ? 'rating' : 'her_' + m, w = label(m);
  if (n === b[k]) n = null;
  change('Books', b.id, { [k]: n }, n == null ? `${w}: your score is taken back.` : `${w}: ${n} out of 10.`);
  document.querySelectorAll(`.bar[data-b="${CSS.escape(b.id)}"][data-m="${m}"] b`).forEach((el) => move(el, [{ width: from + '%' }, {}], { duration: 420 }));
}
function setFit(n) {
  const b = current(), at = Number($('[data-k=fit]').value), t0 = performance.now();
  if (b.fit !== n) change('Books', b.id, { fit: n }, n ? `${FITS[n - 1]}.` : 'Cleared.');
  const el = $('[data-k=fit]'), to = n ?? 3;
  el.value = to;
  if (at !== to && !still.matches) requestAnimationFrame(function glide(t) { const p = Math.min(1, Math.max(0, (t - t0) / 220)); if (el.isConnected) { el.value = to + (at - to) * (1 - p) ** 3; if (p < 1) requestAnimationFrame(glide); } });
}
function setTag(b, t) {
  const has = tagsOf(b).includes(t), add = split(b.tags_added), off = split(b.tags_removed);
  if (!has && tagsOf(b).length >= 5) return say('A book can have five tags. Take one off first.');
  if (has) change('Books', b.id, add.includes(t) && !split(b.tags).includes(t) ? { tags_added: add.filter((x) => x !== t).join(';') || null } : { tags_removed: [...new Set([...off, t])].join(';') }, `${t} taken off.`);
  else change('Books', b.id, split(b.tags).includes(t) ? { tags_removed: off.filter((x) => x !== t).join(';') || null } : { tags_added: [...add, t].join(';') }, `Tagged ${t}.`);
}
function showFirst() {
  flipped.clear();
  if (!active() || route().view !== 'shelves') return;
  const hit = (c, r) => [1, 2, 3, 4, 5].some((n) => onShelf(`${c}${n}-${r}`).some((b) => fits(b)));
  if (!hit(cab, back ? 'B' : 'F')) for (const [c, r] of [[cab, back ? 'F' : 'B'], ...CASES.flatMap((c) => [[c, 'F'], [c, 'B']])]) if (hit(c, r)) { cab = c; back = r === 'B'; break; }
  draw();
  for (const el of document.querySelectorAll('.books')) { const s = $('.spine:not(.dim)', el); if (s) el.scrollLeft = s.offsetLeft - el.offsetLeft - 60; }
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
/** Each time she reads a book is its own row, so a reread never loses an old date. */
const logOf = (b) => [...db.Reads.values()].filter((r) => r.book_id === b.id);
const finishes = (b) => logOf(b).filter((r) => r.finished).sort((a, c) => a.finished < c.finished ? 1 : -1);
/** Reads from before the log are only a number. A book ticked as Read with nothing else known counts as one. */
const earlier = (b, done = finishes(b).length) => b.before ?? (state(b) === 'Read' && !done ? 1 : 0);
const timesRead = (b) => { const n = finishes(b).length; return n + earlier(b, n); };
function stateRows(b, s) {
  // choosing an answer settles the question
  const q = 'Have you read this one?', asked = b.check?.includes(q) ? { check: b.check.replace(q, '').trim() || null } : {};
  const open = logOf(b).find((r) => r.started && !r.finished), id = open?.id || 'r' + crypto.randomUUID();
  if (s === 'Reading') return [['Books', b.id, { state: s, before: earlier(b), ...asked }], ['Reads', id, { book_id: b.id, started: today() }]];
  return [['Books', b.id, { state: s, ...asked }], ...(s === 'Read' && state(b) === 'Reading' ? [['Reads', id, { book_id: b.id, finished: today() }]] : [])];
}
const setState = (b, s, words) => changeAll(stateRows(b, s), words);
function setTimes(n) {
  const b = current(), done = finishes(b).length, v = Math.min(99, Math.max(done, Math.round(n) || 0));
  if (v !== timesRead(b)) change('Books', b.id, { before: v - done, ...(v && state(b) === 'Unread' ? { state: 'Read' } : {}) }, `Read ${times(v)}.`); else draw();
}
/* Motion runs after the drawing, so nothing ever waits for it. */
const still = matchMedia('(prefers-reduced-motion:reduce)');
const move = (el, frames, o) => { if (el && !still.matches) return el.animate(frames, { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)', ...o }); };
const slide = (d) => document.querySelectorAll('.books').forEach((el, i) => move(el, [{ opacity: 0, transform: `translateX(${24 * d}px)` }, {}], { delay: i * 30, fill: 'backwards' }));
function cheer() {
  if (still.matches) return;
  for (let i = 0; i < 26; i++) {
    const el = document.createElement('i'), a = Math.PI * (1.1 + .8 * Math.random()), r = 140 + 240 * Math.random();
    el.className = 'bit'; el.style.background = COLOURS[i % COLOURS.length]; document.body.append(el);
    el.animate([{ transform: 'none' }, { transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r}px) rotate(${r}deg)`, opacity: 1, offset: .5 }, { transform: `translate(${Math.cos(a) * r * 1.2}px,${Math.sin(a) * r + 220}px) rotate(${r * 2}deg)`, opacity: 0 }], { duration: 1300, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => el.remove();
  }
}
/* The theme belongs to the device, so the tablet can be Night while the laptop stays Lavender. */
const THEMES = ['Lavender', 'Mint', 'Peach', 'Sky', 'Night'];
const own = () => ({ h: 320, dark: false, ...store.get('mytheme') });
/** Her own colour, made lighter or darker until the words on it can be read. */
function ownColours({ h, dark }) {
  const lum = (l, sat) => { const f = (n) => { const k = (n + h / 30) % 12, c = l / 100 - sat / 100 * Math.min(l, 100 - l) / 100 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }; return .2126 * f(0) + .7152 * f(8) + .0722 * f(4); };
  let l = dark ? 68 : 52;
  if (dark) while (lum(l, 78) < .27) l++; else while (lum(l, 58) > .165) l--;
  return dark ? { main: `hsl(${h} 78% ${l}%)`, pale: `hsl(${h} 35% 27%)`, deep: `hsl(${h} 90% 95%)`, light: `hsl(${h} 38% 54%)` }
    : { main: `hsl(${h} 58% ${l}%)`, pale: `hsl(${h} 75% 89%)`, deep: `hsl(${h} 65% 20%)`, light: `hsl(${h} 62% 75%)` };
}
const css = (c) => Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';');
function wear(v) {
  const root = document.documentElement, mine = v === 'Own';
  root.dataset.theme = mine ? (own().dark ? 'Night' : THEMES[0]) : THEMES.includes(v) ? v : THEMES[0];
  root.style.cssText = mine ? css(ownColours(own())) : '';
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
}
function theme(v) {
  wear(v);
  const o = own(), mine = v === 'Own', t = document.documentElement.dataset.theme;
  $('#themelist').innerHTML = THEMES.map((x) => `<button type="button" data-k="th-${x}" data-do="theme" data-v="${x}" ${press(!mine && x === t)}><i data-theme="${x}"></i>${x}</button>`).join('')
    + `<button type="button" data-k="th-Own" data-do="theme" data-v="Own" ${press(mine)}><i data-theme="${o.dark ? 'Night' : THEMES[0]}" style="${css(ownColours(o))}"></i>My own</button>`
    + (mine ? `<label class="hue">Slide to a colour<input type="range" min="0" max="359" data-k="hue" value="${o.h}"></label><div class="group"><button type="button" data-k="own-light" data-do="owndark" data-v="" ${press(!o.dark)}>Light</button><button type="button" data-k="own-dark" data-do="owndark" data-v="1" ${press(o.dark)}>Dark</button></div>` : '');
}
/** The new colours spread out from the button that was tapped. */
function spread(from, apply) {
  const r = $(from).getBoundingClientRect(), x = r.left + 30, y = r.top + r.height / 2, done = () => { apply(); $(from)?.focus(); };
  if (!document.startViewTransition || still.matches) return done();
  document.startViewTransition(done).ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.3,.6,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
}
/** Turns shelves over like two-sided boards: the old face rolls away while the new one comes round with it. */
function turnRound(shelves) {
  const find = (s) => $(`.shelf[data-shelf="${s}"]`);
  const old = still.matches ? [] : shelves.map((s) => { const el = find(s); return el && [s, el.cloneNode(true), el.querySelector('.books').scrollLeft]; }).filter(Boolean);
  draw();
  old.forEach(([s, face, x], i) => {
    const now = find(s);
    if (!now) return;
    const d = now.classList.contains('behind') ? 1 : -1, o = { duration: 640, delay: (i % 5) * 55, easing: 'cubic-bezier(.45,.02,.2,1.04)', fill: 'backwards' };
    // seen for its own half of the turn only: browsers forget to hide the back of a box that scrolls
    const at = (deg, back, opacity, offset) => ({ opacity, offset, transform: `perspective(1300px) translateZ(${back}px) rotateX(${deg * d}deg)` });
    face.inert = true; face.classList.add('face'); face.removeAttribute('data-shelf');
    face.querySelectorAll('[data-k]').forEach((n) => n.removeAttribute('data-k'));
    Object.assign(face.style, { top: now.offsetTop + 'px', left: now.offsetLeft + 'px', width: now.offsetWidth + 'px', height: now.offsetHeight + 'px' });
    now.after(face); face.querySelector('.books').scrollLeft = x;
    now.classList.add('turning');
    move(now, [at(180, 0, 0, 0), at(90, -90, 0, .5), at(90, -90, 1, .5), at(0, 0, 1, 1)], o).onfinish = () => now.classList.remove('turning');
    move(face, [at(0, 0, 1, 0), at(-90, -90, 1, .5), at(-90, -90, 0, .5), at(-180, 0, 0, 1)], { ...o, fill: 'both' }).onfinish = () => face.remove();
  });
}
const DO = {
  theme: (v) => { store.set('theme', v); spread(`[data-k=th-${v}]`, () => theme(v)); },
  owndark: (v) => { store.set('mytheme', { ...own(), dark: !!v }); spread(`[data-k=own-${v ? 'dark' : 'light'}]`, () => theme('Own')); },
  tip: () => { store.set('tip', true); const a = move($('.tip'), [{}, { opacity: 0, transform: 'translateY(-12px)' }], { duration: 180 }); if (a) a.onfinish = draw; else draw(); },
  pickmode: () => { picked = picked ? null : new Set(); draw(); }, pick: (v) => { picked.has(v) ? picked.delete(v) : picked.add(v); draw(); },
  pickall: () => { const l = listed(); picked = new Set(picked.size === l.length ? [] : l.map((b) => b.id)); draw(); },
  pickstate: (v) => { const l = [...picked].map((id) => db.Books.get(id)); picked = null; changeAll(l.flatMap((b) => stateRows(b, v)), `${count(l.length)} marked as ${v.toLowerCase()}.`); },
  finish: (v) => { const b = db.Books.get(v), n = nextOf(b); setState(b, 'Read', n ? `Finished! Next is ${n.title}.` : 'Finished!'); cheer(); },
  open: (v) => go(`${route().view}/${encodeURIComponent(v)}`), close: () => { const id = route().id; editing = null; go(route().view); $(`[data-k="b-${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); },
  add: () => go('add'), cancel: () => { if (editing) { editing = null; draw(); } else go('shelves'); }, edit: () => { editing = route().id; draw(); $('#card').scrollTop = 0; $('#edit input').focus(); },
  undo: () => {
    const u = undos.pop();
    if (!u) return;
    // a field that something else has changed since then is left alone
    u.was.forEach(([t, id, old], i) => { const set = u.set[i][2], back = Object.fromEntries(Object.entries(old).filter(([f]) => (db[t].get(id)?.[f] ?? null) === (set[f] ?? null))); if (Object.keys(back).length) write(t, id, back); });
    say(`Undone: ${u.words}`, undos.length);
  },
  panel: () => { panel = !panel; draw(); if (panel) move($('section.filters'), [{ opacity: 0, transform: 'translateY(-8px)' }, {}]); }, clear: () => { f = blank(); $('#find').remove(); draw(); },
  cab: (v) => { const d = v > cab ? 1 : -1; cab = v; flipped.clear(); draw(); slide(d); }, back: (v) => { if (back === (v === 'B') && !flipped.size) return; const l = [...document.querySelectorAll('.shelf')].map((s) => s.dataset.shelf).filter((s) => (back !== flipped.has(s)) !== (v === 'B')); back = v === 'B'; flipped.clear(); turnRound(l); },
  fop: (v) => { f.m[v][0] = { min: 'max', max: 'is', is: 'min' }[f.m[v][0]]; draw(); showFirst(); },
  step: (v) => { stepping = true; history.replaceState(null, '', `#${route().view}/${encodeURIComponent(v)}`); arrive(); }, raise: () => sink(false), lower: () => sink(true),
  flip: (v) => { flipped.has(v) ? flipped.delete(v) : flipped.add(v); turnRound([v]); },
  seriesfind: (v) => { f = { ...blank(), series: v }; sort = 'series'; go('books'); },
  ftag: (v) => { f.tags = toggle(f.tags, v); draw(); }, any: (v) => { f.any = !!v; draw(); }, fstate: (v) => { f.states = toggle(f.states, v); draw(); }, fgenre: (v) => { f.genres = toggle(f.genres, v); draw(); },
  use: (v) => { f = { ...blank(), ...searches()[v] }; draw(); showFirst(); },
  state: (v) => { if (state(current()) !== v || current().check?.includes('Have you read')) setState(current(), v, `Marked as ${v.toLowerCase()}.`); },
  times: (v) => setTimes(timesRead(current()) + Number(v)), unlog: (v) => { const r = db.Reads.get(v); change('Reads', v, { started: null, finished: null }, `${niceDate(r.finished)} is off the log.`); },
  checked: () => change('Books', current().id, { check: null }, 'Checked.'),
  nofit: () => setFit(null), edittags: () => { editTags = !editTags; draw(); }, tag: (v) => setTag(current(), v),
  kindfind: (v) => { f = { ...blank(), kind: v }; go('shelves'); showFirst(); }, tagfind: (v) => { f = { ...blank(), tags: [v] }; go('shelves'); showFirst(); },
  syncnow: async () => { if (!navigator.onLine) return say('No internet. Your changes are safe here and will sync later.'); await sync(); say(problem || (queue.length ? 'Still sending. Give it a moment.' : 'Everything is up to date.')); },
  qr: () => { showQr = !showQr; draw(); }, copylink: async () => { try { await navigator.clipboard.writeText(pairLink()); say('Copied. Send it only to your own device.'); } catch { say('Copying is blocked here. Scan the code instead.'); } },
  saves: () => request({ backups: 1 }, (a) => { saves = a.backups; }), backup: () => request({ backup: 1 }, (a) => { saves = a.backups; lastSave = newest(saves); say('Backed up.'); }),
  sure: (v) => { sure = v; draw(); $('[data-k=yes]')?.focus(); }, restore,
  held: (v, e) => { if (!e.detail) DO.restore(v); else say('Keep holding until it fills.'); },
  home: () => { if (active()) DO.clear(); scrollTo(0, 0); },
  nolink: () => { offered = null; go('shelves'); },
  linkit: async () => {
    const btn = $('[data-k=link]'), o = offered; btn.disabled = true; btn.textContent = 'Linking…'; $('.panel').insertAdjacentHTML('afterend', `<div class="bones" aria-hidden="true">${`<div>${'<i></i>'.repeat(24)}</div>`.repeat(3)}</div>`);
    try { await connect(o.url, o.code); offered = null; go('shelves'); say(`Linked. ${books().length} books are here.`); }
    catch (x) { $('.bones')?.remove(); $('.error').textContent = x.message; btn.disabled = false; btn.textContent = 'Link this device'; }
  },
  reset: () => { queue = []; store.set('queue', []); load(window.SEED); save(); draw(); say('The trial copy is back to the start.'); }
};
/* Dragging along a meter fills it under her finger, and letting go settles on the nearest whole score. */
let drag = null, dragged = -1e9;
const scoreAt = (bar, e) => { const r = $('i', bar).getBoundingClientRect(), p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); return [p * 100, Math.max(1, Math.ceil(p * 10))]; };
document.addEventListener('pointerdown', (e) => { const bar = e.target.closest?.('.bar'); drag = bar && e.isPrimary && !e.button ? { bar, x: e.clientX } : null; });
document.addEventListener('pointermove', (e) => {
  if (!drag || !e.isPrimary || (!drag.on && Math.abs(e.clientX - drag.x) < 5)) return;
  if (!drag.on) { drag.on = true; drag.bar.setPointerCapture(e.pointerId); }
  const [p, n] = scoreAt(drag.bar, e), b = $('b', drag.bar);
  b.className = 'h'; b.style.width = p + '%'; if (drag.bar.dataset.f) $(`[data-k=op-${drag.bar.dataset.f}]`).textContent = SAID[f.m[drag.bar.dataset.f]?.[0] || 'min'](n); else ($('output', drag.bar) || drag.bar.nextElementSibling).textContent = n;
});
document.addEventListener('pointerup', (e) => {
  if (drag?.on && drag.bar.dataset.f) { const m = drag.bar.dataset.f, n = scoreAt(drag.bar, e)[1]; dragged = performance.now(); if (f.m[m]?.[1] === n) draw(); else want(m, n); }
  else if (drag?.on && drag.bar.isConnected) { const m = drag.bar.dataset.m, [p, n] = scoreAt(drag.bar, e), b = db.Books.get(drag.bar.dataset.b); dragged = performance.now(); if (n === (m === 'rating' ? b.rating : b['her_' + m])) draw(); else score(b, m, n, p); }
  drag = null;
});
document.addEventListener('pointercancel', () => { if (drag?.on) draw(); drag = null; });
/* The panel sinks to the floor when she scrolls down, opens a book or flicks it away, and grows back from its tab. */
let lastY = 0, sunk = !!store.get('sunk'), away = false, peek = false, peeking;
function floor() {
  const on = (sunk || away) && !peek, d = $('.dock'), tab = $('.tab');
  // the panel grows out of its tab, so it has to know how wide the tab is
  if (d && tab?.offsetWidth) d.parentElement.style.setProperty('--tab', tab.offsetWidth + 'px');
  document.body.classList.toggle('sunk', on);
  if (d) d.inert = on;
}
/* A mouse resting at the bottom of the window opens the panel for as long as it stays there. */
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || e.buttons) return;
  const d = $('.dock');
  if (peek) { if (!d || e.clientY < d.getBoundingClientRect().top - 24) { peek = false; floor(); } return; }
  const low = d && (sunk || away) && e.clientY > innerHeight - 22;
  if (!low) { clearTimeout(peeking); peeking = 0; } else if (!peeking) peeking = setTimeout(() => { peeking = 0; peek = true; floor(); }, 140);
});
document.documentElement.addEventListener('mouseleave', () => { clearTimeout(peeking); peeking = 0; if (peek) { peek = false; floor(); } });
function sink(on) { sunk = on; away = peek = false; store.set('sunk', on); lastY = scrollY; floor(); $(on ? '.tab' : '.dock .main')?.focus({ preventScroll: true }); }
addEventListener('scroll', () => { if (scrollY < 8) away = !!(route().id && db?.Books.get(route().id)); else if (scrollY > lastY + 24) away = true; else { if (scrollY < lastY) lastY = scrollY; return; } if (scrollY >= 8) lastY = scrollY; floor(); }, { passive: true });
/* Flicks: down on the panel sinks it, up on its tab raises it, sideways on a card turns to the next book. */
let flick = null;
document.addEventListener('pointerdown', (e) => {
  const on = e.pointerType !== 'mouse' && e.isPrimary && !e.target.closest?.('.bar,input,select') && e.target.closest?.('#card,section.now,.tab');
  flick = on ? { on, x: e.clientX, y: e.clientY } : null;
});
document.addEventListener('pointerup', (e) => {
  if (!flick) return;
  const { on, x, y } = flick, dx = e.clientX - x, dy = e.clientY - y; flick = null;
  if (on.id === 'card') { if (Math.abs(dx) > 70 && Math.abs(dy) < 50) $(`[data-k=step-${dx < 0 ? 'next' : 'prev'}]:not(:disabled)`)?.click(); }
  else if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) sink(dy > 0);
});
document.addEventListener('pointercancel', () => { flick = null; });
/* Hold to confirm, for the one thing that changes every device at once. A keyboard press counts as it is. */
let sureT;
const unhold = () => { clearTimeout(sureT); $('.holdit.on')?.classList.remove('on'); };
document.addEventListener('pointerdown', (e) => { const b = e.target.closest?.('.holdit'); if (b && !e.button) { b.classList.add('on'); sureT = setTimeout(() => { unhold(); navigator.vibrate?.(20); DO[b.dataset.hold](b.dataset.v); }, 900); } });
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, unhold);
/* Holding a shelf turns it round. Moving the finger means scrolling, so that cancels it. */
let hold = null, swallow = false;
const letGo = () => { if (hold) { clearTimeout(hold.t); hold.el.classList.remove('holding'); hold = null; } };
document.addEventListener('pointerdown', (e) => {
  letGo(); swallow = false;
  const el = e.target.closest?.('.shelf');
  if (!el || !e.isPrimary || e.button) return;
  if (e.target.matches('.books') && e.offsetY >= e.target.clientHeight) return; // that is the scroll bar
  el.classList.add('holding');
  hold = { el, x: e.clientX, y: e.clientY, t: setTimeout(() => { swallow = true; letGo(); navigator.vibrate?.(12); DO.flip(el.dataset.shelf); }, 400) };
});
document.addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) letGo(); });
document.addEventListener('pointercancel', letGo);
// the release after a hold must not also open the book under the finger
document.addEventListener('pointerup', () => { letGo(); if (swallow) setTimeout(() => { swallow = false; }, 60); });
document.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('.shelf,.holdit') && e.pointerType !== 'mouse') e.preventDefault(); });
document.addEventListener('click', (e) => {
  // tapping the middle of an unset slider moves nothing, so only a click tells us
  if (e.target.dataset.k === 'fit') return setFit(Math.round(e.target.value));
  const bar = e.target.closest('.bar');
  if (bar) { if (performance.now() - dragged > 80) bar.dataset.f ? want(bar.dataset.f, scoreAt(bar, e)[1]) : score(db.Books.get(bar.dataset.b), bar.dataset.m, scoreAt(bar, e)[1]); return; }
  const b = e.target.closest('[data-do]');
  if (b) DO[b.dataset.do](b.dataset.v, e);
});
document.addEventListener('input', (e) => {
  const { in: k } = e.target.dataset, v = e.target.value;
  if (e.target.dataset.k === 'fit') { e.target.classList.remove('unset'); $('.fit p').innerHTML = `<strong>${FITS[Math.round(v) - 1]}</strong>`; }
  if (e.target.dataset.k === 'hue') { store.set('mytheme', { ...own(), h: Number(v) }); wear('Own'); $('[data-k=th-Own] i').style.cssText = css(ownColours(own())); }
  if (!k) return;
  if (k === 'sort') sort = v; else f[k] = v;
  if (k === 'sort') draw(); else { draw(); showFirst(); }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.k === 'fit') return setFit(Math.round(e.target.value));
  if (e.target.dataset.k === 'p-move') { const s = e.target.value, l = [...picked]; if (s) { picked = null; changeAll(l.map((id) => ['Books', id, { shelf: s }]), `${count(l.length)} moved to ${shortShelf(s)}.`); } return; }
  if (e.target.dataset.k === 'times') return setTimes(Number(e.target.value));
  // a book in a known series takes that series' genre
  if (e.target.name === 'series' && e.target.form?.id === 'edit') { const s = books().find((b) => b.series === e.target.value.trim()); if (s) { e.target.form.genre.value = s.genre; if (!editing && s.shelf && !e.target.form.shelf.value) e.target.form.shelf.value = s.shelf; if (!e.target.form.author.value) e.target.form.author.value = s.author || ''; } }
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.matches?.('input,textarea') && undos.length) { e.preventDefault(); return DO.undo(); }
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  const bar = e.target.closest?.('.bar'), sp = e.target.closest?.('.spine');
  if (step && e.target.dataset?.k === 'fit') { e.preventDefault(); return setFit(Math.min(5, Math.max(1, (current().fit ?? 3) + step))); }
  if (bar?.dataset.f && step) { e.preventDefault(); const m = bar.dataset.f; return want(m, Math.min(10, (f.m[m]?.[1] ?? 0) + step)); }
  if (bar && !bar.dataset.f && (step || e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault(); const b = db.Books.get(bar.dataset.b), m = bar.dataset.m, k = m === 'rating' ? 'rating' : 'her_' + m;
    if (!step) { if (b[k] != null) score(b, m, b[k]); return; }
    const n = Math.min(10, Math.max(0, (val(b, m) ?? 0) + step)); if (n !== b[k]) score(b, m, n);
  } else if (sp && step) { e.preventDefault(); const n = step > 0 ? sp.nextElementSibling : sp.previousElementSibling; if (n) { sp.tabIndex = -1; n.tabIndex = 0; n.focus(); } }
  else if (e.key === 'Escape' && picked) DO.pickmode();
  else if (e.key === 'Escape' && route().id && !editing) DO.close();
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = e.target, d = Object.fromEntries([...new FormData(t)].map(([k, v]) => [k, String(v).trim()]));
  if (t.id === 'edit') {
    if (!d.title) return t.title.focus();
    const v = { ...d, author: d.author || null, series: d.series || null, shelf: d.shelf || null, num: d.num === '' ? null : Number(d.num) };
    if (editing) { const b = current(), diff = Object.fromEntries(Object.entries(v).filter(([k, x]) => (b[k] ?? null) !== x)); editing = null; if (Object.keys(diff).length) change('Books', b.id, diff, 'Details saved.'); else draw(); }
    else { const id = 'n' + crypto.randomUUID(); change('Books', id, { ...v, status: 'On shelf' }); if (/^[AB]/.test(v.shelf || '')) { cab = v.shelf[0]; back = v.shelf[3] === 'B'; flipped.clear(); } f = blank(); say(`${v.title} is in the library.`); go('shelves/' + id); $(`[data-k="b-${id}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  } else if (t.id === 'newtag') {
    const tag = d.tag.replace(/;/g, ' ').trim(), own = ownTags(), known = [...Object.values(TAGS).flat(), ...own].find((x) => plain(x) === plain(tag));
    if (!tag) return;
    if (!known && own.length >= 10) return say('You have ten tags of your own already. Take one off every book to free it.');
    if (known && tagsOf(current()).includes(known)) return say(`It already has ${known}.`);
    setTag(current(), known || tag);
  } else if (t.id === 'savesearch') { change('Settings', 'searches', { value: JSON.stringify({ ...searches(), [d.name]: f }) }); say(`Saved as ${d.name}.`); }
  else if (t.id === 'rename') { change('Settings', 'library_name', { value: d.name }, 'Name saved.'); }
  else if (t.id === 'connect') {
    const btn = $('button.main', t), err = $('.error', t); btn.disabled = true; btn.textContent = 'Connecting…'; err.textContent = '';
    try { await connect(d.url); document.activeElement.blur(); go('shelves'); say(`Connected. ${books().length} books are here.`); }
    catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Connect'; }
  }
});
/** Turns the bookcase to the shelf an opened book stands on. */
function turnTo(b) {
  const [c, n, , r] = b.shelf || '';
  if (!CASES.includes(c)) return;
  cab = c;
  if ((back !== flipped.has(c + n)) !== (r === 'B')) flipped.has(c + n) ? flipped.delete(c + n) : flipped.add(c + n);
  return () => { const el = $(`.spine[data-k="b-${CSS.escape(b.id)}"]`), row = el?.parentElement; if (!row) return; const x = el.offsetLeft - row.offsetLeft; if (x < row.scrollLeft + 20 || x > row.scrollLeft + row.clientWidth - 70) row.scrollLeft = x - row.clientWidth / 2; const y = el.getBoundingClientRect(); const over = y.top < 0 ? y.top - 30 : Math.max(0, y.bottom - innerHeight + 24); if (over) scrollBy({ top: over, behavior: still.matches ? 'auto' : 'smooth' }); };
}
function arrive() {
  takeOffer(); editTags = false; if (editing !== route().id) editing = null;
  if (route().view !== 'books') picked = null;
  if (route().view === 'dad') findLastSave();
  if (route().view === 'add') { $('#main').innerHTML = ''; draw(); $('#edit input')?.focus(); return; }
  const b = db && route().view === 'shelves' && db.Books.get(route().id), show = b ? turnTo(b) : null;
  if (route().id) away = true;
  draw(); show?.();
}
addEventListener('hashchange', arrive);
addEventListener('online', sync); addEventListener('offline', status);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
addEventListener('storage', (e) => { if (e.key === 'library.data' && db) { queue = store.get('queue') || []; rev = store.get('rev'); load(store.get('data')); draw(); } });
setInterval(() => { if (!document.hidden && navigator.onLine) sync(); }, 60000);

// the trial copy never empties its queue, so her changes go back on top of newer data
const kept = window.SEED || store.get('data');
if (kept) load(kept);
takeOffer();
if (db && (route().id || route().view === 'dad')) arrive(); else draw();
sync();
if (!window.SEED && 'serviceWorker' in navigator) {
  // a new version takes over by itself, unless she is in the middle of typing; everything else is already saved
  const updating = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating && !typing() && !editing && route().view !== 'add') location.reload(); });
  navigator.serviceWorker.register('sw.js').then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
}
navigator.storage?.persist?.();
theme(store.get('theme'));
