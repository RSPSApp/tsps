const { PlayerDeathTask } = require("../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const { ItemDefinition } = require("../../src/main/typescript/elvarg/game/definition/ItemDefinition");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");

const EMBLEM_ID_LIST = Object.freeze([
  12746, 12748, 12749, 12750, 12751, 12752, 12753, 12754, 12755, 12756,
]);
const EMBLEM_IDS = new Set(EMBLEM_ID_LIST);

const EMBLEM_TIER_1_ID = EMBLEM_ID_LIST[0];
const EMBLEM_TIER_2_ID = EMBLEM_ID_LIST[1];

function isEmblemItemId(itemId) {
  return Number.isInteger(itemId) && EMBLEM_IDS.has(itemId);
}

function resolveDowngradedEmblemId(itemId) {
  if (!isEmblemItemId(itemId) || itemId === EMBLEM_TIER_1_ID) {
    return null;
  }
  return itemId === EMBLEM_TIER_2_ID ? itemId - 2 : itemId - 1;
}

function toLocation(rawLocation, fallbackLocation) {
  if (rawLocation && typeof rawLocation.getX === "function") {
    return rawLocation;
  }
  if (
    rawLocation &&
    Number.isInteger(rawLocation.x) &&
    Number.isInteger(rawLocation.y)
  ) {
    return new Location(rawLocation.x, rawLocation.y, rawLocation.z ?? 0);
  }
  return fallbackLocation ?? null;
}

/**
 * `items:never-kept-on-death` { item, playerKill, neverKept }, for the Items Kept on Death screen: a PvM death destroys
 * every emblem, and a player's kill the first tier, which has none below it to drop.
 */
function answerNeverKept(query) {
  const itemId = query.item.getId();
  if (isEmblemItemId(itemId) && (!query.playerKill || resolveDowngradedEmblemId(itemId) === null)) query.neverKept = true;
}

/** `items:lost-to-pvp-killer` { item, lost }, for that screen: a player's kill takes the next tier down. */
function answerLostToPvpKiller(query) {
  if (resolveDowngradedEmblemId(query.item.getId()) !== null) query.lost = true;
}

module.exports = {
  name: "Emblems",
  description: "Mysterious emblems: they downgrade a tier when you die to a player and are dropped on the ground instead of kept.",
  register(api) {
    api.onShouldKeepItemOnDeath((event) => {
      const itemId = event.item?.getId?.();
      if (!isEmblemItemId(itemId)) {
        return;
      }
      event.keep = false;
    });

    api.onPlayerDeathItemDrop((event) => {
      const itemId = event.item?.getId?.();
      // A death that drops nothing (owners and developers) keeps the emblem through the default flow.
      if (!isEmblemItemId(itemId) || !event.shouldDropItems) {
        return;
      }

      // Prevent default death-drop flow for emblems; this plugin owns it.
      event.handled = true;

      const downgradedEmblemId = resolveDowngradedEmblemId(itemId);
      if (
        !event.killer ||
        !Number.isInteger(downgradedEmblemId)
      ) {
        return;
      }

      const dropLocation = toLocation(
        event.location,
        event.player?.getLocation?.()?.clone?.()
      );
      if (!dropLocation) {
        return;
      }

      PlayerDeathTask.dropLoot({ ...event, location: dropLocation }, new Item(downgradedEmblemId), { goesGlobal: false });

      const droppedName =
        ItemDefinition.forId(downgradedEmblemId)?.getName?.() ?? "Mysterious emblem";
      event.killer
        ?.getPacketSender?.()
        ?.sendMessage?.(
          `@red@${event.player?.getDisplayName?.() ?? "A player"} dropped a ${droppedName}!`
        );
    });

    api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);

    api.log("registered", { emblemCount: EMBLEM_IDS.size });
  },
};
