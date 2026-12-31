const fs = require("fs");
const path = require("path");
const Assets = require("../tools/cache-editor/Assets.CacheEditor.cjs");
const { clientRequirements } = require("./ClientRequirements");
const ROOT = path.resolve(__dirname, "../..");
const { readArtwork, readLoginScreenSettings } = require("./ClientArtwork");

/**
 * Sprites the cache doesn't have, `data/sprites/<id>[-name].png`, from id 30000 like custom
 * interfaces: the welcome screen's rsps.app banner is 30000. The browser client fetches one the
 * first time a component shows it; runelite-gateway adds the same files to the cache it serves.
 */
const SPRITES_DIRECTORY = path.resolve(process.cwd(), "data/sprites");
const FILE_NAME = /^(\d+)(?:-[a-z0-9-]+)?\.png$/;
const WELCOME_BANNER_SPRITE = 30000;
let getWorldClientProfile, interfaces;
let requiredClientPlugins = [];
let assetPacks = [];

function pluginsLoaded({ files = [] } = {}) {
  requiredClientPlugins = clientRequirements(files);
}

let sprites = new Map();

function loadSprites(directory = SPRITES_DIRECTORY) {
  const loaded = new Map();
  if (!fs.existsSync(directory)) return loaded;
  for (const file of fs.readdirSync(directory).sort()) {
    const match = FILE_NAME.exec(file);
    if (match) loaded.set(Number(match[1]), fs.readFileSync(path.join(directory, file)).toString("base64"));
  }
  return loaded;
}

/** GET /api/sprites lists the ids; /api/sprites/<id> is { id, png } with the PNG in base64. */
function spritesResource(_query, segments) {
  if (!segments.length) {
    const ids = [...new Set([...sprites.keys(), ...Assets.assetsOf(ROOT).filter(asset => asset.kind === "sprite").map(asset => asset.id)])];
    if (!sprites.has(WELCOME_BANNER_SPRITE) && readArtwork("banner")) ids.push(WELCOME_BANNER_SPRITE);
    return ids;
  }
  if (segments.length !== 1) return undefined;
  const id = Number(segments[0]);
  const png = (id === WELCOME_BANNER_SPRITE ? readArtwork("banner") : null) ?? sprites.get(id) ?? Assets.sprite(ROOT, id)?.png;
  return png === undefined ? undefined : { id, png };
}

function loginScreenResource(_query, segments) {
  if (segments.length) return undefined;
  const jpg = readArtwork("background");
  const clientProfile = getWorldClientProfile(requiredClientPlugins);
  const interfacePack = interfaces?.preloadHash();
  return { ...readLoginScreenSettings(), ...(interfacePack && { interfacePack }), ...(assetPacks.length && { assetPacks }), ...(clientProfile && { clientProfile }), ...(jpg ? { jpg } : {}) };
}

function provideSprites(event) {
  event.sprites = sprites;
  event.setPacks = hashes => { assetPacks = hashes; };
}

function confirmInterfaces({ player }) {
  const hash = interfaces?.preloadHash();
  if (hash) player.getPacketSender().sendContentData("server", [{ key: "interfacePack", rows: [hash] }]);
}

module.exports = {
  name: "CustomSprites",
  description: "Serves the world's own sprites (data/sprites) to the browser client over the content API.",
  _test: { loadSprites, spritesResource },
  register(api) {
    interfaces = api.core.CustomInterfaceRegistry;
    getWorldClientProfile = api.core.WorldDefinition.getWorldClientProfile;
    assetPacks = [];
    sprites = loadSprites();
    api.onPlayerLogin(confirmInterfaces);
    api.onCustomEvent("plugins:loaded", pluginsLoaded);
    api.onCustomEvent("cache:providers", provideSprites);
    api.registerContentEndpoint("sprites", spritesResource);
    api.registerContentEndpoint("login-screen", loginScreenResource);
    api.log("registered", { sprites: [...sprites.keys()] });
  },
};
