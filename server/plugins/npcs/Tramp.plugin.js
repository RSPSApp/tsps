/**
 * The Varrock Tramp remembers who last turned him down.
 *
 * Recorded:
 *   - Turning him down ("Sorry, you'll have to earn it yourself, just like I did." / "Please yourself.", or "I haven't
 *     got any." / "Yeah, right, they all say that.") makes that player the one he shouts about: one of his page's three
 *     overhead lines ("I hate [player name]!", "[player name] is mean!", "Don't ask [player name] for anything -
 *     [he's/she's/they're] stingy!"), on a 25-tick beat, until someone else turns him down (rsprox 232/03216, normal
 *     world 367: refusals at ticks 2626 and 2832, shouts every 25 ticks from 2841; 227/01723 tick 11297 then 11314;
 *     227/20241209T073519 tick 2368, then the new name from 2415). A beat on which he is talking to a player passes
 *     without a shout (03216 tick 2891).
 *   - The player he shouts about hears "I know I've asked you before, but have you any spare change this time?" in place
 *     of his greeting, and the talk goes on as anyone's: with a coin the "What would you like to say?" menu (03216 ticks
 *     2629-2632), without one "I haven't got any." / "Yeah, right, they all say that." (03216 ticks 2890-2893). Paying
 *     him puts that player out of his mind, so the next greeting is the plain one and the shouts stop (03216 tick 2632,
 *     then 2829).
 *   - Anyone else is greeted with "Got any spare change, mate? That stingy [name] wouldn't give me anything.", the name he
 *     is shouting (227/20241127T174836 ticks 2149-2156, 227/20241209T073519 ticks 2340-2365, 227/01723 tick 11292).
 * Ours: one memory per Tramp, kept until another refusal or the payment replaces it (no recording shows it run out);
 * the beat falls on world ticks divisible by 25; while the player is logged in he uses their display name as it is
 * now, so a name change shows at once (no recording shows one).
 */
const { formatPlayerText } = require("./NpcDialogues.plugin.js");
const { loadTranscripts } = require("../quests/QuestRuntime");

const PAGE = "Tramp";
const ASKED_AGAIN = "I know I've asked you before, but have you any spare change this time?";
const SHOUTS = "overhead-dialogue-if-the-player-refuses-to-give-coins";
const GREETING = "Got any spare change, mate?";
const REFUSED = new Set(["Please yourself.", "Yeah, right, they all say that."]);
const PAID = "Thanks, mate!";
const SHOUT_TICKS = 25;

let api = null;
/** Tramp -> { username, name, shouts }: the last player to turn him down, and his lines about them. */
const stingy = new Map();

/** The page's three overhead lines, with the player's name and pronoun filled in as they are now. */
function shoutsAbout(player) {
  const [random] = loadTranscripts(api)[PAGE].variants[SHOUTS];
  return random.options.map((option) => formatPlayerText(option.steps[0].npc, player));
}

/** The remembered player's name and his lines about them as they are now while they are logged in, else as last known. */
function current(remembered) {
  const player = api.core.World.getPlayerByName(remembered.username);
  if (player) Object.assign(remembered, { name: player.getDisplayName(), shouts: shoutsAbout(player) });
  return remembered;
}

function onLine(event) {
  const { player, npc, step } = event;
  if (!player || !npc || typeof step?.npc !== "string" || event.playing?.page !== PAGE) return;
  const text = String(event.text ?? "");
  const remembered = stingy.get(npc);
  if (text === GREETING && remembered) {
    event.text = remembered.username === player.getUsername() ? ASKED_AGAIN
      : `${GREETING} That stingy ${current(remembered).name} wouldn't give me anything.`;
  } else if (REFUSED.has(text)) {
    stingy.set(npc, { username: player.getUsername(), name: player.getDisplayName(), shouts: shoutsAbout(player) });
  } else if (text === PAID && remembered?.username === player.getUsername()) {
    stingy.delete(npc);
  }
}

/** In a conversation with a player (a line or a menu open), he lets the beat pass. */
function talking(npc) {
  const player = npc.getInteractingMobile?.();
  if (player?.isPlayer?.() !== true) return false;
  return player.getDialogueManager().isActive() || api.core.MultiChatboxPrompt?.getPending?.(player) != null;
}

function shout() {
  if (api.core.World.getProcessCycle() % SHOUT_TICKS !== 0) return;
  for (const [npc, remembered] of stingy) {
    if (!npc.isRegistered()) {
      stingy.delete(npc);
      continue;
    }
    if (talking(npc)) continue;
    const { shouts } = current(remembered);
    npc.forceChat(shouts[Math.floor(Math.random() * shouts.length)]);
  }
}

function start() {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class TrampShoutTask extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      shout();
    }
  })());
}

module.exports = {
  name: "Tramp",
  description: "The Varrock Tramp shouts about the last player who turned him down, and names them to the next.",
  register(pluginApi) {
    api = pluginApi;
    api.onServerStartup(start);
    api.onCustomEvent("npc-dialogue:line", onLine);
  },
};
