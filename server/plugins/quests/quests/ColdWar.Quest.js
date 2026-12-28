/**
 * Cold War (members): registration, saved state and hooks. The quest itself is in plugins/quests/coldwar/:
 *
 * - Ids: the cache's NPCs, items, locs, seqs, spot anims and interfaces;
 * - State: live's stage values (varbit 3293, 0-135 in steps of five) and the side varbits, the saved attributes and
 *   the one-time move of a save from the old stage numbering;
 * - Journal (with data/journal.json): the quest journal's lines as live writes them;
 * - Talk: every conversation; Scenes: the boats, Larry's teleports, the observation, the bards, Pescaling Pax, the
 *   KGP breach and the war plans; Suit: the penguin suit and the greeting; Instruments: the cowbells and bongos played
 *   in it; Course: the Penguin Agility Course; World: the hide, the outpost's locs and the items.
 *
 * Sources: the user's RSProx recording of the whole quest (ColdWar.bin, revision 243.1), the OSRS Wiki's quest,
 * Quick guide and transcript pages, and the cache for ids and placements.
 */
const { registerQuest } = require("../QuestRuntime");
const createIds = require("../coldwar/Ids.ColdWar");
const { createState, STAGE, VARP_STAGE, VARBIT, ATTRIBUTE } = require("../coldwar/State.ColdWar");
const { buildJournal } = require("../coldwar/Journal.ColdWar");
const createScenes = require("../coldwar/Scenes.ColdWar");
const createSuit = require("../coldwar/Suit.ColdWar");
const createInstruments = require("../coldwar/Instruments.ColdWar");
const createCourse = require("../coldwar/Course.ColdWar");
const createTalk = require("../coldwar/Talk.ColdWar");
const createWorld = require("../coldwar/World.ColdWar");

const SAVED = [
  [ATTRIBUTE.HIDE, 0], [ATTRIBUTE.FARMER, 0], [ATTRIBUTE.FLIGHTS, 0], [ATTRIBUTE.KGP, 0], [ATTRIBUTE.PONG_CHAT, 0],
  [ATTRIBUTE.SUIT_TOLD, 0], [ATTRIBUTE.PHRASE_ASKED, 0], [ATTRIBUTE.ICELORD_KILLS, 0], [ATTRIBUTE.SAVE_VERSION, 0],
];

module.exports = function registerColdWarQuest(api) {
  const { Skill } = api.core;
  const ids = createIds(api.core);
  let quest;
  const state = createState(api, () => quest);
  const scenes = createScenes(api, ids);
  const suit = createSuit(api, ids, state, {
    onDetransformed: (player, how) => world.detransformed(player, how),
    inScene: (player) => scenes.inScene(player),
    isPlaying: (player) => instruments.isPlaying(player),
    // The swim put back after a tune, where the player has been taken out of the pool meanwhile.
    onStanceBack: (player) => course.leaveSwim(player),
  });
  const instruments = createInstruments(api, ids, suit);
  const course = createCourse(api, ids, { stage: state.getStage, inSuit: suit.transformed });
  const talk = createTalk(api, ids, state, suit, scenes, () => quest);
  talk.hooks.courseState = course.getState;
  const world = createWorld(api, ids, state, suit, scenes, talk, course, instruments);

  function journal(player, handle) {
    const stage = handle.getStage(player);
    return buildJournal(stage, {
      greeting: state.greeting(player),
      flights: state.flights(player),
      farmer: state.farmer(player),
      carried: (itemId) => player.getInventory().getAmount(itemId),
      items: ids.ITEM,
    });
  }

  function rewards(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.AGILITY, 5000);
    skills.addExperiences(Skill.CRAFTING, 2000);
    skills.addExperiences(Skill.CONSTRUCTION, 1500);
  }

  /** A stage set from outside this plugin (::quest, a quest pack, completion): the side varbits it implies. */
  function stageChanged(event) {
    if (event.key !== "cold_war" || !event.player || state.setting()) return;
    state.implied(event.player, event.stage);
    state.sync(event.player);
  }

  function login({ player }) {
    state.migrate(player);
    state.guardGone(player);
    talk.loggedIn(player);
    state.sync(player);
  }

  for (const [key, initial] of SAVED) api.persistAttribute(key, initial);
  api.persistAttribute(ATTRIBUTE.GREETING);

  quest = registerQuest(api, {
    key: "cold_war",
    name: "Cold War",
    varpId: VARP_STAGE,
    varbitId: VARBIT.STAGE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 5000, label: "Agility" },
      { skillId: Skill.CRAFTING.getIndex(), amount: 2000, label: "Crafting" },
      { skillId: Skill.CONSTRUCTION.getIndex(), amount: 1500, label: "Construction" },
    ],
    scrollItemId: ids.ITEM.SUIT,
    rewardOrder: ["other", "xp"],
    otherRewards: ["Access to the Iceberg"],
    buildJournal: journal,
    onReward: rewards,
  });

  suit.register();
  instruments.register();
  course.register();
  api.onCanEquip(suit.equip);
  api.onNpcDialogueCondition(talk.answerCondition);
  api.onCustomEvent("npc-dialogue:action", talk.handleAction);
  api.onCustomEvent("quest:stage-changed", stageChanged);
  api.onObjectInteraction(world.handleObject);
  api.onCustomEvent("door:toggle", world.enclosureDoor);
  api.onItemOnObject(world.handleItemOnObject, { noted: false });
  api.onItemOnItem(world.handleItemOnItem);
  api.onItemAction(world.handleItemAction);
  // Only Cold War's own Larrys: the hook is by name, and Falador's Larry (10418) is a Mahogany Homes client
  // whose Talk-to must fall through to that plugin (#8307 follow-up; the issue 6834 rule).
  const LARRYS = new Set([ids.NPC.LARRY_ZOO, ids.NPC.LARRY_RELLEKKA, ids.NPC.LARRY_ICEBERG, ids.NPC.LARRY_FARM]);
  const ownLarry = (handler) => (event) => LARRYS.has(event.npc?.getId?.() ?? event.npcId) ? handler(event) : false;
  api.onNpcInteraction("Larry", { "Talk-to": ownLarry(talk.talkLarry), "Tuxedo-time": ownLarry(talk.tuxedoTime), Travel: ownLarry(talk.travel) });
  api.onNpcInteraction("Penguin", { "Talk-to": talk.talkPenguin });
  api.onNpcInteraction("Sheep", { "Talk-to": talk.talkSheep });
  api.onNpcInteraction("Fred the Farmer", { "Talk-to": talk.talkFred });
  api.onNpcInteraction("KGP Agent", { "Talk-to": talk.talkKgp });
  api.onNpcInteraction("Noodle", { "Talk-to": talk.talkNoodle });
  api.onNpcsInteraction(["Ping", "Pong"], { "Talk-to": talk.talkBards });
  api.onNpcInteraction("Agility Instructor", { "Talk-to": talk.talkInstructor });
  api.onNpcInteraction("Army Commander", { "Talk-to": talk.talkCommander });
  api.onNpcInteraction("Cow", { "Talk-to": talk.talkCow });
  api.onNpcDeath(world.icelordDied);
  api.onPlayerLocationChange(({ player }) => world.moved(player));
  api.onPlayerLogin(login);
  api.onCustomEvent("player:bootstrap-complete", ({ player }) => state.sync(player));
};
