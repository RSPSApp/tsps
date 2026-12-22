// Run after `yarn build`: node --test tests/animation-overrides.test.cjs
// The Trailblazer Reloaded reward scrolls: death, Vengeance, alchemy and home teleport overrides.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const Overrides = require("../plugins/combat/AnimationOverrides.plugin");
const HomeTeleports = require("../plugins/combat/HomeTeleports.plugin");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const api = PluginManager.createApi("AnimationOverridesTest");
  core = api.core;
  Overrides.register(api);
  HomeTeleports.register(PluginManager.createApi("HomeTeleportsTest"));
});

function fakePlayer(items = []) {
  const attributes = new Map();
  const held = new Set(items);
  const log = { animations: [], graphics: [], configs: [], varbits: [], dialogues: [] };
  const sender = new Proxy({}, {
    get: (_target, name) => (...args) => {
      if (name === "sendConfig") log.configs.push(args);
      if (name === "sendVarbit") log.varbits.push(args);
      return sender;
    },
  });
  return {
    log, held,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getInventory: () => ({ contains: (id) => held.has(id), deleteNumber: (id) => held.delete(id) }),
    getDialogueManager: () => ({ startDialogues: (chain) => log.dialogues.push([...chain.getDialogues().values()]) }),
    performAnimation: (animation) => log.animations.push(animation.getId()),
    performGraphic: (graphic) => log.graphics.push(graphic.id),
    isRegistered: () => true,
  };
}

const emit = (name, payload) => (PluginManager.emitCustomEvent(name, payload), payload);
const toggle = (player, slot) => Overrides._test.toggle({ player, groupId: 525, childId: 8, slot, opId: 1 });

/** Unlocks `kind` and leaves only the Reloaded look enabled. */
function onlyReloaded(player, kind) {
  player.setAttribute(`animation-override:${kind}-unlocked`, true);
  player.setAttribute(`animation-override:${kind}-toggles`, 2);
}

test("reading a scroll consumes it, unlocks the override and sends its varbit", () => {
  const player = fakePlayer();
  const itemId = core.ItemIdentifiers.TRAILBLAZER_RELOADED_DEATH_SCROLL;
  player.held.add(itemId);
  Overrides._test.readScroll({ player, itemId });
  const options = player.log.dialogues[0][1];
  options.action.executeOption(1);
  assert.equal(player.held.has(itemId), false);
  assert.deepEqual(player.log.varbits, [[17328, 1]]);
  assert.deepEqual(player.log.animations, [10625]);
});

test("the picker keeps a locked entry off and the last entry on", () => {
  const player = fakePlayer();
  Overrides._test.openPicker(player, "vengeance");
  toggle(player, 1);
  assert.equal(player.getAttribute("animation-override:vengeance-toggles"), undefined);
  player.setAttribute("animation-override:vengeance-unlocked", true);
  toggle(player, 1);
  toggle(player, 0);
  toggle(player, 1);
  assert.equal(player.getAttribute("animation-override:vengeance-toggles"), 2);
});

test("the home teleport's picker ignores another list's toggle", () => {
  const player = fakePlayer();
  player.setAttribute("animation-override:alchemy-unlocked", true);
  Overrides._test.openPicker(player, "alchemy");
  HomeTeleports._test.toggleAnimation({ player, groupId: 525, childId: 8, slot: 1, opId: 1 });
  assert.equal(player.getAttribute("home-teleport:animation-toggles"), undefined);
});

test("dying, Vengeance and alchemy take the Reloaded look only when enabled", () => {
  const plain = fakePlayer();
  emit("player:dying", { player: plain });
  assert.deepEqual(plain.log.animations, []);
  assert.equal(emit("magic:vengeance-graphic", { player: plain, graphic: 726 }).graphic, 726);

  const player = fakePlayer();
  for (const kind of ["death", "vengeance", "alchemy"]) onlyReloaded(player, kind);
  emit("player:dying", { player });
  assert.deepEqual([player.log.animations, player.log.graphics], [[10629], [2610]]);
  assert.equal(emit("magic:vengeance-graphic", { player, graphic: 726 }).graphic, 2605);
  const high = emit("magic:alchemy-policy", { player, high: true, animation: 713, graphic: 113 });
  assert.deepEqual([high.animation, high.graphic], [10624, 2609]);
  const low = emit("magic:alchemy-policy", { player, high: false, animation: 712, graphic: 112 });
  assert.deepEqual([low.animation, low.graphic], [10623, 2608]);
});

test("Death opens the death picker only for a player who has unlocked an override", () => {
  const player = fakePlayer();
  emit("death-animations:choose", { player });
  assert.deepEqual(player.log.configs, []);
  player.setAttribute("animation-override:death-unlocked", true);
  emit("death-animations:choose", { player });
  assert.deepEqual(player.log.configs, [[4559, 4092], [4561, 1]]);
});

test("the spells' Animation option opens their picker", () => {
  const player = fakePlayer();
  const { widgetId } = core.CacheDefinitions.getSpellByName("High Level Alchemy");
  const event = { player, groupId: widgetId >> 16, childId: widgetId & 0xffff, buttonId: widgetId, opId: 10 };
  Overrides._test.spellAnimationOption(event);
  assert.equal(event.handled, true);
  assert.deepEqual(player.log.configs[0], [4559, 4095]);
});

test("a default death after a Reloaded one plays no Reloaded respawn", () => {
  const player = fakePlayer();
  onlyReloaded(player, "death");
  emit("player:dying", { player });
  player.setAttribute("animation-override:death-toggles", 1);
  emit("player:dying", { player });
  assert.equal(player.getAttribute("animation-override:respawn"), false);
});

test("the home teleport scroll unlocks picker entry 7", () => {
  assert.equal(core.CacheDefinitions.getObjId("league_4_home_teleport_scroll"), 28705);
  const player = fakePlayer();
  player.setAttribute("home-teleport:animations-unlocked", 1 << 7);
  HomeTeleports._test.toggleAnimation({ player, groupId: 525, childId: 8, slot: 7, opId: 1 });
  assert.equal(player.getAttribute("home-teleport:animation-toggles"), 1 | (1 << 7));
});

test("the Raging Echoes scrolls: a death animation of its own and the Astral Contact override", () => {
  const player = fakePlayer();
  const { RAGING_ECHOES_DEATH_SCROLL: death, RAGING_ECHOES_ASTRAL_CONTACT_SCROLL: astral } = core.ItemIdentifiers;
  for (const itemId of [death, astral]) {
    player.held.add(itemId);
    Overrides._test.readScroll({ player, itemId });
    player.log.dialogues.at(-1)[1].action.executeOption(1);
    assert.equal(player.held.has(itemId), false);
  }
  assert.deepEqual(player.log.varbits, [[17583, 1]]);
  assert.deepEqual(player.log.configs.filter(([varp]) => varp === 4565), [[4565, 3]], "Astral Contact unlocks by its varp, Default kept");
  const fresh = fakePlayer();
  Overrides._test.sendState({ player: fresh });
  assert.deepEqual(fresh.log.configs.filter(([varp]) => varp === 4565), [[4565, 1]], "Default is unlocked at login");
  Overrides._test.openPicker(player, "death");
  toggle(player, 2);
  toggle(player, 0);
  assert.equal(player.getAttribute("animation-override:death-toggles"), 4);
  Overrides._test.openPicker(player, "contact");
  toggle(player, 1);
  toggle(player, 0);
  player.log.animations.length = 0;
  player.log.graphics.length = 0;
  emit("player:dying", { player });
  emit("magic:npc-contact-cast", { player });
  assert.deepEqual(player.log.animations, [11902, 11904]);
  assert.deepEqual(player.log.graphics, [3053, 3055]);
  const locked = fakePlayer();
  emit("magic:npc-contact-cast", { player: locked });
  assert.deepEqual(locked.log.animations, []);
});
