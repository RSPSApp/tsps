"use strict";

// Used by the Hub packager after checking paths and expanded sizes. No plugin code is loaded.
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Files = require("../plugins/world/CustomAnimationFiles.cjs");
const Assets = require("../plugins/tools/cache-editor/Assets.CacheEditor.cjs");

const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function buildPack(root, cache, definitions) {
  const files = Files.readFolder(root);
  const assets = {};
  const chunks = [];
  let size = 0;
  function add(bytes) {
    const offset = size;
    size += bytes.length;
    if (!bytes.length || size > 64 * 1024 ** 2) throw new Error("Invalid client pack size");
    chunks.push(bytes);
    return [offset, bytes.length];
  }
  const maps = new Map();
  for (const group of ["models", "sprites", "animations", "graphics"]) {
    if (!cache[group]) continue;
    const entries = assets[group] = Object.create(null);
    for (const alias of Object.keys(cache[group]).sort()) {
      const file = cache[group][alias];
      const bytes = files.get(file);
      if (group === "models") {
        if (!bytes || bytes.length > Assets.ASSET_KINDS.model.maxBytes || !Assets.isCacheModel(bytes))
          throw new Error("Invalid cache model " + file);
        entries[alias] = add(bytes);
      } else if (group === "sprites") {
        Assets.decodeSprite(bytes);
        entries[alias] = add(bytes);
      } else if (group === "graphics") {
        const data = files.get(file + "/spotanim.dat");
        Files.readSpotanim(new Uint8Array(data), file);
        const links = JSON.parse(files.get(file + "/graphic.json") ?? "{}");
        if (!links || typeof links !== "object" || Array.isArray(links) || Object.keys(links).some(k => !["model", "animation"].includes(k)))
          throw new Error("Invalid graphic links in " + file);
        entries[alias] = { data: data.toString("base64"), ...links };
      } else {
        const checked = Files.animationFiles(Files.readFolder(path.join(root, file)), file, definitions);
        // Normalize frame indices once. The world assigns its own group at startup.
        const { data } = Files.animationRow(checked, 0, "", 0);
        const frames = checked.keyframes ? [checked.keyframes] : [...checked.frames.values()];
        const row = entries[alias] = { data, frames: frames.map(add) };
        for (const [id, bytes] of checked.customFrameMaps) {
          const hash = sha(bytes);
          if (maps.has(id) && maps.get(id).hash !== hash) throw new Error("Conflicting frame map " + id);
          if (!maps.has(id)) maps.set(id, { hash, range: add(bytes) });
          (row.maps ??= {})[id] = maps.get(id);
        }
      }
    }
  }
  const bytes = Buffer.concat(chunks);
  return { bytes, metadata: { hash: sha(bytes), size, assets } };
}

async function main() {
  const [directory, output] = process.argv.slice(2);
  const { cache } = JSON.parse(fs.readFileSync(path.join(directory, "plugin.json")));
  let definitions;
  if (cache.animations) {
    const { Server } = require("../dist/Server");
    Server.installProductionPathResolver();
    const { CachePipeline } = require("../dist/game/cache/CachePipeline");
    definitions = require("../dist/game/cache/CacheDefinitions").CacheDefinitions;
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
  }
  const { bytes, metadata } = buildPack(path.join(directory, "cache"), cache, definitions);
  fs.mkdirSync(output, { recursive: true });
  if (bytes.length) fs.writeFileSync(path.join(output, metadata.hash + ".bin"), bytes);
  fs.writeFileSync(path.join(directory, "asset-pack.json"), JSON.stringify(metadata));
}

module.exports = { buildPack };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
