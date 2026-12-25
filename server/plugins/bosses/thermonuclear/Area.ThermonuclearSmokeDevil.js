"use strict";

/**
 * The Thermonuclear boss room (see ../ThermonuclearSmokeDevil.plugin.js for behaviour
 * and sources).
 *
 * Wiki: the boss "can be fought with another player" (like the Kraken), so the room is
 * multicombat throughout the Slayer-area box. The boss walks through other
 * monsters/players (Wiki), so the flag is ensured for every boss in the room on every
 * tick - a fresh or respawned boss never gets stuck on the room's smoke devils.
 *
 * Wiki (Smoke Devil Dungeon, Smoke devil): the boss and every smoke devil in the dungeon
 * can only be attacked on a smoke devil task, so attacks in the room and in the dungeon
 * outside it are refused unless slayer:on-task covers the target. The boss alone also
 * allows one off-task kill for the Western Provinces Diary once that diary is started,
 * its Thermonuclear task is unfinished and the player has base 93 Slayer.
 *
 * Live (rsprox 1510, rev 224, tick 198): the refused attack sends Breive's game message
 * and his line over his chat head on the same tick (refuse below).
 */
const Common = require("./Common.ThermonuclearSmokeDevil");
const { toldLately, noteRefusal } = require("../../world/GuardRefusals");

/** [minX, minY, maxX, maxY] from the boss room polygon. */
const ROOM = [2351, 9438, 2378, 9461];

/** Wiki: the boss walks through other monsters/players, so it never sticks on them. */
function ensureWalkThrough(npc) {
  npc.setFlag(Common.core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
}

/** The dungeon outside the room: boxes x 2377-2431, y 9408-9471, padded around the cache map's walkable tiles (x 2377-2427, y 9415-9468). */
const DUNGEON = Common.DATA.dungeon;
const BREIVE = Common.DATA.breive;
/** One guard for the room and the dungeon, so one quiet time. */
const GUARD_KEY = "smoke-devil-dungeon";

/** Breive's refusal: the game message, then his line over his chat head (captured, one tick together). */
function refuse(player) {
  const { DialogueChainBuilder, NpcDialogue, CacheDefinitions, World } = Common.core;
  noteRefusal(player, GUARD_KEY, World.getProcessCycle());
  player.sendMessage(BREIVE.message);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, BREIVE.npc, BREIVE.line, "Breive", CacheDefinitions.getSeqId(BREIVE.expression))));
}

/** Whether the player has neither a task for this NPC nor, where it counts, the diary's one kill of the boss. */
function offTask(player, npc, { diaryException }) {
  if (Common.onTask(player, npc)) return false;
  return !(diaryException && Common.isBoss(npc) && Common.diaryOffTaskKillAllowed(player));
}

/**
 * The task gate both areas share. Only an attack of the player's own is refused aloud, a click
 * (rsprox 1510) or a swing back (rsprox 4099, a Leagues world, t4794: no click, the tick after a hit):
 * canAttack is also a permission probe (target scans, the dwarf cannon, the agent MCP). After a refusal
 * he keeps quiet for a while, as the other Slayer guards do (world/GuardRefusals.js).
 */
function taskGate(attacker, target, rules) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
  const player = attacker.getAsPlayer();
  if (!offTask(player, target, rules)) return null;
  const combat = player.getCombat?.();
  if (combat?.getTarget?.() === target && !toldLately(player, GUARD_KEY, Common.core.World.getProcessCycle())) refuse(player);
  return false;
}

let area = null;

function areaClass() {
  const { Area, Boundary } = Common.core;
  return class ThermonuclearSmokeDevilArea extends Area {
    constructor() {
      super([new Boundary(ROOM[0], ROOM[2], ROOM[1], ROOM[3], 0)]);
    }

    getName() {
      return "Thermonuclear Smoke Devil";
    }

    isMulti() {
      return true;
    }

    process(character) {
      if (character?.isNpc?.() && Common.isBoss(character)) ensureWalkThrough(character);
    }

    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      return offTask(player, npc, { diaryException: true });
    }

    /** Only a player whose task covers the room's monsters may attack them (Wiki). */
    canAttack(attacker, target) {
      return taskGate(attacker, target, { diaryException: true });
    }
  };
}

function dungeonAreaClass() {
  const { Area, Boundary } = Common.core;
  return class SmokeDevilDungeonArea extends Area {
    constructor() {
      super(DUNGEON.map((box) => new Boundary(box.minX, box.maxX, box.minY, box.maxY, 0)));
    }

    getName() {
      return "Smoke Devil Dungeon";
    }

    /** The smoke on the screen (world/SmokeOverlay.plugin.js) has no area of its own here: an actor holds one. */
    process(character) {
      if (character?.isPlayer?.()) Common.api.emitCustomEvent("smoke-overlay:process", { player: character.getAsPlayer() });
    }

    postLeave(character) {
      if (character?.isPlayer?.()) Common.api.emitCustomEvent("smoke-overlay:leave", { player: character.getAsPlayer() });
    }

    /**
     * Wiki (Smoke devil): they reside in a multicombat area. Live (rsprox 1510, rev 224): the
     * multiway icon comes on as the player lands at the entrance (2404, 9415) and stays on to the room.
     */
    isMulti() {
      return true;
    }

    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      return offTask(player, npc, { diaryException: false });
    }

    /** Only a player whose task covers the dungeon's smoke devils may attack them (Wiki). */
    canAttack(attacker, target) {
      return taskGate(attacker, target, { diaryException: false });
    }
  };
}

/** Players currently inside the room and alive, for Peek. */
function playersInside() {
  return (area?.getPlayers?.() ?? []).filter((player) => {
    const at = player?.getLocation?.();
    return at && Common.inLair(at) && (player.getHitpoints?.() ?? 1) > 0;
  });
}

/**
 * Breive at the Smoky cave (Leagues VI 1161 tick 9489; rev 226 1654): Enter without a facemask, gas mask
 * or Slayer helmet plays his warning over his chat head (chatcon3), then "Select an option" with
 * "Enter anyway.|Stay outside."; "Enter anyway." lands the player at the dungeon's entrance on the
 * answer's own tick (1161 tick 9495), as the cave's plain Enter does (LocTeleports, no animation or
 * fade). With protection, Enter goes straight in (LocTeleports).
 */
const CAVE_ENTRANCE = "smokedevil_cave_entrance";
const DUNGEON_ENTRANCE = [2404, 9415, 0];
const SMOKE_WARNING = {
  line: "Hey, you don't <col=0000ff>*cough*</col> wanna go in there without <col=0000ff>*cough*</col> some kind of protection from the smoke. Your lungs aren't as tough as <col=0000ff>*wheeze*</col> mine.",
  expression: "chatcon3",
  title: "Select an option",
  options: ["Enter anyway.", "Stay outside."],
};

/** What keeps the smoke out: the smoke devils' protection in slayer-gear.json, every Slayer helmet recolour included. */
const SMOKE_PROTECTION = /^(facemask|gas mask)|slayer helmet/i;

/** Whether the player wears it, or content gives them a Slayer helmet's effects ("slayer:helmet"). Works without Slayer. */
function smokeProtected(player) {
  const worn = player.getEquipment().getItems();
  if (worn.some((item) => item?.getId() > 0 && SMOKE_PROTECTION.test(Common.core.ItemDefinition.forId(item.getId())?.getName() ?? ""))) return true;
  const helmet = { player, worn: null };
  Common.api.emitCustomEvent("slayer:helmet", helmet);
  return helmet.worn !== null;
}

/** onBeforeObjectInteraction: Breive stops an unprotected Enter with his warning. */
function warnAtEntrance(event) {
  const { player, object } = event;
  if (event.handled || event.clickType !== 1 || !player || !object) return;
  const { CacheDefinitions, DialogueChainBuilder, NpcDialogue, OptionDialogue, Location } = Common.core;
  if (object.getId() !== CacheDefinitions.getLocId(CAVE_ENTRANCE) || smokeProtected(player)) return;
  event.handled = true;
  const start = player.getLocation().clone();
  const chain = new DialogueChainBuilder();
  chain.add(new NpcDialogue(0, BREIVE.npc, SMOKE_WARNING.line, "Breive", CacheDefinitions.getSeqId(SMOKE_WARNING.expression)));
  chain.add(new OptionDialogue(1, {
    executeOption(option) {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) !== 1 || !player.getLocation().equals(start)) return;
      player.moveTo(new Location(...DUNGEON_ENTRANCE));
    },
  }, ...SMOKE_WARNING.options).setTitle(SMOKE_WARNING.title));
  player.getDialogueManager().startDialogues(chain);
}

function attach(api) {
  area = new (areaClass())();
  api.registerArea(area);
  api.registerArea(new (dungeonAreaClass())());
  api.onBeforeObjectInteraction(warnAtEntrance);
}

module.exports = { attach, areaClass, dungeonAreaClass, ensureWalkThrough, playersInside, refuse, warnAtEntrance, smokeProtected, ROOM, DUNGEON, BREIVE, SMOKE_WARNING, DUNGEON_ENTRANCE };
