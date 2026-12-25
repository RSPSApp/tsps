// From server/, after `yarn build`: node --test tests/curse-of-arrav-base-native.test.cjs
//
// The Curse of Arrav on foot through Zemouregal's Base, the Base key, and what the quest leaves open.
// Every plugin, the real map and real object_option packets.
//
// Sources: Wiki, Base key rev 15192844 ("used to enter the inner section of Zemouregal's Base"; destroying it:
// "You might be able to find another in Zemouregal's Fort."); Quest Helper, TheCurseOfArrav.java ("44 -> 46 when
// opening door, consuming the base key"); Wiki, The Curse of Arrav rev 15429622 (reward: "Access to Zemouregal's
// Fort"); rsprox 3227 (rev 232, quest finished, no key): the door and the kitchen gate, both ways.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CURSE = "curse_of_arrav";
const DOV = "defender_of_varrock";
const DONE = [DOV, "troll_romance"];
const BITS = "quest.curse_of_arrav.bits";
const BIT_BASE_KEY_USED = 1 << 5;
const BASE_KEY = 30311, BASE_PLANS = 30310;
const INNER_DOOR = 50152, INNER_DOOR_LEAF = 50151, GATE = 50537, GATE_LEAF = 50536, INVISWALL = 38848;
const DOOR_AT = [3576, 4604], KITCHEN_GATE_AT = [3605, 4603], STORAGE_GATE_AT = [3609, 4572], CORRIDOR_GATE_AT = [3602, 4592];
const VARBIT_ELIAS = 9658;

before(() => h.setup([[3560, 4552], [3590, 4568], [3741, 4592], [2807, 3859], [2860, 3866], [2811, 10266], [3884, 4597], [3505, 3036]]));
after(() => h.teardown());

const tile = ([x, y, z = 0]) => new h.core.Location(x, y, z);
const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const loc = (id, at) => h.core.MapObjects.get(id, tile(at), null);
const heard = (f) => [...f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, "")), ...f.said.map((s) => s.text)];
const elias = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === VARBIT_ELIAS).at(-1)?.args[1];

function actor(t, stage, at, items = [], attributes = {}, done = DONE) {
  h.key = CURSE;
  return h.actor(t, { at, stage, items, done, attributes });
}

/** Clicks a door or gate, plays out what is said, and lets it shut again. */
async function open(f, id, at) {
  await h.clickObject(f, id, at);
  for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 4);
}

test("the Base key opens the inner door, is used up, and the door stays open to the player", async (t) => {
  const f = actor(t, 44, [3575, 4604, 0], [BASE_KEY]);
  await h.dispatch(f, { type: "object_option", id: INNER_DOOR, x: DOOR_AT[0], y: DOOR_AT[1], clickType: 1 });
  for (let i = 0; i < 6 && !loc(INNER_DOOR_LEAF, [3577, 4604]); i++) h.tick(f);
  assert.ok(loc(INNER_DOOR_LEAF, [3577, 4604]), "the open leaf stands east of the doorway, as in 3227");
  assert.ok(loc(INVISWALL, DOOR_AT), "and the doorway is blocked for anyone else");
  h.ticks(f, 5);
  assert.deepEqual(where(f), [3577, 4604, 0], "walked through");
  assert.ok(loc(INNER_DOOR, DOOR_AT), "the door is shut again");
  assert.equal(has(f, BASE_KEY), 0, "the key is used up");
  assert.equal(h.stage(f), 46);

  await open(f, INNER_DOOR, DOOR_AT);
  assert.deepEqual(where(f), [3576, 4604, 0], "back out without a key");
  await open(f, INNER_DOOR, DOOR_AT);
  assert.deepEqual(where(f), [3577, 4604, 0], "and in again");
  assert.ok(!heard(f).some((s) => /locked/.test(s)), JSON.stringify(heard(f)));
});

test("the inner door stays locked without the key, and before Elias is met at the base", async (t) => {
  for (const [stage, items] of [[0, []], [44, []], [42, [BASE_KEY]]]) {
    const f = actor(t, stage, [3575, 4604, 0], items);
    await open(f, INNER_DOOR, DOOR_AT);
    assert.ok(where(f)[0] <= 3576, `not let through at stage ${stage}, at ${where(f)}`);
    assert.ok(heard(f).includes("The door is locked."), JSON.stringify(heard(f)));
    assert.equal(has(f, BASE_KEY), items.length, "the key is kept");
    assert.equal(h.stage(f), stage);
    assert.ok(loc(INNER_DOOR, DOOR_AT), "the door stays shut");
  }
});

test("during Defender of Varrock the door is locked, whatever the player carries", async (t) => {
  // "The base's north-east door is locked for good" there (Wiki transcript: "The door is locked.").
  h.key = DOV;
  const f = h.actor(t, { at: [3575, 4604, 0], stage: 28, items: [BASE_KEY], done: [], attributes: { "defender-of-varrock:schema": 4 } });
  await open(f, INNER_DOOR, DOOR_AT);
  assert.ok(where(f)[0] <= 3576, `not let through, at ${where(f)}`);
  assert.ok(heard(f).includes("The door is locked."), JSON.stringify(heard(f)));
  assert.equal(has(f, BASE_KEY), 1);
});

test("a save whose key the kitchen gate took gets in, and so does a finished player", async (t) => {
  const robbed = actor(t, 44, [3575, 4604, 0], [], { [BITS]: BIT_BASE_KEY_USED });
  await open(robbed, INNER_DOOR, DOOR_AT);
  assert.deepEqual(where(robbed), [3577, 4604, 0]);
  assert.equal(h.stage(robbed), 46);

  const finished = actor(t, 58, [3575, 4604, 0]);
  await open(finished, INNER_DOOR, DOOR_AT);
  assert.deepEqual(where(finished), [3577, 4604, 0]);
  await open(finished, INNER_DOOR, DOOR_AT);
  assert.deepEqual(where(finished), [3576, 4604, 0]);
  assert.equal(h.stage(finished), 58);
});

test("the inner gates open both ways, need no key and take none", async (t) => {
  for (const [at, from, to] of [
    [KITCHEN_GATE_AT, [3604, 4603, 0], [3606, 4603, 0]],
    [KITCHEN_GATE_AT, [3605, 4603, 0], [3606, 4603, 0]],
    [KITCHEN_GATE_AT, [3607, 4603, 0], [3605, 4603, 0]],
    [STORAGE_GATE_AT, [3609, 4570, 0], [3609, 4572, 0]],
    [STORAGE_GATE_AT, [3609, 4573, 0], [3609, 4571, 0]],
    [CORRIDOR_GATE_AT, [3602, 4591, 0], [3602, 4592, 0]],
  ]) {
    for (const items of [[], [BASE_KEY]]) {
      const f = actor(t, 46, from, items);
      await open(f, GATE, at);
      assert.deepEqual(where(f), to, `from ${from} with ${items.length} keys`);
      assert.equal(has(f, BASE_KEY), items.length, "no key taken");
      assert.ok(loc(GATE, at), "the gate is shut again");
      assert.ok(!heard(f).some((s) => /locked/.test(s)), JSON.stringify(heard(f)));
    }
  }
  const f = actor(t, 46, [3604, 4603, 0]);
  await h.dispatch(f, { type: "object_option", id: GATE, x: KITCHEN_GATE_AT[0], y: KITCHEN_GATE_AT[1], clickType: 1 });
  for (let i = 0; i < 6 && !loc(GATE_LEAF, [3606, 4603]); i++) h.tick(f);
  assert.ok(loc(GATE_LEAF, [3606, 4603]), "the open leaf stands east of the gate, as in 3227");
  h.ticks(f, 5);
});

test("on foot from the inner door to the storage room and out to the vault's corridor", async (t) => {
  const f = actor(t, 44, [3575, 4604, 0], [BASE_KEY]);
  await open(f, INNER_DOOR, DOOR_AT);
  for (let x = 3587; x < 3604; x += 8) { await h.dispatch(f, { type: "move", worldX: x, worldY: 4603, modifierFlags: 0 }); h.ticks(f, 12); }
  await h.dispatch(f, { type: "move", worldX: 3604, worldY: 4603, modifierFlags: 0 });
  h.ticks(f, 12);
  assert.deepEqual(where(f), [3604, 4603, 0], "walked to the kitchen gate");
  await open(f, GATE, KITCHEN_GATE_AT);
  assert.deepEqual(where(f), [3606, 4603, 0], "in the kitchen");
  // The sewer between the two pipes, the chest's lock and the vault's code are curse-of-arrav-base-rooms.test.cjs.
  f.player.getEquipment().setItem(h.core.Equipment.FEET_SLOT, new h.core.Item(7159, 1)); // insulated boots
  await open(f, 50523, [3609, 4598]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [3741, 4592, 0], "through the pipe, in the sewer");
  f.player.moveTo(tile([3740, 4573]));
  await open(f, 50525, [3741, 4573]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [3607, 4579, 0], "out by the corridor's");
  await open(f, GATE, STORAGE_GATE_AT);
  assert.deepEqual(where(f), [3609, 4571, 0], "in the storage room");
  t.mock.method(Math, "random", () => 0);
  await open(f, 50530, [3609, 4565]);
  assert.equal(has(f, 30316), 1, "the code key");
  await open(f, GATE, STORAGE_GATE_AT);
  assert.deepEqual(where(f), [3609, 4572, 0], "out of the storage room");
  f.player.moveTo(tile([3610, 4581]));
  await open(f, 50517, [3612, 4582]);
  assert.deepEqual([h.stage(f), f.player.getInterfaceId()], [47, 903], "at the panel of the vault's metal doors");
  assert.ok(loc(50517, [3612, 4582]) && loc(50518, [3612, 4583]), "which stay shut");
});

test("taking the heart ends the quest at the oasis, not shut in the vault", async (t) => {
  const f = actor(t, 50, [3637, 4582, 0]);
  const said = await h.converse(f, () => h.clickObject(f, 50538, [3638, 4582]));
  assert.equal(h.quest().isComplete(f.player), true, JSON.stringify(said.slice(-3)));
  assert.deepEqual(where(f), [3505, 3036, 0], "Elias teleports the player and himself back to the Uzer Oasis");
  assert.ok(said.some((line) => line.includes("That was a close one!")), "the conversation goes on there");
});

test("whoever leaves after the rescue finishes the quest with Elias at the oasis", async (t) => {
  const leave = {
    "walking away": async (f) => { await h.dispatch(f, { type: "move", worldX: 3503, worldY: 3034, modifierFlags: 0 }); h.ticks(f, 6); },
    "logging out": async (f) => {
      f.player.getPacketSender().sendInterfaceRemoval();
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    },
  };
  const mining = (f) => f.player.getSkillManager().getExperience(h.core.Skill.MINING);
  for (const [how, go] of Object.entries(leave)) {
    const f = actor(t, 50, [3637, 4582, 0]);
    const xp = mining(f);
    assert.equal(elias(f), 6, "he waits outside the base during the heist");
    await h.clickObject(f, 50538, [3638, 4582]);
    for (let i = 0; i < 40 && h.shown(f)?.text !== "That was a close one!"; i++) await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "That was a close one!");
    await go(f);
    assert.equal(h.shown(f), null, `${how} closes the chat`);
    assert.deepEqual([h.stage(f), h.quest().isComplete(f.player), mining(f) - xp], [56, false, 0], how);
    assert.equal(elias(f), 5, `${how}: Elias stands at the oasis, and no longer outside the base`);

    const npc = [...h.core.World.getNpcs()].find((n) => n?.getId() === 14123);
    await h.talk(f, npc);
    assert.equal(h.shown(f)?.text, "That was a close one!", "he goes on from the first line after the teleport");
    const said = await h.converse(f, async () => {});
    assert.ok(said.some((line) => line.includes("Until we meet again.")), JSON.stringify(said.slice(-3)));
    assert.deepEqual([h.quest().isComplete(f.player), mining(f) - xp, elias(f)], [true, 40000, 7], how);
  }
});

test("a finished player whose save is in the vault walks out", async (t) => {
  const f = actor(t, 58, [3637, 4582, 0]);
  await open(f, 50543, [3621, 4582]);
  h.ticks(f, 12);
  assert.deepEqual(where(f), [3615, 4583, 0], "back over the fire traps");
  await open(f, 50517, [3612, 4582]);
  await h.dispatch(f, { type: "move", worldX: 3609, worldY: 4582, modifierFlags: 0 });
  h.ticks(f, 6);
  assert.deepEqual(where(f), [3609, 4582, 0], "out through the metal doors");
  f.player.getEquipment().setItem(h.core.Equipment.FEET_SLOT, new h.core.Item(7159, 1)); // insulated boots
  await open(f, 50526, [3606, 4579]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [3740, 4573, 0], "through the pipe to the sewer");
  f.player.moveTo(tile([3741, 4591]));
  await open(f, 50524, [3741, 4593]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [3609, 4599, 0], "and to the kitchen");
  await open(f, GATE, KITCHEN_GATE_AT);
  await open(f, INNER_DOOR, DOOR_AT);
  assert.deepEqual(where(f), [3576, 4604, 0], "and out by the inner door");
  assert.equal(h.stage(f), 58);
});

test("the quest goes on once Arrav has told it all, and not before", async (t) => {
  const VARBIT_COA = 11479;
  const f = actor(t, 30, [2855, 3871, 0]);
  const arrav = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === 12105);
  const progress = () => f.player.getPacketSender().getVarbit(VARBIT_COA);
  await h.talk(f, arrav);
  assert.ok(h.shown(f));
  await h.continueLine(f);
  assert.equal(h.stage(f), 30, "he has only begun");
  assert.equal(progress(), 32, "the value at which the cache shows him");
  f.player.getPacketSender().sendInterfaceRemoval(); // walks off
  h.ticks(f, 2);
  assert.equal(h.stage(f), 30);
  const lines = await h.converse(f, () => h.talk(f, arrav));
  assert.ok(lines.some((line) => /and I will save you Arrav, I promise\./.test(line)), JSON.stringify(lines));
  h.ticks(f, 3); // he is called away first
  assert.equal(h.stage(f), 32);
  assert.equal(progress(), 34);
});

test("a lost Base key is found behind the tapestry again until it has been used", async (t) => {
  const TAPESTRY = 50516, TAPESTRY_AT = [2861, 3865];
  for (const stage of [34, 38, 42, 44]) {
    const f = actor(t, stage, [2860, 3866, 0]);
    await open(f, TAPESTRY, TAPESTRY_AT);
    assert.equal(has(f, BASE_KEY), 1, `another key at stage ${stage}`);
    assert.ok(heard(f).includes("You find some plans and a key behind the tapestry."), JSON.stringify(heard(f)));
    assert.equal(h.stage(f), stage, "the quest does not move");
    await open(f, TAPESTRY, TAPESTRY_AT);
    assert.equal(has(f, BASE_KEY), 1, "one key at a time");
  }
  const plansLost = actor(t, 34, [2860, 3866, 0], [BASE_KEY]);
  await open(plansLost, TAPESTRY, TAPESTRY_AT);
  assert.deepEqual([has(plansLost, BASE_KEY), has(plansLost, BASE_PLANS)], [1, 1], "the plans, before Elias has them");

  for (const [stage, attributes] of [[44, { [BITS]: BIT_BASE_KEY_USED }], [46, {}], [58, {}]]) {
    const spent = actor(t, stage, [2860, 3866, 0], [], attributes);
    await open(spent, TAPESTRY, TAPESTRY_AT);
    assert.deepEqual([has(spent, BASE_KEY), has(spent, BASE_PLANS)], [0, 0], `nothing once the key is spent (stage ${stage})`);
  }
  const full = actor(t, 44, [2860, 3866, 0], Array(27).fill(385));
  await open(full, TAPESTRY, TAPESTRY_AT);
  assert.equal(has(full, BASE_KEY), 0);
  assert.ok(heard(full).includes("You find some plans and a key behind the tapestry. However, you don't have enough room to take them."),
    JSON.stringify(heard(full)));
});

test("a finished player still gets into Zemouregal's Fort and through the mastaba's doors", async (t) => {
  const f = actor(t, 58, [2807, 3859, 0]);
  await open(f, 50583, [2808, 3860]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [2757, 10259, 0], "the cave on Trollweiss Mountain");
  f.player.moveTo(tile([2811, 10266]));
  h.ticks(f, 2);
  await open(f, 50508, [2811, 10267]);
  h.ticks(f, 4);
  assert.deepEqual(where(f), [2856, 3868, 0], "up the cellar stairs into the fort");

  const mastaba = actor(t, 58, [3886, 4597, 0]);
  await open(mastaba, 50211, [3885, 4597]);
  assert.ok(where(mastaba)[0] < 3885, `through the imposing doors, at ${where(mastaba)}`);
  const skeleton = actor(t, 58, [3880, 4584, 0]);
  await open(skeleton, 50353, [3880, 4585]);
  assert.ok(heard(skeleton).some((line) => line.startsWith("You search the skeleton")), JSON.stringify(heard(skeleton)));
  assert.equal(skeleton.player.getInventory().getFreeSlots(), 28, "no second lever key");

  const outsider = actor(t, 0, [2807, 3859, 0], [], {}, []);
  await open(outsider, 50583, [2808, 3860]);
  assert.ok(where(outsider)[1] < 3870, `nobody gets in without the quest, at ${where(outsider)}`);
});

test("Elias is at the oasis until the heist and after it, and gone once the quest is finished", async (t) => {
  const oasis = [...h.core.World.getNpcs()].filter((npc) => npc && npc.getLocation().getX() === 3505 && npc.getLocation().getY() === 3037);
  assert.deepEqual(oasis.map((npc) => npc.getId()), [14123], "the cache's own oasis Elias, shown while varbit 9658 is 5");
  const f = actor(t, 0, [3505, 3036, 0]);
  for (const [stage, vis] of [[0, 5], [2, 5], [38, 5], [42, 6], [44, 6], [52, 6], [56, 5], [58, 7]]) {
    h.quest().setStage(f.player, stage);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(elias(f), vis, `stage ${stage}`);
  }
  // Without a login in between: the stage change itself moves him.
  const live = actor(t, 38, [3505, 3036, 0]);
  h.quest().setStage(live.player, 42);
  assert.equal(elias(live), 6);
  h.quest().setStage(live.player, 58);
  assert.equal(elias(live), 7);
});
