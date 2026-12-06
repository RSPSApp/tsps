// Run after `yarn build`: node --test tests/league-eternal-jeweller.test.cjs
// Eternal Jeweller (Trailblazer League 2020): its grants are the Wiki's six pieces, and the pieces it
// covers spend no charge for a character of league 2 who chose it, and for nobody else.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

const hooks = {};
let core;
let Common;
let leagueOfPlayers = new Map();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const api = new Proxy({
    core,
    persistAttribute() {},
    emitCustomEvent(name, event) { if (name === "league:profile" && leagueOfPlayers.has(event.player)) event.league = leagueOfPlayers.get(event.player); },
    onCustomEvent: (name, handler) => (hooks[name] = handler),
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  Common.init(api);
  require("../plugins/modes/leaguerelics/EternalJeweller.LeagueRelics")(api);
});

/** Tier 2's pick is slot `slot` (Fairy's Flight 1, Eternal Jeweller 2, Last Recall 3). */
function character(league, slot) {
  const player = new Player(null);
  leagueOfPlayers.set(player, league);
  player.setAttribute("league:relics", { 1: slot });
  return player;
}
const charged = (player, key) => { const use = { player, key, free: false }; hooks["jewellery:use-charge"](use); return !use.free; };

test("the relic grants the Wiki's six pieces, as real items", () => {
  const relic = Common.catalog(2).tiers[1].relics.find((each) => each.key === "eternal-jeweller");
  assert.equal(relic.requiresBank, true);
  assert.deepEqual(relic.grants.map((id) => core.CacheDefinitions.getItem(id).name.replace(/ \(/, "(")),
    ["Ring of dueling(8)", "Ring of returning(5)", "Ring of wealth(5)", "Games necklace(8)", "Skills necklace(6)", "Necklace of passage(5)"]);
});

test("the covered pieces are free for the relic's owner only; burning amulets are not covered", () => {
  const owner = character(2, 2);
  for (const key of ["dueling", "returning", "games", "skills", "passage", "slayer", "glory", "digsite", "combat"]) assert.equal(charged(owner, key), false, key);
  assert.equal(charged(owner, "burning"), true);
  assert.equal(charged(character(2, 1), "dueling"), true, "another tier 2 relic");
  assert.equal(charged(character(4, 2), "dueling"), true, "Trailblazer Reloaded has no such relic");
  assert.equal(charged(new Player(null), "dueling"), true, "a main character");
});
