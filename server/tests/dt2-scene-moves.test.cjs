// Run after `yarn build`: node --test tests/dt2-scene-moves.test.cjs
// Desert Treasure II: the scenes that end by moving the player (the boat to the Stranglewood and the ways in there, the way into Ghorrock Prison, the
// guard's ambush, the escape from the cell, the Scar's rift and its memory room) belong to where the player was when they began.
// A player who teleports out or dies meanwhile isn't moved by them any more; one who stays gets all of it.
// Every plugin is loaded and the world ticks; the clicks are the player's own. Supplied, not played: the account, its quest
// progress and where it stands.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const BOAT = 49491, PRISON_DOOR = 49513, VARROCK_TELEPORT = 8007;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

async function visit(t, at, progress = {}, inventory = [{ item: VARROCK_TELEPORT, amount: 2 }]) {
  const v = await bossVisit(t, { at, quests: { all: "complete", [QUEST]: CHAPTERS_STAGE }, inventory });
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
  v.PM.emitCustomEvent("npc-dialogue:line", line);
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
  v.PM.emitCustomEvent("npc-dialogue:line", line);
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
  v.ticks(14);
  assert.deepEqual(v.at(), KETLA);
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

/** Each scene with the tick by which its own black is up. */
const BLACKS = {
  "the guard's ambush": [atAmbush, 1],
  "the escape from the cell": [atEscape, 1],
  "the Scar's memory room": [async (t) => { const v = await visit(t, [1913, 6426], {}); memoryRoom(v); return v; }, 1],
  "the Scar's burning ship": [async (t) => { const v = await visit(t, [1913, 6426], {}); burnShip(v); return v; }, 3],
  "the neuron room's knockout": [async (t) => { const v = await atNeuron(t); neuronRoom(v); return v; }, 3],
  "the hideout": [(t) => goIn(t, WAYS_IN["the hideout"]), 1],
  "the temple": [(t) => goIn(t, WAYS_IN["the temple"]), 1],
  "the Whisperer's wake-up": [(t) => atCathedral(t, ...WAKE), 2],
};
for (const [scene, [begin, black]] of Object.entries(BLACKS)) {
  test(`${scene}: its own black lifts for a player who has left it`, async (t) => {
    const v = await begin(t);
    v.ticks(black);
    const sender = v.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender), fades = [];
    sender.mountSubInterface = (...args) => { if (args[0] === OVERLAY) fades.push(args[3].postScripts[0].args[1] === 0 ? "opens" : "closes"); return mount(...args); };
    v.player.moveTo(new v.core.Location(3213, 3424, 0));
    v.ticks(14);
    assert.deepEqual([fades, sender.getSubInterfaceAt(OVERLAY)], [["opens"], undefined]);
  });
  test(`${scene}: another fade over a player who has left it stays until its owner closes it`, async (t) => {
    const v = await begin(t);
    v.ticks(black);
    const sender = v.player.getPacketSender(), over = () => sender.getSubInterfaceAt(OVERLAY);
    assert.equal(over()?.groupId, 174, "the scene's own black");
    v.player.moveTo(new v.core.Location(3213, 3424, 0));
    const theirs = sender.mountSubInterface(OVERLAY, 174, 1, { postScripts: [{ scriptId: 948, args: [0, 255, 0, 0, 50] }] });
    for (let tick = 1; tick <= 14; tick++) {
      v.ticks(1);
      assert.equal(over(), theirs, `${tick} ticks on`);
    }
  });
}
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

const PUDDLE = 48199;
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