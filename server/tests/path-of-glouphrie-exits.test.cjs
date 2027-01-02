"use strict";

/**
 * The Path of Glouphrie: every talk, question and box, left in every way there is. Each is opened just before the
 * Continue or the "Yes." that would move the quest on, give or take something. Real packets, a real death, real teleports, every plugin.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const x = require("./helpers/enakhras-lament-exits.cjs");

const { h, send, each } = x;
const BITS = "quest.the_path_of_glouphrie.bits", REDEEMED = "quest.the_path_of_glouphrie.redeemed_lamps", LAMPS = "quest.the_path_of_glouphrie.lamps";
const TREE = 49598, BOWL = 49910, SEED = 28575, CHIME = 28577, STRONGROOM_KEY = 28574, SLAYER_LAMP = 28588;
const MONOLITHS = "the-path-of-glouphrie:monoliths", PUSHED = JSON.stringify([[2788, 4246], [2787, 4254], [2789, 4253], [2787, 4256], [2791, 4256]]);
const NEEDS = ["the_eyes_of_glouphrie", "waterfall_quest", "tree_gnome_village", "tree_gnome_stronghold"];
const BY_NPC = [2541, 3168, 0], BY_TREE = [2340, 3109, 0], BY_BOWL = [2793, 4255, 0], HOUSE = [2677, 3086, 1], BY_GATE = [2782, 4255, 0], BY_DOOR = [1520, 4319, 1];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2541, 3169], [2339, 3111], [2793, 4255], [2677, 3086], [1520, 4319], [1392, 4383], [3222, 3218], [3213, 3424]], { definitions: true }));
after(() => h.teardown());

const plain = (text) => text?.replace(/<[^>]+>/g, "") ?? "";
const DEVICE = "I need your help with a device.";
/** Goes on, "Yes." and the device's or the gnome's question at each menu, until a line starts with `line`. */
async function upTo(f, line) {
  for (let i = 0; i < 400; i++) {
    const shown = h.shown(f);
    if (!shown) { h.tick(f); continue; }
    if (line === DEVICE && shown.who === "menu") {
      assert.equal(group(f), 219);
      const { options } = h.MultiChatboxPrompt.getPending(f.player);
      assert.equal(options[0], "Found anything interesting recently?");
      f.pick = options.indexOf(DEVICE) + 1;
      assert.ok(f.pick > 1);
      return;
    }
    if (line !== DEVICE && plain(shown.text).startsWith(line)) return;
    if (shown.who !== "menu") { await h.continueLine(f); continue; }
    const options = shown.text.split("|");
    await h.choose(f, options.find((option) => /^Yes\.|a device\.|a certain gnome\./.test(option)) ?? options[0]);
  }
  assert.fail(`never "${line}": ${JSON.stringify(f.said.slice(-3))}`);
}
const talkTo = (id, line) => async (f) => {
  const [px, py, pz] = x.where(f);
  await h.talk(f, h.spawn(f, id, [px, py + 1, pz]));
  await upTo(f, line);
};
const useOn = (itemId, objectId, [ox, oy]) => async (f) => {
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), objectId, x: ox, y: oy });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
};
const look = (f) => h.clickObject(f, BOWL, [2793, 4256]);
const rub = async (f) => {
  await h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(SLAYER_LAMP), itemId: SLAYER_LAMP, widgetId: 149 << 16, option: "Rub" });
};
const LAMP = { at: HOUSE, stage: 50, items: [SLAYER_LAMP], attributes: { [LAMPS]: 4, [REDEEMED]: 0 } };

const button = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: -1, itemId: -1 });
async function reset(f) {
  const npc = [...h.core.World.getNpcs()].find((entry) => entry?.getOwner?.() === f.player && entry.getId() === 12486 && entry.getLocation().getY() === 4253);
  f.player.moveTo(new h.core.Location(npc.getLocation().getX() - 1, 4253, 0));
  h.tick(f);
  await h.talk(f, npc, h.core.NpcDefinition.forId(12486).getActions().indexOf("Reset") + 1);
}

/** `moves`: whether going on from here changes what is saved. */
const OURS = {
  "Bolren's offer": { at: BY_NPC, stage: 0, open: talkTo(4963, "Yes.|"), moves: true },
  "Bolren's last line but one": { at: BY_NPC, stage: 0, open: talkTo(4963, "He did a lot of work down in the caves."), moves: true },
  "Golrie's menu": { at: BY_NPC, stage: 4, open: talkTo(892, DEVICE), moves: false },
  "Golrie's line before the storeroom": { at: BY_NPC, stage: 4, open: talkTo(892, "Oh, certainly."), moves: true },
  "Gianne jnr.'s line before the delivery": { at: BY_NPC, stage: 22, open: talkTo(2547, "Right, I guess I'd better get hunting."), moves: true },
  "Longramble's line before the outlet": { at: BY_NPC, stage: 24, open: talkTo(12466, "Well, whatever you call it, it's not normal."), moves: true },
  "the tree's talk before the nightmare": { at: BY_TREE, stage: 28, items: [CHIME], open: async (f) => { await h.clickObject(f, TREE, [2338, 3110]); await upTo(f, "I was hoping you could tell me."); }, moves: true },
  "the tree's talk after the nightmare": { at: BY_TREE, stage: 28, items: [CHIME], open: async (f) => { await h.clickObject(f, TREE, [2338, 3110]); await upTo(f, "Oh, mind meld."); }, moves: true },
  "the tree's thanks": { at: BY_TREE, stage: 36, items: [CHIME], open: async (f) => { await useOn(CHIME, TREE, [2338, 3110])(f); await upTo(f, "Hmm, not a bad job"); }, moves: true },
  "the ending in his house": { at: BY_DOOR, stage: 46, open: async (f) => { await h.dispatch(f, { type: "object_option", id: 49909, x: 1521, y: 4319, clickType: 1 }); await upTo(f, "Now, I'm sure you have more important matters"); }, moves: true },
  "the gate's box": { at: BY_GATE, stage: 12, items: [STRONGROOM_KEY], attributes: { [MONOLITHS]: PUSHED }, open: (f) => h.clickObject(f, 49657, [2782, 4255]), moves: false },
  "the monoliths' question": { at: BY_GATE, stage: 12, attributes: { [MONOLITHS]: PUSHED }, open: reset, moves: true },
  "Hazelmere's talk in his house": { at: HOUSE, stage: 48, open: talkTo(1422, "Now, I'm sure you have more important matters"), moves: true },
  "a lamp's question": { ...LAMP, open: rub, moves: true },
  "a lamp's box": { ...LAMP, open: async (f) => { await rub(f); await h.choose(f, "Yes."); }, moves: false },
  "the look at the bowl": { at: BY_BOWL, stage: 12, items: [SEED], open: look, moves: false },
  "the bowl's question": { at: BY_BOWL, stage: 12, items: [SEED], open: async (f) => { await look(f); await h.continueLine(f); }, moves: true },
  "the bowl's last box": { at: BY_BOWL, stage: 12, items: [SEED], open: useOn(SEED, BOWL, [2793, 4256]), moves: false },
};

function saved(f, { items = true } = {}) {
  const { player } = f, { Skill } = h.core;
  return JSON.stringify([
    h.stage(f), player.getAttribute(MONOLITHS), ...[BITS, LAMPS, REDEEMED].map((name) => Number(player.getAttribute(name)) || 0),
    [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING].map((skill) => player.getSkillManager().getExperience(skill)),
    items ? [SEED, CHIME, SLAYER_LAMP, STRONGROOM_KEY].map((id) => player.getInventory().getAmount(id)) : null,
  ]);
}
const group = (f) => f.player.getPacketSender().getChatboxGroupId();
/** The Continue, or the selected option, of the chatbox `on`. */
const goOn = (f, on, pick = f.pick ?? 1) => send(f, { type: "dialogue_continue", ...(on === 219 ? { widgetId: (219 << 16) | 1, childIndex: pick }
  : { widgetId: (on << 16) | ([231, 217].includes(on) ? 5 : on === 229 ? 4 : 0), childIndex: -1 }) });

async function opened(t, ours) {
  const f = h.actor(t, { stage: ours.stage, at: ours.at, items: ours.items ?? [], done: NEEDS.filter((key) => h.quest(key)), attributes: { "the-path-of-glouphrie:migration": 2, ...ours.attributes } });
  const { Skill } = h.core;
  for (const skill of [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING, Skill.RANGED, Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 70);
  x.equip(f);
  h.ticks(f, 3);
  await ours.open(f);
  assert.ok(h.shown(f), "it is up");
  f.before = saved(f);
  f.group = group(f);
  f.text = text(f);
  return f;
}
const nothingLeft = (f, what) => assert.deepEqual([h.MultiChatboxPrompt.getPending(f.player), f.player.getDialogueManager().isActive()], [null, false], `${what}: no talk is left`);
const text = (f) => plain(h.shown(f)?.text);

const LEFT = {
  "a move elsewhere": (f) => x.moveTo(f, x.LUMBRIDGE),
  "a move to the same tile": (f) => x.moveTo(f, x.where(f)),
  "a forced move": (f) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 6, new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, -1, 0), 0, 170, 2, 0))),
  "a death": x.die,
  ...Object.fromEntries(Object.entries(x.TELEPORTS).map(([name, packet]) => [name, (f) => send(f, packet(f))])),
};
/** What other features open over a chatbox, by their own calls, and whether it is still up. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
  "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("What would you like to make?", [1985], { execute() {} })), (f) => f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
  "a text prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); f.player.getPacketSender().sendEnterInputPrompt("Which one?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
  "a main interface": [(f) => f.player.getPacketSender().sendSubInterface((161 << 16) | 16, 429, 0), (f) => f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 16)?.groupId === 429],
};
/** A button of each side tab, by the interface it shows. */
const SIDE_TABS = { combat: 593, skills: 320, journal: 629, quests: 399, diaries: 259, inventory: 149, "worn items": 387, prayers: 541, spells: 218, channels: 707, "chat channel": 7, friends: 429, account: 109, logout: 182, settings: 116, emotes: 216, music: 239 };
const CLICKS = { ...x.CLICKS, ...Object.fromEntries(Object.entries(SIDE_TABS).map(([name, group]) => [`the ${name} tab`, () => button(group, 1)])) };
const OTHERS = {
  "another's message box": (f) => h.core.StatementDialogue.send(f.player, "Somebody else's box."),
  "another's talk": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.NpcDialogue(0, 1422, "Somebody else's line.", "Hazelmere", 588))),
  "another's menu": (f) => h.PM.createApi("PathOfGlouphrieExits").sendMultiChatboxPrompt(f.player, "Somebody else's menu", "One", () => { f.picked = (f.picked ?? 0) + 1; }, "Two", () => {}),
};

for (const [name, id, replacement] of [
  ["Golrie's line before the storeroom", 231, () => new h.core.NpcDialogue(0, 1422, "Another conversation.", "Hazelmere", 588)],
  ["Gianne jnr.'s line before the delivery", 217, () => new h.core.PlayerDialogue(0, "Another conversation.")],
  ["the look at the bowl", 229, () => new h.core.StatementDialogue(0, "Another conversation.")],
]) {
  const child = id === 229 ? 4 : 5;
  for (const packet of [{ type: "dialogue_continue", widgetId: (id << 16) | child, childIndex: -1 }, button(id, child)]) {
    for (const wait of [0, 1]) test(`${name}: queued ${packet.type} leaves another conversation open after ${wait} ticks`, () => each(async (t) => {
      const f = await opened(t, OURS[name]);
      assert.equal(group(f), id);
      const sender = f.player.getPacketSender(), target = (162 << 16) | 568;
      const previous = sender.getSubInterfaceAt(target);
      await f.connection.dispatch([{ ...packet }]);
      f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(replacement()));
      const mount = sender.getSubInterfaceAt(target);
      assert.ok(mount && mount !== previous && mount.groupId === id);
      if (wait) h.tick(f);
      else f.connection.processTurnPackets();
      assert.equal(sender.getSubInterfaceAt(target), mount);
      assert.equal(text(f), "Another conversation.");
      assert.equal(saved(f), f.before);
      await goOn(f, id);
      nothingLeft(f, "fresh Continue");
      assert.equal(sender.getSubInterfaceAt(target), undefined);
    }));
  }
}

test("Golrie: the Music mode button still works during his line", () => each(async (t) => {
  const f = await opened(t, OURS["Golrie's line before the storeroom"]);
  f.player.setAudioSetting(18, 0);
  await send(f, button(239, 15));
  assert.equal(f.player.getAudioSettings()[18], 1);
  assert.equal(text(f), f.text);
}));

const lineContinue = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
test("Golrie: two Continues in one tick pass two of his lines", () => each(async (t) => {
  const f = await opened(t, { ...OURS["Golrie's menu"], open: talkTo(892, "That's right. He was a funny gnome") });
  await f.connection.dispatch([{ ...lineContinue }, { ...lineContinue }]);
  f.connection.processTurnPackets();
  assert.equal(text(f), "Storeroom? Could I take a look?");
}));

test("Hazelmere: the second of two Continues in one tick passes his final line, and the quest goes on once", () => each(async (t) => {
  const f = await opened(t, { ...OURS["Hazelmere's talk in his house"], open: talkTo(1422, "Considering you nearly died") });
  await f.connection.dispatch([{ ...lineContinue }, { ...lineContinue }]);
  f.connection.processTurnPackets();
  h.ticks(f, 2);
  assert.equal(h.stage(f), 50);
}));

for (const repeat of [button(231, 5)]) {
  test(`Golrie: a queued ${repeat.type} cannot skip his next line`, () => each(async (t) => {
    const f = await opened(t, { ...OURS["Golrie's menu"], open: talkTo(892, "That's right. He was a funny gnome") });
    await f.connection.dispatch([{ ...lineContinue }, { ...repeat }]);
    f.connection.processTurnPackets();
    assert.match(text(f), /^It used to be a monthly/);
    await goOn(f, 231);
    assert.equal(text(f), "Storeroom? Could I take a look?");
  }));

  test(`Hazelmere: a queued ${repeat.type} cannot answer his final line`, () => each(async (t) => {
    const f = await opened(t, { ...OURS["Hazelmere's talk in his house"], open: talkTo(1422, "Considering you nearly died") });
    await f.connection.dispatch([{ ...lineContinue }, { ...repeat }]);
    f.connection.processTurnPackets();
    h.ticks(f, 2);
    assert.equal(h.stage(f), 48);
    assert.match(text(f), /^Now, I'm sure you have more important matters/);
    await goOn(f, 231);
    h.ticks(f, 2);
    assert.equal(h.stage(f), 50);
  }));
}

for (const [name, expected] of [["a lamp's question", 219], ["Golrie's line before the storeroom", 231]]) {
  test(`a make menu displaces ${name} and frees the chatbox when closed`, () => each(async (t) => {
    const f = await opened(t, OURS[name]), { player } = f, sender = player.getPacketSender();
    const { free } = require("../plugins/quests/pathofglouphrie/Talk.PathOfGlouphrie").createTalks({ core: h.core });
    assert.equal(sender.getChatboxGroupId(), expected);
    assert.ok(sender.getChatboxOwner());
    const [make] = WINDOWS["a make menu"];
    make(f);
    h.tick(f);
    assert.ok(sender.isSubInterfaceOpen(270));
    assert.ok(player.getCreationMenu());
    sender.closeCreationMenu();
    assert.ok(!sender.isSubInterfaceOpen(270));
    assert.ok(sender.getChatboxGroupId() < 0);
    assert.equal(sender.getChatboxOwner(), undefined);
    assert.equal(free(player), true);
  }));
}

for (const [name, ours] of Object.entries(OURS)) {
  test(`${name}: gone on with, as it should`, () => each(async (t) => {
    const f = await opened(t, ours);
    await goOn(f, f.group);
    if (f.pick) {
      assert.equal(text(f), DEVICE);
      await h.continueLine(f);
      assert.equal(text(f), "A device?");
    }
    h.ticks(f, 2);
    assert.equal(saved(f) !== f.before, ours.moves);
  }));

  test(`${name}: a player who is taken out of it, at once or a tick later, gets nothing more of it`, async () => {
    for (const [way, leave] of Object.entries(LEFT)) for (const wait of [0, 1, 4]) await each(async (t) => {
      const what = `${way}, ${wait} ticks before the Continue`, f = await opened(t, ours), items = way !== "a death";
      const kept = saved(f, { items });
      await leave(f);
      h.ticks(f, wait);
      await goOn(f, f.group);
      h.ticks(f, 12);
      if (f.player.getHitpoints() <= 0) f.player.setHitpoints(10);
      assert.equal(saved(f, { items }), kept, what);
      // Death's own words may be up after a death.
      if (items) nothingLeft(f, what);
      else assert.notEqual(text(f), f.text, what);
    });
  });

  test(`${name}: a click that closes it ends it, and one that does not leaves it whole`, async () => {
    for (const [click, packet] of Object.entries(CLICKS)) for (const wait of [0, 2]) await each(async (t) => {
      const what = `${click}, ${wait} ticks before the Continue`, f = await opened(t, ours);
      await send(f, packet(f));
      h.ticks(f, wait);
      const up = group(f) === f.group && h.shown(f) !== null;
      if (up) return; // still theirs to answer, as the first test does
      await goOn(f, f.group);
      h.ticks(f, 8);
      assert.equal(saved(f), f.before, what);
      nothingLeft(f, what);
    });
  });

  test(`${name}: a window opened over it ends it and stays open`, async () => {
    for (const [window, [open, up]] of Object.entries(WINDOWS)) for (const wait of [0, 2]) await each(async (t) => {
      const what = `${window}, ${wait} ticks before the Continue`, f = await opened(t, ours);
      open(f);
      h.ticks(f, wait);
      await goOn(f, f.group);
      h.ticks(f, 8);
      assert.equal(saved(f), f.before, what);
      nothingLeft(f, what);
      assert.equal(up(f), true, `${what}: it stays`);
    });
  });

  test(`${name}: another feature's box over it is left alone and works`, async () => {
    for (const [other, open] of Object.entries(OTHERS)) for (const wait of [0, 2]) await each(async (t) => {
      const what = `${other}, ${wait} ticks before its Continue`, f = await opened(t, ours);
      open(f);
      h.ticks(f, wait);
      const theirs = group(f);
      assert.ok(theirs >= 0, `${what}: it stays`);
      await goOn(f, theirs, 1);
      h.ticks(f, 8);
      assert.deepEqual([saved(f), group(f)], [f.before, -1], what);
      if (other === "another's menu") assert.equal(f.picked, 1, what);
      nothingLeft(f, what);
    });
  });

  test(`${name}: a logout leaves nothing behind, and a second player's is their own`, () => each(async (t) => {
    const f = await opened(t, ours), other = await opened(t, ours);
    x.logout(f);
    h.ticks(f, 3);
    assert.equal(saved(f), f.before);
    assert.ok(h.shown(other), "still theirs");
    assert.equal(saved(other), other.before);
  }));
}

const delivery = OURS["Gianne jnr.'s line before the delivery"];

for (const [name, ours, expected] of [["Gianne", delivery, 217], ["Slayer lamp", OURS["a lamp's question"], 219]]) {
  test(`${name}: a main interface opened and cleared between ticks retires the answer`, () => each(async (t) => {
    const f = await opened(t, { ...ours, open: async (actor) => {
      actor.player.setPlayerBot(true);
      await ours.open(actor);
    } });
    const { player } = f;
    assert.equal(player.isUnwatchedBot(), true);
    assert.equal(f.group, expected);
    const opens = player.getInterfaceOpens();
    player.getPacketSender().sendInterface(429);
    assert.ok(player.getInterfaceOpens() > opens);
    player.setInterfaceId(-1);
    h.tick(f);
    await goOn(f, expected);
    assert.equal(saved(f), f.before);
    nothingLeft(f, name);
  }));

  test(`${name}: a movement-only obstacle retires the answer`, () => each(async (t) => {
    const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
    const f = await opened(t, ours), { player } = f;
    assert.equal(f.group, expected);
    const [px, py] = x.where(f);
    ObstacleRunner.run({ player }, [{ walk: [[px + 1, py], [px + 2, py], [px + 3, py]] }]);
    h.tick(f);
    assert.notEqual(x.where(f)[0], px);
    assert.equal(ObstacleRunner.isBusy(player), true);
    await goOn(f, expected);
    assert.equal(saved(f), f.before);
    nothingLeft(f, name);
  }));
}

for (const reply of [{ type: "dialogue_amount", amount: 7 }, { type: "dialogue_input", value: "test" }]) {
  test(`Gianne: a held or instant ${reply.type} answer leaves no stale Continue`, async () => {
    for (const wait of [0, 2]) await each(async (t) => {
      const f = await opened(t, delivery), answers = [];
      const action = { execute(value) { answers.push(value); } };
      if (reply.type === "dialogue_amount") {
        f.player.setEnteredAmountAction(action);
        f.player.getPacketSender().sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        f.player.getPacketSender().sendEnterInputPrompt("Which one?");
      }
      if (wait) h.ticks(f, wait);
      await send(f, reply);
      await goOn(f, f.group);
      h.ticks(f, 3);
      assert.deepEqual(answers, [reply.amount ?? reply.value]);
      assert.equal(saved(f), f.before);
      nothingLeft(f, reply.type);
      await delivery.open(f);
      await h.continueLine(f);
      assert.equal(h.stage(f), 24);
    });
  });
}

test("Gianne: the Inventory stone with an occupied slot leaves the line usable", () => each(async (t) => {
  const f = await opened(t, { ...delivery, items: [CHIME] });
  assert.ok(f.player.getInventory().getSlotForItemId(CHIME) >= 0);
  await send(f, button(161, 62));
  h.tick(f);
  assert.equal(text(f), f.text);
  assert.equal(saved(f), f.before);
  await h.continueLine(f);
  assert.equal(h.stage(f), 24);
}));

const golrie = OURS["Golrie's menu"];
for (const ours of [delivery, golrie]) for (const wait of [0, 1]) {
  test(`same-group replacement at stage ${ours.stage} survives a stale answer after ${wait} ticks`, () => each(async (t) => {
    const f = await opened(t, ours), sender = f.player.getPacketSender(), target = (162 << 16) | 568;
    assert.equal(f.group, ours === delivery ? 217 : 219);
    const previous = sender.getSubInterfaceAt(target);
    sender.sendSubInterface(target, f.group, 0);
    const replacement = sender.getSubInterfaceAt(target);
    assert.ok(replacement && replacement !== previous);
    h.ticks(f, wait);
    await goOn(f, f.group);
    h.ticks(f, 2);
    assert.equal(saved(f), f.before);
    assert.equal(sender.getSubInterfaceAt(target), replacement);
    nothingLeft(f, "remount");
  }));
}

for (const name of ["Bolren's offer", "Golrie's menu", "the monoliths' question", "a lamp's question", "the bowl's question"]) {
  for (const reply of [{ type: "dialogue_amount", amount: 7 }, { type: "dialogue_input", value: "test" }]) {
    for (const type of ["dialogue_continue", "widget_action"]) test(`${name}: stale ${type} preserves ${reply.type}`, async () => {
      for (const wait of [0, 1]) await each(async (t) => {
        const f = await opened(t, OURS[name]), sender = f.player.getPacketSender(), answers = [];
        assert.equal(f.group, 219);
        const action = { execute(value) { answers.push(value); } };
        if (reply.type === "dialogue_amount") {
          f.player.setEnteredAmountAction(action);
          sender.sendEnterAmountPrompt("How many?");
        } else {
          f.player.setEnteredSyntaxAction(action);
          sender.sendEnterInputPrompt("Which one?");
        }
        h.ticks(f, wait);
        if (type === "widget_action") await send(f, { ...button(219, 1), slot: f.pick ?? 1 });
        else await goOn(f, 219);
        assert.equal(sender.hasInputPrompt(), true);
        nothingLeft(f, name);
        await send(f, reply);
        await send(f, reply);
        h.ticks(f, 2);
        assert.deepEqual(answers, [reply.amount ?? reply.value]);
        assert.equal(saved(f), f.before);
        if (OURS[name] === golrie) {
          await golrie.open(f);
          await goOn(f, 219);
          assert.equal(text(f), DEVICE);
          await h.continueLine(f);
          assert.equal(text(f), "A device?");
        }
      });
    });
  }
}

test("Golrie: a disconnected player's menu cannot answer on a fresh login", async () => {
  let username, pick;
  await each(async (t) => {
    const f = await opened(t, golrie);
    username = f.player.getUsername();
    pick = f.pick;
  }); // each runs the harness disconnect, logout and world removal
  await each(async (t) => {
    const f = h.actor(t, { stage: golrie.stage, at: golrie.at, attributes: { "the-path-of-glouphrie:migration": 2 }, done: NEEDS.filter((key) => h.quest(key)) });
    f.player.setUsername(username);
    f.player.setLongUsername(h.core.Misc.stringToLongBigInt(username));
    h.PM.emitPlayerLogin({ player: f.player, username });
    assert.equal(h.stage(f), golrie.stage);
    f.pick = pick;
    const before = saved(f);
    await goOn(f, 219);
    h.ticks(f, 2);
    nothingLeft(f, "fresh login");
    assert.equal(saved(f), before);
    await golrie.open(f);
    await goOn(f, 219);
    assert.equal(text(f), DEVICE);
    await h.continueLine(f);
    assert.equal(text(f), "A device?");
  });
});
