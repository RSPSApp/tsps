"use strict";
// Re-export retained original archive bytes for a new target cache. Never bypass the registry's
// cache binding or rewrite source bytes: validate both targets, native assets and replacement CRCs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const codec = "../dist/game/cache/codec/rs/";
const { ArchivedDefinitionRegistry } = require(codec + "config/ArchivedDefinitionRegistry");

function retargetBundle(bundle, before, after) {
  new ArchivedDefinitionRegistry(before).replace([bundle]);
  const result = JSON.parse(JSON.stringify(bundle));
  result.targetCache = { name: after.cacheInfo.name, game: after.cacheInfo.game, revision: after.cacheInfo.revision };
  const next = { ...after.counts };
  for (const row of result.definitions) {
    if (row.expectedCurrentCrc === undefined) row.id = next[row.kind]++;
    // The new registry verifies every retained replacement against its original expected CRC.
  }
  new ArchivedDefinitionRegistry(after).replace([result]);
  return result;
}

function openCache(directory) {
  const { FileStore } = require(codec + "cache/store/FileStore");
  const { CacheIndexDat2 } = require(codec + "cache/CacheIndex");
  const { ArchiveNpcTypeLoader } = require(codec + "config/npctype/NpcTypeLoader");
  const { ArchiveLocTypeLoader } = require(codec + "config/loctype/LocTypeLoader");
  const { ArchiveObjTypeLoader } = require(codec + "config/objtype/ObjTypeLoader");
  const { ArchiveTypeLoader } = require(codec + "config/TypeLoader");
  const { SeqType } = require(codec + "config/seqtype/SeqType");
  const info = JSON.parse(fs.readFileSync(path.join(directory,"info.json"),"utf8"));
  const revision = info.builds[0].major;
  const cacheInfo = {name:`osrs-${revision}_${info.timestamp.slice(0,10)}`,game:info.game,revision,environment:info.environment,timestamp:info.timestamp,size:info.size};
  const store = new FileStore(directory), configs = CacheIndexDat2.fromStore(2,store), models = CacheIndexDat2.fromStore(7,store);
  const groups = {npc:9,loc:6,obj:10,seq:12};
  const archives = Object.fromEntries(Object.entries(groups).map(([kind,id])=>[kind,configs.getArchive(id)]));
  const loaders = {npc:new ArchiveNpcTypeLoader(cacheInfo,archives.npc),loc:new ArchiveLocTypeLoader(cacheInfo,archives.loc),obj:new ArchiveObjTypeLoader(cacheInfo,archives.obj),seq:new ArchiveTypeLoader(SeqType,cacheInfo,archives.seq)};
  const context = {cacheInfo,counts:Object.fromEntries(Object.entries(loaders).map(([kind,loader])=>[kind,loader.getCount()])),currentDefinition:(kind,id)=>({name:loaders[kind].load(id).name,data:archives[kind].getFile(id)?.data})};
  return {store,models,configs,context,archives};
}

function validateAssets(source, before, after) {
  // Comparing the two native targets preserves previously accepted historical/current asset choices.
  for (const row of source.models ?? []) {
    const old = before.models.getArchiveReference(row.id), next = after.models.getArchiveReference(row.id);
    assert.ok(old && next,`Missing native model ${row.id}`);
    assert.equal(next.crc>>>0,old.crc>>>0,`Native model changed ${row.id}`);
  }
  const archivedSeq = new Set(source.bundle.definitions.filter(r=>r.kind==="seq").map(r=>r.sourceId));
  for (const row of source.sequences ?? []) {
    const id = row.id ?? row.sourceId;
    if (archivedSeq.has(id)) continue;
    const old = before.archives.seq.getFile(id)?.data, next = after.archives.seq.getFile(id)?.data;
    assert.ok(old && next,`Missing native animation ${id}`);
    assert.deepEqual(Buffer.from(next),Buffer.from(old),`Native animation changed ${id}`);
  }
  for (const row of source.varbits ?? []) {
    const old = before.configs.getFile(14,row.id)?.data, next = after.configs.getFile(14,row.id)?.data;
    assert.ok(old && next,`Missing varbit ${row.id}`);
    assert.deepEqual(Buffer.from(next),Buffer.from(old),`Varbit changed ${row.id}`);
  }
}

function migrate(source, before, after) {
  validateAssets(source,before,after);
  return {...source,bundle:retargetBundle(source.bundle,before.context,after.context)};
}
function main(args) {
  const [oldDirectory,newDirectory,input,output] = args;
  assert.ok(output,"Usage: node scripts/migrate-archived-definitions.cjs <old-cache> <new-cache> <input> <output>");
  const before=openCache(oldDirectory),after=openCache(newDirectory);
  try {
    const result=migrate(JSON.parse(fs.readFileSync(input,"utf8")),before,after);
    const bytes=JSON.stringify(result,null,2)+"\n";
    const second=JSON.stringify(migrate(JSON.parse(fs.readFileSync(input,"utf8")),before,after),null,2)+"\n";
    assert.equal(second,bytes,"Export is deterministic");
    fs.writeFileSync(output,bytes);
    console.log(JSON.stringify({input,output,definitions:result.bundle.definitions.length,target:result.bundle.targetCache,sha256:crypto.createHash("sha256").update(bytes).digest("hex")}));
  } finally {before.store.close();after.store.close();}
}
module.exports={retargetBundle,validateAssets,migrate};
if(require.main===module)try{main(process.argv.slice(2));}catch(error){console.error(error);process.exitCode=1;}
