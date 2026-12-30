// Run from server/ after `yarn build`: node --test tests/fairy-ring-stowaway-creatures.test.cjs
//
// Fairy ring stowaway creatures: a special source ring has a 1/6 chance to bring its
// creature through on the tick after landing, it appears facing south, walks three tiles
// away over the next three ticks while facing the player, then disappears ten ticks after
// it appeared.
// Recordings: rsprox.com d53c688b24434f6e8f477502f0e8de91 (rev 242, normal world 547)
// ticks 3650-3661 (badger 2126 from DLR), 3700-3711, 3731-3742 (penguin 2063 from AJS);
// e4097f31bef3486c90fefed1b76982c8 (rev 243, normal world 371) ticks 4257-4270
// (badger 2126 from DLR after no-trip code DJQ).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { _test: FairyRingsTest } = require("../plugins/world/FairyRings.plugin");

const DIALS = 398;
const CONFIRM = 26;
const RING = 29495;
const DLR = { tile: [2213, 3099, 0], north: [2213, 3100, 0] };
const AJS = { tile: [2500, 3896, 0], north: [2500, 3897, 0] };
const DIAL_LETTERS = [["A", "D", "C", "B"], ["I", "L", "K", "J"], ["P", "S", "R", "Q"]];
const DIAL_PLUS_BUTTONS = [19, 21, 23];

const at = (mobile) => {
  const l = mobile.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};
const send = (player, packet) => assert.equal(dispatchClientMessages(player, [packet]), true);
const widget = (group, child) => ({
  type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child,
  buttonNum: 1, opId: 1, slot: -1, itemId: -1,
});
async function ringPlayer(t, from, seed = 0, mocks = true) {
  const s = await scenario(t, {
    at: from,
    equipment: ["Dramen staff"],
    quests: { "Fairytale II - Cure a Queen": 40 },
  });
  if (mocks) t.mock.method(Math, "random", () => seed);
  for (const [x, y] of [[DLR.tile[0], DLR.tile[1]], [AJS.tile[0], AJS.tile[1]], [2780, 3613]]) {
    s.core.RegionManager.loadMapFiles(x, y);
  }
  return s;
}

async function openDials(s, ringTile) {
  const actions = s.core.ObjectDefinition.forId(RING).getActions();
  send(s.player, { type: "object_option", id: RING, x: ringTile[0], y: ringTile[1],
    clickType: actions.indexOf("Configure") + 1 });
  for (let i = 0; i < 6 && s.player.getInterfaceId() !== DIALS; i++) await s.ticks(1);
  assert.equal(s.player.getInterfaceId(), DIALS, "the ring's Configure dials opened");
}

async function setCode(s, code) {
  for (let dial = 0; dial < 3; dial++) {
    const turns = DIAL_LETTERS[dial].indexOf(code[dial]);
    assert.ok(turns >= 0, code);
    for (let i = 0; i < turns; i++) {
      send(s.player, widget(DIALS, DIAL_PLUS_BUTTONS[dial]));
      await s.ticks(1);
    }
  }
}

/** Runs a trip and returns per-tick snapshots, indexed from the tick after Confirm was dispatched. */
async function trip(s, code, ids = [2126, 2063]) {
  await setCode(s, code);
  send(s.player, widget(DIALS, CONFIRM));
  const frames = [];
  for (let tick = 0; tick < 22; tick++) {
    await s.ticks(1);
    frames.push({
      tick,
      at: at(s.player),
      playerArea: s.player.getPrivateArea?.() ?? null,
      npcs: [...s.core.World.getNpcs()].filter((npc) => ids.includes(npc?.getRealId?.() ?? npc?.getId?.()))
        .map((npc) => ({
          id: npc.getRealId?.() ?? npc.getId?.(),
          at: at(npc),
          facingPlayer: npc.getInteractingMobile?.() === s.player,
          face: npc.getFace?.()?.getDirection?.()?.getId?.(),
          area: npc.getPrivateArea?.() ?? null,
        })),
      seen: s.sdk.client.read.getNearbyNpcs({ radius: 12 })
        .filter((npc) => ids.includes(npc.id)).map((npc) => ({ id: npc.id, x: npc.x, y: npc.y })),
    });
  }
  return frames;
}

test("DLR brings a badger through to AJS as recorded: face south, walk away 3 ticks, gone after 10", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "AJS");
  const landing = frames.findIndex((f) => f.at.join(",") === AJS.tile.join(","));
  assert.ok(landing >= 0, "the trip lands at AJS");
  const spawn = frames.findIndex((f, i) => i >= landing && f.npcs.length > 0);
  assert.equal(spawn, landing + 1, "the badger comes through on the tick after landing");
  const badger = (frame) => frame.npcs.find((n) => n.id === 2126);
  assert.deepEqual(badger(frames[spawn]).at, AJS.tile, "it appears on the landing tile");
  assert.equal(badger(frames[spawn]).facingPlayer, false, "the add tick has only its spawn facing");
  assert.equal(badger(frames[spawn]).face, s.core.Direction.SOUTH.getId(), "it appears facing south");
  // Recorded path at AJS: south-west, then south twice (the south-west tiles are blocked).
  assert.deepEqual([
    badger(frames[spawn + 1]).at,
    badger(frames[spawn + 2]).at,
    badger(frames[spawn + 3]).at,
  ], [[2499, 3895, 0], [2499, 3894, 0], [2499, 3893, 0]]);
  for (const step of [1, 2, 3]) {
    assert.equal(badger(frames[spawn + step]).facingPlayer, true, `step ${step} faces the player`);
  }
  for (const idle of [4, 5, 6]) {
    assert.deepEqual(badger(frames[spawn + idle]).at, [2499, 3893, 0]);
    assert.equal(badger(frames[spawn + idle]).facingPlayer, true, "it keeps facing the player before the reset");
  }
  assert.equal(badger(frames[spawn + 7]).facingPlayer, false, "it stops facing the player on tick 7");
  assert.deepEqual(badger(frames[spawn + 7]).at, [2499, 3893, 0]);
  assert.ok(badger(frames[spawn + 9]), "still there on tick 9");
  assert.equal(badger(frames[spawn + 10]), undefined, "gone ten ticks after it appeared");
});

test("AJS brings a penguin through to DLR as recorded", async (t) => {
  const s = await ringPlayer(t, AJS.north, 0);
  await openDials(s, AJS.tile);
  const frames = await trip(s, "DLR");
  const landing = frames.findIndex((f) => f.at.join(",") === DLR.tile.join(","));
  assert.ok(landing >= 0, "the trip lands at DLR");
  const spawn = frames.findIndex((f, i) => i >= landing && f.npcs.length > 0);
  assert.equal(spawn, landing + 1);
  const penguin = (frame) => frame.npcs.find((n) => n.id === 2063);
  assert.deepEqual(penguin(frames[spawn]).at, DLR.tile);
  assert.equal(penguin(frames[spawn]).face, s.core.Direction.SOUTH.getId());
  // The unobstructed recorded diagonal (the live world's static badger at 2210,3097 blocks the
  // corner, making that third step 2211,3096; this test world has no static spawns).
  assert.deepEqual([
    penguin(frames[spawn + 1]).at,
    penguin(frames[spawn + 2]).at,
    penguin(frames[spawn + 3]).at,
  ], [[2212, 3098, 0], [2211, 3097, 0], [2210, 3096, 0]]);
  for (const step of [1, 2, 3]) assert.equal(penguin(frames[spawn + step]).facingPlayer, true);
  assert.equal(penguin(frames[spawn + 7]).facingPlayer, false);
  assert.equal(penguin(frames[spawn + 9])?.id, 2063);
  assert.equal(penguin(frames[spawn + 10]), undefined);
});

test("a no-trip code from DLR still brings a badger through, as recorded for DJQ", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "DJQ");
  const spawn = frames.findIndex((f) => f.npcs.length > 0);
  assert.ok(spawn >= 0, "a badger comes through after DJQ");
  const badger = (frame) => frame.npcs.find((n) => n.id === 2126);
  assert.deepEqual(at(s.player), DLR.tile, "the player stays on DLR's ring");
  assert.deepEqual(badger(frames[spawn]).at, DLR.tile);
  assert.deepEqual([
    badger(frames[spawn + 1]).at,
    badger(frames[spawn + 2]).at,
    badger(frames[spawn + 3]).at,
  ], [[2212, 3098, 0], [2211, 3097, 0], [2210, 3096, 0]]);
  assert.equal(badger(frames[spawn + 10]), undefined);
});

test("no stowaway comes through when the 1/6 roll misses", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0.5);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "AJS");
  assert.ok(frames.some((f) => f.at.join(",") === AJS.tile.join(",")), "the trip still lands at AJS");
  assert.equal(frames.some((f) => f.npcs.length > 0), false, "no creature on a missed roll");
});

test("the other special rings bring their Wiki creatures through with the same timing", async (t) => {
  const cases = [
    ["AKQ", [2319, 3619, 0], 2910], // grey chinchompa
    ["BIQ", [3251, 3095, 0], 4185], // jackal
    ["DLQ", [3423, 3016, 0], 4185], // jackal
    ["DIP", [3037, 4763, 0], 5917], // unattackable Abyssal Sire spawn
    ["CLR", [2740, 2738, 0], 1462], // unattackable small ninja monkey
  ];
  for (const [index, [code, tile, id]] of cases.entries()) {
    const s = await ringPlayer(t, tile, 0, index === 0);
    await openDials(s, tile);
    const frames = await trip(s, "AJR", [id]);
    const landing = frames.findIndex((f) => f.at.join(",") === "2780,3613,0");
    assert.ok(landing >= 0, `${code}: lands at AJR`);
    const spawn = frames.findIndex((f, i) => i >= landing && f.npcs.length > 0);
    assert.equal(spawn, landing + 1, `${code}: ${id} comes through on landing + 1`);
    assert.equal(frames[spawn].npcs[0].id, id, code);
    assert.equal(frames[spawn].npcs[0].face, s.core.Direction.SOUTH.getId(), `${code}: faces south`);
    assert.equal(frames[spawn + 10].npcs.length, 0, `${code}: gone ten ticks after appearing`);
  }
});


/** Puts a fairy ring (and optionally a hired servant) in the player's own house save. */
function ownHouseSave(t, s, servant = 225) {
  const House = require("../plugins/skills/construction/House.Construction");
  const Instance = require("../plugins/skills/construction/Instance.Construction");
  const save = Instance.createDefaultHouseSave();
  save.owned = true;
  save.rooms[1][4][5] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: { TELEPORT_SPACE: "FAIRY_RING" } };
  if (servant != null) save.servant = { id: servant, pay: 100 };
  s.player.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(s.player, true));
  s.sdk.client.read.getNearbyLocs(); // the SDK mirror starts tracking at its first read
  return House;
}

/** Enters the player's own house and stands on the tile beside its fairy ring. */
async function inOwnHouse(t, s, servant = 225) {
  const House = ownHouseSave(t, s, servant);
  assert.equal(House.enterHouse(s.player, false), true, "entered the player's own house");
  await s.ticks(3);
  const house = House.houseFor(s.player);
  assert.ok(house?.owner === s.player);
  const entry = house.furnitureEntries().find(({ furniture }) => furniture.buildableKey === "FAIRY_RING");
  assert.ok(entry, "the house has a fairy ring");
  const definition = s.core.CacheDefinitions.getObject(29228);
  const width = (entry.face & 1) ? definition?.sizeY ?? 1 : definition?.sizeX ?? 1;
  const ring = new s.core.Location(entry.location.getX(), entry.location.getY(), entry.location.getZ());
  s.player.moveTo(new s.core.Location(ring.getX() + width, ring.getY() + 1, ring.getZ()));
  await s.ticks(1);
  return { House, house, ring: [ring.getX(), ring.getY(), ring.getZ()] };
}

async function openHouseDials(s, ring) {
  const actions = s.core.CacheDefinitions.getObject(29228).actions;
  send(s.player, { type: "object_option", id: 29228, x: ring[0], y: ring[1],
    clickType: actions.indexOf("Configure") + 1 });
  for (let i = 0; i < 6 && s.player.getInterfaceId() !== DIALS; i++) await s.ticks(1);
  assert.equal(s.player.getInterfaceId(), DIALS, "the house ring's Configure dials opened");
}

test("DIQ from the player's own house ring brings the hired servant onto a world landing with the world's area", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  const { House, house, ring } = await inOwnHouse(t, s, 225);
  const enteredHouse = [];
  const enter = house.enter.bind(house);
  house.enter = (npc) => { enteredHouse.push(npc?.getId?.() ?? npc?.getRealId?.()); return enter(npc); };
  await openHouseDials(s, ring);
  const frames = await trip(s, "AJS", [225]);
  const landing = frames.findIndex((f) => f.at.join(",") === AJS.tile.join(","));
  assert.ok(landing >= 0, "the trip leaves the house for AJS");
  const spawn = frames.findIndex((f, i) => i >= landing && f.npcs.length > 0);
  assert.equal(spawn, landing + 1, "the servant comes through on the tick after landing");
  const servant = frames[spawn].npcs.find((n) => n.id === 225);
  assert.deepEqual(servant.at, AJS.tile);
  assert.equal(servant.area, null, "the world landing is not in the house instance");
  assert.deepEqual(frames[spawn].seen, [{ id: 225, x: AJS.tile[0], y: AJS.tile[1] }],
    "the player's client is sent the servant on the spawn tick");
  assert.deepEqual(enteredHouse, [], "the world landing is not entered into the house instance the player left");
  assert.equal(frames[spawn].playerArea, null, "the player stands in the world too");
  assert.equal(House.houseFor(s.player), null, "and has left their house");
  assert.equal(frames[spawn + 10].npcs.length, 0, "gone ten ticks after appearing");
});

test("DIQ into the house brings DLR's badger through beside the house ring, in the house's area", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  const House = ownHouseSave(t, s, 227);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "DIQ", [2126]);
  const spawn = frames.findIndex((f) => f.npcs.some((n) => n.id === 2126));
  assert.ok(spawn >= 0, "the badger comes through after the house landing");
  const badger = frames[spawn].npcs.find((n) => n.id === 2126);
  assert.ok(badger.area && typeof badger.area === "object", "the badger is in the house instance");
  assert.equal(badger.area, frames[spawn].playerArea, "with the player in their house");
  assert.ok(frames[spawn].at.join(",") !== DLR.tile.join(","), "the player has left DLR for the house");
  assert.equal(House.houseFor(s.player)?.owner, s.player);
  assert.equal(frames[spawn + 10].npcs.length, 0, "gone ten ticks after appearing");
});

test("DIQ with no hired servant brings no invented default stowaway", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  const { ring } = await inOwnHouse(t, s, null);
  await openHouseDials(s, ring);
  const frames = await trip(s, "AJS", [221]);
  assert.ok(frames.some((f) => f.at.join(",") === AJS.tile.join(",")), "the trip still lands at AJS");
  assert.equal(frames.some((f) => f.npcs.length > 0), false, "no servant without one hired");
});

test("a same-destination trip to DLR still rolls DLR's badger (Wiki: same destination)", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "DLR");
  assert.ok(frames.every((f) => f.at.join(",") === DLR.tile.join(",")), "the player stays on DLR");
  const spawn = frames.findIndex((f) => f.npcs.some((n) => n.id === 2126));
  assert.ok(spawn >= 0, "the same-destination trip still brings DLR's badger");
  const badger = frames[spawn].npcs.find((n) => n.id === 2126);
  assert.deepEqual(badger.at, DLR.tile);
  assert.equal(badger.face, s.core.Direction.SOUTH.getId());
  assert.equal(frames[spawn + 10].npcs.length, 0, "gone ten ticks after appearing");
});

test("an invalid code from DLR rolls DLR's badger and stays on DLR (Wiki: invalid code)", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  const invalid = ["A", "B", "C", "D"]
    .flatMap((a) => ["I", "J", "K", "L"].flatMap((b) => ["P", "Q", "R", "S"].map((c) => a + b + c)))
    .find((code) => !FairyRingsTest.rings().get(code)?.destination);
  assert.ok(invalid, "some combination has no ring");
  await openDials(s, DLR.tile);
  const frames = await trip(s, invalid);
  assert.ok(frames.every((f) => f.at.join(",") === DLR.tile.join(",")), "the invalid code leaves the player on DLR");
  const spawn = frames.findIndex((f) => f.npcs.some((n) => n.id === 2126));
  assert.ok(spawn >= 0, "the invalid code still brings DLR's badger");
  assert.deepEqual(frames[spawn].npcs.find((n) => n.id === 2126).at, DLR.tile);
  assert.equal(frames[spawn + 10].npcs.length, 0, "gone ten ticks after appearing");
});

test("a locked code refused back onto DLR still rolls DLR's badger (our documented choice)", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "AJP");
  assert.ok(frames.every((f) => f.at.join(",") === DLR.tile.join(",")), "the locked code leaves the player on DLR");
  const spawn = frames.findIndex((f) => f.npcs.some((n) => n.id === 2126));
  assert.ok(spawn >= 0, "the refusal back onto DLR still brings its badger");
  assert.deepEqual(frames[spawn].npcs.find((n) => n.id === 2126).at, DLR.tile);
});

test("DIQ with no ring in the player's house is refused back onto DLR and still rolls its badger (our documented choice)", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  await openDials(s, DLR.tile);
  const frames = await trip(s, "DIQ");
  assert.ok(frames.every((f) => f.at.join(",") === DLR.tile.join(",")), "the no-ring refusal leaves the player on DLR");
  const spawn = frames.findIndex((f) => f.npcs.some((n) => n.id === 2126));
  assert.ok(spawn >= 0, "the no-ring refusal back onto DLR still brings its badger");
  assert.deepEqual(frames[spawn].npcs.find((n) => n.id === 2126).at, DLR.tile);
  assert.equal(frames[spawn + 10].npcs.length, 0, "gone ten ticks after appearing");
});

test("a DIQ servant stowaway cannot be talked to or hired like a guild servant", async (t) => {
  const s = await ringPlayer(t, DLR.north, 0);
  const { House, ring } = await inOwnHouse(t, s, 227); // Butler, 5,000 coins
  await openHouseDials(s, ring);
  await setCode(s, "AJS");
  send(s.player, widget(DIALS, CONFIRM));
  let npc;
  for (let i = 0; i < 20 && !npc; i++) {
    await s.ticks(1);
    npc = [...s.core.World.getNpcs()].find((n) => (n.getRealId?.() ?? n.getId?.()) === 227);
  }
  assert.ok(npc, "the butler stowaway came through");

  // Stand in for a player with no servant, two bedrooms, level 99 and 6,000 coins.
  const save = s.player.getAttribute("construction:house");
  delete save.servant;
  save.rooms[1][0][0] = { roomKey: "BEDROOM", rotation: 0, furniture: { a: "WOODEN_BED" } };
  save.rooms[1][1][0] = { roomKey: "BEDROOM", rotation: 0, furniture: { a: "WOODEN_BED" } };
  s.player.getSkillManager().setMaxLevel(s.core.Skill.CONSTRUCTION, 99);
  s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.COINS, 6000));

  const actions = s.core.CacheDefinitions.getNpc(227).actions;
  const talkClick = actions.indexOf("Talk-to") + 1;
  assert.ok(talkClick > 0, "the butler has Talk-to");
  send(s.player, { type: "npc_option", index: npc.getIndex(), clickType: talkClick });
  await s.ticks(2);
  assert.equal(s.player.getDialogueManager().isActive(), false, "the stowaway copy opens no dialogue");
  assert.equal(House.houseStateFor(s.player).servant, undefined, "no servant is hired");
  assert.equal(s.player.getInventory().getAmount(s.core.ItemIdentifiers.COINS), 6000, "no coins are taken");
});
