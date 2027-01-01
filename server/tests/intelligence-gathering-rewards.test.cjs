"use strict";

process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("intelligence-gathering");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Player } = require("../dist/game/entity/impl/player/Player");
const gang = require("../plugins/world/IntelligenceGathering.plugin")._test;
const { TRAINING_MANUAL: manual, INTELLIGENCE: paper, GANG_MEETING_INFO: note } = gang;

let core, next = 7100;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const decode = (hex) => decodeClientPackets(Buffer.from(hex, "hex"))[0];
const choice = (childIndex = 1) => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex });
const button = (groupId, childId) => ({
  type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot: -1,
});

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const client = new ClientConnection(channel);
  const player = client.player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("ginea" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(1505, 3633, 0));
  player.needsPlacement = false;
  const inventory = player.getInventory(), sender = player.getPacketSender(), manager = player.getDialogueManager();
  const messages = [];
  t.mock.method(sender, "sendMessage", (line) => { messages.push(line); return sender; });
  function put(slot, id) {
    const item = new core.Item(id, 1);
    inventory.setItem(slot, item);
    return item;
  }
  async function send(...packets) {
    await client.dispatch(packets);
    client.processTurnPackets();
  }
  const read = (slot) => send({ type: "inventory_action", widgetId: 149 << 16, slot,
    itemId: inventory.getItems()[slot].getId(), option: "Read" });
  const board = () => gang.checkBoard({ player, objectId: gang.INFORMATION });
  const mount = () => sender.getSubInterfaceAt((162 << 16) | 568);
  return { player, inventory, sender, manager, messages, put, client, send, read, board, mount };
}

for (const [index, name] of gang.MANUAL_SKILLS.entries()) {
  test("manual trains " + name + " once from the clicked slot", async (t) => {
    const f = actor(t), spare = f.put(0, manual);
    f.put(12, manual);
    const skills = f.player.getSkillManager(), skill = core.Skill[name], before = skills.getExperience(skill);
    await f.read(12);
    assert.equal(f.manager.getCurrent()?.getTitle(), "What kind of training will you pursue?");
    await f.send(choice(index + 1), choice(index + 1));
    assert.equal(f.inventory.getItems()[0], spare);
    assert.equal(f.inventory.getAmount(manual), 1);
    assert.ok(skills.getExperience(skill) > before);
    assert.ok(f.messages.includes(index === 3 ? "You improve your stamina."
      : "You learn some " + gang.MANUAL_LABELS[index] + " techniques."));
  });
}

test("a manual read on the move still trains, and a new walk closes its question", async (t) => {
  const f = actor(t), { player } = f, skills = player.getSkillManager();
  const walk = (worldX, worldY) => f.send({ type: "move", worldX, worldY, modifierFlags: 0 });
  const tick = () => { core.TaskManager.process(); player.getMovementQueue().process(); };
  f.put(4, manual);
  await walk(1495, 3633);
  tick();
  await f.read(4);
  const at = player.getLocation().clone();
  tick();
  assert.equal(at.equals(player.getLocation()), false, "the walk goes on under the question");
  await walk(1505, 3633);
  assert.equal(f.mount(), undefined);
  tick();
  await f.read(4);
  const asked = player.getLocation().clone(), before = skills.getExperience(core.Skill.ATTACK);
  tick();
  assert.equal(asked.equals(player.getLocation()), false);
  await f.send(choice());
  assert.ok(skills.getExperience(core.Skill.ATTACK) > before);
  assert.equal(f.inventory.getAmount(manual), 0);
});

for (const [reason, interrupt] of Object.entries({
  replacement: (f) => f.put(4, manual),
  locked: ({ player }) => player.setAttribute("skills:xp-locked", true),
  capped: ({ player }) => player.getSkillManager().setExperiences(core.Skill.ATTACK, 200_000_000),
  teleport: ({ player }) => { player.setTeleporting(true); player.setTeleporting(false); },
  death: ({ player }) => player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0, false),
  logout: ({ player }) => player.setRegistered(false),
  bank: ({ sender }) => sender.sendInterface(12),
})) {
  test("an interrupted manual keeps its reward: " + reason, async (t) => {
    const f = actor(t);
    f.put(4, manual);
    await f.read(4);
    assert.equal(f.mount()?.groupId, 219);
    await f.client.dispatch([choice()]);
    interrupt(f);
    const xp = () => f.player.getSkillManager().getExperience(core.Skill.ATTACK);
    const before = xp();
    f.client.processTurnPackets();
    assert.equal(f.inventory.getAmount(manual), 1);
    assert.equal(xp(), before);
    assert.equal(f.messages.includes("You cannot gain experience in that skill right now."), ["locked", "capped"].includes(reason));
    if (reason === "bank") assert.equal(f.player.getInterfaceId(), 12);
  });
}

for (const [name, [from, to]] of Object.entries({
  "dragged to a free slot": [4, 9], "dragged onto another item": [4, 5], "with another item dragged onto it": [5, 4],
  "dragged onto an equal one": [4, 6], "with an equal one dragged onto it": [6, 4],
})) {
  test("a manual " + name + " beside its question still trains, once", async (t) => {
    const f = actor(t), items = f.inventory.getItems();
    f.put(4, manual);
    f.put(5, 590);
    const spare = f.put(6, manual), item = items[from];
    const xp = () => f.player.getSkillManager().getExperience(core.Skill.ATTACK), before = xp();
    await f.read(4);
    // INVENTORY_MOVE, as the client sends it.
    await f.send(...decodeClientPackets(Buffer.from([242, 0, from, 0, to])));
    assert.ok(items[to] === item, "the item moved");
    core.TaskManager.process();
    await f.send(choice(), choice());
    assert.ok(xp() > before);
    assert.equal(f.inventory.getAmount(manual), 1);
    assert.ok(items.includes(spare) && spare.getId() === manual);
    assert.equal(f.inventory.getAmount(590), 1);
  });
}

test("the board asks, respects No, rechecks space and never duplicates a note", async (t) => {
  const f = actor(t);
  f.player.setAttribute(gang.TALKED_ATTRIBUTE, true);
  f.board();
  assert.deepEqual(f.manager.getCurrent()?.getOptions(), ["Yes, take a note.", "No, leave it."]);
  await f.send(choice(2));
  assert.equal(f.inventory.getAmount(note), 0);
  f.board();
  for (let i = 0; i < 28; i++) f.put(i, paper);
  await f.send(choice());
  assert.equal(f.inventory.getAmount(paper), 28);
  assert.equal(f.inventory.getAmount(note), 0);
  f.inventory.resetItems();
  f.board();
  await f.send(choice(), choice());
  assert.equal(f.inventory.getAmount(note), 1);
  f.board();
  assert.equal(f.manager.isActive(), false);
});

for (const [group, frame] of [[229, "1700e50004ffffffff"], [231, "1700e70005ffffffff"]]) {
  test("owned box " + group + " rejects contradictory buttons and retires each redraw", async (t) => {
    const f = actor(t), valid = decode(frame);
    f.put(0, note);
    const open = () => group === 229 ? f.read(0) : f.board();
    await open();
    const first = f.mount();
    assert.equal(first?.groupId, group);
    await f.client.dispatch([valid]);
    f.manager.refreshCurrent();
    const second = f.mount();
    assert.notEqual(first, second);
    f.client.processTurnPackets();
    assert.equal(f.mount(), second);
    await f.send(button(239, 15), button(161, 62), ...[-2, 0, 1, 2147483647].map(slot => ({ ...valid, slot })),
      { ...valid, childId: 1 }, { ...valid, widgetId: valid.widgetId + 1 },
      { ...valid, groupId: 161 }, { ...valid, groupId: 219 }, { ...valid, widgetId: choice().widgetId }, { ...button(161, 62), widgetId: valid.widgetId });
    assert.equal(f.mount(), second);
    await f.send(decode(frame));
    assert.equal(f.manager.isActive(), false);
    await open();
    await f.client.dispatch([decode(frame)]);
    f.manager.startDialogues(new core.DialogueChainBuilder().add(group === 229
      ? new core.StatementDialogue(0, "Replacement") : new core.NpcDialogue(0, gang.GINEA, "Replacement")));
    const replacement = f.mount();
    f.client.processTurnPackets();
    assert.equal(f.mount(), replacement);
    await open();
    await f.send(decode(frame));
    assert.equal(f.manager.isActive(), false);
    for (const slot of [null, -1, 65535]) {
      await open();
      await f.send({ ...valid, slot });
      assert.equal(f.manager.isActive(), false);
    }
    await open();
    f.sender.sendInterface(12);
    await f.send({ ...valid });
    assert.equal(f.player.getInterfaceId(), 12);
  });
}

test("Ginea rejects replaced papers, then exchanges a full pack exactly once", (t) => {
  const f = actor(t), event = { player: f.player, npcId: gang.GINEA };
  for (let i = 0; i < 28; i++) f.put(i, paper);
  const deliver = () => gang.onDialogueAction({ ...event, stepId: gang.DELIVER_STEP });
  gang.onDialogueVariant(event);
  f.put(8, paper);
  deliver();
  assert.equal(f.inventory.getAmount(paper), 28);
  gang.onDialogueVariant(event);
  deliver();
  deliver();
  assert.equal(f.inventory.getAmount(paper), 0);
  assert.equal(f.inventory.getAmount(manual), 28);
  assert.equal(f.messages.filter((line) => line.includes("exchanges")).length, 1);
});

async function welcome(t) {
  const f = actor(t);
  f.player.setAttribute("bot-skip-persistence", true);
  f.player.setLongUsername(core.Misc.stringToLongBigInt(f.player.getUsername()));
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  t.after(() => {
    PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    core.TaskManager.cancelTasks(f.player);
  });
  await new Promise((resolve) => setImmediate(resolve));
  return f;
}

for (const menu of ["manual", "board"]) {
  async function open(f) {
    if (menu === "manual") {
      f.put(0, manual);
      await f.read(0);
      assert.equal(f.manager.getCurrent()?.getTitle(), "What kind of training will you pursue?");
    } else {
      f.player.setAttribute(gang.TALKED_ATTRIBUTE, true);
      f.board();
    }
    assert.equal(f.mount()?.groupId, 219);
  }
  const paid = (f) => menu === "manual" ? !f.inventory.getAmount(manual) : !!f.inventory.getAmount(note);

  for (const prompt of ["amount", "text", "none"]) {
    test(menu + " Welcome Play after prompt: " + prompt, async (t) => {
      const f = await welcome(t);
      await open(f);
      const replies = [], action = { execute(value) { replies.push(value); } };
      if (prompt === "amount") {
        f.player.setEnteredAmountAction(action);
        f.sender.sendEnterAmountPrompt("How many?");
        await f.send({ type: "dialogue_amount", amount: 5 });
        assert.deepEqual(replies, [5]);
      } else if (prompt === "text") {
        f.player.setEnteredSyntaxAction(action);
        f.sender.sendEnterInputPrompt("Name?");
        await f.send({ type: "dialogue_input", value: "oak" });
        assert.deepEqual(replies, ["oak"]);
      }
      assert.equal(f.sender.hasInputPrompt(), false);
      const first = f.mount();
      await f.send(button(378, 72), choice());
      assert.notEqual(f.mount(), first);
      assert.equal(f.mount()?.groupId, 219);
      assert.equal(paid(f), false);
      await f.send(choice());
      assert.equal(paid(f), true);
      assert.equal(f.manager.isActive(), false);
    });
  }

  test(menu + " rejects malformed widget choices and accepts a fresh resume", async (t) => {
    const f = actor(t);
    await open(f);
    const first = f.mount(), valid = decode("1700db00010001ffff");
    for (const packet of [
      decode("1900db000103e7ffff"), decode("1900db00370001ffff"),
      ...[-2, 0, 999, 2147483647, undefined, menu === "manual" ? 5 : 3].map(slot => ({ ...valid, slot })),
      { ...valid, buttonNum: 2 }, { ...valid, childId: 55 }, { ...valid, widgetId: undefined },
      { ...valid, widgetId: (229 << 16) | 4 }, { ...valid, groupId: 229 },
    ]) {
      await f.send(packet);
      assert.equal(paid(f), false);
      assert.equal(f.mount(), first);
    }
    await f.send(choice());
    assert.equal(paid(f), true);
  });

  test(menu + " ignores stale options and uses the decoded widget slot", async (t) => {
    const f = actor(t);
    await open(f);
    await f.client.dispatch([decode("1700db00010001ffff"), choice()]);
    f.manager.refreshCurrent();
    const current = f.mount();
    f.client.processTurnPackets();
    assert.equal(f.mount(), current);
    assert.equal(paid(f), false);
    await f.send(decode(menu === "manual" ? "1700db00010002ffff" : "1700db00010001ffff"));
    assert.equal(paid(f), true);
    assert.equal(f.manager.isActive(), false);
    if (menu === "manual") assert.ok(f.messages.includes("You learn some " + gang.MANUAL_LABELS[1] + " techniques."));
  });
}

test("Welcome Play retires the note box and its redrawn mount", async (t) => {
  const f = await welcome(t);
  f.put(0, note);
  await f.read(0);
  const first = f.mount();
  assert.equal(first?.groupId, 229);
  await f.send(button(378, 72), decode("1700e50004ffffffff"));
  assert.equal(f.mount()?.groupId, 229);
  assert.notEqual(f.mount(), first);
  await f.client.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  f.manager.startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Another box")));
  const next = f.mount();
  f.client.processTurnPackets();
  assert.equal(f.mount(), next);
});

test("item on Ginea requires the clicked document, then the transcript pays the pack", (t) => {
  const f = actor(t), item = f.put(6, paper);
  f.put(0, paper);
  const event = { player: f.player, npcId: gang.GINEA, itemId: paper, item, slot: 6 };
  const replacement = f.put(6, paper);
  gang.onItemOnNpc({ ...event });
  assert.equal(f.inventory.getAmount(paper), 2);
  gang.onItemOnNpc({ ...event, item: replacement });
  assert.equal(f.inventory.getAmount(manual), 2);
  assert.equal(f.inventory.getAmount(paper), 0);
});

test("a queued manual choice cannot spend a replacement menu's manual", async (t) => {
  const f = actor(t);
  f.put(0, manual);
  const second = f.put(2, manual);
  await f.read(0);
  await f.client.dispatch([choice()]);
  gang.readManual({ player: f.player, slot: 2, item: second });
  const replacement = f.mount();
  f.client.processTurnPackets();
  assert.equal(f.mount(), replacement);
  assert.equal(f.inventory.getAmount(manual), 2);
  f.manager.refreshCurrent();
  await f.send(choice());
  assert.equal(f.inventory.getAmount(manual), 1);
  assert.equal(f.inventory.getItems()[0].getId(), manual);
});

test("a board reply cannot take a note for a different meeting", async (t) => {
  const f = actor(t);
  f.player.setAttribute(gang.TALKED_ATTRIBUTE, true);
  const now = Date.now();
  f.board();
  t.mock.method(Date, "now", () => now + gang.SLOT_MS);
  await f.send(choice());
  assert.equal(f.inventory.getAmount(note), 0);
  assert.equal(f.messages.at(-1), "That information is out of date. Check the board again.");
  f.board();
  await f.send(choice());
  assert.equal(f.inventory.getAmount(note), 1);
});

test("a cancelled teleport ends a hand-in without spending the papers or closing a bank", (t) => {
  const f = actor(t), event = { player: f.player, npcId: gang.GINEA };
  const document = f.put(6, paper);
  assert.equal(gang.onDialogueVariant(event), gang.DELIVERING_VARIANT);
  f.player.setTeleporting(true);
  f.player.setTeleporting(false);
  f.sender.sendInterface(12);
  gang.onDialogueAction({ ...event, stepId: gang.DELIVER_STEP });
  assert.equal(f.inventory.getItems()[6], document);
  assert.equal(f.inventory.getAmount(manual), 0);
  assert.equal(f.player.getInterfaceId(), 12);
});

// The pack and the world stay clickable beside these windows. Equipment stats and the XP drops setup also set the busy state.
const PANEL = 30197, BANK = 12;
const clickOpens = (frame, window) => async (f) => {
  await f.send(decode(frame));
  return window;
};
const hex = (...values) => values.map((value) => (value & 0xffff).toString(16).padStart(4, "0")).join("");
const readClick = (slot, id) => decode("19" + hex(149, 0, slot, id));
const beside = {
  "All Settings": clickOpens("1700740020ffffffff", 134),
  "equipment stats": clickOpens("5b01830001ffffffff01", 84),
  "items kept on death": clickOpens("5b01830005ffffffff01", 4),
  "the XP drops setup": clickOpens("1900a00006ffffffff", 137),
  "a panel that allows play": async (f) => {
    core.CustomInterfaceRegistry.register({ groupId: PANEL, widgets: [],
      lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
    f.sender.sendInterface(PANEL);
    return PANEL;
  },
};

for (const [name, open] of Object.entries(beside)) {
  test("a manual and a note can be read beside " + name, async (t) => {
    const f = actor(t);
    f.put(0, manual);
    f.put(1, note);
    const window = await open(f);
    assert.equal(f.player.getInterfaceId(), window);
    await f.send(readClick(1, note));
    assert.equal(f.mount()?.groupId, 229);
    await f.send(decode("1700e50004ffffffff"));
    assert.equal(f.manager.isActive(), false);
    // Core closes every window with the last box of a talk.
    await open(f);
    await f.send(readClick(0, manual));
    assert.equal(f.manager.getCurrent()?.getTitle(), "What kind of training will you pursue?");
    assert.equal(f.player.getInterfaceId(), window);
    await f.send(choice(), choice());
    assert.equal(f.inventory.getAmount(manual), 0);
    assert.ok(f.messages.includes("You learn some Attack techniques."));
    await f.send(decode("37"));
    assert.equal(f.player.getInterfaceId(), -1);
    assert.equal(f.sender.isBusyModal(), false);
  });
}

test("a bank still refuses the manual and the note", async (t) => {
  const f = actor(t);
  f.put(0, manual);
  f.put(1, note);
  f.sender.sendInterface(BANK);
  gang.readManual({ player: f.player, slot: 0, item: f.inventory.getItems()[0] });
  gang.readNote({ player: f.player, slot: 1, item: f.inventory.getItems()[1] });
  assert.equal(f.manager.isActive(), false);
  assert.equal(f.player.getInterfaceId(), BANK);
});

for (const [name, open] of Object.entries(beside)) {
  test("the manual's question takes its answer with " + name + " opened over it, once", async (t) => {
    const f = actor(t);
    f.put(0, manual);
    await f.send(readClick(0, manual));
    assert.equal(f.mount()?.groupId, 219);
    f.put(1, manual);
    await open(f);
    await f.send(choice(), choice());
    assert.equal(f.inventory.getAmount(manual), 1);
    assert.ok(f.messages.includes("You learn some Attack techniques."));
    assert.equal(f.manager.isActive(), false);
  });
}

// Burying a Zadimus corpse or reading a dossier holds the player for some ticks. The pack stays clickable.
test("a manual, a note and the board answer while an item holds the player", async (t) => {
  const f = actor(t), corpse = 610;
  f.put(0, manual);
  f.put(1, note);
  f.put(2, corpse);
  await f.send(readClick(2, corpse));
  assert.ok(f.player.getMovementQueue().isMovementBlocked(), "the corpse holds the player");
  await f.send(readClick(1, note));
  assert.equal(f.mount()?.groupId, 229);
  await f.send(readClick(0, manual));
  assert.equal(f.manager.getCurrent()?.getTitle(), "What kind of training will you pursue?");
  f.player.getMovementQueue().setBlockMovement(false);
  await f.send(choice());
  assert.ok(f.messages.includes("You learn some Attack techniques."));
  f.inventory.resetItems();
  f.player.setAttribute(gang.TALKED_ATTRIBUTE, true);
  f.player.getMovementQueue().setBlockMovement(true);
  f.board();
  await f.send(choice());
  assert.equal(f.inventory.getAmount(note), 1);
});

// Core drops a world click when any other of these windows opens on the way.
const visitCases = [...Object.keys(beside).map((name) => [name, "before the click"]),
  ["All Settings", "on the way"], ["a panel that allows play", "on the way"]];
for (const [name, when] of visitCases) test(name + " opened " + when + " does not stop the board or Captain Ginea", async (t) => {
  const open = beside[name];
  const ticks = (count, done) => { for (let i = 0; i < count && !done(); i++) core.World.process(); };
  core.RegionManager.loadMapFiles(1504, 3632);
  const ginea = core.NPC.create(gang.GINEA, new core.Location(1504, 3632, 0));
  assert.equal(core.World.getNpcs().add(ginea), true);
  t.after(() => core.World.getNpcs().removes(ginea));
  const visits = {
    board: [{ type: "object_option", id: gang.INFORMATION, x: 1505, y: 3635, clickType: 1 },
      (f) => f.manager.getCurrent()?.getOptions?.()[0] === "Yes, take a note."],
    ginea: [{ type: "npc_option", index: ginea.getIndex(), clickType: 1 },
      (f) => f.inventory.getAmount(manual) === 1 && f.inventory.getAmount(paper) === 0],
  };
  for (const [who, [click, done]] of Object.entries(visits)) {
    const f = await welcome(t);
    f.sender.sendInterfaceRemoval();
    f.inventory.resetItems();
    f.player.setLocation(new core.Location(1505, 3628, 0));
    f.player.setRegistered(false);
    assert.equal(core.World.getPlayers().add(f.player), true);
    t.after(() => { if (f.player.isRegistered()) core.World.getPlayers().removes(f.player); });
    if (who === "board") f.player.setAttribute(gang.TALKED_ATTRIBUTE, true);
    else f.put(3, paper);
    core.World.process();
    if (when === "on the way") await f.send(click);
    assert.equal(await open(f), f.player.getInterfaceId());
    if (when === "before the click") await f.send(click);
    ticks(40, () => done(f));
    assert.equal(done(f), true, who);
  }
});
