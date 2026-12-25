// Moves the note files in docs/progress/notes/ into their items' devNotes. See docs/progress/README.md.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertIsoDate, assertSafeStrings, readJsonStrict } from './check-parity-ledger.mjs';

// Lower case only, so two names can't differ by case alone (Windows and macOS can't hold both).
const FILE_NAME_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.json$/;
const FIELDS = new Set(['item', 'note', 'implementedIn']);
const OTHER_LOCAL_PATH_RE = /(?:^|[\s"'`(=:])\/(?:tmp|var|mnt|root|opt|private)\//;

function assertRepoPath(value, label) {
  const valid = typeof value === 'string'
    && value.trim() === value
    && !/[\\:]/.test(value)
    && value.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..');
  assert.ok(valid, `${label}: expected a repository-relative path, got ${JSON.stringify(value)}`);
}

/** Validates every note file against the parsed progress file; returns them in file-name order. */
export function readProgressNotes(progress, notesDir) {
  if (!existsSync(notesDir)) return [];
  const items = new Map(progress.categories.flatMap(category =>
    category.items.map(item => [`${category.name}/${item.name}`, item])));
  const seen = new Map();
  return readdirSync(notesDir).sort().map(file => {
    assert.match(file, FILE_NAME_RE, `${file}: name note files YYYY-MM-DD-short-slug.json, in lower case`);
    assertIsoDate(file.slice(0, 10), file);
    const filePath = path.join(notesDir, file);
    const entry = readJsonStrict(filePath, file);
    assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), `${file}: expected one JSON object`);
    for (const field of Object.keys(entry)) assert.ok(FIELDS.has(field), `${file}: unexpected field "${field}"`);
    const { item, note, implementedIn = [] } = entry;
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
    return { file, filePath, target: items.get(item), note, implementedIn };
  });
}

/** Appends the notes, then deletes their files. A rerun after an interruption adds nothing twice. */
export function collectProgressNotes({ progressPath, notesDir }) {
  const raw = readFileSync(progressPath, 'utf8');
  const progress = JSON.parse(raw);
  const notes = readProgressNotes(progress, notesDir);
  if (notes.length === 0) return notes;
  for (const { target, note, implementedIn } of notes) {
    if (!target.devNotes.includes(note)) target.devNotes.push(note);
    for (const value of implementedIn) {
      if (!target.implementedIn.includes(value)) target.implementedIn.push(value);
    }
    if (note.slice(0, 10) > progress.updated) progress.updated = note.slice(0, 10);
  }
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
      const notes = readProgressNotes(readJsonStrict(progressPath, 'osrs-progress.json'), notesDir);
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
