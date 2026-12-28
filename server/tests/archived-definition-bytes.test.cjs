const assert = require('node:assert/strict');
const path = require('node:path');
const { after, before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { decodeArchivedType } = require('../dist/game/cache/codec/rs/config/ArchivedTypeLoader');
const { archivedDefinitionBytes } = require('../dist/game/cache/codec/rs/config/ArchivedDefinitionBytes');
const { LocType } = require('../dist/game/cache/codec/rs/config/loctype/LocType');
const { NpcType } = require('../dist/game/cache/codec/rs/config/npctype/NpcType');
const { ObjType } = require('../dist/game/cache/codec/rs/config/objtype/ObjType');
const archive = require('../plugins/world/seasonal/data/christmas-2025-archive.json');

const TYPES = { loc: LocType, npc: NpcType, obj: ObjType };

/** The Christmas bundle numbered as its scene installs it: appended rows from the cache's counts. */
function christmasBundle() {
  const counts = CacheDefinitions.getCounts(), next = { npc: counts.npcs, loc: counts.objects, obj: counts.items };
  const bundle = JSON.parse(JSON.stringify(archive.bundle));
  for (const row of bundle.definitions) if (row.expectedCurrentCrc === undefined) row.id = next[row.kind]++;
  return bundle;
}

/** Every world also serves what live added after the cache (data/definitions/cache-additions.json). */
let files, additions;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  additions = CacheDefinitions.getDefinitionArchiveFiles();
  CacheDefinitions.registerDefinitionArchives([christmasBundle()]);
  const permanent = new Set(additions.map((file) => `${file.kind}:${file.id}`));
  files = CacheDefinitions.getDefinitionArchiveFiles().filter((file) => !permanent.has(`${file.kind}:${file.id}`));
});
after(() => CacheDefinitions.registerDefinitionArchives([]));

const decode = (file) => decodeArchivedType(TYPES[file.kind], file.id, {
  cacheInfo: CacheDefinitions.getDefinitionArchiveBundles()[0].sourceCache, dataBase64: file.dataBase64,
});

test('every installed archived definition is served as a cache file, in kind and id order', () => {
  const installed = archive.bundle.definitions.length;
  assert.equal(files.length, installed);
  const kinds = files.map((file) => file.kind);
  assert.deepEqual(kinds, [...kinds].sort((a, b) => ['npc', 'loc', 'obj', 'seq'].indexOf(a) - ['npc', 'loc', 'obj', 'seq'].indexOf(b)));
  for (const kind of ['npc', 'loc', 'obj']) {
    const ids = files.filter((file) => file.kind === kind).map((file) => file.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b), `${kind} ids ascend`);
  }
});

test('the additions to the cache are served with no event open, under their live ids', () => {
  const [bundle] = CacheDefinitions.getCacheAdditions();
  assert.equal(additions.length, bundle.definitions.length + bundle.files.length);
  for (const row of [...bundle.definitions, ...bundle.files]) {
    const served = additions.find((file) => file.kind === row.kind && file.id === row.id);
    assert.ok(served, `${row.kind} ${row.id}`);
    if (row.kind !== 'obj') assert.equal(served.dataBase64, row.dataBase64, `${row.kind} ${row.id}`);
  }
  const paper = additions.find((file) => file.kind === 'obj' && file.id === CacheDefinitions.getObjId('xmas26_wrapping_paper'));
  assert.equal(decodeArchivedType(ObjType, paper.id, { cacheInfo: bundle.sourceCache, dataBase64: paper.dataBase64 }).name, 'Wrapping paper');
});

test('a served file decodes, with no reference overlay, to the definition the server uses', () => {
  // The registry's own source for the id, with its reference overlay: what the server decodes.
  const registry = CacheDefinitions.getState().archives;
  for (const file of files) {
    const used = decodeArchivedType(TYPES[file.kind], file.id, registry.getSource(file.kind, file.id));
    assert.equal(JSON.stringify(decode(file)), JSON.stringify(used), `${file.kind} ${file.id}`);
  }
});

test('morphs name the appended ids, not the source cache ids they had', () => {
  const bar = CacheDefinitions.getArchivedId('christmas-2025', 'loc', 'xmas25_pub_bar_multi');
  const table = files.find((file) => file.kind === 'loc' && decode(file).transforms?.length);
  assert.ok(table, 'a Christmas loc morphs');
  const appended = new Set(files.map((file) => `${file.kind}:${file.id}`));
  let rewritten = 0;
  for (const file of files.filter((row) => row.kind !== 'obj')) {
    const source = archive.bundle.definitions.find((row) => row.kind === file.kind && row.symbol === symbolOf(file));
    const morphs = decode(file).transforms ?? [];
    for (const id of morphs.filter((value) => value !== -1)) assert.ok(appended.has(`${file.kind}:${id}`), `${file.kind} ${file.id} morphs to ${id}`);
    if (morphs.length && source.dataBase64 !== file.dataBase64) rewritten++;
  }
  assert.ok(rewritten > 0, 'at least one morph had its ids rewritten');
  if (bar !== null) assert.ok(appended.has(`loc:${bar}`));
});

function symbolOf(file) {
  const bundle = CacheDefinitions.getDefinitionArchiveBundles()[0];
  return bundle.definitions.find((row) => row.kind === file.kind && row.id === file.id).symbol;
}

test('a definition with nothing to rebind is served byte for byte', () => {
  const bundle = CacheDefinitions.getDefinitionArchiveBundles()[0];
  const plain = files.filter((file) => !decode(file).transforms);
  assert.ok(plain.length > 0);
  for (const file of plain) {
    const row = bundle.definitions.find((candidate) => candidate.kind === file.kind && candidate.id === file.id);
    if (file.kind !== 'obj') assert.equal(file.dataBase64, row.dataBase64, `${file.kind} ${file.id}`);
  }
});

test('bytes that cannot hold the rebound ids are refused, not served wrong', () => {
  // A loc morphing to one source id twice (opcode 77: varbit 100, varp -1, two ids 500, 500) can't have
  // the two bound to different ids.
  const bundle = CacheDefinitions.getDefinitionArchiveBundles()[0];
  const bytes = Buffer.from([77, 0, 100, 0xff, 0xff, 1, 0x01, 0xf4, 0x01, 0xf4, 0]);
  const source = { cacheInfo: bundle.sourceCache, dataBase64: bytes.toString('base64'), references: { transforms: [600, 601, -1] } };
  assert.throws(() => archivedDefinitionBytes('loc', 70000, source), /bound to two ids/);
  const same = { ...source, references: { transforms: [600, 600, -1] } };
  assert.deepEqual([...archivedDefinitionBytes('loc', 70000, same)], [77, 0, 100, 0xff, 0xff, 1, 0x02, 0x58, 0x02, 0x58, 0]);
});

test('a definition that cannot be served is left out, and the others are still served', (t) => {
  const bytesModule = require('../dist/game/cache/codec/rs/config/ArchivedDefinitionBytes');
  const skipped = files.find((file) => file.kind === 'loc');
  const real = bytesModule.archivedDefinitionBytes;
  t.mock.method(bytesModule, 'archivedDefinitionBytes', (kind, id, source) => {
    if (kind === skipped.kind && id === skipped.id) throw new Error('unwritable');
    return real(kind, id, source);
  });
  const warn = t.mock.method(console, 'warn', () => {});
  const served = CacheDefinitions.getDefinitionArchiveFiles();
  assert.equal(served.length, additions.length + files.length - 1);
  assert.ok(!served.some((file) => file.kind === skipped.kind && file.id === skipped.id));
  assert.match(warn.mock.calls[0].arguments[0], new RegExp(`archived loc ${skipped.id} is left out`));
});
