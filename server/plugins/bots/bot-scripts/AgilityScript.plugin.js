"use strict";

// Bot script: run an Agility course lap after lap. The next obstacle is the one after the last
// crossed in order (the script counts them itself: an obstacle is crossed when its Agility experience arrives); after a
// fall, or from anywhere off the course, it walks back to the first obstacle. Marks of grace on its
// floor are picked up. Through the player SDK only.

const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The course to run: by key, or the highest-level one the bot's Agility allows ("best"). */
function chooseCourse(S, key, level) {
  const courses = S.agilityCourses();
  if (key !== "best") return courses.find((course) => course.key === key) ?? null;
  // The Wilderness course is left to players: a actions there is a PK's free loot.
  const fitting = courses.filter((course) => course.level <= level && course.key !== "wilderness");
  return fitting[fitting.length - 1] ?? null;
}

const idsAt = (course, index) => new Set(course.obstacles.filter((obstacle) => obstacle.index === index).flatMap((obstacle) => obstacle.objects));

/** The nearest obstacle with one of these ids on the bot's floor that it can see, or null. */
function visibleObstacle(sdk, ids) {
  const me = sdk.getPlayer();
  return sdk.getNearbyLocs({ radius: 20 })
    .filter((loc) => ids.has(loc.id) && (loc.z ?? me.z) === me.z && (loc.options ?? []).length)
    .sort((a, b) => near(a, me) - near(b, me))[0] ?? null;
}

async function pickUpMarks({ sdk, actions }) {
  const mark = sdk.findGroundItem(/^mark of grace$/i, { radius: 8 });
  if (mark && (mark.z ?? sdk.getPlayer().z) === sdk.getPlayer().z) await actions.pickupItem(mark).catch(() => null);
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = sdk;
  const self = S.self();
  const course = chooseCourse(S, params.course, S.maxLevel(self, "agility"));
  if (!course) throw new Error(params.course === "best" ? "No Agility course fits the bot's level" : `No Agility course '${params.course}'`);
  const last = Math.max(...course.obstacles.map((obstacle) => obstacle.index));
  state.laps ??= 0;
  let misses = 0;
  log(`Running ${course.name}`);
  while (!params.laps || state.laps < params.laps) {
    if (sdk.getPlayer().hitpoints < sdk.getPlayer().maxHitpoints / 2) await actions.eatFood();
    await pickUpMarks(ctx);
    const lap = state.lap?.course === course.key ? state.lap : null; // the script's own count of the obstacles it crossed
    const next = lap && lap.index < last ? lap.index + 1 : 1;
    const ids = idsAt(course, next);
    const obstacle = misses < 2 ? visibleObstacle(sdk, ids) : null;
    if (!obstacle) {
      // Fallen off, or not at the course yet: back to the first obstacle.
      const start = S.nearestIndexedObject(self, [...idsAt(course, 1)]);
      if (!start) throw new Error(`Cannot find ${course.name}'s first obstacle`);
      const walked = await actions.walkTo(start.x, start.y, 2, { z: start.z });
      if (!walked.success) throw new Error(`Cannot get to ${course.name}: ${walked.message}`);
      const first = visibleObstacle(sdk, idsAt(course, 1));
      if (first) await actions.interactLoc(first, first.options[0]);
      state.lap = null;
      misses = 0;
      continue;
    }
    const before = sdk.getSkillXp("agility");
    await actions.interactLoc(obstacle, obstacle.options[0]);
    const moved = await sdk.waitForCondition(() => sdk.getSkillXp("agility") > before, 30).then(() => true, () => false);
    if (!moved) {
      misses += 1;
      state.lap = null; // not crossed (a fall, or it never got there): start the course over
      continue;
    }
    misses = 0;
    state.lap = next === last ? null : { course: course.key, index: next };
    if (next === last) {
      state.laps += 1;
      log(`Lap ${state.laps} of ${course.name}`);
    }
  }
  return "stop";
}

const agility = {
  id: "agility",
  name: "Agility course",
  members: true,
  description: "Runs an Agility course lap after lap: the next obstacle in order, back to the start after a fall, marks of grace picked up.",
  params: {
    course: { type: "string", label: "Course key (gnome, draynor, varrock ...) or best for its level", default: "best" },
    laps: { type: "number", label: "Laps before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "AgilityScript",
  description: "Player script: Agility courses.",
  members: true,
  script: agility,
  run,
  chooseCourse,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(agility));
  },
};
