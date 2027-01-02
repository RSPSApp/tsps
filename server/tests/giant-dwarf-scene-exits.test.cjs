// Run after `yarn build`: node --test tests/giant-dwarf-scene-exits.test.cjs
// The Giant Dwarf's held scenes, left on each tick in every way: nothing more is given or taken, nobody is left held or behind a
// dark screen, and what was opened over it stays. Ours: no public recording leaves one.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, CLOTHES_AGAIN, held, actor, go, sender, at, kept, LEAVES, OPENS, CLICKS } = require("./giant-dwarf-harness.cjs");

h.checkWorld(before, after);

const ATMOSPHERE = (161 << 16) | 1, FAR = [3222, 3218, 0];
const SKIP = ["I'm ready.", "I do NOT want to attend, I don't have time to waste.", "I just have a lot of smithing to do today, I can't attend."];

/** The one NPC in the way of a talk: they are opened hundreds of times, so the last one makes room. */
let person = null;
async function open(f, id) {
  const [x, y, z] = at(f), npcs = h.core.World.getNpcs();
  if (person) npcs.remove(person);
  npcs.releaseHeldSlots();
  person = h.spawn(f, id, [x + 1, y, z]);
  await h.talk(f, person);
}

const useCoal = async (f) => {
  await f.connection.dispatch([{ type: "item_on_object", objectId: 6080, x: 2885, y: 10188, itemId: ITEM.COAL, slot: f.player.getInventory().getSlotForItemId(ITEM.COAL), widgetId: h.core.Inventory.INTERFACE_ID }]);
  h.tick(f);
};

/** The held scenes: how each is reached, its length in ticks. */
const SCENES = {
  "the climb for the book": [{ at: BY.ladder, attributes: { librarian: true, clothes: 1 } }, (f) => h.objectOption(f, 6092, [2859, 10228]), 6],
  "the fuel": [{ at: BY.vermundi, items: [ITEM.COAL, ITEM.LOGS], attributes: { clothes: 2, "book-given": true } }, useCoal, 2],
  "the book looked at": [{ at: BY.vermundi, items: [ITEM.BOOK], attributes: { clothes: 1, librarian: true } }, (f) => finish(f, NPC.VERMUNDI, [CLOTHES_AGAIN], "Yes, I have a book"), 3],
  "the machine at work": [{ at: BY.vermundi, items: [[ITEM.COINS, 500]], attributes: { clothes: 2, machine: 2, "book-given": true } }, (f) => finish(f, NPC.VERMUNDI, [CLOTHES_AGAIN, "I'll pay."], "Wonderful"), 14],
  "Thurgo's repair": [{ at: BY.thurgo, items: [ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR], attributes: { "axe-started": true, pie: true } }, (f) => finish(f, NPC.THURGO, ["Can you repair that axe now?"], "Good, good!"), 5],
  "the way back": [{ at: BY.thurgo, items: [ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR], attributes: { "axe-started": true, pie: true } }, async (f) => {
    await finish(f, NPC.THURGO, ["Can you repair that axe now?"], "Good, good!");
    await h.until(f, "Here you go");
    await go(f, "Return to Keldagrim immediately.");
  }, 6],
  "the statue": [{ at: BY.blasidar, attributes: { model: 7 } }, (f) => finish(f, NPC.BLASIDAR, [], "Great! In the mean time"), 22],
  "the skipped meeting": [{ stage: 40, at: BY.veldaban, attributes: { company: 3, joined: true, points: 104 } }, (f) => finish(f, NPC.VELDABAN, SKIP, "Very well."), 5],
};
async function finish(f, id, picks, last) {
  await open(f, id);
  for (const pick of picks) {
    for (let i = 0; i < 60 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    await h.choose(f, pick);
  }
  await h.until(f, last);
  await h.continueLine(f);
}

const clear = (f) => sender(f).getSubInterfaceAt(ATMOSPHERE)?.groupId !== 174;
const cameraBack = (f) => h.callsNamed(f, "sendCameraMoveTo").length <= h.callsNamed(f, "sendCameraReset").length;

for (const [name, [setup, start, length]] of Object.entries(SCENES)) {
  test(`${name}: left on each tick`, async (t) => {
    const begin = async (wait) => {
      const f = actor(t, setup);
      await start(f);
      for (let i = 0; i < 6 && !held(f); i++) h.tick(f);
      assert.equal(held(f), true, "it holds the player");
      h.ticks(f, wait);
      return f;
    };
    for (let wait = 0; wait < length - 1; wait += length > 10 ? 3 : 1) {
      for (const [how, [leave]] of Object.entries(LEAVES)) {
        const f = await begin(wait);
        if (!held(f)) break;
        const was = kept(f), what = `${how}, tick ${wait}`;
        await leave(f);
        h.ticks(f, 12);
        assert.equal(kept(f), was, what);
        if (how === "a logout") continue;
        assert.equal(clear(f), true, `${what}: the screen`);
        assert.equal(cameraBack(f), true, `${what}: the camera`);
        if (how !== "a death") assert.equal(held(f), false, `${what}: free`);
      }
      for (const [what, [opens, isUp]] of Object.entries(OPENS)) {
        const f = await begin(wait);
        if (!held(f)) break;
        const was = kept(f);
        opens(f);
        h.ticks(f, 1);
        assert.equal(held(f), false, `${what}, tick ${wait}: free`);
        h.ticks(f, 25);
        assert.equal(kept(f), was, `${what}, tick ${wait}`);
        assert.equal(isUp(f), true, `${what}, tick ${wait}: stays`);
        assert.equal(clear(f) && cameraBack(f), true, `${what}, tick ${wait}: the screen and the camera`);
      }
      for (const [what, packet] of Object.entries(CLICKS)) {
        const f = await begin(wait), from = name === "the climb for the book" ? BY.ladder : at(f);
        if (!held(f)) break;
        await f.connection.dispatch([packet(f)]);
        h.ticks(f, 1);
        if (wait < length - 3) assert.equal(held(f), true, `${what}, tick ${wait}: held on`);
        h.ticks(f, 25);
        assert.equal(held(f), false, `${what}, tick ${wait}: over`);
        if (name !== "the way back") assert.deepEqual(at(f), from, `${what}, tick ${wait}`);
        else assert.deepEqual(at(f), [2906, 10202, 0], `${what}, tick ${wait}`);
      }
    }
  });
}

// Boarding a boat by its gangplank leaves a finished fade mounted for as long as the player is logged in, and leaving Nex's
// chamber by a teleport the God Wars overlay.
for (const [name, [setup, start, length]] of Object.entries(SCENES)) {
  for (const [what, group] of [["the fade a boarding leaves", 174], ["the God Wars overlay", 406]]) {
    test(`${name}: plays to its end with ${what} on the screen`, async (t) => {
      const plain = actor(t, setup), f = actor(t, setup);
      const mount = sender(f).mountSubInterface(ATMOSPHERE, group, 1);
      const fades = (player) => h.callsNamed(player, "mountSubInterface").filter(({ args }) => args[0] === ATMOSPHERE && args[3]).map(({ args }) => args[3].postScripts[0].args[1]);
      for (const player of [plain, f]) {
        await start(player);
        for (let i = 0; i < 6 && !held(player); i++) h.tick(player);
        assert.equal(held(player), true, "it holds the player");
        h.ticks(player, length + 5);
      }
      assert.deepEqual([kept(f), at(f), held(f)], [kept(plain), at(plain), false]);
      assert.deepEqual(fades(f), fades(plain), "the same fades");
      assert.equal(sender(f).getSubInterfaceAt(ATMOSPHERE), group === 174 || fades(plain).length ? undefined : mount);
    });
  }
}

test("two players at the same place: one leaves, the other's scene and talk go on", async (t) => {
  const [setup, start] = SCENES["the machine at work"];
  const one = actor(t, setup), two = actor(t, setup);
  await start(one);
  await start(two);
  h.ticks(one, 2);
  one.player.moveTo(new h.core.Location(...FAR));
  for (let i = 0; i < 16 && !h.shown(two); i++) h.tick(two);
  assert.equal(h.shown(two)?.text, "There we go! And look how beautiful these clothes look!");
  assert.equal(h.shown(one), null);
});
