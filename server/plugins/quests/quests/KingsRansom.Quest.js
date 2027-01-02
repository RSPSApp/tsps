"use strict";

/**
 * King's Ransom (members): https://oldschool.runescape.wiki/w/King%27s_Ransom. The units are in ../kingsransom/:
 * - State: the stages, saved attributes and varbits; Journal: the quest list's pages;
 * - Script: how a conversation is written; Talk: every conversation; Scenes: fades, copies and held clicks;
 * - Mansion: the evidence; Court: Anna's trial; Capture: the statue, the cell and the vent;
 * - Keep and Riddle: the lock, the keep and the nine boxes; Fortress: King Arthur.
 *
 * Behaviour is recording local 1003265 (revision 243) where it shows it, else the Wiki; docs/quests/kings-ransom/README.md
 * lists what is neither.
 */
const { rewardSlot } = require("../../interface/RewardItem");

module.exports = function registerKingsRansomQuest(api) {
  const { registerQuest, refreshQuestList, questStartMessage, questDefenceWaived } = require("../QuestRuntime");
  const { createState, varbitValue, STAGE, VARBIT, VARP_STAGE, ATTRIBUTE } = require("../kingsransom/State.KingsRansom");
  const { buildJournal } = require("../kingsransom/Journal.KingsRansom");
  const { ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O, Skill } = api.core;

  const KEY = "kings_ransom";
  const DEFENCE_XP = 33_000, MAGIC_XP = 5_000;
  const LAMP_XP = 5_000, LAMP_MIN_LEVEL = 50;
  const SKILLS = [[Skill.DEFENCE, 65, "Defence"], [Skill.MAGIC, 45, "Magic"]];
  const QUESTS = [["holy_grail", "Holy Grail"], ["one_small_favour", "One Small Favour"], ["murder_mystery", "Murder Mystery"],
    ["black_knights_fortress", "Black Knights' Fortress"]];

  let quest;
  const state = createState(api, () => quest);
  const script = require("../kingsransom/Script.KingsRansom")(api);
  const scenes = require("../kingsransom/Scenes.KingsRansom")(api);
  const talk = require("../kingsransom/Talk.KingsRansom")(api, state, script, { complete });
  const mansion = require("../kingsransom/Mansion.KingsRansom")(api, state, script, scenes);
  const court = require("../kingsransom/Court.KingsRansom")(api, state, script, scenes);
  const capture = require("../kingsransom/Capture.KingsRansom")(api, state, script, scenes);
  const keep = require("../kingsransom/Keep.KingsRansom")(api, state, script, scenes, capture);
  const fortress = require("../kingsransom/Fortress.KingsRansom")(api, state, script, scenes, talk.blackArmour);

  for (const key of Object.values(ATTRIBUTE)) api.persistAttribute(key, 0);

  const carries = (player, id) => player.getInventory().getAmount(id) > 0;

  // --- starting and finishing -------------------------------------------------------------------------------------------

  function start({ player, npcId, hook }) {
    if (hook !== "quest:king-s-ransom:start" || npcId !== N.GOSSIP || state.stage(player) !== STAGE.NOT_STARTED) return;
    const skills = player.getSkillManager();
    const levels = SKILLS.filter(([skill, level]) => skills.getMaxLevel(skill) < level
      && !(skill === Skill.DEFENCE && questDefenceWaived(api, player)));
    for (const [, level, name] of levels) player.sendMessage(`You need a ${name} level of at least ${level} to start this quest.`);
    if (levels.length) return;
    const missing = QUESTS.filter(([key]) => {
      const request = { player, key, complete: false };
      api.emitCustomEvent("quest:is-complete", request);
      return request.complete !== true;
    });
    for (const [, name] of missing) player.sendMessage(`You must complete ${name} to start this quest.`);
    if (!missing.length) {
      state.advance(player, STAGE.STARTED);
      player.sendMessage(questStartMessage(player, "King's Ransom")); // t174
    }
  }

  function complete(player) {
    if (state.stage(player) !== STAGE.ARTHUR_FREED || !state.disguised(player)) return;
    // Wiki, Animate rock scroll: spare ones go when the quest is done.
    for (const container of [player.getInventory(), ...(player.getBanks?.() ?? [])]) {
      const spare = container?.getAmount?.(I.ANIMATE_ROCK_SCROLL) ?? 0;
      if (spare > 0) container.deleteNumber(I.ANIMATE_ROCK_SCROLL, spare);
    }
    quest.complete(player);
  }

  function lamp(event) {
    const { player, itemId, option, slot, item } = event;
    if (itemId !== I.ANTIQUE_LAMP_12 || option !== "Rub") return false;
    event.handled = true;
    const inventory = player.getInventory();
    // The lamp rubbed: dropping it cancels.
    const rubbed = item ?? inventory.get(slot);
    api.emitCustomEvent("xpreward:open", {
      player,
      minLevel: LAMP_MIN_LEVEL,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => {
        const now = rewardSlot(player, rubbed, I.ANTIQUE_LAMP_12);
        if (now < 0) return null;
        // Spent only when the XP lands: an XP lock or an area's gate keeps the lamp.
        const skills = player.getSkillManager();
        const before = skills.getExperience(skill);
        skills.addExperience(skill, LAMP_XP, true);
        if (skills.getExperience(skill) === before) return null;
        inventory.deleteAtSlot(now, 1);
        return `<col=0000ff>Your wish has been granted!</col><br>You have been awarded 5,000 ${name} experience!`; // t3832
      },
    });
    return true;
  }

  // --- clicks -----------------------------------------------------------------------------------------------------------

  const CAMELOT_GATES = new Set([O.GATE_175, O.GATE_176]);
  const CAMELOT_GATE_Y = 3482;
  /** The mansion's front gates (murder_qip_metalgateclosedl, _r). */
  const SINCLAIR_GATES = new Set([O.GATE_177, O.GATE_178]);

  /** The gates Morgan watches, and Camelot's before she has the player: "The gate is locked tight." from outside (t1078). */
  function gate(request) {
    const { player, objectId } = request;
    if (!CAMELOT_GATES.has(objectId) && !SINCLAIR_GATES.has(objectId)) return false;
    if (state.hunted(player)) capture.backToJail(player);
    else if (CAMELOT_GATES.has(objectId) && player.getLocation().getY() <= CAMELOT_GATE_Y && state.stage(player) >= STAGE.STARTED && state.stage(player) < STAGE.JAIL) {
      script.alone(player, N.GUARD_61, [require("../kingsransom/Script.KingsRansom").statement("The gate is locked tight.")]);
    } else return false;
    request.handled = true;
    return true;
  }

  function object(event) {
    if (event.handled) return;
    const { player, objectId } = event;
    const option = event.definition?.getInteractions?.()?.[event.clickType - 1] ?? event.definition?.getActions?.()?.[event.clickType - 1];
    if (court.object(event) || (option === "Talk-to" && talk.hungKnight(event)) || gate(event)) return;
    if (mansion.object(event, option) || keep.object(event, option) || fortress.object(event, option)
      || (objectId === O.STATUE_90 && capture.statue(player, option)) || (objectId === O.VENT_2 && capture.vent(player, option))) event.handled = true;
  }

  function door(request) {
    if (request.handled || !request.player) return;
    mansion.frontDoor(request) || keep.door(request) || gate(request);
  }

  function climb(request) {
    if (request.handled || !request.player) return;
    if (request.objectId === O.STAIRS_132) {
      if (state.stage(request.player) < STAGE.STARTED) return;
      request.handled = true;
      court.stairs(request.player);
      return;
    }
    keep.stairs(request) || fortress.ladder(request);
  }

  function npcClick(event) {
    if (event.handled) return;
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (court.talk(event) || (option === "Talk-to" && keep.mordred(event))) return;
    talk.talk(event);
  }

  // --- the rest ---------------------------------------------------------------------------------------------------------

  /** Merlin offers the Camelot respawn only to who has earned it (the Knight Waves). */
  function merlinMenu(notice) {
    if (notice?.prompt !== "Merlin says...") return;
    const unlocked = notice.player?.getAttribute?.("respawn-point:unlocked");
    if (Array.isArray(unlocked) && unlocked.includes("camelot")) return;
    notice.options = (notice.options ?? []).filter((entry) => !String(entry.text ?? "").includes("respawn point"));
  }

  function stageChanged({ player, key }) {
    if (key !== KEY) return;
    if (!state.setting()) state.implied(player);
    state.sync(player);
    mansion.syncDoors(player);
  }

  function login({ player }) {
    // A logout as the knights lifted Merlin, and the saves from before this stage was told apart.
    if (state.stage(player) === STAGE.LIFTING) state.advance(player, STAGE.MERLIN_OUT);
    court.wake(player);
    state.sync(player);
    mansion.syncDoors(player);
    refreshQuestList(player);
  }

  const GRANITE = [I.GRANITE_500G_, I.GRANITE_2KG_, I.GRANITE_5KG_, I.GRANITE_500G__2, I.GRANITE_2KG__2, I.GRANITE_5KG__2, I.RING_OF_STONE];
  const JOURNAL_ITEMS = { helm: [I.BRONZE_MED_HELM], chainbody: [I.IRON_CHAINBODY], granite: GRANITE, grail: [I.HOLY_GRAIL], scroll: [I.ANIMATE_ROCK_SCROLL] };

  quest = registerQuest(api, {
    key: KEY,
    name: "King's Ransom",
    varpId: VARP_STAGE,
    varbitId: VARBIT.STAGE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    varbitValue: (stage, player) => varbitValue(stage, state.disguised(player)),
    journalAsSent: true,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.DEFENCE.getIndex(), amount: DEFENCE_XP, label: "Defence" },
      { skillId: Skill.MAGIC.getIndex(), amount: MAGIC_XP, label: "Magic" },
    ],
    rewardItemId: I.ANTIQUE_LAMP_12,
    rewardItemLabel: "Antique lamp (5,000 XP in any skill over 50)",
    // The scroll's lines and model place as recorded (t3819).
    rewardText: ["1 Quest Point", "33,000 Defence XP", "5,000 Magic XP", "An Antique Lamp", "Knight Waves Training", "Ground Access"],
    scrollItemId: I.HOLY_GRAIL,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    otherRewards: ["Access to the Knight Waves training grounds"],
    buildJournal: (player) => {
      const found = [I.ADDRESS_FORM, I.SCRAP_PAPER, I.BLACK_KNIGHT_HELM].reduce((bits, id, index) => bits | (carries(player, id) ? 1 << index : 0), 0);
      return buildJournal(state.stage(player), {
        evidence: state.evidence(player), found, disguised: state.disguised(player),
        has: (kind) => JOURNAL_ITEMS[kind].some((id) => carries(player, id)),
      });
    },
    onReward: (player) => {
      player.getSkillManager().addExperiences(Skill.DEFENCE, DEFENCE_XP);
      player.getSkillManager().addExperiences(Skill.MAGIC, MAGIC_XP);
    },
  });

  keep.register();
  api.emitCustomEvent("npc-rivalries:add", { name: "Arthur's knights and Morgan's", sides: [
    [N.SIR_LUCAN_2, N.SIR_PALOMEDES_2, N.SIR_LANCELOT_2, N.SIR_BEDIVERE_2, N.SIR_TRISTRAM_2, N.SIR_PELLEAS_2, N.SIR_GAWAIN_2, N.SIR_KAY_2],
    [N.RENEGADE_KNIGHT_2],
  ] });
  api.onCustomEvent("npc-dialogue:hook", start);
  api.onCustomEvent("npc-dialogue:choice", talk.snub);
  api.onNpcDialogueCondition(talk.condition);
  api.onCustomEvent("npc-dialogue:menu", merlinMenu);
  api.onCustomEvent("npc-dialogue:action", (event) => { script.handleAction(event); talk.hairClip(event); });
  api.onCustomEvent("npc-dialogue:line", script.handleLine);
  api.onNpcInteraction(npcClick);
  api.onObjectInteraction(object);
  api.onObjectRoute(court.route);
  api.onNpcRoute(court.npcRoute);
  api.onItemOnObject((event) => { keep.useOnDoor(event) || fortress.useOnStatue(event); });
  api.onItemOnNpc(talk.itemOnNpc);
  api.onItemAction((event) => { mansion.read(event) || lamp(event); });
  api.onGroundItemPickup(mansion.takeForm);
  api.onCustomEvent("magic:can-telekinetic-grab", mansion.refuseFormTelegrab);
  api.onCustomEvent("ladders:climb", climb);
  api.onCustomEvent("door:toggle", door);
  api.onCustomEvent("black-knights-fortress:push-wall", fortress.pushWall);
  api.onCustomEvent("black-knights-fortress:guard-talk", (event) => { if (talk.fortressGuard(event)) event.handled = true; });
  api.onCustomEvent("quest:stage-changed", stageChanged);
  api.onPlayerLogin(login);
  api.onPlayerLogout(({ player }) => mansion.clearDoors(player, false));
};
