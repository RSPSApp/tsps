// Run after `yarn build`: node --test tests/fairytale-ii-talks.test.cjs
//
// Every chatbox of Fairytale II, and what ends it: a player taken out of it, another's box in its place, a window over it. Ours:
// no recording has one cut short.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, answerPrompt, ATTR, CERTIFICATE, LEFT, OTHERS, WINDOWS, setup, watchHooks, enter, npc, talkTo, bringUp, until, ticksUntil, id, count, varbit, of, at } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

const HAND_OVER = "You hand fairy Nuff the Queen's enchanted secateurs.";
const LAMP = "The Fairy Queen gives you an XP lamp.";
const FRAME = [2389, 4471];

/** Every kind of chatbox of the quest: where the player is, how it comes up, and the words that are up then. */
const BOXES = {
  "Martin's first talk, last line": { place: "martin", open: talkTo("MARTIN_THE_MASTER_GARDENER", "martin"), picks: ["Ask about the quest."], shows: "Great! I'll see you soon then." },
  "Martin's offer": { place: "martin", stage: 10, open: talkTo("MARTIN_THE_MASTER_GARDENER", "martin"), picks: ["Ask about the quest."], shows: "Yes.|No.", pick: "Yes." },
  "the Godfather's menu": { place: "godfather", stage: 30, attributes: CERTIFICATE, items: ["NUFFS_CERTIFICATE"], open: talkTo("FAIRY_GODFATHER_2", "godfather"), shows: "Show the Godfather the Certificate!", pick: "Show the Godfather the Certificate!" },
  "the Godfather's leave": { place: "godfather", stage: 30, attributes: CERTIFICATE, open: talkTo("FAIRY_GODFATHER_2", "godfather"), picks: ["Where is the Fairy Queen?", "Where could she have been taken to?", "Yes, okay."], shows: "Yes, okay." },
  "the chef's box": { place: "chef", stage: 30, attributes: CERTIFICATE, items: ["NUFFS_CERTIFICATE"], open: (f) => show(f, "FAIRY_CHEF", "chef"), shows: "Do you know what these strange marks mean?" },
  "Fairy Nuff's welcome": { place: "nuff", stage: 40, open: talkTo("FAIRY_NUFF", "nuff"), shows: "So what should we do about it" },
  "Fairy Nuff's task": { place: "nuff", stage: 45, open: talkTo("FAIRY_NUFF", "nuff"), shows: "The first thing we have to do is wake up" },
  "the hand-over": { place: "nuff", stage: 60, items: ["QUEENS_SECATEURS_2"], open: talkTo("FAIRY_NUFF", "nuff"), shows: HAND_OVER },
  "the recipe's last line": { place: "nuff", stage: 60, items: ["QUEENS_SECATEURS_2"], open: talkTo("FAIRY_NUFF", "nuff"), shows: "only way onto or off of their world", from: 65 },
  "the Queen's thanks": { place: "queen", stage: 80, attributes: { [ATTR.woke]: 1 }, open: talkTo("FAIRY_QUEEN_2", "queen"), shows: "please accept this magic" },
  "the certificate's box": { place: "room", stage: 30, open: (f) => h.clickObject(f, 16315, FRAME), shows: "You pick up Fairy Nuff's certificate" },
};
async function show(f, name, place) {
  const target = f.npc ??= npc(f, name, place);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: target.getIndex(), itemId: id("NUFFS_CERTIFICATE"),
    slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === id("NUFFS_CERTIFICATE")), widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  ticksUntil(f, () => h.shown(f), "the box");
}
const ITEMS = ["NUFFS_CERTIFICATE", "QUEENS_SECATEURS_2", "ANTIQUE_LAMP_2"];
const state = (f) => [h.stage(f), varbit(f, 1808), varbit(f, 2329), varbit(f, 2337), ...ITEMS.map((item) => count(f, item)), f.player.getSkillManager().getExperience(core.Skill.HERBLORE)];
const goOn = (f, box) => (h.shown(f)?.who === "menu" && box.pick ? h.choose(f, box.pick) : h.continueLine(f));

for (const [name, box] of Object.entries(BOXES)) {
  test(`${name}: continued by a player taken out of it, it goes on to nothing`, async (t) => {
    for (const [how, leave] of Object.entries(LEFT)) {
      const f = await bringUp(t, box);
      const was = state(f), said = f.said.length;
      leave(f);
      if (how === "in a forced move") core.TaskManager.process();
      if (box.pick) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID,
        childIndex: name === "Martin's offer" ? 1 : 3 }], true);
      else await goOn(f, box);
      h.ticks(f, 12);
      assert.deepEqual(state(f), was, how);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text), [], `${how}: nothing more is said`);
    }
  });
}

for (const [name, box] of Object.entries(BOXES)) {
  test(`${name}: another box over it is left alone, continued in the same turn or later`, async (t) => {
    for (const [other, open] of Object.entries(OTHERS)) for (const wait of [0, 2]) {
      const f = await bringUp(t, box);
      const was = state(f), what = `${other}, ${wait} ticks on`;
      open(f);
      const group = f.player.getPacketSender().getChatboxGroupId(), said = f.said.length;
      h.ticks(f, wait);
      if (wait) assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, `${what}: still up`);
      await h.continueLine(f);
      h.ticks(f, 12);
      assert.deepEqual(state(f), was, what);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text).filter((text) => text !== "Something else."), [], `${what}: nothing of the talk comes after`);
    }
  });
}

for (const [name, box] of Object.entries(BOXES)) {
  test(`${name}: a window opened over it ends it and stays open, continued in the same turn or later`, async (t) => {
    for (const [window, [open, up]] of Object.entries(WINDOWS)) for (const wait of [0, 2]) {
      const f = await bringUp(t, box);
      const was = state(f), said = f.said.length, menu = h.shown(f)?.who === "menu", what = `${window}, ${wait} ticks on`;
      const group = f.player.getPacketSender().getChatboxGroupId();
      open(f);
      if (window === "a main modal") assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: over as it opens`);
      let menus = 0;
      const send = f.player.getPacketSender().sendCreationMenu.bind(f.player.getPacketSender());
      f.player.getPacketSender().sendCreationMenu = (...args) => { menus++; return send(...args); };
      h.ticks(f, wait);
      if (wait) assert.deepEqual([up(f), f.player.getDialogueManager().isActive(), h.MultiChatboxPrompt.getPending(f.player)], [true, false, null], `${what}: the talk is over`);
      await f.connection.dispatch([menu ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }
        : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 }], true);
      h.ticks(f, 12);
      assert.deepEqual([state(f), f.said.slice(said).map(({ text }) => text)], [was, []], `${what}: nothing of the talk goes on`);
      assert.equal(menus, 0, `${what}: no second make menu`);
      assert.equal(up(f), true, `${what}: it stays open`);
    }
  });
}

test("a certificate put away after the Godfather's menu came up is not shown", async (t) => {
  const f = await bringUp(t, BOXES["the Godfather's menu"]);
  await h.choose(f, "Show the Godfather the Certificate!");
  f.player.getInventory().deleteNumber(id("NUFFS_CERTIFICATE"), 1);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
});

test("the hand-over without the secateurs any more: no 65, and the talk is over", async (t) => {
  const f = await bringUp(t, BOXES["the hand-over"]);
  f.player.getInventory().deleteNumber(id("QUEENS_SECATEURS_2"), 1);
  await h.continueLine(f);
  h.ticks(f, 10);
  assert.deepEqual([h.stage(f), h.shown(f)], [60, null]);
});

test("the contract scroll: the talk waits on it, and one moved, teleported or walked off it gets no leave", async (t) => {
  const open = async () => {
    const f = enter(t, { place: "godfather", stage: 30, attributes: { ...CERTIFICATE, [ATTR.denied]: 1 } });
    await h.talk(f, npc(f, "FAIRY_GODFATHER_2", "godfather"));
    await until(f, "Oh, okay then.");
    await h.choose(f, "Oh, okay then.");
    await until(f, "Good, I knew-a you would");
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.equal(f.player.getInterfaceId(), 427);
    return f;
  };
  for (const kind of ["amount", "text"]) {
    const f = await open();
    await answerPrompt(f, kind);
    assert.notEqual(f.player.getInterfaceId(), 427);
    h.ticks(f, 5);
    assert.deepEqual([h.stage(f), h.shown(f)], [30, null]);
  }
  const read = await open();
  h.ticks(read, 6);
  assert.equal(h.shown(read), null, "it waits");
  read.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(read, 2);
  assert.ok(h.shown(read).text.startsWith("I'm not signing this!"));
  for (const how of ["moved away", "moved to the same tile", "in a teleport", "dead"]) {
    const f = await open();
    LEFT[how](f);
    h.ticks(f, 3);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 6);
    assert.deepEqual([h.stage(f), h.shown(f)], [30, null], how);
  }
  const f = await open();
  f.player.getPacketSender().sendInterfaceRemoval();
  OTHERS["another's statement"](f);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), h.shown(f).text], [30, "Something else."], "another's chat as it closes stays");
});

test("the certificate: one mesbox line in the chat, no second message (31ae t9764-9766)", async (t) => {
  const f = await bringUp(t, BOXES["the certificate's box"]);
  const lines = f.messages.filter(({ text }) => text.startsWith("You pick up Fairy Nuff's certificate"));
  assert.deepEqual(lines.map(({ type }) => type), [core.ChatType.MESBOX]);
  assert.equal(varbit(f, 2327), 2);
});

test("a lost certificate: the right shelf's copy, but none for one kept in the bank or in a grave", async (t) => {
  const search = async (f) => {
    await h.clickObject(f, 16218, [2389, 4470]);
    return h.shown(f)?.text;
  };
  const lost = enter(t, { place: "room", stage: 30, attributes: CERTIFICATE });
  assert.equal(await search(lost), "Hidden inside a vial you find a copy of Fairy Nuff's certificate.");
  assert.equal(count(lost, "NUFFS_CERTIFICATE"), 1);
  const banked = enter(t, { place: "room", stage: 30, attributes: CERTIFICATE });
  banked.player.getBank(0).add(new core.Item(id("NUFFS_CERTIFICATE"), 1), false);
  assert.equal(await search(banked), "You don't find anything useful, just some glass from a broken vial.");

  const dead = enter(t, { place: "goraks", stage: 70, attributes: CERTIFICATE, items: ["NUFFS_CERTIFICATE"] });
  for (const kept of ["ABYSSAL_WHIP", "DRAGON_CHAINBODY", "DRAGON_BOOTS", "ABYSSAL_WHIP"]) dead.player.getInventory().add(new core.Item(id(kept), 1), false);
  dead.player.setHitpoints(0);
  dead.player.appendDeath();
  ticksUntil(dead, () => !dead.player.isDyingReturn() && dead.player.getHitpoints() > 0, "the respawn");
  assert.equal(count(dead, "NUFFS_CERTIFICATE"), 0, "lost in the death");
  const { ownsAnywhere } = require("../plugins/quests/OwnedItems.Quests");
  assert.equal(ownsAnywhere(h.PM.pluginApis?.get?.("Quests") ?? { core, emitCustomEvent: h.PM.emitCustomEvent.bind(h.PM), getItemOnGroundManager: () => core.ItemOnGroundManager }, dead.player, id("NUFFS_CERTIFICATE")), true, "it is in the grave");
  dead.player.moveTo(new core.Location(2388, 4471, 0));
  h.ticks(dead, 2);
  assert.equal(await search(dead), "You don't find anything useful, just some glass from a broken vial.");
});

test("a full pack at the lamp: she keeps it, no completion, and it is there when there is room", async (t) => {
  const f = enter(t, { place: "queen", stage: 80, attributes: { [ATTR.woke]: 1 } });
  for (let i = 0; i < 28; i++) f.player.getInventory().add(new core.Item(id("CHEESE"), 1), false);
  const queen = npc(f, "FAIRY_QUEEN_2", "queen");
  const said = await h.converse(f, async () => { await h.talk(f, queen); });
  assert.deepEqual(said.slice(-2), ["PLAYER: Thanks, but I don't have any space to carry it.", "Fairy Queen: That's alright, come back and get it when you can."]);
  assert.equal(h.stage(f), 80);
  f.player.getInventory().deleteNumber(id("CHEESE"), 1);
  f.varbits.length = 0;
  await h.talk(f, queen);
  await until(f, LAMP);
  assert.deepEqual([h.stage(f), count(f, "ANTIQUE_LAMP_2")], [90, 1]);
  assert.deepEqual(f.varbits.map(([, key, value]) => [key, value]).filter(([key]) => [2326, 2335].includes(key)), [[2326, 90], [2335, 1]], "babf t28212");
});

test("after the quest, and before it, the talks are not the quest's to play", async (t) => {
  for (const [name, place, stage] of [["FAIRY_GODFATHER_2", "godfather", 90], ["CO_ORDINATOR", "coordinator", 20], ["CO_ORDINATOR", "coordinator", 90], ["MARTIN_THE_MASTER_GARDENER", "martin", 90], ["FAIRY_CHEF", "chef", 30]]) {
    const f = enter(t, { place, stage });
    await h.talk(f, npc(f, name, place));
    assert.ok(h.shown(f), `${name} at ${stage} answers`);
    assert.equal(f.player.getDialogueManager().getOwner() ?? f.player.getPacketSender().getChatboxOwner() ?? null, null, `${name} at ${stage}: NpcDialogues' own talk`);
  }
});

for (const kind of ["amount", "text"]) {
  test(kind + " answered before the next tick ends a line, a menu and an item box", async (t) => {
    for (const name of ["Martin's first talk, last line", "Martin's offer", "the hand-over", "the certificate's box"]) {
      const f = await bringUp(t, BOXES[name]), sender = f.player.getPacketSender(), group = sender.getChatboxGroupId();
      const was = state(f), said = f.said.length;
      await answerPrompt(f, kind, { type: "dialogue_continue", widgetId: group === 219 ? h.MultiChatboxPrompt.OPTIONS_WIDGET_ID
        : (group << 16) | (group === 231 ? 5 : 0), childIndex: group === 219 ? 1 : -1 });
      assert.equal(sender.getChatboxGroupId(), -1);
      h.ticks(f, 10);
      assert.deepEqual([state(f), f.said.length], [was, said], name);
    }
  });
}

test("a prompt answered without a packet still ends the line between ticks", async (t) => {
  const f = await bringUp(t, BOXES["Martin's first talk, last line"]);
  WINDOWS["an amount prompt"][0](f);
  f.player.getEnteredAmountAction().execute(7);
  f.player.setEnteredAmountAction(null);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), h.shown(f)], [0, null]);
});

test("selecting the first creation option releases the covered talk on input or the next tick", async (t) => {
  for (const immediate of [false, true]) {
    const f = await bringUp(t, BOXES["Martin's first talk, last line"]), sender = f.player.getPacketSender(), made = [];
    sender.sendCreationMenu(new core.CreationMenu("What would you like to make?", [id("CHEESE")], {
      execute: (item, amount) => made.push([item, amount]),
    }));
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 }], true);
    assert.deepEqual(made, [[id("CHEESE"), 1]]);
    assert.equal(sender.isSubInterfaceOpen(270), false);
    if (immediate) await f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }], true);
    else h.tick(f);
    assert.deepEqual([sender.getChatboxGroupId(), sender.getChatboxOwner(), sender.hasModalInterface(), h.stage(f)], [-1, undefined, false, 0]);
    await h.talk(f, f.npc);
    assert.ok(h.shown(f), "another quest talk can open");
  }
});

test("the lamp announcement waits for a free screen", async (t) => {
  for (const [name, [open, up]] of Object.entries({
    ...WINDOWS,
    equipment: [(f) => f.player.getPacketSender().setBusyModal(true).sendSubInterface((161 << 16) | 16, 84, 0),
      (f) => f.player.getPacketSender().isSubInterfaceOpen(84)],
    message: [OTHERS["a lone message box"], (f) => f.player.getPacketSender().getChatboxGroupId() === 229],
    tablet: [LEFT["in a tablet's teleport"], (f) => f.player.isTeleportingReturn()],
    spell: [LEFT["in a teleport"], (f) => f.player.isTeleportingReturn()],
  })) {
    const f = await bringUp(t, { ...BOXES["the Queen's thanks"], shows: LAMP });
    const pending = () => f.player.getAttribute("quest.fairytale-ii-cure-a-queen:announce-pending");
    assert.equal(pending(), 1);
    open(f);
    h.ticks(f, ["spell", "tablet"].includes(name) ? 1 : 3);
    assert.deepEqual([up(f), pending(), f.player.getPacketSender().isSubInterfaceOpen(153)], [true, 1, false], name);
  }
});
