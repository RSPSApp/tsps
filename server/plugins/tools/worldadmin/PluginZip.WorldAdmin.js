const fs = require("node:fs");
const path = require("node:path");
const { wrap } = require("node:module");
const { Script } = require("node:vm");
const { crc32, inflateRawSync } = require("node:zlib");
const { validateClientPlugins } = require("../../world/ClientRequirements");
const AdmZip = require("adm-zip");
const { HttpError, MAX_PLUGIN_BYTES } = require("./Http.WorldAdmin");

const PACKAGE_ID = /^[a-z][a-z0-9-]{0,63}$/;
const PACKAGE_VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const RELEASES = "https://github.com/RSPSApp/tsps-plugins/releases/download";

function parseManifest(text) {
  const { format, id, name, version, description, config, category, cache, assetPack, resources, requiredClientPlugins } = JSON.parse(text);
  if (assetPack !== undefined && (!assetPack || !/^[a-f0-9]{64}$/.test(assetPack.hash) ||
      !Number.isSafeInteger(assetPack.size) || assetPack.size < 0 || assetPack.size > MAX_PLUGIN_BYTES ||
      !assetPack.assets || typeof assetPack.assets !== "object" || Array.isArray(assetPack.assets))) throw new Error("Invalid asset pack");
  if (resources !== undefined && (!resources || typeof resources !== "object" || Array.isArray(resources) ||
    !Object.entries(resources).every(([key, kind]) => /^[a-z0-9][a-z0-9_-]*$/.test(key) && ["skill", "quest", "shop", "interface"].includes(kind)))) throw new Error("Invalid plugin resources");
  if (requiredClientPlugins !== undefined) validateClientPlugins(requiredClientPlugins);
  if (format !== 1 || typeof id !== "string" || !PACKAGE_ID.test(id) ||
      typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name) ||
      typeof version !== "string" || !PACKAGE_VERSION.test(version) ||
      typeof description !== "string" || description.length > 500) {
    throw new Error("Invalid plugin manifest");
  }
  if (cache !== undefined && (!cache || typeof cache !== "object" || Array.isArray(cache) ||
      !Object.values(cache).every(group => group && typeof group === "object" && !Array.isArray(group) && Object.values(group).every(file => typeof file === "string")))) throw new Error("Invalid cache paths");
  const schema = config && typeof config === "object" && !Array.isArray(config) ? config : undefined;
  return { format, id, name, version, description, ...(assetPack && { assetPack }), ...(resources && { resources }), ...(requiredClientPlugins && { requiredClientPlugins }), ...(cache && { cache }), ...(schema && { config: schema }), ...(typeof category === "string" && category.trim() && category.length <= 80 && { category: category.trim() }) };
}

function readEntry(entry) {
  const { size, compressedSize, method, encrypted, crc } = entry.header;
  if (entry.isDirectory || encrypted || ![0, 8].includes(method) || size < 1 || size > MAX_PLUGIN_BYTES) {
    throw new Error("Unsupported ZIP entry");
  }
  const compressed = entry.getCompressedData();
  if (compressed.length !== compressedSize) throw new Error("Incomplete ZIP entry");
  const data = method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: size });
  if (data.length !== size || crc32(data) !== crc) throw new Error("Damaged ZIP entry");
  return data;
}

const extensions = { items: ".json", npcs: ".json", objects: ".json", models: ".dat", sprites: ".png" };
const folders = {
  animations: ["seq.dat", /^(?:seq\.dat|keyframes\.dat|framemap-\d+\.dat|frames\/\d+-\d+\.dat|info\.json)$/],
  graphics: ["spotanim.dat", /^(?:spotanim\.dat|graphic\.json|info\.json)$/],
};

function readAssets(cache = {}, entries) {
  const assets = new Map();
  function take(name) {
    const entry = entries.get(name);
    if (!entry) throw new Error(`Missing ${name}`);
    entries.delete(name);
    assets.set(name, readEntry(entry));
  }
  for (const [group, declarations] of Object.entries(cache)) {
    if (!Object.hasOwn(extensions, group) && !Object.hasOwn(folders, group)) throw new Error("Invalid cache group");
    for (const [alias, relative] of Object.entries(declarations)) {
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(alias) ||
          !relative.split("/").every(part => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part) && !part.endsWith("."))) {
        throw new Error("Invalid cache declaration");
      }
      const name = "cache/" + relative;
      if (Object.hasOwn(extensions, group)) {
        if (!name.endsWith(extensions[group])) throw new Error("Invalid asset type");
        take(name);
      } else {
        const [required, pattern] = folders[group];
        take(name + "/" + required);
        for (const key of entries.keys()) {
          if (key.startsWith(name + "/") && pattern.test(key.slice(name.length + 1))) take(key);
        }
      }
    }
  }
  if (entries.size) throw new Error("Unexpected files");
  return assets;
}

function readPluginZip(body) {
  try {
    if (body.length > MAX_PLUGIN_BYTES) throw new Error("ZIP too large");
    const entries = new Map();
    const names = new Set();
    let total = 0;
    for (const entry of new AdmZip(body).getEntries()) {
      const key = entry.entryName.toLowerCase();
      total += entry.header.size;
      if (total > MAX_PLUGIN_BYTES || names.has(key) || ((entry.attr >>> 16) & 0xf000) === 0xa000) {
        throw new Error("Oversized or invalid ZIP");
      }
      names.add(key);
      entries.set(entry.entryName, entry);
    }
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const manifest = parseManifest(decoder.decode(readEntry(entries.get("plugin.json"))));
    entries.delete("plugin.json");
    const file = `${manifest.name}.plugin.js`;
    const source = decoder.decode(readEntry(entries.get(file)));
    entries.delete(file);
    const assets = readAssets(manifest.cache, entries);
    new Script(wrap(source), { filename: file });
    return { manifest, file, source, assets };
  } catch {
    throw new HttpError(400, "Invalid plugin ZIP. Include plugin.json, its matching .plugin.js and only declared cache assets. Maximum 64 MiB compressed and expanded.");
  }
}

async function downloadPluginRelease(packageId, version) {
  if (typeof packageId !== "string" || !PACKAGE_ID.test(packageId) ||
      typeof version !== "string" || !PACKAGE_VERSION.test(version)) {
    throw new HttpError(400, "Invalid plugin package ID or version.");
  }
  const options = { redirect: "manual", signal: AbortSignal.timeout(15000) };
  const releaseUrl = `${RELEASES}/${packageId}-v${version}/${packageId}-${version}.zip`;
  let zip;
  try {
    let response = await fetch(releaseUrl, options);
    if (response.status === 302) {
      await response.body?.cancel();
      const asset = new URL(response.headers.get("location"));
      if (asset.origin !== "https://release-assets.githubusercontent.com" || asset.username || asset.password) {
        throw new Error("Unexpected release asset URL");
      }
      response = await fetch(asset, options);
    }
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_PLUGIN_BYTES) {
      await response.body?.cancel();
      throw new Error("Invalid release response");
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_PLUGIN_BYTES) throw new Error("Release exceeds the upload limit");
      chunks.push(chunk);
    }
    zip = Buffer.concat(chunks, size);
  } catch {
    throw new HttpError(502, "Could not download the plugin ZIP from GitHub.");
  }

  const release = readPluginZip(zip);
  if (release.manifest.id !== packageId || release.manifest.version !== version) {
    throw new HttpError(502, "The downloaded plugin does not match the requested release.");
  }
  return release;
}

function savePluginZip(directory, { manifest, file, source, assets }, existingPlugins) {
  const imported = path.join(directory, "imported");
  const destination = path.join(imported, manifest.id);
  const key = manifest.name.toLowerCase();
  if (existingPlugins.some((plugin) => [plugin.name, path.basename(plugin.file, ".plugin.js")]
    .some((name) => name.toLowerCase().replace(/[^a-z0-9]/g, "") === key))) {
    throw new HttpError(409, "A plugin with that name is already installed.");
  }
  fs.mkdirSync(imported, { recursive: true });
  if (!fs.lstatSync(imported).isDirectory()) throw new Error("Invalid imported plugin directory");
  if (fs.existsSync(destination)) throw new HttpError(409, "That plugin package is already installed.");

  const staging = fs.mkdtempSync(path.join(path.dirname(directory), ".plugin-upload-"));
  try {
    fs.writeFileSync(path.join(staging, "plugin.json"), JSON.stringify(manifest));
    fs.writeFileSync(path.join(staging, file), source);
    for (const [name, bytes] of assets) {
      const target = path.join(staging, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes, { flag: "wx" });
    }
    fs.renameSync(staging, destination);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function deletePluginZip(directory, packageId) {
  if (typeof packageId !== "string" || !PACKAGE_ID.test(packageId)) {
    throw new HttpError(400, "Invalid plugin package ID.");
  }
  const imported = path.join(directory, "imported");
  const destination = path.join(imported, packageId);
  const manifestFile = path.join(destination, "plugin.json");
  const missing = () => new HttpError(404, "Installed plugin package not found.");
  if (!fs.lstatSync(imported, { throwIfNoEntry: false })?.isDirectory() ||
      !fs.lstatSync(destination, { throwIfNoEntry: false })?.isDirectory() ||
      !fs.lstatSync(manifestFile, { throwIfNoEntry: false })?.isFile()) throw missing();

  let manifest;
  try { manifest = parseManifest(fs.readFileSync(manifestFile, "utf8")); }
  catch { throw missing(); }
  if (manifest.id !== packageId) throw missing();

  const entry = path.join(destination, `${manifest.name}.plugin.js`);
  const cachedEntry = fs.lstatSync(entry, { throwIfNoEntry: false })?.isFile() ? require.resolve(entry) : undefined;
  fs.rmSync(destination, { recursive: true, maxRetries: 3 });
  // Running hooks survive until restart, but a new upload should show as pending.
  if (cachedEntry) delete require.cache[cachedEntry];
}

module.exports = { readPluginZip, downloadPluginRelease, savePluginZip, deletePluginZip };
