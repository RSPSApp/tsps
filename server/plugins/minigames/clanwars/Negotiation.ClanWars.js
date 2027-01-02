/**
 * The Challenge between two teams' captains: both Challenge each other, set the terms together on clanwars_setup and
 * read them back on clanwars_confirm (scripts 554-591). The screens change the terms' varbits as they are clicked, so
 * a click that isn't taken is answered with the terms as they stand. Chat lines are ours: no recording has them.
 */
const Common = require("./Common.ClanWars");
const Screens = require("./Screens.ClanWars");
const Rules = require("./Rules.ClanWars");

const CHALLENGE_OPTION = 4;
const OP1 = 1 << 1;
/** Scripts 576 and 582 lay each row of the arena, objective, straggler and miscellaneous lists on three components. */
const ROW = 3;
const LISTS = Object.freeze(["arena", "wincondition", "stragglers"]);
const TOGGLES = Object.freeze(Object.keys(Rules.TOGGLES));
const CONFIRM_SCRIPT = 554;
const OPPONENT_CHANGED_SCRIPT = 591;
// Cache script554 waits150 client cycles (3s), corner_update waits250 (5s).
// Server authority rounds the latter up to whole 600ms game ticks.
const CONFIRM_DELAY_TICKS = 5;
const CHANGE_DELAY_TICKS = 9;
const requests = new Map();
let shutdownGeneration = 0;
function group(stage) { return Common.group(stage === "confirm" ? "clanwars_confirm" : "clanwars_setup"); }
/** Both still lead the teams they challenged for. */
function sameChannelKeys(players, keys) {
  return players.every((player) => Common.team(player, keys.get(player))?.leads(player))
    && keys.get(players[0]) !== keys.get(players[1]);
}

function channelsReserved(keys, except = null) {
  for (const key of keys.values()) if (Common.channelGames.has(key)) return true;
  for (const session of Common.negotiations.values()) {
    if (session === except) continue;
    for (const key of keys.values()) if ([...session.channelKeys.values()].includes(key)) return true;
  }
  return false;
}

function validPair(players, keys, except = null) {
  return players.length === 2 && players[0] !== players[1]
    && players.every((player) => Common.live(player) && Common.inLobby(player)
      && Screens.available(player)
      && !Common.matches.has(player))
    && sameChannelKeys(players, keys) && !channelsReserved(keys, except);
}

function sendRules(player, session) {
  for (const [name, value] of Object.entries(session.rules)) Common.bit(player, `clanwars_${name}`, value);
  Common.bit(player, "clanwars_useclansystem", Common.isClan(session.channelKeys.get(player)) ? 1 : 0);
}
/** Puts back what a click changed on the player's own screen. */
function resync(session, player) {
  sendRules(player, session);
  Common.bit(player, "clanwars_accept", session.accepted.has(player) ? 1 : 0);
}

function paintSetup(session, player) {
  resync(session, player);
  const sender = player.getPacketSender();
  const opponent = session.players.find((other) => other !== player);
  sender.sendString(`Clan Wars Setup: Challenging ${opponent.getDisplayName()}`, Common.uid("clanwars_setup:title"));
  for (const [name, rows] of [...LISTS.map((list) => [list, Rules.CHOICES[list]]), ["other", TOGGLES.length]]) {
    const list = Common.uid(`clanwars_setup:${name}`);
    sender.sendInterfaceFlagsRange(list, 0, rows * ROW - 1, 0);
    for (let row = 0; row < rows; row++) sender.sendInterfaceFlagsRange(list, row * ROW, row * ROW, OP1);
  }
  // Script 2877: the highlight, then the options from 1.
  for (const name of Rules.DROPDOWNS) {
    sender.sendInterfaceFlagsRange(Common.uid(`clanwars_setup:dropdown_${name}`), 1, Rules.CHOICES[name], OP1);
  }
  sender.sendInterfaceFlags(Common.uid("clanwars_setup:accept"), OP1);
}

function renderSetup(session) {
  session.changing = true;
  session.stage = "setup";
  session.accepted.clear();
  try {
    for (const player of session.players) {
      session.screens.set(player, Screens.open(player, group(session.stage)));
      paintSetup(session, player);
    }
  } finally { session.changing = false; }
}

function paintConfirm(session, player) {
  resync(session, player);
  player.getPacketSender()
    .sendString("Confirm Clan Wars challenge", Common.uid("clanwars_confirm:title"))
    .sendClientScript(CONFIRM_SCRIPT, 0, Rules.summary(session.rules))
    .sendInterfaceFlags(Common.uid("clanwars_confirm:button"), OP1);
}

function renderConfirm(session) {
  session.changing = true;
  session.stage = "confirm";
  session.accepted.clear();
  session.confirmRevision = session.revision;
  session.confirmAfter = Common.now() + CONFIRM_DELAY_TICKS;
  try {
    for (const player of session.players) {
      session.screens.set(player, Screens.open(player, group(session.stage)));
      paintConfirm(session, player);
    }
  } finally { session.changing = false; }
}

function close(session) {
  session.task?.stop();
  session.changing = true;
  for (const player of session.players) Common.negotiations.delete(player);
  try {
    for (const player of session.players) {
      Common.bit(player, "clanwars_accept", 0);
      Screens.close(session.screens.get(player));
    }
  } finally { session.changing = false; }
}

function cancel(session, message = "The Clan Wars challenge was cancelled.") {
  if (session.closed) return;
  session.closed = true;
  close(session);
  for (const player of session.players) if (Common.live(player)) player.sendMessage(message);
}

function cancelPlayer(player) {
  const session = Common.negotiations.get(player);
  if (session) cancel(session);
  for (const [sender, request] of requests) {
    if (sender === player || request.target === player) requests.delete(sender);
  }
}

function challenge(player, target) {
  const own = Common.captain(player, target);
  const other = Common.captain(target, player);
  if (!own || !other) {
    player.sendMessage("Both of you must lead different teams: a chat-channel as captain or higher, or a clan that lets you initiate Clan Wars.");
    return;
  }
  const players = [player, target];
  const channelKeys = new Map([[player, own.key], [target, other.key]]);
  if (!validPair(players, channelKeys) || players.some((p) => Common.negotiations.has(p) || p.busy())) {
    player.sendMessage("That team is not available for a Clan Wars challenge.");
    return;
  }
  const reciprocal = requests.get(target);
  if (reciprocal?.target === player && reciprocal.current() && validPair(players, reciprocal.channelKeys)) {
    requests.delete(player);
    requests.delete(target);
    const session = {
      players, channelKeys, screens: new Map(), rules: Rules.create(), stage: "setup", accepted: new Set(),
      revision: 0, acceptAfter: new Map(players.map((p) => [p, Common.now()])), closed: false,
    };
    for (const p of players) {
      Common.negotiations.set(p, session);
      // Whoever waited for the answer may be following somebody, or on the way to something: both step again
      // after a reset, and a step off the tile ends the negotiation.
      p.getMovementQueue().reset();
      p.getMovementQueue().resetFollow();
      Common.core.TaskManager.cancelWalkToTasks(p.getIndex());
    }
    renderSetup(session);
    // Scope polling to this live negotiation. The existing Ferox area retains ownership
    // of the lobby's Wilderness/protection state; no competing area or global process hook.
    session.task = new (class extends Common.core.Task {
      constructor() { super(1, false); }
      execute() { process(session.players[0]); if (session.closed) this.stop(); }
    })();
    Common.core.TaskManager.submit(session.task);
    return;
  }
  requests.set(player, { target, channelKeys, current: Screens.uninterrupted(player) });
  player.sendMessage(`You challenge ${target.getDisplayName()}'s team to Clan Wars.`);
  target.sendMessage(`${player.getDisplayName()} challenges your team to Clan Wars. Right-click them and choose Challenge to set the terms.`);
}

function route(event) {
  const { player, target, option } = event;
  if (event.handled || option !== CHALLENGE_OPTION || !Common.inLobby(player)) return;
  event.handled = true;
  if (!target || !Common.inLobby(target) || player === target) return;
  // A cancelled shutdown resumes the same world, including queued walks.
  const generation = shutdownGeneration;
  const uninterrupted = Screens.uninterrupted(player);
  player.getMovementQueue().walkToEntity(target, () => {
    if (generation !== shutdownGeneration || !uninterrupted()) return;
    if (!Common.inLobby(player) || !Common.inLobby(target) || !Common.live(target)) return;
    const a = player.getLocation(), b = target.getLocation();
    if (a.getZ() !== b.getZ() || Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY())) > 2) return;
    challenge(player, target);
  });
}

/**
 * Challenge clicked again, on the captain it is already open with: the second half of a double click must not close the
 * screen the first one opened, as other clicks on the world do.
 */
function clickedAgain(event) {
  const { player, packet } = event;
  if (packet.type !== "player_option" || packet.option !== CHALLENGE_OPTION) return;
  const target = Common.core.World.getPlayers().get(packet.index);
  if (target && target !== player && Common.negotiations.get(player)?.players.includes(target)) event.handled = true;
}

function changeRules(session, player, key, value) {
  const next = { ...session.rules, [key]: value };
  if (!Rules.validate(next)) {
    player.sendMessage("Ignore 5 can only be used in a Last Team Standing battle.");
    return resync(session, player);
  }
  if (session.rules[key] === value) return resync(session, player);
  session.rules = next;
  session.revision++;
  session.accepted.clear();
  for (const p of session.players) {
    resync(session, p);
    if (p === player) continue;
    session.acceptAfter.set(p, Common.now() + CHANGE_DELAY_TICKS);
    p.getPacketSender().sendClientScript(OPPONENT_CHANGED_SCRIPT);
  }
}

function current(session) {
  return validPair(session.players, session.channelKeys, session)
    && session.players.every((p) => Screens.intact(session.screens.get(p)));
}

function redraw({ player }) {
  const session = Common.negotiations.get(player);
  if (!session || session.changing) return;
  if (!current(session)) return cancel(session);
  const paint = session.stage === "setup" ? paintSetup : paintConfirm;
  Screens.redraw(session.screens.get(player), () => paint(session, player));
}

function accept(session, player) {
  if (!Rules.validate(session.rules)) return cancel(session);
  if (Common.now() < (session.acceptAfter.get(player) ?? 0)) {
    Common.bit(player, "clanwars_accept", 0);
    return;
  }
  if (session.stage === "confirm"
    && (Common.now() < session.confirmAfter || session.confirmRevision !== session.revision)) {
    Common.bit(player, "clanwars_accept", 0);
    return;
  }
  // Script 590 refuses these on the player's own screen; nothing else may slip them past it.
  const conflict = Rules.conflict(session.rules);
  if (conflict) {
    player.sendMessage(conflict);
    Common.bit(player, "clanwars_accept", 0);
    return;
  }
  session.accepted.add(player);
  Common.bit(player, "clanwars_accept", 1);
  if (session.accepted.size !== 2) return;
  if (session.stage === "setup") return renderConfirm(session);
  // Remove the modal ownership before Match takes it over; retained rules cannot change.
  session.rules = Object.freeze({ ...session.rules });
  session.closed = true;
  close(session);
  const started = require("./Match.ClanWars").start({
    players: session.players,
    channelKeys: session.players.map((p) => session.channelKeys.get(p)),
    rules: session.rules,
  });
  if (!started) {
    for (const p of session.players) if (Common.live(p)) p.sendMessage("The Clan Wars challenge could not be started.");
  }
}

/** The term a click on the setup screen sets, and to what; null for anywhere else. */
function choice(rules, child, slot) {
  const clicked = (name) => child === (Common.uid(`clanwars_setup:${name}`) & 0xffff);
  const row = Number.isInteger(slot) && slot % ROW === 0 ? slot / ROW : -1;
  if (clicked("other")) {
    const key = TOGGLES[row];
    return key ? [key, 1 - rules[key]] : null;
  }
  for (const key of LISTS) if (clicked(key)) return row >= 0 && row < Rules.CHOICES[key] ? [key, row] : null;
  for (const key of Rules.DROPDOWNS) {
    if (clicked(`dropdown_${key}`)) return Number.isInteger(slot) && slot >= 1 && slot <= Rules.CHOICES[key] ? [key, slot - 1] : null;
  }
  return null;
}

function click(event) {
  const button = event.buttonId;
  const setup = Common.group("clanwars_setup"), confirm = Common.group("clanwars_confirm");
  const eventGroup = event.groupId ?? (button >>> 16);
  if (eventGroup !== setup && eventGroup !== confirm) return;
  if (!Screens.consistent(event)) return;
  event.handled = true;
  const { player } = event;
  const session = Common.negotiations.get(player);
  if (!session || session.closed || session.changing || eventGroup !== group(session.stage)) return;
  if (!current(session)) return cancel(session);
  if (!Screens.clicked(session.screens.get(player), event)) return;
  // Native IF_BUTTON operations arrive as action; browser operations may carry opId.
  if ((event.opId ?? event.action) !== 1) return resync(session, player);
  const child = event.childId ?? (button & 0xffff);
  const clicked = (name) => child === (Common.uid(name) & 0xffff);
  if (session.stage === "confirm") {
    if (clicked("clanwars_confirm:button")) accept(session, player);
    return;
  }
  if (clicked("clanwars_setup:accept")) return accept(session, player);
  const chosen = choice(session.rules, child, event.slot);
  if (chosen) changeRules(session, player, ...chosen);
  else resync(session, player);
}

function process(player) {
  const session = Common.negotiations.get(player);
  if (!session || session.changing || session.closed) return;
  if (!current(session)) cancel(session);
}

function gone({ player }) { cancelPlayer(player); }
/** Leaving a chat-channel ends the challenge made for it; a clan channel's is noticed on the next tick. */
function channelLeft({ player, channelKey }) {
  const keys = Common.negotiations.get(player)?.channelKeys ?? requests.get(player)?.channelKeys;
  if (keys && (channelKey == null || keys.get(player) === channelKey)) cancelPlayer(player);
}
function closed({ player, interfaceId }) {
  const session = Common.negotiations.get(player);
  if (session && !session.changing && interfaceId === group(session.stage)) cancel(session);
}
function opened({ player, groupId, targetUid }) {
  const session = Common.negotiations.get(player);
  if (session && !session.changing && targetUid === Common.uid("toplevel_osrs_stretch:mainmodal")
    && groupId !== group(session.stage)) cancel(session);
}
function shutdown() {
  shutdownGeneration++;
  for (const session of new Set(Common.negotiations.values())) cancel(session);
  requests.clear();
}
function attach(api) {
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("player:world-input", clickedAgain);
  api.onCustomEvent("player:option-route", route);
  api.onInterfaceActionClick(click);
  api.onPlayerDisconnect(gone);
  api.onPlayerLogout(gone);
  api.onCustomEvent("friends-chat:left", channelLeft);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("interface:opened", opened);
}

module.exports = { attach, process, cancelPlayer, shutdown };
