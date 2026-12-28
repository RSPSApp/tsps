// From server/: node --test tests/tourist-trap-camp.test.cjs
// The Desert Mining Camp (issue 7711): the gate's key, the guards, the cell and its ways out, the prison mine and Captain
// Siad's tables. Real object clicks on the real map; the guards are stood where each test needs one.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let I;
let E;
before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // keeps the shared save file out of it
  await h.setup([[3274, 3028], [3290, 3034], [3265, 3039], [3279, 9427], [3290, 9435]]);
  h.key = "the_tourist_trap";
  I = h.core.ItemIdentifiers;
  E = h.core.Equipment;
});
after(() => h.teardown());

const COMPLETE = 30;
const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const heard = (f) => [...f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, "")), ...f.said.map((s) => s.text)]
  .filter((line) => !line.startsWith("You have unlocked a new music track"));
function actor(t, options) {
  const f = h.actor(t, { done: [], ...options });
  h.ticks(f, 2);
  f.messages.length = 0; // the music tracks of a first visit
  return f;
}
const wear = (f, slot, id) => f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));
function robes(f) {
  wear(f, E.BODY_SLOT, I.SLAVE_SHIRT);
  wear(f, E.LEG_SLOT, I.SLAVE_ROBE);
  wear(f, E.FEET_SLOT, I.SLAVE_BOOTS);
}
async function click(f, id, [x, y], clickType = 1, ticks = 6) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  h.ticks(f, ticks);
}
/** Math.random answers `value` for the rest of the test. */
const roll = (t, value) => t.mock.method(Math, "random", () => value);

/** From the last line a guard says to the cell: the search, the roughing up, his lesson (rsprox.com c4d5249a, ticks 14984-14992). */
const ARREST = 8;
const CELL = [3285, 3034, 0];
const PRISON = [3290, 9435, 0];

for (const [id, y] of [[2674, 3028], [2673, 3029]]) {
  test(`gate ${id}: shut without the metal key, and one step through with it`, async (t) => {
    const f = actor(t, { at: [3272, y, 0], stage: 4 });
    await click(f, id, [3273, y]);
    assert.deepEqual(where(f), [3273, y, 0]);
    assert.ok(heard(f).includes("This gate needs a key in order to be opened."));
    assert.equal(h.stage(f), 4);

    f.player.getInventory().adds(I.METAL_KEY, 1);
    await click(f, id, [3273, y]);
    assert.deepEqual(where(f), [3274, y, 0]);
    assert.ok(heard(f).includes("The guards search you thoroughly as you go through the gates."));
    assert.equal(h.stage(f), 5);

    await click(f, id, [3273, y]);
    assert.deepEqual(where(f), [3273, y, 0], "leaving needs no key");
  });
}

test("gate and mine door: Search and Watch read the transcript", async (t) => {
  const f = actor(t, { at: [3273, 3028, 0], stage: 2 });
  await click(f, 2674, [3273, 3028], 2);
  assert.ok(heard(f).some((line) => line.startsWith("You see what looks like a mining compound.")), JSON.stringify(heard(f)));
  f.player.moveTo(new h.core.Location(3274, 3028, 0));
  h.ticks(f, 2);
  await click(f, 2674, [3273, 3028], 2);
  assert.ok(heard(f).some((line) => line.startsWith("You see a group of mercenaries")));
  f.player.moveTo(new h.core.Location(3301, 3036, 0));
  h.ticks(f, 2);
  const door = [[3300, 3037], [3301, 3037], [3302, 3037], [3303, 3037], [3302, 3036], [3302, 3035]]
    .flatMap(([x, y]) => [2675, 2676].map((id) => ({ id, x, y })))
    .find(({ id, x, y }) => h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null));
  assert.ok(door, "mine door on the map");
  await click(f, door.id, [door.x, door.y], 2);
  assert.ok(heard(f).some((line) => line.startsWith("You watch the doors for some time.")));
});

test("a weapon in the camp: three lines, then the cell", async (t) => {
  roll(t, 0.9);
  const f = actor(t, { at: [3276, 3022, 0], stage: 4, items: [1839] });
  h.ticks(f, 3);
  const guard = h.spawn(f, 4667, [3277, 3022, 0]);
  guard.getMovementCoordinator().setRadius(0);
  wear(f, E.WEAPON_SLOT, I.BRONZE_DAGGER);
  h.ticks(f, 3);
  assert.equal(heard(f).at(-1), "Guard: Hey - you with the weapon!");
  h.ticks(f, 12 + ARREST);
  const lines = heard(f);
  assert.ok(lines.includes("Guard: You're not allowed in here!"));
  assert.ok(lines.some((line) => /^Guard: Quick men, get (him|her|them)!!$/.test(line)));
  assert.deepEqual(where(f), CELL);
  assert.equal(f.player.getInventory().getAmount(I.METAL_KEY), 1, "this search missed the key");
  assert.equal(f.player.getEquipment().get(E.WEAPON_SLOT).getId(), I.BRONZE_DAGGER);
  const told = f.messages.length;
  h.ticks(f, 130);
  assert.equal(f.messages.length, told, "left alone in the cell");
});

test("the search can turn up both keys", async (t) => {
  roll(t, 0);
  const f = actor(t, { at: [3276, 3022, 0], stage: 4, items: [1839, 1840] });
  h.spawn(f, 4667, [3277, 3022, 0]).getMovementCoordinator().setRadius(0);
  wear(f, E.HEAD_SLOT, I.BRONZE_FULL_HELM);
  h.ticks(f, 16 + ARREST);
  const lines = heard(f);
  assert.ok(lines.includes("Guard: Hey - you with the armour!"));
  assert.ok(lines.includes("The guards find the main gate key and remove it!"));
  assert.ok(lines.includes("The guards find the cell door key and remove it!"));
  assert.equal(f.player.getInventory().getAmount(1839) + f.player.getInventory().getAmount(1840), 0);
  assert.deepEqual(where(f), CELL);
});

test("desert clothes, jewellery and ammunition pass the guards", async (t) => {
  const f = actor(t, { at: [3276, 3022, 0], stage: 4 });
  h.spawn(f, 4667, [3277, 3022, 0]).getMovementCoordinator().setRadius(0);
  wear(f, E.BODY_SLOT, I.DESERT_SHIRT);
  wear(f, E.LEG_SLOT, I.DESERT_ROBE);
  wear(f, E.FEET_SLOT, I.DESERT_BOOTS);
  wear(f, E.AMULET_SLOT, I.AMULET_OF_GLORY);
  wear(f, E.RING_SLOT, I.RING_OF_RECOIL);
  wear(f, E.AMMUNITION_SLOT, I.BRONZE_ARROW);
  h.ticks(f, 15);
  assert.deepEqual(heard(f), []);
});

test("walking off, or out of the camp, before the arrest", async (t) => {
  const f = actor(t, { at: [3276, 3022, 0], stage: 4 });
  h.spawn(f, 4667, [3277, 3022, 0]).getMovementCoordinator().setRadius(0);
  wear(f, E.WEAPON_SLOT, I.BRONZE_DAGGER);
  h.ticks(f, 4);
  f.player.moveTo(new h.core.Location(3265, 3029, 0));
  h.ticks(f, 20);
  assert.deepEqual(where(f), [3265, 3029, 0]);
  assert.ok(!heard(f).includes("The guards search you!"));
});

test("after the quest a weapon is only called out, once in a while, as recorded", async (t) => {
  const f = actor(t, { at: [3276, 3020, 0], stage: COMPLETE });
  const guard = h.spawn(f, 4667, [3278, 3020, 0]);
  guard.getMovementCoordinator().setRadius(0);
  wear(f, E.WEAPON_SLOT, I.BRONZE_DAGGER);
  wear(f, E.HEAD_SLOT, I.BRONZE_FULL_HELM);
  h.ticks(f, 70);
  assert.deepEqual(heard(f), ["Guard: Hey - you with the weapon and armour!", "Guard: You're not allowed in here!"]);
  const [first, second] = f.messages;
  assert.equal(second.tick - first.tick, 6, "recording 3792: ticks 14953 and 14959");
  assert.deepEqual(where(f), [3276, 3020, 0]);
  assert.equal(guard.getCombat().getTarget(), null, "two tiles off is not next to him");
});

test("slave clothes: needed in the mine and at its doors, and caught being taken off", async (t) => {
  roll(t, 0.9);
  const f = actor(t, { at: [3270, 9419, 0], stage: 8 });
  robes(f);
  const at = new h.core.Location(3279, 9427, 0);
  f.player.moveTo(at);
  h.spawn(f, 4667, [3278, 9427, 0]).getMovementCoordinator().setRadius(0);
  h.ticks(f, 15);
  assert.deepEqual(heard(f), [], "dressed as a slave");
  f.player.getEquipment().setItem(E.BODY_SLOT, new h.core.Item(-1, 0));
  h.ticks(f, 14 + ARREST);
  for (const line of ["Hey, they're interesting clothes!", "You're no slave.", "What are you doing in here?"]) {
    assert.ok(heard(f).includes(`Guard: ${line}`), line);
  }
  assert.deepEqual(where(f), PRISON, "from the mine, the prison mine");
});

test("leaving the camp dressed as a slave: stopped, unless the player clicks again", async (t) => {
  roll(t, 0.9);
  const caught = actor(t, { at: [3274, 3028, 0], stage: 9 });
  robes(caught);
  await click(caught, 2674, [3273, 3028], 1, 8 + ARREST);
  assert.deepEqual(where(caught), CELL);

  const away = actor(t, { at: [3274, 3029, 0], stage: 9 });
  robes(away);
  await click(away, 2673, [3273, 3029], 1, 2);
  assert.deepEqual(where(away), [3274, 3029, 0]);
  await click(away, 2673, [3273, 3029], 1, 8);
  assert.deepEqual(where(away), [3273, 3029, 0]);
});

test("the cell: locked door, bent bars, over the cliff and out", async (t) => {
  roll(t, 0.9);
  const f = actor(t, { at: [3287, 3034, 0], stage: 4 });
  await click(f, 2689, [3287, 3034]);
  assert.deepEqual(where(f), [3287, 3034, 0]);
  assert.equal(heard(f).at(-1), "The door seems to be pretty locked.");

  await click(f, 2679, [3283, 3034], 1, 16);
  assert.equal(heard(f).at(-1), "You bend the bars back.");
  assert.equal(f.player.getPacketSender().getVarbit(2801), 1);
  await click(f, 2679, [3283, 3034], 1, 10);
  assert.deepEqual(where(f), [3283, 3034, 0]);
  await click(f, 18871, [3281, 3037], 2, 20);
  assert.deepEqual(where(f), [3279, 3037, 0]);
  await click(f, 18923, [3278, 3037], 1, 14);
  assert.deepEqual(where(f), [3277, 3037, 0]);
  await click(f, 18924, [3273, 3039], 1, 14);
  assert.deepEqual(where(f), [3269, 3039, 0]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
  h.ticks(f, 1000);
  assert.equal(f.player.getPacketSender().getVarbit(2801), 0, "the bars go back");
});

test("a failed climb scrapes the player and leaves them in the yard, unhurt", async (t) => {
  const f = actor(t, { at: [3282, 3037, 0], stage: 4 });
  const hitpoints = f.player.getHitpoints();
  const dice = roll(t, 0);
  await click(f, 18871, [3281, 3037], 2, 25);
  assert.equal(heard(f).at(-1), "You scrape your hands and knees as you climb up.");
  assert.deepEqual(where(f), [3282, 3037, 0]);
  assert.equal(f.player.getHitpoints(), hitpoints);
  const played = f.animations.map(({ id }) => id);
  assert.ok(played.includes(5042) && played.includes(5056) && !played.includes(5041), JSON.stringify(played));
  dice.mock.mockImplementation(() => 0.9);
  await click(f, 18871, [3281, 3037], 2, 20);
  assert.deepEqual(where(f), [3279, 3037, 0], "another click climbs it");
});

test("Siad's desk drops the keys a full pack has no room for", async (t) => {
  const f = actor(t, { at: [3290, 3032, 1], stage: COMPLETE });
  const inventory = f.player.getInventory();
  for (let i = 0; i < 28; i++) inventory.add(new h.core.Item(I.BRONZE_DAGGER, 1), false);
  await click(f, 18902, [3290, 3033], 2);
  const [x, y, z] = where(f);
  const keys = [1839, 1840, 1843];
  for (const id of keys) {
    assert.equal(inventory.getAmount(id), 0);
    assert.ok(h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), id, new h.core.Location(x, y, z), null), `key ${id} on the floor`);
  }
  assert.ok(heard(f).includes("You search the captains desk while he's not looking..."));
  for (const text of ["You find a cell door key.", "You find the key to the main gate.", "You find the key to the main gate."]) {
    const box = h.shown(f);
    assert.equal(box?.who, "ItemStatementDialogue");
    assert.equal(box.text, text);
    await h.continueLine(f);
  }
  assert.equal(h.shown(f), null);
});

test("the cell door key opens the cell door both ways", async (t) => {
  const f = actor(t, { at: [3287, 3034, 0], stage: 4, items: [1840] });
  await click(f, 2689, [3287, 3034]);
  assert.deepEqual(where(f), [3288, 3034, 0]);
  await click(f, 2689, [3287, 3034]);
  assert.deepEqual(where(f), [3287, 3034, 0]);
});

async function talkThrough(f) {
  for (let i = 0; i < 12 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 5);
}

test("the prison mine: fifteen rocks open the gate", async (t) => {
  const f = actor(t, { at: [3292, 9435, 0], stage: 8 });
  robes(f);
  f.player.getInventory().adds(1855, 14);
  await click(f, 2685, [3292, 9435]);
  await talkThrough(f);
  assert.ok(heard(f).some((line) => line.includes("15 loads of rocks in one go")));
  assert.deepEqual(where(f), [3292, 9435, 0]);
  f.player.getInventory().adds(1855, 1);
  await click(f, 2685, [3292, 9435]);
  await talkThrough(f);
  assert.deepEqual(where(f), [3293, 9435, 0]);
  assert.equal(f.player.getInventory().getAmount(1855), 0);

  await click(f, 2685, [3292, 9435]);
  await talkThrough(f);
  assert.ok(heard(f).includes("The nearby guard doesn't want to let you in."));
  assert.deepEqual(where(f), [3293, 9435, 0]);
});

test("the prison mine's rocks give a rock and 1 XP, and empty for 15 ticks", async (t) => {
  const f = actor(t, { at: [3290, 9435, 0], stage: 8 });
  robes(f);
  const near = [];
  for (let x = 3284; x <= 3293; x++) for (let y = 9429; y <= 9442; y++) {
    const rock = h.core.MapObjects.get(2704, new h.core.Location(x, y, 0), null);
    if (rock) near.push([x, y]);
  }
  const spot = near.sort((a, b) => Math.hypot(a[0] - 3290, a[1] - 9435) - Math.hypot(b[0] - 3290, b[1] - 9435))[0];
  const at = new h.core.Location(...spot, 0);
  await click(f, 2704, spot, 1, 12);
  assert.equal(f.player.getInventory().getAmount(1855), 0, "needs a pickaxe");
  await talkThrough(f);
  f.player.getInventory().adds(I.BRONZE_PICKAXE, 1);
  const before = f.player.getSkillManager().getExperience(h.core.Skill.MINING);
  await click(f, 2704, spot, 1, 2);
  for (let i = 0; i < 20 && !f.player.getInventory().getAmount(1855); i++) h.tick(f);
  assert.equal(f.player.getInventory().getAmount(1855), 1);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.MINING) - before, 1);
  assert.ok(h.core.MapObjects.get(18961, at, null), "the empty rock");
  h.ticks(f, 16);
  assert.ok(h.core.MapObjects.get(2704, at, null), "back again");
});

test("Captain Siad's tables replace the keys", async (t) => {
  const f = actor(t, { at: [3291, 3033, 0], stage: 4 });
  await click(f, 18902, [3291, 3034], 2);
  assert.equal(f.player.getInventory().getAmount(1840), 1, JSON.stringify([where(f), heard(f)]));
  assert.deepEqual(h.shown(f), { who: "ItemStatementDialogue", text: "You find a cell door key.", npcId: undefined });
  await h.continueLine(f);
  await click(f, 18902, [3291, 3034], 2);
  assert.equal(f.player.getInventory().getAmount(1840), 1);
  f.player.moveTo(new h.core.Location(3287, 3032, 1));
  h.ticks(f, 2);
  await click(f, 18902, [3286, 3033], 2, 10);
  assert.equal(f.player.getInventory().getAmount(1839), 1, JSON.stringify([where(f), heard(f)]));
  assert.equal(h.stage(f), 4);
});

test("the winch guard's insult ends in the cell", (t) => {
  roll(t, 0.9);
  const f = actor(t, { at: [3276, 3022, 0], stage: 18 });
  const event = { player: f.player, npcId: 4667, kind: undefined, pages: [{ page: "The Tourist Trap" }], text: "(Continues with getting jailed dialogue.)", handled: false };
  h.PM.emitCustomEvent("npc-dialogue:action", event);
  assert.equal(event.end, true);
  h.ticks(f, ARREST);
  assert.deepEqual(where(f), CELL);

  const done = actor(t, { at: [3276, 3022, 0], stage: COMPLETE });
  h.PM.emitCustomEvent("npc-dialogue:action", { ...event, player: done.player, handled: false, end: false });
  h.ticks(done, ARREST);
  assert.deepEqual(where(done), [3276, 3022, 0], "not after the quest");
});
