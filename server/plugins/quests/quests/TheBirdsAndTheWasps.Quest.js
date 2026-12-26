/**
 * The Birds and the Wasps (members, no requirements), as the user's capture TheBirdsAndTheWasps (local 1002658, rev
 * 243, a whole run) plays it; what the capture has not got comes from the OSRS Wiki (the quest, its transcript, and
 * the pages of its items and NPCs). docs/quests/the-birds-and-the-wasps/README.md lists which is which.
 *
 * Stage is varbit 10992 (baw, varp 6248), 0 -> 55. Farmer Bea (multinpc 3216) is 3217 for stages 0-50 and 3218
 * (Talk-to, Trade, Swap-darts) at 55; the bee dealer (3219) is 3220 only at stages 10-15; the crate (26249) gets its
 * options from stage 21; the farm's buzzards (16878, 16880) are Honey Buzzards from stage 35 and Black Honey Buzzards
 * from 45; the swarms' forms are their own varbits' (Wasps).
 *
 * Rewards (capture tick 1684): 1 Quest Point, 1,000 Hunter and 250 Fletching XP, "Ability to hunt wasps and honey
 * buzzards", "Ability to fletch wasp darts"; the scroll shows the insect net.
 *
 * The units, in birdsandthewasps/:
 * - Guard: whose chatbox is up, and when it is over; Talk: the conversations and what they do; Scenes: Bea's three cutscenes.
 * - Wasps: catching the swarms; Items: the bee box, the crate, darts and Bea's supplies; Journal: the journal.
 * The buzzards are bird-snare creatures in skills/hunter (Data.Hunter.js); this file counts the quest's catches.
 */
const { createCommon, VARP, VARBIT, STAGE, KEY } = require("../birdsandthewasps/Common.BirdsAndTheWasps");
const { createGuard } = require("../birdsandthewasps/Guard.BirdsAndTheWasps");
const { createItems } = require("../birdsandthewasps/Items.BirdsAndTheWasps");
const { createJournal } = require("../birdsandthewasps/Journal.BirdsAndTheWasps");
const { createScenes } = require("../birdsandthewasps/Scenes.BirdsAndTheWasps");
const { createTalk } = require("../birdsandthewasps/Talk.BirdsAndTheWasps");
const { createWasps } = require("../birdsandthewasps/Wasps.BirdsAndTheWasps");

module.exports = function registerTheBirdsAndTheWaspsQuest(api) {
  const { refreshQuestList, registerQuest } = require("../QuestRuntime");
  const { Skill, PlayerDialogue } = api.core;

  const common = createCommon(api);
  const guard = createGuard(api);
  const items = createItems(api, common, guard);
  const journal = createJournal(common);
  const scenes = createScenes(api, common, guard);
  const wasps = createWasps(api, common, guard);
  const talk = createTalk(api, common, { scenes, items, guard });
  const { ITEM, NPC, VARBITS } = common;

  /** The scroll's experience (1684); held back for a completion that pays none (QuestRuntime.complete). */
  function grantReward(player, _quest, options = {}) {
    if (options.experience === false) return;
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.HUNTER, 1000);
    skills.addExperiences(Skill.FLETCHING, 250);
  }

  const quest = registerQuest(api, {
    key: "the_birds_and_the_wasps", // a literal: scripts/quest-docs.mjs reads it from this file
    name: "The Birds and the Wasps",
    varpId: VARP,
    varbitId: VARBIT,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 1,
    completionJingleId: 154, // quest complete 3 (1684)
    completionJingleLengthMs: 5869,
    xpRewards: [
      { skillId: Skill.HUNTER.getIndex(), amount: 1000, label: "Hunter" },
      { skillId: Skill.FLETCHING.getIndex(), amount: 250, label: "Fletching" },
    ],
    otherRewards: ["Ability to hunt wasps and", "honey buzzards", "Ability to fletch wasp darts"],
    scrollItemId: ITEM.NET,
    // The net's size and place on the scroll (rsprox.com 40b873ba t3665).
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    journalAsSent: true,
    buildJournal: (player) => journal.build(player),
    onReward: grantReward,
  });
  common.setQuest(quest);
  if (quest.key !== KEY) throw new Error("The Birds and the Wasps: quest key mismatch");

  /** A honey buzzard caught while Bea wants five (1281-1463): the count, and at five with 50 feathers the notice. */
  function birdCaught({ player, npcId }) {
    if (npcId !== NPC.BUZZARD || common.stage(player) !== STAGE.BIRDS) return;
    const caught = Math.min(5, common.getVar(player, VARBITS.BIRDS_CAUGHT) + 1);
    common.setVar(player, VARBITS.BIRDS_CAUGHT, caught);
    if (caught < 5 || common.getVar(player, VARBITS.BIRDS_CAUGHT_NOTICE) > 0) return;
    // A chat or a window already open stays: the next bird tells them.
    if (player.getInventory().getAmount(ITEM.BROWN_FEATHER) < 50 || !guard.free(player)) return;
    common.setVar(player, VARBITS.BIRDS_CAUGHT_NOTICE, 1);
    guard.showBox(player, new PlayerDialogue(0, "Looks like I've caught enough. I'd best let Bea know.", 588));
  }

  /** A sting used on a feather while a scene has the player does nothing (rsprox.com 40b873ba t3592). */
  function itemOnItem(event) {
    if (scenes.isPlaying(event.player)) event.handled = true;
    else items.itemOnItem(event);
  }

  function loggedIn({ player }) {
    common.sendVars(player);
    items.track(player);
    refreshQuestList(player);
  }

  function loggedOut(event) {
    items.forget(event);
    wasps.loggedOut(event);
    scenes.loggedOut(event);
  }

  guard.register(); // before the quest's own dialogue handlers
  api.onNpcDialogueVariant(talk.selectVariant);
  api.onNpcDialogueCondition(talk.answerCondition);
  api.onBeforeNpcInteraction(talk.npcInteraction);
  api.onNpcInteraction(wasps.npcInteraction);
  api.onItemOnNpc(wasps.itemOnNpc);
  api.onCustomEvent("npc-dialogue:action", talk.handleAction);
  api.onCustomEvent("npc-dialogue:line", talk.handleLine);
  api.onCustomEvent("npc-dialogue:menu", talk.menu);
  api.onCustomEvent("npc-dialogue:choice", talk.choice);
  api.onCustomEvent("hunter:success", birdCaught);
  api.onObjectInteraction("Equipment crate", { "Take-from": (event) => items.crate(event), "Take-all": (event) => items.crate(event, true) });
  api.onItemAction("Bee box", { Shake: items.shake });
  api.onItemAction("Wasp dart", { Inspect: items.inspect });
  api.onItemAction("Killer wasp dart", { Inspect: items.inspect });
  api.onItemAction("Bea's supplies", { Open: items.openSupplies });
  api.onItemOnItem(itemOnItem);
  scenes.register();
  api.onPlayerLogin(loggedIn);
  api.onPlayerLogout(loggedOut);
};
