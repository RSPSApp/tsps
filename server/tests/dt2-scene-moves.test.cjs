// Run after `yarn build`: node --test tests/dt2-scene-moves.test.cjs
// Desert Treasure II: the scenes that end by moving the player (the boat to the Stranglewood and the ways in there, the way into Ghorrock Prison, the
// guard's ambush, the escape from the cell, the Scar's rift, its memory room and its boats, the vault, the finale, and the short ways: a rope, a
// winch, stepping stones) belong to where the player was when they began.
// A player who teleports out or dies meanwhile isn't moved by them any more; one who stays gets all of it. And what every scene
// without a title has over the screen (dt2-chapter-title-screen.test.cjs has the titles), with somebody else's layer there on any tick,
// and what a player who leaves one on any tick gets back, and how it goes on when they are back; and that no trade opens in one.
// And that what comes some ticks after a click, a talk above all, doesn't come for a player who has left by then, and how the quest goes on.
// And that the Ancient Guardian's bar goes with a player who leaves its room.
// Every plugin is loaded and the world ticks; the clicks are the player's own. Supplied, not played: the account, its quest
// progress and where it stands.
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ActionDialogue } = require("../dist/game/model/dialogues/entries/impl/ActionDialogue");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const { PacketSender } = require("../dist/net/packet/PacketSender");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { MODES, ownSong } = require("./helpers/own-song.cjs");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const BOAT = 49491, PRISON_DOOR = 49513, VARROCK_TELEPORT = 8007;
process.env.TSPS_CLANS_FILE = path.join(path.dirname(process.env.PLAYER_SAVE_DATABASE_PATH), "clans.json"); // with the file's own saves

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/**
 * A player leaves the world with their areas before the next one comes, and nothing here holds on to them: a test may play a scene
 * a hundred times, and all of them would stay in memory to the end of the file.
 */
let visits = [];
function clear() {
  const over = visits.splice(0);
  for (const { v } of over) if (v.player.isRegistered()) v.core.World.getRemovePlayerQueue().push(v.player);
  over[0]?.v.core.World.process();
  for (const { end } of over) end();
}
afterEach(clear);
/** The helper listens for each player's combat tasks, which no test here asks for. */
const TASKS = ["completed", "complete", "failed"].map((name) => `combat-achievements:${name}`);
async function visit(t, at, progress = {}, inventory = [{ item: VARROCK_TELEPORT, amount: 2 }], stage = CHAPTERS_STAGE) {
  let end;
  const v = await bossVisit({ after: (remove) => { end = remove; } }, { at, quests: { all: "complete", [QUEST]: stage }, inventory });
  for (const name of TASKS) v.PM.customEventHooks.get(name).pop();
  visits.push({ v, end });
  for (const [key, value] of Object.entries(progress)) v.player.setAttribute(PREFIX + key, value);
  v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  v.at = () => { const at = v.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  // Where the player stood after every tick: a scene that moves a player who has left it shows here, even if the respawn
  // moves them on after.
  v.trail = [];
  v.inAreas = [];
  const ticks = v.ticks, input = v.input;
  const note = () => { v.trail.push(v.at()); v.inAreas.push(v.player.getPrivateArea() !== null); };
  v.ticks = (count) => { for (let i = 0; i < count; i++) { ticks(1); note(); } };
  v.input = (action) => { input(action); note(); };
  v.until = (test, limit, what) => { for (let i = 0; i < limit && !test(); i++) v.ticks(1); assert.ok(test(), `${what} (within ${limit} ticks)`); };
  /** Nobody was ever moved into a private area (Ghorrock Prison, the Scar). */
  v.neverInArea = (what) => assert.ok(!v.inAreas.some(Boolean), what);
  /** The fade of a scene they left is not left up, and not after a relog either. */
  const FADE_MOUNT = (161 << 16) | 1;
  const screen = () => v.player.getPacketSender().getSubInterfaceAt(FADE_MOUNT);
  v.screenOpen = (what) => {
    v.ticks(8);
    assert.equal(screen(), undefined, `${what}: the screen is open`);
    v.PM.emitPlayerLogout({ player: v.player, username: v.player.getUsername() });
    v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
    v.ticks(4);
    assert.equal(screen(), undefined, `${what}: the screen is open after a relog`);
  };
  /** Nobody was ever moved to `goal`. */
  v.neverAt = (goal, what) => assert.ok(!v.trail.some((at) => at.every((n, i) => n === goal[i])), what);
  return v;
}

/**
 * The ways out of a scene's moment. Each returns once the player is out. A teleport tablet is none: a trip holds the player's own
 * clicks, and the other moments are shorter than its three ticks.
 */
const WAYS_OUT = {
  "who is taken elsewhere": (v) => v.player.moveTo(new v.core.Location(3213, 3424, 0)),
  "who dies in it": (v) => {
    v.player.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(200, v.core.HitMask.RED)]);
    v.until(() => v.player.getHitpoints() > 0 && v.player.getPrivateArea() === null && v.at()[0] > 3000 && v.at()[0] < 3300, 15, "the player respawns");
  },
};

for (const [name, progress] of [["first", 5], ["later", 7]]) {
  test(`the ${name} boat trip lands the player in the Stranglewood`, async (t) => {
    const v = await visit(t, [1227, 3468], { "vardorvis-progress": progress });
    v.input(() => new ObjectActionPacketListener().executeAction(v.player, BOAT, 1227, 3469, 1, "Travel"));
    v.ticks(24);
    assert.deepEqual(v.at(), [1194, 3452, 0]);
  });
  for (const [who, leave] of Object.entries(WAYS_OUT)) {
    test(`the ${name} boat trip to the Stranglewood moves no player ${who}`, async (t) => {
      const v = await visit(t, [1227, 3468], { "vardorvis-progress": progress });
      v.input(() => new ObjectActionPacketListener().executeAction(v.player, BOAT, 1227, 3469, 1, "Travel"));
      leave(v);
      const landed = v.at();
      v.ticks(24);
      assert.deepEqual(v.at(), landed, "the trip does not move them");
      v.neverAt([1194, 3452, 0], "the trip never took them to the Stranglewood");
      if (progress === 5) assert.equal(v.player.getAttribute(PREFIX + "vardorvis-progress"), 5, "the first trip hasn't been made");
      v.screenOpen("after the trip");
    });
  }
}
const PRISON = { "sucellus-captain-accepted": true };
/** Out of the prison again: the way back in is the captain's door. */
const intoPrison = (v) => {
  v.input(() => v.clickObject(PRISON_DOOR, [2926, 10354], "Enter"));
  v.until(() => v.player.getPrivateArea() !== null, 18, "the prison lets them in");
  v.ticks(2);
  return v.player.getPrivateArea();
};
const outside = (v) => v.player.getPrivateArea() === null;

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the way into Ghorrock Prison moves no player ${who}, and the door lets them in again`, async (t) => {
    const v = await visit(t, [2927, 10353], PRISON);
    v.input(() => v.clickObject(PRISON_DOOR, [2926, 10354], "Enter"));
    leave(v);
    v.ticks(20);
    assert.ok(outside(v), "the scene does not move them in");
    v.neverInArea("they were never in the prison");
    v.screenOpen("after the door");
    v.player.moveTo(new v.core.Location(2927, 10353, 0));
    v.ticks(1);
    assert.ok(intoPrison(v), "the door lets them in again");
  });
}

/** In the prison at the guard's ambush: the next tick of the area has the guard strike. */
async function atAmbush(t) {
  const v = await visit(t, [2927, 10353], PRISON);
  const area = intoPrison(v);
  v.player.moveTo(area.tile(40, 12, 2));
  v.until(() => area.knockout === true, 6, "the guard strikes");
  v.area = area;
  return v;
}

test("the guard's ambush takes the gear and puts the player in the cell", async (t) => {
  const v = await atAmbush(t);
  v.ticks(8);
  assert.ok(v.player.getAttribute(PREFIX + "sucellus-prison-gear"), "their gear is kept");
  assert.equal(v.player.getAttribute(PREFIX + "sucellus-cell-entered"), true);
});

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the guard's ambush takes nothing from a player ${who}, and strikes again on their return`, async (t) => {
    const v = await atAmbush(t);
    const tablets = () => v.player.getInventory().getAmount(VARROCK_TELEPORT);
    assert.equal(tablets(), 2);
    leave(v);
    v.ticks(12);
    assert.ok(outside(v), "nothing moves them into the cell");
    assert.ok(!v.player.getAttribute(PREFIX + "sucellus-prison-gear"), "nothing was taken from them");
    assert.ok(!v.player.getAttribute(PREFIX + "sucellus-cell-entered"));
    v.screenOpen("after the ambush");
    v.player.moveTo(new v.core.Location(2927, 10353, 0));
    v.ticks(1);
    const area = intoPrison(v);
    v.player.moveTo(area.tile(40, 12, 2));
    v.until(() => v.player.getAttribute(PREFIX + "sucellus-cell-entered") === true, 12, "the guard strikes again");
  });
}

/** In the cell with the lockpick through: the Assassin's line starts the escape. */
async function atEscape(t) {
  const v = await visit(t, [2927, 10353], PRISON);
  const area = intoPrison(v);
  v.player.setAttribute(PREFIX + "sucellus-cell-entered", true);
  v.player.setAttribute(PREFIX + "sucellus-cell-progress", 6);
  const line = { player: v.player, npcId: v.core.NpcIdentifiers.ASSASSIN_7, text: "Oh, I'm pretty good with those! Pass it through, and I'll see what I can do." };
  v.PM.emitCustomEvent("npc-dialogue:line", Object.assign(line, { step: { npc: line.text } }));
  assert.equal(typeof line.after, "function", "the line starts the escape");
  v.area = area;
  v.input(() => line.after());
  return v;
}

test("the escape from the cell leaves the player by the cell door", async (t) => {
  const v = await atEscape(t);
  v.ticks(8);
  assert.equal(v.player.getAttribute(PREFIX + "sucellus-cell-escaped"), true);
});

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the escape from the cell moves no player ${who}`, async (t) => {
    const v = await atEscape(t);
    leave(v);
    v.ticks(12);
    assert.ok(outside(v), "the escape does not move them");
    assert.ok(!v.player.getAttribute(PREFIX + "sucellus-cell-escaped"), "they have not escaped");
    v.screenOpen("after the escape");
  });
}

/** The Scar's memory room is played through its own module, whose function the quest calls with the room's places. */
function memoryRoom(v) {
  const scar = require("../plugins/quests/dt2/Scar.DesertTreasureII")(v.PM.createApi("dt2-scene-moves"), {
    has: () => false, setScarVarbit() {}, enterScar() {}, SCAR_VARBIT_SENT: "x", SCAR_SHIP_BURNING: "y",
  });
  const exit = new v.core.Location(3213, 3430, 0);
  let done = 0;
  v.input(() => scar.finishMemoryRoom(v.player, { area: null, exit, passages: [], done: () => done++ }));
  return { exit: [exit.getX(), exit.getY(), exit.getZ()], done: () => done };
}

test("the Scar's memory room ends with the player out of it", async (t) => {
  const v = await visit(t, [1913, 6426], {});
  const room = memoryRoom(v);
  v.ticks(8);
  assert.deepEqual(v.at(), room.exit);
  assert.equal(room.done(), 1);
});

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the Scar's memory room moves no player ${who}`, async (t) => {
    const v = await visit(t, [1913, 6426], {});
    const room = memoryRoom(v);
    leave(v);
    const landed = v.at();
    v.ticks(10);
    assert.deepEqual(v.at(), landed, "the room does not move them");
    v.neverAt(room.exit, "the room never took them out");
    assert.equal(room.done(), 0, "its growths are still to be touched");
    v.screenOpen("after the memory room");
  });
}

/** The Catalytic Guardian's last word before the rift: it takes the player 16 ticks on the first time, 3 on the way back in. */
const RIDES = { "the first time": ["Then may your death come quick, human. Good luck.", 16], "on the way back in": ["Very well. Good luck.", 3] };
async function atRift(t, ride) {
  const v = await visit(t, [3213, 3424], ride === "the first time" ? {} : { "scar-guardian-accepted": true });
  v.titles = 0;
  const sender = v.player.getPacketSender();
  const { sendString } = sender;
  t.mock.method(sender, "sendString", function (text, ...rest) { if (text === "The Scar") v.titles++; return sendString.call(this, text, ...rest); });
  const line = { player: v.player, npcId: v.core.NpcIdentifiers.CATALYTIC_GUARDIAN, text: RIDES[ride][0] };
  v.PM.emitCustomEvent("npc-dialogue:line", Object.assign(line, { step: { npc: line.text } }));
  assert.equal(typeof line.after, "function", "her word opens the rift");
  v.input(() => line.after());
  return v;
}

for (const [ride, [, ticks]] of Object.entries(RIDES)) {
  test(`the Catalytic Guardian's rift takes the player to the Scar in ${ticks} ticks ${ride}`, async (t) => {
    const v = await atRift(t, ride);
    v.ticks(ticks - 1);
    assert.ok(outside(v), "not a tick early");
    v.ticks(1);
    assert.ok(!outside(v), "they are in the Scar");
    assert.equal(v.titles > 0, ticks === 16, "the title is for the first ride");
    assert.equal(v.player.getAttribute(PREFIX + "scar-guardian-accepted"), true, "from now on he asks how they survived it");
  });

  for (const [who, leave] of Object.entries(WAYS_OUT)) {
    test(`the Catalytic Guardian's rift takes no player ${who} ${ride}`, async (t) => {
      const v = await atRift(t, ride);
      leave(v);
      v.ticks(24);
      assert.ok(outside(v), "the rift does not take them");
      v.neverInArea("they were never in the Scar");
      assert.equal(v.player.getAttribute(PREFIX + "scar-guardian-accepted") === true, ride !== "the first time", "the next ride is still their first");
      v.screenOpen("after the rift");
    });
  }
}
/** The Scar's ship burn: the gunpowder is lit, and ten ticks on the Scar puts the player out at its camp. */
const CAMP = [1920, 6430, 0];
function burnShip(v) {
  const camp = { tile: (x, y, z) => new v.core.Location(CAMP[0], CAMP[1], z) };
  const scar = require("../plugins/quests/dt2/Scar.DesertTreasureII")(v.PM.createApi("dt2-scene-moves"), {
    has: () => true, setScarVarbit() {}, enterScar: () => camp, SCAR_VARBIT_SENT: "x", SCAR_SHIP_BURNING: "burning",
  });
  const passage = { burned: "burned", read: "read", tablet: 1, first: true, value: 20, area: "ship-area", leave() {} };
  v.player.setAttribute("read", true);
  v.input(() => scar.burnShip(v.player, passage));
}

test("the Scar puts a burning player out at its camp", async (t) => {
  const v = await visit(t, [1913, 6426], {});
  burnShip(v);
  v.ticks(14);
  assert.deepEqual(v.at(), CAMP);
});

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the Scar puts no burning player ${who} out at its camp`, async (t) => {
    const v = await visit(t, [1913, 6426], {});
    burnShip(v);
    leave(v);
    const landed = v.at();
    v.ticks(14);
    assert.deepEqual(v.at(), landed, "the Scar does not move them");
    v.neverAt(CAMP, "the Scar never took them");
    v.screenOpen("after the burn");
  });
}

/** The vault door with the last medallion: the Figure knocks the player out and locks them up in the cell, eight ticks on. */
const VAULT_DOOR = 46743, CELL_ACTIVE = PREFIX + "final-cell-active";
async function atVaultDoor(t) {
  const v = await visit(t, [3510, 2971, 0], { "medallions-placed": 7, "medallions-found": 8 });
  v.player.getInventory().adds(v.core.ItemIdentifiers.PERSERIYAS_MEDALLION, 1);
  v.input(() => new ObjectActionPacketListener().executeAction(v.player, VAULT_DOOR, 3511, 2970, 1));
  return v;
}

test("the Figure's knockout locks the player up in the cell", async (t) => {
  const v = await atVaultDoor(t);
  v.ticks(12);
  assert.equal(v.player.getAttribute(CELL_ACTIVE), true);
});
for (const mode of MODES) {
  test(`the cell leaves the player's own song on in ${mode} mode`, async (t) => {
    const v = await atVaultDoor(t), check = ownSong(v.player, mode);
    v.ticks(12);
    assert.equal(v.player.getAttribute(CELL_ACTIVE), true);
    check();
  });
}

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the Figure's knockout locks up no player ${who}`, async (t) => {
    const v = await atVaultDoor(t);
    v.ticks(2);
    leave(v);
    v.ticks(14);
    assert.ok(!v.player.getAttribute(CELL_ACTIVE), "they are not locked up");
    assert.equal(v.player.getInventory().getAmount(v.core.ItemIdentifiers.PERSERIYAS_MEDALLION), 1, "their medallion is kept");
    v.screenOpen("after the knockout");
  });
}
/** The Whisperer's cathedral, played through the Lassar's own position check: the wake-up beside Ketla, and the way into the fight. */
const LASSAR = PREFIX + "lassar", KETLA = [2648, 6441, 0], FIGHT_LANDING = [2656, 6382, 0], SANITY_HUD = 834;
const OVERLAY = (161 << 16) | 1;
const hudUp = (v) => v.player.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId === SANITY_HUD;
const inLassar = (v) => v.at()[0] >= 2304 && v.at()[0] <= 2815 && v.at()[1] >= 6272 && v.at()[1] <= 6463;
async function atCathedral(t, at, state) {
  return visit(t, at, { lassar: { rope: true, ropeTied: true, entered: true, inShadow: false, ...state } });
}
const WAKE = [[2655, 6390, 0], {}], WALK_IN = [[2655, 6380, 0], { cameTo: true, cathedralTentacles: true }];

test("the Whisperer's wake-up puts the player beside Ketla", async (t) => {
  const v = await atCathedral(t, ...WAKE);
  v.until(() => String(v.at()) === String(KETLA), 9, "the landing");
  const seen = [[screen(v), varbit(v, MINIMAP)]];
  for (let i = 0; i < 3; i++) { v.ticks(1); seen.push([screen(v), varbit(v, MINIMAP)]); }
  assert.deepEqual(seen, [[DARK, 2], [LIFTS, 0], [LIFTS, 0], [OPEN, 0]], "rsprox 1703: 12260 the landing, 12261 the light and the minimap, 12263 her talk");
  assert.ok(talking(v), "she talks");
  v.ticks(4);
  assert.deepEqual(v.at(), KETLA);
});
test("Ketla doesn't talk to somebody who has left her after the Whisperer's wake-up", async (t) => {
  for (const who of ["is taken elsewhere", "dies"]) {
    for (const later of [0, 1, 2]) {
      clear();
      const v = await atCathedral(t, ...WAKE);
      openPack(v);
      v.until(() => String(v.at()) === String(KETLA), 9, "the landing");
      v.ticks(later);
      leaves(v, who, `${who} ${later} after the landing`);
    }
  }
});
test("the Whisperer's way in puts the player at the fight, and the HUD comes up", async (t) => {
  const v = await atCathedral(t, ...WALK_IN);
  v.until(() => hudUp(v), 40, "the sanity HUD");
  assert.ok(inLassar(v));
});
for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the Whisperer's wake-up moves no player ${who}`, async (t) => {
    const v = await atCathedral(t, ...WAKE);
    v.ticks(2);
    leave(v);
    const landed = v.at();
    v.ticks(14);
    assert.deepEqual(v.at(), landed, "the scene does not move them");
    v.neverAt(KETLA, "never beside Ketla");
    v.screenOpen("after the wake-up");
  });
  for (const [when, early] of [["early", 3], ["late", 20]]) {
    test(`the way into the Whisperer's cathedral moves no player ${who} ${when}, and opens the screen`, async (t) => {
      const v = await atCathedral(t, ...WALK_IN);
      v.ticks(early);
      leave(v);
      const landed = v.at();
      v.ticks(36);
      assert.deepEqual(v.at(), landed, "the scene does not move them");
      v.neverAt(FIGHT_LANDING, "never at the fight");
      assert.ok(!hudUp(v), "no sanity HUD outside the Lassar");
      v.screenOpen("after the cathedral");
    });
  }
}
/** The Scar's neuron room: stood on the dark floor with no orb near, the player is knocked out and put back at its start. */
const NEURON_LANDING = [2196, 6452, 0];
function neuronRoom(v) {
  const scar = require("../plugins/quests/dt2/Scar.DesertTreasureII")(v.PM.createApi("dt2-scene-moves"), {
    has: () => false, setScarVarbit() {}, enterScar() {}, SCAR_VARBIT_SENT: "x", SCAR_SHIP_BURNING: "y",
  });
  const L = v.core.Location;
  const area = { getBaseX: () => 2160, getBaseY: () => 6400, tile: (x, y, z) => new L(2160 + x, 6400 + y, z), isDestroyed: () => false,
    add() {}, remove() {}, attach() {}, detach() {}, neuron: { orbs: [], rings: new Map(), tick: 0, offTicks: 1, knockout: false } };
  v.input(() => scar.neuronTick(v.player, area));
  assert.equal(area.neuron.knockout, true, "the floor knocks them out");
  return area;
}
async function atNeuron(t) {
  const v = await visit(t, [1913, 6426], {});
  v.player.moveTo(new v.core.Location(2194, 6450, 0));
  v.ticks(1);
  return v;
}

test("the neuron room's knockout puts the player back at its start", async (t) => {
  const v = await atNeuron(t);
  neuronRoom(v);
  v.ticks(10);
  assert.deepEqual(v.at(), NEURON_LANDING);
  assert.equal(v.player.heldPose, null, "back on their feet");
});

for (const [who, leave] of Object.entries(WAYS_OUT)) {
  test(`the neuron room's knockout moves and strikes no player ${who}`, async (t) => {
    const v = await atNeuron(t);
    neuronRoom(v);
    v.ticks(1);
    leave(v);
    const landed = v.at(), hp = v.player.getHitpoints();
    v.ticks(10);
    assert.deepEqual(v.at(), landed, "the room does not move them");
    v.neverAt(NEURON_LANDING, "never back at its start");
    assert.ok(v.player.getHitpoints() >= hp, "nothing strikes them");
    v.screenOpen("after the knockout");
  });
}

/** The same room in the quest's own passage: the player stands on the dark floor until its two ticks are up. */
async function inNeuronRoom(t) {
  const v = await visit(t, [3610, 9473], {
    "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-persten-talked": true, "scar-maze-one-entered": true,
  });
  v.ticks(2);
  const area = v.player.getAttribute(PREFIX + "scar-maze-one");
  v.player.moveTo(area.tile(43, 49, 0));
  v.until(() => area.neuron.knockout === true, 6, "the floor knocks them out");
  v.hurt = 0;
  return v;
}
test("the neuron room's knockout strikes the player it puts back, once, for 5 to 10", async (t) => {
  const v = await inNeuronRoom(t);
  const start = v.player.getAttribute(PREFIX + "scar-maze-one").tile(NEURON_LANDING[0] - 2160, NEURON_LANDING[1] - 6400, 0);
  v.ticks(10);
  assert.deepEqual(v.at(), [start.getX(), start.getY(), start.getZ()]);
  assert.ok(v.hurt >= 5 && v.hurt <= 10, `struck for ${v.hurt}`);
});
test("the neuron room's knockout strikes nobody who leaves it, before or just after it puts them back", async (t) => {
  for (const ticks of [2, 5]) {
    const v = await inNeuronRoom(t);
    v.ticks(ticks);
    v.player.moveTo(new v.core.Location(3213, 3424, 0));
    v.ticks(8);
    assert.deepEqual(v.at(), [3213, 3424, 0]);
    assert.equal(v.hurt, 0, `left after ${ticks} ticks`);
  }
});

/** The Stranglewood's ways in: Kasonde's hideout, the temple's first entry, and the ritual site with its cutscene. */
const WAYS_IN = {
  "the hideout": { at: [1192, 3411], progress: 7, enter: [48722, 1191, 3411], ticks: 3, leave: [1] },
  "the temple": { at: [1173, 3428], progress: 12, enter: [48723, 1174, 3428], ticks: 3, leave: [1], items: ["Korbal herb", "Argian berries"] },
  "the ritual site": { at: [1117, 3429], progress: 16, enter: [49495, 1118, 3428], ticks: 26, leave: [1, 4, 12, 22] },
};
const CUTSCENE_VARDORVIS = 12228;
async function goIn(t, { at, progress, enter: [id, x, y], items = [] }) {
  const v = await visit(t, at, { "vardorvis-progress": progress }, [{ item: VARROCK_TELEPORT, amount: 2 }, ...items.map((item) => ({ item, amount: 1 }))]);
  v.enter = () => v.input(() => new ObjectActionPacketListener().executeAction(v.player, id, x, y, 1));
  v.actor = () => [...v.core.World.getNpcs()].find((npc) => npc?.getId?.() === CUTSCENE_VARDORVIS && npc.getOwner?.() === v.player);
  // Whether the camera is away from the player: moved by a scene and not reset since.
  const sender = v.player.getPacketSender();
  v.cameraAway = false;
  for (const [name, away] of [["sendCameraMoveTo", true], ["sendCameraReset", false]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { v.cameraAway = away; return send(...args); };
  }
  v.enter();
  return v;
}
for (const [place, way] of Object.entries(WAYS_IN)) {
  test(`${place} takes a player who stays`, async (t) => {
    const v = await goIn(t, way);
    v.ticks(way.ticks);
    assert.ok(!outside(v), "they are in it");
    assert.equal(v.cameraAway, false);
    assert.equal(v.actor(), undefined);
  });
  for (const [who, leave] of Object.entries(WAYS_OUT)) {
    test(`${place} takes no player ${who}, and lets them in again`, async (t) => {
      for (const ticks of way.leave) {
        const v = await goIn(t, way);
        v.ticks(ticks - 1);
        leave(v);
        const landed = v.at();
        v.ticks(2);
        assert.equal(v.cameraAway, false, `left after ${ticks}: the camera is theirs again`);
        assert.equal(v.actor(), undefined, `left after ${ticks}: the scene's Vardorvis is gone`);
        v.ticks(way.ticks + 5);
        assert.deepEqual(v.at(), landed, `left after ${ticks}: it does not move them`);
        v.neverInArea(`left after ${ticks}: they were never in it`);
        v.screenOpen(`left after ${ticks}`);
        v.player.moveTo(new v.core.Location(...way.at, 0));
        v.ticks(1);
        for (const item of way.items ?? []) {
          const id = v.core.ItemIdentifiers[item.toUpperCase().replace(" ", "_")];
          if (!v.player.getInventory().contains(id)) v.player.getInventory().adds(id, 1);
        }
        v.enter();
        v.ticks(way.ticks);
        assert.ok(!outside(v), `left after ${ticks}: it takes them again`);
      }
    });
  }
}

// ---- What the scenes without a title have over the screen, and what somebody else lays there meanwhile ----------------------------
const click = (v, id, [x, y], option) => v.input(() => (option ? v.clickObject(id, [x, y], option)
  : new ObjectActionPacketListener().executeAction(v.player, id, x, y, 1)));
/** The step of a conversation that starts a scene; the talks before it are other tests'. */
const act = (v, stepId, more = {}) => {
  const event = { player: v.player, stepId, ...more };
  v.PM.emitCustomEvent("npc-dialogue:action", event);
  event.wait?.(() => {});
};
const says = (v, stepId, more) => { v.input(() => act(v, stepId, more)); return v; };
/** The click on a talk's last line: the talk is over and its action runs, both in that tick. */
const ends = (v, stepId) => { v.input(() => { v.player.getDialogueManager().reset(); act(v, stepId); }); return v; };
const goOn = (v) => v.input(() => v.player.getDialogueManager().advance());
/** In Ghorrock Prison past the cell: `tile` and `use` take the tiles of rsprox 1703. */
async function inPrison(t, [x, y, z], progress) {
  const v = await visit(t, [2927, 10353], {
    ...PRISON, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true, ...progress,
  });
  const area = intoPrison(v);
  v.tile = (x, y, z) => area.tile(x - 2872, y - 6336, z);
  v.use = (id, tile, option) => { const at = v.tile(...tile); click(v, id, [at.getX(), at.getY()], option); return v; };
  v.player.moveTo(v.tile(x, y, z));
  v.ticks(8);
  return v;
}
async function lightFirecrackers(t) {
  const v = await inPrison(t, [2972, 6368, 2], { "sucellus-prison-progress": 52 });
  v.use(49515, [2972, 6367, 2]);
  v.until(() => v.player.getDialogueManager().isActive(), 4, "the pack asks");
  goOn(v);
  v.input(() => MultiChatboxPrompt.handleInterfaceActionClick({ player: v.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 })); // "Yes."
  return v;
}
/** A module of the quest, with what it needs of the main file; the Scar's camp is a stretch of open ground here. */
const moduleOf = (v, name, ctx) => require(`../plugins/quests/dt2/${name}.DesertTreasureII`)(v.PM.createApi("dt2-scene-moves"), ctx);
async function board(t) {
  const v = await visit(t, [1913, 6426], {});
  const camp = { tile: (x, y, z) => new v.core.Location(1880 + x, 6400 + y, z), add() {}, remove() {}, isDestroyed: () => false };
  v.scar = moduleOf(v, "Scar", { has: () => false, setScarVarbit() {}, enterScar() {}, SCAR_VARBIT_SENT: "x", SCAR_SHIP_BURNING: "y" });
  v.input(() => v.scar.boardingScene(v.player, camp, () => {}));
  return v;
}
/** The Leviathan dead, a login by the camp puts the player back into its lair; from there over the stepping stones. */
async function hopToPersten(t) {
  const v = await visit(t, [3610, 9473], {
    "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true, "scar-leviathan-ready": true, "scar-leviathan-killed": true,
  });
  v.ticks(1);
  const lair = v.player.getPrivateArea(), stone = lair.tile(40, 46, 0);
  v.player.moveTo(lair.tile(38, 46, 0));
  v.ticks(1);
  click(v, 49529, [stone.getX(), stone.getY()]);
  v.ticks(2); // the hops have them until then
  return v;
}
async function retreat(t) {
  const v = await visit(t, [1159, 3430], { "vardorvis-progress": 7 });
  const infection = moduleOf(v, "Infection", {
    keys: { VARDORVIS_PROGRESS: PREFIX + "vardorvis-progress" }, inChapter: () => true, ghorrock: moduleOf(v, "Ghorrock"),
    nextTicks: (player, ticks, action) => v.core.TaskManager.submit(new (class extends v.core.Task {
      constructor() { super(ticks, player); }
      execute() { this.stop(); action(); }
    })()),
  });
  infection.areaEnter(v.player, { zone: "forest" });
  v.input(() => infection.rise(v.player, 100, false));
  return v;
}
async function inTemple(t) {
  const v = await goIn(t, { ...WAYS_IN["the temple"], progress: 18 });
  v.ticks(8);
  v.player.setAttribute(PREFIX + "temple-key-given", true);
  return v;
}
async function atVault(t, progress, { stage, inventory, wait = 0 } = {}) {
  const v = await visit(t, [3510, 2971], progress, inventory, stage);
  click(v, VAULT_DOOR, [3511, 2970]);
  v.ticks(wait);
  return v;
}
const KNOWS_SMITH = { "smith-intro": true, "pursuer-events": 3 }, SMITH_SCENE = [{ "vault-scene": true }, { stage: 1 }];
async function outOfTheVault(t) {
  const v = await atVault(t, KNOWS_SMITH, { wait: 4 });
  const area = v.player.getPrivateArea(), steps = area.tile(21, 30, 1);
  v.player.moveTo(area.tile(25, 31, 1));
  v.ticks(1);
  click(v, 48795, [steps.getX(), steps.getY()]);
  return v;
}
const PUDDLE = 48199;
async function intoTheShadow(t) {
  const v = await atCathedral(t, [2617, 6405, 0], { cameTo: true });
  v.player.getInventory().adds(v.core.ItemIdentifiers.BLACKSTONE_FRAGMENT, 1);
  click(v, PUDDLE, [2618, 6404], "Use");
  return v;
}
async function outOfTheShadow(t) {
  const v = await intoTheShadow(t);
  v.ticks(8);
  v.input(() => v.clickItem(v.core.ItemIdentifiers.BLACKSTONE_FRAGMENT, "Activate"));
  return v;
}
const FOUND_ALL = { "medallions-placed": 7, "medallions-found": 15 }, LOCKED_UP = { ...FOUND_ALL, "final-cell-active": true, "final-cell-chest": true };
async function backToTheFigure(t) {
  const v = await visit(t, [3175, 2888], { ...LOCKED_UP, "final-figure-started": true });
  click(v, 49497, [3175, 2887], "Use");
  return v;
}
/** Her last word at the altar, eleven ticks after the click on it. */
const lastWord = (v) => {
  const line = { player: v.player, npcId: v.core.NpcIdentifiers.MYSTERIOUS_FIGURE_3, text: "Very well..." };
  v.PM.emitCustomEvent("npc-dialogue:line", Object.assign(line, { step: { npc: line.text } }));
  v.input(() => { v.player.getDialogueManager().reset(); line.after(); });
};
async function veryWell(t) {
  const v = await visit(t, [3087, 9260], LOCKED_UP);
  click(v, 49498, [3086, 9259], "Inspect");
  v.ticks(11);
  lastWord(v);
  return v;
}
/** The steps down from the static vault, where the smoke bomb leaves the player. */
async function toTheHorn(t, progress = {}) {
  const v = await visit(t, [3510, 2971], { "medallions-placed": 15, ...progress }, undefined, 11);
  v.player.moveTo(new v.core.Location(3166, 6430, 1));
  v.ticks(1);
  click(v, 48797, [3167, 6429]);
  return v;
}
/** The horn room with its reveal behind the player: straight to the wights. The one that fights falls as the last of the four. */
async function endOfTheWights(t) {
  const v = await toTheHorn(t, { "final-cutscene-started": true, "final-horn-revealed": true });
  v.ticks(2);
  v.player.setAttribute(PREFIX + "final-wight-index", 3);
  const wight = [...v.core.World.getNpcs()].find((npc) => npc?.__dt2FinalWight === 0 && npc.getOwner() === v.player);
  wight.__dt2FinalWight = 3; // the first dodges what it can see coming
  v.lethalHit(wight);
  v.until(() => quest(v, "final-wights-complete") === true, 12, "the last wight falls");
  return v;
}

const OPEN = "open", DARK = "black", LIFTS = "lifts", HUD = "the sanity HUD", TIMER = "the timer", DUSK = "the dusk", REALMS = "the realms' change", SMOKE = "smoke";
const GROUPS = { 97: DUSK, 634: REALMS, 834: HUD, 835: TIMER, 845: SMOKE };
/**
 * How each scene begins, and what is over the screen by the tick it changes, counted from its first black or, where that comes
 * later, from the click; then how long the tests go on, if not to the last change.
 */
const SCENES = {
  "the guard's ambush": [atAmbush, [[0, DARK], [11, LIFTS], [14, DUSK]]],
  "the escape from the cell": [atEscape, [[0, DARK], [5, LIFTS], [7, DUSK]]],
  "a crevice of Ghorrock Prison": [async (t) => (await inPrison(t, [2941, 6353, 2], { "sucellus-prison-progress": 22 })).use(49105, [2940, 6353, 2], "Enter"), [[0, DARK], [2, LIFTS], [4, DUSK]]],
  "the Assassin's farewell": [async (t) => says(await inPrison(t, [2912, 6418, 2], { "sucellus-prison-progress": 50 }), "FyTltG", { npcId: 12348 }), [[0, DARK], [4, LIFTS], [6, DUSK]]],
  "the firecrackers": [lightFirecrackers, [[0, DARK], [2, LIFTS], [4, DUSK]]],
  "the end of Jhallan's siege": [async (t) => {
    const v = await lightFirecrackers(t);
    v.ticks(6);
    v.player.setAttribute(PREFIX + "sucellus-prison-defence-start", v.core.World.getProcessCycle() - 200);
    return v;
  }, [[0, DARK], [4, LIFTS], [6, DUSK], [13, DARK], [17, LIFTS], [19, DUSK]]],
  "the stairs up to the asylum": [async (t) => (await inPrison(t, [2973, 6439, 2], { "sucellus-prison-progress": 58, "sucellus-prison-complete": true })).use(49100, [2973, 6440, 2], "Climb"), [[0, DARK], [5, LIFTS], [7, OPEN]]],
  "the boat back from the Stranglewood": [async (t) => { const v = await visit(t, [1194, 3452], { "vardorvis-progress": 6 }); click(v, 48720, [1193, 3453]); return v; }, [[0, DARK], [2, LIFTS], [4, OPEN]]],
  "the hideout": [(t) => goIn(t, WAYS_IN["the hideout"]), [[0, DARK], [3, LIFTS], [5, TIMER]], 7],
  "the end of its siege": [async (t) => {
    const v = await goIn(t, WAYS_IN["the hideout"]);
    v.ticks(8);
    v.player.getPrivateArea().defence.timer = 1;
    return v;
  }, [[0, TIMER], [2, OPEN]]],
  "the temple": [(t) => goIn(t, WAYS_IN["the temple"]), [[0, DARK], [3, LIFTS], [5, OPEN]]],
  "Kasonde behind the temple's doors": [async (t) => says(await inTemple(t), "O69Wrh"), [[0, DARK], [4, LIFTS], [6, OPEN]]],
  "the fight with Kasonde": [async (t) => says(await inTemple(t), "4muMDK"), [[0, DARK], [2, LIFTS], [4, OPEN]]],
  "the retreat out of the Stranglewood": [retreat, [[0, OPEN], [2, DARK], [7, LIFTS], [9, OPEN]]],
  "the Mysterious Figure at the vault": [(t) => atVault(t, { "smith-intro": true, "medallions-found": 1 }, { inventory: [{ item: "Vardorvis' medallion", amount: 1 }] }), [[0, DARK], [2, LIFTS], [4, OPEN]]],
  "her farewell": [async (t) => says(await visit(t, [3510, 2971], { "smith-intro": true, "first-medallion-meeting-pending": true }), "NoRYcT"), [[0, OPEN], [2, DARK], [4, LIFTS], [6, OPEN]]],
  "Asgarnia Smith in the vault": [(t) => atVault(t, ...SMITH_SCENE), [[0, DARK], [4, LIFTS], [6, OPEN]]],
  "the end of his talk": [async (t) => { const v = await atVault(t, SMITH_SCENE[0], { stage: 1, wait: 23 }); goOn(v); return v; }, [[0, DARK], [4, LIFTS], [6, OPEN]]],
  "the way out of the vault": [outOfTheVault, [[0, DARK], [2, LIFTS], [4, OPEN]]],
  "Dr Banikan's arrival": [async (t) => says(await visit(t, [3510, 2971], {}, undefined, 6), "_3MLgG"), [[0, DARK], [3, LIFTS], [5, OPEN]]],
  "Dr Banikan's departure": [async (t) => says(await visit(t, [3510, 2971], { "searched-names": 15, "banikan-briefed": true }, undefined, 6), "T24jg_"), [[0, DARK], [3, LIFTS], [5, OPEN]]],
  "the Scar's memory room": [async (t) => { const v = await visit(t, [1913, 6426], {}); memoryRoom(v); return v; }, [[0, DARK], [4, LIFTS], [7, OPEN]]],
  "the Scar's burning ship": [async (t) => { const v = await visit(t, [1913, 6426], {}); burnShip(v); return v; }, [[0, OPEN], [3, DARK], [10, LIFTS], [13, OPEN]]],
  "the neuron room's knockout": [async (t) => { const v = await atNeuron(t); neuronRoom(v); return v; }, [[0, OPEN], [3, DARK], [5, LIFTS], [8, OPEN]]],
  "Persten's boat, first tried": [board, [[0, DARK], [4, LIFTS], [7, OPEN]]],
  "the walk back from it": [async (t) => { const v = await board(t); v.ticks(10); v.input(() => v.scar.endBoardingScene(v.player, () => {})); return v; }, [[0, OPEN], [2, DARK], [4, LIFTS], [7, OPEN]]],
  "Persten rowing out": [hopToPersten, [[0, DARK], [4, LIFTS], [7, OPEN]]],
  "the drain in Lassar": [async (t) => { const v = await atCathedral(t, [2653, 6422, 0], { cameTo: true, pubRemnant: true }); click(v, 49488, [2654, 6422], "Enter"); return v; }, [[0, DARK], [2, LIFTS], [4, OPEN]]],
  "a puddle into the Shadow Realm": [intoTheShadow, [[0, REALMS], [4, HUD]], 6],
  "a puddle back": [outOfTheShadow, [[0, REALMS], [4, HUD], [12, OPEN]]],
  "the Whisperer's wake-up": [(t) => atCathedral(t, ...WAKE), [[0, DARK], [8, LIFTS], [10, OPEN]]],
  "the Figure's knockout": [atVaultDoor, [[0, OPEN], [5, DARK], [16, LIFTS], [19, OPEN]]],
  "the altar in her cell": [async (t) => { const v = await visit(t, [3087, 9260], LOCKED_UP); click(v, 49498, [3086, 9259], "Inspect"); return v; }, [[0, OPEN], [1, DARK], [5, LIFTS], [10, OPEN]]],
  "the start of the Figure's fight": [veryWell, [[0, DARK], [4, LIFTS], [6, OPEN]]],
  "the way back to her": [backToTheFigure, [[0, OPEN], [1, DARK], [5, LIFTS], [7, OPEN]]],
  "the way out past her barrier": [async (t) => { const v = await backToTheFigure(t); v.ticks(8); v.player.moveTo(new v.core.Location(3098, 9260, 0)); v.ticks(1); click(v, 48781, [3099, 9260], "Quick-escape"); return v; }, [[0, DARK], [4, LIFTS], [6, OPEN]]],
  "Asgarnia Smith's betrayal": [(t) => atVault(t, { ...FOUND_ALL, "final-figure-defeated": true }, { inventory: ["Perseriya's medallion"] }), [[0, OPEN], [1, DARK], [5, LIFTS], [9, OPEN]]],
  "his smoke bomb": [async (t) => says(await visit(t, [3510, 2971], { "medallions-placed": 15 }, undefined, 11), "lnBBaf"), [[0, OPEN], [3, SMOKE], [13, DARK], [17, LIFTS], [20, OPEN]]],
  "the horn room": [toTheHorn, [[0, DARK], [5, LIFTS], [7, OPEN]]],
  "the end of the wights": [endOfTheWights, [[0, DARK], [2, LIFTS], [4, OPEN]]],
  "the Mahjarrat's leave": [async (t) => says(await visit(t, [3296, 6442], { "medallions-placed": 15, "final-wights-complete": true }, undefined, 11), "THImb4"), [[0, OPEN], [4, DARK], [8, LIFTS], [10, OPEN]]],
};
const over = (v) => v.player.getPacketSender().getSubInterfaceAt(OVERLAY);
/** What each opened layer shows: 948's fourth argument is how clear it ends. */
const shows = new WeakMap(), { mountSubInterface } = PacketSender.prototype;
PacketSender.prototype.mountSubInterface = function (uid, group, type, options) {
  const mount = mountSubInterface.call(this, uid, group, type, options);
  if (mount) shows.set(mount, group === 174 ? (options.postScripts[0].args[3] > 0 ? LIFTS : DARK) : GROUPS[group]);
  return mount;
};
const screen = (v) => (over(v) ? shows.get(over(v)) : OPEN);
const changes = (values) => values.reduce((list, value, tick) => { if (tick === 0 || value !== values[tick - 1]) list.push([tick, value]); return list; }, []);
/** Where the player stands: in a copy of the map by its own tiles, as each copy has a place of its own. */
const stands = (v) => { const area = v.player.getPrivateArea(), [x, y, z] = v.at(); return area ? [x - area.getBaseX(), y - area.getBaseY(), z, "in the copy"] : [x, y, z]; };
const VARROCK = [3213, 3424, 0], elsewhere = (v) => v.player.moveTo(new v.core.Location(...VARROCK));
/** A line of a talk, or a box of any kind in the chat; one of the talk's own waits is neither. */
const holding = (v) => v.player.getDialogueManager().getCurrent() instanceof ActionDialogue;
const chatOpen = (v) => !holding(v) && (v.player.getDialogueManager().isActive() || v.player.getPacketSender().getChatboxGroupId() >= 0);
/** Plays a scene from its first tick, `before` coming ahead of `tick`, and notes the screen and the player's place after each. */
async function play(t, [begin, expected], ticks, tick = 0, before = () => {}) {
  clear();
  const v = await begin(t);
  for (let i = 0; i < 3 && expected[0][1] !== OPEN && screen(v) !== expected[0][1]; i++) v.ticks(1);
  v.screens = [screen(v)];
  v.layers = [over(v)];
  v.places = [stands(v)];
  v.chats = [chatOpen(v)];
  for (let i = 1; i <= ticks; i++) {
    if (i === tick) before(v);
    v.ticks(1);
    v.screens.push(screen(v));
    v.layers.push(over(v));
    v.places.push(stands(v));
    v.chats.push(chatOpen(v));
  }
  return v;
}
const everyTick = ([, expected, ends = expected.at(-1)[0]]) => Array.from({ length: ends }, (_, i) => i + 1);
/** Another fade, a title or the HUD of somebody else: as long as it is there, it is what the player has over the screen. */
const layOver = (v, group) => v.player.getPacketSender().mountSubInterface(OVERLAY, group, 1, { postScripts: [{ scriptId: 948, args: [0, 255, 0, 0, 50] }] });
const LIFT_TICKS = 3, TALK_TICKS = 8;

for (const [name, scene] of Object.entries(SCENES)) {
  const every = everyTick(scene), end = every.at(-1), rests = scene[1].at(-1)[1], lifts = scene[1].findLast(([, layer]) => layer === LIFTS)?.[0];
  test(`${name}: what is over the screen, tick by tick`, async (t) => {
    assert.deepEqual(changes((await play(t, scene, end + 2)).screens), scene[1]);
  });
  test(`${name}: the screen opens for a player who leaves it on any tick`, async (t) => {
    for (const tick of every) {
      const v = await play(t, scene, Math.max(end, tick) + TALK_TICKS, tick, elsewhere);
      assert.equal(v.screens.at(-1), OPEN, `left before tick ${tick}: ${JSON.stringify(changes(v.screens))}`);
      const first = scene[1].find(([, layer]) => layer !== OPEN)[0];
      assert.ok(v.places.slice(tick).every((place) => place.join() === VARROCK.join()), `left before tick ${tick}: it doesn't move them`);
      assert.ok(!v.chats.some((open, i) => i >= tick && open && !v.chats[i - 1]), `left before tick ${tick}: no talk opens, ${v.chats}`);
      if (tick <= first) assert.ok(![DARK, SMOKE].some((layer) => v.screens.includes(layer)), `left before tick ${tick}: it never closes`);
      assert.ok(!v.screens.includes(DARK, lifts), `left before tick ${tick}: no longer black than for one who stays, ${JSON.stringify(changes(v.screens))}`);
      // The fade of their next scene has come and gone at once: this one brings nothing back.
      const later = await play(t, scene, Math.max(end, tick) + LIFT_TICKS, tick, (v) => { elsewhere(v); v.player.getPacketSender().closeSubInterfaceMount(layOver(v, 174)); });
      assert.deepEqual(changes(later.screens.slice(tick)), [[0, OPEN]], `left before tick ${tick}, with an open screen: it stays open`);
    }
  });
  test(`${name}: what somebody else lays over the screen on any tick stays until they close it`, async (t) => {
    const ever = await play(t, scene, end + 2);
    for (const tick of every) {
      for (const [who, group, leave] of [
        ["stays", 174], ["stays", [837, 834][tick % 2]], ["has left", 174, elsewhere], ["has left", [834, 837][tick % 2], elsewhere],
      ]) {
        const what = `${group} before tick ${tick} over a player who ${who}`;
        let theirs;
        const v = await play(t, scene, end + 2, tick, (v) => { leave?.(v); theirs = layOver(v, group); });
        assert.ok(v.layers.slice(tick).every((layer) => layer === theirs), `${what}: ${JSON.stringify(changes(v.screens))}`);
        if (!leave) assert.deepEqual(v.places, ever.places, `${what}: the scene goes on`);
        v.player.getPacketSender().closeSubInterfaceMount(theirs);
        v.ticks(1);
        assert.equal(screen(v), leave ? OPEN : rests, `${what}: once they have closed it`);
      }
    }
  });
}
test("a scene opens the screen with its own fade for a player who stays, after somebody else's layer has come and gone over its black", async (t) => {
  const without = [];
  for (const [name, scene] of Object.entries(SCENES)) {
    for (const [tick] of scene[1].filter(([, layer]) => layer === LIFTS)) {
      const v = await play(t, scene, tick, tick, (v) => v.player.getPacketSender().closeSubInterfaceMount(layOver(v, 174)));
      if (v.screens.at(-1) !== LIFTS) without.push(`${name}, tick ${tick}: ${v.screens.at(-1)}`);
    }
  }
  assert.deepEqual(without, []);
});
test("the chapter's sanity HUD gives way to the fight's, and is back six ticks after the kill", async (t) => {
  const { data, sessionOf } = require("../plugins/bosses/whisperer/Common.Whisperer");
  for (const meanwhile of [null, 174]) {
    const v = await atCathedral(t, ...WALK_IN);
    v.player.getInventory().adds(data.items.fragment, 1);
    v.until(() => hudUp(v), 40, "the sanity HUD");
    const chapters = over(v), figure = [...v.core.World.getNpcs()].find((npc) => npc?.getId() === data.npcs.figure && !npc.getPrivateArea());
    v.input(() => v.clickNpc(figure, "Disturb"));
    let fight;
    v.until(() => (fight = sessionOf(v.player)?.fight) && !fight.waking && !fight.boss.isNeedsPlacement(), 40, "she fights");
    assert.ok(hudUp(v) && over(v) !== chapters, "the fight's own HUD");
    v.lethalHit(fight.boss);
    v.until(() => fight.enraged && fight.shadow, 15, "her last stand");
    v.lethalHit(fight.boss);
    v.until(() => v.player.getAttribute(LASSAR).whispererDefeated, 12, "the kill");
    const theirs = meanwhile && layOver(v, meanwhile), seen = [];
    for (let i = 0; i < 9; i++) { seen.push(hudUp(v)); v.ticks(1); }
    if (!theirs) assert.deepEqual(seen, [true, false, false, false, false, false, true, true, true], "the fight's on the kill's tick, the chapter's from the sixth on (rsprox 1703, 16257)");
    else {
      assert.equal(over(v), theirs, "somebody else's layer stays");
      v.player.getPacketSender().closeSubInterfaceMount(theirs);
      v.ticks(1);
    }
    assert.ok(hudUp(v), "it stays until they leave Lassar");
    elsewhere(v);
    v.ticks(1);
    assert.equal(over(v), undefined, "it goes with them");
  }
});
test("the ritual site's Vardorvis goes with a player who logs out in his scene", async (t) => {
  const v = await goIn(t, WAYS_IN["the ritual site"]);
  v.ticks(8);
  assert.ok(v.actor(), "he is there");
  v.PM.emitPlayerLogout({ player: v.player, username: v.player.getUsername() });
  v.ticks(2);
  assert.equal(v.actor(), undefined);
});

test("the Whisperer's sanity HUD stays in Lassar and goes with a player who leaves it before the fight", async (t) => {
  for (const [who, leave] of Object.entries(WAYS_OUT)) {
    const v = await atCathedral(t, ...WALK_IN);
    v.until(() => hudUp(v), 40, "the sanity HUD");
    v.ticks(5);
    assert.ok(hudUp(v), "it stays while they do");
    leave(v);
    v.ticks(2);
    assert.ok(!hudUp(v), `${who}: it is gone`);
  }
});

test("the sanity HUD of the Shadow Realm goes with a player who leaves Lassar from it", async (t) => {
  const v = await atCathedral(t, [2617, 6405, 0], { cameTo: true });
  v.player.getInventory().adds(v.core.ItemIdentifiers.BLACKSTONE_FRAGMENT, 1);
  v.input(() => new ObjectActionPacketListener().executeAction(v.player, PUDDLE, 2618, 6404, 1, "Use"));
  v.until(() => hudUp(v), 12, "the Shadow Realm's sanity HUD");
  v.ticks(5);
  assert.ok(hudUp(v), "it stays while they do");
  v.player.moveTo(new v.core.Location(3213, 3424, 0));
  v.ticks(2);
  assert.ok(!hudUp(v), "it is gone");
});

// ---- What a scene has taken from a player who leaves it, and how it goes on when they are back

const kill = (v) => v.player.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(200, v.core.HitMask.RED)]);
/** Each leaves the scene on the next tick, but for those who teleport: they land a few ticks later. */
const LEAVERS = {
  "is taken elsewhere": elsewhere,
  "breaks a tablet": (v) => v.input(() => v.clickItem(VARROCK_TELEPORT, "Break")),
  "teleports": (v) => v.input(() => v.core.TeleportHandler.teleport(v.player, new v.core.Location(...VARROCK), v.core.TeleportType.NORMAL, false)),
  "casts a spell": (v) => { getRunes(v); v.input(() => castVarrock(v)); },
  "dies": kill,
};
/** Varrock Teleport from the spellbook, for its runes. */
const getRunes = (v) => { for (const [rune, amount] of [["LAW_RUNE", 1], ["AIR_RUNE", 3], ["FIRE_RUNE", 1]]) v.player.getInventory().adds(v.core.ItemIdentifiers[rune], amount); };
function castVarrock(v) {
  v.player.setSpellbook(v.core.MagicSpellbook.NORMAL);
  v.PM.emitInterfaceActionClick({ player: v.player, buttonId: v.core.CacheDefinitions.getComponentId("magic_spellbook:varrock_teleport"), action: 1, handled: false });
}
const PACK_TAB = (161 << 16) | 79, PACK = 149, MINIMAP = 6719, CUTSCENE = 542, BOSS_BAR = 12401;
const inVarrock = (v) => Math.max(Math.abs(v.at()[0] - VARROCK[0]), Math.abs(v.at()[1] - VARROCK[1])) <= 6;
const varbit = (v, id) => v.player.getPacketSender().getVarbit(id) ?? 0;
/** The pack stands for the side tabs; the login's are raw packets, so the tests' player gets it anew. */
const openPack = (v) => v.player.getPacketSender().sendTabInterface(79, PACK);
const hasAll = (v, what) => {
  assert.equal(v.player.getPacketSender().getSubInterfaceAt(PACK_TAB)?.groupId, PACK, `${what}: the side tabs`);
  assert.equal(varbit(v, MINIMAP), 0, `${what}: the minimap`);
  assert.equal(varbit(v, CUTSCENE), 0, `${what}: no cutscene`);
  assert.notEqual(screen(v), DARK, `${what}: the screen`);
};
const talking = (v) => v.player.getDialogueManager().isActive();
const ownNpcs = (v, id) => [...v.core.World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getOwner() === v.player).length;
const quest = (v, key) => v.player.getAttribute(PREFIX + key);
/** Out of the scene, and everything it took is back on the tick after, or `within` some; the dead respawn and walk again. */
function leaves(v, who, what, within = 1) {
  LEAVERS[who](v);
  v.until(() => (who === "dies" ? v.player.isDyingReturn() : inVarrock(v)), 8, `${what}: they are out`);
  v.ticks(within);
  hasAll(v, what);
  if (who === "dies") v.until(() => !v.player.isDyingReturn(), 12, `${what}: they respawn`);
  v.ticks(12);
  hasAll(v, `${what}, later`);
  assert.equal(screen(v), OPEN, `${what}: nothing is left over the screen`);
  assert.ok(!talking(v), `${what}: no talk follows them`);
  assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
}
const goTo = (v, [x, y, z = 0]) => { v.player.moveTo(new v.core.Location(x, y, z)); v.ticks(1); };

const TO_THE_VAULT = [{ "smith-intro": true, "medallions-found": 1 }, { inventory: [{ item: "Vardorvis' medallion", amount: 1 }, { item: VARROCK_TELEPORT, amount: 2 }] }];
for (const [who, last] of [["is taken elsewhere", 6], ["breaks a tablet", 1], ["teleports", 6], ["dies", 6]]) {
  test(`the Mysterious Figure at the vault waits for a player who ${who}, on any tick, and meets them once`, async (t) => {
    const FIGURE = 12298;
    for (let tick = 0; tick <= last; tick++) {
      clear();
      const v = await atVault(t, ...TO_THE_VAULT), what = `after tick ${tick}`, medallion = v.player.getInventory().getItems()[0].getId();
      openPack(v);
      v.ticks(tick);
      leaves(v, who, what);
      assert.equal(ownNpcs(v, FIGURE), 0, `${what}: she is gone`);
      assert.ok(!quest(v, "pursuer-events"), `${what}: they haven't met`);
      if (!v.player.getInventory().contains(medallion)) v.player.getInventory().adds(medallion, 1); // a death's drops are other tests'
      goTo(v, [3510, 2971]);
      click(v, VAULT_DOOR, [3511, 2970]);
      v.ticks(5);
      assert.ok(talking(v), `${what}: she talks`);
      assert.equal(ownNpcs(v, FIGURE), 1, `${what}: one of her`);
      says(v, "NoRYcT");
      v.ticks(7);
      assert.equal(quest(v, "pursuer-events"), 1, `${what}: they have met`);
      hasAll(v, `${what}, after the meeting`);
      assert.equal(ownNpcs(v, FIGURE), 0, `${what}: she has left`);
      click(v, VAULT_DOOR, [3511, 2970]);
      v.ticks(6);
      assert.ok(v.player.getPrivateArea(), `${what}: the vault lets them in`);
      assert.equal(quest(v, "pursuer-events"), 1, `${what}: once`);
    }
  });
}

test("a second click on the vault's door under the black brings no second Mysterious Figure", async (t) => {
  const v = await atVault(t, ...TO_THE_VAULT);
  click(v, VAULT_DOOR, [3511, 2970]);
  v.ticks(6);
  assert.ok(talking(v), "she talks");
  assert.equal(ownNpcs(v, 12298), 1, "one of her");
});
test("nothing closes the Mysterious Figure's talk at the vault, which would leave the player there without their tabs", async (t) => {
  const v = await atVault(t, ...TO_THE_VAULT);
  const held = () => ["interface:close", "player:world-input"].map((name) => {
    const input = { player: v.player, packet: { type: "move" }, handled: false };
    v.PM.emitCustomEvent(name, input);
    return input.handled;
  });
  assert.deepEqual(held(), [false, false], "under the black they may still click");
  v.ticks(4);
  assert.ok(talking(v), "she talks");
  assert.deepEqual(held(), [true, true], "Escape and a click on the world do nothing");
  leaves(v, "is taken elsewhere", "during the talk");
  assert.deepEqual(held(), [false, false], "once they have left");
});

// No tablet here: the scene holds their feet from the click on, and a tablet is refused then.
for (const [who, last] of [["is taken elsewhere", 12], ["teleports", 12], ["dies", 12]]) {
  test(`the altar's scene lets go of a player who ${who}, on any tick, and plays again`, async (t) => {
    for (let tick = 0; tick <= last; tick++) {
      clear();
      const v = await SCENES["the altar in her cell"][0](t), what = `after tick ${tick}`, FIGURE = v.core.NpcIdentifiers.MYSTERIOUS_FIGURE_3;
      openPack(v);
      v.ticks(tick);
      leaves(v, who, what);
      assert.equal(ownNpcs(v, FIGURE), 0, `${what}: she is gone`);
      assert.ok(!quest(v, "final-figure-started"), `${what}: no fight`);
      goTo(v, [3175, 2888]);
      click(v, 49497, [3175, 2887], "Use");
      v.ticks(9);
      assert.deepEqual(v.at(), [3087, 9260, 0], `${what}: the portal takes them back`);
      click(v, 49498, [3086, 9259], "Inspect");
      v.ticks(11);
      assert.ok(talking(v), `${what}: she talks`);
      assert.equal(ownNpcs(v, FIGURE), 1, `${what}: one of her`);
      lastWord(v);
      v.ticks(8);
      assert.equal(quest(v, "final-figure-started"), true, `${what}: the fight`);
      hasAll(v, `${what}, in the fight`);
      assert.equal(ownNpcs(v, FIGURE), 0, `${what}: the talking one is gone`);
      assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet in the fight`);
    }
  });
}

const FIGURE = 12298;
/** The Mysterious Figure's two talks: how each is begun, its pages, and what has come of it once she has said her last word. */
const TALKS = {
  "the Mysterious Figure's talk at the vault": {
    at: (t) => visit(t, [3510, 2971], TO_THE_VAULT[0], TO_THE_VAULT[1].inventory), pages: 17,
    begin(v) { goTo(v, [3510, 2971]); click(v, VAULT_DOOR, [3511, 2970]); },
    talks: (v) => talking(v), done: (v) => quest(v, "pursuer-events") === 1,
  },
  "her talk at the altar": {
    at: (t) => visit(t, [3087, 9260], LOCKED_UP), pages: 12,
    begin(v) { goTo(v, [3087, 9260]); click(v, 49498, [3086, 9259], "Inspect"); },
    talks: (v) => talking(v) && quest(v, "final-altar-scene") === true, done: (v) => quest(v, "final-figure-started") === true,
  },
};
const beside = (t, v, ...more) => { const [x, y, z] = v.at(); return visit(t, [x - 1, y, z], ...more); };
/** Somebody beside `v` with the runes for it: the function casts Teleother on them, which opens its window. */
async function teleother(t, v) {
  const caster = await beside(t, v, {}, ["Law rune", "Soul rune", "Earth rune"]);
  return () => {
    caster.input(() => v.PM.emitCustomEvent("magic:spell-on-player", { player: caster.player, target: v.player, spellName: "Teleother Lumbridge", handled: false }));
    assert.equal(v.player.getInterfaceId(), v.core.CacheDefinitions.getInterfaceId("teleport_other"), JSON.stringify(caster.messages));
  };
}
/** What can take a talk away without a click of the player's own: each does it to `v`, who has left the talk by its end. */
const CLOSERS = {
  "something that closes every window": (t, v) => v.player.getPacketSender().sendInterfaceRemoval(),
  "somebody's Teleother, declined": async (t, v) => {
    (await teleother(t, v))();
    const decline = v.core.CacheDefinitions.getComponentId("teleport_other:teleport_decline");
    v.input(() => v.PM.emitInterfaceActionClick({ player: v.player, buttonId: decline, action: 1, handled: false }));
    assert.ok(!(v.player.getInterfaceId() > 0), "it is declined");
  },
  ...Object.fromEntries([["Yes", 1], ["No", 2]].map(([answer, option]) => [`a clan's invitation, answered ${answer}`, async (t, v) => {
    const inviter = await beside(t, v), Clans = require("../plugins/interface/clans/Core.Clans"), Screens = require("../plugins/interface/clans/Screens.Clans");
    const clan = Clans.createClan(`Clan ${inviter.player.getUsername()}`, [inviter.player]);
    inviter.player.getEquipment().set(v.core.Equipment.WEAPON_SLOT, new v.core.Item(Screens.vexillumFor(clan)));
    inviter.input(() => v.PM.emitPlayerOption({ player: inviter.player, target: v.player, option: 5, handled: false }));
    assert.ok(v.player.getDialogueManager().getCurrent() instanceof OptionDialogue, JSON.stringify(inviter.messages));
    v.input(() => assert.equal(v.player.getDialogueManager().handleResume(OptionDialogue.OPTIONS_WIDGET_ID, option), true));
    assert.equal(Clans.clanOf(v.player)?.key, option === 1 ? clan.key : undefined, "the invitation is answered");
  }])),
};
for (const [name, { at, begin, talks, pages, done }] of Object.entries(TALKS)) {
  const until = (v, what) => v.until(() => talks(v), 12, `${what}: she talks`);
  /** Presses "Click here to continue" on `count` pages. */
  const turn = (v, count, what) => { for (let i = 0; i < count; i++) { assert.ok(talks(v), `${what}: ${i} pages on, she talks`); goOn(v); } };
  const finished = (v, what) => {
    assert.ok(!talking(v), `${what}: her last word`);
    v.ticks(8);
    assert.ok(done(v), `${what}: it counts`);
    hasAll(v, `${what}, after it`);
    assert.equal(ownNpcs(v, FIGURE), 0, `${what}: she is gone`);
    assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
  };

  test(`nobody trades with a player during ${name}, which goes on to its end, and they can trade after it`, async (t) => {
    for (const page of [0, 1, Math.ceil(pages / 2), pages]) {
      clear();
      const v = await at(t), other = await beside(t, v), what = page ? `answered on page ${page}` : "answered before she talks";
      openPack(v);
      const trading = () => [v, other].filter(({ player, core }) => player.getStatus() === core.PlayerStatus.TRADING).length;
      const refused = () => {
        other.messages.length = 0;
        other.player.getTrading().requestTrade(v.player);
        assert.equal(trading(), 0, `${what}: no window opens`);
        assert.ok(other.messages.includes("You cannot trade here."), `${what}: ${JSON.stringify(other.messages)}`);
      };
      v.player.getTrading().requestTrade(other.player); // before the scene
      begin(v);
      if (page === 0) for (let tick = 0; !talks(v); tick++) { assert.ok(tick < 12, `${what}: she talks`); refused(); v.ticks(1); }
      else until(v, what);
      turn(v, Math.max(page - 1, 0), what);
      refused();
      v.ticks(2);
      turn(v, pages - Math.max(page - 1, 0), what);
      finished(v, what);
      other.player.getTrading().requestTrade(v.player);
      assert.equal(trading(), 2, `${what}: after it they trade`);
    }
  });

  for (const [closer, close] of Object.entries(CLOSERS)) {
    test(`${name} lets go of a player who has lost it to ${closer}, on any page, and the next click plays it again`, async (t) => {
      for (const page of closer.startsWith("something") ? Array.from({ length: pages }, (_, i) => i + 1) : [1, Math.ceil(pages / 2), pages]) {
        clear();
        const v = await at(t), what = `on page ${page}`;
        openPack(v);
        begin(v);
        until(v, what);
        turn(v, page - 1, what);
        assert.ok(talks(v), `${what}: she talks`);
        await close(t, v);
        v.ticks(1);
        hasAll(v, what);
        assert.equal(ownNpcs(v, FIGURE), 0, `${what}: she is gone`);
        assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
        v.ticks(8);
        assert.ok(!done(v) && !talking(v), `${what}: it hasn't counted`);
        assert.equal(screen(v), OPEN, `${what}: nothing is left over the screen`);
        begin(v);
        until(v, `${what}, then again`);
        assert.equal(ownNpcs(v, FIGURE), 1, `${what}: one of her`);
        turn(v, pages, `${what}, then again`);
        finished(v, `${what}, then again`);
      }
    });
  }
}
test("Asgarnia Smith's scene in the vault goes on for a player on whom somebody casts Teleother under its first black", async (t) => {
  const v = await visit(t, [3510, 2971], SMITH_SCENE[0], undefined, SMITH_SCENE[1].stage), cast = await teleother(t, v);
  openPack(v);
  click(v, VAULT_DOOR, [3511, 2970]);
  cast();
  v.ticks(1);
  assert.ok(!(v.player.getInterfaceId() > 0), "the window stays behind");
  v.until(() => talking(v), 30, "he talks");
  goOn(v);
  v.ticks(8);
  assert.equal(quest(v, "vault-scene"), false, "the scene has ended");
  hasAll(v, "after it");
});
test("nobody trades with a player in the quest's other scenes that end from their own talk", async (t) => {
  const IN_A_SCENE = {
    ...Object.fromEntries(["Asgarnia Smith in the vault", "Persten's boat, first tried", "the Figure's knockout", "Asgarnia Smith's betrayal"]
      .map((name) => [name, SCENES[name][0]])),
    "Kasonde behind the temple's doors": async (t) => {
      const v = await SCENES["Kasonde behind the temple's doors"][0](t);
      v.until(() => v.player.__dt2KasondeScene === true, 6, "his cutscene"); // before it they are alone in the temple's copy
      return v;
    },
    "Kasonde in the ruins": async (t) => { const v = await visit(t, [1193, 3406], { "vardorvis-progress": 6 }); v.until(() => talking(v), 6, "he talks"); return v; },
  };
  for (const [name, begin] of Object.entries(IN_A_SCENE)) {
    clear();
    const other = await visit(t, [3222, 3218]), third = await visit(t, [3223, 3218]);
    const v = await begin(t);
    for (let tick = 0; tick < 5; tick++, v.ticks(1)) {
      assert.equal(v.PM.emitCanTrade(v.player, other.player), false, `${name}, tick ${tick}: theirs`);
      assert.equal(v.PM.emitCanTrade(other.player, v.player), false, `${name}, tick ${tick}: somebody else's`);
      assert.notEqual(v.PM.emitCanTrade(other.player, third.player), false, `${name}, tick ${tick}: between two others`);
    }
  }
});

test("Jhallan's bar goes with a player who leaves the prison or dies in it, and the firecrackers can be lit again", async (t) => {
  const JHALLAN = 12354, progress = (v) => quest(v, "sucellus-prison-progress");
  const light = (v) => {
    v.use(49515, [2972, 6367, 2]);
    v.until(() => talking(v), 6, "the pack asks");
    goOn(v);
    v.input(() => MultiChatboxPrompt.handleInterfaceActionClick({ player: v.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: 1 })); // "Yes."
  };
  for (const who of ["is taken elsewhere", "breaks a tablet", "dies"]) {
    for (const tick of who === "dies" ? [3, 4, 12, 60] : [0, 1, 2, 3, 4, 12, 60]) {
      clear();
      const v = await lightFirecrackers(t), what = `${who} after tick ${tick}`;
      v.ticks(tick);
      if (tick > 2) assert.equal(varbit(v, BOSS_BAR), 1, `${what}: the bar is up`);
      const woken = v.player.getPrivateArea();
      LEAVERS[who](v);
      if (who === "dies") v.until(() => v.at()[2] === 2 && v.at()[1] === woken.tile(2907 - 2872, 6444 - 6336, 2).getY(), 8, `${what}: they wake in the prison`);
      else v.until(() => inVarrock(v), 8, `${what}: they are out`);
      v.ticks(1);
      assert.equal(varbit(v, BOSS_BAR), 0, `${what}: the bar is gone`);
      v.ticks(6);
      assert.equal(varbit(v, BOSS_BAR), 0, `${what}: it doesn't come back`);
      assert.equal(ownNpcs(v, JHALLAN), 0, `${what}: nor is Jhallan left behind`);
      if (who !== "dies") goTo(v, [2927, 10353]);
      const area = who === "dies" ? woken : intoPrison(v);
      v.ticks(6);
      assert.equal(progress(v), 52, `${what}: the pack can be lit again`);
      assert.equal(varbit(v, BOSS_BAR), 0, `${what}: no bar yet`);
      v.use = (id, [x, y, z], option) => { const at = area.tile(x - 2872, y - 6336, z); click(v, id, [at.getX(), at.getY()], option); return v; };
      v.player.moveTo(area.tile(2972 - 2872, 6368 - 6336, 2));
      v.ticks(2);
      light(v);
      v.ticks(6);
      assert.equal(progress(v), 54, `${what}: Jhallan comes`);
      assert.equal(varbit(v, BOSS_BAR), 1, `${what}: with his bar`);
      assert.equal(ownNpcs(v, JHALLAN), 1, `${what}: one of him`);
      v.player.setAttribute(PREFIX + "sucellus-prison-defence-start", v.core.World.getProcessCycle() - 200);
      v.until(() => progress(v) === 56, 20, `${what}: the siege is held`);
      assert.equal(progress(v), 56, `${what}: the siege is held`);
      assert.equal(varbit(v, BOSS_BAR), 0, `${what}: the bar goes with its end`);
    }
  }
});

test("somebody who dies on the stepping stones sees no black of Persten's boat", async (t) => {
  const v = await visit(t, [3610, 9473], {
    "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true, "scar-leviathan-ready": true, "scar-leviathan-killed": true,
  });
  v.ticks(1);
  const lair = v.player.getPrivateArea(), stone = lair.tile(40, 46, 0);
  v.player.moveTo(lair.tile(38, 46, 0));
  v.ticks(1);
  click(v, 49529, [stone.getX(), stone.getY()]);
  kill(v);
  const seen = [];
  for (let i = 0; i < 8; i++) { v.ticks(1); seen.push(screen(v)); }
  assert.ok(!seen.includes(DARK), JSON.stringify(changes(seen)));
});
test("the Scar's burning ship gives back the minimap it has hidden, and no other", async (t) => {
  for (const [after, expected] of [[1, []], [5, [2, 0]]]) {
    const v = await visit(t, [1913, 6426], {}), sender = v.player.getPacketSender(), send = sender.sendVarbit.bind(sender), sent = [];
    sender.sendVarbit = (id, value) => { if (id === MINIMAP) sent.push(value); return send(id, value); };
    burnShip(v);
    v.ticks(after);
    elsewhere(v);
    v.ticks(14);
    assert.deepEqual(sent, expected, `left after ${after} ticks`);
  }
});
test("the drain in Lassar doesn't give a player their feet back while a death or a teleport has them", async (t) => {
  for (const [who, taken] of [["dies", (v) => v.player.isDyingReturn()], ["teleports", (v) => v.player.isTeleportingReturn()]]) {
    clear();
    const v = await SCENES["the drain in Lassar"][0](t);
    v.until(() => screen(v) === DARK, 2, "the drain's black");
    LEAVERS[who](v);
    v.until(() => taken(v), 1, `${who} in the black`);
    for (let i = 0; taken(v); i++) {
      assert.ok(v.player.getMovementQueue().isMovementBlocked(), `${who}: ${i} ticks into it`);
      v.ticks(1);
    }
    v.ticks(1);
    assert.ok(!v.player.getMovementQueue().isMovementBlocked(), `${who}: free after it`);
  }
});
test("the way into the Whisperer's cathedral is the same for a player just back from the Shadow Realm, whose sanity HUD is still up", async (t) => {
  const screens = [];
  for (const shown of [false, true]) {
    const v = await atCathedral(t, [2617, 6405, 0], { cameTo: true, cathedralTentacles: true });
    if (shown) {
      v.player.getInventory().adds(v.core.ItemIdentifiers.BLACKSTONE_FRAGMENT, 1);
      click(v, PUDDLE, [2618, 6404], "Use");
      v.ticks(8);
      v.input(() => v.clickItem(v.core.ItemIdentifiers.BLACKSTONE_FRAGMENT, "Activate"));
      v.ticks(6);
      assert.ok(hudUp(v), "it is up while their sanity comes back");
    }
    v.player.moveTo(new v.core.Location(...WALK_IN[0]));
    v.until(() => over(v)?.groupId === 174, 4, "the scene begins");
    const seen = [];
    for (let i = 0; i <= 34; i++) { seen.push(over(v)?.groupId ?? null); v.ticks(1); }
    screens.push(changes(seen));
  }
  assert.equal(screens[0].at(-1)[1], SANITY_HUD, "it is up at the fight");
  assert.deepEqual(screens[1], screens[0]);
});

// ---- The vault, the finale and the Scar's boats: left on any tick, back again, and to their end -----------------------------------
const stage = (v) => QuestRuntime.getRegisteredQuests().findLast(({ key }) => key === "desert_treasure_ii").getStage(v.player);
const FINALE = 11, COMPLETE = 12, HORN_ROOM = 15158, PERSERIYA = "PERSERIYAS_MEDALLION", SMITH_IN_THE_SCENE = 12292;
const VAULT = "Ancient Vault (Desert Treasure II)", HORN_VAULT = "Elder Vault (Desert Treasure II)";
const held = (v, item) => v.player.getInventory().getAmount(v.core.ItemIdentifiers[item]);
const inCopy = (v) => v.player.getPrivateArea()?.getName() ?? null;
/** Nobody who has left a scene is still in it for the others: they can trade. */
const canTrade = (v, what) => assert.notEqual(v.PM.emitCanTrade(v.player, v.player), false, `${what}: they can trade`);
/** Notes whether the client hides the options on NPCs, which the finale does from the horn room to the wights' fight. */
function watchOptions(v) {
  const sender = v.player.getPacketSender(), send = sender.sendHideNpcOps.bind(sender);
  v.optionsHidden = false;
  sender.sendHideNpcOps = (hidden) => { v.optionsHidden = hidden; return send(hidden); };
}
const door = (v) => { goTo(v, [3510, 2971]); click(v, VAULT_DOOR, [3511, 2970]); };
const portal = (v) => { goTo(v, [3175, 2888]); click(v, 49497, [3175, 2887], "Use"); v.ticks(9); };
/** Through the vault's door to Asgarnia Smith, who goes on from where the finale has stopped. */
function backToSmith(v, what) {
  door(v);
  v.ticks(6);
  assert.equal(inCopy(v), VAULT, `${what}: the door lets them in`);
  v.input(() => v.clickNpc(quest(v, "vault-smith"), "Talk-to"));
}
/** The betrayal from the door on, the smoke bomb and the landing: the medallion is his, once. */
function betrayed(v, what) {
  door(v);
  v.ticks(10);
  assert.ok(talking(v), `${what}: he talks`);
  says(v, "lnBBaf");
  v.ticks(22);
  assert.deepEqual(v.at(), [3165, 6431, 1], `${what}: the bomb takes them along`);
  assert.deepEqual([stage(v), held(v, PERSERIYA)], [FINALE, 0], `${what}: the medallion is his`);
  hasAll(v, `${what}, after the bomb`);
}
/** The horn room's scene to the wights: one of everybody, and the options on NPCs only from the fight on. */
function hornPlays(v, what) {
  v.ticks(19);
  assert.ok(talking(v), `${what}: he talks at the horn`);
  assert.equal(inCopy(v), HORN_VAULT, `${what}: in the horn room`);
  assert.equal(ownNpcs(v, v.core.NpcIdentifiers.ASGARNIA_SMITH_3), 1, `${what}: one of him`);
  assert.deepEqual([varbit(v, HORN_ROOM), v.optionsHidden], [1, true], `${what}: the horn room`);
  ends(v, "2at3Ae");
  v.ticks(2);
  assert.equal(quest(v, "final-wights-started"), true, `${what}: the wights`);
  assert.equal(v.optionsHidden, false, `${what}: the options on them`);
}
/** The Mahjarrat's leave from Sliske's or Smith's talk on, to the end of the quest: one Hazeel, one Azzanadra, one reward. */
function mahjarratLeave(v, what) {
  assert.ok(talking(v), `${what}: the talk before it`);
  says(v, "THImb4");
  v.ticks(12);
  assert.deepEqual(v.at(), [3296, 6442, 0], `${what}: in the static room`);
  assert.equal(varbit(v, HORN_ROOM), 1, `${what}: which is the horn room too`);
  assert.deepEqual([ownNpcs(v, 12406), ownNpcs(v, 12407)], [1, 1], `${what}: Hazeel and Azzanadra, one of each`);
  assert.equal(quest(v, "final-aftermath-progress"), 112, `${what}: the step`);
  says(v, "xGIiPZ");
  v.ticks(2);
  assert.deepEqual([stage(v), held(v, "ANCIENT_LAMP")], [COMPLETE, 3], `${what}: the quest is done, once`);
}
/** Either the scene has taken what is its own or nothing of it: the medallion goes with the stage. */
const medallionOrStage = (v, what) => assert.equal(held(v, PERSERIYA), stage(v) === FINALE ? 0 : 1, `${what}: the medallion, at stage ${stage(v)}`);
/** A death's drops are other tests': the medallion comes back to a player who has died before Smith had it. */
const medallionBack = (v) => { if (stage(v) < FINALE && !held(v, PERSERIYA)) v.player.getInventory().adds(v.core.ItemIdentifiers[PERSERIYA], 1); };
async function toTheBomb(t) {
  const v = await SCENES["Asgarnia Smith's betrayal"][0](t);
  v.player.getInventory().adds(VARROCK_TELEPORT, 1);
  v.ticks(10);
  assert.ok(talking(v), "he talks");
  return ends(v, "lnBBaf");
}
/** The last wight dead and Sliske's talk up, then the Mahjarrat leave. */
async function toTheStaticRoom(t) {
  const v = await endOfTheWights(t);
  v.ticks(5);
  assert.ok(talking(v), "Sliske talks");
  return ends(v, "THImb4");
}
async function theChest(t) {
  const v = await visit(t, [3116, 9262], { ...FOUND_ALL, "final-cell-active": true, "final-cell-open": true, "final-cell-gate-opened": true });
  v.player.setAttribute(PREFIX + "final-cell-gear", { inventory: [[v.core.ItemIdentifiers.ABYSSAL_WHIP, 1, null]], equipment: [] });
  v.input(() => v.clickObject(48771, [3115, 9263], "Search"));
  return v;
}
const inTheFight = (v, what) => {
  assert.deepEqual(v.at(), [3087, 9260, 0], `${what}: at the fight`);
  assert.equal([...v.core.World.getNpcs()].filter((npc) => npc?.__dt2FinalFigure && npc.getOwner() === v.player).length, 1, `${what}: she fights them, one of her`);
};
/**
 * Each scene: how it begins, the last tick to leave it on by each way (a tablet and a spell land a few ticks later, and are only
 * there where the scene leaves the player their own clicks), what is so for whoever has left, and how it goes on when they are back.
 */
const LEFT = {
  "Asgarnia Smith's betrayal": {
    begin: SCENES["Asgarnia Smith's betrayal"][0], who: { "is taken elsewhere": 8, "teleports": 4, "dies": 8 },
    left: medallionOrStage, again: (v, what) => { medallionBack(v); betrayed(v, what); },
  },
  "his smoke bomb": {
    begin: toTheBomb, who: { "is taken elsewhere": 19, "breaks a tablet": 9, "casts a spell": 10, "dies": 19 }, left: medallionOrStage,
    again(v, what) {
      if (stage(v) < FINALE) { medallionBack(v); return betrayed(v, what); }
      backToSmith(v, what);
      v.until(() => screen(v) === DARK, 6, `${what}: the horn`);
      hornPlays(v, what);
    },
  },
  "the horn room": {
    begin: (t) => toTheHorn(t, { "final-cutscene-started": true }), who: { "is taken elsewhere": 17, "teleports": 24, "dies": 24 },
    left(v, what) {
      assert.deepEqual([varbit(v, HORN_ROOM), v.optionsHidden], [0, false], `${what}: out of the horn room, with the options on NPCs`);
      assert.ok(!quest(v, "final-wights-started"), `${what}: no fight`);
    },
    again(v, what) { backToSmith(v, what); v.until(() => screen(v) === DARK, 6, `${what}: the horn`); hornPlays(v, what); },
  },
  "the end of the wights": {
    begin: endOfTheWights, who: { "is taken elsewhere": 3, "teleports": 0, "dies": 3 },
    left: (v, what) => assert.equal(quest(v, "final-wights-complete"), true, `${what}: the wights stay dead`),
    again(v, what) { backToSmith(v, what); v.until(() => talking(v), 6, `${what}: he talks`); mahjarratLeave(v, what); },
  },
  "the Mahjarrat's leave": {
    begin: toTheStaticRoom, who: { "is taken elsewhere": 9, "breaks a tablet": 0, "casts a spell": 1, "dies": 8 },
    left: (v, what) => assert.deepEqual([ownNpcs(v, 12406), ownNpcs(v, 12407), varbit(v, HORN_ROOM)], [0, 0, 0], `${what}: nobody waits in the static room`),
    again(v, what) { backToSmith(v, what); v.until(() => talking(v), 6, `${what}: he talks`); mahjarratLeave(v, what); },
  },
  "the start of the Figure's fight": {
    begin: SCENES["the start of the Figure's fight"][0], who: { "is taken elsewhere": 5, "teleports": 2, "dies": 5 },
    left: (v, what) => assert.equal(quest(v, "final-figure-started"), true, `${what}: she waits for them`),
    again(v, what) { portal(v); inTheFight(v, what); },
  },
  "the way back to her": {
    begin: SCENES["the way back to her"][0], who: { "is taken elsewhere": 6, "teleports": 3, "dies": 6 },
    left() {}, again(v, what) { portal(v); inTheFight(v, what); },
  },
  "the way out past her barrier": {
    begin: SCENES["the way out past her barrier"][0], who: { "is taken elsewhere": 5, "teleports": 2, "dies": 5 },
    left() {}, again(v, what) { portal(v); inTheFight(v, what); },
  },
  "the chest by her cell": {
    begin: theChest, who: { "is taken elsewhere": 3, "teleports": 1, "dies": 3 },
    left(v, what) {
      const given = quest(v, "final-cell-chest") === true;
      assert.equal(quest(v, "final-cell-gear") === null, given, `${what}: the gear is theirs or in the chest`);
      v.gear = given;
    },
    again(v, what) {
      portal(v);
      if (!v.gear) {
        assert.deepEqual(v.at(), [3105, 9247, 0], `${what}: back in the cell`);
        goTo(v, [3116, 9262]);
        assert.equal(held(v, "ABYSSAL_WHIP"), 0, `${what}: not twice`);
        click(v, 48771, [3115, 9263], "Search");
        v.ticks(5);
        assert.equal(held(v, "ABYSSAL_WHIP"), 1, `${what}: the gear`);
      }
      assert.equal(quest(v, "final-cell-chest"), true, `${what}: the chest is empty`);
    },
  },
};
for (const [name, { begin, who: leavers, left, again }] of Object.entries(LEFT)) {
  for (const [who, last] of Object.entries(leavers)) {
    test(`${name} lets go of a player who ${who}, on any tick, and goes on to its end when they are back`, async (t) => {
      for (let tick = 0; tick <= last; tick++) {
        clear();
        const v = await begin(t), what = `after tick ${tick}`;
        watchOptions(v);
        openPack(v);
        v.ticks(tick);
        leaves(v, who, what);
        left(v, what);
        canTrade(v, what);
        again(v, what);
      }
    });
  }
}

/** To the boat at the Scar's camp, which the Guardian's rift leads to, and the click on it. */
async function atTheBoat(t) {
  const v = await visit(t, [3610, 9473], { "scar-guardian-accepted": true, "scar-demons-defeated": true });
  toTheBoat(v);
  return v;
}
function toCamp(v) {
  goTo(v, [3610, 9473]);
  const line = { player: v.player, npcId: v.core.NpcIdentifiers.CATALYTIC_GUARDIAN, text: RIDES["on the way back in"][0] };
  v.PM.emitCustomEvent("npc-dialogue:line", Object.assign(line, { step: { npc: line.text } }));
  v.input(() => line.after());
  v.ticks(8);
  assert.equal(inCopy(v), quest(v, "scar-area").getName(), "in the camp");
  return quest(v, "scar-area");
}
function toTheBoat(v, camp = toCamp(v)) {
  const boat = camp.tile(65, 35, 0), beside = camp.tile(64, 35, 0);
  goTo(v, [beside.getX(), beside.getY()]);
  click(v, 49212, [boat.getX(), boat.getY()], "Travel");
}
const SCENE_PERSTEN = 12381, CAMP_PERSTEN = (v) => ownNpcs(v, v.core.NpcIdentifiers.WIZARD_PERSTEN_5);
/** Persten's talk in the boat's scene to its last word, the walk back and her talk in the camp: one of her. */
function boardsAgain(v, what) {
  v.ticks(9);
  assert.ok(talking(v), `${what}: she talks`);
  assert.equal(ownNpcs(v, SCENE_PERSTEN), 1, `${what}: one of her`);
  ends(v, "4b6oDl");
  v.ticks(8);
  inTheCamp(v, what);
}
function inTheCamp(v, what) {
  const area = v.player.getPrivateArea();
  assert.deepEqual(stands(v), [51, 42, 0, "in the copy"], `${what}: in the camp`);
  assert.equal(area, quest(v, "scar-area"), what);
  assert.ok(talking(v), `${what}: and she tells them there`);
  assert.deepEqual([ownNpcs(v, SCENE_PERSTEN), CAMP_PERSTEN(v)], [0, 1], `${what}: one of her`);
  hasAll(v, `${what}, in the camp`);
  assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
  v.player.getDialogueManager().reset();
  canTrade(v, what);
}
test("Persten's boat plays from the click on it through her talk to the camp", async (t) => {
  const v = await atTheBoat(t);
  v.ticks(9);
  for (let i = 0; i < 40 && v.player.__dt2BoardingScene; i++) goOn(v);
  assert.equal(v.player.__dt2BoardingScene, null, "her last line");
  const seen = [];
  for (let i = 0; i < 8; i++) { v.ticks(1); seen.push([screen(v), stands(v).slice(0, 2).join(), varbit(v, MINIMAP), talking(v)].join(" ")); }
  assert.deepEqual(changes(seen), [
    [0, `${OPEN} 64,36 2 false`], [1, `${DARK} 64,36 2 false`], [3, `${LIFTS} 51,42 0 false`], [4, `${LIFTS} 51,42 0 true`], [6, `${OPEN} 51,42 0 true`],
  ], "the fade, the camp and her talk there");
  inTheCamp(v, "undisturbed");
});
for (const [who, last] of [["is taken elsewhere", 12], ["breaks a tablet", 0], ["casts a spell", 0], ["teleports", 12], ["dies", 12]]) {
  test(`Persten's boat lets go of a player who ${who}, on any tick, and plays again`, async (t) => {
    for (let tick = 0; tick <= last; tick++) {
      clear();
      const v = await atTheBoat(t), what = `after tick ${tick}`;
      openPack(v);
      v.ticks(tick);
      leaves(v, who, what);
      assert.equal(ownNpcs(v, SCENE_PERSTEN), 0, `${what}: she is gone`);
      canTrade(v, what);
      toTheBoat(v);
      boardsAgain(v, `${what}, then again`);
    }
  });
}
test("Persten's boat lets go of a player who has lost her talk, on any tick, and the next click plays it again", async (t) => {
  for (let tick = 0; tick <= 14; tick++) {
    clear();
    const v = await atTheBoat(t), what = `after tick ${tick}`;
    openPack(v);
    v.ticks(tick);
    v.player.getPacketSender().sendInterfaceRemoval();
    v.ticks(1);
    if (tick < 8) { // her talk is still to come, and comes
      boardsAgain(v, what);
      continue;
    }
    hasAll(v, what);
    assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
    v.ticks(6);
    assert.ok(!talking(v), `${what}: no talk`);
    assert.equal(ownNpcs(v, SCENE_PERSTEN), 0, `${what}: she is gone`);
    assert.equal(screen(v), OPEN, `${what}: nothing is left over the screen`);
    canTrade(v, what);
    toTheBoat(v, quest(v, "scar-area"));
    boardsAgain(v, `${what}, then again`);
  }
});
for (const [who, last] of [["is taken elsewhere", 3], ["teleports", 0], ["dies", 3]]) {
  test(`the walk back from Persten's boat takes no player who ${who} along, and she waits for them in the camp`, async (t) => {
    for (let tick = 0; tick <= last; tick++) {
      clear();
      const v = await atTheBoat(t), what = `after tick ${tick}`;
      openPack(v);
      v.ticks(9);
      ends(v, "4b6oDl");
      v.ticks(tick);
      leaves(v, who, what);
      assert.equal(ownNpcs(v, SCENE_PERSTEN), 0, `${what}: she is gone`);
      canTrade(v, what);
      const camp = toCamp(v), at = camp.tile(51, 42, 0);
      assert.equal(CAMP_PERSTEN(v), 1, `${what}: she waits, one of her`);
      goTo(v, [at.getX(), at.getY()]);
      v.input(() => v.clickNpc([...v.core.World.getNpcs()].find((npc) => npc?.getId() === v.core.NpcIdentifiers.WIZARD_PERSTEN_5 && npc.getOwner() === v.player), "Talk-to"));
      v.ticks(2);
      inTheCamp(v, what);
    }
  });
}

/** Over the Leviathan's stepping stones, from the click on. */
function hop(v) {
  const lair = v.player.getPrivateArea(), stone = lair.tile(40, 46, 0), from = lair.tile(38, 46, 0);
  goTo(v, [from.getX(), from.getY()]);
  click(v, 49529, [stone.getX(), stone.getY()]);
}
for (const who of ["is taken elsewhere", "dies"]) {
  test(`Persten doesn't row out to a player who ${who} on the stepping stones or under her black, and comes once they hop again`, async (t) => {
    for (let tick = 0; tick <= 5; tick++) {
      clear();
      const v = await visit(t, [3610, 9473], {
        "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true, "scar-leviathan-ready": true, "scar-leviathan-killed": true,
      }), what = `after tick ${tick}`, PERSTEN = 12416;
      v.ticks(1);
      openPack(v);
      hop(v);
      v.ticks(tick);
      LEAVERS[who](v);
      if (who === "dies") v.ticks(1); // the blow comes after that tick's steps
      const came = quest(v, "scar-ship-reached") === true;
      v.ticks(1);
      if (who === "dies") v.until(() => !v.player.isDyingReturn(), 12, `${what}: they respawn`);
      const from = v.trail.length;
      v.ticks(18);
      assert.ok(v.trail.slice(from).every((at) => at[0] < 3300), `${what}: nothing takes them back`);
      hasAll(v, what);
      assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
      assert.equal(quest(v, "scar-ship-reached") === true, came, `${what}: she comes for one who is there`);
      goTo(v, [3610, 9473]);
      v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() }); // by the camp the login puts them into the lair
      v.ticks(1);
      hop(v);
      v.ticks(8);
      assert.equal(quest(v, "scar-ship-reached"), true, `${what}: she is there`);
      assert.equal(ownNpcs(v, PERSTEN), 1, `${what}: one of her`);
    }
  });
}

/** Asgarnia Smith's line in the vault's scene, which waits for a click: what can take it, on each tick from the way in to seven after it. */
const SMITH_LEFT = { "is taken elsewhere": 26, "teleports": 26, "dies": 26, "loses his line": 26 };
for (const [who, last] of Object.entries(SMITH_LEFT)) {
  test(`Asgarnia Smith's scene in the vault lets go of a player who ${who}, on any tick, and the door leads on`, async (t) => {
    let lines = 0;
    for (let tick = 0; tick <= last; tick++) {
      clear();
      const v = await SCENES["Asgarnia Smith in the vault"][0](t), what = `after tick ${tick}`;
      watchOptions(v);
      openPack(v);
      v.ticks(tick);
      if (who === "loses his line") {
        if (!talking(v)) continue; // he hasn't come yet
        lines++;
        v.player.getPacketSender().sendInterfaceRemoval();
        v.ticks(8);
        assert.equal(inCopy(v), VAULT, `${what}: they stay in the vault`);
        assert.equal(quest(v, "vault-scene"), false, `${what}: the scene has ended`);
        assert.equal(ownNpcs(v, SMITH_IN_THE_SCENE), 0, `${what}: its Smith is gone`);
      } else {
        leaves(v, who, what, tick < 2 ? 2 : 1); // under the door's own black the screen comes back at its next step
        assert.equal(ownNpcs(v, SMITH_IN_THE_SCENE), 0, `${what}: he is gone`);
        door(v);
        v.ticks(6);
        assert.equal(inCopy(v), VAULT, `${what}: the door lets them in again`);
        if (quest(v, "vault-scene") === true) {
          v.until(() => talking(v), 30, `${what}: he comes again`);
          assert.equal(ownNpcs(v, SMITH_IN_THE_SCENE), 1, `${what}: one of him`);
          goOn(v);
          v.ticks(8);
          assert.equal(quest(v, "vault-scene"), false, `${what}: the scene has ended`);
        }
      }
      assert.equal(v.optionsHidden, false, `${what}: the options on NPCs`);
      hasAll(v, `${what}, at the end`);
      assert.equal(v.player.getMovementQueue().isMovementBlocked(), false, `${what}: their feet`);
      assert.ok(quest(v, "vault-smith").isRegistered(), `${what}: Smith is there to talk to`);
      canTrade(v, what);
    }
    if (who === "loses his line") assert.ok(lines > 1, `${lines} ticks with his line`);
  });
}

/** The quest's short ways: a click, and the move a tick or two later. */
const STEP = {
  "the winch down to the dungeon": { at: [3383, 3418], stage: 3, begin: (v) => click(v, 48918, [3384, 3418], "Operate"), lands: [3405, 9803, 0], ticks: 1 },
  "the rope back up": { at: [3405, 9803], stage: 3, begin: (v) => click(v, 48919, [3404, 9803], "Climb-up"), lands: [3383, 3418, 0], ticks: 2 },
  "the crevice into the war room": { at: [3411, 9812], stage: 6, begin: (v) => click(v, 49510, [3411, 9811]), lands: null, ticks: 1 },
  "the barricade of the Stranglewood's city": {
    at: [1193, 3400], progress: { "city-entered": true, "vardorvis-progress": 11 }, begin: (v) => click(v, 49492, [1193, 3401]), lands: [1193, 3402, 0], ticks: 2,
  },
  "the Scar's stepping stones": {
    at: [1910, 6430], begin: (v) => v.input(() => scarOf(v).hopStones(v.player, new v.core.Location(1910, 6430, 0), 2, 3, () => { v.then = true; })), lands: [1916, 6430, 0], ticks: 6,
  },
  "the handholds out of the Leviathan's lair": {
    at: [1910, 6430], begin: (v) => v.input(() => scarOf(v).climbHandholds(v.player, new v.core.Location(1912, 6430, 0))), lands: [1912, 6430, 0], ticks: 1,
  },
  "the brain holds into it": {
    at: [1910, 6430], lands: [1912, 6430, 0], ticks: 1,
    begin: (v) => { v.lair = { isDestroyed: () => true }; v.input(() => scarOf(v).useBrainHolds(v.player, v.lair, new v.core.Location(1912, 6430, 0), () => { v.then = true; })); },
    left: (v, what) => assert.equal(v.lair.dt2BrainHoldsUsed, false, `${what}: they can be used again`),
  },
};
const scarOf = (v) => moduleOf(v, "Scar", { has: () => false, setScarVarbit() {}, enterScar() {}, SCAR_VARBIT_SENT: "x", SCAR_SHIP_BURNING: "y" });
for (const [name, { at, stage, progress, begin, lands, ticks, left }] of Object.entries(STEP)) {
  test(`${name}: whoever stays gets across, and nobody who has left`, async (t) => {
    const go = async () => { clear(); const v = await visit(t, at, progress, undefined, stage); goTo(v, at); begin(v); return v; };
    const stayed = await go();
    stayed.ticks(ticks);
    if (lands) assert.deepEqual(stayed.at(), lands, "they are across");
    else assert.ok(!outside(stayed), "they are in it");
    for (const who of ["is taken elsewhere", "dies"]) {
      for (let tick = 0; tick < (who === "dies" ? ticks - 1 : ticks); tick++) { // a blow in the landing's own tick comes after it
        const v = await go(), what = `${who} after tick ${tick}`;
        v.ticks(tick);
        const from = v.trail.length;
        LEAVERS[who](v);
        v.ticks(16);
        const after = v.trail.slice(who === "dies" ? from + 1 : from);
        if (lands) assert.ok(!after.some((place) => place.join() === lands.join()), `${what}: never across`);
        else v.neverInArea(`${what}: never in it`);
        if (who !== "dies") assert.ok(after.every((place) => place.join() === VARROCK.join()), `${what}: they stay there, ${JSON.stringify(after)}`);
        assert.notEqual(v.then, true, `${what}: nor does what comes after it`);
        left?.(v, what);
      }
    }
  });
}

test("the Brain Pillar's dead antibodies strike the player in its room back to the passage, and nobody who has left", async (t) => {
  for (const [who, leave] of [["stays", null], ["is taken elsewhere", elsewhere], ["dies", kill]]) {
    clear();
    const v = await visit(t, [3610, 9473], {
      "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true, "scar-persten-talked": true, "scar-persten-room1-talked": true,
      "scar-persten-room2-talked": true, "scar-maze-three-active": true, "scar-memory-complete": true,
    });
    v.ticks(2);
    const area = quest(v, "scar-maze-three"), passage = area.tile(46, 11, 0), from = area.tile(46, 13, 0);
    goTo(v, [from.getX(), from.getY()]);
    click(v, 49412, [passage.getX(), passage.getY()]);
    v.ticks(2);
    const antibodies = [...v.core.World.getNpcs()].filter((npc) => npc?.__dt2ScarAntibody && npc.getOwner() === v.player);
    assert.equal(antibodies.length, 4, `${who}: four of them`);
    for (const npc of antibodies) v.lethalHit(npc);
    leave?.(v);
    v.hurt = 0;
    const trail = v.trail.length;
    v.ticks(20);
    const back = v.trail.slice(trail).some((at) => at.join() === [from.getX(), from.getY(), 0].join());
    if (!leave) assert.deepEqual([back, v.hurt >= 20], [true, true], "they are struck back");
    else assert.deepEqual([back, who === "dies" || v.hurt === 0], [false, true], `${who}: neither taken back nor struck (${v.hurt})`);
  }
});

// ---- What comes some ticks after a click: not for a player who has left by then, and the quest goes on when they are back ----------
/** The same account at its next login: what the save keeps of the quest, and the pack. */
async function newLogin(t, v) {
  const saved = [...PlayerSave.persistentAttributeKeys].filter((key) => key.startsWith(PREFIX) && v.player.hasAttribute(key));
  const progress = JSON.parse(JSON.stringify(Object.fromEntries(saved.map((key) => [key.slice(PREFIX.length), v.player.getAttribute(key)]))));
  const pack = v.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => ({ item: item.getId(), amount: item.getAmount() }));
  return visit(t, VARROCK.slice(0, 2), progress, pack, stage(v));
}
/** Out by one of the ways, and no talk or box opens from then on, nor does anything move them: sixteen ticks from the landing, or the respawn, one more than the longest wait. */
function leavesInPeace(v, who, what, talks = chatOpen) {
  LEAVERS[who](v);
  let fell = false, out = null;
  for (let i = 0; i < 40 && (out === null || i < out.tick + 16); i++) {
    v.ticks(1);
    assert.ok(!talks(v), `${what}, ${i + 1} ticks on: no talk`);
    fell ||= v.player.isDyingReturn();
    if (!out && (who === "dies" ? fell && !v.player.isDyingReturn() : inVarrock(v))) out = { tick: i, at: v.at() };
  }
  assert.ok(out, `${what}: they are out`);
  assert.deepEqual(v.at(), out.at, `${what}: nothing moves them`);
  assert.deepEqual([talking(v), v.player.getPacketSender().getChatboxGroupId()], [false, -1], `${what}: the chat is theirs`);
}
/** Clicks through a talk until `done`; one of its waits, or no talk, is a tick to wait. */
function hearsOut(v, done, what) {
  for (let i = 0; i < 120 && !done(); i++) {
    const line = v.player.getDialogueManager().getCurrent();
    if (line && !(line instanceof ActionDialogue)) goOn(v);
    else v.ticks(1);
  }
  assert.ok(done(), what);
}
const npcOf = (v, id) => [...v.core.World.getNpcs()].find((npc) => npc?.getId() === id && npc.getOwner() === v.player && npc.getPrivateArea() === v.player.getPrivateArea());
function talkTo(v, id, what) {
  const npc = npcOf(v, id);
  assert.ok(npc, `${what}: ${id} is there`);
  v.input(() => v.clickNpc(npc, "Talk-to"));
  v.until(() => talking(v), 12, `${what}: a talk`);
}
const giveBack = (v, item, amount = 1) => { const id = v.core.ItemIdentifiers[item]; if (!v.player.getInventory().contains(id)) v.player.getInventory().adds(id, amount); };

/** Into the prison again by the captain's door, and to one of its tiles. */
function toPrison(v, at) {
  goTo(v, [2927, 10353]);
  const area = intoPrison(v);
  v.tile = (x, y, z) => area.tile(x - 2872, y - 6336, z);
  v.use = (id, tile, option) => { const at = v.tile(...tile); click(v, id, [at.getX(), at.getY()], option); return v; };
  if (at) { v.player.moveTo(v.tile(...at)); v.ticks(1); }
}
const CREVICE = 49510, BANIKAN = (v) => v.core.NpcIdentifiers.DR_BANIKAN, WAR_ROOM = "Ancient Vault war room (Desert Treasure II)";
function toWarRoom(v) {
  goTo(v, [3410, 9811]);
  click(v, CREVICE, [3411, 9811]);
  v.until(() => inCopy(v) === WAR_ROOM, 8, "the war room");
  v.ticks(3);
}
/** The Ancient Guardian's last blow. */
function guardianFalls(v) {
  const guardian = [...v.core.World.getNpcs()].find((npc) => npc?.__dt2Guardian?.owner === v.player);
  Object.assign(guardian.__dt2Guardian, { shielded: false, bodyHp: 1 });
  v.lethalHit(guardian);
}
async function guardianDead(t) {
  const v = await visit(t, [3410, 9811], {}, undefined, 5);
  toWarRoom(v);
  guardianFalls(v);
  return v;
}
/** Dr Banikan in the war room: his talk to its end, and on to the golem. */
function banikanGoesOn(v, what) {
  toWarRoom(v);
  if (stage(v) === 5) { guardianFalls(v); v.until(() => talking(v), 14, `${what}: he is called down`); }
  else talkTo(v, BANIKAN(v), what);
  hearsOut(v, () => quest(v, "banikan-briefed") === true, `${what}: he has been told`);
  assert.equal(quest(v, "opening-step"), "6:26", `${what}: 26, and 28 with it`);
  assert.equal(ownNpcs(v, BANIKAN(v)), 1, `${what}: one of him`);
  v.ticks(1);
  const golem = atGolem(v);
  golem();
  hearsOut(v, () => quest(v, "golem-inspected") === true, `${what}: on to the golem`);
}
const GOLEM = 49511;
/** By the golem, whose click is returned. */
function atGolem(v) {
  const area = v.player.getPrivateArea(), at = area.tile(22, 19, 0);
  v.player.moveTo(area.tile(22, 16, 0));
  v.ticks(1);
  return () => { click(v, GOLEM, [at.getX(), at.getY()]); v.until(() => talking(v), 8, "the golem answers"); };
}
/** Asks the golem for a name: its record is up. */
function search(v, name, what) {
  atGolem(v)();
  hearsOut(v, () => v.player.getEnteredSyntaxAction() != null, `${what}: the golem asks`);
  v.player.getEnteredSyntaxAction().execute(name);
  hearsOut(v, () => v.player.getInterfaceId() > 0, `${what}: the record`);
}
const GOLEM_ON = { "banikan-briefed": true, "golem-inspected": true, "altar-inspected": true, "totems-charged": true, "totem-mask": 15, "cells-inserted": true, "golem-solved": true };
/** The last of the names looked up, with Dr Banikan about to leave. */
async function banikanLeaves(t) {
  const v = await visit(t, [3410, 9811], { ...GOLEM_ON, "searched-names": 7 }, undefined, 6);
  toWarRoom(v);
  search(v, "whisperer", "the last name");
  v.input(() => v.player.getPacketSender().sendInterfaceRemoval());
  hearsOut(v, () => screen(v) === DARK, "he leaves");
  return v;
}
/** At one of the prison's key chests with its lock just opened. */
const keyChest = (id, chest, progress, answer) => async (t) => {
  const v = await inPrison(t, chest, { "sucellus-prison-progress": progress });
  v.use(id, chest);
  v.until(() => v.player.getEnteredAmountAction() != null, 6, "the lock");
  v.input(() => v.player.getEnteredAmountAction().execute(answer));
  assert.equal(quest(v, "sucellus-prison-progress"), progress + 2, "it opens");
  return v;
};
/** Back at that chest, for a key a death has dropped, and through the gate it opens. */
const keyGate = (key, chestId, chest, id, gate, progress) => (v, what) => {
  toPrison(v, chest);
  if (!held(v, key)) {
    v.use(chestId, chest);
    v.until(() => held(v, key) === 1, 6, `${what}: the key is still in the chest`);
  }
  v.player.moveTo(v.tile(gate[0] + 1, gate[1], 2));
  v.ticks(1);
  v.use(id, gate);
  v.until(() => quest(v, "sucellus-prison-progress") === progress, 6, `${what}: through the gate`);
};
/**
 * In the Shadow Realm of Lassar, by a lock with its key: the way in is the rope's and the puddle's. The shadow blocker stands in its place
 * by the pub's door, whose lock takes 36 ticks: the realm and its souls may take a player's whole sanity in that time.
 */
const SHADOW = { rope: true, ropeTied: true, entered: true, cameTo: true, inShadow: true, placed: { "2641,6428": 28367 } };
const shadowLock = (at, key, use) => async (t) => {
  const v = await visit(t, at, { lassar: SHADOW }, [{ item: VARROCK_TELEPORT, amount: 2 }]);
  giveBack(v, key);
  v.ticks(2); // the realm's own chests come up
  use(v);
  return v;
};
/** Back at it, with the key a death has dropped, the full sanity that the climb down the rope gives, and the blocker in its place. */
const shadowAgain = (at, key, use, flag) => (v, what) => {
  goTo(v, at);
  assert.notEqual(quest(v, "lassar")[flag], true, `${what}: still locked`);
  v.player.setAttribute(PREFIX + "lassar", { ...quest(v, "lassar"), inShadow: true, sanity: 100, placed: SHADOW.placed });
  giveBack(v, key);
  v.ticks(2);
  use(v);
  v.until(() => quest(v, "lassar")[flag] === true, 40, `${what}: unlocked`);
  assert.equal(held(v, key), 0, `${what}: with its key`);
};
const RED_CHEST = [[2391, 6405], "SHADOW_KEY_4", (v) => click(v, 48232, [2392, 6405])];
/** The pub's double door. Whoever was here before has left it open: it is closed first, as somebody would for whom it is unlocked. */
function usePubDoor(v) {
  const leaf = [2383, 2384, 2385, 2386].flatMap((x) => [6426, 6427, 6428, 6429].flatMap((y) => v.core.ObjectManager.objectsAt(new v.core.Location(x, y, 0))))
    .find((object) => v.core.ObjectDefinition.forId(object.getId())?.getInteractions()?.includes("Close"));
  if (leaf) {
    const at = leaf.getLocation(), state = quest(v, "lassar");
    v.player.setAttribute(PREFIX + "lassar", { ...state, pubOpened: true });
    click(v, leaf.getId(), [at.getX(), at.getY()], "Close");
    v.ticks(4);
    v.player.setAttribute(PREFIX + "lassar", state);
    goTo(v, [2385, 6427]);
  }
  click(v, 48289, [2385, 6427]);
}
const PUB_DOOR = [[2385, 6427], "SHADOW_KEY_2", usePubDoor];
const upTo = (last) => Array.from({ length: last + 1 }, (_, i) => i);
/**
 * How each begins, with `opens` as the tick its talk or box opens on for one who stays; the ticks to leave it on by each way, for all
 * of them up to that one if none are named; and how it goes on when they are back, to the next step of the quest.
 */
const LATER = {
  "the Assassin's word at the cell's door": {
    // The escape's own move is on the third tick: nobody teleports on that one.
    begin: atEscape, opens: 6, who: { "is taken elsewhere": upTo(5), "breaks a tablet": [0, 1, 3, 4], "casts a spell": [0, 1, 3, 4], "dies": upTo(4) },
    again(v, what) {
      toPrison(v);
      if (!quest(v, "sucellus-cell-escaped")) return assert.equal(quest(v, "sucellus-cell-entered"), false, `${what}: the guard waits for them`);
      const door = v.tile(2921, 6375, 2);
      if (v.at()[0] > door.getX()) { // the escape had them inside it yet
        v.use(49120, [2921, 6375, 2], "Open");
        v.until(() => v.at()[0] <= door.getX(), 6, `${what}: out by the cell's door`);
        v.ticks(1);
      }
      talkTo(v, v.core.NpcIdentifiers.ASSASSIN_7, what);
      hearsOut(v, () => quest(v, "sucellus-prison-progress") === 22, `${what}: all he has to say`);
      v.ticks(1);
      assert.equal(held(v, "LOCKPICK_4"), 1, `${what}: his lockpick`);
    },
  },
  "the call for Dr Banikan": { begin: guardianDead, opens: 11, again: banikanGoesOn },
  "Dr Banikan's arrival": {
    async begin(t) { const v = await guardianDead(t); v.until(() => talking(v), 14, "the call"); goOn(v); return v; }, opens: 4, again: banikanGoesOn,
  },
  "Dr Banikan's departure": {
    begin: banikanLeaves, opens: 3,
    again(v, what) {
      toWarRoom(v);
      assert.equal(ownNpcs(v, BANIKAN(v)), 0, `${what}: he is gone`);
      atGolem(v)();
      hearsOut(v, () => stage(v) === CHAPTERS_STAGE, `${what}: what he has looked for, and the chapters`);
      v.until(() => v.player.getInterfaceId() > 0, 3, `${what}: its record`);
    },
  },
  "the golem's question": {
    async begin(t) {
      const v = await visit(t, [3410, 9811], GOLEM_ON, undefined, 6);
      toWarRoom(v);
      return says(v, "cI7y6E");
    },
    opens: 1, open: (v) => v.player.getEnteredSyntaxAction() != null,
    again(v, what) { toWarRoom(v); search(v, "vardorvis", what); },
  },
  "the Frostenhorn's record": {
    async begin(t) {
      const v = await visit(t, [3410, 9811], { ...GOLEM_ON, "searched-names": 15, "banikan-left": true }, undefined, 6);
      toWarRoom(v);
      return says(v, "-HvgV3");
    },
    opens: 1, open: (v) => v.player.getInterfaceId() > 0,
    again(v, what) {
      assert.equal(stage(v), CHAPTERS_STAGE, `${what}: the chapters are open`);
      toWarRoom(v);
      search(v, "frostenhorn", what);
    },
  },
  ...Object.fromEntries([["Sliske's leave", 1, 15], ["Enakhra's leave", 2, 3]].map(([name, waits, opens]) => [name, {
    async begin(t) {
      const v = await endOfTheWights(t);
      v.ticks(5);
      for (let n = 0; n < waits; n++) {
        if (n) v.ticks(15);
        hearsOut(v, () => holding(v), "a wait");
      }
      return v;
    },
    opens,
    again(v, what) { backToSmith(v, what); v.until(() => talking(v), 6, `${what}: he talks`); mahjarratLeave(v, what); },
  }])),
  "the rocks before the vault": {
    async begin(t) {
      const v = await visit(t, [3411, 9813], {}, [{ item: VARROCK_TELEPORT, amount: 2 }, { item: "Bronze pickaxe", amount: 1 }], 4);
      click(v, CREVICE, [3411, 9811]);
      return v;
    },
    opens: 4,
    again(v, what) {
      assert.equal(stage(v), 4, `${what}: the rocks are still there`);
      giveBack(v, "BRONZE_PICKAXE");
      goTo(v, [3411, 9813]);
      click(v, CREVICE, [3411, 9811]);
      v.until(() => stage(v) === 5 && talking(v), 8, `${what}: cleared`);
      toWarRoom(v);
    },
  },
  "the herb for Kasonde": {
    async begin(t) {
      const v = await visit(t, [1153, 3442], { "vardorvis-progress": 11, "city-entered": true, "stranglewood-berries-taken": true },
        [{ item: VARROCK_TELEPORT, amount: 2 }, { item: "Argian berries", amount: 1 }]);
      click(v, 49494, [1153, 3443]);
      return v;
    },
    opens: 2,
    again(v, what) {
      assert.equal(held(v, "KORBAL_HERB"), 0, `${what}: it is still there`);
      giveBack(v, "ARGIAN_BERRIES");
      goTo(v, [1153, 3442]);
      click(v, 49494, [1153, 3443]);
      v.until(() => held(v, "KORBAL_HERB") === 1, 5, `${what}: picked`);
      assert.equal(quest(v, "vardorvis-progress"), 12, `${what}: both of them`);
    },
  },
  "the red chest in the Shadow Realm": { begin: shadowLock(...RED_CHEST), opens: 4, again: shadowAgain(...RED_CHEST, "redKeyUsed") },
  "the pub's door in the Shadow Realm": {
    begin: shadowLock(...PUB_DOOR), opens: 36, who: { "is taken elsewhere": [0, 18, 35], "teleports": [0, 18, 33, 34], "dies": [0, 18, 33, 34] },
    again: shadowAgain(...PUB_DOOR, "pubOpened"),
  },
  "the sapphire key's chest": { begin: keyChest(49111, [2980, 6346, 2], 24, 214013), opens: 1, again: keyGate("SAPPHIRE_KEY_3", 49111, [2980, 6346, 2], 49122, [2912, 6418, 2], 28) },
  "the ruby key's chest": {
    begin: keyChest(49113, [2968, 6414, 2], 34, 4366), opens: 1,
    again(v, what) {
      keyGate("RUBY_KEY_3", 49113, [2968, 6414, 2], 49126, [2900, 6354, 2], 38)(v, what);
      assert.equal(ownNpcs(v, v.core.NpcIdentifiers.ASSASSIN_7), 1, `${what}: the Assassin`);
    },
  },
};
for (const [name, { begin, opens, open = chatOpen, who: leavers, again }] of Object.entries(LATER)) {
  test(`${name}: on the same tick for a player who stays`, async (t) => {
    const v = await begin(t);
    for (let tick = 1; tick <= opens; tick++) {
      v.ticks(1);
      assert.equal(open(v), tick === opens, `tick ${tick}`);
    }
  });
  for (const [who, ticks] of Object.entries(leavers ?? { "is taken elsewhere": upTo(opens - 1), "teleports": upTo(opens - 2), "dies": upTo(opens - 2) })) {
    if (ticks.length === 0) continue;
    test(`${name}: not for a player who ${who}, on any tick, and the quest goes on when they are back, or at their next login`, async (t) => {
      for (const tick of ticks) {
        for (const relog of [false, true]) {
          clear();
          let v = await begin(t);
          const what = `after tick ${tick}${relog ? ", at the next login" : ""}`;
          v.ticks(tick);
          leavesInPeace(v, who, what);
          assert.ok(!open(v) && !(v.player.getInterfaceId() > 0), `${what}: nothing else opens`);
          if (relog) v = await newLogin(t, v);
          again(v, what);
        }
      }
    });
  }
}

// ---- The Ancient Guardian's bar goes with a player who leaves its room ----------
/** Whether a boss's bar is up, whose it is, and the hitpoints and maximum on it. */
const bar = (v) => [varbit(v, BOSS_BAR), v.player.getPacketSender().getVarp(1683), varbit(v, 6099), varbit(v, 6100)];
const SHIELD = 12337, BODY = 12336, NO_BAR = [0, -1, 0, 0];
const guardians = (v) => [...v.core.World.getNpcs()].filter((npc) => npc?.__dt2Guardian?.owner === v.player);
/** The player's own melee hit on the Guardian, which lands `delay` ticks on. */
const swing = (v, damage, delay = 0) => v.core.CombatFactory.addPendingHit(new v.core.PendingHit(v.player, guardians(v)[0], v.core.CombatFactory.MELEE_COMBAT,
  { damage, delay, rollAccuracy: false, experience: false }));
function strike(v, damage, shown) {
  swing(v, damage);
  v.until(() => String(bar(v)) === String(shown), 3, `the bar at ${shown}`);
}
const breakShield = (v) => strike(v, 100, [1, BODY, 200, 200]);
const BAR = {
  "with its shield up": { fight: (v) => strike(v, 40, [1, SHIELD, 60, 100]), last: 4 },
  "with its shield broken": { fight(v) { breakShield(v); strike(v, 50, [1, BODY, 150, 200]); }, last: 4 },
  "after its last blow": { fight(v) { breakShield(v); swing(v, 200); v.until(() => guardians(v)[0].getHitpoints() === 0, 3, "its last blow"); }, last: 9 },
};
async function guardianFight(t, fight) {
  const v = await visit(t, [3410, 9811], {}, undefined, 5);
  toWarRoom(v);
  assert.deepEqual(bar(v), [1, SHIELD, 100, 100], "the bar is up");
  fight(v);
  return v;
}
for (const [when, { fight, last }] of Object.entries(BAR)) {
  test(`the Ancient Guardian's bar stays for a player who stays, ${when}`, async (t) => {
    const v = await guardianFight(t, fight), shown = bar(v);
    for (let tick = 1; tick <= last; tick++) { v.ticks(1); assert.deepEqual(bar(v), shown, `tick ${tick}`); }
    if (last === 4) return;
    v.until(() => talking(v), 6, "the call");
    assert.deepEqual(bar(v), shown, "still up with the call");
    hearsOut(v, () => holding(v), "Dr Banikan comes");
    assert.deepEqual(bar(v), NO_BAR, "and goes as he comes");
  });
  for (const who of ["is taken elsewhere", "breaks a tablet", "casts a spell", "dies"]) {
    test(`the Ancient Guardian's bar goes with a player who ${who} ${when}, on any tick, and comes back only with the Guardian`, async (t) => {
      for (const tick of upTo(last)) {
        clear();
        const v = await guardianFight(t, fight), what = `after tick ${tick}`;
        v.ticks(tick);
        LEAVERS[who](v);
        v.until(() => outside(v), 14, `${what}: out`);
        for (let i = 0; i < 12; i++) { assert.deepEqual(bar(v), NO_BAR, `${what}: gone, ${i} ticks on`); v.ticks(1); }
        assert.equal(stage(v), last === 9 ? 6 : 5, `${what}: what they have done counts`);
        toWarRoom(v);
        if (stage(v) === 6) {
          assert.deepEqual([bar(v), guardians(v).length, ownNpcs(v, BANIKAN(v))], [NO_BAR, 0, 1], `${what}: Dr Banikan waits there, and no bar`);
          continue;
        }
        assert.deepEqual([bar(v), guardians(v).length], [[1, SHIELD, 100, 100], 1], `${what}: the Guardian is there again, with its bar`);
        strike(v, 40, [1, SHIELD, 60, 100]);
      }
    });
  }
}
test("the Ancient Guardian's bar goes with a player who climbs out of its room, and no other boss's does", async (t) => {
  const v = await guardianFight(t, BAR["after its last blow"].fight), rubble = v.player.getPrivateArea().tile(23, 1, 0);
  v.until(() => talking(v), 14, "the call");
  click(v, 48924, [rubble.getX(), rubble.getY()]);
  v.until(() => outside(v), 8, "out by the rubble");
  assert.deepEqual(bar(v), NO_BAR);
  toWarRoom(v);
  v.PM.emitCustomEvent("boss-hud:show", { player: v.player, npcId: 12167, current: 30, maximum: 40 });
  elsewhere(v);
  v.until(() => outside(v), 3, "out");
  assert.deepEqual(bar(v), [1, 12167, 30, 40], "another boss's stays");
});
test("the Ancient Guardian's bar isn't written again by a blow that was under way as the player left", async (t) => {
  for (const who of ["is taken elsewhere", "breaks a tablet", "casts a spell", "dies"]) {
    for (const delay of upTo(6)) {
      clear();
      const v = await guardianFight(t, () => {}), what = `${who} with a blow ${delay} ticks away`;
      swing(v, 100, delay); // it breaks the shield, and the bar would turn into the body's
      LEAVERS[who](v);
      v.until(() => outside(v), 14, `${what}: out`);
      for (let i = 0; i < 12; i++) { assert.deepEqual(bar(v), NO_BAR, `${what}: gone, ${i} ticks on`); v.ticks(1); }
    }
  }
});

const MEDALLION_GATE = 49140, WEST_ROOM = [3023, 6425, 0];
/** In the asylum with the Duke dead, by the gate to his medallion's room with its key. */
async function atMedallionGate(t, from) {
  const v = await inPrison(t, from, { "sucellus-defeated": true, "sucellus-prison-complete": true, "sucellus-prison-progress": 60 });
  v.player.getInventory().adds(v.core.ItemIdentifiers.ODD_KEY, 1);
  return v;
}
const on = (v, tile) => { const at = v.tile(...tile); return [at.getX(), at.getY(), at.getZ()]; };
const gateOpen = (v, area) => !v.core.MapObjects.getObjectsAt(area.tile(WEST_ROOM[0] - 2872, WEST_ROOM[1] - 6336, 0), area).some((object) => object.getId() === MEDALLION_GATE);
for (const [side, from, to, opens] of [["east", [3024, 6425, 0], WEST_ROOM, 3], ["west", WEST_ROOM, [3024, 6425, 0], 3]]) {
  test(`the gate to the medallion's room walks a player who stays through it, from the ${side}`, async (t) => {
    const v = await atMedallionGate(t, from), area = v.player.getPrivateArea();
    v.use(MEDALLION_GATE, WEST_ROOM);
    for (let tick = 1; tick <= opens; tick++) {
      assert.deepEqual([gateOpen(v, area), v.at()], [false, on(v, from)], `tick ${tick}`);
      v.ticks(1);
    }
    assert.equal(gateOpen(v, area), true, "it opens");
    assert.deepEqual(v.at(), on(v, to), "they are through");
  });
  for (const [who, ticks] of Object.entries({ "is taken elsewhere": upTo(4), "breaks a tablet": upTo(1), "casts a spell": upTo(1), "dies": upTo(1) })) {
    test(`the gate to the medallion's room, clicked from the ${side}, walks no player who ${who}, on any tick, and opens for them when they are back, or at their next login`, async (t) => {
      for (const tick of ticks) {
        for (const relog of [false, true]) {
          clear();
          let v = await atMedallionGate(t, from);
          const what = `after tick ${tick}${relog ? ", at the next login" : ""}`, area = v.player.getPrivateArea();
          v.use(MEDALLION_GATE, WEST_ROOM);
          v.ticks(tick);
          const opened = gateOpen(v, area);
          LEAVERS[who](v);
          v.until(() => (who === "dies" ? v.player.isDyingReturn() : inVarrock(v)), 8, `${what}: they are out`);
          assert.equal(opened, tick >= opens, `${what}: the gate`);
          if (who === "dies") v.until(() => !v.player.isDyingReturn(), 12, `${what}: they respawn`);
          const landed = v.at();
          for (let i = 0; i < 12; i++) {
            v.ticks(1);
            assert.deepEqual(v.at(), landed, `${what}, ${i + 1} ticks on: not a step`);
          }
          if (relog) v = await newLogin(t, v);
          toPrison(v, from);
          assert.equal(held(v, "ODD_KEY"), 0, `${what}: the key is used`);
          v.use(MEDALLION_GATE, WEST_ROOM);
          v.ticks(3);
          assert.deepEqual(v.at(), on(v, to), `${what}: through, without a key`);
          v.player.moveTo(v.tile(3021, 6426, 0));
          v.ticks(2);
          talkTo(v, 12414, what);
        }
      }
    });
  }
}
