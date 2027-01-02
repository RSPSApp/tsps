// Run after `yarn build`: node --test tests/legends-quest-totem-hand-ins.test.cjs
//
// Legends' Quest: the bowl and the totem that were used, and the end of the pole scene, against rsprox.com recordings
// e3c9417b978a45c0ba8c3d662e8fe1f9 (t2110-2123, t2753-2766) and fa746e61c0834004a78ca44d04ed3a17 (t7803-7809, t7881-7907,
// t8247-8263), both rev 243, and for an early Continue our own capture 1003238 (t8012-8014, t8157-8159), as a reviewer read it. Real Player, PlayerSession and ClientConnection, the real plugins, cache and map; clicks are
// packets and every tick is World.process. No client ran. What is asserted of a scene cut short is ours: no recording has one.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, NPC, ITEM, LOC } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Guild = require("../plugins/quests/legendsquest/TalkGuild.LegendsQuest");
const { YOMMI_FORM_ATTRIBUTE: FORM, YOMMI_TILE_ATTRIBUTE: TILE } = require("../plugins/quests/legendsquest/Yommi.LegendsQuest");
const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

const POLE = [2852, 2917], BESIDE = [2851, 2917, 0], SOIL = [2778, 2916], AT_SOIL = [2777, 2917, 0], AWAY = [3222, 3218, 0];
const BUSY = 12393, LOGS = ITEM.LOGS;
let core, common;

before(async () => {
  h.key = "legends_quest";
  await h.setup([POLE, SOIL, [3222, 3218]], { definitions: true });
  core = h.core;
  common = Guild.registeredCommon();
});
after(() => h.teardown());

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
function until(f, done, what, limit = 12) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks`); }
const send = (f, packet) => f.connection.dispatch([packet]);
const box = (f) => h.shown(f)?.text ?? "";
const xy = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const from = (f, mobile) => xy(mobile).map((value, i) => value - xy(f.player)[i]);
const gujuo = (f) => common.findSpawn(f.player, NPC.GUJUO);
const count = (f, id) => f.player.getInventory().getAmount(id);
const slots = (f, id) => f.player.getInventory().getItems().flatMap((item, slot) => (item?.getId() === id ? [slot] : []));
const form = (f) => Number(f.player.getAttribute(FORM) ?? 0);
const busy = (f, start = 0) => f.busy.filter((entry) => entry.tick >= start).map((entry) => [entry.tick - start, entry.value]);
const said = (f, start) => f.messages.filter((m) => m.tick >= start && !/music track/.test(m.text)).map((m) => [m.tick - start, m.text]);
const goOn = (f) => send(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });

/** `pack`: [slot, item] pairs. */
function actor(t, { stage = STAGE.DEMON_FINAL, at = BESIDE, pack = [[5, ITEM.YOMMI_TOTEM]], attributes = {} } = {}) {
  const f = h.actor(t, { at, stage: 0, done: [], attributes: { "account:onboarded": true, "quest.legends_quest.schema": 1, ...attributes } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER, core.Skill.HERBLORE, core.Skill.WOODCUTTING]) skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  h.quest().setStage(f.player, stage);
  for (const [slot, id, amount = 1] of pack) f.player.getInventory().setItem(slot, new core.Item(id, amount));
  f.player.getSession().setTurnPacketProcessor(() => {
    const { first } = f;
    f.first = null;
    first?.();
    f.connection.processTurnPackets();
  });
  // Also the ones a window sends as it closes.
  const sender = f.player.getPacketSender(), { sendVarbit } = sender;
  f.busy = [];
  sender.sendVarbit = function (id, value, ...rest) { if (id === BUSY) f.busy.push({ tick: f.tick, value }); return sendVarbit.call(this, id, value, ...rest); };
  core.World.refreshActiveRegions(); // as a login does: NPCs near them take their turns
  t.after(() => { common.units.demon.reset(f.player); for (const id of Object.values(NPC)) common.despawn(f.player, id); });
  go(f, 2);
  f.busy.length = 0;
  return f;
}
const use = (f, itemId, slot, objectId, [x, y]) => send(f, { type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID });
/** The totem in `slot` used on the pole, its box up; returns the tick of the box. */
async function usePole(f, slot = slots(f, ITEM.YOMMI_TOTEM)[0]) {
  await use(f, ITEM.YOMMI_TOTEM, slot, LOC.TOTEM_POLE, POLE);
  until(f, () => box(f).includes("totem pole"), "the pole's box");
  return f.tick;
}
async function replace(f, slot) {
  await usePole(f, slot);
  go(f); // on the first tick after the box a Continue waits for the next
  await goOn(f);
  go(f);
  return f.tick;
}
const GREETING = "Greetings, Bwana! I can tell you've already placed the totem.";

const sapling = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false }); go(f); };
const tree = { [FORM]: LOC.YOMMI_SAPLING, [TILE]: (SOIL[0] << 14) | SOIL[1] };
const planted = (t, pack) => { const f = actor(t, { stage: STAGE.SOURCE_WATER, at: AT_SOIL, pack, attributes: tree }); sapling(f); return f; };
async function water(f, slot = slots(f, ITEM.BLESSED_BOWL_PURE)[0]) {
  const lines = f.messages.length;
  await use(f, ITEM.BLESSED_BOWL_PURE, slot, LOC.YOMMI_SAPLING, SOIL);
  until(f, () => f.messages.slice(lines).some((m) => m.text.startsWith("You water the Yommi tree")), "the watering");
  return f.tick;
}

/** The real server stop with its shutdown hooks, called off because its saves fail. */
async function stopCalledOff() {
  const saves = GameConstants.PLAYER_PERSISTENCE, { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = () => { refused++; return Promise.reject(new Error("write failed")); };
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try {
    await Server.gracefulShutdown("test");
  } finally {
    saves.refusedAtShutdown = refusedAtShutdown;
    console.error = error;
  }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false], "stopped and called off");
}

// ---- the bowl -------------------------------------------------------------------------------------------------------

test("watering takes the bowl that was used, and the empty one comes in the first free slot (e3c9 t2117: 20 to 14; fa74 t7803: 2 to 0)", async (t) => {
  for (const [used, first] of [[20, 14], [2, 0]]) {
    const pack = Array.from({ length: first }, (_, slot) => [slot, LOGS]);
    const f = planted(t, [...pack, [used, ITEM.BLESSED_BOWL_PURE]]);
    await water(f);
    assert.deepEqual([slots(f, ITEM.BLESSED_BOWL_PURE), slots(f, ITEM.BLESSED_BOWL)], [[], [first]]);
  }
  const two = planted(t, [[0, LOGS], [3, ITEM.BLESSED_BOWL_PURE], [9, ITEM.BLESSED_BOWL_PURE]]);
  await water(two, 9);
  assert.deepEqual([slots(two, ITEM.BLESSED_BOWL_PURE), slots(two, ITEM.BLESSED_BOWL)], [[3], [1]], "the one in slot 9");
  const full = planted(t, Array.from({ length: 28 }, (_, slot) => [slot, slot === 17 ? ITEM.BLESSED_BOWL_PURE : LOGS]));
  await water(full);
  assert.deepEqual([slots(full, ITEM.BLESSED_BOWL_PURE), slots(full, ITEM.BLESSED_BOWL), count(full, LOGS)], [[], [17], 27], "a full pack");
});

test("the water is never spent for nothing: cut short at any tick, the tree has grown (ours)", async (t) => {
  const exits = {
    "moved away": (f) => f.player.moveTo(new core.Location(...AWAY)),
    "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...AWAY), core.TeleportType.NORMAL, false),
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
    "a stop called off": () => stopCalledOff(),
  };
  for (const [how, leave] of Object.entries(exits)) for (let at = 0; at <= 7; at++) {
    const f = planted(t, [[4, ITEM.BLESSED_BOWL_PURE]]);
    await water(f);
    go(f, at);
    await leave(f);
    go(f, 8);
    const what = `${how} at +${at}`;
    assert.equal(form(f), LOC.YOMMI_ADULT, what);
    assert.equal(common.isBusy(f.player), false, what);
    assert.equal(busy(f).at(-1)?.[1], 0, what);
    if (how === "a stop called off") assert.deepEqual(slots(f, ITEM.BLESSED_BOWL), [0], what);
  }
});

test("a tree grown that way rots 53 ticks later, as any other, and can be felled until then", async (t) => {
  const f = planted(t, [[4, ITEM.BLESSED_BOWL_PURE]]);
  await water(f);
  await stopCalledOff();
  const grown = f.tick;
  go(f, 52);
  assert.equal(form(f), LOC.YOMMI_ADULT);
  go(f, grown + 54 - f.tick);
  assert.equal(form(f), LOC.YOMMI_ADULT_DEAD);
});

test("a seed dropped while it is being planted grows no tree, and stays one seed (ours)", async (t) => {
  const plant = (f) => use(f, ITEM.YOMMI_SEEDS_GERMINATED, 0, LOC.FERTILE_SOIL, SOIL);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const at of [0, 1, 2, 3, 4]) {
    const f = actor(t, { stage: STAGE.SOURCE_WATER, at: AT_SOIL, pack: [[0, ITEM.YOMMI_SEEDS_GERMINATED], [1, ITEM.BLESSED_BOWL_PURE]] });
    const lying = () => core.World.getItems().filter((entry) => entry.getItem().getId() === ITEM.YOMMI_SEEDS_GERMINATED && entry.getOwner() === f.player.getUsername()).length;
    Math.random = () => 0;
    await plant(f);
    until(f, () => form(f), "planted");
    Math.random = random;
    go(f, at);
    await send(f, { type: "inventory_action", itemId: ITEM.YOMMI_SEEDS_GERMINATED, slot: 0, widgetId: core.Inventory.INTERFACE_ID, option: "Drop" });
    go(f, 8);
    const grown = form(f) === LOC.YOMMI_SAPLING;
    assert.ok(grown || form(f) === 0, `+${at}: ${form(f)}`);
    assert.equal(count(f, ITEM.YOMMI_SEEDS_GERMINATED) + lying() + (grown ? 1 : 0), 1, `+${at}: a tree or a seed`);
    assert.equal(grown, at >= 1, `+${at}`);
    assert.equal(common.isBusy(f.player), false);
  }
});

test("a logout or a lost connection at any tick leaves no loc and no NPC of the player's behind, and the tree is saved as it has grown", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const axe = core.ItemIdentifiers.RUNE_AXE, wood = (id) => ({ [FORM]: id, [TILE]: (SOIL[0] << 14) | SOIL[1] });
  const standing = (id, pack) => { const f = actor(t, { stage: STAGE.SOURCE_WATER, at: AT_SOIL, pack, attributes: wood(id) }); sapling(f); return f; };
  const pole = async (stage, on = -1) => {
    const f = actor(t, { stage });
    await usePole(f);
    f.at = async (tick) => { if (tick === on) await goOn(f); };
    return f;
  };
  // Each scene: how it starts, and the forms its tree may be saved as.
  const scenes = {
    watering: [async () => { const f = planted(t, [[4, ITEM.BLESSED_BOWL_PURE]]); await water(f); return f; }, [LOC.YOMMI_ADULT]],
    planting: [async () => {
      const f = actor(t, { stage: STAGE.SOURCE_WATER, at: AT_SOIL, pack: [[0, ITEM.YOMMI_SEEDS_GERMINATED], [1, ITEM.BLESSED_BOWL_PURE]] });
      Math.random = () => 0;
      await use(f, ITEM.YOMMI_SEEDS_GERMINATED, 0, LOC.FERTILE_SOIL, SOIL);
      until(f, () => form(f), "planted");
      Math.random = random;
      return f;
    }, [0, LOC.YOMMI_SAPLING]],
    felling: [async () => {
      const f = standing(LOC.YOMMI_ADULT, [[0, axe]]), lines = f.messages.length;
      await use(f, axe, 0, LOC.YOMMI_ADULT, SOIL);
      until(f, () => f.messages.slice(lines).some((m) => m.text.startsWith("You prepare to chop")), "the felling");
      return f;
    }, [LOC.YOMMI_ADULT, LOC.YOMMI_FELLED]],
    lifting: [async () => {
      const f = standing(LOC.YOMMI_TOTEM, []), lines = f.messages.length;
      await send(f, { type: "object_option", id: LOC.YOMMI_TOTEM, x: SOIL[0], y: SOIL[1], clickType: 1 });
      until(f, () => f.messages.slice(lines).some((m) => m.text.startsWith("This totem pole looks very heavy")), "the lift");
      return f;
    }, [LOC.YOMMI_TOTEM, LOC.DAMAGED_EARTH]],
    "the box before the fight": [() => pole(STAGE.TOTEM), [0]],
    "the demon's coming": [() => pole(STAGE.TOTEM, 2), [0]],
    "the box after the fight": [() => pole(STAGE.DEMON_FINAL), [0]],
    "the box continued at once": [() => pole(STAGE.DEMON_FINAL, 0), [0]],
    "Gujuo's coming": [() => pole(STAGE.DEMON_FINAL, 2), [0]],
  };
  const exits = { "a logout": (f) => core.World.deregister(f.player), "a lost connection": (f) => f.connection.cleanup("socket_close") };
  const left = [];
  for (const [scene, [start, forms]] of Object.entries(scenes)) for (const [how, leave] of Object.entries(exits)) for (let at = 0; at <= 7; at++) {
    const f = await start();
    for (let tick = 0; tick < at; tick++) { await f.at?.(tick); go(f); }
    leave(f);
    left.push({ f, what: `${scene}, ${how} at +${at}`, scene, forms });
  }
  go(left[0].f, 120);
  const held = {};
  for (const { f, what, scene, forms } of left) {
    assert.equal(f.player.isRegistered(), false, `${what}: gone`);
    assert.ok(forms.includes(form(f)), `${what}: saved as ${form(f)}`);
    const own = core.World.getObjects().filter((object) => object.getOwner() === f.player).length + core.NPC.ownedBy(f.player).length;
    if (own) held[scene] = (held[scene] ?? 0) + own;
  }
  assert.deepEqual(held, {});
});

// ---- the pole replaced ---------------------------------------------------------------------------------------------

test("the pole's box continued: stage 40, the totem, busy and Gujuo in that tick, and he comes up and speaks (e3c9 t2753-2762, fa74 t8247-8263)", async (t) => {
  for (const at of [BESIDE, [2852, 2918, 0]]) {
    const f = actor(t, { at, pack: [[2, ITEM.YOMMI_TOTEM]] });
    const opened = await usePole(f);
    assert.ok(box(f).startsWith("You remove the corrupted totem pole"));
    go(f, 3);
    assert.deepEqual([h.stage(f), count(f, ITEM.YOMMI_TOTEM), gujuo(f)], [STAGE.DEMON_FINAL, 1, null]);
    await goOn(f);
    go(f);
    const on = f.tick;
    assert.deepEqual(busy(f, opened), [[1, 1], [on - opened, 0]]);
    assert.deepEqual([h.stage(f), count(f, ITEM.YOMMI_TOTEM), box(f)], [STAGE.REPLACED, 0, ""]);
    assert.deepEqual(from(f, gujuo(f)), [-2, 4]);
    go(f);
    assert.deepEqual(from(f, gujuo(f)), [-1, 3]);
    go(f);
    assert.deepEqual([from(f, gujuo(f)), box(f)], [[0, 2], ""]);
    go(f);
    assert.deepEqual(from(f, gujuo(f)), [0, 1]);
    assert.ok(box(f).startsWith(GREETING), box(f));
    assert.deepEqual(said(f, on).map(([tick, line]) => [tick, line.split(",")[0]]), [[3, "Gujuo approaches."], [3, "Gujuo|Greetings"]]);
  }
});

test("a Continue on the first tick after the box is answered on the second, a later one at once (t8157-8159: box, Continue and busy, then stage 40)", async (t) => {
  for (const [on, answered] of [[1, 2], [2, 2], [3, 3], [9, 9]]) {
    const f = actor(t, { pack: [[20, ITEM.YOMMI_TOTEM]] }), what = `Continue at +${on}`;
    const opened = await usePole(f);
    go(f, on - 1);
    await goOn(f);
    for (let tick = on; tick < answered; tick++) {
      go(f);
      assert.deepEqual([h.stage(f), slots(f, ITEM.YOMMI_TOTEM), Boolean(gujuo(f))], [STAGE.DEMON_FINAL, [20], false], what);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, `${what}: the box stays`);
      assert.deepEqual(busy(f, opened), [[1, 1]], what);
    }
    go(f);
    assert.equal(f.tick - opened, answered, what);
    assert.deepEqual([h.stage(f), count(f, ITEM.YOMMI_TOTEM), box(f)], [STAGE.REPLACED, 0, ""], what);
    assert.deepEqual(busy(f, opened), [[1, 1], [answered, 0]], what);
    assert.deepEqual(from(f, gujuo(f)), [-2, 4], what);
    const walk = [];
    for (let tick = 0; tick < 3; tick++) { go(f); walk.push(from(f, gujuo(f))); }
    assert.deepEqual(walk, [[-1, 3], [0, 2], [0, 1]], what);
    assert.ok(box(f).startsWith(GREETING), what);
  }
  // Before the fight the answer comes with the Continue, on the first tick too (t8012-8014).
  const before = actor(t, { stage: STAGE.TOTEM });
  await usePole(before);
  await goOn(before);
  go(before);
  assert.equal(h.stage(before), STAGE.DEMON_TOTEM);
});

test("in the tick an early Continue waits, more Continues change nothing, and whatever ends the box leaves nothing half done", async (t) => {
  const early = async (pack) => { const f = actor(t, { pack }); await usePole(f); await goOn(f); return f; };
  const one = (f, what) => {
    assert.deepEqual([h.stage(f), busy(f).at(-1)?.[1]], [STAGE.REPLACED, 0], what);
    assert.equal(core.NPC.ownedBy(f.player).filter((npc) => npc.isRegistered()).length, 1, what);
  };
  for (const second of [0, 1]) {
    const f = await early([[1, ITEM.YOMMI_TOTEM], [8, ITEM.YOMMI_TOTEM]]);
    go(f, second);
    await goOn(f);
    go(f, 2);
    one(f, `again ${second} later`);
    assert.equal(count(f, ITEM.YOMMI_TOTEM), 1);
  }
  const stopped = await early();
  go(stopped);
  await stopCalledOff();
  go(stopped);
  one(stopped, "a stop called off");
  assert.equal(count(stopped, ITEM.YOMMI_TOTEM), 0);
  const exits = {
    "a walk": (f) => send(f, { type: "move", worldX: 2850, worldY: 2917, modifierFlags: 0, run: false }),
    Escape: (f) => send(f, { type: "interface_close" }),
    "moved away": (f) => f.player.moveTo(new core.Location(...AWAY)),
    "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...AWAY), core.TeleportType.NORMAL, false),
    "another box": (f) => core.StatementDialogue.send(f.player, "Somebody else's box."),
    "the bank": (f) => f.player.getBank(0).open(),
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
    "a logout": (f) => core.World.deregister(f.player),
    "the totem dropped": (f) => send(f, { type: "inventory_action", itemId: ITEM.YOMMI_TOTEM, slot: 5, widgetId: core.Inventory.INTERFACE_ID, option: "Drop" }),
  };
  // With the Continue, in the same tick after it, or once that tick is over.
  for (const [how, leave] of Object.entries(exits)) for (const late of [false, true]) {
    const f = await early(), what = `${how}, ${late ? "the tick over" : "with the Continue"}`;
    if (late) go(f);
    await leave(f);
    go(f, 12);
    const replaced = h.stage(f) === STAGE.REPLACED, packet = ["a walk", "Escape", "the totem dropped"].includes(how);
    // A packet sent once the tick is over is read after the answer.
    assert.equal(replaced, late && packet, what);
    if (how !== "a death" && how !== "the totem dropped") assert.equal(count(f, ITEM.YOMMI_TOTEM), replaced ? 0 : 1, what);
    assert.equal(Boolean(gujuo(f)), replaced, what);
    if (how === "the bank") f.player.getPacketSender().sendInterfaceRemoval();
    if (how !== "a logout") assert.ok(busy(f).at(-1)?.[1] !== 1, `${what}: ${JSON.stringify(busy(f))}`);
  }
});

test("the totem that was used is the one that goes; one moved while the box is up is still taken, one gone is not replaced by a stage", async (t) => {
  const two = actor(t, { pack: [[1, ITEM.YOMMI_TOTEM], [8, ITEM.YOMMI_TOTEM]] });
  await replace(two, 8);
  assert.deepEqual([h.stage(two), slots(two, ITEM.YOMMI_TOTEM)], [STAGE.REPLACED, [1]]);
  const moved = actor(t, { pack: [[8, ITEM.YOMMI_TOTEM]] });
  await usePole(moved);
  const inventory = moved.player.getInventory();
  inventory.setItem(3, inventory.getItems()[8]);
  inventory.setItem(8, new core.Item(-1, 0));
  go(moved);
  await goOn(moved);
  go(moved);
  assert.deepEqual([h.stage(moved), count(moved, ITEM.YOMMI_TOTEM)], [STAGE.REPLACED, 0]);
  const gone = actor(t);
  await usePole(gone);
  gone.player.getInventory().setItem(5, new core.Item(-1, 0));
  await goOn(gone);
  go(gone, 2);
  assert.deepEqual([h.stage(gone), gujuo(gone), busy(gone).at(-1)?.[1]], [STAGE.DEMON_FINAL, null, 0]);
});

test("two Continues in one tick, and the totem used twice, replace the pole once", async (t) => {
  const f = actor(t, { pack: [[1, ITEM.YOMMI_TOTEM], [8, ITEM.YOMMI_TOTEM]] });
  await use(f, ITEM.YOMMI_TOTEM, 1, LOC.TOTEM_POLE, POLE);
  await usePole(f, 1);
  assert.ok(box(f).startsWith("You remove"));
  go(f);
  await goOn(f);
  await goOn(f);
  go(f);
  assert.deepEqual([h.stage(f), count(f, ITEM.YOMMI_TOTEM)], [STAGE.REPLACED, 1]);
  assert.equal(core.NPC.ownedBy(f.player).filter((npc) => npc.isRegistered()).length, 1);
  assert.equal(busy(f).at(-1)?.[1], 0);
});

test("from every tile at the pole he finds a way to the player and speaks", async (t) => {
  let stood = 0;
  for (let x = POLE[0] - 1; x <= POLE[0] + 2; x++) for (let y = POLE[1] - 1; y <= POLE[1] + 2; y++) {
    if (core.RegionManager.blocked(new core.Location(x, y, 0), null)) continue;
    const f = actor(t, { at: [x, y, 0] });
    await use(f, ITEM.YOMMI_TOTEM, 5, LOC.TOTEM_POLE, POLE);
    until(f, () => box(f).includes("totem pole"), `${x},${y}: the box`);
    go(f);
    await goOn(f);
    go(f);
    assert.equal(h.stage(f), STAGE.REPLACED);
    until(f, () => box(f).startsWith(GREETING), `${x},${y}: his greeting`, 8);
    assert.ok(Math.max(...from(f, gujuo(f)).map(Math.abs)) <= 1);
    stood++;
  }
  assert.ok(stood >= 4, `${stood} tiles`);
});

test("used from 2, 3 and 5 tiles away: the box comes up on the walk's last step and stays, and the scene goes on", async (t) => {
  for (const [stage, next] of [[STAGE.TOTEM, STAGE.DEMON_TOTEM], [STAGE.DEMON_FINAL, STAGE.REPLACED]]) for (const far of [2, 3, 5]) {
    const at = [[-far, 0], [0, -far], [far + 1, 0], [0, far + 1], [-far, far], [-far, -far]].map(([dx, dy]) => [POLE[0] + dx, POLE[1] + dy, 0])
      .find((tile) => !core.RegionManager.blocked(new core.Location(...tile), null));
    assert.ok(at, `a free tile ${far} away`);
    const f = actor(t, { stage, at }), what = `stage ${stage}, from ${far}`;
    await use(f, ITEM.YOMMI_TOTEM, 5, LOC.TOTEM_POLE, POLE);
    until(f, () => box(f).includes("totem pole"), `${what}: the box`, 20);
    assert.notDeepEqual(xy(f.player), at.slice(0, 2), `${what}: walked`);
    go(f, 5);
    assert.ok(box(f).includes("totem pole"), `${what}: still up`);
    await goOn(f);
    go(f);
    assert.equal(h.stage(f), next, what);
  }
});

test("he waits for a player who walks, and answers their Talk-to instead (e3c9 t2764-2766)", async (t) => {
  const f = actor(t);
  await replace(f);
  await send(f, { type: "move", worldX: 2849, worldY: 2920, modifierFlags: 0, run: false });
  go(f, 2);
  assert.equal(box(f), "", "not on the way");
  until(f, () => box(f).startsWith(GREETING), "his greeting once they stand still", 10);
  const g = actor(t);
  await replace(g);
  await send(g, { type: "npc_option", index: gujuo(g).getIndex(), clickType: 1 });
  until(g, () => box(g), "the talk");
  assert.equal(box(g), "Hello there.");
  const lines = g.messages.length;
  go(g, 6);
  assert.equal(box(g), "Hello there.", "he does not speak over it");
  assert.equal(g.messages.slice(lines).length, 0);
});

test("with a box or a window up he says nothing and waits to be talked to; a player who goes off finds him there", async (t) => {
  const others = {
    "a box": [(f) => core.StatementDialogue.send(f.player, "Somebody else's box."), (f) => f.player.getPacketSender().getChatboxGroupId() === 229],
    "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
  };
  for (const [name, [open, up]] of Object.entries(others)) {
    const f = actor(t);
    await replace(f);
    open(f);
    go(f, 8);
    assert.ok(up(f), `${name} stays`);
    f.player.getPacketSender().sendInterfaceRemoval();
    await send(f, { type: "npc_option", index: gujuo(f).getIndex(), clickType: 1 });
    until(f, () => box(f) === "Hello there.", `${name}: the talk`);
  }
  for (const wait of [0, 1, 2]) {
    const f = actor(t);
    await replace(f);
    go(f, wait);
    f.player.moveTo(new core.Location(...AWAY));
    go(f, 10);
    assert.equal(box(f), "");
    f.player.moveTo(new core.Location(...BESIDE));
    go(f, 2);
    assert.ok(gujuo(f), "he is still at the pole");
    assert.ok(Math.max(...from(f, gujuo(f)).map(Math.abs)) <= 5);
  }
});

// ---- busy, and both boxes cut short ---------------------------------------------------------------------------------

test("busy goes on with the demon's speech, with no 0 between (e3c9 t2177-2186, fa74 t7882-7907)", async (t) => {
  const f = actor(t, { stage: STAGE.TOTEM });
  const opened = await usePole(f);
  go(f, 3);
  await goOn(f);
  go(f);
  assert.equal(h.stage(f), STAGE.DEMON_TOTEM);
  go(f, 3);
  assert.equal(busy(f, opened)[0][0], 1);
  assert.ok(busy(f, opened).every(([, value]) => value === 1), JSON.stringify(busy(f, opened)));
});

test("a box of the pole cut short leaves nothing: no stage, no Gujuo, no busy, the totem kept, and it works again", async (t) => {
  const exits = {
    "a walk": (f) => send(f, { type: "move", worldX: 2850, worldY: 2917, modifierFlags: 0, run: false }),
    Escape: (f) => send(f, { type: "interface_close" }),
    "moved away": (f) => f.player.moveTo(new core.Location(...AWAY)),
    "another box": (f) => core.StatementDialogue.send(f.player, "Somebody else's box."),
    "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...AWAY), core.TeleportType.NORMAL, false),
    "a forced move": (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 6, new core.ForceMovement(f.player.getLocation().clone(), new core.Location(-1, 0), 0, 170, 3, 0))),
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
    "the bank": (f) => f.player.getBank(0).open(),
  };
  for (const stage of [STAGE.TOTEM, STAGE.DEMON_FINAL]) for (const [how, leave] of Object.entries(exits)) for (const wait of [0, 1, 3]) {
    const f = actor(t, { stage }), what = `stage ${stage}, ${how} at +${wait}`;
    await usePole(f);
    go(f, wait);
    await leave(f);
    go(f, 2);
    await goOn(f);
    go(f, how === "a death" ? 12 : 8);
    assert.deepEqual([h.stage(f), gujuo(f)], [stage, null], what);
    if (how !== "a death") assert.equal(count(f, ITEM.YOMMI_TOTEM), 1, what);
    if (how === "the bank") {
      assert.equal(busy(f).at(-1)?.[1], 1, `${what}: the bank's own`);
      f.player.getPacketSender().sendInterfaceRemoval();
    }
    assert.ok(busy(f).at(-1)?.[1] !== 1, `${what}: ${JSON.stringify(busy(f))}`);
    if (how === "a death") continue;
    f.player.moveTo(new core.Location(...BESIDE));
    f.player.getPacketSender().sendInterfaceRemoval();
    go(f, 20); // the good pole stands 19 ticks
    await replace(f);
    assert.equal(h.stage(f), stage === STAGE.TOTEM ? STAGE.DEMON_TOTEM : STAGE.REPLACED, `${what}: again`);
  }
});

test("a server stop called off at any tick of it: the box, his coming and his greeting go on", async (t) => {
  for (let at = 0; at <= 6; at++) {
    const f = actor(t);
    await usePole(f);
    go(f);
    if (at < 3) { go(f, at); await stopCalledOff(); }
    await goOn(f);
    go(f);
    if (at >= 3) { go(f, at - 3); await stopCalledOff(); }
    assert.equal(h.stage(f), STAGE.REPLACED);
    until(f, () => box(f).startsWith(GREETING), `+${at}: his greeting`, 8);
    assert.equal(count(f, ITEM.YOMMI_TOTEM), 0);
  }
});
