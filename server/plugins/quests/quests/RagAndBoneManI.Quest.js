/**
 * Rag and Bone Man I (members): eight polished bones for the Odd Old Man (npc 1259 at 3361,3505). Built from a local
 * recording of the whole quest (rev 243, after the update of 18 November 2026 that replaced the pot-boiler with a fire);
 * docs/quests/rag-and-bone-man-i/README.md says what comes from where.
 *
 * Its units, in ragandboneman/, also serve Rag and Bone Man II, and are registered here:
 * - Common: both quests' bones, progress and client variables; Talk: the conversations and hand-ins; Hold: when a
 *   conversation ends for a player taken out of it;
 * - Vinegar: pouring, adding and polishing; Journal: the journals and the Wish-list (loc 14010 at 3361,3507).
 *
 * The bones drop from npc-drops.json's rows, always, while their quest wants them (`npc-drops:quest-item`);
 * quest I's lie there for their killer alone (OWN_DROP).
 * Rewards (tick 1451): 1 Quest Point, 500 Cooking and 500 Prayer XP; the scroll shows the goblin skull in vinegar.
 */
const { common: createCommon, ATTRIBUTE, OWN_DROP, STAGE_COMPLETE, STAGE_STARTED, VARP_I } = require("../ragandboneman/Common.RagAndBoneMan");
const { createJournal } = require("../ragandboneman/Journal.RagAndBoneMan");
const { answered, boxClosed, windowOpened } = require("../ragandboneman/Hold.RagAndBoneMan");
const { createTalk } = require("../ragandboneman/Talk.RagAndBoneMan");
const { ignoreInputWhenDue } = require("../../objects/ArriveDelay");
const { createVinegar } = require("../ragandboneman/Vinegar.RagAndBoneMan");

/** A bone in vinegar that a save from before the update left in the pot-boiler. */
const BOILER_ATTRIBUTE = "quest.rag_and_bone_man_i.boiler";

module.exports = function registerRagAndBoneManIQuest(api) {
  const { ItemIdentifiers, Skill } = api.core;
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");
  const common = createCommon(api);
  const journal = createJournal(common);
  const talk = createTalk(api, common);
  const vinegar = createVinegar(api, common);

  function grantReward(player, _quest, options = {}) {
    if (options.experience === false) return;
    player.getSkillManager().addExperiences(Skill.COOKING, 500);
    player.getSkillManager().addExperiences(Skill.PRAYER, 500);
  }

  function questItem(event) {
    const bone = common.byRaw.get(event.itemId);
    if (!bone) return;
    event.allowed = bone.collection.active(event.player) && !bone.collection.handed(event.player, bone);
  }

  /** Quest II's bones keep the ordinary monster drop's time (200 ticks): no recording read for this shows one fall. */
  function bonesLie({ drops }) {
    for (const drop of drops) if (common.byRaw.get(drop.itemId)?.collection === common.first) drop.ground = OWN_DROP;
  }

  function login({ player }) {
    const left = Number(player.getAttribute(BOILER_ATTRIBUTE)) || 0;
    if (left > 0 && player.getInventory().getFreeSlots() > 0) {
      player.setAttribute(BOILER_ATTRIBUTE, 0);
      player.getInventory().adds(left, 1);
    }
    common.sendVarbits(player);
    refreshQuestList(player);
  }

  for (const attribute of [common.first.attribute, BOILER_ATTRIBUTE, ...Object.values(ATTRIBUTE)]) api.persistAttribute(attribute);

  common.first.quest = registerQuest(api, {
    key: "rag_and_bone_man_i",
    name: "Rag and Bone Man I",
    varpId: VARP_I,
    varpValue: common.wireI,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 152, // quest complete 1 (tick 1451)
    completionJingleLengthMs: 6325,
    xpRewards: [
      { skillId: Skill.COOKING.getIndex(), amount: 500, label: "Cooking" },
      { skillId: Skill.PRAYER.getIndex(), amount: 500, label: "Prayer" },
    ],
    scrollItemId: ItemIdentifiers.GOBLIN_SKULL_IN_VINEGAR,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    journalAsSent: true,
    buildJournal: journal.buildFirst,
    onReward: grantReward,
  });

  api.onNpcInteraction("Odd Old Man", { "Talk-to": talk.talkToOddOldMan });
  api.onNpcInteraction("Fortunato", { "Talk-to": talk.talkToFortunato });
  api.onNpcDialogueVariant(talk.fortunatoVariant);
  api.onItemOnNpc(talk.itemOnNpc, { noted: false });
  api.onCustomEvent("npc-dialogue:line", talk.dialogueLine);
  api.onCustomEvent("npc-dialogue:action", talk.dialogueAction);
  api.onCustomEvent("npc-dialogue:choice", talk.dialogueChoice);
  api.onCustomEvent("npc-dialogue:menu", talk.dialogueMenu);
  api.onCustomEvent("quest:completed-scroll-closed", talk.scrollClosed);
  api.onCustomEvent("player:input", answered);
  api.onCustomEvent("interface:opened", windowOpened.bind(null, api));
  api.onCustomEvent("interface:closed", boxClosed);
  api.onItemOnItem(vinegar.itemOnItem);
  api.onItemOnObject(vinegar.itemOnObject, { noted: false });
  api.onCustomEvent("player:interaction-cleared", vinegar.stop);
  api.onCustomEvent("interface:opened", vinegar.windowOpened);
  api.onPlayerDisconnect(vinegar.stop);
  ignoreInputWhenDue(api);
  api.onObjectInteraction("Wish-list", { Read: journal.readWishList });
  api.onCustomEvent("npc-drops:quest-item", questItem);
  api.onCustomEvent("npc-drops:roll", bonesLie);
  api.onPlayerLogin(login);
};
