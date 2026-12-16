// Run after `yarn build`: node --test tests/league-forager-herb-sack.test.cjs
// Friendly Forager's pouch shares its herbs with a herb sack the player carries (Wiki: Friendly Forager, "functions as a
// silklined herb sack, and shares an inventory with it"); without a sack it keeps them on the player as before.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Skill } = require("../dist/game/model/Skill");
const { Location } = require("../dist/game/model/Location");

let core;
const hooks = {};
const custom = {};
const itemActions = new Map();
const realRandom = Math.random;
let cycle = 100;
let realCycle;
let I;
let obj;
const { POUCH_STORE_ATTRIBUTE: FORAGER_STORE } = require("../plugins/modes/leaguerelics/FriendlyForager.LeagueRelics");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  obj = (name) => core.CacheDefinitions.getObjId(name);
  realCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
  GameConstants.setWorldProfile("league"); // a Trailblazer Reloaded world (the league type is the plugin config below)
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      for (const attached of lists[name]) attached(event);
    };
  };
  const api = new Proxy({
    core,
    persistAttribute() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? 4 : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    getAreaManager: () => ({ inMulti: () => false }),
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerMagicAttackAccuracyModifier() {},
    registerMagicDamageBonusModifier() {},
    registerMeleeAttackAccuracyModifier() {},
    registerRangedAttackAccuracyModifier() {},
    registerMeleeDefenseModifier() {},
    registerMagicDefenseModifier() {},
    registerWeaponProfile() {},
    registerRangedAmmoHandler() {},
    onItemAction: (name, actions) => itemActions.set(name, { ...(itemActions.get(name) ?? {}), ...actions }),
    onInterfaceActionButton: (ids, handler) => {
      for (const id of [].concat(ids)) on(`button:${id}`)(handler);
    },
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => {
      for (const handler of custom[name] ?? []) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
  require("../plugins/skills/herblore/Events.Herblore")(api);
});

afterEach(() => {
  Math.random = realRandom;
});

test.after(() => {
  core.World.getProcessCycle = realCycle;
});

function emit(name, payload) {
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
}

/** A real player of `profile`, logged in, with the given relic picks (tier index -> slot). */
function character(name, profile, picks = {}, leagueType = 4) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    player.setAttribute("league:relics", picks);
  }
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return player;
}

function cases(picks, league = 4) {
  return {
    relic: character("relic", "league", picks, league),
    without: character("without", "league", {}, league),
    other: character("other", "league", picks, league === 4 ? 5 : 4),
    main: character("main", "main"),
  };
}

function others(who) {
  return [who.without, who.other, who.main];
}

function banked(player, itemId) {
  return player.getBank(core.Bank.getTabForItem(player, itemId)).getAmount(itemId);
}

function xp(player, skill) {
  return player.getSkillManager().getExperience(skill);
}

const boost = (player, skill) => emit("skills:level-boost", { player, skill, boost: 0 }).boost;
const actions = (player, skill, kind, recipe = null) => emit("skills:actions-per-cycle", { player, skill, kind, recipe, actions: 1 }).actions;

const PRODIGY = { 0: 2 };
const MASTER = { 4: 2 };
const FORAGER = { 1: 2 };

const FORAGER_VI = { 1: 2 };
const sackId = (name) => {
  for (let id = 0; id < core.CacheDefinitions.getCounts().items; id++) {
    if (core.CacheDefinitions.getItem(id)?.name === name && core.CacheDefinitions.getItem(id).noteTemplate < 0) return id;
  }
  throw new Error(`no item ${name}`);
};

test("Forager (Demonic Pacts): with a herb sack carried, finds go into the sack's store and Check/Withdraw read it; without one they stay on the player", () => {
  const who = cases(FORAGER_VI, 6);
  const player = who.relic;
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  const skills = player.getSkillManager();
  skills.setMaxLevels(Skill.HERBLORE, 99, false);
  skills.setCurrentLevels(Skill.HERBLORE, 99, false);
  cycle = 1000;
  emit("mining:success", { player });
  const own = Object.values(player.getAttribute(FORAGER_STORE) ?? {}).reduce((a, b) => a + b, 0);
  assert.equal(own, 1, "no sack: the herb is on the player");

  const sack = sackId("Silklined herb sack");
  player.getInventory().adds(sack, 1);
  const item = player.getInventory().getItems().find((i) => i && i.getId() === sack);
  const guam = obj("unidentified_guam");
  const inSack = () => item.getMetaValue("farming:stored") ?? {};
  cycle = 1010;
  emit("mining:success", { player });
  const total = Object.values(inSack()).reduce((a, b) => a + b, 0);
  assert.equal(total, 2, "the earlier herb moved into the sack and the new one joined it");
  assert.deepEqual(player.getAttribute(FORAGER_STORE), {}, "nothing left on the player");

  // The pouch's own Fill lands in the sack's store too, up to the Demonic Pacts cap of 100.
  item.setMetaValue("farming:stored", { ...inSack(), [guam]: 85 });
  player.getInventory().adds(guam, 20);
  itemActions.get("Forager's pouch").Fill({ player });
  assert.equal(inSack()[guam], 100, "capped at 100 in the shared store");
  assert.equal(player.getInventory().getAmount(guam), 5, "the rest stays in the inventory");
  assert.equal((player.getAttribute(FORAGER_STORE) ?? {})[guam], undefined, "not kept on the player");

  // Check and the bank's/worn Empty Pouch read the sack too.
  const said = [];
  player.sendMessage = (text) => said.push(text);
  itemActions.get("Forager's pouch").Check({ player });
  assert.ok(said.some((line) => line.includes("100")), `Check lists the sack's 100 guam: ${said.join(" | ")}`);
  item.setMetaValue("farming:stored", { [guam]: 3 });
  itemActions.get("Forager's pouch")["Withdraw-all"]?.({ player });
  assert.deepEqual(item.getMetaValue("farming:stored"), {}, "Withdraw-all empties the sack's store");
  assert.equal(player.getInventory().getAmount(core.ItemDefinition.forId(guam).getNoteId()), 3);
});

const silkSack = (player, herbsIn) => {
  const sack = sackId("Silklined herb sack");
  player.getInventory().adds(sack, 1);
  const item = player.getInventory().getItems().find((i) => i && i.getId() === sack);
  item.setMetaValue("farming:stored", herbsIn);
  return item;
};

test("Forager: the pouch's own herbs that don't fit in the sack stay on the player", () => {
  const player = character("overflow", "league", FORAGER_VI, 6);
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  const guam = obj("unidentified_guam");
  const item = silkSack(player, { [guam]: 60 });
  player.setAttribute(FORAGER_STORE, { [guam]: 100 });
  itemActions.get("Forager's pouch").Check({ player });
  assert.deepEqual(item.getMetaValue("farming:stored"), { [guam]: 100 });
  assert.deepEqual(player.getAttribute(FORAGER_STORE), { [guam]: 60 }, "the 60 over the cap are kept");
});

test("Forager: logging in with old pouch-item herbs does not copy the sack's herbs", () => {
  const player = character("legacy", "league", FORAGER_VI, 6);
  const guam = obj("unidentified_guam"), marrentill = obj("unidentified_marentill");
  assert.ok(marrentill > 0);
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  player.getInventory().getItems().find((i) => i && i.getId() === I.FORAGERS_POUCH).setMetaValue(FORAGER_STORE, { [marrentill]: 5 });
  const item = silkSack(player, { [guam]: 40 });
  hooks.onPlayerLogin({ player, username: "legacy", isNewAccount: false, profile: "league" });
  itemActions.get("Forager's pouch").Check({ player });
  assert.deepEqual(item.getMetaValue("farming:stored"), { [guam]: 40, [marrentill]: 5 });
  assert.deepEqual(player.getAttribute(FORAGER_STORE), {});
});

test("Forager: a player without the relic or a pouch keeps the herb sack untouched", () => {
  const who = cases(FORAGER_VI, 6);
  const sack = sackId("Herb sack");
  for (const player of others(who)) {
    player.getInventory().adds(sack, 1);
    cycle += 10;
    emit("mining:success", { player });
    const item = player.getInventory().getItems().find((i) => i && i.getId() === sack);
    assert.deepEqual(item.getMetaValue("farming:stored") ?? {}, {}, `${player.getUsername()}'s sack stays empty`);
  }
});
