/**
 * The three adventurers in The Old Nite, Ferox Enclave's pub, who put a Wilderness boss's drop on its revenant weapon for
 * 500,000 coins, for players without the 85 in the skill that does it by hand (docs/revenant-weapons.md):
 *   Andros Mai     Viggora's chainmace + Claws of Callisto  = Ursine chainmace
 *   Derse Venator  Craw's bow          + Fangs of Venenatis = Webweaver bow
 *   Phabelle Bile  Thammaron's sceptre + Skull of Vet'ion   = Accursed sceptre
 *
 * Their words are the transcripts in npc-dialogues.json. This plugin answers the transcripts' conditions, plays them for an
 * item used on one of the three, and does the exchange at the "... combines the items" step. rsprox 427 shows Andros Mai:
 * the menu, the offer refused (tick 1891), too few coins (2493), and the claws, the fangs and the skull used on him (2924,
 * 3281, 3508). It never shows the exchange itself, and never the other two, who follow him.
 */
const { restricted, plainAmount, takePlain } = require("../items/PoweredStaff");

const FEE = 500_000;
const RARE_ITEM_OPTION = "Ask about rare item.";
const VOIDWAKER_PARTS = ["VOIDWAKER_HILT", "VOIDWAKER_BLADE", "VOIDWAKER_GEM"];
// Ours: only for an item or coins gone while the offer stood, which the chatbox should not allow.
const GONE_TEXT = "You no longer have everything needed for that.";

/**
 * makes: weapon -> upgraded weapon, both uncharged. part: the drop. boss: whose kills "With at least one ... kill" asks for,
 * the singles boss's among them. shows: transcript step -> the item its box shows. texts: step -> the recorded words of its
 * box, where the Wiki's transcript has them otherwise. variants: another item used on them -> the transcript's
 * variant for it.
 */
const UPGRADERS = {
  ANDROS_MAI: {
    makes: [["VIGGORAS_CHAINMACE_U_", "URSINE_CHAINMACE_U_"]], part: "CLAWS_OF_CALLISTO", exchange: "wy6I30",
    boss: "Vet'ion",
    shows: { "8UGzhf": "weapon", mrQcLI: "weapon", "8JsRWM": "part", lxDGyx: "part", Oj70N9: "FANGS_OF_VENENATIS", "0bA-J2": "SKULL_OF_VETION", "06mJxM": "voidwaker" },
    variants: { FANGS_OF_VENENATIS: "using-items-on-him-fangs-of-venenatis", SKULL_OF_VETION: "using-items-on-him-skull-of-vet-ion", voidwaker: "using-items-on-him-voidwaker-part" },
    texts: { lxDGyx: "You show the Claws of callisto to Andros Mai." }, // rsprox 427 (rev 232) ticks 1904 and 2503
    // The claws used on him with the chainmace in the pack (rsprox 427 tick 2924): his answer to the claws alone, then these
    // two lines around the chainmace's box, then the offer from "While I could, I'd really not like to." on.
    partFirst: { ask: "A weapon like this?", press: "But it could be done? You could combine them?", offer: "While I could, I'd really not like to." },
  },
  DERSE_VENATOR: {
    makes: [["CRAWS_BOW_U_", "WEBWEAVER_BOW_U_"]], part: "FANGS_OF_VENENATIS", exchange: "sPMJCG",
    boss: "Callisto",
    shows: { JvUGmb: "weapon", riV95m: "weapon", tVGxIt: "part", EOarVY: "part", l5g821: "CLAWS_OF_CALLISTO", "5ib9Fc": "SKULL_OF_VETION", "2W_ryW": "voidwaker" },
    variants: { CLAWS_OF_CALLISTO: "using-items-on-him-claws-of-callisto", SKULL_OF_VETION: "using-items-on-him-skull-of-vet-ion", voidwaker: "using-items-on-him-voidwaker-part" },
  },
  PHABELLE_BILE: {
    makes: [["THAMMARONS_SCEPTRE_U_", "ACCURSED_SCEPTRE_U_"], ["THAMMARONS_SCEPTRE_AU_", "ACCURSED_SCEPTRE_AU_"]], part: "SKULL_OF_VETION", exchange: "FCoQeg",
    boss: "Venenatis",
    shows: { aEkM4I: "weapon", "73E15p": "weapon", ZUTueM: "part", "KrC-76": "part", "6ycZVL": "CLAWS_OF_CALLISTO", "9NsvJ4": "FANGS_OF_VENENATIS", "U5D-wn": "voidwaker" },
    variants: { CLAWS_OF_CALLISTO: "using-items-on-her-claws-of-callisto", FANGS_OF_VENENATIS: "using-items-on-her-fangs-of-venenatis", voidwaker: "using-items-on-her-voidwaker-part" },
  },
};

let api;
let core;
/** npc id -> its upgrader, with item ids for names: made on the first look, as the ids come from the cache. */
let upgraders = null;
/** player -> the item they last used on one of the three: the Voidwaker piece in the box, and the copy to take first. */
const used = new WeakMap();

const id = (name) => core.ItemIdentifiers[name];

function bind(pluginApi) {
  api = pluginApi;
  core = api.core;
}

function upgraderOf(npcId) {
  upgraders ??= new Map(Object.entries(UPGRADERS).map(([name, upgrader]) => [
    core.NpcIdentifiers[name], { ...upgrader, part: id(upgrader.part), makes: new Map(upgrader.makes.map((pair) => pair.map(id))) },
  ]));
  return upgraders.get(npcId);
}

/** The copy to hand over, the one used on them or else the first in the pack: not a preset, untradeable or unbankable one. */
function held(player, wanted) {
  const copies = player.getInventory().getItems().filter((item) => item && wanted(item.getId()) && !restricted(item));
  return copies.find((item) => item === used.get(player)) ?? copies[0];
}
const heldWeapon = (player, upgrader) => held(player, (itemId) => upgrader.makes.has(itemId));
const heldPart = (player, upgrader) => held(player, (itemId) => itemId === upgrader.part);
const hasFee = (player) => plainAmount(player.getInventory(), core.ItemIdentifiers.COINS) >= FEE;

function kills(player, monster) {
  const query = { player, monster, total: 0 };
  api.emitCustomEvent("combat-achievements:count", query);
  return query.total;
}

function answerCondition({ player, npcId, text }) {
  const upgrader = upgraderOf(npcId);
  if (!upgrader || !player) return null;
  if (/^With no .+ kills:$/.test(text)) return kills(player, upgrader.boss) === 0;
  if (/^With at least one .+ kill:$/.test(text)) return kills(player, upgrader.boss) > 0;
  if (text === "If the player does not have enough coins:") return !hasFee(player);
  if (text === "If the player has enough coins:") return hasFee(player);
  const weapon = Boolean(heldWeapon(player, upgrader)), part = Boolean(heldPart(player, upgrader));
  if (/^If the player has .+ or .+:$/.test(text)) return weapon || part;
  if (text === "With both in the inventory:") return weapon && part;
  // "With only Viggora's chainmace in the inventory:", "With only the Claws of Callisto in the inventory:"
  const only = /^With only (.+) in the inventory:$/.exec(text);
  if (!only) return null;
  return only[1].startsWith("the ") ? part && !weapon : weapon && !part;
}

/**
 * Talk-to's menu. Without a rare item to ask about there is one thing to say, and no menu to say it from (rsprox 427 tick
 * 580). An item used on them in an earlier talk no longer counts.
 */
function onMenu(menu) {
  if (!upgraderOf(menu.npcId)) return;
  menu.direct = true;
  if (menu.options.some((option) => option.text === RARE_ITEM_OPTION)) used.delete(menu.player);
}

/** The weapon keeps its slot and its own marks (one never paid for stays so). */
function combine(player, upgrader) {
  const weapon = heldWeapon(player, upgrader), part = heldPart(player, upgrader);
  if (!weapon || !part || !hasFee(player)) return null;
  const inventory = player.getInventory();
  takePlain(inventory, core.ItemIdentifiers.COINS, FEE);
  inventory.deleteAtSlot(inventory.getItems().indexOf(part), 1, false);
  weapon.setId(upgrader.makes.get(weapon.getId()));
  inventory.refreshItems();
  return weapon;
}

/** The boxes of the talk: each shows its item, and the last one is the exchange. */
function playBox(event) {
  const upgrader = upgraderOf(event.npcId);
  if (!upgrader || event.kind !== "message") return;
  const { player, stepId } = event;
  if (stepId === upgrader.exchange) {
    const made = combine(player, upgrader);
    if (!made) {
      player.sendMessage(GONE_TEXT);
      event.end = true;
      return;
    }
    // The transcript names one of the sceptre's two uncharged forms.
    event.text = event.text.replace(/gives you the .+\.$/, `gives you the ${made.getDefinition().getName()}.`);
    event.box = { items: [made.getId()] };
    return;
  }
  if (upgrader.texts?.[stepId]) event.text = upgrader.texts[stepId];
  const shows = upgrader.shows[stepId];
  if (!shows) return;
  const item = shows === "weapon" ? heldWeapon(player, upgrader)?.getId() : shows === "part" ? upgrader.part
    : shows === "voidwaker" ? used.get(player)?.getId() : id(shows);
  if (item > 0) event.box = { items: [item] };
}

/** The "Ask about rare item." branch that fits the pack, without the menu before it. */
function rareItemSteps(steps) {
  return steps.flatMap((step) => step.options ?? []).find((option) => option.text === RARE_ITEM_OPTION)?.steps;
}

/** Andros Mai's answer to the claws when the chainmace is there too. */
function partFirstSteps(upgrader, steps) {
  const branch = (prefix) => rareItemSteps(steps).find((step) => step.type === "condition" && step.text.startsWith(prefix)).steps;
  const claws = branch("With only the "), both = branch("With both ");
  const { ask, press, offer } = upgrader.partFirst;
  const reply = claws.findLastIndex((step) => step.npc);
  const box = both.findIndex((step) => step.type === "message");
  return [
    ...claws.slice(0, reply + 1), { player: ask },
    ...both.slice(box, box + 2), { player: press },
    ...both.slice(both.findIndex((step) => step.npc === offer)),
  ];
}

/** An item used on one of the three: theirs opens the talk about it, another's sends the player to its owner. */
function useItem(event) {
  const { player, npcId, itemId } = event;
  const upgrader = upgraderOf(npcId);
  if (!upgrader || !player) return;
  used.set(player, event.item);
  const request = { player, npc: event.target, npcId, exact: true, handled: false };
  const ours = itemId === upgrader.part || upgrader.makes.has(itemId);
  if (ours) {
    const bothHeld = heldWeapon(player, upgrader) && heldPart(player, upgrader);
    // Nothing of theirs they could take, only a restricted copy: the talk would have no branch to play.
    if (!heldWeapon(player, upgrader) && !heldPart(player, upgrader)) return;
    request.variant = "standard-dialogue";
    request.select = itemId === upgrader.part && bothHeld && upgrader.partFirst
      ? (steps) => partFirstSteps(upgrader, steps) : rareItemSteps;
  } else {
    const name = Object.keys(upgrader.variants).find((key) => (key === "voidwaker" ? VOIDWAKER_PARTS.map(id).includes(itemId) : id(key) === itemId));
    if (!name) return;
    request.variant = upgrader.variants[name];
  }
  api.emitCustomEvent("npc-dialogue:start", request);
  event.handled = request.handled === true;
}

module.exports = {
  name: "FeroxWeaponUpgraders",
  description: "Andros Mai, Derse Venator and Phabelle Bile in the Ferox Enclave pub upgrade a revenant weapon with a Wilderness boss's drop for 500,000 coins.",
  members: true,
  register(pluginApi) {
    bind(pluginApi);
    pluginApi.onNpcDialogueCondition(answerCondition);
    pluginApi.onCustomEvent("npc-dialogue:menu", onMenu);
    pluginApi.onItemOnNpc(useItem, { noted: false });
    pluginApi.onCustomEvent("npc-dialogue:action", playBox);
  },
  _test: { FEE, UPGRADERS, GONE_TEXT },
};
