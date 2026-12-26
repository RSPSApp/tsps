// Run after `yarn build`: node --test tests/shadows-of-custodia-talk-exits.test.cjs
//
// Every talk, menu and box of Shadows of Custodia left at its lines by a real death, a spell, a teleport tab, a move by the server,
// a logout, a walk, Escape, the run orb, an emote and a side tab, or by another chat over it, with the client's answer to the line
// it still shows sent after it: nothing more comes. Ours: no public recording leaves a talk of this quest. Real packets, every
// plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs");
const { h, FLAG, LOC, LUMBRIDGE, talkTo, click, at, near, tick, send, each, actor, state, AWAY, CLICKS, KINDS, replaceTalk, stillUp, answer, free, logout } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

const HEARD = FLAG.SILLYMAN | FLAG.ARIADNA_MET, BOYS_UP = FLAG.WALL_REPAIR | FLAG.POSTBOW_CHAT | FLAG.PREBOYS_CHAT;
const LOGS = () => [I.HAMMER, ...Array(4).fill(I.MAPLE_LOGS)], BOWS = () => Array(4).fill(I.WILLOW_LONGBOW), SCRAP = () => [I.WET_FABRIC_SCRAP];
const WALL = [1377, 3358, 0];

/** Talk -> [the player, how it opens, the menus' picks]. */
const TALKS = {
  "the notice board": [{ at: X.PUB }, click(LOC.BOARD, [1396, 3356]), ["Yes."]],
  "the notice board, turned down": [{ at: X.PUB }, click(LOC.BOARD, [1396, 3356]), ["No."]],
  Marcus: [{ stage: 2 }, talkTo("MARCUS"), []],
  "the bartender": [{ stage: 2 }, talkTo("BARTENDER_18"), ["About the missing people...", "No thanks."]],
  "the bartender's shop": [{ stage: 2 }, talkTo("BARTENDER_18"), ["About the missing people...", "Let's see what you have."]],
  "the shopkeeper": [{ stage: 2 }, talkTo("SHOPKEEPER_8"), ["About the missing people..."]],
  "the shopkeeper's shop": [{ stage: 2 }, talkTo("SHOPKEEPER_8"), ["What do you have for sale?"]],
  Ictus: [{ stage: 2 }, talkTo("ICTUS"), []],
  Ariadna: [{ stage: 4 }, talkTo("CAPTAIN_ARIADNA"), []],
  "the parents, before Ictus": [{ stage: 2 }, talkTo("AEMILIA"), []],
  "the parents": [{ stage: 4, flags: HEARD }, talkTo("FRANCIS_2"), []],
  "the wall": [{ stage: 5, at: WALL }, click(LOC.WALL, [1378, 3358]), []],
  "the parents and the scrap": [{ stage: 9, flags: HEARD, items: SCRAP }, talkTo("AEMILIA"), []],
  "the parents, the scrap destroyed": [{ stage: 9, flags: HEARD }, talkTo("AEMILIA"), []],
  "the parents, the boys home": [{ stage: 14 }, talkTo("AEMILIA"), []],
  "the longbows asked for": [{ stage: 15 }, talkTo("CAPTAIN_ARIADNA"), []],
  "the longbows at once": [{ stage: 15, items: BOWS }, talkTo("CAPTAIN_ARIADNA"), []],
  "the longbows": [{ stage: 15, bows: 1, items: BOWS }, talkTo("CAPTAIN_ARIADNA"), []],
  "the longbows, taken up again": [{ stage: 15, bows: 2, flags: FLAG.WALL_REPAIR }, talkTo("CAPTAIN_ARIADNA"), []],
  "both tasks done": [{ stage: 16, bows: 2, flags: FLAG.WALL_REPAIR | FLAG.POSTBOW_CHAT }, talkTo("FRANCIS_2"), []],
  "the boys upstairs": [{ stage: 16, bows: 2, flags: BOYS_UP }, talkTo("ETZ"), []],
  Antos: [{ stage: 18, at: X.DEN, flags: BOYS_UP }, talkTo("ANTOS"), []],
  "Ariadna and Antos": [{ stage: 22, bows: 2, flags: BOYS_UP | FLAG.CREATURES_SLAIN }, talkTo("CAPTAIN_ARIADNA"), []],
  "the scrap's Destroy": [{ stage: 9, items: SCRAP }, X.destroyScrap, []],
  "the parents, after the quest": [{ stage: 24 }, talkTo("AEMILIA"), []],
};

/** Continues the line on screen or picks from the menu; false once the talk is over. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line?.text) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else {
    const pick = picks.findIndex((option) => line.text.split("|").includes(option));
    if (pick < 0) return false;
    await h.choose(f, picks.splice(pick, 1)[0]);
  }
  return true;
}
/** The client's answer to what it had on screen. */
function reply(f, line, picks) {
  if (line.who !== "menu") return X.packetFor(f);
  const options = line.text.split("|");
  return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.findIndex((option) => picks.includes(option)) + 1 };
}
/** A death takes the items. */
const kept = (name, { stage, flags, bows, ...rest }) => (name === "a death" ? { stage, flags, bows } : { stage, flags, bows, ...rest });

for (const [talk, [who, open, picks]] of Object.entries(TALKS)) {
  test(`${talk}: left at any line, nothing more of it comes`, async () => {
    const lines = await each(async (t) => {
      const f = actor(t, who), left = [...picks];
      await open(f);
      assert.ok(h.shown(f)?.text, `${talk} opens`);
      let count = 1;
      while (await goOn(f, left) && h.shown(f)?.text) assert.ok(++count < 60);
      assert.deepEqual(left, [], "every pick made");
      return count;
    });
    const exits = Object.entries({ ...AWAY, ...CLICKS, "a logout": logout });
    for (let depth = 0; depth < lines; depth++) {
      for (const [index, [name, leave]] of exits.entries()) {
        // The move by the server at every line, each other exit at every fourth (all of a short talk's), its last among them.
        if (name !== "a move by the server" && lines > 4 && (lines - 1 - depth) % 4 !== index % 4 && depth !== lines - 1) continue;
        await each(async (t) => {
          const f = actor(t, who), left = [...picks];
          await open(f);
          for (let i = 0; i < depth; i++) await goOn(f, left);
          const line = h.shown(f), stale = reply(f, line, left);
          const what = `${name} at "${line.text}"`;
          const was = state(f), said = f.said.length, opened = f.opened.length, current = f.player.getDialogueManager().getCurrent();
          await leave(f);
          // The run orb may leave the chat as it is: then its continue is no stale one.
          if (CLICKS[name] && h.shown(f)?.text === line.text && f.player.getDialogueManager().getCurrent() === current) tick(f);
          if (CLICKS[name] && h.shown(f)?.text === line.text) return;
          await send(f, stale);
          tick(f, AWAY[name] ? 14 : 5);
          assert.deepEqual(kept(name, state(f)), kept(name, was), what);
          assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== line.text), [], what);
          assert.deepEqual(f.opened.slice(opened), [], `${what}: an interface`);
          if (!AWAY[name]) return;
          assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
          free(f, what);
        });
      }
    }
  });
  test(`${talk}: another chat over any line ends it, and stays up`, async () => {
    for (let depth = 0, over = false; !over && depth < 60; depth++) await each(async (t) => {
      const f = actor(t, who), left = [...picks];
      await open(f);
      tick(f, 2);
      for (let i = 0; i < depth && !over; i++) over = !await goOn(f, left) || !h.shown(f)?.text;
      if (over) return;
      const kind = KINDS[depth % KINDS.length], what = `${kind} at "${h.shown(f).text}"`;
      const was = state(f), opened = f.opened.length, other = replaceTalk(f, kind);
      tick(f, 5);
      stillUp(f, other, what);
      await answer(f, other);
      tick(f, 5);
      assert.deepEqual(state(f), was, what);
      assert.deepEqual([f.boxes.slice(other.boxes), f.opened.slice(opened)], [[], []], what);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, what);
    });
  });
}

test("a line carried off by a forced movement moves nothing on", async () => {
  // Ours: a shove or an agility obstacle can start under an open line, on the tick its continue comes.
  for (const [talk, last] of [["Ictus", "Okay... I think I'll leave you to it."], ["the parents", "If you think it will help, then of course."]]) await each(async (t) => {
    const [who, open] = TALKS[talk], f = actor(t, who);
    await open(f);
    const before = "I don't think-";
    for (let i = 0; i < 40 && ![before, last].includes(h.shown(f)?.text); i++) await h.continueLine(f);
    if (h.shown(f).text === before) await h.continueLine(f);
    const was = state(f), line = h.shown(f).text;
    X.force(f);
    await send(f, X.packetFor(f));
    tick(f, 3);
    assert.deepEqual(state(f), was, line);
    assert.equal(h.shown(f), null, line);
  });
});

test("a chat that opens on the way to someone of the quest, or to a loc of it, is left alone", async () => {
  const ways = {
    "a talk": [{ stage: 2 }, async (f) => {
      const [x, y] = at(f), npc = h.spawn(f, h.core.NpcIdentifiers.ICTUS, [x, y + 6, 0]);
      await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    }],
    "the wall": [{ stage: 5, at: [1374, 3358, 0] }, (f) => send(f, { type: "object_option", id: LOC.WALL, x: 1378, y: 3358, clickType: 1 })],
    "the cave": [{ stage: 10, at: [1295, 3380, 0] }, (f) => send(f, { type: "object_option", id: LOC.CAVE, x: 1295, y: 3373, clickType: 1 })],
  };
  for (const [way, [who, go]] of Object.entries(ways)) for (const kind of KINDS) await each(async (t) => {
    const f = actor(t, who), was = state(f), what = `${kind} on the way to ${way}`;
    await go(f);
    tick(f);
    const other = replaceTalk(f, kind);
    tick(f, 14);
    stillUp(f, other, what);
    assert.deepEqual(state(f), was, what);
    await answer(f, other);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, what);
  });
});

const plank = click(LOC.PLANK, [1347, 3354]), riverside = { stage: 6, at: [1348, 3353, 0] };
const boxes = [
  ["Ictus", ...TALKS.Ictus.slice(0, 2), 231],
  ["player", ...TALKS.Ictus.slice(0, 2), 217],
  ["board", ...TALKS["the notice board"].slice(0, 2), 11],
  ["accept", ...TALKS["the notice board"].slice(0, 2), 219],
  ["out of reach", riverside, plank, 193],
  ["hooked", { ...riverside, items: () => [I.FISHING_ROD] }, async (f) => { await plank(f); await h.continueLine(f); }, 193],
  ["parents", ...TALKS["the parents and the scrap"].slice(0, 2), 193],
  ["home", { stage: 12, at: X.DEN }, talkTo("INJURED_BOY"), 229],
  ["completion", ...TALKS["Ariadna and Antos"].slice(0, 2), 231, "Thank you. All the best, traveller."],
];

for (const [box, who, start, group, last] of boxes) {
  test(`${box}: only the replacement can answer on the same or following tick`, async () => {
    for (const kind of [...KINDS, "a double item box", ...Object.keys(X.WINDOWS)]) for (const delay of [0, 1]) await each(async (t) => {
      const f = actor(t, who), sender = f.player.getPacketSender(), what = `${kind} +${delay}`;
      await start(f);
      await X.until(f, last ? X.says(last) : () => sender.getChatboxGroupId() === group);
      if (group === 229) tick(f, 5);
      assert.equal(sender.getChatboxGroupId(), group, what);
      const stale = reply(f, h.shown(f), ["Yes."]), was = state(f);
      const window = X.WINDOWS[kind];
      const other = window ? window[0](f) : replaceTalk(f, kind);
      tick(f, delay);
      const same = !window && other.group === group;
      await send(f, same ? { type: "dialogue_continue", ...other.answer } : stale);
      f.connection.processTurnPackets();
      tick(f, 6);
      assert.deepEqual(state(f), was, what);
      if (window) {
        assert.ok(window[1](f), what);
        assert.equal(f.player.getDialogueManager().isActive(), false, what);
        if (kind === "creation") {
          await chooseCreation(f);
          tick(f, 2);
          assert.equal(sender.getChatboxOwner(), undefined, what);
        }
        assert.equal(sender.getChatboxGroupId(), -1, what);
      } else if (same) {
        assert.equal(sender.getChatboxGroupId(), -1, what);
        if (group === 219) assert.equal(f.picked, 1, what);
      } else {
        stillUp(f, other, what);
        await answer(f, other);
        assert.equal(sender.getChatboxGroupId(), -1, what);
      }
    });
  });
}

test("without Continue a walk, teleport or finished forced move leaves no talk behind", async () => {
  for (const leave of [CLICKS["a one-tile walk"], AWAY["a spell"], AWAY["a move by the server"],
    (f) => f.player.moveTo(f.player.getLocation().clone()), (f) => X.force(f)]) await each(async (t) => {
    const f = actor(t, { stage: 2 });
    await talkTo("ICTUS")(f);
    const stale = X.packetFor(f), was = state(f);
    await leave(f);
    tick(f, 6);
    assert.ok(f.player.getForceMovement() == null);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    assert.equal(f.player.getDialogueManager().getOwner(), undefined);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
    await send(f, stale);
    tick(f, 3);
    assert.deepEqual(state(f), was);
  });
});

test("the boys before the search and Ariadna before the tasks have no quest talk", async () => {
  for (const [npc, stages] of [["SHAS", [0, 9]], ["ETZ", [0, 9]], ["CAPTAIN_ARIADNA", [14]]]) {
    for (const stage of stages) await each(async (t) => {
      const f = actor(t, { stage, items: BOWS });
      await talkTo(npc)(f);
      assert.equal(f.player.getDialogueManager().getOwner(), undefined, `${npc} at ${stage}`);
      assert.doesNotMatch(h.shown(f)?.text ?? "", /boys are resting|Good day! I'm here about/);
    });
  }
});

async function chooseCreation(f) {
  await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 });
  f.connection.processTurnPackets();
  assert.equal(f.created, true);
  assert.ok(f.player.getCreationMenu() == null);
  assert.equal(f.player.getPacketSender().isSubInterfaceOpen(270), false);
}

test("Escape on a replacement leaves the next NPC's first Continue alone", () => each(async (t) => {
  const f = actor(t, { stage: 2 });
  await talkTo("ICTUS")(f);
  const was = state(f);
  replaceTalk(f, "an NPC line");
  tick(f);
  await CLICKS.Escape(f);
  f.connection.processTurnPackets();
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  await answer(f, replaceTalk(f, "an NPC line"));
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  assert.deepEqual(state(f), was);
}));

for (const op of [2, 7]) test(`scrap op ${op} works in the turn a creation menu closes`, async () => {
  for (const delay of [0, 1]) await each(async (t) => {
    const f = actor(t, { stage: 2, items: SCRAP });
    await talkTo("ICTUS")(f);
    X.WINDOWS.creation[0](f);
    tick(f);
    await chooseCreation(f);
    if (delay) {
      tick(f);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
      assert.equal(f.player.getPacketSender().getChatboxOwner(), undefined);
    }
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.WET_FABRIC_SCRAP);
    await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId: I.WET_FABRIC_SCRAP });
    f.connection.processTurnPackets();
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 217);
    assert.equal(h.shown(f)?.text, op === 2 ? "Could this be from one of the missing people?" : "Should I destroy this?");
  });
});

for (const [box, who, start, group, last] of boxes.filter(([name]) => ["Ictus", "accept", "completion"].includes(name))) {
  for (const kind of ["amount", "text"]) test(`${box}: ${kind} prompt answered before the tick ends the talk`, () => each(async (t) => {
    const f = actor(t, who), sender = f.player.getPacketSender();
    await start(f);
    await X.until(f, last ? X.says(last) : () => sender.getChatboxGroupId() === group);
    const was = state(f), stale = reply(f, h.shown(f), ["Yes."]);
    await X.answerPrompt(f, kind);
    assert.equal(sender.getChatboxGroupId(), -1);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    await send(f, stale);
    tick(f, 6);
    assert.deepEqual(state(f), was);
  }));
}
