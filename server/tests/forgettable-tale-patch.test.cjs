// Run after `yarn build`: node --test tests/forgettable-tale-patch.test.cjs
//
// Forgettable Tale...: the Kelda hops patch is worked and grows as rsprox.com 3038ef54154c46ea9989051591be23bb (ticks 2647-2678,
// 2827-4328, 4556-4559) and f0da29f3acf84751a16bf9cf54d3e906 (ticks 11490-11518, 11660-13167, 13227-13230, 13668-14169) have it.
// Real plugins, packets and map; the clock moves 600 ms a tick.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PATCH = 8877, TILE = [2853, 10203], BESIDE = [2852, 10203, 0], AWAY = [2848, 10203, 0];
const FARMING = 823, STAGE = 822;
const FARMING_ATTRIBUTE = "quest.forgettable_tale.farming", CLOCK_ATTRIBUTE = "quest.forgettable_tale.plant-time";
const RIND_ASKED = 5, PLANTED = 6, HARVESTED = 7;
const HOPS_LINE = "Perhaps I should take a look and see if my Kelda hops have grown...";
const PLANT_LINE = "You plant 4 seeds in the hops patch.";
const GROWTH_TICKS = 500;

let I;
before(async () => {
  h.key = "forgettable_tale";
  await h.setup([BESIDE]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function clockOf(t) {
  let at = Date.now();
  t.mock.method(Date, "now", () => at);
  return (f, ticks) => { for (let i = 0; i < ticks; i++) { at += 600; h.tick(f); } };
}
function farmer(t, { stage = RIND_ASKED, farming = 0, clock = 0, items = [], seeds = 0 } = {}) {
  const f = h.actor(t, { stage, at: BESIDE, done: [], items, attributes: { [FARMING_ATTRIBUTE]: farming, [CLOCK_ATTRIBUTE]: clock } });
  if (seeds) f.player.getInventory().add(new h.core.Item(I.KELDA_SEED, seeds), false);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player }); // the patch's varbit
  f.xp = [];
  const add = f.player.getSkillManager().addExperience.bind(f.player.getSkillManager());
  f.player.getSkillManager().addExperience = (skill, amount, ...rest) => { f.xp.push([f.tick, amount]); return add(skill, amount, ...rest); };
  return f;
}
const login = (f) => {
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
};
function logout(f) {
  f.player.onLogout();
  f.player.setRegistered(false);
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const sent = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => [c.tick, c.args[1]]);
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id).map((c) => c.tick);
const swings = (f, id) => f.animations.filter((a) => a.id === id).map((a) => a.tick);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === id);
const click = (f, clickType = 1) => h.dispatch(f, { type: "object_option", id: PATCH, x: TILE[0], y: TILE[1], clickType });
const use = (f, itemId) => h.dispatch(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId: PATCH, x: TILE[0], y: TILE[1] });
/** The player's growth ticks after `at`, as Farming has them. */
function growthTick(f, at) {
  const request = { player: f.player, at, weeds: false };
  h.PM.emitCustomEvent("farming:growth-clock", request);
  return request.nextAt;
}
const walk = (f) => f.connection.dispatch([{ type: "move", x: AWAY[0], y: AWAY[1], ctrlRun: false }]);

test("raking takes four ticks a weed, each with its weed and 4 Farming XP", async (t) => {
  const f = farmer(t, { items: [I.RAKE] });
  await click(f);
  h.ticks(f, 16);
  const [first] = swings(f, 2273);
  assert.deepEqual(swings(f, 2273), [first, first + 4, first + 8]);
  assert.deepEqual(sounds(f, 2442), swings(f, 2273));
  assert.deepEqual(sent(f, FARMING).filter(([, value]) => value > 0), [[first + 4, 1], [first + 8, 2], [first + 12, 3]]);
  assert.deepEqual(f.xp, [[first + 4, 4], [first + 8, 4], [first + 12, 4]]);
  assert.equal(amount(f, I.WEEDS), 3);
  assert.deepEqual(f.animations.at(-1), { tick: first + 12, id: h.core.Animation.DEFAULT_RESET_ANIMATION.getId() }, "and the animation stops with the last");
});

test("without a rake nothing is raked", async (t) => {
  const f = farmer(t);
  await click(f);
  h.ticks(f, 8);
  assert.deepEqual([varbit(f, FARMING), swings(f, 2273).length], [0, 0]);
  assert.ok(f.messages.some(({ text }) => text === "You need a rake to weed a farming patch."), JSON.stringify(f.messages));
});

test("the raking ends with a walk away, a teleport and a lost rake", async (t) => {
  for (const stop of [walk, (f) => f.player.moveTo(new h.core.Location(...AWAY)), (f) => f.player.getInventory().deleteNumber(I.RAKE, 1)]) {
    const f = farmer(t, { items: [I.RAKE] });
    await click(f);
    h.ticks(f, 6);
    assert.equal(varbit(f, FARMING), 1);
    await stop(f);
    h.ticks(f, 12);
    assert.deepEqual([varbit(f, FARMING), amount(f, I.WEEDS)], [1, 1]);
  }
});

test("a full pack still rakes, the weed lost", async (t) => {
  const f = farmer(t, { items: [I.RAKE, ...Array(27).fill(I.LOGS)] });
  await click(f);
  h.ticks(f, 16);
  assert.deepEqual([varbit(f, FARMING), amount(f, I.WEEDS), f.xp.length], [3, 0, 3]);
});

test("the seeds go with the dibbing and are planted three ticks later, with 9 Farming XP", async (t) => {
  const f = farmer(t, { farming: 3, items: [I.SEED_DIBBER], seeds: 4 });
  await use(f, I.KELDA_SEED);
  h.ticks(f, 5);
  const [dib] = swings(f, 2291);
  assert.deepEqual([sounds(f, 2432), amount(f, I.KELDA_SEED)], [[dib], 0]);
  assert.deepEqual(sent(f, FARMING).at(-1), [dib + 3, 4]);
  assert.deepEqual(f.messages.filter(({ text }) => text === PLANT_LINE), [{ tick: dib + 3, text: PLANT_LINE, type: h.core.ChatType.SPAM }]);
  assert.deepEqual(f.xp, [[dib + 3, 9]]);
  assert.deepEqual([h.stage(f), varbit(f, STAGE)], [PLANTED, 40]);
});

test("seeds in the ground stay planted however the player leaves", async (t) => {
  for (const leave of [logout, walk, (f) => f.player.moveTo(new h.core.Location(...AWAY)), (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }]) {
    const f = farmer(t, { farming: 3, items: [I.SEED_DIBBER], seeds: 8 });
    await use(f, I.KELDA_SEED);
    assert.equal(amount(f, I.KELDA_SEED), 4);
    await leave(f);
    h.ticks(f, 5);
    assert.deepEqual([f.player.getAttribute(FARMING_ATTRIBUTE), h.stage(f), sounds(f, 2432).length, f.xp.map(([, xp]) => xp)], [4, PLANTED, 1, [9]]);
  }
});

test("a patch with weeds, three seeds or no dibber is not planted", async (t) => {
  for (const [setup, line] of [
    [{ farming: 2, items: [I.SEED_DIBBER], seeds: 4 }, "This patch needs weeding first."],
    [{ farming: 3, items: [I.SEED_DIBBER], seeds: 3 }, "You need 4 seeds to plant this crop."],
    [{ farming: 3, seeds: 4 }, "You need a seed dibber to do that."],
  ]) {
    const f = farmer(t, setup);
    await use(f, I.KELDA_SEED);
    h.ticks(f, 5);
    assert.deepEqual([amount(f, I.KELDA_SEED), h.stage(f)], [setup.seeds, RIND_ASKED]);
    assert.ok(f.messages.some(({ text }) => text === line), JSON.stringify(f.messages));
  }
});

test("the hops grow a stage on each of the player's growth ticks and are grown on the fourth", async (t) => {
  const run = clockOf(t);
  const f = farmer(t, { farming: 3, items: [I.SEED_DIBBER], seeds: 4 });
  await use(f, I.KELDA_SEED);
  run(f, 5);
  const due = growthTick(f, f.player.getAttribute(CLOCK_ATTRIBUTE));
  run(f, Math.floor((due - Date.now()) / 600) - 2);
  assert.equal(varbit(f, FARMING), 4, "not before the first");
  run(f, 5);
  for (const stage of [5, 6, 7]) {
    assert.equal(varbit(f, FARMING), stage);
    assert.ok(!f.messages.some(({ text }) => text === HOPS_LINE));
    run(f, GROWTH_TICKS);
  }
  assert.equal(varbit(f, FARMING), 8);
  assert.equal(f.messages.filter(({ text }) => text === HOPS_LINE).length, 1);
  run(f, GROWTH_TICKS * 2);
  assert.equal(varbit(f, FARMING), 8, "and they stay");
});

test("what grew while the player was away is there at the login, also in a save from before", (t) => {
  const run = clockOf(t);
  const minutes = (n) => Date.now() - n * 60_000;
  const grown = farmer(t, { stage: PLANTED, farming: 4, clock: minutes(21) });
  login(grown);
  assert.deepEqual([varbit(grown, FARMING), grown.messages.filter(({ text }) => text === HOPS_LINE).length], [8, 1]);
  const part = farmer(t, { stage: PLANTED, farming: 4, clock: minutes(8) });
  login(part);
  assert.ok([5, 6].includes(varbit(part, FARMING)), "one or two growth ticks in eight minutes");
  run(part, GROWTH_TICKS * 3 + 5);
  assert.equal(varbit(part, FARMING), 8);
  const old = farmer(t, { stage: PLANTED, farming: 8, clock: minutes(60) });
  login(old);
  assert.equal(varbit(old, FARMING), 8);
});

test("the hops come three ticks after the picking, with 10 Farming XP and no message; a second click is no second pick", async (t) => {
  const f = farmer(t, { stage: PLANTED, farming: 8, clock: 1 });
  await click(f);
  await click(f);
  h.ticks(f, 5);
  const [pick] = swings(f, 2292);
  assert.deepEqual([swings(f, 2292), sounds(f, 2437)], [[pick], [pick]]);
  assert.deepEqual(sent(f, FARMING).at(-1), [pick + 3, 3]);
  assert.deepEqual([amount(f, I.KELDA_HOPS), h.stage(f), varbit(f, STAGE)], [1, HARVESTED, 50]);
  assert.deepEqual(f.xp, [[pick + 3, 10]]);
  assert.deepEqual(f.messages.filter(({ text }) => /hops/i.test(text)), []);
});

test("hops not yet in hand stay on the patch when the player leaves, dies or fills their pack", async (t) => {
  for (const leave of [logout, walk, (f) => f.player.moveTo(new h.core.Location(...AWAY)), (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
    (f) => { for (let i = 0; i < 28; i++) f.player.getInventory().add(new h.core.Item(I.LOGS, 1), false); }]) {
    const f = farmer(t, { stage: PLANTED, farming: 8, clock: 1 });
    await click(f);
    await leave(f);
    h.ticks(f, 6);
    assert.deepEqual([f.player.getAttribute(FARMING_ATTRIBUTE), amount(f, I.KELDA_HOPS), h.stage(f)], [8, 0, PLANTED]);
  }
});

/** Each way out of the work: whether it ends it, or is a click or a window that leaves it alone. */
const EXITS = () => {
  const go = (type) => (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType[type], false);
  const send = (packet) => (f) => f.connection.dispatch([packet]);
  const main = (161 << 16) | 16;
  return {
    "a death": [(f) => { f.player.setHitpoints(0); f.player.appendDeath(); }, true],
    "a spell": [go("NORMAL"), true], "a tablet": [go("TELE_TAB"), true], "a move by the server": [(f) => f.player.moveTo(new h.core.Location(...AWAY)), true],
    "a logout": [logout, true], "a walk": [walk, true],
    "a forced movement": [(f) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 2, new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, 2, 0), 0, 60, 0, 0xffff))), true],
    "a bank": [(f) => f.player.getBank(0).open(), false],
    "a modal": [(f) => f.player.getPacketSender().sendSubInterface(main, 134, 0), false],
    "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() {} })), false],
    "a prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, false],
    Escape: [send({ type: "interface_close" }), false],
    "the run orb": [send({ type: "varp_transmit", varpId: 173, value: 1 }), false],
    "a side tab": [send({ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: -1, itemId: -1 }), false],
    "another's talk": [(f) => h.core.StatementDialogue.send(f.player, "Something else."), false],
  };
};

test("raking, planting and picking, left in every way at every tick", async (t) => {
  // A walk is dealt with on the next tick, and what was due on it comes first.
  for (const [exit, [go, ends]] of Object.entries(EXITS())) for (let at = 0; at < 6; at++) {
    const leave = async (f) => { await go(f); if (exit === "a walk") h.tick(f); };
    const raker = farmer(t, { items: [I.RAKE] });
    await click(raker);
    h.ticks(raker, at);
    let raked = varbit(raker, FARMING);
    await leave(raker);
    if (exit === "a walk") raked = varbit(raker, FARMING);
    h.ticks(raker, 14);
    const done = raker.player.getAttribute(FARMING_ATTRIBUTE);
    assert.equal(done, ends ? raked : 3, `raking, ${exit} at ${at}`);

    const planter = farmer(t, { farming: 3, items: [I.SEED_DIBBER], seeds: 4 });
    await use(planter, I.KELDA_SEED);
    h.ticks(planter, at);
    await leave(planter);
    h.ticks(planter, 6);
    assert.deepEqual([planter.player.getAttribute(FARMING_ATTRIBUTE), h.stage(planter)], [4, PLANTED], `planting, ${exit} at ${at}`);

    const picker = farmer(t, { stage: PLANTED, farming: 8, clock: 1, items: [I.RAKE] });
    await click(picker);
    h.ticks(picker, at);
    let had = h.stage(picker) === HARVESTED;
    await leave(picker);
    if (exit === "a walk") had = h.stage(picker) === HARVESTED;
    h.ticks(picker, 6);
    const picked = had || !ends;
    assert.deepEqual([picker.player.getAttribute(FARMING_ATTRIBUTE) === 8, h.stage(picker)], [!picked, picked ? HARVESTED : PLANTED], `picking, ${exit} at ${at}`);
    if (exit !== "a death") assert.equal(amount(picker, I.KELDA_HOPS), picked ? 1 : 0, `picking, ${exit} at ${at}`);
  }
});

/** A client's own bytes. */
const bytes = async (f, hex) => {
  for (const packet of require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from(hex, "hex"))) await f.connection.dispatch([packet]);
  h.tick(f);
};
const PATCH_CLICK = "60a50bdb2700222d", ALL_SETTINGS = "1700740020ffffffff", EQUIPMENT_STATS = "1701830001ffffffff", CLOSE = "37";
test("windows do not stop raking or picking: All Settings open before or during, equipment stats opened and closed", async (t) => {
  for (const [before, during] of [[[ALL_SETTINGS], []], [[], [ALL_SETTINGS]], [[], [EQUIPMENT_STATS, CLOSE]]]) for (const picking of [false, true]) {
    const f = farmer(t, picking ? { stage: PLANTED, farming: 8, clock: 1 } : { items: [I.RAKE] });
    while (f.player.busy()) h.tick(f);
    for (const hex of before) await bytes(f, hex);
    await bytes(f, PATCH_CLICK);
    for (const hex of during) await bytes(f, hex);
    h.ticks(f, 16);
    assert.deepEqual([varbit(f, FARMING), amount(f, I.KELDA_HOPS), amount(f, I.WEEDS)], picking ? [3, 1, 0] : [3, 0, 3], `${picking ? "picking" : "raking"}, ${before} then ${during}`);
  }
});

test("two players at the patch: one leaves, the other's work goes on", async (t) => {
  const stays = farmer(t, { items: [I.RAKE] }), goes = farmer(t, { items: [I.RAKE] });
  await click(stays);
  await click(goes);
  h.ticks(stays, 6);
  goes.player.moveTo(new h.core.Location(...AWAY));
  h.ticks(stays, 10);
  assert.deepEqual([varbit(stays, FARMING), varbit(goes, FARMING)], [3, 1]);
});

test("the weeds come back on the bare patch, one a growth tick", async (t) => {
  const run = clockOf(t);
  const f = farmer(t, { stage: PLANTED, farming: 8, clock: 1 });
  await click(f);
  run(f, 5);
  assert.equal(varbit(f, FARMING), 3);
  const due = growthTick(f, f.player.getAttribute(CLOCK_ATTRIBUTE));
  run(f, Math.ceil((due - Date.now()) / 600) + 2);
  assert.equal(varbit(f, FARMING), 2);
  run(f, GROWTH_TICKS);
  assert.equal(varbit(f, FARMING), 1);
  run(f, GROWTH_TICKS * 3);
  assert.equal(varbit(f, FARMING), 0);
});

test("the patch is raked, planted and picked from two, three and five tiles away: the player walks up first", async (t) => {
  const canStep = (x, y, dx, dy) => h.core.RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, null);
  const seen = new Map([[BESIDE.join(), BESIDE]]);
  for (const [x, y] of seen.values()) for (const [dx, dy] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
    if (seen.size < 400 && canStep(x, y, dx, dy)) seen.set([x + dx, y + dy, 0].join(), seen.get([x + dx, y + dy, 0].join()) ?? [x + dx, y + dy, 0]);
  }
  for (const distance of [2, 3, 5]) {
    const stand = [...seen.values()].find(([x, y]) => Math.max(TILE[0] - x, Math.abs(TILE[1] - y)) === distance && x < TILE[0]);
    assert.ok(stand, `a tile ${distance} away`);
    const at = (f) => { f.player.moveTo(new h.core.Location(...stand)); h.tick(f); return f; };
    const raker = at(farmer(t, { items: [I.RAKE] }));
    await click(raker);
    h.ticks(raker, 26);
    assert.equal(varbit(raker, FARMING), 3, `raked from ${distance}`);
    const planter = at(farmer(t, { farming: 3, items: [I.SEED_DIBBER], seeds: 4 }));
    await use(planter, I.KELDA_SEED);
    h.ticks(planter, 14);
    assert.equal(h.stage(planter), PLANTED, `planted from ${distance}`);
    const picker = at(farmer(t, { stage: PLANTED, farming: 8, clock: 1 }));
    await click(picker);
    h.ticks(picker, 14);
    assert.equal(amount(picker, I.KELDA_HOPS), 1, `picked from ${distance}`);
  }
});

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");

async function dib(t, offset) {
  const f = farmer(t, { farming: 3, items: [I.SEED_DIBBER], seeds: 4 });
  f.player.setAttribute("quest.forgettable_tale.seeds", 15);
  await use(f, I.KELDA_SEED);
  assert.equal(amount(f, I.KELDA_SEED), 0);
  h.ticks(f, offset);
  assert.equal(varbit(f, FARMING), 3);
  assert.deepEqual(f.xp, []);
  return f;
}

function restored(t, save) {
  const back = farmer(t);
  save.applyToPlayer(back.player);
  login(back);
  assert.deepEqual([amount(back, I.KELDA_SEED), varbit(back, FARMING), h.stage(back)], [0, 4, PLANTED]);
  assert.ok(back.player.getAttribute(CLOCK_ATTRIBUTE) > 0);
  return back;
}

for (const offset of [0, 1, 2]) {
  test(`paid planting survives an ordinary save at offset ${offset}`, async (t) => {
    const run = clockOf(t), f = await dib(t, offset);
    const back = restored(t, PlayerSave.fromPlayer(f.player));
    run(f, 3 - offset);
    assert.deepEqual(f.xp, [[swings(f, 2291)[0] + 3, 9]]);
    run(back, GROWTH_TICKS + 2);
    assert.ok(varbit(back, FARMING) > 4);
  });
}

for (const offset of [0, 1, 2]) test(`paid planting survives World removal before logout at offset ${offset}, with its 9 XP once`, async (t) => {
  const f = await dib(t, offset);
  const farmingXp = (player) => player.getSkillManager().getExperience(h.core.Skill.FARMING), before = farmingXp(f.player);
  f.player.requestLogout();
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
  assert.equal(h.stage(f), PLANTED);
  const save = PlayerSave.fromPlayer(f.player), after = farmingXp(f.player);
  assert.ok(after > before);
  h.ticks(f, 5);
  assert.deepEqual(f.xp.map(([, xp]) => xp), [9]);
  const back = restored(t, save);
  h.ticks(back, 5);
  assert.deepEqual([farmingXp(back.player), back.xp], [after, []]);
});

test("trained Barbarian planting needs no dibber", async (t) => {
  const f = farmer(t, { farming: 3, seeds: 4 });
  require("../plugins/skills/farming/Patches.Farming").farmFor(f.player).barbarian = { planting: 3 };
  await use(f, I.KELDA_SEED);
  h.ticks(f, 3);
  assert.deepEqual([amount(f, I.KELDA_SEED), h.stage(f), varbit(f, FARMING)], [0, PLANTED, 4]);
});

for (const picking of [false, true]) test(`a foreign movement hold stops ${picking ? "picking" : "raking"}`, async (t) => {
  for (const wait of [20, 1]) {
    const f = farmer(t, picking ? { stage: PLANTED, farming: 8, clock: 1 } : { items: [I.RAKE] });
    await click(f);
    h.tick(f);
    assert.equal(swings(f, picking ? 2292 : 2273).length, 1);
    ObstacleRunner.run({ player: f.player }, [{ wait }], { busyVarbit: false });
    h.ticks(f, 6);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), wait === 20);
    assert.deepEqual([varbit(f, FARMING), amount(f, I.KELDA_HOPS), f.xp], [picking ? 8 : 0, 0, []]);
  }
});

for (const offset of [0, 1, 2]) test(`paid planting at a cancelled shutdown at offset ${offset}`, async (t) => {
  const { Server } = require("../dist/Server");
  const { GameConstants } = require("../dist/game/GameConstants");
  const run = clockOf(t), f = await dib(t, offset);
  let save, stage, paid;
  t.mock.method(h.core.World, "savePlayers", () => {
    stage = h.stage(f);
    paid = f.xp.map(([, xp]) => xp);
    save = PlayerSave.fromPlayer(f.player);
    return { saved: 1, failed: 0 };
  });
  const flush = t.mock.method(GameConstants.PLAYER_PERSISTENCE, "refusedAtShutdown", async () => { throw new Error("write failed"); });
  t.mock.method(console, "error", () => {});
  await Server.gracefulShutdown("test");
  assert.equal(flush.mock.callCount(), 1);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(stage, PLANTED);
  assert.deepEqual(paid, [9], "in the save");
  restored(t, save);
  run(f, GROWTH_TICKS + 5);
  assert.deepEqual(f.xp.map(([, xp]) => xp), [9], "and not again on the third tick");
  assert.ok(varbit(f, FARMING) > 4);
});

function cancelMove(player) {
  const { ForceMovementTask, ForceMovement, Location, TaskManager, Flag } = h.core;
  const move = new ForceMovement(player.getLocation().clone(), new Location(0, 1, 0), 0, 90, 0, -1);
  const task = new ForceMovementTask(player, 3, move);
  TaskManager.submit(task);
  task.stop();
  assert.equal(player.getForceMovement(), null);
  assert.ok(player.getUpdateFlag().flagged(Flag.FORCED_MOVEMENT));
}

for (const picking of [false, true]) {
  for (const leaving of [false, true]) test(`${leaving ? "pending removal" : "cancelled force"} stops ${picking ? "picking" : "raking"}`, async (t) => {
    const f = farmer(t, picking ? { stage: PLANTED, farming: 8, clock: 1 } : { items: [I.RAKE] });
    await click(f);
    h.tick(f);
    const [start] = swings(f, picking ? 2292 : 2273);
    assert.ok(start);
    if (leaving) {
      h.ticks(f, start + (picking ? 2 : 3) - f.tick);
      assert.deepEqual(f.xp, []);
      f.player.requestLogout();
      assert.ok(f.player.isLeavingWorld());
      h.core.World.process();
      assert.equal(f.player.isRegistered(), false);
    } else {
      cancelMove(f.player);
      h.ticks(f, 6);
    }
    assert.deepEqual([f.player.getAttribute(FARMING_ATTRIBUTE), h.stage(f), amount(f, picking ? I.KELDA_HOPS : I.WEEDS), f.xp],
      [picking ? 8 : 0, picking ? PLANTED : RIND_ASKED, 0, []]);
  });
}

test("paid planting survives a stopped move and leaves a replacement hold intact", async (t) => {
  const f = await dib(t, 0);
  cancelMove(f.player);
  ObstacleRunner.run({ player: f.player }, [{ wait: 20 }], { busyVarbit: false });
  h.ticks(f, 6);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  assert.deepEqual([varbit(f, FARMING), h.stage(f), f.xp], [4, PLANTED, [[swings(f, 2291)[0] + 3, 9]]]);
});
