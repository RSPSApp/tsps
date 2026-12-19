/**
 * Cerberus' Lair (Wiki: Cerberus' Lair, Cerberus/Strategies), three arenas off the Key Master's
 * hall, each an Area with its own Cerberus (the world spawns in npc-spawns.json):
 * - an Iron Winch opens each arena; only a player on a hellhound or Cerberus Slayer task is let
 *   in, and Peek counts who is inside;
 * - the Portcullis inside leads back to the winch, and the hall's cave back to Taverley Dungeon;
 * - the Key Master's Listen names how many adventurers are in each arena (rsprox 3250 and local capture 101126);
 *   other plugins ask for the same words through "cerberus:adventurers" ({ player, text });
 * - Cerberus sits, unattackable, while her arena is empty, stands when a player is in it, and
 *   when the last one leaves she sits again at full health with her summons gone;
 * - the arena is single combat; her fight lives in Fight.Cerberus.js, the fire wall that closes
 *   the arena while she stands in FireWall.Cerberus.js.
 */
const Common = require("./Common.Cerberus");
const Fight = require("./Fight.Cerberus");
const FireWall = require("./FireWall.Cerberus");

/** Hitpoint and stat regen interval, measured (Wiki, User:Orion/Regen: Cerberus 20/20). */
const STAT_RESTORE_TICKS = 20;
/** Every arena, in the data's order. */
const arenas = [];

class Arena {
  constructor(def) {
    this.def = def;
    this.name = def.name;
    const [minX, maxX, minY, maxY] = def.bounds;
    this.bounds = { minX, maxX, minY, maxY };
    this.cerberus = null;
    this.fight = null;
    this.area = null;
  }

  contains(location) {
    const { minX, maxX, minY, maxY } = this.bounds;
    const x = location.getX();
    const y = location.getY();
    return location.getZ() === 0 && x >= minX && x <= maxX && y >= minY && y <= maxY;
  }

  players() {
    return this.area ? this.area.getPlayers().filter((player) => player.isRegistered?.() !== false) : [];
  }

  /** Cerberus stands for the arena's players; her fight starts with the first. */
  wake() {
    const npc = this.cerberus;
    if (!npc || this.fight || npc.isDyingFunction?.() || npc.getHitpoints() <= 0) return;
    const { ids } = Common;
    npc.setNpcTransformationId(ids.npcs.attacking);
    npc.performAnimation(new Common.core.Animation(ids.seqs.stand));
    FireWall.place(this);
    this.fight = Fight.begin(this, npc);
  }

  /** Nobody left: her summons go, she sits back down and heals fully. */
  reset() {
    const fight = this.fight;
    this.fight = null;
    fight?.stop();
    FireWall.clear(this);
    const npc = this.cerberus;
    if (!npc || npc.isDyingFunction?.() || npc.getHitpoints() <= 0) return;
    npc.getCombat().reset();
    npc.setNpcTransformationId(Common.ids.npcs.sitting);
    npc.performAnimation(new Common.core.Animation(Common.ids.seqs.sit));
    npc.setHitpoints(npc.getMaxHitpoints());
  }
}

function arenaAt(location) {
  return arenas.find((arena) => arena.contains(location)) ?? null;
}

function arenaOfWinch(location) {
  return arenas.find((arena) => arena.def.winch[0] === location.x && arena.def.winch[1] === location.y) ?? null;
}

function createArea(arena) {
  const { Area, Boundary } = Common.core;
  const { minX, maxX, minY, maxY } = arena.bounds;
  class CerberusArena extends Area {
    constructor() {
      super([new Boundary(minX, maxX, minY, maxY, 0)]);
      this.arena = arena;
    }

    getName() {
      return `Cerberus (${arena.name})`;
    }

    isMulti() {
      return false;
    }

    postEnter(mobile) {
      if (mobile.isNpc?.() && Common.isCerberus(mobile)) {
        arena.cerberus = mobile;
        mobile.setStatRestoreTicks?.(STAT_RESTORE_TICKS);
      }
    }

    postLeave(mobile) {
      if (mobile.isNpc?.() && mobile === arena.cerberus) {
        arena.fight?.stop();
        arena.fight = null;
        arena.cerberus = null;
        FireWall.clear(arena);
        return;
      }
      if (!mobile.isPlayer?.()) return;
      arena.fight?.forget(mobile);
      if (arena.players().every((player) => player === mobile)) arena.reset();
    }

    process(mobile) {
      if (mobile !== arena.cerberus) return;
      const players = arena.players();
      if (players.length > 0 && !arena.fight) arena.wake();
      arena.fight?.tick(players);
    }

    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      return npc === arena.cerberus && !Common.onTask(player, npc);
    }

    canAttack(attacker, target) {
      if (Common.isSoul(target)) return false;
      if (!attacker?.isPlayer?.() || target !== arena.cerberus) return null;
      if (!arena.fight) return false;
      if (this.refusesOffTask(attacker.getAsPlayer(), target)) {
        attacker.sendMessage(Common.message("noTask"));
        return false;
      }
      return null;
    }
  }
  return new CerberusArena();
}

// --- The hall

/**
 * Turn: into the arena, for a player on task. A league character carrying the echo orb is asked
 * first ("echo-boss:entry", plugins/modes/league/EchoOrbs.LeagueMode.js); the task rule stays.
 */
function turnWinch({ player, location }) {
  const arena = arenaOfWinch(location);
  if (!arena) return false;
  // The menu's No comes later, so it asks for the task again.
  const entry = { player, boss: "cerberus", enter: () => mayEnter(player, arena) && player.moveTo(Common.toLocation(arena.def.entry)), handled: false };
  Common.api.emitCustomEvent("echo-boss:entry", entry);
  if (!entry.handled) entry.enter();
  return true;
}

/** Whether the arena lets this player in now: Cerberus there and the player on task, else the refusal. */
function mayEnter(player, arena) {
  if (arena.cerberus && Common.onTask(player, arena.cerberus)) return true;
  player.sendMessage(Common.message("noTask"));
  return false;
}

function peekWinch({ player, location }) {
  const arena = arenaOfWinch(location);
  if (!arena) return false;
  const count = arena.players().length;
  player.sendMessage(count === 0 ? Common.message("peekEmpty") : count === 1 ? Common.message("peekOne") : Common.message("peekMany", { count }));
  return true;
}

/** The portcullis inside an arena leads back out beside its winch. */
function leaveArena({ player, objectId, location }) {
  if (objectId !== Common.ids.locs.portcullis) return false;
  const arena = arenaAt(new Common.core.Location(location.x, location.y, location.z));
  if (!arena) return false;
  player.moveTo(Common.toLocation(arena.def.outside));
  return true;
}

/** The hall's cave goes back to Taverley Dungeon's hellhounds. */
function leaveLair({ player, objectId }) {
  if (!Common.ids.locs.caves.includes(objectId)) return false;
  player.moveTo(Common.toLocation(Common.data.caveExit));
  return true;
}

/** The Key Master's transcript asks whether the player has a hellhound or Cerberus task. */
const KEY_MASTER_CONDITIONS = { "DoOeSZ": false, "CspKCd": true };

function keyMasterCondition(event) {
  if (!(event.stepId in KEY_MASTER_CONDITIONS)) return null;
  const arena = arenas.find((entry) => entry.cerberus);
  const onTask = Boolean(arena && Common.onTask(event.player, arena.cerberus));
  return onTask === KEY_MASTER_CONDITIONS[event.stepId];
}

/** A hit on Cerberus from a player off task does nothing (the arena refuses the attack too). */
function cerberusHit({ npc, hit }) {
  if (!Common.isCerberus(npc)) return;
  const attacker = hit.getAttacker?.();
  if (!attacker?.isPlayer?.() || Common.onTask(attacker.getAsPlayer(), npc)) return;
  for (const part of hit.getHits?.() ?? []) part.setDamage(0);
  hit.updateTotalDamage?.();
}

/** The Key Master (speaking as "Keeper of Keys") reads the caves out in this order. */
const LISTEN_ORDER = [["north", "northern"], ["west", "western"], ["east", "eastern"]];
const LISTEN_QUESTION = "Can you hear many other people around here?";
const LISTEN_SPEAKER = "Keeper of Keys";
/** Chathead animations of the question and its answer (rsprox 3250 ticks 3130-3131). */
const LISTEN_PLAYER_ANIMATION = 554;
const LISTEN_NPC_ANIMATION = 590;

/** "No adventurers are in the northern cave.<br>One adventurer is in the western cave.<br>..." */
function adventurerReport() {
  return LISTEN_ORDER.map(([name, side]) => {
    const count = arenas.find((arena) => arena.name === name)?.players().length ?? 0;
    // Captured: "No" and "One". No capture has a cave holding more, so the digits are ours.
    if (count === 1) return `One adventurer is in the ${side} cave.`;
    return `${count === 0 ? "No" : count} adventurers are in the ${side} cave.`;
  }).join("<br>"); // one sentence a line (rsprox 3250 ticks 3131 and 3159)
}

function answerAdventurers(request) {
  request.text = adventurerReport();
}

function listenToKeyMaster({ player }) {
  const { DialogueChainBuilder, PlayerDialogue, NpcDialogue, EndDialogue, NpcIdentifiers } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new PlayerDialogue(0, LISTEN_QUESTION, LISTEN_PLAYER_ANIMATION),
    new NpcDialogue(1, NpcIdentifiers.KEY_MASTER, adventurerReport(), LISTEN_SPEAKER, LISTEN_NPC_ANIMATION),
    new EndDialogue(2),
  ));
  return true;
}

function attach(api) {
  for (const def of Common.data.arenas) arenas.push(new Arena(def));
  for (const arena of arenas) {
    arena.area = createArea(arena);
    api.registerArea(arena.area);
  }
  api.onObjectInteraction("Iron Winch", { Turn: turnWinch, Peek: peekWinch });
  api.onObjectInteraction("Portcullis", { Exit: leaveArena });
  api.onObjectInteraction("Cave", { Crawl: leaveLair });
  api.onNpcDialogueCondition(keyMasterCondition);
  api.onNpcInteraction("Key Master", { Listen: listenToKeyMaster });
  api.onCustomEvent("cerberus:adventurers", answerAdventurers);
  api.onNpcHitModify(cerberusHit);
}

module.exports = { attach, arenas, arenaAt, Arena, KEY_MASTER_CONDITIONS, keyMasterCondition, adventurerReport, listenToKeyMaster, turnWinch, peekWinch, leaveArena, leaveLair };
