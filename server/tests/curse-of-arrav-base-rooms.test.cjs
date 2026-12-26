// From server/, after `yarn build`: node --test tests/curse-of-arrav-base-rooms.test.cjs
//
// The Curse of Arrav, inside Zemouregal's Base: the sewer and its generators, the storage room, the vault's code panel
// and the pipe over the fire traps (plugins/quests/coa). Every plugin, the real map, real packets and World.process.
//
// Source: RSProx capture 20261225T122747-4522a0d (rev 243), ticks 10812-11122; the panel's letters also from Quest
// Helper's MetalDoorSolver.java.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Base = require("../plugins/quests/coa/Base.CurseOfArrav")._test;
const Panel = require("../plugins/quests/coa/VaultPanel.CurseOfArrav")._test;

const DONE = ["defender_of_varrock", "troll_romance"];
const VARBIT_COA = 11479;
const CODE = "curse-of-arrav:code", SEWER = "curse-of-arrav:sewer-crossed";
const BOOTS = 7159, CODE_KEY = 30316, STRIPS = 30317, NOTES = 30319, GRAPPLE = 9419, CROSSBOW = 9185;
const KITCHEN_PIPE = [50523, [3609, 4598]], SEWER_PIPE = [50525, [3741, 4573]], CORRIDOR_PIPE = [50526, [3606, 4579]];
const DOORS = [50517, [3612, 4582]], WEST_PIPE = [50542, [3615, 4583]], EAST_PIPE = [50543, [3621, 4583]];
const CHEST = [50530, [3609, 4565]], LOCKPICK = 1523;
const CONFUSING = "This all looks very confusing. You feel like you might be missing something here.";

before(async () => {
  await h.setup([[3560, 4552], [3609, 4599], [3609, 4572], [3625, 4582], [3741, 4592], [3741, 4560], [3341, 3516]], { definitions: true });
  h.key = "curse_of_arrav";
  h.tick = function tick(f) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
    const line = h.shown(f), last = f.said.at(-1);
    if (line && last?.text !== line.text) f.said.push({ tick: f.tick, ...line });
  };
});
after(() => h.teardown());

const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const texts = (f) => f.messages.map((m) => m.text);
const coa = (f) => f.player.getPacketSender().getVarbit(VARBIT_COA);
const click = (f, [id, [x, y]]) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const random = (t, value) => t.mock.method(Math, "random", () => value);
const wear = (f, slot, id) => f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));

function actor(t, { stage = 46, at, items = [], attributes = {} }) {
  const f = h.actor(t, { at: [...at, 0], stage, items, done: DONE, attributes });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 80);
  f.player.setHitpoints(80);
  f.hits = [];
  const addTickHit = f.player.addTickHit.bind(f.player);
  f.player.addTickHit = (hit) => { f.hits.push(hit.getDamage()); addTickHit(hit); };
  return f;
}

function relog(f) {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
}

// ------------------------------------------------------------------ the sewer

test("the pipes fade the player to their other end three ticks on, and the far one crosses the sewer", async (t) => {
  random(t, 0.99); // no discharge
  const f = actor(t, { at: [3609, 4599] });
  assert.equal(coa(f), 46);
  await click(f, KITCHEN_PIPE);
  assert.deepEqual(where(f), [3609, 4599]);
  h.ticks(f, 2);
  assert.deepEqual(where(f), [3609, 4599], "the screen is still going dark");
  h.ticks(f, 1);
  assert.deepEqual(where(f), [3741, 4592]);
  assert.equal(coa(f), 46, "the sewer is not crossed yet");
  h.ticks(f, 2);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);

  f.player.moveTo(new h.core.Location(3740, 4573, 0));
  h.ticks(f, 1);
  await click(f, SEWER_PIPE);
  h.ticks(f, 5);
  assert.deepEqual(where(f), [3607, 4579], "out by the vault's corridor");
  assert.deepEqual([h.stage(f), coa(f)], [46, 48]);
  relog(f);
  assert.equal(coa(f), 48, "and still after a relog");

  await click(f, CORRIDOR_PIPE);
  h.ticks(f, 6);
  assert.deepEqual(where(f), [3740, 4573], "and back the same way");
});

test("a player with insulated boots walks the sewer unharmed whatever fires; without them the first discharge sends them back", async (t) => {
  random(t, 0); // every generator in reach fires
  const safe = actor(t, { at: [3741, 4592] });
  wear(safe, h.core.Equipment.FEET_SLOT, BOOTS);
  h.ticks(safe, 2);
  await h.dispatch(safe, { type: "move", worldX: 3741, worldY: 4586, modifierFlags: 0 });
  h.ticks(safe, 8);
  assert.deepEqual(where(safe), [3741, 4586]);
  assert.deepEqual(safe.hits, []);

  const f = actor(t, { at: [3741, 4592] });
  h.ticks(f, 6);
  assert.deepEqual([where(f), f.hits], [[3741, 4592], []], "out of the first generator's reach");
  f.player.moveTo(new h.core.Location(3741, 4587, 0));
  h.ticks(f, 6);
  assert.deepEqual(where(f), [3609, 4599], "in the kitchen again");
  assert.deepEqual(f.hits, [13], "a tenth of 80 and 5");
  assert.equal(texts(f).filter((text) => text === "The energy surges in the area force you to flee...").length, 1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([h.stage(f), coa(f)], [46, 46]);
});

test("the shock never kills, and a logout or a teleport in the middle of it leaves nobody held", async (t) => {
  random(t, 0);
  const weak = actor(t, { at: [3741, 4592] });
  weak.player.setHitpoints(3);
  h.ticks(weak, 2);
  weak.player.moveTo(new h.core.Location(3741, 4587, 0));
  h.ticks(weak, 6);
  assert.deepEqual([weak.player.getHitpoints(), where(weak)], [1, [3609, 4599]]);

  const gone = actor(t, { at: [3609, 4599] });
  await click(gone, KITCHEN_PIPE);
  gone.player.moveTo(new h.core.Location(3341, 3514, 0));
  h.ticks(gone, 6);
  assert.deepEqual(where(gone), [3341, 3514], "the pipe does not fetch them");
  assert.equal(gone.player.getMovementQueue().isMovementBlocked(), false);
});

test("nobody without the quest gets through the pipe, and a finished player does", async (t) => {
  random(t, 0.99);
  const outsider = actor(t, { stage: 0, at: [3609, 4599] });
  await click(outsider, KITCHEN_PIPE);
  h.ticks(outsider, 6);
  assert.deepEqual(where(outsider), [3609, 4599]);
  const finished = actor(t, { stage: 58, at: [3609, 4599] });
  await click(finished, KITCHEN_PIPE);
  h.ticks(finished, 6);
  assert.deepEqual([where(finished), coa(finished)], [[3741, 4592], 60]);
});

test("the sewer's generators stand where the capture has them", () => {
  const at = [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === 14134).map((npc) => [npc.getLocation().getX(), npc.getLocation().getY()]);
  assert.deepEqual(at.sort(), [...Base.GENERATORS].sort());
});

// ------------------------------------------------------------------ the storage room

test("the chest takes three ticks to pick, can fail, and gives one code key", async (t) => {
  const roll = random(t, 0.5);
  const f = actor(t, { at: [3609, 4567] });
  const chest = [50530, [3609, 4565]];
  await click(f, chest);
  h.ticks(f, 6);
  assert.deepEqual(texts(f).slice(-2), ["You attempt to pick the lock on the chest...", "You fail to pick the lock on the chest."]);
  assert.deepEqual([has(f, CODE_KEY), h.stage(f)], [0, 46]);

  roll.mock.mockImplementation(() => 0.49);
  await h.clickObject(f, ...chest);
  assert.equal(h.shown(f)?.text, "You unlock the chest and find a code key inside.");
  assert.deepEqual([has(f, CODE_KEY), h.stage(f), coa(f)], [1, 47, 50]);
  await h.continueLine(f);
  h.ticks(f, 3);
  await click(f, chest);
  h.ticks(f, 6);
  assert.equal(has(f, CODE_KEY), 1, "one key at a time");

  const full = actor(t, { at: [3609, 4567], items: Array(28).fill(385) });
  await click(full, chest);
  h.ticks(full, 7);
  assert.match(texts(full).at(-1), /find a code key inside, but you don't have enough room to take it/);
  assert.deepEqual([has(full, CODE_KEY), h.stage(full)], [0, 46]);
});

test("a lockpick in the pack opens the chest whatever the roll", async (t) => {
  random(t, 0.99);
  const f = actor(t, { at: [3609, 4567], items: [LOCKPICK] });
  await h.clickObject(f, ...CHEST);
  assert.equal(h.shown(f)?.text, "You unlock the chest and find a code key inside.");
  assert.deepEqual([has(f, CODE_KEY), has(f, LOCKPICK), h.stage(f)], [1, 1, 47]);
  h.ticks(f, 3); // the lid closes for the next test
});

test("the chest gives nothing to somebody who leaves it, on whichever tick, and the click that would walk them off waits", async (t) => {
  random(t, 0);
  const picking = async () => {
    const f = actor(t, { at: [3609, 4566] });
    await click(f, CHEST);
    for (let i = 0; i < 5 && !texts(f).includes("You attempt to pick the lock on the chest..."); i++) h.ticks(f, 1);
    assert.equal(texts(f).at(-1), "You attempt to pick the lock on the chest...");
    return f;
  };
  for (const [name, leave] of [
    ["relocated", (f) => f.player.moveTo(new h.core.Location(3341, 3514, 0))],
    ["relocated and back", (f) => { const at = f.player.getLocation().clone(); f.player.moveTo(new h.core.Location(3341, 3514, 0)); f.player.moveTo(at); }],
    ["dead", (f) => f.player.setHitpoints(0)],
  ]) {
    for (let after = 0; after < 4; after++) {
      const f = await picking();
      h.ticks(f, after);
      leave(f);
      h.ticks(f, 2);
      if (name === "dead") f.player.setHitpoints(80);
      h.ticks(f, 4);
      assert.deepEqual([h.shown(f)?.text, has(f, CODE_KEY), h.stage(f)], [undefined, 0, 46], `${name} after ${after}`);
      if (name !== "dead") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${name} after ${after}`);
    }
  }

  const walker = await picking();
  h.ticks(walker, 3); // the lid is opening
  const at = where(walker);
  await h.dispatch(walker, { type: "move", worldX: 3609, worldY: 4569, modifierFlags: 0 });
  h.ticks(walker, 1);
  assert.deepEqual([where(walker), h.shown(walker)?.text], [at, "You unlock the chest and find a code key inside."]);
});

test("the two tables give the decoder strips and the other half of the Mahjarrat notes", async (t) => {
  const f = actor(t, { at: [3609, 4568] });
  for (const [table, item] of [[[50533, [3607, 4567]], STRIPS], [[50534, [3612, 4567]], NOTES]]) {
    for (let i = 0; i < 2; i++) {
      await h.clickObject(f, ...table);
      while (h.shown(f)) await h.continueLine(f);
      h.ticks(f, 2);
    }
    assert.equal(has(f, item), 1);
  }
});

// ------------------------------------------------------------------ the code panel

const press = async (f, component, times = 1) => {
  for (let i = 0; i < times; i++) {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (Panel.GROUP << 16) | component, groupId: Panel.GROUP, childId: component, slot: -1, buttonNum: 1 }]);
  }
};
/** Turns the dial to each digit the shorter way and enters it. */
async function enter(f, digits, from = 0) {
  let dial = from;
  for (const digit of digits) {
    const up = (digit - dial + 10) % 10;
    if (up <= 5) await press(f, Panel.COMPONENT.UP, up);
    else await press(f, Panel.COMPONENT.DOWN, 10 - up);
    await press(f, Panel.COMPONENT.ENTER);
    dial = digit;
  }
  return dial;
}
const atPanel = (f) => f.player.getInterfaceId() === Panel.GROUP;

test("the recorded key EHBI has the recorded code 6309, and every letter has a digit in each place", () => {
  assert.equal(Panel.doorCode("EHBI").join(""), "6309");
  for (const letter of "ABCDEFGHI") {
    const digits = Panel.doorCode(letter.repeat(4));
    assert.ok(digits.length === 4 && digits.every((digit) => Number.isInteger(digit) && digit >= 0 && digit <= 9), letter);
  }
});

test("any key's code opens the doors, uses the key up and lets the player through", async (t) => {
  for (const letters of ["EHBI", "DAFE", "GGGG", "ICAH"]) {
    const f = actor(t, { stage: 47, at: [3611, 4582], items: [CODE_KEY, STRIPS], attributes: { [CODE]: letters } });
    await click(f, DOORS);
    h.ticks(f, 1);
    assert.ok(atPanel(f), "the panel is up");
    assert.ok(!texts(f).includes(CONFUSING));
    assert.ok(where(f)[0] <= 3612, "and the doors are shut");
    await enter(f, Panel.doorCode(letters));
    assert.equal(h.stage(f), 47, "a tick later");
    h.ticks(f, 1);
    assert.ok(texts(f).includes("You hear the door unlatching."));
    assert.deepEqual([atPanel(f), has(f, CODE_KEY), h.stage(f), coa(f)], [false, 0, 48, 52], letters);
    await click(f, DOORS);
    h.ticks(f, 8);
    assert.equal(where(f)[0], 3613, "through the doors");
    await click(f, DOORS);
    h.ticks(f, 8);
    assert.equal(where(f)[0], 3612, "and out again");
  }
});

test("a wrong code can be taken back, the strips only show the way, and closing the panel starts it over", async (t) => {
  const f = actor(t, { stage: 47, at: [3611, 4582], items: [CODE_KEY], attributes: { [CODE]: "EHBI" } });
  await click(f, DOORS);
  h.ticks(f, 1);
  assert.ok(atPanel(f) && texts(f).includes(CONFUSING), "without the strips");
  const dial = await enter(f, [6, 3, 0, 8]);
  await press(f, Panel.COMPONENT.ENTER, 3);
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), atPanel(f)], [47, true], "wrong");
  await press(f, Panel.COMPONENT.BACK);
  await enter(f, [9], dial);
  h.ticks(f, 1);
  assert.equal(h.stage(f), 48, "the last digit put right");

  const again = actor(t, { stage: 47, at: [3611, 4582], items: [CODE_KEY, STRIPS], attributes: { [CODE]: "EHBI" } });
  await click(again, DOORS);
  h.ticks(again, 1);
  await press(again, Panel.COMPONENT.STRIP);
  await press(again, Panel.COMPONENT.DOWN, 5);
  await press(again, Panel.COMPONENT.STRIP);
  await enter(again, [6, 3, 0]);
  await press(again, Panel.COMPONENT.CLOSE);
  h.ticks(again, 1);
  assert.equal(atPanel(again), false);
  await press(again, Panel.COMPONENT.ENTER);
  h.ticks(again, 2);
  assert.equal(h.stage(again), 47, "nothing is entered on a closed panel");
  await click(again, DOORS);
  h.ticks(again, 1);
  await enter(again, [9]);
  h.ticks(again, 2);
  assert.equal(h.stage(again), 47, "the digits from before are gone");
});

test("the key can be read at the panel, and a save with the key from before stage 47 goes on", async (t) => {
  const f = actor(t, { stage: 46, at: [3611, 4582], items: [CODE_KEY] });
  await click(f, DOORS);
  h.ticks(f, 1);
  assert.equal(h.stage(f), 47, "a save from before stage 47 with the key in the pack");
  const slot = f.player.getInventory().getSlotForItemId(CODE_KEY);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId: CODE_KEY, option: "Read" }]);
  h.ticks(f, 1);
  const letters = f.player.getAttribute(CODE);
  assert.match(letters, /^[A-I]{4}$/);
  assert.equal(h.shown(f)?.text, `It reads ${letters}.`);
  assert.equal(atPanel(f), false);
});

test("logging out as the right code goes in neither opens the doors nor loses the key", async (t) => {
  const f = actor(t, { stage: 47, at: [3611, 4582], items: [CODE_KEY], attributes: { [CODE]: "EHBI" } });
  await click(f, DOORS);
  h.ticks(f, 1);
  await enter(f, [6, 3, 0, 9]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.core.World.getPlayers().remove(f.player);
  for (let i = 0; i < 3; i++) h.core.World.process();
  assert.deepEqual([h.stage(f), has(f, CODE_KEY)], [47, 1]);
});

test("the doors stay shut to whoever has no code, and open to a save past them", async (t) => {
  const outsider = actor(t, { stage: 0, at: [3611, 4582] });
  await click(outsider, DOORS);
  h.ticks(outsider, 6);
  assert.ok(where(outsider)[0] <= 3612 && !atPanel(outsider));
  for (const stage of [48, 50, 58]) {
    const f = actor(t, { stage, at: [3611, 4582] });
    await click(f, DOORS);
    h.ticks(f, 8);
    assert.equal(where(f)[0], 3613, `stage ${stage}`);
    assert.equal(h.stage(f), stage);
  }
  const inside = actor(t, { stage: 46, at: [3614, 4582] });
  await click(inside, DOORS);
  h.ticks(inside, 8);
  assert.equal(where(inside)[0], 3612, "and nobody is shut in");
});

// ------------------------------------------------------------------ the pipe over the fire traps

test("the grapple needs its bolt and a crossbow, and takes the player over the fire traps in ten ticks", async (t) => {
  const { AMMUNITION_SLOT, WEAPON_SLOT } = h.core.Equipment;
  const f = actor(t, { stage: 48, at: [3613, 4583] });
  await click(f, WEST_PIPE);
  h.ticks(f, 12);
  assert.equal(texts(f).at(-1), "You need a mithril grapple-tipped bolt with a rope to do that.");
  wear(f, AMMUNITION_SLOT, GRAPPLE);
  await click(f, WEST_PIPE);
  h.ticks(f, 12);
  assert.equal(texts(f).at(-1), "You need a crossbow equipped to do that.");
  assert.deepEqual([where(f)[0] < 3616, h.stage(f)], [true, 48]);

  wear(f, WEAPON_SLOT, CROSSBOW);
  f.player.moveTo(new h.core.Location(3615, 4583, 0));
  h.ticks(f, 2);
  f.animations.length = 0;
  await click(f, WEST_PIPE);
  h.ticks(f, 14);
  assert.deepEqual([where(f), h.stage(f), coa(f)], [[3621, 4583], 50, 52]);
  const [fire, drop] = [11789, 11791].map((id) => f.animations.find((a) => a.id === id)?.tick);
  assert.equal(drop - fire, 10, JSON.stringify(f.animations));
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);

  for (const slot of [AMMUNITION_SLOT, WEAPON_SLOT]) f.player.getEquipment().setItem(slot, new h.core.Item(-1, 0));
  await click(f, EAST_PIPE);
  h.ticks(f, 14);
  assert.deepEqual(where(f), [3615, 4583], "the way back needs nothing");
});

test("moved off the pipe, by death or a teleport, the player is not dragged over it", async (t) => {
  const f = actor(t, { stage: 48, at: [3615, 4583] });
  wear(f, h.core.Equipment.AMMUNITION_SLOT, GRAPPLE);
  wear(f, h.core.Equipment.WEAPON_SLOT, CROSSBOW);
  await click(f, WEST_PIPE);
  h.ticks(f, 3);
  f.player.moveTo(new h.core.Location(3341, 3514, 0));
  h.ticks(f, 12);
  assert.deepEqual([where(f), h.stage(f)], [[3341, 3514], 48]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("on every tick of the crossing a relocation or a death ends it, and no other hold is let go", async (t) => {
  const away = () => new h.core.Location(3341, 3514, 0);
  const shot = async () => {
    const f = actor(t, { stage: 48, at: [3615, 4583] });
    wear(f, h.core.Equipment.AMMUNITION_SLOT, GRAPPLE);
    wear(f, h.core.Equipment.WEAPON_SLOT, CROSSBOW);
    f.animations.length = 0;
    await click(f, WEST_PIPE);
    for (let i = 0; i < 5 && !f.animations.some((a) => a.id === 11789); i++) h.ticks(f, 1);
    assert.ok(f.animations.some((a) => a.id === 11789), "the grapple is fired");
    return f;
  };
  for (let after = 0; after < 10; after++) {
    const f = await shot();
    h.ticks(f, after);
    assert.deepEqual(where(f), [3615, 4583], `still at the west end after ${after}`);
    f.player.moveTo(away());
    h.ticks(f, 1);
    assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), f.player.getForceMovement() ?? null], [false, null], `let go at once after ${after}`);
    h.ticks(f, 11);
    assert.deepEqual([where(f), h.stage(f), f.animations.some((a) => a.id === 11791)], [[3341, 3514], 48, false], `relocated after ${after}`);

    const dead = await shot();
    h.ticks(dead, after);
    dead.player.setHitpoints(0);
    h.ticks(dead, 1);
    dead.player.setHitpoints(80);
    h.ticks(dead, 11);
    assert.deepEqual([where(dead)[0] === 3621, h.stage(dead)], [false, 48], `dead after ${after}`);
  }

  const held = await shot();
  h.ticks(held, 7);
  held.player.moveTo(away());
  held.player.getMovementQueue().setBlockMovement(true); // whatever took them there holds them
  h.ticks(held, 12);
  assert.equal(held.player.getMovementQueue().isMovementBlocked(), true);
});

// ------------------------------------------------------------------ Elias outside

test("Elias outside the base is the cache's multi-NPC, there for everyone and seen on varbit 9658", async (t) => {
  const outside = [...h.core.World.getNpcs()].filter((npc) => npc && npc.getLocation().getX() === 3341 && npc.getLocation().getY() === 3516);
  assert.deepEqual(outside.map((npc) => npc.getId()), [14124]);
  const f = actor(t, { stage: 42, at: [3341, 3514] });
  const said = await h.converse(f, () => h.talk(f, outside[0]), ["Ready when you are."]);
  assert.ok(said.some((line) => line.includes("I'll arrange a distraction")), JSON.stringify(said));
  assert.deepEqual([h.stage(f), coa(f), has(f, 30314)], [44, 44, 1]);
});
