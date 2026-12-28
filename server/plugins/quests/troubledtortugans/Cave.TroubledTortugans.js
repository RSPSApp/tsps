/**
 * The quest Gryphon's lair under the Great Conch (RSProx 235/3456 ticks 1675-1771): Unblock
 * with an axe, "Enter the cave?", a private copy of the lair with the Gryphon and its own
 * exit, and the way back out. After the quest the same entrance is the Shellbane gryphon's
 * (bosses/ShellbaneGryphon.plugin.js).
 */
const { died } = require("../../world/Landing");
const woodcutting = require("../../skills/Woodcutting.plugin.js");

const ENTRANCE_ID = 58439; // tt_lair_entrance, multiloc on the quest stage
const EXIT_ID = 58443; // tt_lair_exit_fight: Exit, Quick-exit
const GRYPHON_ID = 15009; // tt_conch_gryphon
const BOUNDS = [[3160, 3200, 8860, 8892, 0]];
const ARRIVE = [3168, 8874, 0];
const GRYPHON_AT = [3178, 8873, 0];
const EXIT_LOC = { id: EXIT_ID, x: 3167, y: 8873, type: 10, face: 3 };
const OUTSIDE = [3175, 2478, 0];
const SCENE_NAME = "Troubled Tortugans lair";

const STAGE_UNBLOCK = 26;
const STAGE_OPEN = 28;
const STAGE_FIGHT = 30;
const STAGE_DEAD = 32;

const CRAWL_ANIMATION = 11580; // human_longcrawl_priority
const CRAWL_SOUND = 2454;
const CLEAR_SOUND = 2414;
const CHOP_TICKS = 4;
const TRAVEL_TICKS = 2;
const MUSIC_BELOW_THE_CONCH = 841;
const CLEARED = "You use your axe to clear a path through the branches that were blocking up the entrance.";

module.exports = function createTortugansLair({ api, Scenes, getQuest, trailComplete, playVariant, messageBox, eastCaveVariant }) {
  const { Animation, Location } = api.core;
  const gryphons = new WeakMap();
  const busy = new WeakSet();

  const inLair = (location) => BOUNDS.some(([minX, maxX, minY, maxY, z]) => location.getZ() === z
    && location.getX() >= minX && location.getX() <= maxX && location.getY() >= minY && location.getY() <= maxY);

  function keepGryphonOnPlayer(player) {
    const gryphon = gryphons.get(player);
    if (!gryphon?.isRegistered?.() || gryphon.getHitpoints() <= 0) return;
    const combat = gryphon.getCombat();
    if (combat.getTarget?.() !== player) combat.attack(player);
  }

  /** The private lair, with its exit; the Gryphon waits while it is still alive. */
  function openLair(player) {
    const scene = Scenes.open(player, SCENE_NAME, BOUNDS, {
      canTeleport: () => null,
      musicTrack: MUSIC_BELOW_THE_CONCH,
      process: (mobile) => { if (mobile === player) keepGryphonOnPlayer(player); },
    });
    Scenes.loc(scene, EXIT_LOC);
    const stage = getQuest().getStage(player);
    if (stage === STAGE_FIGHT) {
      gryphons.set(player, Scenes.actor(scene, GRYPHON_ID, GRYPHON_AT, ARRIVE));
    }
    return scene;
  }

  /** Anim, fade out, the move two ticks later, then fade back in. */
  function travel(player, arrive) {
    busy.add(player);
    player.performAnimation(new Animation(CRAWL_ANIMATION));
    player.getPacketSender().sendSoundEffect(CRAWL_SOUND, 3, 4, 0);
    Scenes.fade(player, true);
    Scenes.later(player, TRAVEL_TICKS, () => {
      if (!died(player)) arrive();
      Scenes.later(player, TRAVEL_TICKS, () => {
        busy.delete(player);
        Scenes.fade(player, false);
      });
    });
  }

  function goIn(player) {
    const quest = getQuest();
    if (busy.has(player) || quest.getStage(player) < STAGE_OPEN || quest.isComplete(player)) return;
    travel(player, () => {
      if (quest.getStage(player) === STAGE_OPEN) quest.setStage(player, STAGE_FIGHT);
      player.moveTo(new Location(...ARRIVE));
      openLair(player);
    });
  }

  function unblock({ player, objectId }) {
    const quest = getQuest();
    if (objectId !== ENTRANCE_ID || quest.isComplete(player)) return false;
    const stage = quest.getStage(player);
    if (stage >= STAGE_OPEN) return false;
    if (stage < STAGE_UNBLOCK || !trailComplete(player)) {
      playVariant(player, eastCaveVariant);
      return true;
    }
    if (busy.has(player)) return true;
    const axe = woodcutting.findBestUsableAxe(player);
    if (!axe) {
      player.sendMessage("You need an axe to clear the path.");
      return true;
    }
    busy.add(player);
    player.performAnimation(new Animation(axe.animationId));
    Scenes.later(player, CHOP_TICKS, () => {
      busy.delete(player);
      if (quest.getStage(player) !== STAGE_UNBLOCK) return;
      player.performAnimation(new Animation(-1));
      player.getPacketSender().sendSoundEffect(CLEAR_SOUND, 1, 0, 0);
      quest.setStage(player, STAGE_OPEN);
      messageBox(player, CLEARED);
    });
    return true;
  }

  function enter({ player, objectId }) {
    const quest = getQuest();
    if (objectId !== ENTRANCE_ID || quest.isComplete(player) || quest.getStage(player) < STAGE_OPEN) return false;
    api.sendMultiChatboxPrompt(player, "Enter the cave?", "Yes.", () => goIn(player), "No.", () => {});
    return true;
  }

  function exit({ player, objectId }) {
    if (objectId !== EXIT_ID) return false;
    if (busy.has(player)) return true;
    travel(player, () => {
      Scenes.end(player, false);
      player.moveTo(new Location(...OUTSIDE));
    });
    return true;
  }

  /**
   * Returns whether the death was this player's quest Gryphon. The death event comes once the
   * Gryphon has gone, which is when the capture moves the stage.
   */
  function death({ killer, npc }) {
    if (!killer || !npc || gryphons.get(killer) !== npc) return false;
    gryphons.delete(killer);
    const quest = getQuest();
    if (quest.getStage(killer) === STAGE_FIGHT) quest.setStage(killer, STAGE_DEAD);
    return true;
  }

  /** A relog inside the lair gets its copy back, exit and all. */
  function login(player) {
    const stage = getQuest().getStage(player);
    if (stage >= STAGE_OPEN && !getQuest().isComplete(player) && inLair(player.getLocation())) openLair(player);
  }

  function logout(player) {
    gryphons.delete(player);
    busy.delete(player);
  }

  return { unblock, enter, exit, death, login, logout };
};
