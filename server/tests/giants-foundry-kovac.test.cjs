const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./sleeping-giants-harness.cjs");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Kovac = require("../plugins/minigames/giantsfoundry/Kovac.GiantsFoundry");

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

before(setup);
after(h.teardown);

function smith(t, quality = 62, north = 0) {
  const f = enter(t, { stage: h.quest().completionValue, at: [3368, 11486 + north, 0] });
  f.npc = h.spawn(f, Shared.NPC.KOVAC_MULTI, [3369, 11486, 0]);
  const p = f.player;
  p.getBank(0);
  p.getInventory().adds(995, 1);
  if (quality !== null) {
    Kovac.giveCommission(p, [Kovac.WORD.NARROW, Kovac.WORD.LIGHT]);
    p.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(Shared.ITEM.PREFORM, 1));
    Shared.set(p, Shared.VARBIT.PREFORM_QUALITY, quality);
    Shared.set(p, Shared.VARBIT.COMPLETION, 1000);
  }
  return f;
}

function assets(p) {
  return [p.getBanks().reduce((sum, tab) => sum + (tab?.getAmount(995) ?? 0), p.getInventory().getAmount(995)),
    p.getSkillManager().getExperience(h.core.Skill.SMITHING), Shared.reputation(p), Shared.field(p, "swordsMade"), Kovac.words(p)];
}

function savedSword(t, pair, quality) {
  const f = smith(t, quality), p = f.player;
  p.getBank(0);
  Shared.set(p, Shared.VARBIT.PREFORM_DIFFICULTY, 1);
  Kovac.giveCommission(p, pair);
  // The normal varbit setter truncates fractions. Exercise malformed saved data directly.
  Shared.stateOf(p).vars[Shared.VARBIT.PREFORM_QUALITY] = quality;
  PlayerSave.fromPlayer(p).applyToPlayer(p);
  assert.deepEqual(Kovac.words(p), pair);
  assert.equal(Shared.get(p, Shared.VARBIT.PREFORM_QUALITY), quality);
  return f;
}

for (const [pair, quality] of [
  [[1, 0], 62], [[1, 0], 0], [[1, 1], 62], [[1, 1], 0],
  [[1, 2], 250], [[1, 2], -1], [[1, 2], 1.5],
]) {
  test("reject saved commission " + pair + " at quality " + quality, async t => {
    const f = savedSword(t, pair, quality), p = f.player;
    const before = assets(p), weapon = p.getEquipment().get(h.core.Equipment.WEAPON_SLOT);
    const started = Shared.field(p, Kovac.COMMISSION_STARTED);
    await h.talk(f, f.npc, 3);
    const line = h.shown(f)?.text ?? "";
    await h.continueLine(f);
    assert.deepEqual(assets(p), before);
    assert.equal(p.getEquipment().get(h.core.Equipment.WEAPON_SLOT), weapon);
    assert.equal(Shared.field(p, Kovac.COMMISSION_STARTED), started);
    assert.equal(Shared.get(p, Shared.VARBIT.PREFORM_QUALITY), quality);
    assert.doesNotMatch(line, /Hand over|Give it here/);
  });
}

for (const [quality, xp] of [[0, 30], [62, 4380], [199, 25230]]) {
  test("pay saved commission 1,2 at quality " + quality, async t => {
    const f = savedSword(t, [1, 2], quality), p = f.player;
    const [coins, smithing, reputation] = assets(p);
    await h.talk(f, f.npc, 3);
    assert.match(h.shown(f).text, quality ? /Hand over/ : /Give it here/);
    await h.continueLine(f);
    assert.deepEqual(assets(p), [coins + 2 * xp, smithing + xp, reputation + quality, 1, [0, 0]]);
    assert.equal(Shared.wornPreform(p), false);
  });
}

for (const quality of [62, 0]) for (const change of ["removed", "swapped", "stored", "changed"]) {
  test("quality " + quality + " cannot be paid after the sword is " + change, async t => {
    const f = smith(t, quality), p = f.player;
    await h.talk(f, f.npc, 3);
    assert.match(h.shown(f).text, /Hand over|Give it here/);
    const slot = h.core.Equipment.WEAPON_SLOT;
    if (change === "stored") require("../plugins/minigames/giantsfoundry/Preform.GiantsFoundry").store(p);
    else if (change === "changed") Shared.set(p, Shared.VARBIT.PREFORM_QUALITY, quality + 1);
    else p.getEquipment().setItem(slot, change === "swapped" ? new h.core.Item(Shared.ITEM.PREFORM, 1) : new h.core.Item(-1, 0));
    const before = assets(p), weapon = p.getEquipment().get(slot);
    await h.continueLine(f);
    assert.deepEqual(assets(p), before);
    assert.equal(p.getEquipment().get(slot), weapon);
  });
}

const { send, widget, each, AWAY, CLICKS, readyToTeleport } = require("./helpers/tears-of-guthix-interrupts.cjs");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const sender = f => f.player.getPacketSender();
const target = (162 << 16) | 568;
const paths = ["hand", "report", "offer", "empty", "new", "talk", "menu"];
const menu = path => ["offer", "new", "menu"].includes(path);
const empty = path => ["empty", "new", "talk", "menu"].includes(path);
const group = path => menu(path) ? 219 : path === "report" ? 229 : 231;

async function open(f, path) {
  await h.talk(f, f.npc, ["talk", "menu"].includes(path) ? 1 : 3);
  if (["report", "offer", "new", "menu"].includes(path)) await h.continueLine(f);
  if (path === "offer") await h.continueLine(f);
  assert.equal(sender(f).getChatboxGroupId(), group(path), path + JSON.stringify([h.shown(f), f.player.getLocation(), f.messages.slice(-2)]));
  if (menu(path)) assert.match(h.shown(f).text, /Yes\.|Can I get a new commission/);
}

function reply(f, path, choice = 1) {
  const child = menu(path) ? 1 : path === "report" ? 4 : 5;
  return send(f, { type: "dialogue_continue", widgetId: (group(path) << 16) | child, childIndex: menu(path) ? choice : -1 });
}

async function stale(f, path, label) {
  const before = assets(f.player);
  const count = f.messages.length;
  await reply(f, path);
  assert.deepEqual(assets(f.player), before, label);
  assert.ok(!f.messages.slice(count).some(m => m.text.includes("Total swords")), label);
  assert.ok(!h.MultiChatboxPrompt.getPending(f.player), label);
}

const exits = {
  ...AWAY, ...CLICKS,
  queued: f => f.player.getMovementQueue().addFirstStep(new h.core.Location(3368, 11487, 0)),
  same: f => f.player.moveTo(f.player.getLocation().clone()),
  force: f => f.player.setForceMovement(new h.core.ForceMovement(
    f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1)),
  obstacle: f => runner.run({ player: f.player }, [{ wait: 3 }]),
  logout: f => f.player.onLogout(),
  leave: f => h.PM.emitCustomEvent("giants-foundry:leave", { player: f.player }),
  bank: f => f.player.getBank(0).open(),
  setup: f => {
    const uid = h.core.CacheDefinitions.getComponentId("orbs:xp_drops");
    return send(f, widget(uid >>> 16, uid & 65535, { buttonNum: 2, opId: 2, slot: -1, itemId: -1 }));
  },
  modal: f => sender(f).sendSubInterface((161 << 16) | 16, 392, 0),
  creation: f => sender(f).sendSubInterface(target, 270, 0),
  remount: f => sender(f).sendSubInterface(target, 219, 0),
  owner: f => sender(f).withChatboxOwner({}, () => sender(f).sendChatboxInterface(219, true)),
  quick: f => send(f, widget(541, 4)),
  emote: f => send(f, { type: "emote", index: 0, loop: false }),
  shutdown: () => h.PM.emitServerShutdown({}),
};

for (const path of paths) {
  test(path + " rejects abandoned replies and preserves replacements", async () => {
    for (const [name, exit] of Object.entries(exits)) await each(async t => {
      const f = smith(t, empty(path) ? null : 62);
      if (name.includes("teleport")) readyToTeleport(f);
      await open(f, path);
      await exit(f);
      const replacement = sender(f).getSubInterfaceAt(target);
      await stale(f, path, name);
      if (["remount", "creation", "owner"].includes(name)) {
        assert.ok(replacement);
        assert.equal(sender(f).getSubInterfaceAt(target), replacement, name);
      }
      if (name === "bank") assert.equal(f.player.getInterfaceId(), 12);
      if (name === "setup") assert.equal(f.player.getInterfaceId(), 137);
      if (name === "modal") assert.equal(sender(f).getSubInterfaceAt((161 << 16) | 16)?.groupId, 392);
      if (name === "shutdown") await open(f, ["report", "offer"].includes(path) ? "new" : path);
    });
  });

  test(path + " leaves held and instant prompt replies usable", async () => {
    for (const held of [true, false]) for (const amount of [true, false]) await each(async t => {
      const f = smith(t, empty(path) ? null : 62);
      await open(f, path);
      let received;
      const action = { execute: value => { received = value; } };
      if (amount) {
        f.player.setEnteredAmountAction(action);
        sender(f).sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender(f).sendEnterInputPrompt("Who?");
      }
      if (held) h.tick(f);
      await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
      assert.equal(received, amount ? 7 : "test");
      await stale(f, path, "covered");
      await open(f, ["report", "offer"].includes(path) ? "new" : path);
    });
  });

  test(path + " survives occupied Inventory", async t => {
    const f = smith(t, empty(path) ? null : 62);
    await open(f, path);
    assert.equal(f.player.getInventory().getAmount(995), 1);
    await send(f, widget(161, 62));
    h.tick(f);
    assert.equal(sender(f).getChatboxGroupId(), group(path));
    await reply(f, path);
    if (menu(path)) assert.ok(Kovac.hasCommission(f.player));
    else if (path === "hand") assert.equal(Shared.reputation(f.player), 62);
    else assert.equal(sender(f).getChatboxGroupId(), 219);
  });

  test(path + " detects unwatched window even after close", async t => {
    const f = smith(t, empty(path) ? null : 62);
    f.player.setPlayerBot(true);
    assert.ok(f.player.isUnwatchedBot());
    await open(f, path);
    sender(f).sendInterface(392);
    f.player.setInterfaceId(-1);
    await stale(f, path, "unrendered");
  });
}

async function stopCalledOff(t) {
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const exit = t.mock.method(process, "exit", () => {});
  const refused = t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  const error = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args);
  });
  try {
    await Server.gracefulShutdown("test");
  } finally {
    log.mock.restore();
    refused.mock.restore();
    exit.mock.restore();
  }
  assert.deepEqual([refused.mock.callCount(), exit.mock.callCount(), Server.isShuttingDown()], [1, 0, false]);
}

for (const path of paths) test(path + " can retry after a called-off shutdown", async t => {
  const f = smith(t, empty(path) ? null : 62);
  await open(f, path);
  await stopCalledOff(t);
  await stale(f, path, "cancelled shutdown");
  const retry = ["report", "offer"].includes(path) ? "new" : path;
  await open(f, retry);
  await reply(f, retry);
  if (menu(retry)) assert.ok(Kovac.hasCommission(f.player));
  else if (retry === "hand") assert.equal(Shared.reputation(f.player), 62);
  else assert.equal(sender(f).getChatboxGroupId(), 219);
});

for (const path of ["offer", "new", "menu"]) test(path + " gives a replacement question its first reply", async t => {
  const f = smith(t, empty(path) ? null : 62);
  await open(f, path);
  let answered = false;
  h.PM.createApi("OtherQuestion").sendMultiChatboxPrompt(f.player, "Other?", "Yes", () => { answered = true; }, "No", () => {});
  await reply(f, path);
  assert.ok(answered);
  assert.ok(!Kovac.hasCommission(f.player));
});

test("Talk-to over a statement still accepts a commission", async t => {
  const f = smith(t, null);
  Shared.statement(f.player, "Other");
  await h.dispatch(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 8 && h.shown(f)?.who !== "Kovac"; i++) h.tick(f);
  assert.equal(h.shown(f)?.who, "Kovac");
  await h.continueLine(f);
  await reply(f, "menu");
  assert.ok(Kovac.hasCommission(f.player));
});

test("Hand-in walks into range and pays only on Continue", async () => {
  for (const distance of [2, 3, 5]) await each(async t => {
    const f = smith(t, 62, distance + 1);
    await open(f, "hand");
    assert.equal(Shared.reputation(f.player), 0);
    await reply(f, "hand");
    assert.equal(Shared.reputation(f.player), 62);
  });
});

test("direct Commission grants immediately and keeps the original words on repeat", async t => {
  const f = smith(t, null);
  await h.talk(f, f.npc, 4);
  const first = Kovac.words(f.player);
  assert.ok(first.every(Boolean));
  await h.continueLine(f);
  await h.talk(f, f.npc, 4);
  assert.deepEqual(Kovac.words(f.player), first);
  assert.match(h.shown(f).text, /already/);
});

const busy = f => sender(f).getVarbit(12393);

test("finished sword holds busy from the following tick through the new commission line", async t => {
  const f = smith(t);
  await open(f, "hand");
  assert.equal(busy(f), 0);
  h.tick(f);
  assert.equal(busy(f), 1);
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(busy(f), 1);
  await h.choose(f, "Yes.");
  assert.equal(busy(f), 1);
  assert.match(h.shown(f).text, /Make .* sword/);
  await h.continueLine(f);
  assert.equal(busy(f), 0);
});

test("fast Continue holds busy and No closes one tick later", async t => {
  const f = smith(t);
  await open(f, "report");
  assert.equal(busy(f), 1);
  await h.continueLine(f);
  await h.choose(f, "No.");
  assert.equal(busy(f), 1);
  h.tick(f);
  assert.equal(busy(f), 0);
  assert.equal(sender(f).getChatboxGroupId(), -1);
  assert.ok(!Kovac.hasCommission(f.player));
});

test("all teleport types release only the hand-in's busy write", async () => {
  for (const [name, type] of Object.entries(h.core.TeleportType)) await each(async t => {
    const f = smith(t);
    await open(f, "hand");
    h.tick(f);
    assert.equal(busy(f), 1);
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), type, false);
    await stale(f, "hand", name);
    h.tick(f);
    if (type.getStartTick() > 1) assert.equal(busy(f), Number(!!type.getOptions().busy), name);
    h.ticks(f, 9);
    assert.equal(busy(f), 0, name);
    assert.equal(f.player.getLocation().getX(), 3222, name);
  });
});

test("a later packed, modal, bank or obstacle busy write survives stale Continue", async () => {
  for (const name of ["packed", "modal", "bank", "obstacle", "movement"]) await each(async t => {
    const f = smith(t);
    await open(f, "hand");
    h.tick(f);
    assert.equal(busy(f), 1);
    if (name === "packed") sender(f).sendConfig(3077, sender(f).getVarp(3077));
    else if (name === "bank") f.player.getBank(0).open();
    else if (name === "modal") sender(f).sendInterface(392).setBusyModal(true);
    else runner.run({ player: f.player }, [{ wait: 3 }], { busyVarbit: name === "obstacle" });
    await stale(f, "hand", name);
    assert.equal(busy(f), Number(name !== "movement"), name);
  });
});

test("finished hand-in and the accepted commission use map NPC 11560 on 231:2", async t => {
  const f = smith(t), session = f.player.getSession(), heads = [];
  const sendPacket = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", frame => {
    if (frame[0] === 108 && frame.readInt32BE(1) === ((231 << 16) | 2)) heads.push(frame.readUInt16BE(5));
    return sendPacket(frame);
  });
  await open(f, "offer");
  await h.choose(f, "Yes.");
  assert.deepEqual(heads, [11560, 11560]);
  assert.equal(f.heads[(231 << 16) | 2], 588);
  assert.equal(h.shown(f).who, "Kovac");
});

test("direct Commission uses the map head and raises busy the next tick with or without an order", async t => {
  const f = smith(t, null);
  for (const repeat of [false, true]) {
    await h.talk(f, f.npc, 4);
    assert.equal(h.shown(f).npcId, 11560);
    assert.equal(f.heads[(231 << 16) | 2], repeat ? 589 : 588);
    assert.equal(busy(f), 0);
    h.tick(f);
    assert.equal(busy(f), 1);
    await h.continueLine(f);
    assert.equal(busy(f), 0);
  }
});

test("Kovac's pay lies at an Ultimate Ironman's feet when their pack has no room", async t => {
  const f = savedSword(t, [1, 2], 62), p = f.player;
  require("../dist/plugins/PluginManager").PluginManager.createApi("KovacPayTest").onCustomEvent("ironman:mode", (query) => { if (query.player === p) query.mode = "ultimate"; });
  const inventory = p.getInventory().resetItems();
  while (inventory.getFreeSlots() > 0) inventory.adds(h.core.ItemIdentifiers.BRONZE_SHORTSWORD, 1);
  await h.talk(f, f.npc, 3);
  await h.continueLine(f);
  assert.equal(Shared.wornPreform(p), false, "the sword is handed over");
  const coins = h.core.ItemOnGroundManager.ownedBy(p.getUsername()).map((entry) => [entry.getItem().getId(), entry.getItem().getAmount()]);
  assert.deepEqual(coins, [[h.core.ItemIdentifiers.COINS, 2 * 4380]]);
  assert.ok(f.messages.some((m) => m.text === "You don't have enough inventory space, so your payment has been placed on the ground."));
});

test("a full bank without coins gives Kovac's pay by hand, and he deposits nothing", async t => {
  const f = savedSword(t, [1, 2], 62), p = f.player, { Item, ItemIdentifiers: { COINS, BRONZE_SHORTSWORD } } = h.core;
  require("../dist/plugins/PluginManager").PluginManager.createApi("KovacFullBankTest").onCustomEvent("bank:capacity", (query) => { if (query.player === p) query.capacity = 1; });
  p.getInventory().resetItems();
  for (const tab of p.getBanks()) tab?.resetItems();
  p.getBank(0).add(new Item(BRONZE_SHORTSWORD, 1), false);
  assert.equal(p.getBank(0).getFreeSlots(), 0);
  await h.talk(f, f.npc, 3);
  await h.continueLine(f);
  assert.equal(p.getInventory().getAmount(COINS), 2 * 4380);
  assert.deepEqual(p.getBanks().map((tab) => tab?.getAmount(COINS) ?? 0).filter(Boolean), [], "none in a tab, nor among the search results");
  assert.equal(f.messages.some((m) => /deposits/.test(m.text)), false);
});

test("Kovac's pay fills a bank's coin stack to its limit and gives the rest by hand, then on the ground", async t => {
  const f = savedSword(t, [1, 2], 62), p = f.player, { Item, ItemIdentifiers: { COINS } } = h.core;
  p.getInventory().resetItems();
  p.getBank(0).resetItems();
  p.getBank(0).add(new Item(COINS, 2147483647 - 1000), false);
  p.getInventory().adds(COINS, 2147483647 - 500);
  await h.talk(f, f.npc, 3);
  await h.continueLine(f);
  assert.equal(p.getBank(0).getAmount(COINS), 2147483647);
  assert.equal(p.getInventory().getAmount(COINS), 2147483647);
  assert.deepEqual(h.core.ItemOnGroundManager.ownedBy(p.getUsername()).map((entry) => entry.getItem().getAmount()), [2 * 4380 - 1500]);
  assert.ok(f.messages.some((m) => m.text === "You don't have enough inventory space, so the rest of your payment has been placed on the ground."));
});
