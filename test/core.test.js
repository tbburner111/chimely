import test from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY, CATEGORIES } from '../js/songs.js';
import { parse, serialize, notesOf, beatsOf, parseLoose, chimesUsed, tally, freq, noteName } from '../js/core.js';
import { readMidi, fitToChimes } from '../js/files.js';

test('library is well formed', () => {
  assert.equal(new Set(LIBRARY.map(s => s.id)).size, LIBRARY.length);
  for (const s of LIBRARY) {
    const items = parse(s.text), notes = notesOf(items);
    const tokens = s.text.replace(/\[.*\]/g, '').match(/[\d/]+/g).filter(t => /\d/.test(t));
    assert.equal(notes.length, tokens.length, s.title);
    notes.forEach((n, i) => assert.equal(n.join('/'), tokens[i], s.title));
    assert.ok(CATEGORIES.some(c => c[0] === s.cat));
    if (s.beats) assert.ok(beatsOf(s, notes.length), `${s.title}: ${s.beats.trim().split(/\s+/).length} beats for ${notes.length} notes`);
    assert.deepEqual(parse(serialize(items)), items, s.title);
  }
});
test('pencilled chime lists on the sheets match', () => {
  const used = id => chimesUsed(notesOf(parse(LIBRARY.find(s => s.id === id).text)), false);
  assert.deepEqual(used('jingle-bells'), [5, 7, 9, 10, 12, 14, 15, 17, 19]);
  assert.deepEqual(used('first-noel'), [5, 7, 9, 10, 12, 14, 16, 17]);
});
test('tally counts every hit', () => {
  const notes = [[12, 8], [8], [12]];
  assert.deepEqual(tally(notes), [[8, 2], [12, 2]]);
  assert.deepEqual(tally(notes, false), [[8, 1], [12, 2]]);
});
test('note chart', () => {
  assert.equal(noteName(1), 'B♭'); assert.equal(noteName(19), 'E');
  assert.ok(Math.abs(freq(12) - 880) < 1e-6);
});
test('pasted text', () => {
  assert.deepEqual(notesOf(parseLoose('10--12—7')), [[10], [12], [7]]);
  assert.deepEqual(notesOf(parseLoose('E D C D')), [[7], [5], [3], [5]]);
  assert.deepEqual(notesOf(parse('99 0 5')), [[5]]);
});
test('midi import with running status, then transposed to fit', () => {
  const trk = [0, 0x90, 48, 90, 96, 48, 0, 0, 50, 90, 96, 50, 0, 0, 52, 90, 0, 48, 90, 0x81, 0x40, 52, 0, 0, 48, 0, 0, 0xff, 0x2f, 0];
  const b = [77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, trk.length, ...trk];
  const parts = readMidi(new Uint8Array(b).buffer);
  assert.deepEqual(parts[0].notes.map(n => n.p), [48, 50, 52, 48]);
  const r = fitToChimes(parts[0].notes, false);
  assert.equal(r.text, '3 5 7'); assert.deepEqual(r.beats, [1, 1, 2]); assert.equal(r.moved, 0);
  assert.equal(fitToChimes(parts[0].notes, true).text, '3 5 7/3');
});
