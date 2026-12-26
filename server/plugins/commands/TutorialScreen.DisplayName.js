/**
 * A new account's "Set display name" screen (tutorial_displayname, 558), before the character
 * design, as captured (rsprox captures local 1002400 ticks 0-56, local 1002546 ticks 0-185; both
 * new accounts, rev 241/242):
 * - it opens as the main modal with the tutorial text "Setting your name" (Tutorial Island draws
 *   the text) and tutorial_displayname_allow_input (4139, input on); displayname_status (5605) 1;
 * - "Enter name" (558:7) turns the input on again (4139), after trigger_ondialogabort when it was
 *   still on; the client keeps the typed name itself (varc 436);
 * - "Look up name" (558:18) comes as the typed name (resume_p_stringdialog) and the click: status
 *   2 and tutorial_displayname_push_name (4144, input off), then 2 ticks later either status 4 and
 *   "Great! The display name <name> is available!...", or status 1 and "Sorry, the display name
 *   <name> is not available." (sent alone, then with the suggestion line). The first not-available
 *   answer also shows three suggestions and moves the status line to y 118; later ones keep the
 *   same three and send only the texts (1002546 lines 1127-1137 vs 1225-1228). An available
 *   answer while they show hides them and moves the line back to y 131;
 * - "Set name" (558:19, once the looked-up name is available) is status 5 and "Requesting...",
 *   then 2 ticks later (rev 242, 1002546 ticks 231-233; 4 on rev 241, 1002400 ticks 51-55: the
 *   name service's latency) the new name in the appearance, synth sound 2655 and script 4145
 *   (clears the client's typed name); rev 241 also sets displayname_changedthissession (5607) 1,
 *   rev 242 doesn't, and this follows rev 242;
 *   the tick after, has_displayname_transmitter (8119) 1, the screen closes and the character
 *   design opens.
 * Ours: the suggestions' wording (live's differ every time: "43 Plus 2249", "26melzar2893"), the
 * three suggestion buttons (cache op "Set name", never clicked in a recording) setting that name
 * as Set name does, and every name the ::displayname rules refuse counting as not available. The
 * first name isn't a change: it starts no 28-day wait (the screen: "This may be changed at a
 * later stage."). A logout before Set name keeps the login name and shows the screen again at the
 * next login, without the welcome screen first. A name already set is never asked for again: an
 * account entering another of its worlds (a league, a Hardcore world) for the first time, or
 * starting over there, goes straight to the character design.
 */
const { DisplayNames } = require("../../src/main/typescript/elvarg/game/entity/impl/player/DisplayNames");

const INTERFACE_ID = 558; // tutorial_displayname
const uid = (child) => (INTERFACE_ID << 16) | child;
const COMPONENT = {
  NAME: 7, NAME_HIGHLIGHT: 8, NAME_TEXT: 12, STATUS: 13, SUGGESTIONS: 14,
  SUGGESTION: [15, 16, 17], LOOK_UP: 18, SET_NAME: 19,
};
const SCRIPT = { ALLOW_INPUT: 4139, PUSH_NAME: 4144, CLEAR_NAME: 4145 };
const VARBIT = { STATUS: 5605, HAS_NAME_TRANSMITTER: 8119 };
const STATUS = { IDLE: 1, LOOKING_UP: 2, AVAILABLE: 4, REQUESTING: 5 };
const LOOKUP_TICKS = 2;
const REQUEST_TICKS = 2;
const CLOSE_TICKS = 1;
const NAME_SET_SOUND = 2655;
const STATUS_Y = { AVAILABLE: 131, TAKEN: 118 };
const SUGGESTION_WORDS = ["Plus", "Song", "Fight", "Melzar", "Dance", "Cows", "Hunt", "Rune", "Swan", "Blade"];
const MAX_LENGTH = 12;

const PENDING_ATTRIBUTE = "display-names:first-name-pending";
const ENABLED_CONFIG = "DisplayName:newAccountScreen";

let api = null;
let rules = null;
/** Player -> what opens once the name is set (the character design). */
const continuations = new WeakMap();
/** Player -> { typed, lookedUp, available, suggestions, inputOn, generation, requesting }. */
const screens = new WeakMap();
/** Players whose onboarding was skipped, perhaps before the screen came to open (it does a microtask after the login). */
const skipped = new WeakSet();

function useRules(given) {
  rules = given;
}

function attach(pluginApi) {
  api = pluginApi;
}

function enabled() {
  return api.getPluginConfig(ENABLED_CONFIG, true) !== false;
}

function later(ticks, action) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(ticks, null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** The five components 4139/4144 take, in their order. */
function inputArgs() {
  return [uid(COMPONENT.LOOK_UP), uid(COMPONENT.SET_NAME), uid(COMPONENT.NAME_TEXT), uid(COMPONENT.NAME_HIGHLIGHT), uid(COMPONENT.NAME)];
}

function allowInput(player, state) {
  state.inputOn = true;
  player.getPacketSender().sendClientScript(SCRIPT.ALLOW_INPUT, ...inputArgs(), 1);
}

function open(player) {
  const state = { typed: "", lookedUp: "", available: false, suggestions: [], suggestionsShown: false, inputOn: false, generation: 0, requesting: false };
  screens.set(player, state);
  player.setAttribute(PENDING_ATTRIBUTE, true);
  const out = player.getPacketSender();
  out.sendVarbit(VARBIT.STATUS, STATUS.IDLE);
  out.sendInterface(INTERFACE_ID);
  allowInput(player, state);
  armInput(player, state);
}

/** The typed name comes as a string answer just before Look up name's click; it stays armed. */
function armInput(player, state) {
  player.setEnteredSyntaxAction({
    execute: (value) => {
      if (screens.get(player) !== state) return;
      state.typed = String(value ?? "");
      // A new object: the core drops an action that hands back the same one once it has run.
      armInput(player, state);
    },
  });
}

function isOpen(player) {
  return screens.has(player) && player.getInterfaceId?.() === INTERFACE_ID;
}

/**
 * Whether a new character is its account's first: one entering another profile's world, or remade
 * after a Hardcore life ended, has a save there and had its name already.
 */
function firstCharacter({ player, login }) {
  const { GameConstants, PLAYER_PROFILES } = api.core;
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const username = player.getUsername();
  const stored = (profile) => persistence.exists(username, profile) || persistence.heldFromLogin?.(username, profile) === true;
  // This profile's own save counts too, unless the login says the account is new: it may just have been written.
  return !PLAYER_PROFILES.some((profile) => !(login?.isNewLoginAccount === true && profile === player.getProfile()) && stored(profile));
}

/**
 * "account:initial-name" { player, login, then, handled }: MakeOverMage asks before the first
 * character design. `then` opens the design once a name is set.
 */
function initialName(request) {
  const { player } = request;
  if (request.handled || !player || skipped.has(player) || !enabled() || !firstCharacter(request)) return;
  request.handled = true;
  continuations.set(player, request.then);
  open(player);
}

/** An account that logged out on the screen sees it again, then the design. */
function login({ player, isNewAccount }) {
  if (isNewAccount || !player || player.getAttribute(PENDING_ATTRIBUTE) !== true) return;
  if (!enabled()) {
    // It plays on under its login name: switched on again later, the screen stays away.
    player.setAttribute(PENDING_ATTRIBUTE, false);
    return;
  }
  queueMicrotask(() => {
    if (skipped.has(player)) return;
    continuations.set(player, () => api.emitCustomEvent("makeover-mage:open", { player }));
    open(player);
  });
}

/** "account:creation-pending": what follows the character design waits for the name too; the island shows its text for it. */
function creationPending(query) {
  if (query.player?.getAttribute(PENDING_ATTRIBUTE) !== true) return;
  query.pending = true;
  query.displayName = true;
}

/** "welcome-screen:skip": an account still without its name comes back to the screen, as a new one gets it. */
function skipWelcome(request) {
  if (enabled() && request.player.getAttribute(PENDING_ATTRIBUTE) === true) request.skip = true;
}

function enterName({ player }) {
  const state = screens.get(player);
  if (!state || !isOpen(player)) return false;
  if (state.inputOn) player.getPacketSender().abortInputPrompt();
  allowInput(player, state);
  armInput(player, state);
  return true;
}

function cleanName(raw) {
  return rules ? rules.cleanName(raw) : String(raw ?? "").trim();
}

/**
 * The ::displayname rules, less the wait (this isn't a change) and "already your name": the login
 * name, or a name already claimed here whose saved pending flag a crash kept.
 */
function available(player, name) {
  if (!name || !rules) return false;
  const key = DisplayNames.key(name);
  if (key === DisplayNames.key(player.getUsername()) || key === DisplayNames.key(player.getDisplayName())) return true;
  const problem = rules.problemOf(player, name, Date.now());
  return !problem || problem.kind === "cooldown";
}

/** Ours: three free names in the captured "<n> <word> <n>" shape. */
function suggest(player) {
  const names = [];
  for (let tries = 0; names.length < 3 && tries < 100; tries++) {
    const word = SUGGESTION_WORDS[Math.floor(Math.random() * SUGGESTION_WORDS.length)];
    const name = `${1 + Math.floor(Math.random() * 99)} ${word} ${1 + Math.floor(Math.random() * 9999)}`;
    if (name.length <= MAX_LENGTH && !names.includes(name) && available(player, name)) names.push(name);
  }
  return names;
}

function lookUp({ player }) {
  const state = screens.get(player);
  if (!state || !isOpen(player) || state.requesting) return false;
  // Look up name only shows while the typed name differs from the last one looked up (script 2575).
  const name = cleanName(state.typed);
  if (!name) return true;
  const out = player.getPacketSender();
  state.inputOn = false;
  state.available = false;
  state.lookedUp = name;
  const generation = ++state.generation;
  out.sendVarbit(VARBIT.STATUS, STATUS.LOOKING_UP);
  out.sendClientScript(SCRIPT.PUSH_NAME, ...inputArgs(), name);
  later(LOOKUP_TICKS, () => {
    if (screens.get(player) !== state || state.generation !== generation || !isOpen(player)) return;
    showLookup(player, state, name);
  });
  return true;
}

function showLookup(player, state, name) {
  const out = player.getPacketSender();
  const shown = `<col=ffffff>${name}</col>`;
  if (available(player, name)) {
    state.available = true;
    out.sendVarbit(VARBIT.STATUS, STATUS.AVAILABLE);
    out.sendString(`Great! The display name ${shown} is <col=00ff00>available</col>!<br>You may set this name now, or enter another to look up.`, uid(COMPONENT.STATUS));
    if (state.suggestionsShown) {
      state.suggestionsShown = false;
      out.sendInterfaceDisplayState(uid(COMPONENT.SUGGESTIONS), true);
      out.sendInterfacePosition(uid(COMPONENT.STATUS), 0, STATUS_Y.AVAILABLE);
    }
    return;
  }
  const taken = `Sorry, the display name ${shown} is <col=ff0000>not available</col>.`;
  out.sendVarbit(VARBIT.STATUS, STATUS.IDLE);
  out.sendString(taken, uid(COMPONENT.STATUS));
  out.sendString(`${taken}<br>Try clicking one of our suggestions, instead:`, uid(COMPONENT.STATUS));
  if (state.suggestionsShown) return;
  // The screen keeps its first three (one taken since is replaced).
  if (state.suggestions.length < 3 || !state.suggestions.every((suggestion) => available(player, suggestion))) {
    state.suggestions = suggest(player);
  }
  state.suggestionsShown = true;
  out.sendInterfaceDisplayState(uid(COMPONENT.SUGGESTIONS), false);
  COMPONENT.SUGGESTION.forEach((child, index) => out.sendString(state.suggestions[index] ?? "", uid(child)));
  out.sendInterfacePosition(uid(COMPONENT.STATUS), 0, STATUS_Y.TAKEN);
}

function setName({ player }) {
  const state = screens.get(player);
  if (!state || !isOpen(player) || state.requesting || !state.available) return false;
  request(player, state, state.lookedUp);
  return true;
}

function setSuggestion({ player, buttonId }) {
  const state = screens.get(player);
  const name = state?.suggestions[COMPONENT.SUGGESTION.indexOf(buttonId & 0xffff)];
  if (!state || !isOpen(player) || state.requesting || !name) return false;
  request(player, state, name);
  return true;
}

function request(player, state, name) {
  const out = player.getPacketSender();
  state.requesting = true;
  out.sendVarbit(VARBIT.STATUS, STATUS.REQUESTING);
  out.sendString("Requesting...", uid(COMPONENT.STATUS));
  const generation = ++state.generation;
  later(REQUEST_TICKS, () => {
    if (screens.get(player) !== state || state.generation !== generation) return;
    finishRequest(player, state, name);
  });
}

function finishRequest(player, state, name) {
  // Checked again: someone may have taken it meanwhile.
  if (!available(player, name) || !claim(player, name)) {
    state.requesting = false;
    if (isOpen(player)) showLookup(player, state, name);
    else open(player);
    return;
  }
  const out = player.getPacketSender();
  out.sendSound(NAME_SET_SOUND, 0, 0);
  out.sendClientScript(SCRIPT.CLEAR_NAME);
  later(CLOSE_TICKS, () => {
    if (screens.get(player) !== state) return;
    screens.delete(player);
    // Pending until the design takes over: a logout before this tick shows the screen again.
    player.setAttribute(PENDING_ATTRIBUTE, false);
    player.setEnteredSyntaxAction(null);
    out.sendVarbit(VARBIT.HAS_NAME_TRANSMITTER, 1);
    out.sendInterfaceRemoval();
    const then = continuations.get(player);
    continuations.delete(player);
    then?.();
    api.emitCustomEvent("account:creation-complete", { player });
  });
}

/** The account's first display name: no wait before the next change, the login name not held for it. */
function claim(player, name) {
  if (name === player.getDisplayName()) return true;
  try {
    DisplayNames.set(player.getUsername(), name, Date.now(), 0, { first: true });
  } catch (error) {
    console.error(`[display-name] failed to save ${player.getUsername()}'s first name`, error);
    return false;
  }
  const previous = player.getDisplayName();
  player.setDisplayName(name);
  api.emitCustomEvent("display-names:changed", { player, previous, name });
  return true;
}

/**
 * The screen has no close: closed any other way, it opens again (still pending). Closed after Set
 * name, the request goes on without it: the design follows, or the screen when the name was refused.
 */
function closed({ player, interfaceId }) {
  const state = screens.get(player);
  if (interfaceId !== INTERFACE_ID || !state || state.requesting) return;
  later(1, () => {
    if (screens.get(player) !== state || player.getInterfaceId?.() === INTERFACE_ID) return;
    open(player);
  });
}

/** "account:skip-onboarding": a test account keeps its login name. */
function skip({ player }) {
  if (player) skipped.add(player);
  if (player?.getAttribute(PENDING_ATTRIBUTE) !== true) return;
  player.setAttribute(PENDING_ATTRIBUTE, false);
  continuations.delete(player);
  screens.delete(player);
  if (player.getInterfaceId?.() === INTERFACE_ID) player.getPacketSender().sendInterfaceRemoval();
  api.emitCustomEvent("account:creation-complete", { player });
}

function loggedOut({ player }) {
  screens.delete(player);
  continuations.delete(player);
}

module.exports = {
  attach, useRules, initialName, login, creationPending, skipWelcome, enterName, lookUp, setName, setSuggestion, closed, skip, loggedOut,
  INTERFACE_ID, COMPONENT, PENDING_ATTRIBUTE, ENABLED_CONFIG, uid,
};
