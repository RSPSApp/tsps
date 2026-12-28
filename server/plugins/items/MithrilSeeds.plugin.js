"use strict";

const { places: PLACES } = require("./data/mithril-seed-places.json");

const FLOWER_LIFETIME_TICKS = 499;
const PLANT_MESSAGE = "You open the small mithril case.<br>You drop a seed by your feet.";
/** The Wiki's words (Pete Kayer's Challenges, change of 14 October 2026) for a tile that has flowers already. */
const FLOWERS_HERE_MESSAGE = "You can't plant seeds here.";
/** rsprox.net 1604, ticks 339 and 341, on a clipped floor decoration. Ours: also with an NPC on the tile. */
const REFUSED_MESSAGE = "You can't plant your flowers here.";
const PICK_MESSAGE = "Your inventory is too full to hold any more.";
const APPRECIATE_MESSAGE = "Sometimes it's nice to just appreciate some pretty flowers.";
const PICK_ANIMATION_ID = 827;
const FLOOR_DECORATION = 22;
const DIRECTIONS = [
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: 1 },
];
const REWARDS = [
  ["MIXED_FLOWERS", 150],
  ["RED_FLOWERS", 150],
  ["YELLOW_FLOWERS", 150],
  ["BLUE_FLOWERS", 150],
  ["ORANGE_FLOWERS", 150],
  ["PURPLE_FLOWERS", 148],
  ["ASSORTED_FLOWERS", 100],
  ["BLACK_FLOWERS", 2],
  ["WHITE_FLOWERS", 1],
];

let core;
const flowers = new WeakMap();

function removeFlower(object) {
  const state = flowers.get(object);
  if (!state?.active) return;
  state.active = false;
  flowers.delete(object);
  core.ObjectManager.deregister(object, true);
}

function expiryTask(object) {
  return new (class MithrilSeedFlowerExpiryTask extends core.Task {
    constructor() {
      super(FLOWER_LIFETIME_TICKS);
    }

    execute() {
      this.stop();
      removeFlower(object);
    }
  })();
}

function rollReward() {
  let roll = Math.floor(Math.random() * 1001);
  for (const [key, weight] of REWARDS) {
    if (roll < weight) return core.ItemIdentifiers[key];
    roll -= weight;
  }
  return core.ItemIdentifiers.WHITE_FLOWERS;
}

function chooseFlowers(player, object, option) {
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();

  const state = flowers.get(object);
  if (!state?.active || state.owner !== player || !state.choiceOpen) return;
  // Flowers in a private area are for a player who is in it.
  if (object.getPrivateArea() !== player.getPrivateArea()) return;
  if (Number(option) !== 1) {
    state.choiceOpen = false;
    return;
  }
  if (!state.canPick) {
    state.choiceOpen = false;
    player.sendMessage(APPRECIATE_MESSAGE);
    return;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage(PICK_MESSAGE);
    openFlowerChoice(player, object);
    return;
  }

  state.choiceOpen = false;
  player.performAnimation(new core.Animation(PICK_ANIMATION_ID));
  player.getInventory().adds(rollReward(), 1);
  removeFlower(object);
}

function openFlowerChoice(player, object) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.OptionDialogue(0, {
      executeOption(option) {
        chooseFlowers(player, object, option);
      },
    }, flowers.get(object).canPick ? "Pick the flowers." : "Appreciate the flowers.", "Leave the flowers.")
      .setTitle("Select an option"),
  ));
}

function pickMithrilFlowers({ player, object }) {
  if (object?.getId?.() !== core.ObjectIdentifiers.FLOWERS_12 || !flowers.has(object)) return false;
  // Mithril flowers can only be picked through the planter's one-time dialogue choice.
  return true;
}

/**
 * Plain floor decoration, which a fire can be lit on as well (Logs.Firemaking.js). It covers the whole floor of Pete
 * Kayer's 1v1 Arena, where the Wiki has players plant seeds.
 */
const isFloor = (object) => object.getType() === FLOOR_DECORATION && object.getDefinition()?.isClippedDecoration() !== true;

/** "mithril-seeds:npc-on-tile" { player, npc, allow }: content sets `allow` where an NPC on the player's tile is no hindrance. */
function npcInTheWay(player, tile) {
  return player.getLocalNpcs().some((npc) => {
    if (!npc?.getLocation?.().equals(tile)) return false;
    const planting = { player, npc, allow: false };
    core.PluginManager.emitCustomEvent("mithril-seeds:npc-on-tile", planting);
    return !planting.allow;
  });
}

/** The place `tile` is in where no seed takes whatever is on it (data/mithril-seed-places.json), if any. */
function placeOf(player, tile) {
  const [x, y, area] = [tile.getX(), tile.getY(), player.getPrivateArea()?.getName?.()];
  return PLACES.find(({ areas, boxes, plane }) => areas?.includes(area) || (plane === tile.getZ()
    && boxes?.some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY)));
}

/** What the player is told where no seed takes, or null where one does. */
function refusal(player, tile) {
  const place = placeOf(player, tile);
  if (place) return place.refusal ?? REFUSED_MESSAGE;
  const privateArea = player.getPrivateArea();
  const placed = core.ObjectManager.objectsAt(tile).filter((object) => object.getPrivateArea() === privateArea);
  if (placed.some((object) => object.getId() === core.ObjectIdentifiers.FLOWERS_12)) return FLOWERS_HERE_MESSAGE;
  const scenery = core.MapObjects.getObjectsAt(tile, privateArea).some((object) => !isFloor(object));
  return placed.length > 0 || scenery || npcInTheWay(player, tile) ? REFUSED_MESSAGE : null;
}

function plant(api, { player, item, itemId, slot }) {
  const inventory = player.getInventory();
  const seed = inventory.getItems()[slot];
  if (!seed || seed !== item || seed.getId() !== itemId || seed.getAmount() <= 0) return false;

  // "mithril-seeds:can-plant" { player, refusal, canPick }: a place where none can be planted says so with its own line,
  // and one where they can't be picked has the menu without it (rsprox 1604 t191, t199).
  const request = { player, refusal: null, canPick: true };
  api.emitCustomEvent("mithril-seeds:can-plant", request);
  if (request.refusal) {
    player.sendMessage(request.refusal);
    return true;
  }

  const plantedAt = player.getLocation().clone();
  const refused = refusal(player, plantedAt);
  if (refused) {
    player.sendMessage(refused);
    return true;
  }

  const movement = player.getMovementQueue();
  movement.reset();
  const flower = new core.GameObject(
    core.ObjectIdentifiers.FLOWERS_12,
    plantedAt.clone(),
    10,
    0,
    player.getPrivateArea(),
  );

  inventory.deleteNumber(seed.getId(), 1);
  player.getSkillManager().stopSkillable();
  core.ObjectManager.register(flower, true);
  flowers.set(flower, { owner: player, active: true, choiceOpen: true, canPick: request.canPick });
  core.TaskManager.submit(expiryTask(flower));

  for (const direction of DIRECTIONS) {
    if (movement.walkStepIgnoringFreeze(direction.x, direction.y)) break;
  }
  player.setPositionToFace(plantedAt);
  player.sendMessage(PLANT_MESSAGE);
  openFlowerChoice(player, flower);
  return true;
}

module.exports = {
  name: "MithrilSeeds",
  description: "Lets players plant mithril seeds to grow random flowers that can be picked, and removes the flower after a short time.",
  members: true,
  register(api) {
    core = api.core;
    api.onItemAction("Mithril seeds", { Plant: plant.bind(null, api) });
    api.onObjectInteraction("Flowers", { Pick: pickMithrilFlowers });
  },
};
