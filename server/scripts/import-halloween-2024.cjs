#!/usr/bin/env node
// Extracts the 2024 Halloween event ("Pumpkin by numbers") from two OpenRS2 caches of live: 1953, of 23 October 2024,
// inside the event, and 1943, the last one before it. Writes plugins/world/seasonal/data/halloween-2024-archive.json:
// - the event's 72 items (the map, the seed packets and 70 pumpkins), which live has since blanked, under their own ids;
// - what the event changed on its four map squares, applied to those squares as the running cache has them, because
//   live has rebuilt parts of two of them since.
// And halloween-2024-map.json beside it: the parts of the picture map's window, whose number live has since given to
// another one.
// Its NPCs, scenery, animations, varbits and rewards are still in the running cache and are only checked.
// Reads the running cache but never writes it. See docs/halloween-2024-source.md.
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
const {decodeArchivedType} = require(codec+'config/ArchivedTypeLoader');
const {NpcType} = require(codec+'config/npctype/NpcType');
const {LocType} = require(codec+'config/loctype/LocType');
const {ObjType} = require(codec+'config/objtype/ObjType');
const {FileStore} = require(codec+'cache/store/FileStore');
const {CacheIndexDat2} = require(codec+'cache/CacheIndex');
const {ArchiveTypeLoader} = require(codec+'config/TypeLoader');
const {ByteBuffer} = require(codec+'io/ByteBuffer');
const {CachePipeline} = require('../dist/game/cache/CachePipeline');

const BUNDLE = 'halloween-2024';
const DURING = 1953, BEFORE = 1943, SOURCE_CACHE = 'osrs-226_2024-10-23', REVISION = 226, TIMESTAMP = '2024-10-23T10:45:05.488992Z';
// The names of the event's configs are from a later dump: the one of its own week has none for them.
const DUMPS = 'https://github.com/Joshua-F/osrs-dumps', COMMIT = '3744a6e25912a2802d3f98cbe1caecac66aa4687';
const SYMBOL_FILES = {
  npc:'c9f0491b280fcbf11420e50a59beaacd8941d32012ca59fba68bbaad8d9d2fbb',
  loc:'14161af1930fb9867c0f28b274854b07481c6bd5a27500557b8ff82ece207539',
  obj:'408dd7b4df9b62821cda84d234568394e834ffd3b0c556b18b5d1b398b38a373',
  varbit:'6325a62f86e7e577cc7f4728d1c73021b1ee6ec8040015a3ab0fa566725dcb18',
};
const CONFIGS = 2, INTERFACES = 3, MAPS = 5, MODELS = 7, MODEL_FOOTER = 20;
/** The window "Look-at" opens on the map in the recording the source document names. */
const MAP_WINDOW = 889;
const constructors = {npc:NpcType, loc:LocType, obj:ObjType};
const configGroups = {npc:9, loc:6, obj:10, varbit:14};
/** South Falador Farm, Port Sarim, Draynor Village and the road north of it. */
const SQUARES = [[47,51], [47,50], [48,50], [48,51]].map(([x, y]) => (x << 8) | y);
const EVENT = /^(placeholder_)?hw24_/, ITEM = /^hw24_(map|seed_packet|pumpkin_.+)$/;
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));

function symbolsOf(file, expected) {
  const bytes = fs.readFileSync(file);
  assert.equal(digest(bytes), expected, 'Source hash checksum mismatch: '+path.basename(file));
  return new Map(bytes.toString('utf8').split(/\r?\n/).filter(Boolean).map(line => line.split('\t')).map(([id, name]) => [Number(id), name]));
}
function reader(store, keys = null) {
  const indexes = new Map(), archives = new Map();
  const index = id => indexes.get(id) ?? (indexes.set(id, CacheIndexDat2.fromStore(id, store)), indexes.get(id));
  // An archive is unpacked whole, and the object one holds 60,000 definitions.
  const archive = kind => archives.get(kind) ?? (archives.set(kind, index(CONFIGS).getArchive(configGroups[kind])), archives.get(kind));
  // In 2024 a square's terrain and its encrypted objects were two named groups; now they are two files of one.
  const old = region => {
    const name = (region >> 8)+'_'+(region & 255), row = keys.find(entry => entry.archive === MAPS && entry.mapsquare === region);
    assert.ok(row, 'No key for square '+name);
    const file = (letter, key) => index(MAPS).getArchive(index(MAPS).getArchiveId(letter+name), key).getFile(0).data;
    return {terrain:file('m'), locs:file('l', row.key)};
  };
  const now = region => { const group = index(MAPS).getArchive(region); return {terrain:group.getFile(0).data, locs:group.getFile(1).data}; };
  return {
    archive, config:(kind, id) => archive(kind).getFile(id)?.data, map:keys ? old : now,
    model:id => index(MODELS).archiveExists(id) ? index(MODELS).getFile(id, 0)?.data : undefined,
    window:id => Array.from(index(INTERFACES).getFileIds(id), file => ({component:file, data:index(INTERFACES).getFile(id, file).data})),
  };
}

const NONE = 0xffff, FLAG_BYTES = 3;
/** One part of an interface, by the fields a widget has in the client; those left at nothing are left out. */
function windowPart({component, data}) {
  const buf = new ByteBuffer(data), byte = () => buf.readUnsignedByte(), short = () => buf.readUnsignedShort();
  assert.equal(byte(), 0xff, 'Part '+component+' has the old format');
  const type = byte(), part = {component, type};
  short(); // contentType
  Object.assign(part, {rawX:buf.readShort(), rawY:buf.readShort(), rawWidth:short(), rawHeight:short(),
    widthMode:byte(), heightMode:byte(), xPositionMode:byte(), yPositionMode:byte()});
  const parent = short(), readers = {
    0:() => { short(); short(); part.noClickThrough = byte() === 1; },
    3:() => Object.assign(part, {color:buf.readInt(), filled:byte() === 1, opacity:byte()}),
    4:() => Object.assign(part, {fontId:short(), text:buf.readString(), lineHeight:byte(), xTextAlignment:byte(), yTextAlignment:byte(),
      textShadowed:byte() === 1, textColor:buf.readInt()}),
    5:() => { part.spriteId = buf.readInt(); short(); for (let left = 3; left > 0; left--) byte(); buf.readInt(); byte(); byte(); },
    6:() => {
      Object.assign(part, {modelId:short(), modelOffsetX:buf.readShort(), modelOffsetY:buf.readShort(),
        rotationX:short(), rotationY:short(), rotationZ:short(), modelZoom:short()});
      assert.equal(short(), NONE, 'Part '+component+' is animated');
      byte(); short();
    },
  };
  assert.equal(byte(), 0, 'Part '+component+' is hidden');
  readers[type]();
  for (let left = FLAG_BYTES; left > 0; left--) byte();
  buf.readString();
  const actions = Array.from({length:byte()}, () => buf.readString());
  if (actions.length) part.actions = actions;
  for (const [field, value] of Object.entries(part)) if (field !== 'component' && field !== 'type' && (value === 0 || value === false || value === '')) delete part[field];
  return parent === NONE ? part : {...part, parent};
}

/** A terrain file as its 4 x 64 x 64 tiles, each kept as the bytes that describe it. */
function terrainTiles(bytes) {
  const data = Buffer.from(bytes), tiles = [];
  let at = 0;
  for (let tile = 0; tile < 4 * 64 * 64; tile++) {
    const start = at;
    for (;;) {
      const code = data.readUInt16BE(at);
      at += 2;
      if (code === 0) break;
      if (code === 1) { at += 1; break; }
      if (code <= 49) at += 2;
    }
    tiles.push(data.subarray(start, at));
  }
  return {tiles, rest:data.subarray(at)};
}
/** The running cache's terrain with the tiles the event changed. */
function terrainWith(before, during, now) {
  const [a, b, c] = [before, during, now].map(terrainTiles);
  const changed = [];
  const tiles = c.tiles.map((tile, index) => {
    if (a.tiles[index].equals(b.tiles[index])) return tile;
    assert.ok(tile.equals(a.tiles[index]), 'A tile the event changed has changed since');
    changed.push(index);
    return b.tiles[index];
  });
  return {terrain:Buffer.concat([...tiles, c.rest]), changed:changed.length};
}
/** What the event added to and took from a square's objects, applied to the running cache's. */
function locsWith(before, during, now) {
  const key = loc => loc.id+':'+loc.position+':'+loc.flags, keys = rows => new Set(rows.map(key));
  const [a, b, c] = [before, during, now].map(decodeLocs), [was, had, has] = [a, b, c].map(keys);
  const added = b.filter(loc => !was.has(key(loc))), removed = keys(a.filter(loc => !had.has(key(loc))));
  for (const row of removed) assert.ok(has.has(row), 'An object the event took is gone: '+row);
  for (const loc of added) assert.ok(!has.has(key(loc)), 'An object the event added is there: '+key(loc));
  return {locs:[...c.filter(loc => !removed.has(key(loc))), ...added], added:added.length, removed:removed.size};
}

async function extractHalloween({cache, before:beforeCache, dumps}) {
  const symbols = Object.fromEntries(Object.entries(SYMBOL_FILES).map(([kind, hash]) => [kind, symbolsOf(path.join(dumps, 'symbols', kind+'.sym'), hash)]));
  const open = directory => reader(new FileStore(path.join(directory, 'cache')), JSON.parse(fs.readFileSync(path.join(directory, 'keys.json'), 'utf8')));
  const live = open(cache), earlier = open(beforeCache);
  await CachePipeline.initialize(server);
  const active = CachePipeline.getActive(), native = reader(CachePipeline.getStore());
  const cacheInfo = {name:active.name, game:'oldschool', environment:'live', revision:active.revision, timestamp:active.timestamp, size:0};
  const sourceCache = {...cacheInfo, name:SOURCE_CACHE, revision:REVISION, timestamp:TIMESTAMP};
  const loaders = Object.fromEntries(Object.entries(constructors).map(([kind, type]) => [kind, new ArchiveTypeLoader(type, cacheInfo, native.archive(kind))]));
  const context = {cacheInfo, counts:Object.fromEntries(Object.entries(loaders).map(([kind, loader]) => [kind, loader.getCount()])),
    currentDefinition:(kind, id) => ({name:loaders[kind].load(id).name, data:native.config(kind, id)})};
  const eventIds = kind => [...symbols[kind]].filter(([, symbol]) => EVENT.test(symbol)).map(([id]) => id);
  const decode = (kind, id, data, info) => decodeArchivedType(constructors[kind], id, {cacheInfo:info, dataBase64:Buffer.from(data).toString('base64')});

  const items = eventIds('obj').filter(id => ITEM.test(symbols.obj.get(id)));
  const bundle = createBundle({id:BUNDLE, sourceCache, context, roots:items.map(id => ({kind:'obj', id})), readDefinition:live.config,
    symbolFor:(kind, id) => symbols[kind].get(id), restoreItems:items});
  // The archive carries no model: each one its items draw must still be there. Live has re-saved models since, so what
  // has to match is the end of the file: the counts of its points and faces, and the lengths of its parts.
  const shape = bytes => bytes && bytes.slice(-MODEL_FOOTER);
  for (const row of bundle.definitions) {
    const {model} = decode(row.kind, row.sourceId, Buffer.from(row.dataBase64, 'base64'), sourceCache);
    assert.ok(same(shape(live.model(model)), shape(native.model(model))), `Model ${model} of ${row.symbol} changed`);
  }
  const parts = live.window(MAP_WINDOW).map(windowPart);
  for (const {component, modelId} of parts) if (modelId !== undefined) assert.ok(same(shape(live.model(modelId)), shape(native.model(modelId))), 'Model of map part '+component+' changed');
  const listed = kind => eventIds(kind).filter(id => kind !== 'obj' || !items.includes(id)).map(id => {
    assert.ok(live.config(kind, id) && native.config(kind, id), `${kind} ${symbols[kind].get(id)} is missing`);
    return {symbol:symbols[kind].get(id), id};
  });

  // The event's own objects are placed by the server instead, so the RuneLite gateway, which sends no map square, shows
  // them too.
  const objects = [], changes = [];
  const squares = SQUARES.map(region => {
    const [a, b, c] = [earlier, live, native].map(from => from.map(region));
    const ground = terrainWith(a.terrain, b.terrain, c.terrain), placed = locsWith(a.locs, b.locs, c.locs);
    const scenery = placed.locs.filter(loc => {
      const symbol = symbols.loc.get(loc.id);
      if (!EVENT.test(symbol)) return true;
      objects.push({symbol, x:(region >> 8) * 64 + ((loc.position >> 6) & 63), y:(region & 255) * 64 + (loc.position & 63),
        z:loc.position >> 12, shape:loc.flags >> 2, rotation:loc.flags & 3});
      return false;
    });
    changes.push({region, added:placed.added, removed:placed.removed, terrainTiles:ground.changed});
    const locs = encodeLocs(scenery);
    assert.equal(decodeLocs(locs).length, scenery.length);
    const packed = bytes => zlib.gzipSync(bytes, {level:9}).toString('base64');
    return {region, terrainGzipBase64:packed(ground.terrain), terrainSha256:digest(ground.terrain), locsGzipBase64:packed(locs), locsSha256:digest(locs)};
  });
  const cacheUrl = id => `https://archive.openrs2.org/caches/runescape/${id}`;
  const source = {url:cacheUrl(DURING), before:cacheUrl(BEFORE), revision:REVISION, cacheTimestamp:TIMESTAMP, symbols:DUMPS, symbolCommit:COMMIT, symbolFiles:SYMBOL_FILES};
  return {
    archive:{source, bundle, changes, objects, squares, varbits:listed('varbit'), locs:listed('loc'), npcs:listed('npc'), rewards:listed('obj')},
    map:{source:{url:source.url, cacheTimestamp:TIMESTAMP, group:MAP_WINDOW}, parts},
  };
}
/** One part a line, so a change shows as one. */
const mapText = ({source, parts}) => `{\n "source": ${JSON.stringify(source)},\n "parts": [\n${parts.map(part => '  '+JSON.stringify(part)).join(',\n')}\n ]\n}\n`;

async function main(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--check') options.check = true;
    else if (['--cache', '--before', '--dumps'].includes(args[index])) options[args[index].slice(2)] = path.resolve(args[++index]);
    else throw new Error('Unknown argument '+args[index]);
  }
  if (!options.cache || !options.before || !options.dumps) {
    throw new Error('Usage: node scripts/import-halloween-2024.cjs --cache <cache 1953: its cache folder and keys.json> --before <the same of 1943> --dumps <osrs-dumps checkout> [--check]');
  }
  const {archive, map} = await extractHalloween(options), sizes = {};
  for (const [name, text] of [['archive', JSON.stringify(archive, null, 1)+'\n'], ['map', mapText(map)]]) {
    const file = `plugins/world/seasonal/data/halloween-2024-${name}.json`, target = path.join(server, file);
    if (options.check) assert.equal(fs.readFileSync(target, 'utf8'), text, file+' differs');
    else fs.writeFileSync(target, text);
    sizes[file] = text.length;
  }
  console.log(JSON.stringify({files:sizes, checked:!!options.check, mapParts:map.parts.length, definitions:archive.bundle.definitions.length, objects:archive.objects.length,
    changes:archive.changes, varbits:archive.varbits.length, locs:archive.locs.length, npcs:archive.npcs.length, rewards:archive.rewards.length}));
}
module.exports = {extractHalloween};
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
