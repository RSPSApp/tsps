"use strict";

const {
  api, Animation, CacheDefinitions, CountdownTask, DialogueChainBuilder, Item, ItemIdentifiers, ItemStatementDialogue, PlayerDialogue, TaskManager,
} = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const Menu = require("./Menu.Construction");
const LEAGUES = require("../../modes/data/leagues.json").leagues;

// League hall displays (rsprox.net 687-691, 701-702, 2632, 2635, rev 229; Wiki: League hall).
// None of the poh_leaguehall_* locs are multilocs: the server draws a separate loc per displayed
// item, as the cape hanger does. Placement is using the item on the built piece. A filled piece
// shows Inspect and Remove-trophy / Remove-banner / Remove-outfit; the empty piece shows Inspect
// and Remove. Varbits 11751-11760 follow the displays. The trophy case Open/Close swaps its loc
// and View-trophies (and Open) opens league_trophies 447. A stored tier 3 Relic Hunter outfit
// sets 11757 so Relic unlock works, including on login.
const METALS = ["bronze", "iron", "steel", "mithril", "adamant", "rune", "dragon"];
const PEDESTAL_LEAGUES = { 1: "twisted", 2: "trailblazer", 3: "league_3", 4: "league_4", 5: "league_5", 6: "league_6" };
const BANNER_LEAGUES = { 1: "twisted", 2: "trailblazer", 3: "shattered", 4: "trailblazer02", 5: "ragingechoes01", 6: "league06" };
const OUTFIT_LEAGUES = { 1: "twisted", 2: "trailblazer", 3: "league_3", 4: "league_4", 5: "league_5", 6: "league_6" };
const BANNER_ITEMS = {
  1: Ids.obj("twisted_banner"), 2: Ids.obj("trailblazer_banner"), 3: Ids.obj("league_3_banner"),
  4: Ids.obj("league_4_banner"), 5: Ids.obj("league_5_banner"), 6: Ids.obj("league_6_banner"),
};
const HANDHELDS = {
  1: Ids.obj("twisted_cane"), 2: Ids.obj("trailblazer_cane"), 3: Ids.obj("league_3_cane"),
  4: Ids.obj("league_4_torch"), 5: Ids.obj("league5_relic_hunter_cane"), 6: Ids.obj("league_6_relic_hunter_sceptre"),
};
const PEDESTAL_KEYS = { LEAGUE_PEDESTAL_1: 1, LEAGUE_PEDESTAL_2: 2, LEAGUE_PEDESTAL_3: 3 };
const DISPLAY_KEYS = new Set([
  "TROPHY_PEDESTAL", "ORNATE_TROPHY_PEDESTAL", "BANNER_STAND", "ORNATE_BANNER_STAND",
  "OAK_OUTFIT_STAND", "MAHOGANY_OUTFIT_STAND",
]);
const CASE_KEYS = new Set(["OAK_TROPHY_CASE", "MAHOGANY_TROPHY_CASE"]);
const CASE_OPEN = {
  OAK_TROPHY_CASE: Ids.loc("poh_leaguehall_trophycase_oak_open"),
  MAHOGANY_TROPHY_CASE: Ids.loc("poh_leaguehall_trophycase_mahogany_open"),
};
const STAND_TYPE = {
  TROPHY_PEDESTAL: 1, ORNATE_TROPHY_PEDESTAL: 2, BANNER_STAND: 1, ORNATE_BANNER_STAND: 2,
  OAK_OUTFIT_STAND: 1, MAHOGANY_OUTFIT_STAND: 2,
};
const TRAILBLAZER_RUG = "TRAILBLAZER_RUG";
const TRAILBLAZER_LOCS = Array.from({ length: 24 }, (_, i) => Ids.loc(`poh_leaguehall_rug_trailblazer_${String(i + 1).padStart(2, "0")}`));
const TRAILBLAZER_INSPECT = "A rug released as a reward from Leagues II - Trailblazer, purchased from the League Rewards Shop for 5,000 League Points.";
/** Inspect on the statue space's pieces: the box's item, its words as sent and the look (rsprox 229/701 ticks 248, 852 and 542). */
const STATUES = {
  LEAGUE_STATUE: {
    item: Ids.obj("poh_leaguehall_statue_simple"), seq: Ids.seq("vm_painting_ponder_var_2"),
    text: "A statue built from limestone depicting a relic hunter<br>from <col=000080>Leagues II - Trailblazer<col=000000>.",
  },
  ORNATE_LEAGUE_STATUE: {
    item: Ids.obj("poh_leaguehall_statue_decorative"), seq: Ids.seq("vm_painting_ponder"),
    text: "An ornate statue built from marble and gold leaf<br>depicting a relic hunter from <col=000080>Leagues II - Trailblazer<col=000000>.",
  },
  TRAILBLAZER_GLOBE: {
    item: Ids.obj("trailblazer_statue"), seq: Ids.seq("vm_painting_ponder_var_2"),
    text: "A globe released as a reward from <col=000080>Leagues II -<br><col=000080>Trailblazer<col=000000>, purchased from the League Rewards Shop<br><col=000000>for <col=000080>4,000 League Points<col=000000>.",
  },
};
/** Spin-globe (rsprox 229/701 ticks 640, 749 and 750): the globe turns and the player says so, without moving. */
const GLOBE_SPIN = Ids.seq("globe_spin");
const GLOBE_LINE = ["Oh... It spins!", Ids.seq("chatshock1")];
const PICK_UP = Ids.seq("human_pickuptable");
const INSPECT = Ids.seq("vm_display_case_ponder");
const OPEN_CASE = Ids.seq("human_openhighcupboard");
const CLOSE_CASE = Ids.seq("human_closehighcupboard");
const PLACE_SOUND = 2233, TAKE_SOUND = 2739;
const VARBITS = {
  trophy: [11751, 11752, 11753],
  pedestal: [11754, 11755, 11756],
  outfit: 11757, outfitStand: 11758, banner: 11759, bannerStand: 11760,
};
const TROPHY_ENUM = 2778, LEAGUE_PARAM = 916, POINTS_PARAM = 917;
const HOUSE_ATTRIBUTE = "construction:house";

const locByName = new Map([...CacheDefinitions.getLocNames()].map(([id, name]) => [name, id]));
function loc(name) {
  const id = locByName.get(name);
  if (id == null) throw new Error(`Construction: the cache has no loc named ${name}`);
  return id;
}

const TROPHIES = [...CacheDefinitions.getEnumValues(TROPHY_ENUM).entries()].sort(([a], [b]) => a - b).map(([slot, item]) => {
  const id = Number(item);
  const params = CacheDefinitions.getItem(id)?.params;
  return {
    slot: Number(slot), item: id, league: Number(params?.get?.(LEAGUE_PARAM)) || 0,
    points: Number(params?.get?.(POINTS_PARAM)) || 0, metal: METALS[Number(slot) % 7],
    name: CacheDefinitions.getItem(id)?.name ?? "trophy",
  };
});
const TROPHY_BY_ITEM = new Map(TROPHIES.map((trophy) => [trophy.item, trophy]));
const BANNER_BY_ITEM = new Map(Object.entries(BANNER_ITEMS).map(([league, item]) => [item, Number(league)]));

const PEDESTAL_LOCS = {};
for (const n of [1, 2, 3]) {
  for (const style of ["simple", "decorative"]) {
    for (const [league, key] of Object.entries(PEDESTAL_LEAGUES)) {
      for (const metal of METALS) {
        PEDESTAL_LOCS[`${n}:${style}:${league}:${metal}`] = loc(`poh_leaguehall_pedestal_${n}_${style}_${key}_${metal}`);
      }
    }
  }
}
const BANNER_LOCS = {};
for (const style of ["simple", "decorative"]) {
  for (const [league, key] of Object.entries(BANNER_LEAGUES)) {
    BANNER_LOCS[`${style}:${league}`] = loc(`poh_leaguehall_bannerstand_${style}_${key}`);
  }
}
const OUTFIT_LOCS = {};
for (const wood of ["oak", "mahogany"]) {
  for (const [league, key] of Object.entries(OUTFIT_LEAGUES)) {
    for (const tier of [1, 2, 3]) {
      OUTFIT_LOCS[`${wood}:${league}:${tier}`] = loc(`poh_leaguehall_outfitstand_${wood}_${key}_t${tier}`);
    }
  }
}

const OUTFIT_PIECES = new Map();
for (const [id, name] of CacheDefinitions.getObjNames()) {
  const match = /^(twisted|trailblazer|league_3|league_4|league5|league_6)_relic_hunter_(hat|hood|top|legs|boots)_t([123])$/.exec(name);
  if (!match) continue;
  const league = { twisted: 1, trailblazer: 2, league_3: 3, league_4: 4, league5: 5, league_6: 6 }[match[1]];
  const key = `${league}:${match[3]}`;
  const set = OUTFIT_PIECES.get(key) ?? { league, tier: Number(match[3]), pieces: [] };
  set.pieces.push(id);
  OUTFIT_PIECES.set(key, set);
}
const OUTFIT_BY_ITEM = new Map();
for (const set of OUTFIT_PIECES.values()) {
  const items = [...set.pieces];
  if (set.tier === 3) items.push(HANDHELDS[set.league]);
  set.items = items;
  for (const item of items) OUTFIT_BY_ITEM.set(item, set);
}

const DISPLAY_LOCS = new Set([
  ...Object.values(PEDESTAL_LOCS), ...Object.values(BANNER_LOCS), ...Object.values(OUTFIT_LOCS),
  ...Object.values(CASE_OPEN), ...TRAILBLAZER_LOCS,
]);
const ALL_LOCS = [...DISPLAY_LOCS];

function leagueName(league) {
  return LEAGUES[league]?.name ?? `League ${league}`;
}

function itemName(id) {
  return CacheDefinitions.getItem(id)?.name ?? "item";
}

function hallRooms(save) {
  return (save?.rooms ?? []).flat(2).filter((room) => room?.roomKey === "LEAGUE_HALL");
}

function hallFurniture(save) {
  return hallRooms(save).flatMap((room) => Object.values(room.furnitureByLocation ?? {}));
}

function furnitureAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  return furniture ? { house, furniture } : null;
}

function ownerOnly(player, house) {
  if (house.owner === player) return true;
  player.sendMessage("You can only do that in your own house.");
  return false;
}

function clickOption(event) {
  return event.definition?.getInteractions()?.[event.clickType - 1] ?? event.option ?? "";
}

/** Trailblazer rug: 6x4 tiles, local (1,5) is loc 41131, as rsprox 2635 tick 91 with room rotation 0. */
function trailblazerLoc(furniture) {
  const col = furniture.localX - 1, row = 5 - furniture.localY;
  if (col < 0 || col > 5 || row < 0 || row > 3) return TRAILBLAZER_LOCS[0];
  return TRAILBLAZER_LOCS[row * 6 + col];
}

function pedestalLoc(furniture, trophy) {
  const n = PEDESTAL_KEYS[furniture.hotspotKey];
  const style = furniture.buildableKey === "ORNATE_TROPHY_PEDESTAL" ? "decorative" : "simple";
  return PEDESTAL_LOCS[`${n}:${style}:${trophy.league}:${trophy.metal}`];
}

function bannerLoc(furniture, league) {
  const style = furniture.buildableKey === "ORNATE_BANNER_STAND" ? "decorative" : "simple";
  return BANNER_LOCS[`${style}:${league}`];
}

function outfitLoc(furniture, outfit) {
  const wood = furniture.buildableKey === "MAHOGANY_OUTFIT_STAND" ? "mahogany" : "oak";
  return OUTFIT_LOCS[`${wood}:${outfit.league}:${outfit.tier}`];
}

function displayLoc(furniture) {
  const display = furniture.leagueDisplay;
  if (!display) return null;
  if (display.kind === "trophy") return pedestalLoc(furniture, TROPHY_BY_ITEM.get(display.item));
  if (display.kind === "banner") return bannerLoc(furniture, display.league);
  if (display.kind === "outfit") return outfitLoc(furniture, display);
  return null;
}

/** The loc this placement draws, or null when the piece is not a League hall display or rug. */
function drawnLoc(house, room, furniture, buildable = null) {
  if (furniture.buildableKey === TRAILBLAZER_RUG) return trailblazerLoc(furniture);
  if (furniture.displayObjectId != null && CASE_KEYS.has(furniture.buildableKey)) return furniture.displayObjectId;
  return displayLoc(furniture);
}

function isLoc(buildableKey, objectId) {
  if (buildableKey === TRAILBLAZER_RUG) return TRAILBLAZER_LOCS.includes(objectId);
  if (CASE_KEYS.has(buildableKey)) return CASE_OPEN[buildableKey] === objectId;
  return DISPLAY_KEYS.has(buildableKey) && DISPLAY_LOCS.has(objectId);
}

/** Trailblazer map tiles all face the same way; live draws every one at rotation 0 (rsprox 2635). */
function facing(furniture, roomRotation) {
  if (furniture.buildableKey !== TRAILBLAZER_RUG) return null;
  return roomRotation & 3;
}

function locIds() {
  return ALL_LOCS;
}

function outfitValue(display) {
  return display?.kind === "outfit" ? (display.league - 1) * 3 + display.tier : 0;
}

function varbitState(save) {
  const values = {
    11751: 0, 11752: 0, 11753: 0, 11754: 0, 11755: 0, 11756: 0,
    11757: 0, 11758: 0, 11759: 0, 11760: 0,
  };
  for (const furniture of hallFurniture(save)) {
    const display = furniture.leagueDisplay;
    const pedestal = PEDESTAL_KEYS[furniture.hotspotKey];
    if (pedestal) {
      values[VARBITS.pedestal[pedestal - 1]] = furniture.buildableKey ? STAND_TYPE[furniture.buildableKey] ?? 0 : 0;
      if (display?.kind === "trophy") {
        const trophy = TROPHY_BY_ITEM.get(display.item);
        if (trophy) values[VARBITS.trophy[pedestal - 1]] = trophy.slot + 1;
      }
    }
    if (furniture.hotspotKey === "LEAGUE_BANNER_STAND" && furniture.buildableKey) {
      values[VARBITS.bannerStand] = STAND_TYPE[furniture.buildableKey] ?? 0;
      if (display?.kind === "banner") values[VARBITS.banner] = display.league;
    }
    if (furniture.hotspotKey === "LEAGUE_OUTFIT_STAND" && furniture.buildableKey) {
      values[VARBITS.outfitStand] = STAND_TYPE[furniture.buildableKey] ?? 0;
      if (display?.kind === "outfit") values[VARBITS.outfit] = outfitValue(display);
    }
  }
  return values;
}

function sendVarbits(player, save) {
  if (!player?.getPacketSender) return;
  const sender = player.getPacketSender();
  for (const [id, value] of Object.entries(varbitState(save))) sender.sendVarbit(Number(id), value);
}

function syncLogin(player) {
  sendVarbits(player, House.houseStateFor(player));
}

function onHouseEnter(player, house) {
  sendVarbits(player, house?.save ?? House.houseStateFor(player));
}

function refresh(house) {
  house.redrawFurniture();
  House.saveHouse(house);
  for (const occupant of house.getPlayers()) sendVarbits(occupant, house.save);
}

function holdsTrophy(player, item) {
  return hallFurniture(House.houseStateFor(player)).some((furniture) => furniture.leagueDisplay?.kind === "trophy" && furniture.leagueDisplay.item === item);
}

function roomRemovalProblem(room) {
  if (room?.roomKey !== "LEAGUE_HALL") return null;
  if (Object.values(room.furnitureByLocation ?? {}).some((furniture) => furniture.buildableKey === TRAILBLAZER_RUG)) {
    return Menu.messageBox("You must remove your Trailblazer Rug before removing the room itself.");
  }
  if (Object.values(room.furnitureByLocation ?? {}).some((furniture) => furniture.leagueDisplay)) {
    return "Remove what is displayed first.";
  }
  return null;
}

function furnitureRemovalProblem(furniture) {
  if (furniture?.leagueDisplay) return "Remove what is displayed first.";
  return null;
}

function giveItems(player, items) {
  for (const item of items) player.getInventory().forceAdd(player, new Item(item, 1));
}

function takeItems(player, items) {
  for (const item of items) player.getInventory().delete(item, 1);
}

function carried(player, items) {
  return items.every((item) => player.getInventory().contains(item));
}

function outfitLabel(outfit) {
  const short = LEAGUES[outfit.league]?.shortName ?? `League ${outfit.league}`;
  const prefix = outfit.league === 5 ? "Leagues V Relic Hunter" : `${short} Relic Hunter`;
  return `${prefix} (T${outfit.tier})`;
}

function inspectTrophy(trophy) {
  return `This ${trophy.name} was earned by players who earned at least ${trophy.points.toLocaleString("en-US")} League Points in ${leagueName(trophy.league)}.`;
}

function inspectBanner(item) {
  return CacheDefinitions.getItem(item)?.examine
    ?? `This ${itemName(item)} was released as a reward from ${leagueName(BANNER_BY_ITEM.get(item))}, purchased from the League Rewards Shop.`;
}

function inspectOutfit(outfit) {
  return `This ${outfitLabel(outfit)} outfit was released as a reward from ${leagueName(outfit.league)}, purchased from the League Rewards Shop.`;
}

function showBox(player, text) {
  Menu.refuse(player, Menu.messageBox(text));
}

function placeSound(player, event) {
  const { x, y, z } = event.location;
  player.getPacketSender().sendAreaSound(PLACE_SOUND, x, y, z, 1, 0, 5);
}

function displayedItems(display) {
  if (!display) return [];
  if (display.kind === "outfit") return display.items ?? [];
  return display.item != null ? [display.item] : [];
}

function returnDisplays(player, room) {
  const seen = new Set();
  for (const furniture of Object.values(room?.furnitureByLocation ?? {})) {
    if (!furniture.leagueDisplay || seen.has(furniture.hotspotKey)) continue;
    seen.add(furniture.hotspotKey);
    giveItems(player, displayedItems(furniture.leagueDisplay));
  }
}

function kindOf(furniture) {
  if (PEDESTAL_KEYS[furniture.hotspotKey]) return "trophy";
  if (furniture.hotspotKey === "LEAGUE_BANNER_STAND") return "banner";
  if (furniture.hotspotKey === "LEAGUE_OUTFIT_STAND") return "outfit";
  return null;
}

function resolveUse(kind, itemId) {
  if (kind === "trophy") {
    const trophy = TROPHY_BY_ITEM.get(itemId);
    return trophy ? { kind, item: itemId, trophy } : null;
  }
  if (kind === "banner") {
    const league = BANNER_BY_ITEM.get(itemId);
    return league ? { kind, item: itemId, league } : null;
  }
  if (kind === "outfit") {
    const set = OUTFIT_BY_ITEM.get(itemId);
    return set ? { kind, league: set.league, tier: set.tier, items: set.items, set } : null;
  }
  return null;
}

function alreadyText(kind, display) {
  if (kind === "trophy") return `You have a ${itemName(display.item)} on the pedestal already.`;
  if (kind === "banner") return `You have a ${itemName(display.item)} on the banner stand already.`;
  return `You have a ${outfitLabel(display)} outfit on the outfit stand.`;
}

function swapQuestion(kind) {
  if (kind === "trophy") return "Would you like to swap out the trophy on this pedestal?";
  if (kind === "banner") return "Would you like to swap out the banner on this banner stand?";
  return "Would you like to swap out the outfit on this outfit stand?";
}

function setText(kind, used) {
  if (kind === "trophy") return `You set your ${itemName(used.item)} on the pedestal for display.`;
  if (kind === "banner") return `You set your ${itemName(used.item)} on the banner stand for display.`;
  return `You set your ${outfitLabel(used)} outfit on the outfit stand for display.`;
}

function takeText(kind, display) {
  if (kind === "trophy") return `You take your ${itemName(display.item)} from the pedestal.`;
  if (kind === "banner") return `You take your ${itemName(display.item)} from the banner stand.`;
  return `You take your ${outfitLabel(display)} outfit from the outfit stand.`;
}

function emptyInspect(kind) {
  if (kind === "trophy") return "This pedestal can be used to display trophies earned while playing an Old School RuneScape League.";
  if (kind === "banner") return "This banner stand can be used to display banners earned while playing an Old School RuneScape League.";
  return "This outfit stand can be used to display relic hunter outfit sets earned while playing an Old School RuneScape League.";
}

function filledInspect(kind, display) {
  if (kind === "trophy") return inspectTrophy(TROPHY_BY_ITEM.get(display.item));
  if (kind === "banner") return inspectBanner(display.item);
  return inspectOutfit(display);
}

function neededSlots(kind, display) {
  return displayedItems(display).length;
}

function applyDisplay(house, furniture, used) {
  if (used.kind === "trophy") furniture.leagueDisplay = { kind: "trophy", item: used.item };
  else if (used.kind === "banner") furniture.leagueDisplay = { kind: "banner", item: used.item, league: used.league };
  else furniture.leagueDisplay = { kind: "outfit", league: used.league, tier: used.tier, items: used.items };
  furniture.displayObjectId = displayLoc(furniture);
  refresh(house);
}

function consumeUsed(player, used) {
  if (used.kind === "outfit") takeItems(player, used.items);
  else player.getInventory().delete(used.item, 1);
}

function useItem(event) {
  const found = furnitureAt(event);
  if (!found) return false;
  const { house, furniture } = found;
  const kind = kindOf(furniture);
  if (!kind || !DISPLAY_KEYS.has(furniture.buildableKey)) return false;
  // A hammer or saw on the piece still opens the build menu.
  if ([ItemIdentifiers.HAMMER, ItemIdentifiers.IMCANDO_HAMMER, ItemIdentifiers.IMCANDO_HAMMER_OFF_HAND_, ItemIdentifiers.SAW].includes(event.itemId)) return false;
  event.handled = true;
  const player = event.player;
  if (!ownerOnly(player, house)) return true;
  const used = resolveUse(kind, event.itemId);
  if (!used) return player.sendMessage("You can't display that here."), true;
  if (used.kind === "outfit" && !carried(player, used.items)) {
    return player.sendMessage("You need every piece of that outfit to display it."), true;
  }
  const place = () => {
    if (used.kind === "outfit" && !carried(player, used.items)) {
      return player.sendMessage("You need every piece of that outfit to display it.");
    }
    if (used.kind !== "outfit" && !player.getInventory().contains(used.item)) return;
    const previous = furniture.leagueDisplay;
    if (previous) {
      const returning = displayedItems(previous);
      const taking = used.kind === "outfit" ? used.items.length : 1;
      if (player.getInventory().getFreeSlots() + taking < returning.length) {
        return player.sendMessage("You don't have enough inventory space.");
      }
    }
    player.performAnimation(new Animation(PICK_UP));
    placeSound(player, event);
    consumeUsed(player, used);
    if (previous) giveItems(player, displayedItems(previous));
    applyDisplay(house, furniture, used);
    showBox(player, setText(kind, used));
  };
  if (furniture.leagueDisplay) {
    showBox(player, alreadyText(kind, furniture.leagueDisplay));
    api.sendMultiChatboxPrompt(player, swapQuestion(kind), "Yes", place, "No", () => {});
    return true;
  }
  place();
  return true;
}

function takeDisplay(event, found) {
  const { house, furniture } = found;
  const kind = kindOf(furniture);
  const display = furniture.leagueDisplay;
  if (!kind || !display) return false;
  const player = event.player;
  if (!ownerOnly(player, house)) return true;
  const items = displayedItems(display);
  if (player.getInventory().getFreeSlots() < items.length) {
    const line = kind === "banner" ? "You need 1 free space in your inventory to remove the banner."
      : "You don't have enough inventory space.";
    return player.sendMessage(line), true;
  }
  player.performAnimation(new Animation(PICK_UP));
  player.getPacketSender().sendSoundEffect(TAKE_SOUND, 1, 0, 1);
  giveItems(player, items);
  delete furniture.leagueDisplay;
  delete furniture.displayObjectId;
  refresh(house);
  showBox(player, takeText(kind, display));
  return true;
}

function inspectDisplay(event, found) {
  const { furniture } = found;
  if (furniture.buildableKey === TRAILBLAZER_RUG) {
    showBox(event.player, TRAILBLAZER_INSPECT);
    return true;
  }
  const statue = STATUES[furniture.buildableKey];
  if (statue) {
    event.player.performAnimation(new Animation(statue.seq));
    event.player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, statue.item, statue.text)));
    return true;
  }
  const kind = kindOf(furniture);
  if (!kind) return false;
  event.player.performAnimation(new Animation(INSPECT));
  showBox(event.player, furniture.leagueDisplay ? filledInspect(kind, furniture.leagueDisplay) : emptyInspect(kind));
  return true;
}

function spinGlobe(event, { house, furniture }) {
  if (furniture.buildableKey !== "TRAILBLAZER_GLOBE") return false;
  for (const occupant of house.getPlayers()) occupant.getPacketSender().sendObjectAnimation(event.object, new Animation(GLOBE_SPIN));
  event.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, ...GLOBE_LINE)));
  return true;
}

function openTrophies(player) {
  api.emitCustomEvent("league:open-trophies", { player });
}

function openCase(event, found) {
  const { house, furniture } = found;
  if (!CASE_KEYS.has(furniture.buildableKey)) return false;
  const player = event.player;
  const openLoc = CASE_OPEN[furniture.buildableKey];
  if (furniture.displayObjectId === openLoc) {
    openTrophies(player);
    return true;
  }
  player.performAnimation(new Animation(OPEN_CASE));
  TaskManager.submit(new CountdownTask(house, 1, () => {
    if (house.isDestroyed()) return;
    furniture.displayObjectId = openLoc;
    house.redrawFurniture();
  }));
  TaskManager.submit(new CountdownTask(player, 2, () => {
    if (player.getPrivateArea() !== house || house.isDestroyed()) return;
    openTrophies(player);
  }));
  return true;
}

function closeCase(event, found) {
  const { house, furniture } = found;
  if (!CASE_KEYS.has(furniture.buildableKey) || furniture.displayObjectId !== CASE_OPEN[furniture.buildableKey]) return false;
  event.player.performAnimation(new Animation(CLOSE_CASE));
  TaskManager.submit(new CountdownTask(house, 1, () => {
    if (house.isDestroyed()) return;
    delete furniture.displayObjectId;
    house.redrawFurniture();
  }));
  return true;
}

function viewTrophies(event, found) {
  if (!CASE_KEYS.has(found.furniture.buildableKey)) return false;
  openTrophies(event.player);
  return true;
}

function useFurniture(event) {
  const found = furnitureAt(event);
  if (!found) return false;
  const option = String(clickOption(event)).toLowerCase();
  if (option === "inspect") return inspectDisplay(event, found);
  if (option === "remove-trophy" || option === "remove-banner" || option === "remove-outfit") return takeDisplay(event, found);
  if (option === "spin-globe") return spinGlobe(event, found);
  if (option === "open") return openCase(event, found);
  if (option === "close") return closeCase(event, found);
  if (option === "view-trophies") return viewTrophies(event, found);
  return false;
}

function onRoomRemoved({ player, room }) {
  returnDisplays(player, room);
}

function attachLeagueHall(pluginApi) {
  pluginApi.onCustomEvent("construction:room-removed", onRoomRemoved);
  pluginApi.onCustomEvent("league:trophy-held", (query) => {
    if (query?.player && holdsTrophy(query.player, query.item)) query.held = true;
  });
  pluginApi.onPlayerLogin(({ player }) => syncLogin(player));
}

Object.assign(module.exports, {
  attachLeagueHall, drawnLoc, isLoc, facing, locIds, useItem, useFurniture, onHouseEnter, syncLogin,
  holdsTrophy, roomRemovalProblem, furnitureRemovalProblem, TRAILBLAZER_LOCS, VARBITS,
});
