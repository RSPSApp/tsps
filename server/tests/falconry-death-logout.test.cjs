// Run after `yarn build`: node --test tests/falconry-death-logout.test.cjs
//
// The falcon and its glove are Matthias': a death gives them back before the player's items are sorted, and a logout
// on the grounds keeps the glove on, as in the 14 recordings that begin there (docs/falconry.md). Real players,
// deaths, logouts and saves.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Context = require("../plugins/skills/hunter/Context.Hunter");
const Catching = require("../plugins/skills/hunter/Catching.Hunter");

const LEFT = "As you leave, Matthias' falcon flies back to him.";
const LEFT_PREY = "Your falcon has left its prey. You see it heading back toward the falconer.";
const GROUNDS = [2376, 3606, 0], LUMBRIDGE = [3222, 3218, 0];
let core, api, EMPTY, PERCHED;
const sorted = [];

before(async () => {
  ({ core, api } = await World.start([GROUNDS, LUMBRIDGE]));
  [EMPTY, PERCHED] = [core.ItemIdentifiers.FALCONERS_GLOVE, core.ItemIdentifiers.FALCONERS_GLOVE_2];
  api.onPlayerDeathDrops(({ items, untradeables }) => sorted.push(...[...items, ...untradeables].map((item) => item.getId())));
});
after(() => World.stop());

const worn = (it) => it.getEquipment().get(core.Equipment.WEAPON_SLOT).getId();
const owned = (it) => [it.getInventory(), it.getEquipment(), ...it.getBanks()]
  .reduce((sum, container) => sum + (container ? container.getAmount(EMPTY) + container.getAmount(PERCHED) : 0), 0);
const said = (it, line) => it.messages.filter((message) => message === line).length;
const falcons = () => World.npcs((npc) => npc.getId() === spotted().falcon).length;
const spotted = () => Context.H.data.falconry.find(({ npc }) => npc === core.NpcIdentifiers.SPOTTED_KEBBIT);

function falconer(t) {
  const it = World.player(t, GROUNDS);
  it.getSkillManager().setMaxLevels(core.Skill.HUNTER, 99, false).setCurrentLevel(core.Skill.HUNTER, 99, false);
  it.getInventory().adds(core.ItemIdentifiers.COINS, 500);
  Catching.hire({ player: it });
  assert.equal(worn(it), PERCHED);
  it.messages.length = 0;
  return it;
}

/** Sends the falcon at a spotted kebbit; `ticks` later it is on its catch, or still in the air. */
function send(it, { hits = true, ticks = 0 } = {}) {
  const kebbit = api.spawnNpc({ id: spotted().npc, x: 2379, y: 3606, z: 0, wanderRadius: 0 });
  const random = Math.random;
  Math.random = () => (hits ? 0 : 0.999);
  try { Catching.catchNpc({ player: it, npc: kebbit, npcId: spotted().npc }); } finally { Math.random = random; }
  assert.equal(worn(it), EMPTY);
  World.tick(ticks);
}

/** What the player's save holds, on a new character logging in. */
function loginAgain(t, it) {
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(it), codec.replacer.bind(codec));
  const next = World.player(t, LUMBRIDGE);
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  save.applyToPlayer(next);
  core.PluginManager.emitPlayerLogin({ player: next, username: next.getUsername() });
  next.messages.length = 0;
  return next;
}

function leaveWorld(it) {
  core.PluginManager.emitPlayerLogout({ player: it, username: it.getUsername() });
}

const DEATHS = {
  "with little else": () => {},
  "with a full set of better items": (it) => {
    for (const name of ["TWISTED_BOW", "SCYTHE_OF_VITUR", "ELYSIAN_SPIRIT_SHIELD", "ABYSSAL_WHIP", "DRAGON_CLAWS", "FIRE_CAPE"]) {
      it.getInventory().adds(core.ItemIdentifiers[name], 1);
    }
  },
  "to another player": (it, t) => {
    it.getInventory().adds(core.ItemIdentifiers.ABYSSAL_WHIP, 1);
    it.getCombat().addDamage(World.player(t, [2377, 3606, 0]), 99);
  },
};
for (const [how, prepare] of Object.entries(DEATHS)) {
  for (const [where, act] of [["on the glove", () => {}], ["on its catch", (it) => send(it, { ticks: 6 })]]) {
    test(`a death ${how}, the falcon ${where}: both go back to Matthias, once and with the line`, (t) => {
      const it = falconer(t);
      const before = falcons();
      prepare(it, t);
      act(it);
      sorted.length = 0;
      it.setHitpoints(0);
      it.appendDeath();
      World.tick(12);
      assert.notEqual(it.getLocation().getX(), GROUNDS[0], "respawned");
      assert.equal(owned(it), 0);
      assert.equal(sorted.some((id) => id === EMPTY || id === PERCHED), false, "not among the death's items");
      assert.equal(said(it, LEFT), 1);
      assert.equal(falcons(), before, "no falcon left behind");
    });
  }
}

test("a death without the falcon says nothing of it", (t) => {
  const it = World.player(t, GROUNDS);
  it.setHitpoints(0);
  it.appendDeath();
  World.tick(12);
  assert.equal(said(it, LEFT), 0);
});

test("a logout on the grounds keeps the glove and falcon, which still leave with the player afterwards", (t) => {
  const it = falconer(t);
  leaveWorld(it);
  assert.equal(said(it, LEFT), 0);
  const again = loginAgain(t, it);
  World.tick(3);
  assert.equal(again.getLocation().getX(), GROUNDS[0]);
  assert.equal(worn(again), PERCHED, "243/920733 t0");
  core.TeleportHandler.teleport(again, new core.Location(...LUMBRIDGE), core.TeleportType.NORMAL, false);
  World.tick(10);
  assert.equal(owned(again), 0);
  assert.equal(said(again, LEFT), 1);
});

test("a logout with the falcon on its catch: it leaves with its line and the glove stays empty", (t) => {
  const it = falconer(t);
  const before = falcons();
  send(it, { ticks: 6 });
  assert.equal(falcons(), before + 1);
  leaveWorld(it);
  assert.equal(said(it, LEFT_PREY), 1, "7d7d54a6 t456");
  assert.equal(falcons(), before);
  const again = loginAgain(t, it);
  World.tick(3);
  assert.equal(worn(again), EMPTY, "243/923435 t0");
  assert.equal(owned(again), 1);
});

test("a logout with the falcon in the air puts it back on the glove", (t) => {
  for (const hits of [true, false]) {
    const it = falconer(t);
    const before = falcons();
    send(it, { hits, ticks: 1 });
    leaveWorld(it);
    const again = loginAgain(t, it);
    World.tick(8);
    assert.equal(worn(again), PERCHED);
    assert.equal(owned(again), 1);
    assert.equal(falcons(), before, "nothing caught after the logout");
  }
});

test("a logout off the grounds, or while dying, keeps nothing", (t) => {
  const away = falconer(t);
  away.setLocation(new core.Location(...LUMBRIDGE));
  leaveWorld(away);
  assert.equal(owned(away), 0);
  const dying = falconer(t);
  dying.setHitpoints(0);
  leaveWorld(dying);
  assert.equal(owned(dying), 0);
});

test("at login a glove in the inventory or the bank goes back to Matthias, and other items stay", (t) => {
  const it = World.player(t, LUMBRIDGE);
  const { COINS, ABYSSAL_WHIP } = core.ItemIdentifiers;
  it.getInventory().adds(PERCHED, 1);
  it.getInventory().adds(EMPTY, 1);
  it.getInventory().adds(COINS, 7);
  for (const id of [ABYSSAL_WHIP, PERCHED, COINS]) it.getBank(0).add(new core.Item(id, 1), false);
  const again = loginAgain(t, it);
  assert.equal(owned(again), 0);
  assert.equal(again.getInventory().getAmount(COINS), 7);
  assert.deepEqual(again.getBank(0).getValidItems().map((item) => item.getId()), [ABYSSAL_WHIP, COINS]);
});

test("a glove worn off the grounds at login goes back at the next step", (t) => {
  const it = World.player(t, LUMBRIDGE);
  it.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(PERCHED, 1));
  const again = loginAgain(t, it);
  World.tick(2);
  assert.equal(owned(again), 0);
});
