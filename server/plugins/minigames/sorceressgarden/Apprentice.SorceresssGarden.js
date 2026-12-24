"use strict";

/**
 * Getting in and out of the Sorceress's Garden, and the gates into each maze.
 *
 * The Apprentice (cache NPC 1808, spawned at 3321,3139) teleports the player into the
 * central garden after Prince Ali Rescue is complete and the player has asked Osman for
 * help; otherwise she refuses with the Wiki's line. The ask is persisted by this plugin,
 * while PrinceAliRescue supplies the captured help option after Osman's post-quest line.
 * After Beneath Cursed Sands Selim stands in for him: rsprox.net recording 3170 (revision 232, a normal
 * world) has his menu before the ask (tick 4457), the ask (4459-4461) and his menu after it (4477).
 *
 * Talk-to plays her Wiki transcript (npc-dialogues.json): this unit picks the variant by
 * whether she has teleported the player before, answers its Osman and follower conditions
 * and casts after "Okay, here goes!..." (first visit) or for the "teleported" action. Her
 * right-click Teleport only works once she has (the transcript's right-click variant
 * refuses before that). A follower stops the teleport with the Wiki's pet line; the only
 * follower state readable from another plugin is the Pets plugin's `pets:current`
 * attribute. Drinking from the fountain (12941) sends the player back to her house.
 *
 * The cast is from rsprox captures (rev 227): she says "Senventior Disthinte Molesko!" (sic)
 * overhead at once; a tick later she casts Curse at the player (108 on her, projectile 109,
 * 110 on the player, area sounds 127 and 126), and three ticks after that the player lands
 * on (2912, 5474).
 *
 * The gates (12617 winter, 12639 autumn, 12719 spring, 11987 summer) have blocked wall edges.
 * Captures 227/01863 and 227/01843 show entry from the gate tile: busy for one server turn,
 * then instant placement one tile into the maze with synth 71; the gate remains visible. A
 * low-level player who got through another way is turned back by the maze's Area.postEnter. Entry
 * is checked against the current (boosted) Thieving level, per the Wiki.
 */

const Gardens = require("./Gardens.SorceresssGarden");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { loadTranscripts } = require("../../quests/QuestRuntime");
const { maySetOff, talkMaySetOff, placeOf } = require("../../world/LastClick");
const { aboard } = require("../../world/Landing");

const {
  APPRENTICE_TILE,
  FOUNTAIN_ID,
  PLANE,
  SEASONS,
  meetsLevel,
  seasonForGate,
} = Gardens;

const APPRENTICE_NAME = "Apprentice";
/** The Pets plugin's follower attribute; the pet NPC is stored there while following. */
const PET_ATTRIBUTE = "pets:current";
/** Persisted flag: the Apprentice has cast the teleport at least once. */
const TELEPORTED_ATTRIBUTE = "sorceress-s-garden:teleported";
/** Persisted flag: the player asked Osman for something to do after Prince Ali Rescue. */
const OSMAN_HELPED_ATTRIBUTE = "sorceress-s-garden:osman-help-asked";
const PAR_QUEST_KEY = "prince_ali_rescue";
/** osman_want_pomes: the spymaster (Osman or Selim) has asked for sq'irk juice. */
const JUICE_WANTED_VARBIT = 3329;
const SELIM = "Selim";
/** Selim's menu has the first until the player has asked him, the second from then on. */
const SELIM_HELP_OPTION = "Is there anything I can help you with?";
const SELIM_SQIRK_OPTION = "I'd like to talk about sq'irks.";
const SELIM_ASKS_LINE = "Like my master, I am partial to juice";
/** chatneu1, the player's head as they offer Selim help (tick 4459). */
const SELIM_HELP_CHAT_ANIMATION = 588;

const REFUSAL_LINE = "I can't do that now, I'm far too busy sweeping.";
const PET_LINE =
  "Oh, I'm sorry, could you pick up your follower first? I'm really not sure that I could teleport the both of you.";
/** As OSRS says it overhead; the transcript's chat line spells it "Seventior". */
const SPELL_LINE = "Senventior Disthinte Molesko!";
const TRANSCRIPT_SPELL_LINE = "Seventior Disthinte Molesko!";
const FIRST_VISIT_LAST_LINE = "Okay, here goes! Remember, to return, just drink from the fountain.";
const APPRENTICE_ID = 1808;
const VARIANT = Object.freeze({
  FIRST: "standard-dialogue-if-the-player-has-not-been-teleported-to-the-sorceress-s-garden-before",
  AGAIN: "standard-dialogue-if-the-player-has-been-teleported-to-the-sorceress-s-garden-before",
});
const LANDING = Object.freeze({ x: 2912, y: 5474 });
const CURSE = Object.freeze({ CAST: 108, PROJECTILE: 109, IMPACT: 110, SOUND_CAST: 127, SOUND_IMPACT: 126 });
const GATE_IDS = Object.values(SEASONS).map((season) => season.gateId);
/** The entry sound in captures 227/01863 and 227/01843 (cache synth_71). */
const GATE_SOUND = 71;

let api;
let core;

const apprenticeHouse = () => new core.Location(APPRENTICE_TILE.x, APPRENTICE_TILE.y, PLANE);
const thievingLevel = (player) => player.getSkillManager().getCurrentLevel(core.Skill.THIEVING);

function questComplete(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function isUnlocked(player) {
  return questComplete(player, PAR_QUEST_KEY) && (
    player.getAttribute(OSMAN_HELPED_ATTRIBUTE) === true
    || player.getAttribute(TELEPORTED_ATTRIBUTE) === true
  );
}

function osmanHelpStatus(request) {
  if (!request?.player) return;
  request.asked = request.player.getAttribute(OSMAN_HELPED_ATTRIBUTE) === true;
  request.unlocked = isUnlocked(request.player);
}

const hasAsked = (player) => player.getAttribute(OSMAN_HELPED_ATTRIBUTE) === true;

function recordOsmanHelp({ player } = {}) {
  if (!player || hasAsked(player)) return;
  player.setAttribute(OSMAN_HELPED_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(JUICE_WANTED_VARBIT, 1);
}

function sendJuiceWanted({ player }) {
  if (hasAsked(player)) player.getPacketSender().sendVarbit(JUICE_WANTED_VARBIT, 1);
}

function selimMenu(notice) {
  const { player, definition, options } = notice;
  if (!player || definition?.getName?.() !== SELIM || !Array.isArray(options)) return;
  const hidden = hasAsked(player) ? SELIM_HELP_OPTION : SELIM_SQIRK_OPTION;
  notice.options = options.filter(({ text }) => text !== hidden);
}

/** The player says the option, which the transcript leaves out. */
function selimChoice(choice) {
  if (choice.playing?.page !== SELIM || choice.option !== SELIM_HELP_OPTION) return;
  const menu = loadTranscripts(api)?.[SELIM]?.variants?.["subsequent-dialogue"]?.find((step) => step.type === "choice");
  const steps = menu?.options?.find(({ text }) => text === SELIM_HELP_OPTION)?.steps;
  if (steps) choice.steps = [{ player: SELIM_HELP_OPTION, expression: SELIM_HELP_CHAT_ANIMATION }, ...steps];
}

/** The ask counts, and the varbit goes out, as Selim's line shows. */
function selimLine(event) {
  if (event.playing?.page !== SELIM || !String(event.text ?? "").startsWith(SELIM_ASKS_LINE)) return;
  const earlier = event.before;
  event.before = () => {
    earlier?.();
    recordOsmanHelp(event);
  };
}

/** Only the Pets plugin's following pet is visible from here; other followers are not. */
function hasFollower(player) {
  const pet = player.getAttribute?.(PET_ATTRIBUTE);
  return pet?.isRegistered?.() === true;
}

function conversation(player, npcId, lines, onDone) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ActionDialogue } = core;
  const builder = new DialogueChainBuilder();
  lines.forEach(([speaker, text], index) => {
    builder.add(
      speaker === "npc" ? new NpcDialogue(index, npcId, text) : new PlayerDialogue(index, text)
    );
  });
  if (onDone) builder.add(new ActionDialogue(lines.length, { execute: onDone }));
  player.getDialogueManager().startDialogues(builder);
}

/** Runs `action` after `ticks` game ticks. */
function later(ticks, action) {
  const { Task } = core;
  api.getTaskManager().submit(new (class extends Task {
    constructor() {
      super(ticks);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** The captured cast: overhead line now, Curse a tick later, the landing three after that. */
function teleportIn(player, npc) {
  player.getPacketSender().sendInterfaceRemoval();
  npc?.forceChat?.(SPELL_LINE);
  npc?.setPositionToFace?.(player.getLocation());
  player.getMovementQueue().reset();
  player.getMovementQueue().setBlockMovement(true);
  const stillAboard = aboard(player);
  later(1, () => {
    const at = player.getLocation();
    if (npc) {
      npc.performGraphic(new core.Graphic(CURSE.CAST, 0, 92));
      player.getPacketSender().sendProjectile(npc.getLocation(), at, 0, 100, CURSE.PROJECTILE, 31, 31, player, 61, 16, 128);
    }
    player.performGraphic(new core.Graphic(CURSE.IMPACT, 100, 124));
    player.getPacketSender()
      .sendAreaSound(CURSE.SOUND_CAST, at.getX(), at.getY(), at.getZ())
      .sendAreaSound(CURSE.SOUND_IMPACT, at.getX(), at.getY(), at.getZ());
    later(3, () => {
      player.getMovementQueue().setBlockMovement(false);
      if (!stillAboard()) return;
      player.moveTo(new core.Location(LANDING.x, LANDING.y, PLANE));
      player.setAttribute(TELEPORTED_ATTRIBUTE, true);
    });
  });
}

function isApprentice(event) {
  return event?.player != null && event.npcId === APPRENTICE_ID;
}

function selectVariant(event) {
  if (!isApprentice(event)) return null;
  return event.player.getAttribute(TELEPORTED_ATTRIBUTE) ? VARIANT.AGAIN : VARIANT.FIRST;
}

function answerCondition(event) {
  if (!isApprentice(event)) return null;
  const text = String(event.text ?? "");
  if (text.startsWith("If the player has not talked to Osman")) return !isUnlocked(event.player);
  if (text.startsWith("If the player has talked to Osman")) return isUnlocked(event.player);
  if (text.startsWith("If the player does not have a pet following")) return !hasFollower(event.player);
  if (text.startsWith("If the player has a pet following")) return hasFollower(event.player);
  return null;
}

/** The transcript's spell line is said overhead instead; the first visit casts after its last line. */
function handleLine(event) {
  if (!isApprentice(event)) return;
  if (event.text === TRANSCRIPT_SPELL_LINE) {
    event.skip = true;
  } else if (event.text === FIRST_VISIT_LAST_LINE) {
    event.after = () => {
      if (maySetOff(event.player, placeOf(event))) teleportIn(event.player, event.npc);
    };
  }
}

/** "The player is teleported to the Sorceress's Garden" (returning visits). */
function handleAction(event) {
  if (!isApprentice(event) || event.handled || event.action !== "teleport" || !talkMaySetOff(event)) return;
  event.handled = true;
  event.end = true;
  teleportIn(event.player, event.npc);
}

function teleportByApprentice(event) {
  const { player, npc, npcId } = event;
  if (!player.getAttribute(TELEPORTED_ATTRIBUTE) || !isUnlocked(player)) {
    conversation(player, npcId, [["npc", REFUSAL_LINE]]);
    return;
  }
  if (hasFollower(player)) {
    conversation(player, npcId, [["npc", PET_LINE]]);
    return;
  }
  teleportIn(player, npc);
}

/** Only entry is recorded; routing to the gate tile belongs to MovementQueue. */
function gateEntry({ x, y, face }, at) {
  if (at.getX() !== x || at.getY() !== y || at.getZ() !== PLANE) return null;
  if (face === 0) return [x - 1, y];
  if (face === 2) return [x + 1, y];
  if (face === 1) return [x, y + 1];
  return [x, y - 1];
}

function crossGate(player, gate) {
  const destination = gateEntry(gate, player.getLocation());
  if (!destination || ObstacleRunner.isBusy(player)) return;
  ObstacleRunner.run({ player }, [{ wait: 1 }, { tele: destination }, { sound: GATE_SOUND }], { busyVarbit: true });
}

function openGate(event) {
  const season = seasonForGate(event.objectId);
  if (!season) return false;
  if (!meetsLevel(season, thievingLevel(event.player))) {
    event.player.sendMessage(`You need a Thieving level of ${season.level} to enter this garden.`);
    return;
  }
  if (event.object) crossGate(event.player, season.gate);
}

function drinkFromFountain(event) {
  if (event.objectId !== FOUNTAIN_ID) return false;
  event.player.moveTo(apprenticeHouse());
}

module.exports = function registerApprentice(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ObstacleRunner.init(pluginApi);
  api.persistAttribute(TELEPORTED_ATTRIBUTE);
  api.persistAttribute(OSMAN_HELPED_ATTRIBUTE, false);
  api.onCustomEvent("sorceress-s-garden:osman-help-status", osmanHelpStatus);
  api.onCustomEvent("sorceress-s-garden:osman-helped", recordOsmanHelp);
  api.onNpcInteraction(APPRENTICE_NAME, { Teleport: teleportByApprentice });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", selimLine);
  api.onCustomEvent("npc-dialogue:menu", selimMenu);
  api.onCustomEvent("npc-dialogue:choice", selimChoice);
  api.onPlayerLogin(sendJuiceWanted);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onObjectClick(GATE_IDS, 1, openGate);
  api.onObjectInteraction("Fountain", { "Drink-from": drinkFromFountain });
};

module.exports._test = {
  setCore(value) {
    core = value;
  },
  REFUSAL_LINE,
  PET_LINE,
  SPELL_LINE,
  TELEPORTED_ATTRIBUTE,
  OSMAN_HELPED_ATTRIBUTE,
  PET_ATTRIBUTE,
  isUnlocked,
  osmanHelpStatus,
  recordOsmanHelp,
  hasFollower,
  LANDING,
  teleportIn,
  selectVariant,
  answerCondition,
  handleLine,
  handleAction,
  teleportByApprentice,
  openGate,
  gateEntry,
  drinkFromFountain,
  _setApi(value) {
    api = value;
  },
};
