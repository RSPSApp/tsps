// Moves the note files in docs/progress/notes/ into their items' devNotes and parity blocks. See docs/progress/README.md.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { assertExactKeys, assertIsoDate, assertSafeStrings, readJsonStrict, validateLedger } from './check-parity-ledger.mjs';

// Lower case only, so two names can't differ by case alone (Windows and macOS can't hold both).
const FILE_NAME_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.json$/;
const FIELDS = new Set(['item', 'note', 'implementedIn', 'parity']);
const ASPECT_FIELDS = ['id', 'name', 'state', 'audit', 'rsprox', 'notes', 'uncovered', 'removeUncovered'];
// A note only moves an aspect up. known-divergence and stale are judgements, made in the block itself.
const STATE_RANK = new Map([
  ['unimplemented', 0],
  ['unverified', 1],
  ['cache-verified', 2],
  ['wiki-verified', 2],
  ['rsprox-partial', 3],
  ['rsprox-full', 4],
]);
const OTHER_LOCAL_PATH_RE = /(?:^|[\s"'`(=:])\/(?:tmp|var|mnt|root|opt|private)\//;

function assertRepoPath(value, label) {
  const valid = typeof value === 'string'
    && value.trim() === value
    && !/[\\:]/.test(value)
    && value.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..');
  assert.ok(valid, `${label}: expected a repository-relative path, got ${JSON.stringify(value)}`);
}

/** Adds a recording, or what it newly shows when the aspect already has it. */
function mergeRecording(aspect, recording, label) {
  const known = aspect.rsprox.find(entry => entry.id === recording?.id);
  if (!known) {
    aspect.rsprox.push(recording);
    return;
  }
  const { covered, excerptRef, ...facts } = recording;
  const { covered: knownCovered, excerptRef: knownExcerptRef, ...knownFacts } = known;
  for (const key of new Set([...Object.keys(knownFacts), ...Object.keys(facts)])) {
    assert.ok(facts[key] === knownFacts[key], `${label}: recording ${known.id} is already listed with ${key} ${JSON.stringify(knownFacts[key])}, not ${JSON.stringify(facts[key])}`);
  }
  assert.ok(Array.isArray(covered) && covered.length > 0, `${label}: recording ${known.id} needs a covered list`);
  known.covered = [...new Set([...knownCovered, ...covered])];
  if (knownExcerptRef === undefined && excerptRef !== undefined) known.excerptRef = excerptRef;
}

/** Merges a note's evidence into its item's parity block. The ledger's own checker then judges the result. */
function mergeEvidence(block, evidence, file, alreadyCollected) {
  assertExactKeys(evidence, ['aspects'], `${file}: parity`);
  assert.ok(Array.isArray(evidence.aspects) && evidence.aspects.length > 0, `${file}: parity.aspects must be a non-empty list`);
  for (const change of evidence.aspects) {
    assertExactKeys(change, ASPECT_FIELDS, `${file}: parity aspect`);
    const { id, name, state, audit, rsprox = [], notes, uncovered = [], removeUncovered = [] } = change;
    const label = `${file}: parity aspect ${JSON.stringify(id)}`;
    assert.ok(Object.keys(change).length > 1, `${label}: says nothing`);
    for (const [field, value] of Object.entries({ rsprox, uncovered, removeUncovered })) {
      assert.ok(Array.isArray(value), `${label}: ${field} must be a list`);
    }
    assert.ok(notes === undefined || (typeof notes === 'string' && notes.trim()), `${label}: notes must be a non-empty string`);
    assert.ok(state === undefined || STATE_RANK.has(state), `${label}: a note can't set state ${JSON.stringify(state)}, only ${[...STATE_RANK.keys()].join(', ')}; edit the block`);

    let aspect = block.aspects.find(entry => entry.id === id);
    if (!aspect) {
      assert.ok(name !== undefined, `${label}: not in the block, which has ${block.aspects.map(entry => entry.id).join(', ')}; give a name to add it`);
      aspect = { id, name, state: state ?? 'unverified', provenance: 'seeded-from-pr', targetMode: block.targetMode, rsprox: [], uncovered: [] };
      block.aspects.push(aspect);
    }
    assert.ok(name === undefined || name === aspect.name, `${label}: already named ${JSON.stringify(aspect.name)}`);

    for (const recording of rsprox) mergeRecording(aspect, recording, label);
    for (const sentence of removeUncovered) {
      const index = aspect.uncovered.indexOf(sentence);
      assert.ok(index !== -1 || alreadyCollected, `${label}: removeUncovered matches no "uncovered" entry exactly: ${JSON.stringify(sentence)}`);
      if (index !== -1) aspect.uncovered.splice(index, 1);
    }
    for (const sentence of uncovered) {
      if (!aspect.uncovered.includes(sentence)) aspect.uncovered.push(sentence);
    }
    if (notes !== undefined && !aspect.notes?.includes(notes)) aspect.notes = aspect.notes ? `${aspect.notes} ${notes}` : notes;

    if (state !== undefined && state !== aspect.state) {
      assert.ok(STATE_RANK.has(aspect.state), `${label}: a note can't change state ${JSON.stringify(aspect.state)} to ${JSON.stringify(state)}; edit the block`);
      if (STATE_RANK.get(state) > STATE_RANK.get(aspect.state)) aspect.state = state;
    }
    // Without this, an older audit of the aspect would vouch for a claim it never saw.
    assert.ok(state !== 'rsprox-full' || audit !== undefined, `${label}: state "rsprox-full" needs an audit {ref, date}`);
    if (audit !== undefined) {
      aspect.audit = audit;
      aspect.provenance = 'audited';
    } else if (rsprox.length > 0 && aspect.provenance !== 'audited') {
      aspect.provenance = 'seeded-from-pr';
    }
  }
}

/**
 * Whether an interrupted run already merged these notes' evidence (all for one item, their texts all in its devNotes):
 * replaying them all, in the order they were applied, leads back to the same block. One note alone can't tell,
 * because a later one may have closed the gap it opened.
 */
function isEvidenceApplied(target, notes) {
  const comparable = block => ({ ...block, aspects: block.aspects.map(aspect => ({ ...aspect, uncovered: [...aspect.uncovered].sort() })) });
  const order = ({ note }) => target.devNotes.indexOf(note);
  const replayed = structuredClone(target.parity);
  for (const { file, parity } of [...notes].sort((a, b) => order(a) - order(b))) {
    mergeEvidence(replayed, structuredClone(parity), file, true);
  }
  return isDeepStrictEqual(comparable(replayed), comparable(target.parity));
}

/**
 * Validates every note file and applies it, in file-name order, to the parsed progress file (in memory only).
 * Applying is part of validating: a note's evidence is valid only if the parity block it leads to is.
 */
export function applyProgressNotes(progress, notesDir) {
  if (!existsSync(notesDir)) return [];
  const items = new Map(progress.categories.flatMap(category =>
    category.items.map(item => [`${category.name}/${item.name}`, item])));
  const seen = new Map();
  const notes = readdirSync(notesDir).sort().map(file => {
    assert.match(file, FILE_NAME_RE, `${file}: name note files YYYY-MM-DD-short-slug.json, in lower case`);
    assertIsoDate(file.slice(0, 10), file);
    const filePath = path.join(notesDir, file);
    const entry = readJsonStrict(filePath, file);
    assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), `${file}: expected one JSON object`);
    for (const field of Object.keys(entry)) assert.ok(FIELDS.has(field), `${file}: unexpected field "${field}"`);
    const { item, note, implementedIn = [], parity } = entry;
    assert.ok(typeof item === 'string' && items.has(item), `${file}: no item ${JSON.stringify(item)}; use "<Category>/<Item>"`);
    assert.ok(typeof note === 'string', `${file}: note must be a string`);
    assertIsoDate(note.slice(0, 10), `${file}: note must start with its date`);
    assert.match(note.slice(10), /^[,:]\s*\S/, `${file}: note needs text after "YYYY-MM-DD:"`);
    assertSafeStrings(note, `${file}: note`);
    assert.ok(!OTHER_LOCAL_PATH_RE.test(note), `${file}: note contains a local path`);
    assert.ok(Array.isArray(implementedIn), `${file}: implementedIn must be a list`);
    for (const value of implementedIn) assertRepoPath(value, `${file}: implementedIn`);
    const key = JSON.stringify([item, note]);
    assert.ok(!seen.has(key), `${file}: same note as ${seen.get(key)}`);
    seen.set(key, file);

    const target = items.get(item);
    if (parity !== undefined) {
      assertSafeStrings(parity, `${file}: parity`);
      assert.ok(!OTHER_LOCAL_PATH_RE.test(JSON.stringify(parity)), `${file}: parity contains a local path`);
      assert.ok(target.parity, `${file}: ${item} has no parity block yet`);
    }
    return { file, filePath, item, target, note, implementedIn, parity, alreadyCollected: target.devNotes.includes(note) };
  });

  const replays = Map.groupBy(notes.filter(({ parity, alreadyCollected }) => parity !== undefined && alreadyCollected), ({ target }) => target);
  const applied = new Set([...replays].filter(([target, replay]) => isEvidenceApplied(target, replay)).flatMap(([, replay]) => replay));

  for (const entry of notes) {
    const { file, item, target, note, implementedIn, parity, alreadyCollected } = entry;
    if (!alreadyCollected) target.devNotes.push(note);
    for (const value of implementedIn) {
      if (!target.implementedIn.includes(value)) target.implementedIn.push(value);
    }
    if (note.slice(0, 10) > progress.updated) progress.updated = note.slice(0, 10);
    if (parity !== undefined && !applied.has(entry)) mergeEvidence(target.parity, parity, file, alreadyCollected);
    // Also for a note without evidence: the paths it adds must exist on an item that has some.
    if (target.parity && (parity !== undefined || implementedIn.length > 0)) {
      try {
        validateLedger({ progress, onlyItem: item });
      } catch (err) {
        assert.fail(`${file}: ${err.message}`);
      }
    }
  }
  return notes;
}

/** Applies the notes to the progress file, then deletes their files. A rerun after an interruption adds nothing twice. */
export function collectProgressNotes({ progressPath, notesDir }) {
  const raw = readFileSync(progressPath, 'utf8');
  const progress = JSON.parse(raw);
  const notes = applyProgressNotes(progress, notesDir);
  if (notes.length === 0) return notes;
  const json = `${JSON.stringify(progress, null, 2)}\n`;
  writeFileSync(progressPath, raw.includes('\r\n') ? json.replaceAll('\n', '\r\n') : json);
  for (const { filePath } of notes) unlinkSync(filePath);
  return notes;
}

function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) {
    console.error('Usage: node scripts/collect-progress-notes.mjs [--check]');
    process.exit(2);
  }
  const progressDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'progress');
  const progressPath = path.join(progressDir, 'osrs-progress.json');
  const notesDir = path.join(progressDir, 'notes');
  try {
    if (args.includes('--check')) {
      const notes = applyProgressNotes(readJsonStrict(progressPath, 'osrs-progress.json'), notesDir);
      console.log(`Progress notes valid: ${notes.length} waiting.`);
    } else {
      console.log(`Collected ${collectProgressNotes({ progressPath, notesDir }).length} progress note(s).`);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
