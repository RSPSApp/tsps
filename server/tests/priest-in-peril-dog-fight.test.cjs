// Run after `yarn build`: node --test tests/priest-in-peril-dog-fight.test.cjs
//
// The dog's fight in Priest in Peril: a copy of the mausoleum of the player's own, against seven public rsprox.com
// recordings on normal worlds (docs/quests/priest-in-peril/README.md). Real packets in real world ticks, every plugin, the
// real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const CLOSED = 1579, OPEN = 1581, TRAPDOOR = [3405, 3507], LADDER = 17385, GATE = 3444;
const BY_TRAPDOOR = [3405, 3506, 0], YARD = [3405, 3502, 0];
const LANDING = [3405, 9906, 0], GUARDIAN_TILE = [3405, 9900, 0], GUARDIAN = 3487;
const FIGHT_BASE = [3392, 9880]; // the copy's south-west corner on the map
const AGREED = "priest-in-peril:door-answered";
const DOWN = 827, UP = 828, GUARDIAN_DEATH = 20;
const CLIMBED = "You climb down through the trapdoor...";
const STAGE_STARTED = 10, STAGE_KILLED = 20;
const SPAM = 105, MESSAGE_BOX = 229, LOCKED = 2402;
let core;

before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3405, 3507], [3405, 9900]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
/** The real world tick, with the tick the player last changed tile. */
h.tick = (f) => {
  f.tick++;
  const from = where(f).join();
  core.World.process();
  if (where(f).join() !== from) f.stepped = f.tick;
};

/** The copy the player is in, and where they stand on the map it copies. */
const copyOf = (f) => {
  const area = f.player.getPrivateArea();
  return area?.toSource ? area : null;
};
const onMap = (f, location = f.player.getLocation()) => {
  const at = copyOf(f)?.toSource(location) ?? location;
  return [at.getX(), at.getY(), at.getZ()];
};
const guardians = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.getId() === GUARDIAN && copyOf(f)?.contains(npc.getLocation()));

function actor(t, { stage = STAGE_STARTED, agreed = true, at = BY_TRAPDOOR, items = [] } = {}) {
  const f = h.actor(t, { stage, at, items, done: [] });
  f.player.setAttribute(AGREED, agreed);
  h.quest().setStage(f.player, stage);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.HITPOINTS, core.Skill.DEFENCE, core.Skill.MAGIC]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  h.ticks(f, 8); // a fresh login is busy for its first ticks
  return f;
}
const click = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const inCopy = (f, [x, y]) => {
  const area = copyOf(f);
  return [area.getBaseX() + x - FIGHT_BASE[0], area.getBaseY() + y - FIGHT_BASE[1]];
};
async function climbDown(f) {
  if (core.MapObjects.get(CLOSED, new core.Location(...TRAPDOOR, 0), null)) {
    await click(f, CLOSED, TRAPDOOR);
    h.ticks(f, 3);
  }
  f.messages.length = f.animations.length = 0;
  await click(f, OPEN, TRAPDOOR);
  for (let i = 0; i < 12 && onMap(f)[1] < 9000; i++) h.tick(f);
  assert.deepEqual(onMap(f), LANDING);
}
async function kill(f) {
  const [guardian] = guardians(f);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_SCIMITAR, 1));
  guardian.setHitpoints(1);
  let died = null;
  const animate = guardian.performAnimation.bind(guardian);
  guardian.performAnimation = (animation) => { if (animation.getId() === GUARDIAN_DEATH) died = f.tick; return animate(animation); };
  await f.connection.dispatch([{ type: "npc_option", index: guardian.getIndex(), clickType: 2 }]);
  for (let i = 0; i < 200 && h.stage(f) !== STAGE_KILLED; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_KILLED);
  return died;
}

// b63de824bdba4e69aa92d65753388aa8 tick 522, ff298b272aa3422bacb43862f3a02bec 17755, cd06b7e1b28f4a0b89f455018a1cbbd6 587,
// fe1eb0e6708f4afc83d109e92ec258de 578, e17eda3ce5a24aaea111ee7aba5d8353 7847, fa1a85db5eac42f38cefcc2750ca4b91 19932,
// 6128eda81d784b418a1c97bb20e92d65 624.
test("the climb to the dog lands in a copy of the player's own, with a guardian made for it", async (t) => {
  const f = actor(t), g = actor(t);
  for (const one of [f, g]) {
    await climbDown(one);
    assert.ok(copyOf(one), "a copy of the map");
    assert.equal(guardians(one).length, 1);
    assert.deepEqual(onMap(one, guardians(one)[0].getSpawnPosition()), GUARDIAN_TILE);
    assert.deepEqual(one.animations.map(({ id }) => id), [DOWN]);
    assert.ok(!one.messages.some(({ text }) => text === CLIMBED), "no climb message on the way to the dog");
  }
  assert.notEqual(copyOf(f), copyOf(g));
  assert.notEqual(guardians(f)[0], guardians(g)[0]);
});

// b63de824 ticks 552-554, ff298b27 17901-17903, cd06b7e1 602-604, fe1eb0e6 590-592, fa1a85db 20178-20180, 6128eda8 764-766.
test("the dog dies, the quest moves on two ticks later without a word, and it does not come back", async (t) => {
  const f = actor(t);
  await climbDown(f);
  const died = await kill(f);
  assert.equal(f.tick - died, 2);
  h.ticks(f, 60);
  assert.equal(h.shown(f), null);
  assert.equal(guardians(f).length, 0);
  assert.ok(copyOf(f), "the player is still down there");
});

// b63de824 ticks 566 (the gate) and 574-577 (after the dog); cd06b7e1 ticks 611-613.
test("the copy's gate is locked, and its ladder goes up to the yard and ends it", async (t) => {
  const f = actor(t);
  await climbDown(f);
  const copy = copyOf(f);
  await click(f, GATE, inCopy(f, [3405, 9895]));
  for (let i = 0; i < 12 && !f.messages.some(({ text }) => text === "The gate is securely locked."); i++) h.tick(f);
  assert.deepEqual(onMap(f), [3405, 9895, 0]);
  const { tick } = f.messages.find(({ text }) => text === "The gate is securely locked.");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), MESSAGE_BOX);
  assert.ok(f.calls.some((call) => call.name === "sendSoundEffect" && call.args[0] === LOCKED && call.tick === tick));
  h.ticks(f, 3);
  f.animations.length = 0;
  await click(f, LADDER, inCopy(f, [3405, 9907]));
  for (let i = 0; i < 20 && copyOf(f); i++) {
    if (!f.animations.some(({ id }) => id === UP)) f.walked = f.stepped;
    h.tick(f);
  }
  assert.deepEqual(where(f), BY_TRAPDOOR);
  assert.equal(f.animations.at(-1).tick - f.walked, 2, "two ticks after the last step");
  assert.equal(f.tick - f.animations.at(-1).tick, 1);
  h.ticks(f, 2);
  assert.ok(![...core.World.getNpcs()].some((npc) => npc && copy.contains(npc.getLocation())), "its guardian is gone");
});

test("a second climb makes a new guardian; after the dog it is the ordinary mausoleum, with live's message as spam", async (t) => {
  const f = actor(t);
  await climbDown(f);
  const [first] = guardians(f);
  f.player.moveTo(new core.Location(...BY_TRAPDOOR));
  h.ticks(f, 3);
  assert.equal(copyOf(f), null);
  await climbDown(f);
  assert.equal(guardians(f).length, 1);
  assert.notEqual(guardians(f)[0], first);
  await kill(f);
  f.player.moveTo(new core.Location(...BY_TRAPDOOR));
  h.ticks(f, 3);
  // b63de824 ticks 1106-1107, cd06b7e1 ticks 1042-1043.
  await climbDown(f);
  assert.equal(copyOf(f), null);
  assert.deepEqual(f.messages.filter(({ text }) => text === CLIMBED).map(({ type }) => type), [SPAM]);
});

test("before the player has agreed, and before the quest, the climb is to the ordinary mausoleum", async (t) => {
  for (const [stage, agreed] of [[0, false], [STAGE_STARTED, false]]) {
    const f = actor(t, { stage, agreed });
    await climbDown(f);
    assert.equal(copyOf(f), null);
  }
});

// b63de824 tick 524.
test("spells do nothing to the copy's guardian either", async (t) => {
  const f = actor(t, { items: ["AIR_RUNE", "MIND_RUNE"].map((name) => core.ItemIdentifiers[name]) });
  await climbDown(f);
  const [guardian] = guardians(f);
  const { widgetId } = core.CacheDefinitions.getSpellByName("Wind Strike");
  await f.connection.dispatch([{ type: "spell_on_npc", spellWidget: widgetId, spellChild: widgetId & 65535, spellItemId: -1, targetIndex: guardian.getIndex() }]);
  h.ticks(f, 6);
  assert.ok(f.messages.some(({ text }) => text === "Your spells do not seem to affect it."), JSON.stringify(f.messages));
  assert.equal(guardian.getHitpoints(), 45);
});

// ff298b27 ticks 17911-17914 teleports out of it, 6128eda8 773-776 and fa1a85db 20189-20193 with a tablet.
test("a tablet leaves it, a logout is saved in the yard, and a death leaves its grave there", async (t) => {
  const f = actor(t, { items: [core.ItemIdentifiers.VARROCK_TELEPORT] });
  await climbDown(f);
  const itemId = core.ItemIdentifiers.VARROCK_TELEPORT;
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId, option: "Break" }]);
  h.ticks(f, 10);
  assert.equal(copyOf(f), null);
  assert.ok(where(f)[1] < 9000);
  assert.equal(f.player.getInventory().getAmount(itemId), 0);

  const g = actor(t);
  await climbDown(g);
  const copy = copyOf(g);
  g.player.requestLogout();
  for (let i = 0; i < 40 && g.player.isRegistered(); i++) h.tick(g); // a fight holds them for a while
  assert.ok(!g.player.isRegistered(), "the world has let them go");
  const { position } = PlayerSave.fromPlayer(g.player);
  assert.deepEqual([position.getX(), position.getY(), position.getZ()], BY_TRAPDOOR);
  assert.ok(![...core.World.getNpcs()].some((npc) => npc && copy.contains(npc.getLocation())), "its guardian is gone");

  // Five different items: three are kept, so two are lost to the grave.
  const lost = ["RUNE_PLATEBODY", "RUNE_PLATELEGS", "RUNE_KITESHIELD", "BRONZE_DAGGER", "ROPE"].map((name) => core.ItemIdentifiers[name]);
  const d = actor(t, { items: lost });
  h.PM.emitCustomEvent("gravestones:met-death", { player: d.player });
  await climbDown(d);
  d.player.setHitpoints(0);
  h.ticks(d, 15);
  assert.equal(copyOf(d), null);
  assert.ok(d.player.getHitpoints() > 0, "alive again");
  assert.equal(h.stage(d), STAGE_STARTED);
  const grave = d.player.getAttribute("gravestones:grave");
  assert.deepEqual([grave.x, grave.y, grave.z], BY_TRAPDOOR, "the grave is in the yard");
  assert.deepEqual(grave.items.map(({ id }) => id).sort((a, b) => a - b), lost.slice(3).sort((a, b) => a - b));
});

test("a climb broken off by a step does not open the copy", async (t) => {
  const f = actor(t, { at: YARD });
  await click(f, core.MapObjects.get(CLOSED, new core.Location(...TRAPDOOR, 0), null) ? CLOSED : OPEN, TRAPDOOR);
  h.ticks(f, 8);
  if (copyOf(f)) { f.player.moveTo(new core.Location(...YARD)); h.ticks(f, 3); }
  f.player.moveTo(new core.Location(...YARD));
  h.ticks(f, 2);
  await click(f, OPEN, TRAPDOOR);
  h.tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 3405, worldY: 3499, modifierFlags: 0 }]);
  h.ticks(f, 8);
  assert.equal(copyOf(f), null);
});
