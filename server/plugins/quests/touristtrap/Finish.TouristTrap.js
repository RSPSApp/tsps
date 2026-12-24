"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");

/**
 * Irena at the Shantay Pass: how the quest starts, and Ana's return and the two skills that end it.
 *
 * Recorded (rsprox.com c4d5249a, rev 243): the start at ticks 14484-14534 and the end at 17339-17397. Ana's barrel is
 * taken and she stands at the pass, the key comes with stage 27, each skill has a stage of its own (28, 29) and the
 * last line of Irena's completes the quest. A player who walked off from that line clicked Irena again and had the scroll
 * a tick later, with nothing more said (8292afa5, ticks 7078-7081). In one of the four recordings of the end (294bc829,
 * tick 1115) the quest completes with the second choice and the last line follows; why is unknown, and not done here.
 */
const IRENA_NPC_IDS = new Set([4640, 4641, 6233, 6234]);
/** Irena once Ana is back, and the parent the map spawns her as. */
const HAPPY_IRENA_NPC_ID = 4641;
const HAPPY_IRENA_PARENT_ID = 6234;
const ANA_NPC_ID = 4629;
const NEAR_IRENA = 15;

const START_VARIANT = "starting-off";
const RETURN_VARIANT = "finishing-up-talking-to-irena-while-holding-ana-in-a-barrel";
const KEY_FIRST_VARIANT = "finishing-up-talking-to-irena-before-getting-the-wrought-iron-key";
const FIRST_SKILL_VARIANT = "finishing-up-talking-to-irena-after-rescuing-ana";
const SECOND_SKILL_VARIANT = "finishing-up-talking-to-irena-after-choosing-the-first-skill";
const SKILL_VARIANTS = new Set([RETURN_VARIANT, FIRST_SKILL_VARIANT, SECOND_SKILL_VARIANT]);

const START_LINE = "Do you have any ideas on where she may have gone?";
const SHOWS_ANA = /^-- You show Irena the barrel with Ana in it\. --/;
const ANA_THANKS = /^Great! Thanks for getting me out of that mine!/;
const IRENA_THANKS = /^Thank you very much for returning my daughter to me\./;
const NEXT_SKILL_LINE = "Okay, now choose your second skill.";
const ALL_SKILLS_LINE = "Okay, that's all the skills I can teach you!";
const HI_ANA = "Hi Ana!";
const ANA_WAVES = "Ana spots Irena and waves...";

const UPSET_MESSAGE = "7T-0nK";
const KEY_MESSAGE = "hY0BOS";
const COMPLETE_ACTION = "ByiIGp";

const ANA_APPEARS_TICKS = 1;
const ANA_LEAVES_TICKS = 2;
const NEXT_LINE_TICKS = 2;
const REWARD_XP = 4650;

/** Ana is out of her barrel at the pass and has not given the key yet. */
const ANA_FREED_ATTRIBUTE = "the-tourist-trap:ana-freed";

function createFinish(api, { startTranscript, stageOf, advance, giveReward, refresh, complete }) {
  const { core } = api;
  const { ItemIdentifiers: Item, Skill, World } = core;
  const REWARD_SKILLS = new Map([
    ["fletching", Skill.FLETCHING], ["agility", Skill.AGILITY], ["smithing", Skill.SMITHING], ["thieving", Skill.THIEVING],
  ]);

  const holdsAna = (player) => player.getInventory().getAmount(Item.ANA_IN_A_BARREL) > 0;
  const anaFreed = (player) => player.getAttribute(ANA_FREED_ATTRIBUTE) === true;
  const inTalk = (event, variant = RETURN_VARIANT) => event.playing?.page === PAGE && event.playing.variant === variant;
  /** The return's talk from the first line `from` matches. */
  const talkFrom = (player, npcId, from) => startTranscript(api, player, npcId, PAGE, RETURN_VARIANT,
    (steps) => steps.slice(steps.findIndex(({ text }) => (from instanceof RegExp ? from.test(text) : text === from))));

  /** The chat closes, `steps` play, and the talk goes on from the line `from` matches. */
  function pauseThen(player, steps, npcId, from, options) {
    player.getPacketSender().sendInterfaceRemoval();
    if (ObstacleRunner.isBusy(player)) return;
    ObstacleRunner.run({ player }, steps, {
      ...options, onFinish: (completed) => { if (completed) talkFrom(player, npcId, from); },
    });
  }

  function irenaVariant(player) {
    const stage = stageOf(player);
    if (stage === 0) return START_VARIANT;
    if (stage < Stage.ESCAPED) return "starting-off-talking-to-irena-again";
    if (stage >= Stage.COMPLETE) return "standard-dialogue-after-tourist-trap";
    if (stage === Stage.SECOND_SKILL_CHOSEN) return "finishing-up-talking-to-irena-after-choosing-both-skills";
    if (stage === Stage.FIRST_SKILL_CHOSEN) return SECOND_SKILL_VARIANT;
    if (stage === Stage.KEY_GIVEN) return FIRST_SKILL_VARIANT;
    if (anaFreed(player)) return KEY_FIRST_VARIANT;
    return holdsAna(player) ? RETURN_VARIANT : "starting-off-talking-to-irena-again";
  }

  /** Both skills are chosen but the player walked off from the last line: a click on Irena completes the quest at once. */
  function talkToIrena(event) {
    const { player } = event;
    if (stageOf(player) !== Stage.SECOND_SKILL_CHOSEN) return false;
    event.handled = true;
    complete(player);
    return true;
  }

  function talkToAna(event) {
    const { player } = event;
    if (stageOf(player) !== Stage.ESCAPED || !anaFreed(player)) return false;
    event.handled = true;
    talkFrom(player, ANA_NPC_ID, ANA_THANKS);
    return true;
  }

  function followLine(event) {
    const { player, text, playing } = event;
    if (playing?.page !== PAGE) return;
    if (playing.variant === START_VARIANT && text === START_LINE) {
      event.after = () => { if (stageOf(player) === 0) advance(player, Stage.STARTED); };
    } else if (inTalk(event) && SHOWS_ANA.test(text)) event.after = () => freeAna(player);
    else if (SKILL_VARIANTS.has(playing.variant) && text === HI_ANA) event.skip = true; // said in giveKey
  }

  function freeAna(player) {
    if (stageOf(player) !== Stage.ESCAPED || !holdsAna(player)) {
      player.getPacketSender().sendInterfaceRemoval(); // dropped mid-talk
      return;
    }
    player.getInventory().deleteNumber(Item.ANA_IN_A_BARREL, 1);
    player.setAttribute(ANA_FREED_ATTRIBUTE, true);
    refresh(player);
    pauseThen(player, [{ wait: ANA_APPEARS_TICKS }], ANA_NPC_ID, ANA_THANKS);
  }

  function followMessage(event) {
    const { player, stepId } = event;
    if (event.kind === "message") {
      if (stepId === UPSET_MESSAGE && inTalk(event, START_VARIANT)) event.box = { statement: true };
      if (stepId !== KEY_MESSAGE || !inTalk(event) || !anaFreed(player)) return;
      if (!player.getInventory().contains(Item.WROUGHT_IRON_KEY)) giveReward(player, Item.WROUGHT_IRON_KEY);
      event.box = { items: [Item.WROUGHT_IRON_KEY], pauseTicks: 1 }; // with a pause, the talk anaLeaves starts keeps the chat
      event.after = () => anaLeaves(player);
      return;
    }
    if (stepId !== COMPLETE_ACTION || event.playing?.page !== PAGE) return;
    event.handled = true;
    event.end = true;
    if (stageOf(player) === Stage.SECOND_SKILL_CHOSEN) complete(player);
  }

  function anaLeaves(player) {
    if (stageOf(player) !== Stage.ESCAPED || !anaFreed(player)) return;
    advance(player, Stage.KEY_GIVEN);
    pauseThen(player, [
      { msg: ANA_WAVES },
      { wait: ANA_LEAVES_TICKS },
      { run: () => { player.setAttribute(ANA_FREED_ATTRIBUTE, false); refresh(player); } },
      { wait: 1 },
      { run: () => happyIrena(player)?.forceChat(HI_ANA) },
      { wait: 1 },
    ], HAPPY_IRENA_NPC_ID, IRENA_THANKS, { busyVarbit: true });
  }

  function happyIrena(player) {
    const at = player.getLocation();
    for (const npc of World.getNpcs()) {
      if (npc?.getId() === HAPPY_IRENA_PARENT_ID && npc.getLocation().getZ() === at.getZ() && npc.getLocation().getDistance(at) <= NEAR_IRENA) return npc;
    }
    return undefined;
  }

  function chooseSkill(event) {
    const { player, option, playing } = event;
    if (playing?.page !== PAGE || !SKILL_VARIANTS.has(playing.variant)) return;
    const name = String(option ?? "").trim().replace(/\.$/, "");
    const skill = REWARD_SKILLS.get(name.toLowerCase());
    if (!skill) return;
    event.end = true;
    const first = stageOf(player) === Stage.KEY_GIVEN;
    if (!first && stageOf(player) !== Stage.FIRST_SKILL_CHOSEN) return;
    advance(player, first ? Stage.FIRST_SKILL_CHOSEN : Stage.SECOND_SKILL_CHOSEN);
    player.sendMessage(`You advance your stat in ${name}.`);
    player.getSkillManager().addExperiences(skill, REWARD_XP);
    pauseThen(player, [{ wait: NEXT_LINE_TICKS }], HAPPY_IRENA_NPC_ID, first ? NEXT_SKILL_LINE : ALL_SKILLS_LINE);
  }

  /** At login: a player who left as Ana waved finds her gone. */
  function settle(player) {
    if (anaFreed(player) && stageOf(player) > Stage.ESCAPED) player.setAttribute(ANA_FREED_ATTRIBUTE, false);
  }

  function attach() {
    api.persistAttribute(ANA_FREED_ATTRIBUTE, false);
    api.onNpcInteraction("Irena", { "Talk-to": talkToIrena });
    api.onNpcInteraction("Ana", { "Talk-to": talkToAna });
    onTalk(api, "line", followLine);
    onTalk(api, "choice", chooseSkill);
    onTalk(api, "action", followMessage);
  }

  return { attach, irenaVariant, anaFreed, settle };
}

module.exports = { createFinish, IRENA_NPC_IDS };
