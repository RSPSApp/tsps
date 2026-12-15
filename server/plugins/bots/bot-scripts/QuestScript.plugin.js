"use strict";

// Bot script: play a quest through the player SDK. Buys what the quest needs at the Grand Exchange,
// walks to each person, talks and chooses the answers a player would, kills and picks up what the
// quest asks for, and stops when the game says the quest is complete (quests/Quests.BotScripts.js).

const { QUESTS, chooseOption } = require("./quests/Quests.BotScripts");
const Ge = require("./ge/Ge.BotScripts");
const { withHidden } = require("../../player-sdk/Reads.PlayerSdk");

const strip = (text) => String(text ?? "").replace(/<[^>]*>/g, "");
const MAX_ROUNDS = 4;

/** The quest log says it is complete (the quest plugin answers `quest:is-complete`), else the game said so in chat. */
function completed(sdk, quest) {
  const S = withHidden(sdk);
  if (S?.ask) {
    const answer = S.ask("quest:is-complete", { player: S.self(), name: quest.name });
    if (answer?.complete !== undefined) return answer.complete === true;
  }
  return sdk.getChat({ types: ["game"], limit: 60 }).some((line) => {
    const text = strip(line.text).toLowerCase();
    return text.includes("completed a quest") && text.includes(quest.name.toLowerCase());
  });
}

/** Talk to an NPC and answer its dialogue until it is over. */
async function talk({ sdk, actions, log }, step) {
  await actions.walkTo(step.at[0], step.at[1], 4, { z: step.at[2] });
  const talked = await actions.talkTo(new RegExp(step.npc, "i"));
  if (!talked.success) {
    log(`Could not talk to ${step.npc}: ${talked.message}`);
    return false;
  }
  for (let turn = 0; turn < 60; turn += 1) {
    const dialog = sdk.getDialog();
    if (!dialog) return true;
    if (dialog.options?.length) {
      const index = chooseOption(dialog.options.map((option) => option.text ?? option), step.prefer);
      sdk.sendClickDialog(index < 0 ? 0 : index);
    } else {
      sdk.sendContinueDialog();
    }
    await sdk.waitForTicks(2);
  }
  await actions.dismissBlockingUI();
  return true;
}

async function kill(ctx, step) {
  const { sdk, actions } = ctx;
  await actions.walkTo(step.at[0], step.at[1], 6, { z: step.at[2] });
  const wanted = new RegExp(step.npcs, "i");
  for (let tries = 0; tries < 40 && !sdk.findInventoryItem(new RegExp(step.pickup, "i")); tries += 1) {
    const loot = sdk.findGroundItem(new RegExp(step.pickup, "i"), { radius: 8 });
    if (loot) {
      await actions.pickupItem(loot);
      continue;
    }
    if (sdk.getPlayer().inCombat) {
      await sdk.waitForTicks(3);
      continue;
    }
    const target = sdk.getNearbyNpcs({ radius: 12 }).filter((npc) => wanted.test(npc.name) && (npc.options ?? []).includes("Attack")).sort((a, b) => a.distance - b.distance)[0];
    if (target) await actions.attack(target);
    else await sdk.waitForTicks(5);
  }
  return !!sdk.findInventoryItem(new RegExp(step.pickup, "i"));
}

async function useObject({ actions }, step) {
  await actions.walkTo(step.at[0], step.at[1], 3, { z: step.at[2] });
  return (await actions.interactLoc(new RegExp(step.object, "i"), step.option)).success;
}

async function doStep(ctx, step) {
  if (step.type === "buy") return Ge.buy(ctx, step.items);
  if (step.type === "talk") return talk(ctx, step);
  if (step.type === "kill") return kill(ctx, step);
  if (step.type === "object") return useObject(ctx, step);
  return false;
}

async function run(ctx) {
  const { sdk, params, log } = ctx;
  const quest = QUESTS[params.quest];
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    for (const step of quest.steps) {
      if (completed(sdk, quest)) return "stop";
      if (!(await doStep(ctx, step))) log(`${quest.name}: a ${step.type} step did not finish; carrying on`);
    }
    if (completed(sdk, quest)) {
      log(`${quest.name} is complete`);
      return "stop";
    }
  }
  log(`${quest.name} is not complete after ${MAX_ROUNDS} rounds`);
  return "stop";
}

const quest = {
  id: "quest",
  name: "Quest",
  description:
    "Plays one quest as a player does: buys what it needs at the Grand Exchange, talks to the people in order, " +
    "fights and picks up what is asked, and stops when the game says the quest is complete.",
  params: {
    quest: { type: "choice", label: "Quest", choices: Object.keys(QUESTS), default: "cooks_assistant" },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "QuestScript",
  description: "Bot script: free-to-play quests played through the player SDK.",
  script: quest,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(quest));
  },
};
