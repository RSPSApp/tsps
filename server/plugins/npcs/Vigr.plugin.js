/**
 * Vigr in the dwarven workings south of Keldagrim: his furnace, fireplace and sink are
 * Red Axe property (his until Forgettable Tale is started, then his own), and he stops
 * a player using any of them (Wiki transcripts).
 */
const { startTranscript, getRegisteredQuests } = require("../quests/QuestRuntime");

const VIGR = 2356;
const FURNACE = { id: 6189, x: 2873, y: 10211, z: 0 };
const FIREPLACE = { id: 6095, x: 2871, y: 10212, z: 0 };
const SINK = { id: 6151, x: 2871, y: 10210, z: 0 };
const SMELT_VARIANT = "standard-dialogue-when-using-the-smelt-option-on-the-nearby-furnace";
const FURNACE_VARIANT = "standard-dialogue-when-using-an-item-on-the-nearby-furnace";
const FIREPLACE_VARIANT = "standard-dialogue-when-using-an-item-on-the-nearby-fireplace";
const SINK_VARIANT = "standard-dialogue-when-using-an-item-on-the-nearby-sink";

let api = null;

const atFixture = (object, fixture) => {
  const at = object?.getLocation?.();
  return object?.getId?.() === fixture.id && at?.getX() === fixture.x && at?.getY() === fixture.y && at?.getZ() === fixture.z;
};

function warn(player, variant) {
  startTranscript(api, player, VIGR, "Vigr", variant, null, null);
}

function useOnFixture(event) {
  const variant = atFixture(event.object, FURNACE) ? FURNACE_VARIANT
    : atFixture(event.object, FIREPLACE) ? FIREPLACE_VARIANT
      : atFixture(event.object, SINK) ? SINK_VARIANT : null;
  if (!variant) return;
  event.handled = true;
  warn(event.player, variant);
}

function smeltAtHisFurnace(event) {
  const option = String(event.option ?? "").toLowerCase();
  if (!atFixture(event.object, FURNACE) || (option !== "smelt" && option !== "use")) return;
  event.handled = true;
  warn(event.player, SMELT_VARIANT);
}

function started(player) {
  const quest = getRegisteredQuests().findLast((entry) => entry.key === "forgettable_tale");
  return (quest?.getStage?.(player) ?? 0) >= 1;
}

function answerCondition({ player, text }) {
  if (text === "Before starting Forgettable Tale...:") return !started(player);
  if (text === "After starting Forgettable Tale...:") return started(player);
  return null;
}

module.exports = {
  name: "Vigr",
  description: "Vigr stops players using his furnace, fireplace and sink.",
  register(pluginApi) {
    api = pluginApi;
    api.onBeforeObjectInteraction(smeltAtHisFurnace);
    api.onItemOnObject(useOnFixture, { before: true, noted: false });
    api.onNpcDialogueCondition(answerCondition);
  },
};
