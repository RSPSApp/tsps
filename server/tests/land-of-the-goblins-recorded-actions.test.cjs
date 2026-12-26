// Run after `yarn build`: node --test tests/land-of-the-goblins-recorded-actions.test.cjs
// Land of the Goblins' delayed actions: the berries, the goblin potion, the priests' keys and the whitefish, from
// rsprox 1694 (the whole quest) and 1702 (the potion after it), revision 226, and 469 (the berries), revision 233.
// Every plugin is loaded, on the real cache and map, and each click is the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MAGE_STAGE = 14, POTION_STAGE = 16, GOBLIN_STAGE = 18, KEYS_STAGE = 34;
const BUSH = 43158, BUSH_TILE = [2922, 3326], BESIDE_BUSH = [2922, 3325, 0];
const SELECTION = 739, CONFIRM = 30, INVENTORY = 3214, TYPE_BUTTONS = [12, 15, 18, 21, 24, 27];
const FORM_VARBIT = 13612, TYPE_VARBIT = 13615, KNOWS_WHITEFISH_BIT = 1 << 14, GOBLIN_FORM_BIT = 1 << 6;
const PICKING = 2282, MIXING = 363, STEALING = 9291, CASTING = 622, TRANSFORMING = 9286;
const TAKE_SOUND = 2581, MIX_SOUND = 2608;
const SPOT = 4080, SPOT_TILE = [2637, 3444, 0], BESIDE_SPOT = [2638, 3444, 0];
const LUMBRIDGE = [3222, 3218, 0];
// Each priest, their key and the mail their enclave requires.
const PRIESTS = [
  [11309, "SARAGORGAK_KEY", "WHITE_GOBLIN_MAIL"], [11313, "YURKOLGOKH_KEY", "YELLOW_GOBLIN_MAIL"],
  [11307, "HUZAMOGAARB_KEY", "BLACK_GOBLIN_MAIL"], [11303, "EKELESHUUN_KEY", "BLUE_GOBLIN_MAIL"],
  [11305, "NAROGOSHUUN_KEY", "ORANGE_GOBLIN_MAIL"], [11311, "HOROGOTHGAR_KEY", "PURPLE_GOBLIN_MAIL"],
];
let core, I;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[2922, 3326], [3744, 4320], [2582, 9850], [2637, 3444], [3222, 3218]]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

/** `mail`: the player is a goblin wearing it, as an enclave of the temple requires. */
function actor(t, { knowsFish = false, mail, herblore = 48, fishing = 40, ...options }) {
  const f = h.actor(t, { done: [], ...options, attributes: {
    "land-of-the-goblins:migration": 3, ...(knowsFish && { "quest.land_of_the_goblins.bits": KNOWS_WHITEFISH_BIT }),
    ...(mail && { "quest.land_of_the_goblins.bits": GOBLIN_FORM_BIT }),
  } });
  if (mail) f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(mail, 1));
  for (const [skill, level] of [[core.Skill.HERBLORE, herblore], [core.Skill.FISHING, fishing]]) {
    f.player.getSkillManager().setMaxLevels(skill, level);
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  h.tick(f);
  f.messages.length = 0;
  f.calls.length = 0;
  f.animations.length = 0;
  return f;
}
const items = (f) => f.player.getInventory().getItems();
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => items(f).findIndex((item) => item?.getId() === id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const lines = (f) => f.messages.map(({ type, text }) => [type === core.ChatType.SPAM ? "spam" : "game", text]);
const animations = (f, id) => f.animations.filter((entry) => entry.id === id).map((entry) => entry.tick);
const sounds = (f, tick) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.tick === tick)
  .map(({ args: [id, , delay] }) => [id, delay]);
function until(f, done, limit = 25) {
  for (let i = 0; i < limit && !done(); i++) h.tick(f);
  assert.ok(done(), `not within ${limit} ticks: ${JSON.stringify(f.messages)}`);
  return f.tick;
}
const teleport = (f, tile) => f.player.moveTo(new core.Location(...tile));
async function walk(f, [x, y]) {
  await f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
}

test("black mushrooms: into the pack, or with a full one at the player's feet, for them alone and 200 ticks (rsprox 1694 t918-925)", async (t) => {
  const f = actor(t, { stage: POTION_STAGE, at: [2578, 9845, 0] });
  const ground = core.ItemOnGroundManager;
  const pickOne = async () => {
    await f.connection.dispatch([{ type: "object_option", id: 6311, x: 2577, y: 9845, clickType: 1 }]);
    until(f, () => h.shown(f)?.text === "You pick a mushroom.");
    await h.continueLine(f);
  };
  f.player.getInventory().add(new core.Item(I.LOBSTER, 28), false);
  await pickOne();
  assert.equal(count(f, I.BLACK_MUSHROOM), 0);
  assert.equal(animations(f, 832).length, 1);
  assert.deepEqual(lines(f), [["game", "You pick a mushroom."]], "the box's own line and no other");
  const [mushroom, ...others] = ground.ownedBy(f.player.getUsername());
  assert.equal(others.length, 0);
  assert.deepEqual([mushroom.getItem().getId(), mushroom.getPosition().getX(), mushroom.getPosition().getY()], [I.BLACK_MUSHROOM, 2578, 9845]);
  assert.deepEqual([mushroom.getgoesGlobal(), mushroom.getDespawnDelay()], [false, 200]);
  f.player.getInventory().deleteNumber(I.LOBSTER, 1);
  await pickOne();
  assert.equal(count(f, I.BLACK_MUSHROOM), 1);
  assert.deepEqual(ground.ownedBy(f.player.getUsername()), [mushroom]);
  ground.deregister(mushroom);
});

const pick = { type: "object_option", id: BUSH, x: BUSH_TILE[0], y: BUSH_TILE[1], clickType: 1 };

test("berries: the picking animation, then the berries a tick later", async (t) => {
  const f = actor(t, { stage: MAGE_STAGE, at: BESIDE_BUSH });
  await f.connection.dispatch([pick, pick]);
  const picked = until(f, () => count(f, I.PHARMAKOS_BERRIES) > 0);
  assert.deepEqual(animations(f, PICKING), [picked - 1]);
  assert.deepEqual(lines(f), [["spam", "You pick some pharmakos berries from the bush."]]);
  assert.deepEqual(sounds(f, picked), [[TAKE_SOUND, 40]]);
  h.ticks(f, 4);
  assert.equal(count(f, I.PHARMAKOS_BERRIES), 1, "two clicks in a tick pick once");
});

test("berries: clicking every tick picks every two ticks, as 469 ticks 448-453", async (t) => {
  const f = actor(t, { stage: MAGE_STAGE, at: BESIDE_BUSH });
  const picks = [];
  for (let i = 0; i < 16; i++) {
    const had = count(f, I.PHARMAKOS_BERRIES);
    await f.connection.dispatch([pick]);
    h.tick(f);
    if (count(f, I.PHARMAKOS_BERRIES) > had) picks.push(f.tick);
  }
  assert.ok(picks.length >= 5, `picked at ${picks}`);
  assert.deepEqual(picks.slice(1).map((tick, i) => tick - picks[i]), picks.slice(1).map(() => 2));
});

test("berries: none with a full pack, or for a player gone from the bush", async (t) => {
  const full = actor(t, { stage: MAGE_STAGE, at: BESIDE_BUSH, items: Array(28).fill(I.VIAL) });
  await full.connection.dispatch([pick]);
  h.ticks(full, 5);
  assert.deepEqual(lines(full), [["game", "You don't have enough inventory space."]]);
  assert.deepEqual(animations(full, PICKING), []);

  const gone = actor(t, { stage: MAGE_STAGE, at: BESIDE_BUSH });
  await gone.connection.dispatch([pick]);
  until(gone, () => animations(gone, PICKING).length === 1);
  teleport(gone, LUMBRIDGE);
  h.ticks(gone, 4);
  assert.equal(count(gone, I.PHARMAKOS_BERRIES), 0);
});

/** Berries in slot 5 and the unfinished potion in slot 9. */
function mixer(t, options) {
  const f = actor(t, { stage: POTION_STAGE, at: LUMBRIDGE, ...options });
  for (const [slot, id] of [[5, I.PHARMAKOS_BERRIES], [6, I.PHARMAKOS_BERRIES], [9, I.TOADFLAX_POTION_UNF_], [10, I.TOADFLAX_POTION_UNF_]]) {
    f.player.getInventory().setItem(slot, new core.Item(id, 1));
  }
  return f;
}
const use = (f, slot, target) => ({
  type: "inventory_use_on", slot, itemId: items(f)[slot].getId(), target: { kind: "inventory", slot: target, itemId: items(f)[target].getId() },
});

test("mixing: three doses in the potion's slot a tick later, and 55 Herblore XP, either way round", async (t) => {
  for (const [slot, target] of [[5, 9], [9, 5]]) {
    const f = mixer(t, { herblore: 47 });
    const before = xp(f, core.Skill.HERBLORE);
    await f.connection.dispatch([use(f, slot, target)]);
    const mixed = until(f, () => count(f, I.GOBLIN_POTION_3_) === 1);
    assert.equal(items(f)[9].getId(), I.GOBLIN_POTION_3_);
    assert.equal(slotOf(f, I.PHARMAKOS_BERRIES), 6, "the clicked berries are the ones used");
    assert.equal(xp(f, core.Skill.HERBLORE) - before, 55 * core.GameConstants.EXPERIENCE_MULTIPLIER);
    assert.deepEqual(lines(f), [["spam", "You mix the pharmakos berries into your potion."]]);
    const [animated] = animations(f, MIXING);
    assert.equal(mixed - animated, 1);
    assert.deepEqual(sounds(f, animated), [[MIX_SOUND, 0]]);
  }
});

test("mixing: once for two uses in a tick, not below 47 Herblore, not with the berries dropped", async (t) => {
  const twice = mixer(t);
  await twice.connection.dispatch([use(twice, 5, 9), use(twice, 6, 10)]);
  h.ticks(twice, 4);
  assert.deepEqual([count(twice, I.GOBLIN_POTION_3_), count(twice, I.PHARMAKOS_BERRIES)], [1, 1]);

  const low = mixer(t, { herblore: 46 });
  low.player.getSkillManager().setCurrentLevel(core.Skill.HERBLORE, 60, false);
  await low.connection.dispatch([use(low, 5, 9)]);
  h.ticks(low, 4);
  assert.deepEqual(lines(low), [["game", "You need a Herblore level of 47 to mix this potion."]]);
  assert.deepEqual([count(low, I.GOBLIN_POTION_3_), count(low, I.PHARMAKOS_BERRIES)], [0, 2]);

  const dropped = mixer(t);
  await dropped.connection.dispatch([use(dropped, 5, 9)]);
  until(dropped, () => animations(dropped, MIXING).length === 1, 2);
  dropped.player.getInventory().deleteAtSlot(5, 1);
  h.ticks(dropped, 4);
  assert.deepEqual([count(dropped, I.GOBLIN_POTION_3_), count(dropped, I.TOADFLAX_POTION_UNF_)], [0, 2]);
});

const drink = (f, id) => ({ type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: INVENTORY, option: "Drink" });
const press = (child) => ({ type: "widget_action", widgetId: (SELECTION << 16) | child, groupId: SELECTION, childId: child, buttonNum: 1 });

test("the potion: each goblin type has its own effect", async (t) => {
  for (const [index, button] of TYPE_BUTTONS.entries()) {
    const f = actor(t, { stage: POTION_STAGE, at: [2582, 9849, 0], items: [I.GOBLIN_POTION_3_] });
    const effects = [];
    const graphic = f.player.performGraphic.bind(f.player), animate = f.player.performAnimation.bind(f.player);
    f.player.performGraphic = (shown) => { effects.push(["graphic", shown.getId(), shown.getDelay()]); return graphic(shown); };
    f.player.performAnimation = (shown) => { effects.push(["animation", shown.getId(), shown.getDelay()]); return animate(shown); };
    await f.connection.dispatch([drink(f, I.GOBLIN_POTION_3_)]);
    h.tick(f);
    f.calls.length = 0;
    await f.connection.dispatch([press(button), press(CONFIRM)]);
    h.tick(f);
    assert.deepEqual(effects, [["graphic", 2036 + index, 22], ["animation", TRANSFORMING, 22]], `type ${index + 1}`);
    assert.deepEqual(f.calls.filter((call) => call.name === "sendSoundEffect").map(({ args: [id, , delay] }) => [id, delay]),
      [[2266, 0], [2401, 0], [5323, 80]]);
    assert.deepEqual([varbit(f, FORM_VARBIT), varbit(f, TYPE_VARBIT), h.stage(f)], [1, index + 1, GOBLIN_STAGE]);
    h.ticks(f, 5);
    assert.equal(effects.length, 2);
    h.tick(f); // 1694 tick 957, 1702 tick 4535
    assert.deepEqual(effects.slice(2), [["animation", core.Animation.DEFAULT_RESET_ANIMATION.getId(), 0]]);
  }
});

test("the potion: a closed selection or something put on meanwhile leaves the player human", async (t) => {
  const f = actor(t, { stage: POTION_STAGE, at: [2582, 9849, 0], items: [I.GOBLIN_POTION_3_, I.BRONZE_DAGGER] });
  await f.connection.dispatch([drink(f, I.GOBLIN_POTION_3_)]);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), SELECTION);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.notEqual(f.player.getInterfaceId(), SELECTION);
  await f.connection.dispatch([press(CONFIRM)]);
  h.tick(f);
  assert.deepEqual([varbit(f, FORM_VARBIT), count(f, I.GOBLIN_POTION_3_)], [0, 1], "the selection is closed");

  await f.connection.dispatch([drink(f, I.GOBLIN_POTION_3_)]);
  h.tick(f);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.BRONZE_DAGGER, 1));
  await f.connection.dispatch([press(CONFIRM)]);
  h.tick(f);
  assert.deepEqual([varbit(f, FORM_VARBIT), count(f, I.GOBLIN_POTION_3_)], [0, 1], "a dagger is wielded");
  assert.notEqual(f.player.getInterfaceId(), SELECTION);

  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  await f.connection.dispatch([drink(f, I.GOBLIN_POTION_3_)]);
  h.tick(f);
  await f.connection.dispatch([press(CONFIRM), press(CONFIRM)]);
  h.tick(f);
  assert.deepEqual([varbit(f, FORM_VARBIT), count(f, I.GOBLIN_POTION_2_)], [1, 1], "one dose, for two clicks");
});

function thief(t, id, options = {}) {
  const mail = I[PRIESTS.find(([priestId]) => priestId === id)[2]];
  const f = actor(t, { stage: KEYS_STAGE, at: [3744, 4310, 0], mail, ...options });
  const priest = [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === id);
  assert.ok(priest, `priest ${id}`);
  priest.getMovementCoordinator?.()?.setRadius?.(0);
  const at = priest.getLocation();
  const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => new core.Location(at.getX() + x, at.getY() + y, 0))
    .find((tile) => !core.RegionManager.blocked(tile, null));
  teleport(f, [beside.getX(), beside.getY(), 0]);
  h.tick(f);
  const steal = { type: "npc_option", index: priest.getIndex(), clickType: 3 };
  return { f, steal };
}
const ATTEMPT = ["spam", "You attempt to pick the priest's pocket."], TAKEN = ["spam", "You pick the priest's pocket."];

test("each priest's key comes a tick after the attempt", async (t) => {
  for (const [id, key] of PRIESTS) {
    const { f, steal } = thief(t, id);
    await f.connection.dispatch([steal, steal]);
    const attempted = until(f, () => f.messages.length > 0);
    assert.deepEqual([lines(f), count(f, I[key])], [[ATTEMPT], 0], key);
    h.tick(f);
    assert.deepEqual([lines(f), count(f, I[key])], [[ATTEMPT, TAKEN], 1], key);
    assert.deepEqual(animations(f, STEALING), [attempted + 1]);
    assert.deepEqual(sounds(f, attempted + 1), [[TAKE_SOUND, 0]]);
    h.ticks(f, 4);
    assert.equal(count(f, I[key]), 1, "two clicks steal one key");
  }
});

test("no key for a player who has left the priest or died", async (t) => {
  const { f, steal } = thief(t, PRIESTS[0][0]);
  await f.connection.dispatch([steal]);
  until(f, () => f.messages.length > 0);
  teleport(f, LUMBRIDGE);
  h.ticks(f, 3);
  assert.equal(count(f, I.SARAGORGAK_KEY), 0);

  const dying = thief(t, PRIESTS[0][0]);
  await dying.f.connection.dispatch([dying.steal]);
  until(dying.f, () => dying.f.messages.length > 0);
  dying.f.player.isDying = true;
  h.ticks(dying.f, 3);
  assert.equal(count(dying.f, I.SARAGORGAK_KEY), 0);
});

function fisher(t, options = {}) {
  const f = actor(t, { stage: KEYS_STAGE, at: BESIDE_SPOT, done: ["fishing_contest"], knowsFish: true,
    items: [I.FISHING_ROD, I.RAW_SLIMY_EEL, I.RAW_SLIMY_EEL], ...options });
  const spot = h.spawn(f, SPOT, SPOT_TILE);
  return { f, bait: { type: "npc_option", index: spot.getIndex(), clickType: 1 },
    eel: () => ({ type: "inventory_use_on", slot: slotOf(f, I.RAW_SLIMY_EEL), itemId: I.RAW_SLIMY_EEL, target: { kind: "npc", id: spot.getIndex() } }) };
}

test("whitefish: Bait, or an eel used on the spot, lands one three ticks after the cast, for 70 Fishing XP", async (t) => {
  for (const kind of ["bait", "eel"]) {
    const g = fisher(t), { f } = g;
    const before = xp(f, core.Skill.FISHING);
    await f.connection.dispatch(kind === "bait" ? [g.bait, g.bait] : [g.eel()]);
    const cast = until(f, () => animations(f, CASTING).length > 0);
    assert.equal(until(f, () => count(f, I.WHITEFISH) > 0) - cast, 3, kind);
    assert.equal(items(f)[1].getId(), I.WHITEFISH, "in the eel's slot");
    assert.deepEqual(lines(f), [["game", "You catch a Hemenster Whitefish."]]);
    assert.equal(xp(f, core.Skill.FISHING) - before, 70 * core.GameConstants.EXPERIENCE_MULTIPLIER);
    assert.equal(f.animations.at(-1).tick, f.tick, "the cast ends");
    h.ticks(f, 6);
    assert.deepEqual([count(f, I.WHITEFISH), count(f, I.RAW_SLIMY_EEL)], [1, 1], "one fish a click");
  }
});

test("whitefish: a second Bait casts again and lands one fish", async (t) => {
  const { f, bait } = fisher(t);
  await f.connection.dispatch([bait]);
  until(f, () => animations(f, CASTING).length === 1);
  await f.connection.dispatch([bait]);
  const recast = until(f, () => animations(f, CASTING).length === 2);
  assert.equal(until(f, () => count(f, I.WHITEFISH) > 0) - recast, 3);
  h.ticks(f, 5);
  assert.equal(count(f, I.WHITEFISH), 1);
});

test("whitefish: nothing after walking off, a teleport, a death, or the rod or eels dropped", async (t) => {
  const ways = {
    walk: async (f) => { await walk(f, [2641, 3444]); h.tick(f); assert.equal(f.animations.at(-1).id, core.Animation.DEFAULT_RESET_ANIMATION.getId(), "the cast stops"); },
    teleport: (f) => teleport(f, LUMBRIDGE),
    death: (f) => { f.player.isDying = true; },
    rod: (f) => f.player.getInventory().deleteNumber(I.FISHING_ROD, 1),
    eels: (f) => f.player.getInventory().deleteNumber(I.RAW_SLIMY_EEL, 2),
  };
  for (const [way, stop] of Object.entries(ways)) {
    const { f, bait } = fisher(t);
    await f.connection.dispatch([bait]);
    until(f, () => animations(f, CASTING).length === 1);
    await stop(f);
    h.ticks(f, 6);
    assert.equal(count(f, I.WHITEFISH), 0, way);
  }
});

test("whitefish: needs 40 Fishing, a rod, and Aggie's word", async (t) => {
  const WON = "You have already won the fishing competition! You don't need to catch any more fish here.";
  for (const [options, line] of [
    [{ fishing: 39 }, "You need a Fishing level of at least 40 to catch a whitefish."],
    [{ items: [I.RAW_SLIMY_EEL] }, "You need a fishing rod to catch a whitefish."],
    [{ knowsFish: false }, WON], [{ items: [I.FISHING_ROD] }, WON],
  ]) {
    const { f, bait } = fisher(t, options);
    await f.connection.dispatch([bait]);
    h.ticks(f, 6);
    assert.deepEqual([lines(f), count(f, I.WHITEFISH), animations(f, CASTING)], [[["game", line]], 0, []]);
  }
});

test("a logout before the result leaves nothing behind", async (t) => {
  const { f, bait } = fisher(t);
  await f.connection.dispatch([bait]);
  until(f, () => animations(f, CASTING).length === 1);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  h.ticks(f, 5);
  assert.equal(count(f, I.WHITEFISH), 0);
});
