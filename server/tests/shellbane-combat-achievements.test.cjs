// From server/: node --test tests/shellbane-combat-achievements.test.cjs (after yarn build).
//
// The Shellbane gryphon's own Combat Achievements, earned and failed in its cave in a real, headless world: the
// cave entrance, its attacks, corrosive spit, knockbacks and whirlwinds, its respawns, and its death. Supplied:
// the account, gear and Slayer task, and the player's hitpoints between ticks. The player fights with the hit
// that kills it only, so a fight lasts as long as the test says.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const { bossVisit } = require("./helpers/boss-visit.cjs");

// Every kill here would otherwise write the world's records in data/saves.
const Scoreboard = require("../plugins/bosses/shellbane/Scoreboard.ShellbaneGryphon");
const SCOREBOARD_FILE = path.join(os.tmpdir(), `shellbane-ca-scoreboard-${process.pid}.json`);
Scoreboard._useFile(SCOREBOARD_FILE);
after(() => fs.rmSync(SCOREBOARD_FILE, { force: true }));

const Common = require("../plugins/bosses/shellbane/Common.ShellbaneGryphon");
const Cave = require("../plugins/bosses/shellbane/Cave.ShellbaneGryphon");
const State = require("../plugins/skills/slayer/State.Slayer");
const ENTRANCE = [3176, 2477];
const EXIT = [3167, 8873];
const GRYPHONS_TASK = 128;
/** 50.3 kg with a whip; the leather body in its place leaves 28 kg. */
const HEAVY = ["Granite helm", "Granite body", "Granite legs", "Granite shield", "Abyssal whip"];
const SPEEDRUN_TICKS = 1250;

async function enter(t, setup = {}) {
  const v = await bossVisit(t, { at: [3176, 2476], quests: { "Troubled Tortugans": "complete" }, equipment: ["Abyssal whip"], ...setup });
  State.setVarp(v.player, "slayer_target", GRYPHONS_TASK);
  State.setVarp(v.player, "slayer_count", 200);
  goIn(v);
  return v;
}

function goIn(v) {
  v.input(() => v.clickObject(Common.ids.locs.entrance, ENTRANCE, "Enter"));
  v.until(() => Cave.caveOf(v.player)?.boss, 10, "in the cave");
  v.cave = Cave.caveOf(v.player);
  v.enteredCycle = v.core.World.getProcessCycle();
}

function leave(v) {
  v.input(() => v.clickObject(Common.ids.locs.exit, EXIT, "Exit"));
  v.until(() => !Cave.caveOf(v.player), 60, "outside");
}

const killCount = (v) => Number(v.player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0;

/** Its next life, `ticks` long before the hit that kills it. */
function kill(v, ticks = 1) {
  const { cave } = v;
  v.until(() => cave.boss?.isRegistered(), 30, "it is there");
  const kills = killCount(v);
  v.ticks(ticks);
  v.lethalHit(cave.boss);
  v.until(() => killCount(v) === kills + 1, 20, "it dies");
}

const now = (v) => v.core.World.getProcessCycle() - v.enteredCycle;

test("Dry Cleaning: everything taken off while the spit corrodes it earns the kill's task; letting it run out doesn't", async (t) => {
  const cleaned = await enter(t);
  const corroding = (v) => v.cave.fight.corrosion !== null;
  cleaned.until(() => corroding(cleaned), 3000, "its spit lands");
  cleaned.input(() => cleaned.remove());
  assert.equal(corroding(cleaned), false);
  assert.ok(!cleaned.earned.includes("Dry Cleaning"), "nothing before the kill");
  kill(cleaned);
  assert.ok(cleaned.earned.includes("Dry Cleaning"));

  const v = await enter(t, { equipment: ["Abyssal whip", "Leather body"] });
  v.until(() => corroding(v), 3000, "its spit lands");
  v.input(() => v.remove(v.core.ItemIdentifiers.LEATHER_BODY));
  assert.equal(corroding(v), true, "one item off isn't enough");
  // Another spit would start the corrosion again: the player steps aside from each.
  let side = 1;
  const dodge = () => {
    const at = v.player.getLocation();
    if (!v.cave.fight.spit?.tile.equals(at)) return;
    v.stand(at.transform(side, 0));
    side = -side;
  };
  for (let i = 0; i < 60 && corroding(v); i++) {
    dodge();
    v.tick();
  }
  assert.equal(corroding(v), false, "it runs out");
  dodge();
  v.input(() => v.remove());
  kill(v);
  assert.ok(!v.earned.includes("Dry Cleaning"));
});

test("a kill tells its count first, then the tasks it finishes, in one tick", async (t) => {
  const v = await enter(t);
  kill(v, 0);
  assert.deepEqual(v.killLines(), ["Your Shellbane gryphon kill count is: 1.", "Perfect Shellbane"]);
});

test("a player who drops out as it dies, never hit by it, leaves with the kill and its task", async (t) => {
  const v = await enter(t);
  let left = null;
  v.PM.createApi("ShellbaneLeaving").onPlayerLogout(({ player }) => {
    if (player === v.player) left = { kills: killCount(v), earned: [...v.earned] };
  });
  v.lethalHit(v.cave.boss);
  v.tick();
  assert.equal(killCount(v), 0, "still dying");
  v.core.World.getRemovePlayerQueue().push(v.player); // as a lost connection does
  v.until(() => left, 20, "they leave the world");
  assert.deepEqual(left, { kills: 1, earned: ["Perfect Shellbane"] });
});

test("Perfect Shellbane is met by exactly the kills in which nothing hurt", async (t) => {
  const v = await enter(t);
  const outcomes = new Set();
  for (let n = 0; n < 30; n++) {
    v.until(() => v.cave.boss?.isRegistered(), 30, "it is there");
    v.hurt = 0;
    v.met.length = 0;
    kill(v, (n * 7) % 50);
    assert.equal(v.met.includes("Perfect Shellbane"), v.hurt === 0, `kill ${n + 1} lost ${v.hurt} hitpoints`);
    outcomes.add(v.hurt === 0);
  }
  assert.equal(outcomes.size, 2, "both kinds of kill were seen");
});

test("Featherweight Fighter: five kills under 40 kg in one visit; a kill with heavier gear worn at any time isn't one", async (t) => {
  const v = await enter(t, { equipment: HEAVY, inventory: ["Leather body"] });
  const { LEATHER_BODY, GRANITE_BODY } = v.core.ItemIdentifiers;
  kill(v);
  v.input(() => v.clickItem(LEATHER_BODY, "Wear"));
  for (let n = 1; n <= 4; n++) kill(v);
  v.until(() => v.cave.boss?.isRegistered(), 30, "it is there");
  v.ticks(1);
  v.input(() => v.clickItem(GRANITE_BODY, "Wear"));
  v.ticks(1);
  v.input(() => v.clickItem(LEATHER_BODY, "Wear"));
  kill(v);
  assert.ok(!v.earned.includes("Featherweight Fighter"), "six kills, four of them light");
  kill(v);
  assert.ok(v.earned.includes("Featherweight Fighter"));
});

test("Shellbane Speedrunner: the tenth kill at 12:30 from entering earns it, a tick later doesn't", async (t) => {
  for (const late of [0, 1]) {
    const v = await enter(t);
    let deathTicks = 0;
    for (let n = 1; n <= 9; n++) {
      v.until(() => v.cave.boss?.isRegistered(), 30, "it is there");
      v.ticks(3); // up, so its death takes as long as the tenth's
      const before = now(v);
      kill(v, 0);
      deathTicks = now(v) - before;
    }
    assert.ok(!v.earned.includes("Shellbane Speedrunner"));
    v.until(() => now(v) === SPEEDRUN_TICKS + late - deathTicks, SPEEDRUN_TICKS, "time to strike");
    kill(v, 0);
    assert.equal(now(v), SPEEDRUN_TICKS + late);
    assert.equal(v.earned.includes("Shellbane Speedrunner"), late === 0);
  }
});

test("Shellbane Survivor, Speedrunner and Featherweight Fighter count one visit: leaving starts them again", async (t) => {
  const v = await enter(t);
  for (let n = 1; n <= 4; n++) kill(v);
  leave(v);
  goIn(v);
  for (let n = 1; n <= 4; n++) kill(v);
  assert.ok(!v.earned.includes("Featherweight Fighter"), "eight kills, four a visit");
  for (let n = 5; n <= 9; n++) kill(v);
  assert.ok(!v.earned.includes("Shellbane Speedrunner"), "thirteen kills, nine this visit");
  for (let n = 10; n <= 24; n++) kill(v);
  assert.deepEqual(["Featherweight Fighter", "Shellbane Speedrunner"].filter((task) => !v.earned.includes(task)), []);
  assert.ok(!v.earned.includes("Shellbane Survivor"), "28 kills, 24 this visit");
  kill(v);
  assert.ok(v.earned.includes("Shellbane Survivor"));
});
