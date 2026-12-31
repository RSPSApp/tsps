// Run after `yarn build`: node --test tests/tail-of-two-cats-exits.test.cjs
// A Tail of Two Cats: every talk, menu, hand-over and timed action of the quest against every way out of it, with real
// packets. Ours: no public recording leaves one of them half way.
// What a player is taken out of does nothing more: the quest and what they carry are as they were, no box of it is left,
// and what came in its place stays. A click elsewhere changes nothing by itself.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, HOUSE, actor, talkTo, group, varbit, FAR, WAYS_OUT, WINDOWS, CLICKS, walkTo } = require("./tail-of-two-cats-harness.cjs");

const POTATO = 5318, DIBBER = 5343, RAKE = 5341, LOG = 1511, TINDERBOX = 590, CAKE = 1897, MILK = 1927, SHEARS = 1735, VIAL = 227, TABLET = 8007;
const SPHINX_AT = [3300, 2785, 0], APOTHECARY_AT = [3193, 3406, 0], HAT_PICKER = 140, HAIR = 6, GARDEN = 10, STALE = "Another feature's line.";
before(() => h.setup([HOUSE, SPHINX_AT, APOTHECARY_AT, [2920, 3563], [3222, 3218], [3212, 3424]]));
after(() => h.teardown());

const CHORES = "quest.a_tail_of_two_cats.chores";
const say = (stage, npc, shows, picks = [], options = {}) => async (t) => {
  const f = actor(t, stage, options);
  await talkTo(f, npc, shows, picks);
  return f;
};
const then = (open, more) => async (t) => { const f = await open(t); await more(f); return f; };
const at = (place, items, chores) => (t) => actor(t, 10, { at: place, items: items.map((id) => [id]), attributes: { [CHORES]: chores } });
const use = (f, slot, objectId, x, y) => h.dispatch(f, { type: "item_on_object", itemId: f.player.getInventory().getItems()[slot].getId(), slot,
  widgetId: 149 << 16, objectId, x, y });
const nurse = (stage) => async (t) => {
  const f = actor(t, stage, { items: [[VIAL], [VIAL]], amulet: ITEM.AMULET, attributes: { [CHORES]: 8 << HAIR } });
  const { Equipment: E, Item, ItemIdentifiers: I } = h.core;
  for (const [slot, id] of [[E.HEAD_SLOT, I.NURSE_HAT], [E.BODY_SLOT, I.DESERT_SHIRT], [E.LEG_SLOT, I.DESERT_ROBE]]) f.player.getEquipment().setItem(slot, new Item(id, 1));
  await talkTo(f, NPC.UNFERTH, "You give Unferth the 'potion'.");
  return f;
};
const continueTo = async (f, text) => {
  for (let i = 0; i < 40 && !h.shown(f)?.text.includes(text); i++) await h.continueLine(f);
  await h.continueLine(f);
};
const student = { amulet: ITEM.AMULET, items: [[ITEM.DEATH_RUNE, 5]] };
const PASS = say(1, NPC.HILD, "You pass Hild the amulet.", [], student);
const SPHINX = ["Ask the Sphinx for help for Bob."], CAT_ASK = "Talk about A Tail of Two Cats.";
const picker = async (t) => {
  const f = actor(t, 30, { at: APOTHECARY_AT });
  f.npc = h.spawn(f, NPC.APOTHECARY, [3194, 3406, 0]);
  await h.talk(f, f.npc);
  for (let i = 0; i < 20 && group(f) !== HAT_PICKER; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, CAT_ASK);
    else await h.continueLine(f);
  }
  assert.equal(group(f), HAT_PICKER);
  return f;
};

const sphinxOffer = async (t) => {
  const f = await say(6, NPC.SPHINX, "OK, no problem Bob.", [...SPHINX, "View the cutscene (5 mins 20 secs)."], { at: SPHINX_AT })(t);
  for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
  return f;
};

/** Bob's voyage up to a line, over the visitor's shout, which has no box; `past`: into the ticks with none. */
const voyage = (text, past = false) => async (t) => {
  const f = await say(50, NPC.BOB, "Wonderful!")(t);
  for (let i = 0; i < 80 && h.shown(f)?.text !== text; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, text);
  if (past) await h.continueLine(f);
  assert.equal(h.shown(f) === null, past);
  return f;
};

/** Each brought to where its next click or tick does something. */
const PATHS = {
  "Unferth asks for help (start)": { open: say(0, NPC.UNFERTH, "Where was I? Oh yes...", ["Yes."]) },
  "Unferth's offer, the menu": { open: async (t) => {
    const f = actor(t, 0);
    await talkTo(f, NPC.UNFERTH, "Never mind.");
    await h.continueLine(f);
    assert.equal(h.shown(f).who, "menu");
    return f;
  }, menu: "Yes." },
  "Hild, what she needs": { open: say(1, NPC.HILD, "Ah... good! He could be anywhere though!", [], { amulet: ITEM.AMULET }) },
  "Hild, the amulet's box": { open: PASS },
  "Hild's spell (timed)": { open: then(PASS, (f) => h.continueLine(f)), spell: true },
  "Bob found": { open: say(2, NPC.BOB, "Nothing! The furthest back I can remember") },
  "Gertrude, the lead": { open: say(3, NPC.GERTRUDE, "Hmm... Gertrude, do you know anything", ["Ask about Bob's parents."]) },
  "Reldo reading": { open: say(4, NPC.RELDO, "Bob?!", ["I have a cat related question."]) },
  "Bob's memory": { open: say(5, NPC.BOB, "Well no... I was hypnotised!") },
  "the Sphinx, the summary": { open: say(6, NPC.SPHINX, "asked you to look after Unferth", [...SPHINX, "Skip cutscene and view summary."], { at: SPHINX_AT }) },
  "the Sphinx, her offer to teleport": { open: sphinxOffer, menu: "Yes, teleport me to Unferth's house." },
  "the Sphinx, staying": { open: sphinxOffer, menu: "No thanks, I'll stay in Sophanem." },
  "the bookcase's recipe": { open: async (t) => {
    const f = actor(t, 10, { at: [2917, 3560, 0] });
    h.ticks(f, 2);
    await h.clickObject(f, 9443, [2917, 3559]);
    assert.equal(h.shown(f)?.text, "You have found a recipe.");
    return f;
  }, given: true },
  "the bed": { open: then(at([2917, 3558, 0], [], 0), async (f) => {
    await h.dispatch(f, { type: "object_option", id: 9438, x: 2917, y: 3556, clickType: 1 });
    for (let i = 0; i < 5 && !f.animations.length; i++) h.tick(f);
  }), work: true },
  "the logs": { open: then(at([2919, 3558, 0], [LOG], 0), (f) => use(f, 0, 9442, 2919, 3557)), work: true },
  "the fire": { open: then(at([2919, 3558, 0], [TINDERBOX], 1 << 1), (f) => use(f, 0, 9442, 2919, 3557)), work: true },
  "the cake": { open: then(at([2920, 3557, 0], [CAKE], 1 << 3), (f) => use(f, 0, 9435, 2920, 3556)), work: true },
  "the milk": { open: then(at([2920, 3557, 0], [MILK], 3 << 3), (f) => use(f, 0, 9435, 2920, 3556)), work: true },
  "the weeds": { open: then(at([2920, 3563, 0], [RAKE], 2 << GARDEN), (f) => use(f, 0, 9399, 2919, 3563)), work: true },
  "the seeds": { open: then((t) => actor(t, 10, { at: [2920, 3563, 0], items: [[POTATO, 4], [DIBBER]], attributes: { [CHORES]: 3 << GARDEN } }),
    (f) => use(f, 0, 9399, 2919, 3563)), work: true, given: true },
  "the haircut": { open: then(at([2918, 3558, 0], [SHEARS], 7 << HAIR), async (f) => {
    f.npc = h.spawn(f, NPC.UNFERTH, [2917, 3558, 0]);
    await h.dispatch(f, { type: "item_on_npc", targetIndex: f.npc.getIndex(), itemId: SHEARS, slot: 0, widgetId: 149 << 16 });
  }), work: true },
  "Unferth ill": { open: say(20, NPC.UNFERTH, "We can't let Bob see him like this!") },
  "the Apothecary's hats, the menu": { open: picker, stale: { type: "dialogue_continue", widgetId: (HAT_PICKER << 16) | 2, childIndex: -1 } },
  "a lost hat": { open: async (t) => {
    const f = actor(t, 40, { at: APOTHECARY_AT, attributes: { "quest.a_tail_of_two_cats.hat": 1 } });
    await talkTo(f, NPC.APOTHECARY, "No problem, I get plenty of these", [CAT_ASK]);
    return f;
  } },
  "the vial's box": { open: nurse(40) },
  "the drink (timed)": { open: then(nurse(40), (f) => continueTo(f, "I feel special!")) },
  "Bob's last talk": { open: say(50, NPC.BOB, "Wonderful!") },
  "Bob's last talk, the visitor's shout (timed)": { open: voyage("I guess... one moment...", true) },
  "Bob's last talk, the trip home": { open: voyage("I'm the King of Gielinor!") },
  "Unferth's last (the end)": { open: say(60, NPC.UNFERTH, "Before you go, I found the strangest thing.") },
  "Bob, a lost mouse toy": { open: say(70, NPC.BOB, "You're welcome!") },
  "Hild, a lost amulet": { open: say(70, NPC.HILD, "Good. Give me the amulet", [], student) },
  "the present's box": { open: then((t) => actor(t, 70, { items: [[ITEM.PRESENT]] }),
    (f) => h.dispatch(f, { type: "inventory_action", itemId: ITEM.PRESENT, slot: 0, widgetId: 3214, option: "Open" })), given: true },
};

const worn = (f) => f.player.getEquipment().getItems().map((item) => item?.getId() ?? -1);
const quest = (f) => JSON.stringify([h.stage(f), ["flags", "chores", "hat"].map((name) => f.player.getAttribute(`quest.a_tail_of_two_cats.${name}`) ?? 0)]);
const carried = (f) => JSON.stringify([worn(f), f.player.getInventory().getItems().filter((item) => item && item.getId() > 0 && item.getId() !== TABLET)
  .map((item) => [item.getId(), item.getAmount()])]);
const all = (f) => quest(f) + carried(f);
const owned = (f) => [...worn(f), ...f.player.getInventory().getItems().map((item) => item?.getId() ?? -1)].filter((id) => id > 0);
// Death can move a worn amulet into the pack. Compare the stage and all the items together.
const afterDeath = (f) => quest(f) + JSON.stringify([...f.player.getEquipment().getItems(), ...f.player.getInventory().getItems()]
  .filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]).sort());

/** Plays it on to its end. */
async function finish(f, path) {
  for (let idle = 0, i = 0; i < 60 && idle < 14; i++) {
    const line = h.shown(f);
    if (group(f) === HAT_PICKER) await f.connection.dispatch([path.stale]);
    if (line?.who === "menu") {
      if (!path.menu) return;
      await h.choose(f, path.menu);
    } else if (line) await h.continueLine(f);
    else { idle++; h.tick(f); continue; }
    idle = 0;
  }
}
/** What a client that has not yet heard still sends. */
async function late(f, path, box) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (box << 16) | ([231, 217].includes(box) ? 5 : box === 229 ? 4 : 0), childIndex: -1 }]);
  if (path.stale) await f.connection.dispatch([path.stale]);
  if (path.menu) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);
}
const logout = (f) => {
  f.player.onLogout();
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
};
const tablet = async (f) => {
  f.player.getInventory().adds(TABLET, 1);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === TABLET);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId: TABLET, option: "Break" }]);
};
const other = (f) => {
  const { DialogueChainBuilder, StatementDialogue } = h.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, STALE)), Object.freeze({}));
};
const LEAVES = {
  ...Object.fromEntries(Object.entries(WAYS_OUT).map(([name, out]) => [name, { out }])),
  "a teleport tablet": { out: tablet },
  "a logout": { out: logout },
  "another feature's box": { out: other, up: (f) => h.shown(f)?.text === STALE },
  ...Object.fromEntries(Object.entries(WINDOWS).map(([name, [out, up]]) => [name, { out, up }])),
};

const inventoryStone = (f) => {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() > 0);
  assert.ok(slot >= 0);
  return { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, opId: 1,
    slot, itemId: f.player.getInventory().getItems()[slot].getId() };
};

for (const [name, path] of Object.entries(PATHS)) {
  if (!path.work && !name.includes("(timed)")) test(`${name}: Inventory preserves the box and its next action`, async (t) => {
    const control = await path.open(t);
    control.player.getInventory().adds(LOG, 1);
    await finish(control, path);
    const f = await path.open(t);
    f.player.getInventory().adds(LOG, 1);
    const box = group(f), line = h.shown(f), before = all(f);
    assert.ok(box > 0);
    await h.dispatch(f, inventoryStone(f));
    assert.deepEqual([group(f), h.shown(f), all(f)], [box, line, before]);
    await finish(f, path);
    assert.equal(all(f), all(control));
    assert.equal(group(f), group(control));
  });

  test(`${name}: left in any way, nothing of it goes on`, async (t) => {
    const cells = [], wrong = [];
    let done = null, spellAfterDeath = null;
    if (path.work || path.spell) {
      const whole = await path.open(t);
      await finish(whole, path);
      done = all(whole);
      if (path.spell) spellAfterDeath = afterDeath(whole);
    }
    for (const [how, { out, up }] of Object.entries(LEAVES)) for (const wait of [0, 1]) {
      const f = await path.open(t), was = all(f), had = owned(f), wasQuest = quest(f), box = group(f), before = f.said.length;
      await out(f);
      if (wait) h.ticks(f, wait);
      const seen = [];
      if (!up) await late(f, path, box);
      h.ticks(f, how === "dead" ? 3 : 12);
      if (up && !up(f)) seen.push("what came over it has gone");
      if (!up) await late(f, path, box);
      h.ticks(f, 3);
      // A chore under way is done all the same on its own tile, under a window, or before a tablet has the player away.
      const still = path.spell ? (how === "dead" ? afterDeath(f) === spellAfterDeath : all(f) === done)
        : path.work && (up || ["moved onto their own tile", "a teleport tablet"].includes(how)) && all(f) === done;
      // A death leaves some of it in the grave, and gives nothing.
      const same = how === "dead" ? quest(f) === wasQuest && owned(f).every((id) => had.includes(id)) : all(f) === was;
      if (!still && !same) seen.push(`${was} became ${all(f)}`);
      if (how !== "a logout" && !up && h.shown(f)) seen.push(`"${h.shown(f).text}" is shown`);
      if (!["a logout", "dead"].includes(how) && f.player.getMovementQueue().isMovementBlocked()) seen.push("held");
      if (f.said.slice(before).some(({ text, who }) => text !== STALE && who !== "menu" && !up)) seen.push(`said ${JSON.stringify(f.said.slice(before).map(({ text }) => text))}`);
      cells.push(seen.length ? "FAULT" : still ? "goes on" : "ends");
      if (seen.length) wrong.push(`${how}${wait ? ", a tick later" : ""}: ${seen.join("; ")}`);
    }
    t.diagnostic(`TABLE ${name} | ${Object.keys(LEAVES).map((how, i) => `${how}: ${cells[2 * i]}/${cells[2 * i + 1]}`).join(" | ")}`);
    assert.deepEqual(wrong, []);
  });

  test(`${name}: a click elsewhere changes nothing, and it goes on or is closed`, async (t) => {
    const whole = await path.open(t);
    await finish(whole, path);
    const done = all(whole), cells = [];
    for (const [click, packet] of [...Object.entries(CLICKS), ["a second player leaving theirs", null]]) {
      const f = await path.open(t), was = all(f);
      if (packet) {
        await f.connection.dispatch([packet(f)]);
        if (!path.work && !path.spell && !path.given) assert.equal(all(f), was, `${click}: by itself`);
      } else {
        const second = await path.open(t);
        WAYS_OUT["moved away"](second);
        h.ticks(second, 2);
      }
      await finish(f, path);
      const now = all(f);
      assert.ok(now === done || now === was, `${click}: neither done nor as it was: ${was}, ${now}, ${done}`);
      if (!packet && !path.work) assert.equal(now, done, "the first player's goes on");
      cells.push(`${click}: ${now === was && was !== done ? "closed" : "goes on"}`);
    }
    t.diagnostic(`TABLE2 ${name} | ${cells.join(" | ")}`);
  });
}

// A click any player makes must still do what it did: from a distance, over another box, and on a walk.
const [X, Y] = FAR;
const talks = (stage, npc, options = {}) => ({ npc, open: (t) => actor(t, stage, { at: [X + 1, Y, 0], ...options }) });
const TALKS = {
  "Unferth, the start": talks(0, NPC.UNFERTH), "Unferth ill": talks(20, NPC.UNFERTH), "Hild": talks(1, NPC.HILD, student),
  "Bob found": talks(2, NPC.BOB), "Bob's last talk": talks(50, NPC.BOB), "Gertrude": talks(3, NPC.GERTRUDE), "Reldo": talks(4, NPC.RELDO),
  "the Sphinx": talks(6, NPC.SPHINX), "the Apothecary": talks(30, NPC.APOTHECARY), "a lost hat": talks(40, NPC.APOTHECARY, { attributes: { "quest.a_tail_of_two_cats.hat": 1 } }),
};
const object = (id, x, y) => (f) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const onObject = (objectId, x, y) => (f) => f.connection.dispatch([{ type: "item_on_object", itemId: f.player.getInventory().getItems()[0].getId(), slot: 0, widgetId: 149 << 16, objectId, x, y }]);
const USES = {
  "the bed": { open: at([2917, 3558, 0], [], 0), target: [2917, 3556], click: object(9438, 2917, 3556) },
  "the bookcase": { open: at([2917, 3558, 0], [], 0), target: [2917, 3559], click: object(9443, 2917, 3559) },
  "the table": { open: at([2920, 3557, 0], [], 0), target: [2920, 3556], click: object(9435, 2920, 3556) },
  "the logs": { open: at([2919, 3558, 0], [LOG], 0), target: [2919, 3557], click: onObject(9442, 2919, 3557) },
  "the fire": { open: at([2919, 3558, 0], [TINDERBOX], 1 << 1), target: [2919, 3557], click: onObject(9442, 2919, 3557) },
  "the cake": { open: at([2920, 3557, 0], [CAKE], 1 << 3), target: [2920, 3556], click: onObject(9435, 2920, 3556) },
  "the milk": { open: at([2920, 3557, 0], [MILK], 3 << 3), target: [2920, 3556], click: onObject(9435, 2920, 3556) },
  "the weeds": { open: at([2920, 3563, 0], [RAKE], 2 << GARDEN), target: [2919, 3563], click: onObject(9399, 2919, 3563) },
  "the seeds": { open: (t) => actor(t, 10, { at: [2920, 3563, 0], items: [[POTATO, 4], [DIBBER]], attributes: { [CHORES]: 3 << GARDEN } }), target: [2919, 3563], click: onObject(9399, 2919, 3563) },
  "the haircut": { open: at([X + 1, Y, 0], [SHEARS], 7 << HAIR), npc: NPC.UNFERTH,
    click: (f) => f.connection.dispatch([{ type: "item_on_npc", targetIndex: f.npc.getIndex(), itemId: SHEARS, slot: 0, widgetId: 149 << 16 }]) },
};
const walking = (f) => f.player.getMovementQueue().size() > 0;
/** A line without its player's own name, which every actor of these tests has a new one of. */
const unnamed = (text) => text.replace(/fairy\d+/g, "NAME"), line = ({ who, text }) => unnamed(`${who}: ${text}`), shownLine = (f) => h.shown(f) && line(h.shown(f));
const talkClick = (f) => f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 1 }]);
/** A player just put in the world takes no click until they are settled. */
const settled = (f) => { for (let i = 0; i < 10 && (i < 2 || f.player.busy()); i++) h.tick(f); return f; };
async function placed(t, { open, npc }) {
  const f = settled(await open(t));
  if (npc) {
    f.npc = h.spawn(f, npc, [X, Y, 0]);
    f.npc.getMovementQueue().setBlockMovement(true);
  }
  return f;
}
/** Walks the player to a tile that is `tiles` away from the target; false when none of them can be reached. */
async function stepBack(f, target, tiles) {
  const [x, y] = target;
  for (let dx = tiles; dx >= -tiles; dx--) for (let dy = -tiles; dy <= tiles; dy++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== tiles) continue;
    await f.connection.dispatch([walkTo(x + dx, y + dy)]);
    for (let i = 0; i < 3 || (i < 40 && walking(f)); i++) h.tick(f);
    if (f.player.getLocation().getX() === x + dx && f.player.getLocation().getY() === y + dy) return true;
  }
  return false;
}

test("every option of the quest works from two, three and five tiles away", async (t) => {
  const wrong = [];
  for (const [name, use] of Object.entries({ ...TALKS, ...USES })) {
    const target = use.target ?? [X, Y], click = use.click ?? talkClick, cells = [];
    const outcome = async (tiles) => {
      const f = await placed(t, use);
      if (tiles > 1 && !await stepBack(f, target, tiles)) return null;
      const from = f.said.length, told = f.messages.length;
      await click(f);
      h.ticks(f, 25);
      return [[...f.said.slice(from).map(line), ...f.messages.slice(told).map(({ text }) => unnamed(text))], all(f)];
    };
    const near = await outcome(1), was = all(await placed(t, use));
    if (!near[0].length && near[1] === was) wrong.push(`${name}: nothing beside it`);
    for (const wanted of [2, 3, 5]) {
      // Unferth's hearth and garden have no way from five tiles away: four then.
      let tiles = wanted, seen = await outcome(tiles);
      if (!seen && wanted === 5) seen = await outcome(tiles = 4);
      const same = JSON.stringify(seen) === JSON.stringify(near);
      cells.push(`${tiles}: ${!seen ? "NO WAY THERE" : same ? "as beside it" : "FAULT"}`);
      if (!same) wrong.push(`${name}, ${tiles} tiles away: ${JSON.stringify(seen)}, beside it ${JSON.stringify(near)}`);
    }
    t.diagnostic(`TABLE3 ${name} | ${cells.join(" | ")}`);
  }
  assert.deepEqual(wrong, []);
});

test("Talk-to over another open box is answered at once, and its line stays", async (t) => {
  for (const [name, use] of Object.entries(TALKS)) {
    const first = await placed(t, use);
    await h.talk(first, first.npc);
    const greeting = shownLine(first);
    for (const [over, open] of Object.entries({ "another feature's box": other, "its own first line": (f) => h.talk(f, f.npc), "its own second line": async (f) => { await h.talk(f, f.npc); await h.continueLine(f); } })) {
      const f = await placed(t, use), what = `${name} over ${over}`;
      await open(f);
      assert.ok(h.shown(f), what);
      await talkClick(f);
      h.ticks(f, 2);
      assert.deepEqual(shownLine(f), greeting, what);
      h.ticks(f, 6);
      assert.deepEqual(shownLine(f), greeting, `${what}: and stays`);
      if (greeting.startsWith("menu")) continue;
      await h.continueLine(f);
      assert.notDeepEqual(shownLine(f), greeting, `${what}: and goes on`);
      assert.ok(h.shown(f), `${what}: and goes on`);
    }
  }
});

test("walk first, then use the item: the present's box stays through the walk and after it, and a new walk or being taken away ends it", async (t) => {
  const open = async () => {
    const f = settled(actor(t, 70, { at: FAR, items: [[ITEM.PRESENT]] }));
    await f.connection.dispatch([walkTo(X, Y + 12)]);
    h.ticks(f, 2);
    assert.ok(walking(f), "on the way");
    await f.connection.dispatch([{ type: "inventory_action", itemId: ITEM.PRESENT, slot: 0, widgetId: 3214, option: "Open" }]);
    h.tick(f);
    assert.ok(walking(f), "still on the way");
    assert.match(h.shown(f)?.text ?? "", /^Inside the present/);
    return f;
  };
  for (const end of ["on the way", "at the end"]) {
    for (const [how, out] of Object.entries({ ...WAYS_OUT, "a new walk": (f) => f.connection.dispatch([walkTo(X, Y)]) })) {
      const f = await open(), what = `${how} ${end}`;
      h.ticks(f, end === "on the way" ? 1 : 20);
      assert.match(h.shown(f)?.text ?? "", /^Inside the present/, what);
      if (end === "at the end") assert.equal(walking(f), false, what);
      await out(f);
      h.ticks(f, 3);
      assert.equal(h.shown(f), null, what);
    }
  }
});
