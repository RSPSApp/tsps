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
  for (const key of ["dueling", "returning", "games", "skills", "passage", "slayer", "glory", "digsite", "combat", "wealth", "scroll_book"]) assert.equal(charged(owner, key), false, key);
  assert.equal(charged(owner, "burning"), true);
  assert.equal(charged(character(2, 1), "dueling"), true, "another tier 2 relic");
  assert.equal(charged(character(4, 2), "dueling"), true, "Trailblazer Reloaded has no such relic");
  assert.equal(charged(new Player(null), "dueling"), true, "a main character");
});

test("Unnatural Selection offers every task with the master's own count, and superiors 1 in 25, for its owner only", () => {
  require("../plugins/modes/leaguerelics/UnnaturalSelection.LeagueRelics")({ onCustomEvent: (name, handler) => (hooks[name] = handler), emitCustomEvent() {} });
  const offer = (player) => { const r = { player, choices: 0, amount: null }; hooks["slayer:task-offer"](r); return r; };
  const owner = new Player(null);
  leagueOfPlayers.set(owner, 2);
  owner.setAttribute("league:relics", { 3: 2 });
  assert.equal(offer(owner).choices, 100);
  assert.equal(offer(owner).amount, "master", "no typed count");
  assert.equal(offer(owner).boss, true, "the master's boss task stays one of the choices");
  assert.equal(offer(character(2, 1)).choices, 0);
  const spawn = { player: owner, chance: 50 };
  hooks["slayer:superior-spawn"](spawn);
  assert.equal(spawn.chance, 25);
  const superior = {};
  hooks["slayer:superior-spawned"]({ player: owner, superior });
  const rewards = { player: owner, npc: superior, extraRolls: 0, drops: [] };
  hooks["slayer:superior-rewards"](rewards);
  assert.equal(rewards.extraRolls, 5, "six rolls in all, one of them the superior's own");
  const tertiary = { player: owner, npc: superior, rules: [] };
  hooks["npc-drops:tertiary-chance"](tertiary);
  assert.equal(tertiary.rules.length, 1, "a clue scroll for sure");
  const plain = { player: owner, npc: {}, rules: [] };
  hooks["npc-drops:tertiary-chance"](plain);
  assert.equal(plain.rules.length, 0, "not a superior of the relic's");
});

test("Fluid Strikes cuts non-fatal damage taken by 15% and quadruples hitpoints regen (not on top of a cape), for its owner only", () => {
  const lists = {};
  let cape = false;
  const api = new Proxy({ core, onCustomEvent: (name, handler) => (lists[name] = handler),
    emitCustomEvent: (name, event) => { if (name === "skillcape:has-perk") event.result = cape; } },
    { get: (target, key) => (key in target ? target[key] : () => {}) });
  require("../plugins/modes/leaguerelics/Trailblazer2020.LeagueRelics")(api);
  const owner = new Player(null);
  leagueOfPlayers.set(owner, 2);
  owner.setAttribute("league:relics", { 2: 2 });
  owner.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  owner.setHitpoints = () => owner;
  const incoming = (target, hit) => lists["combat:damage-apply"]({ target, hit });
  const hit = { damage: 20, getDamage() { return this.damage; }, setDamage(v) { this.damage = v; } };
  incoming(owner, hit);
  assert.equal(hit.damage, 17);
  const hitpoints = owner.getHitpoints();
  const fatal = { damage: hitpoints, getDamage() { return this.damage; }, setDamage(v) { this.damage = v; } };
  incoming(owner, fatal);
  assert.equal(fatal.damage, hitpoints, "a fatal hit is not reduced (Wiki, 4 November 2020)");
  const other = { damage: 20, getDamage() { return this.damage; }, setDamage(v) { this.damage = v; } };
  incoming(character(2, 1), other);
  assert.equal(other.damage, 20);
  const regen = { player: owner, amount: 1 };
  lists["stats:hitpoints-regen"](regen);
  assert.equal(regen.amount, 4);
  cape = true;
  const withCape = { player: owner, amount: 1, fast: true };
  lists["stats:hitpoints-regen"](withCape);
  assert.equal(withCape.amount, 2, "with a Hitpoints cape (30 second regen) it makes 4 a minute, not 8");
});

test("The Botanist: four-dose potions, 95% secondary saving, no boost decay, for its owner only", (t) => {
  const lists = {};
  const api = new Proxy({ core, persistAttribute() {}, onCustomEvent: (name, handler) => (lists[name] = [...(lists[name] ?? []), handler]) },
    { get: (target, key) => (key in target ? target[key] : () => {}) });
  require("../plugins/modes/leaguerelics/FriendlyForager.LeagueRelics")(api);
  require("../plugins/modes/leaguerelics/Botanist.LeagueRelics")(api);
  const fire = (name, event) => lists[name].forEach((handler) => handler(event));
  const owner = new Player(null);
  leagueOfPlayers.set(owner, 2);
  owner.setAttribute("league:relics", { 4: 1 });
  const pause = { player: owner, allowed: true };
  fire("stats:boost-decay", pause);
  assert.equal(pause.allowed, false);
  const pick = { player: owner, amount: 3 };
  fire("farming:pick", pick);
  assert.equal(pick.amount, 6, "doubled farming resources");
  const notMine = { player: character(2, 1), amount: 3 };
  fire("farming:pick", notMine);
  assert.equal(notMine.amount, 3);
  const grows = { player: owner, rate: 1 };
  fire("farming:player-growth-rate", grows);
  assert.equal(grows.rate, 5, "farming ticks every minute instead of five");
  const slow = { player: character(2, 1), rate: 1 };
  fire("farming:player-growth-rate", slow);
  assert.equal(slow.rate, 1);
  const other = { player: character(2, 1), allowed: true };
  fire("stats:boost-decay", other);
  assert.equal(other.allowed, true);

  t.mock.method(Math, "random", () => 0.5);
  const id = (gameval) => core.CacheDefinitions.getObjId(gameval);
  const mixing = (player) => ({
    player, recipe: { product: "3dose1attack" }, productId: id("3dose1attack"),
    consume: [{ id: id("guam_potion_unf"), count: 1 }, { id: id("eye_of_newt"), count: 1 }], returns: [],
  });
  const request = mixing(owner);
  fire("herblore:mix", request);
  assert.equal(request.consume[1].count, 0, "the secondary is saved at 95%");
  assert.match(core.ItemDefinition.forId(request.productId).getName(), /\(4\)$/);
  const plain = mixing(character(2, 1));
  fire("herblore:mix", plain);
  assert.equal(plain.consume[1].count, 1);
});

test("the ring of wealth keeps its charge for the relic's owner (RingOfWealth asks jewellery:use-charge)", () => {
  const ring = require("../plugins/items/RingOfWealth.plugin");
  ring.register(new Proxy({ core, emitCustomEvent: (name, event) => hooks[name]?.(event) }, { get: (target, key) => (key in target ? target[key] : () => ({})) }));
  const spent = (player) => {
    player.sendMessage = () => {};
    player.getInventory().refreshItems = () => {};
    player.getEquipment().refreshItems = () => {};
    let id = 11980;
    ring._test.consumeCharge(player, { getId: () => id, setId: (next) => { id = next; } });
    return id;
  };
  assert.equal(spent(character(2, 2)), 11980, "the owner's ring stays (5)");
  assert.equal(spent(character(2, 1)), 11982, "another tier 2 relic loses a charge");
});

test("Treasure Seeker (2020) drops every clue as a scroll box, without a limit, for its owner only (Wiki)", () => {
  const lists = {};
  require("../plugins/modes/leaguerelics/TreasureSeeker2020.LeagueRelics")({ onCustomEvent: (name, handler) => (lists[name] = handler) });
  const relic = Common.data.effects.treasureSeeker2020;
  const tiers = Common.catalog(2).tiers;
  const tier = tiers.findIndex((each) => each.relics.some((r) => r.key === relic.key));
  const owner = new Player(null);
  leagueOfPlayers.set(owner, 2);
  owner.setAttribute("league:relics", { [tier]: tiers[tier].relics.findIndex((r) => r.key === relic.key) + 1 });
  const boxes = (player) => { const r = { player, unlocked: false, capacity: null }; lists["treasure-trails:scroll-boxes"](r); return r; };
  assert.deepEqual(boxes(owner), { player: owner, unlocked: true, capacity: Infinity });
  assert.equal(boxes(new Player(null)).unlocked, false);
});
