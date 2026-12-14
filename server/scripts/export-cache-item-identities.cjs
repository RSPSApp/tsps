#!/usr/bin/env node
// Native item identity input for osrsreboxed-db's cache-bound tradeability export.
// Does not load custom items, archived definitions or the world configuration.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { FileStore } = require("../dist/game/cache/codec/rs/cache/store/FileStore");
const { CacheIndexDat2 } = require("../dist/game/cache/codec/rs/cache/CacheIndex");
const { ArchiveObjTypeLoader, PostProcessedObjTypeLoader } = require("../dist/game/cache/codec/rs/config/objtype/ObjTypeLoader");

function exportIdentities(directory) {
  const info = JSON.parse(fs.readFileSync(path.join(directory, "info.json"), "utf8"));
  const revision = info.builds[0].major;
  const cacheInfo = { name: `osrs-${revision}_${info.timestamp.slice(0, 10)}`, game: info.game, revision, environment: info.environment, timestamp: info.timestamp, size: info.size };
  const store = new FileStore(directory);
  try {
    const configs = CacheIndexDat2.fromStore(2, store);
    const loader = new PostProcessedObjTypeLoader(new ArchiveObjTypeLoader(cacheInfo, configs.getArchive(10)));
    const items = [];
    for (let id = 0; id < loader.getCount(); id++) {
      const item = loader.load(id);
      items.push({ id, name: item.name, placeholderTemplate: item.placeholderTemplate });
    }
    return JSON.stringify({ revision, items }) + "\n";
  } finally { store.close(); }
}
module.exports = { exportIdentities };
if (require.main === module) {
  const [directory, output] = process.argv.slice(2);
  if (!directory || !output) throw new Error("Usage: node scripts/export-cache-item-identities.cjs <cache> <output>");
  fs.writeFileSync(output, exportIdentities(directory));
}
