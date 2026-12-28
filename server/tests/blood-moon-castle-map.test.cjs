// Run after `yarn build`: node --test tests/blood-moon-castle-map.test.cjs
//
// The Blood Moon Rises: the client is told how far Castle Drakan's throne room and gallery chest are, and which rooms the castle map
// marks, value for value as in rsprox 4288. Five recordings of accounts that had finished the castle (2, 4267-4270) log in with the
// throne room at 3 and the chest at 1. Real quest plugin, player, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const THRONE_ROOM = 15508, GALLERY_CHEST = 15512;
let I;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2316, 7391], [2379, 7370], [2384, 7387], [2519, 7387]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const actor = (t, at, { items = [], attributes = {} } = {}) => h.actor(t, { at: [...at, 0], stage: 40, items,
  attributes: { [`${Q}castle-native-stage`]: 76, ...attributes } });
const sent = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];
const login = (f) => {
  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 1);
};
/** What was sent when it happened, and again at the next login. */
const shows = (f, id, value, label) => {
  assert.equal(sent(f, id), value, `${label}: when it happens`);
  login(f);
  assert.equal(sent(f, id), value, `${label}: after a login`);
};
const pull = async (f, id, at) => { await h.clickObject(f, id, at); h.ticks(f, 6); };

test("the throne: investigated, solved, key taken", async (t) => {
  const f = actor(t, [2316, 7391]);
  const throne = [61630, [2313, 7391]];
  login(f);
  assert.equal(sent(f, THRONE_ROOM), 0);
  await pull(f, ...throne);
  shows(f, THRONE_ROOM, 1, "investigated");
  for (const [id, y] of [[61642, 7391], [61643, 7390], [61640, 7393]]) await pull(f, id, [2317, y]);
  assert.equal(sent(f, THRONE_ROOM), 1, "three of four levers");
  await pull(f, 61641, [2317, 7392]);
  shows(f, THRONE_ROOM, 2, "all four levers");
  await pull(f, ...throne);
  assert.equal(f.player.getInventory().getAmount(I.HALF_MOON_KEY), 1);
  shows(f, THRONE_ROOM, 3, "key taken");
});

test("the gallery chest: a wrong arrow leaves it shut, the right five open it", async (t) => {
  const f = actor(t, [2379, 7370]);
  await h.clickObject(f, 61681, [2379, 7372]);
  await h.choose(f, "Up");
  login(f);
  assert.equal(sent(f, GALLERY_CHEST), 0);
  await h.clickObject(f, 61681, [2379, 7372]);
  for (const arrow of ["Right", "Down", "Right", "Left", "Left"]) await h.choose(f, arrow);
  shows(f, GALLERY_CHEST, 1, "opened");
});

// "While exploring Castle Drakan, you can use your world map to track where you've been and what you've done": two bits for each
// room in varps 5632-5635, 1 been there, 2 nothing left. The numbers are recording 4288's own.
const ROOMS = `${Q}castle-rooms`, ROOM = `${Q}castle-room`, CLOCKS = `${Q}castle-clocks`, STATUS_1 = 5632;
const config = (f, id) => f.calls.filter((call) => call.name === "sendConfig" && call.args[0] === id).at(-1)?.args[1];
const rooms = () => require("../plugins/quests/bmr/CastleRooms.TheBloodMoonRises")(
  require("../plugins/quests/bmr/CastleDoors.TheBloodMoonRises")(I).CASTLE_ROOM);
const door = async (f, id, x, y) => { await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 }); h.ticks(f, 12); };
/** Saved rooms that give this value of castle_drakan_room_status_1. */
const kept = (value) => Object.fromEntries([...Array(16).keys()].map((i) => [i + 1, (value >>> (2 * i)) & 3]).filter(([, status]) => status));
const SOLVED = { west: { installed: true, large: 11, small: 9 }, east: { installed: true, large: 0, small: 4 }, solved: true };

test("castle map: a room is marked as it is entered, and again once its puzzle's key is taken", async (t) => {
  const f = actor(t, [2347, 7371], { attributes: { [ROOM]: 2 } });
  login(f);
  assert.equal(config(f, STATUS_1), 4, "in the dining room, something left");
  const g = actor(t, [2357, 7365], { attributes: { [ROOM]: 2, [ROOMS]: kept(5) } });
  await door(g, 61577, 2358, 7365);
  assert.equal(config(g, STATUS_1), 22, "the throne room entered, the lobby left");
  const key = actor(t, [2316, 7391], { attributes: { [ROOM]: 3, [ROOMS]: kept(22), [`${Q}castle-throne-puzzle`]: { started: true, solved: true, step: 4, pulled: [true, true, true, true] } } });
  await pull(key, 61630, [2313, 7391]);
  assert.equal(config(key, STATUS_1), 38, "the half moon key taken");
  const west = actor(t, [2337, 7370], { items: [I.HALF_MOON_KEY], attributes: { [ROOM]: 2, [ROOMS]: kept(38) } });
  await door(west, 61586, 2336, 7370);
  assert.equal(config(west, STATUS_1), 32806, "nothing lies in the west dining room");
});

test("castle map: the dining room has nothing left once the fireplace's emblem is taken", async (t) => {
  const f = actor(t, [2346, 7371], { attributes: { [ROOM]: 2, [ROOMS]: kept(39078), [CLOCKS]: SOLVED } });
  login(f);
  assert.equal(config(f, STATUS_1), 39078);
  await h.clickObject(f, 61662, [2346, 7372]);
  await h.choose(f, "Search the fireplace.");
  assert.equal(f.player.getInventory().getAmount(I.DRAKAN_EMBLEM_2), 1);
  assert.equal(config(f, STATUS_1), 39082, "when it is taken");
  login(f);
  assert.equal(config(f, STATUS_1), 39082, "after a login");
});

test("castle map: the small clock hand empties the room south of the throne room", async (t) => {
  const f = actor(t, [2324, 7386], { attributes: { [ROOM]: 4, [ROOMS]: kept(34918) } });
  await h.clickObject(f, 61752, [2323, 7386]);
  assert.equal(config(f, STATUS_1), 34982);
});

test("castle map: a save from before the rooms were kept shows what its puzzles say was taken", async (t) => {
  const f = actor(t, [2347, 7371], { attributes: { [ROOM]: 2, [CLOCKS]: { ...SOLVED, emblem: true } } });
  login(f);
  assert.equal((config(f, STATUS_1) >>> 2) & 3, 2, "the dining room");
  assert.equal((config(f, STATUS_1) >>> 6) & 3, 2, "the room of the small clock hand");
});

test("castle map: an item taken before the rooms were kept, and not used yet, leaves its room empty", async (t) => {
  const { CASTLE_ROOM } = require("../plugins/quests/bmr/CastleDoors.TheBloodMoonRises")(I);
  const status = (f, room) => (config(f, STATUS_1 + ((room - 1) >> 4)) >>> ((room - 1) % 16 * 2)) & 3;
  for (const [name, item] of [["SOUTH_OF_THRONE", I.SMALL_CLOCK_HAND], ["VANESCULA_STUDY", I.LARGE_CLOCK_HAND],
    ["EXPLOSIVE_ROOM", I.EXPLOSIVE_BARREL], ["VENATOR_PUZZLE", I.ORNATE_HOURGLASS]]) {
    const saved = (items, banked) => {
      const f = actor(t, [2347, 7371], { items, attributes: { [ROOM]: CASTLE_ROOM.DINING } });
      if (banked) f.player.getBank(0).add(new h.core.Item(banked, 1), false);
      login(f);
      return status(f, CASTLE_ROOM[name]);
    };
    assert.equal(saved([]), 0, `${name}: not taken`);
    assert.equal(saved([item]), 2, `${name}: carried`);
    assert.equal(saved([], item), 2, `${name}: banked`);
  }
});

test("castle map: every room with something in it is emptied by the quest, and all of them give a finished account's values", () => {
  const { EMPTIED_BY, entered, emptied, values } = rooms();
  const { CASTLE_ROOM } = require("../plugins/quests/bmr/CastleDoors.TheBloodMoonRises")(I);
  const source = require("node:fs").readFileSync(require.resolve("../plugins/quests/quests/TheBloodMoonRises.Quest.js"), "utf8");
  const nameOf = (room) => Object.keys(CASTLE_ROOM).find((name) => CASTLE_ROOM[name] === room);
  const missing = [...EMPTIED_BY.keys()].filter((room) => !new RegExp(`(?:castleRoomEmptied\\(player, |Claimed", |Unlocked", |emptied\\(kept, )CASTLE_ROOM\\.${nameOf(room)}\\b`).test(source));
  assert.deepEqual(missing.map(nameOf), []);
  // Neither the recording nor the finished accounts had been in the crescent room or the servants' quarters.
  let all = {};
  for (const room of Object.values(CASTLE_ROOM)) if (![CASTLE_ROOM.CRESCENT_ROOM, CASTLE_ROOM.SERVANTS_QUARTERS].includes(room)) all = entered(all, room);
  all = emptied(all, ...EMPTIED_BY.keys());
  assert.deepEqual(values(all), [[5632, -1431655766], [5633, -1567970646], [5634, -1968526678], [5635, 42]]);
});
