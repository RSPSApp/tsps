const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, send } = require("./helpers/enlightened-journey-interrupts.cjs");

const ENTRANA = [2809, 3354, 0], TAVERLEY = [2941, 3420], LOG = 1511, MAP = 469;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([ENTRANA, TAVERLEY, [3296, 3481], [2459, 3110], [3222, 3218], [3212, 3424]], { definitions: true });
});
after(h.teardown);

function passenger(t, distance = 1) {
  const f = h.actor(t, { stage: 200, at: [2809, 3355 - distance, 0], done: [], items: [LOG, LOG],
    attributes: { "account:onboarded": true } });
  const fm = h.core.Skill.FIREMAKING;
  f.player.getSkillManager().setMaxLevels(fm, 80, false).setCurrentLevel(fm, 80, false);
  f.npc = h.spawn(f, 4715, [2809, 3355, 0]);
  f.npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  return f;
}

async function flyOption(f) {
  const clickType = f.npc.getDefinition().getActions().indexOf("Fly") + 1;
  assert.ok(clickType);
  await send(f, { type: "npc_option", index: f.npc.getIndex(), clickType });
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== MAP; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), MAP);
}

// cec4b21f, tick 1480: the map is interactive again and the balloon is over Entrana.
test("Fly shows the close button and the departure balloon on the route map", async (t) => {
  const f = passenger(t);
  const { encodeWidgetSetHidden, encodeWidgetSetModel } = require("../dist/net/protocol/ClientProtocol");
  const session = f.player.getSession(), packets = t.mock.method(session, "sendClientPacket");
  await flyOption(f);
  const sent = (expected) => packets.mock.calls.some(({ arguments: [packet] }) => packet.equals(expected));
  assert.ok(sent(encodeWidgetSetHidden(MAP << 16 | 25, false)));
  assert.ok(sent(encodeWidgetSetModel(MAP << 16 | 24, 19485)));
});

const { each, widget, at, equip, clicks, INTERRUPTIONS, logout } = require("./helpers/enlightened-journey-interrupts.cjs");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const Travel = require("../plugins/world/balloontransport/Travel.BalloonTransport");
const sender = (f) => f.player.getPacketSender();
const pick = (f) => send(f, widget(MAP, 17, { slot: -1, opId: 1 }));
const logs = (f) => f.player.getInventory().getAmount(LOG);
const MAIN = (161 << 16) | 16, FADE = (161 << 16) | 1, CHAT = (162 << 16) | 568;
const replacements = {
  bank(f, s) {
    f.player.getBank(0).open();
    const bank = s.getSubInterfaceAt(MAIN);
    assert.equal(bank.groupId, 12);
    return () => assert.equal(s.getSubInterfaceAt(MAIN), bank);
  },
  creation(f, s) {
    s.sendCreationMenu(new CreationMenu("Make?", [882], { execute() {} }));
    const mount = s.getSubInterfaceAt(CHAT), menu = f.player.getCreationMenu();
    assert.equal(mount.groupId, 270);
    assert.ok(menu);
    return () => {
      assert.equal(s.getSubInterfaceAt(CHAT), mount);
      assert.equal(f.player.getCreationMenu(), menu);
    };
  },
  dialogue(f, s) {
    h.core.StatementDialogue.send(f.player, "Another box.");
    const box = s.getSubInterfaceAt(CHAT);
    assert.equal(box.groupId, 229);
    return () => assert.equal(s.getSubInterfaceAt(CHAT), box);
  },
  interface(f, s) {
    s.sendInterface(94);
    return () => assert.equal(f.player.getInterfaceId(), 94);
  },
  remount(f, s) {
    s.sendInterface(MAP);
    const replacement = s.getSubInterfaceAt(MAIN);
    return () => assert.equal(s.getSubInterfaceAt(MAIN), replacement);
  },
};
for (const type of [0, 3]) replacements["modal " + type] = (f, s) => {
  const mount = s.mountSubInterface(MAIN, 94, type);
  return () => assert.equal(s.getSubInterfaceAt(MAIN), mount);
};
for (const amount of [true, false]) for (const instant of [true, false]) {
  replacements[(amount ? "amount" : "text") + (instant ? " immediate" : " held")] = async (f, s) => {
    let replies = 0;
    const action = { execute() { replies++; } };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      s.sendEnterAmountPrompt("Amount?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      s.sendEnterInputPrompt("Name?");
    }
    const answer = () => send(f, amount ? { type: "dialogue_amount", amount: 2 } : { type: "dialogue_input", value: "oak" });
    if (instant) await answer();
    return async () => {
      if (!instant) {
        assert.ok(s.hasInputPrompt());
        await answer();
      }
      assert.equal(replies, 1);
      assert.equal(s.hasInputPrompt(), false);
    };
  };
}
const exits = {
  ...INTERRUPTIONS,
  sameTile: (f) => f.player.moveTo(f.player.getLocation().clone()),
  force: (f) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 5,
    new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819))),
  logout,
  shutdown: () => h.PM.emitServerShutdown({}),
};

for (const distance of [2, 3, 5]) test("Fly walks up from " + distance + " tiles and Inventory keeps the map usable", async (t) => {
  const f = passenger(t, distance);
  await flyOption(f);
  assert.equal(f.player.getInventory().getItems()[0].getId(), LOG);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), MAP);
  await pick(f);
  h.ticks(f, 7);
  assert.deepEqual(at(f), TAVERLEY);
  assert.equal(logs(f), 1);
});

async function yes(f) {
  f.player.setAttribute("quest.enlightened_journey.return_check", true);
  await h.converse(f, () => h.talk(f, f.npc));
  const index = h.MultiChatboxPrompt.getPending(f.player)?.options.indexOf("Yes.");
  assert.ok(index >= 0, JSON.stringify(h.shown(f)));
  await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
}

test("Talk-to over another box opens a working map one tick after Yes", async (t) => {
  const f = passenger(t);
  h.core.StatementDialogue.send(f.player, "Another box.");
  await yes(f);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), MAP);
  await pick(f);
  h.ticks(f, 7);
  assert.deepEqual(at(f), TAVERLEY);
});

for (const [phase, start] of Object.entries({ Yes: yes, map: flyOption })) {
  for (const [name, replace] of Object.entries(replacements)) test(phase + " yields to " + name, async (t) => {
    const f = passenger(t);
    await start(f);
    const check = await replace(f, sender(f));
    h.tick(f);
    await check();
    await pick(f);
    h.ticks(f, 7);
    assert.equal(logs(f), 2);
    assert.deepEqual(at(f), ENTRANA.slice(0, 2));
    if (/amount|text/.test(name)) {
      await flyOption(f);
      await pick(f);
      h.ticks(f, 7);
      assert.deepEqual(at(f), TAVERLEY);
    }
  });

  for (const [name, exit] of Object.entries(exits)) test(phase + " ends on " + name, async (t) => {
    const f = passenger(t);
    await start(f);
    exit(f);
    h.tick(f);
    assert.notEqual(f.player.getInterfaceId(), MAP);
    await pick(f);
    h.ticks(f, 8);
    assert.ok(!Travel.flying(f.player));
    assert.notDeepEqual(at(f), TAVERLEY);
    if (name !== "death") assert.equal(logs(f), 2);
  });
}

test("Use on the Entrana basket works during a walk and at range", async () => {
  for (const distance of [2, 3, 5]) await each(async (t) => {
    const f = passenger(t);
    f.player.moveTo(new h.core.Location(2806 + distance, 3354, 0));
    h.ticks(f, 2);
    await send(f, { type: "move", worldX: 2812, worldY: 3354, modifierFlags: 0 });
    h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
    assert.equal(sender(f).getVarbit(2867), 2);
    const basket = h.core.ObjectDefinition.forPlayer(19133, f.player);
    const clickType = basket.getInteractions().indexOf("Use") + 1;
    assert.ok(clickType);
    await send(f, { type: "object_option", id: 19133, x: 2806, y: 3355, clickType });
    h.ticks(f, 12);
    assert.equal(f.player.getInterfaceId(), MAP, "distance " + distance);
    await pick(f);
    h.ticks(f, 8);
    assert.deepEqual(at(f), TAVERLEY);
  });
});

const STORED = "balloon-transport:stored-logs", SEARCHED = "balloon-transport:searched";
const resume = (group) => ({ type: "dialogue_continue", widgetId: group << 16 | (group === 219 ? 1 : group === 231 ? 5 : 4),
  childIndex: group === 219 ? 2 : -1 });

async function openQuestion(f, phase) {
  if (phase === "source") f.player.setAttribute(STORED, { logs: 2 });
  if (phase === "search" || phase === "searched") {
    f.player.moveTo(new h.core.Location(...TAVERLEY, 0));
    f.npc = h.spawn(f, 4723, [2940, 3420, 0]);
    h.ticks(f, 2);
  }
  if (phase === "board") f.player.getInventory().adds(1513, 3);
  await flyOption(f);
  const child = { source: 17, search: 16, searched: 16, board: 14, refusal: 16 }[phase];
  await send(f, widget(MAP, child, { slot: -1, opId: 1 }));
  if (phase === "searched") await send(f, resume(231));
  const group = sender(f).getChatboxGroupId();
  assert.equal(group, phase === "source" ? 219 : phase === "search" ? 231 : 229, phase);
  return resume(group);
}

for (const phase of ["source", "search", "searched", "board", "refusal"]) {
  test(phase + " leaves a new box or prompt alone and rejects a stale reply", async () => {
    for (const [name, replace] of Object.entries(replacements)) await each(async (t) => {
      const f = passenger(t), packet = await openQuestion(f, phase);
      const check = await replace(f, sender(f));
      h.tick(f);
      if (name !== "dialogue") await send(f, packet);
      await check();
      h.ticks(f, 2);
      assert.equal(Travel.flying(f.player), false, name);
      assert.ok(!f.player.getAttribute(SEARCHED), name);
      assert.equal(logs(f), 2);
      if (phase === "source") assert.equal(f.player.getAttribute(STORED).logs, 2);
      if (phase === "board") assert.equal(f.player.getInventory().getAmount(1513), 3);
      if (/amount|text/.test(name)) {
        assert.ok(sender(f).getChatboxGroupId() < 0);
        await flyOption(f);
        assert.equal(f.player.getInterfaceId(), MAP);
      }
    });
  });

  test(phase + " cannot continue after leaving the station or stopping the server", async () => {
    for (const [name, exit] of Object.entries(exits)) await each(async (t) => {
      const f = passenger(t), packet = await openQuestion(f, phase);
      exit(f);
      await send(f, packet);
      h.ticks(f, 9);
      assert.ok(!Travel.flying(f.player), name);
      assert.ok(!f.player.getAttribute(SEARCHED), name);
      if (name !== "death") assert.equal(logs(f), 2);
      if (phase === "source") assert.equal(f.player.getAttribute(STORED).logs, 2);
      assert.ok(!f.messages.some(({ text }) => /board the balloon and fly/.test(text)), name);
    });
  });

  test(phase + " survives the Inventory stone with an occupied slot and can continue", async (t) => {
    const f = passenger(t), packet = await openQuestion(f, phase);
    const mount = sender(f).getSubInterfaceAt(CHAT);
    assert.equal(f.player.getInventory().getItems()[0].getId(), LOG);
    await send(f, widget(161, 62));
    h.tick(f);
    assert.equal(sender(f).getSubInterfaceAt(CHAT), mount);
    await send(f, packet);
    if (phase === "search") await send(f, resume(229));
    if (phase === "refusal") return assert.ok(sender(f).getChatboxGroupId() < 0);
    assert.equal(Travel.flying(f.player), true);
    if (phase === "board") return assert.equal(f.player.getInventory().getAmount(1513), 0);
    h.ticks(f, 8);
    assert.deepEqual(at(f), phase === "source" ? TAVERLEY : [2808, 3354]);
    if (phase === "source") assert.equal(f.player.getAttribute(STORED).logs, 1);
    else assert.equal(logs(f), 1);
  });
}

for (const phase of ["Yes", "map", "source", "search", "searched", "board", "refusal"]) {
  test(phase + " handles player actions without a stale trip", async () => {
    for (const key of ["a walk", "raw", "Escape", "the run orb", "the quick prayers", "an emote", "a teleport spell", "a teleport tablet"]) {
      await each(async (t) => {
        const f = passenger(t);
        let stale;
        if (phase === "Yes") await yes(f);
        else if (phase === "map") await flyOption(f);
        else stale = await openQuestion(f, phase);
        equip(f);
        const action = clicks(f)[key] ?? { type: "move", worldX: at(f)[0] + 4, worldY: at(f)[1], modifierFlags: 0 };
        await send(f, action);
        h.ticks(f, 2);
        if (stale) {
          assert.notEqual(sender(f).getChatboxGroupId(), stale.widgetId >>> 16, key);
          await send(f, stale);
        } else {
          if (["Escape", "a walk", "raw"].includes(key)) assert.notEqual(f.player.getInterfaceId(), MAP, key);
          if (f.player.getInterfaceId() === MAP) await send(f, { type: "interface_close" });
          await pick(f);
        }
        h.ticks(f, 8);
        assert.equal(logs(f), 2, key);
        assert.ok(!f.player.getAttribute(SEARCHED), key);
        assert.equal(Travel.flying(f.player), false, key);
      });
    }
  });
}

test("The last click checks the level and the chosen log supply again", async () => {
  for (const change of ["level", "stock", "carried"]) await each(async (t) => {
    const f = passenger(t), reply = await openQuestion(f, "source");
    if (change === "level") f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 19, false);
    if (change === "stock") f.player.setAttribute(STORED, { logs: 0 });
    if (change === "carried") {
      f.player.getInventory().deleteNumber(LOG, 2);
      reply.childIndex = 1;
    }
    await send(f, reply);
    h.ticks(f, 8);
    assert.deepEqual(at(f), ENTRANA.slice(0, 2));
    assert.equal(logs(f), change === "carried" ? 0 : 2);
    assert.equal(f.player.getAttribute(STORED).logs, change === "stock" ? 0 : 2);
  });
});

async function airborne(t, tick, { stored = false, logical = false } = {}) {
  const f = passenger(t);
  if (stored) {
    f.player.setAttribute("balloon-transport:stored-logs", { logs: 2 });
    f.player.setAttribute("balloon-transport:log-preference", "storage");
  }
  if (logical) f.player.setPlayerBot(true);
  await flyOption(f);
  await pick(f);
  assert.equal(Travel.flying(f.player), true);
  assert.equal(logs(f), stored ? 2 : 1);
  h.ticks(f, tick);
  return f;
}

function logoutSave(t, f) {
  const saves = [];
  t.mock.method(h.core.GameConstants.PLAYER_PERSISTENCE, "save", (player, reason) => {
    if (player === f.player && reason === "logout") saves.push({ tile: at(f), logs: logs(f) });
  });
  f.player.setAttribute("bot-skip-persistence", false);
  f.player.onLogout();
  clear(f);
  return saves;
}

for (const tick of [0, 1, 2, 3, 4]) test("Passenger logout saves arrival and fare at tick " + tick, async (t) => {
  const f = await airborne(t, tick);
  assert.deepEqual(logoutSave(t, f), [{ tile: TAVERLEY, logs: 1 }]);
});

for (const [name, interrupt] of Object.entries({
  close(f) {
    sender(f).sendInterfaceRemoval();
    assert.notEqual(f.player.getInterfaceId(), MAP);
  },
  unmount: (f) => sender(f).closeSubInterfaceMount(sender(f).getSubInterfaceAt(MAIN)),
  bank: (f) => replacements.bank(f, sender(f)),
  teleport: exits.teleport,
})) test("Passenger logout saves the refund after " + name, async (t) => {
  const f = await airborne(t, 1);
  await interrupt(f);
  assert.deepEqual(logoutSave(t, f), [{ tile: ENTRANA.slice(0, 2), logs: 2 }]);
});

function clear(f) {
  assert.equal(Travel.flying(f.player), false);
  assert.equal(sender(f).getSubInterfaceAt(FADE), undefined);
  assert.notEqual(f.player.getInterfaceId(), MAP);
}

for (const [name, replace] of Object.entries(replacements)) test("Passenger yields to " + name + " before and after landing", async () => {
  for (let tick = 0; tick < 6; tick++) await each(async (t) => {
    const f = await airborne(t, tick);
    const check = await replace(f, sender(f));
    h.ticks(f, 8);
    await check();
    if (name !== "remount") clear(f);
    assert.deepEqual(at(f), tick < 4 ? ENTRANA.slice(0, 2) : TAVERLEY);
    assert.equal(logs(f), tick < 4 ? 2 : 1);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
});

function watchFade(t, f) {
  const mount = t.mock.method(sender(f), "mountSubInterface");
  return () => mount.mock.calls.filter(({ arguments: [target, group] }) => target === FADE && group === 174).length;
}

test("A normal passenger mounts the landing fade on tick five", async (t) => {
  const f = await airborne(t, 4);
  const fades = watchFade(t, f);
  h.tick(f);
  assert.equal(fades(), 1);
  h.tick(f);
  clear(f);
});

for (const [name, exit] of Object.entries(exits)) test("Passenger " + name + " on each flight and landing tick", async (context) => {
  for (let tick = 0; tick < 6; tick++) await each(async (t) => {
    const f = await airborne(t, tick);
    const fades = watchFade(context, f);
    exit(f);
    h.ticks(f, 10);
    clear(f);
    const arrived = tick >= 4 || name === "logout" || name === "shutdown";
    const boardings = f.messages.filter(({ text }) => /board the balloon and fly/.test(text));
    assert.equal(boardings.length, Number(arrived), "tick " + tick);
    if (name !== "death") assert.equal(logs(f), arrived ? 1 : 2);
    if (["teleport", "tablet", "move"].includes(name)) assert.deepEqual(at(f), [3222, 3218]);
    if (name === "shutdown" || name === "logout") assert.deepEqual(at(f), TAVERLEY);
    assert.equal(fades(), 0);
    if (name === "shutdown") {
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      const stan = h.spawn(f, 4723, [2940, 3420, 0]);
      f.npc = stan;
      await flyOption(f);
    }
  });
});

test("A later hold and fade belong to their new owner", async () => {
  for (let tick = 0; tick < 6; tick++) await each(async (t) => {
    const f = await airborne(t, tick);
    const replacement = sender(f).mountSubInterface(FADE, 174, 1);
    const movement = f.player.getMovementQueue();
    movement.setBlockMovement(true);
    h.ticks(f, 8);
    assert.equal(movement.isMovementBlocked(), true);
    assert.equal(sender(f).getSubInterfaceAt(FADE), replacement);
    assert.equal(logs(f), tick < 4 ? 2 : 1);
    movement.setBlockMovement(false);
  });
});

test("A foreign fade already in place prevents payment", async (t) => {
  const f = passenger(t);
  await flyOption(f);
  const replacement = sender(f).mountSubInterface(FADE, 174, 1);
  await pick(f);
  h.ticks(f, 8);
  assert.equal(sender(f).getSubInterfaceAt(FADE), replacement);
  assert.equal(logs(f), 2);
  assert.deepEqual(at(f), ENTRANA.slice(0, 2));
});

const Storage = require("../plugins/world/balloontransport/Storage.BalloonTransport");

function fillBag(f) {
  const inventory = f.player.getInventory();
  inventory.adds(995, 1);
  inventory.adds(1513, inventory.getFreeSlots());
  assert.equal(inventory.getFreeSlots(), 0);
}

function repeatCleanup(f) {
  exits.shutdown(f);
  exits.shutdown(f);
  exits.logout(f);
  h.ticks(f, 9);
  clear(f);
}

test("A full bag sends the interrupted fare to storage once", async (t) => {
  const f = await airborne(t, 1);
  fillBag(f);
  exits.sameTile(f);
  h.tick(f);
  assert.equal(Storage.stored(f.player, "logs"), 1);
  repeatCleanup(f);
  assert.equal(logs(f), 1);
  assert.equal(Storage.stored(f.player, "logs"), 1);
});

test("A deposit during flight leaves at most 100 stored and returns the fare once", async (t) => {
  const f = passenger(t);
  f.player.getInventory().delete(LOG, 1);
  f.player.setAttribute(STORED, { logs: 100 });
  Storage.setPreference(f.player, "storage");
  await flyOption(f);
  await pick(f);
  assert.equal(Storage.stored(f.player, "logs"), 99);
  Storage.storeType(f.player, "logs");
  assert.equal(logs(f), 0);
  assert.equal(Storage.stored(f.player, "logs"), 100);
  h.ticks(f, 9);
  assert.deepEqual(at(f), ENTRANA.slice(0, 2));
  assert.equal(Storage.stored(f.player, "logs"), 100);
  assert.equal(logs(f), 1);
  repeatCleanup(f);
  assert.equal(Storage.stored(f.player, "logs"), 100);
  assert.equal(logs(f), 1);
});

for (const exit of ["death", "logout"]) test("Full bag and crate leave one private fare on " + exit, async (t) => {
  const f = await airborne(t, 1);
  fillBag(f);
  f.player.setAttribute(STORED, { logs: 100 });
  const drop = t.mock.method(h.core.ItemOnGroundManager, "registerLocation");
  if (exit === "logout") exits.sameTile(f);
  exits[exit](f);
  h.tick(f);
  repeatCleanup(f);
  const fares = drop.mock.calls.filter(({ arguments: [owner, item] }) => owner === f.player && item.getId() === LOG);
  assert.equal(fares.length, 1);
  const pile = fares[0].result;
  assert.equal(pile.getItem().getAmount(), 1);
  assert.equal(pile.getOwner(), f.player.getUsername());
  assert.equal(pile.getgoesGlobal(), false);
  assert.equal(Storage.stored(f.player, "logs"), 100);
});

test("An aborted stored fare is refunded once without affecting a second passenger", async (t) => {
  const other = passenger(t);
  const f = await airborne(t, 0, { stored: true });
  assert.equal(f.player.getAttribute("balloon-transport:stored-logs").logs, 1);
  exits.sameTile(f);
  await flyOption(other);
  await pick(other);
  h.ticks(other, 8);
  assert.deepEqual(at(other), TAVERLEY);
  assert.equal(logs(other), 1);
  assert.equal(f.player.getAttribute("balloon-transport:stored-logs").logs, 2);
  assert.equal(logs(f), 2);
  clear(f);
  clear(other);
});

test("A passenger with a logical map only lands once", async (t) => {
  const f = await airborne(t, 0, { logical: true });
  assert.equal(sender(f).getSubInterfaceAt(MAIN), undefined);
  await pick(f);
  h.ticks(f, 8);
  clear(f);
  assert.deepEqual(at(f), TAVERLEY);
  assert.equal(logs(f), 1);
});

test("The flight holds clicks until arrival and ignores duplicate map picks", async () => {
  for (let tick = 0; tick < 4; tick++) await each(async (t) => {
    const f = await airborne(t, tick);
    equip(f);
    const map = sender(f).getSubInterfaceAt(MAIN), overlay = sender(f).getSubInterfaceAt(FADE);
    const before = f.player.isRunningReturn();
    await pick(f);
    for (const packet of [...Object.values(clicks(f)), widget(161, 62), { type: "emote", index: 0, loop: false }]) {
      await send(f, packet);
      assert.equal(sender(f).getSubInterfaceAt(MAIN), map, packet.type);
      assert.equal(sender(f).getSubInterfaceAt(FADE), overlay);
      assert.equal(f.player.isRunningReturn(), before);
      assert.equal(f.player.isTeleportingReturn(), false);
    }
    h.ticks(f, 8);
    clear(f);
    assert.deepEqual(at(f), TAVERLEY);
    assert.equal(logs(f), 1);
  });
});

test("An early close on arrival cannot put the fade back or charge again", async (t) => {
  const f = await airborne(t, 4);
  const fades = watchFade(t, f);
  await send(f, { type: "interface_close" });
  h.ticks(f, 6);
  clear(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(fades(), 0);
  assert.deepEqual(at(f), TAVERLEY);
  assert.equal(logs(f), 1);
  f.npc = h.spawn(f, 4723, [2940, 3420, 0]);
  await flyOption(f);
});

test("A teleport owns busy through the handoff and a later health bar stays usable", async () => {
  const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
  for (let tick = 0; tick < 6; tick++) await each(async (t) => {
    const f = await airborne(t, tick), { player } = f;
    const session = player.getSession(), packets = [], sendPacket = session.sendClientPacket.bind(session);
    session.sendClientPacket = (packet) => { packets.push(packet); return sendPacket(packet); };
    const values = () => packets.flatMap((p) => [0, 1].filter((v) => p.equals(encodeVarbit(12393, v))));
    exits.teleport(f);
    h.tick(f);
    assert.deepEqual(values(), [1]);
    h.ticks(f, 7);
    assert.deepEqual(values(), [1, 0]);
  });
  for (const tick of [0, 4, 5]) await each(async (t) => {
    const f = await airborne(t, tick), { player } = f;
    h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 123, current: 88, maximum: 99 });
    h.ticks(f, 8);
    h.PM.emitCustomEvent("boss-hud:update", { player, current: 77 });
    assert.equal(sender(f).getVarbit(6099), 77);
  });
});

const firstOption = () => ({ ...resume(219), childIndex: 1 });
const amountPacket = (amount) => ({ type: "dialogue_amount", amount });

async function crate(f, option) {
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  for (let x = 2798; x <= 2816; x++) for (let y = 3346; y <= 3364; y++) {
    for (const object of h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0), null)) {
      const def = h.core.ObjectDefinition.forPlayer(object.getId(), f.player);
      if (def?.getName() !== "Log storage") continue;
      const click = def.getInteractions().indexOf(option) + 1;
      assert.ok(click);
      await h.clickObject(f, object.getId(), [x, y], click);
      return;
    }
  }
  assert.fail("Entrana crate");
}

test("Store caps mixed noted and unnoted logs at 100 and leaves the excess", async t => {
  const f = passenger(t), inventory = f.player.getInventory();
  const noted = h.core.ItemDefinition.forId(LOG).getNoteId();
  inventory.adds(noted, 110);
  await crate(f, "Store");
  assert.equal(sender(f).getChatboxGroupId(), 219);
  assert.equal(inventory.getItems()[0].getId(), LOG);
  await send(f, widget(161, 62));
  h.tick(f);
  await send(f, firstOption());
  assert.ok(sender(f).hasInputPrompt());
  await send(f, amountPacket(112));
  assert.equal(Storage.stored(f.player, "logs"), 100);
  assert.equal(logs(f), 0);
  assert.equal(inventory.getAmount(noted), 12);
});

test("Preferences can be changed after an occupied Inventory click", async t => {
  const f = passenger(t);
  await crate(f, "Preferences");
  assert.equal(sender(f).getChatboxGroupId(), 229);
  await send(f, resume(229));
  assert.equal(f.player.getInventory().getItems()[0].getId(), LOG);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(sender(f).getChatboxGroupId(), 219);
  await send(f, resume(219));
  assert.equal(Storage.savedPreference(f.player), "storage");
});

for (const phase of ["store", "preference", "amount"]) {
  async function begin(f) {
    if (phase === "preference") {
      Storage.preferences(f);
      await send(f, resume(229));
    } else Storage.store(f);
    assert.equal(sender(f).getChatboxGroupId(), 219);
    if (phase === "amount") {
      await send(f, firstOption());
      assert.ok(sender(f).hasInputPrompt());
    }
    return phase === "amount" ? amountPacket(1) : firstOption();
  }

  test(phase + " queued reply cannot answer a new copy", async t => {
    const f = passenger(t), packet = await begin(f);
    await f.connection.dispatch([packet]);
    if (phase === "amount") Storage.storeType(f.player, "logs");
    else Storage.store(f);
    f.connection.processTurnPackets();
    assert.equal(logs(f), 2);
    assert.equal(Storage.savedPreference(f.player), null);
    if (phase !== "amount") {
      assert.equal(sender(f).getChatboxGroupId(), 219);
      await send(f, firstOption());
    }
    assert.ok(sender(f).hasInputPrompt());
    await send(f, amountPacket(1));
    assert.equal(logs(f), 1);
  });

  test(phase + " yields to replacement windows and same-tile moves", async () => {
    for (const [name, replace] of Object.entries({ ...replacements,
      menu(f, s) {
        const mount = s.mountSubInterface(CHAT, 219, 0);
        return () => assert.equal(s.getSubInterfaceAt(CHAT), mount);
      },
      moved(f) { exits.sameTile(f); return () => {}; },
      transient(f, s) { s.sendInterface(94); s.sendInterfaceRemoval(); return () => {}; },
    })) await each(async t => {
      const f = passenger(t), packet = await begin(f);
      const check = await replace(f, sender(f));
      h.tick(f);
      if (!(phase === "amount" && name.startsWith("amount"))) await send(f, packet);
      await check();
      assert.equal(logs(f), 2, name);
      assert.equal(Storage.savedPreference(f.player), null, name);
      assert.equal(Storage.stored(f.player, "logs"), 0, name);
      assert.equal(sender(f).hasInputPrompt(), false, name);
    });
  });
}

async function stationTalk(f, stan, menu) {
  if (stan) {
    f.player.moveTo(new h.core.Location(...TAVERLEY, 0));
    f.npc = h.spawn(f, 4723, [2940, 3420, 0]);
    f.npc.getMovementQueue().setBlockMovement(true);
    h.ticks(f, 2);
  }
  if (menu) await h.converse(f, () => h.talk(f, f.npc));
  else await h.talk(f, f.npc);
  assert.equal(sender(f).getChatboxGroupId(), menu ? 219 : 231);
  return menu ? firstOption() : resume(231);
}

for (const stan of [true, false]) for (const menu of [false, true]) {
  const label = (stan ? "Stan" : "Auguste") + (menu ? " menu" : " first line");
  test(label + " leaves a replacement intact and a clean retry works", async () => {
    for (const [name, replace] of Object.entries(replacements)) await each(async t => {
      const f = passenger(t), packet = await stationTalk(f, stan, menu);
      const check = await replace(f, sender(f));
      h.tick(f);
      await send(f, packet);
      h.tick(f);
      await check();
      if (name !== "remount") assert.notEqual(f.player.getInterfaceId(), MAP, name);
      assert.equal(h.MultiChatboxPrompt.getPending(f.player), null, name);
      if (/amount|text/.test(name)) {
        assert.ok(sender(f).getChatboxGroupId() < 0, name);
        await yes(f);
        h.tick(f);
        assert.equal(f.player.getInterfaceId(), MAP);
      }
    });
  });

  test(label + " survives occupied Inventory and rejects an earlier queued reply", async t => {
    const f = passenger(t), packet = await stationTalk(f, stan, menu);
    assert.equal(f.player.getInventory().getItems()[0].getId(), LOG);
    const mount = sender(f).getSubInterfaceAt(CHAT);
    await send(f, widget(161, 62));
    h.tick(f);
    assert.equal(sender(f).getSubInterfaceAt(CHAT), mount);
    await f.connection.dispatch([packet]);
    sender(f).sendInterfaceRemoval();
    Storage.store(f);
    const newer = sender(f).getSubInterfaceAt(CHAT);
    f.connection.processTurnPackets();
    assert.equal(sender(f).getSubInterfaceAt(CHAT), newer);
    await send(f, firstOption());
    assert.ok(sender(f).hasInputPrompt());
  });
}

test("A queued destination pick cannot use a later map", async t => {
  const f = passenger(t);
  await flyOption(f);
  await f.connection.dispatch([widget(MAP, 17, { slot: -1, opId: 1 })]);
  assert.ok(Travel.flyNpc(f));
  const mount = sender(f).getSubInterfaceAt(MAIN);
  f.connection.processTurnPackets();
  assert.equal(sender(f).getSubInterfaceAt(MAIN), mount);
  assert.equal(logs(f), 2);
  await pick(f);
  assert.equal(logs(f), 1);
});

test("A logical map yields to a newer logical modal", async t => {
  const f = passenger(t);
  f.player.setPlayerBot(true);
  await flyOption(f);
  sender(f).sendInterface(94);
  await pick(f);
  h.ticks(f, 8);
  assert.equal(f.player.getInterfaceId(), 94);
  assert.equal(logs(f), 2);
});

test("Entrana rechecks a registered pet when a passenger chooses the fare", async t => {
  const f = passenger(t);
  f.player.setAttribute(STORED, { logs: 1 });
  await openQuestion(f, "searched");
  await send(f, resume(229));
  assert.equal(sender(f).getChatboxGroupId(), 219);
  const pet = h.spawn(f, h.core.CacheDefinitions.getNpcId("snake_pet_green"), [...TAVERLEY, 0]);
  pet.setPet(true);
  pet.setOwner(f.player);
  f.player.setAttribute("pets:current", pet);
  await send(f, firstOption());
  assert.match(h.shown(f).text, /put your pet/);
  assert.equal(logs(f), 2);
  assert.equal(Storage.stored(f.player, "logs"), 1);
  assert.equal(Travel.flying(f.player), false);
});

test("A queued refusal Continue leaves a new refusal in the same group usable", async t => {
  const f = passenger(t), packet = await openQuestion(f, "refusal");
  await f.connection.dispatch([packet]);
  const Common = require("../plugins/world/balloontransport/Common.BalloonTransport");
  const from = Common.stationAt(f.player.getLocation());
  Travel.travel(f.player, from, from);
  const replacement = sender(f).getSubInterfaceAt(CHAT);
  assert.equal(replacement.groupId, 229);
  f.connection.processTurnPackets();
  assert.equal(sender(f).getSubInterfaceAt(CHAT), replacement);
  await send(f, packet);
  assert.equal(sender(f).getChatboxGroupId(), -1);
});

test("A raw 219 remount cannot answer either balloonist's Yes", async () => {
  for (const stan of [false, true]) await each(async t => {
    const f = passenger(t), packet = await stationTalk(f, stan, true);
    const newer = sender(f).mountSubInterface(CHAT, 219, 0);
    await send(f, packet);
    h.tick(f);
    assert.equal(sender(f).getSubInterfaceAt(CHAT), newer);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
    assert.notEqual(f.player.getInterfaceId(), MAP);
  });
});

test("Auguste and Stan continue after occupied Inventory on the line and menu", async () => {
  for (const stan of [true, false]) await each(async t => {
    const f = passenger(t);
    const packet = await stationTalk(f, stan, false);
    assert.equal(f.player.getInventory().getItems()[0].getId(), LOG);
    await send(f, widget(161, 62));
    h.tick(f);
    const line = sender(f).getSubInterfaceAt(CHAT);
    await send(f, packet);
    assert.notEqual(sender(f).getSubInterfaceAt(CHAT), line);
    await h.converse(f, async () => {});
    assert.equal(sender(f).getChatboxGroupId(), 219);
    await send(f, widget(161, 62));
    h.tick(f);
    await h.choose(f, "Yes.");
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), MAP);
  });
});

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const Common = require("../plugins/world/balloontransport/Common.BalloonTransport");
const { Server } = require("../dist/Server");

/** On through the lines to the next menu. */
async function nextMenu(f) {
  await h.converse(f, async () => {});
  assert.equal(sender(f).getChatboxGroupId(), 219);
}

async function secondMenu(f) {
  await stationTalk(f, true, true);
  await h.choose(f, "Who are you?");
  await nextMenu(f);
  assert.deepEqual(h.MultiChatboxPrompt.getPending(f.player).options, ["Yes.", "No."]);
  return firstOption();
}

async function pendingReply(f, phase) {
  if (phase === "Stan") return stationTalk(f, true, true);
  if (phase === "second menu") return secondMenu(f);
  if (phase === "map") {
    await flyOption(f);
    return widget(MAP, 17, { slot: -1, opId: 1 });
  }
  if (phase === "source") return openQuestion(f, phase);
  if (phase === "preference") {
    Storage.preferences(f);
    await send(f, resume(229));
  } else Storage.store(f);
  assert.equal(sender(f).getChatboxGroupId(), 219);
  if (phase !== "amount") return firstOption();
  await send(f, firstOption());
  assert.ok(sender(f).hasInputPrompt());
  return amountPacket(1);
}

for (const phase of ["Stan", "second menu", "store", "preference", "source"]) {
  for (const kind of ["continue", "widget"]) test("native replacement " + phase + " " + kind, async t => {
    const f = passenger(t), p = f.player;
    await pendingReply(f, phase);
    const packet = kind === "widget"
      ? { type: "widget_action", groupId: 219, childId: 1, buttonNum: 1, slot: 1, opId: 1 }
      : firstOption();
    await f.connection.dispatch([packet]);
    let answers = 0;
    const next = new h.core.OptionDialogue(0, { executeOption() { answers++; } }, "Yes", "No");
    p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(next), {});
    const mounted = sender(f).getSubInterfaceAt(CHAT);
    assert.equal(mounted.groupId, 219);
    const emit = t.mock.method(h.PM, "emitCustomEvent");
    f.connection.processTurnPackets();
    const input = emit.mock.calls.find(call => call.arguments[0] === "player:input")?.arguments[1];
    assert.equal(input?.packet, packet);
    assert.equal(input.handled, false);
    assert.equal(answers, 0);
    assert.equal(sender(f).getSubInterfaceAt(CHAT), mounted);
    await send(f, { ...packet });
    assert.equal(answers, 1);
  });
}

function unpaid(f) {
  clear(f);
  assert.equal(logs(f), 2);
  assert.equal(Storage.savedPreference(f.player), null);
  assert.equal(sender(f).hasInputPrompt(), false);
  assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
}

for (const phase of ["Stan", "second menu", "map", "source", "store", "preference", "amount"]) {
  for (const reason of ["force", "obstacle", "logout"]) {
    test("Unpaid " + phase + " rejects a queued reply after " + reason, async t => {
      const f = passenger(t), p = f.player, packet = await pendingReply(f, phase);
      const before = at(f), stock = Storage.stored(p, "logs");
      await f.connection.dispatch([packet]);
      if (reason === "force") {
        p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1));
        p.setForceMovement(null);
      } else if (reason === "obstacle") {
        const queue = p.getMovementQueue(), generation = queue.getBlockMovementGeneration();
        runner.run({ player: p }, []);
        assert.ok(queue.getBlockMovementGeneration() > generation);
        assert.equal(queue.isMovementBlocked(), false);
      } else {
        p.requestLogout();
        assert.ok(p.isLeavingWorld());
      }
      f.connection.processTurnPackets();
      h.tick(f);
      unpaid(f);
      assert.deepEqual(at(f), before);
      assert.equal(Storage.stored(p, "logs"), stock);
      if (reason === "logout") {
        h.core.World.process();
        assert.equal(p.isRegistered(), false);
        unpaid(f);
      } else {
        await flyOption(f);
      }
    });
  }
}

test("Unpaid direct interactions cannot start during removal", async t => {
  const f = passenger(t), p = f.player, from = Common.stationAt(p.getLocation());
  p.requestLogout();
  assert.ok(p.isLeavingWorld());
  Travel.openMap(p, from);
  Travel.travel(p, from, Common.stationAt(new h.core.Location(...TAVERLEY, 0)));
  Storage.storeType(p, "logs");
  Storage.store(f);
  Storage.preferences(f);
  Storage.check(f);
  unpaid(f);
  assert.equal(sender(f).getChatboxGroupId(), -1);
  h.core.World.process();
  assert.equal(p.isRegistered(), false);
});

async function cancelShutdown(t) {
  const saves = h.core.GameConstants.PLAYER_PERSISTENCE;
  const refusal = t.mock.method(saves, "refusedAtShutdown", async () => { throw new Error("test refusal"); });
  const error = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args);
  });
  try {
    await Server.gracefulShutdown("test");
    assert.equal(refusal.mock.callCount(), 1);
    assert.equal(Server.isShuttingDown(), false);
  } finally {
    refusal.mock.restore();
    log.mock.restore();
  }
}

for (const phase of ["Stan", "second menu", "map", "source", "store", "preference", "amount"]) {
  test("Cancelled stop retires " + phase + " and leaves the next scene intact", async t => {
    const f = passenger(t), packet = await pendingReply(f, phase), out = sender(f);
    await f.connection.dispatch([packet]);
    const fade = out.mountSubInterface(FADE, 174, 1);
    out.sendString("Next scene", 174 << 16 | 4);
    out.sendVarbit(12393, 1);
    out.sendVarbit(6719, 2);
    const writes = [out.getBusyWrites(), out.getMinimapStateWrites()];
    await cancelShutdown(t);
    h.tick(f);
    assert.equal(out.getSubInterfaceAt(FADE), fade);
    assert.deepEqual([out.getBusyWrites(), out.getMinimapStateWrites()], writes);
    out.closeSubInterfaceMount(fade);
    unpaid(f);
    await flyOption(f);
  });
}

for (const tick of [0, 1, 2, 3, 4, 5]) {
  for (const exit of ["logout", "cancelled stop"]) test("Paid passenger " + exit + " at tick " + tick, async t => {
    const f = await airborne(t, tick), p = f.player;
    if (exit === "logout") {
      const saved = [];
      t.mock.method(h.core.GameConstants.PLAYER_PERSISTENCE, "save", (player, reason) => {
        if (player === p && reason === "logout") saved.push([at(f), logs(f)]);
      });
      p.setAttribute("bot-skip-persistence", false);
      p.requestLogout();
      h.core.World.process();
      assert.equal(p.isRegistered(), false);
      assert.deepEqual(saved, [[TAVERLEY, 1]]);
    } else {
      await cancelShutdown(t);
      h.ticks(f, 8);
      assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    }
    clear(f);
    assert.deepEqual(at(f), TAVERLEY);
    assert.equal(logs(f), 1);
    assert.equal(f.messages.filter(m => /board the balloon and fly/.test(m.text)).length, 1);
    if (exit !== "logout") assert.ok(Travel.openMap(p, Common.stationAt(p.getLocation())));
  });
}

const BUSY = 12393, MINIMAP = 6719, FADE_TEXT = 174 << 16 | 4;
for (const [from, destination, marker, button, animation, fare, landing] of [
  [[2939, 3424], "Castle Wars", 21, 13, 5126, 1515, [2459, 3110]],
  [[3298, 3482], "Taverley", 20, 17, 5122, LOG, TAVERLEY],
]) test("Recorded repeat trip to " + destination, async t => {
  const { encodeVarbit, encodeWidgetSetModel, encodeWidgetSetAnimation, encodePlaySong,
    encodePlayJingle, SONG_NO_FADES, encodeWidgetSetText } = require("../dist/net/protocol/ClientProtocol");
  const f = passenger(t), p = f.player, out = sender(f);
  p.moveTo(new h.core.Location(...from, 0));
  p.setAttribute(Common.ROUTES_ATTRIBUTE, 63);
  Common.sendRoutes(p);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: p });
  p.getInventory().delete(LOG, 2);
  p.getInventory().adds(fare, 1);
  h.ticks(f, 2);
  const frames = t.mock.method(p.getSession(), "sendClientPacket");
  const packets = () => frames.mock.calls.map(call => call.arguments[0]);
  const index = expected => packets().findIndex(packet => packet.equals(expected));
  if (marker === 21) {
    f.npc = h.spawn(f, 4723, [2939, 3423, 0]);
    f.npc.getMovementQueue().setBlockMovement(true);
    await h.converse(f, () => h.talk(f, f.npc));
    assert.equal(out.getVarbit(BUSY), 1);
    await h.choose(f, "Yes.");
    h.tick(f);
  } else {
    assert.equal(h.core.ObjectDefinition.forPlayer(19143, p).getName(), "Basket");
    await h.clickObject(f, 19143, [3296, 3481], 1);
  }
  assert.equal(p.getInterfaceId(), MAP);
  h.tick(f);
  assert.ok(index(encodeWidgetSetModel(MAP << 16 | marker, 19485)) >= 0);
  assert.equal(out.getVarbit(BUSY), 1);
  await send(f, widget(MAP, button, { slot: -1, opId: 1 }));
  assert.equal(p.getInventory().getAmount(fare), 0);
  const silence = index(encodePlaySong(147, SONG_NO_FADES));
  assert.ok(silence >= 0);
  assert.equal(index(encodePlayJingle(118, 12230)), silence + 1);
  assert.ok(index(encodeWidgetSetText(FADE_TEXT, "")) > silence);
  assert.ok(index(encodeWidgetSetAnimation(MAP << 16 | 12, animation)) > silence);
  for (const child of [24, 21, 19, 20, 23, 22]) assert.ok(index(encodeWidgetSetModel(MAP << 16 | child, 16238)) > silence);
  const overlay = out.getSubInterfaceAt(FADE);
  assert.equal(overlay.groupId, 174);
  h.ticks(f, 4);
  assert.deepEqual(at(f), landing);
  assert.ok(f.messages.some(m => m.text === "You board the balloon and fly to " + destination + "."));
  h.tick(f);
  assert.notEqual(out.getSubInterfaceAt(FADE), overlay);
  assert.equal(out.getSubInterfaceAt(FADE).groupId, 174);
  assert.equal(out.getVarbit(BUSY), 1);
  h.tick(f);
  clear(f);
  const busy = [0, 1].map(value => encodeVarbit(BUSY, value));
  assert.deepEqual(packets().map(p => busy.findIndex(b => p.equals(b))).filter(i => i >= 0), [1, 0]);
});

test("Repeat trip preserves successor busy, minimap, music and fade message", async () => {
  for (let tick = 0; tick < 6; tick++) await each(async t => {
    const f = await airborne(t, tick), out = sender(f);
    assert.equal(out.getVarbit(BUSY), 1);
    const next = out.mountSubInterface(FADE, 174, 1);
    out.sendString("Next scene", FADE_TEXT);
    out.sendVarbit(BUSY, 1);
    out.sendVarbit(MINIMAP, 2);
    f.player.setAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, true);
    const writes = [out.getBusyWrites(), out.getMinimapStateWrites()];
    h.ticks(f, 9);
    assert.deepEqual([out.getBusyWrites(), out.getMinimapStateWrites()], writes);
    assert.equal(out.getSubInterfaceAt(FADE), next);
    assert.equal(f.calls.findLast(c => c.name === "sendString" && c.args[1] === FADE_TEXT).args[0], "Next scene");
    assert.equal(f.player.getAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE), true);
  });
});

const RING_OF_DUELING = 2552, ICE_PLATEAU_TABLET = 24963, WILDERNESS_Y = 3520;

/** The client's own bytes for an inventory click: IF_BUTTON<op>, the widget, the slot and the item. */
async function clickItem(f, id, option) {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const opcodes = [23, 25, 31, 63, 69, 11, 14, 19, 20, 84];
  const op = opcodes.findIndex((_, n) => ItemActionPacketListener.resolveInventoryWidgetAction(id, n + 1)?.option === option);
  const frame = Buffer.alloc(9);
  frame[0] = opcodes[op];
  frame.writeUInt32BE(149 << 16, 1);
  frame.writeUInt16BE(f.player.getInventory().getItems().findIndex(item => item?.getId() === id), 5);
  frame.writeUInt16BE(id, 7);
  await send(f, decodeClientPackets(frame)[0]);
}

// Jewellery and Wilderness tablets drop their menu on any busy write, so the trip's may not end a tick after the click.
for (const phase of ["line", "menu", "second menu", "map", "landing", "fade"]) test("A teleport item works from the balloon's " + phase, async () => {
  const items = { [RING_OF_DUELING]: "Rub" };
  // With a main window open a tablet does nothing, balloon or not.
  if (phase !== "map" && phase !== "landing") items[ICE_PLATEAU_TABLET] = "Break";
  for (const [id, option] of Object.entries(items)) await each(async t => {
    const f = phase === "landing" ? await airborne(t, 3) : phase === "fade" ? await airborne(t, 4) : passenger(t);
    f.player.getInventory().adds(Number(id), 1);
    if (phase === "line" || phase === "menu") await stationTalk(f, true, phase === "menu");
    if (phase === "second menu") await secondMenu(f);
    if (phase === "map") await flyOption(f);
    h.tick(f);
    assert.equal(sender(f).getVarbit(BUSY), 1);
    await clickItem(f, Number(id), option);
    h.ticks(f, 2);
    assert.equal(sender(f).getChatboxGroupId(), 219, option);
    await send(f, firstOption());
    h.ticks(f, 8);
    const [x, y] = at(f);
    if (Number(id) === RING_OF_DUELING) assert.ok(Math.abs(x - 3315) < 5 && Math.abs(y - 3235) < 5, `${phase}: ${x},${y}`);
    else assert.ok(y > WILDERNESS_Y, `${phase}: ${x},${y}`);
    assert.equal(sender(f).getVarbit(BUSY), 0);
    assert.equal(logs(f), phase === "landing" || phase === "fade" ? 1 : 2);
  });
});

/** Every value sent for busy from now on, in order. */
function busyWrites(f) {
  const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
  const session = f.player.getSession(), sendPacket = session.sendClientPacket, written = [];
  const values = [0, 1].map(value => encodeVarbit(BUSY, value));
  session.sendClientPacket = function (packet) {
    const value = values.findIndex(busy => packet.equals(busy));
    if (value >= 0) written.push(value);
    return sendPacket.call(this, packet);
  };
  return () => written;
}

// 0dfb52a5 t296-311 and 952b6dc9 t7008-7023: busy comes a tick after Auguste's first line and is not written again before the controls.
const YEW_LOG = 1515;
async function boardsForCastleWars(t) {
  const f = passenger(t), written = busyWrites(f);
  f.player.getInventory().adds(YEW_LOG, 10);
  await yes(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), MAP);
  await send(f, widget(MAP, 13, { slot: -1, opId: 1 }));
  assert.equal(h.shown(f)?.text, "You board the balloon.");
  h.ticks(f, 3);
  return { f, written };
}

test("Opening a route keeps busy from the talk through the boarding box to the controls", async () => {
  await each(async t => {
    const { f, written } = await boardsForCastleWars(t);
    assert.deepEqual(written(), [1]);
    await send(f, resume(229));
    assert.equal(f.player.getInterfaceId(), 470);
    assert.equal(f.player.getInventory().getAmount(YEW_LOG), 0);
    h.ticks(f, 3);
    assert.deepEqual(written(), [1]);
    const bail = h.core.CacheDefinitions.getComponentId("zep_interface_side:zep_btn_close");
    await send(f, widget(bail >>> 16, bail & 0xffff, { slot: -1, opId: 1 }));
    h.ticks(f, 8);
    assert.notEqual(f.player.getInterfaceId(), 470);
    assert.deepEqual(written().slice(0, 2), [1, 0]);
    assert.equal(sender(f).getVarbit(BUSY), 0);
  });
});

test("Leaving the boarding box gives busy back", async () => {
  const leave = {
    close: f => send(f, { type: "interface_close" }),
    walk: f => send(f, { type: "move", worldX: at(f)[0] + 1, worldY: at(f)[1], modifierFlags: 0 }),
    teleport: INTERRUPTIONS.teleport,
    logout,
  };
  for (const [name, go] of Object.entries(leave)) await each(async t => {
    const { f } = await boardsForCastleWars(t);
    await go(f);
    h.ticks(f, 8);
    assert.equal(sender(f).getVarbit(BUSY), 0, name);
    assert.equal(f.player.getInventory().getAmount(YEW_LOG), 10, name);
    assert.equal(Travel.flying(f.player), false, name);
  });
});

test("A teleport item works from the boarding box", async () => each(async t => {
  const { f } = await boardsForCastleWars(t);
  f.player.getInventory().adds(RING_OF_DUELING, 1);
  await clickItem(f, RING_OF_DUELING, "Rub");
  h.ticks(f, 2);
  assert.equal(sender(f).getChatboxGroupId(), 219);
  await send(f, firstOption());
  h.ticks(f, 8);
  assert.ok(Math.abs(at(f)[0] - 3315) < 5);
  assert.equal(sender(f).getVarbit(BUSY), 0);
}));

test("Choosing where the logs come from keeps the trip's busy", async () => each(async t => {
  const f = passenger(t), written = busyWrites(f);
  f.player.setAttribute("balloon-transport:stored-logs", { logs: 2 });
  f.player.setAttribute("balloon-transport:log-preference", "ask");
  await flyOption(f);
  h.tick(f);
  await pick(f);
  assert.equal(sender(f).getChatboxGroupId(), 219);
  h.ticks(f, 3);
  assert.deepEqual(written(), [1]);
  await send(f, firstOption());
  assert.equal(Travel.flying(f.player), true);
  h.ticks(f, 8);
  assert.deepEqual(at(f), TAVERLEY);
  assert.deepEqual(written(), [1, 0]);
}));

// The Wiki transcripts' "Who are you?": its lines and second menu belong to the same talk.
const ASSISTANTS = { Serf: [4719, [2924, 3303]], Brock: [4720, [3298, 3480]], Marrow: [4721, [2460, 3107]], "Le Smith": [4722, [2479, 3458]], Stan: [4723, [2940, 3420]] };
for (const [name, [id, [x, y]]] of Object.entries(ASSISTANTS)) test(name + " keeps busy from the first line through Who are you to the map", async () => {
  for (const answer of ["Yes.", "No."]) await each(async t => {
    const f = passenger(t);
    f.player.setAttribute(Common.ROUTES_ATTRIBUTE, 63);
    Common.sendRoutes(f.player);
    f.player.moveTo(new h.core.Location(x, y - 1, 0));
    f.npc = h.spawn(f, id, [x, y, 0]);
    f.npc.getMovementQueue().setBlockMovement(true);
    h.ticks(f, 2);
    const written = busyWrites(f);
    await h.talk(f, f.npc);
    await nextMenu(f);
    await h.choose(f, "Who are you?");
    await nextMenu(f);
    h.ticks(f, 3);
    assert.deepEqual(written(), [1]);
    await h.choose(f, answer);
    if (answer === "No.") await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(f.player.getInterfaceId() === MAP, answer === "Yes.");
    assert.deepEqual(written(), answer === "Yes." ? [1] : [1, 0]);
  });
});

test("Who are you twice in one batch answers once, and a second talk replaces the first's second menu", async () => each(async t => {
  const f = passenger(t);
  await stationTalk(f, true, true);
  const who = { ...resume(219), childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf("Who are you?") + 1 };
  await f.connection.dispatch([who, { ...who }]);
  f.connection.processTurnPackets();
  assert.equal(h.shown(f).text, "Who are you?");
  await nextMenu(f);
  await h.talk(f, f.npc);
  h.tick(f);
  assert.match(h.shown(f).text, /^Do you want to use the balloon\? Just so you know/);
  h.ticks(f, 2);
  assert.equal(sender(f).getVarbit(BUSY), 1);
  await nextMenu(f);
  await h.choose(f, "Who are you?");
  await nextMenu(f);
  await h.choose(f, "Yes.");
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), MAP);
}));

test("Leaving the second menu gives busy back", async () => {
  const leave = {
    Escape: f => send(f, { type: "interface_close" }),
    walk: f => send(f, { type: "move", worldX: at(f)[0] + 1, worldY: at(f)[1], modifierFlags: 0 }),
    teleport: INTERRUPTIONS.teleport,
    death: INTERRUPTIONS.death,
    logout,
  };
  for (const [name, go] of Object.entries(leave)) await each(async t => {
    const f = passenger(t), packet = await secondMenu(f);
    assert.equal(sender(f).getVarbit(BUSY), 1, name);
    await go(f);
    h.ticks(f, 8);
    await send(f, packet);
    h.ticks(f, 2);
    assert.equal(sender(f).getVarbit(BUSY), 0, name);
    assert.notEqual(f.player.getInterfaceId(), MAP, name);
  });
});

test("A window or prompt over the second menu leaves it up and its Yes opens the map with busy", async () => {
  const settings = h.core.CacheDefinitions.getComponentId("settings_side:settings_open");
  const windows = {
    "equipment stats": f => send(f, widget(387, 1)),
    "items kept on death": f => send(f, widget(387, 5)),
    "All Settings": f => send(f, widget(settings >>> 16, settings & 0xffff)),
    bank: f => f.player.getBank(0).open(),
    amount(f) {
      f.player.setEnteredAmountAction({ execute() {} });
      sender(f).sendEnterAmountPrompt("Amount?");
    },
  };
  for (const [name, open] of Object.entries(windows)) await each(async t => {
    const f = passenger(t), packet = await secondMenu(f);
    await open(f);
    assert.ok(name === "amount" ? sender(f).hasInputPrompt() : f.player.getInterfaceId() > 0, name);
    h.ticks(f, 2);
    assert.deepEqual(h.MultiChatboxPrompt.getPending(f.player)?.options, ["Yes.", "No."], name);
    await send(f, packet);
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), MAP, name);
    assert.equal(sender(f).getVarbit(BUSY), 1, name);
    await send(f, { type: "interface_close" });
    h.ticks(f, 2);
    assert.equal(sender(f).getVarbit(BUSY), 0, name);
  });
});

test("Auguste's More page keeps busy and the guard, and still hands out the lost jacket and the combined cap", async () => {
  const CAP = 9945, GOGGLES = 9472, JACKET = 9944, BOTH = 9946;
  for (const [option, given] of [["Could you replace some items for me?", JACKET], ["Could you combine my cap and goggles?", BOTH]]) {
    for (const forced of [false, true]) await each(async t => {
      const f = passenger(t), inventory = f.player.getInventory();
      inventory.adds(CAP, 1);
      inventory.adds(GOGGLES, 1);
      f.player.setAttribute("quest.enlightened_journey.return_check", true);
      const written = busyWrites(f);
      await h.converse(f, () => h.talk(f, f.npc));
      await h.choose(f, "More...");
      h.ticks(f, 3);
      assert.deepEqual(written(), [1]);
      const index = h.MultiChatboxPrompt.getPending(f.player).options.indexOf(option);
      await f.connection.dispatch([{ ...resume(219), childIndex: index + 1 }]);
      if (forced) runner.run({ player: f.player }, []);
      f.connection.processTurnPackets();
      await h.converse(f, async () => {});
      h.ticks(f, 2);
      assert.equal(inventory.getAmount(given), forced ? 0 : 1, option);
      assert.deepEqual(written(), [1, 0]);
    });
  }
});
