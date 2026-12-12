"use strict";

const { api, Animation, ChatType, Skill, ItemIdentifiers, World } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");
const ALTAR_BONUS = { OAK_ALTAR: 1, TEAK_ALTAR: 1.1, CLOTH_ALTAR: 1.25, MAHOGANY_ALTAR: 1.5, LIMESTONE_ALTAR: 1.75, MARBLE_ALTAR: 2, GILDED_ALTAR: 2.5 };
const BURNERS = new Set(["INCENSE_BURNER", "MAHOGANY_BURNER", "MARBLE_BURNER"]);
// The offering's message by burners lit: none as captured (rsprox 2850), one and two as on the
// Wiki's Gilded altar page and in rsprox 86 and 572.
const OFFERING_MESSAGES = [
  "The gods accept your offering.",
  "The gods are pleased with your offering.",
  "The gods are very pleased with your offering.",
];

// Chapel lamps: the torches and candlesticks need only a tinderbox and stay lit; the burners
// take one clean marrentill a time and burn out. No Firemaking experience either way (rsprox
// 2850: a 99 Firemaking player, no stat update). See docs/construction.md, "Chapel lamps".
const TORCHES = new Set(["WOODEN_TORCHES", "STEEL_TORCHES", "STEEL_CANDLESTICKS", "GOLD_CANDLESTICKS"]);
const TORCH_SOUND = 2596;
const BURNER_SOUND = 2066;

/** Light or Re-light (or a tinderbox or marrentill used) on a chapel torch, candlestick or burner. */
function lightHouseBurner(event) {
  const { player } = event;
  const house = player.getPrivateArea();
  if (!(Instance.isHouse(house))) return false;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const burner = BURNERS.has(furniture?.buildableKey);
  if (!burner && (!TORCHES.has(furniture?.buildableKey) || event.itemId === ItemIdentifiers.MARRENTILL)) return false;
  if (house.buildingMode) { player.sendMessage("You can't light that in building mode."); return true; }
  if (!burner && house.litBurners.has(furniture)) return false;
  const inventory = player.getInventory();
  if (!inventory.contains(ItemIdentifiers.TINDERBOX)) { player.sendMessage("You need a tinderbox to light the fire."); return true; }
  // Ours: the Wiki's level 30 for burners; not captured, nor which check comes first.
  const level = player.getSkillManager().getCurrentLevel(Skill.FIREMAKING);
  if (burner && level < 30) { player.sendMessage("You need Firemaking level 30 to light incense."); return true; }
  if (burner && !inventory.contains(ItemIdentifiers.MARRENTILL)) { player.sendMessage("Incense burners must be lit with Marrentill."); return true; }
  if (!player.getClickDelay().elapsedTime(1200)) return true;
  if (burner) {
    inventory.delete(ItemIdentifiers.MARRENTILL, 1);
    house.litBurners.set(furniture, World.getProcessCycle() + 200 + level + Math.floor(Math.random() * level));
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You burn some marrentill in the incense burner.");
  } else {
    house.litBurners.set(furniture, Infinity);
    player.sendMessage("You light the torch.");
  }
  player.performAnimation(new Animation(Ids.seq("human_light_torch")));
  player.getPacketSender().sendSound(burner ? BURNER_SOUND : TORCH_SOUND, 0, 0);
  player.getClickDelay().reset();
  house.redrawFurniture();
  return true;
}

const FIREPLACES = new Set(["CLAY_FIREPLACE", "STONE_FIREPLACE", "MARBLE_FIREPLACE"]);
const FIREPLACE_ANIMATION = Ids.seq("poh_fireplace_light");

function lightFireplace(event) {
  const {player} = event;
  const house = player.getPrivateArea();
  if (!Instance.isHouse(house)) return false;
  const furniture = house.getFurnitureAt(event.location,event.objectId,event.object?.getType() ?? 10);
  if (!FIREPLACES.has(furniture?.buildableKey) || house.litBurners.has(furniture)) return false;
  if (house.isBuildingFor?.(player) ?? house.buildingMode) {
    player.sendMessage("You can't light that in building mode.");
    return true;
  }
  const inventory = player.getInventory();
  if (!inventory.contains(ItemIdentifiers.TINDERBOX) || !inventory.contains(ItemIdentifiers.LOGS)) {
    player.sendMessage("You need logs and a tinderbox to light the fireplace.");
    return true;
  }
  // All three parlour fireplaces use one set of logs and award 80 Firemaking XP (OSRS Wiki).
  inventory.delete(ItemIdentifiers.LOGS,1);
  player.performAnimation(new Animation(FIREPLACE_ANIMATION));
  player.getPacketSender().sendSound(TORCH_SOUND,0,0);
  house.litBurners.set(furniture,Infinity);
  player.getSkillManager().addExperiences(Skill.FIREMAKING,80);
  house.redrawFurniture();
  return true;
}

function extinguishFireplaces(house) {
  const lit = [...house.litBurners.keys()].filter(furniture => FIREPLACES.has(furniture.buildableKey));
  if (lit.length === 0) return;
  for (const furniture of lit) house.litBurners.delete(furniture);
  house.redrawFurniture();
}

function expireHouseBurners(house, now = World.getProcessCycle()) {
  let changed = false;
  for (const [furniture, until] of house.litBurners) if (until <= now) {
    house.litBurners.delete(furniture);
    changed = true;
  }
  if (changed) house.redrawFurniture();
}

/** Burners lit in the altar's room, each adding 50% (Wiki: Chapel). */
function litBurners(house, location, altar) {
  const room = house.getRoom(house.getRoomPositionAt(location));
  const now = World.getProcessCycle();
  const burners = Object.values(room?.furnitureByLocation ?? {})
    .filter(value => BURNERS.has(value.buildableKey) && (house.litBurners.get(value) ?? 0) > now);
  return house.countLitBurners?.(altar, burners) ?? Math.min(2, burners.length);
}

/**
 * The house altar's part of each offering, asked again for every bone so a burner going out
 * mid-batch counts at once: the altar's bonus (Wiki: Chapel) plus 50% a lit burner, or null once
 * the player has left the house or the altar is gone.
 */
function houseBlessing(player, house, event) {
  return (bone) => {
    if (player.getPrivateArea() !== house) return null;
    const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
    const multiplier = furniture && ALTAR_BONUS[furniture.buildableKey];
    if (!multiplier) return null;
    const lit = litBurners(house, event.location, furniture);
    return { experience: bone.xp * (multiplier + lit * 0.5), message: OFFERING_MESSAGES[lit], burners: lit, site: furniture.buildableKey };
  };
}

/** Bones on a house altar: offered by BoneAltars' loop, as on the Chaos Temple's altar. */
function offerHouseBones(event) {
  const { player } = event;
  const house = player.getPrivateArea();
  if (!(Instance.isHouse(house))) return false;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  if (!furniture || !ALTAR_BONUS[furniture.buildableKey]) return false;
  const request = { player, object: event.object, itemId: event.itemId, altar: { blessing: houseBlessing(player, house, event) }, handled: false };
  api.emitCustomEvent("bone-altars:offer", request);
  return request.handled;
}

// Chapel instruments: Play on the windchimes, bells or organ in the musical space (rsprox.net
// rec 2849, rev 229, every click in building mode, which doesn't refuse it). The player plays
// their sequence; the windchimes and bells play their loc anim and a synth, the organ a 25.86 s
// jingle that each click restarts. No message, interface or delay. The synth is a plain
// synth_sound, so only the player who plays hears it; the loc anim is shown to everyone in the
// house, as the Jester's box is (not recorded with a guest). See docs/construction.md.
const INSTRUMENTS = {
  WINDCHIMES: { seq: Ids.seq("human_use_windchimes"), locSeq: Ids.seq("windchimes"), sound: 2225 },
  BELLS: { seq: Ids.seq("human_use_windchimes"), locSeq: Ids.seq("musical_bells"), sound: 932 },
  ORGAN: { seq: Ids.seq("human_use_chapel_organ"), jingle: 72 },
};

/** Play on a chapel windchimes, bells or organ. */
function playHouseInstrument(event) {
  const { player } = event;
  const house = player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return false;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const instrument = INSTRUMENTS[furniture?.buildableKey];
  if (!instrument) return false;
  player.performAnimation(new Animation(instrument.seq));
  if (instrument.locSeq != null) {
    const drawn = house.furnitureObjects.find(object => house.getFurnitureAt(
      { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() }, object.getId(), object.getType()) === furniture);
    if (drawn) for (const occupant of house.getPlayers()) occupant.getPacketSender().sendObjectAnimation(drawn, new Animation(instrument.locSeq));
  }
  if (instrument.sound != null) player.getPacketSender().sendSound(instrument.sound, 0, 0);
  if (instrument.jingle != null) player.getPacketSender().sendJingle(instrument.jingle);
  return true;
}

const isIncenseBurner = key => BURNERS.has(key);

Object.assign(module.exports, { isIncenseBurner, lightHouseBurner, lightFireplace, extinguishFireplaces, expireHouseBurners, offerHouseBones, playHouseInstrument });
