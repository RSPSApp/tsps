/**
 * Animal Magnetism (members), as the user's capture AnimalMagnetism (rev 243, a whole run) plays it; what the
 * capture has not got comes from the OSRS Wiki (Animal Magnetism, its quick guide and transcript, and the
 * pages of its items and NPCs). docs/quests/animal-magnetism/README.md lists which is which.
 *
 * Stage is varbit 3185 (anma_main, varp 939 bits 0-7; cache quest row "Animal Magnetism", end state 240).
 * NPC 4415 (Malcolm) turns into 4412 at 80 and the undead tree 4418 gets its Chop option at 150; every other
 * value of those transform tables is -1 (no NPC), so the quest only ever sits on the stages in
 * animalmagnetism/Common.AnimalMagnetism.js.
 *
 * Rewards (capture tick 3582 and the Wiki): 1 Quest Point; 1,000 Crafting, 1,000 Fletching, 1,000 Slayer and
 * 2,500 Woodcutting XP; Ava's attractor, or her accumulator at 50 Ranged. Requirements (Wiki): The Restless
 * Ghost, Ernest the Chicken and Priest in Peril; Slayer 18, Crafting 19, Ranged 30 and Woodcutting 35.
 *
 * The units, in animalmagnetism/:
 * - Talk: the conversations and what they do, timed as recorded.
 * - Scene: Malcolm's chicken chase in its private copy of the farm.
 * - Items: the hammer, the undead trees, the research notes, the container and the worn items.
 * - Devices: Ava's Devices interface.
 * - Journal: the quest journal as live writes it.
 */
const { createCommon, VARP, VARBIT, STAGE } = require("../animalmagnetism/Common.AnimalMagnetism");
const { createDevices } = require("../animalmagnetism/Devices.AnimalMagnetism");
const { createItems } = require("../animalmagnetism/Items.AnimalMagnetism");
const { createJournal } = require("../animalmagnetism/Journal.AnimalMagnetism");
const { createScene } = require("../animalmagnetism/Scene.AnimalMagnetism");
const { createTalk } = require("../animalmagnetism/Talk.AnimalMagnetism");

module.exports = function registerAnimalMagnetismQuest(api) {
  const { giveReward, refreshQuestList, registerQuest } = require("../QuestRuntime");
  const { Skill } = api.core;

  const common = createCommon(api);
  const devices = createDevices(api, common);
  const items = createItems(api, common);
  const journal = createJournal(common);
  const scene = createScene(api, common);
  const talk = createTalk(api, common, { scene, devices });
  const { ITEM } = common;

  function grantReward(player, _quest, options = {}) {
    // A completion that pays no experience (a league's auto-completed quests) still hands out the device.
    if (options.experience !== false) {
      const skills = player.getSkillManager();
      skills.addExperiences(Skill.CRAFTING, 1000);
      skills.addExperiences(Skill.FLETCHING, 1000);
      skills.addExperiences(Skill.SLAYER, 1000);
      skills.addExperiences(Skill.WOODCUTTING, 2500);
    }
    giveReward(player, common.level(player, Skill.RANGED) >= 50 ? ITEM.ACCUMULATOR : ITEM.ATTRACTOR, 1);
  }

  const quest = registerQuest(api, {
    key: "animal_magnetism", // a literal: scripts/quest-docs.mjs reads it from this file
    name: "Animal Magnetism",
    varpId: VARP,
    varbitId: VARBIT,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 1,
    // The scroll's lines in the capture's order (3582): Woodcutting first, then "An Ava's Device".
    xpRewards: [
      { skillId: Skill.WOODCUTTING.getIndex(), amount: 2500, label: "Woodcutting" },
      { skillId: Skill.CRAFTING.getIndex(), amount: 1000, label: "Crafting" },
      { skillId: Skill.FLETCHING.getIndex(), amount: 1000, label: "Fletching" },
      { skillId: Skill.SLAYER.getIndex(), amount: 1000, label: "Slayer" },
    ],
    // The scroll shows the accumulator whichever device is given: rsprox.com 6a2e12566b9e46298af1fce846130f3c
    // tick 2449 hands out the attractor (below 50 Ranged) under the same model, zoom and place.
    scrollItemId: ITEM.ACCUMULATOR,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardItemLabel: "An Ava's Device",
    journalAsSent: true,
    buildJournal: (player) => journal.build(player),
    onReward: grantReward,
  });
  common.setQuest(quest);

  function loggedIn({ player }) {
    items.forget({ player });
    refreshQuestList(player);
  }

  function loggedOut(event) {
    items.forget(event);
    scene.loggedOut(event);
  }

  items.registerWeapon();
  api.onCustomEvent("npc:added", items.npcAdded);
  api.onNpcDialogueVariant(talk.selectVariant);
  api.onNpcDialogueCondition(talk.answerCondition);
  api.onNpcInteraction(talk.npcInteraction);
  api.onNpcInteraction("<col=00ffff>Undead tree</col>", { Chop: items.chop });
  api.onCustomEvent("npc-dialogue:action", talk.handleAction);
  api.onCustomEvent("npc-dialogue:line", talk.handleLine);
  api.onCustomEvent("npc-dialogue:menu", talk.menu);
  api.onItemOnNpc(talk.itemOnNpc);
  api.onItemOnItem(items.itemOnItem);
  api.onItemAction("Research notes", { Translate: items.translate });
  api.onInterfaceActionButton(items.NOTES_BUTTONS, items.notesButton);
  api.onInterfaceActionButton(devices.DEVICE_BUTTONS, devices.handleDevicesButton);
  api.onCustomEvent("interface:closed", items.interfaceClosed);
  api.onCanEquip(items.canEquip);
  api.onCustomEvent("interface:close", scene.protect);
  api.onCustomEvent("player:world-input", scene.protect);
  api.onPlayerLogin(loggedIn);
  api.onPlayerLogout(loggedOut);
};
