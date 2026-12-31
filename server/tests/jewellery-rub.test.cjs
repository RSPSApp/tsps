const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");
const { encodeChatMessage, ChatType } = require("../dist/net/protocol/ClientProtocol");

if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = `\\\\.\\pipe\\jewellery-${process.pid}`;
before(() => h.setup([[3222, 3218], [3027, 3839], [2440, 3090]]));
after(() => h.teardown());

function button(groupId, childId, buttonNum, slot = -1, itemId = -1) {
  return { type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, slot, itemId, buttonNum, opId: buttonNum };
}

const rub = id => button(149, 0, 6, 0, id);
const lava = button(387, 17, 4);
const burning = 21166;

function actor(t, id, worn = false) {
  const f = h.actor(t, { at: [3222, 3218, 0], items: worn ? [995] : [id] });
  if (worn) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(id, 1));
  f.player.setAttribute("kourend:visited", true);
  return f;
}

// The decoded IF_SUBOP row starts at zero. ClientConnection receives it plus one.
for (const [id, noun, row] of [
  [3857, "necklace", 1], [2554, "ring", 1], [11972, "bracelet", 3], [11968, "necklace", 4],
  [21146, "necklace", 0], [burning, "amulet", 2], [burning, "amulet", "worn"], [11978, "amulet", 2],
]) {
  test(`Rub channel for ${id} row ${row}`, async t => {
    const f = actor(t, id, row === "worn");
    const frames = [], session = f.player.getSession(), send = session.sendClientPacket.bind(session);
    session.sendClientPacket = frame => {
      if (frame.includes("You rub the")) frames.push(frame);
      return send(frame);
    };
    await h.dispatch(f, row === "worn" ? lava : { ...rub(id), subOpId: row + 1 });
    const text = `You rub the ${noun}...`;
    assert.deepEqual(frames, [id === 11978 ? encodeChatMessage("game", text)
      : encodeChatMessage("game", text, "", "", -1, ChatType.SPAM)]);
  });
}

const chat = (162 << 16) | 568;
const modal = (161 << 16) | 16;
const busy = 12393;
const answer = childIndex => ({ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
const walk = { type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0, run: false };

async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
for (const [route, id, charged, first] of [
  ["Dueling Rub", 2554, 2556, /Arena/],
  ["Skills page one", 11968, 11970, /Fishing Guild/],
  ["Skills page two", 11968, 11970, /Woodcutting Guild/],
  ["Worn Burning", burning, 21169, /^Okay,/],
  ["Burning Rub", burning, 21169, /Chaos Temple/],
]) {
  for (const timing of ["during", "after"]) {
    test(`${route} rejects a reply ${timing} a movement-only hold`, async t => {
      const worn = route === "Worn Burning";
      const f = actor(t, id, worn), p = f.player, sender = p.getPacketSender();
      const held = () => worn ? p.getEquipment().getItems()[h.core.Equipment.AMULET_SLOT] : p.getInventory().getItems()[0];
      if (id === 11968) sender.sendVarbit(h.core.CacheDefinitions.getVarbitId("zeah_playerhasvisited"), 1);
      async function open() {
        await h.dispatch(f, worn ? lava : rub(id));
        if (route === "Skills page two") await send(f, answer(5));
        assert.match(h.MultiChatboxPrompt.getPending(p)?.options[0], first);
      }
      await open();
      runner.run({ player: p }, [{ wait: 3 }], { busyVarbit: false });
      assert.ok(p.isLocked());
      if (timing === "after") h.ticks(f, 6);
      // A stale reply must stop before prompt selection closes all interfaces,
      // even when the movement block would also refuse the resulting cast.
      const removal = t.mock.method(sender, "sendInterfaceRemoval");
      await send(f, answer(1));
      assert.equal(removal.mock.callCount(), 0);
      assert.equal(p.isLocked(), timing === "during");
      assert.equal(p.getMovementQueue().isMovementBlocked(), timing === "during");
      assert.equal(h.MultiChatboxPrompt.getPending(p), null);
      assert.equal(sender.getVarbit(busy), 0);
      h.ticks(f, 14);
      assert.equal(p.isLocked(), false);
      assert.equal(p.getLocation().getX(), 3222);
      assert.equal(held().getId(), id);
      await open();
      await send(f, answer(1));
      if (route === "Burning Rub") await send(f, answer(1));
      h.ticks(f, 14);
      assert.equal(held().getId(), charged);
    });
  }
}

const interruptions = {
  "same-tile move": p => p.moveTo(p.getLocation().clone()),
  "forced movement": p => p.setForceMovement(new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(2, 0), 0, 300, 1, -1)),
  "far move": p => p.moveTo(new h.core.Location(3300, 3300, 0)),
  "new walk click": (p, f) => send(f, walk),
  Escape: (p, f) => send(f, { type: "interface_close" }),
  run: (p, f) => send(f, { type: "varp_transmit", varpId: 173, value: p.isRunningReturn() ? 0 : 1 }),
  prayer: (p, f) => {
    const id = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton");
    return send(f, button(id >>> 16, id & 65535, 1));
  },
  emote: (p, f) => send(f, button(216, 2, 1, 2)),
  "direct emote": (p, f) => send(f, { type: "emote", index: 2 }),
  dialogue: p => p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another talk."))),
  bank: p => p.getBank(0).open(),
  "busy modal": p => p.getPacketSender().setBusyModal(true),
  "later busy write": p => p.getPacketSender().sendVarbit(busy, 1),
  logout: p => p.onLogout(),
  shutdown: () => h.PM.emitServerShutdown({}),
};

for (const worn of [false, true]) {
  const label = worn ? "Burning warning" : "Dueling Rub";
  const id = worn ? burning : 2554, slot = worn ? 2 : 0;
  const container = p => worn ? p.getEquipment() : p.getInventory();
  const held = p => container(p).getItems()[slot];
  const reply = () => answer(worn ? 1 : 2);
  async function open(f) {
    await h.dispatch(f, worn ? lava : rub(id));
    const prompt = h.MultiChatboxPrompt.getPending(f.player);
    assert.match(prompt?.options[worn ? 0 : 1], worn ? /^Okay,/ : /Castle Wars/);
  }
  async function stale(f) {
    await send(f, reply());
    h.ticks(f, 7);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
    assert.equal(held(f.player)?.getId(), id);
    assert.ok(f.player.getLocation().getX() > 3200);
  }
  async function finish(f) {
    await send(f, reply());
    h.ticks(f, 7);
    assert.equal(held(f.player).getId(), worn ? 21169 : 2556);
  }
  test(`${label} keeps five queued steps and accepts a reply after moving`, async t => {
    const f = actor(t, id, worn), p = f.player, queue = p.getMovementQueue();
    const sender = p.getPacketSender();
    h.tick(f); // Finish initial placement before queuing the route.
    queue.walkStep(5, 0);
    assert.equal(queue.size(), 5);
    // Process the click before the first movement tick.
    await send(f, worn ? lava : rub(id));
    assert.equal(queue.size(), 5);
    const prompt = h.MultiChatboxPrompt.getPending(p);
    assert.ok(prompt);
    h.ticks(f, 2);
    assert.ok(p.getLocation().getX() > 3222);
    assert.deepEqual(h.MultiChatboxPrompt.getPending(p), prompt);
    if (worn) assert.equal(sender.getVarbit(busy), 1);
    await send(f, reply());
    assert.ok(p.isTeleportingReturn());
    if (worn) assert.equal(sender.getVarbit(busy), 1);
    h.ticks(f, 7);
    const landing = worn ? new h.core.Location(3027, 3839, 0) : new h.core.Location(2440, 3090, 0);
    assert.ok(landing.equals(p.getLocation()));
    assert.equal(held(p).getId(), worn ? 21169 : 2556);
    assert.equal(sender.getVarbit(busy), 0);
  });

  for (const [name, interrupt] of Object.entries(interruptions)) {
    test(`${label} retires on ${name}`, async t => {
      const f = actor(t, id, worn), p = f.player;
      await open(f);
      await interrupt(p, f);
      h.tick(f);
      await stale(f);
      if (name === "new walk click") assert.equal(p.getPacketSender().getVarbit(busy), 0);
      if (name === "dialogue") assert.equal(h.shown(f)?.text, "Another talk.");
      if (name === "bank") assert.equal(p.getInterfaceId(), 12);
      if (name.includes("busy") || name === "bank") assert.equal(p.getPacketSender().getVarbit(busy), 1);
      if (name === "shutdown") { await open(f); await finish(f); }
    });
  }

  for (const kind of ["close", "remount", "creation", "modal 0", "modal 3", "main", "bot main"]) {
    test(`${label} yields to ${kind} before the guard tick`, async t => {
      const f = actor(t, id, worn), p = f.player, sender = p.getPacketSender();
      if (kind === "bot main") p.setPlayerBot(true);
      await open(f);
      if (kind === "close") sender.closeSubInterface(chat);
      if (kind === "remount") sender.sendSubInterface(chat, 219, 0);
      if (kind === "creation") sender.sendCreationMenu(new h.core.CreationMenu("Make?", [1985], { execute() {} }));
      if (kind.startsWith("modal")) sender.sendSubInterface(modal, 392, Number(kind.at(-1)));
      if (kind.endsWith("main")) sender.sendInterface(392);
      const replacement = sender.getSubInterfaceAt(chat), window = sender.getSubInterfaceAt(modal);
      await stale(f);
      if (kind.startsWith("modal")) assert.ok(window);
      if (kind.endsWith("main")) assert.equal(p.getInterfaceId(), 392);
      if (kind === "remount" || kind === "creation") assert.ok(replacement);
      if (kind === "remount" || kind === "creation" || kind === "close") assert.equal(sender.getSubInterfaceAt(chat), replacement);
      assert.equal(sender.getSubInterfaceAt(modal), window);
    });
  }

  for (const amount of [true, false]) for (const instant of [true, false]) {
    test(`${label} yields to ${instant ? "instant" : "held"} ${amount ? "amount" : "text"} then retries`, async t => {
      const f = actor(t, id, worn), p = f.player, sender = p.getPacketSender(), answers = [];
      await open(f);
      const action = { execute: value => answers.push(value) };
      if (amount) {
        p.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        p.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("Who?");
      }
      if (!instant) h.tick(f);
      await send(f, amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" });
      await stale(f);
      assert.deepEqual(answers, [amount ? 7 : "abc"]);
      await open(f);
      await finish(f);
    });
  }

  test(`${label} survives occupied Inventory after walking`, async t => {
    const f = actor(t, id, worn);
    await h.dispatch(f, walk);
    await open(f);
    await send(f, button(161, 62, 1));
    h.ticks(f, 2);
    assert.ok(f.player.getInventory().getItems()[0].getId() > 0);
    assert.ok(h.MultiChatboxPrompt.getPending(f.player));
    await finish(f);
  });

  for (const change of ["moved", "removed", "replaced", "changed"]) {
    test(`${label} cannot spend ${change} jewellery or its duplicate`, async t => {
      const f = actor(t, id, worn), p = f.player, item = held(p), inv = p.getInventory();
      inv.setItem(5, new h.core.Item(id, 1));
      await open(f);
      if (change === "changed") item.setId(worn ? 21169 : 2556);
      else if (change === "replaced") container(p).setItem(slot, new h.core.Item(id, 1));
      else if (!worn && change === "removed") await send(f, button(149, 0, 7, 0, id));
      else {
        container(p).setItem(slot, new h.core.Item(-1, 0));
        if (change === "moved") inv.setItem(4, item);
      }
      const before = held(p)?.getId();
      await send(f, reply());
      h.ticks(f, 7);
      assert.equal(p.getLocation().getX(), 3222);
      assert.equal(held(p)?.getId(), before);
      assert.equal(inv.getItems()[5].getId(), id);
      assert.equal(h.MultiChatboxPrompt.getPending(p), null);
    });
  }

  for (const kind of ["death", "spell", "tablet"]) {
    test(`${label} gives way to ${kind}`, async t => {
      const f = actor(t, id, worn), p = f.player;
      for (const rune of [8007, 563, 554, 556, 556, 556]) p.getInventory().add(new h.core.Item(rune, 1), false);
      p.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 99, false).setCurrentLevels(h.core.Skill.MAGIC, 99, false);
      await open(f);
      if (kind === "death") {
        p.setHitpoints(0);
        p.appendDeath();
      } else if (kind === "spell") {
        const widget = h.core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId;
        await send(f, button(widget >>> 16, widget & 65535, 1));
      } else await send(f, { type: "inventory_action", widgetId: 149 << 16, slot: 1, itemId: 8007, option: "Break" });
      await send(f, reply());
      h.ticks(f, 8);
      assert.equal(h.MultiChatboxPrompt.getPending(p), null);
      assert.notEqual(p.getLocation().getX(), 3222);
      if (kind !== "death") {
        assert.ok(Math.abs(p.getLocation().getX() - 3212) <= 5);
        assert.equal(held(p).getId(), id);
      }
    });
  }

  test(`${label} cannot outlive an unwatched modal that closed in the same turn`, async t => {
    const f = actor(t, id, worn), p = f.player;
    p.setPlayerBot(true);
    await open(f);
    const sender = p.getPacketSender(), opens = sender.getInterruptibleInterfaceOpens();
    sender.sendInterface(392);
    assert.equal(sender.getInterruptibleInterfaceOpens(), opens);
    p.setInterfaceId(-1);
    await stale(f);
  });

  test(`${label} leaves a replacement question usable`, async t => {
    const f = actor(t, id, worn), p = f.player, answers = [];
    await open(f);
    h.MultiChatboxPrompt.showPrompt("Other", p, "Another question?", ["Yes", () => answers.push(1), "No", () => answers.push(2)]);
    h.tick(f);
    assert.equal(h.MultiChatboxPrompt.getPending(p)?.title, "Another question?");
    await send(f, answer(1));
    assert.deepEqual(answers, [1]);
    assert.equal(held(p).getId(), id);
  });
}

for (const route of ["worn", "submenu", "Rub"]) {
  test(`Burning ${route} shows the level 41 warning and hands busy to the cast`, async t => {
    const f = actor(t, burning, route === "worn"), p = f.player, sender = p.getPacketSender();
    const session = p.getSession(), sendFrame = session.sendClientPacket.bind(session), frames = [];
    session.sendClientPacket = frame => { frames.push(frame); return sendFrame(frame); };
    const { encodeRunClientScript, encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
    if (route === "Rub") {
      await h.dispatch(f, rub(burning));
      await send(f, answer(3));
    } else await h.dispatch(f, route === "worn" ? lava : { ...rub(burning), subOpId: 3 });
    const script = encodeRunClientScript(58, ["That's in level 41 Wilderness!", "Okay, teleport to level 41 Wilderness.|Cancel."]);
    assert.equal(sender.getSubInterfaceAt(chat)?.groupId, 219);
    assert.equal(frames.filter(frame => frame.equals(script)).length, 1);
    const on = encodeVarbit(busy, 1), off = encodeVarbit(busy, 0);
    assert.ok(frames.some(frame => frame.equals(on)));
    h.ticks(f, 2);
    assert.equal(sender.getVarbit(busy), 1);
    await send(f, answer(1));
    assert.ok(p.isTeleportingReturn());
    const item = () => route === "worn" ? p.getEquipment().get(2) : p.getInventory().getItems()[0];
    for (let i = 0; i < 7 && item().getId() === burning; i++) {
      assert.equal(frames.some(frame => frame.equals(off)), false);
      h.tick(f);
    }
    assert.equal(item().getId(), 21169);
    assert.equal(frames.filter(frame => frame.equals(off)).length, 1);
    assert.equal(sender.getVarbit(busy), 0);
  });
}

for (const end of ["cancel", "refused", "logout", "shutdown", "replacement", "second click"]) {
  test(`Burning busy ends on ${end}`, async t => {
    const f = actor(t, burning, true), p = f.player, sender = p.getPacketSender();
    await h.dispatch(f, lava);
    assert.equal(sender.getVarbit(busy), 1);
    if (end === "refused") {
      p.getMovementQueue().setBlockMovement(true);
      await send(f, answer(1));
    } else if (end === "replacement") sender.sendSubInterface(chat, 219, 0);
    else if (end === "second click") {
      await send(f, lava);
      h.tick(f);
      assert.equal(sender.getVarbit(busy), 1);
      await send(f, answer(2));
    } else if (end === "cancel") await send(f, answer(2));
    else interruptions[end](p);
    h.ticks(f, 6);
    assert.equal(sender.getVarbit(busy), 0);
    assert.equal(p.getEquipment().get(2).getId(), burning);
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
  });
}

for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test(`Burning warning releases busy when ${type} takes over without writing it`, async t => {
    const f = actor(t, burning, true), p = f.player, sender = p.getPacketSender();
    await h.dispatch(f, lava);
    assert.equal(sender.getVarbit(busy), 1);
    const writes = sender.getBusyWrites();
    const landing = new h.core.Location(3223, 3218, 0);
    h.core.TeleportHandler.teleport(p, landing, h.core.TeleportType[type], false);
    await send(f, answer(1));
    h.ticks(f, 14);
    assert.ok(landing.equals(p.getLocation()));
    assert.equal(p.isTeleportingReturn(), false);
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
    assert.equal(p.getEquipment().get(h.core.Equipment.AMULET_SLOT).getId(), burning);
    assert.equal(sender.getVarbit(busy), 0);
    assert.equal(sender.getBusyWrites(), writes + 1);
  });
}

function chatFrames(player, fragment) {
  const frames = [], session = player.getSession(), sendFrame = session.sendClientPacket.bind(session);
  session.sendClientPacket = frame => {
    if (frame.includes(fragment)) frames.push(frame);
    return sendFrame(frame);
  };
  return frames;
}

test("Digsite Rub filters the necklace line and reports four uses on arrival", async t => {
  const f = actor(t, 11194), p = f.player;
  const frames = chatFrames(p, "You rub");
  const charges = chatFrames(p, "Your Digsite");
  await h.dispatch(f, { ...rub(11194), subOpId: 1 });
  assert.deepEqual(frames, [encodeChatMessage("game", "You rub the necklace...", "", "", -1, ChatType.SPAM)]);
  assert.deepEqual(charges, []);
  h.ticks(f, 7);
  assert.deepEqual(charges, [encodeChatMessage("game", "<col=7f007f>Your Digsite Pendant has four uses left.</col>")]);
  assert.equal(p.getInventory().getItems()[0].getId(), 11193);
});

for (const worn of [false, true]) {
  test(`Skills necklace last charge and empty feedback (${worn ? "worn" : "inventory"})`, async t => {
    const f = actor(t, 11111, worn), p = f.player;
    p.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("zeah_playerhasvisited"), 1);
    const frames = chatFrames(p, "skills necklace");
    const click = id => worn ? button(387, 17, 6) : { ...rub(id), subOpId: 6 };
    await h.dispatch(f, click(11111));
    assert.deepEqual(frames, []);
    h.ticks(f, 7);
    const held = worn ? p.getEquipment().get(2) : p.getInventory().getItems()[0];
    assert.equal(held.getId(), 11113);
    const last = encodeChatMessage("game", "<col=7f007f>You use your skills necklace's last charge.</col>");
    assert.deepEqual(frames, [last]);
    const starts = p.getTeleportStarts();
    await h.dispatch(f, click(11113));
    assert.deepEqual(frames, [last, encodeChatMessage("game", "You will need to recharge your skills necklace before you can use it again.")]);
    assert.equal(p.getTeleportStarts(), starts);
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
  });
}

async function batch(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

for (const [name, reply] of [
  ["resume", () => answer(1)],
  ["widget", () => button(219, 1, 1, 1)],
]) {
  test(`Digsite ignores a premature ${name} and keeps the menu usable`, async t => {
    const f = actor(t, 11194), p = f.player;
    h.tick(f);
    await batch(f, rub(11194), reply());
    h.tick(f);
    assert.equal(h.MultiChatboxPrompt.getPending(p)?.options[0], "Digsite");
    assert.equal(p.isTeleportingReturn(), false);
    await send(f, answer(1));
    h.ticks(f, 7);
    assert.equal(p.getInventory().getItems()[0].getId(), 11193, JSON.stringify(f.messages));
  });

  for (const [label, id, first, second] of [
    ["Skills", 11968, "Fishing Guild", ["Woodcutting Guild", "Farming Guild"]],
    ["Slayer", 11866, "Slayer Tower", ["Dark Beasts", "Wyrmscraig Cavern"]],
  ]) {
    test(`${label} More ignores a queued ${name} from page one`, async t => {
      const f = actor(t, id), p = f.player;
      p.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("zeah_playerhasvisited"), 1);
      const actions = h.core.CacheDefinitions.getItem(id).inventoryActions;
      const op = [2, 3, 4, 6, 7][actions.indexOf(label === "Skills" ? "Rub" : "Teleport")];
      await h.dispatch(f, button(149, 0, op, 0, id));
      const menu = () => h.MultiChatboxPrompt.getPending(p)?.options;
      assert.equal(menu()?.[0], first);
      assert.equal(menu()[4], "More...");
      await batch(f, answer(5), reply());
      assert.deepEqual(menu(), second);
      assert.equal(p.isTeleportingReturn(), false);
      await send(f, answer(1));
      h.ticks(f, 7);
      if (label === "Skills") assert.equal(p.getInventory().getItems()[0].getId(), 11970);
      else {
        assert.equal(h.shown(f)?.text, "You have not yet unlocked that destination.");
        assert.equal(p.getInventory().getItems()[0].getId(), id);
      }
    });
  }
}

test("an answer queued on Burning destinations cannot accept the warning", async t => {
  const f = actor(t, burning), p = f.player;
  await h.dispatch(f, rub(burning));
  await batch(f, answer(3), answer(1));
  assert.match(h.MultiChatboxPrompt.getPending(p)?.title, /level 41/);
  assert.equal(p.getPacketSender().getVarbit(busy), 1);
  assert.equal(p.isTeleportingReturn(), false);
  await send(f, answer(2));
  assert.equal(p.getPacketSender().getVarbit(busy), 0);
});

test("a queued jewellery reply cannot answer another plugin's question", async t => {
  const f = actor(t, 11194), p = f.player;
  await h.dispatch(f, rub(11194));
  await f.connection.dispatch([answer(1)]);
  let count = 0;
  h.MultiChatboxPrompt.showPrompt("Other", p, "Another question?", ["Yes", () => count++, "No", () => {}]);
  f.connection.processTurnPackets();
  h.tick(f);
  assert.equal(count, 0);
  assert.equal(h.MultiChatboxPrompt.getPending(p)?.title, "Another question?");
  await send(f, answer(1));
  assert.equal(count, 1);
});

test("World logout retires a Burning warning after deregistration", async t => {
  const f = actor(t, burning, true), p = f.player;
  await h.dispatch(f, lava);
  assert.equal(p.getPacketSender().getVarbit(busy), 1);
  h.core.World.getRemovePlayerQueue().push(p);
  h.core.World.process();
  assert.equal(p.isRegistered(), false);
  assert.equal(h.MultiChatboxPrompt.getPending(p), null);
  assert.equal(p.getPacketSender().getVarbit(busy), 0);
  assert.equal(p.getEquipment().get(2).getId(), burning);
});

test("a prayer button interrupts Digsite before a queued reply", async t => {
  const f = actor(t, 11194), p = f.player;
  await h.dispatch(f, rub(11194));
  assert.ok(h.MultiChatboxPrompt.getPending(p));
  await batch(f, button(541, 9, 1), answer(1));
  h.ticks(f, 7);
  assert.equal(h.MultiChatboxPrompt.getPending(p), null);
  assert.equal(p.getInventory().getItems()[0].getId(), 11194);
});

for (const block of ["Wilderness", "Tele Block"]) {
  test(`Digsite checks ${block} when accepting the menu`, async t => {
    const at = block === "Wilderness" ? [3100, 3750, 0] : [3100, 3540, 0];
    const f = h.actor(t, { at, items: [11194] }), p = f.player;
    await h.dispatch(f, rub(11194));
    assert.ok(h.MultiChatboxPrompt.getPending(p));
    p.setWildernessLevel(block === "Wilderness" ? 30 : 3);
    if (block === "Tele Block") p.getCombat().getTeleblockTimer().start(100);
    await send(f, answer(1));
    assert.equal(p.getTeleportStarts(), 0);
    assert.equal(p.getInventory().getItems()[0].getId(), 11194);
    const refusal = block === "Wilderness" ? /below level 20/i : /teleport block/i;
    assert.ok(f.messages.some(({ text }) => refusal.test(text)));
  });
}

const elementCharges = "ring-of-elements:charges";
const rubElements = () => button(149, 0, 4, 0, 26818);

test("with both plugins enabled only the ring retires its altar menu", async t => {
  const f = actor(t, 26818), p = f.player, sender = p.getPacketSender();
  p.setAttribute(elementCharges, 2);
  const show = t.mock.method(h.MultiChatboxPrompt, "showPrompt");
  await h.dispatch(f, rubElements());
  assert.equal(show.mock.callCount(), 1);
  assert.equal(show.mock.calls[0].arguments[0], "RingOfElements");
  const close = t.mock.method(sender, "closeChatboxFor"), writes = sender.getBusyWrites();
  p.getInventory().setItem(0, new h.core.Item(26818, 1));
  h.ticks(f, 2);
  assert.equal(close.mock.callCount(), 1);
  assert.equal(sender.getBusyWrites(), writes);
  assert.equal(h.MultiChatboxPrompt.getPending(p), null);
  assert.equal(p.getAttribute(elementCharges), 2);
});

for (const reason of ["replacement", "movement hold", "answered prompt", "main opened and closed"]) {
  test(`Ring of the elements expires after ${reason} and a fresh Rub spends the last charge`, async t => {
    const f = actor(t, 26818), p = f.player, inventory = p.getInventory();
    p.setAttribute(elementCharges, 1);
    await h.dispatch(f, rubElements());
    assert.equal(h.MultiChatboxPrompt.getPending(p)?.options[0], "Air Altar");
    if (reason === "replacement") inventory.setItem(0, new h.core.Item(26818, 1));
    if (reason === "movement hold") {
      runner.run({ player: p }, [{ wait: 3 }], { busyVarbit: false });
      h.ticks(f, 6);
    }
    if (reason === "answered prompt") {
      let value;
      p.setEnteredAmountAction({ execute: amount => { value = amount; } });
      p.getPacketSender().sendEnterAmountPrompt("Amount");
      await send(f, { type: "dialogue_amount", amount: 5 });
      assert.equal(value, 5);
    }
    if (reason === "main opened and closed") {
      p.setInterfaceId(12);
      p.setInterfaceId(-1);
    }
    await send(f, answer(1));
    h.ticks(f, 7);
    assert.equal(p.getAttribute(elementCharges), 1);
    assert.equal(p.getTeleportStarts(), 0);
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
    await h.dispatch(f, rubElements());
    await send(f, answer(1));
    h.ticks(f, 7);
    assert.equal(p.getAttribute(elementCharges), 0);
    assert.equal(inventory.getItems()[0].getId(), h.core.ItemIdentifiers.RING_OF_THE_ELEMENTS);
  });
}

test("Ring of the elements reads finite numbers and unsigned digit strings, floors positive counts and caps them at 10,000", async t => {
  const f = actor(t, 26818), p = f.player;
  const { getCharges } = require("../plugins/items/RingOfElements.plugin")._test;
  for (const [value, expected] of [["007", 7], [1.75, 1], [10001, 10000]]) {
    p.setAttribute(elementCharges, value);
    assert.equal(getCharges(p), expected);
  }
  for (const value of [{ toString: null }, [3], true, "4e2", "abc", -1, Infinity]) {
    p.setAttribute(elementCharges, value);
    assert.equal(getCharges(p), 0);
    await h.dispatch(f, rubElements());
    assert.equal(h.shown(f)?.text, "Your ring of the elements has no charges remaining.");
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
    await send(f, { type: "interface_close" });
  }
});

const drainStaleReply = require("./helpers/queued-teleport-reply.cjs");
const routes = [
  ["Dueling", 2554, rub(2554), "Arena"],
  ["Burning", burning, { ...rub(burning), subOpId: 3 }, "Okay,"],
  ["Elements", 26818, rubElements(), "Air Altar"],
  ["Wealth", 11980, rub(11980), "Grand Exchange"],
];

function cancelForce(p) {
  const { ForceMovementTask, ForceMovement, Location, TaskManager } = h.core;
  const task = new ForceMovementTask(p, 3, new ForceMovement(p.getLocation().clone(), new Location(1, 0), 0, 150, 1, 819));
  TaskManager.submit(task);
  task.stop();
  assert.ok(!p.getForceMovement());
}

async function offer(f, click, text) {
  h.tick(f);
  await send(f, click);
  const index = h.MultiChatboxPrompt.getPending(f.player)?.options.findIndex(option => option.includes(text));
  assert.ok(index >= 0, text);
  return answer(index + 1);
}

for (const [name, id, click, text] of routes) {
  for (const reason of ["same tick", "between passes", "leaving"]) {
    test(name + " ignores an interrupted answer: " + reason, async t => {
      const f = actor(t, id), p = f.player;
      p.setAttribute(elementCharges, 2);
      const reply = await offer(f, click, text);
      if (reason === "between passes") {
        h.core.TaskManager.submit(new h.core.CountdownTask({}, 1, () => cancelForce(p)));
        h.ticks(f, 2);
        assert.ok(p.getForceMovementGeneration() > 0);
      }
      await f.connection.dispatch([reply]);
      if (reason === "same tick") cancelForce(p);
      if (reason === "leaving") p.setRemovingNow();
      f.connection.processTurnPackets();
      assert.equal(p.getTeleportStarts(), 0);
      assert.equal(h.MultiChatboxPrompt.getPending(p), null);
      assert.equal(p.getPacketSender().getVarbit(busy), 0);
      assert.equal(p.getInventory().getItems()[0].getId(), id);
      assert.equal(p.getAttribute(elementCharges), 2);
      if (reason === "leaving") return;
      h.ticks(f, 2);
      await send(f, await offer(f, click, text));
      assert.equal(p.getTeleportStarts(), 1);
    });
  }

  for (const reply of [answer(1), button(219, 1, 1, 1)]) {
    test("Native replacement ignores " + reply.type + " from " + name, async t => {
      const f = actor(t, id), { player: p, connection: conn } = f;
      p.setAttribute(elementCharges, 2);
      await offer(f, click, text);
      await conn.dispatch([reply]);
      let selections = 0;
      const chain = new h.core.DialogueChainBuilder().add(new h.core.OptionDialogue(0, {
        executeOption() { selections++; },
      }, "Yes", "No"));
      p.getDialogueManager().startDialogues(chain, {});
      conn.processTurnPackets();
      assert.equal(selections, 0);
      await send(f, reply);
      assert.equal(selections, 1);
    });
  }

  test(name + " leaves stale group 219 replies to the prompt dispatcher", async t => {
    const f = actor(t, id), p = f.player;
    p.setAttribute(elementCharges, 2);
    const reply = await offer(f, click, text);
    await f.connection.dispatch([reply]);
    let selected = false;
    h.PM.createApi("Replacement").sendMultiChatboxPrompt(p, "New?", "Yes", () => { selected = true; }, "No", () => {});
    drainStaleReply(t, f.connection, 219);
    assert.equal(selected, false);
    await send(f, answer(1));
    assert.equal(selected, true);
  });
}

for (const [id, inventory, worn, slot] of [
  [2554, { ...rub(2554), subOpId: 1 }, button(387, 24, 2), 12],
  [burning, { ...rub(burning), subOpId: 3 }, lava, 2],
  [26818, { ...rubElements(), subOpId: 1 }, button(387, 24, 3), 12],
  [11980, { ...rub(11980), subOpId: 2 }, button(387, 24, 3), 12],
]) {
  for (const equipped of [false, true]) test(id + " ignores departing " + (equipped ? "worn" : "inventory") + " clicks", async t => {
    const f = h.actor(t, { at: [3222, 3218, 0], items: equipped ? [] : [id] }), p = f.player;
    if (equipped) p.getEquipment().setItem(slot, new h.core.Item(id, 1));
    p.setAttribute(elementCharges, 2);
    h.tick(f);
    await f.connection.dispatch([equipped ? worn : inventory]);
    p.setRemovingNow();
    f.connection.processTurnPackets();
    assert.equal(p.getTeleportStarts(), 0);
    assert.equal(h.MultiChatboxPrompt.getPending(p), null);
  });
}

async function stopCalledOff(t, beforeShutdown) {
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const exit = t.mock.method(process, "exit", () => {});
  const refused = t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  const error = console.error;
  const log = t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args);
  });
  try {
    await Server.gracefulShutdown("test", "exit", { beforeShutdown });
  } finally {
    log.mock.restore();
    refused.mock.restore();
    exit.mock.restore();
  }
  assert.deepEqual([refused.mock.callCount(), exit.mock.callCount(), Server.isShuttingDown()], [1, 0, false]);
}

test("a cancelled graceful shutdown retires jewellery and permits fresh choices", async t => {
  const pending = [];
  for (const [, id, click, text] of routes) {
    const f = actor(t, id);
    f.player.setAttribute(elementCharges, 2);
    pending.push({ f, click, text, reply: await offer(f, click, text) });
  }
  // A handler already running in the last turn can still answer before shutdown hooks run.
  let attempted = 0;
  await stopCalledOff(t, () => {
    for (const { f, reply } of pending) {
      h.MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, buttonId: reply.widgetId, slot: reply.childIndex });
      attempted++;
    }
  });
  assert.equal(attempted, pending.length);
  for (const { f, click, text, reply } of pending) {
    await send(f, reply);
    assert.equal(f.player.getTeleportStarts(), 0);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
    await send(f, await offer(f, click, text));
    assert.equal(f.player.getTeleportStarts(), 1);
  }
});
