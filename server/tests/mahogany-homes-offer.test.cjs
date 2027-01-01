const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send, widget } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[46, 52]]));
after(h.teardown);

function actor(t) {
  const f = h.actor(t, { at: [2988, 3366, 0], items: [995] });
  f.player.setNeedsPlacement(false);
  const { createDefaultHouseSave } = require("../plugins/skills/construction/Instance.Construction");
  f.player.setAttribute("construction:house", createDefaultHouseSave());
  f.player.setAttribute("construction:contract-discussed", true);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.CONSTRUCTION, 75, false)
    .setCurrentLevel(h.core.Skill.CONSTRUCTION, 75, false);
  return f;
}

const reply = (group = 217) => ({ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
const choice = () => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 3 });
const contract = f => f.player.getAttribute("construction:contract") ?? null;

async function open(f, menu = false) {
  const request = { player: f.player, npcId: h.core.CacheDefinitions.getNpcId("con_contractor"), handled: false };
  h.PM.emitCustomEvent("mahogany-homes:contract", request);
  assert.ok(request.handled);
  assert.match(h.shown(f)?.text ?? "", /Adept Contract/);
  if (menu) return;
  await send(f, choice());
  assert.equal(h.shown(f)?.text, "Could I have an adept contract please?");
  assert.equal(contract(f), null);
}

async function retry(f) {
  await open(f);
  await send(f, reply());
  assert.equal(contract(f)?.tier, 2);
  assert.match(h.shown(f)?.text ?? "", /Please could you go see/);
}

for (const kind of ["dialogue_continue", "widget_action"]) {
  test(kind + " queued on the previous request cannot accept a replacement", async t => {
    const f = actor(t);
    await open(f);
    const queued = new ClientConnection(f.player.getSession().getChannel());
    queued.player = f.player;
    await queued.dispatch([kind === "widget_action" ? widget(217, 5) : reply()]);
    await open(f);
    queued.processTurnPackets();
    assert.equal(contract(f), null);
    assert.equal(h.shown(f)?.text, "Could I have an adept contract please?");
    await send(f, reply());
    assert.equal(contract(f)?.tier, 2);
  });
}

const interrupt = {
  force(p) {
    p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819));
    p.setForceMovement(null);
  },
  block(p) {
    p.getMovementQueue().setBlockMovement(true);
    p.getMovementQueue().setBlockMovement(false);
  },
};

for (const menu of [true, false]) {
  for (const [name, change] of Object.entries(interrupt)) {
    test(name + " between ticks retires the " + (menu ? "menu" : "request"), async t => {
      const f = actor(t);
      await open(f, menu);
      change(f.player);
      await send(f, menu ? choice() : reply());
      assert.equal(contract(f), null);
      assert.equal(h.shown(f), null);
      await retry(f);
    });
  }

  test("queued " + (menu ? "choice" : "request") + " during logout cannot assign work", async t => {
    const f = actor(t);
    await open(f, menu);
    await f.connection.dispatch([menu ? choice() : reply()]);
    f.player.requestLogout();
    assert.ok(f.player.isLeavingWorld());
    f.connection.processTurnPackets();
    assert.equal(h.shown(f), null);
    assert.equal(contract(f), null);
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    assert.equal(contract(f), null);
  });
}

for (const held of [false, true]) for (const amount of [false, true]) {
  test((held ? "held" : "instant") + (amount ? " amount" : " text") + " reply keeps its action", async t => {
    const f = actor(t), p = f.player;
    await open(f);
    let received;
    const action = { execute: value => { received = value; } };
    if (amount) {
      p.setEnteredAmountAction(action);
      p.getPacketSender().sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      p.getPacketSender().sendEnterInputPrompt("Who?");
    }
    if (held) h.tick(f);
    await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "test" });
    assert.equal(received, amount ? 7 : "test");
    h.tick(f);
    await send(f, reply());
    assert.equal(contract(f)?.tier, 2);
  });
}

test("occupied Inventory and missing optional movement counters leave a valid request usable", async t => {
  const f = actor(t), p = f.player;
  p.getForceMovementGeneration = p.getMovementQueue().getBlockMovementGeneration = p.isLeavingWorld = undefined;
  await open(f);
  assert.equal(p.getInventory().getAmount(995), 1);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(h.shown(f)?.text, "Could I have an adept contract please?");
  await send(f, reply());
  assert.equal(contract(f)?.tier, 2);
});

test("a cancelled shutdown drops the pending request and permits a new one", async t => {
  const f = actor(t);
  await open(f);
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
  await send(f, reply());
  assert.equal(contract(f), null);
  await retry(f);
});

test("MultiChatboxPrompt alone rejects a queued selection on a new tier menu", async t => {
  const f = actor(t);
  await open(f, true);
  await f.connection.dispatch([choice()]);
  await open(f, true);
  require("./helpers/queued-teleport-reply.cjs")(t, f.connection, 219);
  assert.match(h.shown(f)?.text ?? "", /Adept Contract/);
  await send(f, choice());
  await send(f, reply());
  assert.equal(contract(f)?.tier, 2);
});

for (const kind of ["dialogue_continue", "widget_action"]) {
  test(kind + " from a retired request cannot close an unrelated player line", async t => {
    const f = actor(t), sender = f.player.getPacketSender();
    await open(f);
    await f.connection.dispatch([kind === "widget_action" ? widget(217, 5) : reply()]);
    const owner = {};
    sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(217));
    h.core.TaskManager.process();
    f.connection.processTurnPackets();
    assert.equal(sender.getChatboxOwner(), owner);
    assert.equal(sender.getChatboxGroupId(), 217);
    assert.equal(contract(f), null);
  });
}

// The official client's own bytes: IF_BUTTON1 or 2, RESUME_PAUSEBUTTON, MOVE_GAMECLICK and IF_CLOSE.
const button = (opcode, widgetId) => {
  const bytes = Buffer.alloc(9, 0xff);
  bytes[0] = opcode;
  bytes.writeUInt32BE(widgetId, 1);
  return bytes;
};
const resume = (widgetId, child = 0xffff) => {
  const bytes = Buffer.from([62, child >> 8, (child + 128) & 0xff, 0, 0, 0, 0]);
  bytes.writeUInt32BE(widgetId, 3);
  return bytes;
};
const walk = (x, y) => Buffer.from([16, y >> 8, (y + 128) & 0xff, 0, x >> 8, (x + 128) & 0xff, 128, 0]);
const wire = async (f, bytes) => { await f.connection.dispatch(decodeClientPackets(bytes)); h.tick(f); };
const pickAdept = f => wire(f, resume((219 << 16) | 1, 3));
const confirm = f => wire(f, resume((217 << 16) | 5));
const windows = {
  "All Settings": [134, () => button(23, (116 << 16) | 32)],
  "equipment stats": [84, () => button(23, (387 << 16) | 1)],
  "items kept on death": [4, () => button(23, (387 << 16) | 5)],
  "XP drops setup": [137, () => button(25, h.core.CacheDefinitions.getComponentId("orbs:xp_drops"))],
};

for (const [name, [group, click]] of Object.entries(windows)) for (const menu of [true, false]) {
  const stage = menu ? "menu" : "request";
  test(name + " opened over the " + stage + " leaves it to be answered", async t => {
    const f = actor(t);
    await open(f, menu);
    await wire(f, click());
    assert.equal(f.player.getInterfaceId(), group);
    h.ticks(f, 2);
    if (menu) await pickAdept(f);
    await confirm(f);
    assert.equal(contract(f)?.tier, 2);
  });

  test("closing " + name + " closes the " + stage + " with it, and work can be asked for again", async t => {
    const f = actor(t);
    await open(f, menu);
    await wire(f, click());
    assert.equal(f.player.getInterfaceId(), group);
    await wire(f, Buffer.from([55]));
    assert.equal(h.shown(f), null);
    await confirm(f);
    assert.equal(contract(f), null);
    await retry(f);
  });
}

for (const menu of [true, false]) {
  test("a busy change leaves the " + (menu ? "menu" : "request") + " to be answered", async t => {
    const f = actor(t);
    await open(f, menu);
    f.player.getPacketSender().sendVarbit(12393, 1).sendVarbit(12393, 0);
    h.ticks(f, 2);
    if (menu) await pickAdept(f);
    await confirm(f);
    assert.equal(contract(f)?.tier, 2);
  });
}

test("Amy contacted by the spell on the move gives work while the walk goes on, and a new walk ends the menu", async t => {
  const f = actor(t), p = f.player, { x, y } = p.getLocation();
  p.setRunning(false);
  p.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("con_contract_discussed"), 1).sendVarbit(5006, 21);
  const contact = () => h.PM.emitCustomEvent("magic:npc-contact", { player: p, option: 2 });
  const toMenu = async () => {
    contact();
    await confirm(f);
    assert.equal(h.shown(f)?.text, "What kind of contract would you like?");
    await wire(f, resume((231 << 16) | 5));
    assert.match(h.shown(f)?.text ?? "", /Adept Contract/);
  };
  await wire(f, walk(x - 14, y + 2));
  await toMenu();
  await wire(f, walk(x - 14, y + 2));
  assert.equal(h.shown(f), null);
  await toMenu();
  await pickAdept(f);
  await confirm(f);
  assert.equal(contract(f)?.tier, 2);
  assert.ok(p.getMovementQueue().size() > 0);
});

function play(f) {
  f.player.getPacketSender().forgetClosedSubInterfaces();
  f.player.getDialogueManager().refreshCurrent();
}

async function contractor(f, name) {
  const { CacheDefinitions: cache, NPC } = h.core, player = f.player;
  player.getPacketSender().sendVarbit(cache.getVarbitId("con_contract_discussed"), 1);
  for (const [id, key] of cache.getNpcNames()) {
    if (!key.startsWith("con_contractor")) continue;
    const npc = NPC.create(id, player.getLocation().clone());
    const definition = npc.getCurrentDefinition(player);
    const clickType = definition.getActions().indexOf("Contract") + 1;
    if (definition.getName() !== name || !clickType) continue;
    assert.ok(h.PM.emitNpcInteraction({ player, npc, npcId: npc.getContentId(player), definition, clickType, handled: false }));
    await send(f, choice());
    assert.equal(h.shown(f)?.text, "Could I have an adept contract please?");
    return;
  }
  assert.fail("Missing Contract option for " + name);
}

for (const name of ["Amy", "Marlo", "Ellie", "Angelo"]) {
  for (const delay of [0, 1]) {
    test(name + " confirms after Play at +" + delay, async t => {
      const f = actor(t);
      await contractor(f, name);
      play(f);
      if (delay) h.core.TaskManager.process();
      await send(f, reply());
      assert.equal(contract(f)?.tier, 2);
      assert.match(h.shown(f)?.text ?? "", /Please could you go see/);
    });
  }

  test(name + " cannot revive an interrupted request with Play", async t => {
    const f = actor(t);
    await contractor(f, name);
    interrupt.block(f.player);
    play(f);
    await send(f, reply());
    assert.equal(contract(f), null);
    assert.equal(h.shown(f), null);
  });
}

function replacement(f, group) {
  const { DialogueChainBuilder, PlayerDialogue, NpcDialogue, CacheDefinitions } = h.core;
  const entry = group === 217 ? new PlayerDialogue(0, "Other request")
    : new NpcDialogue(0, CacheDefinitions.getNpcId("con_contractor"), "Other conversation");
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(entry), {});
  return entry;
}

for (const kind of ["dialogue_continue", "widget_action"]) {
  for (const [group, redraw] of [[217, true], [231, false], [231, true]]) {
    for (const timing of ["immediate", "+1 tick", ...(group === 217 ? ["retired first"] : [])]) {
      test(kind + " on " + group + (redraw ? " after Play " : " ") + timing + " leaves a replacement active", async t => {
        const f = actor(t), manager = f.player.getDialogueManager();
        if (group === 231) await retry(f);
        else await open(f);
        const job = contract(f);
        if (redraw) play(f);
        await f.connection.dispatch([kind === "widget_action" ? widget(group, 5, { widgetId: 0, slot: 1 }) : reply(group)]);
        if (timing === "retired first") {
          interrupt.block(f.player);
          h.core.TaskManager.process();
          assert.equal(manager.isActive(), false);
        }
        const entry = replacement(f, group);
        if (timing === "+1 tick") h.core.TaskManager.process();
        f.connection.processTurnPackets();
        assert.ok(manager.getCurrent() === entry);
        await send(f, reply(group));
        assert.equal(manager.isActive(), false);
        assert.equal(contract(f), job);
      });
    }
  }
}

test("an earlier Play mount cannot confirm the next redraw of the same request", async t => {
  const f = actor(t);
  await open(f);
  play(f);
  await f.connection.dispatch([reply()]);
  play(f);
  f.connection.processTurnPackets();
  assert.equal(contract(f), null);
  await send(f, reply());
  assert.equal(contract(f)?.tier, 2);
});
