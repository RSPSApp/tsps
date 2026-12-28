// Run after `yarn build`: node --test tests/heroes-quest-parity.test.cjs
//
// Heroes' Quest against its public normal-world recordings of revision 243 on rsprox.com, cited by their first three letters.
// docs/quests/heroes-quest/README.md has the table of them.
// Real Player, PlayerSession and ClientConnection, plugins, cache and map: clicks are packets, ticks are World.process's.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PHOENIX = 1, BLACK_ARM = 2, GANG = "shield-of-arrav.gang";
const FAR = [3222, 3218, 0];
const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568;
const NPC = {
  ACHIETTIES: [4923, [2904, 3511, 0]], STRAVEN: [5212, [3246, 9780, 0]], ALFONSE: [4920, [2793, 3189, 0]], CHARLIE: [4921, [2795, 3191, 0]],
  GERRANT: [2891, [3014, 3225, 0]], KATRINE: [5210, [3186, 3385, 0]], GRUBOR: [4916, [2812, 3171, 0]], TROBERT: [4917, [2808, 3171, 0]],
  GARV: [4915, [2776, 3185, 0]], GRIP: [4919, [2774, 3192, 0]],
};

let I, core;
before(async () => {
  h.key = "heroes_quest";
  await h.setup([[2904, 3511], [3246, 9780], [2793, 3189], [3014, 3225], [3186, 3385], [2812, 3171], [3222, 3218], [2849, 3386], [2774, 3192]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount), false);
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const texts = (f) => f.messages.filter((m) => m.type === undefined).map((m) => String(m.text))
  .filter((text) => !text.startsWith("You have unlocked a new music track") && text !== "Oh dear, you are dead!");
const clear = (f) => { f.calls.length = 0; f.messages.length = 0; f.animations.length = 0; };
/** The tile a talk is had from: Straven's is 138 t223's. */
const beside = ([id, [x, y, z]]) => [x, id === NPC.STRAVEN[0] ? y + 1 : y - 1, z];

function actor(t, { at, stage = 0, gang = PHOENIX, items = [], level = 70, attributes = {} } = {}) {
  const f = h.actor(t, { at, stage, done: ["shield_of_arrav", "lost_city", "merlins_crystal", "dragon_slayer_i", "druidic_ritual"],
    attributes: { [GANG]: gang, [h.QuestRuntime.QUEST_POINTS_ATTRIBUTE]: 60, ...attributes } });
  f.player.setAttribute(GANG, gang);
  const skills = f.player.getSkillManager(), { Skill } = core;
  for (const skill of [Skill.COOKING, Skill.FISHING, Skill.MINING, Skill.HERBLORE, Skill.MAGIC, Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, level);
    skills.setCurrentLevel(skill, level, false);
  }
  for (const id of items) give(f, id);
  clear(f);
  return f;
}

const BLACK_ARMOUR = () => [[core.Equipment.HEAD_SLOT, I.BLACK_FULL_HELM], [core.Equipment.BODY_SLOT, I.BLACK_PLATEBODY], [core.Equipment.LEG_SLOT, I.BLACK_PLATELEGS]];
const dress = (f) => { for (const [slot, id] of BLACK_ARMOUR()) f.player.getEquipment().setItem(slot, new core.Item(id, 1)); };

// --- A talk its player has left ------------------------------------------------------------------------

/** Every step of a talk that changes something: who, gang, stage, what is carried, the line or menu it hangs on, the menus before it, its own answer. */
const STEPS = [
  ["the start", "ACHIETTIES", PHOENIX, 0, [], "The three items required for entrance are", ["Yes."]],
  ["Straven's password", "STRAVEN", PHOENIX, 1, [], "Use the secret word 'gherkin'"],
  ["Alfonse's wink", "ALFONSE", PHOENIX, 2, [], "Hmmmm Gherkins eh?", ["Do you sell Gherkins?"]],
  ["Charlie's side entrance", "CHARLIE", PHOENIX, 3, [], "a little assistance.", ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."]],
  ["the candlestick", "STRAVEN", PHOENIX, 5, ["PETES_CANDLESTICK"], "Aww, go on then."],
  ["the spare armband", "STRAVEN", PHOENIX, 6, [], "Lucky for you I have a spare."],
  ["Gerrant's slime", "GERRANT", PHOENIX, 1, [], "Gerrant searches around a bit.", ["I want to find out how to catch a lava eel."]],
  ["the hand-in", "ACHIETTIES", PHOENIX, 6, ["FIRE_FEATHER", "LAVA_EEL", "THIEVES_ARMBAND"], "Congratulations! You have completed"],
  ["Katrine's errand", "KATRINE", BLACK_ARM, 1, [], "Is there any way I can get the rank of master thief?", [], "Is there any way I can get the rank of master thief?"],
  ["Grubor's password", "GRUBOR", BLACK_ARM, 7, [], "Four leaved clover.", [], "Four leaved clover."],
  ["Trobert's papers", "TROBERT", BLACK_ARM, 8, [], "I volunteer to undertake that mission!", ["So can you help me get Scarface Pete's candlesticks?"], "I volunteer to undertake that mission!"],
  ["Garv's leave", "GARV", BLACK_ARM, 9, ["ID_PAPERS"], "You'd better come in then."],
  ["the papers for Grip", "GRIP", BLACK_ARM, 10, ["ID_PAPERS"], "Right here sir!"],
  ["Grip's key", "GRIP", BLACK_ARM, 10, ["ID_PAPERS"], "Hmm. Well, you could find out what this key opens", ["So what do my duties involve?", "Anything I can do now?"]],
  ["Katrine's hand-in", "KATRINE", BLACK_ARM, 12, ["PETES_CANDLESTICK"], "Well, I guess this just about ranks as good enough!"],
];

/** What the quest keeps of the player: stage, pack, experience, and what it has told them. */
const SUPPLIES = () => [I.LAW_RUNE, I.AIR_RUNE, I.FIRE_RUNE, I.VARROCK_TELEPORT];
function kept(f) {
  return {
    stage: h.stage(f),
    pack: f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && !SUPPLIES().includes(item.getId())).map((item) => `${item.getId()}x${item.getAmount()}`).sort(),
    xp: f.player.getSkillManager().getExperience(core.Skill.ATTACK),
    told: texts(f),
  };
}

/** Plays the talk up to the step's line, box or menu. */
async function reach(t, [, who, gang, stage, items, at, picks = []]) {
  const f = actor(t, { at: beside(NPC[who]), gang, stage, items: items.map((name) => I[name]) });
  if (gang === BLACK_ARM) dress(f);
  const npc = h.spawn(f, ...NPC[who]), queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; ; i++) {
    const line = h.shown(f);
    assert.ok(line && i < 60, `the talk ended before "${at}"`);
    if (line.text.includes(at)) break;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  clear(f);
  return { f, npc };
}
const goOn = (f, pick) => (pick ? h.choose(f, pick) : h.continueLine(f));

/**
 * The client's answer to the box or menu that is up now, for whatever is up by then: a Continue's own packet, or a click on the
 * widget. In the turn that opened what is in its place (`sameTurn`), or in a later one.
 */
const FORMS = ["dialogue_continue", "widget_action"];
function answerNow(f, pick, form = FORMS[0]) {
  const group = chatbox(f), menu = h.MultiChatboxPrompt.getPending(f.player);
  const option = pick ? menu.options.indexOf(pick) + 1 : -1;
  if (pick) assert.ok(option > 0, `"${pick}" is offered`);
  const childId = pick ? 1 : [231, 217].includes(group) ? 5 : group === 229 ? 4 : 0, widgetId = (group << 16) | childId;
  const packet = form === "widget_action"
    ? { type: form, widgetId, groupId: group, childId, buttonNum: 1, slot: option }
    : { type: form, widgetId, childIndex: option };
  return async (sameTurn) => {
    await f.connection.dispatch([packet], sameTurn);
    if (!sameTurn) h.tick(f);
  };
}

const WAYS_OUT = {
  "moved away": (f) => f.player.moveTo(new core.Location(...FAR)),
  dead: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "in a forced move": (f) => {
    const { ForceMovement, Location } = core;
    f.player.setForceMovement(new ForceMovement(f.player.getLocation().clone(), new Location(1, 0), 0, 60, 1, 819));
  },
  "casting a teleport": async (f) => {
    for (const [id, amount] of [[I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1]]) give(f, id, amount);
    await f.connection.dispatch([{ type: "widget_action", widgetId: (218 << 16) | 26, groupId: 218, childId: 26, buttonNum: 1 }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true, "the cast has begun");
  },
  "breaking a teleport tablet": async (f) => {
    give(f, I.VARROCK_TELEPORT);
    await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, option: "Break" }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true, "the tablet is broken");
  },
  "logged out": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
  },
};

for (const step of STEPS) {
  test(`a talk left behind: ${step[0]}`, async (t) => {
    const { f } = await reach(t, step);
    const was = kept(f);
    await goOn(f, step[7]);
    if (!step[7]) for (let i = 0; i < 3 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
    assert.notDeepEqual(kept(f), was, "the step changes something for a player who is there");
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      for (const form of FORMS) {
        for (const sameTurn of [true, false]) {
          const { f: g } = await reach(t, step);
          const before = kept(g), answer = answerNow(g, step[7], form), label = `${way}, ${form}, ${sameTurn ? "the same turn" : "a tick later"}`;
          // The client's click is on its way as the player goes: the box it answers is the one that was up.
          await leave(g);
          if (!sameTurn) h.tick(g);
          await answer(sameTurn);
          assert.deepEqual(kept(g), before, label);
          assert.equal(h.shown(g), null, `${label}: no line, box or menu comes after it`);
        }
      }
    }
  });
}

/** Another feature's lone box, sent as features send one: over whatever is up, with nothing closed first. */
const LONE_BOXES = {
  229: (f) => core.StatementDialogue.send(f.player, "Something else entirely."),
  193: (f) => core.ItemStatementDialogue.send(f.player, I.BRONZE_DAGGER, "Something else entirely."),
  231: (f) => new core.NpcDialogue(0, NPC.GERRANT[0], "Something else entirely.").send(f.player),
  217: (f) => core.PlayerDialogue.send(f.player, "Something else entirely.", 588),
};
const mounted = (f, target) => f.player.getPacketSender().getSubInterfaceAt(target)?.groupId;
/** Windows, opened by the calls features open them with: how, and whether it is still there. */
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && mounted(f, MAIN_MODAL) === 12],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_MODAL, 259, 0), (f) => mounted(f, MAIN_MODAL) === 259],
  "a creation menu": [(f) => f.player.getPacketSender().sendCreationMenu(new core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() {} })),
    (f) => mounted(f, CHAT_MODAL) === 270 && f.player.getCreationMenu() !== null],
  "an amount prompt": [(f) => {
    f.player.setEnteredAmountAction({ execute() {} });
    f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  }, (f) => f.player.getEnteredAmountAction() !== null],
  "a name prompt": [(f) => {
    f.player.setEnteredSyntaxAction({ execute() {} });
    f.player.getPacketSender().sendEnterInputPrompt("What name?");
  }, (f) => f.player.getEnteredSyntaxAction() !== null],
};

for (const step of STEPS) {
  test(`another's box or window over a talk ends it and stays: ${step[0]}`, async (t) => {
    for (const [group, open] of Object.entries(LONE_BOXES)) {
      for (const later of [0, 1]) {
        const { f } = await reach(t, step);
        const before = kept(f), label = `${group}, ${later} ticks later`;
        open(f);
        h.ticks(f, later);
        assert.equal(chatbox(f), Number(group), `${label}: it is up`);
        await answerNow(f)(later === 0);
        assert.deepEqual({ ...kept(f), told: [] }, { ...before, told: [] }, `${label}: nothing comes of it`);
        assert.equal(h.shown(f), null, `${label}: the talk is over`);
        assert.deepEqual(f.calls.filter((c) => c.name === "sendInterfaceRemoval"), [], label);
      }
    }
    for (const [window, [open, isUp]] of Object.entries(WINDOWS)) {
      for (const [later, form] of [0, 1].flatMap((ticks) => FORMS.map((form) => [ticks, form]))) {
        const { f } = await reach(t, step);
        const before = kept(f), label = `${window}, ${form}, ${later} ticks later`, answer = answerNow(f, step[7], form);
        open(f);
        h.ticks(f, later);
        await answer(later === 0);
        assert.deepEqual({ ...kept(f), told: [] }, { ...before, told: [] }, `${label}: nothing comes of it`);
        assert.equal(h.shown(f), null, `${label}: the talk is over`);
        assert.equal(isUp(f), true, `${label}: it is still there`);
      }
    }
  });
}

const PRAYER_TAB = (541 << 16) | 5, RUN_VARP = 173;
const one = (packet) => async (f) => { await f.connection.dispatch([packet(f)]); h.tick(f); };
/** What a player can do with a talk up without being taken out of it; all but the side tab close the chat, as they do any. */
const SMALL_EXITS = {
  "a one-tile walk": one((f) => ({ type: "move", worldX: f.player.getLocation().getX() + 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false })),
  "a longer walk": one((f) => ({ type: "move", worldX: f.player.getLocation().getX() - 2, worldY: f.player.getLocation().getY() - 1, modifierFlags: 0, run: true })),
  Escape: one(() => ({ type: "interface_close" })),
  "the run orb": one((f) => ({ type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 })),
  "an emote": one(() => ({ type: "emote", index: 0, loop: false })),
  "a side tab": one(() => ({ type: "widget_action", widgetId: PRAYER_TAB, groupId: 541, childId: 5, buttonNum: 1, slot: -1 })),
};
test("a walk, Escape, the run orb, an emote and a side tab at every step: nothing moves by them, and a closed talk's answer is nothing", async (t) => {
  for (const step of STEPS) {
    for (const [exit, leave] of Object.entries(SMALL_EXITS)) {
      for (const form of FORMS) {
        const { f } = await reach(t, step);
        const before = kept(f), answer = answerNow(f, step[7], form), label = `${step[0]}, ${exit}, ${form}`;
        await leave(f);
        assert.deepEqual(kept(f), before, label);
        assert.equal(h.shown(f) !== null, exit === "a side tab", label);
        if (h.shown(f)) continue;
        await answer(false);
        assert.deepEqual(kept(f), before, `${label}: the answer that was on its way`);
        assert.equal(h.shown(f), null, label);
      }
    }
  }
});

/** The lines and boxes that are not a person's talk: where, for whom, and the click that brings them up. */
const loc = (id, x, y, clickType = 1) => (f) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const onItem = (a, b) => (f) => f.connection.dispatch([{ type: "inventory_use_on", itemId: I[a], slot: slotOf(f, I[a]), target: { kind: "inventory", slot: slotOf(f, I[b]), itemId: I[b] } }]);
/** Opens what is shut, if it still is, and searches it. */
const openThen = ([shut, x, y], open) => async (f) => {
  await loc(shut, x, y)(f);
  h.ticks(f, 3);
  await loc(open, x, y)(f);
};
const LONE = {
  "the kitchen door, too early": [[2788, 3188, 0], PHOENIX, 1, [], loc(2628, 2788, 3189)],
  "the side door without the key": [[2781, 3196, 0], BLACK_ARM, 11, [], loc(2622, 2781, 3197)],
  "the treasure room's door without the keyring": [[2763, 3197, 0], BLACK_ARM, 11, [], loc(2621, 2764, 3197)],
  "Garv at his door": [[2774, 3186, 0], PHOENIX, 5, [], loc(2627, 2774, 3187)],
  "Grubor behind his door": [[2810, 3170, 0], PHOENIX, 5, [], loc(2626, 2811, 3170)],
  "Achietties at the guild's door": [[2902, 3510, 0], PHOENIX, 1, [], loc(2624, 2902, 3510)],
  "Achietties after the quest": [[2904, 3510, 0], PHOENIX, 15, [], async (f) => h.talk(f, h.spawn(f, ...NPC.ACHIETTIES))],
  "Katrine's other armband": [[3186, 3384, 0], BLACK_ARM, 13, [], async (f) => h.talk(f, h.spawn(f, ...NPC.KATRINE))],
  "the chest's candlesticks": [[2766, 3198, 0], BLACK_ARM, 11, [], openThen([2632, 2766, 3199], 2633)],
  "Grip's cabinet, guarded": [[2776, 3197, 0], BLACK_ARM, 11, [], async (f) => {
    h.spawn(f, NPC.GRIP[0], [2774, 3192, 0]);
    h.spawn(f, core.NpcIdentifiers.PIRATE_GUARD, [2777, 3199, 0]);
    await openThen([2635, 2775, 3196], 2636)(f);
  }],
  "the oily rod": [[3222, 3218, 0], PHOENIX, 1, ["BLAMISH_OIL", "FISHING_ROD"], onItem("BLAMISH_OIL", "FISHING_ROD")],
};
for (const [name, [at, gang, stage, items, bring]] of Object.entries(LONE)) {
  test(`${name}: what takes its place stays, and its answer is nothing once the player has gone`, async (t) => {
    const up = async () => {
      const f = actor(t, { at, gang, stage, items: items.map((item) => I[item]) });
      h.ticks(f, 2);
      await bring(f);
      for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
      assert.ok(h.shown(f), "it comes up");
      // On to its last box, where there is a chain.
      clear(f);
      return f;
    };
    for (const form of FORMS) {
      for (const [window, [open, isUp]] of Object.entries(WINDOWS)) {
        const f = await up(), before = kept(f), answer = answerNow(f, undefined, form);
        open(f);
        await answer(true);
        assert.deepEqual(kept(f), before, window);
        assert.equal(isUp(f), true, `${window}, ${form}: still there`);
        assert.equal(h.shown(f), null, window);
      }
      for (const [group, open] of Object.entries(LONE_BOXES)) {
        const f = await up();
        open(f);
        h.tick(f);
        assert.equal(chatbox(f), Number(group), `${group} is up`);
        assert.equal(f.player.getDialogueManager().isActive(), false, `${group}: nothing waits behind it`);
      }
      for (const [way, leave] of Object.entries(WAYS_OUT)) {
        const f = await up(), before = kept(f), answer = answerNow(f, undefined, form);
        await leave(f);
        await answer(true);
        assert.deepEqual(kept(f), before, way);
        assert.equal(h.shown(f), null, way);
      }
    }
  });
}

test("what a talk takes is what was offered: gone from its slot, nothing is taken, given or said, with another in the pack too", async (t) => {
  for (const [name, id] of [
    ["the candlestick", "PETES_CANDLESTICK"], ["Katrine's hand-in", "PETES_CANDLESTICK"],
    ["the papers for Grip", "ID_PAPERS"], ["the hand-in", "FIRE_FEATHER"], ["the hand-in", "LAVA_EEL"], ["the hand-in", "THIEVES_ARMBAND"]]) {
    for (const another of [false, true]) {
      const { f } = await reach(t, STEPS.find(([step]) => step === name));
      const slot = slotOf(f, I[id]), inventory = f.player.getInventory();
      inventory.deleteAtSlot(slot, 1);
      if (another) inventory.setItem(20, new core.Item(I[id], 1));
      const before = kept(f);
      for (let i = 0; i < 6 && h.shown(f) && h.shown(f).who !== "menu"; i++) {
        await h.continueLine(f);
        assert.ok(!/^(You hand|Straven hands|Katrine gives)/.test(h.shown(f)?.text ?? ""), `${name}: no box says so`);
      }
      assert.deepEqual(kept(f), before, `${name}, ${id}, ${another ? "another carried" : "none left"}`);
    }
  }
});

async function refill(f, slot, from) {
  const move = (from, to) => ({ type: "inventory_move", widgetId: 3214, from, to });
  const items = f.player.getInventory().getItems(), original = items[slot];
  await f.connection.dispatch([move(slot, 20), move(from, slot)], true);
  assert.equal(items[from === 20 ? slot : 20], original);
  assert.equal(items[slot].getId(), original.getId());
}

test("no NPC accepts a substitute or an item dragged away and back, even before the success line", async (t) => {
  for (const index of [4, 7, 12, 14]) {
    const [, who, gang, stage, names] = STEPS[index];
    for (const name of names) for (const restore of [false, true]) {
      const items = names.map((key) => I[key]);
      const f = actor(t, { at: beside(NPC[who]), gang, stage, items: [...items, I[name]] });
      if (gang === BLACK_ARM) dress(f);
      const npc = h.spawn(f, ...NPC[who]);
      await h.talk(f, npc);
      assert.ok(h.shown(f), who);
      const answer = answerNow(f), before = kept(f);
      await refill(f, slotOf(f, I[name]), restore ? 20 : items.length);
      await answer(true);
      assert.equal(h.shown(f), null, name);
      assert.deepEqual(kept(f), before, name);
      await h.talk(f, npc);
      assert.ok(h.shown(f), "the player can ask again");
    }
  }
});

test("missing papers or candlestick close only the owned talk on the failure packet", async (t) => {
  for (const index of [12, 4, 14, 7]) {
    const { f } = await reach(t, STEPS[index]);
    const sender = f.player.getPacketSender(), owner = sender.getChatboxOwner();
    const global = t.mock.method(sender, "sendInterfaceRemoval");
    const scoped = t.mock.method(sender, "closeChatboxFor");
    f.player.getInventory().deleteAtSlot(0, 1);
    await answerNow(f)(true);
    assert.equal(global.mock.callCount(), 0);
    assert.ok(owner && scoped.mock.calls.some(({ arguments: args }) => args[0] === owner));
    assert.equal(h.shown(f), null);
  }
});

test("Achietties sends one inventory update for all three proofs (41b t1928)", async (t) => {
  const { encodeInventorySnapshot, encodeInventorySlot } = require("../dist/net/protocol/ClientProtocol");
  const { f } = await reach(t, STEPS[7]);
  const sent = t.mock.method(f.player.getSession(), "sendClientPacket");
  await h.continueLine(f);
  assert.equal(h.stage(f), 15);
  for (const name of STEPS[7][4]) assert.equal(count(f, I[name]), 0);
  const updates = sent.mock.calls.map((call) => call.arguments[0][0])
    .filter((id) => id === encodeInventorySnapshot([])[0] || id === encodeInventorySlot(0, 0, 0)[0]);
  assert.equal(updates.length, 1);
});

test("Grip finishes the lost-papers refusal, then accepts Trobert's replacement on a fresh talk", async (t) => {
  for (const late of [false, true]) {
    const f = actor(t, { at: beside(NPC.GRIP), gang: BLACK_ARM, stage: 10 });
    dress(f);
    const grip = h.spawn(f, ...NPC.GRIP);
    await h.talk(f, grip);
    if (late) give(f, I.ID_PAPERS);
    const sender = f.player.getPacketSender(), owner = sender.getChatboxOwner();
    const global = t.mock.method(sender, "sendInterfaceRemoval"), scoped = t.mock.method(sender, "closeChatboxFor");
    for (const text of [
      "Hi there. I am Hartigen. reporting for duty as your new deputy sir!",
      "Ah good, at last. You took your time getting here! Now let me see...",
      "I'll get your hours and duty roster sorted out in a while. Oh, and do you have your I.D. papers with you? Internal security is almost as important as external security for a guard.",
      "Oh dear... I don't have that with me anymore..",
      "Well that's no good! Go get them immediately, then report back for duty.",
    ]) {
      assert.equal(h.shown(f)?.text, text);
      await h.continueLine(f);
    }
    assert.equal(h.shown(f), null);
    assert.equal(global.mock.callCount(), 0);
    assert.ok(owner && scoped.mock.calls.some(({ arguments: args }) => args[0] === owner));
    assert.equal(h.stage(f), 10);
    assert.equal(count(f, I.ID_PAPERS), Number(late));
    if (!late) {
      f.player.setLocation(new core.Location(...beside(NPC.TROBERT)));
      const trobert = h.spawn(f, ...NPC.TROBERT);
      await h.converse(f, () => h.talk(f, trobert), [...STEPS[10][6], STEPS[10][7]]);
      assert.equal(count(f, I.ID_PAPERS), 1);
      f.player.setLocation(new core.Location(...beside(NPC.GRIP)));
    }
    await h.converse(f, () => h.talk(f, grip), ["Well, I'd better sort my new room out."]);
    assert.equal(h.stage(f), 11);
    assert.equal(count(f, I.ID_PAPERS), 0);
  }
});

test("Grip refuses a full pack before announcing delivery, on reporting in and on repeat duty", async (t) => {
  for (const stage of [10, 11]) {
    const { f, npc } = await reach(t, ["", "GRIP", BLACK_ARM, stage, stage === 10 ? ["ID_PAPERS"] : [],
      "Hmm. Well, you could find out what this key opens", STEPS[13][6]]);
    give(f, I.BRONZE_DAGGER, 28);
    assert.equal(count(f, I.BRONZE_DAGGER), 28);
    clear(f);
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
    assert.ok(texts(f).includes("You don't have enough inventory space."));
    assert.equal(count(f, I.MISCELLANEOUS_KEY), 0);
    assert.equal(h.stage(f), 11);
    f.player.getInventory().deleteAtSlot(0, 1);
    const retry = await h.converse(f, () => h.talk(f, npc), STEPS[13][6]);
    assert.equal(count(f, I.MISCELLANEOUS_KEY), 1, JSON.stringify([retry, texts(f)]));
  }
});

test("Grip's key is in the pack when the box opens, with no second grant on Continue or interruption", async (t) => {
  for (const interrupt of [true, false]) {
    const { f } = await reach(t, STEPS[13]);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Grip hands you a key.");
    assert.equal(count(f, I.MISCELLANEOUS_KEY), 1);
    const reply = answerNow(f);
    if (interrupt) f.player.getBank(0).open();
    else f.player.getInventory().deleteAtSlot(slotOf(f, I.MISCELLANEOUS_KEY), 1);
    await reply(true);
    assert.equal(count(f, I.MISCELLANEOUS_KEY), Number(interrupt));
    assert.equal(h.stage(f), 11);
  }
});


test("a shop opened from a talk stays open: Gerrant's and Alfonse's", async (t) => {
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  new ShopDefinitionLoader().load();
  core.ShopManager.initialize();
  for (const [who, stage, pick] of [["GERRANT", 1, "Let's see what you've got then."], ["ALFONSE", 2, "Yes please."]]) {
    const { f } = await reach(t, ["", who, PHOENIX, stage, [], pick]);
    await h.choose(f, pick);
    for (let i = 0; i < 4 && h.shown(f); i++) await h.continueLine(f);
    h.ticks(f, 2);
    assert.ok(f.player.getShop?.() ?? f.player.getInterfaceId() > 0, `${who}'s shop is open`);
    assert.equal(h.shown(f), null);
  }
});

// --- Scarface Pete's mansion -------------------------------------------------------------

const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const locsAt = (x, y) => MapObjects.getObjectsAt(new core.Location(x, y, 0), null).map((o) => [o.getId(), o.getFace()]);
const tileOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
/** One tick of the whole world, which reads each player's clicks in their turn. */
function together(...fs) {
  for (const f of fs) {
    f.tick++;
    f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  }
  core.World.process();
}
/** Two ticks in the world first: a click before that is lost. */
const settle = (...fs) => { together(...fs); together(...fs); fs.forEach(clear); };
const clickLoc = (f, id, x, y) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const INVISWALL = 38848, LEAF = 1542;

for (const [name, id, [x, y, face], [leafX, leafY, leafFace], from, to, back, carried] of [
  ["Garv's front door (138 t368-370, t521-523, t651-653)", 2627, [2774, 3187, 1], [2774, 3188, 2], [2774, 3187], [2774, 3188], [2774, 3187]],
  ["the treasure room's door (138 t617-619, t639-641)", 2621, [2764, 3197, 0], [2763, 3197, 1], [2763, 3197], [2764, 3197], [2763, 3197], "GRIPS_KEYRING"],
]) {
  test(`${name}: the open leaf for two ticks, for everyone, and the wall stays for the others`, async (t) => {
    const f = actor(t, { at: [...from, 0], gang: BLACK_ARM, stage: 11, items: carried ? [I[carried]] : [] });
    const watcher = actor(t, { at: [2778, 3186, 0], stage: 5 });
    settle(f, watcher);
    for (const goal of [to, back]) {
      clear(f);
      await clickLoc(f, id, x, y);
      let opened = 0;
      for (let i = 0; i < 8; i++) {
        together(f, watcher);
        if (!locsAt(leafX, leafY).some(([loc, turn]) => loc === LEAF && turn === leafFace)) continue;
        opened++;
        assert.ok(locsAt(x, y).some(([loc, turn]) => loc === INVISWALL && turn === face), "the wall stands in the doorway");
      }
      assert.equal(opened, 2);
      assert.deepEqual(tileOf(f), goal);
      assert.ok(locsAt(x, y).some(([loc, turn]) => loc === id && turn === face), "closed again");
      assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]).filter((sound) => sound === 62), [62], "door_open, once");
    }
  });
}

for (const [name, id, [x, y], inside, items] of [
  ["Garv's front door", 2627, [2774, 3187], [2774, 3188], []], ["the treasure room's door", 2621, [2764, 3197], [2764, 3197], ["GRIPS_KEYRING"]]]) {
  const from = name.startsWith("Garv") ? [2774, 3187, 0] : [2763, 3197, 0];
  test(`${name}: another player's click while it is open doesn't let them in, and one who goes as they click isn't put through`, async (t) => {
    const f = actor(t, { at: from, gang: BLACK_ARM, stage: 11, items: items.map((item) => I[item]) });
    const g = actor(t, { at: from, gang: PHOENIX, stage: 5 });
    settle(f, g);
    await clickLoc(f, id, x, y);
    together(f, g);
    for (let i = 0; i < 6; i++) {
      await clickLoc(g, id, x, y);
      together(f, g);
      assert.notDeepEqual(tileOf(g), inside);
    }
    assert.deepEqual(tileOf(f), inside);
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      const k = actor(t, { at: from, gang: BLACK_ARM, stage: 11, items: items.map((item) => I[item]) });
      settle(k);
      await clickLoc(k, id, x, y);
      await leave(k);
      for (let i = 0; i < 3; i++) together(k);
      if (way !== "in a forced move") assert.notDeepEqual(tileOf(k), inside, way);
      assert.ok(locsAt(x, y).some(([loc]) => loc === id || loc === INVISWALL), way);
      for (let i = 0; i < 3; i++) together(k);
      assert.ok(locsAt(x, y).some(([loc]) => loc === id), `${way}: shut`);
    }
  });
}

/** The world's tick on which the NPC's death animation plays. */
function deathBegins(npc, sequence) {
  const seen = { at: null }, animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => {
    if (animation.getId() === sequence) seen.at ??= core.World.getProcessCycle();
    return animate(animation);
  };
  return seen;
}

const floor = (id) => [...core.World.getItems()].filter((item) => item.getItem().getId() === id && !item.isPendingRemoval());

// --- The feather, the gloves and what is heard ----------------------------------------------------------

const equip = (f, bow = true) => {
  if (bow) {
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SHORTBOW, 1));
    f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.BRONZE_ARROW, 100));
    core.WeaponInterfaceManager.assign(f.player);
  }
  f.player.getSkillManager().setMaxLevels(core.Skill.RANGED, 99).setCurrentLevel(core.Skill.RANGED, 99, false);
};

for (const [name, id, tile, from, drop, lasts, sequence, deathTicks] of [
  ["the Entrana firebird's feather (41b t1837-1842)", 4927, [2851, 3377, 0], [2847, 3377, 0], "FIRE_FEATHER", 100, 6812, 5],
  ["the Ice Queen's gloves (41b t1397-1399, 49e t15936-15938, e97 t19816-19818)", 4922, [2864, 9962, 0], [2860, 9962, 0], "ICE_GLOVES", 200, 836, 2],
]) {
  test(`${name}: on the floor that many ticks after the death began, the killer's alone, for ${lasts} ticks`, async (t) => {
    core.RegionManager.loadMapFiles(tile[0], tile[1]);
    const f = actor(t, { at: from, stage: 1 });
    settle(f);
    equip(f);
    const npc = h.spawn(f, id, tile);
    npc.setHitpoints(1);
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
    const dying = deathBegins(npc, sequence);
    let fell = null;
    for (let i = 0; i < 90 && fell === null; i++) {
      together(f);
      if (floor(I[drop]).length) fell = core.World.getProcessCycle();
    }
    assert.equal(fell - dying.at, deathTicks);
    const [item] = floor(I[drop]);
    assert.deepEqual([item.getOwner(), item.getgoesGlobal(), item.getDespawnDelay()], [f.player.getUsername(), false, lasts]);
    for (let i = 0; i < 101 && floor(I[drop]).length; i++) together(f);
    assert.equal(floor(I[drop]).length, lasts === 100 ? 0 : 1);
    if (lasts > 100) assert.equal(item.getState(), core.GroundItemState.SEEN_BY_PLAYER, "never anyone else's");
    for (const left of floor(I[drop])) core.ItemOnGroundManager.deregister(left);
  });
}

test("the firebird's hits and attacks, the Ice Queen's punches and Grip's hits are heard (41b t1339-1396, t1828-1836; 138 t575-586)", () => {
  const table = require("../data/definitions/npc-combat-sounds.json").npcs;
  assert.deepEqual([table[4927].hit, table[4927].attack, table[4922].attack, table[4919].hit], [[[834, 0]], [[832, 0]], [[2566, 0]], [[22, 0]]]);
});

test("loot that is not the quest's is left as it is, with no monster named too", () => {
  for (const [event, itemId] of [[{}, I.UNCUT_RUBY], [{ npcId: 1 }, I.FIRE_FEATHER], [{}, I.FIRE_FEATHER], [{ npcId: 4927 }, I.ICE_GLOVES]]) {
    const drop = { itemId, amount: 1 };
    h.PM.emitCustomEvent("npc-drops:roll", { player: null, ...event, drops: [drop], collectionLog: false });
    assert.equal(drop.ground, undefined);
  }
});

// --- The oil, the eel and the heads ---------------------------------------------------------------------

/** The pack as [slot, item], from the slots given. */
const slots = (f, ...at) => at.map((slot) => f.player.getInventory().getItems()[slot]?.getId() ?? -1);
const useOnItem = async (f, a, b) => {
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: slots(f, a)[0], slot: a, target: { kind: "inventory", slot: b, itemId: slots(f, b)[0] } }]);
  h.tick(f);
};

test("the oil and the rod come in the slots of what they are made of (41b t601-607), with the mixing sound", async (t) => {
  for (const turned of [false, true]) {
    const f = actor(t, { at: FAR, stage: 1 });
    const inventory = f.player.getInventory(), put = (slot, id) => inventory.setItem(slot, new core.Item(id, 1));
    put(0, I.FISHING_ROD); put(13, I.HARRALANDER_POTION_UNF_); put(24, I.BLAMISH_SNAIL_SLIME);
    await useOnItem(f, ...(turned ? [24, 13] : [13, 24]));
    assert.deepEqual(slots(f, 0, 13, 24), [I.FISHING_ROD, I.BLAMISH_OIL, I.SAMPLE_BOTTLE]);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]), [2608]);
    assert.deepEqual(f.animations.map((a) => a.id), [363]);
    await useOnItem(f, ...(turned ? [0, 13] : [13, 0]));
    assert.deepEqual(slots(f, 0, 13, 24), [I.OILY_FISHING_ROD, I.VIAL, I.SAMPLE_BOTTLE]);
    assert.equal(h.shown(f).text, "You rub the oil into the fishing rod.");
    await h.continueLine(f);
    assert.equal(chatbox(f), -1);
  }
});

/** A clear row of Lumbridge's path, walked from the one tile to the other. */
const PATH = [3222, 3218, 0], PATH_END = [3236, 3218, 0], RUBBED = "You rub the oil into the fishing rod.";
const walkTo = (f, [worldX, worldY], run) => f.connection.dispatch([{ type: "move", worldX, worldY, modifierFlags: 0, run }]);
const walking = (f) => f.player.getMovementQueue().hasPendingWork();
/** The oil used on the rod on the way from PATH to PATH_END: `into` ticks after the click, 0 in its own turn. */
async function rubWalking(t, run, into = 2) {
  const f = actor(t, { at: PATH, stage: 1, items: [I.BLAMISH_OIL, I.FISHING_ROD] });
  f.player.setRunning(run);
  settle(f);
  await walkTo(f, PATH_END, run);
  for (let i = 0; i < into; i++) together(f);
  await onItem("BLAMISH_OIL", "FISHING_ROD")(f);
  together(f);
  assert.deepEqual([count(f, I.OILY_FISHING_ROD), count(f, I.VIAL), h.shown(f)?.text], [1, 1, RUBBED]);
  assert.ok(walking(f), "still on the way");
  return f;
}

test("the oily rod's box, opened on a walk or a run, stays up all the way and after it, until it is answered", async (t) => {
  for (const run of [false, true]) for (const into of [0, 1, 2]) {
    const f = await rubWalking(t, run, into), what = `${run ? "running" : "walking"}, ${into} ticks in`;
    let steps = 0;
    for (let i = 0; i < 20 && walking(f); i++) {
      const from = tileOf(f);
      together(f);
      if (String(from) !== String(tileOf(f))) steps++;
      assert.deepEqual([h.shown(f)?.text, chatbox(f)], [RUBBED, 193], `${what}, at ${tileOf(f)}`);
    }
    assert.ok(steps >= 3, what);
    assert.deepEqual(tileOf(f), PATH_END.slice(0, 2), `${what}: the walk isn't cut short`);
    for (let i = 0; i < 5; i++) together(f);
    assert.deepEqual([h.shown(f)?.text, chatbox(f)], [RUBBED, 193], `${what}: after it`);
    await answerNow(f)(true);
    together(f);
    assert.deepEqual([h.shown(f), chatbox(f)], [null, -1], `${what}: answered`);
  }
});

test("the oily rod's box, opened on a walk, ends with a new walk click, a teleport or a forced move, on the way and after it", async (t) => {
  const { "logged out": _, ...out } = WAYS_OUT;
  const ends = { "a walk on": (f) => walkTo(f, [3240, 3218], false), "a walk back": (f) => walkTo(f, PATH, false), ...out };
  for (const run of [false, true]) for (const arrived of [false, true]) for (const [how, end] of Object.entries(ends)) {
    const f = await rubWalking(t, run), what = `${how}, ${run ? "running" : "walking"}, ${arrived ? "after the walk" : "on the way"}`;
    if (arrived) for (let i = 0; i < 20; i++) together(f);
    assert.deepEqual([h.shown(f)?.text, walking(f)], [RUBBED, !arrived], what);
    await end(f);
    together(f); together(f);
    assert.deepEqual([h.shown(f), chatbox(f)], [null, -1], what);
  }
});

test("a lava eel fished: the lines a tick apart, the sound and the cast (41b t961-965)", async (t) => {
  core.RegionManager.loadMapFiles(2890, 9766);
  const f = actor(t, { at: [2890, 9767, 0], stage: 1, items: [I.OILY_FISHING_ROD, I.FISHING_BAIT], level: 99 });
  const spot = h.spawn(f, 4928, [2890, 9766, 0]);
  settle(f);
  await f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 200 && !count(f, I.RAW_LAVA_EEL); i++) together(f);
  const told = f.messages.filter((m) => /line|eel/.test(m.text)).map((m) => [m.tick, m.text, m.type]);
  const from = told[0][0], { SPAM } = core.ChatType;
  assert.deepEqual(told.slice(0, 2), [[from, "You cast out your line...", SPAM], [from + 1, "You attempt to catch an eel.", SPAM]]);
  assert.deepEqual(told.slice(2).map(([, text]) => text), ["You catch a lava eel."]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === 2602).map((c) => c.tick), [from], "lavacast, with the first line");
  assert.deepEqual([...new Set(f.animations.map((a) => a.id))].filter((id) => id === 622 || id === 623), [622], "the cast alone");
});

test("clicks on the eel's spot before the catch change nothing, and one after it casts again (41b t959-968)", async (t) => {
  core.RegionManager.loadMapFiles(2890, 9766);
  for (const rod of [I.OILY_FISHING_ROD, I.OILY_PEARL_FISHING_ROD]) {
    const f = actor(t, { at: [2890, 9767, 0], stage: 1, items: [rod, I.FISHING_BAIT, I.FISHING_BAIT], level: 99 });
    const spot = h.spawn(f, 4928, [2890, 9766, 0]);
    settle(f);
    const click = () => f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: 1 }]);
    const random = t.mock.method(Math, "random", () => 0.999); // no catch, until told
    await click(); await click();
    together(f);
    const from = f.tick, CAST = "You cast out your line...", ATTEMPT = "You attempt to catch an eel.";
    const lines = (text) => f.messages.filter((m) => m.text === text).map((m) => m.tick - from);
    const heard = () => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === 2602).map((c) => c.tick - from);
    for (let i = 1; i <= 9; i++) {
      if ([1, 2, 4, 7].includes(i)) { await click(); await click(); }
      together(f);
    }
    assert.deepEqual([lines(CAST), heard(), lines(ATTEMPT)], [[0], [0], [1]], "one cast, whatever is clicked meanwhile");
    random.mock.mockImplementation(() => 0);
    for (let i = 0; i < 12 && !count(f, I.RAW_LAVA_EEL); i++) together(f);
    assert.equal(count(f, I.RAW_LAVA_EEL), 1);
    random.mock.mockImplementation(() => 0.999);
    const caught = f.tick - from;
    await click(); await click();
    together(f); together(f); together(f);
    assert.deepEqual([lines(CAST), heard(), lines(ATTEMPT)], [[0, caught + 1], [0, caught + 1], [1, caught + 2]], "a new cast after the catch");
    // Gone from the spot and back is a new cast too.
    f.player.moveTo(new core.Location(2890, 9768, 0)); together(f);
    f.player.moveTo(new core.Location(2893, 9771, 0)); together(f); together(f);
    f.player.moveTo(new core.Location(2890, 9767, 0)); together(f); together(f);
    clear(f);
    await click(); together(f); together(f);
    assert.equal(f.messages.filter((m) => m.text === CAST).length, 1);
    random.mock.restore();
  }
});

test("a raw lava eel has no Cook in the pack, and is cooked on a range (41b t999-1002)", async (t) => {
  core.RegionManager.loadMapFiles(3077, 3495);
  const f = actor(t, { at: [3077, 3494, 0], stage: 1, items: [I.RAW_LAVA_EEL] });
  settle(f);
  const { Skill } = core, xp = () => f.player.getSkillManager().getExperience(Skill.COOKING), before = xp();
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: I.RAW_LAVA_EEL, option: "Cook" }]);
  together(f);
  assert.deepEqual([count(f, I.RAW_LAVA_EEL), xp() - before], [1, 0], "it has no Cook of its own");
  await f.connection.dispatch([{ type: "item_on_object", objectId: 12269, x: 3077, y: 3495, itemId: I.RAW_LAVA_EEL, slot: 0, widgetId: 149 << 16 }]);
  for (let i = 0; i < 10; i++) together(f);
  assert.deepEqual([count(f, I.LAVA_EEL), xp() - before], [1, 30]);
  assert.ok(f.messages.some((m) => m.text === "You successfully cook a lava eel."));
});

const ACHIETTIES_WARNING = "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it.";
for (const [name, options, warned, stage] of [
  ["low levels are warned, and the quest starts", { level: 1 }, true, 1],
  ["the levels had, there is no warning", { level: 53 }, false, 1],
  ["too few Quest points still end the talk", { level: 53, questPoints: 54 }, false, 0],
]) {
  test(`Achietties: ${name} (Wiki transcript)`, async (t) => {
    const { level, questPoints = 60 } = options, said = [];
    const f = actor(t, { at: beside(NPC.ACHIETTIES), level, attributes: { [h.QuestRuntime.QUEST_POINTS_ATTRIBUTE]: questPoints } });
    await h.talk(f, h.spawn(f, ...NPC.ACHIETTIES));
    for (let line; (line = h.shown(f)) && said.length < 20;) {
      said.push(line.text.replace(/<br>/g, " "));
      if (line.who === "menu") await h.choose(f, said.length < 6 ? "Yes." : "I'll start looking for all those things then.");
      else await h.continueLine(f);
    }
    assert.equal(said.includes(ACHIETTIES_WARNING), warned, said.join(" / "));
    assert.equal(said.includes("You do not meet all of the requirements to start the Heroes' Quest."), stage === 0, said.join(" / "));
    assert.equal(h.stage(f), stage);
  });
}

/** The chat animation, speaker and words of every chatbox of the recorded talks, in order, read off the recordings' own packets. */
const RECORDED_TALKS = {
  "2f8 t152-182": ["ACHIETTIES", 0, [], ["Yes.", "I'll start looking for all those things then."], [
    [588, "npc", "Greetings. Welcome to the Heroes' Guild."],
    [589, "npc", "Only the greatest heroes of this land may gain entrance to this guild."],
    [554, "player", "I'm a hero. May I apply to join?"],
    [590, "npc", "Well, you seem to meet our initial requirements, so you may now begin the tasks to earn membership in the Heroes' Guild."],
    [590, "npc", "The three items required for entrance are: An Entranan Firebird feather, a Master Thieves' armband, and a cooked Lava Eel."],
    [588, "player", "I'll start looking for all those things then."],
    [588, "npc", "Good luck with that."],
  ]],
  "138 t223-244": ["STRAVEN", 1, [], [], [
    [555, "player", "How would I go about getting a Master Thief armband?"],
    [588, "npc", "Ooh... tricky stuff. Took me YEARS to get that rank."],
    [591, "npc", "Well, what some of the more aspiring thieves in our gang are working on right now is to steal some very valuable candlesticks from Scarface Pete - the pirate leader on Karamja."],
    [589, "npc", "His security is excellent, and the target very valuable so that might be enough to get you the rank."],
    [589, "npc", "Go talk to our man Alfonse, the waiter in the Shrimp and Parrot."],
    [588, "npc", "Use the secret word 'gherkin' to show you're one of us."],
  ]],
  "138 t366-377": ["ALFONSE", 2, [], ["Do you sell Gherkins?"], [
    [589, "npc", "Welcome to the Shrimp and Parrot. Would you like to order, sir?"],
    [554, "player", "Do you sell Gherkins?"],
    [568, "npc", "Hmmmm Gherkins eh? Ask Charlie the cook, round the back. He may have some 'gherkins' for you!"],
  ]],
  "138 t441-487": ["CHARLIE", 3, [], ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."], [
    [614, "npc", "Hey! What are you doing back here?"],
    [588, "player", "I'm looking for a gherkin..."],
    [568, "npc", "Aaaaaah... a fellow Phoenix! So, tell me compadre... what brings you to sunny Brimhaven?"],
    [588, "player", "I want to steal Scarface Pete's candlesticks."],
    [591, "npc", "Ah yes, of course. The candlesticks. Well, I have to be honest with you compadre, we haven't made much progress in that task ourselves so far. We can however offer"],
    [591, "npc", "a little assistance. The setting up of this restaurant was the start of things; we have a secret door out the back of here that leads through the back of Mr Olbors' garden."],
    [591, "npc", "Now, at the other side of Mr Olbors' garden, is an old side entrance to Scarface Pete's mansion. It seems to have been blocked off from the rest of the mansion some years ago"],
    [591, "npc", "and we can't seem to find a way through. We're positive this is the key to entering the house undetected however, and I promise to let you know if we find anything there."],
    [554, "player", "Mind if I check it out for myself?"],
    [568, "npc", "Not at all! The more minds we have working on the problem, the quicker we get that loot!"],
  ]],
  "138 t738-760": ["STRAVEN", 5, ["PETES_CANDLESTICK"], [], [
    [567, "player", "I have retrieved a candlestick!"],
    [589, "npc", "Hmmm. Not bad, not bad. Let's see it, make sure it's genuine."],
    [554, "player", "So is this enough to get me a Master Thief armband?"],
    [588, "npc", "Hmm..."],
    [588, "npc", "I dunno..."],
    [589, "npc", "Aww, go on then. I suppose I'm in a generous mood today."],
  ]],
  "41b t567-593": ["GERRANT", 1, [], ["I want to find out how to catch a lava eel."], [
    [589, "npc", "Welcome! You can buy fishing equipment at my store. We'll also buy anything you catch off you."],
    [588, "player", "I want to find out how to catch a lava eel."],
    [557, "npc", "Lava eels eh? That's a tricky one that is, you'll need a lava-proof fishing line. The method for making this would be to take an ordinary fishing rod, and then cover it with the fire-proof Blamish Oil."],
    [590, "npc", "You know... thinking about it... I may have a jar of Blamish Slime around here somewhere... Now where did I put it?"],
    [569, "npc", "Aha! Here it is! Take this slime, mix it with some Harralander and water and you'll have the Blamish Oil you need for treating your fishing rod."],
  ]],
  "41b t1900-1923": ["ACHIETTIES", 6, ["FIRE_FEATHER", "LAVA_EEL", "THIEVES_ARMBAND"], [], [
    [588, "npc", "Greetings. Welcome to the Heroes' Guild."],
    [588, "npc", "How goes thy quest adventurer?"],
    [567, "player", "I have all the required items."],
    [590, "npc", "I see that you have. Well done; Now, to complete the quest, and gain entry to the Heroes' Guild in your final task all that you have to do is..."],
    [571, "player", "W-what? What do you mean? There's MORE???"],
    [590, "npc", "I'm sorry, I was just having a little fun with you. Just a little Heroes' Guild humour there. What I really meant was"],
    [569, "npc", "Congratulations! You have completed the Heroes' Guild entry requirements! You will find the door now open for you! Enter, Hero! And take this reward!"],
  ]],
};
/** Plays a talk; the animation, speaker and words of each chatbox sent, in order. */
async function headsOf(f, npc, picks = []) {
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation, sent = [];
  sender.sendInterfaceAnimation = function (widget, id) {
    if ([217, 231].includes(widget >>> 16)) sent.push([id, widget >>> 16 === 217 ? "player" : "npc"]);
    return animate.call(this, widget, id);
  };
  const said = await h.converse(f, () => h.talk(f, npc), picks);
  sender.sendInterfaceAnimation = animate;
  const lines = said.filter((line) => !line.startsWith("MENU") && !/^(Item)?Statement/.test(line)).map((line) => line.slice(line.indexOf(": ") + 2));
  assert.equal(sent.length, lines.length);
  return sent.map((head, i) => [...head, lines[i]]);
}

for (const [ticks, [who, stage, items, picks, heads]] of Object.entries(RECORDED_TALKS)) {
  test(`the heads of ${who}'s talk (${ticks})`, async (t) => {
    const f = actor(t, { at: beside(NPC[who]), stage, items: items.map((name) => I[name]) });
    assert.deepEqual(await headsOf(f, h.spawn(f, ...NPC[who]), picks), heads);
  });
}

test("the table of heads holds every recorded line, each by its speaker, and no other", () => {
  const { $comment, ...table } = require("../plugins/quests/data/heroes-quest-chatheads.json");
  const recorded = {};
  for (const [who, , , , heads] of Object.values(RECORDED_TALKS)) {
    const met = core.NpcDefinition.forId(NPC[who][0]).getName();
    recorded[met] ??= { npc: {}, player: {} };
    for (const [animation, speaker, words] of heads) recorded[met][speaker][words] = animation;
  }
  assert.deepEqual(table, recorded);
  assert.equal(Object.values(table).flatMap(({ npc, player }) => [...Object.keys(npc), ...Object.keys(player)]).length, 43);
});

test("no recorded head for another person who says the words, nor for any talk once the quest is done", async (t) => {
  const DEFAULT = 589;
  for (const stage of [0, 1, 2, 5, 6, 15]) {
    const f = actor(t, { at: beside(NPC.CHARLIE), stage });
    const heads = await headsOf(f, h.spawn(f, ...NPC.CHARLIE));
    assert.ok(heads.length > 0);
    assert.ok(heads.every(([id]) => id === DEFAULT), `Charlie at stage ${stage}: ${JSON.stringify(heads)}`);
  }
  const f = actor(t, { at: beside(NPC.ACHIETTIES), stage: 15 });
  assert.deepEqual(await headsOf(f, h.spawn(f, ...NPC.ACHIETTIES)), [[DEFAULT, "npc", "Greetings. Welcome to the Heroes' Guild."]]);
});

test("an armband on the floor, in a grave or at Death's Office is not lost (Straven, Katrine)", async (t) => {
  const stored = (f) => {
    const state = { player: f.player, grave: null, office: [] };
    h.PM.emitCustomEvent("gravestones:state", state);
    const holds = (entries) => (entries ?? []).some((entry) => entry?.id === I.THIEVES_ARMBAND);
    return holds(state.grave?.items) ? "grave" : holds(state.office) ? "office" : null;
  };
  for (const [who, gang, stage] of [["STRAVEN", PHOENIX, 6], ["KATRINE", BLACK_ARM, 13]]) {
    const f = actor(t, { at: beside(NPC[who]), gang, stage, items: [I.THIEVES_ARMBAND] });
    settle(f);
    const askAgain = async (where) => {
      const npc = h.spawn(f, ...NPC[who]);
      f.player.moveTo(new core.Location(...beside(NPC[who])));
      settle(f);
      await h.converse(f, () => h.talk(f, npc));
      core.World.getNpcs().remove(npc);
      assert.equal(count(f, I.THIEVES_ARMBAND), 0, `${who}, ${where}`);
    };
    f.player.getInventory().deleteNumber(I.THIEVES_ARMBAND, 1);
    core.ItemOnGroundManager.registerLocation(f.player, new core.Item(I.THIEVES_ARMBAND, 1), f.player.getLocation().clone());
    await askAgain("floor");
    for (const item of floor(I.THIEVES_ARMBAND)) core.ItemOnGroundManager.deregister(item);
    // A real death with dearer things to keep, and the grave's end.
    for (const id of [I.THIEVES_ARMBAND, I.ABYSSAL_WHIP, I.DRAGON_BATTLEAXE, I.RUNE_PLATEBODY, I.RUNE_PLATELEGS]) give(f, id);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    for (let i = 0; i < 20; i++) together(f);
    assert.equal(stored(f), "grave", who);
    await askAgain("grave");
    h.PM.emitCustomEvent("gravestones:expire", { player: f.player });
    assert.equal(stored(f), "office", who);
    await askAgain("office");
  }
});

test("with a full pack Gerrant and Trobert hand nothing over, on the floor neither, and do with room", async (t) => {
  for (const [who, gang, stage, item, picks, after] of [
    ["GERRANT", PHOENIX, 1, "BLAMISH_SNAIL_SLIME", ["I want to find out how to catch a lava eel."], 1],
    ["TROBERT", BLACK_ARM, 8, "ID_PAPERS", ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"], 9],
  ]) {
    const f = actor(t, { at: beside(NPC[who]), gang, stage });
    const npc = h.spawn(f, ...NPC[who]);
    give(f, I.BRONZE_DAGGER, 28);
    await h.converse(f, () => h.talk(f, npc), picks);
    assert.deepEqual([count(f, I[item]), floor(I[item]).length, h.stage(f), texts(f)], [0, 0, stage, ["You don't have enough inventory space."]], who);
    f.player.getInventory().deleteAtSlot(0, 1);
    await h.converse(f, () => h.talk(f, npc), picks);
    assert.deepEqual([count(f, I[item]), h.stage(f)], [1, after], who);
  }
});

// --- Two players ----------------------------------------------------------------------------------------

const keyringOnFloor = () => floor(I.GRIPS_KEYRING);
function clearKeyrings() {
  for (const item of keyringOnFloor()) core.ItemOnGroundManager.deregister(item);
}
const take = (f, item) => f.connection.dispatch([{ type: "ground_item_action", itemId: item.getItem().getId(), x: item.getPosition().getX(), y: item.getPosition().getY(), optionIndex: 3 }]);

// Stage 6: the Phoenix member has handed the candlestick in and wears the armband, and the partner still needs the keyring.
for (const [stage, after, candlesticks] of [[4, 5, 1], [5, 5, 1], [6, 6, 0], [15, 15, 0]]) {
  test(`a Phoenix member's kill at stage ${stage}: the keyring lies in the partner's sight at once, for 199 ticks, and the partner takes it (138 t587-593)`, async (t) => {
    t.after(clearKeyrings);
    const shooter = actor(t, { at: [2780, 3198, 0], stage });
    const partner = actor(t, { at: [2776, 3197, 0], gang: BLACK_ARM, stage: 11 });
    settle(shooter, partner);
    for (const lasts of [true, false]) {
      const grip = h.spawn(shooter, NPC.GRIP[0], [2774, 3197, 0]);
      equip(shooter);
      grip.setHitpoints(1);
      const dying = deathBegins(grip, 836);
      await shooter.connection.dispatch([{ type: "npc_option", index: grip.getIndex(), clickType: 2 }]);
      for (let i = 0; i < 90 && grip.isRegistered(); i++) together(shooter, partner);
      assert.equal(grip.isRegistered(), false);
      assert.equal(core.World.getProcessCycle() - dying.at, 2);
      assert.equal(keyringOnFloor().length, 1);
      const [keyring] = keyringOnFloor();
      // A missed arrow can give Grip time to pursue the shooter before he dies.
      const at = grip.getLocation();
      assert.deepEqual([keyring.getPosition().getX(), keyring.getPosition().getY(), keyring.getPosition().getZ()],
        [at.getX(), at.getY(), at.getZ()]);
      if (lasts) {
        assert.deepEqual([keyring.getOwner(), keyring.getState(), keyring.getDespawnDelay()], [undefined, core.GroundItemState.SEEN_BY_EVERYONE, 199]);
        for (let i = 0; i < 197; i++) together(shooter, partner);
        assert.equal(keyringOnFloor().length, 1, "still there");
        together(shooter, partner);
        assert.equal(keyringOnFloor().length, 0, "gone by then");
        continue;
      }
      await take(partner, keyring);
      for (let i = 0; i < 12; i++) together(shooter, partner);
      assert.equal(count(partner, I.GRIPS_KEYRING), 1);
      assert.equal(keyringOnFloor().length, 0);
    }
    assert.deepEqual([count(shooter, I.PETES_CANDLESTICK), floor(I.PETES_CANDLESTICK).length], [candlesticks, 0]);
    assert.equal(h.stage(shooter), after);
    assert.equal(h.stage(partner), 11, "the partner's own stage waits for the chest");
  });
}

/** One Attack click on a Grip of one Hitpoint, and the ticks until he is gone. Is he? */
async function clickGrip(f, others = [], most = 90) {
  const grip = h.spawn(f, NPC.GRIP[0], [2774, 3197, 0]);
  equip(f);
  grip.setHitpoints(1);
  await f.connection.dispatch([{ type: "npc_option", index: grip.getIndex(), clickType: 2 }]);
  for (let i = 0; i < most && grip.isRegistered(); i++) together(f, ...others);
  const gone = !grip.isRegistered();
  if (!gone) core.World.getNpcs().remove(grip);
  return gone;
}

// Every stage of either gang, by a real Attack click. Those who may kill him: the stage after, the candlesticks given, whose the keyring is.
const GRIP_KILLS = {
  [PHOENIX]: { 4: [5, 1, "anyone's"], 5: [5, 1, "anyone's"], 6: [6, 0, "anyone's"], 15: [15, 0, "anyone's"] },
  [BLACK_ARM]: { 11: [11, 0, "the killer's"], 12: [12, 0, "the killer's"] },
};
for (const [name, gang, from, stages] of [
  ["a Phoenix member", PHOENIX, [2780, 3198, 0], [0, 1, 2, 3, 4, 5, 6, 15]],
  ["a Black Arm member", BLACK_ARM, [2776, 3197, 0], [0, 1, 7, 8, 9, 10, 11, 12, 13, 15]],
  ["a player of neither gang", 0, [2776, 3197, 0], [0]],
]) {
  for (const stage of stages) {
    const [after, candlesticks, whose] = GRIP_KILLS[gang]?.[stage] ?? [stage, 0, null];
    test(`${name} at stage ${stage} clicks Attack on Grip: ${whose ? `he dies and one keyring falls, ${whose}` : "refused, and nothing falls"}`, async (t) => {
      t.after(clearKeyrings);
      const f = actor(t, { at: from, gang, stage });
      settle(f);
      assert.equal(await clickGrip(f, [], whose ? 90 : 20), whose !== null, "he dies");
      const owners = keyringOnFloor().map((item) => item.getOwner());
      assert.deepEqual(owners, whose ? [whose === "anyone's" ? undefined : f.player.getUsername()] : []);
      assert.deepEqual([h.stage(f), count(f, I.PETES_CANDLESTICK), floor(I.PETES_CANDLESTICK).length], [after, candlesticks, 0]);
    });
  }
}

for (const stage of [6, 15]) {
  test(`a helper at stage ${stage} who has a keyring, carried, worn or banked, leaves no second one`, async (t) => {
    t.after(clearKeyrings);
    const keyring = () => new core.Item(I.GRIPS_KEYRING, 1);
    for (const [where, put] of Object.entries({
      carried: (f) => give(f, I.GRIPS_KEYRING),
      worn: (f) => f.player.getEquipment().setItem(core.Equipment.RING_SLOT, keyring()),
      banked: (f) => f.player.getBank(0).add(keyring(), false),
      nowhere: () => {},
    })) {
      const f = actor(t, { at: [2780, 3198, 0], stage });
      settle(f);
      put(f);
      assert.equal(await clickGrip(f), true, where);
      assert.deepEqual([keyringOnFloor().length, count(f, I.PETES_CANDLESTICK), h.stage(f)], [where === "nowhere" ? 1 : 0, 0, stage], where);
      clearKeyrings();
    }
  });
}

test("the candlestick handed in before the partner has the keyring, which is then lost: another kill leaves them another", async (t) => {
  t.after(clearKeyrings);
  const shooter = actor(t, { at: [2780, 3198, 0], stage: 4 });
  const partner = actor(t, { at: [2776, 3197, 0], gang: BLACK_ARM, stage: 11 });
  settle(shooter, partner);
  assert.equal(await clickGrip(shooter, [partner]), true);
  assert.deepEqual([keyringOnFloor().length, h.stage(shooter)], [1, 5]);
  shooter.player.moveTo(new core.Location(...beside(NPC.STRAVEN)));
  together(shooter, partner);
  const straven = h.spawn(shooter, ...NPC.STRAVEN);
  await h.converse(shooter, () => h.talk(shooter, straven), []);
  assert.deepEqual([h.stage(shooter), count(shooter, I.PETES_CANDLESTICK), count(shooter, I.THIEVES_ARMBAND)], [6, 0, 1]);
  for (let i = 0; i < 200 && keyringOnFloor().length; i++) together(shooter, partner);
  assert.equal(keyringOnFloor().length, 0, "nobody took it in time");
  shooter.player.moveTo(new core.Location(2780, 3198, 0));
  together(shooter, partner);
  assert.equal(await clickGrip(shooter, [partner]), true);
  assert.equal(keyringOnFloor().length, 1, "another for the partner");
  await take(partner, keyringOnFloor()[0]);
  for (let i = 0; i < 12; i++) together(shooter, partner);
  assert.deepEqual([count(partner, I.GRIPS_KEYRING), keyringOnFloor().length], [1, 0]);
  assert.deepEqual([h.stage(shooter), count(shooter, I.PETES_CANDLESTICK), count(shooter, I.THIEVES_ARMBAND), h.stage(partner)], [6, 0, 1, 11]);
});

test("a killer who goes as Grip falls: one keyring for the partner at most, and Grip is gone", async (t) => {
  t.after(clearKeyrings);
  for (const [way, leave] of Object.entries({ ...WAYS_OUT, "one step away": (f) => f.player.moveTo(new core.Location(2781, 3197, 0)) })) {
    const shooter = actor(t, { at: [2780, 3198, 0], stage: 4 });
    const partner = actor(t, { at: [2776, 3197, 0], gang: BLACK_ARM, stage: 11 });
    settle(shooter, partner);
    equip(shooter);
    const grip = h.spawn(shooter, NPC.GRIP[0], [2774, 3197, 0]);
    grip.setHitpoints(1);
    await shooter.connection.dispatch([{ type: "npc_option", index: grip.getIndex(), clickType: 2 }]);
    for (let i = 0; i < 90 && grip.getHitpoints() > 0; i++) together(shooter, partner);
    assert.equal(grip.getHitpoints(), 0);
    await leave(shooter);
    for (let i = 0; i < 12; i++) together(shooter, partner);
    assert.equal(grip.isRegistered(), false, way);
    // Nobody is credited with a kill whose killer has left the world: no keyring, and the quest where it was.
    const credited = way !== "logged out";
    assert.deepEqual([keyringOnFloor().length, h.stage(shooter)], credited ? [1, 5] : [0, 4], way);
    if (!credited) continue;
    await take(partner, keyringOnFloor()[0]);
    for (let i = 0; i < 6; i++) together(partner);
    assert.deepEqual([count(partner, I.GRIPS_KEYRING), keyringOnFloor().length], [1, 0], way);
    for (const left of floor(I.PETES_CANDLESTICK)) core.ItemOnGroundManager.deregister(left);
  }
});

test("Grip's death is one player's: who hurt him most, by arrow, recoil or Vengeance, whoever's hit is the last", async (t) => {
  const { CombatFactory } = core;
  const last = {
    recoil: (who, grip) => CombatFactory.handleRecoil(who.player, grip, 10),
    vengeance: (who, grip) => CombatFactory.handleVengeance(who.player, grip, 4),
  };
  // Who has done the most, and who gives the last points of damage: the Phoenix member, the deputy, or a third player no part of this.
  for (const most of ["phoenix", "black", "third"]) for (const finisher of ["phoenix", "black", "third"]) for (const [how, finish] of Object.entries(last)) {
    const players = {
      phoenix: actor(t, { at: [2780, 3198, 0], stage: 4 }), black: actor(t, { at: [2776, 3197, 0], gang: BLACK_ARM, stage: 11 }),
      third: actor(t, { at: [2775, 3198, 0], stage: 0 }),
    };
    const { phoenix, black, third } = players, label = `${most}, ${finisher}'s ${how}`;
    settle(phoenix, black, third);
    const grip = h.spawn(phoenix, NPC.GRIP[0], [2774, 3197, 0]);
    grip.getCombat().addDamage(players[most].player, 30);
    grip.setHitpoints(1);
    finish(players[finisher], grip);
    for (let i = 0; i < 12; i++) together(phoenix, black, third);
    assert.equal(grip.isRegistered(), false, label);
    assert.deepEqual([h.stage(phoenix), h.stage(black), h.stage(third)], [most === "phoenix" ? 5 : 4, 11, 0], label);
    assert.deepEqual([count(phoenix, I.PETES_CANDLESTICK), count(black, I.PETES_CANDLESTICK), count(third, I.PETES_CANDLESTICK)], [most === "phoenix" ? 1 : 0, 0, 0], label);
    const lying = keyringOnFloor();
    assert.equal(lying.length, most === "third" ? 0 : 1, label);
    if (!lying.length) continue;
    assert.equal(core.ItemOnGroundManager.canSee(third.player, lying[0]), most === "phoenix", label);
    await take(black, lying[0]);
    for (let i = 0; i < 5; i++) together(phoenix, black, third);
    assert.equal(count(black, I.GRIPS_KEYRING), 1, `${label}: the deputy has the keyring`);
  }
});
