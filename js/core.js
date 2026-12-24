// Chime numbers <-> notes, and the plain-text song format.
export const NOTES = ['B♭', 'B', 'C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B', 'C', 'C♯', 'D', 'E♭', 'E'];
export const COUNT = NOTES.length;
export const LOWEST_MIDI = 70; // chime 1 = B flat 4
export const noteName = n => NOTES[n - 1];
export const freq = n => 440 * 2 ** ((LOWEST_MIDI + n - 1 - 69) / 12);

const okChime = n => Number.isInteger(n) && n >= 1 && n <= COUNT;

// text -> flat items: {n:[12,8]} | {bar:true} | {line:true} | {sec:'Chorus'}
export function parse(text) {
  const items = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const row = raw.trim();
    if (!row) continue;
    const last = items[items.length - 1];
    if (last && !last.sec && !last.line) items.push({ line: true });
    const sec = row.match(/^\[(.+)\]$/) || row.match(/^(chorus|verse(?: \d+)?|bridge)$/i);
    if (sec) {
      if (items.at(-1)?.line) items.pop();
      items.push({ sec: sec[1][0].toUpperCase() + sec[1].slice(1).toLowerCase() });
      continue;
    }
    for (const t of row.match(/\d+(?:\s*\/\s*\d+)*|\|/g) || []) {
      if (t === '|') { if (items.at(-1)?.n) items.push({ bar: true }); continue; }
      const n = [...new Set(t.split('/').map(Number))].filter(okChime);
      if (n.length) items.push({ n });
    }
  }
  while (items.length && !items.at(-1).n) items.pop();
  return items;
}

export function serialize(items) {
  let out = '';
  for (const it of items) {
    if (it.line) out = out.trimEnd() + '\n';
    else if (it.sec) out = (out.trimEnd() + `\n[${it.sec}]\n`).trimStart();
    else out += (it.bar ? '|' : it.n.join('/')) + ' ';
  }
  return out.trim();
}

export const notesOf = items => items.filter(i => i.n).map(i => i.n);

export function beatsOf(song, count) {
  const b = typeof song.beats === 'string' ? song.beats.trim().split(/\s+/).map(Number) : song.beats;
  return Array.isArray(b) && b.length === count && b.every(x => x > 0) ? b : null;
}

export function chimesUsed(notes, harmony = true) {
  return [...new Set(notes.flatMap(n => harmony ? n : n.slice(0, 1)))].sort((a, b) => a - b);
}

// How many times each chime is hit: [[chime, count], ...] from low to high.
export function tally(notes, harmony = true) {
  return chimesUsed(notes, harmony).map(c => [c, notes.filter(n => harmony ? n.includes(c) : n[0] === c).length]);
}

// Pasted text may use letters (C D E) as on the bell song sheet.
export function parseLoose(text) {
  if (/\d/.test(text)) return parse(text.replace(/[–—]/g, '-'));
  const map = { C: 3, D: 5, E: 7, F: 8, G: 10, A: 12, B: 14 };
  return parse(text.split('\n').map(l => (l.match(/\b[A-Ga-g]\b/g) || []).map(c => map[c.toUpperCase()]).join(' ')).join('\n'));
}
