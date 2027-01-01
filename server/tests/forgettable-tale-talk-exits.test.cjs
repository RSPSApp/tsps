// Run after `yarn build`: node --test tests/forgettable-tale-talk-exits.test.cjs
//
// FORGETTABLE_TALE_EVERY=1 leaves every talk at every line in every way (some 20 minutes); without it each way has every fourth line.
//
// Every talk of Forgettable Tale... left at each of its lines and menus: by a real death, a spell, a teleport tab, a move by the
// server, a logout, a forced movement, the player's own clicks, another chat over it, or a window, a make menu or a prompt. The
// answer to the line it still showed is sent after it: nothing more of the talk comes, and what took its place stays up and works.
// D t2373 and F t2864 walk away from the reminder menu. Other exits are local safeguards. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs"); // its ways out, windows and other chats; nothing of that quest
const { h, AWAY, CLICKS, KINDS, WINDOWS, each, tick, send } = X;
const EVERY = process.env.FORGETTABLE_TALE_EVERY === "1";

const KEY = "quest.forgettable_tale.";
const HOUSE = [2913, 10221, 0];
const RED_AXE = "I need to know about the Red Axe...", SEEDS = 15;
let I, N;

before(async () => {
  ({ I, N } = await X.setup());
  for (const [x, y] of [HOUSE, [1861, 4955], [1888, 4982], [1913, 4965], [2853, 10203]]) h.core.RegionManager.loadMapFiles(x, y);
  h.key = "forgettable_tale";
});
after(h.teardown);

/** A loc of the tunnel's, used where the player stands. */
const loc = (name, option, x = HOUSE[0], y = HOUSE[1], z = 0) => (f) => h.PM.emitObjectInteraction({
  player: f.player, object: { getId: () => h.core.ObjectIdentifiers[name], getLocation: () => f.player.getLocation() }, objectId: h.core.ObjectIdentifiers[name],
  definition: { getActions: () => [option], getName: () => name }, clickType: 1, location: { x, y, z }, handled: false,
});
function rideIn(f) {
  const ride = { player: f.player };
  h.PM.emitCustomEvent("minecarts:closed-tunnel", ride);
  ride.entry.land();
  ride.entry.arrived();
}
async function drink(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KELDA_STOUT);
  await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 2, slot, itemId: I.KELDA_STOUT });
  tick(f);
}
async function plant(f) {
  f.player.moveTo(new h.core.Location(2852, 10203, 0));
  tick(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KELDA_SEED);
  await send(f, { type: "item_on_object", itemId: I.KELDA_SEED, slot, widgetId: 149 << 16, objectId: 8877, x: 2853, y: 10203 });
  tick(f, 2);
}
const IN = 13, SEARCHING = 14;

/**
 * The conductor's "Ask any other question." is his own page's, and the tunnel's machinery writes in the chat alone.
 * Talk -> [NPC or what opens it, stage, { attributes, items }, the menus' picks].
 */
const TALKS = {
  "Veldaban's offer": ["COMMANDER_VELDABAN_2", 0, {}, ["Very interested!", "No.", "No."]],
  "Veldaban again": ["COMMANDER_VELDABAN_2", 1, {}, []],
  "the drunken dwarf": ["DRUNKEN_DWARF_2", 1, {}, [RED_AXE]],
  "his beer": ["DRUNKEN_DWARF_2", 2, { items: () => [I.BEER] }, [RED_AXE]],
  "a lost seed": ["DRUNKEN_DWARF_2", 4, { attributes: { seeds: SEEDS } }, [RED_AXE]],
  "the rowdy dwarf": ["ROWDY_DWARF", 3, { attributes: { seeds: 1 } }, []],
  "still looking": ["ROWDY_DWARF", 3, { attributes: { seeds: 1, "item-request": () => I.BROWN_TOY_HORSEY } }, ["I'm still looking for that."]],
  "where to look": ["ROWDY_DWARF", 3, { attributes: { seeds: 1, "item-request": () => I.BROWN_TOY_HORSEY } }, ["I really don't know where to look."]],
  "his item": ["ROWDY_DWARF", 3, { attributes: { seeds: 1, "item-request": () => I.CABBAGE, "item-request-at": () => Date.now() }, items: () => [I.CABBAGE] }, []],
  "Khorvak's drink": ["KHORVAK_A_DWARVEN_ENGINEER", 3, { attributes: { seeds: 1 }, items: () => [I.DWARVEN_STOUT] }, ["What if I offer you a drink?"]],
  "Khorvak's loan": ["KHORVAK_A_DWARVEN_ENGINEER", 3, { attributes: { seeds: 1 } }, ["No wait, I want to borrow it after all."]],
  "Gauss's toast": ["GAUSS", 3, { attributes: { seeds: 1 }, items: () => [I.BEER_GLASS] }, []],
  "Rind's advice": ["RIND_THE_GARDENER", 4, { attributes: { seeds: SEEDS } }, []],
  "Rind's letter": ["RIND_THE_GARDENER", 6, { attributes: { farming: 4, "plant-time": () => Date.now() } }, ["Alright, I'll deliver that letter for you."]],
  "Elstan": ["ELSTAN", 6, { attributes: { letter: 0 }, items: () => [I.LETTER_3] }, []],
  "Rind's reward": ["RIND_THE_GARDENER", 6, { attributes: { farming: 4, "plant-time": () => Date.now(), letter: 1 } }, []],
  "lost hops": ["RIND_THE_GARDENER", 7, {}, []],
  "the barmaid's stout": ["BARMAID", 9, { attributes: { "had-stout": true } }, ["I'd like a Kelda stout please."]],
  "the stout and the tale": ["DRUNKEN_DWARF_2", 9, { items: () => [I.KELDA_STOUT] }, [RED_AXE]],
  "Veldaban, the tale heard": ["COMMANDER_VELDABAN_2", 10, {}, []],
  "the cart conductor": ["CART_CONDUCTOR_8", 10, {}, ["Ask about closed off tunnel."]],
  "the director": ["BLUE_OPAL_DIRECTOR_2", 10, { attributes: { conductor: true } }, ["Can you help me with a boarded up tunnel?"]],
  "Veldaban, bewitched": ["COMMANDER_VELDABAN_2", 16, {}, []],
  "the rest of the tale, again": ["DRUNKEN_DWARF_2", 9, { attributes: { "had-stout": true, "tale-begun": true } }, []],
  "the director's usual talk, again": ["BLUE_OPAL_DIRECTOR_2", 10, { attributes: { conductor: true } }, ["It's an honour to meet you!"]],
  "drinking the stout, again": [drink, 9, { items: () => [I.KELDA_STOUT] }, []],
  "the tunnel's first words, again": [rideIn, 12, { attributes: { boarding: true } }, []],
  "the tunnel's box, again": [loc("BOX", "Search"), IN, { attributes: { "tunnel-room": 1 } }, []],
  "the tunnel's cart, blocked, again": [loc("TRAIN_CART_5", "Ride"), IN, { attributes: { "tunnel-room": 1 } }, []],
  "the tunnel's cart to a dead end, again": [loc("TRAIN_CART_5", "Ride"), IN, { attributes: { "tunnel-room": 1, junctions: "11010000" } }, []],
  "the platform's cart back, again": [loc("TRAIN_CART_6", "Ride"), IN, { attributes: { "tunnel-room": 1 } }, []],
  "the listening": [loc("TRAIN_CART_5", "Ride"), IN, { attributes: { "tunnel-room": 1, junctions: "20200110" } }, []],
  "deeper into the mines": [loc("CAVE_ENTRANCE_39", "Enter", 1914), 15, { attributes: { "tunnel-room": 4, library: 15 } }, ["Yes."]],
  "planting before Rind is asked, again": [plant, 4, { attributes: { seeds: SEEDS }, items: () => [I.KELDA_SEED] }, []],
  "a platform's box, again": [loc("BOX", "Search", 1898, 4985, 3), IN, { attributes: { "tunnel-room": 1 } }, []],
  "the second chasm's first words, again": [loc("CAVE_ENTRANCE_39", "Enter", 1889, 4982, 2), SEARCHING, { attributes: { "tunnel-room": 2 } }, []],
  "the start cart's question, again": [(f) => h.PM.emitObjectInteraction({ player: f.player, objectId: 8924, object: { getId: () => 8924, getLocation: () => f.player.getLocation() },
    definition: { getActions: () => ["Ride", "Return"], getName: () => "Train cart" }, clickType: 2, location: { x: 1864, y: 4957, z: 1 }, handled: false }), IN, { attributes: { "tunnel-room": 1 } }, ["No."]],
  "the barmaid's beer": ["BARMAID", 9, { attributes: { "had-stout": true }, items: () => [I.KELDA_STOUT, I.COINS, I.COINS] }, ["I'd like a beer please.", "Pay."]],
  "the barman's beer": ["BARMAN_2", 9, { attributes: { "had-stout": true }, items: () => [I.KELDA_STOUT, I.COINS] }, ["A beer please.", "Pay."]],
  "the archive's book": [loc("BOOKCASE_37", "Search", 1904, 4967, 2), SEARCHING, {}, []],
  "the archive's letter": [loc("CRATE_73", "Search"), SEARCHING, {}, []],
  "the archive's report": [loc("CRATE_74", "Search"), SEARCHING, {}, []],
  "the archive's way on, again": [loc("CAVE_ENTRANCE_39", "Go-through", 1914), SEARCHING, {}, []],
};
const ITEMS = ["KELDA_SEED", "KELDA_HOPS", "KELDA_STOUT", "LETTER_3", "BEER", "BEER_GLASS", "DWARVEN_STOUT", "CABBAGE", "MARRENTILL_SEED", "COINS", "SQUARE_STONE", "SQUARE_STONE_2"];
const SAVED = ["seeds", "seeds-asked", "farming", "boarding", "beer-given", "letter", "item-request", "had-stout", "conductor", "tale-begun", "library", "tunnel-room", "tunnel-boxes", "junctions", "overheard"];

function actor(t, [, stage, { attributes = {}, items = () => [] }]) {
  const f = X.actor(t, { stage, at: HOUSE, items, done: ["giant_dwarf", "fishing_contest"] });
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(KEY + key, typeof value === "function" ? value() : value);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.COOKING, 30).setMaxLevels(h.core.Skill.FARMING, 30);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  return f;
}
const open = (f, [npc]) => typeof npc === "function" ? npc(f) : h.talk(f, h.spawn(f, N[npc], [HOUSE[0] + 1, HOUSE[1], 0]));
/** A real death empties the pack. */
const state = (f, dead) => ({
  stage: h.stage(f), saved: SAVED.map((key) => f.player.getAttribute(KEY + key) ?? null),
  ...(!dead && { items: ITEMS.map((name) => f.player.getInventory().getAmount(I[name])) }),
});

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
  return !!h.shown(f)?.text;
}
function reply(f, line, picks) {
  if (line.who !== "menu") return X.packetFor(f);
  const options = line.text.split("|");
  return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.findIndex((option) => picks.includes(option)) + 1 };
}
/** The talk at `depth` boxes in. */
async function reach(t, talk, depth) {
  const f = actor(t, talk), left = [...talk[3]];
  await open(f, talk);
  assert.ok(h.shown(f)?.text, "it opens");
  for (let i = 0; i < depth; i++) await goOn(f, left);
  return [f, left];
}
const lengths = new Map();
async function lengthOf(name, talk) {
  if (!lengths.has(name)) {
    lengths.set(name, await each(async (t) => {
      const [f, left] = await reach(t, talk, 0), was = JSON.stringify(state(f));
      let count = 1;
      while (await goOn(f, left)) assert.ok(++count < 70);
      assert.deepEqual(left, [], `${name}: every pick made`);
      if (name === "still looking" || name === "where to look") {
        assert.equal(JSON.stringify(state(f)), was, "neither reply changes the request or gives the seed");
      } else if (!/again|offer|tale heard$/.test(name)) assert.notEqual(JSON.stringify(state(f)), was, `${name}: played out, it changes something`);
      return count;
    }));
  }
  return lengths.get(name);
}

const EXITS = Object.entries({ ...AWAY, ...CLICKS, "a logout": X.logout });
for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: left at any line, nothing more of it comes`, async () => {
    const length = await lengthOf(name, talk);
    for (let depth = 0; depth < length; depth++) for (const [index, [exit, leave]] of EXITS.entries()) {
      // The move by the server at every line; each other exit at every fourth, and at the last.
      if (!EVERY && exit !== "a move by the server" && depth !== length - 1 && depth % 4 !== index % 4) continue;
      await each(async (t) => {
        const [f, left] = await reach(t, talk, depth);
        const line = h.shown(f), stale = reply(f, line, left), what = `${exit} at "${line.text}"`;
        const dead = exit === "a death", was = state(f, dead), said = f.said.length;
        await leave(f);
        if (CLICKS[exit]) {
          tick(f);
          if (h.shown(f)?.text === line.text) return; // a click that leaves the chat as it is
        }
        await send(f, stale);
        tick(f, AWAY[exit] ? 12 : 4);
        assert.deepEqual(state(f, dead), was, what);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== line.text), [], what);
      });
    }
  });

  test(`${name}: another chat over any line ends it, and stays up and works`, async () => {
    const length = await lengthOf(name, talk);
    for (let depth = 0; depth < length; depth++) for (const kind of EVERY ? KINDS : [KINDS[depth % KINDS.length]]) await each(async (t) => {
      const [f] = await reach(t, talk, depth);
      const what = `${kind} at "${h.shown(f).text}"`;
      const was = state(f), other = X.replaceTalk(f, kind);
      // Its own answer can come on the tick it opened, before the talk's look at the tick.
      if (depth % 2 === 0) {
        tick(f, 3);
        X.stillUp(f, other, what);
      }
      await X.answer(f, other);
      tick(f, 3);
      assert.deepEqual(state(f), was, what);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, what);
    });
  });

  test(`${name}: a window, a make menu, a prompt or a forced movement over any line ends it, and stays`, async () => {
    const length = await lengthOf(name, talk), kinds = [...Object.keys(WINDOWS), "force"];
    for (let depth = 0; depth < length; depth++) for (const kind of EVERY ? kinds : [kinds[depth % kinds.length]]) await each(async (t) => {
      const [f, left] = await reach(t, talk, depth);
      const line = h.shown(f), stale = reply(f, line, left), what = `${kind} at "${line.text}"`;
      const was = state(f), said = f.said.length;
      if (kind === "force") X.force(f);
      else WINDOWS[kind][0](f);
      await send(f, stale);
      tick(f, 4);
      assert.deepEqual(state(f), was, what);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== line.text), [], what);
      if (kind !== "force") assert.ok(WINDOWS[kind][1](f), `${what}: still up`);
    });
  });
}

/** The talks that take something, and what. */
const TAKES = { "his beer": "BEER", "his item": "CABBAGE", "Khorvak's drink": "DWARVEN_STOUT", Elstan: "LETTER_3", "the stout and the tale": "KELDA_STOUT" };
const TAKEN = ["seeds", "beer-given", "letter", "tale-begun"];
for (const [name, item] of Object.entries(TAKES)) {
  test(`${name}: with the item gone at any line before it is taken, nothing comes of it`, async () => {
    const talk = TALKS[name], length = await lengthOf(name, talk);
    let gone = 0;
    for (let depth = 0; depth < length; depth++) await each(async (t) => {
      const [f, left] = await reach(t, talk, depth);
      if (!f.player.getInventory().getAmount(I[item])) return;
      gone++;
      const was = TAKEN.map((key) => f.player.getAttribute(KEY + key) ?? null), stage = h.stage(f);
      f.player.getInventory().deleteNumber(I[item], 1);
      for (let i = 0; i < 70 && await goOn(f, left); i++);
      tick(f, 4);
      assert.deepEqual([TAKEN.map((key) => f.player.getAttribute(KEY + key) ?? null), h.stage(f)], [was, stage], `gone at box ${depth}`);
    });
    assert.ok(gone > 0);
  });
}

test("two players in the same talk: one leaves, the other's goes on to its end", async () => {
  const talk = TALKS["his beer"], length = await lengthOf("his beer", talk);
  for (const leave of [AWAY["a death"], AWAY["a move by the server"], X.logout, WINDOWS.bank[0]]) await each(async (t) => {
    const [stays, left] = await reach(t, talk, 3), [goes] = await reach(t, talk, 3);
    leave(goes);
    let boxes = 4;
    while (await goOn(stays, left)) boxes++;
    assert.equal(boxes, length);
    assert.deepEqual([h.stage(stays), stays.player.getInventory().getAmount(I.KELDA_SEED), h.stage(goes), goes.player.getAttribute(KEY + "seeds") ?? 0], [3, 1, 2, 0]);
  });
});

const steps = [[-1, 0], [0, -1], [1, 0], [0, 1]];
const canStep = (x, y, dx, dy, z) => h.core.RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, null);
/** A straight walk of five tiles near the house: [its end, the tile `distance` tiles before it]. */
function lane(distance) {
  for (let x = HOUSE[0] - 12; x <= HOUSE[0] + 12; x++) for (let y = HOUSE[1] - 12; y <= HOUSE[1] + 12; y++) for (const [dx, dy] of steps) {
    if ([5, 4, 3, 2, 1, 0].every((n) => canStep(x + dx * n, y + dy * n, -dx, -dy, 0))) return [[x, y, 0], [x + dx * distance, y + dy * distance, 0]];
  }
  return assert.fail("no way of five tiles");
}
/** Every tile that can be walked to from `at`. */
function reachable([x0, y0, z]) {
  const seen = new Map([[`${x0},${y0}`, [x0, y0, z]]]);
  for (const [x, y] of seen.values()) for (const [dx, dy] of steps) {
    if (seen.size < 600 && !seen.has(`${x + dx},${y + dy}`) && canStep(x, y, dx, dy, z)) seen.set(`${x + dx},${y + dy}`, [x + dx, y + dy, z]);
  }
  return [...seen.values()];
}
test("every Talk-to the quest answers works from two, three and five tiles away", async () => {
  for (const [name, talk] of Object.entries(TALKS)) {
    if (typeof talk[0] !== "string") continue;
    for (const distance of [2, 3, 5]) await each(async (t) => {
      const [there, away] = lane(distance), f = actor(t, talk), npc = h.spawn(f, N[talk[0]], there);
      f.player.moveTo(new h.core.Location(...away));
      tick(f);
      await h.talk(f, npc);
      assert.ok(h.shown(f)?.text, `${name} from ${distance}`);
    });
  }
});

test("every loc of the tunnel the quest answers works from wherever it can be clicked, near and far", async () => {
  const rooms = [
    { at: [1863, 4956, 1], room: 1, locs: [[8878, 1860, 4955], [8879, 1862, 4954], [8924, 1864, 4957]] },
    { at: [1899, 4965, 2], room: 4, locs: [[8910, 1904, 4967], [8914, 1906, 4965], [8915, 1910, 4966], [8916, 1903, 4970], [8884, 1914, 4965]] },
  ];
  for (const { at, room, locs } of rooms) {
    const tiles = reachable(at);
    for (const [id, x, y] of locs) {
      const far = tiles.map((tile) => [Math.max(Math.abs(tile[0] - x), Math.abs(tile[1] - y)), tile]);
      const distances = [2, 3, 5].filter((d) => far.some(([away]) => away === d));
      assert.ok(distances.length >= 2, `${id}: ${distances}`);
      for (const distance of distances) await each(async (t) => {
        const f = actor(t, [null, SEARCHING, { attributes: { "tunnel-room": room } }]);
        f.player.moveTo(new h.core.Location(...far.find(([away]) => away === distance)[1]));
        tick(f);
        const said = f.messages.length;
        await h.clickObject(f, id, [x, y]);
        assert.ok(h.shown(f) || f.messages.length > said, `${id} from ${distance}`);
      });
    }
  }
});

test("Talk-to over another open box is answered at once, whoever's the box is", async () => {
  for (const name of ["Veldaban again", "the drunken dwarf", "the rowdy dwarf", "Rind's advice", "the director"]) for (const kind of ["its own", ...KINDS]) await each(async (t) => {
    const talk = TALKS[name], f = actor(t, talk), npc = h.spawn(f, N[talk[0]], [HOUSE[0] + 1, HOUSE[1], 0]);
    await h.talk(f, npc);
    const first = h.shown(f);
    if (kind === "its own") await goOn(f, [...talk[3]]);
    else X.replaceTalk(f, kind);
    await h.talk(f, npc);
    tick(f);
    assert.equal(h.shown(f)?.who, first.who, `${name} over ${kind}`);
  });
});

test("a box opened on a walk stays while that walk goes on, and a new walk click ends it", async () => {
  await each(async (t) => {
    const f = actor(t, TALKS["drinking the stout, again"]);
    const [[toX, toY], [x, y, z]] = lane(5);
    f.player.moveTo(new h.core.Location(x, y, z));
    tick(f);
    await send(f, { type: "move", worldX: toX, worldY: toY, modifierFlags: 0, run: false });
    tick(f);
    assert.notDeepEqual(X.at(f), [x, y], "walking");
    await drink(f);
    const line = h.shown(f)?.text;
    assert.match(line ?? "", /^This stout seems absolutely vile/);
    tick(f, 8);
    assert.deepEqual([X.at(f), h.shown(f)?.text], [[toX, toY], line], "at the walk's end, still up");
    await send(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
    tick(f, 2);
    assert.equal(h.shown(f), null);
  });
});
