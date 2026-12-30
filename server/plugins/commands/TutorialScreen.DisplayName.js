/**
 * A new account's "Set display name" screen (tutorial_displayname, 558), before the character
 * design, as captured (rsprox captures local 1002400 ticks 0-56, local 1002546 ticks 0-185; both
 * new accounts, rev 241/242):
 * - it opens as the main modal with the tutorial text "Setting your name" (Tutorial Island draws
 *   the text) and tutorial_displayname_allow_input (4139, input on); displayname_status (5605) 1;
 * - "Enter name" (name) turns the input on again (4139), after trigger_ondialogabort when it was
 *   still on; the client keeps the typed name itself (varc 436);
 * - "Look up name" (look_up_name) comes as the typed name (resume_p_stringdialog) and the click, or
 *   the typed name alone when Enter is pressed (1002546 ticks 158-227): status 2 and
 *   tutorial_displayname_push_name (4144, input off), then 2 ticks later either status 4 and
 *   "Great! The display name <name> is available!...", or status 1 and "Sorry, the display name
 *   <name> is not available." (sent alone, then with the suggestion line). The first not-available
 *   answer also shows three suggestions and (rev 241/242) moves the status line to y 118; later ones
 *   keep the same three and send only the texts (1002546 lines 1127-1137 vs 1225-1228). An available
 *   answer while they show hides them (and moved the line back to y 131 on rev 241/242);
 * - "Set name" (set_name, which script 2575 shows in look_up_name's place while the looked-up name is
 *   available and unchanged) is status 5 and "Requesting...",
 *   then 2 ticks later (rev 242, 1002546 ticks 231-233; 4 on rev 241, 1002400 ticks 51-55: the
 *   name service's latency) the new name in the appearance, synth sound 2655 and script 4145
 *   (clears the client's typed name); rev 241 also sets displayname_changedthissession (5607) 1,
 *   rev 242 doesn't, and this follows rev 242;
 *   the tick after, has_displayname_transmitter (8119) 1, the screen closes and the character
 *   design opens.
 * The recordings are of rev 241 and 242; rev 243 moved the components (one down: look_up_name 18 to
 * 17, set_name 19 to 18), so they are found by their cache names. It also made the suggestions
 * layers (a text set on them isn't drawn): client script 5064 (the layer, the three buttons, then the
 * three names; an empty name hides its button) shows them, and the status text sits by its own layout
 * script (5055), so no position is sent. The screen's load script (2573 via 2157) takes the chat
 * input; whenever the screen ends (name set, a name given elsewhere, onboarding skipped) script 2158
 * gives it back.
 * Ours: the suggestions' wording (live's differ every time: "43 Plus 2249", "26melzar2893"), the
 * three suggestion buttons (cache op "Set name", never clicked in a recording) setting that name
 * as Set name does, and every name the ::displayname rules refuse counting as not available. The
 * first name isn't a change: it starts no 28-day wait (the screen: "This may be changed at a
 * later stage."). A logout before Set name keeps the login name and shows the screen again at the
 * next login, without the welcome screen first. Only a new account is asked: one with a name, a
 * character on another world or another character goes straight to the character design, also when
 * it once left on the screen.
 * Closed any other way, the screen opens again with "Please look up a name to see whether it is
 * available." (rsprox_transcripts/241/911494.txt tick 16, on the first Logout click). There it opens
 * again on the same tick; here on the next one.
 */
const { DisplayNames } = require("../../src/main/typescript/elvarg/game/entity/impl/player/DisplayNames");

const INTERFACE_ID = 558; // tutorial_displayname
/** The components' cache names. Their ids move between revisions. */
const COMPONENT = {
  NAME: "name", NAME_HIGHLIGHT: "name_highlight", NAME_TEXT: "name_text", STATUS: "status", SUGGESTIONS: "suggestions",
  SUGGESTION: ["suggestion1", "suggestion2", "suggestion3"], LOOK_UP: "look_up_name", SET_NAME: "set_name",
};
const SCRIPT = { ALLOW_INPUT: 4139, PUSH_NAME: 4144, CLEAR_NAME: 4145, SHOW_SUGGESTIONS: 5064, RESTORE_CHAT: 2158 };
const VARBIT = { STATUS: 5605, HAS_NAME_TRANSMITTER: 8119 };
const STATUS = { IDLE: 1, LOOKING_UP: 2, AVAILABLE: 4, REQUESTING: 5 };
const LOOKUP_TICKS = 2;
const REQUEST_TICKS = 2;
const CLOSE_TICKS = 1;
const NAME_SET_SOUND = 2655;
const SUGGESTION_WORDS = ["Plus", "Song", "Fight", "Melzar", "Dance", "Cows", "Hunt", "Rune", "Swan", "Blade"];
const MAX_LENGTH = 12;
const LOOK_UP_TEXT = "Please look up a name to see whether it is available.";

const PENDING_ATTRIBUTE = "display-names:first-name-pending";
const ENABLED_CONFIG = "DisplayName:newAccountScreen";

let api = null;
let rules = null;
/** Player -> what opens once the name is set (the character design). */
const continuations = new WeakMap();
/** Player -> { typed, lookedUp, lookingUp, available, suggestions, inputOn, generation, requesting }. */
const screens = new WeakMap();
/** Players whose onboarding was skipped, perhaps before the screen came to open (it does a microtask after the login). */
const skipped = new WeakSet();
/** Player -> whether a login with the saved pending flag still asks for the name (asksAgain). */
const asked = new WeakMap();
/** Component name -> packed id. */
const uids = new Map();

function useRules(given) {
  rules = given;
}

function attach(pluginApi) {
  api = pluginApi;
}

/** A component's packed id in this cache, or null when it has none of that name. */
function uid(name) {
  if (!uids.has(name)) uids.set(name, api.core.CacheDefinitions.getComponentId(`tutorial_displayname:${name}`));
  return uids.get(name);
}

/** Without every component a player couldn't get past the screen, so it stays away. */
function usable() {
  const missing = Object.values(COMPONENT).flat().filter((name) => uid(name) === null);
  if (missing.length > 0) console.error(`[display-name] the cache's name screen has no ${missing.join(", ")}: new accounts aren't asked for a name`);
  return missing.length === 0;
}

function enabled() {
  return api.getPluginConfig(ENABLED_CONFIG, true) !== false && usable();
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

/** `again`: it was closed a moment ago, rather than opened by a login. The client still has the typed name then. */
function open(player, { again = false } = {}) {
  const typed = again ? screens.get(player)?.typed ?? "" : "";
  const state = { typed, lookedUp: "", lookingUp: false, available: false, suggestions: [], suggestionsShown: false, inputOn: false, generation: 0, requesting: false };
  screens.set(player, state);
  player.setAttribute(PENDING_ATTRIBUTE, true);
  const out = player.getPacketSender();
  out.sendVarbit(VARBIT.STATUS, STATUS.IDLE);
  out.sendInterface(INTERFACE_ID);
  if (again) out.sendString(LOOK_UP_TEXT, uid(COMPONENT.STATUS));
  allowInput(player, state);
  armInput(player, state);
}

/** The typed name comes as a string answer, from Enter or just before Look up name's click; it stays armed. */
function armInput(player, state) {
  player.setEnteredSyntaxAction({
    execute: (value) => {
      if (screens.get(player) !== state) return;
      state.typed = String(value ?? "");
      // A new object: the core drops an action that hands back the same one once it has run.
      armInput(player, state);
      if (isOpen(player) && !state.requesting) startLookUp(player, state);
    },
  });
}

function isOpen(player) {
  return screens.has(player) && player.getInterfaceId?.() === INTERFACE_ID;
}

/**
 * Whether the account is past its first name: it has one, or it has a save besides this character's
 * here, on another world or of another of its characters. `ownSave`: this character's save here counts too.
 */
function established(player, { ownSave }) {
  const { Accounts, GameConstants, PLAYER_PROFILES } = api.core;
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const username = player.getUsername();
  const stored = (name, profile) => persistence.exists(name, profile) || persistence.heldFromLogin?.(name, profile) === true;
  try {
    if (DisplayNames.entryOf(username)) return true;
    if (PLAYER_PROFILES.some((profile) => (ownSave || profile !== player.getProfile()) && stored(username, profile))) return true;
    const others = Accounts.charactersOf(Accounts.accountOf(username) ?? username)
      .map((character) => character.name)
      .filter((name) => Accounts.key(name) !== Accounts.key(username));
    return others.some((name) => PLAYER_PROFILES.some((profile) => stored(name, profile)));
  } catch (error) {
    // Unsure: an account that may have a name isn't asked for one.
    console.error(`[display-name] failed to read whether ${username} has a name`, error);
    return true;
  }
}

/**
 * Whether a new character is a new account's first. One entering another profile's world, remade after
 * a Hardcore life ended, or added to an account isn't: the login says the account isn't new. Its save
 * here may just have been written, so it counts only for a login that doesn't say (a bot host's).
 */
function firstCharacter({ player, login }) {
  return login?.isNewLoginAccount !== false && !established(player, { ownSave: login?.isNewLoginAccount !== true });
}

/** Whether an account that logged out on the screen is still to be asked; decided once a login. */
function asksAgain(player) {
  if (!asked.has(player)) asked.set(player, enabled() && !established(player, { ownSave: false }));
  return asked.get(player);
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

/**
 * An account that logged out on the screen sees it again, then the design. One that has a name or
 * another character by now, or comes back with the screen switched off, only gets the design it still
 * has to do, and isn't asked again later.
 */
function login({ player, isNewAccount }) {
  if (isNewAccount || !player || player.getAttribute(PENDING_ATTRIBUTE) !== true) return;
  // Still pending until the design is up, so what follows it waits.
  queueMicrotask(() => {
    if (skipped.has(player)) return;
    const design = () => api.emitCustomEvent("makeover-mage:open", { player, purpose: "creation" });
    if (asksAgain(player)) {
      continuations.set(player, design);
      open(player);
      return;
    }
    player.setAttribute(PENDING_ATTRIBUTE, false);
    design();
    api.emitCustomEvent("account:creation-complete", { player });
  });
}

/** "account:creation-pending": what follows the character design waits for the name too; the island shows its text for it. */
function creationPending(query) {
  const { player } = query;
  if (!player || (player.getAttribute(PENDING_ATTRIBUTE) !== true && !screens.has(player))) return;
  query.pending = true;
  if (screens.has(player) || asksAgain(player)) query.displayName = true;
}

/** "welcome-screen:skip": an account back for its name or the design goes straight there, as a new one does. */
function skipWelcome(request) {
  if (request.player.getAttribute(PENDING_ATTRIBUTE) === true) request.skip = true;
}

/** A click on any of the screen's components; those without an op of their own do nothing. */
function click(event) {
  if ((event.buttonId >>> 16) !== INTERFACE_ID) return;
  const handlers = { [COMPONENT.NAME]: enterName, [COMPONENT.LOOK_UP]: lookUp, [COMPONENT.SET_NAME]: setName };
  for (const suggestion of COMPONENT.SUGGESTION) handlers[suggestion] = setSuggestion;
  const name = Object.keys(handlers).find((component) => uid(component) === event.buttonId);
  if (name && handlers[name](event) !== false) event.handled = true;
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

/** The ::displayname rules, less "already your name": the login name it shows is free for it. */
function available(player, name) {
  if (!name || !rules) return false;
  return DisplayNames.key(name) === DisplayNames.key(player.getDisplayName()) || !rules.problemOf(player, name, Date.now());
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
  // The typed name just before the click has started it. The client sends the click alone when the
  // name is still the last one it sent (script 4147): that one is looked up again.
  if (!state.lookingUp) startLookUp(player, state);
  return true;
}

function startLookUp(player, state) {
  const name = cleanName(state.typed);
  const out = player.getPacketSender();
  state.available = false;
  state.lookedUp = name;
  if (!name) {
    // Ours: nothing to look up. The client has turned its input off and would send the same text only
    // once, so it starts again with an empty one.
    state.lookingUp = false;
    state.generation++;
    out.sendVarbit(VARBIT.STATUS, STATUS.IDLE);
    out.sendClientScript(SCRIPT.CLEAR_NAME);
    allowInput(player, state);
    armInput(player, state);
    return;
  }
  state.inputOn = false;
  state.lookingUp = true;
  const generation = ++state.generation;
  out.sendVarbit(VARBIT.STATUS, STATUS.LOOKING_UP);
  out.sendClientScript(SCRIPT.PUSH_NAME, ...inputArgs(), name);
  later(LOOKUP_TICKS, () => {
    if (screens.get(player) !== state || state.generation !== generation || !isOpen(player)) return;
    showLookup(player, state, name);
  });
}

function showLookup(player, state, name) {
  const out = player.getPacketSender();
  const shown = `<col=ffffff>${name}</col>`;
  state.lookingUp = false;
  state.available = available(player, name);
  if (state.available) {
    state.lookedUp = name;
    out.sendVarbit(VARBIT.STATUS, STATUS.AVAILABLE);
    out.sendString(`Great! The display name ${shown} is <col=00ff00>available</col>!<br>You may set this name now, or enter another to look up.`, uid(COMPONENT.STATUS));
    if (state.suggestionsShown) {
      state.suggestionsShown = false;
      out.sendInterfaceDisplayState(uid(COMPONENT.SUGGESTIONS), true);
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
  // Rev 243's suggestions are layers: script 5064 shows the layer, then sets each button's text and click.
  out.sendClientScript(SCRIPT.SHOW_SUGGESTIONS, uid(COMPONENT.SUGGESTIONS), ...COMPONENT.SUGGESTION.map(uid),
    ...COMPONENT.SUGGESTION.map((child, index) => state.suggestions[index] ?? ""));
}

function setName({ player }) {
  const state = screens.get(player);
  if (!state || !isOpen(player) || state.requesting || !state.available) return false;
  request(player, state, state.lookedUp);
  return true;
}

function setSuggestion({ player, buttonId }) {
  const state = screens.get(player);
  const name = state?.suggestions[COMPONENT.SUGGESTION.findIndex((component) => uid(component) === buttonId)];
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
    else open(player, { again: true });
    return;
  }
  const out = player.getPacketSender();
  out.sendSound(NAME_SET_SOUND, 0, 0);
  out.sendClientScript(SCRIPT.CLEAR_NAME);
  giveWay(player, state);
}

/** The name is set: a tick later the screen closes and the design opens. */
function giveWay(player, state) {
  const out = player.getPacketSender();
  later(CLOSE_TICKS, () => {
    if (screens.get(player) !== state) return;
    screens.delete(player);
    player.setEnteredSyntaxAction(null);
    out.sendVarbit(VARBIT.HAS_NAME_TRANSMITTER, 1);
    out.sendInterfaceRemoval();
    out.sendClientScript(SCRIPT.RESTORE_CHAT);
    const then = continuations.get(player);
    continuations.delete(player);
    then?.();
    api.emitCustomEvent("account:creation-complete", { player });
  });
}

/** The account's first display name: no wait before the next change, the login name not held for it. */
function claim(player, name) {
  if (name === player.getDisplayName()) {
    player.setAttribute(PENDING_ATTRIBUTE, false);
    return true;
  }
  try {
    DisplayNames.set(player.getUsername(), name, Date.now(), rules.holdMs(), { first: true });
  } catch (error) {
    console.error(`[display-name] failed to save ${player.getUsername()}'s first name`, error);
    return false;
  }
  player.setAttribute(PENDING_ATTRIBUTE, false);
  const previous = player.getDisplayName();
  player.setDisplayName(name);
  api.emitCustomEvent("display-names:changed", { player, previous, name });
  return true;
}

/** "display-names:changed": named with ::displayname or the Name Changer meanwhile, it has nothing left to ask. */
function nameChanged({ player }) {
  const state = screens.get(player);
  if (!state || player.getAttribute(PENDING_ATTRIBUTE) !== true) return;
  player.setAttribute(PENDING_ATTRIBUTE, false);
  state.requesting = true;
  state.generation++;
  giveWay(player, state);
}

/**
 * The screen has no close: closed any other way, it opens again, as recorded. Closed after Set name,
 * the request goes on without it: the design follows, or the screen when the name was refused.
 */
function closed({ player, interfaceId }) {
  const state = screens.get(player);
  if (interfaceId !== INTERFACE_ID || !state || state.requesting) return;
  later(1, () => {
    if (screens.get(player) !== state || state.requesting || player.getInterfaceId?.() === INTERFACE_ID) return;
    open(player, { again: true });
  });
}

/** "account:skip-onboarding": a test account keeps its login name. */
function skip({ player }) {
  if (player) skipped.add(player);
  if (player?.getAttribute(PENDING_ATTRIBUTE) !== true) return;
  player.setAttribute(PENDING_ATTRIBUTE, false);
  continuations.delete(player);
  const shown = screens.delete(player);
  const out = player.getPacketSender();
  if (player.getInterfaceId?.() === INTERFACE_ID) out.sendInterfaceRemoval();
  // The screen was opened, so the client's chat input is still taken by its load script.
  if (shown) out.sendClientScript(SCRIPT.RESTORE_CHAT);
  api.emitCustomEvent("account:creation-complete", { player });
}

function loggedOut({ player }) {
  screens.delete(player);
  continuations.delete(player);
}

module.exports = {
  attach, useRules, initialName, login, creationPending, skipWelcome, click, nameChanged, closed, skip, loggedOut,
  PENDING_ATTRIBUTE, ENABLED_CONFIG,
};
