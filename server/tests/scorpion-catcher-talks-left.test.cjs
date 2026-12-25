// Run after `yarn build`: node --test tests/scorpion-catcher-talks-left.test.cjs
// Every talk of Scorpion Catcher, broken off at every box: a player who dies, teleports or is moved away gets nothing from
// continuing it, a click or another chat in its place gives nothing either, and that other chat stays and answers for itself.
// Ours: no public recording continues such a line. Real players, packets, maps and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, home, readyToTeleport, logout, each, OTHER_BOXES, box, widget } = require("./helpers/tears-of-guthix-interrupts.cjs");

h.key = "scorpion_catcher";
const [THORMAC, SEER, PEKSA, VELRAK, ABBOT] = [5232, 5231, 2872, 4925, 2577];
const BLOODY_TOP = 6064, MOURNER_DISGUISE = 2;
const [CAGE, TAVERLEY_CAGE, FULL_CAGE, DUSTY_KEY, COINS, AIR_BATTLESTAFF, MYSTIC_AIR_STAFF] = [456, 457, 463, 1590, 995, 1397, 1405];
const JOINED_VARBIT = 4907, STARTED_VARP = 76, ENCHANT = 332;
const CRAWL = "alfred-grimhands-barcrawl", ABBOT_LADDER = 2641;
/** Longer than the mirror, a death or a cast. */
const SETTLE = 25;

const TOWER = [2702, 3405, 3], SEERS = [2710, 3484, 0], HELMETS = [3076, 3428, 0], CELL = [2931, 9689, 0], MONASTERY = [3057, 3484, 0];
const TALKS = {
  "Thormac, the start": { npc: THORMAC, at: TOWER, stage: 0, done: [CRAWL], picks: ["What do you need assistance with?", "Yes."] },
  "Thormac, the start turned down": { npc: THORMAC, at: TOWER, stage: 0, done: [CRAWL], picks: ["What do you need assistance with?", "No."] },
  "Thormac, how goes your quest": { npc: THORMAC, at: TOWER, stage: 1, items: [CAGE], picks: [] },
  "the Seer's mirror": { npc: SEER, at: SEERS, stage: 1, items: [CAGE], picks: ["I need to locate some scorpions."] },
  "the Seer's mirror again": { npc: SEER, at: SEERS, stage: 2, items: [CAGE], picks: ["Where did you say that scorpion was again?"] },
  "the Seer on the other two": { npc: SEER, at: SEERS, stage: 2, items: [TAVERLEY_CAGE], picks: ["I've retrieved the scorpion from near the spiders."] },
  "Peksa's brother": { npc: PEKSA, at: HELMETS, stage: 2, items: [CAGE], picks: ["I've heard you have a small scorpion in your possession."] },
  "Peksa's shop": { npc: PEKSA, at: HELMETS, stage: 2, items: [CAGE], picks: ["I could be, yes."] },
  "Thormac, the hand-in": { npc: THORMAC, at: TOWER, stage: 2, items: [FULL_CAGE], picks: [] },
  "Thormac's enchanting": { npc: THORMAC, at: TOWER, stage: 4, items: [AIR_BATTLESTAFF], coins: 80000, picks: ["You said you'd enchant my battlestaff for me."] },
  "Velrak's key": { npc: VELRAK, at: CELL, stage: 2, items: [CAGE], picks: ["So... do you know anywhere good to explore?", "Yes please!"] },
  "Abbot Langley at the ladder": { npc: ABBOT, at: MONASTERY, stage: 2, items: [CAGE], ladder: true, picks: ["Well can I join your order?"] },
  "Abbot Langley": { npc: ABBOT, at: MONASTERY, stage: 2, items: [CAGE], picks: ["How do I get further into the monastery?", "Well can I join your order?"] },
};

before(async () => {
  await h.setup([[2702, 3405], [2710, 3484], [3076, 3428], [2931, 9689], [3057, 3484], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

async function begin(t, talk) {
  const f = h.actor(t, { at: talk.at, stage: talk.stage, items: talk.items ?? [], done: talk.done ?? [], attributes: { "account:onboarded": true } });
  f.player.getSkillManager().setMaxLevel(h.core.Skill.PRAYER, 31);
  if (talk.coins) f.player.getInventory().add(new h.core.Item(COINS, talk.coins), false);
  readyToTeleport(f);
  h.tick(f);
  const npc = h.spawn(f, talk.npc, [talk.at[0] + 1, talk.at[1], talk.at[2]]);
  f.picks = [...talk.picks];
  if (talk.ladder) await h.clickObject(f, ABBOT_LADDER, [3057, 3483]);
  else await h.talk(f, npc);
  assert.ok(h.shown(f), "the talk opened");
  return f;
}

/** Continues the box, or answers the menu with the talk's next pick. False once the talk is over. */
async function step(f) {
  const shown = h.shown(f);
  if (!shown) return false;
  if (shown.who !== "menu") await h.continueLine(f);
  else if (f.picks.length) await h.choose(f, f.picks.shift());
  else return false;
  // The mirror: the chatbox is closed while the Seer looks into it.
  for (let i = 0; i < 15 && !h.shown(f) && f.player.getDialogueManager().isActive(); i++) h.tick(f);
  return h.shown(f) !== null;
}

async function boxes(talk) {
  return each(async (t) => {
    const f = await begin(t, talk);
    let count = 1;
    while (await step(f)) count++;
    return count;
  });
}
async function atBox(t, talk, index) {
  const f = await begin(t, talk);
  for (let i = 0; i < index; i++) assert.ok(await step(f));
  return f;
}

const amount = (f, id) => f.player.getInventory().getAmount(id)
  + h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === id).length;
const FORCED_TICKS = 5;
/** A real forced move, two tiles south, that has yet to land. */
function forcedMove(f) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, FORCED_TICKS, new ForceMovement(f.player.getLocation().clone(), new Location(0, -2, 0), 0, 60, 2, -1)));
  assert.ok(f.player.getForceMovement());
}

/** The boxes a feature sends on their own, over whatever is up, as features send them. */
const LONE_BOXES = {
  "a lone message box (229)": (f) => h.core.StatementDialogue.send(f.player, "Something else."),
  "a lone item box (193)": (f) => h.core.ItemStatementDialogue.send(f.player, h.core.ItemIdentifiers.CHISEL, "Something else."),
  "a lone player box (217)": (f) => h.core.PlayerDialogue.send(f.player, "Something else.", 588),
  "a lone NPC box (231)": (f) => new h.core.NpcDialogue(0, h.core.NpcIdentifiers.HANS, "Something else.").send(f.player),
};
const CONTINUE_CHILD = { 229: 4, 193: 0, 217: 5, 231: 5 };
/** The client's Continue on the box that is up. */
const resume = (f) => ({ type: "dialogue_continue", widgetId: (box(f)[0] << 16) | CONTINUE_CHILD[box(f)[0]], childIndex: box(f)[0] === 193 ? 0 : -1 });

/** What the quest's talks could have moved on or given. */
const progress = (f) => ({
  stage: h.stage(f), varp: f.player.getPacketSender().getVarp(STARTED_VARP), points: f.player.getAttribute("quest.points") ?? 0,
  strength: f.player.getSkillManager().getExperience(h.core.Skill.STRENGTH), joined: f.player.getPacketSender().getVarbit(JOINED_VARBIT) || 0,
  interface: f.player.getInterfaceId(),
});
const HANDED_OUT = [CAGE, DUSTY_KEY, MYSTIC_AIR_STAFF];
const held = (f) => HANDED_OUT.map((id) => amount(f, id));
/** Nothing gained; a death can lose what was held. */
function assertNothing(f, was, had, label) {
  assert.deepEqual(progress(f), was, label);
  held(f).forEach((count, i) => assert.ok(count <= had[i], `${label}: item ${HANDED_OUT[i]}`));
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: continued by a player who has left, it does nothing`, async () => {
    const count = await boxes(talk);
    for (const [way, leave] of Object.entries(AWAY)) for (const settled of way === "a move" ? [true] : [false, true]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${way}${settled ? "" : " still under way"}, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i);
      const was = progress(f), had = held(f), pick = f.picks[0];
      f.messages.length = 0;
      const reply = h.shown(f).who === "menu"
        ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf(pick) + 1 }
        : { type: "dialogue_continue", widgetId: (box(f)[0] << 16) | (box(f)[0] === 193 ? 0 : 5), childIndex: box(f)[0] === 193 ? 0 : -1 };
      await leave(f);
      if (settled) h.ticks(f, way === "a move" ? 1 : SETTLE);
      await f.connection.dispatch([reply]);
      h.ticks(f, SETTLE);
      assert.ok(home(f), `${label}: away`);
      assertNothing(f, was, had, label);
      assert.equal(h.shown(f), null, `${label}: no line or menu left up`);
      assert.equal(box(f)[0], -1, `${label}: no box left up`);
      assert.ok(!f.messages.some(({ text }) => /cage|quest|seer|Velrak|enchant/i.test(text)), `${label}: ${JSON.stringify(f.messages)}`);
    });
  });

  test(`${name}: continued while a forced move has the player, it does nothing, then or once it lands`, async () => {
    const count = await boxes(talk);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = held(f), pick = f.picks[0];
      f.messages.length = 0;
      const reply = h.shown(f).who === "menu"
        ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf(pick) + 1 }
        : resume(f);
      forcedMove(f);
      await f.connection.dispatch([reply]);
      f.connection.processTurnPackets();
      assert.ok(f.player.getForceMovement(), `${label}: still under way`);
      assertNothing(f, was, had, label);
      h.ticks(f, SETTLE);
      assertNothing(f, was, had, label);
      assert.equal(box(f)[0], -1, `${label}: no box left up`);
      assert.ok(!f.messages.some(({ text }) => /cage|quest|seer|Velrak|enchant/i.test(text)), `${label}: ${JSON.stringify(f.messages)}`);
    });
  });

  test(`${name}: another box over it is continued for itself, on the tick it comes or later`, async () => {
    const count = await boxes(talk);
    for (const [other, open] of Object.entries(LONE_BOXES)) for (const wait of [0, 1, 3]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${other} ${wait} ticks on, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = held(f);
      open(f);
      h.ticks(f, wait);
      const said = f.said.length;
      await f.connection.dispatch([resume(f)]);
      f.connection.processTurnPackets();
      assert.equal(box(f)[0], -1, `${label}: its one Continue closes it`);
      h.ticks(f, SETTLE);
      assert.equal(box(f)[0], -1, `${label}: and nothing of the talk comes back`);
      assert.deepEqual(f.said.slice(said), [], label);
      assertNothing(f, was, had, label);
    });
  });

  test(`${name}: a box with an owner of its own stays when the player is moved away`, async () => {
    const count = await boxes(talk), owner = {};
    for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = held(f), sender = f.player.getPacketSender();
      sender.withChatboxOwner(owner, () => h.core.StatementDialogue.send(f.player, "Something else."));
      f.player.moveTo(new h.core.Location(3222, 3218, 0));
      h.ticks(f, 3);
      assert.deepEqual(box(f), [229, owner], label);
      await f.connection.dispatch([resume(f)]);
      h.ticks(f, 2);
      assert.equal(box(f)[0], -1, `${label}: its own Continue closes it`);
      assertNothing(f, was, had, label);
    });
  });

  test(`${name}: another click or a logout gives nothing`, async () => {
    const count = await boxes(talk);
    for (const [way, click] of Object.entries({ ...CLICKS, "a logout": logout })) for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await atBox(t, talk, i), was = progress(f), had = held(f);
      await click(f);
      h.ticks(f, SETTLE);
      assertNothing(f, was, had, `${way}, box ${i + 1} of ${count}`);
    });
  });

  test(`${name}: another chat in its place stays, and nothing more of the talk comes`, async () => {
    const count = await boxes(talk);
    for (const [other, open] of Object.entries(OTHER_BOXES)) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${other}, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = held(f);
      open(f);
      const up = box(f);
      h.ticks(f, SETTLE);
      assertNothing(f, was, had, label);
      assert.deepEqual(box(f), up, label);
    });
  });
}

const intoTheMirror = async (t) => {
  const f = await begin(t, TALKS["the Seer's mirror"]);
  while (!/^Let me look into my looking glass/.test(h.shown(f)?.text)) await step(f);
  await h.continueLine(f);
  return f;
};
const MIRROR = /mirror|smoothes/;

test("the mirror ends for a player who leaves on any tick of it, or whose chat another takes", async () => {
  for (const [way, leave] of Object.entries({ ...AWAY, "a forced move": forcedMove, ...OTHER_BOXES, Escape: CLICKS.Escape, "a one-tile walk": CLICKS["a one-tile walk"], "a logout": logout })) {
    for (let ticks = 0; ticks < 12; ticks++) await each(async (t) => {
      const label = `${way}, tick ${ticks}`, f = await intoTheMirror(t), was = progress(f), had = held(f);
      h.ticks(f, ticks);
      f.messages.length = 0;
      await leave(f);
      const up = box(f);
      h.ticks(f, SETTLE);
      assertNothing(f, was, had, label);
      if (way === "Escape" || way === "a one-tile walk" || way === "a logout") return;
      assert.ok(!f.messages.some(({ text }) => MIRROR.test(text)), `${label}: ${JSON.stringify(f.messages)}`);
      assert.deepEqual(box(f), Object.hasOwn(OTHER_BOXES, way) ? up : [-1, undefined], label);
    });
  }
});

test("a box over the mirror is continued for itself, on the tick it comes, and the mirror is over", async () => {
  for (const [other, open] of Object.entries(LONE_BOXES)) for (let ticks = 0; ticks < 12; ticks++) await each(async (t) => {
    const label = `${other}, tick ${ticks}`, f = await intoTheMirror(t), was = progress(f), had = held(f);
    h.ticks(f, ticks);
    f.messages.length = 0;
    open(f);
    await f.connection.dispatch([resume(f)]);
    f.connection.processTurnPackets();
    assert.equal(box(f)[0], -1, label);
    h.ticks(f, SETTLE);
    assert.equal(box(f)[0], -1, label);
    assert.ok(!f.messages.some(({ text }) => MIRROR.test(text)), `${label}: ${JSON.stringify(f.messages)}`);
    assertNothing(f, was, had, label);
  });
});

/** The Seer's Talk-to outside this quest's active stages. */
test("the Seer's own talk and Mourning's End Part I's have no owner of this quest's, before it and after it", async () => {
  const mourning = h.quest("mournings_end_part_i");
  assert.ok(mourning);
  const page = "Mourning's End Part I", variant = "the-mourner-s-disguise-talking-to-a-seer-about-the-bloody-top";
  const lines = require("../data/definitions/npc-dialogues.json")[page].variants[variant];
  for (const stage of [0, 4]) for (const top of [false, true]) await each(async (t) => {
    const label = `stage ${stage}, ${top ? "the bloody top" : "his own talk"}`;
    const f = h.actor(t, { at: SEERS, stage, items: top ? [BLOODY_TOP] : [], done: [], attributes: { "account:onboarded": true } });
    if (top) mourning.setStage(f.player, MOURNER_DISGUISE);
    await h.talk(f, h.spawn(f, SEER, [SEERS[0] + 1, SEERS[1], SEERS[2]]));
    const first = top ? lines.map((step) => step.player ?? step.npc ?? step.text).find(Boolean) : "Many greetings.";
    assert.equal(h.shown(f)?.text, first, label);
    assert.equal(f.player.getDialogueManager().getOwner(), undefined, label);
    assert.equal(box(f)[1], undefined, label);
  });
  await each(async (t) => {
    const f = await begin(t, TALKS["the Seer's mirror"]);
    assert.ok(f.player.getDialogueManager().getOwner(), "while the quest has him, his talk has one");
  });
});

const enchanting = async (t) => {
  const f = await begin(t, TALKS["Thormac's enchanting"]);
  while (!/^Yes, it'll cost you/.test(h.shown(f)?.text)) await step(f);
  await h.continueLine(f);
  return f;
};
const enchantAir = widget(ENCHANT, 4, { opId: 1, slot: -1, itemId: -1 });

test("Thormac's screen enchants for a player who is with him, and not for one who has left", async () => {
  await each(async (t) => {
    const f = await enchanting(t);
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), ENCHANT);
    await f.connection.dispatch([enchantAir]);
    h.tick(f);
    assert.deepEqual([amount(f, MYSTIC_AIR_STAFF), f.player.getInventory().getAmount(COINS)], [1, 40000]);
  });
  // With the screen open the server takes no spell or tablet (TeleportHandler's busy check).
  for (const [way, leave] of Object.entries({ ...AWAY, "a forced move": forcedMove })) for (const open of /teleport/.test(way) ? [false] : [false, true]) await each(async (t) => {
    const label = `${way}, the screen ${open ? "open" : "about to open"}`, f = await enchanting(t);
    if (open) h.tick(f);
    assert.equal(f.player.getInterfaceId(), open ? ENCHANT : -1, label);
    await leave(f);
    for (let i = 0; i < SETTLE; i++) {
      await f.connection.dispatch([enchantAir]);
      h.tick(f);
    }
    if (way !== "a forced move") assert.ok(home(f), label);
    assert.equal(amount(f, MYSTIC_AIR_STAFF), 0, label);
    assert.equal(f.player.getInterfaceId(), -1, `${label}: closed`);
  });
});
