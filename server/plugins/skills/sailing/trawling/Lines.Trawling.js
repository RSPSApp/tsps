// What trawling says, word for word from videos (docs/deep-sea-trawling.md, Lines): the net, the
// shoal and its depth, the catches. `who` is undefined for the player and a crewmate's name for
// theirs. Red, green and blue are the colours of Sailing's other lines (rsprox); the videos show
// the same three. Catches are on the spam channel: with Game set to Filtered they do not show.
const common = require("./Common.Trawling");

const { DEPTH } = common;

const GREEN = "229628";
const RED = "ff3045";
const BLUE = "3366ff";
/** Read off video x0dNC52h7k8 (8 s): the nearest of the purples the game writes in. */
const PURPLE = "6800bf";
const NUMBERS = ["no", "a", "two", "three", "four", "five", "six", "seven"];

const coloured = (colour, text) => `<col=${colour}>${text}</col>`;
const netOf = (who) => (who ? `${who}'s net` : "your net");
const sentence = (text) => text[0].toUpperCase() + text.slice(1);

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(common.core().ChatType.SPAM, text);
}

/** A fish as the lines name it: "giant krill" for a Raw giant krill. */
function fishName(itemId) {
  return common.core().CacheDefinitions.getItem(itemId).name.toLowerCase().replace(/^raw /, "");
}

/** "Your net is too deep to catch fish from the nearby marlin shoal.", or that it is at the right depth. */
function netDepth(player, who, depth, shoal) {
  const shoalName = `the nearby ${shoal.kind.name} shoal`;
  const state = depth === shoal.depth ? "at the correct depth" : depth > shoal.depth ? "too deep" : "not deep enough";
  player.sendMessage(coloured(depth === shoal.depth ? GREEN : RED,
    sentence(`${netOf(who)} is ${state} to catch fish from ${shoalName}.`)));
}

/** A net lowered (or raised) a step: green and naming the shoal when that is the shoal's depth. */
function netMoved(player, who, down, depth, shoal) {
  if (depth === DEPTH.raised) {
    player.sendMessage(`${who ? `${who} fully raises` : "You fully raise"} the net out of the water.`);
    return;
  }
  const verb = `${down ? "lower" : "raise"}${who ? "s" : ""}`;
  const moved = `${who ?? "You"} ${verb} the net`;
  if (shoal && depth === shoal.depth) {
    player.sendMessage(coloured(GREEN, `${moved} to the correct depth for the nearby ${shoal.kind.name} shoal.`));
  } else {
    player.sendMessage(`${moved}.`);
  }
}

/** The shoal changed depth: towards a net's depth, or away from it. */
function shoalMoved(player, who, depth, shoal) {
  const down = shoal.depth > shoal.previousDepth;
  const how = depth === shoal.depth ? `swims ${down ? "down" : "up"} to the same depth as ${netOf(who)}`
    : down ? "swims deeper into the depths" : "swims closer to the surface";
  player.sendMessage(coloured(BLUE, `The nearby ${shoal.kind.name} shoal ${how}.`));
}

/**
 * "You catch two marlin!", "Cabin Boy Jenkins catches an orangefin!". The player's own line has no
 * "an" (Wiki, Orangefin 15210815, which marks it as the game's).
 */
function caught(player, who, itemId, amount) {
  const name = fishName(itemId);
  const one = who && /^[aeiou]/.test(name) ? "an" : "a";
  spam(player, `${who ? `${who} catches` : "You catch"} ${amount === 1 ? one : NUMBERS[amount] ?? amount} ${name}!`);
}

module.exports = {
  BLUE, coloured, spam, fishName, netDepth, netMoved, shoalMoved, caught,
  OPERATE: "You begin operating the trawling net...",
  NEEDS_LOWERING: "The net will need lowering to begin catching fish from any nearby shoals.",
  /** Its colour is the Wiki's (Deep sea trawling 15435465, Changes). */
  NUMB: coloured("ef1020", "Your hands grow numb from holding the net in place for a long time without moving."),
  PAINT: coloured(PURPLE, "You've received some paint!"),
  EXTRA_FISH: "Trawler's trust: You catch an additional fish.",
  noSpace: (itemId) => `Your net has no more space for any ${common.core().CacheDefinitions.getItem(itemId).name.toLowerCase()}.`,
};
