/**
 * Death to the Dorgeshuun (members): registration, saved state and hooks. The quest itself is in plugins/quests/deathtothedorgeshuun/:
 *
 * - Script: stages, flags, and the transcript page's lines as scripts of the quest's own;
 * - Stagehand: cut scenes and copies of the map; Follower: Zanik at the player's side or in the castle cellar;
 * - Tour: Mistag's favour, the robes and Lumbridge; Hideout: the H.A.M. base, its cell and Zanik's body;
 *   Infiltration: the five guards under the trapdoor; Storeroom: the storerooms there once the player has been
 *   caught (their patrols, doors and keys); Tears: Juna's scenes and the meeting; Mill and Fight: the
 *   crate, Sigmund, the machine and the way home; Journal.
 *
 * Saved: the stage (Script's STAGE; live's varbit 2258 is sent from it), flags in "quest.death_to_the_dorgeshuun.bits",
 * how many store-room guards are dead (0-5) in ".guards" (an older save may hold a bitmask, marked by 32), and the mill's guards as a bitmask.
 *
 * Sources: two RSProx recordings of the whole quest, the OSRS Wiki's quest, Quick guide and transcript pages, and the
 * cache for ids and placements.
 */
const { PAGE, STAGE, BIT, wireStage, createScript } = require("../deathtothedorgeshuun/Script.DeathToTheDorgeshuun");
const { createStagehand } = require("../deathtothedorgeshuun/Stagehand.DeathToTheDorgeshuun");
const { createFollower } = require("../deathtothedorgeshuun/Follower.DeathToTheDorgeshuun");
const { createTour } = require("../deathtothedorgeshuun/Tour.DeathToTheDorgeshuun");
const { createHideout } = require("../deathtothedorgeshuun/Hideout.DeathToTheDorgeshuun");
const { createInfiltration } = require("../deathtothedorgeshuun/Infiltration.DeathToTheDorgeshuun");
const { createTears } = require("../deathtothedorgeshuun/Tears.DeathToTheDorgeshuun");
const { createMill } = require("../deathtothedorgeshuun/Mill.DeathToTheDorgeshuun");
const { createJournal } = require("../deathtothedorgeshuun/Journal.DeathToTheDorgeshuun");

const VARP_DTTD = 794; // "dttd"
const VARBIT_DTTD_MAIN = 2258;
const VARBIT_ZANIK_CORPSE = 2271;
/** The flags live keeps in varbits of their own. */
const BIT_VARBITS = [
  [2259, BIT.DUKE], [2260, BIT.AERECK], [2261, BIT.GOBLIN], [2262, BIT.COMMON], [2263, BIT.SUN], [2265, BIT.SHOP],
  [2268, BIT.HEARD_DEACON], [2269, BIT.TALKED_JOHANHUS],
];
const START_HOOK = "quest:death-to-the-dorgeshuun:start";
const BITS_ATTRIBUTE = "quest.death_to_the_dorgeshuun.bits";
const GUARDS_ATTRIBUTE = "quest.death_to_the_dorgeshuun.guards";
/** Marks a saved ".guards" as a bitmask of the guards shot, as it was kept for a while. */
const GUARDS_BITMASK = 1 << 5;
const MILL_GUARDS_ATTRIBUTE = "death-to-the-dorgeshuun:mill-guards-dead";
const CASTLE_CELLAR = { minX: 3202, maxX: 3230, minY: 9610, maxY: 9630 };
/** The H.A.M. base's trapdoor: its multiloc, open or shut. */
const HAM_TRAPDOOR = 5492;
const HAM_ENTRANCE = { x: 3166, y: 3252 };
const JUNA_LOC_NAME = "<col=ffff00>Juna</col>";

module.exports = function registerDeathToTheDorgeshuunQuest(api) {
  const { Equipment, ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O, Skill } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");

  const HAM = {
    SHIRT: [I.HAM_SHIRT, I.HAM_SHIRT_2], ROBE: [I.HAM_ROBE, I.HAM_ROBE_2], HOOD: [I.HAM_HOOD, I.HAM_HOOD_2],
    CLOAK: [I.HAM_CLOAK, I.HAM_CLOAK_2], LOGO: [I.HAM_LOGO, I.HAM_LOGO_2], GLOVES: [I.HAM_GLOVES, I.HAM_GLOVES_2],
    BOOTS: [I.HAM_BOOTS, I.HAM_BOOTS_2],
  };
  const HAM_SLOTS = {
    SHIRT: Equipment.BODY_SLOT, ROBE: Equipment.LEG_SLOT, HOOD: Equipment.HEAD_SLOT, CLOAK: Equipment.CAPE_SLOT,
    LOGO: Equipment.AMULET_SLOT, GLOVES: Equipment.HANDS_SLOT, BOOTS: Equipment.FEET_SLOT,
  };
  const PIECES = Object.keys(HAM);

  let quest;
  /** player -> whether the client shows Zanik's body outside the base. */
  const bodyShown = new WeakMap();

  // ==========================================================================
  // State
  // ==========================================================================

  const attribute = (player, key) => Number(player.getAttribute(key)) || 0;
  const bits = (player) => attribute(player, BITS_ATTRIBUTE);
  const stage = (player) => quest.getStage(player);

  function setBit(player, bit, on = true) {
    const before = bits(player);
    const after = on ? before | bit : before & ~bit;
    if (before === after) return;
    player.setAttribute(BITS_ATTRIBUTE, after);
    sync(player);
  }

  function setCount(player, key, value) {
    player.setAttribute(key, value | 0);
    sync(player);
  }

  function sync(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_DTTD_MAIN, wireStage(stage(player), bits(player)));
    for (const [id, bit] of BIT_VARBITS) sender.sendVarbit(id, bits(player) & bit ? 1 : 0);
    syncBody(player, true);
    ctx.follower.syncCellar(player);
    ctx.hideout.sync(player);
    ctx.infiltration.sync(player);
    ctx.mill.sync(player);
  }

  function syncBody(player, always = false) {
    const shown = ctx.hideout.bodyLies(player);
    if (!always && bodyShown.get(player) === shown) return;
    bodyShown.set(player, shown);
    player.getPacketSender().sendVarbit(VARBIT_ZANIK_CORPSE, shown ? 1 : 0);
  }

  const equippedId = (player, slot) => {
    const id = player.getEquipment().get(slot)?.getId?.();
    return id > 0 ? id : undefined;
  };
  /** Zanik as she follows the player: plain, robed, ready to fight (the cellar's 4507 is the NPC talked to). */
  const ZANIK_FORMS = new Set([N.ZANIK_7, N.ZANIK_8, N.ZANIK_10]);
  const hamPieces = (player, piece) => HAM[piece].reduce((sum, id) => sum + player.getInventory().getAmount(id), 0);

  const ctx = {
    stage, bits, setBit, sync, hamPieces,
    hasBit: (player, bit) => (bits(player) & bit) !== 0,
    advance: (player, to) => { if (stage(player) < to) quest.setStage(player, to); },
    complete: (player) => { if (!quest.isComplete(player)) quest.complete(player); },
    guards(player) {
      const saved = attribute(player, GUARDS_ATTRIBUTE);
      if (!(saved & GUARDS_BITMASK)) return Math.min(saved, 5);
      let count = 0;
      for (let shot = saved & (GUARDS_BITMASK - 1); shot; shot &= shot - 1) count++;
      return count;
    },
    setGuards: (player, count) => setCount(player, GUARDS_ATTRIBUTE, count),
    millGuards: (player) => attribute(player, MILL_GUARDS_ATTRIBUTE),
    setMillGuards: (player, mask) => setCount(player, MILL_GUARDS_ATTRIBUTE, mask),
    hasQuest(player, key) {
      const request = { player, key, complete: null };
      api.emitCustomEvent("quest:is-complete", request);
      return request.complete === true;
    },
    // One set may be worn (issue #8247): the other, carried, is the one she takes.
    hasTwoRobeSets: (player) => PIECES.every((piece) => hamPieces(player, piece) >= 1
      && hamPieces(player, piece) + (HAM[piece].includes(equippedId(player, HAM_SLOTS[piece])) ? 1 : 0) >= 2),
    takeOneRobeSet(player) {
      const inventory = player.getInventory();
      for (const piece of PIECES) inventory.deleteNumber(HAM[piece].find((id) => inventory.getAmount(id) > 0), 1);
    },
    wearingHam: (player) => PIECES.every((piece) => HAM[piece].includes(equippedId(player, HAM_SLOTS[piece]))),
    handsFree: (player) => equippedId(player, Equipment.WEAPON_SLOT) === undefined && equippedId(player, Equipment.SHIELD_SLOT) === undefined,
    freeSlots: (player) => player.getInventory().getFreeSlots(),
  };
  const script = ctx.script = createScript(api);
  ctx.PET_WITH_CRATE = "You can't drop your follower while holding the heavy crate.";
  const stagehand = ctx.stagehand = createStagehand(api, script);
  const follower = ctx.follower = createFollower(api, ctx);
  const tour = ctx.tour = createTour(api, ctx);
  const hideout = ctx.hideout = createHideout(api, ctx);
  const infiltration = ctx.infiltration = createInfiltration(api, ctx);
  const storeroom = require("../deathtothedorgeshuun/Storeroom.DeathToTheDorgeshuun")(api, {
    zone: infiltration.STOREROOMS, snipeDone: (player) => stage(player) >= STAGE.CAUGHT, wearingRobes: (player) => ctx.wearingHam(player),
  });
  const tears = ctx.tears = createTears(api, ctx);
  const mill = ctx.mill = createMill(api, ctx);
  stagehand.onChange(follower.sync);

  // ==========================================================================
  // Talking
  // ==========================================================================

  const FOLLOWERS = new Set([N.ZANIK, N.ZANIK_7, N.ZANIK_8, N.ZANIK_10]);

  function inCastleCellar(player) {
    const at = player.getLocation();
    return at.getX() >= CASTLE_CELLAR.minX && at.getX() <= CASTLE_CELLAR.maxX && at.getY() >= CASTLE_CELLAR.minY && at.getY() <= CASTLE_CELLAR.maxY;
  }

  function talkZanik({ player, npcId, npc }) {
    const now = stage(player);
    if (now <= 0) return false;
    if (infiltration.roomOf(player)) return infiltration.talkZanik(player, npc);
    if (mill.cellarOf(player)) return mill.talkZanik(player, npcId, npc);
    // 4506 waits in the castle cellar, and is Land of the Goblins' Zanik at the fairy ring.
    if (!FOLLOWERS.has(npcId)) return npcId === N.ZANIK_6 && inCastleCellar(player) && tour.talkCellar(player, npcId, npc);
    if (now === STAGE.COMPLETE) return startTranscript(api, player, npcId, "Zanik", "standard-dialogue", undefined, npc);
    if (now === STAGE.TOURING) return tour.talkOnTour(player, npcId, npc);
    if (now >= STAGE.TOUR_DONE && now <= STAGE.TRAPDOOR) return hideout.talkZanik(player, npcId, npc);
    return mill.talkZanik(player, npcId, npc);
  }

  const TALK = {
    Mistag: tour.talkMistag, Kazgar: tour.talkKazgar, Zanik: talkZanik, "Duke Horacio": tour.talkDuke, "Father Aereck": tour.talkAereck,
    Man: tour.talkCommoner, Woman: tour.talkCommoner, "Shop keeper": tour.talkShop, "Shop assistant": tour.talkShop, Goblin: tour.talkGoblin,
    "H.A.M. Guard": hideout.talkMember, "H.A.M. Member": (event) => mill.talkWorker(event) || hideout.talkMember(event),
    "Johanhus Ulsbrecht": hideout.talkJohanhus, Sigmund: hideout.talkSigmund, "Jimmy the Chisel": hideout.talkJimmy,
    Guard: (event) => storeroom.talkGuard(event) || infiltration.talkGuard(event), Dwarf: mill.talkDwarf, Juna: tears.talkJuna,
  };
  for (const name of ["Cook", "Hans", "Bob", "Lumbridge Guide", "Millie Miller", "Father Urhney", "Gee", "Donie", "Fred the Farmer", "Candle seller", "Border Guard"]) {
    TALK[name] = tour.talkOptional;
  }
  for (const name of ["Cadmus", "Wilfred", "Captain Harlan", "Feoras", "Monlum", "Finlay"]) TALK[name] = tour.talkTutor;

  // After the quest the cave goblin guards greet the player kindly instead of ordering
  // them out of the mines (Transcript:Cave goblin guard, after-completion variant).
  function guardVariant({ npcId, player }) {
    if (npcId !== N.CAVE_GOBLIN_GUARD && npcId !== N.CAVE_GOBLIN_GUARD_2) return null;
    return quest.isComplete(player)
      ? { page: "Cave goblin guard", variant: "after-completion-of-death-to-the-dorgeshuun-standard-dialogue" }
      : null;
  }

  function answerCondition(event) {
    if (Array.isArray(event.pages) && !event.pages.some((entry) => entry?.page === PAGE)) return null;
    for (const part of [tour, hideout, tears, mill]) {
      const answer = part.answer(event);
      if (answer !== null) return answer;
    }
    return null;
  }

  /**
   * The head a speaker's line shows (issue #8247): a scene's own (`state.heads`), and else Zanik's as she follows,
   * plain, in her robes or ready to fight (captured at every stage: 1002637 ticks 367-2992, 1002638 ticks 182-654),
   * whoever the player is talking to.
   */
  function head(request) {
    const { player, step } = request;
    if (request.speakerId !== undefined || step?.type !== "line" || !script.onPage(request)) return;
    const scene = stagehand.get(player);
    const named = scene?.heads?.[step.speaker];
    if (named !== undefined) {
      request.speakerId = named;
      return;
    }
    if (step.speaker !== "Zanik") return;
    const shown = [scene?.cast?.zanik, follower.npc(player)].find((npc) => npc?.isRegistered?.() && ZANIK_FORMS.has(npc.getContentId(player)));
    const id = shown?.getContentId(player) ?? follower.formId(player);
    const her = follower.npc(player);
    if (request.definition?.getName?.() !== "Zanik" || (her != null && request.npc === her)) request.speakerId = id;
  }

  function handleLine(request) {
    head(request);
    script.handleLine(request);
    for (const part of [tour, hideout, tears, mill]) part.handleLine(request);
  }

  function handleAction(event) {
    script.handleAction(event);
    if (event.handled) return;
    for (const part of [tour, hideout, infiltration, tears, mill]) part.handleAction(event);
  }

  function handleHook({ player, hook }) {
    if (hook === START_HOOK && stage(player) === 0) quest.setStage(player, STAGE.STARTED);
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  const OBJECTS = new Map([
    ...[O.HIDDEN_TRAPDOOR, O.TRAPDOOR_66].map((id) => [id, hideout.useTrapdoor]),
    [O.ZANIK_2, hideout.inspectBody],
    ...[O.LARGE_DOOR_51, O.LARGE_DOOR_52].map((id) => [id, infiltration.listen]),
    [O.CRACK_8, infiltration.squeeze], [O.DOOR_362, infiltration.useDoor],
    [O.LADDER_186, (event) => { event.handled = true; infiltration.climbUp(event.player); }],
    [O.CRATE_125, (event) => mill.searchCrate(event, true)], [O.CRATE_121, (event) => mill.searchCrate(event, false)],
    [O.DRILLING_MACHINE, mill.useMachine], [O.LADDER_185, mill.climbUp],
    ...[O.TUNNEL_19, O.TUNNEL_20].map((id) => [id, mill.useTunnel]),
  ]);

  function useObject(event) {
    if (!event.handled) OBJECTS.get(event.definition?.id ?? event.objectId)?.(event);
  }

  function beforeObject(event) {
    const { objectId, location } = event;
    if (event.handled) return;
    if (objectId === HAM_TRAPDOOR && location?.x === HAM_ENTRANCE.x && location?.y === HAM_ENTRANCE.y && event.option === "Climb-down") tour.enterBase(event);
    else if (objectId === O.DOOR_176 || objectId === O.DOOR_177) tour.enterCity(event);
    // Before LocTeleports, whose recorded way down is for everyone.
    else if (event.definition?.id === O.TRAPDOOR_64 || event.definition?.id === O.TRAPDOOR_65) mill.useTrapdoor(event);
  }

  // ==========================================================================
  // Sessions
  // ==========================================================================

  function tick({ player }) {
    if (stage(player) <= 0) return;
    const now = stage(player);
    if (now >= STAGE.COMPLETE) {
      follower.sync(player);
      return;
    }
    // Caught, and the scene went some other way: they have still been in the cell.
    if (now === STAGE.CAUGHT && !stagehand.isPlaying(player)) ctx.advance(player, STAGE.JAILED);
    follower.sync(player);
    syncBody(player);
    mill.tick(player);
    tears.tick(player);
    if (stagehand.isPlaying(player)) return;
    tour.tick(player);
    hideout.tick(player);
  }

  function login({ player }) {
    // Saved in the storerooms themselves, as they could be before their copy: the guards there are for later.
    if (stage(player) === STAGE.TRAPDOOR && infiltration.inStorerooms(player)) player.moveTo(new api.core.Location(...infiltration.EXIT));
    sync(player);
    follower.sync(player);
    refreshQuestList(player);
  }

  function logout(event) {
    if (!event.player) return;
    stagehand.loggedOut(event);
    follower.despawn(event.player);
  }

  function stageChanged({ player, key }) {
    if (key !== quest.key) return;
    sync(player);
    follower.sync(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(GUARDS_ATTRIBUTE);
  api.persistAttribute(MILL_GUARDS_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "death_to_the_dorgeshuun",
    name: "Death to the Dorgeshuun",
    varpId: VARP_DTTD,
    varbitId: VARBIT_DTTD_MAIN,
    varbitValue: (value, player) => wireStage(value, player ? bits(player) : 0),
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.THIEVING.getIndex(), amount: 2000, label: "Thieving" },
      { skillId: Skill.RANGED.getIndex(), amount: 2000, label: "Ranged" },
    ],
    // The captured scroll: its lines' order, and Zanik's body as its model.
    otherRewards: ["Access to Dorgesh-Kaan"],
    rewardOrder: ["other", "xp"],
    scrollItemId: I.ZANIK,
    scrollItemPosition: [78, 128],
    buildJournal: createJournal(ctx),
    onReward(player) {
      player.getSkillManager().addExperiences(Skill.THIEVING, 2000);
      player.getSkillManager().addExperiences(Skill.RANGED, 2000);
    },
  });

  for (const [name, talk] of Object.entries(TALK)) api.onNpcInteraction(name, { "Talk-to": talk });
  api.onObjectInteraction(JUNA_LOC_NAME, { "Talk-to": tears.talkJuna });
  api.onObjectInteraction(useObject);
  api.onBeforeObjectInteraction(beforeObject);
  api.onItemAction("Zanik", { Drop: hideout.dropBody });
  api.onSpellOnItem(hideout.castOnBody);
  api.onCanEquip(mill.handsFull);
  api.onCanUnequip(mill.handsFull);
  api.onNpcHitModify(mill.hitTaken);
  api.onNpcBeforeDeath(mill.dying);
  api.onNpcDeath(mill.guardDied);
  api.onPlayerBeforeDeath(mill.beforeDeath);

  api.onNpcDialogueVariant(guardVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:hook", handleHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:random", tour.chatter);
  api.onCustomEvent("npc-dialogue:menu", hideout.menu);
  api.onCustomEvent("npc-dialogue:menu", tour.menu);
  api.onCustomEvent("npc-dialogue:choice", tour.chosen);
  api.onCustomEvent("npc-dialogue:choice", tears.chosen);
  api.onCustomEvent("door:toggle", infiltration.useDoor);
  api.onCustomEvent("ladders:climb", infiltration.claimLadder);
  api.onCustomEvent("loc-teleports:arrived", hideout.climbedOut);
  api.onCustomEvent("teleport:landed", follower.teleported);
  api.onCustomEvent("pets:can-drop", follower.refusePet);
  api.onCustomEvent("follower:call", follower.call);
  api.onCustomEvent("movement:follow-blocked", follower.blocked);
  api.onCustomEvent("interface:close", stagehand.protect);
  api.onCustomEvent("player:world-input", stagehand.protect);
  api.onCustomEvent("player:bootstrap-complete", ({ player }) => sync(player));
  api.onCustomEvent("quest:stage-changed", stageChanged);

  api.onServerStartup(mill.startWorkers);
  api.onPlayerProcess(tick);
  api.onPlayerLogin(login);
  api.onPlayerLogout(logout);
};
