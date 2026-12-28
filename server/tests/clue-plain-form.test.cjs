// Run after `yarn build`: node --test tests/clue-plain-form.test.cjs
//
// An ornamented or recoloured item counts as the plain item it came from for clue outfit, STASH
// and Falo matching, while an exact item list still rejects another item of the same clue group.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Catalogue = require("../plugins/treasuretrails/trails/Catalogue.TreasureTrails");
const OrnamentKits = require("../plugins/items/OrnamentKits.plugin");
const Falo = require("../plugins/treasuretrails/trails/Falo.TreasureTrails");

let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  OrnamentKits.register(PM.createApi("OrnamentKitsTest"));
  PM.emitServerStartup({});
  Falo(PM.createApi("FaloTest"));
});

test("clue items match a listed plain item through the ornamented form, without accepting another item of its clue group", () => {
  const plainOf = (itemId) => {
    const query = { itemId, plainId: null };
    PM.emitCustomEvent("ornament-kits:plain-form", query);
    return query.plainId;
  };
  assert.equal(plainOf(26486), 9185, "Rune crossbow (or) resolves to Rune crossbow");
  assert.equal(plainOf(27123), 24288, "Dagon'hai hat (or) resolves to Dagon'hai hat");
  assert.equal(plainOf(26714), 11826, "Armadyl helmet (or) resolves to Armadyl helmet");
  assert.equal(Catalogue.matchesTrailItem(core, 26486, { anyOf: [9185] }, plainOf), true);
  assert.equal(Catalogue.matchesTrailItem(core, 26486, { anyOf: [9185] }), false, "the resolver is what brings the plain id in");
  assert.equal(Catalogue.matchesTrailItem(core, 27123, { anyOf: [24288] }, plainOf), true);
  assert.equal(Catalogue.matchesTrailItem(core, 26714, { anyOf: [11826] }, plainOf), true);
  assert.equal(Catalogue.matchesTrailItem(core, 26486, { group: 37 }, plainOf), true);
  assert.equal(Catalogue.matchesTrailItem(core, 26482, { anyOf: [4151] }, plainOf), true, "Abyssal whip (or)");

  const zamorak = [10474, 10456, 1724, 10444, 12904, 33036];
  assert.equal(Catalogue.matchesTrailItem(core, 10474, { anyOf: zamorak }, plainOf), true, "Zamorak stole");
  assert.equal(Catalogue.matchesTrailItem(core, 10456, { anyOf: zamorak }, plainOf), true, "Zamorak mitre");
  assert.equal(Catalogue.matchesTrailItem(core, 10472, { anyOf: zamorak }, plainOf), false, "a Guthix stole is not a Zamorak item");
  assert.equal(Catalogue.matchesTrailItem(core, 10454, { anyOf: zamorak }, plainOf), false, "a Guthix mitre is not a Zamorak item");
  assert.equal(Catalogue.matchesTrailItem(core, 10472, { group: 3 }, plainOf), true, "a group requirement still accepts any stole");

  const song = { answer: { anyOf: [9185] } };
  assert.equal(Falo.isAnswer(song, 26486), true, "Falo accepts Rune crossbow (or)");
  const commonSong = { answer: { anyOf: zamorak } };
  assert.equal(Falo.isAnswer(commonSong, 10472), false, "Falo rejects a Guthix stole for Zamorak's items");

  // Wiki (STASH): the blue mystic (or) pieces cannot be used instead of the plain pieces.
  const api = PM.createApi("CatalogueTest");
  const viaCatalogue = (itemId) => Catalogue.plainFormOf(api, itemId);
  for (const [orId, plainId, name] of [
    [26531, plainOf(26531), "Mystic hat (or)"],
    [26533, plainOf(26533), "Mystic robe top (or)"],
    [26535, plainOf(26535), "Mystic robe bottom (or)"],
    [26537, plainOf(26537), "Mystic gloves (or)"],
  ]) {
    assert.notEqual(plainId, null, `${name} has a plain form in the ornament table`);
    assert.equal(viaCatalogue(orId), null, `${name} is excluded from clue matching`);
    assert.equal(Catalogue.matchesTrailItem(core, orId, { anyOf: [plainId] }, viaCatalogue), false, `${name} does not count as its plain piece`);
  }
  // Wiki (Imbued ancient cape): Zarosian, not an imbued Zamorak cape.
  assert.equal(viaCatalogue(34633), null, "Imbued ancient cape is excluded from clue matching");
  assert.equal(Catalogue.matchesTrailItem(core, 34633, { anyOf: [21791, 21793, 21795] }, viaCatalogue), false, "Imbued ancient cape does not count for a god's imbued cape");
  assert.equal(Falo.isAnswer({ answer: { anyOf: [21791, 21793, 21795] } }, 34633), false, "Falo refuses the Imbued ancient cape");
});
