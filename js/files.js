// Reads MIDI and MusicXML (.musicxml/.xml/.mxl) and fits the tune to the chimes.
import { COUNT, LOWEST_MIDI } from './core.js';

// Both readers return [{name, notes:[{t, d, p}]}] with t/d in quarter-note beats.
export function readMidi(buf) {
  const v = new DataView(buf); let p = 0;
  const u8 = () => v.getUint8(p++);
  const str = n => { let s = ''; while (n--) s += String.fromCharCode(u8()); return s; };
  const vlq = () => { let x = 0, b; do { b = u8(); x = x * 128 + (b & 127); } while (b & 128); return x; };
  if (str(4) !== 'MThd') throw new Error('not midi');
  const hlen = v.getUint32(p); p += 4;
  const ntr = v.getUint16(p + 2), div = v.getUint16(p + 4); p += hlen;
  const perBeat = div & 0x8000 ? 480 : div;
  const parts = [];
  for (let k = 0; k < ntr && p + 8 <= v.byteLength; k++) {
    const id = str(4), end = v.getUint32(p) + p + 4; p += 4;
    if (id !== 'MTrk') { p = end; continue; }
    let t = 0, status = 0, name = '';
    const open = {}, chans = {};
    while (p < end) {
      t += vlq();
      if (v.getUint8(p) & 128) status = u8();
      const type = status >> 4, ch = status & 15;
      if (status === 0xff) {
        const m = u8(), n = vlq();
        if (m === 3) name = str(n); else p += n;
        if (m === 0x2f) break;
      } else if (status === 0xf0 || status === 0xf7) p += vlq();
      else {
        const a = u8(), b = type === 12 || type === 13 ? 0 : u8();
        if (ch === 9) continue; // drums
        const key = ch * 128 + a;
        if (type === 9 && b) {
          const note = { t: t / perBeat, d: 1, p: a };
          (chans[ch] ||= []).push(note); (open[key] ||= []).push(note);
        } else if (type === 8 || type === 9) {
          const note = open[key]?.shift(); if (note) note.d = Math.max(t / perBeat - note.t, 0.05);
        }
      }
    }
    p = end;
    const cs = Object.keys(chans);
    for (const c of cs) parts.push({ name: name.trim() + (cs.length > 1 ? ` ${+c + 1}` : ''), notes: chans[c] });
  }
  return parts;
}

export function readMusicXml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('score-partwise')) throw new Error('not musicxml');
  const num = (el, sel) => { const x = el.querySelector(sel); return x ? +x.textContent : 0; };
  const step = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const out = [];
  for (const part of doc.querySelectorAll('score-partwise > part')) {
    const label = [...doc.querySelectorAll('score-part')].find(s => s.getAttribute('id') === part.getAttribute('id'))?.querySelector('part-name')?.textContent || '';
    const staves = {}; let t = 0, div = 1, transpose = 0;
    for (const measure of part.children) {
      let start = t; let max = t;
      for (const el of measure.children) {
        if (el.tagName === 'attributes') {
          div = num(el, 'divisions') || div;
          if (el.querySelector('transpose')) transpose = num(el, 'transpose > chromatic') + 12 * num(el, 'transpose > octave-change');
        } else if (el.tagName === 'backup') t -= num(el, 'duration') / div;
        else if (el.tagName === 'forward') t += num(el, 'duration') / div;
        else if (el.tagName === 'note') {
          if (el.querySelector('grace')) continue;
          const d = num(el, 'duration') / div, chord = !!el.querySelector('chord');
          if (!chord) { start = t; t += d; }
          const pitch = el.querySelector('pitch');
          if (pitch) {
            const p = 12 * (num(pitch, 'octave') + 1) + step[pitch.querySelector('step').textContent] + num(pitch, 'alter') + transpose;
            const list = staves[el.querySelector('staff')?.textContent || '1'] ||= [];
            const held = [...el.querySelectorAll('tie')].some(x => x.getAttribute('type') === 'stop')
              && list.findLast(n => n.p === p && Math.abs(n.t + n.d - start) < 0.01);
            if (held) held.d += d; else list.push({ t: start, d, p });
          }
        }
        max = Math.max(max, t);
      }
      t = max;
    }
    const ks = Object.keys(staves).sort();
    for (const k of ks) out.push({ name: label.trim() + (ks.length > 1 ? (k === '1' ? ' (top line)' : ' (lower line)') : ''), notes: staves[k] });
  }
  return { title: (doc.querySelector('work-title, movement-title')?.textContent || '').trim(), parts: out };
}

// .mxl is a zip holding one MusicXML file.
export async function unzipMxl(buf) {
  const v = new DataView(buf), dec = new TextDecoder();
  let e = v.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not zip');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--;) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nl));
    p += 46 + nl + xl + cl;
    if (name.startsWith('META-INF') || !/\.(musicxml|xml)$/i.test(name)) continue;
    const data = new Uint8Array(buf, off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), size);
    if (!method) return dec.decode(data);
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
  throw new Error('no score inside');
}

export async function readSongFile(file) {
  const buf = await file.arrayBuffer(), head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  const magic = String.fromCharCode(...head);
  let title = '', parts;
  if (magic === 'MThd') parts = readMidi(buf);
  else {
    const xml = magic.startsWith('PK') ? await unzipMxl(buf)
      : new TextDecoder(head[0] === 0xff ? 'utf-16le' : head[0] === 0xfe ? 'utf-16be' : 'utf-8').decode(buf);
    ({ title, parts } = readMusicXml(xml));
  }
  parts = parts.filter(p => p.notes.length > 2);
  if (!parts.length) throw new Error('no notes');
  return { title: title || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), parts };
}

// Move the tune into the 19 chimes, keeping its shape. Notes that still do not fit move by octaves.
export function fitToChimes(notes, harmony) {
  const groups = [];
  for (const n of [...notes].sort((a, b) => a.t - b.t || b.p - a.p)) {
    const g = groups.at(-1);
    if (g && n.t - g.t < 0.06) g.ps.push(n.p); else groups.push({ t: n.t, d: n.d, ps: [n.p] });
  }
  groups.forEach(g => g.ps.sort((a, b) => b - a));
  const lo = LOWEST_MIDI, hi = lo + COUNT - 1;
  const fits = p => p >= lo && p <= hi;
  let best = null;
  for (let s = -72; s <= 72; s++) {
    const out = groups.filter(g => !fits(g.ps[0] + s)).length;
    const lost = harmony ? groups.reduce((a, g) => a + g.ps.slice(1).filter(p => !fits(p + s)).length, 0) : 0;
    const cost = out * 1000 + lost * 10 + (s % 12 ? 2 : 0) + Math.abs(s) / 100;
    if (!best || cost < best.cost) best = { s, out, cost };
  }
  const fold = p => { while (p < lo) p += 12; while (p > hi) p -= 12; return p; };
  const chimes = groups.map(g => {
    const top = fold(g.ps[0] + best.s) - lo + 1;
    const rest = harmony ? g.ps.slice(1).map(p => p + best.s).filter(fits).map(p => p - lo + 1).filter(n => n < top).slice(0, 2) : [];
    return [...new Set([top, ...rest])];
  });
  const beats = groups.map((g, i) => Math.max(0.1, Math.round((i + 1 < groups.length ? groups[i + 1].t - g.t : Math.max(g.d, 1)) * 100) / 100));
  const rows = [];
  for (let i = 0; i < chimes.length; i += 12) rows.push(chimes.slice(i, i + 12).map(c => c.join('/')).join(' '));
  return { text: rows.join('\n'), beats, moved: best.out, shift: best.s, count: chimes.length };
}
