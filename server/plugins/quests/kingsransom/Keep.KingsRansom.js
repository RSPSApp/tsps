/**
 * King's Ransom: out of the cell and up Keep Le Faye (recording local 1003265, ticks 2431-3301): the guard's hair clip,
 * the lock (interface 588, kr_picklock), the keep's stairs and doors, Mordred and the nine boxes.
 */
const { giveReward } = require("../QuestRuntime");
const { STAGE, VARBIT } = require("./State.KingsRansom");
const { playerSays, says, statement, run, linesOf } = require("./Script.KingsRansom");
const createRiddle = require("./Riddle.KingsRansom");
const { KEEP, within } = require("./Talk.KingsRansom");

const TELEGRAB = 1168;
const TELEGRAB_FX = { seq: 723, cast: 142, travel: 143, impact: 144, start: 48, end: 76, from: 140, to: 160, impactHeight: 100, sound: 3006, hit: 3007 };
const CELL_DOOR = { x: 1904, y: 4273 };
const INSIDE_KEEP = [1696, 4263, 0];
const OUT_OF_THE_KEEP = [2763, 3401, 0];
const KEEP_DOOR_SOUND = 62;
const CLIMB_UP = 828;
const LOCK = { tumblers: ["kr_tumb_1", "kr_tumb_2", "kr_tumb_3", "kr_tumb_4"], up: "kr_arrow_up", down: "kr_arrow_down", check: "kr_check_btn", top: 5,
  pick: 3823, checked: 3819, chosen: 27974, other: 12611, rows: 10 };
/** Stairs: [loc, plane climbed from, y of the loc] -> [plane, y] landed on; the column is kept. */
const STAIRS = new Map([["25786,0,4259", [1, 4262]], ["25786,1,4253", [2, 4256]], ["25787,1,4260", [0, 4258]], ["25787,2,4254", [1, 4252]]]);
const THROWN_TO = [2589, 3231, 0];
const TRAP_DAMAGE = 5;
/** The share of a random skill's current level a trap takes: 73 to 55, 58 to 44, 59 to 45, 46 to 35 (recorded). */
const TRAP_DRAIN = 0.25;
const GRAIL_BOX = 8;
const JUNK_BOXES = new Set([3, 6]);
const TRAPPED_BOXES = new Set([2, 5, 9]);
const HAIR_GUARD = "GUARD_62";

module.exports = function createKeep(api, state, script, Scenes, capture) {
  const { CacheDefinitions, Graphic, GraphicHeight, HitDamage, HitMask, ItemIdentifiers: I, Location, Misc, NpcIdentifiers: N, ObjectIdentifiers: O,
    Projectile, Skill } = api.core;
  const say = (player, ...steps) => script.alone(player, N.MERLIN, steps);
  const carries = (player, id) => player.getInventory().getAmount(id) > 0;
  const random = (max) => Math.floor(Math.random() * (max + 1));

  // --- the hair clip ----------------------------------------------------------------------------------------------------

  /** Telekinetic Grab through the bars (t2431): the clip comes with the cast. */
  function grab(event) {
    const { player, npc } = event;
    if (event.spellId !== TELEGRAB) return;
    const id = npc.getId();
    if (id === N.RENEGADE_KNIGHT_2) {
      event.handled = true;
      player.sendMessage("You can't use Telekinetic Grab on them.");
      return;
    }
    const stage = state.stage(player);
    if (id !== N[HAIR_GUARD] || stage < STAGE.JAIL || stage >= STAGE.COMPLETE) return;
    event.handled = true;
    // Wiki, Hair clip: one is enough, wherever it is kept.
    if (api.core.Bank.owns(player, I.HAIR_CLIP)) { player.sendMessage("You already have a hair clip."); return; } // ours
    if (player.getInventory().getFreeSlots() < 1) { player.sendMessage("You don't have enough inventory space."); return; } // ours
    if (!event.consumeRunes()) return;
    const from = player.getLocation().clone(), to = npc.getLocation().clone();
    const fx = TELEGRAB_FX;
    player.setPositionToFace(to);
    Scenes.animate(player, fx.seq);
    player.performGraphic(new Graphic(fx.cast, 0, GraphicHeight.HIGH));
    new Projectile(from, to, null, fx.travel, fx.start, fx.end, fx.from / 4, fx.to / 4, player.getPrivateArea()).sendProjectile();
    player.getPacketSender().sendGlobalGraphic(Graphic.delayed(fx.impact, fx.end, fx.impactHeight), to);
    Scenes.sound(player, fx.sound);
    Scenes.sound(player, fx.hit, fx.end);
    giveReward(player, I.HAIR_CLIP, 1);
  }

  // --- the lock ---------------------------------------------------------------------------------------------------------

  const GROUP = CacheDefinitions.getInterfaceId("kr_picklock");
  const uid = (name) => CacheDefinitions.getComponentId(`kr_picklock:${name}`);
  /** kr_chart_<tumbler>_<guess>: a pick for each tumbler of each guess. */
  const CHART = Array.from({ length: LOCK.rows }, (_, row) => LOCK.tumblers.map((_name, index) => uid(`kr_chart_${index + 1}_${row + 1}`)));
  const RIGHT = 11685, ELSEWHERE = 11683, NOWHERE = 11684; // kr_lockpick_green, _blue, _red
  const TUMBLERS = LOCK.tumblers.map(uid), UP = uid(LOCK.up), DOWN = uid(LOCK.down), CHECK = uid(LOCK.check);
  /** player -> { answer, at, current, guesses, chart } from the lock's first look until it opens (live keeps it for a second try). */
  const locks = new Map();

  function cellDoor(player, option, itemId = null) {
    if (itemId === null && option !== "Open") return false;
    const stage = state.stage(player);
    if (stage < STAGE.JAIL || stage >= STAGE.COMPLETE) return false;
    if (stage >= STAGE.CELL_OPEN) {
      player.sendMessage("The door is already unlocked.");
      leaveCell(player);
      return true;
    }
    if (stage < STAGE.MERLIN_OUT) {
      say(player, ...linesOf(script.variant("the-round-tables-have-turned-trying-to-open-the-cell-door")));
      return true;
    }
    if (![I.HAIR_CLIP, I.LOCKPICK, I.LOCKPICK_2].some((id) => carries(player, id))) {
      say(player, statement("You need a lockpick of some kind to open this door."));
      return true;
    }
    openLock(player);
    return true;
  }

  function openLock(player) {
    let lock = locks.get(player);
    if (!lock) {
      lock = { answer: LOCK.tumblers.map(() => random(LOCK.top)), at: LOCK.tumblers.map(() => 0), current: 1, guesses: 0, chart: [] };
      locks.set(player, lock);
    }
    lock.answer.forEach((value, index) => state.varbit(player, VARBIT.ANSWER_1 + index, value));
    player.getPacketSender().sendInterface(GROUP);
    // Ours: opened again, it shows what was tried (live was only seen to open it fresh).
    lock.chart.forEach((_marks, row) => drawGuess(player, lock, row));
    if (lock.guesses || lock.current > 1) drawChosen(player, lock);
  }

  /** The chosen tumbler is lit, on every click (t2455, t2486). */
  function drawChosen(player, lock) {
    TUMBLERS.forEach((id, index) => player.getPacketSender().sendInterfaceColour(id, index === lock.current - 1 ? LOCK.chosen : LOCK.other));
  }

  function drawGuess(player, lock, row) {
    lock.chart[row].forEach((pick, index) => player.getPacketSender().sendItemOnInterfaces(CHART[row][index], pick, 0));
  }

  /** Green for the right height, blue for one that is another tumbler's, solved or not, red for neither (t2509, t2543). */
  function markGuess(player, lock) {
    const row = (lock.guesses - 1) % LOCK.rows; // ours: an eleventh guess starts the chart over
    lock.chart[row] = lock.at.map((height, index) => (height === lock.answer[index] ? RIGHT : lock.answer.includes(height) ? ELSEWHERE : NOWHERE));
    drawGuess(player, lock, row);
  }

  function press({ player, buttonId }) {
    const lock = locks.get(player);
    if (!lock) return true;
    const tumbler = TUMBLERS.indexOf(buttonId);
    if (buttonId === CHECK) return check(player, lock);
    Scenes.sound(player, LOCK.pick);
    if (tumbler >= 0) {
      lock.current = tumbler + 1;
      state.varbit(player, VARBIT.TUMBLER, lock.current);
      drawChosen(player, lock);
      return true;
    }
    const index = lock.current - 1;
    const next = lock.at[index] + (buttonId === UP ? 1 : -1);
    if (next < 0) player.sendMessage("The tumbler can't go any lower.");
    else if (next > LOCK.top) player.sendMessage("The tumbler can't go any higher."); // ours, after the lower one
    else {
      lock.at[index] = next;
      state.varbit(player, VARBIT.POSITION_1 + index, next);
    }
    return true;
  }

  function check(player, lock) {
    Scenes.sound(player, LOCK.checked);
    if (lock.answer.some((value, index) => value !== lock.at[index])) {
      lock.guesses = Math.min(lock.guesses + 1, 255);
      state.varbit(player, VARBIT.GUESSES, lock.guesses);
      player.sendMessage("That wasn't the correct combination of tumblers. Try again.");
      markGuess(player, lock);
      return true;
    }
    state.advance(player, STAGE.CELL_OPEN);
    player.sendMessage("You succeed in unlocking the door.");
    player.getPacketSender().sendInterfaceRemoval();
    leaveCell(player);
    return true;
  }

  function leaveCell(player) {
    Scenes.travel(player, INSIDE_KEEP, { rest: 1, shown: () => { clearLock(player); Scenes.animate(player, CLIMB_UP); } });
  }

  function clearLock(player) {
    if (!locks.delete(player)) return;
    for (let id = VARBIT.ANSWER_1; id < VARBIT.ANSWER_1 + 4; id++) state.varbit(player, id, 0);
    for (let id = VARBIT.POSITION_1; id <= VARBIT.GUESSES; id++) state.varbit(player, id, 0);
  }

  // --- the keep ---------------------------------------------------------------------------------------------------------

  /** The outer door leaves for good; Morgan's hold is on the way back in (t2944). */
  function keepDoor(request) {
    const { player, objectId, location } = request;
    if (objectId !== O.LARGE_DOOR && objectId !== O.LARGE_DOOR_2) return false;
    if (within(player.getLocation(), KEEP) && within(location, KEEP)) {
      if (state.stage(player) < STAGE.CELL_OPEN) return false;
      request.handled = true;
      Scenes.sound(player, KEEP_DOOR_SOUND);
      player.moveTo(new Location(...OUT_OF_THE_KEEP));
      return true;
    }
    if (location?.x === OUT_OF_THE_KEEP[0] && location?.y === OUT_OF_THE_KEEP[1] && state.hunted(player)) {
      request.handled = true;
      capture.backToJail(player);
      return true;
    }
    return false;
  }

  function stairs(request) {
    const at = request.object?.getLocation?.();
    const landing = at && within(at, KEEP, [0, 1, 2]) ? STAIRS.get(`${request.objectId},${at.getZ()},${at.getY()}`) : null;
    if (!landing) {
      if (request.objectId !== O.LADDER_328) return false;
      request.handled = true;
      say(request.player, statement("Why would you want to go back to jail?"));
      return true;
    }
    request.handled = true;
    const { player } = request;
    const x = player.getLocation().getX();
    const column = Math.min(Math.max(x, at.getX()), at.getX() + 1);
    const start = player.getLocation().clone();
    Scenes.later(player, 1, () => {
      if (Scenes.alive(player) && player.getLocation().equals(start)) player.moveTo(new Location(column, landing[1], landing[0]));
    });
    return true;
  }

  /** Mordred, talked to in the keep, fights whoever came (t3140). */
  function mordred(event) {
    const { player, npc } = event;
    if (event.npcId !== N.SIR_MORDRED || !within(npc?.getLocation?.(), KEEP, [2])) return false;
    event.handled = true;
    script.play(event, [
      says("Sir Mordred", N.SIR_MORDRED, "You DARE to invade MY stronghold?!?! Have at thee knave!!!"),
      run((who) => npc.getCombat().attack(who)),
    ]);
    return true;
  }

  // --- the boxes --------------------------------------------------------------------------------------------------------

  const grailWanted = (player) => state.stage(player) >= STAGE.CELL_OPEN && state.stage(player) < STAGE.COMPLETE;
  const holdsGrail = (player) => carries(player, I.HOLY_GRAIL);
  const riddle = createRiddle(api, { onChoose: choose, isActive: (player) => grailWanted(player) && !holdsGrail(player) });

  function table(player, option) {
    if (option !== "Search" || !grailWanted(player)) return false;
    if (holdsGrail(player)) {
      // A grail brought from elsewhere counts too.
      state.advance(player, STAGE.GRAIL);
      say(player, statement("You already possess the Holy Grail."));
    } else riddle.show(player);
    return true;
  }

  /** Returns what follows once the boxes have closed, or null to leave them open. */
  function choose(player, number) {
    if (number === GRAIL_BOX) {
      if (player.getInventory().getFreeSlots() < 1) { player.sendMessage("You don't have enough inventory space."); return null; } // ours
      giveReward(player, I.HOLY_GRAIL, 1);
      state.advance(player, STAGE.GRAIL);
      const [, thought] = script.variant("prison-break-solving-the-riddle-and-finding-the-grail");
      return () => say(player, statement("The Holy Grail drops into your pack."), playerSays(thought.player));
    }
    if (TRAPPED_BOXES.has(number)) return () => trap(player);
    if (JUNK_BOXES.has(number)) {
      giveReward(player, I.BROKEN_ARROW, 1);
      player.sendMessage("Just a bit of junk.");
    } else player.sendMessage("The box is empty.");
    return null;
  }

  function trap(player) {
    if (Scenes.held(player)) return;
    Scenes.hold(player);
    const at = player.getLocation();
    Scenes.puff(player, [at.getX(), at.getY(), at.getZ()]);
    Scenes.later(player, 1, () => {
      Scenes.release(player);
      if (!Scenes.alive(player)) return;
      player.sendMessage("A powerful magic seizes you and throws you from Keep Le Faye.");
      player.getMovementQueue().reset();
      player.moveTo(new Location(...THROWN_TO));
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(TRAP_DAMAGE, HitMask.RED)]);
      const skills = player.getSkillManager();
      const drained = Misc.randomElement(Object.values(Skill).filter((skill) => skill?.getIndex && skill !== Skill.HITPOINTS && skill !== Skill.PRAYER));
      const level = skills.getCurrentLevel(drained);
      skills.setCurrentLevel(drained, level - Math.floor(level * TRAP_DRAIN), true);
    });
  }

  function object(event, option) {
    const { player, objectId, location } = event;
    if (objectId === O.METAL_DOOR && location?.x === CELL_DOOR.x && location?.y === CELL_DOOR.y) return cellDoor(player, option);
    if (objectId === O.TABLE_33 && within(location, KEEP, [2])) return table(player, option);
    return false;
  }

  function door(request) {
    const { player, objectId, location } = request;
    if (objectId !== O.METAL_DOOR || location?.x !== CELL_DOOR.x || location?.y !== CELL_DOOR.y) return keepDoor(request);
    if (!cellDoor(player, "Open")) return false;
    request.handled = true;
    return true;
  }

  function useOnDoor(event) {
    if (event.objectId !== O.METAL_DOOR || event.location?.x !== CELL_DOOR.x || event.location?.y !== CELL_DOOR.y) return false;
    if (![I.HAIR_CLIP, I.LOCKPICK, I.LOCKPICK_2].includes(event.itemId)) return false;
    if (!cellDoor(event.player, null, event.itemId)) return false;
    event.handled = true;
    return true;
  }

  function register() {
    api.onSpellOnNpc(grab);
    api.onInterfaceActionButton([...TUMBLERS, UP, DOWN, CHECK], press);
    api.onPlayerLogout(({ player }) => locks.delete(player));
  }

  return { register, object, door, stairs, useOnDoor, mordred };
};
Object.assign(module.exports, { INSIDE_KEEP, THROWN_TO, LOCK });
