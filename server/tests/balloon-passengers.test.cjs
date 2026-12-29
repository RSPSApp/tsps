const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, send } = require("./helpers/enlightened-journey-interrupts.cjs");

const ENTRANA = [2809, 3354, 0], TAVERLEY = [2941, 3420], LOG = 1511, MAP = 469;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([ENTRANA, TAVERLEY, [3222, 3218], [3212, 3424]], { definitions: true });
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
