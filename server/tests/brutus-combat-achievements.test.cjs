// From server/: node --test tests/brutus-combat-achievements.test.cjs (after yarn build).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const { bossVisit } = require("./helpers/boss-visit.cjs");
let events, finished;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Data({ core: PluginManager.getCoreApi() });
  events = new Map();
  require("../plugins/achievements/combatachievements/tasks/Brutus.CombatAchievements")({
    onCustomEvent: (name, handler) => events.set(name, [...(events.get(name) ?? []), handler]),
    emitCustomEvent: (name, event) => { assert.equal(name, "combat-achievements:complete"); finished.push(event.task); },
  });
});

function player(equipment = []) {
  return { getEquipment: () => ({ getItems: () => equipment }) };
}

function emit(name, event) {
  for (const handler of events.get(name) ?? []) handler(event);
}

/** The tasks his death finishes, `ticks` after he entered. */
function slain(player, ticks = 10) {
  finished = [];
  emit("ides-of-milk:brutus-slain", { player, ticks });
  return finished;
}

test("a bare, unhurt and quick kill finishes the three Brutus tasks, by their current cache definitions", () => {
  assert.equal(Data.taskNamed("Beef vs Beef").id, 635);
  assert.equal(Data.taskNamed("Smarter than a Cow").id, 636);
  assert.equal(Data.taskNamed("Brutus Speed-Trialist").id, 634);
  assert.equal(Data.taskNamed("Brutus Speed-Trialist").description, "Kill Brutus in less than 2 seconds.");
  const p = player();
  assert.deepEqual(slain(p, 1), [], "a fight whose start was never told finishes nothing");
  emit("ides-of-milk:brutus-spawn", { player: p });
  assert.deepEqual(slain(p, 3), ["Beef vs Beef", "Smarter than a Cow", "Brutus Speed-Trialist"]);
});

test("Beef vs Beef allows bare kills and manual casts, but rejects gear, food or potions", () => {
  const p = player();
  emit("ides-of-milk:brutus-spawn", { player: p });
  assert.deepEqual(slain(p), ["Beef vs Beef", "Smarter than a Cow"], "manual casts do not count as Brutus attacks");

  emit("food:eaten", { player: p });
  assert.deepEqual(slain(p), ["Smarter than a Cow"]);

  const q = player();
  emit("ides-of-milk:brutus-spawn", { player: q });
  emit("potions:drunk", { player: q });
  assert.deepEqual(slain(q), ["Smarter than a Cow"]);

  const geared = player([{ getId: () => 100 }]);
  emit("ides-of-milk:brutus-spawn", { player: geared });
  assert.deepEqual(slain(geared), ["Smarter than a Cow"]);

  const equippedDuringFight = player();
  emit("ides-of-milk:brutus-spawn", { player: equippedDuringFight });
  equippedDuringFight.getEquipment = () => ({ getItems: () => [{ getId: () => 100 }] });
  emit("equipment:changed", { player: equippedDuringFight });
  equippedDuringFight.getEquipment = () => ({ getItems: () => [] });
  emit("equipment:changed", { player: equippedDuringFight });
  assert.deepEqual(slain(equippedDuringFight), ["Smarter than a Cow"]);
});

test("Smarter than a Cow fails after a successful Brutus hit, and a fresh spawn starts a new attempt", () => {
  const p = player();
  emit("ides-of-milk:brutus-spawn", { player: p });
  assert.ok(slain(p).includes("Smarter than a Cow"));
  emit("ides-of-milk:brutus-hit", { player: p });
  assert.ok(!slain(p).includes("Smarter than a Cow"));

  emit("ides-of-milk:brutus-spawn", { player: p });
  assert.ok(slain(p).includes("Smarter than a Cow"));
});

test("Brutus Speed-Trialist takes the fight's own time, under two seconds", () => {
  const p = player();
  for (const [ticks, passes] of [[2, true], [3, true], [4, false]]) {
    emit("ides-of-milk:brutus-spawn", { player: p });
    assert.equal(slain(p, ticks).includes("Brutus Speed-Trialist"), passes, `${ticks} ticks`);
  }
});

// The rest runs in a real, headless world (helpers/boss-visit.cjs): the gate, his entry, the hits and his death.
// Supplied: the account and gear, and the hit that kills him.
const GATE = { id: 60763, tile: [3262, 3294] };

async function release(t, setup = {}) {
  const v = await bossVisit(t, {
    at: [3262, 3295], quests: { "The Ides of Milk": "complete" }, attributes: { "ides-of-milk:dont-ask-again": 1 }, equipment: ["Dragon halberd"], ...setup,
  });
  v.entered = null;
  v.PM.createApi("BrutusEnters").onCustomEvent("ides-of-milk:brutus-spawn", (event) => {
    if (event.player === v.player) v.entered = v.core.World.getProcessCycle();
  });
  v.input(() => v.clickObject(GATE.id, GATE.tile, "Release"));
  return v;
}

const bull = (v) => [...v.player.getArea().getNpcs()].find((npc) => npc.getHitpoints() > 0 && /^(Demonic )?Brutus$/.test(npc.getDefinition().getName()));

/** Waits for him to enter, then lands the killing hit `ticks` ticks later. */
function killIn(v, ticks) {
  v.until(() => v.entered !== null, 200, "he enters");
  const { entered } = v;
  v.entered = null;
  v.messages.length = 0;
  v.lines.length = 0;
  v.until(() => v.core.World.getProcessCycle() === entered + ticks - 1, 50, "time to strike");
  v.lethalHit(bull(v));
  v.until(() => v.messages.some((text) => text.startsWith("Fight duration")), 20, "he dies");
  return v.messages.find((text) => text.startsWith("Fight duration")).replace(/<[^>]*>/g, "");
}

test("Brutus Speed-Trialist: killed three ticks after he enters earns it, four is over two seconds", async (t) => {
  const v = await release(t);
  assert.equal(killIn(v, 4), "Fight duration: 0:02.40 (new personal best)");
  assert.ok(!v.met.includes("Brutus Speed-Trialist") && !v.earned.includes("Brutus Speed-Trialist"));
  assert.equal(killIn(v, 3), "Fight duration: 0:01.80 (new personal best)", "his next one, and not the time his death takes");
  assert.ok(v.earned.includes("Brutus Speed-Trialist"));
  assert.equal(killIn(v, 2), "Fight duration: 0:01.20 (new personal best)");
});

test("a kill tells its count and its duration first, then the tasks it finishes, in one tick", async (t) => {
  const v = await release(t, { equipment: [] });
  killIn(v, 3);
  assert.deepEqual(v.killLines(), [
    "Your Brutus kill count is: 1.", "Fight duration: 0:01.80 (new personal best)",
    "Brutus Novice", "Beef vs Beef", "Smarter than a Cow", "Brutus Speed-Trialist",
  ]);
});
