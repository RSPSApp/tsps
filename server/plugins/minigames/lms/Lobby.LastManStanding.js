/**
 * The Last Man Standing lobby in the Ferox Enclave, as captured (rsprox 20261026T161730):
 * - Lisa (br_host, a multinpc on varbit br_tutorial): her introduction ("Tell me more.") ends on
 *   "Now that you know more, would you like to take part in a game of Last Man Standing?", which
 *   sets br_tutorial and the rank 500; then "I'd like to play." -> "Which mode would you like to
 *   play?" (High Stakes struck through while it isn't running, Competitive (free entry), Casual,
 *   Cancel); a mode puts the player in its waiting area (Competitive: varbit br_mode_selected 1).
 *   Her Join option asks for the mode straight away (inferred);
 * - each mode's barrier (Competitive on the ground floor, Casual on the first, High Stakes on the
 *   second) lets a briefed player in ("You haven't completed the Last Man Standing introduction,
 *   please talk to Lisa before entering a game." otherwise) and out after "Forfeit - Are you
 *   sure?" (Yes. / No.);
 * - the lobby overlay (333) shows the rank ("Novice (500)"), the coffer and each mode's queue
 *   ("(13/24)", recoloured while the player waits in it), refreshed every 5 ticks, inside the
 *   lobby's building only, on its three floors (data `lobby.overlay`), and not before Lisa's
 *   introduction: it opens on the tick br_tutorial goes 0 to 1 (t47);
 * - Lisa calls for players overhead: "Come on, we need 5 more competitive participants!" ("... High Stakes
 *   participants!"; for the last one "Come on, we need another competitive participant!"), about every 15 ticks, the
 *   modes in turn, and nothing of it during a countdown;
 * - a Competitive or High Stakes game starts as the last player it needs arrives. Casual (Wiki) waits 60 seconds from
 *   its fourth player for others to join, and starts at once with 24; Lisa calls the last 30 overhead (data
 *   `countdown` of the mode). A wait that has begun runs out, also with fewer left;
 * - the scoreboard: "Wins: 1", "Kills: 5", "Games played: 8" (395 in the chatbox).
 * Wiki: Casual starts with 4; Competitive and High Stakes need a total level of 750 and 30 quest
 * points, or 1,500; Competitive only on members' worlds; no High Stakes for Ironmen; three
 * forfeits in a day bar both for the rest of the day. World config `LastManStanding:minPlayers`
 * lowers the 24 for small worlds, and `LastManStanding:highStakes` runs High Stakes.
 */
const Common = require("./Common.LastManStanding");
const Profile = require("./Profile.LastManStanding");
const Match = require("./Match.LastManStanding");
const Coffer = require("./Coffer.LastManStanding");
const Stash = require("./Stash.LastManStanding");
const Entering = require("../../combat/EnteringInCombat");
const QuestRuntime = require("../../quests/QuestRuntime");

const MIN_PLAYERS_CONFIG = "LastManStanding:minPlayers";
const HIGH_STAKES_CONFIG = "LastManStanding:highStakes";
const QUEUED_COLOUR = 992;
const IDLE_COLOUR = 32767;
const LISA_HEAD = "br_host_main";
const LISA_FORMS = ["br_host", "br_host_tutorial", "br_host_main"];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Players with the lobby overlay up. */
const overlay = new Set();
/**
 * Players in the map squares the lobby is in. The lobby is inside the Ferox Enclave's own Area
 * (which holds its players first), so it is followed per map square instead.
 */
const nearby = new Set();
/**
 * Waiting players whose death is under way. A respawn may move them (Death's Office) before `player:died`, which gives
 * their things back, so the move itself doesn't.
 */
const dying = new WeakSet();
/** Waiting High Stakes players told that their coffer no longer holds the fee. */
const toldShort = new WeakSet();
/** How far each mode's countdown is, in ticks, while it runs. */
const countdowns = new Map();
/** The lobby's tick of each mode's last call for players. */
const called = new Map();
let clock = 0;
/** Who is near the lobby (a test can swap it). */
const source = { players: () => [...nearby] };

const modes = () => Common.data.modes;
const modeOf = (key) => modes().find((mode) => mode.key === key) ?? null;

function minPlayers(mode = modeOf("competitive")) {
  const configured = Number(Common.api.getPluginConfig(MIN_PLAYERS_CONFIG, mode.minPlayers)) || mode.minPlayers;
  return Math.max(Common.data.minPlayersFloor, Math.min(mode.minPlayers, configured));
}

function highStakesOpen() {
  return Common.api.getPluginConfig(HIGH_STAKES_CONFIG, false) === true;
}

/** The mode whose waiting area the player stands in, or null. */
function waitingMode(player) {
  if (Match.gameOf(player)) return null;
  const at = player.getLocation();
  return modes().find((mode) => at.getZ() === mode.plane && Common.inBox(at, mode.waiting)) ?? null;
}

function waiting(player, mode) {
  const there = waitingMode(player);
  return mode ? there === mode : there != null;
}

function queued(mode = modeOf("competitive")) {
  return source.players().filter((player) => player?.isRegistered?.() !== false && waitingMode(player) === mode);
}

// ---------------------------------------------------------------- Lisa

/** Pages of [speaker, text]; then a menu ([text, action] pairs) or `done`. */
function talk(player, pages, { menu, done, title } = {}) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, ActionDialogue, OptionDialogue } = Common.core;
  const manager = player.getDialogueManager();
  const chain = new DialogueChainBuilder();
  let index = 0;
  for (const [speaker, text] of pages) {
    if (speaker === "player") chain.add(new PlayerDialogue(index++, text));
    else if (speaker === "box") chain.add(new StatementDialogue(index++, text));
    else chain.add(new NpcDialogue(index++, Common.npcId(LISA_HEAD), text, speaker));
  }
  if (menu) {
    const options = new OptionDialogue(index++, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        menu[Number(option) - 1]?.[1]();
      },
    }, ...menu.map(([text]) => text));
    if (title) options.setTitle(title);
    chain.add(options);
  } else {
    chain.add(new ActionDialogue(index++, {
      execute: () => {
        manager.reset();
        player.getPacketSender().sendInterfaceRemoval();
        done?.();
      },
    }));
  }
  manager.startDialogues(chain);
}

const LISA = "Lisa";
const WELCOME = "Welcome, are you looking to take part in a game of Last Man Standing?";
const BRIEFING = [
  ["player", "Tell me more."],
  [LISA, "It's simple. Anyone looking to participate enters the relevant waiting area. Once the waiting area has enough people, they are taken to the arena."],
  ["player", "Arena?"],
  [LISA, "Indeed. We have set up two arenas on another plane. When a game starts, we pick one at random. Once everyone arrives in the arena, the fight for survival begins."],
  [LISA, "Now, there's a few important things to be aware of. While in an arena, your physical and mental abilities will be boosted. Also, praying to the gods will not cost you any precious energies."],
  [LISA, "After a game has started, lethal fog will soon start filling the arena. This forces contenders to a designated safe zone and ensures no one escapes the fighting."],
  [LISA, "Be aware, you can't take any of your own belongings into the game. Instead, you can use only what you find in the arena, including anything we give you on arrival."],
  [LISA, "Regarding what you are given on arrival, you have a few options to pick from. Use my supply chest to configure your load-outs for the different battle styles."],
  [LISA, "Remember, this is a solo competition! Anyone attempting to form teams for an unfair advantage will be banished from further participation."],
];

function notNow(player) {
  talk(player, [["player", "Not right now."], [LISA, "No problem, come back if you happen to change your mind."]]);
}

function tellMore(player) {
  talk(player, BRIEFING, {
    done: () => {
      Profile.finishTutorial(player);
      if (seesOverlay(player)) openOverlay(player);
      talk(player, [[LISA, "Now that you know more, would you like to take part in a game of Last Man Standing?"]], {
        menu: [["I'd like to play.", () => play(player)], ["Not right now.", () => notNow(player)]],
      });
    },
  });
}

function play(player) {
  talk(player, [["player", "I'd like to play."], [LISA, "Which mode would you like to play?"]], { done: () => chooseMode(player) });
}

/** The captured menu: High Stakes, Competitive, Casual, Cancel (High Stakes struck while closed). */
function chooseMode(player) {
  Profile.sendLoadouts(player);
  const entry = (key) => {
    const mode = modeOf(key);
    const struck = key === "highstakes" && !highStakesOpen();
    return [struck ? `<str>${mode.menu}</str>` : mode.menu, () => enterWaiting(player, mode, null)];
  };
  talk(player, [], { menu: [entry("highstakes"), entry("competitive"), entry("casual"), ["Cancel", () => {}]] });
}

function talkToLisa({ player }) {
  if (!Profile.tutorialDone(player)) {
    talk(player, [[LISA, WELCOME]], { menu: [["Tell me more.", () => tellMore(player)], ["Not right now.", () => notNow(player)]] });
    return true;
  }
  talk(player, [[LISA, WELCOME]], {
    menu: [["I'd like to play.", () => play(player)], ["Tell me more.", () => tellMore(player)], ["Not right now.", () => notNow(player)]],
  });
  return true;
}

function joinLisa({ player }) {
  if (!Profile.tutorialDone(player)) return talkToLisa({ player });
  chooseMode(player);
  return true;
}

// ---------------------------------------------------------------- entry rules

const dayOf = (ms) => Math.floor(ms / DAY_MS);

/**
 * How often the player forfeited today. Wiki: three times a day bars them "for the rest of the day". Ours, no source
 * says: the day ends at 00:00 UTC, as this server's other daily limits do, and a forfeit counts for the day it is made on.
 */
function forfeitsToday(player) {
  const { since, count } = player.getAttribute(Common.ATTRIBUTES.forfeits) ?? {};
  if (!Number.isInteger(since) || !Number.isInteger(count) || count < 0) return 0;
  return dayOf(since) === dayOf(Date.now()) ? count : 0;
}

/** A forfeit in a ranked game counts towards the day's three (Wiki). `since` is the last one's time. */
function forfeited(player) {
  player.setAttribute(Common.ATTRIBUTES.forfeits, { since: Date.now(), count: forfeitsToday(player) + 1 });
}

function isIronman(player) {
  const query = { player, mode: "none" };
  Common.api.emitCustomEvent("ironman:mode", query);
  return query.mode !== "none";
}

/** Why a player can't wait for a mode, or null. */
function refusal(player, mode) {
  // "minigame:closed" { player, minigame, closed }: a world mode may shut a minigame (the leagues' Last Man Standing).
  const shut = { player, minigame: "last-man-standing", closed: false };
  Common.api.emitCustomEvent("minigame:closed", shut);
  if (shut.closed) return { line: "Last Man Standing is disabled on this world." };
  if (!Profile.tutorialDone(player)) return { box: Common.message("introNeeded") };
  if (!mode.ranked) return null;
  if (forfeitsToday(player) >= Common.data.forfeitsPerDay) return { line: Common.message("forfeited", { mode: mode.name }) };
  const { totalLevel, questPoints, totalLevelAlone } = Common.data.requirements;
  const total = player.getSkillManager().getTotalLevel();
  const points = Number(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE)) || 0;
  if (total < totalLevelAlone && (total < totalLevel || points < questPoints)) return { line: Common.message("requirements", { mode: mode.name }) };
  if (mode.key === "competitive" && Common.core.WorldDefinition.isMembersWorld() === false) return { line: Common.message("membersOnly") };
  if (mode.key === "highstakes") {
    if (!highStakesOpen()) return { line: Common.message("highStakesClosed") };
    if (isIronman(player)) return { line: Common.message("ironman") };
    if (!Coffer.canPay(player, mode.fee)) return { box: Common.message("needFee") };
  }
  return null;
}

function refuse(player, refused) {
  if (refused.box) talk(player, [["box", refused.box]]);
  else player.sendMessage(refused.line);
}

/** Into a mode's waiting area, beside the barrier tile they used (captured). */
function enterWaiting(player, mode, x) {
  // Lisa's menu can be answered after a game has taken the player; a player in one isn't moved out of it.
  if (Match.gameOf(player)) return;
  const refused = refusal(player, mode);
  if (refused) {
    refuse(player, refused);
    return;
  }
  if (Entering.refused(player)) return;
  if (mode.selected != null) Common.varbit(player, "br_mode_selected", mode.selected);
  const at = x ?? Common.randomInt(...Common.data.lobby.entryX);
  // Everyone waits empty-handed; their things come back as they leave or after their game.
  Stash.saveWaiting(player);
  player.moveTo(new Common.core.Location(at, mode.insideY, mode.plane));
}

/** Out through the barrier: their own things back. */
function leaveWaiting(player, mode, x) {
  player.moveTo(new Common.core.Location(x, mode.outsideY, mode.plane));
  Stash.giveBack(player);
}

function barrier({ player, object }) {
  const id = object?.getId?.();
  const mode = modes().find((candidate) => Common.locId(candidate.entrance) === id);
  if (!mode) return false;
  const x = object?.getLocation?.().getX?.() ?? player.getLocation().getX();
  if (waiting(player, mode)) {
    Common.api.sendMultiChatboxPrompt(player, Common.message("forfeit"),
      // The game can start while the question is open; Yes then leaves nothing (their stash is the game's to give back).
      "Yes.", () => { if (waiting(player, mode)) leaveWaiting(player, mode, x); },
      "No.", () => {});
    return true;
  }
  enterWaiting(player, mode, x);
  return true;
}

// ---------------------------------------------------------------- the overlay

function cofferText(player) {
  const coins = Profile.coffer(player);
  if (coins <= 0) return "Empty";
  return coins >= 1000000 ? `${Math.floor(coins / 100000) / 10}M` : `${Math.floor(coins / 1000)}K`;
}

/** The overlay is for a player inside the building, out of a game, who has had Lisa's introduction (captured). */
function seesOverlay(player) {
  const here = player.getLocation();
  return !Match.gameOf(player) && Profile.tutorialDone(player)
    && Common.data.lobby.overlay[here.getZ()]?.some((box) => Common.inBox(here, box)) === true;
}

function openOverlay(player) {
  if (!overlay.has(player)) {
    overlay.add(player);
    player.getPacketSender().sendSubInterface(Common.component("toplevel_osrs_stretch:overlay_hud"), Common.interfaceId("br_lobbyoverlay"), 1);
  }
  refreshOverlay(player);
}

function closeOverlay(player) {
  if (!overlay.delete(player)) return;
  const sender = player.getPacketSender();
  const hud = Common.component("toplevel_osrs_stretch:overlay_hud");
  // Another feature may have opened its own over it since: that one stays.
  if (sender.getSubInterfaceAt(hud)?.groupId === Common.interfaceId("br_lobbyoverlay")) sender.closeSubInterface(hud);
}

function refreshOverlay(player, counts = null) {
  if (!overlay.has(player)) return;
  const sender = player.getPacketSender();
  const mine = waitingMode(player);
  Common.text(player, "br_lobbyoverlay:rank", Common.rankText(Common.rankOf(player)));
  Common.text(player, "br_lobbyoverlay:coffer_amount", cofferText(player));
  for (const mode of modes()) {
    const count = counts?.get(mode) ?? queued(mode).length;
    Common.text(player, `br_lobbyoverlay:${mode.overlay}`, `(${count}/${minPlayers(mode)})`);
    sender.sendInterfaceColour(Common.component(`br_lobbyoverlay:${mode.overlay}`), mine === mode ? QUEUED_COLOUR : IDLE_COLOUR);
  }
}

/** A line over Lisa's head: every call in the lobby is hers (20261026T161730). */
function lisaSays(line) {
  const id = Common.npcId("br_host");
  const lisa = Common.core.World.getNpcs().search((npc) => npc?.getId() === id);
  lisa?.forceChat(line);
}

/**
 * Lisa calls for players (captured lines) for one of the modes where someone waits for more, [mode, how many more] each.
 * She has one line at a time, so they take turns: the one she called for longest ago, if that was long enough ago.
 */
function callForPlayers(short) {
  const { callEvery, shoutEvery } = Common.data.lobby;
  if (countdowns.size > 0 || clock % callEvery !== 0) return;
  const last = ([mode]) => called.get(mode) ?? -shoutEvery;
  const [next] = short.filter((entry) => clock - last(entry) >= shoutEvery).sort((a, b) => last(a) - last(b));
  if (!next) return;
  const [mode, n] = next;
  called.set(mode, clock);
  lisaSays(Common.message(n === 1 ? "needOne" : "needMore", { n, mode: mode.shout }));
}

/**
 * Whether a mode's wait is over: at once without a countdown or with all the players it takes, else when the countdown has
 * run. Counts one tick of it otherwise, with Lisa's line for that tick.
 */
function countedDown(mode, count) {
  const { countdown } = mode;
  if (!countdown || count >= mode.maxPlayers) return true;
  const ticks = countdowns.get(mode) ?? 0;
  if (ticks >= countdown.start) return true;
  countdowns.set(mode, ticks + 1);
  const seconds = countdown.calls[ticks];
  if (seconds) lisaSays(Common.message("countdown", { seconds, mode: mode.shout }));
  else if (ticks === countdown.starting) lisaSays(Common.message("starting", { mode: mode.shout }));
  return false;
}

const isDying = (player) => player.isDyingReturn?.() === true || dying.has(player);

/**
 * Who of a mode's queue can play: for High Stakes those who can pay; one who can't is told so once. Nobody whose death is
 * under way: taken into the game, the respawn would leave them on its island without being in it.
 */
function readyToPlay(mode, queue) {
  const living = queue.filter((player) => !isDying(player));
  if (!mode.fee) return living;
  return living.filter((player) => {
    if (Coffer.canPay(player, mode.fee)) {
      toldShort.delete(player);
      return true;
    }
    if (!toldShort.has(player)) {
      toldShort.add(player);
      player.sendMessage(Common.message("needFee"));
    }
    return false;
  });
}

/** Takes the fee of everybody, or of nobody: if one charge fails, those before it get back what they paid. */
function chargeAll(mode, players) {
  const paid = [];
  for (const player of players) {
    const free = Coffer.freeEntry(player);
    if (!Coffer.pay(player, mode.fee)) {
      for (const [payer, wasFree] of paid) Coffer.refund(payer, mode.fee, wasFree);
      return false;
    }
    paid.push([player, free]);
  }
  return true;
}

/** Enough players who can play become a game; High Stakes players pay as it starts. */
function startGame(mode, players) {
  if (mode.fee && !chargeAll(mode, players)) return;
  for (const player of players) closeOverlay(player);
  new Match.Game(players, mode).start();
}

function tick() {
  clock++;
  const counts = new Map();
  const short = [];
  for (const mode of modes()) {
    const min = minPlayers(mode);
    const queue = queued(mode);
    const ready = readyToPlay(mode, queue);
    const enough = ready.length >= min;
    // A countdown that has begun runs out, also with fewer left (20261026T161730 t593-643); who is there counts at its end.
    if ((enough || countdowns.has(mode)) && !countedDown(mode, ready.length)) {
      counts.set(mode, queue.length);
      continue;
    }
    countdowns.delete(mode);
    if (enough) {
      startGame(mode, ready.slice(0, mode.maxPlayers));
      counts.set(mode, queued(mode).length);
      continue;
    }
    counts.set(mode, queue.length);
    if (queue.length > 0) short.push([mode, min - ready.length]);
  }
  callForPlayers(short);
  const refresh = clock % Common.data.lobby.overlayEvery === 0;
  for (const player of source.players()) {
    if (!player?.isRegistered?.()) continue;
    returnBelongings(player);
    if (!seesOverlay(player)) closeOverlay(player);
    else if (!overlay.has(player)) openOverlay(player);
    else if (refresh) refreshOverlay(player, counts);
  }
}

/**
 * Someone out of the waiting areas some other way (a teleport) with their things still held: they
 * come back, as they would through the barrier.
 */
function returnBelongings(player) {
  if (!Stash.stashed(player) || waitingMode(player) || Match.gameOf(player) || isDying(player)) return;
  Stash.giveBack(player);
}

/** A waiting player died: the death took nothing that was put aside, so it comes back with the respawn. */
function died({ player }) {
  dying.delete(player);
  const stash = Stash.stashed(player);
  if (!stash || Match.gameOf(player)) return;
  // A death ends a divine potion (rsprox_transcripts/237/01148.txt), the one put aside too. An antifire runs on.
  if (stash.timers?.divine) player.setAttribute(Common.ATTRIBUTES.stash, { ...stash, timers: { ...stash.timers, divine: null } });
  // The respawn moves the player after this, so what doesn't fit waits for that.
  Stash.giveBack(player, { later: true });
  Stash.handOver(player);
  // A death restores the player; the levels and timers put aside are from before it.
  player.resetAttributes();
}

function dyingStarts({ player }) {
  if (Stash.stashed(player)?.waiting) dying.add(player);
}

/** The death stopped on an error: the move that follows gives everything back. */
function deathFailed({ player }) {
  dying.delete(player);
}

/** Whether a location's map square overlaps the lobby. */
function nearLobby(location) {
  const [x0, y0, x1, y1] = Common.data.lobby.bounds;
  const sx = location.getX() >> 6;
  const sy = location.getY() >> 6;
  return sx >= x0 >> 6 && sx <= x1 >> 6 && sy >= y0 >> 6 && sy <= y1 >> 6;
}

function follow({ player, location }) {
  const at = location ?? player?.getLocation?.();
  if (!player || !at) return;
  // Taken away from a waiting area: the lobby's tick only sees those near it.
  if (Stash.stashed(player)?.waiting) returnBelongings(player);
  if (nearLobby(at)) nearby.add(player);
  else {
    nearby.delete(player);
    closeOverlay(player);
  }
}

// ---------------------------------------------------------------- scoreboard

function scoreboard({ player }) {
  const sender = player.getPacketSender();
  Common.text(player, "br_scoreboard:wins", `Wins: ${Common.number(player, Common.ATTRIBUTES.wins)}`);
  Common.text(player, "br_scoreboard:kills", `Kills: ${Common.number(player, Common.ATTRIBUTES.kills)}`);
  Common.text(player, "br_scoreboard:games", `Games played: ${Common.number(player, Common.ATTRIBUTES.games)}`);
  sender.sendSubInterface(Common.component("chatbox:chatmodal"), Common.interfaceId("br_scoreboard"), 0);
  return true;
}

/** Lisa's ids: the multinpc and both of her forms. */
function lisaIds() {
  return LISA_FORMS.map(Common.npcId);
}

function entranceIds() {
  return modes().map((mode) => Common.locId(mode.entrance));
}

function forget({ player }) {
  overlay.delete(player);
  nearby.delete(player);
}

/** Captured: a teleport cast in a waiting area is refused, "Please use the door if you need to leave." */
function canTeleport(event) {
  if (!waiting(event.player)) return;
  event.allow = false;
  event.player.sendMessage(Common.message("useDoor"));
}

function attachLobby(api) {
  api.persistAttribute(Common.ATTRIBUTES.forfeits, null);
  api.onPlayerMapSquareChange(follow);
  api.onPlayerLogin(follow);
  api.onCustomEvent("player:dying", dyingStarts);
  api.onCustomEvent("player:died", died);
  api.onCustomEvent("player:death-failed", deathFailed);
  api.onNpcFirstClick(lisaIds(), talkToLisa);
  api.onNpcThirdClick(lisaIds(), joinLisa);
  api.onObjectFirstClick(entranceIds(), barrier);
  api.onCanTeleport(canTeleport);
  api.onObjectFirstClick([Common.locId("br_scoreboard")], scoreboard);
  api.onPlayerLogout(forget);
  Common.every(tick);
}

module.exports = {
  canTeleport,
  attachLobby, follow, openOverlay, closeOverlay, refreshOverlay, queued, minPlayers, talk, source, waiting, waitingMode,
  modeOf, refusal, forfeited, forfeitsToday, tick,
};
