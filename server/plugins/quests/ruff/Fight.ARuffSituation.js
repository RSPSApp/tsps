"use strict";

/**
 * The outlaws' fight, as both recordings play it (docs/quests/a-ruff-situation/README.md): the stray dog growls and takes on the
 * second outlaw, who stays where he is until the player turns on him, and the first comes for the player. She barks every six
 * ticks; two ticks after each bark the outlaw she has at bay takes 0, 1 or 2 damage, sometimes silently.
 *
 * The four of them are there while the player is alive at the camp, and gone when they are not; an outlaw beaten stays beaten.
 * Ours: neither recording leaves the fight.
 */
const DOG = 16530, PUPPY = 16533;
const FIRST = 16527, SECOND = 16528;
const TILES = { [FIRST]: { x: 3136, y: 3475 }, [SECOND]: { x: 3135, y: 3475 } };
const DOG_START = { x: 3135, y: 3471 }, PUPPY_TILE = { x: 3137, y: 3476 };
/** The camp, for who is still in the fight. The distance is ours. */
const CAMP = { x: 3136, y: 3471 }, CAMP_REACH = 15;
/** The first outlaw comes for a player he sees. Ours. */
const SIGHT = 8;
const BARK_TICKS = 6, FIRST_BARK = 6, BITE_DELAY = 2;
const GROWL = { text: "Grrr", animation: 4776, sound: 12127 };
const BARK = { text: "Bark bark", animation: 14502, delay: 30 };
const OUTLAW_PARRY = 388;
/** The Wiki's six; the recordings have four of them, one worded as here where the Wiki has "apprencticeship". */
const PLEAS = [
  "Stop it!", "Come on, I don't want to attack a dog.", "Why did I give up my firemaking apprenticeship for this!", "Get off me!",
  "Can I get a hand over here?", "Leave me alone!",
];

/** `spawn(player, key, definition)`, `remove(player, key)` and `find(player, key)` are the quest's own-player NPCs. */
module.exports = function createFight(api, { spawn, remove, find }) {
  const { Animation, Direction, HitDamage, HitMask, Location, Task, TaskManager } = api.core;
  const KEYS = { [FIRST]: "outlaw-first", [SECOND]: "outlaw-second" };
  const ALL_KEYS = [...Object.values(KEYS), "fight-puppy", "fight-dog"];
  /** Player -> { ticks, on }: their fight's clock, and whether the four are there. */
  const fights = new WeakMap();

  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const atCamp = (player) => player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn() && !player.isTeleportingReturn()
    && player.getLocation().isWithinDistance(new Location(CAMP.x, CAMP.y, 0), CAMP_REACH);

  /** Beside the outlaw: north of him when he has gone for the player, south of him while he stands at the wall. */
  function standBy(dog, outlaw) {
    const at = outlaw.getLocation(), y = at.getY() === TILES[SECOND].y ? at.getY() - 1 : at.getY() + 1;
    const tile = new Location(at.getX(), y, 0);
    if (dog.getLocation().equals(tile) || dog.getMovementQueue().isMovings()) return;
    dog.getMovementQueue().addSteps(tile);
  }

  const atBay = (player, outlaw) => outlaw && outlaw.getHitpoints() > 0 && !outlaw.isDyingFunction() && outlaw.getCombat().getTarget() !== player
    && player.getCombat().getTarget() !== outlaw;

  /** Uniform rolls and linking silence to the first outlaw falling (A3190/B1503) are inferred. */
  function bite(outlaw, first) {
    const damage = Math.floor(Math.random() * 3);
    outlaw.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE)]);
    outlaw.performAnimation(new Animation(OUTLAW_PARRY));
    if (first && first.getHitpoints() > 0 && !first.isDyingFunction()) outlaw.forceChat(pick(PLEAS));
    return damage;
  }

  function tick(player, fight) {
    const dog = find(player, "fight-dog"), second = find(player, KEYS[SECOND]), at = fight.ticks++;
    if (at === 0) {
      dog.forceChat(GROWL.text);
      dog.performAnimation(new Animation(GROWL.animation));
      player.getPacketSender().sendSoundEffect(GROWL.sound, 1, 0);
      const first = find(player, KEYS[FIRST]);
      if (first && player.getLocation().isWithinDistance(first.getLocation(), SIGHT)) first.getCombat().attack(player);
    }
    if (second) {
      dog.setPositionToFace(second.getLocation());
      standBy(dog, second);
    }
    const sinceBark = at + 1 - FIRST_BARK;
    if (sinceBark < 0) return;
    // B1503 shows 18/20, B1505 shows 19/20. Infer one point back after two ticks,
    // even if clicked in between. Cancel recovery if other damage has intervened.
    if (fight.bite && sinceBark % BARK_TICKS === BITE_DELAY + 2) {
      if (second && second.getHitpoints() === second.getMaxHitpoints() - fight.bite) {
        second.heal(1);
        fight.bite--;
      } else fight.bite = 0;
    }
    if (sinceBark % BARK_TICKS === 0) {
      // Only undo the dog's own bite. A bark must never refill an injured fighter.
      if (fight.bite && atBay(player, second) && second.getHitpoints() === second.getMaxHitpoints() - fight.bite) {
        second.setHitpoints(second.getMaxHitpoints());
      }
      fight.bite = 0;
      dog.forceChat(BARK.text);
      dog.performAnimation(new Animation(BARK.animation, BARK.delay));
    } else if (sinceBark % BARK_TICKS === BITE_DELAY && atBay(player, second)) fight.bite = bite(second, find(player, KEYS[FIRST]));
  }

  function arrive(player, fight, killed) {
    for (const id of [FIRST, SECOND]) if (!killed(id)) spawn(player, KEYS[id], { id, ...TILES[id], z: 0, wanderRadius: 0 });
    spawn(player, "fight-puppy", { id: PUPPY, ...PUPPY_TILE, z: 0, wanderRadius: 0 });
    spawn(player, "fight-dog", { id: DOG, ...DOG_START, z: 0, face: Direction.NORTH.getId(), wanderRadius: 0 });
    Object.assign(fight, { on: true, ticks: 0, bite: 0 });
  }

  function depart(player) {
    const combat = player.getCombat(), theirs = ALL_KEYS.map((key) => find(player, key)).filter(Boolean);
    if (theirs.includes(combat.getTarget())) combat.reset();
    for (const key of ALL_KEYS) remove(player, key);
  }

  /** The four come and go with the player from now on. `killed(id)`: whether that outlaw is already dead. */
  function start(player, killed) {
    if (fights.has(player)) return;
    const fight = { ticks: 0, on: false };
    fights.set(player, fight);
    if (atCamp(player)) arrive(player, fight, killed);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, fight, false); }
      execute() {
        if (fights.get(player) !== fight) return this.stop();
        const here = atCamp(player);
        if (here && fight.on) return tick(player, fight);
        if (here && !(killed(FIRST) && killed(SECOND))) return arrive(player, fight, killed);
        if (!here && fight.on) {
          fight.on = false;
          depart(player);
        }
      }
    })());
  }

  function stop(player) {
    if (fights.delete(player)) depart(player);
  }

  return { start, stop, keyOf: (id) => KEYS[id], atCamp };
};
