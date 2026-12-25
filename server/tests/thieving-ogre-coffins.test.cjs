// Run after `yarn build`: node --test tests/thieving-ogre-coffins.test.cjs
// Jiggig's Ogre coffins, with the real world, cache and client clicks (plugins/skills/thieving/OgreCoffins.Thieving.js):
// the key, the lock, what a failure costs, the guards and the chute. From the Wiki's Ogre Coffin page and transcript.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const Coffins = require("../plugins/skills/thieving/OgreCoffins.Thieving");

const { MESSAGE, BONES, OTHER, CHUTE_ENDS, ATTEMPT_TICKS, OPEN_TICKS } = Coffins._test;
/** The middle coffin outside, and the tile between it and the northern one, which both can be reached from. */
const OUTSIDE = { id: 6848, x: 2449, y: 3036 };
const BETWEEN = [2448, 3038, 0];
/** West of the middle coffin, in the open. */
const OPEN_GROUND = [2448, 3036, 0];
/** One in the dungeon, free-standing. */
const INSIDE = { id: 6848, x: 2438, y: 9452 };
const BESIDE_INSIDE = [2440, 9453, 2];
const GUARD = 865;
const NUMB = "You fail to pick the lock - your fingers get numb from fumbling with the lock.";
const STARTED = 2;

const where = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const thieving = (s) => s.player.getSkillManager().getCurrentLevel(s.core.Skill.THIEVING);
/** Experience with its tenths. */
const experience = (s) => s.player.getSkillManager().getSkills().experience[s.core.Skill.THIEVING.getIndex()];
const has = (s, name) => s.player.getInventory().getAmount(s.core.ItemIdentifiers[name]);
const click = (s, { id, x, y }, option) => s.sdk.client.write.interactLoc(x, y, id, option);
const dialog = (s) => s.sdk.client.read.getDialog();
/** The game's lines, without the copies of the boxes and dialogue pages that the client's chat keeps too. */
const said = (s) => s.sdk.client.read.getChat()
  .filter((line) => line.chatType === undefined || line.chatType === s.core.ChatType.SPAM).map((line) => line.text);
const heard = (s, line) => said(s).filter((text) => text === line).length;
/** Which of a coffin's two locs stands there now. */
const lid = (s, { x, y }, z) => [6848, 6890].filter((id) => s.core.MapObjects.get(id, new s.core.Location(x, y, z), null));
/** Every roll in the world comes out as `value` until the test ends. */
const roll = (t, value) => t.mock.method(Math, "random", () => value);

/** A thief who has begun Zogre Flesh Eaters and read the sign. */
async function thief(t, setup, { warned = true, stage = STARTED } = {}) {
  const s = await scenario(t, { at: BETWEEN, skills: { thieving: 99, agility: 99 }, quests: stage ? { "Zogre Flesh Eaters": stage } : {}, ...setup });
  if (warned) s.player.setAttribute("ogre-coffins:warned", true);
  await s.ticks(1);
  return s;
}

function guard(t, s, [x, y]) {
  const npc = s.core.NPC.create(GUARD, new s.core.Location(x, y, 0));
  s.core.World.getNpcs().add(npc, true);
  npc.setNeedsPlacement(false);
  npc.getMovementCoordinator().setRadius(2); // his spawn's, npc-spawns.json
  t.after(() => s.core.World.getNpcs().remove(npc));
  return npc;
}

test("Open without a key describes the lid; with one, the key crumbles, the coffin opens for all and closes again", async (t) => {
  const s = await thief(t, { inventory: ["Bronze dagger"] });
  click(s, OUTSIDE, "Open");
  await s.ticks(1);
  assert.equal(dialog(s).text, MESSAGE.LOCKED);
  assert.equal(has(s, "OGRE_COFFIN_KEY"), 0);

  s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.OGRE_COFFIN_KEY, 2));
  const had = experience(s);
  roll(t, 0.3); // zogre bones, and coins
  click(s, OUTSIDE, "Open");
  await s.ticks(1);
  assert.equal(has(s, "OGRE_COFFIN_KEY"), 1);
  assert.deepEqual(said(s).slice(-3), [MESSAGE.KEY, MESSAGE.CRUMBLES, "You find some standard zogre bones."]);
  assert.equal(has(s, "ZOGRE_BONES"), 1);
  assert.equal(has(s, "COINS"), 10);
  assert.equal(experience(s), had, "a key is no Thieving");
  assert.deepEqual(lid(s, OUTSIDE, 0), [6890]);
  assert.equal(dialog(s).text, "You find some standard zogre bones.");
  s.sdk.client.write.continueDialog();
  await s.ticks(1);
  assert.equal(dialog(s).text, MESSAGE.FOUND);
  await s.ticks(OPEN_TICKS);
  assert.deepEqual(lid(s, OUTSIDE, 0), [6848]);
});

test("the first Pick-lock shows the sign and asks; No leaves the lock, Yes picks it and the sign isn't shown again", async (t) => {
  const s = await thief(t, {}, { warned: false });
  roll(t, 0.3);
  const read = async () => {
    click(s, OUTSIDE, "Pick-lock");
    await s.ticks(1);
    assert.equal(dialog(s).text, MESSAGE.SIGN);
    s.sdk.client.write.continueDialog();
    await s.ticks(1);
    assert.match(dialog(s).text, /All yous creatures leaves dem dead-uns boxes alone/);
    s.sdk.client.write.continueDialog();
    await s.ticks(1);
    assert.deepEqual(dialog(s).options.map((option) => option.text ?? option), [MESSAGE.YES, MESSAGE.NO]);
  };
  await read();
  s.sdk.client.write.clickDialog(1);
  await s.ticks(ATTEMPT_TICKS + 2);
  assert.equal(heard(s, MESSAGE.ATTEMPT), 0);
  await read();
  s.sdk.client.write.clickDialog(0);
  await s.ticks(ATTEMPT_TICKS + 2);
  assert.equal(heard(s, MESSAGE.UNLOCK), 1);
  await s.ticks(OPEN_TICKS);
  click(s, OUTSIDE, "Pick-lock");
  await s.ticks(1);
  assert.equal(heard(s, MESSAGE.ATTEMPT), 2);
});

test("before the quest an Ogre guard sends the player to Grish, whichever way in they try, and the key stays", async (t) => {
  const s = await thief(t, {}, { stage: 0 });
  click(s, OUTSIDE, "Open");
  await s.ticks(1);
  assert.equal(dialog(s).text, MESSAGE.LOCKED);
  s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.OGRE_COFFIN_KEY, 1));
  for (const option of ["Pick-lock", "Open"]) {
    click(s, OUTSIDE, option);
    await s.ticks(1);
    assert.equal(dialog(s).speaker, "Ogre guard", option);
    assert.match(dialog(s).text, /Grish/);
    s.sdk.client.write.continueDialog();
    await s.ticks(1);
  }
  assert.equal(has(s, "OGRE_COFFIN_KEY"), 1);
  assert.deepEqual(lid(s, OUTSIDE, 0), [6848]);
});

test("Pick-lock needs 20 Thieving as it stands, a free slot and no fight, and says one line for each", async (t) => {
  const s = await thief(t, {});
  const refused = async (line) => {
    const before = said(s).length;
    click(s, OUTSIDE, "Pick-lock");
    await s.ticks(ATTEMPT_TICKS + 2);
    assert.deepEqual(said(s).slice(before), [line]);
  };
  s.player.getSkillManager().setCurrentLevel(s.core.Skill.THIEVING, 19);
  await refused(MESSAGE.LEVEL);
  s.player.getSkillManager().setCurrentLevel(s.core.Skill.THIEVING, 99);
  s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.BRONZE_DAGGER, 28));
  await refused(MESSAGE.FULL);
  s.player.getInventory().resetItems();
  t.mock.method(s.player.getCombat(), "ticksSinceAttacked", () => 3);
  await refused(MESSAGE.FIGHTING);
});

test("a pick takes seven ticks and pays 27 experience; clicks in between leave its clock running, walking off ends it", async (t) => {
  const s = await thief(t, { at: BESIDE_INSIDE });
  roll(t, 0.3);
  const had = experience(s);
  for (let tick = 0; tick < ATTEMPT_TICKS; tick++) {
    if ([0, 3, 6].includes(tick)) click(s, INSIDE, "Pick-lock"); // as rsprox.net 3199 at 13131, 13134 and 13137
    await s.ticks(1);
    assert.equal(experience(s), had, `tick ${tick}`);
  }
  await s.ticks(1);
  assert.equal(experience(s), had + 27);
  assert.equal(heard(s, MESSAGE.ATTEMPT), 3);
  assert.equal(heard(s, MESSAGE.UNLOCK), 1);
  assert.deepEqual([has(s, "ZOGRE_BONES"), has(s, "COINS")], [1, 10]);
  assert.deepEqual(lid(s, INSIDE, 2), [6890]);

  await s.ticks(OPEN_TICKS + 1);
  click(s, INSIDE, "Pick-lock");
  await s.ticks(2);
  s.sdk.client.write.walk(BESIDE_INSIDE[0] + 1, BESIDE_INSIDE[1]);
  await s.ticks(ATTEMPT_TICKS + 2);
  assert.equal(experience(s), had + 27);
});

for (const [name, act] of Object.entries({
  eating: (write) => write.useItem(0, "Eat"),
  "an emote": (write) => write.emote(2),
})) {
  test(`${name} ends the pick, and the next one takes its full seven ticks`, async (t) => {
    const s = await thief(t, { at: BESIDE_INSIDE, inventory: ["Shrimps"] });
    roll(t, 0.3);
    const had = experience(s);
    click(s, INSIDE, "Pick-lock");
    await s.ticks(3);
    act(s.sdk.client.write);
    await s.ticks(ATTEMPT_TICKS * 2);
    assert.equal(experience(s), had);

    s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.SHRIMPS, 1)); // back in slot 0
    click(s, INSIDE, "Pick-lock");
    await s.ticks(3);
    act(s.sdk.client.write);
    await s.ticks(1);
    click(s, INSIDE, "Pick-lock");
    await s.ticks(ATTEMPT_TICKS);
    assert.equal(experience(s), had, "not when the one before was due");
    await s.ticks(1);
    assert.equal(experience(s), had + 27);
  });
}

test("a pick at another coffin takes its full seven ticks", async (t) => {
  const s = await thief(t, {}); // between the northern and the middle coffin
  roll(t, 0.3);
  const had = experience(s);
  click(s, OUTSIDE, "Pick-lock");
  await s.ticks(4);
  click(s, { id: 6848, x: 2447, y: 3039 }, "Pick-lock");
  await s.ticks(ATTEMPT_TICKS);
  assert.equal(heard(s, MESSAGE.ATTEMPT), 2);
  assert.equal(experience(s), had, "not when the first coffin's was due");
  await s.ticks(1);
  assert.equal(experience(s), had + 27);
  assert.deepEqual(lid(s, OUTSIDE, 0), [6848]);
});

test("a trade that opens ends the pick", async (t) => {
  const s = await thief(t, { at: BESIDE_INSIDE });
  const other = await thief(t, { at: [BESIDE_INSIDE[0], BESIDE_INSIDE[1] - 1, 2] });
  const had = experience(s);
  s.player.getTrading().requestTrade(other.player);
  click(s, INSIDE, "Pick-lock");
  await s.ticks(2);
  other.player.getTrading().requestTrade(s.player);
  await s.ticks(ATTEMPT_TICKS);
  assert.equal(s.player.getStatus(), s.core.PlayerStatus.TRADING);
  assert.equal(experience(s), had, "neither the 27 of a success nor the 0.5 of a failure");
});

test("a failure numbs the fingers by 1 to 4, may snap the lockpick, and any try may let the spores out", async (t) => {
  const s = await thief(t, { at: BESIDE_INSIDE, skills: { thieving: 20, agility: 1 }, inventory: ["Lockpick", "Lockpick"] });
  roll(t, 0.15); // 20 Thieving opens it with 38 in 256: failed, with every cost
  const had = experience(s);
  click(s, INSIDE, "Pick-lock");
  await s.ticks(ATTEMPT_TICKS + 1);
  assert.deepEqual([MESSAGE.SPORES, "You have become diseased!", NUMB, MESSAGE.SNAPS].map((line) => heard(s, line)), [1, 1, 1, 1]);
  assert.equal(s.player.getAttribute("disease:value"), 10);
  assert.equal(has(s, "LOCKPICK"), 1);
  assert.equal(thieving(s), 19);
  assert.equal(experience(s), had + 0.5);
  click(s, INSIDE, "Pick-lock");
  await s.ticks(1);
  assert.equal(said(s).at(-1), MESSAGE.LEVEL, "numb fingers under 20 can't pick it");

  const other = await thief(t, { at: BESIDE_INSIDE, skills: { thieving: 99, agility: 99 }, inventory: ["Lockpick"] });
  t.mock.restoreAll();
  roll(t, 0.999);
  click(other, INSIDE, "Pick-lock");
  await other.ticks(ATTEMPT_TICKS + 1);
  assert.deepEqual([heard(other, MESSAGE.SPORES), heard(other, NUMB), has(other, "LOCKPICK"), thieving(other)], [0, 1, 1, 95]);
});

test("a failure numbs the fingers, snaps the lockpick or both, and always gives half an experience", async (t) => {
  const s = await thief(t, { at: BESIDE_INSIDE, inventory: ["Lockpick", "Lockpick"] });
  const emit = s.core.PluginManager.emitCustomEvent;
  t.mock.method(s.core.PluginManager, "emitCustomEvent", function (name, event) {
    if (name === "thieving:roll" && event.player === s.player) event.success = false;
    return emit.call(this, name, event);
  });
  for (const [value, numb, snapped] of [[0.05, 0, 1], [0.15, 1, 1], [0.25, 1, 0]]) {
    s.player.getSkillManager().setCurrentLevel(s.core.Skill.THIEVING, 99);
    const [xp, numbed, snaps] = [experience(s), heard(s, NUMB), heard(s, MESSAGE.SNAPS)];
    t.mock.method(Math, "random", () => value);
    click(s, INSIDE, "Pick-lock");
    await s.ticks(ATTEMPT_TICKS + 1);
    assert.deepEqual([heard(s, NUMB) - numbed, heard(s, MESSAGE.SNAPS) - snaps], [numb, snapped], `roll ${value}`);
    assert.equal(thieving(s) < 99, numb === 1);
    assert.equal(experience(s), xp + 0.5);
  }
  assert.equal(has(s, "LOCKPICK"), 0);
});

test("the Wiki's odds: 10% at 20 Thieving to 50% at 99, 15% to 75% with a lockpick, and spores less often with Agility", () => {
  const { CHARTS, SPORE_CHART, chartChance } = Coffins._test;
  assert.deepEqual([20, 99].map((level) => chartChance(level, CHARTS.bare)), [26 / 256, 128 / 256]);
  assert.deepEqual([20, 99].map((level) => chartChance(level, CHARTS.lockpick)), [38 / 256, 192 / 256]);
  assert.ok(chartChance(99, SPORE_CHART) < chartChance(1, SPORE_CHART));
  assert.equal(BONES.reduce((sum, row) => sum + row.at(-1), 0), 128);
  assert.equal(OTHER.reduce((sum, row) => sum + row.at(-1), 0), 100);
});

test("two players at one coffin each get their own finds, and the lid closes once after the later one", async (t) => {
  const s = await thief(t, { at: BESIDE_INSIDE });
  const other = await thief(t, { at: [BESIDE_INSIDE[0], BESIDE_INSIDE[1] - 1, 2], inventory: [["Ogre coffin key", 2]] });
  roll(t, 0.3);
  click(s, INSIDE, "Pick-lock");
  await s.ticks(ATTEMPT_TICKS - 1);
  click(other, INSIDE, "Open");
  await s.ticks(1);
  assert.deepEqual(lid(s, INSIDE, 2), [6890]);
  click(other, INSIDE, "Open"); // nothing to open: the lid is off
  await s.ticks(1);
  for (const player of [s, other]) assert.deepEqual([has(player, "ZOGRE_BONES"), has(player, "COINS")], [1, 10]);
  assert.equal(has(other, "OGRE_COFFIN_KEY"), 1);
  await s.ticks(OPEN_TICKS - 1);
  assert.deepEqual(lid(s, INSIDE, 2), [6890]);
  await s.ticks(1);
  assert.deepEqual(lid(s, INSIDE, 2), [6848]);
  await s.ticks(OPEN_TICKS);
  assert.deepEqual(lid(s, INSIDE, 2), [6848]);
});

test("a find that doesn't fit is lost, and said so once", async (t) => {
  const s = await thief(t, { inventory: ["Ogre coffin key"] });
  s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.BRONZE_DAGGER, 27));
  roll(t, 0.3);
  click(s, OUTSIDE, "Open");
  await s.ticks(1);
  assert.deepEqual([has(s, "ZOGRE_BONES"), has(s, "COINS")], [1, 0]);
  assert.equal(heard(s, MESSAGE.NO_ROOM), 1);
  s.sdk.client.write.continueDialog();
  await s.ticks(1);
  assert.equal(dialog(s), null);
});

test("a failure outside brings a guard, who drops the thief down a chute into the dungeon", async (t) => {
  const s = await thief(t, { at: OPEN_GROUND });
  const npc = guard(t, s, [2442, 3036]);
  const home = where(npc);
  roll(t, 0.999);
  click(s, OUTSIDE, "Pick-lock");
  let ticks = 0;
  while (heard(s, MESSAGE.THIEF) === 0) {
    await s.ticks(1);
    assert.ok(++ticks < 25, "he never came");
  }
  assert.equal(heard(s, NUMB), 1);
  await s.ticks(1);
  assert.equal(dialog(s).text, MESSAGE.CHUTE);
  s.sdk.client.write.walk(OPEN_GROUND[0], OPEN_GROUND[1] - 3);
  await s.ticks(4);
  assert.deepEqual(where(s.player), OPEN_GROUND, "held where they fell");
  await s.ticks(3);
  assert.deepEqual(where(s.player), CHUTE_ENDS.at(-1));
  assert.equal(dialog(s).text, `${MESSAGE.CHUTE} ${MESSAGE.WAKE}`);
  assert.equal(heard(s, MESSAGE.CHUTE), 1);
  s.sdk.client.write.walk(CHUTE_ENDS.at(-1)[0] - 1, CHUTE_ENDS.at(-1)[1]);
  await s.ticks(2);
  assert.notDeepEqual(where(s.player), CHUTE_ENDS.at(-1), "awake and free to go");
  await s.ticks(20);
  assert.deepEqual(where(npc), home, "back at his post");
});

test("a step on the tick the guard strikes doesn't save the thief", async (t) => {
  const s = await thief(t, { at: OPEN_GROUND });
  const npc = guard(t, s, [2442, 3036]);
  roll(t, 0.999);
  click(s, OUTSIDE, "Pick-lock");
  for (let ticks = 0; !s.core.PathFinder.reachedEntity(npc, s.player); ticks++) {
    await s.ticks(1);
    assert.ok(ticks < 25, "he never came");
  }
  assert.equal(heard(s, MESSAGE.THIEF), 0);
  s.sdk.client.write.walk(OPEN_GROUND[0], OPEN_GROUND[1] - 6);
  await s.ticks(1);
  assert.equal(heard(s, MESSAGE.THIEF), 1);
  await s.ticks(8);
  assert.equal(heard(s, MESSAGE.CHUTE), 1);
  assert.deepEqual(where(s.player), CHUTE_ENDS.at(-1));
});

for (const y of [3031, 3030]) {
  test(`two guards after one thief knock them out once, the second coming from y ${y}`, async (t) => {
    const s = await thief(t, { at: OPEN_GROUND });
    guard(t, s, [2442, 3036]);
    guard(t, s, [2448, y]);
    roll(t, 0.999);
    click(s, OUTSIDE, "Pick-lock");
    for (let ticks = 0; heard(s, MESSAGE.THIEF) === 0; ticks++) {
      await s.ticks(1);
      assert.ok(ticks < 25, "nobody came");
    }
    await s.ticks(12);
    assert.deepEqual(where(s.player), CHUTE_ENDS.at(-1));
    for (const line of [MESSAGE.THIEF, MESSAGE.CHUTE, MESSAGE.WAKE]) assert.equal(heard(s, line), 1, line);
  });
}

test("a thief who runs from the guard gets away", async (t) => {
  const s = await thief(t, { at: OPEN_GROUND });
  const npc = guard(t, s, [2442, 3036]);
  const home = where(npc);
  roll(t, 0.999);
  click(s, OUTSIDE, "Pick-lock");
  await s.ticks(ATTEMPT_TICKS + 1);
  assert.equal(heard(s, NUMB), 1);
  s.sdk.client.write.setRun(true);
  s.sdk.client.write.walk(2444, 3054);
  await s.ticks(30);
  assert.equal(heard(s, MESSAGE.THIEF), 0);
  assert.deepEqual(where(s.player), [2444, 3054, 0]);
  assert.deepEqual(where(npc), home, "he gives up");
});

// The first is where the coffins stop him; from the others his straight line would reach the thief.
for (const from of [[2443, 3036], [2444, 3036], [2445, 3036], [2445, 3037]]) {
  test(`a thief between the northern and the middle coffin is safe from a guard at ${from}`, async (t) => {
    const s = await thief(t, { at: BETWEEN });
    guard(t, s, from);
    roll(t, 0.999);
    for (let tries = 0; tries < 2; tries++) {
      click(s, OUTSIDE, "Pick-lock");
      await s.ticks(ATTEMPT_TICKS + 12);
    }
    assert.equal(heard(s, NUMB), 2);
    assert.equal(heard(s, MESSAGE.THIEF), 0);
    assert.deepEqual(where(s.player), BETWEEN);
  });
}

test("every tile the chute drops a thief on can be stood on", async (t) => {
  const s = await scenario(t, { at: BESIDE_INSIDE });
  for (const [x, y, z] of CHUTE_ENDS) assert.equal(s.core.RegionManager.blocked(new s.core.Location(x, y, z), null), false, `${x},${y}`);
});

test("a table's rows come out by their weight", async (t) => {
  const s = await thief(t, { at: BESIDE_INSIDE, inventory: ["Ogre coffin key"] });
  const found = new Set();
  for (let step = 0; step < 100; step++) {
    s.player.getInventory().resetItems();
    s.player.getInventory().add(new s.core.Item(s.core.ItemIdentifiers.OGRE_COFFIN_KEY, 1));
    const mock = roll(t, (step + 0.5) / 100);
    click(s, INSIDE, "Open");
    await s.ticks(1);
    mock.mock.restore();
    for (const item of s.player.getInventory().getValidItems()) found.add(s.core.CacheDefinitions.getItem(item.getId()).name);
    await s.ticks(OPEN_TICKS);
  }
  for (const name of ["Zogre bones", "Fayrg bones", "Raurg bones", "Ourg bones", "Coins", "Steel pickaxe", "Black nails", "Damaged armour", "Uncut jade"]) {
    assert.ok(found.has(name), `${name}: ${[...found]}`);
  }
  assert.ok([...found].some((name) => /clue|scroll box/i.test(name)), "an easy clue");
});
