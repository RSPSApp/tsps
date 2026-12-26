"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { inCamp, inMine, onGrounds } = require("./Places.TouristTrap");

/**
 * The Desert Mining Camp's guards: who they call out to, and the arrest.
 *
 * Recorded (rsprox 3792, rev 235, ticks 14953-14959; the quest complete): a guard two tiles off says "Hey - you with the
 * weapon and armour!" overhead and in chat, turns to the player a tick later, says "You're not allowed in here!"
 * overhead three ticks after the first line and in chat three ticks after that, then turns away. Nothing more happened
 * in the 60 ticks the player stayed, passing other guards.
 *
 * Wiki (Desert Mining Camp): weapons and armour are called out, jewellery and ammunition are not, graceful is fine
 * where it isn't in place of desert clothing, and guards attack a player only if they stand next to them. During the
 * quest the player is jailed instead; in the mine that also goes for anyone not dressed as a slave, and in the camp for
 * anyone who takes the slave clothes off in front of a guard. The words are the transcript's.
 *
 * The arrest itself is recorded after the slave's talk (rsprox.com c4d5249a ticks 14984-14992 and 002fadcb ticks
 * 2668-2676, rev 243): the search, "You are roughed up..." four ticks later, the guard's lesson overhead two ticks after
 * that and the cell after two more. Every arrest here takes that long, as they share the transcript's one passage.
 *
 * Ours, as no recording or source gives them: the range, the wait between callouts, the third line's timing, the
 * chance that the search finds a key, and that a call-out and a scene that holds the player (the ride out, the cave, the
 * winch) never overlap: a call-out does not start in one, and ends as one begins.
 */
const GUARD_IDS = new Set([4660, 4661, 4662, 4663, 4664, 4665, 4666, 4667, 4668, 4669]);
const SIGHT_RANGE = 3;
/** How far off a guard may be and still be the one speaking (a door's refusal, the cell). */
const EARSHOT = 12;
const LINE_TICKS = 3;
/** After the quest a callout is only words, and the recording has one in 68 ticks; during it, a short breather. */
const CALLOUT_COOLDOWN = 100;
const QUEST_COOLDOWN = 10;
/** Let out of the prison mine or past the gate, a player is left alone this long. */
const GRACE_TICKS = 25;
const GATE_ARREST_TICKS = 3;
/** From the search to the roughing up, then to the guard's lesson, then to the cell. */
const ROUGHED_UP_TICKS = 4;
const LESSON_TICKS = 2;
const KEY_FOUND_CHANCE = 1 / 4;

const CELL_TILE = [3285, 3034, 0];
const PRISON_MINE_TILE = [3290, 9435, 0];

const NOT_ALLOWED = "You're not allowed in here!";
const CLOTHES_LINES = ["Hey, they're interesting clothes!", "You're no slave.", "What are you doing in here?"];
const JAILED_LINE = "Into the cell you go! I hope this teaches you a lesson.";

const GRACEFUL_EXTRAS = /^graceful (hood|gloves|cape)/i;
const PRONOUNS = ["him", "her", "them"];

function createGuards(api, { isComplete, wearingSlaveClothes }) {
  const { core } = api;
  const { Equipment, ItemIdentifiers, CacheDefinitions, Task, TaskManager, World, RegionManager } = core;
  const IGNORED_SLOTS = new Set([Equipment.AMULET_SLOT, Equipment.RING_SLOT, Equipment.AMMUNITION_SLOT]);
  const ALLOWED_ITEMS = new Set([
    ItemIdentifiers.DESERT_SHIRT, ItemIdentifiers.DESERT_ROBE, ItemIdentifiers.DESERT_BOOTS,
    ItemIdentifiers.SLAVE_SHIRT, ItemIdentifiers.SLAVE_ROBE, ItemIdentifiers.SLAVE_BOOTS,
  ]);

  /** Players in the camp or the mine -> { scene, quietUntil, robes }. Nobody is watched when it is empty. */
  const watched = new Map();
  let ticking = false;
  let tick = 0;

  /** "weapon", "armour", "weapon and armour", or null for a player wearing nothing the guards mind. */
  function contraband(player) {
    let weapon = false;
    let armour = false;
    player.getEquipment().getItems().forEach((item, slot) => {
      const id = item?.getId?.() ?? -1;
      if (id <= 0 || IGNORED_SLOTS.has(slot) || ALLOWED_ITEMS.has(id)) return;
      if (slot === Equipment.WEAPON_SLOT) weapon = true;
      else if (!GRACEFUL_EXTRAS.test(CacheDefinitions.getItem(id)?.name ?? "")) armour = true;
    });
    if (weapon && armour) return "weapon and armour";
    return weapon ? "weapon" : armour ? "armour" : null;
  }

  function nearestGuard(player, range, sighted = false) {
    const at = player.getLocation();
    return World.getNpcsNear(at, range, player.getPrivateArea())
      .filter((npc) => GUARD_IDS.has(npc.getId()) && npc.getHitpoints() > 0
        && (!sighted || RegionManager.canProjectileAttackTarget(npc, player)))
      .sort((a, b) => at.getDistance(a.getLocation()) - at.getDistance(b.getLocation()))[0] ?? null;
  }

  const overhead = (guard, text) => { if (guard?.isRegistered()) guard.forceChat(text); };
  const chat = (player, text) => player.sendMessage(`Guard: ${text}`);
  const patrolled = (location) => inCamp(location) || inMine(location);

  /** Still where the guards caught them: the same side of the mine's doors, alive and logged in. */
  function stillCaught(player, scene) {
    const at = player.getLocation();
    return player.isRegistered() && player.getHitpoints() > 0 && (scene.inMine ? inMine(at) : inCamp(at));
  }

  /** The guards' three lines, then the cell. `at` is ticks from the first line. */
  function lineSteps(player, guard, lines, jailed) {
    const [first, second, third] = lines;
    const steps = [
      { at: 0, run: () => { overhead(guard, first.said); chat(player, first.said); } },
      { at: 1, run: () => guard?.setMobileInteraction(player) },
      { at: LINE_TICKS, run: () => overhead(guard, second.said) },
      { at: LINE_TICKS * 2, run: () => { chat(player, second.said); if (jailed) overhead(guard, third.said); } },
    ];
    if (jailed) steps.push({ at: LINE_TICKS * 3, run: () => { chat(player, third.written ?? third.said); jail(player); } });
    else steps.push({ at: LINE_TICKS * 2, run: () => attackIfNextTo(guard, player) });
    return steps;
  }

  function attackIfNextTo(guard, player) {
    if (!guard?.isRegistered() || guard.getCombat().getTarget()) return;
    if (guard.getLocation().getDistance(player.getLocation()) <= 1) guard.getCombat().attack(player);
  }

  function begin(player, guard, steps, kind) {
    const state = watch(player);
    if (state.scene || ObstacleRunner.isBusy(player)) return false;
    state.scene = { guard, steps: [...steps], started: tick, kind, inMine: inMine(player.getLocation()) };
    play(player, state);
    return true;
  }

  function play(player, state) {
    const { scene } = state;
    if (!stillCaught(player, scene) || ObstacleRunner.isBusy(player)) return end(player, state);
    while (scene.steps.length && tick - scene.started >= scene.steps[0].at) {
      scene.steps.shift().run();
      if (state.scene !== scene) return;
    }
    if (!scene.steps.length) end(player, state);
  }

  function end(player, state) {
    const { scene } = state;
    if (!scene) return;
    state.scene = null;
    state.quietUntil = tick + (isComplete(player) ? CALLOUT_COOLDOWN : QUEST_COOLDOWN);
    const { guard } = scene;
    if (guard?.isRegistered() && !guard.getCombat().getTarget()) guard.setMobileInteraction(null);
  }

  /** "Hey - you with the weapon!": jailed during the quest, only told off after it. */
  function callOutGear(player, guard, worn) {
    const pronoun = PRONOUNS[player.getAppearance().getPronouns()];
    begin(player, guard, lineSteps(player, guard, [
      { said: `Hey - you with the ${worn}!` },
      { said: NOT_ALLOWED },
      { said: `Quick, men, get ${pronoun}!!`, written: `Quick men, get ${pronoun}!!` },
    ], !isComplete(player)), "gear");
  }

  function callOutClothes(player, guard = nearestGuard(player, EARSHOT)) {
    return begin(player, guard, lineSteps(player, guard, CLOTHES_LINES.map((said) => ({ said })), true), "clothes");
  }

  /** The search, the keys it turns up, and the cell: Captain Siad's from the camp, the prison mine from the mine. */
  function jail(player) {
    if (ObstacleRunner.isBusy(player)) return;
    const fromMine = inMine(player.getLocation());
    const inventory = player.getInventory();
    const finds = (itemId, message) => {
      if (inventory.getAmount(itemId) < 1 || Math.random() >= KEY_FOUND_CHANCE) return;
      inventory.deleteNumber(itemId, 1);
      player.sendMessage(message);
    };
    player.getPacketSender().sendInterfaceRemoval();
    player.getCombat().reset();
    end(player, watch(player));
    ObstacleRunner.run({ player }, [
      { msg: "The guards search you!" },
      { run: () => {
        finds(ItemIdentifiers.METAL_KEY, "The guards find the main gate key and remove it!");
        finds(ItemIdentifiers.CELL_DOOR_KEY, "The guards find the cell door key and remove it!");
      } },
      { wait: ROUGHED_UP_TICKS },
      { msg: "You are roughed up by the guards and manhandled into a cell." },
      { wait: LESSON_TICKS },
      { run: () => overhead(nearestGuard(player, EARSHOT), JAILED_LINE) },
      { wait: LESSON_TICKS },
      // A talk opened while they were held stays behind.
      { run: () => player.getPacketSender().sendInterfaceRemoval() },
      { tele: fromMine ? PRISON_MINE_TILE : CELL_TILE },
    ], { busyVarbit: true });
  }

  /** A conversation that ends in the cell. Wiki: nobody is jailed once the quest is done. */
  function arrest(player) {
    if (!isComplete(player) && patrolled(player.getLocation())) jail(player);
  }

  /**
   * Leaving in slave clothes. Wiki: the quest guide has the player jailed for it, and the camp's page says a guard stops
   * them at first but clicking again gets them out. Ours: both, so a second click before the arrest gets through.
   */
  function stopsAtGate(player) {
    const state = watch(player);
    if (state.scene?.kind === "gate") {
      end(player, state);
      leaveAlone(player);
      return false;
    }
    if (state.scene || !wearingSlaveClothes(player) || isComplete(player)) return false;
    if (ObstacleRunner.isBusy(player)) return true;
    return begin(player, nearestGuard(player, EARSHOT), [{ at: GATE_ARREST_TICKS, run: () => jail(player) }], "gate");
  }

  function leaveAlone(player) {
    watch(player).quietUntil = tick + GRACE_TICKS;
  }

  function look(player, state) {
    const at = player.getLocation();
    const robed = wearingSlaveClothes(player);
    const undressed = state.robes && !robed;
    state.robes = robed;
    if (tick < state.quietUntil || !patrolled(at) || player.getHitpoints() <= 0 || ObstacleRunner.isBusy(player)) return;
    const worn = contraband(player);
    const questing = !isComplete(player);
    const outOfPlace = questing && !robed && (undressed || inMine(at));
    if (!worn && !outOfPlace) return;
    const guard = nearestGuard(player, SIGHT_RANGE, true);
    if (!guard || guard.getCombat().getTarget()) return;
    if (worn) callOutGear(player, guard, worn);
    else callOutClothes(player, guard);
  }

  function watch(player) {
    let state = watched.get(player);
    if (!state) watched.set(player, state = { scene: null, quietUntil: 0, robes: wearingSlaveClothes(player) });
    if (!ticking) {
      ticking = true;
      TaskManager.submit(new Watch());
    }
    return state;
  }

  /** Runs only while someone is in the camp or the mine. */
  class Watch extends Task {
    constructor() {
      super(1, false);
    }

    execute() {
      tick++;
      for (const [player, state] of watched) {
        if (state.scene) play(player, state);
        else if (player.isRegistered() && onGrounds(player.getLocation())) look(player, state);
        else watched.delete(player);
      }
      if (watched.size === 0) {
        ticking = false;
        this.stop();
      }
    }
  }

  return { watch: ({ player }) => { watch(player); }, arrest, callOutClothes, stopsAtGate, leaveAlone, contraband, nearestGuard };
}

module.exports = { createGuards, GUARD_IDS, CELL_TILE, PRISON_MINE_TILE };
