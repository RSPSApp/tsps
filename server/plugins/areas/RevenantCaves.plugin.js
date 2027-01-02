/**
 * The Revenant Caves' ways in and out (https://oldschool.runescape.wiki/w/Revenant_Caves), as in
 * OSRS captures (docs/revenant-caves.md):
 *
 * - Three one-way entrances: the level 17 and level 40 caverns and the level 26 crevice (which
 *   warns first, interface 720). Each asks for the 100,000 coin entry fee unless it is paid; it
 *   stays paid until the player dies in the caves or to another player in the Wilderness. The
 *   world.json `pluginConfig` setting `RevenantCaves:entryFee` changes the fee; 0 makes entry free.
 * - Two exits: the southern and northern stairs, which come out beside trapdoors, away from
 *   the entrances.
 * - The Revenant cave teleport scroll: "Teleport" to an entrance (its sub-options, or the one
 *   chosen with "Config" on a left-click).
 * - Singles-plus combat inside (docs/single-combat.md).
 * - The caves are Wilderness: an actor holds one area, so the caves' area runs the Wilderness
 *   plugin's own rules ("wilderness:rules") first - PvP attacks, the overlay, teleport limits.
 */
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Boundary } = require("../../src/main/typescript/elvarg/game/model/Boundary");
const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const { onTheWay } = require("../world/Landing");
const { createQuestions, clickedItem } = require("../combat/TeleportQuestions");

const COINS = 995;
const COINS_ICON = 1004;
const SCROLL = 21802;
const FEE = 100_000;
/** A coin stack's cap: a higher fee could not be paid, and a death would drop an over-cap stack. */
const MAX_FEE = 2_147_483_647;
const FEE_CONFIG = "RevenantCaves:entryFee";

const BUSY_VARBIT = 12393;
const SCROLL_LOCATION_VARBIT = 20096;
const CREVICE_WARNING_VARBIT = 6506;

const CREVICE_WARNING = 720;
const WARNING_JUMP = 17;
const WARNING_STAY = 18;
const WARNING_DONT_ASK = 20;
const MODAL_OPEN_SCRIPT = 2524;
const FEE_BOX = 193;
const FEE_MENU = 219;

const SCROLL_ANIMATION = 3864;
const SCROLL_GRAPHIC = 1039;
const SCROLL_SOUND = 200;
const SCROLL_LEVEL_LIMIT = 20;

const FEE_PAID_ATTRIBUTE = "revenant-caves:fee-paid";
const FEE_AUTO_ATTRIBUTE = "revenant-caves:fee-auto";
const SCROLL_LOCATION_ATTRIBUTE = "revenant-caves:scroll-location";
const CREVICE_WARNED_ATTRIBUTE = "revenant-caves:crevice-warned";

const ENTER_MESSAGE = "You enter the cave and scramble over the rubble.";
const EXIT_MESSAGE = "You climb the stairs and exit the cave.";

/** The caves (Forinthry Dungeon). */
const CAVES = new Boundary(3136, 3271, 10036, 10249, 0);

/** Entrances by the object's tile. */
const ENTRANCES = new Map([
  ["3073,3654", { to: [3197, 10056], message: ENTER_MESSAGE }],
  ["3124,3831", { to: [3241, 10233], message: ENTER_MESSAGE }],
  ["3067,3740", { to: [3187, 10127], message: "You jump down into the cavern.", crevice: true }],
]);

/** Exit stairs by the object's tile: they come out beside the trapdoors. */
const EXITS = new Map([
  ["3218,10058", [3102, 3655]],
  ["3244,10215", [3124, 3806]],
]);

/** The scroll's destinations, by sub-option and by varbit 20096. */
const SCROLL_DESTINATIONS = [
  { name: "northern", to: [3128, 3832], question: "Teleport to deep Wilderness?" },
  { name: "middle", to: [3074, 3739], question: "Teleport to deep Wilderness?" },
  { name: "southern", to: [3080, 3655], question: "Teleport to the Wilderness?" },
];

let api = null;
let core = null;
let scrollTeleportType = null;
const questions = createQuestions(() => core);
let wildernessRules = null;
/** Player -> the tile they stood on when the crevice's warning opened. */
const warnedAt = new WeakMap();
/** Player -> the chatbox of the fee prompt they have up (the box, then the menu): closing it any way clears busy. */
const feeAsked = new WeakMap();

const tileKey = (location) => `${location.x},${location.y}`;
const at = ([x, y]) => new Location(x, y, 0);

function inCaves(location) {
  return !!location && CAVES.inside(location);
}

/** Not for a player who dies first: they stay where they fell. */
function later(player, ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(ticks, player, false);
    }

    execute() {
      this.stop();
      if (player.isRegistered?.() !== false && player.isDyingReturn?.() !== true) action();
    }
  })());
}

function itemBox(player, itemId, text, then) {
  const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text));
  if (then) chain.add(new ActionDialogue(1, { execute: () => then() }));
  player.getDialogueManager().startDialogues(chain);
}

// ------------------------------------------------------------------ the entry fee

/** The configured entry fee in coins: 100,000 as in OSRS, 0 for free entry, at most a coin stack. */
function entryFee(player) {
  const configured = Number(api?.getPluginConfig(FEE_CONFIG, FEE));
  // `revenant-caves:fee` { player, fee }: content may waive or change it (a league's Wilderness).
  const request = { player, fee: Number.isSafeInteger(configured) && configured >= 0 ? Math.min(configured, MAX_FEE) : FEE };
  api?.emitCustomEvent("revenant-caves:fee", request);
  return request.fee;
}

function feePaid(player) {
  return player.getAttribute(FEE_PAID_ATTRIBUTE) === true;
}

/**
 * Takes the fee from the inventory, the bank or both. Only the bank's message is from OSRS; the
 * other two are ours (docs/revenant-caves.md).
 */
function payFee(player) {
  const fee = entryFee(player);
  const inventory = player.getInventory();
  const bank = player.getBank(core.Bank.getTabForItem(player, COINS));
  const carried = Math.min(inventory.getAmount(COINS), fee);
  const banked = bank.getAmount(COINS);
  if (carried + banked < fee) {
    player.sendMessage("You don't have enough coins to pay the entry fee.");
    return false;
  }
  if (carried > 0) inventory.delete(COINS, carried);
  if (carried < fee) bank.delete(COINS, fee - carried);
  player.setAttribute(FEE_PAID_ATTRIBUTE, true);
  if (carried === fee) player.sendMessage("The entry fee was taken from your inventory.");
  else if (carried === 0) player.sendMessage("The entry fee was taken from your bank.");
  else player.sendMessage("The entry fee was taken from your inventory and bank.");
  return true;
}

function enterCaves(player, entrance) {
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  player.sendMessage(entrance.message);
  player.moveTo(at(entrance.to));
}

/**
 * Paid: a message, and in a tick later (the warning's jump: at once). Not: the fee prompt, and in at once
 * on paying, for a player nothing else has moved since. A world without a fee lets everyone straight in.
 */
function feeThenEnter(player, entrance, atOnce = false) {
  const onWay = onTheWay(player);
  const fee = entryFee(player);
  if (fee === 0) {
    enterCaves(player, entrance);
    return;
  }
  if (feePaid(player)) {
    player.sendMessage("You've already paid the Revenant Entry Fee.");
    if (atOnce) enterCaves(player, entrance);
    else later(player, 1, () => onWay() && enterCaves(player, entrance));
    return;
  }
  if (player.getAttribute(FEE_AUTO_ATTRIBUTE) === true) {
    if (payFee(player)) enterCaves(player, entrance);
    return;
  }
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  itemBox(player, COINS_ICON,
    `You need to pay a ${coins(fee)} coins fee to enter the<br>Revenant Cave.<br>This can be taken from your inventory, bank or both.`,
    () => {
      feeAsked.set(player, FEE_MENU);
      api.sendMultiChatboxPrompt(player, `Pay ${coins(fee)} coins Entry Fee?`,
        "Yes.", () => payAndEnter(player, entrance, onWay, false),
        "Yes, don't ask again.", () => payAndEnter(player, entrance, onWay, true),
        "No.", () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0));
    });
  feeAsked.set(player, FEE_BOX);
}

const coins = (amount) => amount.toLocaleString("en-US");

function payAndEnter(player, entrance, onWay, dontAskAgain) {
  if (!onWay() || !payFee(player)) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    return;
  }
  if (dontAskAgain) player.setAttribute(FEE_AUTO_ATTRIBUTE, true);
  enterCaves(player, entrance);
}

// ------------------------------------------------------------------ entrances and exits

function enter(event) {
  const entrance = ENTRANCES.get(tileKey(event.location));
  if (!entrance) return false;
  const { player } = event;
  if (entrance.crevice && player.getAttribute(CREVICE_WARNED_ATTRIBUTE) !== true) {
    warnedAt.set(player, player.getLocation());
    player.getPacketSender()
      .sendClientScript(MODAL_OPEN_SCRIPT, -1, -1)
      .sendInterface(CREVICE_WARNING)
      .sendVarbit(BUSY_VARBIT, 1);
    return true;
  }
  feeThenEnter(player, entrance);
  return true;
}

function exit(event) {
  const to = EXITS.get(tileKey(event.location));
  if (!to) return false;
  const { player } = event;
  later(player, 1, () => {
    player.sendMessage(EXIT_MESSAGE);
    player.moveTo(at(to));
  });
  return true;
}

function setCreviceWarned(player, warned) {
  player.setAttribute(CREVICE_WARNED_ATTRIBUTE, warned);
  player.getPacketSender().sendVarbit(CREVICE_WARNING_VARBIT, warned ? 1 : 0);
}

function creviceWarning(event) {
  const { player, groupId, childId } = event;
  if (groupId !== CREVICE_WARNING) return;
  event.handled = true;
  if (player.getInterfaceId() !== CREVICE_WARNING) return;
  if (childId === WARNING_DONT_ASK) {
    setCreviceWarned(player, player.getAttribute(CREVICE_WARNED_ATTRIBUTE) !== true);
  } else if (childId === WARNING_JUMP) {
    player.getPacketSender().sendInterfaceRemoval();
    // The warning's button acts only at the entrance it was opened at.
    if (!warnedAt.get(player)?.equals(player.getLocation())) return;
    setCreviceWarned(player, true);
    feeThenEnter(player, ENTRANCES.get("3067,3740"), true);
  } else if (childId === WARNING_STAY) {
    player.getPacketSender().sendInterfaceRemoval();
  }
}

/** Closing the warning or the fee prompt, by any route, clears busy (a jump sets it again for the fee prompt). */
function promptClosed({ player, interfaceId }) {
  const asked = feeAsked.get(player) === interfaceId;
  if (asked) feeAsked.delete(player);
  if (asked || interfaceId === CREVICE_WARNING) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

// ------------------------------------------------------------------ the teleport scroll

function scrollTeleport() {
  if (scrollTeleportType) return scrollTeleportType;
  const { TeleportType, Animation, Priority, Sound } = core;
  scrollTeleportType = new TeleportType(3, new Animation(SCROLL_ANIMATION, Priority.HIGH), null,
    Animation.DEFAULT_RESET_ANIMATION, null, null, null, { sound: new Sound(SCROLL_SOUND, 1, 0, 0), busy: true });
  return scrollTeleportType;
}

/** The clicked scroll, wherever it is dragged to, as a "teleport-scroll:read" source. Each of its questions has a guard of its own. */
function inventoryScroll({ player, slot, item }) {
  const source = clickedItem({ player, itemId: SCROLL, slot, item });
  const ended = () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  return { item: SCROLL, has: source.current, spend: source.spend, guard: () => questions.guard(player, { ...source, ended }) };
}

function readScroll(player, source, destination) {
  const sender = player.getPacketSender();
  const level = Wilderness.isIn(player) ? Wilderness.levelAt(player.getLocation().getX(), player.getLocation().getY()) : 0;
  if (level > SCROLL_LEVEL_LIMIT) {
    player.sendMessage("A mysterious force blocks your teleport spell!");
    player.sendMessage(`You can't use this teleport after level ${SCROLL_LEVEL_LIMIT} wilderness.`);
    sender.sendVarbit(BUSY_VARBIT, 0);
    return;
  }
  const to = at(destination.to);
  if (!core.TeleportHandler.checkReqs(player, to, SCROLL_LEVEL_LIMIT)) {
    sender.sendVarbit(BUSY_VARBIT, 0);
    return;
  }
  core.TeleportHandler.confirm(player, to, () => {
    if (!source.spend()) {
      sender.sendVarbit(BUSY_VARBIT, 0);
      return;
    }
    sender.sendGlobalGraphic(new core.Graphic(SCROLL_GRAPHIC), player.getLocation().clone());
    core.TeleportHandler.teleport(player, to, scrollTeleport(), false);
  }, SCROLL_LEVEL_LIMIT, { item: source.item ?? SCROLL, guard: source.guard?.(), refused: () => sender.sendVarbit(BUSY_VARBIT, 0) });
}

/** "Teleport": a sub-option picks the entrance; a left-click uses the configured one. */
function teleportOption(event) {
  const { player } = event;
  const source = event.source ?? inventoryScroll(event);
  const index = Number.isInteger(event.subOpId)
    ? event.subOpId - 1
    : Number(player.getAttribute(SCROLL_LOCATION_ATTRIBUTE) ?? 0);
  const destination = SCROLL_DESTINATIONS[index] ?? SCROLL_DESTINATIONS[0];
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  const answers = [
    "Yes, teleport me now.", () => readScroll(player, source, destination),
    "No, I want to stay here.", () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0),
  ];
  if (source.guard) source.guard().prompt(module.exports.name, destination.question, answers);
  else api.sendMultiChatboxPrompt(player, destination.question, ...answers);
}

/** "teleport-scroll:read": a stored scroll (the Master scroll book) reads like the inventory one. */
function readStoredScroll(request) {
  if (request.handled || request.itemId !== SCROLL) return;
  request.handled = true;
  teleportOption({ player: request.player, subOpId: request.subOpId, source: request.source });
}

/** "teleport-scroll:configure": the book's Config entry picks the entrance as the scroll's Config does. */
function configureStoredScroll(request) {
  if (request.handled || request.itemId !== SCROLL) return;
  request.handled = true;
  configOption(request);
}

function configOption({ player }) {
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  const choose = (index) => () => {
    player.setAttribute(SCROLL_LOCATION_ATTRIBUTE, index);
    player.getPacketSender().sendVarbit(SCROLL_LOCATION_VARBIT, index);
    itemBox(player, SCROLL,
      `Revenant cave teleports will now teleport you to the<br>${SCROLL_DESTINATIONS[index].name} entrance.`,
      () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0));
  };
  api.sendMultiChatboxPrompt(player, "Select a teleport location",
    "Northern entrance.", choose(0),
    "Middle entrance.", choose(1),
    "Southern entrance.", choose(2));
}

// ------------------------------------------------------------------ deaths

/** How long what a death to no player leaves lies there (Wiki: "up to 60 minutes"). */
const DEATH_DROP_TICKS = 6000;
/** Who is dying a death that counts as PvP even if no player is credited with it. */
const pvpDeaths = new WeakSet();

/**
 * `player:death-began`: dying in the caves without a player's damage "will be considered a player-versus-player death and
 * follows its death mechanics accordingly" (Wiki, Revenant Caves, revision 15397220; Items Kept on Death, revision
 * 15433911: "anywhere within the Revenant Caves"). Settled here, as the respawn comes some ticks later.
 */
function deathBegan({ player }) {
  pvpDeaths.delete(player);
  if (deathHereCountsAsPvp(player)) pvpDeaths.add(player);
}

/**
 * Whether a death to no player where `player` stands counts as PvP. `revenant-caves:counts-as-pvp` { player, pvp }: another
 * plugin may answer no, and the death makes a grave (a league's does).
 */
function deathHereCountsAsPvp(player) {
  if (!inCaves(player.getLocation())) return false;
  const request = { player, pvp: true };
  api?.emitCustomEvent("revenant-caves:counts-as-pvp", request);
  return request.pvp === true;
}

/** `items-kept-on-death:place` { player, pvp }: the Items Kept on Death screen, opened in the caves. */
function previewDeath(query) {
  if (deathHereCountsAsPvp(query.player)) query.pvp = true;
}

function deathOver({ player }) {
  pvpDeaths.delete(player);
}

/** `player-death:counts-as-pvp` { player, pvp } (PlayerDeathTask.costsAsPvp): asked of a death to no player. */
function countsAsPvp(query) {
  if (pvpDeaths.has(query.player)) query.pvp = true;
}

/** `player-death:drop-options`: what a death to no player leaves. A player's kill has the usual times. */
function deathDropOptions({ player, killer, options }) {
  if (!killer && pvpDeaths.has(player)) options.despawnDelay ??= DEATH_DROP_TICKS;
}

/** Whether a player's kill is a PvP death; one long after their last fight is not (`wilderness:pvp-death`). */
function killedByPlayer(player, killer) {
  const query = { player, pvp: killer?.isPlayer?.() === true };
  if (query.pvp) api?.emitCustomEvent("wilderness:pvp-death", query);
  return query.pvp;
}

/**
 * Dying in the caves, or to another player anywhere in the Wilderness, loses the fee; another
 * player who killed them gets it as loot (Wiki). Runs before the respawn, so the player is still
 * where they died. A world without a fee has none to lose.
 */
function onDeath({ player, killer }) {
  const fee = entryFee(player);
  if (fee === 0 || !feePaid(player) || core.PlayerDeathTask.costsNothing(player)) return;
  const location = player.getLocation();
  const byPlayer = killedByPlayer(player, killer);
  const inside = inCaves(location);
  if (!inside && !(byPlayer && Wilderness.isIn(player))) return;
  player.setAttribute(FEE_PAID_ATTRIBUTE, false);
  if (!byPlayer) return;
  if (inside) player.sendMessage("You died to another player in the Revenant Cave, you've lost your entry fee.");
  // An Ironman killer takes no other player's loot: the fee drops for the victim (PlayerDeathTask.dropLoot).
  if (!core.PlayerDeathTask.allowsLoot(player, killer, COINS)) return;
  core.PlayerDeathTask.dropLoot({ player, killer: killer.getAsPlayer?.() ?? killer, location }, new core.Item(COINS, fee));
}

function sendStateOnLogin({ player }) {
  player.getPacketSender()
    .sendVarbit(SCROLL_LOCATION_VARBIT, Number(player.getAttribute(SCROLL_LOCATION_ATTRIBUTE) ?? 0))
    .sendVarbit(CREVICE_WARNING_VARBIT, player.getAttribute(CREVICE_WARNED_ATTRIBUTE) === true ? 1 : 0);
}

/** The Wilderness plugin's area rules, asked on first use once every plugin has registered. */
function rules() {
  if (!wildernessRules) {
    const request = { rules: null };
    api.emitCustomEvent("wilderness:rules", request);
    wildernessRules = request.rules;
  }
  return wildernessRules;
}

function createCavesArea() {
  class RevenantCaves extends core.Area {
    process(mobile) {
      rules()?.process(mobile);
    }

    postEnter(mobile) {
      rules()?.postEnter(mobile);
    }

    postLeave(mobile, logout) {
      rules()?.postLeave(mobile, logout);
    }

    isSinglesPlus() {
      return true;
    }

    canAttack(attacker, target, method) {
      return rules()?.canAttack(attacker, target, method) ?? null;
    }

    canTeleport(player, wildernessLevelLimit) {
      return rules()?.canTeleport(player, wildernessLevelLimit) ?? null;
    }

    npcAggressionTolerance(player, npc) {
      return rules()?.npcAggressionTolerance(player, npc) ?? null;
    }
  }
  return new RevenantCaves([CAVES]);
}

function describeScrolls({ list }) {
  for (const destination of SCROLL_DESTINATIONS) list.push({ scroll: "Revenant cave teleport", key: destination.name,
    name: `Revenant cave teleport: ${destination.name} entrance`, tile: [...destination.to, 0] });
}

function describeTeleports({ list }) {
  for (const destination of SCROLL_DESTINATIONS) list.push({ path: ["Items", "Teleport scrolls", "Revenant cave teleport"],
    key: destination.name, name: `${destination.name} entrance`, tile: [...destination.to, 0] });
}

module.exports = {
  name: "RevenantCaves",
  description: "Revenant Caves entrances (100,000 coin fee), exits and teleport scroll, with the Wilderness rules applying inside.",
  config: {
    "RevenantCaves:entryFee": {
      type: "number", label: "Revenant Caves entry fee", default: 100000, min: 0, max: 2147483647, integer: true,
      help: "Coins paid once to enter, lost on a death in the caves or to a player in the Wilderness. 100,000 as in OSRS; 0 lets everyone in for free.",
    },
  },
  members: true,
  _test: {
    enter, exit, creviceWarning, promptClosed, teleportOption, configOption, readScroll, onDeath, payFee, inCaves, createCavesArea,
    ENTRANCES, EXITS, SCROLL_DESTINATIONS, FEE_PAID_ATTRIBUTE, FEE_AUTO_ATTRIBUTE,
    SCROLL_LOCATION_ATTRIBUTE, CREVICE_WARNED_ATTRIBUTE, attach: (pluginApi) => { api = pluginApi; core = pluginApi.core; },
  },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
    pluginApi.onCustomEvent("teleport-scroll:destinations", describeScrolls);
    [FEE_PAID_ATTRIBUTE, FEE_AUTO_ATTRIBUTE, SCROLL_LOCATION_ATTRIBUTE, CREVICE_WARNED_ATTRIBUTE]
      .forEach((key) => pluginApi.persistAttribute(key));
    pluginApi.onObjectInteraction("Cavern", { Enter: enter });
    pluginApi.onObjectInteraction("Crevice", { "Jump-Down": enter });
    pluginApi.onObjectInteraction("Stairs", { "Climb-up": exit });
    pluginApi.onItemAction("Revenant cave teleport", { Teleport: teleportOption, Config: configOption });
    questions.attach(pluginApi);
    pluginApi.onCustomEvent("teleport-scroll:read", readStoredScroll);
    pluginApi.onCustomEvent("teleport-scroll:configure", configureStoredScroll);
    pluginApi.onInterfaceActionClick(creviceWarning);
    pluginApi.onCustomEvent("interface:closed", promptClosed);
    pluginApi.onPlayerDeath(onDeath);
    pluginApi.onCustomEvent("player:death-began", deathBegan);
    pluginApi.onCustomEvent("player:died", deathOver);
    pluginApi.onCustomEvent("player:death-failed", deathOver);
    pluginApi.onCustomEvent("player-death:counts-as-pvp", countsAsPvp);
    pluginApi.onCustomEvent("items-kept-on-death:place", previewDeath);
    pluginApi.onCustomEvent("player-death:drop-options", deathDropOptions);
    pluginApi.onPlayerLogin(sendStateOnLogin);
    pluginApi.registerArea(createCavesArea());
  },
};
