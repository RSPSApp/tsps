// Run after `yarn build`: node --test tests/forgettable-tale-junctions.test.cjs
//
// Forgettable Tale...'s cart tunnel: the dwarven machinery's junction interface, the stones it takes, and where the
// cart goes, against rsprox.com 327b24a2 (rev 243) and the Wiki's Room 1/3/5 steps: each recorded setting reaches
// its platform or the chasm's way out, a junction left unturned or a wrong branch is the transcript's blocked or
// dead-end line, placing a stone does not use it up, and a stone lost is found again. The King's Axe Inn barman's
// after-brewing talk still sells his drinks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TUNNEL_ENTERED = 13;
const EAVESDROPPED = 14;
const LIBRARY_SEARCHED = 15;
const STOUT_COLLECTED = 9;
const START = [1863, 4956, 1];
const MACHINERY = 8878;
const BOX = 8879;
const CART = 8924;
const RETURN_CART = 8925;
const STORY_EXIT_NEXT = 8884;
const GREEN = 6120;
const YELLOW = 6119;
const ROOM = "quest.forgettable_tale.tunnel-room";
const LIBRARY = "quest.forgettable_tale.library";
const BLOCKED = "This junction is blocked. I'd better go back to the start and find some way to make it go left or right.";

before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[1861, 4955], [2924, 10165]]);
});
after(() => h.teardown());

const xyz = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const held = (f) => [f.player.getInventory().getAmount(GREEN), f.player.getInventory().getAmount(YELLOW)];
const varbit = (f, id) => f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === id)?.args[1];
/** The transcript's message steps no recording shows go to the chat (the recorded ones are message boxes). */
const lastChat = (f) => f.messages.at(-1)?.text;

function tunnelPlayer(t, { room = 1, stage = TUNNEL_ENTERED } = {}) {
  return h.actor(t, { at: START, stage, done: ["giant_dwarf"], attributes: { [ROOM]: room } });
}

/** Clicks a loc as the object handler gets it. */
function clickOnly(f, id, [x, y, z], actions) {
  h.PM.emitObjectInteraction({
    player: f.player, objectId: id, object: new h.core.GameObject(id, new h.core.Location(x, y, z), 10, 0, null),
    definition: { getActions: () => actions, getName: () => "" }, location: { x, y, z }, clickType: 1, handled: false,
  });
}

/** Clicks a loc, then reads (and closes) the line it shows, if any. */
function click(f, id, at, actions) {
  clickOnly(f, id, at, actions);
  const text = h.shown(f)?.text ?? null;
  f.player.getDialogueManager().reset();
  return text;
}

const searchBox = (f, at = [1862, 4954, 1]) => click(f, BOX, at, ["Search"]);
const ride = (f) => click(f, CART, [1864, 4957, 1], ["Ride", "Return"]);

async function press(f, uid) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 0xffff, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  h.tick(f);
}

/**
 * Opens the machinery, clicks each junction until it shows 1 (green) or 2 (yellow) - with no green left the first
 * click is yellow (rsprox.com 3038ef54 switch_l) - and presses Ok.
 */
async function setJunctions(f, group, junctions) {
  const component = (name) => h.core.CacheDefinitions.getComponentId(`${group}:${name}`);
  const groupId = component("ok_button") >>> 16;
  assert.equal(click(f, MACHINERY, [1860, 4955, 1], ["Control"]), null, "the machinery opens its interface");
  assert.equal(f.player.getInterfaceId(), groupId);
  for (const [letter, value] of Object.entries(junctions)) {
    const varbitId = 842 + letter.charCodeAt(0) - 97; // forget_ifN
    for (let i = 0; i < 3 && varbit(f, varbitId) !== value; i++) await press(f, component(`switch_${letter}`));
    assert.equal(varbit(f, varbitId), value, `switch ${letter}`);
  }
  await press(f, component("ok_button"));
  assert.notEqual(f.player.getInterfaceId(), groupId, "Ok closes it");
}

async function toPlatform(f, group, junctions, landing) {
  await setJunctions(f, group, junctions);
  assert.equal(ride(f), null);
  assert.deepEqual(xyz(f), landing);
  assert.ok(h.core.MapObjects.ownerObjectsOf(f.player).some((o) => o.getId() === RETURN_CART), "the cart back waits on the platform");
}

function backToStart(f) {
  const cart = h.core.MapObjects.ownerObjectsOf(f.player).find((o) => o.getId() === RETURN_CART).getLocation();
  assert.equal(click(f, RETURN_CART, [cart.getX(), cart.getY(), cart.getZ()], ["Ride"]), "You take the minecart back to the start point.");
  assert.deepEqual(xyz(f), START);
  assert.deepEqual(h.core.MapObjects.ownerObjectsOf(f.player), [], "the platform's locs go with the player");
}

test("Room 1: the box's stones, the machinery's counts, and the Wiki's three settings to both platforms and out", async (t) => {
  const f = tunnelPlayer(t);
  assert.equal(searchBox(f), "You find a green stone and a yellow stone in the storage box. You wonder what you can use these for...");
  assert.deepEqual(held(f), [1, 1]);
  assert.equal(searchBox(f), null);
  assert.equal(lastChat(f), "There is nothing more inside this box.");

  // Yellow at the far left, green one spot below it.
  await toPlatform(f, "forget_puzzle1", { a: 2, c: 1 }, [1897, 4986, 3]);
  assert.deepEqual(held(f), [1, 1], "a placed stone is not used up");
  assert.equal(searchBox(f, [1898, 4985, 3]), "You search the box and find another stone with a green marking on it. Perhaps you should take the cart back to the start and see what you can do with it?");
  assert.equal(varbit(f, 864), 1, "forget_box1_emptied");
  backToStart(f);

  // Green, yellow, green: the Wiki's first way to the second platform.
  await toPlatform(f, "forget_puzzle1", { a: 1, b: 2, e: 1 }, [1897, 4985, 3]);
  assert.equal(searchBox(f, [1897, 4986, 3]), "You search the box and find another stone with a yellow marking on it.");
  assert.deepEqual(held(f), [2, 2]);
  backToStart(f);
  // Green, green, yellow: the other way.
  await toPlatform(f, "forget_puzzle1", { a: 1, b: 1, d: 2 }, [1897, 4985, 3]);
  backToStart(f);

  // The two yellows on the left, the two greens on the right.
  await setJunctions(f, "forget_puzzle1", { a: 2, c: 2, f: 1, g: 1 });
  assert.deepEqual([varbit(f, 861), varbit(f, 862)], [0, 0], "forget_num_left/right: every stone placed");
  assert.match(ride(f) ?? "", /What's the new plan\?/, "the listening room's conversation");
  assert.deepEqual(xyz(f), [1888, 4982, 2]);
  assert.equal(h.stage(f), EAVESDROPPED);
  assert.deepEqual(held(f), [0, 0], "the chasm's stones stay behind");
});

test("wrong settings: an unturned junction is blocked, a wrong branch a dead end, and the player stays at the start", async (t) => {
  const f = tunnelPlayer(t);
  searchBox(f);
  assert.equal(ride(f), BLOCKED);
  assert.deepEqual(xyz(f), START);
  await setJunctions(f, "forget_puzzle1", { a: 1 }); // b is left unturned
  assert.equal(ride(f), BLOCKED);
  await toPlatform(f, "forget_puzzle1", { a: 2, c: 1 }, [1897, 4986, 3]);
  searchBox(f, [1898, 4985, 3]);
  backToStart(f);
  await toPlatform(f, "forget_puzzle1", { a: 1, b: 2, e: 1 }, [1897, 4985, 3]);
  searchBox(f, [1897, 4986, 3]);
  backToStart(f);
  await setJunctions(f, "forget_puzzle1", { a: 1, b: 2, e: 2 }); // e's lower branch ends at a buffer
  assert.equal(ride(f), "I've come to a dead end. I'd better get back to the start.");
  assert.deepEqual(xyz(f), START);
  // The chasm's other branches need more stones than it has (the top box three greens: "cannot be reached").
  assert.deepEqual(held(f), [2, 2]);
});

test("stones are never lost: a drop is refused, and the start box gives the chasm's stones again", async (t) => {
  const f = tunnelPlayer(t);
  searchBox(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === GREEN);
  await h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, itemId: GREEN, slot, option: "Drop" });
  assert.equal(lastChat(f), "You'd better hang on to this, it looks important.", "the handler took the Drop");
  f.player.getDialogueManager().reset();
  assert.deepEqual(held(f), [1, 1]);

  await toPlatform(f, "forget_puzzle1", { a: 2, c: 1 }, [1897, 4986, 3]);
  searchBox(f, [1898, 4985, 3]);
  backToStart(f);
  f.player.getInventory().deleteNumber(GREEN, 2); // lost (a death)
  assert.equal(searchBox(f), "You find a green stone and a yellow stone in the storage box. You wonder what you can use these for...");
  assert.deepEqual(held(f), [1, 1]);
  await toPlatform(f, "forget_puzzle1", { a: 2, c: 1 }, [1897, 4986, 3]);
  assert.match(searchBox(f, [1898, 4985, 3]) ?? "", /another stone with a green marking/, "the platform box fills up again");
  assert.deepEqual(held(f), [2, 1]);
  assert.equal(searchBox(f, [1898, 4985, 3]), null);
  assert.equal(lastChat(f), "There is nothing more inside this box.");
});

test("Rooms 3 and 5: the hole, the recorded settings to each platform, the top chest, the archive, deeper, the last ride", async (t) => {
  const f = tunnelPlayer(t, { room: 2, stage: EAVESDROPPED });
  f.player.moveTo(new h.core.Location(1888, 4982, 2));
  click(f, STORY_EXIT_NEXT, [1889, 4982, 2], ["Enter"]);
  assert.deepEqual(xyz(f), START, "Room 3's chasm");
  assert.equal(searchBox(f), "You find a green stone and two yellow stones in the storage box.");

  await toPlatform(f, "forget_puzzle2", { a: 1, b: 2, e: 2 }, [1898, 4986, 3]);
  assert.equal(searchBox(f, [1898, 4985, 3]), "You search the box and find another stone with a green marking on it.");
  backToStart(f);
  await toPlatform(f, "forget_puzzle2", { a: 2, c: 2, f: 1, k: 1 }, [1906, 4986, 3]);
  assert.equal(searchBox(f, [1906, 4985, 3]), "You search the box and find yet another stone with a green marking on it.");
  backToStart(f);
  assert.deepEqual(held(f), [3, 2]);
  await setJunctions(f, "forget_puzzle2", { a: 1, b: 1, d: 1, g: 2, i: 2 });
  assert.equal(ride(f), null);
  assert.equal(lastChat(f), "The box turns out to be completely empty. And after all that effort to get here!", "the Wiki's empty top chest");
  await setJunctions(f, "forget_puzzle2", { a: 1, b: 1, d: 2, j: 1, l: 2 });
  assert.equal(ride(f), null);
  assert.deepEqual(xyz(f), [1899, 4965, 2], "the archive");
  assert.deepEqual(held(f), [0, 0]);

  h.quest().setStage(f.player, LIBRARY_SEARCHED);
  f.player.setAttribute(LIBRARY, 15);
  f.player.moveTo(new h.core.Location(1913, 4965, 2));
  const deeper = await h.converse(f, () => {
    clickOnly(f, STORY_EXIT_NEXT, [1914, 4965, 2], ["Enter"]);
    assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Move deeper into the mines?" });
  }, ["Yes."]);
  assert.ok(deeper.some((line) => line.includes("What the Guthix is this? Another chasm? And even more tracks!")), JSON.stringify(deeper));
  assert.deepEqual(xyz(f), START, "Room 5's chasm");
  f.player.getDialogueManager().reset();
  assert.equal(searchBox(f), "You find two green stones and two yellow stones in the storage box.");
  await toPlatform(f, "forget_puzzle3", { a: 1, b: 1, d: 2, f: 2 }, [1906, 4985, 3]);
  assert.match(searchBox(f, [1906, 4987, 3]) ?? "", /one green, one yellow/);
  backToStart(f);
  await toPlatform(f, "forget_puzzle3", { a: 2, c: 2, e: 2, g: 1, i: 1, l: 1 }, [1897, 4985, 3]);
  assert.match(searchBox(f, [1898, 4986, 3]) ?? "", /you know what to do with those by now/);
  backToStart(f);
  await setJunctions(f, "forget_puzzle3", { a: 1, b: 1, d: 2, f: 1, h: 2, k: 1, n: 2, q: 2 });
  assert.equal(ride(f), "There's the Red Axe director again!");
});

/** Clicks a loc by packet, so the player walks to it over the map's collision first; returns the line it shows. */
async function walkClick(f, id, [x, y]) {
  await h.clickObject(f, id, [x, y]);
  const text = h.shown(f)?.text ?? null;
  f.player.getDialogueManager().reset();
  return text;
}

// LiveSmoke's soft-lock: Room 1's first platform landed on the second platform's box, so after its own box the cart
// back was walled in. Each platform shows only what stands there (rsprox.com 327b24a2 ticks 644-658, 715-728); the
// box each ride's player searched there is the recording's.
test("every platform: its box and then its cart back are reached on foot from where the ride stops", async (t) => {
  const rooms = [
    { room: 1, stage: TUNNEL_ENTERED, group: "forget_puzzle1", rides: [
      [{ a: 2, c: 1 }, [1897, 4986, 3], [1898, 4985]], [{ a: 1, b: 2, e: 1 }, [1897, 4985, 3], [1897, 4986]]] },
    { room: 3, stage: EAVESDROPPED, group: "forget_puzzle2", rides: [
      [{ a: 1, b: 2, e: 2 }, [1898, 4986, 3], [1898, 4985]], [{ a: 2, c: 2, f: 1, k: 1 }, [1906, 4986, 3], [1906, 4985]]] },
    { room: 5, stage: LIBRARY_SEARCHED, group: "forget_puzzle3", rides: [
      [{ a: 1, b: 1, d: 2, f: 2 }, [1906, 4985, 3], [1906, 4987]], [{ a: 2, c: 2, e: 2, g: 1, i: 1, l: 1 }, [1897, 4985, 3], [1898, 4986]]] },
  ];
  for (const { room, stage, group, rides } of rooms) {
    const f = tunnelPlayer(t, { room, stage });
    searchBox(f);
    for (const [junctions, landing, box] of rides) {
      await toPlatform(f, group, junctions, landing);
      const owned = h.core.MapObjects.ownerObjectsOf(f.player);
      const tiles = (id) => owned.filter((o) => o.getId() === id).map((o) => [o.getLocation().getX(), o.getLocation().getY()]);
      for (const shown of tiles(BOX)) assert.notDeepEqual(shown, landing.slice(0, 2), `room ${room}: no box stands where the ride stops`);
      assert.match(await walkClick(f, BOX, box) ?? "", /stone/, `room ${room}: the box at ${box} is reached`);
      const [cart] = tiles(RETURN_CART);
      assert.equal(await walkClick(f, RETURN_CART, cart), "You take the minecart back to the start point.", `room ${room}: the cart back at ${cart} is reached`);
      assert.deepEqual(xyz(f), START);
    }
  }
});

const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

test("stones kept back in the bank are counted: no second set from the start box, and none past what the boxes gave", async (t) => {
  const f = tunnelPlayer(t);
  searchBox(f);
  const inv = f.player.getInventory();
  const bank = f.player.getBank(0);
  inv.deleteNumber(GREEN, 1);
  inv.deleteNumber(YELLOW, 1);
  bank.setItem(0, new h.core.Item(GREEN, 1));
  bank.setItem(1, new h.core.Item(YELLOW, 1));
  assert.equal(searchBox(f), null);
  assert.equal(lastChat(f), "There is nothing more inside this box.", "the banked set still counts");
  assert.deepEqual(held(f), [0, 0]);

  // The yellow lost (a death), the green still banked: the box gives the set again and the banked green goes.
  bank.setItem(1, new h.core.Item(-1, 0));
  assert.match(searchBox(f) ?? "", /You find a green stone and a yellow stone/);
  assert.deepEqual(held(f), [1, 1]);
  assert.equal(bank.getAmount(GREEN), 0, "the old green leaves the bank");

  // Stones that come back after that (a grave) do not count twice: the machinery has the box's one of each.
  inv.add(new h.core.Item(GREEN, 1), false);
  inv.add(new h.core.Item(YELLOW, 1), false);
  await setJunctions(f, "forget_puzzle1", {});
  assert.deepEqual([varbit(f, 861), varbit(f, 862)], [1, 1], "forget_num_left/right: what the boxes gave");
});

test("a save from before the puzzle, past Room 1 and standing in the archive, is in the archive and can go deeper", async (t) => {
  const at = [1905, 4964, 2];
  const f = h.actor(t, { at, stage: EAVESDROPPED, done: ["giant_dwarf"], attributes: { "quest.forgettable_tale.puzzle": 3 } });
  login(f);
  assert.equal(f.player.getAttribute(ROOM), 4, "the archive");
  assert.deepEqual(xyz(f), at);
  h.quest().setStage(f.player, LIBRARY_SEARCHED);
  f.player.setAttribute(LIBRARY, 15);
  clickOnly(f, STORY_EXIT_NEXT, [1914, 4965, 2], ["Enter"]);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Move deeper into the mines?" });

  const listening = h.actor(t, { at: [1880, 4979, 2], stage: EAVESDROPPED, done: ["giant_dwarf"], attributes: { "quest.forgettable_tale.puzzle": 3 } });
  login(listening);
  assert.equal(listening.player.getAttribute(ROOM), 2, "one in the listening room keeps its hole");
});

// The old southern cart left every legacy puzzle-3 player at 1888,4982 in the listening room, archive progress or not.
test("a save with archive progress in the listening room goes on to the archive, its searches kept; one elsewhere stays", async (t) => {
  for (const [stage, library] of [[EAVESDROPPED, 1], [LIBRARY_SEARCHED, 15]]) {
    const f = h.actor(t, { at: [1888, 4982, 2], stage, done: ["giant_dwarf"], attributes: { "quest.forgettable_tale.puzzle": 3, [LIBRARY]: library } });
    login(f);
    assert.equal(f.player.getAttribute(ROOM), 4, `the archive (library ${library})`);
    assert.deepEqual(xyz(f), [1899, 4965, 2], `on the archive's landing (library ${library})`);
    assert.equal(f.player.getAttribute(LIBRARY), library, "the archive's searches are kept");
  }
  const elsewhere = h.actor(t, { at: [2924, 10165, 0], stage: EAVESDROPPED, done: ["giant_dwarf"], attributes: { "quest.forgettable_tale.puzzle": 3, [LIBRARY]: 1 } });
  login(elsewhere);
  assert.equal(elsewhere.player.getAttribute(ROOM), 4, "the archive");
  assert.deepEqual(xyz(elsewhere), [2924, 10165, 0], "one who logged out in Keldagrim is not moved");
});

test("a login resends the boxes searched, and a death takes the platform's locs away", async (t) => {
  const f = tunnelPlayer(t);
  searchBox(f);
  await toPlatform(f, "forget_puzzle1", { a: 2, c: 1 }, [1897, 4986, 3]);
  searchBox(f, [1898, 4985, 3]);
  h.PM.emitPlayerDeath({ player: f.player, killer: null, itemsLost: true, handled: false });
  assert.deepEqual(h.core.MapObjects.ownerObjectsOf(f.player), []);
  const from = f.calls.length;
  login(f);
  const sent = (id) => f.calls.slice(from).findLast((c) => c.name === "sendVarbit" && c.args[0] === id)?.args[1];
  assert.deepEqual([sent(863), sent(864), sent(865)], [1, 1, 0], "forget_start_emptied, forget_box1/2_emptied");
  assert.deepEqual(xyz(f), START, "off the platform");
});

test("the King's Axe Inn barman's after-brewing talk: the Kelda stout line, and a beer still sold", async (t) => {
  const f = h.actor(t, { at: [2919, 10165, 0], stage: STOUT_COLLECTED, done: ["giant_dwarf"] });
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, 5), false);
  const barman = h.spawn(f, 2384, [2920, 10165, 0]);
  const stout = await h.converse(f, () => h.talk(f, barman), ["A Kelda stout please."]);
  assert.ok(stout.some((line) => line.includes("They're not easy to come by... and I believe you already have one?")), JSON.stringify(stout));
  const beer = await h.converse(f, () => h.talk(f, barman), ["A beer please.", "Pay."]);
  assert.ok(beer.some((line) => line.includes("Here you go. One delicious pint of beer.")), JSON.stringify(beer));
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS), 4);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.BEER), 1);
});
