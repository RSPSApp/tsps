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

const VARLAMORE = 21, KARAMJA = 2, ASGARNIA = 3, KANDARIN = 4, DESERT = 6, WILDERNESS = 11;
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
api.onCustomEvent("league:areas", query => {
  query.unlocked = state.league == null ? [] : [...state.unlocked];
  query.unlockedKeys = query.unlocked.map(id => Common.area(id).key);
});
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

test("the Fortis Grand Museum yawn needs Kandarin, where its turquoise robe top is sold (live gives Varlamore's other four)", () => {
  assert.equal(given("easy", "cluehelper_emote_easy_vm01"), false);
  const varlamore = Runtime.data(byName.get("easy")).rollable.filter(entry => entry.location && Regions.areaAt(6, entry.location.x, entry.location.y) === VARLAMORE);
  const offered = League.openSteps(player, varlamore).map(entry => entry.key).sort();
  assert.equal(offered.length, 4, `Aldarin bank, the Hunter Guild, Ranulph and Quetzacalli Gorge: ${offered}`);
  as(6, [VARLAMORE, KANDARIN], () => assert.equal(given("easy", "cluehelper_emote_easy_vm01"), true));
  as(null, [], () => assert.equal(given("easy", "cluehelper_emote_easy_vm01"), true, "off a league it is"));
});

test("steps Demonic Pacts' changelog and relic footnote gate by area are given only with those areas", () => {
  const everything = [VARLAMORE, KARAMJA, ASGARNIA, KANDARIN, 5, DESERT, 7, 8, WILDERNESS, 20];
  const bjr = step("hard", "cluehelper_fairyring_hard_4");
  as(6, [VARLAMORE, KARAMJA, KANDARIN], () => assert.equal(League.stepOpen(player, bjr), false, "BJR 1123 without Asgarnia"));
  as(6, [VARLAMORE, KARAMJA, KANDARIN, ASGARNIA], () => assert.equal(League.stepOpen(player, bjr), true, "BJR 1123 with all three"));
  const pyramid = step("hard", "cluehelper_emote_hard_4");
  as(6, [VARLAMORE, DESERT], () => assert.equal(League.stepOpen(player, pyramid), false, "the agility pyramid cheer with the Desert alone"));
  as(6, [VARLAMORE, DESERT, WILDERNESS], () => assert.equal(League.stepOpen(player, pyramid), true, "with the Wilderness"));
  as(6, [VARLAMORE, DESERT, KANDARIN], () => assert.equal(League.stepOpen(player, pyramid), true, "or Kandarin"));
  for (const key of ["cluehelper_coordinate_master_11", "cluehelper_emote_master_16"]) {
    as(6, everything, () => assert.equal(League.stepOpen(player, step("master", key)), false, `${key} is never given in Demonic Pacts`));
    as(5, everything, () => assert.equal(League.stepRuleMet(player, step("master", key)), true, `${key}: the rule is Demonic Pacts'`));
  }
});

test("steps Raging Echoes' changelog gates by area are given only with those areas", () => {
  const MORYTANIA = 5, TIRANNWN = 7, FREMENNIK = 8;
  const iban = step("master", "cluehelper_emote_master_7");
  as(5, [VARLAMORE, KARAMJA, TIRANNWN], () => assert.equal(League.stepOpen(player, iban), false, "Iban's temple with Tirannwn alone"));
  as(5, [VARLAMORE, TIRANNWN, KANDARIN], () => assert.equal(League.stepOpen(player, iban), false, "Iban's temple without Morytania"));
  as(5, [VARLAMORE, TIRANNWN, KANDARIN, MORYTANIA], () => assert.equal(League.stepOpen(player, iban), true, "Iban's temple with all three"));
  const flowers = step("elite", "cluehelper_emote_elite_11");
  as(5, [VARLAMORE, KARAMJA, FREMENNIK], () => assert.equal(League.stepOpen(player, flowers), false, "flowers meet snow without Kandarin"));
  as(5, [VARLAMORE, FREMENNIK, KANDARIN], () => assert.equal(League.stepOpen(player, flowers), true, "flowers meet snow with Kandarin"));
});

test("every clue step tile belongs to an area, is Sailing-only, or is open on the Wiki (audit script)", () => {
  for (const league of ["4", "5", "6"]) {
    execFileSync(process.execPath, [path.join(__dirname, "..", "scripts", "audit-league-clue-areas.cjs"), league], { stdio: "pipe" });
  }
});

test("Trailblazer gives no Falo, Sherlock or music steps", () => {
  const all = (tier) => Runtime.data(byName.get(tier)).rollable;
  const banned = [all("easy").find((s) => s.family === "music"), all("master").find((s) => s.falo), all("elite").find((s) => s.skill),
    all("master").find((s) => s.family === "skillchallenge" && s.target !== "none")];
  const threePart = all("master").find((s) => s.family === "skillchallenge" && s.target === "none");
  for (const step of banned) {
    assert.ok(step);
    as(2, [2], () => assert.equal(League.stepRuleMet(player, step), false, step.key));
    as(4, [2], () => assert.equal(League.stepRuleMet(player, step), true, step.key));
  }
  as(2, [2], () => assert.equal(League.stepRuleMet(player, threePart), true));
});

test("Trailblazer Reloaded drops the Sir Vyvin cryptic and gates the Grand Exchange pink skirt on Kandarin", () => {
  as(4, [KANDARIN], () => assert.equal(League.stepRuleMet(player, step("master", "cluehelper_cryptic_master_sir_vyvin")), false));
  as(4, [], () => assert.equal(League.stepRuleMet(player, step("easy", "cluehelper_emote_easy_12")), false));
  as(4, [KANDARIN], () => assert.equal(League.stepRuleMet(player, step("easy", "cluehelper_emote_easy_12")), true));
});
