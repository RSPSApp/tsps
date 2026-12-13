/**
 * Romily Weaklax's pie errands (Wiki: Romily Weaklax, Transcript:Romily Weaklax), Cooks' Guild. "Do you need any
 * help?" gives an errand of 4 to 28 pies of a type the player's Cooking level can bake; "I've got those pies" hands
 * in what they carry (unnoted) and pays the Wiki's coins for each. The wording is NpcDialogues'; this answers its
 * conditions and fills [amount] and [pie type]. Ours: payment per delivery, and the first delivery completes the
 * Raging Echoes task. No rsprox recording was found.
 */
const ATTRIBUTE = "romily:errand";
const ROMILY = 6533;
const TASK = "make-a-pie-for-romily";
// [item, Cooking level, coins each] (Wiki, Rewards).
const PIES = [["REDBERRY_PIE", 10, 15], ["MEAT_PIE", 20, 18], ["MUD_PIE", 29, 67], ["APPLE_PIE", 30, 37], ["GARDEN_PIE", 34, 30],
  ["FISH_PIE", 47, 125], ["ADMIRAL_PIE", 70, 387], ["WILD_PIE", 85, 227], ["SUMMER_PIE", 95, 175]];
const MIN = 4, MAX = 28;
let core, emit;

const errand = (player) => player.getAttribute(ATTRIBUTE) ?? null;
const pieName = (row) => row[0].split("_").slice(0, -1).map((w) => w[0] + w.slice(1).toLowerCase()).join(" ");
const remaining = (e) => e.amount - e.given;
// Only as many pies as the coins can be paid into: a stack caps at 2,147,483,647.
const room = (player, e) => Math.floor((2147483647 - player.getInventory().getAmount(core.ItemIdentifiers.COINS)) / row(e)[2]);
const carried = (player, e) => Math.min(remaining(e), player.getInventory().getAmount(core.ItemIdentifiers[e.pie]), room(player, e));
const row = (e) => PIES.find((pie) => pie[0] === e.pie);
const fill = (text, e) => text.replace("[amount]", String(remaining(e))).replace("[pie type]", pieName(row(e)));

function condition({ player, npcId, text }) {
  if (npcId !== ROMILY) return null;
  const e = errand(player);
  switch (text) {
    case "When not on a pie-baking errand:": return !e;
    case "When on a pie-baking errand:": return !!e;
    case "Without the correct pies:": return !!e && carried(player, e) === 0;
    case "With some but not all correct pies:": return !!e && carried(player, e) > 0 && carried(player, e) < remaining(e);
    case "With all remaining pies:": return !!e && carried(player, e) === remaining(e);
    default: return null;
  }
}

function line(request) {
  const { player, npcId } = request;
  if (npcId !== ROMILY || typeof request.text !== "string") return;
  let e = errand(player);
  if (request.text.startsWith("Great, can you bake me")) {
    const level = player.getSkillManager().getMaxLevel(core.Skill.COOKING);
    const choices = PIES.filter((pie) => level >= pie[1]);
    if (!choices.length) return;
    e = { pie: choices[Math.floor(Math.random() * choices.length)][0], amount: MIN + Math.floor(Math.random() * (MAX - MIN + 1)), given: 0 };
    player.setAttribute(ATTRIBUTE, e);
  }
  if (!e) return;
  const handIn = request.text.startsWith("Thank you");
  if (handIn) {
    const n = carried(player, e);
    if (n <= 0) return;
    player.getInventory().deleteNumber(core.ItemIdentifiers[e.pie], n);
    player.getInventory().adds(core.ItemIdentifiers.COINS, n * row(e)[2]);
    e = { ...e, given: e.given + n };
    player.setAttribute(ATTRIBUTE, e.given >= e.amount ? null : e);
    emit("league:complete-task", { player, id: TASK });
    if (e.given >= e.amount) return;
  }
  request.text = fill(request.text, e);
}

module.exports = {
  name: "RomilyWeaklax",
  description: "Romily Weaklax's pie-baking errands in the Cooks' Guild.",
  members: true,
  register(api) {
    core = api.core;
    emit = api.emitCustomEvent.bind(api);
    api.persistAttribute(ATTRIBUTE, null);
    api.onNpcDialogueCondition(condition);
    api.onCustomEvent("npc-dialogue:line", line);
  },
  _test: { PIES },
};
