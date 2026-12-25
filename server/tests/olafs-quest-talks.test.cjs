// Run after `yarn build`, from server/: node --test tests/olafs-quest-talks.test.cjs
// Olaf's Quest's talks, boxes and puzzles in the real world, by the clicks a client sends: what they say, and that each ends
// with nothing more said, given or opened once its player is taken away or something else has come over it.
// Recordings (https://rsprox.com/recordings/<id>/): OA 5c233a3a07df4e2fa5e7d38ec2bddf4c, OE e8d95320d9fb458fa9a45d11a81be8ae.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const World = require("./helpers/boss-world.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const [OLAF, VOLF, INGRID] = [4488, 4489, 4490];
const I = { LOGS: 11035, CRUDE: 11032, CRUDER: 11033, PLANKS: 11031, MAP: 11034, TINDERBOX: 590, BREAD: 2309, SHARK: 385, KEY: 11039, AXE: 1351, COINS: 995 };
const DELIVERED = "quest.olafs_quest.bits";
const FAR = [3222, 3218, 0];
const PIT = [2723, 3729, 0];
const WALL_BOX = /^This 'wall' has some disks/, GATE_BOX = /^This gate has several locks/;
let core;
const speakers = {};
const creationOpens = new WeakMap();
const quest = () => getRegisteredQuests().filter((entry) => entry.key === "olafs_quest").at(-1);

before(async () => {
  ({ core } = await World.start([PIT, [2748, 3734], [2707, 10147], [2725, 10168], FAR, [2670, 3662]], { questsDone: false }));
  PM.createApi("olaf-talks").onCustomEvent("interface:opened", ({ player, groupId }) => {
    if (groupId === 270) creationOpens.set(player, (creationOpens.get(player) ?? 0) + 1);
  });
  speakers[OLAF] = PM.spawnNpc({ id: OLAF, x: 2724, y: 3729, z: 0, wanderRadius: 0 });
  speakers[INGRID] = PM.spawnNpc({ id: INGRID, x: 2670, y: 3662, z: 0, wanderRadius: 0 });
  speakers[VOLF] = PM.spawnNpc({ id: VOLF, x: 2660, y: 3698, z: 0, wanderRadius: 0 });
  World.tick(2);
});
after(() => World.stop());

/** A player at `at` on `stage`; `lines` fills with every line and box shown, `heads` with the talking heads. */
function visitor(t, at, stage, items = []) {
  const p = World.player(t, at);
  PM.emitPlayerLogin({ player: p });
  p.getDialogueManager().reset();
  p.getPacketSender().sendInterfaceRemoval();
  p.setRunning(false);
  if (stage) quest().setStage(p, stage);
  for (const item of items) p.getInventory().adds(item, 1);
  p.heads = [];
  const sender = p.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { p.heads.push(animation); return animate(uid, animation); };
  return p;
}
const has = (p, id) => p.getInventory().getAmount(id);
const stage = (p) => quest().getStage(p);
const line = (p) => p.getDialogueManager().getCurrent()?.getText?.();
const chatbox = (p) => p.getPacketSender().getChatboxGroupId();
const options = (p) => core.MultiChatboxPrompt.getPending(p)?.options;
async function talk(p, id) {
  await World.send(p, { type: "npc_option", index: speakers[id].getIndex(), clickType: 1 });
  World.until(() => chatbox(p) >= 0, 12);
  assert.ok(chatbox(p) >= 0, "the talk opens");
}
const resume = async (p, ticks = 1) => {
  await World.send(p, { type: "dialogue_continue", widgetId: (chatbox(p) << 16) | 5, childIndex: -1 });
  World.tick(ticks);
};
/** The same click, answered on this very tick. */
async function resumeNow(p) {
  await World.send(p, { type: "dialogue_continue", widgetId: (chatbox(p) << 16) | 5, childIndex: -1 });
  p.client.processTurnPackets();
}
async function pick(p, words) {
  const index = options(p)?.indexOf(words) ?? -1;
  assert.ok(index >= 0, `${words}: ${JSON.stringify(options(p))}`);
  await World.send(p, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
  World.tick();
}
/** Continues until `words` show (or, without them, to the end), and returns what was said on the way. */
async function read(p, words = null) {
  const said = [];
  for (let i = 0; i < 40 && chatbox(p) >= 0 && !options(p); i++) {
    said.push(line(p));
    if (words && line(p) === words) return said;
    await resume(p);
  }
  if (words) assert.fail(`never said "${words}": ${JSON.stringify(said)}`);
  return said;
}
async function useOn(p, itemId, objectId, x, y) {
  await World.send(p, { type: "item_on_object", objectId, x, y, itemId, slot: p.getInventory().getSlotForItemId(itemId), widgetId: core.Inventory.INTERFACE_ID });
}
const clickLoc = (p, id, x, y) => World.send(p, { type: "object_option", id, x, y, clickType: 1 });
const press = (p, group, child) => World.click(p, group, child, -1);

// OA t1791-1849, t2218-2289, t2323-2330, t2114; the same words in OE.
test("the lines live spaces out are sent as live sends them, with their own heads", async (t) => {
  const start = visitor(t, PIT, 0);
  const trials = getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1);
  trials.setStage(start, 1 << 20);
  await talk(start, OLAF);
  let said = await read(start);
  assert.ok(said.includes("I've been sitting here ever since, trying to think of a way to make my family proud, and if you will help me... I think I have a way."), JSON.stringify(said));
  start.heads.length = 0;
  await pick(start, "Yes.");
  said = await read(start);
  assert.deepEqual([said.includes("... accident."), said.at(-1)], [true, "Yes... great eyes... they run in the family."]);
  assert.deepEqual([start.heads[said.indexOf("... accident.")], start.heads.at(-1)], [592, 592]);

  const cold = visitor(t, PIT, 30);
  await talk(cold, OLAF);
  assert.deepEqual(await read(cold), [
    "Olaf, are you all right?", "So... cold... need... fire.",
    "I delivered your carvings as you asked. Your family would like to see you again.", "Here, let me get you to the village before you freeze to death.",
    "I won't... go... anywhere. I don't... care if I... freeze.", "I'd rather... die... than suffer... the shame.",
    "Just get the... fire burning. Use... these.", "Well, at least give me the map like you promised!", "Too... cold... to... hear... whining.",
  ]);
  assert.deepEqual(cold.heads, [588, 588, 589, 589, 614, 614, 614, 614, 588]);

  const warm = visitor(t, PIT, 50, [I.BREAD]);
  await talk(warm, OLAF);
  assert.equal((await read(warm)).at(-1), "Well, okay... but could I have a little of that food first? I've had nothing but seaweed and biscuits for the past week.");
  warm.heads.length = 0;
  await pick(warm, "Alright, here, have some food. Now give me the map.");
  assert.deepEqual([line(warm), warm.heads], ["Alright, here, have some food. Now give me the map.", [588]]);

  const son = visitor(t, [2661, 3698, 0], 20, [I.CRUDER]);
  await talk(son, VOLF);
  assert.equal((await read(son)).at(-1), "Thanks! Enjoy your new... thing!");
});

// OA t2278-2282, OE t8130-8133: varp 994 goes from 30 to 40 with the player's own line.
test("the planks and stage 40 come with \"Well, at least give me the map like you promised!\", not with Olaf's line before it", async (t) => {
  const p = visitor(t, PIT, 30);
  await talk(p, OLAF);
  await read(p, "Just get the... fire burning. Use... these.");
  assert.deepEqual([stage(p), has(p, I.PLANKS)], [30, 0]);
  await resume(p);
  assert.deepEqual([line(p), stage(p), has(p, I.PLANKS)], ["Well, at least give me the map like you promised!", 40, 1]);
});

test("ours: Olaf asks after both presents in one talk, each as it stands", async (t) => {
  for (const [bits, items, answers] of [
    [0, [I.CRUDE, I.CRUDER], ["I don't know... I've still got it.", "I'll bet he will be... but I've still got it."]],
    [1, [I.CRUDER], ["She was very happy with it!", "I'll bet he will be... but I've still got it."]],
    [2, [I.CRUDE], ["I don't know... I've still got it.", "Yes, he was thrilled with it!"]],
  ]) {
    const p = visitor(t, PIT, 20, items);
    p.setAttribute(DELIVERED, bits);
    await talk(p, OLAF);
    const said = await read(p);
    for (const words of answers) assert.equal(said.filter((each) => each === words).length, 1, `${words}: ${JSON.stringify(said)}`);
  }
});

test("ours: a hand-over whose item has gone by then ends the talk with nothing given", async (t) => {
  const carve = visitor(t, PIT, 10, [I.LOGS]);
  await talk(carve, OLAF);
  await read(carve, "Olaf carves furiously.");
  carve.getInventory().deleteNumber(I.LOGS, 1);
  await resume(carve);
  assert.deepEqual([chatbox(carve), stage(carve), has(carve, I.CRUDE), has(carve, I.CRUDER)], [-1, 10, 0, 0]);

  for (const [id, at, item, words] of [[INGRID, [2670, 3661, 0], I.CRUDE, /^How wonderful!/], [VOLF, [2661, 3698, 0], I.CRUDER, /^Oh! That was fast!/]]) {
    const p = visitor(t, at, 20, [item]);
    await talk(p, id);
    for (let i = 0; i < 10 && !words.test(line(p) ?? ""); i++) await resume(p);
    assert.match(line(p), words);
    p.getInventory().deleteNumber(item, 1);
    await resume(p);
    assert.deepEqual([chatbox(p), Number(p.getAttribute(DELIVERED)) || 0, stage(p)], [-1, 0, 20]);
  }
});

/** The places the quest moves on or gives something: how to come to the box before, and what must not have changed after. */
const STEPS = [
  ["the start", PIT, 0, [], async (p) => {
    getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1).setStage(p, 1 << 20);
    await talk(p, OLAF); await read(p); await pick(p, "Yes."); await read(p, "Could you bring me some of that wood so I can work it?");
  }],
  ["the carvings", PIT, 10, [I.LOGS], async (p) => { await talk(p, OLAF); await read(p, "Olaf carves furiously."); }],
  ["Ingrid's carving", [2670, 3661, 0], 20, [I.CRUDE], async (p) => {
    await talk(p, INGRID);
    for (let i = 0; i < 10 && !/^How wonderful!/.test(line(p) ?? ""); i++) await resume(p);
  }],
  ["Volf's carving", [2661, 3698, 0], 20, [I.CRUDER], async (p) => {
    await talk(p, VOLF);
    for (let i = 0; i < 10 && !/^Oh! That was fast!/.test(line(p) ?? ""); i++) await resume(p);
  }],
  ["the planks", PIT, 30, [], async (p) => { await talk(p, OLAF); await read(p, "Just get the... fire burning. Use... these."); }],
  ["the food", PIT, 50, [I.BREAD], async (p) => {
    await talk(p, OLAF); await read(p); await pick(p, "Alright, here, have some food. Now give me the map.");
  }],
  ["the map", PIT, 50, [], async (p) => {
    await talk(p, OLAF); await read(p); await pick(p, "Not a chance."); await read(p, "That or bring me some food before I starve. Whichever.");
  }],
  ["the lost map", PIT, 60, [], async (p) => { await talk(p, OLAF); await read(p, "You lost the treasured map of Sven the Helmsman? How dare you!"); }],
  ["the wall's puzzle", [2707, 10147, 0], 70, [], async (p) => { await clickLoc(p, 23156, 2707, 10147); World.until(() => line(p), 5); assert.match(line(p), WALL_BOX); }],
  ["the gate's locks", [2725, 10168, 0], 70, [I.KEY], async (p) => { await clickLoc(p, 23216, 2725, 10168); World.until(() => line(p), 5); assert.match(line(p), GATE_BOX); }],
];
const state = (p) => JSON.stringify([stage(p), Number(p.getAttribute(DELIVERED)) || 0, p.getInventory().getItems().map((item) => item.getId()).filter((id) => id > 0), p.getInterfaceId()]);
const forced = (p) => core.TaskManager.submit(new core.ForceMovementTask(p, 4, new core.ForceMovement(p.getLocation().clone(), new core.Location(0, 1), 0, 120, 0, -1)));
const cast = (type) => (p) => core.TeleportHandler.teleport(p, new core.Location(3213, 3424, 0), core.TeleportType[type], false);
const die = (p) => { p.setHitpoints(0); p.appendDeath(); };

for (const [name, at, on, items, come] of STEPS) {
  test(`${name}: a Continue after a teleport, a forced move or a death does nothing, and one without them goes on`, async (t) => {
    for (const [how, leave] of [["moved", (p) => p.moveTo(new core.Location(...FAR))], ["cast away", cast("NORMAL")], ["forced", forced], ["dying", die]]) {
      const p = visitor(t, at, on, items);
      await come(p);
      const was = state(p);
      leave(p);
      // On the same tick, before any look at the chat. The dying take no clicks, so theirs is the chat's own step.
      if (how === "dying") p.getDialogueManager().advance();
      else await resumeNow(p);
      assert.deepEqual([state(p), chatbox(p), line(p)], [was, -1, undefined], how);
      World.tick(6);
      assert.equal(state(p).startsWith(was.slice(0, was.indexOf("["  , 1))), true, `${how}: later`);
    }
    const control = visitor(t, at, on, items);
    await come(control);
    const was = state(control);
    await resume(control);
    assert.notEqual(state(control), was, "the control goes on");
  });

  test(`${name}: another box, menu, prompt or window over it ends it and stays, on the same tick too`, async (t) => {
    const { StatementDialogue, ItemStatementDialogue, NpcDialogue, DialogueChainBuilder } = core;
    const over = {
      "a lone message box": (p) => StatementDialogue.send(p, "Something else."),
      "a lone item box": (p) => ItemStatementDialogue.send(p, I.BREAD, "Something else."),
      "a lone NPC box": (p) => new NpcDialogue(0, OLAF, "Something else.").send(p),
      "a menu": (p) => assert.ok(PM.createApi("olaf-talks").sendMultiChatboxPrompt(p, "Something else?", "One", () => {}, "Two", () => {})),
      "another dialogue": (p) => p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Something else."))),
    };
    for (const [what, open] of Object.entries(over)) for (const later of [0, 1]) {
      const p = visitor(t, at, on, items);
      await come(p);
      const was = state(p);
      open(p);
      const group = chatbox(p);
      World.tick(later);
      await resumeNow(p);
      if (!/menu/.test(what)) {
        assert.deepEqual([state(p), chatbox(p)], [was, -1], `${what}: its own Continue closes it`);
        continue;
      }
      assert.deepEqual([state(p), chatbox(p)], [was, group], `${what}, ${later} ticks later`);
      World.tick(3);
      assert.deepEqual([state(p), chatbox(p)], [was, group], `${what} stays`);
    }
  });
}

/** What a player has gained or lost, without the window they have up. */
const gains = (p) => JSON.stringify(JSON.parse(state(p)).slice(0, 3)) + (p.getAttribute("olafs-quest:wall") ?? 531);
/** Windows and prompts opened as features do: each returns whether it is still what it was. */
const COVERS = {
  "a creation menu": (p) => {
    const menu = new core.CreationMenu("What would you like to make?", [1511], { execute() {} }, {});
    p.getPacketSender().sendCreationMenu(menu);
    return () => creationOpens.get(p) === 1 && p.getCreationMenu() === menu && p.getPacketSender().getSubInterfaceAt((162 << 16) | 568)?.groupId === 270;
  },
  "a modal nobody named": (p) => {
    p.getPacketSender().sendSubInterface((161 << 16) | 16, 134, 0);
    return () => p.getPacketSender().getSubInterfaceAt((161 << 16) | 16)?.groupId === 134;
  },
  "an amount prompt": (p) => {
    const action = { execute() {} };
    p.getPacketSender().sendEnterAmountPrompt("How many?");
    p.setEnteredAmountAction(action);
    return () => p.getEnteredAmountAction() === action;
  },
  "a text prompt": (p) => {
    const action = { execute() {} };
    p.getPacketSender().sendEnterInputPrompt("Who?");
    p.setEnteredSyntaxAction(action);
    return () => p.getEnteredSyntaxAction() === action;
  },
  "the bank": (p) => {
    p.getBank(0).open();
    const bank = p.getInterfaceId();
    return () => bank >= 0 && p.getInterfaceId() === bank;
  },
};
const MENUS = [
  ["the start's menu", PIT, 0, [], async (p) => {
    getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1).setStage(p, 1 << 20);
    await talk(p, OLAF); await read(p);
  }],
  ["the food's menu", PIT, 50, [I.BREAD], async (p) => { await talk(p, OLAF); await read(p); }],
];
const LAST = ["the last line", PIT, 60, [I.MAP], async (p) => { await talk(p, OLAF); }];

for (const [name, at, on, items, come] of [...STEPS, ...MENUS, LAST]) {
  test(`${name}: a window, a creation menu or a prompt over it ends it and stays, answered on the same tick or later`, async (t) => {
    for (const [what, open] of Object.entries(COVERS)) for (const later of [0, 1]) {
      const p = visitor(t, at, on, items);
      await come(p);
      const was = gains(p);
      // What the client still shows is clicked: the box's Continue, or the menu's first option.
      const click = { type: "dialogue_continue", widgetId: options(p) ? core.MultiChatboxPrompt.OPTIONS_WIDGET_ID : (chatbox(p) << 16) | 5, childIndex: options(p) ? 1 : -1 };
      const up = open(p);
      World.tick(later);
      await World.send(p, click);
      p.client.processTurnPackets();
      const label = `${what}, ${later} ticks later`;
      const creation = what === "a creation menu";
      if (creation) assert.equal(creationOpens.get(p), 1, label);
      assert.deepEqual([up(), gains(p), line(p), options(p)], [true, was, undefined, undefined], label);
      if (!creation) assert.equal(chatbox(p), -1, label);
      World.tick(3);
      if (!creation) assert.equal(chatbox(p), -1, label);
      assert.deepEqual([up(), gains(p)], [true, was], `${label}: stays`);
    }
  });
}

test("ours: a prompt opened in the place of an older one ends the talk too", async (t) => {
  const p = visitor(t, PIT, 30);
  const older = { execute() {} }, newer = { execute() {} };
  p.setEnteredAmountAction(older); // armed before the talk, which it does not end
  PM.emitCustomEvent("npc-dialogue:start", { player: p, npc: speakers[OLAF], npcId: OLAF, handled: false });
  World.tick(2);
  assert.equal(line(p), "Olaf, are you all right?");
  p.setEnteredAmountAction(newer);
  await resumeNow(p);
  assert.deepEqual([chatbox(p), line(p), p.getEnteredAmountAction()], [-1, undefined, newer]);
});

test("ours: a menu answered on the tick its player is taken away closes no window", async (t) => {
  for (const [how, leave] of [["moved", (p) => p.moveTo(new core.Location(...FAR))], ["cast away", cast("TELE_TAB")], ["forced", forced]]) {
    const p = visitor(t, PIT, 50, [I.BREAD]);
    await talk(p, OLAF);
    await read(p);
    leave(p);
    const up = COVERS["a modal nobody named"](p);
    await World.send(p, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    p.client.processTurnPackets();
    assert.deepEqual([up(), line(p), has(p, I.BREAD)], [true, undefined, 1], how);
  }
});

/** The puzzles, open: how to come to them and the click that would go on. */
const puzzleCovers = {
  ...COVERS,
  ...Object.fromEntries([
    [217, (p) => new core.PlayerDialogue(0, "Something else.").send(p)],
    [231, (p) => new core.NpcDialogue(0, OLAF, "Something else.").send(p)],
    [229, (p) => core.StatementDialogue.send(p, "Something else.")],
    [193, (p) => core.ItemStatementDialogue.send(p, I.BREAD, "Something else.")],
    [219, (p) => PM.createApi("olaf-talks").sendMultiChatboxPrompt(p, "Something else?", "One", () => {}, "Two", () => {})],
  ].map(([id, show]) => [`chatbox ${id}`, (p) => {
    show(p);
    assert.equal(chatbox(p), id);
    return () => chatbox(p) === id && (id !== 219 || options(p)?.[0] === "One");
  }])),
};
const PUZZLES = [
  ["the wall", 253, [2707, 10147, 0], [], 23156, 2707, 10147, 8],
  ["the gate", 252, [2725, 10168, 0], [I.KEY], 23216, 2725, 10168, 10],
];
for (const [name, group, at, items, id, x, y, button] of PUZZLES) {
  const come = async (t) => {
    const p = visitor(t, at, 70, items);
    await clickLoc(p, id, x, y);
    World.until(() => line(p), 5);
    await resume(p);
    assert.equal(p.getInterfaceId(), group);
    return p;
  };
  test(`${name}'s puzzle: a window, a creation menu or a prompt over it ends it and stays, and the click under it does nothing`, async (t) => {
    for (const [what, open] of Object.entries(puzzleCovers)) for (const later of [0, 1]) {
      const p = await come(t);
      const was = gains(p), from = p.getLocation().clone();
      const up = open(p);
      World.tick(later);
      await press(p, group, button);
      p.client.processTurnPackets();
      World.tick(3);
      assert.deepEqual([up(), gains(p), p.getLocation().equals(from), p.getInterfaceId() === group], [true, was, true, false], `${what}, ${later} ticks later`);
      assert.notEqual(p.getPacketSender().getSubInterfaceAt((161 << 16) | 16)?.groupId, group, `${what}: the puzzle's window is gone`);
    }
  });
}

test("ours: a lever still moving when a window comes over the wall turns nothing", async (t) => {
  for (const [what, open] of Object.entries(puzzleCovers)) {
    const p = visitor(t, [2707, 10147, 0], 70);
    await clickLoc(p, 23156, 2707, 10147);
    World.until(() => line(p), 5);
    await resume(p);
    await press(p, 253, 8);
    p.client.processTurnPackets();
    const up = open(p);
    World.tick(3);
    assert.deepEqual([up(), p.getAttribute("olafs-quest:wall") ?? 531], [true, 531], what);
  }
});

test("ours: Ingrid and Volf without their carving are as before the quest, and the quest leaves their talk alone", async (t) => {
  for (const [id, at, item, own] of [[INGRID, [2670, 3661, 0], I.CRUDE, "Good afternoon! How do you like our village?"], [VOLF, [2661, 3698, 0], I.CRUDER, "Hello there. Enjoying the view?"]]) {
    const p = visitor(t, at, 20);
    getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1).setStage(p, 1 << 20);
    await talk(p, id);
    const said = await read(p);
    assert.ok(said.includes(own) && !said.some((each) => /^Hello again!/.test(each)), JSON.stringify(said));
    const giver = visitor(t, at, 20, [item]);
    await talk(giver, id);
    assert.match(line(giver), /^(Excuse me, but are you Ingrid|Volf\? Son of Olaf)/);
  }
});

test("ours: the last line, continued after a teleport with the bank open, closes neither", async (t) => {
  const p = visitor(t, PIT, 60, [I.MAP]);
  await talk(p, OLAF);
  assert.match(line(p), /^Hey! I'm trying to carve/);
  p.moveTo(new core.Location(...FAR));
  p.getBank(0).open();
  const bank = p.getInterfaceId();
  if (chatbox(p) >= 0) await resumeNow(p);
  World.tick(3);
  assert.deepEqual([p.getInterfaceId(), chatbox(p)], [bank, -1]);
});

test("ours: a puzzle left behind by a teleport turns nothing and takes no key", async (t) => {
  const wall = visitor(t, [2707, 10147, 0], 70);
  await clickLoc(wall, 23156, 2707, 10147);
  World.until(() => line(wall), 5);
  await resume(wall);
  assert.equal(wall.getInterfaceId(), 253);
  // Pulled as they go: the disks would turn a tick later.
  await press(wall, 253, 8);
  World.tick();
  wall.moveTo(new core.Location(...FAR));
  World.tick(3);
  assert.deepEqual([wall.getAttribute("olafs-quest:wall") ?? 531, wall.getInterfaceId()], [531, -1], "3, 2, 1, 2 as they were");
  await press(wall, 253, 9);
  World.tick(3);
  assert.equal(wall.getAttribute("olafs-quest:wall") ?? 531, 531);

  const gate = visitor(t, [2725, 10168, 0], 70, [I.KEY]);
  await clickLoc(gate, 23216, 2725, 10168);
  World.until(() => line(gate), 5);
  await resume(gate);
  assert.equal(gate.getInterfaceId(), 252);
  gate.moveTo(new core.Location(...FAR));
  await press(gate, 252, 10);
  World.tick(3);
  assert.deepEqual([has(gate, I.KEY), gate.getLocation().getX(), gate.getInterfaceId()], [1, FAR[0], -1]);
});

// OE t8145-8149: the player walks up, and the planks go two ticks after the last step.
test("the fire: planks used from a few tiles off go in two ticks after the last step, and a boost that runs out leaves them unlit", async (t) => {
  const p = visitor(t, [2723, 3732, 0], 40, [I.PLANKS, I.TINDERBOX]);
  const skills = p.getSkillManager();
  skills.setMaxLevel(core.Skill.FIREMAKING, 39); skills.setCurrentLevel(core.Skill.FIREMAKING, 40, false);
  await useOn(p, I.PLANKS, 14172, 2724, 3728);
  let last = 0, ticks = 0, tile = p.getLocation().clone();
  for (; ticks < 15 && has(p, I.PLANKS); ticks++) {
    World.tick();
    if (!tile.equals(p.getLocation())) { last = ticks; tile = p.getLocation().clone(); }
  }
  assert.equal(ticks - 1 - last, 2, "two ticks after the last step");
  skills.setCurrentLevel(core.Skill.FIREMAKING, 39, false);
  World.tick(3);
  assert.deepEqual([stage(p), has(p, I.PLANKS), p.messages.at(-1)], [40, 1, "You need a Firemaking level of 40 to light this fire."]);
  skills.setCurrentLevel(core.Skill.FIREMAKING, 40, false);
  await useOn(p, I.PLANKS, 14172, 2724, 3728);
  World.tick(4);
  assert.deepEqual([stage(p), has(p, I.PLANKS), line(p)], [50, 0, "You managed to get the fire going!"]);
});

test("the windswept tree: a boost that runs out, or a teleport, brings no logs; after the quest the Wiki's line", async (t) => {
  for (const [spoil, says] of [
    [(p) => p.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 49, false), "You need a Woodcutting level of 50 to chop this tree."],
    [(p) => p.moveTo(new core.Location(...FAR)), null],
  ]) {
    const p = visitor(t, [2748, 3732, 0], 10, [I.AXE]);
    p.getSkillManager().setMaxLevel(core.Skill.WOODCUTTING, 49); p.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 50, false);
    await clickLoc(p, 18137, 2748, 3734);
    assert.ok(World.until(() => p.messages.includes("You swing your axe at the tree."), 8));
    spoil(p);
    World.tick(6);
    assert.equal(has(p, I.LOGS), 0);
    if (says) assert.equal(p.messages.at(-1), says);
  }
  const done = visitor(t, [2748, 3732, 0], 80, [I.AXE]);
  await clickLoc(done, 18137, 2748, 3734);
  World.tick(8);
  assert.deepEqual([done.messages.at(-1), has(done, I.LOGS)], ["Olaf Hradson has all the logs he needs for now.", 0]);
});

// 8178bcaa8c4b4d9f9894032732487ada t3598: between the Trials and this quest.
test("Volf's greeting before the quest has its recorded head", async (t) => {
  const p = visitor(t, [2661, 3698, 0], 0);
  getRegisteredQuests().filter((entry) => entry.key === "fremennik_trials").at(-1).setStage(p, 1 << 20);
  await talk(p, VOLF);
  assert.deepEqual([line(p), p.heads.at(-1)], ["Hello there. Enjoying the view?", 588]);
});

test("the fire takes the planks that were used on it, from their own slot, and a teleport's cast stops it", async (t) => {
  const pack = (p) => p.getInventory().getItems().slice(0, 4).map((item) => item.getId());
  const use = (p, slot) => World.send(p, { type: "item_on_object", objectId: 14172, x: 2724, y: 3728, itemId: I.PLANKS, slot, widgetId: core.Inventory.INTERFACE_ID });
  const lighter = (items) => {
    const p = visitor(t, [2723, 3728, 0], 40, items);
    p.getSkillManager().setCurrentLevel(core.Skill.FIREMAKING, 40, false);
    return p;
  };
  const p = lighter([I.PLANKS, I.TINDERBOX, I.PLANKS]);
  await use(p, 2);
  World.tick(4);
  assert.deepEqual([stage(p), pack(p)], [50, [I.PLANKS, I.TINDERBOX, -1, -1]]);
  for (const type of ["NORMAL", "TELE_TAB"]) {
    const gone = lighter([I.PLANKS, I.TINDERBOX]);
    await use(gone, 0);
    World.tick(1);
    assert.equal(has(gone, I.PLANKS), 0);
    cast(type)(gone);
    World.tick(2);
    assert.deepEqual([stage(gone), gone.getMovementQueue().getMobility().canMove()], [40, false], type);
    World.tick(8);
    assert.deepEqual([stage(gone), gone.getMovementQueue().getMobility().canMove()], [40, true], type);
  }
});

// rsprox.net 711 t8156-8164: the last step at t8162, the line at t8164.
test("the windswept tree after the quest: its line two ticks after the last step, with no swing, sound or logs", async (t) => {
  const p = visitor(t, [2748, 3729, 0], 80, [I.AXE]);
  const LINE = "Olaf Hradson has all the logs he needs for now.";
  const sounds = [], swings = [];
  const sound = p.getPacketSender().sendSoundEffect.bind(p.getPacketSender()), animate = p.performAnimation.bind(p);
  p.getPacketSender().sendSoundEffect = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  p.performAnimation = (animation) => { swings.push(animation.getId()); return animate(animation); };
  await clickLoc(p, 18137, 2748, 3734);
  let last = 0, said = null, tile = p.getLocation().clone();
  for (let now = 1; now < 15 && said === null; now++) {
    World.tick();
    if (!tile.equals(p.getLocation())) { last = now; tile = p.getLocation().clone(); }
    if (p.messages.includes(LINE)) said = now;
  }
  assert.ok(last > 0, "they walked up");
  assert.equal(said, last + 2);
  World.tick(6);
  assert.deepEqual([p.messages.filter((text) => text === LINE).length, sounds, swings, has(p, I.LOGS)], [1, [], [], 0]);
});
