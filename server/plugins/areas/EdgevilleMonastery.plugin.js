/**
 * Joining the Edgeville Monastery's order (https://oldschool.runescape.wiki/w/Edgeville_Monastery): its two ladders
 * up (loc 2641) are for members of the order, and Abbot Langley lets in anyone with 31 Prayer.
 *
 * The south-eastern ladder is as two recordings have it (rsprox 3f36c1561aa94790844c8031213e9995 ticks 1207-1228 and
 * 5fbe0e5802594c26bc370ccee2875537 ticks 948-977): the click opens Abbot Langley's refusal instead of climbing,
 * varbit 4907 (monastery_enter) is set as his "You may join." shows, and the next click climbs, with a filterable
 * "You climb up the ladder.".
 *
 * From the Wiki's transcripts, not recorded: the refusal below 31 Prayer (a boost does not count, Wiki: Edgeville
 * Monastery), and the monk who answers at the south-western ladder.
 *
 * Abbot Langley's talks end for a player who dies, teleports or is moved away, or whose chat another box takes (ours: no
 * public recording continues one).
 */
const { createTalks } = require("../world/ScopedTalks");

const ABBOT_PAGE = "Abbot Langley";
const JOINED_ATTRIBUTE = "edgeville-monastery:joined";
const JOINED_VARBIT = "monastery_enter";
const REQUIRED_PRAYER = 31;
const LADDER_ID = 2641;
const LADDER_Y = 3483;
const ABBOT_LADDER_X = 3057;
const MONK_LADDER_X = 3046;
const ABBOT_VARIANT = "standard-dialogue-interacting-with-the-south-eastern-ladder-before-joining-the-edgeville-monastery-order";
const MONK_VARIANT = "edgeville-monastery-floornumber-uk-0-caps-y-nohelp-y-interacting-with-the-south-western-ladder-before-joining-the-edgeville-monastery-order";
const JOINED_LINE = "Ok, I see you are someone suitable for our order. You may join.";
const CLIMB_MESSAGE = "You climb up the ladder.";

let api;
let core;

const joined = (player) => player.getAttribute(JOINED_ATTRIBUTE) === true;

function sendJoined(player) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(JOINED_VARBIT), joined(player) ? 1 : 0);
}

/** A click on either ladder up: members climb, anyone else is told about the order. */
function claimLadder(request) {
  const { player, object, objectId } = request;
  if (request.handled || objectId !== LADDER_ID || !object) return;
  const at = object.getLocation();
  const abbot = at.getX() === ABBOT_LADDER_X;
  if (at.getY() !== LADDER_Y || (!abbot && at.getX() !== MONK_LADDER_X)) return;
  request.handled = true;
  if (joined(player)) {
    api.emitCustomEvent("ladders:climbUp", {
      player,
      object,
      objectId,
      onArrival: () => player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, CLIMB_MESSAGE),
    });
    return;
  }
  api.emitCustomEvent("npc-dialogue:start", {
    player,
    npcId: abbot ? core.NpcIdentifiers.ABBOT_LANGLEY : core.NpcIdentifiers.MONK_11,
    variant: abbot ? ABBOT_VARIANT : MONK_VARIANT,
    exact: true,
    handled: false,
  });
}

function answerCondition({ player, npcId, text }) {
  if (npcId !== core.NpcIdentifiers.ABBOT_LANGLEY) return null;
  if (text === "If the player has not joined the Edgeville Monastery order:") return !joined(player);
  const devout = player.getSkillManager().getMaxLevel(core.Skill.PRAYER) >= REQUIRED_PRAYER;
  if (text === "If the player has 31 prayer:") return devout;
  if (text === "If the player does not have 31 prayer:") return !devout;
  return null;
}

/** The player joins as Abbot Langley says so, whether at the ladder or in his own conversation. */
function joinOnLine(event) {
  const { player, npcId, text } = event;
  if (npcId !== core.NpcIdentifiers.ABBOT_LANGLEY || text !== JOINED_LINE) return;
  event.before = () => {
    player.setAttribute(JOINED_ATTRIBUTE, true);
    sendJoined(player);
  };
}

/** Abbot Langley's Talk-to, with an owner as his talk at the ladder has. */
function talkToAbbot(talks, event) {
  if (event.npcId === core.NpcIdentifiers.ABBOT_LANGLEY) talks.play(event);
}

module.exports = {
  name: "EdgevilleMonastery",
  description: "Edgeville Monastery's order: joining it with Abbot Langley at 31 Prayer, and the ladders only its members climb.",
  members: false,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(JOINED_ATTRIBUTE, false);
    api.onCustomEvent("ladders:climb", claimLadder);
    api.onNpcDialogueCondition(answerCondition);
    const talks = createTalks(api, [ABBOT_PAGE]);
    talks.listen("npc-dialogue:line", joinOnLine);
    talks.holdAll();
    api.onNpcInteraction(talkToAbbot.bind(null, talks));
    api.onPlayerLogin(({ player }) => sendJoined(player));
  },
};
