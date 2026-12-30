'use strict';
const METERS = [['funny', 'Funny', 'Does it make you laugh?'], ['adventure', 'Adventure', 'Is there a quest, a journey or a big challenge?'], ['mystery', 'Mystery', 'Is there a secret or a puzzle to work out?'], ['thriller', 'Page-turner', 'Is it hard to stop at the end of a chapter?'], ['magic', 'Magic, myth', 'How much magic, or gods and legends?'], ['characters', 'Characters', 'Do they feel like real people to you?']];
/* Each genre and the symbol a new series starts with. */
const GENRES = { 'Fantasy': 'wand', 'Adventure and mystery': 'compass', 'Graphic novel or comic': 'bolt', 'Classic': 'book', 'Myth and epic': 'temple', 'Humour': 'laugh', 'Real life': 'heart', 'Non-fiction': 'bulb', 'Picture book': 'rainbow' };
const COLOURS = ['#f9c9d9', '#bfe3cd', '#fae0a3', '#cfe0a0', '#fbcfae', '#c0e2f5', '#f7b9ae', '#a9c9e8', '#d4c6f7', '#a8dcd5', '#e9dcc6'];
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

/** Scores and colours go into the page as they are, so only numbers get in, whatever the sheet says. */
const NUMBER = /^(days|pages|(her_)?(funny|adventure|mystery|thriller|magic|characters)|before|fit|colour|rating|guess|match)$/;
const checked = (f, v) => !NUMBER.test(f) || v == null ? v : v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
function load(data) {
  db = {}; heads = {};
  for (const [name, t] of Object.entries(data)) {
    heads[name] = t.h;
    db[name] = new Map(t.r.map((r) => { const o = Object.fromEntries(t.h.map((h, i) => [h, checked(h, r[i] ?? null)])); return [String(o.id), o]; }));
  }
  // what the sheet has not added yet is still kept here
  for (const [name, cols] of Object.entries(SCHEMA)) { heads[name] = [...new Set([...(heads[name] || ['id']), ...cols])]; db[name] ||= new Map(); }
  for (const c of queue) put(c);
}
function put(c) {
  const t = db[c.t];
  if (!t) return;
  if (!t.has(c.id)) t.set(c.id, { id: c.id });
  t.get(c.id)[c.f] = checked(c.f, c.v);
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
  const old = db[rows[0][0]].get(rows[0][1]), before = rows.some(([t, , x]) => t === 'Reads' || t === 'Books' && 'state' in x) && tally();
  const was = rows.map(([t, id, fields]) => [t, id, Object.fromEntries(Object.keys(fields).map((f) => [f, db[t].get(id)?.[f] ?? null]))]);
  for (const r of rows) write(...r, true);
  if (before) for (const r of badgeRows(before, was, rows)) { rows = [...rows, r]; const b = db.Badges.get(r[1]); was.push([r[0], r[1], { name: b?.name ?? null, kind: b?.kind ?? null, got: b?.got ?? null, book: b?.book ?? null }]); write(...r, true); }
  save(); draw(); syncSoon();
  if (words && old) undos = [...undos, { words, was, set: rows }].slice(-20);
  if (words) say(words, !!old);
  if (before) celebrate(before, rows);
}
function write(t, id, fields, quiet) {
  const at = Date.now();
  for (const [f, v] of Object.entries(fields)) {
    const c = { t, id, f, v, at };
    queue = queue.filter((q) => !(q.t === t && q.id === id && q.f === f));
    queue.push(c); put(c);
  }
  if (quiet) return;
  save(); draw(); syncSoon();
}
let toastTimer;
function say(words, canUndo) {
  clearTimeout(toastTimer);
  $('#toast').innerHTML = `<span>${esc(words)}</span>${canUndo ? `<button type="button" data-do="undo">${words.startsWith('Undone') ? 'Undo one more' : 'Undo'}</button>` : ''}`;
  const last = undos.at(-1), b = $('#undobtn'); b.hidden = !last; b.title = last ? `Undo: ${last.words}` : ''; b.setAttribute('aria-label', b.title || 'Undo');
  const mine = toastTimer = setTimeout(() => {
    const clear = () => { if (toastTimer === mine) $('#toast').innerHTML = ''; }, all = [...$('#toast').children].map((n) => move(n, [{}, { opacity: 0 }], { duration: 180, fill: 'forwards' })).filter(Boolean);
    move($('#toast'), [{}, { opacity: 0 }], { duration: 180 }); all.length ? all[0].onfinish = clear : clear();
  }, 7000);
}

/* ---------- the sheet ---------- */
let timer, busy = false, problem = '', stale = false;
const typing = () => !!document.activeElement?.matches('input:not([type=search]),textarea') || !!$('#addscores textarea')?.value;
document.addEventListener('focusout', () => setTimeout(() => { if (stale && !typing()) { stale = false; draw(); } }));
const syncSoon = () => { clearTimeout(timer); timer = setTimeout(sync, 1200); status(); };
/** Tables and columns the app needs. The sheet adds any that are missing, so its script never has to change. */
const SCHEMA = { Books: ['before', 'fit', 'symbol', 'colour', 'isbn', 'pages', 'blurb', 'year', 'stars_apple', 'votes_apple', 'stars_open', 'votes_open', 'looked'], Reads: ['book_id', 'started', 'finished', 'felt'], Series: ['code', 'symbol', 'colour', 'badge', 'size', 'track'], Gaps: ['series', 'num', 'title', 'soon', 'state'], Days: ['read'], Trips: ['name', 'days', 'leaves', 'books', 'packed', 'stage', 'home', 'done'], Quotes: ['book_id', 'text', 'page', 'why', 'state', 'added', 'src', 'fave', 'pin'], Badges: ['name', 'kind', 'got', 'book'], Wishlist: ['title', 'author', 'type', 'status', 'notes', 'match', 'ideal_age', 'funny', 'adventure', 'mystery', 'thriller', 'magic', 'characters', 'tags', 'want', 'cover', 'books'] };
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
  const sent = queue.slice(0, 1000); // a big batch goes in several trips, so the sheet has time to write each one
  try {
    const a = await ask({ rev, changes: sent, schema: SCHEMA });
    if (a.error) problem = a.error === 'code' ? 'This device is locked out. Link it again from a device that still works.' : 'The sheet had a problem. Your changes are safe here.';
    else {
      problem = '';
      queue = queue.filter((q) => !sent.includes(q));
      rev = a.rev;
      if (a.data) load(a.data);
      clearOldThriller(); found();
      save(); store.set('synced', lastSync = Date.now());
      if (typing() || grab || drag || gliding) stale = true; else draw(); // never redraw under her hand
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
  $('#sync').classList.toggle('brief', !window.SEED && !problem && navigator.onLine); // gone in a moment, so small screens skip it and nothing jumps
  if ($('#sync').textContent !== s) $('#sync').textContent = s;
  showJobs();
}
/** Everything that takes a while, on one strip at the top of every page. */
let mostWaiting = 0;
function jobs() {
  mostWaiting = queue.length ? Math.max(mostWaiting, queue.length) : 0;
  return [dig?.on && ['Book details', dig, 'collect'], quest?.on && ['Famous quotes', quest, 'seek'], hunt?.busy && [`Covers, ${hunt.code.slice(0, 2)} ${hunt.code[3] === 'B' ? 'back' : 'front'}`, hunt, 'coverstop'], scout?.on && ['Wishlist covers', scout, 'wishcovers'], waitFor && [waitFor, {}],
    mostWaiting > 200 && !window.SEED && link && ['Saving to the sheet', { n: mostWaiting - queue.length, of: mostWaiting }]].filter(Boolean);
}
let waitFor = ''; // something only the sheet can do, with no steps to count
const minutes = (j) => { if (!j.t0 || !(j.n > 4) || j.n >= j.of) return ''; const m = (Date.now() - j.t0) / j.n * (j.of - j.n) / 6e4; return m < 1 ? ', under a minute left' : `, about ${Math.round(m)} ${Math.round(m) === 1 ? 'minute' : 'minutes'} left`; };
let freshPage = false; // a new version came while something was running, so it waits for the end
function showJobs() {
  const l = jobs(), el = $('#jobs');
  put2('#jobs', l.map(([w, j, stop]) => { const part = j.of ? Math.min(100, Math.round((j.n || 0) / j.of * 100)) : 0; return `<div class="job${j.of ? '' : ' unsure'}"><span><strong>${esc(w)}</strong> ${j.of ? `${j.n || 0} of ${j.of}${minutes(j)}` : stop ? 'getting ready' : 'one moment'}</span><div class="fill" role="progressbar" aria-label="${esc(w)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${part}"><i style="width:${part}%"></i></div>${stop ? `<button type="button" class="plain" data-k="stop-${stop}" data-do="${stop}">Stop</button>` : ''}</div>`; }).join(''));
  el.hidden = !l.length;
  if (freshPage && !l.length && !typing()) location.reload();
}
async function connect(url, code) {
  const to = { url: url.trim(), code: code || link?.code || Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('') };
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(to.url) && !window.TEST_LINK) throw new Error('That is not the web app link. It starts with https://script.google.com/macros/s/ and ends with /exec.');
  let a;
  waitFor = 'Opening the library'; showJobs();
  try { a = await ask({ schema: SCHEMA }, to); } catch { throw new Error('No answer from that link. Check that "Who has access" is set to Anyone, then try again.'); } finally { waitFor = ''; showJobs(); }
  if (a.error === 'code') throw new Error('Another device already holds the key to this library. On that device, open For Dad and tap "Add another device".');
  if (a.error || !a.data) throw new Error('The script answered, but could not read the sheet. ' + (a.detail || ''));
  link = to; rev = a.rev; problem = ''; store.set('link', link);
  load(a.data); found(); save();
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
const paint = (b) => `--g:var(--c${lookOf(b).colour ?? [...String(b.series || b.title)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % COLOURS.length, 7)})`;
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
const blank = () => ({ q: '', m: {}, tags: [], any: false, genres: [], states: [], series: '', shelf: '', kind: '', fresh: '' });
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
  if (x.fresh && !untried(x.fresh).has(b.id)) return false;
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
const route = () => { const [v, id] = location.hash.slice(1).split('/'); return { view: ['shelves', 'books', 'trophies', 'quotes', 'next', 'wishlist', 'dad', 'covers', 'add', 'trips', 'year', 'wall', 'series', 'charts'].includes(v) ? v : 'shelves', id: id ? decodeURIComponent(id) : '' }; };
const options = (list, now) => list.map(([v, w]) => `<option value="${esc(v)}"${String(now) === String(v) ? ' selected' : ''}>${esc(w)}</option>`).join('');
const press = (on) => `aria-pressed="${!!on}"`;

/** Makes `old` look like `now` by changing only what differs, so the bookcase itself is never painted twice. */
function patch(old, now) {
  if (old.isEqualNode(now)) return;
  if (old.nodeType !== now.nodeType || old.nodeName !== now.nodeName || old.nodeName === 'IMG') return old.replaceWith(now);
  if (old.nodeType !== 1) { old.nodeValue = now.nodeValue; return; }
  for (const { name } of [...old.attributes]) if (!now.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of now.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  const a = [...old.childNodes], b = [...now.childNodes];
  if (a.length === b.length) a.forEach((n, i) => patch(n, b[i]));
  else { a.forEach((n, i) => { if (b[i]) patch(n, b[i]); else n.remove(); }); old.append(...b.slice(a.length)); }
}
function put2(sel, html) { const old = $(sel), now = old.cloneNode(false); now.innerHTML = html; patch(old, now); }
function draw() {
  tell(null); putBack(true);
  const r = route(), a = document.activeElement, keep = a?.dataset?.k, at = a?.selectionStart;
  document.querySelectorAll('.leaving').forEach((n) => n.remove());
  const scrolls = [...document.querySelectorAll('.books')].map((el) => [el.dataset.code, el.scrollLeft]);
  for (const n of document.querySelectorAll('nav a,#dadlink,#ranklink,#chartlink')) n.toggleAttribute('aria-current', n.hash === '#' + ({ wall: 'shelves', series: 'wishlist' }[r.view] || r.view));
  $('header .main').hidden = !db;
  if (!db && r.view !== 'dad') $('#main').innerHTML = welcome();
  else if (r.view === 'covers') $('#main').innerHTML = covers();
  else if (r.view === 'next') $('#main').innerHTML = nextRead();
  else if (r.view === 'wishlist') $('#main').innerHTML = wishlist();
  else if (r.view === 'quotes') $('#main').innerHTML = quotes();
  else if (r.view === 'trophies') $('#main').innerHTML = trophies();
  else if (r.view === 'wall') $('#main').innerHTML = wallPage();
  else if (r.view === 'charts') $('#main').innerHTML = chartsPage();
  else if (r.view === 'series') $('#main').innerHTML = seriesPage();
  else if (r.view === 'trips') $('#main').innerHTML = trips();
  else if (r.view === 'year') $('#main').innerHTML = yearPage();
  else if (r.view === 'dad') { if (!a?.closest?.('#connect')) $('#main').innerHTML = dad(); }
  else if (r.view === 'add') { if (!$('#edit')) $('#main').innerHTML = `<div class="panel">${form(null)}</div>`; }
  else {
    // the search box is left alone while she types, or phone keyboards lose their place
    if (!$('#find')) $('#main').innerHTML = `<div id="find">${findBar()}</div><div id="filters"></div><div id="view"></div><div id="now"></div>`;
    else if (a?.dataset?.k !== 'q') { put2('#find', findBar()); $('#find input').value = f.q; }
    put2('#now', r.view === 'shelves' && !active() && !panel ? now() : '');
    $('#filters').innerHTML = tools(); put2('#view', r.view === 'books' ? list() : shelves());
  }
  const name = db?.Settings.get('library_name')?.value || 'Her Library';
  $('#name').hash = store.get('opens') === 'wall' ? 'wall' : 'shelves'; $('#name').textContent = name; document.title = name;
  if (db) { const w = RANKS[step(tally().n, RANKS)]?.[1] || 'Trophies', el = $('#ranklink'); el.hidden = $('#chartlink').hidden = false; el.setAttribute('aria-label', `Trophies. Your rank: ${w}`); $('span', el).textContent = w; }
  for (const el of document.querySelectorAll('.books[data-code]')) { const x = scrolls.find(([code]) => code === el.dataset.code)?.[1] || 0; if (el.scrollLeft !== x) el.scrollLeft = x; }
  drawCard(r);
  if (keep) { const el = $(`[data-k="${CSS.escape(keep)}"]`); if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (at != null && el.type === 'search') el.setSelectionRange(at, at); } }
  floor(); rails(); status(); LINES.draw();
}
const welcome = () => `<div class="panel stack"><h2>This library is empty</h2><p>Connect it to the Google Sheet and the books appear here. It takes one link, pasted once.</p><p><a href="#dad">Connect the library</a></p></div>`;

const findBar = () => `<div class="tools"><label class="find">${icon('search')}<input aria-label="Find" type="search" data-k="q" data-in="q" value="${esc(f.q)}" placeholder="Search books"></label>
<button type="button" data-k="panel" data-do="panel" aria-expanded="${panel}">${icon('sliders')}Filters</button><button type="button" class="towall" data-k="front" data-do="front" data-v="wall" aria-label="Quote wall">${icon('pinned')}<span>Quote wall</span></button></div>`;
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
/** Little drawings for the choices: which cabinet, and which row of it. */
const PICS = Object.fromEntries(Object.entries({
  cabA: '<path d="M1 1h12v18H1z"/><path d="M18 2h10v16H18zM18 7.3h10M18 12.6h10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 7h7M3.5 12.6h7" stroke="var(--bg)" stroke-width="1.8"/>',
  cabB: '<path d="M17 1h12v18H17z"/><path d="M2 2h10v16H2zM2 7.3h10M2 12.6h10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M19.5 7h7M19.5 12.6h7" stroke="var(--bg)" stroke-width="1.8"/>',
  backF: '<path d="M6.8 1.8h4v7M12.8 1.8h4v7M18.8 1.8h4v7M6.8 9V1.8M22.8 1.8h4V13" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".55"/><path d="M2 7h4.6v12H2zM7.8 9h4.6v10H7.8zM13.6 7h4.6v12h-4.6zM19.4 8h4.6v11h-4.6z"/>',
  backB: '<path d="M6 1h4.4v10H6zM11.6 2.4H16V11h-4.4zM17.2 1h4.4v10h-4.4zM22.8 2h4.4v11h-4.4z"/><path d="M2.8 8.8h4v9.4h-4zM8.8 8.8h4v9.4h-4zM14.8 8.8h4v9.4h-4zM20.8 8.8h4v9.4h-4z" fill="var(--bg)" stroke="currentColor" stroke-width="1.6" opacity=".75"/>'
}).map(([k, d]) => [k, `<svg class="pic" viewBox="0 0 30 20" fill="currentColor" aria-hidden="true">${d}</svg>`]));
function shelves() {
  const on = active(), sel = route().id, seg = (k, now, list) => `<div class="group" role="group">${list.map(([v, w]) => `<button type="button" data-k="${k}${v}" data-do="${k}" data-v="${v}" ${press(now === v)}>${PICS[k + v]}${w}</button>`).join('')}</div>`;
  const hits = (c, r) => on ? books().filter((b) => fits(b) && String(b.shelf).startsWith(c) && (!r || b.shelf.endsWith(r))).length : 0;
  const tag = (w, n) => on ? `${w} (${n})` : w, row = back ? 'B' : 'F', show = wide.matches ? CASES : [cab], rows = (r) => show.reduce((n, c) => n + hits(c, r), 0), every = books();
  const spine = (b, i) => { const words = spineWords(b, every); return `<button type="button" class="spine ${state(b)}${words.length > 11 ? ' long' : ''}${on && !fits(b) ? ' dim' : ''}${timesRead(b) > 2 ? ' loved' : ''}" style="${paint(b)};height:${86 + (String(b.series || b.title).length * 5) % 15}%" data-k="b-${esc(b.id)}" data-do="open" data-v="${esc(b.id)}" tabindex="${i ? -1 : 0}"${b.id === sel ? ' aria-current="true"' : ''} aria-label="${esc(b.title)}, ${state(b).toLowerCase()}${timesRead(b) > 2 ? `, read ${times(timesRead(b))}` : ''}">${icon(symbol(b))}<span>${esc(words)}</span><em>${esc(b.num)}</em></button>`; };
  const tip = store.get('tip') ? feltStrip() || quoteStrip() : `<div class="tip"><div><p><strong>Hold a shelf</strong> for a moment, or tap its name, to see the row behind it.</p><div class="legend"><span><i></i>Read</span><span><i class="r"></i>Reading now</span><span><i class="u"></i>Not read yet</span></div></div><button type="button" class="main" data-k="tip" data-do="tip">Got it</button></div>`;
  return `<section aria-label="Bookcase">${tip}<div class="tools">${wide.matches ? '' : seg('cab', cab, CASES.map((c) => [c, tag(PLACES[c], hits(c))]))}${seg('back', row, [['F', tag('Front row', rows('F'))], ['B', tag('Behind it', rows('B'))]])}</div>
<div class="cases${wide.matches ? ' two-up' : ''}">${show.map((c) => `<div>${wide.matches ? `<h2>${tag(PLACES[c], hits(c))}</h2>` : ''}<div class="case"><i class="crown"></i>${[1, 2, 3, 4, 5].map((n) => { const s = c + n, behind = back !== flipped.has(s), code = `${s}-${behind ? 'B' : 'F'}`, l = onShelf(code); return `<div class="shelf${behind ? ' behind' : ''}" data-shelf="${s}"><i class="wall"></i><i class="lamps"></i><button type="button" class="lab" data-k="flip-${s}" data-do="flip" data-v="${s}" aria-label="Shelf ${s}, ${behind ? 'back' : 'front'} row. Show the ${behind ? 'front' : 'back'} row">${s}<small>${behind ? 'back' : 'front'}</small></button><div class="books" data-code="${code}" role="group" aria-label="${place(code)}">${l.map(spine).join('') || '<p class="none">Nothing listed here yet.</p>'}</div><i class="shine"></i><div class="rail" aria-hidden="true" hidden><i></i></div></div>`; }).join('')}</div></div>`).join('')}</div>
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
    return `<section class="now" aria-label="Reading now"><button type="button" class="cover" style="${paint(b)}" data-k="now-${esc(b.id)}" data-do="open" data-v="${esc(b.id)}" aria-label="Open ${esc(b.title)}">${icon(symbol(b))}<span>${esc(b.title)}</span>${front(b)}</button>
<div class="playing"><h2>Reading now</h2><button type="button" class="today" data-k="today-${esc(b.id)}" data-do="day" data-v="${today()}" ${press(readDays().has(today()))} aria-label="I read today">${icon('flame')}<span>${readDays().has(today()) ? `${streak()} ${streak() === 1 ? 'day' : 'days'}` : 'Read today?'}</span></button><p><strong>${esc(b.title)}</strong></p><p class="soft">${esc([b.series && b.series + (b.num != null ? ' ' + b.num : ''), b.author].filter(Boolean).join(', '))}</p><div class="row"><button type="button" class="main" data-k="fin-${esc(b.id)}" data-do="finish" data-v="${esc(b.id)}">${icon('check')}I finished it</button>${row.length > 1 ? `<button type="button" class="plain" data-k="all-${esc(b.id)}" data-do="seriesfind" data-v="${esc(b.series)}">${row.length < 8 ? `<span class="dots" aria-hidden="true">${row.map((x) => `<i class="${state(x)}"></i>`).join('')}</span>` : ''}<span class="words">${row.filter((x) => state(x) === 'Read').length} of ${row.length} read</span></button>` : ''}</div></div>
<div class="rates" role="group" aria-label="What it's like">${miniBar(b, 'rating', 'Overall', LIKED)}${METERS.map(([m, w, ask]) => miniBar(b, m, w, ask)).join('')}</div>
<button type="button" class="lower" data-k="lower-${esc(b.id)}" data-do="lower" aria-label="Put this panel away">${icon('down')}</button>
<div class="next"><h2>Next${gap ? `<span>: ${esc(gap)}</span>` : ''}</h2>${n ? `<div class="queue">${queue.map((x) => `<button type="button" class="cover small ${state(x)}" style="${paint(x)}" data-k="nx-${esc(x.id)}" data-do="open" data-v="${esc(x.id)}" aria-label="${esc(x.num)}. ${esc(x.title)}, shelf ${esc(shortShelf(x.shelf))}" title="${esc(x.title)}"><b>${esc(x.num)}</b><span>${esc(spineWords(x, row))}</span>${front(x)}</button>`).join('')}</div>` : `<p class="soft">${b.series ? 'Last one on your shelves' : 'Stands on its own'}</p>`}</div></section>`;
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
  const flying = carry; carry = null;
  if (!b) { flying?.tome.remove(); el.hidden = true; el.innerHTML = ''; lastCard = ''; return; }
  if (editing === b.id) { if (!$('#edit', el)) el.innerHTML = form(b); el.hidden = false; return; }
  const step = stepping, top = lastCard === b.id || step ? el.scrollTop : 0;
  stepping = false;
  // the arrows keep the order from when the card was opened, so a book that no longer fits the filter can't break the chain
  if (lastCard !== b.id && !step) trail = (r.view === 'books' ? listed() : onShelf(b.shelf).filter((x) => x.id === b.id || !active() || fits(x))).map((x) => x.id);
  el.innerHTML = card(b); const fresh = el.hidden; el.hidden = false; el.scrollTop = top;
  if (flying) land(flying, $('.top .cover', el));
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
    + (l.length ? `<ul class="log">${l.map((r) => `<li>Finished ${niceDate(r.finished)}<button type="button" class="plain" data-k="u-${esc(r.id)}" data-do="unlog" data-v="${esc(r.id)}" aria-label="Take ${niceDate(r.finished)} off the log">Remove</button>${r.felt ? `<p>${esc(r.felt)}</p>` : ''}<button type="button" class="plain" data-k="f-${esc(r.id)}" data-do="felt" data-v="${esc(r.id)}">${r.felt ? 'Change what you wrote' : 'Write how it felt'}</button></li>`).join('')}</ul>` : '');
}
const FITS = ['Too childish', 'A bit young', 'Just right', 'A bit hard', 'Too advanced'];
const fitBar = (b) => `<div class="fit"><input type="range" min="1" max="5" step="any" data-k="fit" aria-labelledby="l-fit" value="${b.fit ?? 3}"${b.fit ? '' : ' class="unset"'} aria-valuetext="${b.fit ? FITS[b.fit - 1] : 'Not set yet'}"><div class="ends" aria-hidden="true"><span>Too childish</span><span>Just right</span><span>Too advanced</span></div><p>${b.fit ? `<strong>${FITS[b.fit - 1]}</strong> <button type="button" class="plain" data-do="nofit">Clear</button>` : '<span class="soft">Tap to choose</span>'}</p></div>`;
function card(b) {
  const ts = tagsOf(b), blankMeters = METERS.every(([m]) => val(b, m) == null), any = METERS.some(([m]) => b['her_' + m] != null) || b.rating != null;
  const all = { ...TAGS, ...(ownTags().length ? { 'Your own': ownTags() } : {}) };
  const at = trail.indexOf(b.id), arrow = (k, id, w) => `<button type="button" data-k="step-${k}" data-do="step" data-v="${esc(id)}" aria-label="${w}"${id ? '' : ' disabled'}>${icon(k)}</button>`;
  return `<div class="cardbar">${arrow('prev', trail[at - 1], 'Previous book')}<span>${at < 0 ? '' : `${at + 1} of ${trail.length}`}</span>${arrow('next', at < 0 ? '' : trail[at + 1], 'Next book')}<button type="button" class="close" data-do="close" aria-label="Close">${icon('x')}</button></div><div class="top"><div class="cover" style="${paint(b)}">${icon(symbol(b))}<span>${esc(b.title)}</span>${front(b)}${isRead(b) ? stamp(b) : ''}</div><div><h2>${esc(b.title)}</h2><p class="soft">${esc(b.author || 'No author listed')}</p>${b.series ? `<p class="soft">${esc(b.num != null ? `${b.series}, book ${b.num}` : b.series)}</p>` : ''}</div></div>
<p style="margin-top:10px"><button type="button" class="chip kind" data-do="kindfind" data-v="${symbol(b)}" title="Show every book of this kind">${icon(symbol(b))}${KINDS[symbol(b)]}</button></p>
${b.check ? `<p style="margin-top:10px"><strong>To check:</strong> ${esc(b.check)} <button type="button" class="plain" data-do="checked">Done</button></p>` : ''}
${b.blurb ? `<details class="blurb"><summary>What it's about</summary><p>${esc(b.blurb)}</p></details>` : ''}
<h3>Have you read it?</h3><div class="states" role="group">${STATES.map((s) => `<button type="button" data-k="s-${s}" data-do="state" data-v="${s}" ${press(state(b) === s)}>${s}</button>`).join('')}</div>
<h3>Your ratings</h3>${bar(b, 'rating', 'Overall', LIKED)}${METERS.map(([m, w, ask]) => bar(b, m, w, ask)).join('')}
<p class="soft" style="margin-top:8px">${blankMeters ? 'No scores yet. Tap a bar to give yours.' : "Light bars are Claude's. Tap to change one, and yours shows dark."}${any ? ' Tap your own score again to take it back.' : ''}</p>
<h3 id="l-fit">Is it right for you?</h3>${fitBar(b)}
<h3>How often?</h3>${readLog(b)}
${likeRow(b.series || b.id, b.series ? inOrder(b.series).concat(b) : [b])}
<h3>Quotes</h3>${quotesOf(b.id).map((q) => quoteBlock(q)).join('')}<div class="row"><button type="button" data-k="addquote" data-do="addquote" data-v="${esc(b.id)}">${icon('plus')}Add a quote</button>${isRead(b) ? `<button type="button" data-k="findquote" data-do="findquote" data-v="${esc(b.id)}">${icon('search')}Find a quote</button>` : ''}</div>
<h3>Tags</h3><div class="row">${ts.map((t) => `<button type="button" class="chip" data-k="t-${esc(t)}" data-do="tagfind" data-v="${esc(t)}" title="Show every book with this tag">${esc(t)}</button>`).join('')}<button type="button" class="plain" data-k="edittags" data-do="edittags" aria-expanded="${editTags}">${editTags ? 'Done' : ts.length ? 'Change tags' : 'Add tags'}</button></div>
${editTags ? `<div>${Object.entries(all).map(([g, l]) => `<p class="soft" style="margin:12px 0 4px">${g}</p><div class="row">${l.map((t) => `<button type="button" class="chip" data-k="e-${esc(t)}" data-do="tag" data-v="${esc(t)}" ${press(ts.includes(t))}>${esc(t)}</button>`).join('')}</div>`).join('')}<form id="newtag" class="row"><input name="tag" maxlength="24" required aria-label="A tag of your own" placeholder="A tag of your own" style="flex:1;width:auto"><button>Add</button></form></div>` : ''}
<h3>Where it lives</h3><p class="code">${esc(codeOf(b))}</p><p class="soft">${esc(place(b.shelf))}. ${esc(b.genre || '')}. ${b.no ? 'No. ' + esc(String(b.no).padStart(4, '0')) : 'Its number comes from the sheet'}.</p>
${facts(b)}
<h3>Something wrong?</h3><button type="button" data-do="edit">Change the details</button>`;
}
function form(b) {
  const x = b || { genre: 'Fantasy', state: 'Unread', shelf: '', title: arrived?.title, author: arrived?.author, series: arrived?.series, num: arrived?.num };
  return `<form id="edit"><h2>${b ? 'Change the details' : 'Add a book'}</h2><label>Title<input name="title" required maxlength="200" value="${esc(x.title)}"></label><label>Author<input name="author" maxlength="200" value="${esc(x.author)}"></label>
<label>Series<input name="series" list="serieslist" maxlength="120" value="${esc(x.series)}" placeholder="Leave empty if it has none"></label><datalist id="serieslist">${seriesNames().map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
<div class="two"><label>Number in series<input name="num" type="number" min="0" step="any" value="${esc(x.num)}"></label><label>Shelf<select name="shelf">${options([['', 'No shelf yet'], ...shelfCodes().map((s) => [s, shortShelf(s)])], x.shelf || '')}</select></label></div>
<div class="two"><label>Genre<select name="genre">${options(Object.keys(GENRES).map((g) => [g, g]), x.genre)}</select></label>${b ? '' : `<label>Read it?<select name="state">${options(STATES.map((s) => [s, s]), x.state)}</select></label>`}</div>
<p class="soft" style="margin-top:12px">Shelf codes: B3 is the right cabinet, shelf 3, front row. B3B is the row behind it.</p><div class="row"><button class="main">${b ? 'Save' : 'Add to the library'}</button><button type="button" data-do="cancel">Cancel</button></div></form>`;
}
/* ---------- front covers: Apple Books for the publisher's own artwork, Open Library when it has none ---------- */
/** A saved cover is an Open Library number or an Apple artwork address. Anything else, such as 'none', shows no picture. */
const picture = (v) => /^\d+$/.test(v || '') ? `https://covers.openlibrary.org/b/id/${v}-M.jpg?default=false` : /^https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[\w.\/%-]+$/.test(v || '') ? v : '';
/** A book's real cover, laid over the drawn one, which shows through if the picture cannot load. */
const front = (b) => picture(b.cover) ? `<img class="front" src="${picture(b.cover)}" alt="">` : '';
document.addEventListener('error', (e) => { if (e.target.matches?.('img.front')) e.target.remove(); }, true);
let hunt = null; // {code, all, busy, note, items: [{b, pics, at, use, none, work, more}]}
const bare = (s) => plain(s).replace(/\(.*?\)/g, ' ').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(the|a|an) /, '');
const writer = (b) => (b.author || '').split(/,| and /)[0].trim(), surname = (b) => bare(writer(b)).split(' ').at(-1);
const words = (b) => b.title.replace(/\(.*?\)/g, ' ').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
const turns = {};
/** Each library says how often it may be asked. */
async function turn(who, gap) { const at = Math.max(Date.now(), turns[who] || 0); turns[who] = at + gap; await new Promise((r) => setTimeout(r, at - Date.now())); }
/** Apple answers with a script, so it runs in a sealed frame that can see nothing of the library. */
async function apple(term, more = '') {
  await turn('apple', 3100);
  return new Promise((done, fail) => {
    const frame = document.createElement('iframe'), end = (f, x) => { clearTimeout(late); removeEventListener('message', hear); frame.remove(); f(x); };
    const hear = (e) => { if (e.source === frame.contentWindow) e.data?.results ? end(done, e.data.results) : end(fail, new Error('Apple Books did not answer.')); }, late = setTimeout(() => end(fail, new Error('Apple Books did not answer.')), 15000);
    const url = `https://itunes.apple.com/search?media=ebook&entity=ebook&term=${encodeURIComponent(term)}${more}&callback=got`;
    addEventListener('message', hear); frame.hidden = true; frame.setAttribute('sandbox', 'allow-scripts');
    frame.srcdoc = `<script data-u="${esc(url)}">const u=document.currentScript.dataset.u,s=document.createElement('script');window.got=(d)=>parent.postMessage({results:d.results||[]},'*');s.onerror=()=>parent.postMessage(0,'*');s.src=u;document.head.append(s)<\/script>`; // index.html allows exactly this script, by its hash
    document.body.append(frame);
  });
}
async function library(path) {
  await turn('library', 1100);
  const r = await fetch('https://openlibrary.org' + path);
  if (!r.ok) throw new Error(r.status === 429 || r.status === 403 ? 'Open Library asks us to slow down. Wait five minutes, then try this row again.' : `Open Library answered ${r.status}. Try again in a few minutes.`);
  return r.json();
}
/** The best answers for one book, best first. Sure means the same title and the same author. */
function matches(b, found) {
  const t = bare(b.title), who = surname(b);
  return found.map((d) => {
    const x = bare(d.title), head = bare(String(d.title).split(/[:(]/)[0]), same = x === t || head === t || t.length > 8 && x.endsWith(' ' + t), near = same || Math.min(x.length, t.length) > 5 && (x.startsWith(t + ' ') || t.startsWith(x + ' ') || t.endsWith(' ' + x)), author = !!who && d.by.some((a) => bare(a).split(' ').includes(who));
    return { ...d, sure: same && author, rank: near ? (x === t || head === t ? 3 : same ? 2 : 0) + (author ? 3 : 0) : 0 };
  }).filter((m) => m.rank).sort((a, b) => b.rank - a.rank);
}
const fromApple = (l) => l.map((d) => ({ title: d.trackName || '', by: [d.artistName || ''], src: picture(String(d.artworkUrl100 || '').replace(/\/\d+x\d+bb(-\d+)?\.(jpg|png)$/, '/400x600bb.jpg')), clean: true, facts: { stars_apple: d.averageUserRating, votes_apple: d.userRatingCount, blurb: tidy(d.description) } }));
const fromLibrary = (l) => l.map((d) => ({ title: d.title || '', by: d.author_name || [], src: d.cover_i ? String(d.cover_i) : '', work: d.key, facts: { isbn: d.isbn?.find((x) => /^97(8[01]|881|893)\d+$/.test(x) && x.length === 13), pages: d.number_of_pages_median, year: d.first_publish_year, stars_open: d.ratings_count ? Math.round(d.ratings_average * 10) / 10 : null, votes_open: d.ratings_count } }));
/** Eight books in one question, so all of them take a few minutes and not an hour. */
async function askLibrary(part) {
  const q = part.map((b) => `(title:"${words(b)}"${writer(b).includes(' ') && /^[a-z]+$/.test(surname(b)) ? ` AND author:"${surname(b)}"` : ''})`).join(' OR ');
  return (await library(`/search.json?q=${encodeURIComponent(q)}&fields=key,title,author_name,cover_i,isbn,number_of_pages_median,first_publish_year,ratings_average,ratings_count&limit=100`)).docs || [];
}
/** A publisher's text without its formatting, cut at the end of a sentence. */
function tidy(html) {
  const t = new DOMParser().parseFromString(String(html || '').replace(/<(br|\/p)[^>]*>/gi, ' '), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
  return t.length < 700 ? t : t.slice(0, 700).replace(/([.!?])[^.!?]*$/, '$1');
}
let dig = null; // {n, of, got, note} while the details are being collected
/** Fills in what is still empty for every book, eight at a time, and never changes what is there. Stopping and starting again carries on. */
async function collect() {
  const todo = books().filter((b) => /^[AB]/.test(b.shelf) && !b.looked), me = dig = { on: true, t0: Date.now(), n: 0, of: todo.length, got: 0, note: '' }, known = new Map();
  const show = () => { if (route().view === 'dad' && !typing()) draw(); else showJobs(); }, twice = async (job) => { try { return await job(); } catch { await new Promise((r) => setTimeout(r, 8000)); return job(); } };
  const by = async (name) => { if (!known.has(name)) known.set(name, fromApple(await twice(() => apple(name, '&attribute=authorTerm&country=gb&limit=200')))); return known.get(name); };
  // a comic of a novel she also has shares its title and author, so its details would be the novel's
  const twin = (b) => b.genre === 'Graphic novel or comic' && todo.concat(books()).some((x) => x.genre !== b.genre && bare(x.title) === bare(b.title) && surname(x) === surname(b));
  try {
    for (let n = 0; n < todo.length && dig === me && me.on; n += 8) {
      const part = todo.slice(n, n + 8), lib = fromLibrary(await twice(() => askLibrary(part)));
      for (const b of part) {
        if (!me.on) break;
        const pick = (l) => matches(b, l).find((x) => x.sure), full = writer(b).includes(' '); let a = null;
        if (full && !twin(b)) a = pick(await by(writer(b))) || pick(fromApple(await twice(() => apple(`${words(b)} ${writer(b)}`, '&country=us&limit=10'))));
        const row = db.Books.get(b.id), all = twin(b) ? {} : { ...pick(lib)?.facts, ...a?.facts }, add = Object.fromEntries(Object.entries(all).filter(([k, v]) => v && (row?.[k] ?? '') === ''));
        if (Object.keys(add).length) me.got++;
        write('Books', b.id, { ...add, looked: today() }, true); me.n++; show();
      }
      save();
    }
  } catch (x) { me.note = `${x.message || 'The internet dropped out.'} What was found is saved. Press the button again to carry on.`; }
  me.on = false; save(); syncSoon(); show();
}
async function findRow(code, all = false) {
  const me = hunt = { code, all, busy: true, t0: Date.now(), n: 0, of: 0, note: '', items: books().filter((b) => b.shelf === code && (all || !b.cover)).map((b) => ({ b, pics: [], at: 0 })) }, l = me.items;
  const here = () => hunt === me && me.busy, show = () => { if (hunt !== me) return; if (route().view === 'covers') draw(); else showJobs(); };
  const fill = (part, found) => { for (const i of part) { const m = matches(i.b, found.filter((d) => d.src)).slice(0, 6), had = i.pics.length; if (!m.length) continue; i.work ||= m.find((x) => x.work)?.work; const seen = i.pics[i.at]?.src; i.pics = [...i.pics, ...m].filter((x, n, a) => a.findIndex((y) => y.src === x.src) === n).sort((a, b) => !!b.clean - !!a.clean); if (had && i.touched) i.at = Math.max(0, i.pics.findIndex((x) => x.src === seen)); if (!i.touched) { i.at = 0; i.use = !!(i.pics[0].clean && i.pics[0].sure); } } };
  const clean = (i) => i.pics.some((x) => x.clean && x.sure);
  let lost = '';
  const attempt = async (job) => { try { return await job(); } catch (x) { lost = /^(Open Library|Apple Books) /.test(x.message) ? x.message : 'Open Library could not be reached.'; return []; } };
  draw();
  const names = [...new Set(l.map(({ b }) => writer(b)).filter((n) => n.includes(' ')))];
  me.of = names.length + Math.ceil(l.length / 8); // the closer looks are added once we know how many there are
  for (const [n, name] of names.entries()) { me.n = n; me.note = `Asking Apple Books about ${name} (${n + 1} of ${names.length})…`; show(); const r = await attempt(() => apple(name, '&attribute=authorTerm&country=gb&limit=200')); if (!here()) return; fill(l.filter(({ b }) => writer(b) === name), fromApple(r)); }
  const rest = l.filter((i) => !clean(i)), asks = Math.ceil(rest.length / 8);
  me.of = names.length + asks + rest.length;
  for (let n = 0; n < rest.length; n += 8) { me.n = names.length + n / 8; me.note = 'Asking Open Library about the rest…'; show(); const part = rest.slice(n, n + 8), r = await attempt(() => askLibrary(part.map(({ b }) => b))); if (!here()) return; fill(part, fromLibrary(r)); }
  for (const [n, i] of rest.entries()) { me.n = names.length + asks + n; me.note = `Looking closer at ${i.b.title} (${n + 1} of ${rest.length})…`; show(); const r = await attempt(() => apple(`${words(i.b)} ${writer(i.b)}`, '&country=us&limit=10')); if (!here()) return; fill([i], fromApple(r)); }
  me.busy = false; me.note = lost && !l.some((i) => i.pics.length) ? `${lost} Check the internet, then try this row again.` : ''; show();
}
/** English printings first, then those that do not say. Printings in other languages are left out. */
const english = (l) => { const says = (x) => (x.languages || []).map((y) => y.key), en = l.filter((x) => says(x).includes('/languages/eng')); return [...en, ...l.filter((x) => !says(x).length)]; };
/** Forward and back through the pictures. Past the last one, the other printings are fetched once. */
async function leaf(i, step) {
  i.touched = true;
  if (step > 0 && i.at === i.pics.length - 1 && i.work && !i.more) { i.more = true; const e = await library(`${i.work}/editions.json?limit=100`).catch(() => { i.more = false; say('Open Library could not be reached.'); return {}; }), old = new Set(i.pics.map((x) => x.src)); i.pics.push(...[...new Set(english(e.entries || []).flatMap((x) => x.covers || []).filter((c) => c > 0).map(String))].filter((c) => !old.has(c)).slice(0, 40).map((src) => ({ src }))); }
  const to = i.at + step;
  if (to < 0 || to >= i.pics.length) { say(step > 0 ? 'That was the last picture.' : 'This is the first picture.'); } else i.at = to;
  draw();
}
function covers() {
  if (!db) return '';
  const rows = shelfCodes().filter((s) => /^[AB]/.test(s)).sort((a, b) => a.slice(0, 2) < b.slice(0, 2) ? -1 : a.slice(0, 2) > b.slice(0, 2) ? 1 : a < b ? 1 : -1).map((s) => [s, books().filter((b) => b.shelf === s)]).filter(([, l]) => l.length), name = (s) => `${s.slice(0, 2)} ${s[3] === 'B' ? 'back' : 'front'}`, h = hunt, n = h ? h.items.filter((i) => i.use || i.none).length : 0, done = h ? books().filter((b) => b.shelf === h.code && b.cover).length : 0;
  const tile = (i, k) => { const x = i.pics[i.at]; return `<li class="${i.use ? 'use' : ''}"><div class="cover" style="${paint(i.b)}">${icon(symbol(i.b))}<span>${esc(i.b.title)}</span>${x && !i.none ? `<img class="front" src="${picture(x.src)}" alt="Cover found for ${esc(i.b.title)}">` : ''}</div>
<div class="leaf"><button type="button" data-k="back-${k}" data-do="coverback" data-v="${k}" aria-label="Picture before"${x && i.at ? '' : ' disabled'}>${icon('prev')}</button><span>${x ? `${i.at + 1} of ${i.pics.length}${i.work && !i.more ? '+' : ''}` : h.busy ? '…' : 'None'}</span><button type="button" data-k="on-${k}" data-do="coveron" data-v="${k}" aria-label="Next picture"${x && (i.at < i.pics.length - 1 || i.work && !i.more) ? '' : ' disabled'}>${icon('next')}</button></div>
<p><strong>${esc(i.b.title)}</strong></p>${x && !x.clean && !i.none ? '<p class="soft">May be a photo of the book</p>' : x && !x.sure && !i.none ? '<p class="soft">Is this the right one?</p>' : ''}<button type="button" data-k="use-${k}" data-do="coveruse" data-v="${k}" ${press(i.use)}${x ? '' : ' disabled'}>${i.use ? 'This one is kept' : 'Keep this one'}</button><button type="button" class="plain" data-k="none-${k}" data-do="covernone" data-v="${k}" ${press(i.none)}>${i.none ? 'No cover, drawn one stays' : 'No cover'}</button></li>`; };
  return `<section class="hunt"><p><a href="#dad">Back to For Dad</a></p><h2>Covers</h2><p class="soft">Choose a row. The titles are looked up in Apple Books and <a href="https://openlibrary.org" target="_blank" rel="noopener">Open Library</a>. Nothing is saved until you press Save, and Undo takes back a whole save.</p>
<div class="rowpick">${rows.map(([s, l]) => `<button type="button" data-k="row-${s}" data-do="coverrow" data-v="${s}" ${press(h?.code === s)}><strong>${name(s)}</strong><span>${l.filter((b) => b.cover).length} of ${l.length}</span></button>`).join('')}</div>
${h ? `<h3>${name(h.code)}</h3><p role="status">${h.note ? esc(h.note) : h.items.length ? `${h.items.filter((i) => i.use).length} ready to keep. ${h.items.filter((i) => i.pics.length && !i.use && !i.none).length} need your eye. ${h.items.filter((i) => !i.pics.length).length} not found.` : 'Every book in this row is done. Choose the next row.'}</p>
<p class="row">${h.busy ? '<button type="button" data-k="coverstop" data-do="coverstop">Stop looking</button>' : ''}${done && !h.all ? `<button type="button" data-k="coverall" data-do="coverall">Look again at the ${done} already done</button>` : ''}</p>
<ul class="hunted">${h.items.map(tile).join('')}</ul>
${h.items.length ? `<div class="count stuck"><strong>${n} decided</strong><button type="button" class="main" data-k="coversave" data-do="coversave"${n ? '' : ' disabled'}>Save ${n === h.items.length ? 'this row' : 'these'}</button></div>` : ''}` : ''}</section>`;
}
/* ---------- badges, ranks and the reading streak: worked out from what she has read, only series badges and days are saved ---------- */
const RANKS = [[1, 'Page Turner', 'book'], [50, 'Story Seeker', 'compass'], [150, 'Quest Taker', 'scroll'], [300, 'Realm Walker', 'castle'], [500, 'Lore Keeper', 'books'], [550, 'Star Reader', 'star'], [600, 'Legend Weaver', 'feather'], [650, 'Phoenix Scholar', 'phoenix'], [700, 'Grand Archivist', 'key'], [750, 'Dragon of the Library', 'dragon'], [800, 'Wisdom Keeper', 'g-owl'], [850, 'Queen of Stories', 'g-queen-crown'], [900, 'Guardian of Worlds', 'g-world'], [1000, 'Legend of a Thousand Books', 'g-laurel-crown']];
const LEVELS = [[1, 'Beginner'], [10, 'Explorer'], [25, 'Skilled'], [50, 'Expert'], [75, 'Specialist'], [100, 'Master'], [125, 'Grand Master'], [150, 'Champion'], [175, 'Legend'], [200, 'Hall of Fame']];
/** Which metal each level wears: bronze, silver, gold, emerald, sapphire, amethyst, ruby, midnight, rose, diamond. */
const metal = (k) => 'l' + [0, 1, 2, 3, 4, 7, 5, 8, 9, 10, 11][k], worldMetal = (k) => 'l' + [0, 1, 2, 3, 4, 5, 8, 11][k];
const FIELDS = { 'Graphic novel or comic': 'Comics', 'Myth and epic': 'Mythology', 'Classic': 'Classics', 'Picture book': 'Picture books' };
/** Worlds she can rise through, each with titles of its own: symbols a book may carry, tags or words that also count, then the seven titles. */
const RUNGS = [1, 5, 15, 30, 50, 75, 100];
const WORLDS = {
  'Greek gods': [['trident', 'temple'], [], /^$/, ['Mortal', 'Temple Keeper', 'Demigod', 'Oracle', 'Olympian', 'Titan Tamer', 'Queen of Olympus']],
  'Dragons': [['dragon'], ['Dragons'], /dragon/, ['Egg Finder', 'Hatchling Keeper', 'Dragon Rider', 'Dragon Whisperer', 'Dragon Queen', 'Dragon Empress', 'Dragon Legend']],
  'Pirates and the sea': [['ship'], ['At sea', 'Treasure hunt'], /pirate|treasure/, ['Deckhand', 'Sailor', 'First Mate', 'Pirate Captain', 'Pirate Queen', 'Admiral of the Fleet', 'Legend of the Seven Seas']],
  'Mysteries': [['lens'], ['Detectives', 'Puzzles and codes'], /mystery/, ['Curious Cat', 'Clue Finder', 'Sleuth', 'Detective', 'Mastermind', 'Chief Inspector', 'Grand Mastermind']],
  'Magic': [['wand', 'gem', 'unicorn', 'sparkles'], ['Magic school'], /^$/, ['Apprentice', 'Spell Caster', 'Enchantress', 'Sorceress', 'Archmage', 'Grand Archmage', 'Keeper of All Magic']],
  'Epics of India': [['bow'], ['Indian stories'], /^$/, ['Listener', 'Storyteller', 'Archer', 'Charioteer', 'Maharani', 'Great Sage', 'Keeper of the Epics']],
  'Spies': [['spy'], ['Spies', 'Heist'], /\bspy\b/, ['Recruit', 'Code Breaker', 'Field Agent', 'Double Agent', 'Spymaster', 'Head of Secrets', 'Shadow Legend']],
  'Time travel': [['tree'], ['Time travel'], /^$/, ['Day Tripper', 'Time Hopper', 'Time Traveller', 'Century Jumper', 'Keeper of Time', 'Time Weaver', 'Voyager of Forever'], /Treehouse/],
  'Ancient worlds': [['amphora', 'sun', 'axe', 'scroll'], ['Real history'], /^$/, ['Digger', 'Map Maker', 'Scribe', 'General', 'Empress', 'Pharaoh', 'Voice of the Ages']],
  'Explorers': [['plane', 'compass'], ['Survival'], /^$/, ['Backpacker', 'Scout', 'Trailblazer', 'Navigator', 'World Explorer', 'Great Voyager', 'Legend of the Map']],
  'Fairy tales': [['castle'], [], /^$/, ['Dreamer', 'Forest Guide', 'Castle Keeper', 'Fairy Godmother', 'Queen of Tales', 'Enchanted Empress', 'Ever After Legend']],
  'Monsters and ghosts': [['ghost'], [], /monster|ghost/, ['Torch Bearer', 'Ghost Spotter', 'Monster Tamer', 'Night Watcher', 'Monster Boss', 'Monster Queen', 'Monster Legend']],
  'Laugh out loud': [['laugh', 'chocolate'], [], /^$/, ['Giggler', 'Joker', 'Prankster', 'Comedian', 'Queen of Comedy', 'Laughter Legend', 'Grand Master of Giggles']],
  'Space': [['rocket'], ['Space and science'], /^$/, ['Stargazer', 'Cadet', 'Pilot', 'Commander', 'Star Captain', 'Galaxy Admiral', 'Keeper of the Stars']],
  'School stories': [['school'], ['School story', 'Magic school'], /^$/, ['New Girl', 'Form Captain', 'Prefect', 'Head Girl', 'Headmistress', 'School Founder', 'School Legend']]
};
/** Every title in a world has a picture of its own. */
const face = (w, l) => 'g-' + LADDER_PICS[w][Math.max(0, l)];
const titles = (w) => RUNGS.map((at, i) => [at, WORLDS[w][3][i]]);
const inWorld = (b, [marks, tags, says, , not]) => !not?.test(b.series) && (marks.includes(symbol(b)) || tagsOf(b).some((t) => tags.includes(t)) || says.test(plain(b.title)));
/** New doors: she loves to reread, so starting something she has never tried earns its own badges, finished or not. */
const DOORS = {
  newbook: ['Fresh pages', 'sparkles', 'new book', [[1, 'First Step'], [5, 'Curious Reader'], [10, 'Page Explorer'], [20, 'Trail Finder'], [35, 'Book Adventurer'], [50, 'Horizon Chaser'], [75, 'Fearless Reader'], [100, 'World Opener']], 'Books you had never read before'],
  newseries: ['New series', 'key', 'new series', [[1, 'Door Opener'], [3, 'Key Finder'], [6, 'Series Scout'], [10, 'Gate Keeper'], [15, 'Realm Hopper'], [20, 'Door Collector'], [30, 'Keeper of Keys']], 'The first book of a series you had not tried'],
  newauthor: ['New authors', 'feather', 'new author', [[1, 'Good Listener'], [3, 'Voice Finder'], [6, 'Author Scout'], [10, 'Story Collector'], [15, 'Friend of Authors'], [20, 'Voice Keeper'], [30, 'Patron of Pens']], 'Writers you had not read before'],
  newpath: ['Paths less travelled', 'compass', 'rare find', [[1, 'Side Stepper'], [3, 'Path Finder'], [6, 'Wild Wanderer'], [10, 'Brave Heart'], [15, 'Pioneer']], 'New books in genres you hardly ever read']
};
/** Rereading is its own kind of love, and it has always counted. */
const FRIENDS = {
  again: ['Rereads', 'g-return-arrow', [[1, 'Welcome Back'], [5, 'Familiar Face'], [15, 'Faithful Reader'], [30, 'True Friend'], [50, 'Heart Reader'], [75, 'Comfort Keeper'], [100, 'Forever Friend'], [150, 'Keeper of Favourites'], [200, 'Old Soul'], [300, 'Legend of Return']], 'Every time you come back to a book'],
  loved: ['Best friends', 'g-hearts', [[1, 'One True Love'], [5, 'Warm Heart'], [10, 'Loyal Heart'], [20, 'Big Heart'], [35, 'Golden Heart'], [50, 'Heart of the Library']], 'Books you have read three times or more']
};
const RARE = 10; // a genre is hardly ever read until she has read this many
const doorMetal = (k) => 'l' + [0, 1, 2, 3, 4, 7, 5, 8, 11][k];
const field = (g) => FIELDS[g] || g;
/** How far up a ladder n stands, or -1 before its first rung. */
const step = (n, ladder) => ladder.findLastIndex(([at]) => n >= at);
const isRead = (b) => state(b) === 'Read' || timesRead(b) > 0;
/** Everything she has read, each different book once. Books passed on still count. */
function tally() {
  const finished = {}; for (const r of db.Reads.values()) if (r.finished) finished[r.book_id] = (finished[r.book_id] || 0) + 1;
  const logged = new Set(Object.keys(finished)), seen = new Set(), read = [], genres = {}, worlds = {}, series = {}, begun = new Set(), friends = { again: 0, loved: 0 }, doors = Object.fromEntries(Object.keys(DOORS).map((k) => [k, 0]));
  for (const b of db.Badges.values()) if (b.kind in doors) doors[b.kind]++;
  for (const b of db.Books.values()) {
    if (!b.title) continue;
    const done = state(b) === 'Read' || b.before > 0 || logged.has(b.id), key = plain(`${b.title}|${b.author}|${b.series}`);
    if (b.series) { const s = series[b.series] ||= { name: b.series, all: 0, read: 0, b }; s.all++; if (done) s.read++; }
    if (done || state(b) !== 'Unread') for (const x of ['b:' + b.id, 'b:' + key, 's:' + b.series, 'a:' + writer(b)]) begun.add(x);
    if (done) { const n = (finished[b.id] || 0) + earlier(b, finished[b.id] || 0); if (n > 1) friends.again += n - 1; if (n > 2) friends.loved++; }
    if (!done || seen.has(key)) continue;
    seen.add(key); read.push(b);
    // Rick Riordan's novels are filed as fantasy, and are all about the gods
    for (const g of new Set([b.genre, ...(/Riordan/.test(b.author) ? ['Myth and epic'] : [])])) if (GENRES[g]) genres[g] = (genres[g] || 0) + 1;
    for (const w in WORLDS) if (inWorld(b, WORLDS[w])) worlds[w] = (worlds[w] || 0) + 1;
  }
  return { n: read.length, read, genres, worlds, series, begun, doors, friends, done: Object.values(series).filter((s) => s.all > 1 && s.read === s.all).map((s) => s.name) };
}
/** The doors opened by starting this book, given how things stood before. */
function doorRows(b, before) {
  const has = (x) => before.begun.has(x), who = writer(b), won = (id) => db.Badges.get(id)?.kind;
  if (!b?.title || has('b:' + b.id) || has('b:' + plain(`${b.title}|${b.author}|${b.series}`))) return [];
  return [['newbook', b.id, b.title], b.series && !has('s:' + b.series) && ['newseries', b.series, b.series], who && !has('a:' + who) && ['newauthor', who, who], GENRES[b.genre] && (before.genres[b.genre] || 0) < RARE && ['newpath', b.id, field(b.genre)]]
    .filter((x) => x && !won(`${x[0]}:${x[1]}`)).map(([kind, id, name]) => ['Badges', `${kind}:${id}`, { name, kind, got: today(), book: b.id }]);
}
/** The books that would open a door of this sort: for a series only its first book. Kept for a moment, since a page asks for every book. */
let asked = {};
function untried(kind) {
  if (asked.kind === kind && performance.now() - asked.at < 300) return asked.ids;
  const t = tally(), l = books().filter((b) => state(b) === 'Unread' && doorRows(b, t).some(([, , x]) => x.kind === kind)), firsts = {};
  for (const b of l) if (!firsts[b.series] || (b.num ?? 1e9) < (firsts[b.series].num ?? 1e9)) firsts[b.series] = b;
  asked = { kind, at: performance.now(), ids: new Set((kind === 'newseries' ? Object.values(firsts) : l).map((b) => b.id)) };
  return asked.ids;
}
const badgeId = (name) => 's:' + name, held = (name) => db.Badges.get(badgeId(name))?.kind;
/** The series badges a change wins, or takes back when a book turns out not to be read after all. */
function badgeRows(before, was, rows) {
  const now = tally(), slip = was.some(([t, , x]) => t === 'Books' && x.state === 'Read');
  const started = rows.filter(([t, , x]) => t === 'Books' && x.state === 'Reading').flatMap(([, id]) => doorRows(db.Books.get(id), before));
  // put back to Unread means it was never really started; Stopped keeps its badges
  const never = rows.filter(([t, , x]) => t === 'Books' && x.state === 'Unread').flatMap(([, id]) => [...db.Badges.values()].filter((b) => b.book === id && b.kind)).map((b) => ['Badges', b.id, { kind: null }]);
  return [...started, ...never, ...now.done.filter((s) => !held(s)).map((s) => ['Badges', badgeId(s), { name: s, kind: 'earned', got: today() }]),
    ...(slip ? before.done.filter((s) => held(s) && !now.done.includes(s)).map((s) => ['Badges', badgeId(s), { kind: null }]) : [])];
}
/** Once for the whole library: the Founder's badge, and one for every series finished before badges began. */
function found() {
  if (!db.Books.size) return;
  if (!db.Badges.get('founder')?.kind) {
    write('Badges', 'founder', { name: 'Founder', kind: 'founder', got: today() }, true);
    for (const s of tally().done) if (!held(s)) write('Badges', badgeId(s), { name: s, kind: 'legacy', got: null }, true);
  }
  greet();
}
/** The founder's welcome, once on each device. */
function greet() {
  if (store.get('founded') || !db?.Badges.get('founder')?.kind || typing() || $('#party').open || $('#quoting').open || route().view === 'dad') return;
  store.set('founded', true); setTimeout(foundersParty, 500);
}

const dayBack = (i) => { const d = new Date(today() + 'T12:00'); d.setDate(d.getDate() - i); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const bookDays = () => new Set([...db.Reads.values()].flatMap((r) => [r.started, r.finished]).filter(Boolean));
const readDays = () => new Set([...[...db.Days.values()].filter((d) => d.read).map((d) => d.id.slice(1)), ...bookDays()]);
/** Days read in this run. Today is still open, and one missed day in any seven is forgiven. */
function streak(days = readDays()) {
  let n = 0, missed = null;
  for (let i = 0; ; i++) {
    if (days.has(dayBack(i))) n++;
    else if (i) { if (missed !== null && i - missed < 7) return n; missed = i; }
  }
}
function markDay(d) {
  if (bookDays().has(d)) return say('You started or finished a book that day, so it counts already.');
  const on = !readDays().has(d);
  change('Days', 'd' + d, { read: on ? 1 : null }, on ? `${d === today() ? 'Read today.' : `${niceDate(d)} counts too.`}` : `${niceDate(d)} is off your streak.`);
  if (!on) return;
  const n = streak(); say(n > 1 ? `${n} days of reading. Keep it going!` : 'Day one of a new streak!');
  move($(`[data-do=day][data-v="${d}"] .ic`), [{ transform: 'scale(.4)' }, { transform: 'scale(1.5) rotate(-8deg)', offset: .5 }, {}], { duration: 520 });
}

const tint = (b) => COLOURS[lookOf(b).colour ?? [...String(b.series || b.title)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % COLOURS.length, 7)];
const seal = (kind, sym, g) => `<span class="seal ${kind}"${g ? ` style="--g:${g}"` : ''} aria-hidden="true"><i></i>${icon(sym)}</span>`;
/** A series may have a symbol of its own on its badge and stamps. The spines keep the one that tells the kind of story. */
const crest = (b) => { const own = b.series && seriesRow(b.series)?.badge; return PICS2.has(own) ? 'g-' + own : symbol(b); };
const stamp = (b) => `<span class="stamp" style="--g:${tint(b)}" aria-hidden="true">${icon(crest(b))}<b>${esc(b.num ?? '')}</b>${timesRead(b) > 1 ? `<em>×${timesRead(b)}</em>` : ''}</span>`;
const fill = (from, to, of) => `<div class="fill"><i style="width:${Math.min(100, to / of * 100)}%" data-from="${Math.min(100, from / of * 100)}"></i></div>`;
const more = (n) => count(n).replace(' ', ' more ');
/** The next rung of a ladder, for a meter: where she is and what it takes. */
const goal = (n, ladder) => ladder[step(n, ladder) + 1];

/** What wins a badge, in plain words: shown when a mouse rests on it or a finger taps it. */
const how = (words) => `tabindex="0" data-how="${esc(words)}"`;
const toNext = (x, ladder, unit = 'more') => { const z = goal(x, ladder); return z ? ` ${z[0] - x} ${unit} for ${z[1]}.` : ' You have reached the top.'; };
const HOW = {
  rank: (at, n) => `Read ${at === 1 ? 'your first book' : `${at} different books`}. ${n >= at ? `Done: you have read ${n}.` : `${at - n} to go.`}`,
  world: (w, x) => `Read books from this world: ${w.toLowerCase()}. Each different book counts once. You have read ${x}.${toNext(x, titles(w))}`,
  genre: (g, x) => `Read books in ${field(g)}. Each different book counts once. You have read ${x}.${toNext(x, LEVELS)}`,
  door: (k, x) => `${{ newbook: 'Start a book you have never read before.', newseries: 'Start a series you have never tried.', newauthor: 'Start a book by a writer you have never read.', newpath: `Start a new book in a genre where you have read fewer than ${RARE}.` }[k]} It counts as soon as you start, even if you stop. ${x} so far.${toNext(x, DOORS[k][3])}`,
  friend: (k, x) => `${k === 'again' ? 'Finish a book you have read before. Every extra time counts as one.' : 'Read the same book three times or more. Each of those books counts as one.'} ${x} so far.${toNext(x, FRIENDS[k][2])}`,
  series: (b, s) => b.kind === 'legacy' ? `Won for finishing all ${s?.read || ''} ${b.name} books on your shelves, before badges began.`.replace(/ {2,}/g, ' ') : `Won for finishing all ${s?.read || ''} ${b.name} books on your shelves, on ${niceDate(b.got)}.`.replace(/ {2,}/g, ' '),
  todo: (s) => `Finish all ${s.all} ${s.name} books on your shelves. You have read ${s.read}, so ${s.all - s.read} to go.`
};
let everyStamp = false;
function trophies() {
  if (!db) return '';
  const t = tally(), r = step(t.n, RANKS), up = goal(t.n, RANKS), days = readDays(), own = [...db.Badges.values()].filter((b) => b.kind && b.id.startsWith('s:')).sort((a, b) => (b.got || '').localeCompare(a.got || '') || a.name.localeCompare(b.name)), f0 = db.Badges.get('founder');
  const todo = Object.values(t.series).filter((s) => !held(s.name) && s.all > 1).sort((a, b) => b.read / b.all - a.read / a.all || a.all - b.all), week = [6, 5, 4, 3, 2, 1, 0].map(dayBack), n = streak(days);
  const fields = Object.keys(GENRES).map((g) => [g, t.genres[g] || 0]).sort((a, b) => b[1] - a[1]);
  const worlds = Object.keys(WORLDS).map((w) => [w, t.worlds[w] || 0]).sort((a, b) => b[1] - a[1]);
  // the closest prizes of each sort, so there is always something within reach
  const doors = Object.entries(DOORS).map(([k, d]) => [k, d, t.doors[k]]), waiting = untried('newseries').size;
  const door = doors.map(([k, d, x]) => ({ z: goal(x, d[3]), x, d, k })).filter((o) => o.z).sort((a, b) => (a.z[0] - a.x) - (b.z[0] - b.x) || (b.k === 'newseries') - (a.k === 'newseries'))[0];
  const near = [...(door ? [{ left: -1, now: door.x, of: door.z[0], art: seal(`arch ${doorMetal(step(door.z[0], door.d[3]) + 1)}`, door.d[1]), name: door.z[1], tell: HOW.door(door.k, door.x), go: `data-do="fresh" data-v="${door.k}"`, say: `Start ${door.z[0] - door.x} ${door.d[2]}${door.z[0] - door.x > 1 && !/series$/.test(door.d[2]) ? 's' : ''}` }] : []), ...worlds.map(([w, x]) => [goal(x, titles(w)), x, w]).filter(([z, x]) => z && x).map(([z, x, w]) => ({ left: z[0] - x, now: x, of: z[0], art: seal(`gem6 ${worldMetal(step(z[0], titles(w)) + 1)}`, face(w, step(z[0], titles(w)))), name: z[1], tell: HOW.world(w, x), go: `data-do="goalworld" data-v="${WORLDS[w][0][0]}"` })).sort((a, b) => a.left - b.left).slice(0, 1),
    ...fields.map(([g, x]) => [goal(x, LEVELS), x, g]).filter(([z, x]) => z && x).map(([z, x, g]) => ({ left: z[0] - x, now: x, of: z[0], art: seal(`shield ${metal(step(z[0], LEVELS) + 1)}`, GENRES[g]), name: `${z[1]} in ${field(g)}`, tell: HOW.genre(g, x), go: `data-do="goalgenre" data-v="${esc(g)}"` })).sort((a, b) => a.left - b.left).slice(0, 1),
    ...todo.map((s) => ({ left: s.all - s.read, now: s.read, of: s.all, art: seal('coin earned', crest(s.b), tint(s.b)), name: s.name, tell: HOW.todo(s), go: `data-do="seriesfind" data-v="${esc(s.name)}"` })).sort((a, b) => a.left - b.left).slice(0, 1)].sort((a, b) => a.left - b.left);
  const stamps = [...t.read].map((b) => [b, finishes(b)[0]?.finished || '']).sort((a, b) => b[1].localeCompare(a[1]) || String(a[0].series || a[0].title).localeCompare(String(b[0].series || b[0].title)) || a[0].num - b[0].num).map(([b]) => b);
  return `<section class="trophies" aria-label="Trophies"><p class="row yearlink"><a class="button" href="#year">Your year in books</a></p><div class="podium"><div class="rankbox">${seal('crest', RANKS[Math.max(0, r)][2])}<div><h2>${r < 0 ? 'Your story starts here' : RANKS[r][1]}</h2><p>${count(t.n)} read</p>${up ? `${fill(t.n, t.n, up[0])}<p class="soft">${more(up[0] - t.n)} to ${up[1]}</p>` : '<p class="soft">The highest rank there is.</p>'}</div>
<ol class="ladder">${RANKS.map(([at, w, k], i) => `<li ${how(HOW.rank(at, t.n))} class="${i > r ? 'locked' : i === r ? 'here' : ''}">${seal('crest', k)}<span>${w}<small>${at === 1 ? 'first book' : `${at} books`}</small></span></li>`).join('')}</ol></div>
<div class="streakbox${n ? '' : ' cold'}"><h2>${icon('flame')}${n} ${n === 1 ? 'day' : 'days'}</h2><p class="soft">${n ? 'Your reading streak' : 'Read a little today to start a streak'}</p><button type="button" class="main" data-k="today" data-do="day" data-v="${today()}" ${press(days.has(today()))}>${icon(days.has(today()) ? 'check' : 'flame')}${days.has(today()) ? 'Read today' : 'I read today'}</button>
<div class="week" role="group" aria-label="The last seven days">${week.map((d) => `<button type="button" data-k="day-${d}" data-do="day" data-v="${d}" ${press(days.has(d))} aria-label="${niceDate(d)}, ${days.has(d) ? 'read' : 'not marked'}"><span>${new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 2)}</span>${icon('flame')}</button>`).join('')}</div><p class="soft small">Forgot to tap? Tap the day you read. One missed day a week never breaks a streak.</p></div></div>
${near.length ? `<h2>Within reach</h2><div class="near">${near.map((x) => `<button type="button" data-how="${esc(x.tell)}" ${x.go} data-k="near-${esc(x.name)}">${x.art}<span><strong>${esc(x.name)}</strong>${fill(x.now, x.now, x.of)}<small>${x.say || more(x.left)}</small></span></button>`).join('')}</div>` : ''}
<h2>New doors</h2><p class="soft">For starting something you have never tried. Not for you after all? Stop whenever you like, the badge stays.${waiting ? ` <button type="button" class="plain" data-k="fresh" data-do="fresh" data-v="newseries">See the ${waiting} series you haven't started</button>` : ''}</p><ul class="shields doors">${doors.map(([k, d, x]) => { const l = step(x, d[3]), z = goal(x, d[3]); return `<li ${how(HOW.door(k, x))} class="${l < 0 ? 'locked' : ''}">${seal(`arch ${doorMetal(l + 1)}`, d[1])}<div><strong>${l < 0 ? d[0] : d[3][l][1]}</strong><p>${l < 0 ? d[4] : d[0]}</p><div class="pips" aria-hidden="true">${d[3].map((_, i) => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</div><small>${z ? `${x} of ${z[0]} to ${z[1]}` : `${x} so far, the top title`}</small></div></li>`; }).join('')}</ul>
<h2>Old friends</h2><p class="soft">For the books you go back to, again and again.</p><ul class="shields doors">${Object.entries(FRIENDS).map(([k, d]) => { const x = t.friends[k], l = step(x, d[2]), z = goal(x, d[2]); return `<li ${how(HOW.friend(k, x))} class="${l < 0 ? 'locked' : ''}">${seal(`petal ${metal(l + 1)}`, d[1])}<div><strong>${l < 0 ? d[0] : d[2][l][1]}</strong><p>${l < 0 ? d[3] : d[0]}</p><div class="pips" aria-hidden="true">${d[2].map((_, i) => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</div><small>${z ? `${x} of ${z[0]} to ${z[1]}` : `${x} so far, the top title`}</small></div></li>`; }).join('')}</ul>
<h2>Worlds</h2><p class="soft">Every world has its own titles to rise through.</p><ul class="shields worlds">${worlds.map(([w, x]) => { const l = step(x, titles(w)), z = goal(x, titles(w)); return `<li ${how(HOW.world(w, x))} class="${l < 0 ? 'locked' : ''}">${seal(`gem6 ${worldMetal(l + 1)}`, face(w, l))}<div><strong>${l < 0 ? 'Not started' : titles(w)[l][1]}</strong><p>${w}</p><div class="pips" aria-hidden="true">${RUNGS.map((_, i) => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</div><small>${z ? `${x} of ${z[0]} to ${z[1]}` : `${count(x)} read, the top title`}</small></div></li>`; }).join('')}</ul>
<h2>Genre badges</h2><ul class="shields">${fields.map(([g, x]) => { const l = step(x, LEVELS), z = goal(x, LEVELS); return `<li ${how(HOW.genre(g, x))} class="${l < 0 ? 'locked' : ''}">${seal(`shield ${metal(l + 1)}`, GENRES[g])}<div><strong>${field(g)}</strong><p>${l < 0 ? 'Not started' : LEVELS[l][1]}</p><div class="pips" aria-hidden="true">${LEVELS.map((_, i) => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</div><small>${z ? `${x} of ${z[0]} to ${z[1]}` : `${count(x)} read`}</small></div></li>`; }).join('')}</ul>
<h2>Series badges <small>${own.length} won</small></h2><ul class="coins">${f0?.kind ? `<li ${how('For starting this library. There is only one, and it is yours.')}>${seal('crest gold', 'feather')}<strong>Founder</strong><small>${niceDate(f0.got)}</small></li>` : ''}${own.map((b) => { const s = t.series[b.name]?.b || { series: b.name, title: b.name }; return `<li ${how(HOW.series(b, t.series[b.name]))} role="button" data-do="seriesbadge" data-v="${esc(b.name)}">${seal(`coin ${esc(b.kind)}`, crest(s), tint(s))}<strong>${esc(b.name)}</strong><small>${b.got ? niceDate(b.got) : 'Legacy'}</small></li>`; }).join('')}</ul>
${todo.length ? `<details><summary>${todo.length} still to win</summary><ul class="coins">${todo.map((s) => `<li ${how(HOW.todo(s))} class="locked">${seal('coin', crest(s.b), tint(s.b))}<strong>${esc(s.name)}</strong><small>${s.read} of ${s.all} read</small></li>`).join('')}</ul></details>` : ''}
<h2>Book stamps <small>${t.n} collected</small></h2><p class="soft">One for every book you finish.</p><div class="album">${stamps.slice(0, everyStamp ? 1e4 : 36).map((b) => `<button type="button" data-k="st-${esc(b.id)}" data-do="open" data-v="${esc(b.id)}" data-how="${esc(`${b.title}${finishes(b)[0] ? `, finished ${niceDate(finishes(b)[0].finished)}` : ''}${timesRead(b) > 1 ? `. Read ${times(timesRead(b))}.` : ''}`)}" aria-label="${esc(b.title)}">${stamp(b)}</button>`).join('')}</div>${stamps.length > 36 ? `<p><button type="button" data-k="allstamps" data-do="allstamps">${everyStamp ? 'Show fewer' : `Show all ${stamps.length}`}</button></p>` : ''}</section>`;
}
let told = null, toldAt = 0;
function tell(el) {
  const box = $('#how'); told = el;
  if (!el?.isConnected) { box.hidden = true; return; }
  box.textContent = el.dataset.how; box.hidden = false; toldAt = el.getBoundingClientRect().top;
  const r = ($('.seal,.stamp', el) || el).getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2)) + 'px'; box.style.top = (r.top > h + 20 ? r.top - h - 8 : r.bottom + 8) + 'px';
}
document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'mouse') return; const el = e.target.closest?.('[data-how]'); if (el !== told) tell(el); });
document.addEventListener('focusin', (e) => tell(e.target.closest?.('[data-how]')));
document.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { const el = e.target.closest?.('li[data-how]:not([data-do])'), next = el === told ? null : el; setTimeout(() => tell(next), 30); } });
document.addEventListener('scroll', () => { if (told && Math.abs(told.getBoundingClientRect().top - toldAt) > 3) tell(null); }, true);
/** The prize-giving. The first prize gets the stage, the rest stand beside it. */
function party(name, prizes, body, slip) {
  const el = $('#party');
  el.innerHTML = `<div class="stage"><i class="rays"></i>${prizes[0]}</div>${prizes.length > 1 ? `<div class="also">${prizes.slice(1, 6).join('')}</div>` : ''}<h2 id="partyname">${esc(name)}</h2>${body}<div class="row"><button type="button" class="main" data-do="endparty" autofocus>Keep going</button><button type="button" data-do="toparty">See my trophies</button></div>${slip ? '<button type="button" class="plain" data-do="mistake">Oops, that was a mistake</button>' : ''}`;
  if (!el.open) el.showModal(); LINES.draw();
  move(el, [{ opacity: 0, transform: 'translateY(30px) scale(.94)' }, {}], { duration: 360 });
  move($('.stage > :last-child', el), [{ transform: 'scale(0) rotate(-200deg)' }, { transform: 'scale(1.18) rotate(12deg)', offset: .62 }, { transform: 'scale(.96) rotate(-3deg)', offset: .82 }, {}], { duration: 950, delay: 120, fill: 'backwards', easing: 'cubic-bezier(.3,.7,.3,1)' });
  el.querySelectorAll('.also > *').forEach((x, i) => move(x, [{ opacity: 0, transform: 'scale(.2)' }, { transform: 'scale(1.15)', offset: .7 }, {}], { duration: 420, delay: 700 + i * 130, fill: 'backwards' }));
  el.querySelectorAll('.fill i').forEach((x, i) => move(x, [{ transform: `scaleX(${x.dataset.from / parseFloat(x.style.width) || 0})` }, {}], { duration: 900, delay: 800 + i * 200, fill: 'backwards' }));
  setTimeout(() => cheer(el), 380); fanfare();
}
/** Every book of a series she has finished, drawn standing in a row. */
const seriesLines = (name) => { const l = [...new Map(inOrder(name).map((b) => [b.num ?? b.id, b])).values()]; return l.length > 1 ? LINES.place('row', { titles: l.map((b) => b.title) }, 'Run a finger along them') : ''; };
function showSeries(name) {
  const b = db.Badges.get(badgeId(name)), el = $('#quoting');
  el.innerHTML = `<h2 id="quotingname">${esc(name)}</h2><p class="soft">${esc(HOW.series(b, tally().series[name]))}</p>${seriesLines(name)}${likeRow(name, inOrder(name).concat(books().filter((x) => x.series === name)), true)}<div class="row"><button type="button" class="main" data-do="endquote">Close</button></div>`;
  el.showModal(); LINES.draw();
}
function celebrate(before, rows) {
  const now = tally(), done = rows.find(([t, , x]) => t === 'Reads' && x.finished), b = done && db.Books.get(done[2].book_id), prizes = [], lines = []; let set = '';
  const rank = step(now.n, RANKS), up = goal(now.n, RANKS);
  if (rank > step(before.n, RANKS)) { prizes.push(seal('crest', RANKS[rank][2])); lines.push(`New rank: ${RANKS[rank][1]}`); }
  const news = rows.filter(([t, , x]) => t === 'Badges' && x.kind in DOORS).map(([, , x]) => x), first = news[0] && db.Books.get(news[0].book);
  for (const x of news) if (x.kind === 'newseries' || x.kind === 'newauthor' || x.kind === 'newpath') { prizes.push(seal('arch l3', x.kind === 'newseries' ? crest(first) : DOORS[x.kind][1], tint(first))); lines.push(x.kind === 'newseries' ? `A new door opens: ${x.name}` : x.kind === 'newauthor' ? `First time reading ${x.name}` : `A path less travelled: ${x.name}`); }
  for (const k in DOORS) { const l = step(now.doors[k], DOORS[k][3]); if (l > step(before.doors[k], DOORS[k][3])) { prizes.push(seal(`arch ${doorMetal(l + 1)}`, DOORS[k][1])); lines.push(`${DOORS[k][0]}: you are now ${DOORS[k][3][l][1]}`); } }
  for (const k in FRIENDS) { const l = step(now.friends[k], FRIENDS[k][2]); if (l > step(before.friends[k], FRIENDS[k][2])) { prizes.push(seal(`petal ${metal(l + 1)}`, FRIENDS[k][1])); lines.push(`${FRIENDS[k][0]}: you are now ${FRIENDS[k][2][l][1]}`); } }
  for (const [t, , x] of rows) if (t === 'Badges' && x.kind === 'earned') { const s = now.series[x.name].b; prizes.push(seal('coin earned', crest(s), tint(s))); lines.push(`You finished all of ${x.name}`); set = seriesLines(x.name) + likeRow(x.name, books().filter((y) => y.series === x.name), true); }
  for (const g in now.genres) { const l = step(now.genres[g], LEVELS); if (l > step(before.genres[g] || 0, LEVELS)) { prizes.push(seal(`shield ${metal(l + 1)}`, GENRES[g])); lines.push(`${LEVELS[l][1]} in ${field(g)}`); } }
  for (const w in now.worlds) { const l = step(now.worlds[w], RUNGS.map((x) => [x])); if (l > step(before.worlds[w] || 0, RUNGS.map((x) => [x]))) { prizes.push(seal(`gem6 ${worldMetal(l + 1)}`, face(w, l))); lines.push(`${w}: you are now ${WORLDS[w][3][l]}`); } }
  if (!b && !prizes.length) return; // ticking off an old book is not an event
  if (b) prizes.push(stamp(b));
  const s = b?.series && now.series[b.series], after = b && nextOf(b), n = after && !isRead(after) ? after : null;
  party(lines.shift() || (b && timesRead(b) > 1 ? 'Lovely to see you again' : 'Another one finished!'), prizes, `${set}${lines.slice(0, 5).map((x) => `<p><strong>${esc(x)}</strong></p>`).join('')}${b ? `<p>${esc(b.title)}${timesRead(b) > 1 ? `, read ${times(timesRead(b))}` : ' gets its stamp'}</p>` : ''}
${!b && first ? `<p class="soft">See how you like ${esc(first.title)}. The badge is yours either way.</p>` : ''}${s && s.read < s.all ? `<div class="gain"><span>${esc(s.name)}</span>${fill(before.series[b.series].read, s.read, s.all)}<small>${s.read} of ${s.all}</small></div>` : ''}${up && b ? `<div class="gain"><span>${up[1]}</span>${fill(before.n, now.n, up[0])}<small>${now.n} of ${up[0]}</small></div>` : ''}${n ? `<p class="soft">Next up: ${esc(n.title)}</p>` : ''}${b ? `<p><button type="button" class="plain" data-do="felt" data-v="${esc(done[1])}">Write how it felt</button></p>` : ''}`, true);
}
function foundersParty() {
  const t = tally(), r = step(t.n, RANKS), won = [...db.Badges.values()].filter((b) => b.kind === 'legacy').length;
  party('Founder of the library', [seal('crest gold', 'feather')], `<p>You built ${esc(db.Settings.get('library_name')?.value || 'this library')}. This badge is yours for good, and nobody else can win it.</p>${r >= 0 ? `<p class="soft">${count(t.n)} read already makes you a <strong>${RANKS[r][1]}</strong>${won ? `, with ${won} series ${won === 1 ? 'badge' : 'badges'} waiting` : ''}.</p>` : ''}`);
}
/** Three soft notes, only when sounds are on. */
function fanfare() {
  if (quiet() || !navigator.userActivation?.hasBeenActive) return;
  try {
    speaker ??= new AudioContext(); if (speaker.state === 'suspended') speaker.resume();
    [523, 659, 784, 1047].forEach((f, i) => { const t = speaker.currentTime + .15 + i * .11, o = speaker.createOscillator(), g = speaker.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.07, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .6); o.connect(g); g.connect(speaker.destination); o.start(t); o.stop(t + .65); });
  } catch { /* a device without sound just stays quiet */ }
}
/** What the look-up found. Other readers' stars stay hidden until she has given her own. */
function facts(b) {
  const l = [b.pages && `${b.pages} pages`, b.year && `First published ${b.year}`].filter(Boolean), star = (w, s, n) => s ? `<li>${w}: ${s} out of 5, from ${Number(n || 0).toLocaleString('en-IN')} ${n === 1 ? 'rating' : 'ratings'}</li>` : '';
  const stars = star('Apple Books', b.stars_apple, b.votes_apple) + star('Open Library', b.stars_open, b.votes_open);
  return !l.length && !stars && !b.isbn ? '' : `<h3>About the book</h3>${l.length ? `<p>${esc(l.join('. '))}.</p>` : ''}${b.isbn ? `<p class="soft">ISBN ${esc(b.isbn)}. Your copy may be another printing.</p>` : ''}${stars ? b.rating != null ? `<p style="margin-top:8px">What other readers gave it</p><ul class="stars">${stars}</ul>` : '<p class="soft">Give your own Overall score to see what other readers thought.</p>' : ''}`;
}
/* ---------- quotes: her own, and famous ones that wait for Dad ---------- */
/** How well a line stands on its own as something wise: big ideas said to everyone score, names and small talk lose. */
const BIG = /\b(life|live|lives|living|death|world|love|loved|courage|brave|bravery|choices?|happiness|truth|hope|dreams?|hearts?|friends?|friendship|fear|darkness|light|kind|kindness|wisdom|wise|time|power|evil|good|greatness|freedom|soul|strength|memory|grief|sorrow|joy|home|words|stories|imagination|understand|believe|forgive|trust|matters?|learn|path|wander|deeds|mind|peace|equals?|enemies|lost|remember|beauty|beautiful|pity|mercy|pain|sacrifice|destiny|fate|hate|hatred|anger|alone|change|honou?r|loyalty|secrets?|past|future)\b/g;
const ALL = /\b(we|us|our|ourselves|people|everyone|every|always|never|nobody|no one|nothing|those who|anyone|man|men|humans?|things|one's|it is|is not|not all|cannot|must|only|than|if you|what you|you want|yourself)\b/g;
function wise(text) {
  const t = String(text).trim(), low = t.toLowerCase(), names = (t.replace(/([.!?…:;]\s*["'“‘]?|["“‘(]|^)\s*[A-Z][\w'’]*/g, '$1').match(/\b(?!I\b|I['’])[A-Z][a-z]+/g) || []).length, talk = (low.match(/\b(okay|ok|hello|hey|er|um|oh|yeah|sir|professor|mr|mrs|miss|said|says|he|she|him|her|his|yesterday|tonight|today)\b/g) || []).length;
  return Math.min(4, new Set(low.match(BIG)).size * 1.5) + Math.min(3, new Set(low.match(ALL)).size) - names * 2.2 - talk * 1.2 - (t.match(/\?/g) || []).length * 1.5 - (t.match(/!/g) || []).length * .8 - (/\b(i|me|my)\b/.test(low) ? 1 : 0) - (t.length > 200 ? 1 : 0) - (t === t.toUpperCase() ? 3 : 0) - (/\[|\.\.\.|…/.test(t) ? 1 : 0);
}
const WISE = 1.5;
/** Lines from the first two look-ups stay out: ids with a w were never scored, and ids with a k could be under the wrong book. Lines Claude found stay only if she pinned or liked them. */
const found_ = (q) => q.state === 'wait' && q.text && !'wk'.includes(q.id[0]) && (q.src !== 'Claude' || q.pin || q.fave) && db.Books.has(q.book_id);
/** Her own quotes always show. A famous one shows once she has read the book, so nothing is given away and nobody has to sort them. */
const kept_ = (q) => q.text && (q.state === 'hers' || (q.state === 'yes' && db.Books.has(q.book_id) || found_(q)) && isRead(db.Books.get(q.book_id)));
const quotesOf = (id) => [...db.Quotes.values()].filter((q) => q.book_id === id && kept_(q));
const waiting = () => [...db.Quotes.values()].filter((q) => found_(q) && !kept_(q));
/** One pair of speech marks around it, unless the line has its own inside. */
const marks = (t) => { const x = String(t).trim(), core = x.replace(/^["“]|["”]$/g, ''); return /["“”]/.test(core) ? /^["“]/.test(x) ? esc(x) : `“${esc(x)}”` : `“${esc(core)}”`; };
const likeIt = (q) => `<button type="button" class="heart" data-k="fave-${esc(q.id)}" data-do="fave" data-v="${esc(q.id)}" ${press(!!q.fave)} aria-label="A favourite">${icon('g-hearts')}</button>`;
const quoteBlock = (q, whole) => { const b = db.Books.get(q.book_id); return `<figure class="quote${String(q.text).length > 220 ? ' long' : ''}" style="--g:${b ? tint(b) : COLOURS[0]}"><blockquote>${marks(q.text)}</blockquote>${q.why ? `<p class="why">${esc(q.why)}</p>` : ''}<figcaption>${whole && b ? `<button type="button" class="plain" data-k="qb-${esc(q.id)}" data-do="open" data-v="${esc(b.id)}">${esc(b.title)}</button>` : ''}${q.page ? `<span>${/^\d/.test(q.page) ? 'Page ' : ''}${esc(q.page)}</span>` : ''}<button type="button" class="plain" data-k="qe-${esc(q.id)}" data-do="editquote" data-v="${esc(q.id)}">Change</button>${likeIt(q)}</figcaption></figure>`; };
/** A new quote every minute, in a shuffled order that goes through all of them. Favourites are in it twice. */
let onShow = {};
function quoteNow() {
  const at = Math.floor(Date.now() / 6e4), same = onShow.at === at && db.Quotes.get(onShow.id);
  if (same && kept_(same)) return same; // liking one must not swap it under her finger
  const l = [...db.Quotes.values()].filter((q) => kept_(q) && String(q.text).length < 190).flatMap((q) => q.fave ? [[mix(q.id), q], [mix(q.id + ' again'), q]] : [[mix(q.id), q]]).sort((a, b) => a[0] - b[0]), q = l[at % l.length]?.[1];
  onShow = { at, id: q?.id };
  return q;
}
const mix = (id) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
setInterval(() => {
  const p = $('.today-quote p'), q = p && !document.hidden && quoteNow();
  if (!q || p.dataset.q === q.id || grab || drag || gliding || pulled) return; // quotes differ in height, so not while a hand is on the shelves
  const turnOver = () => { p.innerHTML = quoteLine(q); p.dataset.q = q.id; $('.today-quote .heart').outerHTML = likeIt(q); move(p, [{ opacity: 0, transform: 'translateY(6px)' }, {}], { duration: 420 }); }, a = move(p, [{}, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 260 });
  if (a) a.onfinish = turnOver; else turnOver();
}, 5000);
const quoteLine = (q) => `${marks(q.text)} <span class="soft">${esc(db.Books.get(q.book_id)?.title)}</span>`;
function quoteStrip() {
  const q = store.get('quoteoff') === today() ? null : quoteNow();
  return q ? `<div class="tip today-quote"><p data-q="${esc(q.id)}">${quoteLine(q)}</p>${likeIt(q)}<button type="button" class="round" data-k="quoteoff" data-do="quoteoff" aria-label="Put the quotes away for today">${icon('x')}</button></div>` : '';
}
let onlyFaves = false, liked = null; // liked: as it was when she opened the page, so nothing jumps while she taps
/* ---------- the quote wall: blank until she pins something, and hers to arrange ---------- */
const pinned = () => [...db.Quotes.values()].filter((q) => q.pin && kept_(q)).sort((a, b) => spot(a)[1] - spot(b)[1] || spot(a)[0] - spot(b)[0]);
/** Where a note hangs: how far across, in percent, and how far down, in pixels. */
const spot = (q) => { const [x, y] = String(q.pin).split(',').map(Number); return [Math.max(0, Math.min(100, x || 0)), Math.max(0, Math.min(6000, y || 0))]; };
function freeSpot() {
  const l = pinned().map(spot);
  for (let y = 20; ; y += 210) for (const x of [3, 34, 66, 97]) if (!l.some(([a, b]) => Math.abs(a - x) < 24 && Math.abs(b - y) < 180)) return `${x},${y}`;
}
const unquoted = (t) => String(t).replace(/^["“]+|["”]+$/g, '');
function wallPage() {
  const l = pinned(), deep = Math.max(0, ...l.map((q) => spot(q)[1])) + 300;
  return `<section class="wallroom"><div class="tools"><h2>Your quote wall</h2><div class="row"><button type="button" data-k="front" data-do="front" data-v="shelves">${icon('book')}Shelves</button><button type="button" class="main" data-k="pinone" data-do="pinone">${icon('plus')}Pin a quote</button></div></div>
<div class="board" style="min-height:max(${l.length ? deep : 0}px,calc(100dvh - 210px))">${l.map((q) => { const [x, y] = spot(q), b = db.Books.get(q.book_id), n = String(q.text).length; return `<button type="button" class="note${n > 160 ? ' long' : ''}" data-k="note-${esc(q.id)}" data-do="note" data-v="${esc(q.id)}" style="--x:${x};--y:${y}px;--g:${b ? tint(b) : COLOURS[0]};--turn:${mix(q.id) % 7 - 3}deg"><i></i><span>${esc(unquoted(q.text))}</span><small>${esc(b?.title)}</small></button>`; }).join('') || `<div class="blank">${LINES.place('board', { notes: [] }, 'A blank wall, all yours')}<p class="soft">Pin a quote you like, then drag it wherever you want it.</p></div>`}</div></section>`;
}
function pinOne() {
  const l = [...db.Quotes.values()].filter((q) => kept_(q) && !q.pin).sort((a, b) => (b.fave || 0) - (a.fave || 0) || String(b.added || '').localeCompare(String(a.added || ''))), el = $('#quoting');
  el.innerHTML = `<h2 id="quotingname">Pin a quote</h2>${l.length ? `<ul class="desk">${l.map((q) => `<li><p>${marks(q.text)} <span class="soft">${esc(db.Books.get(q.book_id)?.title)}</span></p><button type="button" data-do="pin" data-v="${esc(q.id)}">Pin it</button></li>`).join('')}</ul>` : `<p>${pinned().length ? 'Every quote you have is on the wall already.' : 'You have no quotes yet.'} Write one down and it can go up too.</p>`}<div class="row foot"><button type="button" data-do="endquote">Close</button><button type="button" class="main" data-do="newquote">Write a new one</button></div>`;
  el.showModal();
}
function openNote(id) {
  const q = db.Quotes.get(id), b = db.Books.get(q.book_id), el = $('#quoting');
  el.innerHTML = `<h2 id="quotingname">${esc(b?.title || 'A quote')}</h2><blockquote class="letter">${marks(q.text)}</blockquote>${q.why ? `<p class="soft">${esc(q.why)}</p>` : ''}<div class="row"><button type="button" class="main" data-do="endquote">Close</button><button type="button" data-do="unpin" data-v="${esc(id)}">Take it down</button></div>`;
  el.showModal();
}
/* A note follows the finger, and hangs where it is let go. On a phone the notes stand in a column instead. */
let held_ = null, justMoved = -1e9;
document.addEventListener('pointerdown', (e) => {
  const el = e.isPrimary && e.button === 0 && e.target.closest?.('.note'); if (!el || getComputedStyle(el).position !== 'absolute') return;
  held_ = { el, x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop, on: false };
});
document.addEventListener('pointermove', (e) => {
  if (!held_) return;
  const { el, x, y, left, top } = held_, dx = e.clientX - x, dy = e.clientY - y;
  if (!held_.on) { if (Math.hypot(dx, dy) < 7) return; held_.on = true; el.classList.add('lifted'); el.setPointerCapture?.(e.pointerId); }
  const wall = el.parentElement, room = wall.clientWidth - el.offsetWidth;
  held_.to = [room > 0 ? Math.max(0, Math.min(100, (left + dx) / room * 100)) : 0, Math.max(8, top + dy)];
  el.style.setProperty('--x', held_.to[0]); el.style.setProperty('--y', `${held_.to[1]}px`);
  if (held_.to[1] + el.offsetHeight + 24 > wall.clientHeight) wall.style.minHeight = `${held_.to[1] + el.offsetHeight + 60}px`;
});
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => {
  const h = held_; held_ = null; if (!h?.on) return;
  justMoved = performance.now(); h.el.classList.remove('lifted');
  change('Quotes', h.el.dataset.v, { pin: h.to.map((n) => Math.round(n * 10) / 10).join(',') });
});
/** On the Quotes page, the wall is seen from across the room, and is the way in. */
const wall = () => { const l = pinned(); return `<div class="pinned">${LINES.place('board', { notes: l.slice(0, 12).map((q) => `“${unquoted(q.text)}” ${db.Books.get(q.book_id)?.title || ''}`) }, l.length ? 'Your quote wall. Touch a note to read it.' : 'Your quote wall is blank. Pin the first one.')}<p><button type="button" data-k="front" data-do="front" data-v="wall">Go to the wall</button></p></div>`; };
function quotes() {
  const all = [...db.Quotes.values()].filter(kept_), fave = (q) => liked.has(q.id); liked ||= new Set(all.filter((q) => q.fave).map((q) => q.id));
  const l = all.filter((q) => !onlyFaves || q.fave || fave(q)).sort((a, b) => fave(b) - fave(a) || String(b.added).localeCompare(String(a.added)) || (a.id < b.id ? 1 : -1));
  return `<section class="wallpage"><div class="tools"><h2>Quotes</h2><div class="row">${onlyFaves || all.some((q) => q.fave) ? `<button type="button" data-k="onlyfaves" data-do="onlyfaves" ${press(onlyFaves)}>${icon('g-hearts')}Favourites</button>` : ''}<button type="button" data-k="findquote" data-do="findquote">${icon('search')}Find a quote</button><button type="button" class="main" data-k="addquote" data-do="addquote">${icon('plus')}Add a quote</button></div></div>${wall()}${l.length ? `<div class="wall-of">${l.map((q) => quoteBlock(q, true)).join('')}</div>` : onlyFaves ? '<p class="soft">No favourites yet. Tap the heart on a quote you love.</p>' : '<p class="soft">A line that made you laugh, shiver or read it twice. Add the first one, from any book.</p>'}</section>`;
}
/** The form sits outside the page, so a sync can never wipe what she is typing. */
function askQuote(b, q) {
  const el = $('#quoting');
  el.innerHTML = `<form id="quoteform" data-id="${esc(q?.id)}"><h2 id="quotingname">${q ? 'Change this quote' : 'Add a quote'}</h2>${b ? `<p class="soft">${esc(b.title)}</p><input type="hidden" name="book" value="${esc(b.id)}">` : `<label>Which book?<input name="title" list="booktitles" required autocomplete="off" placeholder="Start typing the title"></label><datalist id="booktitles">${books().map((x) => `<option value="${esc(x.title)}">${esc(x.author)}</option>`).join('')}</datalist>`}
<label>The words<textarea name="text" rows="5" maxlength="1500" required placeholder="A line or a whole passage">${esc(q?.text)}</textarea></label><label>Page, if you know it<input name="page" inputmode="numeric" maxlength="12" value="${esc(q?.page)}"></label><label>Why you like it<input name="why" maxlength="200" value="${esc(q?.why)}"></label><p class="error" role="alert"></p>
<div class="row"><button class="main">Save</button><button type="button" data-do="endquote">Cancel</button>${q ? `<button type="button" class="plain" data-do="dropquote" data-v="${esc(q.id)}">Remove</button>` : ''}</div></form>`;
  el.showModal(); $(b ? 'textarea' : 'input', el).focus();
}
/* ---------- find a quote: she looks on a quotes site, copies a line she likes and brings it back ---------- */
function findQuote(b) {
  const el = $('#quoting'), q = b && encodeURIComponent(`${b.title} ${writer(b)}`.trim()), room = b && encodeURIComponent(`site:bookroo.com/quotes "${b.title}"`);
  el.innerHTML = !b ? `<form id="findbook"><h2 id="quotingname">Find a quote</h2><label>From which book?<input name="title" list="readtitles" required autocomplete="off" placeholder="A book you have finished"></label><datalist id="readtitles">${books().filter(isRead).map((x) => `<option value="${esc(x.title)}">${esc(x.author)}</option>`).join('')}</datalist><p class="error" role="alert"></p><div class="row"><button class="main">Next</button><button type="button" data-do="endquote">Cancel</button></div></form>`
    : `<form id="foundform" data-id="${esc(b.id)}"><h2 id="quotingname">Find a quote</h2><p class="soft">${esc(b.title)}</p><h3>1. Look for one you like</h3><div class="row"><a class="button" href="https://www.goodreads.com/quotes/search?q=${q}" target="_blank" rel="noopener">Goodreads</a><a class="button" href="https://www.google.com/search?safe=active&q=${room}" target="_blank" rel="noopener">Bookroo</a>${b.author ? `<button type="button" data-do="morequotes" data-v="${esc(b.id)}">Wikiquote</button>` : ''}</div>
<h3>2. Copy it, come back and paste it here</h3><label class="sr" for="foundwords">The words</label><textarea id="foundwords" name="text" rows="4" maxlength="1500" required placeholder="The words you copied"></textarea><label>Page, if you know it<input name="page" inputmode="numeric" maxlength="12"></label><p class="error" role="status"></p><div class="row"><button class="main">Keep it</button><button type="button" data-do="pastequote">Paste</button><button type="button" class="plain" data-do="endquote">Close</button></div></form>`;
  if (!el.open) el.showModal();
}
/** What a quotes site puts around the words goes: the marks, the author and title after a dash, tags and likes. */
function tidyQuote(text, b) {
  let t = String(text).split('\n').map((l) => l.trim()).filter((l) => l && !/^(tags?:|likes?$|[\d,.]+k? likes?$|share|read more|copy$)/i.test(l)).join(' ');
  const cut = [...t.matchAll(/[―—–-]+\s*/g)].find((m) => { const tail = bare(t.slice(m.index)); return tail && (writer(b) && tail.startsWith(bare(writer(b))) || tail.startsWith(bare(b.title))) && m.index > 8; });
  if (cut) t = t.slice(0, cut.index);
  return t.trim().replace(/^["“”']+|["“”]+$/g, '').trim();
}
async function pasteQuote() {
  const box = $('#foundwords');
  try { box.value = tidyQuote(await navigator.clipboard.readText(), db.Books.get($('#foundform').dataset.id)); if (!box.value) $('#foundform .error').textContent = 'Nothing is copied yet.'; }
  catch { box.focus(); $('#foundform .error').textContent = 'Press and hold in the box, then choose Paste.'; }
}
function keepFound(t, d) {
  const b = db.Books.get(t.dataset.id), text = tidyQuote(d.text || '', b), note = $('.error', t);
  if (text.length < 3) return void (note.textContent = 'Paste the words first.');
  if (quotesOf(b.id).some((q) => bare(q.text) === bare(text))) return void (note.textContent = 'You have this one already.');
  change('Quotes', 'q' + crypto.randomUUID(), { book_id: b.id, text, page: d.page || null, why: null, state: 'hers', added: today() });
  t.reset(); note.textContent = 'Kept with your quotes. Paste another, or close.';
}
let pinNext = false; // a quote written from the wall goes straight up
function saveQuote(t, d) {
  const b = d.book ? db.Books.get(d.book) : books().find((x) => plain(x.title) === plain(d.title));
  if (!b) { $('.error', t).textContent = 'Pick a book from the list.'; return; }
  if (!d.text) return;
  const id = t.dataset.id, fields = { text: d.text, page: d.page || null, why: d.why || null };
  change('Quotes', id || 'q' + crypto.randomUUID(), id ? fields : { book_id: b.id, ...fields, state: 'hers', added: today(), ...(pinNext ? { pin: freeSpot() } : {}) }, id ? 'Quote changed.' : undefined);
  if (!id) say(pinNext ? 'Pinned to your wall.' : 'Kept with your quotes.');
  pinNext = false;
  $('#quoting').close();
}
/** Wikiquote, asked politely: which pages exist first, fifty at a time, and then only those. */
async function wiki(q) {
  await turn('wiki', 1000);
  const r = await fetch('https://en.wikiquote.org/w/api.php?format=json&formatversion=2&origin=*&redirects=1&' + q, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Wikiquote answered ${r.status}.`);
  const a = await r.json();
  if (a.error && a.error.code !== 'missingtitle') throw new Error('Wikiquote is busy.'); // it says so inside a normal answer
  return a;
}
const hasWords = (big, small) => !!small && ` ${big} `.includes(` ${small} `);
/** The words of one entry, without who says it, where it stands, or the notes under it. */
function lineOf(li) {
  const c = li.cloneNode(true); c.querySelectorAll('ul,dl,ol,sup,style').forEach((x) => x.remove()); c.querySelectorAll('br').forEach((x) => x.replaceWith(' '));
  const flat = (x) => x.textContent.replace(/\s+/g, ' ').trim(), who = c.querySelector('b,strong'), name = who ? flat(who) : '';
  let t = flat(c);
  if (name && name.length < 40 && t.startsWith(name) && /^:?\s*$/.test(t.slice(name.length, name.length + 1)) && (name.endsWith(':') || t[name.length] === ':')) { t = t.slice(name.length).replace(/^:/, '').trim(); who.remove(); }
  else if (li.matches('dd')) t = t.replace(/^[A-Z][\w.'’]*( [A-Z][\w.'’]*){0,2}: /, '');
  const bold = [...c.querySelectorAll('b,strong')].reduce((n, x) => n + x.textContent.length, 0) > t.length / 2; // editors put the best-known lines in bold
  t = t.replace(/\s*\((p|pp|page|pages|ch|chapter)\b[^)]*\)\.?$/i, '').replace(/([.!?]["”'’]?|["”])\s*[—–-]\s*[A-Z][^.!?]{2,60}$/, '$1').trim();
  return [t, bold];
}
/** The quotes on a page, or only those under this book's heading when the page is about a series or an author. */
function pickQuotes(html, b, whole, all) {
  const doc = new DOMParser().parseFromString(html, 'text/html'), root = $('.mw-parser-output', doc) || doc.body, out = [], me = bare(b.title);
  const parts = [...root.querySelectorAll('h2,h3,h4,p,ul,dl')].filter((el) => !el.parentElement.closest('ul,ol,dl,table,nav,.toc,#toc,.navbox'));
  const hit = (t, x) => t === x || t.length > 8 && x.endsWith(' ' + t) || x.length > 8 && t.endsWith(' ' + x), title = (h) => bare(h.textContent.replace(/\[.*?\]/g, ''));
  if (whole) {
    // the page has to say it is a book by this author: many titles are also a subject, a film or a game
    const first = parts.findIndex((el) => !el.matches('p')), intro = bare(parts.slice(0, first < 0 ? undefined : first).map((el) => el.textContent).join(' ')).slice(0, 600);
    const at = (r) => { const n = intro.search(r); return n < 0 ? 1e4 : n; };
    if (!hasWords(intro, surname(b)) || at(/\b(film|movie|television|tv|video game|musical)\b/) < at(/\b(novels?|novella|books?|story|stories|play|series of|collection|trilogy|memoir|diary|poems?|comics?)\b/)) return [];
    // a page with a heading for another book of the series is about them all
    const others = b.series ? books().filter((x) => x.series === b.series && bare(x.title) !== me).map((x) => bare(x.title)) : [];
    if (parts.some((el) => el.matches('h2,h3,h4') && others.includes(title(el)))) whole = false;
  }
  let on = whole, deep = 0, off = 0;
  for (const el of parts) {
    if (el.matches('h2,h3,h4')) {
      const level = Number(el.tagName[1]), t = title(el);
      if (off && level <= off) off = 0;
      if (!off && /^(about|quot\w+ about|external|see also|references|notes|cast|taglines|misattributed|disputed|sources?|reviews?|criticism|praise|commentary|reception|adaptations?|films?|others on)\b/.test(t) && t !== me) off = level;
      if (!whole) { if (hit(t, me)) { on = true; deep = level; } else if (on && level <= deep) on = false; }
    } else if (on && !off && el.matches('ul,dl')) for (const li of el.children) {
      const [t, bold] = lineOf(li);
      if (t.length >= 30 && t.length <= (all ? 500 : 240) && !/https?:|ISBN/.test(t) && !out.some((x) => x[1] === t)) out.push([wise(t) + (bold ? 3 : 0), t]);
    }
  }
  // only the famous and the wise, best first
  out.sort((a, b) => b[0] - a[0]);
  return (all ? out : out.filter(([n]) => n >= WISE).slice(0, 3)).map(([, t]) => t);
}
const clean = (t) => String(t).replace(/\(.*?\)/g, ' ').replace(/[#<>[\]|{}]/g, ' ').replace(/\s+/g, ' ').trim();
const placesFor = (b) => [[clean(b.title), true], [clean(b.series), false], [writer(b), false]].filter(([x]) => x);
/** A title can lead to a page about the whole series. Then only the lines under the book's own heading are from that book. */
const about = (page, title) => hasWords(bare(page), bare(title));
const wikiText = async (t) => (await wiki('action=parse&prop=text&page=' + encodeURIComponent(t))).parse?.text || '';
/** Which of these names (fifty at most) have a page, and what the page is called. */
async function wikiPages(names) {
  const a = (await wiki('action=query&titles=' + encodeURIComponent(names.join('|')))).query || {}, to = Object.fromEntries([...(a.normalized || []), ...(a.redirects || [])].map((x) => [x.from, x.to])), there = new Set((a.pages || []).filter((x) => !x.missing && !x.invalid).map((x) => x.title));
  return names.flatMap((x) => { let t = x; for (let i = 0; i < 3 && to[t]; i++) t = to[t]; return there.has(t) ? [[x, t]] : []; });
}
/** Every line Wikiquote has for one book, best first, to pick from by hand. */
async function moreQuotes(b) {
  const el = $('#quoting'), page = (body) => { el.innerHTML = `<h2 id="quotingname">Find more quotes</h2><p class="soft">${esc(b.title)}</p>${body}<div class="row foot"><button type="button" data-do="endquote">Close</button></div>`; };
  page('<div class="job unsure" role="status"><span>Looking in Wikiquote…</span><div class="fill"><i></i></div></div>'); el.showModal();
  const here = el.firstChild, open = () => el.open && el.firstChild === here; // she may have closed it, or opened something else
  try {
    const real = new Map(await wikiPages([...new Set(placesFor(b).map(([x]) => x))])), out = [], have = new Set(quotesOf(b.id).map((q) => bare(q.text)));
    for (const [x, whole] of placesFor(b)) if (real.has(x) && open()) out.push(...pickQuotes(await wikiText(real.get(x)), b, whole && about(real.get(x), x), true));
    if (!open()) return;
    const l = [...new Set(out)].filter((t) => !have.has(bare(t))).slice(0, 80);
    page(l.length ? `<p>${l.length} ${l.length === 1 ? 'line' : 'lines'}, the best known and wisest first. Add as many as you like.</p><ul class="desk">${l.map((t) => `<li><p>${marks(t)}</p><button type="button" data-do="takequote" data-v="${esc(b.id)}" data-text="${esc(t)}">${icon('plus')}Add</button></li>`).join('')}</ul>` : `<p>Wikiquote has ${have.size ? 'no more lines' : 'no lines'} from this book. You can still type in your own with "Add a quote".</p>`);
  } catch (x) { if (open()) page(`<p class="error" role="alert">${/^Wikiquote/.test(x.message) ? esc(x.message) : 'Wikiquote could not be reached.'} Try again in a few minutes.</p>`); }
}
let quest = null;
async function seekQuotes() {
  const me = quest = { on: true, t0: Date.now(), note: 'Asking Wikiquote which books it knows…', got: 0 }, show = () => { if (route().view === 'dad' && !typing()) draw(); else showJobs(); };
  show();
  try {
    const taken = new Set([...db.Quotes.values()].filter((q) => q.text && (q.state === 'hers' || q.state === 'yes' || (q.fave || q.src === 'Claude') && found_(q))).map((q) => bare(q.text))), stands = new Set(), seen = new Set();
    // of two copies, the one she has read comes first, or its quotes would wait for the other
    const l = books().sort((a, b) => isRead(b) - isRead(a)).filter((b) => { const k = bare(b.title) + surname(b); if (seen.has(k) || !b.author || b.genre === 'Picture book') return false; seen.add(k); return true; });
    const names = [...new Set(l.flatMap((b) => [clean(b.title), b.series && clean(b.series), writer(b)]).filter(Boolean))], real = new Map(), pages = new Map();
    for (let n = 0; n < names.length && me.on; n += 50) {
      for (const [x, t] of await wikiPages(names.slice(n, n + 50))) real.set(x, t);
    }
    const read = async (t) => { if (!pages.has(t)) pages.set(t, await wikiText(t)); return pages.get(t); };
    const some = l.filter((b) => real.has(clean(b.title)) || real.has(clean(b.series)) || real.has(writer(b)));
    for (const [n, b] of some.entries()) {
      if (!me.on) break;
      me.n = n; me.of = some.length; me.note = `Looking for ${b.title}…`; show();
      let found = [];
      for (const [x, whole] of placesFor(b)) if (!found.length && real.has(x)) found = pickQuotes(await read(real.get(x)), b, whole && about(real.get(x), x));
      for (const t of found) {
        const h = mix(b.id + t).toString(36), id = 'm' + h, was = db.Quotes.get(id)?.state;
        if (taken.has(bare(t)) || was === 'no' || was === 'yes' || db.Quotes.get('k' + h)?.state === 'no') continue;
        taken.add(bare(t)); stands.add(id);
        if (was !== 'wait') { write('Quotes', id, { book_id: b.id, text: t, state: 'wait', added: today(), src: 'Wikiquote' }, true); me.got++; }
      }
      if (found.length) save();
    }
    // after a full search, whatever an earlier one put in and this one would not is taken out
    if (me.on) for (const q of db.Quotes.values()) if (found_(q) && !q.fave && q.src !== 'Claude' && !stands.has(q.id)) write('Quotes', q.id, { state: 'old' }, true);
    me.note = `${me.on ? 'Done' : 'Stopped'}. ${me.got ? `${me.got} new ${me.got === 1 ? 'quote' : 'quotes'} found.` : 'Nothing new was found.'}`;
  } catch (x) { me.note = `${/^Wikiquote/.test(x.message) ? x.message : 'Wikiquote could not be reached.'} ${me.got ? 'What was found is saved. ' : ''}Try again in a few minutes.`; }
  me.on = false; save(); syncSoon(); show();
}
function quoteDesk() {
  const l = waiting(), on = [...db.Quotes.values()].filter((q) => kept_(q) && q.state !== 'hers').length;
  return `<h3>Famous quotes</h3><p>Finds lines on <a href="https://en.wikiquote.org" target="_blank" rel="noopener">Wikiquote</a>. Each one shows once she has read the book.</p>${quest?.note ? `<p role="status">${esc(quest.note)}</p>` : ''}${on || l.length ? `<p><strong>${on} on her wall. ${l.length} waiting for her to finish the book.</strong></p>` : ''}<p><button type="button" data-k="seek" data-do="seek">${quest?.on ? 'Stop' : 'Look for quotes'}</button></p>`;
}
/* ---------- what to read next: my guess, bent towards what her own scores and rereads say ---------- */
const sized = (b) => { const t = tagsOf(b); return b.pages ? b.pages <= 200 ? 'quick' : b.pages >= 400 ? 'big' : '' : t.includes('Quick read') ? 'quick' : t.includes('Big book') ? 'big' : ''; };
const traits = (b) => [['s:' + b.series, b.series ? .6 : 0], ['a:' + writer(b), writer(b) ? .5 : 0], ['k:' + symbol(b), .25], ...tagsOf(b).map((t) => ['t:' + t, .15])];
/** What each author, series, kind and tag does to her score, trusted more the more books say so. A book read three times is loved, rated or not. */
function taste() {
  const known = books().map((b) => [b, b.rating ?? (timesRead(b) > 2 ? 9 : null)]).filter(([, r]) => r != null), mean = known.reduce((n, [, r]) => n + r, 0) / (known.length || 1), sum = {};
  for (const [b, r] of known) for (const [k] of traits(b)) { const x = sum[k] ||= [0, 0]; x[0] += r - mean; x[1]++; }
  return { pull: Object.fromEntries(Object.entries(sum).map(([k, [d, n]]) => [k, d / (n + 3)])), loved: known.filter(([, r]) => r >= 8).map(([b]) => b) };
}
const suits = (b, t) => Math.max(0, Math.min(10, (b.guess ?? 6) + traits(b).reduce((n, [k, w]) => n + (t.pull[k] || 0) * w * 2, 0)));
/** The loved book this one is most like, for the reason under it. */
function likeness(b, t) {
  const tags = tagsOf(b); let best = null, top = 1.5;
  for (const x of t.loved) { if (x.series && x.series === b.series) continue; const n = tagsOf(x).filter((y) => tags.includes(y)).length + (symbol(x) === symbol(b) ? 1.2 : 0) + (writer(x) && writer(x) === writer(b) ? 2 : 0); if (n > top) { top = n; best = x; } }
  return best;
}
let mood = { m: [], size: '', skip: 0 }; const notNow = new Set();
function why(b, t, begun) {
  if (begun) return `Next in ${b.series}`;
  const x = likeness(b, t), best = METERS.map(([m, w]) => [val(b, m) ?? 0, w]).filter(([v]) => v >= 8).sort((a, c) => c[0] - a[0]).slice(0, 2).map(([, w]) => w.toLowerCase());
  return x ? `If you loved ${x.series || x.title}` : best.length ? `Strong on ${best.join(' and ')}` : b.series ? 'A series to start' : 'On your shelves, waiting';
}
/** Unread books she could start today: of a series, only the next one. */
function ready() {
  const seen = new Set(books().filter((b) => b.series && state(b) === 'Reading').map((b) => b.series)), t = tally(), l = []; // what comes after today's book is already in the panel
  for (const b of books()) {
    if (state(b) !== 'Unread' || b.genre === 'Picture book' || b.fit && (b.fit < 2 || b.fit > 4) || notNow.has(b.id)) continue;
    if (b.series && b.num != null) { if (seen.has(b.series)) continue; seen.add(b.series); const n = inOrder(b.series).find((x) => state(x) === 'Unread'); if (n && !notNow.has(n.id)) l.push([n, t.series[b.series].read > 0]); } else l.push([b, false]);
  }
  return l;
}
const bookTile = (b, says, extra = '') => `<li><button type="button" class="cover" style="${paint(b)}" data-k="nr-${esc(b.id)}" data-do="open" data-v="${esc(b.id)}" aria-label="${esc(b.title)}">${icon(symbol(b))}<span>${esc(b.title)}</span>${front(b)}</button><div><strong>${esc(b.title)}</strong><p class="soft">${esc(says)}</p>${extra}</div></li>`;
/* ---------- if you liked this: unread books and wishes most like a book or its series ---------- */
const MANNER = new Set(TAGS['How it reads']);
const profile = (l) => { const n = {}; l.flatMap(tagsOf).forEach((t) => { n[t] = (n[t] || 0) + 1; }); return { tags: Object.keys(n).filter((t) => n[t] >= l.length / 2), at: METERS.map(([m]) => { const v = l.map((b) => val(b, m)).filter((x) => x != null); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; }) }; };
function likeThis(name) {
  const units = new Map(), t = taste();
  for (const b of books()) { const k = b.series || b.id; units.has(k) ? units.get(k).push(b) : units.set(k, [b]); }
  const all = new Map([...units].map(([k, l]) => [k, profile(l)])), often = {}, me = all.get(name);
  for (const { tags } of all.values()) for (const x of tags) often[x] = (often[x] || 0) + 1;
  const rare = (l) => l.reduce((n, x) => n + Math.log(1 + all.size / (often[x] || 1)), 0); // a shared rare tag says more than a common one
  const near = (p) => { const both = me.tags.filter((x) => p.tags.includes(x)), gaps = me.at.map((v, i) => v == null || p.at[i] == null ? 5 : v - p.at[i]); return { both: both.filter((x) => !MANNER.has(x)).sort((a, b) => (often[a] || 0) - (often[b] || 0)), n: .6 * rare(both) / (rare([...new Set([...me.tags, ...p.tags])]) || 1) + .4 * Math.max(0, 1 - Math.hypot(...gaps) / 12) }; };
  const best = (l, most) => l.filter((x) => x.both.length && x.n > (x.both.length > 1 ? .38 : .5)).sort((a, b) => b.n + b.lift - a.n - a.lift).slice(0, most);
  return {
    here: best(ready().filter(([b, begun], i, l) => !begun && (b.series || b.id) !== name && (!b.series || l.findIndex(([x]) => x.series === b.series) === i)).map(([b]) => ({ b, ...near(all.get(b.series || b.id)), lift: (suits(b, t) - 7) * .04 })), 3),
    wish: best([...db.Wishlist.values()].filter((w) => w.title && w.tags && ['To buy', 'In cart'].includes(w.status)).map((w) => ({ w, ...near(profile([w])), lift: ((w.match ?? 7) - 7) * .04 })), 1)
  };
}
function likeRow(name, l, away) {
  if (!l.length || l[0].genre === 'Picture book') return '';
  const { here, wish } = likeThis(name), says = (x) => { const t = x.both.slice(0, 3).join(', ').toLowerCase(); return t[0].toUpperCase() + t.slice(1); };
  if (!here.length && !wish.length) return '';
  return `<h3>If you liked ${esc(l[0].series || 'this')}</h3><ul class="shelfy liked">${here.map((x) => { const h = bookTile(x.b, says(x)); return away ? h.replace('data-do="open"', 'data-do="hers"') : h; }).join('')}${wish.map((x) => `<li><button type="button" class="wishgo" data-k="lw-${esc(x.w.id)}" data-do="towish" aria-label="${esc(x.w.title)}, on the wishlist">${wishFace(x.w)}</button><div><strong>${esc(x.w.title)}</strong><p class="soft">${esc(says(x))}</p><p class="soft">${x.w.status === 'In cart' ? 'On the way' : 'On your wishlist'}</p></div></li>`).join('')}</ul>`;
}
/** Loved books she has not opened for two months. */
function oldFriends() {
  const recent = (b) => finishes(b)[0]?.finished > dayBack(60);
  return books().filter((b) => state(b) === 'Read' && b.genre !== 'Picture book' && !recent(b) && (b.rating >= 8 || timesRead(b) > 1)).sort((x, y) => (y.rating ?? 8) + timesRead(y) * .4 - (x.rating ?? 8) - timesRead(x) * .4);
}
function nextRead() {
  const t = taste(), all = ready().map(([b, begun]) => ({ b, begun, n: suits(b, t) + mood.m.reduce((n, m) => n + ((val(b, m) ?? 0) - 5) * .8, 0) })).filter(({ b }) => mood.m.every((m) => (val(b, m) ?? 0) >= 6) && (!mood.size || sized(b) === mood.size)).sort((x, y) => y.n - x.n), at = all.length ? mood.skip % all.length : 0, three = all.slice(at, at + 3);
  const chip = (k, v, w, on) => `<button type="button" class="chip" data-k="${k}-${v}" data-do="${k}" data-v="${v}" ${press(on)}>${w}</button>`;
  const old = oldFriends();
  const picks = old.filter((b, i) => !b.series || old.findIndex((x) => x.series === b.series) === i).filter((b, i, l) => l.slice(0, i).filter((x) => writer(x) && writer(x) === writer(b)).length < 3).slice(0, 8), going = ready().filter(([, begun]) => begun).map(([b]) => b).sort((x, y) => suits(y, t) - suits(x, t)).slice(0, 8);
  const wish = [...db.Wishlist.values()].filter((w) => wished(w)).sort((x, y) => (y.want || 0) - (x.want || 0) || (y.match || 0) - (x.match || 0)).slice(0, 4);
  return `<section class="nextread"><div class="tools"><h2>What are you in the mood for?</h2><a class="button" href="#trips">${icon('bag')}${openTrip() ? 'Your trip' : 'Pack for a trip'}</a></div><div class="row moods">${METERS.map(([m, w]) => chip('mood', m, w, mood.m.includes(m))).join('')}<span class="gap"></span>${chip('size', 'quick', 'Something quick', mood.size === 'quick')}${chip('size', 'big', 'A big one', mood.size === 'big')}</div>
${three.length ? `<ul class="picks">${three.map(({ b, begun }) => bookTile(b, why(b, t, begun), `<p class="code">${esc(codeOf(b))}</p><div class="row"><button type="button" class="main" data-k="go-${esc(b.id)}" data-do="startbook" data-v="${esc(b.id)}">Start it</button><button type="button" class="plain" data-k="nn-${esc(b.id)}" data-do="notnow" data-v="${esc(b.id)}">Not now</button></div>`)).join('')}</ul>${all.length > 3 ? `<p><button type="button" data-k="more3" data-do="more3">Show me three others</button> <span class="soft">${all.length} could suit you</span></p>` : ''}` : `<p class="soft">Nothing unread fits all of that. Take one choice away.</p>`}
${going.length ? `<h2>Carry on a series</h2><ul class="shelfy">${going.map((b) => bookTile(b, `${b.series}, book ${b.num}`)).join('')}</ul>` : ''}
${picks.length ? `<h2>Old friends to visit again</h2><ul class="shelfy">${picks.map((b) => bookTile(b, timesRead(b) > 1 ? `Read ${times(timesRead(b))}` : `You gave it ${b.rating}`)).join('')}</ul>` : ''}
${wish.length ? `<h2>From your wishlist</h2><ul class="wishes">${wish.map((w) => wishTile(w)).join('')}</ul><p><a class="button" href="#wishlist">See the whole wishlist</a></p>` : ''}</section>`;
}
/* ---------- packing for a trip ---------- */
const openTrip = () => [...db.Trips.values()].find((t) => t.name && !t.done);
const inTrip = (t, f) => split(t[f]).filter((id) => db.Books.has(id));
/** What to take: today's book and the one after it, then books she should love, and one old friend in between. */
function forTrip(taken) {
  const t = taste(), l = [], add = (b, says) => { if (b && !taken.includes(b.id) && !l.some(([x]) => x.id === b.id)) l.push([b, says]); }, now = books().filter((b) => state(b) === 'Reading');
  now.forEach((b) => add(b, 'You are reading it now')); now.forEach((b) => { const n = nextOf(b); if (n && state(n) === 'Unread') add(n, `Comes after ${b.title}`); });
  const fresh = ready().map(([b, begun]) => [b, begun, suits(b, t)]).sort((x, y) => y[2] - x[2]).slice(0, 12), old = oldFriends();
  fresh.forEach(([b, begun], i) => { add(b, why(b, t, begun)); if (i % 4 === 2) add(old[(i - 2) / 4], 'An old friend'); });
  return l;
}
const howMany = (days) => Math.max(2, Math.min(10, Math.ceil(days / 2) + 1));
function trips() {
  const t = openTrip(), past = [...db.Trips.values()].filter((x) => x.name && x.done).sort((a, b) => b.done.localeCompare(a.done));
  const before = past.length ? `<h2>Trips so far</h2><ul class="log">${past.map((x) => { const left = inTrip(x, 'packed').filter((id) => !inTrip(x, 'home').includes(id)); return `<li>${esc(x.name)}, home on ${niceDate(x.done)}, ${count(inTrip(x, 'packed').length)}${left.length ? `<p>Not back: ${esc(left.map((id) => db.Books.get(id).title).join(', '))}</p>` : ''}</li>`; }).join('')}</ul>` : '';
  if (!t) return `<section class="trip"><h2>Pack for a trip</h2><form id="tripform" class="panel stack"><label>Where are you going?<input name="name" required maxlength="60"></label><div class="two"><label>How many days?<input name="days" type="number" min="1" max="90" value="5" required></label><label>Leaving on, if you know<input name="leaves" type="date"></label></div><p><button class="main">Choose the books</button></p></form>${before}</section>`;
  const all = inTrip(t, 'books'), back = t.stage === 'home', on = inTrip(t, back ? 'home' : 'packed'), list = back ? inTrip(t, 'packed') : all, want = howMany(t.days || 5), ideas = back ? [] : forTrip(all).slice(0, 4), done = list.filter((id) => on.includes(id));
  const line = (id) => { const b = db.Books.get(id), ok = on.includes(id); return `<li><button type="button" class="tick" data-k="tp-${esc(id)}" data-do="triptick" data-v="${esc(id)}" ${press(ok)} aria-label="${esc(b.title)}: ${back ? 'back home' : 'packed'}">${ok ? icon('check') : ''}</button><div><strong>${esc(b.title)}</strong><p class="soft">${back ? 'Goes back to' : 'Find it at'} ${esc(codeOf(b))}</p></div>${back ? '' : `<button type="button" class="plain" data-k="to-${esc(id)}" data-do="tripout" data-v="${esc(id)}">Leave it</button>`}</li>`; };
  return `<section class="trip"><div class="tools"><h2>${esc(t.name)} <small>${t.days} ${t.days === 1 ? 'day' : 'days'}${t.leaves ? `, from ${niceDate(t.leaves)}` : ''}</small></h2><button type="button" class="plain" data-k="tripdrop" data-do="tripdrop">Call it off</button></div>
<div class="tripgrid"><div>${LINES.place('suitcase', { titles: done.slice(0, 12).map((id) => db.Books.get(id).title) }, back ? `${done.length} of ${list.length} back home` : list.length ? `${done.length} of ${list.length} packed` : 'Your suitcase is empty')}</div>
<div class="panel"><h3>${back ? 'Back on the shelves?' : 'Going with you'}</h3>${list.length ? `<ul class="packing">${list.map(line).join('')}</ul>` : `<p class="soft">Pick some books below. About ${want} would be right for this trip.</p>`}
${back ? `<p class="row"><button type="button" class="main" data-k="tripdone" data-do="tripdone">${done.length === list.length ? 'All home' : 'Finish without the rest'}</button><button type="button" class="plain" data-k="tripstage" data-do="tripstage" data-v="">Still travelling</button></p>` : done.length ? `<p class="row"><button type="button"${done.length === list.length ? ' class="main"' : ''} data-k="tripstage" data-do="tripstage" data-v="home">We are coming home</button></p>` : ''}</div></div>
${back ? '' : `<h2>Good ones to take <small>${all.length >= want ? 'you have enough, but one more never hurts' : `${want - all.length} more would do`}</small></h2><ul class="shelfy">${ideas.map(([b, says]) => bookTile(b, says, `<button type="button" data-k="ti-${esc(b.id)}" data-do="tripin" data-v="${esc(b.id)}">Take it</button>`)).join('')}</ul><form id="tripadd" class="row"><input name="title" list="triptitles" required autocomplete="off" placeholder="Or type any title" aria-label="Another book to take"><datalist id="triptitles">${books().filter((b) => !all.includes(b.id)).map((b) => `<option value="${esc(b.title)}">`).join('')}</datalist><button>Take it</button></form>`}${before}</section>`;
}
function setTrip(f, id, on, words) { const t = openTrip(), l = split(t[f]).filter((x) => x !== id); change('Trips', t.id, { [f]: (on ? [...l, id] : l).join(';') || null, ...(f === 'books' && !on ? { packed: split(t.packed).filter((x) => x !== id).join(';') || null } : {}) }, words); }

/* ---------- the year in books ---------- */
let yearShown = '';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function yearPage() {
  const log = [...db.Reads.values()].filter((r) => /^\d{4}-\d\d-\d\d$/.test(r.finished || '') && db.Books.has(r.book_id)).sort((a, b) => a.finished.localeCompare(b.finished)), years = [...new Set([...log.map((r) => r.finished.slice(0, 4)), today().slice(0, 4)])].sort(), y = years.includes(yearShown) ? yearShown : years[years.length - 1], at = years.indexOf(y);
  const l = log.filter((r) => r.finished.startsWith(y)), read = l.map((r) => db.Books.get(r.book_id)), each = [...new Set(read)], counts = MONTHS.map((_, m) => l.filter((r) => Number(r.finished.slice(5, 7)) === m + 1).length), pages = read.filter((b) => b.pages), sum = pages.reduce((n, b) => n + Number(b.pages), 0) || 0, long = [...pages].sort((a, b) => b.pages - a.pages)[0];
  const best = each.filter((b) => b.rating >= 8).sort((a, b) => b.rating - a.rating || timesRead(b) - timesRead(a)).slice(0, 3), kinds = Object.entries(each.reduce((o, b) => { if (b.genre) o[b.genre] = (o[b.genre] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 3), again = l.filter((r) => finishes(db.Books.get(r.book_id)).some((x) => x.finished < r.finished) || Number(db.Books.get(r.book_id).before) > 0).length, sets = [...db.Badges.values()].filter((b) => b.kind === 'earned' && String(b.got).startsWith(y)), notes = l.filter((r) => r.felt), days = [...readDays()].filter((d) => d.startsWith(y)).length;
  const go_ = (n, w) => years[at + n] ? `<button type="button" class="round${n < 0 ? ' flip' : ''}" data-k="year${n}" data-do="year" data-v="${years[at + n]}" aria-label="${w}">${icon('next')}</button>` : '', fact = (n, w) => `<li><strong>${n}</strong><span>${w}</span></li>`;
  return `<section class="year"><div class="tools"><h2>Your ${y} in books</h2><div class="row">${go_(-1, 'The year before')}${go_(1, 'The year after')}</div></div>
${l.length ? `<div class="yeargrid"><div>${LINES.place('months', { counts, words: MONTHS.map((m, i) => `${m}: ${counts[i] ? count(counts[i]) : 'none'}`) }, 'Touch a month')}</div><ul class="facts">${fact(l.length, l.length === 1 ? 'book finished' : 'books finished')}${sum ? fact(sum.toLocaleString('en-GB'), pages.length < read.length ? `pages, in the ${pages.length} whose length is known` : 'pages') : ''}${days ? fact(days, days === 1 ? 'day with a book' : 'days with a book') : ''}${again ? fact(again, again === 1 ? 'old friend read again' : 'old friends read again') : ''}${sets.length ? fact(sets.length, `series finished: ${esc(sets.map((b) => b.name).join(', '))}`) : ''}${long ? fact(esc(long.pages), `pages in the longest, ${esc(long.title)}`) : ''}</ul></div>
${best.length ? `<h2>The ones you loved most</h2><ul class="shelfy">${best.map((b) => bookTile(b, `You gave it ${b.rating}`)).join('')}</ul>` : ''}
${kinds.length ? `<h2>What you read most</h2><ul class="facts kinds">${kinds.map(([g, n]) => fact(n, esc(field(g)))).join('')}</ul>` : ''}
${notes.length ? `<h2>In your own words</h2><div class="wall-of">${notes.map((r) => `<figure class="quote"><blockquote>${esc(r.felt)}</blockquote><figcaption>${esc(db.Books.get(r.book_id).title)}</figcaption></figure>`).join('')}</div>` : ''}` : '<p class="soft">Nothing finished yet this year. The first book you finish starts the stacks.</p>'}
${log[0]?.finished.slice(0, 4) === y && log[0].finished.slice(5) > '01-31' ? `<p class="soft">Finish dates have been kept since ${niceDate(log[0].finished)}, so books from before then are not counted here.</p>` : ''}</section>`;
}
/* ---------- charts: her library in numbers. Every bar carries its own number, so nothing hangs on colour ---------- */
const barRow = (name, words, how, inner) => `<li data-how="${esc(how)}" tabindex="0"><span>${esc(name)}</span><span class="gauge">${inner}</span><b>${words}</b></li>`;
const barList = (l) => { const top = Math.max(...l.map(([, n]) => n), 1); return `<ul class="bars">${l.map(([w, n, how]) => barRow(w, n, how || `${w}: ${count(n)}`, n ? `<i style="width:${n / top * 100}%"></i>` : '')).join('')}</ul>`; };
const chart = (title, note, body) => `<section class="chart"><h2>${title}</h2>${note ? `<p class="soft">${note}</p>` : ''}${body}</section>`;
const mean = (l) => l.reduce((n, x) => n + x, 0) / l.length;
/** Other readers' stars as a score out of ten, each source counted by its votes. */
const others = (b) => { const l = [[b.stars_apple, b.votes_apple], [b.stars_open, b.votes_open]].filter(([s, n]) => s > 0 && n > 0).map(([s, n]) => [Number(s), Number(n)]); return l.length ? l.reduce((n, [s, v]) => n + s * v, 0) / l.reduce((n, [, v]) => n + v, 0) * 2 : null; };
function chartsPage() {
  const all = books(), read = all.filter(isRead), long = read.filter((b) => b.pages > 0), told = read.filter((b) => b.genre !== 'Picture book'), sum = long.reduce((n, b) => n + Number(b.pages), 0), group = (l, f) => { const o = new Map(); for (const b of l) { const k = f(b); if (k) o.set(k, [...(o.get(k) || []), b]); } return o; };
  const fact = (n, w) => `<li><strong>${n.toLocaleString('en-IN')}</strong><span>${w}</span></li>`, sets = [...group(all, (b) => b.series).values()].filter((l) => l.length > 1 && l.every(isRead)).length;
  const kinds = [...group(all, (b) => b.genre)].map(([g, l]) => [g, l.length, l.filter(isRead).length]).sort((a, b) => b[1] - a[1]), most = Math.max(...kinds.map(([, n]) => n), 1);
  const authors = [...group(told, writer)].map(([w, l]) => [w, l.length]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  const scored = all.filter((b) => b.rating != null), duel = [...group(scored.filter((b) => others(b)), (b) => b.series || b.title)].map(([w, l]) => [w, mean(l.map((b) => Number(b.rating))), mean(l.map(others)), l.length]).sort((a, b) => b[1] - a[1] || b[1] - b[2] - a[1] + a[2]).slice(0, 12), low = Math.min(8, ...duel.flatMap(([, a, b]) => [Math.floor(a), Math.floor(b)])), at = (n) => (n - low) / (10 - low) * 100;
  const loved = scored.filter((b) => b.rating >= 8), strong = METERS.map(([m, w]) => [w, loved.map((b) => val(b, m)).filter((x) => x != null)]).filter(([, l]) => l.length).map(([w, l]) => [w, Math.round(mean(l.map(Number)) * 10) / 10]).sort((a, b) => b[1] - a[1]);
  const sizes = [['Under 100 pages', 0, 100], ['100 to 199', 100, 200], ['200 to 299', 200, 300], ['300 to 399', 300, 400], ['400 to 499', 400, 500], ['500 or more', 500, 1e9]].map(([w, a, z]) => [w, long.filter((b) => b.pages >= a && b.pages < z).length]);
  const dated = read.filter((b) => b.year > 0), ages = [['Before 1950', 0, 1950], ...[1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map((y) => [`${y}s`, y, y + 10])].map(([w, a, z]) => [w, dated.filter((b) => b.year >= a && b.year < z).length]);
  const ends = [...db.Reads.values()].filter((r) => /^\d{4}-\d\d-\d\d$/.test(r.finished || '') && db.Books.has(r.book_id)).map((r) => r.finished.slice(0, 7)), now = new Date(), months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return [`${MONTHS[d.getMonth()]} ${d.getFullYear()}`, ends.filter((x) => x === `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`).length]; }), first = months.findIndex(([, n]) => n);
  return `<section class="charts"><div class="tools"><h2>Your library in charts</h2><a class="button" href="#year">Your year in books</a></div>
<ul class="facts">${fact(read.length, `books read, of ${all.length} here`)}${sum ? fact(sum, `pages, in the ${long.length} whose length is known`) : ''}${fact(new Set(told.map(writer).filter(Boolean)).size, 'authors read')}${fact(sets, 'series with every book here read')}</ul>
<div class="chartgrid">${chart('Kinds of books', '<span class="keys"><span><i></i>Read</span><span><i class="rest"></i>Not read yet</span></span>', `<ul class="bars">${kinds.map(([g, n, d]) => barRow(g, `${d} of ${n}`, `${g}: ${d} read, ${n - d} not read yet`, `${d ? `<i style="width:${d / most * 100}%"></i>` : ''}${n - d ? `<i class="rest" style="width:${(n - d) / most * 100}%"></i>` : ''}`)).join('')}</ul>`)}
${authors.length ? chart('Authors you have read most', 'Books read. Picture books are left out.', barList(authors)) : ''}
${duel.length > 2 ? chart("Your scores and other readers'", `<span class="keys"><span><i class="dot"></i>You</span><span><i class="dot ring"></i>Other readers</span></span>`, `<ul class="bars duel">${duel.map(([w, a, o, n]) => barRow(w, `${a.toFixed(1)} <small>${o.toFixed(1)}</small>`, `${w}: you ${a.toFixed(1)}, other readers ${o.toFixed(1)}, over ${count(n)} you scored`, `<i class="link" style="left:${Math.min(at(a), at(o))}%;width:${Math.abs(at(a) - at(o))}%"></i><i class="dot ring" style="left:${at(o)}%"></i><i class="dot" style="left:${at(a)}%"></i>`)).join('')}<li class="ends" aria-hidden="true"><span></span><span class="gauge"><em>${low}</em><em>10</em></span><b></b></li></ul>`) : ''}
${loved.length > 4 ? chart('What your favourites are strong on', `Out of ten, across the ${loved.length} books you gave 8 or more.`, `<ul class="bars">${strong.map(([w, n]) => barRow(w, n.toFixed(1), `${w}: ${n.toFixed(1)} out of 10`, `<i style="width:${n * 10}%"></i>`)).join('')}</ul>`) : ''}
${long.length > 4 ? chart('How long they are', `The ${long.length} books you have read whose length is known.`, barList(sizes)) : ''}
${dated.length > 4 ? chart('When they were first published', `The ${dated.length} books you have read whose year is known.`, barList(ages)) : ''}
${ends.length > 1 && first >= 0 ? chart('Books finished each month', '', barList(months.slice(first))) : ''}</div>
${scored.length < 60 ? `<p class="soft">You have scored ${count(scored.length)}. The more you score, the more the two charts about your scores can tell you.</p>` : ''}</section>`;
}
/* ---------- the wishlist ---------- */
const WISH = [['In cart', 'On the way'], ['To buy', 'Wished for'], ['Upcoming', 'Not out yet'], ['Later', 'For later']];
const wished = (w) => w.title && WISH.some(([s]) => s === w.status);
let wishGenre = '';
let scout = null; // {on, n, of} while covers for the wishlist are looked up
/** Apple Books first, then Open Library. A series may show its first book; a book that is not out must be that very book. */
async function wishCovers() {
  if (scout?.on) return;
  const l = [...db.Wishlist.values()].filter((w) => wished(w) && (!w.cover || w.cover === 'none' && w.status === 'Upcoming')), me = scout = { on: true, t0: Date.now(), n: 0, of: l.length, got: 0 };
  const show = () => { if (['dad', 'wishlist', 'next'].includes(route().view) && !typing() && !$('.wishes details[open]')) draw(); else showJobs(); };
  let lost = 0;
  for (const w of l) {
    if (!me.on) break;
    show();
    const first = w.notes?.match(/Book 1 is ([^.]+)/)?.[1], [head, tail] = w.title.split(/:\s+/), names = [w.title, first, tail && !/graphic novel/i.test(tail) ? tail : tail && head].filter(Boolean), by = (d) => !!w.author && d.by.some((a) => bare(a).split(' ').includes(surname(w)));
    const pick = (found) => { const m = names.flatMap((title) => matches({ title, author: w.author }, found.filter((d) => d.src))); return m.find((x) => x.sure) || w.type === 'Series' && w.status !== 'Upcoming' && found.find((d) => d.src && by(d)); };
    try {
      const x = pick(fromApple(await apple(`${first || w.title} ${writer(w)}`, '&country=us&limit=15'))) || pick(fromLibrary(await askLibrary([{ title: first || tail || w.title, author: w.author }])));
      if (!me.on) break;
      write('Wishlist', w.id, { cover: x ? x.src : 'none' }, true); if (x) me.got++; lost = 0;
    } catch { if (++lost > 2) { say('Apple Books and Open Library are not answering. Try again in a few minutes.'); break; } }
    me.n++;
  }
  me.on = false; save(); syncSoon(); show();
  if (l.length && lost < 3) say(me.got ? `${me.got} wishlist ${me.got === 1 ? 'cover' : 'covers'} found.` : 'No new wishlist covers this time.');
}
/** One book or a series, and how long the series is. A plus means more are still coming. */
const sizeOf = (w) => { const n = String(w.books ?? ''), grows = n.endsWith('+'); return w.type !== 'Series' ? w.type === 'Single book' ? 'Single book' : '' : !n ? 'Series' : grows ? `Series, ${parseInt(n)} so far` : `Series of ${esc(n)}`; };
const wishFace = (w) => `<div class="cover wcover${picture(w.cover) ? '' : ' plain'}" style="--g:${COLOURS[[...w.title].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % COLOURS.length, 7)]}">${icon('book')}<span>${esc(w.title)}</span><small>No cover yet</small>${front(w)}</div>`;
const wishBtn = (w, to, words) => `<button type="button" data-k="wm-${esc(w.id)}-${to}" data-do="movewish" data-v="${esc(w.id)}" data-to="${to}">${words}</button>`;
/** Up or down to the next list, in the order the lists stand on the page. */
const arrow = (w, by) => { const to = WISH[WISH.findIndex(([s]) => s === w.status) + by], words = to && `Move to ${to[1]}`; return `<button type="button" class="arrow" data-k="wm-${esc(w.id)}-${by}" data-do="movewish" data-v="${esc(w.id)}" ${to ? `data-to="${to[0]}" title="${words}" aria-label="${esc(w.title)}: ${words.toLowerCase()}"` : `disabled aria-label="No list ${by < 0 ? 'above' : 'below'}"`}>${icon(by < 0 ? 'up' : 'down')}</button>`; };
function wishTile(w) {
  const q = encodeURIComponent(`${w.title} ${w.author || ''}`), best = METERS.map(([m, x]) => [w[m] ?? 0, x]).filter(([v]) => v >= 8).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, x]) => x);
  return `<li>${wishFace(w)}<div><strong>${esc(w.title)}</strong><p class="soft">${esc(w.author)}</p>${sizeOf(w) ? `<p class="size">${sizeOf(w)}</p>` : ''}${w.notes && !(w.books && /^\d+ books$/.test(w.notes)) ? `<p>${esc(w.notes)}</p>` : ''}
<div class="look"><a href="https://www.amazon.in/s?k=${q}&i=stripbooks" target="_blank" rel="noopener">Amazon</a><a href="https://www.goodreads.com/search?q=${q}" target="_blank" rel="noopener">Goodreads</a><details><summary>More</summary>${best.length ? `<p class="bests">Strong on ${esc(best.join(', ').toLowerCase())}</p>` : ''}<div class="row">${wishBtn(w, 'Got it', 'It has arrived')}${wishBtn(w, 'Dropped', 'Take it off')}${picture(w.cover) ? `<button type="button" class="plain" data-k="wc-${esc(w.id)}" data-do="wrongcover" data-v="${esc(w.id)}">Wrong cover</button>` : ''}</div></details></div></div><div class="side"><button type="button" class="heart" data-k="want-${esc(w.id)}" data-do="want" data-v="${esc(w.id)}" ${press(w.want)} aria-label="${esc(w.title)}: ${w.want ? 'one you really want' : 'mark as one you really want'}">${icon('g-hearts')}</button>${w.match ? `<span class="match" title="How well it should suit you">${esc(w.match)}</span>` : ''}${arrow(w, -1)}${arrow(w, 1)}</div></li>`;
}
function wishlist() {
  const l = [...db.Wishlist.values()].filter(wished), hot = l.filter((w) => w.want);
  const show = (m) => !wishGenre || (m[wishGenre] ?? 0) >= 8, part = (w, x) => x.length ? `<h2>${w} <small>${x.length}</small></h2><ul class="wishes">${x.sort((a, b) => (b.want || 0) - (a.want || 0) || (b.match || 0) - (a.match || 0) || a.title.localeCompare(b.title)).map(wishTile).join('')}</ul>` : '';
  return `<section class="wishpage"><div class="tools"><h2>Wishlist <small>${count(l.length)}${hot.length ? `, ${hot.length} you really want` : ''}</small></h2><button type="button" class="main" data-k="addwish" data-do="addwish">${icon('plus')}Add a wish</button></div><p style="margin-bottom:12px"><a class="button" href="#series">Complete the series</a></p>${!scout?.on && l.some((w) => !w.cover) ? `<p style="margin-bottom:12px"><button type="button" data-k="wishcovers" data-do="wishcovers">Find the covers</button></p>` : ''}<div class="row">${METERS.map(([m, w]) => `<button type="button" class="chip" data-k="wg-${m}" data-do="wishmood" data-v="${m}" ${press(wishGenre === m)}>${w}</button>`).join('')}</div>
${WISH.map(([s, w]) => part(w, l.filter((x) => x.status === s && show(x)))).join('') || '<p class="soft">Nothing here yet. Add the first book you would love to have.</p>'}</section>`;
}
/* ---------- complete the series: numbered series only, and never picture books ---------- */
const seriesId = (name) => seriesRow(name)?.id || 'x' + mix(name).toString(36), gapId = (name, n) => `${seriesId(name)}:${n}`;
const tracked = (name, l) => { const t = seriesRow(name)?.track; return t ? t === 'yes' : l[0].genre !== 'Picture book'; };
const WAITS = { gap: 'Not on the shelf', way: 'On the way', wish: 'On the wishlist', soon: 'Not out yet', cant: 'Cannot be found', no: 'Not needed' };
/** One series, book by book: hers, or why not. */
function runOf(name) {
  const own = inOrder(name), size = String(seriesRow(name)?.size || ''), rows = new Map([...db.Gaps.values()].filter((g) => g.series === name).map((g) => [Number(g.num), g])), have = new Map(own.map((b) => [Number(b.num), b]));
  const nums = new Set([...have.keys(), ...rows.keys()]); for (let i = 1, end = Math.min(300, Math.max(parseInt(size) || 0, ...[...have.keys()].map(Math.floor))); i <= end; i++) nums.add(i);
  const l = [...nums].filter((n) => n > 0).sort((a, b) => a - b).map((n) => {
    const b = have.get(n), g = rows.get(n), w = !b && [...db.Wishlist.values()].find((x) => wished(x) && plain(x.title) === plain(g?.title || `${name}, book ${n}`));
    return { n, b, g, w, is: b ? 'own' : g?.state === 'no' ? 'no' : w?.status === 'In cart' ? 'way' : w?.status === 'Upcoming' || g?.soon === 'soon' || g?.soon > today() ? 'soon' : w ? 'wish' : g?.state === 'cant' ? 'cant' : 'gap' };
  });
  return { name, l, size, own: own.length, left: l.filter((x) => !['own', 'no', 'soon'].includes(x.is)).length, soon: l.filter((x) => x.is === 'soon').length };
}
const allRuns = () => seriesNames().map((n) => [n, inOrder(n)]).filter(([, l]) => l.length);
function seriesPage() {
  const all = allRuns(), runs = all.filter(([n, l]) => tracked(n, l)).map(([n]) => runOf(n)), off = all.filter(([n, l]) => !tracked(n, l)), open = runs.filter((r) => r.left || r.soon).sort((a, b) => !a.left - !b.left || a.left - b.left || a.name.localeCompare(b.name)), done = runs.filter((r) => !r.left && !r.soon), left = open.reduce((n, r) => n + r.left, 0);
  return `<section class="wishpage runs"><h2>Complete the series <small>${left ? `${count(left)} to find` : 'nothing to find'}</small></h2><p class="key">${[['own', 'Here'], ['gap', 'Not on the shelf'], ['way', 'On the way'], ['soon', 'Not out yet']].map(([k, w]) => `<span><i class="num ${k}"></i>${w}</span>`).join('')}</p>
${open.map((r) => `<article class="run" style="--g:${tint(inOrder(r.name)[0])}"><div><h3>${esc(r.name)}</h3><p class="soft">${[r.left ? `${r.left} to find` : 'Up to date', r.soon ? `${r.soon} not out yet` : ''].filter(Boolean).join(', ')}</p><button type="button" class="plain" data-k="track-${esc(r.name)}" data-do="track" data-v="${esc(r.name)}" aria-label="Stop tracking ${esc(r.name)}">Stop tracking</button></div>
<div class="nums">${r.l.map((x) => { const words = `Book ${x.n}${x.b || x.g?.title ? `, ${esc(x.b?.title || x.g.title)}` : ''}${x.b ? '' : `: ${WAITS[x.is].toLowerCase()}`}`; return `<button type="button" class="num ${x.is}" data-k="num-${esc(r.name)}-${x.n}" data-do="${x.b ? 'hers' : 'gap'}" data-v="${esc(x.b ? x.b.id : `${x.n}|${r.name}`)}" title="${words}" aria-label="${words}">${x.n}</button>`; }).join('')}</div></article>`).join('') || '<p class="soft">Every series you are tracking is all here.</p>'}
${done.length ? `<h2>All here <small>${done.length} series</small></h2><ul class="allhere">${done.map((r) => `<li><strong>${esc(r.name)}</strong><span class="soft">${r.size && !r.size.endsWith('+') ? `All ${r.size}` : `${count(r.own)} so far`}</span></li>`).join('')}</ul>` : ''}
${off.length ? `<h2>Not tracked <small>${off.length} series</small></h2><ul class="allhere">${off.map(([n]) => `<li><strong>${esc(n)}</strong><button type="button" data-k="track-${esc(n)}" data-do="track" data-v="${esc(n)}" aria-label="Track ${esc(n)}">Track</button></li>`).join('')}</ul>` : ''}</section>`;
}
const gapAt = (v) => { const [n, ...rest] = v.split('|'), name = rest.join('|'); return { name, x: runOf(name).l.find((y) => y.n === Number(n)) }; };
function openGap(v) {
  const { name, x } = gapAt(v), el = $('#quoting'), by = inOrder(name)[0].author || '', title = x.g?.title, q = encodeURIComponent(`${title || `${name} ${x.n}`} ${writer({ author: by })}`), b = (to, words, c = '') => `<button type="button"${c} data-do="gapis" data-v="${esc(v)}" data-to="${to}">${words}</button>`;
  el.innerHTML = `<h2 id="quotingname">${esc(title || `Book ${x.n}`)}</h2><p class="soft">${esc(name)}, book ${x.n}. ${WAITS[x.is]}.${/^\d{4}-\d\d-\d\d$/.test(x.g?.soon || '') && x.is === 'soon' ? ` Due ${niceDate(x.g.soon)}.` : ''}</p><p class="look"><a href="https://www.amazon.in/s?k=${q}&i=stripbooks" target="_blank" rel="noopener">Amazon</a><a href="https://www.goodreads.com/search?q=${q}" target="_blank" rel="noopener">Goodreads</a></p>
<div class="row">${b('found', x.is === 'way' ? 'It has arrived' : 'Found it', ' class="main"')}${x.w ? '' : b('wish', 'Add to wishlist')}${x.g?.state ? b('', 'Look for it again') : (x.w ? '' : b('cant', "Can't get it")) + b('no', "Don't need it")}<button type="button" class="plain" data-do="endquote">Close</button></div>`;
  el.showModal();
}
function gapIs(v, to) {
  const { name, x } = gapAt(v), title = x.g?.title || `${name}, book ${x.n}`, author = inOrder(name)[0].author; $('#quoting').close();
  if (to === 'found') { if (x.w) moveWish(x.w.id, 'Got it'); arrived = { ...x.w, title: x.g?.title, author, series: name, num: x.n }; return go('add'); }
  if (to === 'wish') { change('Wishlist', 'x' + crypto.randomUUID(), { title, author, type: 'Single book', status: x.is === 'soon' ? 'Upcoming' : 'To buy', notes: `${name}, book ${x.n}` }, `${title} is on the wishlist.`); return wishCovers(); }
  change('Gaps', gapId(name, x.n), { series: name, num: x.n, state: to || null }, to === 'no' ? 'Not needed, so it no longer counts.' : to ? 'Marked as one you cannot get.' : 'Back on the list to find.');
}
/** Her own words at the end of a book, if she feels like it. They come back to her a year later. */
function askFelt(id) {
  const r = db.Reads.get(id), b = db.Books.get(r.book_id), el = $('#quoting');
  $('#party').close();
  el.innerHTML = `<form id="feltform" data-id="${esc(id)}"><h2 id="quotingname">How did it leave you feeling?</h2><p class="soft">${esc(b?.title)}</p><label>In your own words<textarea name="felt" rows="4" maxlength="1000">${esc(r.felt)}</textarea></label><p class="soft">It stays with this book, and comes back to you in a year.</p><div class="row"><button class="main">Save</button><button type="button" data-do="endquote">Not now</button></div></form>`;
  el.showModal(); $('textarea', el).focus();
}
/** What she wrote a year ago, or two, or five, shown on the shelves for a week. */
function yearAgo() {
  if (store.get('feltoff') === today()) return;
  const now = today();
  for (const r of db.Reads.values()) {
    if (!r.felt || !/^\d{4}-\d\d-\d\d$/.test(r.finished || '')) continue;
    for (let i = 0; i < 7; i++) { const d = dayBack(i), n = d.slice(0, 4) - r.finished.slice(0, 4); if (n > 0 && d.slice(5) === r.finished.slice(5)) return { r, n, b: db.Books.get(r.book_id) }; }
  }
}
function feltStrip() {
  const m = yearAgo();
  return m?.b ? `<div class="tip felt"><p>${m.n === 1 ? 'A year' : `${m.n} years`} ago you finished <strong>${esc(m.b.title)}</strong> and left yourself a note.</p><button type="button" data-k="letter" data-do="letter" data-v="${esc(m.r.id)}">Open it</button><button type="button" class="round" data-k="feltoff" data-do="feltoff" aria-label="Put this away for today">${icon('x')}</button></div>` : '';
}
function letter(id) {
  const r = db.Reads.get(id), el = $('#quoting');
  el.innerHTML = `<h2 id="quotingname">A note from you</h2><p class="soft">${esc(db.Books.get(r.book_id)?.title)}, ${niceDate(r.finished)}</p>${LINES.place('envelope', {}, 'Touch the envelope to open it')}<blockquote class="letter" hidden>${esc(r.felt)}</blockquote><div class="row"><button type="button" class="main" data-do="endquote">Close</button><button type="button" data-do="openletter">Open it</button></div>`;
  el.showModal(); LINES.draw();
}
document.addEventListener('opened', (e) => { const d = e.target.closest('dialog'), t = $('.letter', d); setTimeout(() => { e.target.nextElementSibling.textContent = ''; t.hidden = false; $('[data-do=openletter]', d)?.remove(); move(t, [{ opacity: 0, transform: 'translateY(10px)' }, {}], { duration: 500 }); }, 650); });
function askWish() {
  const el = $('#quoting');
  el.innerHTML = `<form id="wishform"><h2 id="quotingname">Add a wish</h2><label>Title<input name="title" required maxlength="200"></label><label>Author, if you know<input name="author" maxlength="200"></label><div class="two"><label>One book or a series?<select name="type">${options([['Single book', 'One book'], ['Series', 'A series']], 'Single book')}</select></label><label>How many books?<input name="books" type="number" min="1" max="200" placeholder="For a series"></label></div><label>Why you want it<input name="notes" maxlength="200"></label><label>Where does it go?<select name="status">${options([['To buy', 'Wished for: we would like to have it'], ['In cart', 'On the way: already ordered'], ['Upcoming', 'Not out yet: waiting for it to come out'], ['Later', 'For later: when I am a bit older']], 'To buy')}</select></label><div class="row"><button class="main">Add it</button><button type="button" data-do="endquote">Cancel</button></div></form>`;
  el.showModal(); $('input', el).focus();
}
function moveWish(id, s) {
  const w = db.Wishlist.get(id);
  change('Wishlist', id, { status: s }, s === 'Got it' ? `${w.title} has arrived. Give it a shelf.` : s === 'Dropped' ? `${w.title} is off the wishlist.` : `Moved to ${WISH.find(([x]) => x === s)[1].toLowerCase()}.`);
  if (s === 'Got it') { const g = [...db.Gaps.values()].find((x) => x.title && plain(x.title) === plain(w.title)); arrived = { ...w, series: g?.series, num: g && Number(g.num) }; go('add'); }
}
let arrived = null; // a wish that has come true, on its way to a shelf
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
<h3>Backups</h3><p id="lastsave"><strong>Last backup: ${lastSave ? esc(saveName(lastSave)) : lastSave === '' ? 'none yet' : 'checking the sheet…'}</strong></p><p>One copy is saved each day, and the last 14 are kept.</p><div class="row"><button type="button" data-k="backup" data-do="backup"${waitFor === 'Backing up' ? ' disabled' : ''}>${waitFor === 'Backing up' ? 'Backing up…' : 'Back up now'}</button>${saves ? '' : '<button type="button" data-k="saves" data-do="saves">Show the backups</button>'}</div>
${saves ? saves.length ? `<ul class="saves">${saves.map((n) => `<li><span>${esc(saveName(n))}</span>${sure === n ? `<div class="stack"><p><strong>Put the whole library back to this copy?</strong> Changes made since then will be undone on every device. The library as it is now is saved first, so you can come back.</p><div class="row"><button type="button" class="main holdit" data-k="yes" data-hold="restore" data-do="held" data-v="${esc(n)}"><span>Hold to restore</span></button><button type="button" data-k="no" data-do="sure" data-v="">Cancel</button></div></div>` : `<button type="button" data-k="r-${esc(n)}" data-do="sure" data-v="${esc(n)}">Restore</button>`}</li>`).join('')}</ul>` : '<p class="soft">No backups yet. The first is made with the first change.</p>' : ''}`;
/** Asks the sheet for something only it can do, and says so plainly when it can't. */
async function request(body, done) {
  waitFor = body.restore ? 'Restoring the library' : body.backup ? 'Backing up' : 'Asking the sheet for its backups'; draw();
  try { const a = await ask(body); if (a.error) throw new Error(a.detail); done(a); draw(); }
  catch { say(navigator.onLine ? 'The sheet could not do that. Nothing has changed here. Try again in a minute.' : 'This needs the internet. Try again when you are online.'); }
  finally { waitFor = ''; draw(); }
}
async function restore(name) {
  await sync();
  if (queue.length || problem || busy) return say('Some changes are still waiting to be saved. Sync first, then restore.');
  await request({ restore: name, schema: SCHEMA }, (a) => { sure = ''; saves = null; undos = []; rev = a.rev; load(a.data); save(); say(`Restored: ${saveName(name)}.`); });
}

const offer = () => `<div class="panel stack"><h2>Link this device?</h2><p>The library will open here with all its books, and changes will be shared with the other devices.</p><p class="error" role="alert"></p><div class="row"><button type="button" class="main" data-k="link" data-do="linkit">Link this device</button><button type="button" data-do="nolink">Not now</button></div></div>`;
/** Claude's scores, one book to a line: id|title|six meters|overall|tags. Nothing is changed unless every line is right. */
function readScores(text) {
  const known = new Set(Object.values(TAGS).flat()), seen = new Set(), rows = []; let wishes = false;
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (line.startsWith('wish|')) { // a book for the wishlist; one already there only has its news brought up to date
      const [, title, author, type, status, notes, match] = line.split('|').map((x) => x.trim()), m = Number(match);
      if (!title || !WISH.some(([x]) => x === status) || !Number.isInteger(m) || m < 0 || m > 10) throw new Error(`This line does not match the library, so nothing was changed: ${line.slice(0, 60)}`);
      const old = [...db.Wishlist.values()].find((w) => plain(w.title) === plain(title));
      if (old ? wished(old) : !books().some((b) => plain(b.title) === plain(title))) rows.push(['Wishlist', old?.id || 'x' + crypto.randomUUID(), old ? { status, notes: notes || old.notes } : { title, author: author || null, type: type || null, status, notes: notes || null, match: m || null }]);
      wishes = true; continue;
    }
    if (line.startsWith('like|')) { // what a wished-for book is like, in the library's own tags
      const [, title, words, six] = line.split('|').map((x) => x.trim()), t = split(words), n = (six || '').split(' ').filter(Boolean).map(Number), w = [...db.Wishlist.values()].find((x) => plain(x.title) === plain(title));
      if (!t.length || t.some((x) => !known.has(x)) || n.length && (n.length !== 6 || n.some((x) => !Number.isInteger(x) || x < 0 || x > 10))) throw new Error(`This line does not match the library, so nothing was changed: ${line.slice(0, 60)}`);
      if (w) rows.push(['Wishlist', w.id, { tags: t.join(';'), ...Object.fromEntries(n.map((x, i) => [METERS[i][0], x])) }]);
      wishes = true; continue;
    }
    if (line.startsWith('books|')) { // how many books a wished-for series has: 5, or 16+ while it is still growing
      const [, title, n] = line.split('|').map((x) => x.trim()), w = [...db.Wishlist.values()].find((x) => plain(x.title) === plain(title));
      if (!/^\d{1,3}\+?$/.test(n || '')) throw new Error(`This line does not match the library, so nothing was changed: ${line.slice(0, 60)}`);
      if (w) rows.push(['Wishlist', w.id, { type: n === '1' ? 'Single book' : 'Series', books: n }]);
      wishes = true; continue;
    }
    if (/^(gap|size|track)\|/.test(line)) { // what a numbered series holds, book by book
      const [kind, name, a, title, soon] = line.split('|').map((x) => x.trim());
      if (!seriesNames().includes(name) || !(kind === 'gap' ? Number(a) > 0 : kind === 'size' ? /^\d{1,3}\+?$/.test(a || '') : /^(yes|no)$/.test(a || ''))) throw new Error(`This line does not match the library, so nothing was changed: ${line.slice(0, 60)}`);
      rows.push(kind === 'gap' ? ['Gaps', gapId(name, Number(a)), { series: name, num: Number(a), title: title || null, soon: soon || null }] : ['Series', seriesId(name), { name, [kind]: a }]);
      continue;
    }
    const [sid, name, pic] = line.split('|'), row = db.Series.get(sid);
    if (row?.name === name && PICS2.has(pic)) { rows.push(['Series', sid, { badge: pic }]); continue; }
    const [id, title, six, guess, tags = ''] = line.split('|'), b = db.Books.get(id), n = (six || '').split(' ').map(Number), g = Number(guess), t = split(tags);
    if (!b || b.title !== title || seen.has(id) || n.length !== 6 || !guess || [...n, g].some((x) => !Number.isInteger(x) || x < 0 || x > 10) || t.length > 5 || t.some((x) => !known.has(x))) throw new Error(`This line does not match the library, so nothing was changed: ${line.slice(0, 60)}`);
    seen.add(id); rows.push(['Books', id, { ...Object.fromEntries(METERS.map(([m], i) => [m, n[i]])), guess: g, tags: t.join(';') }]);
  }

  if (!rows.length && wishes) throw new Error('Those books are not on the wishlist, or are on the shelves already.');
  if (!rows.length) throw new Error('Paste the lines from Claude first.');
  return rows;
}
/* ---------- the whole library as an Excel file, made here without the internet ---------- */
const HEADS = { id: 'Id', no: 'Sticker number', num: 'Book in series', genre: 'Kind', state: 'Read or not', before: 'Times read before the app', rating: 'Her overall', guess: "Claude's overall", isbn: 'ISBN', blurb: 'Description', stars_apple: 'Apple Books rating', votes_apple: 'Apple Books ratings, how many', stars_open: 'Open Library rating', votes_open: 'Open Library ratings, how many', fit: 'Right for her', status: 'Where it is', check: 'To check', tags: 'Tags', book_id: 'Book', why: 'Why she likes it', felt: 'How it felt', soon: 'Comes out', size: 'Books in the series', track: 'Tracked', src: 'Source', fave: 'Favourite', pin: 'On her wall at', got: 'Earned on', match: 'Suits her', want: 'Hearted', books: 'Books in series', symbol: 'Symbol', review_age: 'Age to review' };
for (const [m, name] of METERS) { HEADS[m] = `${name}, Claude`; HEADS['her_' + m] = `${name}, hers`; }
const headOf = (k) => HEADS[k] || (k[0].toUpperCase() + k.slice(1)).replace(/_/g, ' ');
/** [sheet name, headings, rows] for everything the library holds. */
function tables() {
  const SHEETS = { Books: 'Books', Reads: 'Reading log', Wishlist: 'Wishlist', Series: 'Series', Quotes: 'Quotes', Badges: 'Badges', Days: 'Reading days', Trips: 'Trips', Loans: 'Loans', Gaps: 'Series books', ACK: 'Amar Chitra Katha' }, out = [];
  for (const [t, name] of Object.entries(SHEETS)) {
    // as she sees it: no quotes from unread books, no badges still to come
    const l = [...(db[t]?.values() || [])].filter((r) => t === 'Quotes' ? kept_(r) : t === 'Badges' ? r.got : true); if (!l.length) continue;
    const skip = ['tags_added', 'tags_removed', 'colour', 'looked', ...(t === 'Quotes' ? ['state'] : [])];
    const keys = [...new Set(l.flatMap(Object.keys))].filter((k) => k !== 'id' && !skip.includes(k) && l.some((r) => r[k] != null && r[k] !== '')); keys.push('id');
    const cell = (r, k) => { const v = r[k]; return k === 'book_id' ? db.Books.get(v)?.title ?? v : t === 'Trips' && ['books', 'packed', 'home'].includes(k) ? split(v).map((id) => db.Books.get(id)?.title ?? id).join(', ') : t !== 'Books' ? v : k === 'tags' ? tagsOf(r).join(', ') : k === 'state' ? state(r) : k === 'fit' ? FITS[v - 1] : k === 'cover' ? picture(v) || (v ? 'Own picture' : null) : k === 'isbn' && v ? String(v) : v; };
    const more = t === 'Books' ? [['Sticker code', codeOf], ['Times read', timesRead]] : [];
    out.push([name, [...more.map(([h]) => h), ...keys.map(headOf)], l.map((r) => [...more.map(([, f]) => f(r)), ...keys.map((k) => cell(r, k))])]);
  }
  return out;
}
/** A plain .xlsx: a zip, stored without squeezing, of the few files Excel needs. */
function xlsx(sheets) {
  const x = (v) => String(v).replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').slice(0, 32000).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', ns = 'http://schemas.openxmlformats.org/', main = `xmlns="${ns}spreadsheetml/2006/main"`;
  const col = (n) => (n > 25 ? String.fromCharCode(64 + Math.floor(n / 26)) : '') + String.fromCharCode(65 + n % 26);
  const cell = (v, at, bold) => v == null || v === '' ? '' : typeof v === 'number' ? `<c r="${at}"><v>${v}</v></c>` : `<c r="${at}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${x(v === true ? 'Yes' : v === false ? 'No' : v)}</t></is></c>`;
  const files = sheets.map(([, heads, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet ${main}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${heads.map((h, c) => `<col min="${c + 1}" max="${c + 1}" width="${Math.min(44, Math.max(String(h).length + 4, ...rows.map((r) => String(r[c] ?? '').length + 2)))}" customWidth="1"/>`).join('')}</cols><sheetData>${[heads, ...rows].map((r, n) => `<row r="${n + 1}">${r.map((v, c) => cell(v, col(c) + (n + 1), !n)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${col(heads.length - 1)}${rows.length + 1}"/></worksheet>`]);
  files.push(['[Content_Types].xml', `<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="r1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook ${main} xmlns:r="${ns}officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${ns}package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="r${i + 1}" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rs" Type="${ns}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<styleSheet ${main}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n >>> 0; }), body = [], index = []; let at = 0;
  const rec = (...f) => { const b = new Uint8Array(f.reduce((n, [size]) => n + size, 0)), d = new DataView(b.buffer); let o = 0; for (const [size, v] of f) { size === 2 ? d.setUint16(o, v, true) : d.setUint32(o, v, true); o += size; } return b; };
  for (const [name, text] of files) {
    const n = new TextEncoder().encode(name), b = new TextEncoder().encode(head + text); let crc = ~0; for (const c of b) crc = crc >>> 8 ^ crcs[(crc ^ c) & 255]; crc = ~crc >>> 0;
    const same = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, crc], [4, b.length], [4, b.length], [2, n.length], [2, 0]], h = rec([4, 0x04034b50], ...same);
    body.push(h, n, b); index.push(rec([4, 0x02014b50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), n); at += h.length + n.length + b.length;
  }
  const size = index.reduce((n, b) => n + b.length, 0);
  return new Blob([...body, ...index, rec([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function toExcel() {
  const l = tables(), a = document.createElement('a'), name = String(db.Settings.get('library_name')?.value || 'Library').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Library';
  a.href = URL.createObjectURL(xlsx(l)); a.download = `${name} ${today()}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
  say(`Excel file made, with ${l[0][2].length} books. Look in your downloads.`);
}
const dad = () => offered && !window.SEED ? offer() : db ? dadCards(dadText()) : dadText();
const dadCards = (html) => { const [top, ...parts] = html.slice(html.indexOf('<h2>'), html.lastIndexOf('</div>')).split('<h3>'); return `<div class="dadpage"><div class="dadtop">${top}</div><div class="dadgrid">${parts.map((x) => `<section class="panel stack"><h3>${x}</section>`).join('')}</div></div>`; };
const dadText = () => `<div class="panel stack"><h2>For Dad</h2>${window.SEED ? `<p>A trial copy with all ${books().length} books. Nothing here reaches the Google Sheet.</p><p><button type="button" data-do="reset">Start the trial again</button></p>` : `
<p>${link ? `Connected. ${queue.length ? 'Some changes are still waiting to go.' : 'Everything is saved to the sheet.'}${lastSync ? ` Last synced ${clock(lastSync)}.` : ''}` : 'This browser is not linked yet. On a device that already opens the library, go to For Dad and press "Show the code". Scan it with a tablet or phone, or press "Copy the link instead" and paste that link in this browser\'s address bar.'}</p>
${link ? linked() : ''}<details><summary>${link ? 'Change the web app link' : 'Setting up the library for the very first time?'}</summary><form id="connect"><label>Web app link<input name="url" type="url" required autocomplete="off" value="${esc(link?.url)}" placeholder="https://script.google.com/macros/s/.../exec"></label><p class="error" role="alert"></p><div class="row"><button class="main">${link ? 'Connect again' : 'Connect'}</button></div></form></details>`}
${db ? `<h3>Covers</h3><p>${books().filter((b) => picture(b.cover)).length} of ${books().length} books have a front cover.</p><p class="row"><a class="button" href="#covers">Find covers</a><button type="button" data-k="wishcovers" data-do="wishcovers">${scout?.on ? 'Stop' : 'Wishlist covers'}</button></p>` : ''}
${db ? `<h3>Book details</h3><p>${books().filter((b) => b.looked).length} of ${books().length} books looked up, for pages, year, ISBN and other readers' ratings.${dig?.on ? ' Keep this page open.' : ''}</p>${dig ? `<p role="status">${dig.on ? `Looking up ${dig.n + 1} of ${dig.of}…` : esc(dig.note) || `Done. Something was found for ${count(dig.got)}.`}</p>` : ''}<p><button type="button" data-k="collect" data-do="collect">${dig?.on ? 'Stop' : 'Collect the details'}</button></p>` : ''}
${db ? quoteDesk() : ''}

${db ? '<h3>Add from Claude</h3><form id="addscores" class="stack"><label>Paste what Claude prepared. Her own scores never change.<textarea name="text" rows="4" required spellcheck="false"></textarea></label><p class="error" role="alert"></p><p><button>Add them</button></p></form>' : ''}
${db ? '<h3>Excel copy</h3><p>The whole library in one file. It is only a copy: changes made in it do not come back here.</p><p><button type="button" data-k="excel" data-do="excel">Download for Excel</button></p>' : ''}
${db ? '<h3>Name of the library</h3><form id="rename" class="row"><input name="name" maxlength="40" required aria-label="Name of the library" value="' + esc(db.Settings.get('library_name')?.value) + '" style="flex:1;width:auto"><button>Save</button></form>' : ''}<p class="soft" style="margin-top:26px;font-size:15px">Pictures: <a href="https://game-icons.net" target="_blank" rel="noopener">Game Icons</a> by Lorc, Delapouite and others (CC BY 3.0), Fluent Emoji by Microsoft and Phosphor Icons (MIT).</p></div>`;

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
function cheer(on = document.body) {
  if (still.matches) return;
  for (let i = 0; i < 26; i++) {
    const el = document.createElement('i'), a = Math.PI * (1.1 + .8 * Math.random()), r = 140 + 240 * Math.random();
    el.className = 'bit'; el.style.background = COLOURS[i % COLOURS.length]; on.append(el);
    el.animate([{ transform: 'none' }, { transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r}px) rotate(${r}deg)`, opacity: 1, offset: .5 }, { transform: `translate(${Math.cos(a) * r * 1.2}px,${Math.sin(a) * r + 220}px) rotate(${r * 2}deg)`, opacity: 0 }], { duration: 1300, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => el.remove();
  }
}
/* The theme belongs to the device, so the tablet can be Night while the laptop stays Lavender. */
const THEMES = ['Lavender', 'Mint', 'Peach', 'Sky', 'Night'];
/* Books, shelf and background are chosen apart. The same name in each list belongs to one ready-made set. */
const LOOKS = { Library: 'Old library', Bookshop: 'Cosy bookshop', Birch: 'Scandinavian', Enchanted: 'Enchanted', Stars: 'Starry night', Office: 'Office files', Gallery: 'Modern' };
const PARTS = {
  books: { '': 'Simple', Library: 'Leather', Bookshop: 'Paperback', Birch: 'Linen', Enchanted: 'Glowing', Stars: 'Lit window', Office: 'Binder', Gallery: 'Modern' },
  shelf: { '': 'Simple', Library: 'Walnut', Bookshop: 'Pine', Birch: 'Birch', Enchanted: 'Dark violet', Stars: 'Midnight', Office: 'Steel', Gallery: 'Thin line' },
  bg: { Lavender: 'Lavender', Mint: 'Mint', Peach: 'Peach', Sky: 'Sky', Night: 'Night', Library: 'Ivory', Gallery: 'White', Office: 'Cool grey', Bookshop: 'Cream', Birch: 'Soft white', Enchanted: 'Violet night', Stars: 'Starry sky', Own: 'My own' }
};
const SAMPLE = {
  books: { '': '#f9c9d9', Library: 'linear-gradient(90deg,rgba(0,0,0,.4),rgba(255,255,255,.2) 35%,rgba(0,0,0,.4)),linear-gradient(#d8ab55 0 2px,transparent 0) 0 8px/100% 18px,#5d1f22', Bookshop: 'linear-gradient(90deg,transparent 22%,rgba(255,255,255,.6) 22% 28%,transparent 28% 72%,rgba(255,255,255,.5) 72% 78%,transparent 78%),#ee9d8a', Birch: 'repeating-linear-gradient(0deg,rgba(90,75,55,.16) 0 1px,transparent 1px 3px),#d9c3bb', Enchanted: 'radial-gradient(#6fa8ff,#1b3a86)', Stars: 'radial-gradient(#fff3cd,#ffc95c)', Office: 'linear-gradient(#fff,#fff) 50% 45%/60% 50% no-repeat,#2f5f8f', Gallery: 'linear-gradient(#e08f80 0 6px,#fff 0)' },
  shelf: { '': '#f3f1ee', Library: 'url(walnut-crown.webp) -200px 0', Bookshop: 'url(pine-crown.webp) -200px 0', Birch: 'url(birch-crown.webp) -200px 0', Enchanted: 'url(ebony-crown.webp) -200px 0', Stars: 'linear-gradient(#22305f 60%,#7b90d8 62%,#28356b)', Office: 'linear-gradient(#dfe5ea 55%,#fff 60%,#8b97a3)', Gallery: 'linear-gradient(#fff 70%,#141414 70% 76%,#fff 76%)' }
};
/** A saved choice: a ready-made set by name, or the parts she picked. */
const chosen = (v) => v && typeof v === 'object' ? v : LOOKS[v] ? { bg: v, books: v, shelf: v, lights: v === 'Bookshop' || v === 'Birch', snow: ['Bookshop', 'Birch', 'Stars'].includes(v) } : { bg: v || 'Lavender', books: '', shelf: '' };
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
/** Tiny uneven specks drifting down: painted once on three sheets, which the graphics chip then slides without any work here. */
let snowing = '';
function snow(colour) {
  if (still.matches) colour = '';
  if (snowing === colour) return;
  snowing = colour; $('#snow')?.remove();
  if (!colour) return;
  const sky = document.createElement('div'), any = (a, b) => a + Math.random() * (b - a), W = 640, H = 720;
  sky.id = 'snow'; sky.setAttribute('aria-hidden', 'true');
  for (const [size, secs, sway] of [[1, 33, 11], [1.3, 23, 8], [1.6, 16, 6.5]]) {
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W * 2; c.height = H * 2; g.scale(2, 2); g.fillStyle = colour;
    for (let n = 0; n < 22; n++) {
      const x = any(8, W - 8), y = any(8, H - 8), r = size * any(.75, 1.15), long = any(1.2, 1.7);
      g.globalAlpha = any(.6, .95); g.save(); g.translate(x, y); g.rotate(any(0, 6.3)); g.beginPath(); g.ellipse(0, 0, r * long, r, 0, 0, 7); g.ellipse(r * .8, r * .55, r * .8, r * .7, .6, 0, 7); g.fill(); g.restore();
    }
    const drift = document.createElement('div'), sheet = document.createElement('i'); drift.append(sheet); sky.append(drift);
    drift.style.animationDuration = `${sway}s`; sheet.style.animationDuration = `${secs}s`; c.toBlob((b) => { const u = URL.createObjectURL(b); sheet.style.backgroundImage = `url(${u})`; });
  }
  document.body.append(sky);
}
function wear(v) {
  const root = document.documentElement, l = chosen(v), mine = l.bg === 'Own', d = root.dataset;
  d.theme = mine ? (own().dark ? 'Night' : THEMES[0]) : PARTS.bg[l.bg] ? l.bg : THEMES[0];
  for (const [k, x] of [['books', PARTS.books[l.books] && l.books], ['case', PARTS.shelf[l.shelf] && l.shelf], ['lights', l.lights], ['snow', l.snow], ['tint', mine]]) if (x) d[k] = x; else delete d[k];
  root.style.cssText = mine ? css({ ...ownColours(own()), h: own().h + 22 }) : '';
  snow(l.snow ? ['Night', 'Enchanted', 'Stars'].includes(d.theme) ? '#e4ecff' : '#9dbce0' : '');
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (db) rails();
}
function theme(v) {
  wear(v);
  const o = own(), l = chosen(v), same = (a, b) => ['bg', 'books', 'shelf', 'lights', 'snow'].every((k) => (a[k] || '') === (b[k] || ''));
  const part = (k, x, name, chip) => `<button type="button" data-k="${k}-${x}" data-do="part" data-v="${k}:${x}" ${press((l[k] || '') === x)}>${chip}${name}</button>`;
  const ground = (x) => x === 'Own' ? `<i data-theme="${o.dark ? 'Night' : THEMES[0]}" style="${css(ownColours(o))}"></i>` : `<i data-theme="${x}"></i>`;
  const extra = (k, on, name) => `<button type="button" data-k="${k}" data-do="part" data-v="${k}:${on ? '' : '1'}" ${press(on)}>${name}</button>`;
  $('#themelist').innerHTML = '<h3>Ready-made</h3>' + ['Lavender', ...Object.keys(LOOKS)].map((x) => `<button type="button" data-k="th-${x}" data-do="theme" data-v="${x}" ${press(same(l, chosen(x)))}>${LOOKS[x] || 'Simple'}</button>`).join('')
    + '<h3>Books</h3>' + Object.entries(PARTS.books).map(([x, n]) => part('books', x, n, `<i style="background:${SAMPLE.books[x]}"></i>`)).join('')
    + '<h3>Shelf</h3>' + Object.entries(PARTS.shelf).map(([x, n]) => part('shelf', x, n, `<i style="background:${SAMPLE.shelf[x]}"></i>`)).join('')
    + '<h3>Background</h3>' + Object.entries(PARTS.bg).map(([x, n]) => part('bg', x, n, ground(x))).join('')
    + (l.bg === 'Own' ? `<label class="hue">Slide to a colour<input type="range" min="0" max="359" data-k="hue" value="${o.h}"></label><div class="group"><button type="button" data-k="own-light" data-do="owndark" data-v="" ${press(!o.dark)}>Light</button><button type="button" data-k="own-dark" data-do="owndark" data-v="1" ${press(o.dark)}>Dark</button></div>` : '')
    + '<h3>Extras</h3>' + extra('lights', !!l.lights, 'Warm lights') + extra('snow', !!l.snow, 'Snow') + `<button type="button" data-k="sound" data-do="sound" ${press(!quiet())}>Sounds</button>`;
}
/** One soft wooden tick for each notch of the row, made on the spot. */
const quiet = () => store.get('quiet') ?? matchMedia('(pointer: coarse)').matches; // a tablet starts silent, for reading in bed
let speaker = null, touched = 0;
addEventListener('pointerdown', () => { touched = performance.now(); }, true); addEventListener('wheel', () => { touched = performance.now(); }, { passive: true });
let ticked = 0;
function tick() {
  const now = performance.now();
  if (quiet() || now - touched > 6000 || now - ticked < 45 || !navigator.userActivation?.hasBeenActive) return;
  ticked = now;
  try {
    speaker ??= new AudioContext(); if (speaker.state === 'suspended') speaker.resume();
    const t = speaker.currentTime, out = speaker.createGain(), high = .92 + Math.random() * .16; out.connect(speaker.destination);
    out.gain.setValueAtTime(.0001, t); out.gain.exponentialRampToValueAtTime(.09, t + .002); out.gain.exponentialRampToValueAtTime(.0001, t + .055);
    for (const [f, type, level] of [[310, 'sine', 1], [820, 'triangle', .35], [1650, 'sine', .12]]) { const o = speaker.createOscillator(), g = speaker.createGain(); o.type = type; o.frequency.setValueAtTime(f * high, t); o.frequency.exponentialRampToValueAtTime(f * high * .7, t + .05); g.gain.value = level; o.connect(g); g.connect(out); o.start(t); o.stop(t + .07); }
  } catch { /* a device without sound just stays quiet */ }
}
/** The new colours spread out from the button that was tapped. */
function spread(from, apply) {
  const r = $(from).getBoundingClientRect(), x = r.left + 30, y = r.top + r.height / 2, done = () => { apply(); $(from)?.focus({ preventScroll: true }); };
  if (!document.startViewTransition || still.matches) return done();
  document.startViewTransition(done).ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.3,.6,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
}
/** Every book turns on its own spine, in a wave that runs out from where the shelf was pressed. */
function turnRound(shelves, from) {
  const find = (s) => $(`.shelf[data-shelf="${s}"]`), many = shelves.length > 1;
  const old = still.matches ? [] : shelves.map((s) => { const el = find(s), b = el?.querySelector('.books'), y = el?.getBoundingClientRect(); return b && y.bottom > 0 && y.top < innerHeight && [s, b.cloneNode(true), b.scrollLeft, getComputedStyle(el).backgroundColor, [...b.children].map((n) => [n.offsetLeft - b.scrollLeft, n.offsetWidth, n.offsetTop, n.offsetHeight]), b.clientWidth]; }).filter(Boolean);
  draw();
  old.forEach(([s, was, , tone, spots, width], row) => {
    const now = find(s), books = now?.querySelector('.books');
    if (!books) return;
    const box = books.getBoundingClientRect(), start = from == null ? 0 : from - box.left, wait = (x) => Math.min(260, Math.abs(x - start) * .3) + (many ? row % 5 * 40 : 0);
    const at = (deg, lift, grow) => ({ transform: `perspective(620px) translateY(${lift}px) rotateY(${deg}deg) scale(${grow})` });
    // the row that was there, laid over the new one
    was.inert = true; was.className = 'books leaving'; was.removeAttribute('data-code');
    Object.assign(was.style, { left: books.offsetLeft + 'px', top: books.offsetTop + 'px', width: books.offsetWidth + 'px', height: books.offsetHeight + 'px' });
    [...was.children].forEach((n, i) => {
      const [x, w, y, h] = spots[i];
      if (x + w < 0 || x > width) return n.remove();
      n.removeAttribute('data-k'); n.style.cssText += `;position:absolute;flex:none;margin:0;left:${x}px;top:${y}px;width:${w}px;height:${h}px;max-width:none`;
      move(n, [at(0, 0, 1, 1), at(-24, -7, 1.03, 1.06), at(-90, -7, 1.03, .45)], { duration: 200, delay: wait(x), easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'both' });
    });
    now.append(was);
    let last;
    for (const n of books.children) {
      const x = n.offsetLeft - books.scrollLeft;
      if (x + n.offsetWidth < 0 || x > width) continue;
      // swings a little past, then settles on its feet
      const a = move(n, [{ ...at(90, -7, 1.03, .45), easing: 'cubic-bezier(.1,.6,.3,1)' }, { ...at(-13, -4, 1.02, 1.08), offset: .52, easing: 'ease-in-out' }, { ...at(5, 0, 1, 1), offset: .78, easing: 'ease-in-out' }, at(0, 0, 1, 1)], { duration: 420, delay: wait(x) + 185, fill: 'backwards' });
      if (!last || wait(x) >= last[1]) last = [a, wait(x)];
    }
    const label = move(now.querySelector('.lab'), [{ transform: 'perspective(300px) rotateX(90deg)', opacity: 0 }, {}], { duration: 420, delay: 160, fill: 'backwards' });
    move(now, [{ backgroundColor: tone }, {}], { duration: 700 });
    const clear = () => was.remove();
    setTimeout(clear, 1000 + (many ? 300 : 0)); (last?.[0] || label).onfinish = clear;
  });
}
const DO = {
  theme: (v) => { store.set('theme', v); spread(`[data-k=th-${v}]`, () => theme(v)); },
  part: (v) => { const [k, x] = v.split(':'), l = { ...chosen(store.get('theme')), [k]: x }; store.set('theme', l); spread(`[data-k="${k === 'lights' || k === 'snow' ? k : `${k}-${x}`}"]`, () => { theme(l); if (x === 'Own') $('.hue').scrollIntoView({ block: 'nearest' }); }); },
  sound: () => { store.set('quiet', !quiet()); theme(store.get('theme')); touched = performance.now(); tick(); $('[data-k=sound]').focus(); },
  owndark: (v) => { store.set('mytheme', { ...own(), dark: !!v }); spread(`[data-k=own-${v ? 'dark' : 'light'}]`, () => theme(store.get('theme'))); },
  tip: () => { store.set('tip', true); const a = move($('.tip'), [{}, { opacity: 0, transform: 'translateY(-12px)' }], { duration: 180 }); if (a) a.onfinish = draw; else draw(); },
  pickmode: () => { picked = picked ? null : new Set(); draw(); }, pick: (v) => { picked.has(v) ? picked.delete(v) : picked.add(v); draw(); },
  pickall: () => { const l = listed(); picked = new Set(picked.size === l.length ? [] : l.map((b) => b.id)); draw(); },
  pickstate: (v) => { const l = [...picked].map((id) => db.Books.get(id)); picked = null; changeAll(l.flatMap((b) => stateRows(b, v)), `${count(l.length)} marked as ${v.toLowerCase()}.`); },
  finish: (v) => { const b = db.Books.get(v), n = nextOf(b); setState(b, 'Read', n ? `Finished! Next is ${n.title}.` : 'Finished!'); },
  mood: (v) => { mood = { ...mood, m: toggle(mood.m, v), skip: 0 }; draw(); }, size: (v) => { mood = { ...mood, size: mood.size === v ? '' : v, skip: 0 }; draw(); }, more3: () => { mood.skip += 3; draw(); document.querySelectorAll('.picks li').forEach((x, i) => move(x, [{ opacity: 0, transform: 'translateX(40px)' }, {}], { delay: i * 60, fill: 'backwards' })); },
  notnow: (v) => { notNow.add(v); draw(); }, startbook: (v) => { const b = db.Books.get(v); setState(b, 'Reading', `Enjoy ${b.title}. It is on shelf ${shortShelf(b.shelf) || 'not chosen yet'}.`); },
  wishcovers: () => { if (scout?.on) { scout.on = false; showJobs(); } else wishCovers(); }, wrongcover: (v) => change('Wishlist', v, { cover: 'none' }, 'Cover taken off.'),
  want: (v) => { const w = db.Wishlist.get(v); change('Wishlist', v, { want: w.want ? null : 1 }, w.want ? 'Back with the others.' : 'One you really want.'); }, wishmood: (v) => { wishGenre = wishGenre === v ? '' : v; draw(); }, addwish: askWish,
  fave: (v) => { const on = !db.Quotes.get(v).fave; change('Quotes', v, { fave: on ? 1 : null }, on ? 'One of your favourites.' : 'Not a favourite any more.'); }, onlyfaves: () => { onlyFaves = !onlyFaves; liked = null; draw(); },
  excel: toExcel,
  // the button chooses the room, and the library opens in that room from then on
  front: (v) => { const first = (store.get('opens') || 'shelves') !== v; store.set('opens', v); go(v); scrollTo(0, 0); if (first) say(v === 'wall' ? 'The library opens on your wall now.' : 'The library opens on the shelves now.'); },
  pinone: pinOne, newquote: () => { $('#quoting').close(); pinNext = true; askQuote(); }, note: (v) => { if (performance.now() - justMoved > 350) openNote(v); },
  pin: (v, e) => { const b = e.target.closest('button'); change('Quotes', v, { pin: freeSpot() }); b.disabled = true; b.textContent = 'Pinned'; }, unpin: (v) => { $('#quoting').close(); change('Quotes', v, { pin: null }, 'Taken down. It is still with your quotes.'); },
  seriesbadge: showSeries, letter, openletter: (v, e) => $('.lines', e.target.closest('dialog')).dispatchEvent(new Event('openup')), year: (v) => { yearShown = v; draw(); },
  tripin: (v) => setTrip('books', v, true, `${db.Books.get(v).title} is going with you.`), tripout: (v) => setTrip('books', v, false, `${db.Books.get(v).title} stays at home.`),
  triptick: (v) => { const t = openTrip(), f = t.stage === 'home' ? 'home' : 'packed', on = !split(t[f]).includes(v); setTrip(f, v, on, on ? f === 'home' ? 'Back home.' : 'Packed.' : 'Not yet.'); },
  tripstage: (v) => change('Trips', openTrip().id, { stage: v || null }, v ? 'Tick each book as it goes back on its shelf.' : 'Still travelling.'), tripdone: () => change('Trips', openTrip().id, { done: today() }, 'Welcome home.'), tripdrop: () => change('Trips', openTrip().id, { name: null }, 'The trip is called off.'),
  felt: askFelt, feltoff: () => { store.set('feltoff', today()); draw(); },
  gap: openGap, hers: (v) => { for (const d of [$('#party'), $('#quoting')]) if (d.open) d.close(); go('shelves/' + encodeURIComponent(v)); }, towish: () => { for (const d of [$('#party'), $('#quoting')]) if (d.open) d.close(); go('wishlist'); }, gapis: (v, e) => gapIs(v, e.target.closest('button').dataset.to), track: (v) => { const on = tracked(v, inOrder(v)); change('Series', seriesId(v), { name: v, track: on ? 'no' : 'yes' }, on ? `${v} is no longer tracked.` : `${v} is tracked again.`); },
  movewish: (v, e) => moveWish(v, e.target.closest('button').dataset.to),
  morequotes: (v) => { $('#quoting').close(); moreQuotes(db.Books.get(v)); }, findquote: (v) => findQuote(v && db.Books.get(v)), pastequote: pasteQuote,
  takequote: (v, e) => { const b = e.target.closest('button'), text = b.dataset.text; change('Quotes', 'm' + mix(v + text).toString(36), { book_id: v, text, state: 'yes', added: today(), src: 'Wikiquote' }); b.disabled = true; b.textContent = 'Added'; },
  addquote: (v) => askQuote(v && db.Books.get(v)), editquote: (v) => { const q = db.Quotes.get(v); askQuote(db.Books.get(q.book_id), q); }, endquote: () => { pinNext = false; $('#quoting').close(); },
  dropquote: (v) => { $('#quoting').close(); change('Quotes', v, { state: 'no' }, 'Quote removed.'); }, quoteoff: () => { store.set('quoteoff', today()); draw(); },
  seek: () => { if (quest?.on) quest.on = false; else seekQuotes(); },
  collect: () => { if (dig?.on) { dig.on = false; dig.note = 'Stopped. Press the button again to carry on.'; draw(); } else collect(); },
  day: (v) => markDay(v), allstamps: () => { everyStamp = !everyStamp; draw(); }, endparty: () => $('#party').close(), toparty: () => { $('#party').close(); go('trophies'); scrollTo(0, 0); }, mistake: () => { $('#party').close(); DO.undo(); },
  open: (v) => { if (pulled?.el.dataset.v === v && !still.matches) carry = pulled; go(`${route().view}/${encodeURIComponent(v)}`); }, close: () => { const id = route().id; editing = null; go(route().view); $(`[data-k="b-${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); },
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
  flip: (v) => { flipped.has(v) ? flipped.delete(v) : flipped.add(v); turnRound([v], hold0); hold0 = null; },
  fresh: (v) => { f = { ...blank(), fresh: v }; sort = 'rating'; go('books'); },
  goalworld: (v) => { f = { ...blank(), kind: v, states: ['Unread'] }; go('books'); },
  goalgenre: (v) => { f = { ...blank(), genres: [v], states: ['Unread'] }; go('books'); },
  seriesfind: (v) => { f = { ...blank(), series: v }; sort = 'series'; go('books'); },
  ftag: (v) => { f.tags = toggle(f.tags, v); draw(); }, any: (v) => { f.any = !!v; draw(); }, fstate: (v) => { f.states = toggle(f.states, v); draw(); }, fgenre: (v) => { f.genres = toggle(f.genres, v); draw(); },
  use: (v) => { f = { ...blank(), ...searches()[v] }; draw(); showFirst(); },
  state: (v) => { if (state(current()) !== v || current().check?.includes('Have you read')) setState(current(), v, `Marked as ${v.toLowerCase()}.`); },
  times: (v) => setTimes(timesRead(current()) + Number(v)), unlog: (v) => { const r = db.Reads.get(v); change('Reads', v, { started: null, finished: null }, `${niceDate(r.finished)} is off the log.`); },
  checked: () => change('Books', current().id, { check: null }, 'Checked.'),
  nofit: () => setFit(null), edittags: () => { editTags = !editTags; draw(); }, tag: (v) => setTag(current(), v),
  kindfind: (v) => { f = { ...blank(), kind: v }; go('shelves'); showFirst(); }, tagfind: (v) => { f = { ...blank(), tags: [v] }; go('shelves'); showFirst(); },
  syncnow: async () => { if (!navigator.onLine) return say('No internet. Your changes are safe here and will sync later.'); const mine = !waitFor; if (mine) { waitFor = 'Syncing with the sheet'; showJobs(); } await sync(); if (mine) { waitFor = ''; showJobs(); } say(problem || (queue.length ? 'Still sending. Give it a moment.' : 'Everything is up to date.')); },
  qr: () => { showQr = !showQr; draw(); }, copylink: async () => { try { await navigator.clipboard.writeText(pairLink()); say('Copied. Send it only to your own device.'); } catch { say('Copying is blocked here. Scan the code instead.'); } },
  saves: () => request({ backups: 1 }, (a) => { saves = a.backups; }), backup: () => request({ backup: 1 }, (a) => { saves = a.backups; lastSave = newest(saves); say('Backed up: books, scores, covers, details, wishlist, badges and quotes.'); }),
  sure: (v) => { sure = v; draw(); $('[data-k=yes]')?.focus(); }, restore,
  coverrow: (v) => { findRow(v); }, coverall: () => { findRow(hunt.code, true); }, coverstop: () => { hunt.busy = false; hunt.note = ''; draw(); },
  coverback: (v) => leaf(hunt.items[v], -1), coveron: (v) => leaf(hunt.items[v], 1),
  coveruse: (v) => { const i = hunt.items[v]; i.touched = i.use = true; i.none = false; draw(); }, // pressing it twice still means keep
  covernone: (v) => { const i = hunt.items[v]; i.touched = true; i.none = !i.none; i.use = false; draw(); },
  coversave: () => { const l = hunt.items.filter((i) => i.use || i.none), left = hunt.items.filter((i) => !l.includes(i)); hunt.items = left; changeAll(l.map((i) => ['Books', i.b.id, { cover: i.none ? 'none' : i.pics[i.at].src }]), `${l.length === 1 ? '1 book' : `${l.length} books`} saved.${left.length ? ` ${left.length} still to decide.` : ''}`); scrollTo(0, 0); },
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
  if (peek) { if (!d || e.clientY < d.getBoundingClientRect().top - 30) { peek = false; floor(); } return; }
  const low = d && (sunk || away) && e.clientY > innerHeight - 70;
  if (!low) { clearTimeout(peeking); peeking = 0; } else if (!peeking) peeking = setTimeout(() => { peeking = 0; peek = true; floor(); }, 90);
});
document.documentElement.addEventListener('mouseleave', (e) => {
  clearTimeout(peeking); peeking = 0;
  const down = e.clientY >= innerHeight - 4 && $('.dock') && (sunk || away || peek);
  if (down !== peek) { peek = !!down; floor(); }
});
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
/* ---------- a book comes off the shelf and turns to show its cover: rest a mouse on it, or swipe it up ---------- */
/** Covers of the books in view come down quietly beforehand, a few at a time, so a book has its cover when it is pulled out. */
const early = new Set(), line = []; let coming = 0;
function fetchCover(id, first) {
  const url = picture(db?.Books.get(id)?.cover);
  if (url && !early.has(url)) { early.add(url); first ? getCover(url, 'high') : line.push(url); }
  while (coming < 4 && line.length) getCover(line.shift(), 'low');
}
function getCover(url, rush) { coming++; const i = new Image(); i.fetchPriority = rush; i.onload = i.onerror = () => { coming--; fetchCover(); }; i.src = url; }
const inView = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { inView.unobserve(x.target); fetchCover(x.target.dataset.v); } }, { rootMargin: '200px' });
if (!navigator.connection?.saveData) new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1) (n.matches('.spine') ? [n] : n.querySelectorAll('.spine')).forEach((x) => inView.observe(x)); }).observe($('#main'), { childList: true, subtree: true });
let pulled = null, resting = 0, lastPull = -1e9, opened = ''; // the book just clicked stays on the shelf behind its card
function pullOut(el, touch) {
  const b = db?.Books.get(el.dataset.v);
  if (!b || pulled?.el === el) return;
  putBack(true);
  const r = el.getBoundingClientRect(), H = Math.min(340, innerHeight * .44), W = H * .67, k = r.height / H, w = r.width / k, box = $('#pull'), clone = el.cloneNode(true); box.classList.remove('over');
  clone.removeAttribute('data-k'); clone.removeAttribute('data-do'); clone.style.cssText += `;width:${r.width}px;height:${r.height}px;max-width:none;transform:scale(${1 / k});transform-origin:0 0;margin:0`;
  box.innerHTML = `<div class="tome" style="width:${W}px;height:${H}px;transform-origin:0 50% ${-w / 2}px"><div class="cover" style="${paint(b)}">${icon(symbol(b))}<span>${esc(b.title)}</span>${front(b)}</div><div class="edge" style="width:${w}px;transform:translateZ(${-w}px) rotateY(-90deg)" aria-hidden="true"></div></div>`;
  const tome = box.firstElementChild, face = $('.front', tome); $('.edge', tome).append(clone); box.hidden = false;
  if (face && !face.complete) { face.style.opacity = 0; face.addEventListener('load', () => { face.style.opacity = ''; move(face, [{ opacity: 0 }, {}], { duration: 200 }); }, { once: true }); }
  if (touch) { tome.classList.add('held'); tome.dataset.do = 'open'; tome.dataset.v = b.id; }
  const at = (x, y, deg, s) => ({ transform: `translate3d(${x}px,${y}px,0) perspective(1500px) rotateY(${deg}deg) scale(${s})` });
  const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2 - H / 2, x1 = Math.max(24, Math.min(innerWidth - W - 24, x0 - W / 2)), y1 = Math.max(12, r.top + r.height * .42 - H);
  pulled = { el, tome, w, W, H, from: at(x0, y0, 90, k), up: at(x0, y0 - r.height * .42, 90, k * 1.04), to: at(x1, y1, 16, 1) };
  tome.style.transform = pulled.to.transform; el.classList.add('out'); lastPull = performance.now();
  move(tome, [pulled.from, { ...pulled.up, offset: .36, easing: 'cubic-bezier(.3,.6,.2,1)' }, pulled.to], { duration: 450, easing: 'cubic-bezier(.2,.4,.4,1)' });
}
let carry = null; // the pulled book that is about to become its own page
/** The cover in her hand travels to its place on the book's page and becomes the cover there. */
function land({ tome, w, W, H }, spot) {
  if (!spot) return tome.remove();
  const r = spot.getBoundingClientRect(), k = 1 - w / 3000; // the front stands half a spine nearer to the eye
  $('#pull').classList.add('over'); tome.classList.remove('held'); spot.style.opacity = 0;
  const a = move(tome, [{ transform: getComputedStyle(tome).transform }, { transform: `translate3d(${r.left}px,${r.top + r.height / 2 - H / 2}px,0) perspective(1500px) rotateY(0deg) scale(${r.width / W * k},${r.height / H * k})` }], { duration: 460, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
  a.onfinish = () => { spot.style.opacity = ''; const f = move(tome, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }); f.onfinish = () => tome.remove(); };
}
function putBack(now) {
  clearTimeout(resting);
  if (!pulled) return;
  if (carry === pulled) { pulled.el.classList.remove('out'); pulled = null; lastPull = performance.now(); return; }
  const { el, tome, from, up } = pulled, done = () => { tome.remove(); el.classList.remove('out'); };
  pulled = null; lastPull = performance.now(); tome.classList.remove('held');
  const a = !now && move(tome, [{ transform: getComputedStyle(tome).transform }, { ...up, offset: .6 }, from], { duration: 300, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
  if (a) a.onfinish = done; else done();
}
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest?.('.books:not(.leaving) .spine');
  if (el && el === pulled?.el) return;
  if (el) fetchCover(el.dataset.v, true);
  putBack();
  if (el?.dataset.v === opened) return;
  opened = '';
  // the first book waits until the mouse rests; the ones after it come quicker, so a row can be browsed
  if (el && !e.buttons && !grab && !gliding) resting = setTimeout(() => { if (el.isConnected && !grab?.on) pullOut(el); }, performance.now() - lastPull < 700 ? 200 : 480);
});
document.addEventListener('click', (e) => { opened = e.target.closest?.('.spine')?.dataset.v || opened; clearTimeout(resting); }, true);
document.documentElement.addEventListener('mouseleave', () => putBack());
/* A finger: a swipe up lifts the book out. A longer one was meant to scroll the page, so from there on it does. */
let lift = null, coast = 0;
const FAR = 130;
document.addEventListener('pointerdown', (e) => {
  cancelAnimationFrame(coast);
  if (pulled && !e.target.closest?.('.tome')) putBack();
  const el = e.pointerType !== 'mouse' && e.isPrimary && e.target.closest?.('.books:not(.leaving) .spine');
  lift = el ? { el, x: e.clientX, y: e.clientY, mode: '' } : null;
});
document.addEventListener('pointermove', (e) => {
  if (!lift || e.pointerType === 'mouse') return;
  const up = lift.y - e.clientY;
  if (!lift.mode) { if (up > 10 && up > Math.abs(e.clientX - lift.x)) lift.mode = 'lift'; else return; }
  if (lift.mode === 'lift') {
    if (up < FAR) { lift.up = up; lift.el.style.transform = `translateY(${-Math.min(60, up * .6)}px)`; return; }
    lift.mode = 'scroll'; lift.el.style.transform = ''; lift.last = e.clientY; lift.t = performance.now(); lift.v = 0; return;
  }
  const t = performance.now(), d = lift.last - e.clientY; scrollBy({ top: d, behavior: 'instant' });
  lift.v = .7 * d / Math.max(1, t - lift.t) + .3 * lift.v; lift.last = e.clientY; lift.t = t;
});
document.addEventListener('pointerup', () => {
  const l = lift; lift = null;
  if (!l?.mode) return;
  if (l.mode === 'lift') { if (l.up > 22) { pullOut(l.el, true); navigator.vibrate?.(8); } l.el.style.transform = ''; return; }
  if (still.matches || performance.now() - l.t > 60) return;
  let v = l.v, t = performance.now(); coast = requestAnimationFrame(function go(n) { const dt = Math.min(40, Math.max(0, n - t)); t = n; scrollBy({ top: v * dt, behavior: 'instant' }); v *= .9965 ** dt; if (Math.abs(v) > .03) coast = requestAnimationFrame(go); });
});
document.addEventListener('pointercancel', () => { if (lift) lift.el.style.transform = ''; lift = null; });
document.addEventListener('scroll', () => { if (pulled) putBack(); }, true);
/* A swipe down pushes the book back in. It follows the finger, and springs up again if she changes her mind. */
let push = null;
document.addEventListener('pointerdown', (e) => { push = e.isPrimary && pulled && e.target.closest?.('.tome.held') ? { y: e.clientY, d: 0 } : null; });
document.addEventListener('pointermove', (e) => {
  if (!push || !pulled) return;
  const d = e.clientY - push.y; push.d = d;
  pulled.tome.getAnimations().forEach((a) => a.cancel());
  pulled.tome.style.transform = `translateY(${d > 0 ? d : d * .2}px) ${pulled.to.transform}`;
});
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => {
  const d = push?.d; push = null;
  if (!d || !pulled) return;
  if (d > 40) { putBack(); navigator.vibrate?.(8); return; }
  const was = pulled.tome.style.transform; pulled.tome.style.transform = pulled.to.transform; move(pulled.tome, [{ transform: was }, {}]);
});
/* Hold to confirm, for the one thing that changes every device at once. A keyboard press counts as it is. */
let sureT;
const unhold = () => { clearTimeout(sureT); $('.holdit.on')?.classList.remove('on'); };
document.addEventListener('pointerdown', (e) => { const b = e.target.closest?.('.holdit'); if (b && !e.button) { b.classList.add('on'); sureT = setTimeout(() => { unhold(); navigator.vibrate?.(20); DO[b.dataset.hold](b.dataset.v); }, 900); } });
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, unhold);
/* Holding a shelf turns it round. Moving the finger means scrolling, so that cancels it. */
let hold = null, swallow = false, grab = null, hold0 = null, gliding = null;
const letGo = () => { if (hold) { clearTimeout(hold.t); hold.el.classList.remove('holding'); hold = null; } };
document.addEventListener('pointerdown', (e) => {
  letGo(); swallow = false; gliding = null;
  const el = e.target.closest?.('.shelf');
  if (!el || !e.isPrimary || e.button) return;
  const books = el.querySelector('.books'), rail = e.target.closest('.rail');
  if (rail) { // the bar under the books: take hold anywhere along it
    const thumb = rail.firstElementChild.getBoundingClientRect();
    if (e.target.tagName !== 'B' && (e.clientX < thumb.left || e.clientX > thumb.right)) books.scrollLeft += (e.clientX - thumb.left - thumb.width / 2) * books.scrollWidth / rail.clientWidth;
    grab = { books, x: e.clientX, from: books.scrollLeft, by: books.scrollWidth / rail.clientWidth, on: true };
    rail.setPointerCapture(e.pointerId); rail.classList.add('held'); e.preventDefault();
    return;
  }
  if (e.pointerType === 'mouse' && books.scrollWidth > books.clientWidth) grab = { books, x: e.clientX, from: books.scrollLeft, by: -1 };
  el.classList.add('holding');
  hold = { el, x: e.clientX, y: e.clientY, t: setTimeout(() => { swallow = true; grab = null; hold0 = hold.x; letGo(); navigator.vibrate?.(12); DO.flip(el.dataset.shelf); }, 400) };
});
document.addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) letGo(); });
/* A mouse can also take hold of the books and pull the row along. */
document.addEventListener('pointermove', (e) => {
  if (!grab) return;
  const d = e.clientX - grab.x;
  if (!grab.on) { if (Math.abs(d) < 7) return; grab.on = true; swallow = true; letGo(); document.body.classList.add('pulling'); }
  grab.books.scrollLeft = grab.from + d * grab.by;
  const t = performance.now(); grab.speed = grab.at ? .7 * (e.clientX - grab.last) / Math.max(1, t - grab.at) + .3 * (grab.speed || 0) : 0; grab.at = t; grab.last = e.clientX;
});
const drop = () => {
  if (grab || drag) setTimeout(() => { if (stale && !typing() && !grab && !drag) { stale = false; draw(); } }, 900);
  // let go while moving, and the row glides to a stop
  if (grab?.on && performance.now() - grab.at < 60 && Math.abs(grab.speed) > .15 && !still.matches) { const { books, by } = grab, id = gliding = {}; let v = grab.speed * by, t = performance.now(), x = books.scrollLeft; const go = (n) => { if (gliding !== id || !books.isConnected) return; const dt = Math.min(40, n - t); t = n; books.scrollLeft = x += v * dt; v *= .9955 ** dt; if (Math.abs(v) > .03) requestAnimationFrame(go); }; requestAnimationFrame(go); }
  grab = null; document.body.classList.remove('pulling'); $('.rail.held')?.classList.remove('held'); };
document.addEventListener('pointerup', drop); document.addEventListener('pointercancel', drop);
/** Books lean back a little while their row is on the move, and stand up when it stops. */
function lean(books) {
  const t = performance.now(), v = (books.scrollLeft - (books.x0 ?? books.scrollLeft)) / Math.max(8, t - (books.t0 || 0)); books.x0 = books.scrollLeft; books.t0 = t;
  if (still.matches) return;
  books.classList.add('sliding'); books.style.setProperty('--lean', `${Math.max(-4, Math.min(4, v * 2.4)).toFixed(1)}deg`);
  clearTimeout(books.rest); books.rest = setTimeout(() => { books.style.setProperty('--lean', '0deg'); books.rest = setTimeout(() => books.classList.remove('sliding'), 420); }, 90);
}
/** The bar shows how much of the row is in view, and hides when all of it is. It ticks as it goes, like a ratchet. */
function rail(books) {
  const r = books.parentElement.querySelector('.rail'), part = books.clientWidth / books.scrollWidth;
  if (!r) return;
  r.hidden = part > .995; r.firstElementChild.style.cssText = `width:${part * 100}%;left:${books.scrollLeft / books.scrollWidth * 100}%`;
  const teeth = books.scrollLeft * part / 11 / (Math.PI / 4);
  if (books.tooth != null && Math.round(teeth) !== books.tooth) tick(); books.tooth = Math.round(teeth);
}
const rails = () => document.querySelectorAll('.shelf > .books:not(.leaving)').forEach(rail);
document.addEventListener('scroll', (e) => { if (e.target.matches?.('.books:not(.leaving)')) { rail(e.target); lean(e.target); } }, true);
addEventListener('resize', rails); document.fonts?.ready.then(rails);
document.addEventListener('pointercancel', letGo);
// the release after a hold must not also open the book under the finger
document.addEventListener('pointerup', () => { letGo(); if (swallow) setTimeout(() => { swallow = false; }, 60); });
document.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('.shelf,.holdit') && e.pointerType !== 'mouse') e.preventDefault(); });
/** Shows that a press landed. Drawn on its own, since most presses redraw the button itself. */
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('button,summary,nav a,a.round,#ranklink'); if (!el || el.matches('.spine,.bar')) return;
  const r = el.getBoundingClientRect(), i = document.createElement('i'); if (!r.width) return;
  i.className = 'pressed'; i.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${getComputedStyle(el).borderRadius}`;
  (el.closest('dialog,[popover]') || document.body).append(i); i.onanimationend = () => i.remove(); setTimeout(() => i.remove(), 1500); // the timer is for a ring whose window closed before it could fade
  if (e.pointerType === 'touch') navigator.vibrate?.(8);
}, true);
document.addEventListener('click', (e) => {
  // tapping the middle of an unset slider moves nothing, so only a click tells us
  if (e.target.dataset.k === 'fit') return setFit(Math.round(e.target.value));
  const bar = e.target.closest('.bar');
  if (bar) { if (performance.now() - dragged > 80) bar.dataset.f ? want(bar.dataset.f, scoreAt(bar, e)[1]) : score(db.Books.get(bar.dataset.b), bar.dataset.m, scoreAt(bar, e)[1]); return; }
  const b = e.target.closest('[data-do]');
  if (b) DO[b.dataset.do](b.dataset.v, e);
});
let searchWait;
document.addEventListener('input', (e) => {
  const { in: k } = e.target.dataset, v = e.target.value;
  if (e.target.dataset.k === 'fit') { e.target.classList.remove('unset'); $('.fit p').innerHTML = `<strong>${FITS[Math.round(v) - 1]}</strong>`; }
  if (e.target.dataset.k === 'hue') { store.set('mytheme', { ...own(), h: Number(v) }); wear(store.get('theme')); $('[data-k=bg-Own] i').style.cssText = css(ownColours(own())); }
  if (!k) return;
  const from = route().view;
  if (k === 'sort') sort = v; else f[k] = v;
  clearTimeout(searchWait);
  if (k === 'sort') draw(); else searchWait = setTimeout(() => { if (route().view === from) { draw(); showFirst(); } }, k === 'q' ? 160 : 0); // the shelves wait for a pause between letters
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.k === 'fit') return setFit(Math.round(e.target.value));
  if (e.target.dataset.k === 'p-move') { const s = e.target.value, l = [...picked]; if (s) { picked = null; changeAll(l.map((id) => ['Books', id, { shelf: s }]), `${count(l.length)} moved to ${shortShelf(s)}.`); } return; }
  if (e.target.dataset.k === 'times') return setTimes(Number(e.target.value));
  // a book in a known series takes that series' genre
  if (e.target.name === 'series' && e.target.form?.id === 'edit') { const s = books().find((b) => b.series === e.target.value.trim()); if (s) { e.target.form.genre.value = s.genre; if (!editing && s.shelf && !e.target.form.shelf.value) e.target.form.shelf.value = s.shelf; if (!e.target.form.author.value) e.target.form.author.value = s.author || ''; } }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches?.('li[data-do]')) return e.target.click();
  if ($('#party').open || $('#quoting').open) return;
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
    else { const id = 'n' + crypto.randomUUID(); change('Books', id, { ...v, status: 'On shelf', ...(arrived && picture(arrived.cover) && plain(arrived.title) === plain(v.title) ? { cover: arrived.cover } : {}) }); if (/^[AB]/.test(v.shelf || '')) { cab = v.shelf[0]; back = v.shelf[3] === 'B'; flipped.clear(); } f = blank(); say(`${v.title} is in the library.`); go('shelves/' + id); $(`[data-k="b-${id}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  } else if (t.id === 'newtag') {
    const tag = d.tag.replace(/;/g, ' ').trim(), own = ownTags(), known = [...Object.values(TAGS).flat(), ...own].find((x) => plain(x) === plain(tag));
    if (!tag) return;
    if (!known && own.length >= 10) return say('You have ten tags of your own already. Take one off every book to free it.');
    if (known && tagsOf(current()).includes(known)) return say(`It already has ${known}.`);
    setTag(current(), known || tag);
  } else if (t.id === 'quoteform') saveQuote(t, d);
  else if (t.id === 'findbook') { const b = books().find((x) => isRead(x) && plain(x.title) === plain(d.title)); b ? findQuote(b) : $('.error', t).textContent = 'Pick a book you have finished from the list.'; }
  else if (t.id === 'foundform') keepFound(t, d);
  else if (t.id === 'tripform') change('Trips', 't' + crypto.randomUUID(), { name: d.name, days: Math.max(1, Math.min(90, Math.round(Number(d.days)) || 5)), leaves: d.leaves || null }, `Now choose the books for ${d.name}.`);
  else if (t.id === 'tripadd') { const b = books().find((x) => plain(x.title) === plain(d.title)); if (b) setTrip('books', b.id, true, `${b.title} is going with you.`); else say('Pick a book from the list.'); }
  else if (t.id === 'feltform') { if ((d.felt || '') !== (db.Reads.get(t.dataset.id).felt || '')) change('Reads', t.dataset.id, { felt: d.felt || null }, d.felt ? 'Kept with the book.' : 'Taken away.'); $('#quoting').close(); }
  else if (t.id === 'wishform') { if (!d.title) return; change('Wishlist', 'x' + crypto.randomUUID(), { title: d.title, author: d.author || null, notes: d.notes || null, type: Number(d.books) > 1 ? 'Series' : d.type, books: Number(d.books) > 1 ? d.books : null, status: d.status, want: d.status === 'To buy' ? 1 : null }); $('#quoting').close(); say('On your wishlist.'); wishCovers(); }
  else if (t.id === 'savesearch') { change('Settings', 'searches', { value: JSON.stringify({ ...searches(), [d.name]: f }) }); say(`Saved as ${d.name}.`); }
  else if (t.id === 'addscores') { try { const rows = readScores(d.text); t.reset(); changeAll(rows); say(rows.some(([k]) => k === 'Gaps') ? 'The series are up to date.' : `Added for ${{ Series: `${rows.length} series`, Wishlist: 'the wishlist' }[rows[0][0]] || count(rows.length)}.`); if (rows.some(([k]) => k === 'Wishlist')) wishCovers(); } catch (x) { t.querySelector('.error').textContent = x.message; } }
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
  onlyFaves = false; liked = null;
  takeOffer(); editTags = false; if (editing !== route().id) editing = null;
  if (route().view !== 'books') picked = null;
  if (route().view === 'dad') findLastSave();
  if (route().view !== 'add') arrived = null;
  if (route().view === 'add') { $('#main').innerHTML = ''; draw(); $('#edit input')?.focus(); return; }
  const b = db && route().view === 'shelves' && db.Books.get(route().id), show = b ? turnTo(b) : null;
  if (route().id) away = true;
  draw(); show?.(); greet();
  if (route().view === 'wall') document.querySelectorAll('.note').forEach((n, i) => move(n, [{ opacity: 0, translate: '0 -26px', rotate: '-14deg' }, { opacity: 1, rotate: '6deg', offset: .6 }, {}], { duration: 620, delay: Math.min(i, 14) * 60, fill: 'backwards' }));
}
addEventListener('hashchange', arrive);
addEventListener('online', sync); addEventListener('offline', status);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
addEventListener('storage', (e) => { if (e.key === 'library.data' && db) { queue = store.get('queue') || []; rev = store.get('rev'); load(store.get('data')); draw(); } });
setInterval(() => { if (!document.hidden && navigator.onLine) sync(); }, 60000);

// the trial copy never empties its queue, so her changes go back on top of newer data
const kept = window.SEED || store.get('data');
if (kept) load(kept);
if (window.SEED) { found(); save(); }
takeOffer();
if (db && !location.hash && store.get('opens') === 'wall') history.replaceState(null, '', '#wall');
if (db && (route().id || ['dad', 'wall'].includes(route().view))) arrive(); else draw();
sync();
if (!window.SEED && 'serviceWorker' in navigator) {
  // a new version takes over by itself, unless she is in the middle of typing; everything else is already saved
  const updating = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating && jobs().length) freshPage = true; else if (updating && !typing() && !editing && route().view !== 'add') location.reload(); });
  navigator.serviceWorker.register('sw.js').then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
}
navigator.storage?.persist?.();
theme(store.get('theme'));
