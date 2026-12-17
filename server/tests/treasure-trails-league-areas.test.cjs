// Run after `yarn build`: node --test tests/treasure-trails-league-areas.test.cjs
// The league clue rule (Wiki Demonic_Pacts_League/Relics: "Players will only receive clue steps they can access
// within an unlocked region") on the real area data: a Varlamore-only Demonic Pacts character was given the easy
// emote step "Cheer at the games room" in Burthorpe, whose map square (34,77) no area named, so it read as open.
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const Common = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
const Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
const attachTrails = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const Runtime = attachTrails;
const League = require("../plugins/treasuretrails/trails/LeagueAreas.TreasureTrails");
const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");

const VARLAMORE = 21, ASGARNIA = 3, DESERT = 6;
const handlers = new Map();
const state = { league: 6, unlocked: [VARLAMORE] };
const api = new Proxy({
  core,
  onCustomEvent: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
  emitCustomEvent: (name, payload) => { for (const handler of handlers.get(name) ?? []) handler(payload); },
  getPluginConfig: (_, fallback) => fallback,
}, { get: (target, name) => (name in target ? target[name] : () => {}) });
Common.init(api);
attachTrails(api);
api.onCustomEvent("league:profile", query => { query.league = state.league; });
api.onCustomEvent("league:areas", query => { query.unlocked = state.league == null ? [] : [...state.unlocked]; });
api.onCustomEvent("league:area-at", query => {
  query.area = state.league == null && !query.base ? null : Regions.areaAt(query.base ? null : state.league, query.x, query.y);
  query.key = query.area == null ? null : Common.area(query.area).key;
});
const player = {};
const step = (tier, key) => Runtime.data(byName.get(tier)).steps.find(entry => entry.key === key);
const given = (tier, key) => League.openSteps(player, Runtime.data(byName.get(tier)).rollable).some(entry => entry.key === key);
function as(league, unlocked, body) {
  Object.assign(state, { league, unlocked });
  try { body(); } finally { Object.assign(state, { league: 6, unlocked: [VARLAMORE] }); }
}

test("a Varlamore-only Demonic Pacts character is never given the Burthorpe Games Room emote step", () => {
  assert.ok(step("easy", "cluehelper_emote_easy_5"), "the cache's easy emote 'Cheer at the games room'");
  assert.equal(given("easy", "cluehelper_emote_easy_5"), false);
  as(6, [VARLAMORE, ASGARNIA], () => assert.equal(given("easy", "cluehelper_emote_easy_5"), true, "with Asgarnia unlocked it is"));
  as(null, [], () => assert.equal(given("easy", "cluehelper_emote_easy_5"), true, "off a league it is"));
});

test("a step only Sailing reaches is never given to a league character, and still is off a league", () => {
  as(6, [VARLAMORE, ASGARNIA, DESERT, 2, 4, 5, 7, 8, 11, 20], () => assert.equal(given("easy", "cluehelper_emote_easy_sail"), false, "the Pandemonium"));
  as(null, [], () => assert.equal(given("easy", "cluehelper_emote_easy_sail"), true));
});

test("a kill step follows where its NPCs spawn", () => {
  const crocodile = step("elite", "cluehelper_cryptic_elite_crocodile");
  assert.ok(crocodile.sites.length > 0, "crocodiles have world spawns");
  assert.equal(League.stepOpen(player, crocodile), false, "crocodiles live in the desert");
  as(6, [VARLAMORE, DESERT], () => assert.equal(League.stepOpen(player, crocodile), true));
  assert.equal(League.stepOpen(player, step("elite", "cluehelper_cryptic_elite_earth_nagua")), true, "earth nagua live in Varlamore");
});

test("every clue step tile belongs to an area, is Sailing-only, or is open on the Wiki (audit script)", () => {
  for (const league of ["4", "5", "6"]) {
    execFileSync(process.execPath, [path.join(__dirname, "..", "scripts", "audit-league-clue-areas.cjs"), league], { stdio: "pipe" });
  }
});
