"use strict";

const { api, Animation, ItemIdentifiers, DialogueChainBuilder, StatementDialogue, PlayerDialogue } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const Menu = require("./Menu.Construction");

const BASEMENT = 0;

function say(player, text) {
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function furnitureAt(event) {
  const house = House.houseFor(event.player);
  return house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10) ?? null;
}

// Telescopes see the next shooting star coming: its region and a landing window as wide as the
// telescope is accurate (Wiki: oak 24, teak 9, mahogany 2 minutes). Messages from rsprox captures.
const TELESCOPE_ACCURACY = { WOODEN_TELESCOPE: 24, TEAK_TELESCOPE: 9, MAHOGANY_TELESCOPE: 2 };
// Regions the message names with "the" (the Kharidian Desert is captured; the rest by analogy).
const THE_REGIONS = new Set(["Kharidian Desert", "Wilderness", "Feldip Hills and the Isle of Souls", "Fremennik Lands and Lunar Isle", "Kebos Lowlands"]);

// Observing plays human_use_telescope (3649) on the player and poh_use_telescope (3650) on the
// telescope when the interaction executes, in every branch (rsprox 2804: t2069 and t2864
// coincide with the clicks; basement click t2943 -> animations t2944).
const TELESCOPE_SEQ = Ids.seq("human_use_telescope");
const TELESCOPE_LOC_SEQ = Ids.seq("poh_use_telescope");

function observe(event) {
  const furniture = furnitureAt(event);
  const accuracy = furniture && TELESCOPE_ACCURACY[furniture.buildableKey];
  if (!accuracy) return false;
  const player = event.player;
  player.performAnimation(new Animation(TELESCOPE_SEQ));
  const house = House.houseFor(player);
  if (house && event.object) {
    for (const occupant of house.getPlayers()) occupant.getPacketSender().sendObjectAnimation(event.object, new Animation(TELESCOPE_LOC_SEQ));
  }
  if (event.location.z === BASEMENT) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new PlayerDialogue(0, "Hmm... This telescope doesn't seem to work underground.")));
    return true;
  }
  const forecast = { player, region: null, minutes: 0 };
  api.emitCustomEvent("shooting-stars:forecast", forecast);
  if (!forecast.region) {
    say(player, "You look through the telescope, but you don't see anything interesting.");
    return true;
  }
  const earliest = Math.max(0, Math.floor(forecast.minutes - Math.random() * accuracy));
  const region = THE_REGIONS.has(forecast.region) ? `the ${forecast.region}` : forecast.region;
  say(player, `You see a shooting star! The star looks like it will land in ${region} in the next ${earliest} to ${earliest + accuracy} minutes.`);
  return true;
}

// The study's crystal ball changes an elemental staff's element: ordinary staffs free, then
// battlestaffs (100 runes of the new element) on the elemental sphere and mystic staffs (1,000)
// on the crystal of power (Wiki). "Select an element" and the refusals are from captures.
const ELEMENTS = ["Earth", "Air", "Fire", "Water"];
function staves(name) {
  return Object.fromEntries(ELEMENTS.map((element) => [element, Ids.obj(name(element.toLowerCase()))]));
}
const STAVES = [
  { tier: 1, cost: 0, ids: staves((element) => `staff_of_${element}`) },
  { tier: 2, cost: 100, ids: staves((element) => `${element}_battlestaff`) },
  { tier: 3, cost: 1000, ids: staves((element) => `mystic_${element}_staff`) },
];
const RUNES = { Air: ItemIdentifiers.AIR_RUNE, Water: ItemIdentifiers.WATER_RUNE, Earth: ItemIdentifiers.EARTH_RUNE, Fire: ItemIdentifiers.FIRE_RUNE };
const BALLS = { CRYSTAL_BALL: 1, ELEMENTAL_SPHERE: 2, CRYSTAL_OF_POWER: 3 };
const BALL_REFUSALS = { 1: "That crystal ball can only change ordinary staffs.", 2: "That sphere can only change ordinary staffs and battlestaffs." };

function staffOn(event) {
  const furniture = furnitureAt(event);
  const ballTier = furniture && BALLS[furniture.buildableKey];
  if (!ballTier) return;
  event.handled = true;
  const player = event.player;
  const staff = STAVES.find(entry => Object.values(entry.ids).includes(event.itemId));
  if (!staff) return say(player, "Only ordinary elemental staffs, elemental battlestaffs and elemental mystic staffs can be switched using the sphere.");
  if (staff.tier > ballTier) return say(player, BALL_REFUSALS[ballTier]);
  api.sendMultiChatboxPrompt(player, "Select an element", ...ELEMENTS.flatMap(element => [element, () => changeStaff(player, event.itemId, staff, element, event.item)]));
}

const restricted = (item) => !!item && (item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true);

/** Plain copies of a rune (a container without slots, a test stand-in, holds no presets). */
function plainRunes(player, runeId) {
  const items = player.getInventory().getItems?.();
  if (!items) return player.getInventory().getAmount(runeId);
  return items.reduce((total, item) => (item?.getId() === runeId && !restricted(item) ? total + item.getAmount() : total), 0);
}

function takePlainRunes(player, runeId, amount) {
  const inventory = player.getInventory();
  if (!inventory.getItems) return void inventory.delete(runeId, amount);
  let left = amount;
  inventory.getItems().forEach((item, slot) => {
    if (left <= 0 || item?.getId() !== runeId || restricted(item)) return;
    const taken = Math.min(left, item.getAmount());
    inventory.deleteAtSlot(slot, taken);
    left -= taken;
  });
}

// Choosing an element makes the staff feel a way with synth 2230, whether it changes or
// already is that element (rsprox 2794, rev 229: air->light at t974 with the staff
// unchanged, air->water damp at t2753, water->earth heavy at t2842, earth->fire hot at
// t2861; the sphere at t3102 (click t3003) fire battlestaff->air feels light, and the
// crystal of power at t3679 (click t3675) a mystic staff feels damp, both with synth 2230).
const STAFF_FEELS = { Air: "light", Water: "damp", Earth: "heavy", Fire: "hot" };
const STAFF_FEEL_SOUND = 2230;

/** `used` is the staff the player used on the ball; it changes when still held, else the first copy does. */
function changeStaff(player, itemId, staff, element, used) {
  const into = staff.ids[element];
  if (!player.getInventory().contains(itemId)) return;
  // Only plain runes pay: a preset (untradeable, unbankable) rune never pays for a tradeable staff's change.
  if (into !== itemId && staff.cost && plainRunes(player, RUNES[element]) < staff.cost) {
    return say(player, player.getInventory().getAmount(RUNES[element]) >= staff.cost
      ? "Preset items cannot be used for this."
      : `You need ${staff.cost.toLocaleString("en-US")} ${element.toLowerCase()} runes to change that staff.`);
  }
  player.sendMessage(`The staff feels very ${STAFF_FEELS[element]} for a moment.`);
  player.getPacketSender().sendSound(STAFF_FEEL_SOUND, 1, 0);
  if (into === itemId) return;
  if (staff.cost) takePlainRunes(player, RUNES[element], staff.cost);
  // In place (setId keeps the staff's meta: a preset staff stays preset in its new element).
  const items = player.getInventory().getItems?.();
  const converted = used?.getId?.() === itemId && items?.includes(used) ? used : items?.find((item) => item?.getId() === itemId);
  if (converted) converted.setId(into);
  else { player.getInventory().deleteNumber(itemId, 1); player.getInventory().adds(into, 1); }
  player.getInventory().refreshItems?.();
}

// The alchemical, astronomical and infernal wall charts: Study plays human_study_ready and sends
// nothing else, no message, sound or interface (rsprox.net rec 2804, rev 229: Study on all three
// at ticks 6353, 6406 and 6444). The S.T.A.S.H chart's View is its own handler.
const STUDY_CHARTS = new Set(["ALCHEMICAL_CHART", "ASTRONOMICAL_CHART", "INFERNAL_CHART"]);
const STUDY_CHART_NAMES = ["Alchemical chart", "Astronomical chart", "Infernal chart"];
const STUDY_SEQ = Ids.seq("human_study_ready");

function studyChart(event) {
  if (!STUDY_CHARTS.has(furnitureAt(event)?.buildableKey)) return false;
  event.player.performAnimation(new Animation(STUDY_SEQ));
  return true;
}

// Clocks: "It's Rune o'clock." (captures).
function readClock(event) {
  if (!House.houseFor(event.player)) return false;
  event.player.sendMessage("It's Rune o'clock.");
  return true;
}

// The achievement gallery's adventure log: the owner's logs (captured menu). The collection log, the
// champions log and the boss log (rsprox 1001169) are opened by their plugins; the others aren't on
// this server yet.
const LOGS = ["Slayer log", "Boss log", "Champions log", "Collection log", "Counters"];
const ADVENTURE_LOGS = ["Mahogany Adventure Log", "Gilded Adventure Log", "Marble adventure log"];

function readLog(event) {
  const house = House.houseFor(event.player);
  if (!house) return false;
  const player = event.player;
  Menu.openMenu(player, `The Exploits of ${house.owner?.getDisplayName() ?? player.getDisplayName()}`, LOGS, index => {
    if (LOGS[index] === "Collection log") {
      api.emitCustomEvent("collection-log:open", { player });
      return;
    }
    const open = { player, owner: house.owner ?? player, handled: false };
    if (LOGS[index] === "Champions log") api.emitCustomEvent("champions-challenge:open-log", open);
    if (LOGS[index] === "Slayer log") api.emitCustomEvent("kill-log:open", Object.assign(open, { log: "slayer" }));
    if (LOGS[index] === "Boss log") api.emitCustomEvent("kill-log:open", Object.assign(open, { log: "boss" }));
    if (!open.handled) player.sendMessage("Nothing interesting happens.");
  });
  return true;
}

function attachStudy(api) {
  api.onObjectInteraction("Telescope", { Observe: observe });
  api.onObjectInteraction("Clock", { Read: readClock });
  for (const name of STUDY_CHART_NAMES) api.onObjectInteraction(name, { Study: studyChart });
  for (const name of ADVENTURE_LOGS) api.onObjectInteraction(name, { Read: readLog });
  api.onItemOnObject(staffOn, { noted: false });
}

Object.assign(module.exports, { attachStudy });
