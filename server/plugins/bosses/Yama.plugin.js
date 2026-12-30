/**
 * Yama (https://oldschool.runescape.wiki/w/Yama), from plugins/bosses/data/yama.json, as captured
 * at the bottom of the Chasm of Fire: the Voice of Yama, Yama's Domain (an instance of the
 * player's own), Yama on his throne with his contract, the fight's three phases with the Judge
 * of Yama between them, the loot, and his contracts. Each part lives in ./yama/.
 * Solo-only in tsps, and gated on A Kingdom Divided. See docs/yama.md.
 */
const Common = require("./yama/Common.Yama");
const Domain = require("./yama/Domain.Yama");
const Voice = require("./yama/Voice.Yama");
const Throne = require("./yama/Throne.Yama");
const Fight = require("./yama/Fight.Yama");
const Flares = require("./yama/Flares.Yama");
const Hazards = require("./yama/Hazards.Yama");
const Hits = require("./yama/Hits.Yama");
const Contracts = require("./yama/Contracts.Yama");
const Sigils = require("./yama/Sigils.Yama");
const CombatAchievements = require("./yama/CombatAchievements.Yama");
const Judge = require("./yama/Judge.Yama");
const Lockbox = require("./yama/Lockbox.Yama");
const Dossier = require("./yama/Dossier.Yama");

const { startTranscript, loadTranscripts } = require("../quests/QuestRuntime");

/** Meat and anchovy pizzas jump "above" to the plain pizza's Yes/No steps; lend them those steps. */
function borrowPlainPizzaOptions(api, steps) {
  const plain = loadTranscripts(api)?.["Yama"]?.variants?.["using-items-on-yama-plain-pizza"];
  const plainChoice = plain?.find((step) => step.type === "choice");
  if (!plainChoice) return steps;
  const byText = new Map(plainChoice.options.map((option) => [option.text, option.steps]));
  return steps.map((step) => step.type !== "choice" ? step : {
    ...step,
    options: step.options.map((option) => byText.has(option.text) ? { ...option, steps: byText.get(option.text) } : option),
  });
}
const YAMA_BORROWED_SLUGS = new Set(["using-items-on-yama-meat-pizza", "using-items-on-yama-anchovy-pizza"]);

/** Pizzas shown to Yama on his throne, each to its transcript variant (Wiki: Transcript:Yama). */
const YAMA_PIZZA_VARIANTS = new Map([
  [2289, "using-items-on-yama-plain-pizza"], [2290, "using-items-on-yama-plain-pizza"],
  [2293, "using-items-on-yama-meat-pizza"], [2294, "using-items-on-yama-meat-pizza"],
  [2297, "using-items-on-yama-anchovy-pizza"], [2298, "using-items-on-yama-anchovy-pizza"],
  [2301, "using-items-on-yama-pineapple-pizza"], [2302, "using-items-on-yama-pineapple-pizza"],
  [2305, "using-items-on-yama-burnt-pizza"], [2306, "using-items-on-yama-burnt-pizza"],
]);
const YAMA_HALF_PIZZAS = new Set([2291, 2292, 2295, 2296, 2299, 2300, 2303, 2304]);
/** Full pizza -> the half he leaves you with, noted forms included. */
const YAMA_PIZZA_HALVES = new Map([
  [2289, 2291], [2290, 2292], [2293, 2295], [2294, 2296],
  [2297, 2299], [2298, 2300], [2301, 2303], [2302, 2304],
]);
const YAMA_NPC_IDS = new Set([14176, 14157]);

/**
 * Showing Yama a pizza: he eats half of a full one (Yes or forced No), incinerates a burnt
 * one, and scorns halves. The 100-noted-pizzas fight offer and the after-showing variants
 * are not wired.
 */
function attachYamaPizzas(api) {
  api.onItemOnNpc((event) => {
    const { player, itemId } = event;
    const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
    if (!player || event.handled || !YAMA_NPC_IDS.has(npcId)) return;
    const variant = YAMA_PIZZA_VARIANTS.get(itemId)
      ?? (YAMA_HALF_PIZZAS.has(itemId) ? "using-items-on-yama-any-half-pizza" : null);
    if (!variant) return;
    event.handled = startTranscript(api, player, npcId, "Yama", variant,
      YAMA_BORROWED_SLUGS.has(variant) ? (steps) => borrowPlainPizzaOptions(api, steps) : null, event.target ?? event.npc ?? null) !== false;
  });
  api.onCustomEvent("npc-dialogue:action", (event) => {
    if (!event?.player || !YAMA_NPC_IDS.has(event.npcId)) return;
    const inventory = event.player.getInventory();
    if (event.kind === "message" && event.text === "Yama begrudgingly takes the pizza and incinerates it.") {
      inventory.deleteNumber(inventory.getAmount(2305) > 0 ? 2305 : 2306, 1);
      return;
    }
    if (event.text !== "Yama eats half of the pizza.") return;
    for (const [full, half] of YAMA_PIZZA_HALVES) {
      if (inventory.getAmount(full) > 0) {
        inventory.deleteNumber(full, 1);
        inventory.adds(half, 1);
        return;
      }
    }
  });
}

function describeEncounters({ npcIds }) {
  npcIds.add(Common.data.npcs.yama);
  npcIds.add(Common.data.npcs.judge);
}

module.exports = {
  name: "Yama",
  description: "Yama at the bottom of the Chasm of Fire: the Voice of Yama, a solo instance, the three-phase fight with the Judge of Yama, the loot, and his contracts.",
  members: true,
  register(api) {
    Common.init(api);
    attachYamaPizzas(api);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Domain.attachDomain(api);
    Voice.attachVoice(api);
    Throne.attachThrone(api);
    Fight.attachFight(api);
    Flares.attachFlares(api);
    Hazards.attachHazards(api);
    Hits.attachHits(api);
    Contracts.attachContracts(api);
    Sigils.attachSigils(api);
    CombatAchievements.attachCombatAchievements(api);
    Judge.attachJudge(api);
    Lockbox.attachLockbox(api);
    Dossier.attachDossier(api);
    require("./yama/Commands.Yama")(api);
  },
};
