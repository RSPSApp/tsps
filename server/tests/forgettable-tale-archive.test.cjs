// Run after `yarn build`: node --test tests/forgettable-tale-archive.test.cjs
//
// Forgettable Tale...: the Red Axe's archive gives its papers to read, as rsprox.com 327b24a21c014aa1ae5d4efdccc117b8 (ticks
// 1195-1232) and f0da29f3acf84751a16bf9cf54d3e906 (ticks 15886-15932) have them: a box, and with its Continue the paper and its
// varbit. The way on asks for the book, the letter and the report, not for the crate of lists. Real plugins, map and packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const LIBRARY = "quest.forgettable_tale.library";
const BOOK = 392, LETTER = 220, REPORT = 70;
const OVERHEARD = 14, SEARCHED = 15;
/** [loc, its tile, where to stand, varbit, interface, the box's first words, a line of the paper]. */
const PAPERS = {
  records: [8910, [1904, 4967], [1904, 4966, 2], 833, BOOK, "You find an interesting book", "Grimsson, the Butcher of"],
  letter: [8914, [1906, 4965], [1905, 4965, 2], 834, LETTER, "You find a copy of a letter", "surely get the major part of the blame."],
  report: [8915, [1910, 4966], [1909, 4966, 2], 835, REPORT, "You find something that seems to shed some light", "Report on Intruder"],
};
const LISTS = [8916, [1903, 4970], [1903, 4969, 2]];

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[1913, 4965]]);
});
after(() => h.teardown());

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const strings = (f, group) => f.calls.filter((c) => c.name === "sendString" && c.args[1] >> 16 === group).map((c) => c.args[0]);
function reader(t, library = 0, stage = OVERHEARD) {
  const f = h.actor(t, { at: PAPERS.records[2], stage, done: [], attributes: { [LIBRARY]: library } });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  return f;
}
async function search(f, [loc, tile, stand]) {
  f.player.moveTo(new h.core.Location(...stand));
  h.tick(f);
  await h.clickObject(f, loc, tile);
}

test("each paper opens with the Continue of its box, and is noted then", async (t) => {
  const f = reader(t);
  for (const [name, paper] of Object.entries(PAPERS)) {
    const [, , , bit, group, words, line] = paper;
    await search(f, paper);
    assert.ok(h.shown(f)?.text.startsWith(words), `${name}: ${JSON.stringify(h.shown(f))}`);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, `${name}: a message box`);
    assert.equal(varbit(f, bit), 0);
    await h.continueLine(f);
    assert.deepEqual([varbit(f, bit), f.player.getInterfaceId(), f.player.getPacketSender().getChatboxGroupId()], [1, group, -1], name);
    assert.ok(strings(f, group).includes(line), name);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 2);
  }
  assert.equal(h.stage(f), SEARCHED, "the crate of lists is not needed");
});

test("the papers can be read with All Settings open, before the search or over its box", async (t) => {
  const bytes = async (f, hex) => {
    for (const packet of require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from(hex, "hex"))) await f.connection.dispatch([packet]);
    h.tick(f);
  };
  const ALL_SETTINGS = "1700740020ffffffff", CRATE = "60f2076513002252", CONTINUE = "3eff7f00e50004";
  for (const first of [true, false]) {
    const f = reader(t);
    f.player.moveTo(new h.core.Location(...PAPERS.letter[2]));
    h.tick(f);
    if (first) await bytes(f, ALL_SETTINGS);
    await bytes(f, CRATE);
    h.ticks(f, 2);
    if (!first) { // a click on the world closes the window, so it is only up in this one
      await bytes(f, ALL_SETTINGS);
      assert.equal(f.player.getInterfaceId(), 134);
    }
    await bytes(f, CONTINUE);
    assert.deepEqual([varbit(f, 834), f.player.getInterfaceId()], [1, LETTER], `All Settings ${first ? "before" : "after"} the search`);
  }
});

test("the book's other pages turn", async (t) => {
  const f = reader(t);
  await search(f, PAPERS.records);
  await h.continueLine(f);
  const pages = () => strings(f, BOOK).join(" ");
  assert.ok(!pages().includes("Grunsh, Ogre Shaman"));
  for (let i = 0; i < 6 && !pages().includes("Grunsh fits the bill"); i++) {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (BOOK << 16) | 77, groupId: BOOK, childId: 77, buttonNum: 1, slot: -1, itemId: -1 }]);
    h.tick(f);
  }
  assert.ok(pages().includes("Grunsh, Ogre Shaman"), pages().slice(-400));
});

/** The words of the message box that is up, or null. */
const boxText = (f) => (f.player.getPacketSender().getChatboxGroupId() === 229 ? strings(f, 229).find((text) => /^(You|There) /.test(text)) ?? null : null);

test("two clicks on Next in one tick, as client bytes, turn two pages; two on Close close once", async (t) => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const button = (child) => `17${((BOOK << 16) | child).toString(16).padStart(8, "0")}ffffffff`;
  const read = async (clicks) => {
    const f = reader(t);
    await search(f, PAPERS.records);
    await h.continueLine(f);
    for (const hex of clicks) {
      f.calls.length = 0;
      await f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
      h.tick(f);
    }
    return f;
  };
  const page = (f) => strings(f, BOOK).slice(-30);
  const NEXT = button(77), CLOSE = button(7);
  const apart = page(await read([NEXT, NEXT])), together = page(await read([NEXT + NEXT])), one = page(await read([NEXT]));
  assert.notDeepEqual(apart, one);
  assert.deepEqual(together, apart);
  assert.equal((await read([CLOSE + CLOSE])).player.getInterfaceId(), -1);
});

test("a bot nobody watches, with no main window mounted for it, turns and closes a book", async (t) => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const { openBook, openedBook, bookPagesFromSpreads } = h.QuestRuntime;
  const f = reader(t);
  f.player.setPlayerBot(true);
  t.mock.method(f.player, "isUnwatchedBot", () => true);
  openBook(f.player, "Notes", bookPagesFromSpreads([[["one"], []], [["two"], []], [["three"], []]]));
  const click = async (child, times) => {
    await f.connection.dispatch(decodeClientPackets(Buffer.from(`17${((BOOK << 16) | child).toString(16).padStart(8, "0")}ffffffff`.repeat(times), "hex")));
    h.tick(f);
  };
  await click(77, 2);
  assert.equal(openedBook(f.player)?.page, 2);
  await click(7, 2);
  assert.deepEqual([openedBook(f.player), f.player.getInterfaceId()], [undefined, -1]);
});

test("the book can be read again; a crate has nothing more", async (t) => {
  const f = reader(t, 8);
  await search(f, PAPERS.records);
  assert.match(h.shown(f).text, /^You take the Red Axe Employee Records book from its shelf again/);
  await h.continueLine(f);
  assert.equal(f.player.getInterfaceId(), BOOK);
  for (const crate of [PAPERS.letter, PAPERS.report, LISTS]) {
    const again = reader(t, 15);
    await search(again, crate);
    assert.equal(again.messages.at(-1)?.text, "There is nothing more inside this box.", `crate ${crate[0]}`);
    assert.deepEqual([again.player.getAttribute(LIBRARY), h.stage(again)], [15, OVERHEARD]);
    assert.deepEqual([again.player.getInterfaceId(), again.player.getPacketSender().getChatboxGroupId()], [-1, -1]);
  }
});

/** The archive's bookcases on the map: 22 of loc 8910. */
function bookcases(f) {
  const found = [];
  for (let x = 1896; x <= 1915; x++) for (let y = 4956; y <= 4974; y++) {
    if (h.core.MapObjects.get(8910, new h.core.Location(x, y, 2), f.player.getPrivateArea())) found.push([x, y]);
  }
  return found;
}
/** Clicks the bookcase from the cart's landing, as a player who has just come in, and walks there. */
async function searchFromTheCart(f, tile) {
  f.player.moveTo(new h.core.Location(1899, 4965, 2));
  h.tick(f);
  const said = f.messages.length;
  await h.dispatch(f, { type: "object_option", id: 8910, x: tile[0], y: tile[1], clickType: 1 });
  for (let i = 0; i < 40 && !boxText(f) && f.messages.length === said; i++) h.tick(f);
  h.ticks(f, 2);
  return { box: boxText(f), lines: f.messages.slice(said).map(({ text }) => text) };
}
const unreachable = ({ lines }) => lines.some((text) => /can't reach/i.test(text));

test("only the bookcase at 1904,4967 has the employee records; the others have no more once they are found (A t13133-13137)", async (t) => {
  const first = reader(t), all = bookcases(first), own = PAPERS.records[1].join();
  assert.equal(all.length, 22);
  let reached = 0;
  for (const tile of all) {
    const before = reader(t), answer = await searchFromTheCart(before, tile);
    const after = reader(t, 8), again = await searchFromTheCart(after, tile);
    assert.equal(unreachable(answer), unreachable(again), tile.join());
    if (unreachable(answer)) { assert.notEqual(tile.join(), own); continue; }
    reached++;
    if (tile.join() === own) {
      assert.match(answer.box, /^You find an interesting book/);
      assert.match(again.box, /^You take the Red Axe Employee Records book from its shelf again/);
      continue;
    }
    // Not recorded: the game's ordinary bookcase search.
    assert.deepEqual([answer.box, answer.lines[0], answer.lines.length], [null, "You search the books...", 2], tile.join());
    assert.equal(again.box, "You thoroughly search the bookcase but find no other books about the Red Axe.", tile.join());
    assert.equal(after.player.getPacketSender().getChatboxGroupId(), 229);
    await h.continueLine(after);
    for (const [f, library] of [[before, 0], [after, 8]]) assert.deepEqual([f.player.getAttribute(LIBRARY), f.player.getInterfaceId()], [library, -1], tile.join());
  }
  assert.equal(reached, 22);
});

test("records noted in an older save, from any bookcase, still count for the way on", async (t) => {
  const f = reader(t, 8);
  for (const paper of [PAPERS.letter, PAPERS.report]) {
    await search(f, paper);
    await h.continueLine(f);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 2);
  }
  assert.equal(h.stage(f), SEARCHED);
  const done = reader(t, 14, SEARCHED);
  await search(done, PAPERS.records);
  await h.continueLine(done);
  assert.deepEqual([done.player.getInterfaceId(), h.stage(done), done.player.getAttribute(LIBRARY)], [BOOK, SEARCHED, 14]);
});

test("a box whose player is taken away or whose place another takes notes nothing", async (t) => {
  for (const leave of [(f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)), (f) => h.core.StatementDialogue.send(f.player, "Something else.")]) {
    const f = reader(t);
    await search(f, PAPERS.letter);
    const group = f.player.getPacketSender().getChatboxGroupId();
    await leave(f);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 4, childIndex: -1 }]);
    h.ticks(f, 3);
    assert.deepEqual([varbit(f, 834), f.player.getInterfaceId() === LETTER], [0, false]);
  }
});

const CHAT = (162 << 16) | 568;
const stale = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };

test("a held or immediately answered amount or text prompt retires the archive box and permits a fresh search", async (t) => {
  for (const amount of [true, false]) for (const delay of [0, 1]) {
    const f = reader(t), sender = f.player.getPacketSender();
    await search(f, PAPERS.letter);
    assert.equal(sender.getChatboxGroupId(), 229);
    let replies = 0;
    const action = { execute() { replies++; } };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("What name?");
    }
    h.ticks(f, delay);
    await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" }]);
    f.connection.processTurnPackets();
    assert.equal(replies, 1);
    assert.equal(sender.hasInputPrompt(), false);
    await f.connection.dispatch([stale]);
    h.tick(f);
    assert.deepEqual([varbit(f, 834), sender.getChatboxGroupId()], [0, -1]);
    await search(f, PAPERS.letter);
    await h.continueLine(f);
    assert.equal(f.player.getInterfaceId(), LETTER);
  }
});

test("the Inventory stone with an occupied slot leaves the same paper box usable", async (t) => {
  const f = reader(t), sender = f.player.getPacketSender();
  f.player.getInventory().setItem(0, new h.core.Item(h.core.ItemIdentifiers.RAKE, 1));
  await search(f, PAPERS.report);
  const box = sender.getSubInterfaceAt(CHAT);
  assert.equal(box.groupId, 229);
  await h.dispatch(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: -1, itemId: -1 });
  assert.equal(sender.getSubInterfaceAt(CHAT), box);
  await h.continueLine(f);
  assert.equal(f.player.getInterfaceId(), REPORT);
});

test("a replacement mount of the same group survives a stale archive Continue", async (t) => {
  const f = reader(t), sender = f.player.getPacketSender();
  await search(f, PAPERS.letter);
  const replacement = sender.mountSubInterface(CHAT, 229, 0);
  await f.connection.dispatch([stale]);
  h.ticks(f, 2);
  assert.equal(sender.getSubInterfaceAt(CHAT), replacement);
  assert.equal(varbit(f, 834), 0);
});

test("a foreign movement hold retires an archive box", async (t) => {
  const f = reader(t);
  await search(f, PAPERS.letter);
  require("../plugins/skills/agility/ObstacleRunner.Agility").run({ player: f.player }, [{ wait: 20 }], { busyVarbit: false });
  await h.continueLine(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  assert.deepEqual([varbit(f, 834), f.player.getInterfaceId() === LETTER], [0, false]);
});

function cancelMove(player) {
  const { ForceMovementTask, ForceMovement, Location, TaskManager, Flag } = h.core;
  const move = new ForceMovement(player.getLocation().clone(), new Location(0, 1, 0), 0, 90, 0, -1);
  const task = new ForceMovementTask(player, 3, move);
  TaskManager.submit(task);
  task.stop();
  assert.equal(player.getForceMovement(), null);
  assert.ok(player.getUpdateFlag().flagged(Flag.FORCED_MOVEMENT));
}

test("cancelled force during a paper search stops an immediate reply", async (t) => {
  const f = reader(t);
  await search(f, PAPERS.letter);
  cancelMove(f.player);
  await f.connection.dispatch([{ ...stale }]);
  f.connection.processTurnPackets();
  assert.deepEqual([varbit(f, 834), f.player.getInterfaceId() === LETTER], [0, false]);
});

for (const before of [true, false]) test(`queued paper reply during ${before ? "pending removal" : "completed removal"}`, async (t) => {
  const f = reader(t);
  await search(f, PAPERS.letter);
  await f.connection.dispatch([{ ...stale }]);
  f.player.requestLogout();
  assert.ok(f.player.isLeavingWorld());
  if (before) f.connection.processTurnPackets();
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
  if (!before) f.connection.processTurnPackets();
  assert.equal(f.player.getAttribute(LIBRARY) & 2, 0);
});

const widget = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: -1, itemId: -1 });
for (const [from, to] of [["letter", "report"], ["report", "letter"], ["letter", "letter"], [null, "letter"]]) {
  for (const action of [false, true]) test(`queued ${action ? "paper widget" : "Continue"} from ${from} leaves the new ${to} unread`, async (t) => {
    const f = reader(t), { player } = f;
    if (from) await search(f, PAPERS[from]);
    await f.connection.dispatch([action ? widget(229, 4) : { ...stale }]);
    const [objectId, [x, y], stand, bit, group] = PAPERS[to];
    player.moveTo(new h.core.Location(...stand));
    const object = h.core.MapObjects.get(objectId, new h.core.Location(x, y, 2), player.getPrivateArea());
    assert.ok(object);
    h.PM.emitObjectInteraction({ player, object, objectId, location: { x, y, z: 2 }, clickType: 1, handled: false });
    const box = player.getPacketSender().getSubInterfaceAt(CHAT);
    assert.equal(box.groupId, 229);
    f.connection.processTurnPackets();
    assert.equal(varbit(f, bit), 0);
    assert.equal(player.getPacketSender().getSubInterfaceAt(CHAT), box);
    await h.continueLine(f);
    assert.deepEqual([varbit(f, bit), player.getInterfaceId()], [1, group]);
  });
}

const bookButton = (child) => widget(BOOK, child);
const resume = (child) => ({ type: "dialogue_continue", widgetId: (BOOK << 16) | child, childIndex: 1 });
for (const [from, to] of [["records", "other"], ["other", "records"], ["records", "records"], [null, "records"]]) {
  for (const packet of [bookButton, resume]) for (const button of [77, 75, 7]) {
    const kind = packet === resume ? "resume" : "button";
    test(`queued book ${kind} ${button} from ${from} cannot act on replacement ${to}`, async (t) => {
      const f = reader(t), { player } = f;
      const { readRecords } = require("../plugins/quests/forgettabletale/Papers.ForgettableTale");
      const { openBook } = require("../plugins/quests/QuestRuntime");
      const open = (name) => name === "records" ? readRecords(player) : openBook(player, "Other", [{}, {}]);
      const left = () => f.calls.filter(c => c.name === "sendString" && c.args[1] === ((BOOK << 16) | 9)).at(-1).args[0];
      if (from) {
        open(from);
        if (button === 75) await h.dispatch(f, bookButton(77));
      }
      await f.connection.dispatch([packet(button)]);
      player.getPacketSender().sendInterfaceRemoval();
      open(to);
      if (button === 75) h.PM.emitInterfaceActionClick({ player, action: 1, buttonId: (BOOK << 16) | 77, handled: false });
      const page = button === 75 ? "3" : "1";
      assert.equal(left(), page);
      f.connection.processTurnPackets();
      assert.deepEqual([player.getInterfaceId(), left()], [BOOK, page]);
      await h.dispatch(f, packet(button));
      if (button === 7) assert.notEqual(player.getInterfaceId(), BOOK);
      else assert.equal(left(), button === 77 ? "3" : "1");
    });
  }
}
