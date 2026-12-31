// Run after `yarn build`: node --test tests/gaps19-recorded-lines-screens.test.cjs
// Recorded lines and screens (gaps19): Grace's lap counts for Penguin and Dorgesh-Kaan
// (rsprox 3247 tick 1985), the Throne of Miscellania scroll (Leagues V rsprox-91 t19883),
// the throne-room lever in building mode (rsprox-2857 t6881), a butterfly another player is
// already after (dragon-slayer t760), the rabbit hole with no ferret (dragon-slayer t5640),
// and the sail cloth with nobody at the helm (pandemonium t661). Real engine via the
// quest-capture harness: real Players, real plugin dispatch, real packets recorded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCROLL_GROUP = 153;
const SCROLL_MODEL = (SCROLL_GROUP << 16) | 5;
const SCROLL_LINES = [9, 10, 11, 12, 13, 14].map((child) => (SCROLL_GROUP << 16) | child);

before(async () => {
  h.key = "throne_of_miscellania";
  await h.setup([[387, 409], [402, 402], [293, 443], [291, 442], [369, 403], [383, 373]], { definitions: true });
});
after(h.teardown);

test("Grace's View Laps counts the Penguin and Dorgesh-Kaan laps the courses already keep", (t) => {
  const { core } = h;
  const f = h.actor(t, { at: [3102, 3279, 0] });
  f.player.setAttribute("agility.laps", { draynor: 3, "dorgesh-kaan": 4 });
  f.player.setAttribute("cold-war:penguin-laps", 12);
  const grace = h.spawn(f, core.NpcIdentifiers.GRACE, [3103, 3279, 0]);
  const scripts = [];
  const sender = f.player.getPacketSender();
  const sendScript = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (...args) => { scripts.push(args); return sendScript(...args); };
  const clickType = grace.getCurrentDefinition(f.player).getActions().indexOf("View Laps") + 1;
  assert.notEqual(clickType, 0, "Grace has a View Laps option in the cache");
  assert.equal(h.PM.emitNpcInteraction({ player: f.player, npc: grace, npcId: grace.getId(), clickType, handled: false }), true);
  const text = scripts.find(([, title]) => title === "Agility Course Lap Counts")?.[2] ?? "";
  assert.match(text, /Penguin Agility - 12 Laps<br>/, "rsprox 3247: Penguin Agility - 12 Laps");
  assert.match(text, /Dorgesh-Kaan Agility - 4 Laps<br>/);
});

test("the Throne of Miscellania scroll shows the pen, Management of Miscellania and the recorded jingle", (t) => {
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  const sender = f.player.getPacketSender();
  const placed = [], jingles = [];
  for (const [name, list] of [["sendInterfacePosition", placed], ["sendJingle", jingles]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return send(...args); };
  }
  assert.equal(h.quest("throne_of_miscellania").complete(f.player), true);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === SCROLL_MODEL).map(({ args }) => args),
    [[SCROLL_MODEL, h.core.ItemIdentifiers.GIANT_PEN, 400]], "the giant pen at zoom 400 (rsprox-91 t19883)");
  assert.deepEqual(placed.filter(([uid]) => uid === SCROLL_MODEL), [[SCROLL_MODEL, 78, 128]]);
  assert.deepEqual(jingles, [[152, 6325]]);
  const texts = SCROLL_LINES.map((uid) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === uid)?.args[0]);
  // The four XP lines are the 3 November 2026 change already in TSPS; they stay, ahead of
  // the recorded follow-up line. Live sets lines 9-10 only in the older capture.
  assert.deepEqual(texts, ["1 Quest Point", "1,000 Woodcutting XP", "1,000 Mining XP", "1,000 Fishing XP", "1,000 Farming XP", "Management of Miscellania"]);
});

test("the throne-room lever refuses challenge mode while in building mode", (t) => {
  const { core } = h;
  const House = require("../plugins/skills/construction/House.Construction");
  const Instance = require("../plugins/skills/construction/Instance.Construction");
  const Data = require("../plugins/skills/construction/Data.Construction");
  const f = h.actor(t, { at: [2954, 3224, 0], done: [] });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER" } };
  f.player.setAttribute("construction:house", save);
  f.player.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(f.player, true));
  assert.equal(House.enterHouse(f.player, true), true, "enter in building mode");
  const house = House.houseFor(f.player);
  t.mock.method(House, "saveHouse", () => {});
  assert.equal(house.buildingMode, true);
  const lever = house.furnitureObjects.find((object) => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  assert.ok(lever, "the lever is drawn");
  const at = lever.getLocation();
  const definition = core.ObjectDefinition.forPlayer(lever.getId(), f.player);
  const clickType = definition.getInteractions().findIndex((s) => s?.toLowerCase() === "challenge-mode") + 1;
  assert.notEqual(clickType, 0, "the lever has a Challenge-mode option in the cache");
  f.messages.length = 0;
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: lever, objectId: lever.getId(), definition, clickType,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, sourceLocation: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false }), true);
  assert.deepEqual(f.messages.map((m) => m.text), ["You can't turn challenge mode on when in building mode."]);
});

test("a butterfly another player is after refuses, and frees up when they stop targeting it", (t) => {
  const { core } = h;
  const I = core.ItemIdentifiers;
  const first = h.actor(t, { at: [2346, 3547, 0], done: [] });
  const second = h.actor(t, { at: [2345, 3547, 0], done: [] });
  for (const f of [first, second]) {
    f.player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevel(core.Skill.HUNTER, 99);
    // Both net: a netted catch resolves on the click, a barehanded one does not.
    f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.INSECT_NET));
  }
  const butterfly = h.spawn(first, core.NpcIdentifiers.RUBY_HARVEST, [2346, 3547, 0]);
  butterfly.setRegistered(true);
  butterfly.setNeedsPlacement(false);
  const clickType = butterfly.getCurrentDefinition(first.player).getActions().indexOf("Catch") + 1;
  assert.notEqual(clickType, 0, "the butterfly has a Catch option in the cache");
  const attempt = (f) => {
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    f.messages.length = 0;
    f.player.setMobileInteraction(butterfly);
    return h.PM.emitNpcInteraction({ player: f.player, npc: butterfly, npcId: butterfly.getId(), clickType, handled: false });
  };
  let roll = 1;
  t.mock.method(Math, "random", () => roll);
  first.messages.length = 0;
  second.messages.length = 0;
  assert.equal(attempt(first), true);
  assert.deepEqual(first.messages, [], "the first player's miss says nothing, but the attempt stands");
  assert.equal(attempt(second), true);
  assert.deepEqual(second.messages.map((m) => m.text), ["Someone else is trying to catch that."]);
  // The first player stops targeting it: the claim is released and the second player can catch.
  first.player.setMobileInteraction(null);
  roll = 0;
  second.messages.length = 0;
  assert.equal(attempt(second), true);
  assert.deepEqual(second.messages.map((m) => m.text), ["You catch and release the ruby harvest butterfly."]);
});

test("a butterfly claim frees when the first player's retry stops, though they still face it", (t) => {
  const { core } = h;
  const I = core.ItemIdentifiers;
  const first = h.actor(t, { at: [2346, 3547, 0], done: [] });
  const second = h.actor(t, { at: [2345, 3547, 0], done: [] });
  for (const f of [first, second]) {
    f.player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevel(core.Skill.HUNTER, 99);
    f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.INSECT_NET));
  }
  const butterfly = h.spawn(first, core.NpcIdentifiers.RUBY_HARVEST, [2346, 3547, 0]);
  butterfly.setRegistered(true);
  butterfly.setNeedsPlacement(false);
  const clickType = butterfly.getCurrentDefinition(first.player).getActions().indexOf("Catch") + 1;
  assert.notEqual(clickType, 0, "the butterfly has a Catch option in the cache");
  const attempt = (f) => {
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    f.messages.length = 0;
    f.player.setMobileInteraction(butterfly);
    return h.PM.emitNpcInteraction({ player: f.player, npc: butterfly, npcId: butterfly.getId(), clickType, handled: false });
  };
  let roll = 1;
  t.mock.method(Math, "random", () => roll);
  assert.equal(attempt(first), true, "the first player's throw misses and schedules a retry");
  assert.deepEqual(first.messages, []);
  assert.equal(attempt(second), true);
  assert.deepEqual(second.messages.map((m) => m.text), ["Someone else is trying to catch that."], "still claimed while the retry is pending");
  // The first player stops the attempt by putting the net away; the scheduled retry then
  // stops without throwing, even though their interaction with the butterfly is unchanged.
  first.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  assert.ok(first.player.getInteractingMobile() === butterfly, "the first player still faces the butterfly");
  h.ticks(second, 6);
  roll = 0;
  assert.equal(attempt(second), true);
  assert.deepEqual(second.messages.map((m) => m.text), ["You catch and release the ruby harvest butterfly."]);
});

test("the rabbit hole without a ferret refuses as recorded", (t) => {
  const { core } = h;
  const f = h.actor(t, { at: [2329, 3538, 0], done: ["eagles_peak", "lost_city", "nature_spirit"] });
  f.player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevel(core.Skill.HUNTER, 99);
  const hole = new core.GameObject(core.ObjectIdentifiers.RABBIT_HOLE, new core.Location(2329, 3537, 0), 10, 0, null);
  const definition = core.ObjectDefinition.forPlayer(hole.getId(), f.player);
  const clickType = definition.getInteractions().findIndex((s) => s?.toLowerCase() === "flush") + 1;
  assert.notEqual(clickType, 0, "the rabbit hole has a Flush option in the cache");
  f.messages.length = 0;
  assert.equal(h.PM.emitObjectInteraction({ player: f.player, object: hole, objectId: hole.getId(), definition, clickType,
    location: { x: 2329, y: 3537, z: 0 }, sourceLocation: { x: 2329, y: 3538, z: 0 }, handled: false }), true);
  assert.deepEqual(f.messages.map((m) => m.text), ["I'm too big to get in there to scare the rabbits out myself."]);
});

test("the sail cloth with nobody at the helm answers short on a raft, long on a crewed boat", (t) => {
  const { core } = h;
  const { Sailing } = require("../dist/game/content/sailing/Sailing");
  const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
  const aboard = (type) => {
    const f = h.actor(t, { at: [3069, 2987, 0], done: [] });
    Sailing.giveBoat(f.player, type, "the_pandemonium");
    assert.equal(Sailing.board(f.player, "the_pandemonium"), null);
    t.after(() => Sailing.disembark(f.player, "the_pandemonium"));
    assert.ok(Sailing.instanceAboard(f.player), "aboard, but nobody at the helm");
    const boat = Sailing.instanceAboard(f.player);
    const spec = BoatManager.getSpec(boat);
    const loc = spec.locs.find((l) => l.part === "sails");
    const clothId = spec.sailCloths?.linen ?? loc.id;
    const definition = core.ObjectDefinition.forPlayer(clothId, f.player);
    const at = { x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, z: loc.level };
    const object = { getId: () => clothId, getLocation: () => new core.Location(at.x, at.y, at.z), getType: () => loc.shape };
    const click = (option) => {
      const clickType = core.CacheDefinitions.getObject(clothId).actions.findIndex((s) => s?.toLowerCase() === option.toLowerCase()) + 1;
      assert.notEqual(clickType, 0, `cloth ${clothId} has a ${option} option in the cache`);
      f.messages.length = 0;
      assert.equal(h.PM.emitObjectInteraction({ player: f.player, object, objectId: clothId, definition, clickType,
        location: at, sourceLocation: { x: f.player.getLocation().getX(), y: f.player.getLocation().getY(), z: f.player.getLocation().getZ() }, handled: false }), true, `${option} is handled`);
      return f.messages.map((m) => m.text);
    };
    return click;
  };
  const SHORT = "You must be navigating at the helm to adjust the sails.";
  const LONG = "You or a crewmate must be navigating at the helm to adjust the sails.";
  const raftClick = aboard("raft");
  assert.deepEqual(raftClick("Set"), [SHORT], "rsprox pandemonium t661: Set on the raft's cloth, nobody navigating");
  assert.deepEqual(raftClick("Trim"), [SHORT], "Trim takes the same refusal on the raft");
  const skiffClick = aboard("skiff");
  assert.deepEqual(skiffClick("Set"), [LONG], "rsprox-3467 t1568: Set on a crewed boat, nobody navigating");
  assert.deepEqual(skiffClick("Trim"), [LONG]);
});
