// Run after `npx tsc --build`: node --test tests/entrana-arrival.test.cjs
//
// The monks check whoever arrives on Entrana (Wiki: Entrana; Monk (Entrana)): the Law Altar's portal, a login, the
// plank at Enlightened Journey's sea crash site and the player's own boat. Real plugins, cache, map, Player and
// packets; the words and the place the player wakes are the Wiki's, the ticks ours.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ALTAR = [2464, 4819, 0];
const PORTAL = 34755;
const ISLAND = [2834, 3335, 0];
const FERRY = "3048,3231,1";
const MONK = 1171;
const PLANK = 19126;
const GANGPLANK = 59847;
const BUOY = 59781;
const GANGPLANK_LANDING = [2878, 3336, 0];
let I;

before(async () => {
  await h.setup([[2464, 4818], [2858, 3378], [2834, 3335], [2808, 3354], [2800, 3320], [2822, 9774], [3048, 3231], [1802, 4892], [2878, 3336], [3165, 3487]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** A tick as World runs it for a player: the harness's, then the per-player plugin hook. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    f.player.needsPlacement = false;
    h.PM.emitPlayerProcess({ player: f.player });
  }
}

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
const monks = () => [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === MONK && npc.isRegistered());
const carried = (f) => [...f.player.getInventory().getValidItems(), ...f.player.getEquipment().getValidItems()]
  .map((item) => [item.getId(), item.getAmount()]).sort((a, b) => a[0] - b[0]);

function actor(t, where, items = [], done = []) {
  const f = h.actor(t, { at: where, done, items });
  f.player.needsPlacement = false;
  f.chat = [];
  const chat = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { f.chat.push(text); return chat(text); };
  return f;
}

const expelling = (f) => f.player.getMovementQueue().isMovementBlocked();

const clickLoc = (f, id, [x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);

async function leaveAltar(f) {
  await clickLoc(f, PORTAL, [2464, 4820]);
  for (let i = 0; i < 8 && f.player.getLocation().getY() > 4000; i++) tick(f);
  assert.equal(at(f), "2858,3378,0", "through the portal");
}

/** Knocked out, then awake on the ferry with everything they had, free to walk and nobody left behind. */
function assertExpelled(f, before) {
  tick(f, 12);
  assert.equal(at(f), FERRY);
  assert.deepEqual(f.chat, ["Urrrrrgh!"], "once");
  assert.deepEqual(carried(f), before, "nothing lost");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to move");
  assert.equal(monks().length, 0, "the monk is gone");
}

test("the Law Altar's portal with a weapon: the monk, then the ferry at Port Sarim with everything", async (t) => {
  const f = actor(t, ALTAR, [], []);
  f.player.getInventory().add(new h.core.Item(I.RUNE_SCIMITAR, 1), false).add(new h.core.Item(I.COINS, 1234), false);
  f.player.getEquipment().setItem(h.core.Equipment.BODY_SLOT, new h.core.Item(I.RUNE_PLATEBODY, 1));
  const had = carried(f);
  await leaveAltar(f);
  tick(f);
  const [monk] = monks();
  assert.ok(monk, "a monk appears");
  assert.equal(Math.max(Math.abs(monk.getLocation().getX() - 2858), Math.abs(monk.getLocation().getY() - 3378)), 1, "beside them");
  assertExpelled(f, had);
});

test("the Law Altar's portal with allowed items: nobody comes, however long the stay", async (t) => {
  const f = actor(t, ALTAR, [I.PURE_ESSENCE, I.ICE_GLOVES, I.LAW_TALISMAN]);
  await leaveAltar(f);
  tick(f, 12);
  assert.equal(at(f), "2858,3378,0");
  assert.deepEqual(f.chat, []);
  // Made on the island: only a new arrival or login is checked.
  f.player.getInventory().add(new h.core.Item(I.BATTLESTAFF, 1), false);
  tick(f, 12);
  assert.equal(at(f), "2858,3378,0");
});

test("Devious Minds' orb in its pouch, and black dragonhide, are let by", async (t) => {
  for (const id of [I.ORB, I.LARGE_POUCH_3, I.COLOSSAL_POUCH_5, I.BLACK_DHIDE_BODY, I.BLACK_DHIDE_CHAPS, I.BLACK_DHIDE_VAMBRACES]) {
    assert.ok(id > 0);
    const f = actor(t, ALTAR, [id]);
    await leaveAltar(f);
    tick(f, 12);
    assert.equal(at(f), "2858,3378,0", `item ${id}`);
    f.player.moveTo(new h.core.Location(3165, 3487, 0));
  }
});

test("a login on the island with a weapon is seen off once; one without, the dungeon and Kent's islet are left alone", (t) => {
  const armed = actor(t, ISLAND, [I.RUNE_SCIMITAR]);
  assertExpelled(armed, carried(armed));
  tick(armed, 20);
  assert.equal(armed.chat.length, 1, "not again at Port Sarim");
  const greeted = actor(t, ISLAND, [I.RUNE_SCIMITAR]);
  h.PM.emitCustomEvent("welcome-screen:shown", { player: greeted.player });
  tick(greeted, 12);
  assert.equal(at(greeted), ISLAND.join(), "not behind the welcome screen");
  h.PM.emitCustomEvent("gameframe:ready", { player: greeted.player });
  assertExpelled(greeted, carried(greeted));
  const unarmed = actor(t, ISLAND, [I.LOBSTER]);
  tick(unarmed, 12);
  assert.equal(at(unarmed), ISLAND.join());
  for (const place of [[2822, 9774, 0], [2801, 3322, 0]]) {
    const f = actor(t, place, [I.DRAMEN_STAFF]);
    tick(f, 12);
    assert.equal(at(f), place.join());
    assert.deepEqual(f.chat, []);
  }
});

test("a pet comes along to Port Sarim, and what Enlightened Journey and the island's other visits need is let by", (t) => {
  const f = actor(t, ISLAND, [I.RUNE_SCIMITAR, I.PET_ROCK]);
  const summon = { player: f.player, itemId: I.BEAVER };
  h.PM.emitCustomEvent("pets:summon", summon);
  assert.equal(summon.following, true);
  tick(f, 12);
  for (let i = 0; i < 5; i++) summon.pet.process();
  assert.equal(at(f), FERRY);
  const now = { player: f.player };
  h.PM.emitCustomEvent("pets:current", now);
  assert.ok(now.pet, "still following");
  assert.ok(now.pet.getLocation().getDistance(f.player.getLocation()) <= 2, "beside them");
  const needed = [I.YELLOW_DYE, I.RED_DYE, I.SILK, I.BOWL, I.WILLOW_BRANCH, I.LOGS, I.TINDERBOX, I.PAPYRUS, I.CANDLE, I.SANDBAG,
    I.BALLOON_STRUCTURE, I.ORIGAMI_BALLOON, I.BOMBER_CAP, I.CAP_AND_GOGGLES, I.BOMBER_JACKET, I.HOLY_TABLE_NAPKIN, I.MAGIC_WHISTLE,
    I.ICE_GLOVES, I.CHEST_KEY, I.SPADE, I.WIZARDS_HEAD];
  const refused = needed.filter((id) => {
    if (!(id > 0)) return false;
    const g = actor(t, ISLAND, [id]);
    tick(g, 2);
    return expelling(g);
  });
  assert.deepEqual(refused.map((id) => h.core.CacheDefinitions.getItem(id).name), []);
});

test("logging out during the knock-out saves the player on the ferry, with everything, and the next login is quiet", (t) => {
  for (const ticks of [1, 3, 4]) {
    const f = actor(t, ISLAND, [I.RUNE_SCIMITAR]);
    const had = carried(f);
    tick(f, ticks);
    assert.equal(at(f), ISLAND.join(), "still on the island");
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    h.core.TaskManager.cancelTasks(f.player);
    assert.equal(at(f), FERRY, `after ${ticks} ticks`);
    assert.deepEqual(carried(f), had);
    tick(f, 12);
    assert.equal(at(f), FERRY);
    assert.deepEqual(f.chat, []);
    assert.equal(monks().length, 0, "the monk leaves too");
  }
});

test("moved away mid-knock-out (a death, a teleport): let go where they are", (t) => {
  const f = actor(t, ISLAND, [I.RUNE_SCIMITAR]);
  tick(f, 3);
  f.player.moveTo(new h.core.Location(3165, 3487, 0));
  tick(f, 12);
  assert.equal(at(f), "3165,3487,0");
  assert.deepEqual(f.chat, []);
  assert.equal(monks().length, 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to move");
});

test("the plank from the sea crash site: allowed items finish the swim, a weapon meets the monk", async (t) => {
  for (const [items, expelled] of [[[I.LOBSTER], false], [[I.RUNE_SCIMITAR], true]]) {
    const f = actor(t, [1802, 4892, 0], items);
    const had = carried(f);
    await clickLoc(f, PLANK, [1803, 4892]);
    for (let i = 0; i < 5 && f.player.getLocation().getX() < 2000; i++) tick(f);
    assert.ok(f.messages.some(({ text }) => text === "You manage to swim back to shore."));
    if (expelled) {
      assertExpelled(f, had);
      continue;
    }
    tick(f, 12);
    assert.equal(at(f), "2808,3354,0");
    assert.deepEqual(f.chat, []);
  }
});

test("a player's own boat: with a forbidden item it can't dock or be left at Entrana's port, without one it can", async (t) => {
  const { Sailing, Skill } = h.core;
  const REFUSED = "You cannot take weapons, armour or other forbidden items to Entrana.";
  for (const [item, lands] of [[I.RUNE_SCIMITAR, false], [I.LOBSTER, true]]) {
    const f = actor(t, GANGPLANK_LANDING);
    f.player.getSkillManager().setMaxLevels(Skill.SAILING, 50, false).setCurrentLevel(Skill.SAILING, 50, false);
    Sailing.giveBoat(f.player, "sloop", "entrana");
    assert.equal(Sailing.board(f.player, "entrana"), null);
    f.player.needsPlacement = false;
    f.player.getInventory().add(new h.core.Item(item, 1), false);
    const refusals = () => f.messages.filter(({ text }) => text === REFUSED).length;

    await clickLoc(f, BUOY, [2880, 3330]);
    tick(f, 2);
    assert.equal(refusals(), lands ? 0 : 1, "the buoy");
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();

    await clickLoc(f, GANGPLANK, [2879, 3336]);
    tick(f, 12);
    assert.equal(refusals(), lands ? 0 : 2, "the gangplank");
    assert.equal(Boolean(Sailing.instanceAboard(f.player)), !lands, "aboard");
    if (lands) assert.equal(at(f), GANGPLANK_LANDING.join());
    assert.deepEqual(f.chat, []);
    if (!lands) Sailing.escape(f.player);
  }
});
