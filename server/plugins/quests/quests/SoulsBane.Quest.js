/**
 * A Soul's Bane (members).
 *
 * The conversations come from the "A Soul's Bane" transcript page; the rift, its five rooms and their cut scenes are
 * in ../soulsbane, timed on a live recording of the whole quest (rev 243) and checked against the Wiki:
 * https://oldschool.runescape.wiki/w/A_Soul%27s_Bane and Transcript:A_Soul%27s_Bane.
 *
 * Stages (varbit 2011 "soulbane_prog"): 1 accepted Launa's request, 2 in the room of anger, 3 anger overcome, 4 in
 * the room of fear, 5 fear overcome, 6 in the room of confusion, 7 confusion overcome, 8 in the room of
 * hopelessness, 9 bridge of hope, 10 fighting Tolna, 11 Tolna is human again, 12 back on the surface, 13 complete.
 *
 * A room left unfinished starts again (nothing inside one is saved); a finished one leads on to the next. Rewards:
 * 1 Quest point, 500 Defence and Hitpoints experience, 500 coins and the training caves under the rift.
 */
const Common = require("../soulsbane/Common.SoulsBane");
const createSoulsBaneScenes = require("../soulsbane/Scenes.SoulsBane");
const createRift = require("../soulsbane/Rift.SoulsBane");
const createRageRoom = require("../soulsbane/Rage.SoulsBane");
const createFearRoom = require("../soulsbane/Fear.SoulsBane");
const createConfusionRoom = require("../soulsbane/Confusion.SoulsBane");
const createHopeRoom = require("../soulsbane/Hope.SoulsBane");
const createTolnaRoom = require("../soulsbane/Tolna.SoulsBane");
const registerSoulsBaneCombat = require("../soulsbane/Combat.SoulsBane");
const buildJournal = require("../soulsbane/Journal.SoulsBane");
const Talk = require("../soulsbane/Talk.SoulsBane");

const { STAGE, VARBIT, NPC, PAGE } = Common;
const OWED_CUTSCENE_ATTRIBUTE = "souls-bane:cutscene-owed";
const TRANSCRIPT_STEP = { RESCUE: "yRpBoz", COMPLETE: "xHblVY" };

const LOC = {
  RACKS: new Set([13993, 13994, 13995, 13996, 13997, 13998]),
  TUNNEL: 13882, // anger -> fear, behind the flames
  LIT_HOLE: new Set([13898, 13899, 13900]), // fear -> confusion
  BRIDGE_EXIT: 13933, // hopelessness -> Tolna
  WAYS_UP: new Set([13878, 13901, 13904, 13932, 13879]), // each room's own way back to the surface
  SIGN: 14001,
};
/** What the rooms left behind, cleared as the quest ends (rsprox ef167fcf tick 4241). */
const ROOM_VARBITS = [VARBIT.FEAR_HOLE, ...[0, 1, 2, 3, 4].map((door) => VARBIT.CONFUSION_DOOR + door), VARBIT.FEAR_KILLS, VARBIT.HOPE_KILLS,
  ...[0, 1, 2].map((head) => VARBIT.TOLNA_HEAD_DEAD + head)];
/** A confusing door's multi-loc forms: base 13907 shows 13913 closed and 13914 open, and so on. */
const FIRST_DOOR = 13907;
const FIRST_DOOR_FORM = 13913;
const LAST_DOOR_FORM = 13924;

const LAUNA_VARIANTS = new Map([
  [STAGE.STARTED, "talking-with-launa-to-start-talking-with-launa-before-going-down"],
  [STAGE.RAGE, "room-of-rage-talking-to-launa-after-entering-the-room-of-fear"],
  [STAGE.RAGE_DONE, "room-of-rage-talking-to-launa-after-watching-the-cutscene-of-tolna-leaving"],
  [STAGE.FEAR, "room-of-fear-talking-to-launa-after-entering-the-room-of-fear"],
  [STAGE.FEAR_DONE, "room-of-fear-talking-to-launa-after-completing-the-room-of-fear"],
  [STAGE.CONFUSION, "room-of-confusion-talking-to-launa-after-entering-the-room-of-confusion"],
  [STAGE.CONFUSION_DONE, "room-of-confusion-talking-to-launa-after-completing-the-confusion-room"],
  [STAGE.HOPELESS, "room-of-hopelessness-talking-to-launa-after-entering-the-room-of-hopelessness"],
  [STAGE.HOPELESS_DONE, "room-of-hopelessness-launa-after-the-hopelessness-room"],
  [STAGE.TOLNA, "finding-tolna-talking-to-launa"],
  [STAGE.TOLNA_HUMAN, "finding-tolna-talking-to-launa-after-defeating-tolna-s-body"],
  [STAGE.RESCUED, "finding-tolna-talking-to-launa-after-defeating-tolna-s-body"],
]);

module.exports = function registerSoulsBaneQuest(api) {
  const { BonusManager, ChatType, Flag, ItemIdentifiers, Location, Skill, WeaponInterfaceManager } = api.core;
  const { giveReward, questStartMessage, refreshQuestList, registerQuest } = require("../QuestRuntime");

  const ctx = { stage, setStage, oweCutscene, owesCutscene, roomLeft, weaponChanged, spam };
  const S = ctx.S = createSoulsBaneScenes(api, ctx);
  const rift = ctx.rift = createRift(api, ctx);
  const rage = ctx.rage = createRageRoom(api, ctx);
  const fear = ctx.fear = createFearRoom(api, ctx);
  const confusion = ctx.confusion = createConfusionRoom(api, ctx);
  const hope = ctx.hope = createHopeRoom(api, ctx);
  const tolna = ctx.tolna = createTolnaRoom(api, ctx);

  // ==========================================================================
  // Progress
  // ==========================================================================

  function stage(player) {
    return quest.getStage(player);
  }

  function setStage(player, value) {
    if (stage(player) < value) quest.setStage(player, value);
  }

  /** The scene a finished room ends on is still to be seen: its way out plays it (soulbane_watchedcutscene). */
  function oweCutscene(player, owed) {
    player.setAttribute(OWED_CUTSCENE_ATTRIBUTE, owed);
    S.setVarbit(player, VARBIT.CUTSCENE_WATCHED, owed ? 0 : 1);
  }

  function owesCutscene(player) {
    return player.getAttribute(OWED_CUTSCENE_ATTRIBUTE) === true;
  }

  function spam(player, text) {
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  }

  function weaponChanged(player) {
    WeaponInterfaceManager.assign(player);
    BonusManager.update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  /** However the player left the rift: rack weapons and overlays stay below. */
  function roomLeft(player) {
    rage.left(player);
  }

  /** The surface follows the saved stage; the rooms set their own varbits as they open. */
  function syncSurface(player) {
    const rescued = stage(player) >= STAGE.RESCUED ? 1 : 0;
    rift.syncRope(player);
    S.setVarbit(player, VARBIT.TOLNA_SURFACE, rescued);
    S.setVarbit(player, VARBIT.LAUNA_GONE, rescued);
    S.setVarbit(player, VARBIT.SIGNS, quest.isComplete(player) ? 1 : 0);
    S.setVarbit(player, VARBIT.CUTSCENE_WATCHED, owesCutscene(player) ? 0 : 1);
  }

  /** Where a save may stand from when the rooms were on the shared map: Tolna's was in today's training caves. */
  function inQuestRooms(player) {
    const at = player.getLocation();
    const x = at.getX(), y = at.getY();
    return (x >= 3008 && x <= 3071 && y >= 5184 && y <= 5247) || (x >= 3072 && x <= 3103 && y >= 5184 && y <= 5215)
      || (x >= 2960 && x <= 2999 && y >= 5192 && y <= 5231)
      || (stage(player) < STAGE.RESCUED && x >= 3072 && x <= 3135 && y >= 5248 && y <= 5311);
  }

  function login({ player }) {
    if (!player) return;
    refreshQuestList(player);
    rage.returnWeapon(player); // a server stopped mid-room saves it on the player
    syncSurface(player);
    if (inQuestRooms(player)) player.moveTo(new Location(...Common.SURFACE));
  }

  // ==========================================================================
  // Conversations
  // ==========================================================================

  function talkToLauna({ player, npc, npcId }) {
    const at = stage(player);
    if (at >= STAGE.COMPLETE) return false;
    Talk.play(api, player, npc, npcId, LAUNA_VARIANTS.get(at) ?? "talking-with-launa-to-start");
  }

  function talkToBrana({ player, npc, npcId }) {
    const at = stage(player);
    if (at < STAGE.TOLNA) return false;
    Talk.play(api, player, npc, npcId, at >= STAGE.TOLNA_HUMAN
      ? "finding-tolna-talking-to-brana-after-defeating-tolna-s-body" : "finding-tolna-talking-to-brana");
  }

  /** The message with the line, as in rsprox 00053d5d tick 395 and ef167fcf tick 1714. */
  function startQuest(event) {
    const { player } = event;
    if (!Talk.starts(event) || stage(player) >= STAGE.STARTED) return;
    setStage(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, PAGE));
  }

  function dialogueAction(event) {
    if (event.stepId !== TRANSCRIPT_STEP.RESCUE && event.stepId !== TRANSCRIPT_STEP.COMPLETE) return;
    event.handled = true;
    event.end = true;
    if (event.stepId === TRANSCRIPT_STEP.RESCUE) tolna.rescue(event.player);
    else if (stage(event.player) === STAGE.RESCUED) quest.complete(event.player);
  }

  /** Tolna on the path below and by the rift; after the quest from his own page. */
  function talkToTolna({ player, npc, npcId }) {
    if (S.runOf(player) && stage(player) === STAGE.TOLNA_HUMAN) {
      tolna.talkToHuman(player, npc);
      return;
    }
    if (stage(player) < STAGE.RESCUED) return false;
    if (quest.isComplete(player)) Talk.play(api, player, npc, npcId, "after-a-soul-s-bane", { page: Talk.AFTER_PAGE });
    else Talk.play(api, player, npc, npcId, "talking-to-tolna-on-the-surface");
  }

  // ==========================================================================
  // Scenery
  // ==========================================================================

  const doorBase = (id) => (id >= FIRST_DOOR_FORM && id <= LAST_DOOR_FORM ? FIRST_DOOR + ((id - FIRST_DOOR_FORM) >> 1) : id);

  function useScenery(event) {
    const { player, objectId } = event;
    const shown = event.definition?.id ?? objectId;
    const is = (ids) => (ids instanceof Set ? ids.has(objectId) || ids.has(shown) : ids === objectId || ids === shown);
    const door = doorBase(objectId);
    const hole = objectId - createFearRoom.FIRST_HOLE;
    if (is(createRift.EDGES)) rift.enter(player, objectId, event.location);
    else if (is(LOC.WAYS_UP)) rift.askToLeave(player);
    else if (is(LOC.RACKS)) rage.useRack(player);
    else if (is(LOC.TUNNEL)) rage.takeTunnel(player);
    else if (hole >= 0 && hole < createFearRoom.HOLES.length) fear.lookInside(player, objectId);
    else if (is(LOC.LIT_HOLE)) fear.takeHole(player);
    else if (createConfusionRoom.DOORS.has(door)) confusion.enterDoor(player, door);
    else if (is(LOC.BRIDGE_EXIT)) tolna.approach(player);
    else if (objectId === LOC.SIGN) rift.readSign(player);
    else return;
    event.handled = true;
  }

  function useRope(event) {
    if (event.itemId !== createRift.ROPE || !createRift.EDGES.has(event.objectId)) return;
    if (rift.attachRope(event.player)) event.handled = true;
  }

  // ==========================================================================
  // Fights
  // ==========================================================================

  const ROOMS_BY_KIND = { reaper: fear, confusion, hopeless: hope, tolna, anger: rage };

  function hitQueued({ player, target, hit }) {
    const meta = S.metaOf(target);
    if (meta?.kind === "anger" && meta.run.player === player) rage.hitQueued(meta.run, meta, hit);
  }

  function hitLands({ npc, hit }) {
    const meta = S.metaOf(npc);
    if (meta?.kind === "confusion") confusion.hitLands(meta.run, meta, hit);
  }

  function hitResolved({ attacker, target }) {
    const meta = S.metaOf(target);
    if (meta?.kind === "hopeless" && attacker === meta.run.player) hope.hitLanded(meta.run);
    if (meta?.kind === "confusion") confusion.hitLanded(meta);
    if (meta?.kind === "tolna") tolna.hitLanded(meta.run, meta);
  }

  function beforeDeath(event) {
    const meta = S.metaOf(event.npc);
    if (!meta || meta.dead) return;
    ROOMS_BY_KIND[meta.kind].dying?.(meta.run, meta, event);
    if (event.preventDeath) return;
    meta.dead = true;
    // A kill counts the tick after its last hit, whoever dealt it (a late poison too), while the monster still falls.
    S.Scenes.later(meta.run.scene, 1, () => {
      if (!meta.run.monsters.delete(meta.npc)) return;
      ROOMS_BY_KIND[meta.kind].killed(meta.run, meta);
    });
  }

  function gainExperience(event) {
    const run = S.runOf(event.player);
    if (run && rage.blocksExperience(run, event.skill)) event.allow = false;
  }

  // Wiki, Anger sword: "This weapon cannot be taken from the room", so a death does not take one out either, or keep it
  // in place of an item of the player's own.
  const isRackWeapon = (item) => createRageRoom.WEAPON_IDS.has(item?.getId?.());

  function loseRackWeapon(event) {
    if (isRackWeapon(event.item)) event.handled = true;
  }

  function neverKeepRackWeapon(event) {
    if (isRackWeapon(event.item)) event.keep = false;
  }

  /** For the Items Kept on Death screen: `items:never-kept-on-death` { item, neverKept }. */
  function answerNeverKept(query) {
    if (isRackWeapon(query.item)) query.neverKept = true;
  }

  function ate({ player }) {
    hope.ate(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  function grantReward(player) {
    // registerQuest adds the first coin.
    giveReward(player, ItemIdentifiers.COINS, 499);
    player.getSkillManager().addExperiences(Skill.DEFENCE, 500);
    player.getSkillManager().addExperiences(Skill.HITPOINTS, 500);
    for (const id of ROOM_VARBITS) S.setVarbit(player, id, 0);
    syncSurface(player);
  }

  api.persistAttribute(createRift.ROPE_ATTRIBUTE, 0);
  api.persistAttribute(OWED_CUTSCENE_ATTRIBUTE, false);

  const quest = registerQuest(api, {
    combatNpcIds: () => [NPC.BEAR, NPC.UNICORN, NPC.RAT, NPC.GOBLIN, NPC.REAPER, ...NPC.CONFUSION, ...NPC.HOPELESS, ...NPC.HEADS],
    key: "a_souls_bane",
    name: "A Soul's Bane",
    varpId: 709,
    varbitId: VARBIT.PROGRESS,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.DEFENCE.getIndex(), amount: 500, label: "Defence" },
      { skillId: Skill.HITPOINTS.getIndex(), amount: 500, label: "Hitpoints" },
    ],
    rewardItemId: ItemIdentifiers.COINS,
    // The scroll and its jingle, the same in rsprox 00053d5d (tick 3379) and ef167fcf (tick 4241).
    rewardItemLabel: "500 Coins",
    otherRewards: ["Access to Tolna's Rift"],
    rewardOrder: ["other", "xp", "item"],
    scrollItemId: ItemIdentifiers.ANGER_SWORD,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    buildJournal: (player) => buildJournal(stage(player)),
    onReward: grantReward,
  });

  registerSoulsBaneCombat(api);
  api.onInterfaceActionClick(Talk.onContinue);
  api.onCustomEvent("interface:opened", Talk.onWindow);
  api.onCustomEvent("npc-dialogue:line", startQuest);
  api.onCustomEvent("npc-dialogue:line", Talk.holdLine);
  api.onCustomEvent("npc-dialogue:choice", Talk.holdChoice);
  api.onCustomEvent("npc-dialogue:menu", Talk.holdMenu);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onNpcInteraction("Launa", { "Talk-to": talkToLauna });
  api.onNpcInteraction("Brana", { "Talk-to": talkToBrana });
  api.onNpcInteraction("Tolna", { "Talk-to": talkToTolna });
  api.onObjectInteraction(useScenery);
  api.onItemOnObject(useRope, { noted: false });
  api.onCustomEvent("combat:hit-queued", hitQueued);
  api.onNpcHitModify(hitLands);
  api.onCombatHitResolved(hitResolved);
  api.onNpcBeforeDeath(beforeDeath);
  api.onCanGainExperience(gainExperience);
  api.onPlayerDeathItemDrop(loseRackWeapon);
  api.onShouldKeepItemOnDeath(neverKeepRackWeapon);
  api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
  api.onCustomEvent("food:eaten", ate);
  api.onPlayerLogin(login);
};
