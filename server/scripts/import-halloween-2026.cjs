#!/usr/bin/env node
// Extracts the 2026 Halloween event ("All Trick, No Treats") from OpenRS2 cache 2762, live's cache of
// 11 November 2026, inside the event. Writes plugins/world/seasonal/data/halloween-2026-archive.json:
// - the trick-or-treaters, whose NPC ids live has since given to other NPCs;
// - the event's four foods, which live has since blanked, under their own ids;
// - Rimmington as the event's map has it.
// Its jack-o'-lanterns, onion crate, varbits and rewards are still in the running cache and are only checked.
// Reads the running cache but never writes it. See docs/halloween-2026-source.md.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const server = path.resolve(__dirname, '..');
require('../dist/Server').Server.installProductionPathResolver();
const codec = '../dist/game/cache/codec/rs/';
const {createBundle} = require('./import-seasonal-definitions.cjs');
const {decodeLocs} = require('./import-anniversary-definitions.cjs');
const {encodeLocs} = require('./import-christmas-2026.cjs');
const {decodeArchivedType, archivedSeqFields} = require(codec+'config/ArchivedTypeLoader');
const {NpcType} = require(codec+'config/npctype/NpcType');
const {LocType} = require(codec+'config/loctype/LocType');
const {ObjType} = require(codec+'config/objtype/ObjType');
const {FileStore} = require(codec+'cache/store/FileStore');
const {CacheIndexDat2} = require(codec+'cache/CacheIndex');
const {ArchiveTypeLoader} = require(codec+'config/TypeLoader');
const {CachePipeline} = require('../dist/game/cache/CachePipeline');

const BUNDLE = 'halloween-2026';
const OPENRS2 = 2762, SOURCE_CACHE = 'osrs-242_2026-11-11', REVISION = 242, TIMESTAMP = '2026-11-11T11:45:06.321160Z';
const DUMPS = 'https://github.com/Joshua-F/osrs-dumps', COMMIT = '2e62e4263fc115fe75e557c0b0ee7d8330b288c0';
const SYMBOL_FILES = {npc:'6407f4abc107d121a088c26e462d9d977de0b3bc518b697777f133f52c8dabde', loc:'36b7756bcab582c3819253490074c18643b714908e9e8d78c9a9e177cfaedc5a', obj:'be146e0c050532ad908cc59024606d17771fc5a0b5a8856886f299e0b6a689eb', varbit:'c0c33d4b1852a1a0acef1d58e8bff8fd639920af41377400f2724efbed2811ac'};
const CONFIGS = 2, MAPS = 5, MODELS = 7;
const constructors = {npc:NpcType, loc:LocType, obj:ObjType};
const configGroups = {npc:9, loc:6, obj:10, seq:12, varbit:14};
const RIMMINGTON = (46 << 8) | 50;
const EVENT = /^(placeholder_)?hw26_/, REWARD = /^(placeholder_)?hw26_reward_/;
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));

function symbolsOf(file, expected) {
  const bytes = fs.readFileSync(file);
  assert.equal(digest(bytes), expected, 'Source hash checksum mismatch: '+path.basename(file));
  return new Map(bytes.toString('utf8').split(/\r?\n/).filter(Boolean).map(line => line.split('\t')).map(([id, name]) => [Number(id), name]));
}
function reader(store) {
  const indexes = new Map(), archives = new Map();
  const index = id => indexes.get(id) ?? (indexes.set(id, CacheIndexDat2.fromStore(id, store)), indexes.get(id));
  // An archive is unpacked whole, and the object one holds 60,000 definitions.
  const archive = kind => archives.get(kind) ?? (archives.set(kind, index(CONFIGS).getArchive(configGroups[kind])), archives.get(kind));
  return {
    archive, config:(kind, id) => archive(kind).getFile(id)?.data,
    model:id => index(MODELS).archiveExists(id) ? index(MODELS).getFile(id, 0)?.data : undefined,
    map:region => { const group = index(MAPS).getArchive(region); return {terrain:group.getFile(0).data, locs:group.getFile(1).data}; },
  };
}

async function extractHalloween(cacheDirectory, dumpDirectory) {
  const symbols = Object.fromEntries(Object.entries(SYMBOL_FILES).map(([kind, hash]) =>
    [kind, symbolsOf(path.join(dumpDirectory, 'symbols', kind+'.sym'), hash)]));
  const live = reader(new FileStore(cacheDirectory));
  await CachePipeline.initialize(server);
  const active = CachePipeline.getActive(), native = reader(CachePipeline.getStore());
  const cacheInfo = {name:active.name, game:'oldschool', environment:'live', revision:active.revision, timestamp:active.timestamp, size:0};
  const sourceCache = {...cacheInfo, name:SOURCE_CACHE, revision:REVISION, timestamp:TIMESTAMP};
  const loaders = Object.fromEntries(Object.entries(constructors).map(([kind, type]) => [kind, new ArchiveTypeLoader(type, cacheInfo, native.archive(kind))]));
  const context = {cacheInfo, counts:Object.fromEntries(Object.entries(loaders).map(([kind, loader]) => [kind, loader.getCount()])),
    currentDefinition:(kind, id) => ({name:loaders[kind].load(id).name, data:native.config(kind, id)})};
  const eventIds = kind => [...symbols[kind]].filter(([, symbol]) => EVENT.test(symbol)).map(([id]) => id);
  const decode = (kind, id, data, info) => decodeArchivedType(constructors[kind], id, {cacheInfo:info, dataBase64:Buffer.from(data).toString('base64')});

  const foods = eventIds('obj').filter(id => !REWARD.test(symbols.obj.get(id)));
  const roots = [...eventIds('npc').map(id => ({kind:'npc', id})), ...foods.map(id => ({kind:'obj', id}))];
  const bundle = createBundle({id:BUNDLE, sourceCache, context, roots, readDefinition:live.config,
    symbolFor:(kind, id) => symbols[kind].get(id), restoreItems:foods});
  // What the archive does not carry must still be there: every model it draws and animation it plays.
  for (const row of bundle.definitions) {
    const type = decode(row.kind, row.sourceId, Buffer.from(row.dataBase64, 'base64'), sourceCache);
    for (const field of archivedSeqFields(row.kind)) if (type[field] >= 0) {
      assert.ok(same(live.config('seq', type[field]), native.config('seq', type[field])), `Animation ${type[field]} of ${row.symbol} changed`);
    }
    const models = row.kind === 'obj' ? [type.model] : [type.modelIds ?? type.models ?? [], type.chatheadModelIds ?? []].flat(Infinity);
    for (const model of models) if (Number.isInteger(model) && model > 0) assert.ok(same(live.model(model), native.model(model)), `Model ${model} of ${row.symbol} changed`);
  }
  const unchanged = (kind, id) => {
    assert.ok(same(live.config(kind, id), native.config(kind, id)), `${kind} ${symbols[kind].get(id)} changed`);
    return {symbol:symbols[kind].get(id), id};
  };
  const varbits = eventIds('varbit').map(id => unchanged('varbit', id));
  const locs = eventIds('loc').map(id => unchanged('loc', id));
  const rewards = eventIds('obj').filter(id => REWARD.test(symbols.obj.get(id))).map(id => unchanged('obj', id));

  // Rimmington as the event's map has it: every object on it is one the running cache still draws the same. The event's
  // own objects are placed by the server instead, so the RuneLite gateway, which sends no map square, shows them too.
  const map = live.map(RIMMINGTON);
  assert.ok(same(map.terrain, native.map(RIMMINGTON).terrain), "Rimmington's terrain changed");
  const objects = [], scenery = [];
  for (const loc of decodeLocs(map.locs)) {
    const symbol = symbols.loc.get(loc.id);
    if (EVENT.test(symbol)) objects.push({symbol, x:(RIMMINGTON >> 8) * 64 + ((loc.position >> 6) & 63), y:(RIMMINGTON & 255) * 64 + (loc.position & 63),
      z:loc.position >> 12, shape:loc.flags >> 2, rotation:loc.flags & 3});
    else scenery.push(loc);
  }
  for (const id of new Set(scenery.map(loc => loc.id))) unchanged('loc', id);
  const placed = encodeLocs(scenery);
  assert.equal(decodeLocs(placed).length, scenery.length);
  const packed = bytes => zlib.gzipSync(bytes, {level:9}).toString('base64');
  const squares = [{region:RIMMINGTON, terrainGzipBase64:packed(map.terrain), terrainSha256:digest(map.terrain),
    locsGzipBase64:packed(placed), locsSha256:digest(placed)}];
  const source = {url:`https://archive.openrs2.org/caches/runescape/${OPENRS2}`, revision:REVISION, cacheTimestamp:TIMESTAMP,
    symbols:DUMPS, symbolCommit:COMMIT, symbolFiles:SYMBOL_FILES};
  return {source, bundle, objects, squares, varbits, locs, rewards};
}

async function main(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--check') options.check = true;
    else if (['--cache', '--dumps'].includes(args[index])) options[args[index].slice(2)] = path.resolve(args[++index]);
    else throw new Error('Unknown argument '+args[index]);
  }
  if (!options.cache || !options.dumps) throw new Error('Usage: node scripts/import-halloween-2026.cjs --cache <cache 2762 disk directory> --dumps <osrs-dumps checkout> [--check]');
  const archive = await extractHalloween(options.cache, options.dumps);
  const name = 'plugins/world/seasonal/data/halloween-2026-archive.json', target = path.join(server, name), text = JSON.stringify(archive, null, 1)+'\n';
  if (options.check) assert.equal(fs.readFileSync(target, 'utf8'), text, name+' differs');
  else fs.writeFileSync(target, text);
  console.log(JSON.stringify({file:name, bytes:text.length, checked:!!options.check, definitions:archive.bundle.definitions.length,
    objects:archive.objects.length, varbits:archive.varbits.length, locs:archive.locs.length, rewards:archive.rewards.length}));
}
module.exports = {extractHalloween};
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
