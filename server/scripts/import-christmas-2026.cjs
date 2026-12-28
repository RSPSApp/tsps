#!/usr/bin/env node
// Extracts the 2026 Christmas event ("A Change of Claus") from OpenRS2 cache 2807, live's cache of
// 16 December 2026, one update after the cache this repository runs on. Writes two files:
// - data/definitions/cache-additions.json: the event's items with everything that lists them. They
//   outlive the event, so every world has them, under their live ids.
// - plugins/world/seasonal/data/christmas-2026-archive.json: its NPCs, objects and snowy Varrock.
// Reads the running cache but never writes it. See docs/christmas-2026-source.md.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const server = path.resolve(__dirname, '..');
require('../dist/Server').Server.installProductionPathResolver();
const codec = '../dist/game/cache/codec/rs/';
const {ArchivedDefinitionRegistry} = require(codec+'config/ArchivedDefinitionRegistry');
const {decodeArchivedType, archivedSeqFields} = require(codec+'config/ArchivedTypeLoader');
const {NpcType} = require(codec+'config/npctype/NpcType');
const {LocType} = require(codec+'config/loctype/LocType');
const {SeqType} = require(codec+'config/seqtype/SeqType');
const {ObjType} = require(codec+'config/objtype/ObjType');
const {FileStore} = require(codec+'cache/store/FileStore');
const {CacheIndexDat2} = require(codec+'cache/CacheIndex');
const {ArchiveTypeLoader} = require(codec+'config/TypeLoader');
const {CachePipeline} = require('../dist/game/cache/CachePipeline');
const {decodeLocs} = require('./import-anniversary-definitions.cjs');

const REWARDS_BUNDLE = 'christmas-2026-items', SCENE_BUNDLE = 'christmas-2026';
const OPENRS2 = 2807, SOURCE_CACHE = 'osrs-243_2026-12-16', TIMESTAMP = '2026-12-16T13:45:05.524377Z';
const DUMPS = 'https://github.com/Joshua-F/osrs-dumps', COMMIT = '81fea55e41a2c35b05cc213e228df13ac6d17221';
const SYMBOL_FILES = {
  obj: '24f89f17dc13a18f3eb1df91e96e2857dcf21533cc0db123651a46014aea09e9',
  npc: 'a0a96f160c74ae080d3aa8f95fffefc8b4a6a32dd07820af560182a66b769e54',
  loc: 'aee381b12106c227f2afdaa4b6dd147b35b261453c26f2194cc42440aef87124',
  varbit: 'f61f2f1e4541b2b84bb62fbca1f0b50e1fac9b4c06c6399c0b8a992c57f2abce',
  dbrow: '66dad38a569e3c21176e23478156fd9f79ccbf7f33089d10e6493003ef439e7e',
};
const CONFIGS = 2, MAPS = 5, MODELS = 7, SCRIPTS = 12;
const constructors = {npc:NpcType, loc:LocType, obj:ObjType, seq:SeqType};
const configGroups = {npc:9, loc:6, obj:10, seq:12, varbit:14, enum:8, dbrow:38};
// Every enum whose change between the two caches is the event's items and nothing else: Diango's
// list (708), the style group names (885), the costume room's sets, slots, names and styles (3077,
// 3299, 3302, 3304), the pyjama set (1976) and the wrapping paper's other styles (3849).
const REWARD_ENUMS = [708, 885, 1976, 3077, 3299, 3302, 3304, 3849];
// [clientscript,rareitems_diango] and its update: the last slot they draw went from 231 to 234.
const REWARD_SCRIPTS = [450, 474];
const VARROCK = [[49,52],[49,53],[50,52],[50,53],[50,54]].map(([x, y]) => (x << 8) | y);
// STASH units live's snowy map leaves out. A clue step still needs them, so the native ones stay.
const KEPT_LOC = /^hh_/;
const EVENT = /^(placeholder_)?xmas26_/;
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));

function symbolsOf(file, expected) {
  const bytes = fs.readFileSync(file);
  assert.equal(digest(bytes), expected, 'Source hash checksum mismatch: '+path.basename(file));
  return new Map(bytes.toString('utf8').split(/\r?\n/).filter(Boolean).map(line => line.split('\t')).map(([id, name]) => [Number(id), name]));
}
/** Map-loc file bytes from decoded rows, as the cache stores them. */
function encodeLocs(rows) {
  const bytes = [], byId = new Map();
  const smart = value => value < 128 ? bytes.push(value) : bytes.push(((value + 0x8000) >> 8) & 0xff, (value + 0x8000) & 0xff);
  const bigSmart = value => { while (value >= 32767) { smart(32767); value -= 32767; } smart(value); };
  for (const row of rows) byId.set(row.id, [...byId.get(row.id) ?? [], row]);
  let previousId = -1;
  for (const id of [...byId.keys()].sort((a, b) => a - b)) {
    bigSmart(id - previousId);
    previousId = id;
    let previous = 0;
    for (const {position, flags} of byId.get(id).sort((a, b) => a.position - b.position)) {
      smart(position - previous + 1);
      previous = position;
      bytes.push(flags);
    }
    smart(0);
  }
  smart(0);
  return Uint8Array.from(bytes);
}

async function extractChristmas(cacheDirectory, dumpDirectory) {
  const symbols = Object.fromEntries(Object.entries(SYMBOL_FILES).map(([kind, hash]) =>
    [kind, symbolsOf(path.join(dumpDirectory, 'symbols', kind+'.sym'), hash)]));
  const read = store => {
    const indexes = new Map();
    const index = id => indexes.get(id) ?? (indexes.set(id, CacheIndexDat2.fromStore(id, store)), indexes.get(id));
    // An archive is unpacked whole, and the object one holds 60,000 definitions.
    const archives = new Map();
    const archive = kind => archives.get(kind) ?? (archives.set(kind, index(CONFIGS).getArchive(configGroups[kind])), archives.get(kind));
    const single = (id, group) => index(id).archiveExists(group) ? index(id).getFile(group, 0)?.data : undefined;
    return {
      config: (kind, id) => archive(kind).getFile(id)?.data, archive,
      model: id => single(MODELS, id), script: id => single(SCRIPTS, id),
      map: region => { const group = index(MAPS).getArchive(region); return {terrain:group.getFile(0).data, locs:group.getFile(1).data}; },
    };
  };
  const live = read(new FileStore(cacheDirectory));
  await CachePipeline.initialize(server);
  const active = CachePipeline.getActive(), native = read(CachePipeline.getStore());
  const cacheInfo = {name:active.name, game:'oldschool', environment:'live', revision:active.revision, timestamp:active.timestamp, size:0};
  const sourceCache = {...cacheInfo, name:SOURCE_CACHE, timestamp:TIMESTAMP};
  const loaders = Object.fromEntries(Object.entries(constructors).map(([kind, type]) => [kind, new ArchiveTypeLoader(type, cacheInfo, native.archive(kind))]));
  const file = (from, kind, id) => kind === 'model' ? from.model(id) : kind === 'script' ? from.script(id) : from.config(kind, id);
  const context = {
    cacheInfo, counts:Object.fromEntries(Object.entries(loaders).map(([kind, loader]) => [kind, loader.getCount()])),
    currentDefinition:(kind, id) => ({name:kind === 'seq' ? '' : loaders[kind].load(id).name, data:native.config(kind, id)}),
    currentFile:(kind, id) => file(native, kind, id),
  };
  const row = bytes => ({dataBase64:Buffer.from(bytes).toString('base64'), crc:zlib.crc32(bytes)});
  const carried = (kind, id, symbol) => {
    const bytes = file(live, kind, id), before = file(native, kind, id);
    assert.ok(bytes?.length, `Missing source ${kind} ${id}`);
    assert.ok(!same(bytes, before), `${kind} ${id} is already in the running cache`);
    return {kind, id, ...(symbol ? {symbol} : {}), ...row(bytes), ...(before ? {expectedCurrentCrc:zlib.crc32(before)} : {})};
  };
  const eventIds = kind => [...symbols[kind]].filter(([, symbol]) => EVENT.test(symbol)).map(([id]) => id);

  // Definitions, the models they draw and the animations they play.
  function graph(kindList) {
    const definitions = [], models = new Set(), natives = new Map();
    for (const kind of kindList) for (const id of eventIds(kind)) {
      const bytes = live.config(kind, id);
      const type = decodeArchivedType(constructors[kind], id, {cacheInfo:sourceCache, ...row(bytes)});
      for (const field of archivedSeqFields(kind)) if (type[field] >= 0) {
        assert.ok(same(live.config('seq', type[field]), native.config('seq', type[field])), `Animation ${type[field]} of ${symbols[kind].get(id)} changed`);
      }
      const links = kind === 'obj' ? [type.note, type.noteTemplate, type.notedId, type.unnotedId, type.placeholder, type.placeholderTemplate] : type.transforms ?? [];
      for (const link of links) if (link >= 0 && !EVENT.test(symbols[kind].get(link))) {
        const current = native.config(kind, link);
        assert.ok(same(live.config(kind, link), current), `${kind} ${link} changed`);
        natives.set(kind+link, {kind, id:link, crc:zlib.crc32(current)});
      }
      const drawn = kind === 'obj'
        ? [type.model, type.maleModel, type.maleModel1, type.maleModel2, type.femaleModel, type.femaleModel1, type.femaleModel2,
          type.maleHeadModel, type.maleHeadModel2, type.femaleHeadModel, type.femaleHeadModel2]
        : [type.modelIds ?? type.models ?? [], type.chatheadModelIds ?? []].flat(Infinity);
      for (const model of drawn) if (Number.isInteger(model) && model > 0 && !same(live.model(model), native.model(model))) models.add(model);
      definitions.push({kind, sourceId:id, symbol:symbols[kind].get(id), ...row(bytes)});
    }
    return {definitions, models:[...models].sort((a, b) => a - b).map(id => carried('model', id)), natives:[...natives.values()]};
  }
  const target = {name:cacheInfo.name, game:cacheInfo.game, revision:cacheInfo.revision};
  const dbrows = pattern => eventIds('dbrow').filter(id => pattern.test(symbols.dbrow.get(id)));

  const items = graph(['obj']);
  const rewards = {id:REWARDS_BUNDLE, targetCache:target, sourceCache,
    // Players keep these, so each has the id live gave it: the next free ones of the running cache.
    definitions:items.definitions.map(definition => ({...definition, id:definition.sourceId})),
    files:[...items.models, ...REWARD_ENUMS.map(id => carried('enum', id)),
      ...dbrows(/wrapping_paper/).map(id => carried('dbrow', id, symbols.dbrow.get(id))), ...REWARD_SCRIPTS.map(id => carried('script', id))],
    natives:items.natives};
  assert.deepEqual(rewards.definitions.map(definition => definition.id), rewards.definitions.map((_, index) => context.counts.obj + index),
    'The event items are no longer the next ids after the running cache');

  const actors = graph(['npc', 'loc']), next = {...context.counts};
  const scene = {id:SCENE_BUNDLE, targetCache:target, sourceCache,
    definitions:actors.definitions.map(definition => ({...definition, id:next[definition.kind]++})),
    files:[...actors.models, ...eventIds('varbit').map(id => carried('varbit', id, symbols.varbit.get(id))),
      ...dbrows(/combination_lock/).map(id => carried('dbrow', id, symbols.dbrow.get(id)))],
    natives:actors.natives};
  new ArchivedDefinitionRegistry(context).replace([rewards, scene]);

  // Varrock as live's map has it. The event's own objects are placed by the server instead, because
  // their ids are only known once the bundle is installed.
  const objects = [], checked = new Set();
  const squares = VARROCK.map(region => {
    const map = live.map(region), before = native.map(region), rows = [];
    for (const loc of decodeLocs(map.locs)) {
      const symbol = symbols.loc.get(loc.id);
      if (EVENT.test(symbol)) {
        objects.push({symbol, x:(region >> 8) * 64 + ((loc.position >> 6) & 63), y:(region & 255) * 64 + (loc.position & 63),
          z:loc.position >> 12, shape:loc.flags >> 2, rotation:loc.flags & 3});
        continue;
      }
      if (!checked.has(loc.id)) assert.ok(same(live.config('loc', loc.id), native.config('loc', loc.id)), `Map object ${symbol} changed`);
      checked.add(loc.id);
      rows.push(loc);
    }
    const placed = new Set(rows.map(loc => `${loc.id}@${loc.position}`));
    const kept = decodeLocs(before.locs).filter(loc => KEPT_LOC.test(symbols.loc.get(loc.id)) && !placed.has(`${loc.id}@${loc.position}`));
    const locs = encodeLocs([...rows, ...kept]);
    assert.deepEqual(decodeLocs(locs).length, rows.length + kept.length);
    const packed = bytes => zlib.gzipSync(bytes, {level:9}).toString('base64');
    return {region, terrainGzipBase64:packed(map.terrain), terrainSha256:digest(map.terrain), locsGzipBase64:packed(locs), locsSha256:digest(locs),
      kept:kept.map(loc => symbols.loc.get(loc.id))};
  });
  const source = {url:`https://archive.openrs2.org/caches/runescape/${OPENRS2}`, revision:cacheInfo.revision, cacheTimestamp:TIMESTAMP,
    symbols:DUMPS, symbolCommit:COMMIT, symbolFiles:SYMBOL_FILES};
  return {additions:{source, bundles:[rewards]}, archive:{source, bundle:scene, objects, squares}};
}

async function main(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--check') options.check = true;
    else if (['--cache', '--dumps'].includes(args[index])) options[args[index].slice(2)] = path.resolve(args[++index]);
    else throw new Error('Unknown argument '+args[index]);
  }
  if (!options.cache || !options.dumps) throw new Error('Usage: node scripts/import-christmas-2026.cjs --cache <cache 2807 disk directory> --dumps <osrs-dumps checkout> [--check]');
  const {additions, archive} = await extractChristmas(options.cache, options.dumps);
  const outputs = [['data/definitions/cache-additions.json', additions], ['plugins/world/seasonal/data/christmas-2026-archive.json', archive]];
  for (const [name, value] of outputs) {
    const target = path.join(server, name), text = JSON.stringify(value)+'\n';
    if (options.check) assert.equal(fs.readFileSync(target, 'utf8'), text, name+' differs');
    else fs.writeFileSync(target, text);
    console.log(JSON.stringify({file:name, bytes:text.length, checked:!!options.check}));
  }
  const count = bundle => Object.fromEntries(Object.entries(Object.groupBy([...bundle.definitions, ...bundle.files], entry => entry.kind)).map(([kind, rows]) => [kind, rows.length]));
  console.log(JSON.stringify({items:count(additions.bundles[0]), scene:count(archive.bundle), objects:archive.objects.length,
    kept:archive.squares.flatMap(square => square.kept)}));
}
module.exports = {extractChristmas, encodeLocs};
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
