"use strict";

/**
 * The Wise Old Man's item tasks (Wiki: Wise Old Man tasks, Transcript:Wise Old Man): "Is there anything I
 * can do for you?" on a members world gives 3-15 of one item to bring (in any number of batches, never
 * banknotes), and the next Talk-to hands over the reward. Data: ../data/wise-old-man-tasks.json. No recording
 * exists for the exchange. Attached by ../WiseOldMan.plugin.js.
 * shortcut: letters and the thing under the bed are not done; gem and seed weights beyond the Wiki's are ours.
 */
const data = require("../data/wise-old-man-tasks.json");

const NAME = "Wise Old Man";
const TASK_ATTRIBUTE = "wise-old-man:task";
const MAX_STACK = 2147483647;
const DONE_EVENT = "wise-old-man:task-completed";
const ASK = new Set(["Is there anything I can do for you?", "What did you ask me to do?"]);
const FREE_WORLD = "Thanks, but I don't have anything I need doing right now.";
const INTRO = "I'm sure I can think of a few little jobs. This won't be a quest, mind you, just a little favour...";
const HELLO = (player) => `Greetings, ${player.getUsername()}.`;
// Wiki, Rewards: Prayer 43.75% (from level 3), gems 6.25%, runes, herbs and seeds 12.5% each, coins the rest.
const REWARDS = [["prayer", 7 / 16], ["gems", 1 / 16], ["runes", 2 / 16], ["herbs", 2 / 16], ["seeds", 2 / 16], ["coins", 2 / 16]];
const PRAYER_XP = { easy: [185, 215], hard: [370, 430] };
const COINS = { easy: [185, 215], hard: [990, 1020] };
// Wiki sets: 1 chaos, 1 nature, 1 law, 1 fire, 2 mind, 2 body, 2 earth, 2 water, 3 air; up to 10 sets easy, 25 hard.
const RUNES = [["Air rune", 3], ["Water rune", 2], ["Earth rune", 2], ["Body rune", 2], ["Mind rune", 2], ["Fire rune", 1], ["Law rune", 1], ["Nature rune", 1], ["Chaos rune", 1]];
const HERBS = ["Grimy guam leaf", "Grimy marrentill", "Grimy tarromin", "Grimy ranarr weed", "Grimy harralander"];
// Red topaz is 2/25 (Mod Ash); ours: the split of the rest beyond diamond being rare (the other five weigh 25, diamond 5: 130).
const GEMS = [["Uncut sapphire", 25], ["Uncut opal", 25], ["Uncut red topaz", 130 * 2 / 23], ["Uncut emerald", 25], ["Uncut ruby", 25], ["Uncut jade", 25], ["Uncut diamond", 5]];
// ours: common 4 : uncommon 1 : rare 0.25 from the Wiki's rarities; amounts are the Wiki's.
const SEEDS = [["Potato seed", 9, 4], ["Onion seed", 6, 4], ["Tomato seed", 4, 4], ["Cabbage seed", 3, 4], ["Marigold seed", 2, 4],
  ["Yanillian seed", 6, 1], ["Cactus seed", 1, 1], ["Cadavaberry seed", 1, 1], ["Hammerstone seed", 9, 1], ["Jangerberry seed", 1, 1],
  ["Barley seed", 13, 1], ["Nasturtium seed", 1, 1], ["Strawberry seed", 1, 1], ["Jute seed", 9, 1], ["Woad seed", 1, 1], ["Guam seed", 1, 1], ["Marrentill seed", 1, 1], ["Tarromin seed", 1, 1],
  ["Toadflax seed", 1, 1], ["Harralander seed", 1, 1], ["Watermelon seed", 2, 1], ["Rosemary seed", 1, 1], ["Krandorian seed", 4, 1],
  ["Redberry seed", 1, 1], ["Dwellberry seed", 1, 1], ["Asgarnian seed", 7, 1], ["Sweetcorn seed", 2, 1], ["Whiteberry seed", 1, 1],
  ["Wildblood seed", 3, 1], ["Limpwurt seed", 1, 0.25], ["Snape grass seed", 1, 0.25]];
// The Wiki's fixed amounts (not 1 to n).
const FIXED_SEEDS = new Set(["Watermelon seed", "Sweetcorn seed", "Wildblood seed"]);

let api;
let core;

const roll = (low, high, random = Math.random) => low + Math.floor(random() * (high - low + 1));
const pick = (list, weight = () => 1, random = Math.random) => {
  let at = random() * list.reduce((sum, each) => sum + weight(each), 0);
  return list.find((each) => (at -= weight(each)) < 0) ?? list.at(-1);
};
const itemId = (name) => {
  const id = core.ItemIdentifiers[name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")];
  return Number.isInteger(id) ? id : -1;
};

function parse(player) {
  const [key, count, given] = String(player.getAttribute(TASK_ATTRIBUTE) ?? "").split("|");
  const task = data.tasks.find((each) => each.key === key);
  return task ? { task, count: Number(count), given: Number(given) } : null;
}
const save = (player, state) => player.setAttribute(TASK_ATTRIBUTE, state ? `${state.task.key}|${state.count}|${state.given}` : "");
const wording = (state) => state.task.line.replace("[#]", String(state.count - state.given));

function say(player, npc, lines) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ItemStatementDialogue } = core;
  const chain = new DialogueChainBuilder();
  let index = 0;
  for (const [who, text, item] of lines) {
    if (who === "npc") chain.add(new NpcDialogue(index++, npc, text));
    else if (who === "player") chain.add(new PlayerDialogue(index++, text));
    else chain.add(new ItemStatementDialogue(index++, item, text));
  }
  player.getDialogueManager().startDialogues(chain);
}
/** Whether the player has the skill (and quest) for the task: he never asks for what they can't make. */
function eligible(player, task) {
  if (task.skill && player.getSkillManager().getMaxLevel(core.Skill[task.skill[0]]) < task.skill[1]) return false;
  if (!task.quest) return true;
  const request = { player, key: task.quest, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** A new job: one of the tasks the player can do, equal weights, 3-15 of it. */
function assign(player, npc, asked) {
  const task = pick(data.tasks.filter((each) => eligible(player, each)));
  const state = { task, count: roll(3, 15), given: 0 };
  save(player, state);
  tellTask(player, npc, state, asked, INTRO);
}

function tellTask(player, npc, state, asked, lead) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, OptionDialogue } = core;
  const chain = new DialogueChainBuilder();
  let index = 0;
  chain.add(new PlayerDialogue(index++, asked));
  if (lead) chain.add(new NpcDialogue(index++, npc, lead));
  chain.add(new NpcDialogue(index++, npc, wording(state)));
  if (state.task.hint) {
    chain.add(new OptionDialogue(index, { executeOption: (option) => {
      if (Number(option) !== 1) return void player.getPacketSender().sendInterfaceRemoval();
      say(player, npc, [["player", "Where can I get that?"], ["npc", state.task.hint], ["player", "Right, I'll see you later."]]);
    } }, "Where can I get that?", "Right, I'll see you later.").setTitle("What would you like to say?"));
  }
  player.getDialogueManager().startDialogues(chain);
}

function ask(event) {
  const { player, option, npcId } = event;
  if (event.definition?.getName?.() !== NAME || !ASK.has(option)) return;
  event.end = true;
  if (!core.WorldDefinition.isMembersWorld()) return void say(player, npcId, [["player", option], ["npc", FREE_WORLD]]);
  const state = parse(player);
  if (!state) return void assign(player, npcId, option);
  tellTask(player, npcId, state, option); // the menu already greeted
}

/** What the player holds of the task's item: the real thing, and whether only banknotes. */
function held(player, task) {
  const inventory = player.getInventory();
  const real = task.items.reduce((sum, id) => sum + inventory.getAmount(id), 0);
  const noted = task.items.reduce((sum, id) => sum + (core.ItemDefinition.forId(id).getNoteId() > 0 ? inventory.getAmount(core.ItemDefinition.forId(id).getNoteId()) : 0), 0);
  return { real, noted };
}

function take(player, task, amount) {
  const inventory = player.getInventory();
  let left = amount;
  for (const id of task.items) {
    const used = Math.min(left, inventory.getAmount(id));
    if (used > 0) inventory.deleteNumber(id, used);
    left -= used;
  }
}

/** Slots the delivery frees: each unstackable item, or the stack when it all goes. */
function freed(player, task, amount) {
  const id = task.items.find((each) => player.getInventory().getAmount(each) > 0) ?? task.items[0];
  return core.ItemDefinition.forId(id).isStackable() ? (player.getInventory().getAmount(id) <= amount ? 1 : 0) : amount;
}

function talk(event) {
  const { player, npcId } = event;
  if (event.handled || event.definition?.getName?.() !== NAME || event.clickType !== 1) return;
  if (!core.WorldDefinition.isMembersWorld()) return;
  const state = parse(player);
  if (!state) return;
  const { real, noted } = held(player, state.task);
  if (real <= 0 && noted <= 0) return;
  event.handled = true;
  const reply = (...lines) => say(player, npcId, [["npc", HELLO(player)], ...lines]);
  if (real <= 0) return void reply(["player", "Here, I've got the items you wanted."], ["npc", "Those are banknotes! I can't use those!"]);
  const owed = state.count - state.given;
  if (real < owed) {
    take(player, state.task, real);
    save(player, { ...state, given: state.given + real });
    return void reply(["player", "I've got some of the stuff you wanted."], ["npc", "Ahh, you are very kind."], ["player", "I'll come back when I've got the rest."]);
  }
  // Rolled before anything is taken: a reward that wouldn't fit keeps the task.
  const reward = rollReward(player, state.task.hard ? "hard" : "easy");
  if (player.getInventory().getFreeSlots() + freed(player, state.task, owed) < 1 || !reward.fits()) {
    return void reply(["player", "I've got all the stuff you asked me to fetch."],
      ["npc", "I'd give you a reward, but you don't seem to have any space for it. Come back when you do."]);
  }
  take(player, state.task, owed);
  save(player, null);
  reward.grant();
  reply(["player", "I've got all the stuff you asked me to fetch."], ...reward.lines);
  api.emitCustomEvent(DONE_EVENT, { player, hard: state.task.hard });
}

/** One reward, Wiki tables; the lines are the transcript's. */
function rollReward(player, tier, random = Math.random) {
  const prayer = player.getSkillManager().getMaxLevel(core.Skill.PRAYER) >= 3;
  const table = prayer ? REWARDS : REWARDS.map(([kind, weight]) => [kind, kind === "prayer" ? 0 : kind === "coins" ? 9 / 16 : weight]);
  const [kind] = pick(table, ([, weight]) => weight, random);
  const item = (id, amount, lines, noted = false) => {
    const note = noted ? core.ItemDefinition.forId(id).getNoteId() : -1;
    const target = note > 0 ? note : id;
    return {
      lines,
      fits: () => player.getInventory().getAmount(target) + amount <= MAX_STACK,
      grant: () => player.getInventory().add(new core.Item(target, amount), true),
    };
  };
  const thanks = (what) => ["npc", `Thank you, thank you! Please take ${what} as a sign of my gratitude.`];
  switch (kind) {
    case "prayer": {
      const xp = roll(...PRAYER_XP[tier], random);
      return {
        lines: [["npc", "Thank you, thank you! In thanks, I shall bestow on you a simple blessing."]],
        fits: () => true,
        grant: () => {
          player.getSkillManager().addExperience(core.Skill.PRAYER, xp);
          // ours: the box has no item picture to show, so the line goes to chat.
          player.sendMessage("The Wise Old Man blesses you. You gain some Prayer xp.");
        },
      };
    }
    case "gems": {
      const [name] = pick(GEMS, ([, weight]) => weight, random);
      const end = ["Uncut emerald", "Uncut ruby", "Uncut diamond"].includes(name) ? "!" : ".";
      return item(itemId(name), 1, [thanks("this gem"), ["item", `The Wise Old Man gives you an ${name}${end}`, itemId(name)]]);
    }
    case "runes": {
      const sets = roll(1, tier === "hard" ? 25 : 10, random);
      const [name, per] = pick(RUNES, () => 1, random);
      return item(itemId(name), sets * per, [["item", "The Wise Old Man gives you some runes.", itemId(name)], thanks("these runes")]);
    }
    case "herbs": {
      const name = pick(HERBS, () => 1, random);
      return item(itemId(name), roll(1, tier === "hard" ? 10 : 3, random),
        [["item", "The Wise Old Man gives you some backnotes that can be exchanged for herbs.", itemId(name)], thanks("these herbs")], true);
    }
    case "seeds": {
      const [name, most] = pick(SEEDS, ([, , weight]) => weight, random);
      return item(itemId(name), FIXED_SEEDS.has(name) ? most : roll(1, most, random),
        [["item", "The Wise Old Man gives you some seeds.", itemId(name)], thanks("these seeds")]);
    }
    default: {
      const coins = core.ItemIdentifiers.COINS;
      return item(coins, roll(...COINS[tier], random), [["item", "The Wise Old Man gives you some coins.", coins], thanks("this money")]);
    }
  }
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(TASK_ATTRIBUTE, "");
  api.onCustomEvent("npc-dialogue:choice", ask);
  api.onBeforeNpcInteraction(talk);
}

module.exports = { attach, rollReward, parse, eligible, data };
