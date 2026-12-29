"use strict";

/**
 * The stray dog's three walks: from the bank to her den, from there to the Cooks' Guild, and from the goblins to the outlaws'
 * camp. Both recordings of the quest give the same ones (docs/quests/a-ruff-situation/README.md). Every third tick from her
 * stage on she looks round for her player: within three tiles she makes her near sound and sets off on the next leg three ticks
 * later, further off she barks and waits. She makes the near sound twice before the first leg.
 */
const LOOK_TICKS = 3;
const NEAR_TILES = 3;
/** Looks between two barks for a player who stays away. Ours: neither recording keeps her waiting for more than two. */
const BARK_LOOKS = 4;
const BARK = { text: "Arf arf!", animation: 4776, sound: 12120 };
const WHINE = { text: "Whine", sound: 12128 };
const SNIFF = { text: "Sniff sniff", animation: 4774 };
const SOUND_RANGE = 10;
/** `arrive`: ticks from the look that finds the player beside her at the end to what comes next. */
const WALKS = {
  den: { near: WHINE, arrive: 1, face: [3196, 3416] },
  cook: { near: SNIFF, arrive: 2, face: [3147, 3456] },
  third: { near: SNIFF, arrive: 1, face: [3136, 3468] },
};
const KEEP_FACING = "interaction:keep";

const BANKER = 16525, EXCHANGE_GUARD = 16526;
/** Two on the way to the Cooks' Guild mind her: who, where, the leg she has ended, and what is said how many ticks after her sniff. */
const BYSTANDERS = [
  { key: "bystander-banker", id: BANKER, tile: [3184, 3446], leg: 4, reset: 9,
    words: [[1, "Oi, get that mutt out of my bank!"], [3, null, "Grrrr"], [7, "Oh, er... carry on then."]] },
  { key: "bystander-guard", id: EXCHANGE_GUARD, tile: [3165, 3467], leg: 7, reset: 15,
    words: [[1, "No mutts allowed in the Grand Exchange! Keep that dog away."], [3, null, "Arf!"]] },
];

/**
 * `legsOf`: each walk's legs, a list of the tiles she is on tick by tick (the tile between, first, where a run goes round a corner).
 * `ready(player)`: whether the end of a walk may take the player on; `ended(player, name)`: what it does.
 */
module.exports = function createWalks(api, legsOf, { spawn, remove, ready, ended }) {
  const { Animation, Location, Task, TaskManager, CountdownTask } = api.core;
  /** Player -> their dog's walk. */
  const walks = new WeakMap();

  function sound(player, dog, { text, animation, sound: id }) {
    dog.forceChat(text);
    if (animation !== undefined) dog.performAnimation(new Animation(animation));
    if (id === undefined) return;
    const at = dog.getLocation();
    player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, SOUND_RANGE);
  }

  function near(player, dog) {
    const at = player.getLocation(), her = dog.getLocation();
    return at.getZ() === her.getZ() && Math.max(Math.abs(at.getX() - her.getX()), Math.abs(at.getY() - her.getY())) <= NEAR_TILES;
  }

  const later = (walk, ticks, run) => TaskManager.submit(new CountdownTask(walk, ticks, run));

  function meet(walk) {
    for (const { key, leg, words, reset } of BYSTANDERS) {
      if (walk.name !== "cook" || walk.leg !== leg) continue;
      const watcher = walk.bystanders.get(key);
      if (!watcher) continue;
      watcher.setFlag(KEEP_FACING).setMobileInteraction(walk.dog);
      later(walk, 7, () => walk.dog.forcePositionToFace(watcher.getLocation().clone()));
      later(walk, reset, () => watcher.setFlag(KEEP_FACING, false).setMobileInteraction(null));
      for (const [ticks, text, hers] of words) {
        later(walk, ticks, () => (hers ? walk.dog : walk.bystanders.get(key))?.forceChat(hers ?? text));
      }
    }
  }

  /** One look, every third tick she is not on a leg. */
  function look(player, walk) {
    const { near: greeting, arrive } = WALKS[walk.name];
    if (walk.greetings < 2) {
      walk.greetings++;
      return sound(player, walk.dog, greeting);
    }
    if (walk.leg === -1 || walk.going) {
      walk.dog.setPositionToFace(null);
      walk.going = false;
      walk.leg++;
      walk.tile = 0;
      walk.away = 0;
      return;
    }
    if (!near(player, walk.dog)) {
      if (walk.dog.getInteractingMobile() !== player) walk.dog.setPositionToFace(null).setMobileInteraction(player);
      if (walk.away++ % BARK_LOOKS === 0) sound(player, walk.dog, BARK);
      return;
    }
    if (walk.dog.getInteractingMobile() === player) walk.dog.setMobileInteraction(null);
    if (walk.leg < walk.legs.length - 1) {
      walk.going = true;
      sound(player, walk.dog, greeting);
      return meet(walk);
    }
    if (!ready(player)) return;
    walk.dog.forcePositionToFace(new Location(...WALKS[walk.name].face, 0));
    walk.arrived = true;
    later(walk, arrive, () => {
      walk.arrived = false;
      if (!ready(player) || !near(player, walk.dog)) return;
      stop(player);
      ended(player, walk.name);
    });
  }

  function tick(player, walk) {
    walk.ticks++;
    if (walk.arrived) return;
    if (walk.tile >= (walk.legs[walk.leg]?.length ?? 0) && walk.ticks % LOOK_TICKS === 0) look(player, walk);
    const next = walk.legs[walk.leg]?.[walk.tile];
    if (!next) return;
    walk.tile++;
    for (let i = 0; i < next.length; i += 2) walk.dog.getMovementQueue().addSteps(new Location(next[i], next[i + 1], 0));
  }

  function begin(player, name, dog) {
    if (walks.has(player) || !dog) return;
    dog.setFollowing(null);
    dog.setMobileInteraction(null);
    dog.setFlag(KEEP_FACING);
    dog.forcePositionToFace(player.getLocation().clone());
    dog.setMovementSteps(2);
    const walk = { name, dog, legs: legsOf[name], leg: -1, tile: 0, ticks: 0, greetings: 0, away: 0, going: false, arrived: false, bystanders: new Map() };
    walks.set(player, walk);
    if (name === "cook") for (const { key, id, tile: [x, y] } of BYSTANDERS) walk.bystanders.set(key, spawn(player, key, { id, x, y, z: 0, wanderRadius: 0 }));
    // A task, not an Area: an actor holds one area, so a box over these public streets hides
    // every other area on them, such as a PvP world's (issue 4383). It ends with the walk.
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, walk, false); }
      execute() {
        if (walks.get(player) === walk) tick(player, walk);
        if (walks.get(player) !== walk) this.stop();
      }
    })());
  }

  function stop(player) {
    const walk = walks.get(player);
    if (!walk) return;
    walks.delete(player);
    walk.dog.setFlag(KEEP_FACING, false);
    if (walk.dog.getInteractingMobile() === player) walk.dog.setMobileInteraction(null);
    TaskManager.cancelTasks(walk);
    for (const key of walk.bystanders.keys()) remove(player, key);
  }

  return { begin, stop, on: (player) => walks.has(player) };
};
