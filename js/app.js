import { LIBRARY, CATEGORIES } from './songs.js';
import { NOTES, COUNT, parse, parseLoose, serialize, notesOf, beatsOf, chimesUsed, tally } from './core.js';
import { readSongFile, fitToChimes } from './files.js';
import { strike, wake } from './sound.js';

// ------------------------------------------------------------------ helpers
const app = document.getElementById('app');
const $ = (s, r = app) => r.querySelector(s);
const $$ = (s, r = app) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  back: svg('<path d="M15 4 7 12l8 8"/>'), go: svg('<path d="m9 5 7 7-7 7"/>'),
  play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'), pause: svg('<path d="M8 5v14M16 5v14" stroke-width="4"/>'),
  add: svg('<path d="M12 4v11m-5-5 5 5 5-5M4 20h16"/>'), keys: svg('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M10 17h4"/>'),
  photo: svg('<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M8 6l1.5-2.5h5L16 6"/><circle cx="12" cy="13" r="3.5"/>'),
  note: svg('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
};
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ------------------------------------------------------------------ storage
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('chimely.' + k)) ?? d; } catch { return d; } },
  set(k, v) {
    try { localStorage.setItem('chimely.' + k, JSON.stringify(v)); return true; }
    catch { toast('This phone could not save that. Storage may be full.'); return false; }
  },
};
const prefs = { along: false, harmony: true, sound: true, speed: 1, view: 'big', cat: 'christmas', ...store.get('prefs', {}) };
const setPref = (k, v) => { prefs[k] = v; store.set('prefs', prefs); };
let mine = store.get('songs', {});        // id -> song. An id from LIBRARY means her edited copy.
let timings = store.get('timings', {});   // id -> beats she tapped in
const builtIn = id => LIBRARY.find(s => s.id === id);
const songById = id => mine[id] || builtIn(id);
const allSongs = () => [...LIBRARY.map(s => mine[s.id] || s), ...Object.values(mine).filter(s => !builtIn(s.id))];
function saveSong(song) { const next = { ...mine, [song.id]: song }; if (!store.set('songs', next)) return false; mine = next; return true; }
function saveTimings(id, beats) {
  const next = { ...timings }; if (beats) next[id] = beats; else delete next[id];
  if (!store.set('timings', next)) return false; timings = next; return true;
}
navigator.storage?.persist?.().catch(() => {});

// ------------------------------------------------------------------- router
let leave = null; // cleanup for the current screen
function route() {
  leave?.(); leave = null;
  document.querySelectorAll('dialog').forEach(d => d.remove());
  const [, page, id] = location.hash.split('/');
  const key = decodeURIComponent(id || '');
  app.className = '';
  if (page === 'songs') songsScreen();
  else if (page === 'song' && songById(key)) playerScreen(songById(key));
  else if (page === 'import') importScreen();
  else if (page === 'edit') editorScreen(key ? songById(key) : null);
  else homeScreen();
  window.scrollTo(0, 0);
}
const go = h => { if (location.hash === h) route(); else location.hash = h; };
addEventListener('hashchange', route);

// --------------------------------------------------------------------- home
function homeScreen() {
  document.title = 'Chimely';
  app.innerHTML = `
    <section class="hero"><h1>Chimely</h1><p>Slide a finger across the chimes</p>
      <div class="rail"></div><div class="tubes" aria-hidden="true">${NOTES.map((_, i) => `<div class="tube" data-n="${i + 1}" style="--n:${i}"><i></i></div>`).join('')}</div></section>
    <nav class="home-actions">
      <button class="btn primary" data-go="#/songs">${I.play} Play</button>
      <button class="btn" data-go="#/import">${I.add} Import Music</button></nav>`;
  $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  let last = null;
  const hit = e => {
    const tube = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tube');
    if (!tube || tube === last) return;
    last = tube; strike([+tube.dataset.n]);
    tube.classList.remove('hit'); void tube.offsetWidth; tube.classList.add('hit');
  };
  const tubes = $('.tubes');
  tubes.onpointerdown = e => { last = null; tubes.setPointerCapture(e.pointerId); hit(e); };
  tubes.onpointermove = e => { if (e.buttons) hit(e); };
}

// -------------------------------------------------------------------- songs
let query = '';
function songsScreen() {
  document.title = 'Songs – Chimely';
  app.className = 'picker';
  app.innerHTML = `${bar('Pick a song', 'Home')}
    <div class="page"><input class="search" type="search" placeholder="Find a song" aria-label="Find a song" value="${esc(query)}">
    <div class="chips"></div><ul class="songs"></ul></div>`;
  $('.back').onclick = () => go('#/');
  const draw = () => {
    const q = query.trim().toLowerCase();
    $('.chips').innerHTML = CATEGORIES.map(([id, name]) => `<button class="chip" data-c="${id}" aria-pressed="${!q && prefs.cat === id}">${name}</button>`).join('');
    const list = allSongs().filter(s => q ? s.title.toLowerCase().replace(/[’']/g, '').includes(q.replace(/[’']/g, '')) : s.cat === prefs.cat)
      .sort((a, b) => a.title.localeCompare(b.title));
    $('.songs').innerHTML = list.map(s => {
      const c = chimesUsed(notesOf(parse(s.text)), prefs.harmony).length;
      return `<li><button data-id="${esc(s.id)}"><span><b>${esc(s.title)}</b><small>${c} chimes</small></span></button></li>`;
    }).join('') || `<li class="empty">${q ? 'No songs match that. Try fewer letters.' : 'Songs you add will show up here.<br><button class="btn primary" data-add>Import Music</button>'}</li>`;
    $('.songs').classList.toggle('long', list.length > 18);
  };
  draw();
  $('.search').oninput = e => { query = e.target.value; draw(); };
  $('.chips').onclick = e => {
    const c = e.target.closest('[data-c]'); if (!c) return;
    setPref('cat', c.dataset.c); query = $('.search').value = ''; draw(); $(`[data-c=${prefs.cat}]`).focus();
  };
  $('.songs').onclick = e => {
    if (e.target.closest('[data-add]')) return go('#/import');
    const b = e.target.closest('[data-id]'); if (b) go('#/song/' + encodeURIComponent(b.dataset.id));
  };
}
const bar = (title, backTo, extra = '') => `<header class="bar"><button class="icon back" aria-label="Back to ${backTo}">${I.back}</button><h1>${esc(title)}</h1>${extra}</header>`;
const stack = n => n.map((x, i) => i ? `<i>${x}</i>` : `<b>${x}</b>`).join('');

// ------------------------------------------------------------------- player
function playerScreen(song) {
  document.title = `${song.title} – Chimely`;
  const items = parse(song.text), full = notesOf(items);
  let ready = false, count = 0, i = 0, pages = [], page = 0, timer = 0, playing = false, due = 0, taps = null, lock = null, gone = false;
  const audible = () => prefs.sound && !prefs.along; // Play along stays quiet for the real chimes
  const shown = k => prefs.harmony ? full[k] : full[k].slice(0, 1);
  const beats = () => beatsOf({ beats: timings[song.id] }, full.length) || beatsOf(song, full.length);
  const sectionAt = []; let sec = '';
  for (const it of items) { if (it.sec) sec = it.sec; if (it.n) sectionAt.push(sec); }

  app.className = 'player';
  app.innerHTML = `${bar(song.title, 'songs', '<button class="icon text" id="opts">Options</button>')}
    <div class="seg"><button data-v="big">Big numbers</button><button data-v="all">Whole song</button></div>
    <div id="view" style="display:contents"></div><button class="rack" aria-label="Show the chimes needed"></button><div class="controls"></div>`;
  $('.back').onclick = () => go('#/songs');
  $('#opts').onclick = options;
  $('.seg').onclick = e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { setPref('view', v); build(); } };

  // First screen of every song: exactly which chimes to set out.
  function setup() {
    const need = tally(full, prefs.harmony), skip = NOTES.map((_, k) => k + 1).filter(n => !need.some(([c]) => c === n));
    const extra = chimesUsed(full).length > chimesUsed(full, false).length || full.some(n => n.length > 1);
    $('#view').innerHTML = `<section class="need"><h2>You need ${need.length === 1 ? 'this chime' : `these ${need.length} chimes`}</h2>
      <ul>${need.map(([n, c]) => `<li><b>${n}</b><small>${NOTES[n - 1]} · ${c} ${c === 1 ? 'hit' : 'hits'}</small></li>`).join('')}</ul>
      ${skip.length ? `<p>Not needed: ${skip.join(', ')}</p>` : ''}
      <div class="switches">${extra ? `<label class="toggle"><span>Harmony</span><input type="checkbox" id="sh" ${prefs.harmony ? 'checked' : ''}></label>` : ''}
        <label class="toggle"><span>Play along</span><input type="checkbox" id="sa" ${prefs.along ? 'checked' : ''}></label></div></section>`;
    if (extra) $('#sh').onchange = e => { setPref('harmony', e.target.checked); setup(); $('#sh').focus(); };
    $('#sa').onchange = e => { setPref('along', e.target.checked); setup(); $('#sa').focus(); };
    $('.controls').innerHTML = `<button class="btn primary wide" data-a="begin">${prefs.along ? 'Count me in' : 'Start song'}</button>`;
  }

  function build() {
    app.classList.toggle('setup', !ready);
    if (!ready) return setup();
    $$('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === prefs.view));
    if (prefs.view === 'big') {
      $('#view').innerHTML = `<button class="stage" aria-label="Next number"></button>`;
      $('.stage').onclick = tap;
    } else {
      // The paper's line endings are skipped here so the song can fill the screen.
      let k = 0, html = '';
      for (const it of items) {
        if (it.n) { html += `<button data-k="${k}">${stack(shown(k)).replace(/<\/?b>/g, '')}</button>`; k++; }
        else if (it.bar) html += '<span class="tick"></span>';
        else if (it.sec) html += `<h2>${esc(it.sec)}</h2>`;
      }
      $('#view').innerHTML = `<div class="sheet"><div class="row">${html}</div><div class="turn" hidden>
        <button class="btn" data-p="-1" aria-label="Previous page">${I.back}</button><span aria-live="polite"></span><button class="btn" data-p="1" aria-label="Next page">${I.go}</button></div></div>`;
      $('.sheet').onclick = e => {
        const p = e.target.closest('[data-p]');
        if (p) { page = Math.min(pages.length - 1, Math.max(0, page + +p.dataset.p)); return showPage(); }
        const b = e.target.closest('[data-k]'); if (!b) return;
        if (taps) return tap();
        stop(); i = +b.dataset.k; if (audible()) strike(shown(i)); draw();
      };
    }
    $('.rack').innerHTML = `<p>Chimes needed, and times hit</p>` + tally(full, prefs.harmony).map(([n, c]) => `<span data-n="${n}" aria-label="Chime ${n}, ${c} ${c === 1 ? 'time' : 'times'}"><b>${n}</b><small>×${c}</small></span>`).join('');
    draw();
    fit();
  }

  // Use the biggest numbers that show the whole song at once. Below a readable
  // size, split it into pages instead; they turn by themselves as the song plays.
  function fit() {
    const box = $('.sheet'), row = $('.row'), turn = $('.turn'); if (!row) return;
    const kids = [...row.children], size = px => row.style.setProperty('--fs', px + 'px');
    kids.forEach(x => { x.hidden = false; }); turn.hidden = true;
    const space = () => { const c = getComputedStyle(box); return box.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) - (turn.hidden ? 0 : turn.offsetHeight); };
    let px = 34; size(px);
    while (row.offsetHeight > space() && px > 20) size(--px);
    pages = [0];
    if (row.offsetHeight > space()) {
      turn.hidden = false; size(px = 22);
      const room = space(), at = kids.map(x => [x.offsetTop, x.offsetTop + x.offsetHeight]);
      let top = at[0][0], rowStart = 0;
      kids.forEach((x, k) => {
        if (k && at[k][0] >= Math.max(...at.slice(rowStart, k).map(a => a[1]))) rowStart = k;
        if (at[k][1] - top > room && rowStart > pages.at(-1)) {
          // Keep a heading with the numbers under it.
          pages.push(kids[rowStart - 1].tagName === 'H2' ? rowStart - 1 : rowStart); top = at[pages.at(-1)][0];
        }
      });
    }
    follow();
  }
  // Show the page that holds the current number.
  function follow() {
    const kids = [...$('.row').children], cur = kids.findIndex(x => +x.dataset.k === i);
    page = cur < 0 ? pages.length - 1 : pages.findLastIndex(p => p <= cur); showPage();
  }
  function showPage() {
    const kids = [...$('.row').children], from = pages[page], to = pages[page + 1] ?? kids.length;
    kids.forEach((x, k) => { x.hidden = k < from || k >= to; });
    if (pages.length < 2) return;
    const ahead = kids.slice(to).filter(x => x.dataset.k).slice(0, 3).map(x => shown(+x.dataset.k).join('/'));
    $('.turn span').innerHTML = `Page ${page + 1} of ${pages.length}${ahead.length ? `<small>Next up: ${ahead.join(', ')}</small>` : ''}`;
    $('[data-p="-1"]').disabled = !page; $('[data-p="1"]').disabled = page === pages.length - 1;
  }

  const nextUp = from => `<span class="next">${[0, 1, 2, 3].map(d => i + from + d).filter(k => k < full.length).map(k => `<span>${stack(shown(k)).replace(/<\/?b>/g, '')}</span>`).join('')}</span>`;
  function draw(pop) {
    if (!ready) return;
    const end = i >= full.length, now = end ? [] : shown(i);
    if (prefs.view === 'big') {
      const s = $('.stage');
      s.setAttribute('aria-label', count ? `Starting in ${count}. Tap to stop.` : end ? 'Play again' : `Now ${now.join(' and ')}. Tap for the next number.`);
      s.innerHTML = count ? `<span class="where">Get ready</span><span class="now count pop"><b>${count}</b></span>${nextUp(0)}` : end ? `<span class="done">The end!<small class="hint">Tap to start over</small></span>` : `
        <span class="where">${sectionAt[i] ? esc(sectionAt[i]) + ' · ' : ''}${i + 1} of ${full.length}</span>
        <span class="now ${pop ? 'pop' : ''} ${now.length > 2 ? 'three' : ''}">${stack(now)}</span>
        ${nextUp(1)}`;
    } else {
      for (const b of $$('.row button')) {
        const k = +b.dataset.k; b.classList.toggle('past', k < i);
        if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
      if (pages.length) follow();
      $('.badge')?.remove();
      if (count) $('.sheet').insertAdjacentHTML('beforeend', `<div class="badge" role="status">${count}</div>`);
    }
    $$('.rack span').forEach(s => { const n = +s.dataset.n; s.className = now[0] === n ? 'on' : now.includes(n) ? 'on2' : ''; });
    $('.controls').innerHTML = taps
      ? `<button class="btn wide" data-a="cancel">Stop without saving</button>`
      : `<button class="btn" data-a="prev" ${i ? '' : 'disabled'}>Back</button>
         <button class="btn primary" data-a="play">${playing ? I.pause + ' Pause' : I.play + (end ? ' Play again' : prefs.along ? ' Play along' : ' Listen')}</button>
         <button class="btn" data-a="${end ? 'restart' : 'next'}">${end ? 'Start' : 'Next'}</button>`;
  }
  $('.controls').onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'begin') { ready = true; build(); if (prefs.along) start(); return $('[data-a=play]').focus({ preventScroll: true }); }
    if (a === 'play') { if (playing) { stop(); draw(); } else start(); }
    else if (a === 'next') tap();
    else if (a === 'prev') { stop(); i = Math.max(0, i - 1); draw(); }
    else if (a === 'restart') { i = 0; draw(); }
    else if (a === 'cancel') { taps = null; i = 0; draw(); toast('Timing not changed.'); }
    $(`.controls [data-a="${a}"]:not(:disabled)`)?.focus({ preventScroll: true });
  };

  $('.rack').onclick = () => { if (!taps) { stop(); ready = false; build(); } };

  // Tapping means "I hit this one": it sounds, then the next number comes up.
  function tap() {
    if (playing) { stop(); return draw(); }
    if (i >= full.length) { i = 0; return draw(); }
    if (audible() || taps) strike(shown(i));
    if (taps) taps.push(performance.now());
    i++;
    if (taps && i >= full.length) finishTiming();
    draw(true);
  }

  function start() {
    wake();
    if (i >= full.length) i = 0;
    playing = true;
    if (prefs.along) { count = 3; countIn(); } else begin();
  }
  function begin() { due = performance.now(); step(); }
  const beatMs = () => { const b = beats(); return 60000 / ((b && timings[song.id] ? 100 : song.bpm || (b ? 110 : 100)) * prefs.speed); };
  // 3, 2, 1 in time with the song. Fast songs count every other beat.
  function countIn() {
    if (gone || !playing) return;
    draw(true);
    let ms = beatMs(); while (ms < 600) ms *= 2; ms = Math.min(ms, 1200);
    timer = setTimeout(() => { if (--count) countIn(); else begin(); }, ms);
  }
  function step() {
    if (gone || !playing) return;
    if (i >= full.length) { stop(); return draw(); }
    if (audible()) strike(shown(i));
    draw(true);
    const b = beats(), ms = beatMs() * (b ? b[i] : 1);
    due += ms;
    if (due < performance.now()) due = performance.now() + ms; // phone was asleep
    timer = setTimeout(() => { i++; step(); }, due - performance.now());
  }
  function stop() { playing = false; count = 0; clearTimeout(timer); }

  function finishTiming() {
    const gaps = taps.slice(1).map((t, k) => (t - taps[k]) / 600); // saved as beats at 100 per minute
    gaps.push(gaps.length ? Math.max(...gaps.slice(-4)) : 1);
    taps = null; i = 0;
    if (saveTimings(song.id, gaps.map(g => Math.round(Math.max(g, .05) * 1000) / 1000))) { setPref('speed', 1); toast(prefs.along ? 'Timing saved.' : 'Timing saved. Tap Listen to hear it.'); }
  }

  function options() {
    stop(); draw();
    const d = dialog(`<h2>Options</h2>
      <label class="toggle"><span>Play along<small>Counts 3, 2, 1, then the numbers move by themselves with no sound</small></span><input type="checkbox" id="al" ${prefs.along ? 'checked' : ''}></label>
      <label class="toggle"><span>Harmony numbers<small>Show the second row of numbers</small></span><input type="checkbox" id="h" ${prefs.harmony ? 'checked' : ''}></label>
      <label class="toggle"><span>Chime sounds<small>Heard when you tap or listen</small></span><input type="checkbox" id="s" ${prefs.sound ? 'checked' : ''}></label>
      <div class="speed"><button class="btn" data-d="-1" aria-label="Slower">−</button><span id="sp"></span><button class="btn" data-d="1" aria-label="Faster">+</button></div>
      <button class="btn" id="t">Tap in the timing</button>
      <p class="hint">Tap along once at the right rhythm and the app will copy you.</p>
      ${timings[song.id] ? '<button class="btn" id="tr">Remove my timing</button>' : ''}
      <button class="btn" id="e">Fix or change numbers</button>
      ${mine[song.id] ? `<button class="btn" id="x">${builtIn(song.id) ? 'Put back the original' : 'Delete this song'}</button>` : ''}
      <button class="btn primary" data-close>Done</button>`);
    const sp = () => { $('#sp', d).textContent = `Speed ${Math.round(prefs.speed * 100)}%`; };
    sp();
    $('#al', d).onchange = e => { setPref('along', e.target.checked); build(); };
    $('#h', d).onchange = e => { setPref('harmony', e.target.checked); build(); };
    $('#s', d).onchange = e => setPref('sound', e.target.checked);
    $$('[data-d]', d).forEach(b => b.onclick = () => { setPref('speed', Math.min(2, Math.max(.4, Math.round((prefs.speed + b.dataset.d * .1) * 10) / 10))); sp(); });
    $('#t', d).onclick = () => { d.close(); if (prefs.view !== 'big') { setPref('view', 'big'); } ready = true; i = 0; taps = []; build(); toast('Tap the big number in rhythm, all the way through.'); };
    if ($('#tr', d)) $('#tr', d).onclick = () => { if (saveTimings(song.id, null)) { d.close(); toast('Timing removed.'); } };
    $('#e', d).onclick = () => go('#/edit/' + encodeURIComponent(song.id));
    if ($('#x', d)) $('#x', d).onclick = e => {
      if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = builtIn(song.id) ? 'Tap again to undo your changes' : 'Tap again to delete it for good'; return; }
      const next = { ...mine }; delete next[song.id];
      if (!store.set('songs', next)) return;
      mine = next; saveTimings(song.id, null);
      if (builtIn(song.id)) route(); else go('#/songs');
    };
  }

  // Keep the screen lit while a song is open.
  const stayAwake = async () => {
    if (document.visibilityState !== 'visible') { stop(); if (!gone) draw(); return; }
    try { const l = await navigator.wakeLock?.request('screen'); if (gone) l?.release(); else lock = l; } catch {}
  };
  let width = 0, height = 0;
  const sizes = new ResizeObserver(() => {
    if (innerWidth === width && innerHeight === height) return;
    width = innerWidth; height = innerHeight; fit();
  });
  const keys = e => {
    if (document.querySelector('dialog[open]')) return;
    if (!ready) return;
    if (e.key === 'ArrowRight') tap();
    else if (e.key === 'ArrowLeft' && !taps) { stop(); i = Math.max(0, i - 1); draw(); }
  };
  document.addEventListener('visibilitychange', stayAwake); document.addEventListener('keydown', keys);
  leave = () => { gone = true; stop(); sizes.disconnect(); lock?.release().catch(() => {}); document.removeEventListener('visibilitychange', stayAwake); document.removeEventListener('keydown', keys); };
  build(); sizes.observe(app); document.fonts?.ready.then(() => { if (!gone) fit(); }); stayAwake();
}

function dialog(html) {
  const d = document.createElement('dialog');
  d.innerHTML = `<div class="dlg">${html}</div>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  d.showModal();
  return d;
}

// ------------------------------------------------------------------- import
let refPhoto = null; // object URL of the sheet being copied
function importScreen() {
  document.title = 'Import Music – Chimely';
  app.innerHTML = `${bar('Import Music', 'Home')}<div class="page"><h2>Add a song</h2>
    <div class="ways">
      <button class="way" id="type">${I.keys}<span><b>Type the numbers</b><span>Tap them in on a chime keypad</span></span></button>
      <button class="way" id="photo">${I.photo}<span><b>Copy from a photo</b><span>See the sheet while you tap in the numbers</span></span></button>
      <button class="way" id="file">${I.note}<span><b>Open a music file</b><span>Turns MIDI or MusicXML files into chime numbers</span></span></button>
    </div>
    <div class="backup"><h2>Backup</h2><p class="hint">Your added songs and changes live only on this phone. Save a copy to keep them safe.</p>
      <div class="two"><button class="btn" id="save">Save a copy</button><button class="btn" id="load">Restore</button></div></div>
    <input type="file" id="fp" accept="image/*" hidden><input type="file" id="fm" hidden><input type="file" id="fb" hidden></div>`;
  $('.back').onclick = () => go('#/');
  $('#type').onclick = () => { setRef(null); go('#/edit'); };
  $('#photo').onclick = () => $('#fp').click();
  $('#file').onclick = () => $('#fm').click();
  $('#load').onclick = () => $('#fb').click();
  $('#fp').onchange = e => { const f = e.target.files[0]; if (f) { setRef(URL.createObjectURL(f)); go('#/edit'); } };
  $('#fm').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { reviewFile(await readSongFile(f)); }
    catch (err) { console.warn(err); toast('That file could not be read. Try one ending in .mid, .musicxml or .mxl.'); }
  };
  $('#save').onclick = async () => {
    const name = 'chimely-backup.json';
    const file = new File([JSON.stringify({ app: 'chimely', songs: mine, timings }, null, 1)], name, { type: 'application/json' });
    if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch {} return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('#fb').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = JSON.parse(await f.text()); if (data.app !== 'chimely') throw 0;
      const songs = {}, times = {};
      for (const [id, s] of Object.entries(data.songs || {})) if (typeof s?.title === 'string' && typeof s.text === 'string' && notesOf(parse(s.text)).length)
        songs[id] = { id, title: s.title, text: s.text, cat: CATEGORIES.some(c => c[0] === s.cat) ? s.cat : 'mine', bpm: +s.bpm || undefined, beats: s.beats };
      for (const [id, b] of Object.entries(data.timings || {})) if (Array.isArray(b) && b.every(x => x > 0)) times[id] = b;
      const m = { ...mine, ...songs }, t = { ...timings, ...times };
      if (store.set('songs', m) && store.set('timings', t)) { mine = m; timings = t; toast(`Restored. Songs brought back: ${Object.keys(songs).length}.`); }
    } catch { toast('That is not a Chimely backup file.'); }
  };
}
function setRef(url) { if (refPhoto) URL.revokeObjectURL(refPhoto); refPhoto = url; }
const newId = () => 'my-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function reviewFile({ title, parts }) {
  // The part whose notes sit highest is usually the tune.
  const avg = p => p.notes.reduce((a, n) => a + n.p, 0) / p.notes.length;
  let pick = parts.indexOf([...parts].sort((a, b) => avg(b) - avg(a))[0]), fit;
  const d = dialog(`<h2>Add this song</h2>
    <label class="field">Song name<input id="n" value="${esc(title)}" autocomplete="off"></label>
    ${parts.length > 1 ? `<label class="field">Which part is the tune?<select id="p">${parts.map((p, k) => `<option value="${k}" ${k === pick ? 'selected' : ''}>${esc(p.name || 'Part ' + (k + 1))} (${p.notes.length} notes)</option>`).join('')}</select></label>` : ''}
    <label class="toggle"><span>Add harmony<small>Up to two extra chimes at a time</small></span><input type="checkbox" id="h"></label>
    <p id="info" class="hint" aria-live="polite"></p>
    <div class="two"><button class="btn" id="l"></button><button class="btn primary" id="ok">Save song</button></div>
    <button class="btn" data-close>Cancel</button>`);
  let timer = 0, on = false;
  const stop = () => { on = false; clearTimeout(timer); $('#l', d).innerHTML = I.play + ' Listen'; };
  const refit = () => {
    stop(); fit = fitToChimes(parts[pick].notes, $('#h', d).checked);
    $('#info', d).textContent = `${fit.count} notes. ` + (fit.moved ? `${fit.moved} were too high or low for the chimes, so they moved by an octave. Listen to check it still sounds right.` : 'Everything fits the chimes.');
  };
  refit();
  if ($('#p', d)) $('#p', d).onchange = e => { pick = +e.target.value; refit(); };
  $('#h', d).onchange = refit;
  $('#l', d).onclick = () => {
    if (on) return stop();
    on = true; $('#l', d).innerHTML = I.pause + ' Stop';
    const notes = notesOf(parse(fit.text)); let k = 0;
    const step = () => { if (!on || k >= notes.length) return stop(); strike(notes[k]); timer = setTimeout(step, fit.beats[k++] * 60000 / 110); };
    step();
  };
  $('#ok', d).onclick = () => {
    const song = { id: newId(), title: $('#n', d).value.trim() || 'My song', cat: 'mine', bpm: 110, text: fit.text, beats: fit.beats };
    if (saveSong(song)) { setPref('cat', 'mine'); go('#/song/' + song.id); }
  };
  d.addEventListener('close', () => { on = false; clearTimeout(timer); });
}

// ------------------------------------------------------------------- editor
function editorScreen(song) {
  document.title = `${song ? 'Change numbers' : 'New song'} – Chimely`;
  let items = song ? parse(song.text) : [], cur = items.length - 1, together = false, past = [], dirty = false;
  const photo = song ? null : refPhoto;
  app.className = 'editor';
  app.innerHTML = `${bar(song ? 'Change numbers' : 'New song', 'the last screen', '<button class="icon text" id="save">Save</button>')}
    <input class="title" aria-label="Song name" placeholder="Song name" autocomplete="off" value="${esc(song?.title || '')}">
    ${photo ? `<div class="ref" tabindex="0" aria-label="Your photo. Scroll to move around."><img alt="Your sheet music" src="${photo}"></div>` : ''}
    <div class="paper"></div>
    <div class="pad">${NOTES.map((n, k) => `<button class="key" data-n="${k + 1}">${k + 1}<small>${n}</small></button>`).join('')}
      <button class="key fn w2" data-f="del">Delete</button>
      <button class="key fn w2" data-f="with" aria-pressed="false">Add below</button><button class="key fn w2" data-f="line">New line</button>
      <button class="key fn w2" data-f="sec">Chorus</button><button class="key fn" data-f="undo">Undo</button></div>`;
  const change = fn => { past.push([structuredClone(items), cur]); if (past.length > 100) past.shift(); fn(); dirty = true; draw(); };
  const setWith = v => { together = v; $('[data-f=with]').setAttribute('aria-pressed', v); };
  function draw() {
    let html = '<div class="row">';
    items.forEach((it, k) => {
      const sel = k === cur ? 'sel' : '';
      if (it.n) html += `<button class="${sel}" data-k="${k}" aria-label="${it.n.join(' and ')}">${stack(it.n).replace(/<\/?b>/g, '')}</button>`;
      else if (it.bar) html += `<button class="mark ${sel}" data-k="${k}" aria-label="Phrase mark">|</button>`;
      else if (it.line) html += `<button class="mark ${sel}" data-k="${k}" aria-label="Line break">↵</button></div><div class="row">`;
      else html += `</div><div class="row"><button class="mark ${sel}" data-k="${k}">${esc(it.sec)}</button></div><div class="row">`;
    });
    $('.paper').innerHTML = items.length ? html.replace(/<div class="row"><\/div>/g, '') + '</div>'
      : `<div class="empty">Tap the chime numbers below, in order.<br>Use “Add below” for two chimes hit together.<br><button class="btn" id="paste">Paste numbers instead</button></div>`;
    if ($('#paste')) $('#paste').onclick = paste;
    $('.paper .sel')?.scrollIntoView({ block: 'nearest' });
    $('[data-f=undo]').disabled = !past.length;
  }
  $('.paper').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { cur = +b.dataset.k; setWith(false); draw(); } };
  $('.pad').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.n) {
      const n = +b.dataset.n;
      if (prefs.sound) strike([n]);
      if (together && items[cur]?.n) {
        const at = items[cur].n;
        if (at.includes(n)) toast(`${n} is already there.`);
        else if (at.length > 2) toast('Three chimes at once is the most.');
        else change(() => { items[cur] = { n: [...at, n] }; });
        return setWith(false);
      }
      return change(() => { items.splice(++cur, 0, { n: [n] }); });
    }
    const f = b.dataset.f;
    if (f === 'with') { if (items[cur]?.n) setWith(!together); else toast('Tap a number first.'); }
    if (f === 'del' && items[cur]) change(() => { items.splice(cur, 1); cur = Math.max(cur - 1, items.length ? 0 : -1); });
    if (f === 'line' && items[cur]?.n) change(() => { items.splice(++cur, 0, { line: true }); });
    if (f === 'sec') change(() => { if (items[cur]?.line) items.splice(cur--, 1); items.splice(++cur, 0, { sec: 'Chorus' }); });
    if (f === 'undo' && past.length) { [items, cur] = past.pop(); draw(); }
    if (f !== 'with') setWith(false);
  };
  function paste() {
    const d = dialog(`<h2>Paste numbers</h2><label class="field">Numbers or note letters<textarea id="tx" rows="7" placeholder="10--12--14/5"></textarea></label>
      <p class="hint">Use a slash for chimes hit together, like 12/8.</p><button class="btn primary" id="use">Use these</button><button class="btn" data-close>Cancel</button>`);
    $('#use', d).onclick = () => {
      const got = parseLoose($('#tx', d).value);
      if (!got.length) return toast(`No chime numbers from 1 to ${COUNT} in there.`);
      change(() => { items = got; cur = got.length - 1; }); d.close();
    };
  }
  $('#save').onclick = () => {
    const text = serialize(items), title = $('.title').value.trim(), clean = notesOf(parse(text));
    if (!clean.length) return toast('Add some numbers first.');
    if (!title) { $('.title').focus(); return toast('Give the song a name first.'); }
    const base = song || { id: newId(), cat: 'mine' };
    if (!saveSong({ ...base, title, text })) return;
    dirty = false; if (!song) { setPref('cat', 'mine'); setRef(null); }
    location.replace('#/song/' + encodeURIComponent(base.id));
  };
  $('.title').oninput = () => { dirty = true; };
  $('.back').onclick = () => {
    const out = () => go(song ? '#/song/' + encodeURIComponent(song.id) : '#/import');
    if (!dirty) return out();
    const d = dialog(`<h2>Leave without saving?</h2><p>Your changes to this song will be lost.</p><button class="btn primary" data-close>Keep working</button><button class="btn" id="lv">Leave</button>`);
    $('#lv', d).onclick = out;
  };
  const warn = e => { if (dirty) e.preventDefault(); };
  addEventListener('beforeunload', warn); leave = () => removeEventListener('beforeunload', warn);
  draw();
}

route();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
