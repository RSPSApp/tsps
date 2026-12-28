// node --test tests/scenery-search-books.test.cjs
// Plain bookcases, the Varrock book shelves and sacks (rsprox captures: books in 21 recordings,
// revisions 227-242, e.g. local 1001726, 1002048, 1002053; sacks local 1000075, 1001339; Wiki:
// Bookcase), answered as fallbacks behind any plugin's own handler for the same name.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { TaskManager } = require("../dist/game/task/TaskManager");

const BOOK_LINES = [
  "None of them look very interesting.",
  "You find nothing to interest you.",
  "You don't find anything you'd ever want to read.",
];
let core, C, api;
const ownClaims = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  C = core.CacheDefinitions;
  api = PluginManager.createApi("ScenerySearch");
  require("../plugins/objects/ScenerySearch.plugin").register(api);
  // A plugin loaded after ScenerySearch that owns one bookcase: its handler still answers first.
  PluginManager.createApi("OwnBookcaseTest").onObjectInteraction("Bookcase", {
    Search: (event) => {
      if (event.objectId !== C.getLocId("questbookcase")) return false;
      ownClaims.push(event.objectId);
    },
  });
});

beforeEach(() => { ownClaims.length = 0; });

function fixture() {
  const player = new Player(null);
  player.setLocation(new core.Location(3011, 3204, 0));
  const sent = [];
  const sender = new Proxy({}, { get: (_target, key) => {
    if (key === "sendTypedMessage") return (type, text) => { sent.push([type === core.ChatType.SPAM ? "spam" : "typed", text]); return sender; };
    return () => sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (message) => sent.push(["message", message]);
  return { player, sent };
}

function search(f, gameval, roll = 0, tile = [3011, 3203, 0]) {
  const objectId = C.getLocId(gameval);
  const at = new core.Location(...tile); // by default Wydin's potato crate; the player stands south of it
  const object = new GameObject(objectId, at, 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() }; // as ObjectActionPacketListener sends it
  const original = Math.random;
  Math.random = () => roll;
  try {
    return PluginManager.emitObjectInteraction({ player: f.player, object, objectId, clickType: 1, location, handled: false });
  } finally {
    Math.random = original;
  }
}

function tick(n = 1) {
  for (let i = 0; i < n; i++) TaskManager.process();
}

test("a plain bookcase says it searched the books, then one of three lines a tick later", () => {
  for (const [roll, line] of [[0, BOOK_LINES[0]], [0.5, BOOK_LINES[1]], [0.99, BOOK_LINES[2]]]) {
    const f = fixture();
    assert.equal(search(f, "fai_varrock_posh_bookcase", roll), true);
    assert.deepEqual(f.sent, [], "nothing on the handler tick (arrival + 1)");
    tick();
    assert.deepEqual(f.sent, [["spam", "You search the books..."], ["message", line]], "both on arrival + 2 (rev 239+)");
    tick(3);
    assert.equal(f.sent.length, 2);
  }
});

test("old bookshelves and the two Varrock book shelves search the same way", () => {
  for (const gameval of ["canafis_bookshelf_old_short3", "fai_varrock_shelf_books", "fai_varrock_shelves_books"]) {
    const f = fixture();
    assert.equal(search(f, gameval, 0), true, gameval);
    tick();
    assert.deepEqual(f.sent, [["spam", "You search the books..."], ["message", BOOK_LINES[0]]], gameval);
  }
});

test("a player who logged out before the tick gets no book messages", () => {
  const f = fixture();
  search(f, "bookcase2");
  f.player.isRegistered = () => false;
  tick();
  assert.deepEqual(f.sent, []);
});

test("another plugin's own bookcase still answers first, even when it loaded later", () => {
  const f = fixture();
  assert.equal(search(f, "questbookcase"), true);
  tick();
  assert.deepEqual(ownClaims, [C.getLocId("questbookcase")]);
  assert.deepEqual(f.sent, []);
});

// The Wise Old Man's house in Draynor (rsprox 3202 ticks 8984-9337 and 3209, rev 232; the tinderboxes
// also 1768, rev 227) and the dwarves' bookcase in a Dorgesh-Kaan house (3188 tick 1828, rev 232, at
// 2735,5357): each its own line, in a message box on the handler tick, with no "You search the books...".
test("the Wise Old Man's old bookshelves and the dwarves' bookcase give their own line in a message box", () => {
  for (const [gameval, text, tile] of [
    ["bookshelf_old_short_movedin", "The bookshelf contains lots of antiquarian books."],
    ["wom_bookshelf_old_tall_double2", "The bookshelf contains lots of antiquarian books."],
    ["bookshelf_old_tall2_movedin", "The bookshelf contains lots of antiquarian books,<br>and a little toy horsie."],
    ["bookshelf_old_tall3_movedin3", "The bookshelf contains lots of antiquarian books,<br>and also a few tinderboxes."],
    ["bookshelf_old_short_withsphinx", "The bookcase contains lots of antiquarian books,<br>and a curious feline statue."],
    ["dwarf_keldagrim_bookcase", "You have no business looking through other people's bookcases!", [2735, 5357, 0]],
  ]) {
    const f = fixture();
    const boxes = [];
    f.player.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(...[...chain.getDialogues().values()].map((d) => d.text)) });
    assert.equal(search(f, gameval, 0.99, tile), true, gameval);
    assert.deepEqual(boxes, [text], gameval);
    tick(3);
    assert.deepEqual(f.sent, [], gameval);
  }
});

// The same loc (dwarf_keldagrim_bookcase, 6091) fills the Keldagrim Library, the city's public library (Wiki,
// Keldagrim Library: "players can search all of the bookcases"), downstairs and up: no recording searches one,
// so they search as any bookcase, not with the Dorgesh-Kaan house's line.
test("the Keldagrim Library's bookcases keep the generic search, on both floors", () => {
  for (const tile of [[2857, 10227, 0], [2865, 10224, 0], [2859, 10226, 1]]) {
    const f = fixture();
    const boxes = [];
    f.player.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(...[...chain.getDialogues().values()].map((d) => d.text)) });
    assert.equal(search(f, "dwarf_keldagrim_bookcase", 0.99, tile), true, `${tile}`);
    assert.deepEqual(boxes, [], `${tile}: no box`);
    tick();
    assert.deepEqual(f.sent, [["spam", "You search the books..."], ["message", BOOK_LINES[2]]], `${tile}`);
  }
});

test("an apple basket says the apples aren't yours (Wiki)", () => {
  const f = fixture();
  const at = new core.Location(2964, 9958, 0);
  const object = new GameObject(27522, at, 10, 0, null);
  assert.equal(PluginManager.emitObjectInteraction({
    player: f.player, object, objectId: 27522, clickType: 1, location: { x: 2964, y: 9958, z: 0 }, handled: false,
  }), true);
  assert.deepEqual(f.sent, [["message", "These aren't your apples!"]]);
});

test("the plain sacks find nothing on arrival; other sacks are left alone", () => {
  const f = fixture();
  assert.equal(search(f, "sacks"), true);
  assert.deepEqual(f.sent, [["message", "There's nothing interesting in these sacks."]]);

  const dig = fixture();
  assert.equal(search(dig, "digsamplesacks"), false);
  assert.deepEqual(dig.sent, []);
});

test("Wydin's potato and cabbage crates ask on the fourth tick and Yes takes one (rsprox 233/00465)", (t) => {
  for (const [gameval, item, many, one] of [["potato_crate", "potato", "potatoes", "potato"], ["cabbage_crate", "cabbage", "cabbages", "cabbage"]]) {
    const f = fixture();
    const prompts = [];
    t.mock.method(api, "sendMultiChatboxPrompt", (_player, title, ...options) => { prompts.push({ title, options }); return true; });
    const animations = [];
    f.player.performAnimation = (animation) => animations.push(animation.getId());
    assert.equal(search(f, gameval), true, gameval);
    assert.deepEqual(f.sent, [["message", `There are a lot of ${many} in the crate.`]], "the line on arrival");
    tick(3);
    assert.deepEqual(prompts, [], "no question before the fourth tick");
    tick();
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].title, `Do you want to take a ${one}?`);
    prompts[0].options[1]();
    assert.equal(f.player.getInventory().getAmount(C.getObjId(item)), 1, gameval);
    assert.deepEqual(f.sent.at(-1), ["message", `You take a ${one}.`]);
    assert.deepEqual(animations, [C.getSeqId("human_pickuptable")]);
    t.mock.restoreAll();
  }
});

// rsprox 233/00465: Search on tick 7315, a walk click on 7318, the question on 7319 with the
// player still on (3011,3204).
test("a walk click during the four ticks is ignored and the question still comes", (t) => {
  const f = fixture();
  f.player.setIndex(4321);
  f.player.setLocation(new core.Location(3011, 3204, 0));
  const prompts = [];
  t.mock.method(api, "sendMultiChatboxPrompt", (...args) => { prompts.push(args); return true; });
  search(f, "potato_crate");
  const queue = f.player.getMovementQueue();
  assert.equal(queue.isMovementBlocked(), true);
  tick(2);
  queue.requestWalk(new core.Location(3011, 3206, 0));
  assert.equal(queue.isMovementBlocked(), true, "the walk click neither moves nor cancels");
  tick();
  assert.equal(prompts.length, 0);
  tick();
  assert.equal(prompts.length, 1, "the question on the fourth tick");
  assert.equal(queue.isMovementBlocked(), false, "free again with the question open");
  assert.ok(f.player.getLocation().equals(new core.Location(3011, 3204, 0)));
});

test("a new click (cancelling the player's tasks) gives the hold back; another system's hold is kept", (t) => {
  const f = fixture();
  f.player.setIndex(4322);
  const prompts = [];
  t.mock.method(api, "sendMultiChatboxPrompt", (...args) => { prompts.push(args); return true; });
  const queue = f.player.getMovementQueue();
  search(f, "potato_crate");
  TaskManager.cancelTasks(f.player.getIndex());
  assert.equal(queue.isMovementBlocked(), false);
  tick(5);
  assert.deepEqual(prompts, []);

  search(f, "potato_crate");
  queue.setBlockMovement(true); // a cutscene or another plugin's hold
  tick(4);
  assert.equal(prompts.length, 1);
  assert.equal(queue.isMovementBlocked(), true, "not ours to release");
  queue.setBlockMovement(false);
});

// Plain crates and boxes (rsprox captures, revisions 227-242: e.g. 3181, 3219, local 1001331 for
// crates; 469, 3177, local 1001339 for boxes; 3237 Falador; 3202 Wizards' Tower).
test("plain crates and boxes give the captured line for their cache name, on arrival", () => {
  for (const [gameval, line] of [
    ["qip_cook_crate_stacked", "You search the crate but find nothing."],
    ["sarim_crate3", "You search the crate but find nothing."], // "Crates"
    ["dk_boxes", "There is nothing interesting in these boxes."],
    ["fai_falador_boxes", "You search the crates but find nothing."],
    ["fai_varrock_small_crates", "You search the crate, but find nothing of note."],
  ]) {
    const f = fixture();
    assert.equal(search(f, gameval), true, gameval);
    assert.deepEqual(f.sent, [["message", line]], gameval);
  }
});

test("every crate-search override is a real Crate, Crates or Boxes loc", () => {
  const data = require("../plugins/objects/data/crate-search.json");
  for (const loc of Object.keys(data.byLoc)) {
    const id = C.getLocId(loc);
    assert.equal(typeof id, "number", loc);
    assert.ok(Object.hasOwn(data.byName, C.getObject(id).name), `${loc} is ${C.getObject(id).name}`);
  }
});

// Unhandled quest-area crates keep their captured empty line, in a message box (rsprox 4288, 3229;
// godwars_crate local 1000491).
test("crates whose empty search is a message box open it instead of a game message", () => {
  for (const [gameval, text] of [
    ["castle_drakan_tinderbox_crate", "You search the crate, but find nothing of interest."],
    ["dt2_digsite_pickaxe_crate", "You search the crate, but find nothing of interest."],
    ["godwars_crate", "There is nothing in the crate."],
  ]) {
    const f = fixture();
    const boxes = [];
    // What godwars_crate gives a player who lacks them.
    for (const item of ["xbows_crossbow_bronze", "xbows_grapple_tip_bolt_mithril_rope"]) f.player.getInventory().adds(C.getObjId(item), 1);
    f.player.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(...[...chain.getDialogues().values()].map((d) => d.text)) });
    assert.equal(search(f, gameval), true, gameval);
    assert.deepEqual(f.sent, [], gameval);
    assert.deepEqual(boxes, [text], gameval);
  }
});

test("pog_crate and the locked Shayzien crate give their own captured line (local 1001457, 1049)", () => {
  for (const [gameval, line] of [["pog_crate", "You search the crate, but find nothing of note."], ["shayzien_crate_01_dark_op", "This crate is locked."]]) {
    const f = fixture();
    assert.equal(search(f, gameval), true, gameval);
    assert.deepEqual(f.sent, [["message", line]], gameval);
  }
});
