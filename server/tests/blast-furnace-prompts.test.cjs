// Real object, NPC and chatbox packets in the furnace room.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send, widget, each, AWAY, CLICKS, OTHER_BOXES, readyToTeleport } = require("./helpers/tears-of-guthix-interrupts.cjs");

before(() => h.setup([[1940, 4963], [3222, 3218]], { definitions: true }));
after(h.teardown);

const sender = f => f.player.getPacketSender();
const choose = (f, childIndex) => send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex });
const amount = (f, amount) => send(f, { type: "dialogue_amount", amount });
const coins = f => f.player.getInventory().getAmount(995);
const coffer = f => h.clickObject(f, 29330, [1946, 4957]);

function smith(t, balance = 0, at = [1945, 4957, 0], conveyor = []) {
  const state = { coffer: balance, ores: { 453: 10 }, conveyor };
  const f = h.actor(t, { at, attributes: { "blast-furnace": state } });
  f.state = state;
  f.player.getInventory().adds(995, 676598);
  h.ticks(f, 2);
  f.scripts = [];
  const script = sender(f).sendClientScript.bind(sender(f));
  sender(f).sendClientScript = (...args) => {
    f.scripts.push(args);
    return script(...args);
  };
  return f;
}

test("empty coffer, carried balance, deposit receipt and bank click (aaf0f478 t65-81)", async t => {
  const f = smith(t);
  await coffer(f);
  assert.equal(h.shown(f)?.text, "Deposit coins.|Cancel");
  await choose(f, 2);
  assert.equal(sender(f).hasInputPrompt(), false);
  await coffer(f);
  await choose(f, 1);
  assert.deepEqual(f.scripts.find(([id]) => id === 108), [108, "Deposit how much? (676,598 coins)"]);
  await amount(f, 20000);
  assert.equal(coins(f), 656598);
  assert.equal(f.state.coffer, 20000);
  assert.equal(h.shown(f)?.text, "The coffer now contains 20,000 coins.");
  assert.ok(f.scripts.some(([id, arg]) => id === 6665 && arg === 1));
  assert.ok(f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 2115));
  assert.ok(f.calls.some(c => c.name === "sendItemOnInterfaces" &&
    c.args[0] === ((193 << 16) | 1) && c.args[1] === 1001 && c.args[2] === 400));
  await h.dispatch(f, { type: "object_option", id: 26707, x: 1948, y: 4956, clickType: 1 });
  assert.equal(sender(f).getChatboxGroupId(), -1);
  for (let i = 0; i < 8 && f.player.getInterfaceId() !== 12; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 12);
});

test("withdraw quotes the remaining coffer balance when selected", async t => {
  const f = smith(t, 30000);
  await coffer(f);
  h.tick(f);
  const balance = f.state.coffer;
  await choose(f, 2);
  assert.deepEqual(f.scripts.find(([id]) => id === 108), [108, `Withdraw how much? (${balance.toLocaleString("en-US")} coins)`]);
  await amount(f, 100);
  assert.equal(coins(f), 676698);
  assert.equal(f.state.coffer, balance - 100);
});

test("emptying the coffer on the landing tick still smelts the load that landed", async t => {
  const load = { item: 440, count: 5, tiles: 0 };
  const f = smith(t, 30000, undefined, [load]);
  const xp = () => f.player.getSkillManager().getSkills().getExperiences()[h.core.Skill.SMITHING.getIndex()];
  const before = xp();
  await coffer(f);
  await choose(f, 2);
  assert.ok(f.player.getEnteredAmountAction());
  for (let i = 0; i < 8 && f.state.conveyor.length; i++) h.tick(f);
  assert.equal(f.state.ores[440], 5);
  await amount(f, 30000);
  assert.equal(f.state.coffer, 0);
  assert.equal(f.state.ores[440], 5);
  h.tick(f);
  assert.equal(f.state.ores[440], 0);
  assert.equal(f.state.bars[2353], 5);
  assert.equal(xp() - before, 87.5);
  h.ticks(f, 5);
  assert.equal(f.state.bars[2353], 5);
  assert.equal(f.state.coffer, 0);
});

// A load put on the belt between another load's landing and its bars, one tick later.
const IRON_ORE = 440, COAL = 453, IRON_BAR = 2351, STEEL_BAR = 2353;
const smithingXp = f => f.player.getSkillManager().getSkills().getExperiences()[h.core.Skill.SMITHING.getIndex()];
const onBelt = (f, item) => f.state.conveyor.filter(load => load.item === item).reduce((sum, load) => sum + load.count, 0);
/** Every ore the smith still has: carried, riding, in the pot, or made into bars. */
const ironOwned = f => f.player.getInventory().getAmount(IRON_ORE) + onBelt(f, IRON_ORE) + (f.state.ores[IRON_ORE] ?? 0) +
  (f.state.bars[IRON_BAR] ?? 0) + (f.state.bars[STEEL_BAR] ?? 0);
const coalOwned = f => f.player.getInventory().getAmount(COAL) + onBelt(f, COAL) + (f.state.ores[COAL] ?? 0) + (f.state.bars[STEEL_BAR] ?? 0);

/** Stops on the landing tick, with the belt question open and `carried` in the pack. */
async function landing(t, loads, carried) {
  const f = smith(t, 30000, [1942, 4967, 0], loads.map(([item, count]) => ({ item, count, tiles: 0 })));
  f.state.ores = {};
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 45, false);
  f.state.permitUntil = Date.now() + 60000;
  for (const [item, count] of carried) f.player.getInventory().adds(item, count);
  await h.clickObject(f, 9100, [1943, 4967]);
  assert.equal(h.shown(f)?.title, "Add all your ore to the furnace?");
  for (let i = 0; i < 8 && f.state.conveyor.length; i++) h.tick(f);
  for (const [item, count] of loads) assert.equal(f.state.ores[item], count);
  f.before = smithingXp(f);
  return f;
}

// The landed load, the load placed in the gap, then bars and XP one tick after landing and at the end.
const gaps = {
  "iron, then coal": [[[IRON_ORE, 5]], [[COAL, 5]], [5, 0, 62.5], [5, 0, 62.5]],
  "iron, then iron and coal": [[[IRON_ORE, 5]], [[IRON_ORE, 4], [COAL, 4]], [5, 0, 62.5], [5, 4, 132.5]],
  "coal, then iron": [[[COAL, 5]], [[IRON_ORE, 5]], [0, 0, 0], [0, 5, 87.5]],
  "iron and coal, then iron": [[[IRON_ORE, 5], [COAL, 5]], [[IRON_ORE, 3]], [0, 5, 87.5], [3, 5, 125]],
};
const made = f => [f.state.bars[IRON_BAR] ?? 0, f.state.bars[STEEL_BAR] ?? 0, smithingXp(f) - f.before];

for (const [name, [loads, carried, next, end]] of Object.entries(gaps)) {
  test("a landed load is smelted although another is placed before its bars: " + name, async t => {
    const f = await landing(t, loads, carried);
    const owned = [ironOwned(f), coalOwned(f)];
    await choose(f, 1);
    assert.equal(f.state.conveyor.length, carried.length);
    assert.deepEqual(made(f), [0, 0, 0]);
    h.tick(f);
    assert.deepEqual(made(f), next);
    h.ticks(f, 10);
    assert.deepEqual(made(f), end);
    assert.deepEqual([ironOwned(f), coalOwned(f)], owned);
  });

  test("the coffer running out in that tick keeps the landed load's bars: " + name, async t => {
    const f = await landing(t, loads, carried);
    const owned = [ironOwned(f), coalOwned(f)];
    f.state.coffer = 1;
    await choose(f, 1);
    h.tick(f);
    assert.equal(f.state.coffer, 0);
    assert.deepEqual(made(f), next);
    h.ticks(f, 28);
    assert.deepEqual(made(f), next);
    assert.equal(f.state.conveyor.length, carried.length);
    assert.deepEqual([ironOwned(f), coalOwned(f)], owned);
    f.state.coffer = 30000;
    h.ticks(f, 10);
    assert.deepEqual(made(f), end);
  });

  test("leaving the room in that tick keeps the landed load's bars: " + name, async t => {
    const f = await landing(t, loads, carried);
    await choose(f, 1);
    f.player.moveTo(new h.core.Location(3222, 3218, 0));
    h.ticks(f, 10);
    assert.deepEqual(made(f), end);
    f.player.moveTo(new h.core.Location(1942, 4967, 0));
    h.ticks(f, 5);
    assert.deepEqual(made(f), end);
  });
}

test("logging out between landing and production saves the bars once, even with nothing left to pay", async t => {
  for (const placed of [false, true]) await each(async t => {
    const f = await landing(t, [[IRON_ORE, 5]], [[IRON_ORE, 4], [COAL, 4]]);
    if (placed) await choose(f, 1);
    f.state.coffer = 0;
    f.player.requestLogout();
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    assert.deepEqual(made(f), [5, 0, 62.5]);
    const saved = JSON.parse(JSON.stringify(f.state));
    const back = h.actor(t, { at: [1942, 4967, 0], attributes: { "blast-furnace": saved } });
    back.state = saved;
    back.before = smithingXp(back);
    h.ticks(back, 10);
    assert.deepEqual(made(back), [5, 0, 0]);
    saved.coffer = 30000;
    h.ticks(back, 10);
    assert.deepEqual(made(back), placed ? [5, 4, 70] : [5, 0, 0]);
  });
});

test("another smith's load in that tick changes nothing for either", async t => {
  const a = await landing(t, [[IRON_ORE, 5]], [[COAL, 5]]);
  const b = smith(t, 30000, [1942, 4967, 0]);
  b.state.ores = {};
  b.before = smithingXp(b);
  // The second smith's arrival took ticks: put the first back on a landing.
  a.before = smithingXp(a);
  const had = a.state.bars[IRON_BAR];
  for (const f of [a, b]) {
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 45, false);
    f.state.permitUntil = Date.now() + 60000;
    f.player.getInventory().adds(IRON_ORE, 3);
  }
  const { useOreOnBelt } = require("../plugins/minigames/blastfurnace/Furnace.BlastFurnace")._test;
  useOreOnBelt({ player: a.player, itemId: IRON_ORE });
  for (let i = 0; i < 8 && a.state.conveyor.length; i++) h.tick(a);
  assert.equal(a.state.ores[IRON_ORE], 3);
  useOreOnBelt({ player: a.player, itemId: COAL });
  useOreOnBelt({ player: b.player, itemId: IRON_ORE });
  h.tick(a);
  assert.deepEqual(made(a), [had + 3, 0, 37.5]);
  assert.deepEqual(made(b), [0, 0, 0]);
  h.ticks(a, 10);
  assert.deepEqual(made(a), [had + 3, 0, 37.5]);
  assert.equal(a.state.ores[COAL], 5);
  assert.deepEqual(made(b), [3, 0, 37.5]);
  assert.equal(b.state.ores[COAL] ?? 0, 0);
});

const paths = ["belt", "coffer", "deposit", "withdraw", "pot", "destroy", "pay"];
const target = (162 << 16) | 568;

async function open(f, path) {
  if (path === "belt") {
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 45, false);
    f.state.permitUntil = Date.now() + 60000;
    if (!f.player.getInventory().getAmount(453)) f.player.getInventory().adds(453, 1);
    await h.clickObject(f, 9100, [1943, 4967]);
    assert.equal(h.shown(f)?.title, "Add all your ore to the furnace?");
  } else if (path === "pay") {
    f.foreman ??= h.spawn(f, 2923, [1944, 4957, 0]);
    await h.talk(f, f.foreman, 3);
    assert.equal(h.shown(f)?.text, "Yes|No");
  } else if (path === "destroy" || path === "pot") {
    await h.clickObject(f, 9098, [1942, 4963]);
    assert.equal(h.shown(f)?.title, "Melting pot");
    if (path === "destroy") {
      await choose(f, 2);
      assert.equal(h.shown(f)?.title, "Destroy all ore in the furnace?");
    }
  } else {
    await coffer(f);
    assert.match(h.shown(f)?.text, /Withdraw coins/);
    if (path !== "coffer") {
      await choose(f, path === "deposit" ? 1 : 2);
      assert.ok(f.player.getEnteredAmountAction());
    }
  }
}

const actor = (t, path) => smith(t, 30000, path === "belt" ? [1942, 4967, 0] : ["destroy", "pot"].includes(path) ? [1941, 4963, 0] : undefined);
const numeric = path => ["deposit", "withdraw"].includes(path);
const reply = (f, path) => numeric(path) ? amount(f, 100) : choose(f, path === "pot" ? 2 : 1);
const assets = f => [coins(f), f.state.coffer, f.state.ores[453], f.state.permitUntil, f.player.getInventory().getAmount(453)];

async function stale(f, path, label) {
  const before = assets(f);
  await reply(f, path);
  assert.deepEqual(assets(f), before, label);
  assert.ok(f.player.getEnteredAmountAction() == null, label);
  assert.notEqual(h.shown(f)?.title, "Destroy all ore in the furnace?", label);
}

function force(f) {
  f.player.setForceMovement(new h.core.ForceMovement(
    f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1));
}

const exits = {
  ...AWAY, ...CLICKS, force,
  finished: f => { force(f); f.player.setForceMovement(null); },
  cleared: f => { force(f); f.player.setForceMovement(null); f.player.getUpdateFlag().reset(); },
  released: f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  logout: f => f.player.onLogout(),
  shutdown: () => h.PM.emitServerShutdown({}),
  bank: f => f.player.getBank(0).open(),
  modal: f => sender(f).sendSubInterface((161 << 16) | 16, 392, 0),
  remount: f => sender(f).sendSubInterface(target, 219, 0),
  statement: OTHER_BOXES["a statement"],
  creation: f => sender(f).sendCreationMenu(new h.core.CreationMenu("Other", [952], { execute() {} })),
};

for (const path of paths) {
  test(path + " rejects stale replies without closing replacements", async () => {
    for (const [name, leave] of Object.entries(exits)) await each(async t => {
      const f = actor(t, path);
      if (name.includes("teleport")) readyToTeleport(f);
      await open(f, path);
      await leave(f);
      const replacement = sender(f).getSubInterfaceAt(target);
      await stale(f, path, name);
      if (["remount", "statement", "creation"].includes(name)) {
        assert.ok(replacement);
        assert.equal(sender(f).getSubInterfaceAt(target), replacement);
      }
      if (name === "bank") assert.equal(f.player.getInterfaceId(), 12);
      if (name === "modal") assert.equal(sender(f).getSubInterfaceAt((161 << 16) | 16)?.groupId, 392);
      if (name === "shutdown") await open(f, path);
    });
  });

  test(path + " leaves held and same-turn answers alone and can reopen", async () => {
    for (const held of [true, false]) for (const number of [true, false]) await each(async t => {
      const f = actor(t, path);
      await open(f, path);
      let received;
      const action = { execute: value => { received = value; } };
      if (number) {
        f.player.setEnteredAmountAction(action);
        sender(f).sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender(f).sendEnterInputPrompt("Who?");
      }
      if (held) h.tick(f);
      if (number) await amount(f, 7);
      else await send(f, { type: "dialogue_input", value: "test" });
      assert.equal(received, number ? 7 : "test");
      await stale(f, path, "covered");
      await open(f, path);
    });
  });

  test(path + " remains usable after clicking Inventory with coins in it", async t => {
    const f = actor(t, path);
    await open(f, path);
    assert.equal(coins(f), 676598);
    await send(f, widget(161, 62));
    h.tick(f);
    await reply(f, path);
    if (path === "pay") {
      assert.ok(f.state.permitUntil > Date.now());
      assert.equal(coins(f), 674098);
    }
    if (path === "belt") assert.equal(f.player.getInventory().getAmount(453), 0);
    if (path === "destroy") assert.deepEqual(f.state.ores, {});
    if (path === "pot") assert.equal(h.shown(f)?.title, "Destroy all ore in the furnace?");
    if (path === "coffer") assert.ok(f.player.getEnteredAmountAction());
    if (numeric(path)) assert.equal(coins(f), path === "deposit" ? 676498 : 676698);
  });
}

const foremanChoices = ["What?", "Can I use the furnace to smelt ore?", "I don't have level 60.", "Okay."];

async function reachForemanQuestion(t, stop, charm = false) {
  const f = smith(t);
  if (charm) f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(h.core.ItemIdentifiers.RING_OF_CHAROS_A_, 1));
  await h.talk(f, h.spawn(f, 2923, [1944, 4957, 0]));
  for (const choice of foremanChoices) {
    for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    const options = h.shown(f)?.text.split("|") ?? [];
    assert.ok(options.includes(choice), JSON.stringify(options));
    const index = options.indexOf(choice) + 1;
    if (choice === stop) {
      if (charm) assert.ok(options.some(text => text.includes("1250")));
      return { f, index: charm ? options.findIndex(text => text.includes("1250")) + 1 : index };
    }
    await choose(f, index);
    h.tick(f);
  }
}

for (const stop of foremanChoices) {
  test("Talk-to preserves an immediate replacement at " + stop, async t => {
    const { f, index } = await reachForemanQuestion(t, stop);
    const before = assets(f);
    const s = sender(f);
    s.withChatboxOwner({}, () => s.sendChatboxInterface(219, true));
    const replacement = s.getSubInterfaceAt(target);
    mainWindow(f, false);
    await choose(f, index);
    checkWindow(f, false);
    assert.equal(s.getSubInterfaceAt(target), replacement);
    assert.deepEqual(assets(f), before);
  });

  test("a new question gets its first reply after Talk-to at " + stop, async t => {
    const { f } = await reachForemanQuestion(t, stop);
    const before = assets(f);
    let answered = false;
    h.PM.createApi("OtherQuestion").sendMultiChatboxPrompt(f.player, "Other?", "Yes", () => { answered = true; }, "No", () => {});
    await choose(f, 1);
    assert.equal(answered, true);
    assert.deepEqual(assets(f), before);
  });
}

test("the fee through Talk-to stays scoped through successive lines and choices", async t => {
  for (const stop of [false, true]) {
    const f = smith(t);
    await h.talk(f, h.spawn(f, 2923, [1944, 4957, 0]));
    for (const choice of foremanChoices) {
      for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
      const options = h.shown(f)?.text.split("|") ?? [];
      assert.ok(options.includes(choice), JSON.stringify(options));
      if (stop && choice === "Okay.") h.PM.emitServerShutdown({});
      await choose(f, options.indexOf(choice) + 1);
      h.tick(f);
    }
    for (let i = 0; i < 4 && h.shown(f)?.who === "PLAYER"; i++) await h.continueLine(f);
    assert.equal(coins(f), stop ? 676598 : 674098);
    assert.equal(f.state.permitUntil > Date.now(), !stop);
  }
});

test("another 219 question owns its first reply, even over a coffer amount", async () => {
  for (const path of paths) await each(async t => {
    const f = actor(t, path);
    await open(f, path);
    let answered = false;
    h.PM.createApi("OtherQuestion").sendMultiChatboxPrompt(f.player, "Other?", "Yes", () => { answered = true; }, "No", () => {});
    const before = assets(f);
    await choose(f, 1);
    assert.equal(answered, true);
    assert.deepEqual(assets(f), before);
    assert.ok(f.player.getEnteredAmountAction() == null);
  });
});

const PRAYERS = 541, THICK_SKIN = 9, QUICK_PRAYER = 4;
const actions = {
  prayer: widget(PRAYERS, THICK_SKIN),
  "quick prayer": widget(PRAYERS, QUICK_PRAYER),
  "direct emote": { type: "emote", index: 0, loop: false },
};

function mainWindow(f, closed) {
  sender(f).sendInterface(392);
  sender(f).setBusyModal(true);
  assert.equal(f.player.getInterfaceId(), 392);
  assert.ok(sender(f).isBusyModal());
  if (closed) {
    f.player.setInterfaceId(-1);
    sender(f).setBusyModal(false);
  }
}

function checkWindow(f, closed) {
  assert.equal(f.player.getInterfaceId(), closed ? -1 : 392);
  assert.equal(sender(f).isBusyModal(), !closed);
}

for (const path of paths) {
  for (const closed of [false, true]) test(path + " rejects an unrendered " + (closed ? "closed" : "open") + " window", async t => {
    const f = actor(t, path);
    f.player.setPlayerBot(true);
    assert.ok(f.player.isUnwatchedBot());
    await open(f, path);
    mainWindow(f, closed);
    await stale(f, path, "main window");
    checkWindow(f, closed);
  });

  if (numeric(path)) {
    for (const [name, packet] of Object.entries(actions)) test(path + " expires on " + name, async t => {
      const f = actor(t, path);
      await open(f, path);
      await send(f, packet);
      await stale(f, path, name);
      await open(f, path);
      await reply(f, path);
      assert.equal(coins(f), path === "deposit" ? 676498 : 676698);
    });
  } else {
    for (const direct of [false, true]) test(path + " preserves a 219 " + (direct ? "remount" : "owner change") + " and main window", async t => {
      const f = actor(t, path);
      await open(f, path);
      if (direct) sender(f).sendSubInterface(target, 219, 0);
      else sender(f).withChatboxOwner({}, () => sender(f).sendChatboxInterface(219, true));
      const replacement = sender(f).getSubInterfaceAt(target);
      mainWindow(f, false);
      const before = assets(f);
      await choose(f, 1);
      assert.deepEqual(assets(f), before);
      checkWindow(f, false);
      assert.equal(sender(f).getSubInterfaceAt(target), replacement);
    });
  }
}

test("belt No keeps ore, Yes asks again, and option two remembers only a successful load", async t => {
  const f = actor(t, "belt");
  await open(f, "belt");
  await choose(f, 3);
  assert.equal(f.player.getInventory().getAmount(453), 1);
  assert.equal(sender(f).getVarbit(12393), 0);
  await open(f, "belt");
  f.state.permitUntil = 0;
  await choose(f, 2);
  assert.equal(f.player.getInventory().getAmount(453), 1);
  await h.continueLine(f);
  await open(f, "belt");
  await choose(f, 1);
  assert.equal(f.player.getInventory().getAmount(453), 0);
  await open(f, "belt");
  await choose(f, 2);
  f.player.getInventory().adds(453, 1);
  await h.clickObject(f, 9100, [1943, 4967]);
  assert.equal(f.player.getInventory().getAmount(453), 0);
  assert.equal(f.state.conveyor.reduce((n, load) => n + load.count, 0) + f.state.ores[453], 13);
});

for (const kind of ["belt", "coffer"]) test(`the ${kind} asks its question after a PIN that takes three ticks to type`, async t => {
  const Common = require("../plugins/interface/bankpin/Common.BankPin");
  const f = actor(t, kind);
  Common.set(f.player, "settings", 1);
  Common.set(f.player, "hash", Common.hash(f.player, "1739"));
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 45, false);
  f.state.permitUntil = Date.now() + 60000;
  f.player.getInventory().adds(453, 1);
  if (kind === "belt") await h.clickObject(f, 9100, [1943, 4967]);
  else await coffer(f);
  assert.equal(f.player.getInterfaceId(), 213);
  h.ticks(f, 3);
  await amount(f, 1739);
  const question = h.shown(f)?.text;
  assert.match(question ?? "", kind === "belt" ? /^Yes\|Yes, and don't ask again\.\|No$/ : /coins\.\|Cancel$/);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, question, "and it stays");
});

test("belt rejects superseded busy and movement holds and leaves their owners alone", async () => {
  for (const replace of [
    f => sender(f).sendVarbit(12393, 1),
    f => sender(f).sendConfig(3077, 1 << 16),
    f => f.player.getMovementQueue().setBlockMovement(true),
  ]) await each(async t => {
    const f = actor(t, "belt");
    await open(f, "belt");
    replace(f);
    const movement = f.player.getMovementQueue().isMovementBlocked();
    await stale(f, "belt", "replaced");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), movement);
    if (!movement) assert.equal(sender(f).getVarbit(12393), 1);
  });
});

test("belt releases busy after non-busy teleports and movement-only obstacles", async () => {
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  for (const name of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO", "obstacle"]) {
    await each(async t => {
      const f = actor(t, "belt"), p = f.player;
      await open(f, "belt");
      if (name === "obstacle") runner.run({ player: p }, [{ wait: 5 }], { busyVarbit: false });
      else h.core.TeleportHandler.teleport(p, new h.core.Location(3222, 3218, 0), h.core.TeleportType[name], false);
      const held = () => p.isTeleportingReturn() || p.getMovementQueue().isMovementBlocked();
      assert.ok(held(), name);
      await stale(f, "belt", name);
      for (let i = 0; i < 20 && held(); i++) {
        assert.equal(sender(f).getVarbit(12393), 1, name);
        h.tick(f);
      }
      h.tick(f);
      assert.equal(sender(f).getVarbit(12393), 0, name);
      assert.equal(p.getInventory().getAmount(453), 1, name);
    });
  }
});

async function negotiatedOffer(t) {
  const { f, index } = await reachForemanQuestion(t, "Okay.", true);
  await choose(f, index);
  for (let i = 0; i < 6 && !h.shown(f)?.text.includes("1250GP"); i++) await h.continueLine(f);
  assert.match(h.shown(f)?.text, /1250GP/);
  return f;
}

for (const route of ["Pay", "1250GP"]) {
  for (const busyVarbit of [false, true]) {
    for (const afterHold of [false, true]) {
      test(`${route} expires ${afterHold ? "after" : "during"} a movement hold (busy=${busyVarbit})`, async t => {
        const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
        const f = route === "Pay" ? smith(t) : await negotiatedOffer(t);
        if (route === "Pay") await open(f, "pay");
        const group = sender(f).getChatboxGroupId();
        runner.run({ player: f.player }, [{ wait: 5 }], { busyVarbit });
        if (afterHold) h.ticks(f, 8);
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), !afterHold);
        const busy = sender(f).getVarbit(12393);
        if (busyVarbit && !afterHold) assert.equal(busy, 1);
        if (route === "Pay") await choose(f, 1);
        else await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
        assert.equal(sender(f).getVarbit(12393), busy);
        assert.equal(coins(f), 676598);
        assert.equal(f.state.permitUntil, 0);
        assert.ok(!h.shown(f));
      });
    }
  }
}

for (const change of ["ring removed", "base 60", "coins removed", "still wearing"]) {
  test("Foreman checks the negotiated fee at the permit line: " + change, async t => {
    const f = await negotiatedOffer(t);
    assert.equal(coins(f), 676598);
    assert.equal(f.state.permitUntil, 0);
    if (change === "ring removed") f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, null);
    if (change === "base 60") f.player.getSkillManager().setMaxLevels(h.core.Skill.SMITHING, 60, false);
    if (change === "coins removed") f.player.getInventory().deleteNumber(995, coins(f));
    const before = coins(f);
    await h.continueLine(f);
    const paid = change === "still wearing";
    assert.equal(coins(f), before - (paid ? 1250 : 0));
    assert.equal(f.state.permitUntil > Date.now(), paid);
    assert.equal(h.shown(f)?.text.includes("ten minutes"), paid);
  });
}

test("an empty purse cannot buy a permit or fund an empty coffer", async t => {
  const f = smith(t);
  f.player.getInventory().deleteNumber(995, coins(f));
  await h.talk(f, h.spawn(f, 2923, [1944, 4957, 0]), 3);
  assert.match(h.shown(f)?.text, /fee to use the furnace is 2,500 coins/);
  for (let i = 0; i < 4 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(f.state.permitUntil, 0);
  await coffer(f);
  assert.equal(h.shown(f)?.text, "There are no coins in the coffer or your inventory.");
  assert.equal(coins(f), 0);
  assert.equal(f.state.coffer, 0);
});

test("Pay does not charge a smith who reached base 60 after the offer", async t => {
  const f = actor(t, "pay");
  await open(f, "pay");
  f.player.getSkillManager().setMaxLevels(h.core.Skill.SMITHING, 60, false);
  await choose(f, 1);
  assert.equal(coins(f), 676598);
  assert.equal(f.state.permitUntil, 0);
  assert.doesNotMatch(h.shown(f)?.text ?? "", /ten minutes/);
});

test("manual worlds refuse deposits but let a smith withdraw", async t => {
  const f = smith(t);
  const worlds = h.core.WorldDefinition, tagged = worlds.hasGlobalWorldTag.bind(worlds);
  let manual = true;
  t.mock.method(worlds, "hasGlobalWorldTag", tag => tag === "blast-furnace" ? !manual : tagged(tag));
  await coffer(f);
  assert.doesNotMatch(h.shown(f)?.text ?? "", /Deposit coins/);
  await h.continueLine(f);
  f.state.coffer = 600;
  await coffer(f);
  assert.equal(h.shown(f)?.text, "Withdraw coins.|Cancel");
  await choose(f, 1);
  await amount(f, 100);
  assert.equal(coins(f), 676698);
  assert.equal(f.state.coffer, 500);
  manual = false;
  await open(f, "deposit");
  manual = true;
  const before = assets(f);
  await amount(f, 100);
  assert.deepEqual(assets(f), before);
});

test("two replies queued on the pot menu cannot confirm destruction on its replacement", async t => {
  const f = actor(t, "pot");
  await open(f, "pot");
  const replies = [2, 1].map(childIndex => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex }));
  await f.connection.dispatch(replies);
  f.connection.processTurnPackets();
  assert.equal(f.state.ores[453], 10);
  assert.equal(h.shown(f)?.title, "Destroy all ore in the furnace?");
  await choose(f, 1);
  assert.deepEqual(f.state.ores, {});
});

for (const path of ["belt", "coffer", "deposit", "pay"]) {
  test(path + " cannot act between requestLogout and removal", async t => {
    const f = actor(t, path);
    await open(f, path);
    f.player.requestLogout();
    assert.ok(f.player.isLeavingWorld());
    await stale(f, path, "leaving");
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
  });
}

for (const packet of [widget(193, 0), { type: "dialogue_continue", widgetId: 193 << 16, childIndex: -1 }]) {
  test("coffer receipt ignores a queued " + packet.type + " after replacement", async t => {
    const f = actor(t, "deposit");
    await open(f, "deposit");
    await amount(f, 100);
    assert.equal(sender(f).getChatboxGroupId(), 193);
    await f.connection.dispatch([packet]);
    const owner = {};
    sender(f).withChatboxOwner(owner, () => sender(f).sendChatboxInterface(193, true));
    const mount = sender(f).getSubInterfaceAt(target);
    f.connection.processTurnPackets();
    assert.equal(sender(f).getSubInterfaceAt(target), mount);
    assert.equal(sender(f).getChatboxOwner(), owner);
  });
}

test("a queued deposit cannot answer a replacement amount prompt", async t => {
  const f = actor(t, "deposit");
  await open(f, "deposit");
  await f.connection.dispatch([{ type: "dialogue_amount", amount: 100 }]);
  let answer;
  f.player.setEnteredAmountAction({ execute: value => { answer = value; } });
  sender(f).sendEnterAmountPrompt("Other amount");
  f.connection.processTurnPackets();
  assert.equal(answer, undefined);
  await amount(f, 55);
  assert.equal(answer, 55);
  assert.equal(coins(f), 676598);
});

for (const type of ["dialogue_continue", "widget_action"]) {
  for (const delay of [0, 1]) {
    for (const source of ["statement", "Check page two", "Foreman", "Foreman player line", "coffer",
      "redrawn Foreman", "redrawn Foreman player line", "redrawn iron receipt", "redrawn coffer receipt"]) {
      test(source + " cannot answer a foreign native dialogue via " + type + " after " + delay + " ticks", async t => {
        const iron = source === "redrawn iron receipt";
        const f = smith(t, iron ? 20000 : 0, iron || source === "statement" ? [1939, 4963, 0] : undefined);
        let group = 229, child = 4;
        if (iron) {
          f.state.bars[2351] = 1;
          await h.dispatch(f, { type: "object_option", id: 9092, x: 1940, y: 4963, clickType: 1 });
          assert.equal(h.shown(f)?.text, "You take one iron bar from the dispenser.");
        } else if (source === "redrawn coffer receipt") {
          await coffer(f);
          await choose(f, 1);
          await amount(f, 100);
          group = 193;
          child = 0;
        } else if (source === "coffer") {
          await coffer(f);
          group = 219;
          child = 1;
        } else if (source === "statement") {
          await h.clickObject(f, 9092, [1940, 4963]);
        } else if (source === "Check page two") {
          await h.clickObject(f, 9098, [1942, 4963]);
          await choose(f, 1);
          await h.continueLine(f);
        } else {
          await h.talk(f, h.spawn(f, 2923, [1944, 4957, 0]));
          group = 231;
          child = 5;
          if (source.endsWith("Foreman player line")) {
            for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
            await h.choose(f, "What?");
            group = 217;
          }
        }
        assert.equal(sender(f).getChatboxGroupId(), group);
        const manager = f.player.getDialogueManager(), s = sender(f);
        const redraw = source.startsWith("redrawn");
        if (redraw) {
          const original = s.getSubInterfaceAt(target);
          s.forgetClosedSubInterfaces();
          manager.refreshCurrent();
          const current = s.getSubInterfaceAt(target);
          assert.notEqual(current, original);
          assert.equal(current.groupId, group);
          const emit = t.mock.method(h.PM, "emitCustomEvent");
          await send(f, widget(239, 15));
          await send(f, widget(161, 62));
          const inputs = emit.mock.calls.filter(call => call.arguments[0] === "player:input");
          emit.mock.restore();
          assert.deepEqual(inputs.map(call => call.arguments[1].handled), [false, false]);
          assert.equal(s.getSubInterfaceAt(target), current);
        }
        const packet = () => type === "widget_action" ? widget(group, child, { slot: group === 219 ? 1 : -1 })
          : { type, widgetId: (group << 16) | child, childIndex: group === 219 ? 1 : -1 };
        await f.connection.dispatch([packet()]);
        let choices = 0;
        const line = group === 219 ? new h.core.OptionDialogue(0, { executeOption() { choices++; } }, "Yes", "No")
          : group === 193 ? new h.core.ItemStatementDialogue(0, 995, "Other receipt")
          : group === 229 ? new h.core.StatementDialogue(0, "Other statement")
          : group === 217 ? new h.core.PlayerDialogue(0, "Other player line")
          : new h.core.NpcDialogue(0, 2923, "Other NPC line");
        const owner = {};
        manager.startDialogues(new h.core.DialogueChainBuilder().add(line), owner);
        const mount = sender(f).getSubInterfaceAt(target);
        assert.equal(mount.groupId, group);
        if (delay) h.core.TaskManager.process();
        f.connection.processTurnPackets();
        assert.equal(choices, 0);
        assert.equal(sender(f).getSubInterfaceAt(target), mount);
        assert.equal(manager.getCurrent(), line);
        assert.equal(sender(f).getChatboxOwner(), owner);
        if (group === 219) {
          await f.connection.dispatch([packet()]);
          f.connection.processTurnPackets();
          assert.equal(choices, 1);
        } else {
          if (redraw) await send(f, packet());
          else await h.continueLine(f);
          assert.notEqual(manager.getCurrent(), line);
          assert.notEqual(sender(f).getSubInterfaceAt(target), mount);
        }
      });
    }
  }
}
