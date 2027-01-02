/**
 * Contact! (members).
 *
 * The words come from the "Contact!" transcript page (plus the "Jex", "Osman"
 * and "Sophanem Guard" pages for their post-quest follow-ups); this plugin
 * supplies the variant selectors for the High Priest, Jex, the Sophanem guards,
 * Maisa and Osman, the prose-condition answers (requirements, tinderbox/torch
 * purchases, Maisa's Prince Ali quiz, the Keris hand-out), the three cut scenes,
 * the temple cellar/dungeon route, Kaleef's body, the Giant Scarab fight and the
 * completion reward.
 *
 * Varps/varbits (evidence: `yarn --cwd server dump:cs2 4024` and
 * `lookup-gameval varbit contact*` -> cache names): the stage is varbit 3274
 * ("contact", bits 0-7) on base varp 964 ("contact_master"); sibling bits used
 * here are 3275 ("contact_people_vis", cache locs 20333/20334/20345 and NPCs
 * 6167-6170 transform on it) and 3279 ("contact_been_downstairs").
 *
 * Stages (recording 101, varbit 3274): 0 not started, 10 agreed to help, 20 cut
 * scene 1 done, 30 asked about a way in from below, 40 Jex told about the
 * cellar trapdoor, 50 Kaleef's parchment read, 60 Maisa convinced, 70 Osman
 * agreed to meet, 90 cut scene 2 done, 100 Giant Scarab active, 110 scarab
 * dead, 120 Osman's account heard, 130 complete. The capture has no stage 80;
 * the second Al Kharid conversation is a confirmation, not a stage.
 *
 * Requirements (OSRS Wiki): Prince Ali Rescue and Icthlarin's Little Helper;
 * gated with quest:is-complete and answered on the "lacks the requirements"
 * condition (eHzg2g). Rewards: 1 Quest point, 7,000 Thieving XP, a bankable
 * Combat lamp, the Keris dagger (from the scarab or reclaimed from Osman), and
 * access to Sophanem's dungeon, bank and shops (contact_people_vis is set on
 * completion, which turns the cache's ruined market stalls back into the shops).
 * The lamp's Rub menu grants two 7,000 XP wishes among Attack, Strength,
 * Defence, Hitpoints, Ranged and Magic (capture 101 ticks 8619/8629 and the
 * Combat lamp transcript); varbit 3287 records 0/1/2 wishes and the lamp is
 * deleted only after the second successful wish.
 *
 * Route (capture 106029, rev 242, the main-game run; recording 101 is a Leagues run): the temple
 * ladder 20275 plays the climb and lands a tick later at 2765,5131 (after the quest beside the bank, at
 * 2799,5160: rec 331); at the trapdoor 20340 the bank
 * guard warns the player first (the whole warning once, then only "Be careful down there!"), then
 * the climb, and a tick later 2166,4409,2 with contact_been_downstairs; the maze traps
 * 20271/20272 are in ../contact/Traps.Contact.js (rec 3015); the boss ladder 20287 lands at
 * 2297,4298 after Jex and starts cut scene 3 at stage 90.
 * - The three cut scenes and the Giant Scarab fight are ../contact/Scenes.Contact.js (copies of
 *   the map, as live plays them); the scarab's and its Scarab Mage's attacks are
 *   ../contact/Boss.Contact.js. Stages 20, 90, 100, 110 and 120 are set where the capture sets
 *   them inside those scenes. The dungeon's own Scarab Mages, now and then putting a player's
 *   lights out, are ../contact/Mages.Contact.js.
 * - Stages 30 and 40 and the progress varbits (discussed_menaphos, met_maisa, osman_told,
 *   osman_met, told_priest) change on the lines the capture changes them on (LINE_PROGRESS);
 *   searching Kaleef's body sets found_kaleef and shows the parchment in an item box, and
 *   reading it (contact_scroll_blood, 498) is stage 50.
 * - Kaleef's body is the cache "Body" (Search) multi 44597; the handler refuses
 *   duplicate copies and replacements once the orders have been read.
 * - A retry after a wrong Prince Ali answer replays the full two-question
 *   conversation instead of the shorter retry variant.
 * - The Sophanem bank is shut until the quest is complete (Wiki, Sophanem bank): its booths,
 *   bankers and deposit box. The dungeon's ladder up (20281) still comes out beside it during the
 *   quest, and the bank's own ladder leads on to the temple; where live's leads then isn't known.
 * - There is no post-quest Jex variant on his page, so a completed player
 *   replays "beetle-battle-talking-to-jex".
 *
 * Source: https://oldschool.runescape.wiki/w/Contact! and
 * https://oldschool.runescape.wiki/w/Transcript:Contact!
 */

const { died } = require("../../world/Landing");
const { onNextLine } = require("../../world/NextLine");

module.exports = function registerContactQuest(api) {
  const {
    Animation,
    CountdownTask,
    DialogueChainBuilder,
    EndDialogue,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    NpcIdentifiers,
    OptionDialogue,
    Skill,
    Task,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, questStartMessage, startTranscript } = require("../QuestRuntime");
  const { createContactScenes } = require("../contact/Scenes.Contact");

  // ==========================================================================
  // Transcript pages
  // ==========================================================================

  const PAGE = "Contact!";
  const JEX_PAGE = "Jex";
  const cellar = require("../contact/Cellar.Contact")(api);

  // ==========================================================================
  // Varps / varbits
  // ==========================================================================

  const VARP_CONTACT_MASTER = 964; // "contact_master"
  const VARBIT_CONTACT = 3274; // "contact" bits 0-7
  const VARBIT_CONTACT_PEOPLE_VIS = 3275; // "contact_people_vis" bit 8
  const VARBIT_CONTACT_BANKERS_VIS = 3276; // "contact_bankers_vis" bit 9
  const VARBIT_CONTACT_BEEN_DOWNSTAIRS = 3279; // "contact_been_downstairs" bit 13
  const VARBIT_CONTACT_OSMAN_VIS = 3280; // "contact_osman_vis" bits 14-15: the cave's Osman (11568)
  const VARBIT_CONTACT_MAISA_INVIS = 3284; // "contact_maisa_invis"
  const VARBIT_NEVER_HAD_KERIS = 3286;
  const VARBIT_CONTACT_LAMP = 3287; // contact lamp wishes used (0..2)
  const VARBIT_DISCUSSED_MENAPHOS = 13866;
  const VARBIT_FOUND_KALEEF = 13867;
  const VARBIT_MET_MAISA = 13868;
  const VARBIT_OSMAN_TOLD = 13869;
  const VARBIT_OSMAN_MET = 13870;
  const VARBIT_TOLD_PRIEST = 13871;

  // ==========================================================================
  // Stages
  // ==========================================================================

  // Captured varbit 3274 values (recording 101): 10,20,30,40,50,60,70,90,100,110,120,130.
  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 10;
  const STAGE_CUTSCENE_1_DONE = 20;
  const STAGE_ASKED_ABOUT_TUNNELS = 30;
  const STAGE_JEX_TOLD = 40;
  const STAGE_BODY_SEARCHED = 50;
  const STAGE_MAISA_CONVINCED = 60;
  const STAGE_OSMAN_AGREED = 70;
  const STAGE_CAVES = 90;
  const STAGE_BOSS_FIGHT = 100;
  const STAGE_BOSS_DEAD = 110;
  const STAGE_OSMAN_TALKED = 120;
  const STAGE_COMPLETE = 130;

  // ==========================================================================
  // NPCs
  // ==========================================================================

  const HIGH_PRIEST_NPC_IDS = new Set([
    NpcIdentifiers.HIGH_PRIEST_2, // 4206, the town High Priest (cache transform)
    NpcIdentifiers.HIGH_PRIEST_4, // 11502, second Contact-indexed id
  ]);
  const JEX_NPC_ID = NpcIdentifiers.JEX; // 3875
  const MAISA_NPC_ID = NpcIdentifiers.MAISA; // 3876
  const MAISA_NPC_IDS = new Set([MAISA_NPC_ID, 6164]); // 6164 is the base multi that transforms to 3876
  // Capture 101 ticks 8078-8083: Maisa (2258,4317) is talked to across the four-block
  // chasm from the east landing (dialogue opens at 2263,4320); QH also names the
  // west side. Keep this reach on her quiz stages only; range 1 stays the default.
  const MAISA_TALK_RANGE = 10;
  const OSMAN_NPC_ID = NpcIdentifiers.OSMAN_9; // 4286, resolved content id for handlers/chatheads
  const OSMAN_GARDEN_HELP_OPTION = "i'd like to talk about sq'irks";
  // The dungeon actor spawns as the cache parent; at stage 110 varbit 3274
  // resolves 11568 contact_osman_cave_instance to 4286. The world rows use the
  // matching Al Kharid (6165) and Sophanem (6166) cache parents.
  const OSMAN_DUNGEON_NPC_ID = 11568;
  const COENUS_NPC_ID = NpcIdentifiers.COENUS; // 11499, cut scene 1 speaker
  const GIANT_SCARAB_NPC_ID = NpcIdentifiers.GIANT_SCARAB; // 797, level 191
  const SOPHANEM_GUARD_NPC_IDS = new Set([
    NpcIdentifiers.SOPHANEM_GUARD, // 3881
    NpcIdentifiers.SOPHANEM_GUARD_2, // 3882
    NpcIdentifiers.SOPHANEM_GUARD_3, // 3883
    NpcIdentifiers.SOPHANEM_GUARD_4, // 3884
  ]);
  /** Owner-only NPCs this plugin spawns (dedupe + cleanup). */
  const OWNED_NPC_IDS = new Set([
    MAISA_NPC_ID,
    OSMAN_NPC_ID,
    OSMAN_DUNGEON_NPC_ID,
    GIANT_SCARAB_NPC_ID,
  ]);

  // ==========================================================================
  // Objects (no generated identifier exists; names from the gameval loc dump)
  // ==========================================================================

  const TEMPLE_LADDER_ID = 20275; // Temple of the Lesser Gods -> the quest's cellar, or the bank after it
  const CELLAR_TRAPDOOR_ID = 20340; // bank cellar -> Sophanem dungeon
  const CELLAR_LADDER_ID = 20280; // the quest's cellar -> the temple
  const BOSS_LADDER_ID = 20287; // chasm climb-down beside the Giant Scarab
  const CAVERN_LADDER_ID = 20286; // the Giant Scarab cavern's Climb-up, back to the chasm
  const KALEEF_BODY_MULTI_ID = 44597; // cache multi -> 44046 "Body" (Search)

  // ==========================================================================
  // Items
  // ==========================================================================

  const TINDERBOX_ITEM_ID = ItemIdentifiers.TINDERBOX; // 590
  const LIT_TORCH_ITEM_ID = ItemIdentifiers.LIT_TORCH; // 594
  const TORCH_ITEM_ID = ItemIdentifiers.TORCH; // 595
  const UNLIT_TORCH_ITEM_ID = ItemIdentifiers.UNLIT_TORCH; // 596
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const KERIS_ITEM_ID = ItemIdentifiers.KERIS; // 10581
  const PARCHMENT_ITEM_ID = ItemIdentifiers.PARCHMENT; // 10585
  const COMBAT_LAMP_ITEM_ID = ItemIdentifiers.COMBAT_LAMP; // 10586

  const LAMP_WISHES = 2;
  const LAMP_XP = 7000;
  const LAMP_MENU_TITLE = "<col=000080>Which stat do you wish for?";
  const LAMP_MESSAGES = new Map([
    [Skill.ATTACK, "You wish for strengthened Attack - your wish comes true as you gain 7000 XP."],
    [Skill.STRENGTH, "You wish for strengthened Strength - your muscles bulge as you gain 7000 XP."],
    [Skill.DEFENCE, "You wish for strengthened Defence - your wish comes true as you gain 7000 XP."],
    [Skill.HITPOINTS, "You wish for strengthened Hitpoints - you feel tougher as you gain 7000 XP."],
    [Skill.RANGED, "You wish for strengthened Ranged skill - your eye becomes keener as you gain 7000 XP."],
    [Skill.MAGIC, "You wish for strengthened Magic skill - your mind feels expansive as you gain 7000 XP."],
  ]);

  const TINDERBOX_PRICE = 50;
  const TORCH_PRICE = 200;
  const KERIS_GROUND_TICKS = 18000; // t2537, within this copy only
  const KERIS_REPLACEMENT_PRICE = 20000;

  // ==========================================================================
  // Locations
  // ==========================================================================

  const CELLAR_LANDING = new Location(2765, 5131, 0);
  const BANK_LANDING = new Location(2799, 5160, 0); // rsprox 331 (rev 230, a normal world) ticks 15010 and 15165
  const TEMPLE_LANDING = new Location(3315, 2796, 0); // beside the temple ladder, as the bank's ladder lands (loc-teleports 20277)
  /** The room of the Sophanem bank: its booths, bankers and deposit box. */
  const BANK_ROOM = { minX: 2790, maxX: 2808, minY: 5156, maxY: 5176 };
  const MAZE_ENTRY = new Location(2166, 4409, 2); // captured trapdoor landing
  const BOSS_LANDING = new Location(2297, 4298, 0); // captured boss-ladder landing
  const CAVERN_LADDER_LANDING = new Location(2116, 4364, 2); // loc-teleports contact_boss_ug_ladder
  const MAISA_SPAWN = new Location(2258, 4317, 0); // Quest Helper west side of the chasm
  const OSMAN_SPAWN = new Location(2278, 4314, 0); // capture 106029 tick 2542, the post-battle Osman
  const DUNGEON = { minX: 2100, maxX: 2500, minY: 4200, maxY: 4500 };
  const AL_KHARID_OSMAN = { x: 3286, y: 3180 };
  const SOPHANEM_OSMAN = { x: 3289, y: 2818 };

  // ==========================================================================
  // State
  // ==========================================================================

  const STAGE_ATTRIBUTE = "quest.contact.stage";
  const BITS_ATTRIBUTE = "quest.contact.bits";
  const LAMP_WISHES_ATTRIBUTE = "contact:lamp-wishes";
  const BIT_HP_MENU_SEEN = 1 << 0;
  const BIT_OSMAN_MET = 1 << 1;
  const BIT_KERIS_TAKEN = 1 << 2;
  const BIT_BODY_SEARCHED = 1 << 3;
  const BIT_BEEN_DOWNSTAIRS = 1 << 4;

  const ILH_KEY = "ictlharins_little_helper";
  const PAR_KEY = "prince_ali_rescue";

  const START_PROMPT = "Start the Contact! quest?";
  const VARIANTS = {
    OPENING: "starting-out-talking-to-the-high-priest",
    BRIDGE: "starting-out-cut-scene-1-sophanem-and-menaphos-meet",
    AFTER_BRIDGE: "starting-out-talking-to-high-priest-after-the-cutscene",
    SPY: "i-spy-with-my-little-eye-cut-scene-2-osman-sneaks-into-sophanem",
    CAVERN: "beetle-battle-cut-scene-3-osman-and-maisa-speak-below-sophanem",
    OSMAN_AFTER: "beetle-battle-talking-to-osman-after-the-battle",
  };
  const CLIMB_ANIM = 827; // human_pickupfloor, before each ladder and trapdoor move
  const CLIMB_UP_ANIM = 828; // human_reachforladder, as the bank's own ladder up plays
  const BANK_SHUT = "You need to complete Contact! to use this bank."; // ours: no recording asks before then
  const BODY_SEARCH_TEXT = "You search the body and find a piece of parchment covered in blood.";
  const PARCHMENT_INTERFACE = 498; // contact_scroll_blood: the parchment's words are the cache's own

  let quest;
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const talks = require("../contact/Talk.Contact")(api);
  const scenes = createContactScenes(api, {
    PAGE,
    VARIANTS,
    COENUS_NPC_ID,
    OSMAN_NPC_ID,
    takeBusy: talks.takeBusy,
    releaseBusy: talks.release,
    bridgeFinished,
    afterBridge,
    afterSpy,
    trackBoxes,
    spyFinished,
    fightStarted,
    bossKilled,
    returnToChasm,
    osmanLeft,
  });
  /** Correct Prince Ali quiz answers so far, transient per conversation. */
  const answersRight = new WeakMap();
  /** Bank guard: has one of the questions been asked in this conversation? */
  const guardAsked = new WeakMap();
  /** Osman: has a wrong persuasion option been picked in this conversation? */
  const osmanWrong = new WeakMap();
  /** Owner-only quest NPCs, per player: { maisa, osman, boss }. */
  const trackedNpcs = new Map();
  /** Open Rub menu: { player, item, slot, wishes } so a moved/lost lamp cannot pay XP. */
  const lampSessions = new WeakMap();

  // ==========================================================================
  // Helpers
  // ==========================================================================

  function isQuestComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    return isQuestComplete(player, PAR_KEY) && isQuestComplete(player, ILH_KEY);
  }

  function bits(player) {
    const saved = player.getAttribute(BITS_ATTRIBUTE);
    // Only these five flags have ever been written. Don't coerce a corrupt value into progress.
    const mask = BIT_HP_MENU_SEEN | BIT_OSMAN_MET | BIT_KERIS_TAKEN | BIT_BODY_SEARCHED | BIT_BEEN_DOWNSTAIRS;
    return Number.isInteger(saved) && saved >= 0 && saved <= mask ? saved : 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
    if (bit === BIT_KERIS_TAKEN) player.getPacketSender().sendVarbit(VARBIT_NEVER_HAD_KERIS, 0);
  }

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  function hasTorch(player) {
    return (
      held(player, LIT_TORCH_ITEM_ID) ||
      held(player, TORCH_ITEM_ID) ||
      held(player, UNLIT_TORCH_ITEM_ID)
    );
  }

  function hasKeris(player) {
    return hasBit(player, BIT_KERIS_TAKEN) || api.core.Bank.owns(player, KERIS_ITEM_ID);
  }

  // The cave can still contain the unclaimed drop. Only recovery counts that pile.
  function canRecoverKeris(player) {
    return !hasBit(player, BIT_KERIS_TAKEN) && !ownsAnywhere(api, player, KERIS_ITEM_ID);
  }

  function norm(value) {
    return String(value ?? "").trim().toLowerCase().replace(/[.!?]+$/, "");
  }

  function npcLocation(npc) {
    return npc?.getLocation?.() ?? npc?.getSpawnLocation?.() ?? null;
  }

  function near(npc, x, y, radius = 10) {
    const location = npcLocation(npc);
    if (!location) return false;
    return (
      Math.max(Math.abs(location.getX() - x), Math.abs(location.getY() - y)) <= radius
    );
  }

  /** In the Sophanem dungeon: a scene copy's tile counts as the real one it stands for. */
  function inDungeon(npc) {
    const location = scenes.sourceOf(npc) ?? npcLocation(npc);
    if (!location) return false;
    const x = location.getX();
    const y = location.getY();
    return x >= DUNGEON.minX && x <= DUNGEON.maxX && y >= DUNGEON.minY && y <= DUNGEON.maxY;
  }

  function teleport(player, location) {
    player.moveTo(new Location(location.x, location.y, location.z));
  }

  /** Runs `callback` after `ticks`, unless the player has logged out by then. */
  function later(player, ticks, callback) {
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() === false) return;
      callback();
    }));
  }

  /** A ladder or trapdoor: the climb animation, the move a tick later (capture 106029 ticks 1162 and 2402). */
  function climb(player, then, animation = CLIMB_ANIM) {
    player.getMovementQueue().reset();
    player.performAnimation(new Animation(animation));
    later(player, 1, () => died(player) || then());
  }

  // ==========================================================================
  // Scene progress (Scenes.Contact.js calls these as each scene reaches them)
  // ==========================================================================

  /** Eight ticks after "Fire!" (capture tick 997). */
  function bridgeFinished(player) {
    if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_CUTSCENE_1_DONE);
  }

  // rsprox 101: between the burials line and "Anyway, I've let myself become distracted..." the
  // High Priest adds this quarantine sentence; the dump's variant (from the Wiki) drops it.
  const QUARANTINE_STEP = {
    type: "line",
    speaker: "High Priest",
    text: "Thankfully, since the quarantine started, the Pharaoh has still allowed the dead to be transported here if that was their wish. However, I fear he will soon prevent that as well.",
    speaker_ids: [4206, 11502, 11602, 11603, 11604, 11605],
  };

  /** Back at the temple, the High Priest takes up the talk by himself (capture tick 1004). */
  function afterBridge(player, writes) {
    const event = { player, npcId: NpcIdentifiers.HIGH_PRIEST_2 };
    if (quest.getStage(player) !== STAGE_CUTSCENE_1_DONE || !talks.play(event, VARIANTS.AFTER_BRIDGE, afterSteps, true, writes)) {
      talks.release(player, writes);
    }
  }

  function afterSpy(player, writes) {
    const event = { player, npcId: OSMAN_NPC_ID };
    if (quest.getStage(player) !== STAGE_CAVES || !talks.play(event, VARIANTS.SPY, steps => steps.slice(3), true, writes, true)) {
      talks.release(player, writes);
    }
  }

  function afterSteps(steps) {
    const out = [];
    for (const step of steps) {
      out.push(step);
      if (step.text?.includes("less traditional burials")) out.push(QUARANTINE_STEP);
    }
    return out;
  }

  /** Nineteen ticks after Jex's "Huh?" (capture tick 2120): contact 90 and the cave's Osman shown. */
  function spyFinished(player) {
    if (quest.getStage(player) === STAGE_OSMAN_AGREED) quest.setStage(player, STAGE_CAVES);
    syncOsmanVisibility(player);
  }

  /** "Uh oh..." continued (capture tick 2455). */
  function fightStarted(player) {
    if (quest.getStage(player) === STAGE_CAVES) quest.setStage(player, STAGE_BOSS_FIGHT);
    syncMaisaVisibility(player);
  }

  /** A tick after the Keris drops (capture tick 2538). */
  function bossKilled(player) {
    if (quest.getStage(player) === STAGE_BOSS_FIGHT) quest.setStage(player, STAGE_BOSS_DEAD);
  }

  function protectKeris({ player, npc, npcId, drops }) {
    if (npcId !== GIANT_SCARAB_NPC_ID || !scenes.kerisTile(player, npc)) return;
    for (const drop of drops) {
      if (drop.itemId === KERIS_ITEM_ID) {
        drop.ground = { ...drop.ground, goesGlobal: false, despawnDelay: KERIS_GROUND_TICKS };
      }
    }
  }

  /** The drop table's Keris lands on the scarab's centre tile in the copy (capture tick 2537). */
  function placeKeris(where) {
    if (where.npcId !== GIANT_SCARAB_NPC_ID || !where.player) return;
    const tile = scenes.kerisTile(where.player, where.npc);
    if (tile) where.location = tile;
  }

  /** Three ticks into "Osman leaves the cavern." (capture tick 2606). */
  function osmanLeft(player) {
    if (quest.getStage(player) === STAGE_BOSS_DEAD) quest.setStage(player, STAGE_OSMAN_TALKED);
    sendPeopleVisible(player);
    if (quest.getStage(player) === STAGE_OSMAN_TALKED) api.emitCustomEvent("contact:osman-left", { player });
    syncOsmanVisibility(player);
    syncMaisaVisibility(player);
  }

  function trackNpc(player, key, spawn) {
    let tracked = trackedNpcs.get(player);
    if (!tracked) {
      tracked = {};
      trackedNpcs.set(player, tracked);
    }
    const existing = tracked[key];
    if (existing?.isRegistered?.()) return existing;
    delete tracked[key];
    const npc = api.spawnNpc({
      id: spawn.id,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) tracked[key] = npc;
    return npc;
  }

  function removeOwnedNpcs(player) {
    const tracked = trackedNpcs.get(player);
    if (tracked) {
      for (const key of Object.keys(tracked)) {
        if (tracked[key]) api.removeNpc(tracked[key]);
        delete tracked[key];
      }
    }
    trackedNpcs.delete(player);
    const world = api.getWorld();
    if (!world?.getNpcs) return;
    for (const npc of (world.getNpcsOwnedBy?.(player) ?? world.getNpcs())) {
      if (npc?.getOwner?.() === player && OWNED_NPC_IDS.has(npc.getId?.())) api.removeNpc(npc);
    }
  }

  function ensureMaisa() {
    // Maisa 6164 is the canonical world spawn (corrected to 2258,4317); her
    // cache transform hides her during the scarab encounter via varbit 3284.
  }

  /** The cave's Osman (11568) shows from cut scene 2 until he leaves the cavern (capture ticks 2120-2606). */
  function syncOsmanVisibility(player) {
    const stage = quest.getStage(player);
    const shown = stage >= STAGE_CAVES && stage < STAGE_OSMAN_TALKED;
    player.getPacketSender().sendVarbit(VARBIT_CONTACT_OSMAN_VIS, shown ? 1 : 0);
  }

  function syncMaisaVisibility(player) {
    const stage = quest.getStage(player);
    // Capture 101 sets 3284 at the boss (stage 100) and leaves it set through
    // completion; she does not reappear when Osman takes over the conversation.
    const hidden = stage >= STAGE_BOSS_FIGHT;
    player.getPacketSender().sendVarbit(VARBIT_CONTACT_MAISA_INVIS, hidden ? 1 : 0);
  }

  function ensureDungeonOsman(player) {
    if (quest.getStage(player) !== STAGE_BOSS_DEAD) return;
    trackNpc(player, "osman", {
      id: OSMAN_DUNGEON_NPC_ID,
      x: OSMAN_SPAWN.x,
      y: OSMAN_SPAWN.y,
      z: OSMAN_SPAWN.z,
    });
  }

  function buy(player, itemId, price) {
    if (player.getInventory().isFull()) {
      player.sendMessage("You don't have enough room in your inventory.");
      return false;
    }
    if (!held(player, COINS_ITEM_ID, price)) {
      player.sendMessage("You don't have enough coins.");
      return false;
    }
    player.getInventory().deleteNumber(COINS_ITEM_ID, price);
    player.getInventory().adds(itemId, 1);
    return true;
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  // A separate Talk-to after Little Helper uses the returning greeting (t887).
  // On retry, replay the explanation without offering an already accepted quest.
  function opening(steps, stage) {
    const choice = steps.find((step) => step.type === "choice");
    if (stage === STAGE_STARTED) return choice.options.find((option) => option.text === "Yes.").steps.slice(1);
    return steps.flatMap((step) => {
      if (step.id === "qOPORa") return [];
      if (step.id === "al2pYK") return step.steps;
      if (step === choice) return { ...step, prompt: START_PROMPT };
      if (step.text?.startsWith("When the plague first")) return { ...step, text: step.text.replace("plague", "plagues") };
      if (step.text?.startsWith("You'd think so")) return { ...step, text: step.text.replace("believe that", "believe") };
      return step;
    });
  }

  const CHATBOX = (162 << 16) | 568;
  const issued = new WeakSet();
  const owners = new WeakMap();

  // Keep issued mounts after replacement. A queued Continue may arrive
  // after the transcript has already relinquished its owner.
  function trackBoxes(player, owner) {
    const sender = player.getPacketSender();
    const remember = () => {
      const mount = sender.getSubInterfaceAt(CHATBOX);
      if (mount && sender.getChatboxOwner() === owner) issued.add(mount);
    };
    // Tasks run before turn packets. Retain the scope for that last batch
    // even when the replacement is already visible to this tick's watcher.
    let displaced = false;
    owners.set(player, owner);
    remember();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, owner, false); }
      execute() {
        if (!displaced && player.isRegistered()) {
          if (sender.getChatboxOwner() === owner) return remember();
          displaced = true;
          return;
        }
        if (owners.get(player) === owner) owners.delete(player);
        this.stop();
      }
    })());
  }

  function guardReply(event) {
    const { player, clickedMount, groupId } = event;
    if (!talks.lineGroups.has(groupId)) return;
    const sender = player.getPacketSender();
    const mount = sender.getSubInterfaceAt(CHATBOX);
    const owner = owners.get(player);
    if (owner && sender.getChatboxOwner() === owner && mount) issued.add(mount);
    // null means this group was absent at queue time (e.g. 229 while
    // reading 193). A fresh Continue on the replacement still matches.
    const next = onNextLine(event);
    if (!next && clickedMount !== mount && (issued.has(clickedMount) || issued.has(mount)
      || owner)) {
      event.handled = true;
    }
  }

  function talkToAgent(event) {
    const { player, npcId, npc } = event;
    const stage = quest.getStage(player);
    if (npcId === JEX_NPC_ID && stage >= STAGE_JEX_TOLD && stage < STAGE_CAVES) {
      if (!talks.play(event, selectJexVariant(player))) return false;
      trackBoxes(player, player.getPacketSender().getChatboxOwner());
      return true;
    }
    if (HIGH_PRIEST_NPC_IDS.has(npcId) && stage <= STAGE_STARTED && isQuestComplete(player, ILH_KEY)) {
      return talks.play(event, VARIANTS.OPENING, (steps) => opening(steps, stage), true);
    }
    if (MAISA_NPC_IDS.has(npcId) && inDungeon(npc) && stage === STAGE_JEX_TOLD) return true;
    if (MAISA_NPC_IDS.has(npcId) && stage === STAGE_BODY_SEARCHED) {
      return talks.play(event, selectMaisaVariant(player, npc));
    }
    if (npcId === OSMAN_NPC_ID && ((stage === STAGE_OSMAN_AGREED && near(npc, SOPHANEM_OSMAN.x, SOPHANEM_OSMAN.y))
      || (stage === STAGE_BOSS_DEAD && inDungeon(npc)))) {
      if (!talks.play(event, selectOsmanVariant(player, npc), undefined, true, undefined, true)) return false;
      trackBoxes(player, player.getPacketSender().getChatboxOwner());
      return true;
    }
    if (npcId === OSMAN_NPC_ID && stage >= STAGE_COMPLETE && !inDungeon(npc)) {
      if (!talks.play(event, { page: "Osman", variant: selectOsmanVariant(player, npc) }, undefined, false, undefined, true)) return false;
      trackBoxes(player, player.getPacketSender().getChatboxOwner());
      return true;
    }
    if (npcId === OSMAN_NPC_ID && stage === STAGE_MAISA_CONVINCED && near(npc, AL_KHARID_OSMAN.x, AL_KHARID_OSMAN.y)) {
      return talks.play(event, selectOsmanVariant(player, npc));
    }
    return false;
  }

  function selectVariant(context) {
    const { npcId, player, npc } = context;
    if (HIGH_PRIEST_NPC_IDS.has(npcId)) return selectHighPriestVariant(player);
    if (npcId === JEX_NPC_ID) return selectJexVariant(player);
    if (SOPHANEM_GUARD_NPC_IDS.has(npcId)) return selectGuardVariant(player);
    if (MAISA_NPC_IDS.has(npcId)) return selectMaisaVariant(player, npc);
    if (npcId === OSMAN_NPC_ID) return selectOsmanVariant(player, npc);
    return null;
  }

  function selectHighPriestVariant(player) {
    if (!isQuestComplete(player, ILH_KEY)) return null;
    const stage = quest.getStage(player);
    if (stage <= STAGE_STARTED) return VARIANTS.OPENING;
    if (stage <= STAGE_CUTSCENE_1_DONE) {
      return hasBit(player, BIT_HP_MENU_SEEN)
        ? "starting-out-talking-to-high-priest-after-the-cutscene-talking-to-the-high-priest-again-before-asking-if-there-is-a-way-in-from-below"
        : "starting-out-talking-to-high-priest-after-the-cutscene";
    }
    if (stage === STAGE_ASKED_ABOUT_TUNNELS) {
      return "starting-out-talking-to-high-priest-again-before-visiting-jex";
    }
    if (stage < STAGE_OSMAN_TALKED) {
      return "the-route-into-menaphos-talking-to-high-priest-before-entering-the-cellar";
    }
    if (stage < STAGE_COMPLETE) return "contact-established";
    return isQuestComplete(player, "beneath_cursed_sands")
      ? "standard-dialogue-after-finishing-beneath-cursed-sands" : "standard-dialogue-after-finishing-contact";
  }

  function selectJexVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_ASKED_ABOUT_TUNNELS) return "standard-dialogue";
    if (stage === STAGE_ASKED_ABOUT_TUNNELS) return "the-route-into-menaphos-talking-to-jex";
    if (stage === STAGE_JEX_TOLD && !hasBit(player, BIT_BEEN_DOWNSTAIRS)) {
      return "the-route-into-menaphos-talking-to-jex-again-before-entering-the-cellar";
    }
    if (stage < STAGE_CAVES) {
      return "the-sect-of-scabaras-talking-to-jex-after-entering-the-tunnels";
    }
    if (quest.isComplete(player)) return "standard-dialogue";
    return "beetle-battle-talking-to-jex";
  }

  function selectGuardVariant(player) {
    if (quest.isComplete(player)) return "sophanem-bank";
    guardAsked.set(player, false);
    return "the-sect-of-scabaras-talking-to-sophanem-guard-before-entering-the-tunnels";
  }

  function selectMaisaVariant(player, npc) {
    if (!inDungeon(npc)) return null;
    const stage = quest.getStage(player);
    if (stage < STAGE_BODY_SEARCHED) return null;
    if (stage === STAGE_BODY_SEARCHED) {
      answersRight.set(player, 0);
      return "kaleef-s-corpse-talking-to-maisa";
    }
    return stage === STAGE_MAISA_CONVINCED
      ? "kaleef-s-corpse-talking-to-maisa-again-after-correctly-answering-but-before-speaking-to-osman"
      : null;
  }

  /** Talk across the chasm on Maisa's quiz stages; her real NPC alone gets this reach. */
  function widenMaisaTalkRange(event) {
    if (event.clickType === 0) return;
    if (!MAISA_NPC_IDS.has(event.npcId) || event.npc?.getOwner?.()) return;
    const stage = quest.getStage(event.player);
    if (stage < STAGE_JEX_TOLD || stage > STAGE_MAISA_CONVINCED) return;
    event.range = MAISA_TALK_RANGE;
  }

  function selectOsmanVariant(player, npc) {
    const stage = quest.getStage(player);
    if (inDungeon(npc)) {
      return stage === STAGE_BOSS_DEAD
        ? "beetle-battle-talking-to-osman-after-the-battle"
        : null;
    }
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-contact";
    if (near(npc, SOPHANEM_OSMAN.x, SOPHANEM_OSMAN.y)) {
      if (stage === STAGE_OSMAN_AGREED) {
        return "i-spy-with-my-little-eye-talking-to-osman-outside-sophanem";
      }
      return null;
    }
    if (near(npc, AL_KHARID_OSMAN.x, AL_KHARID_OSMAN.y)) {
      if (stage === STAGE_MAISA_CONVINCED) {
        osmanWrong.set(player, false);
        return hasBit(player, BIT_OSMAN_MET)
          ? "i-spy-with-my-little-eye-talking-to-osman-at-al-kharid-again-after-failing-to-persuade-him"
          : "i-spy-with-my-little-eye-talking-to-osman-at-al-kharid";
      }
      if (stage === STAGE_OSMAN_AGREED) {
        return "i-spy-with-my-little-eye-talking-to-osman-at-al-kharid-again-after-succeeding-to-persuade-him";
      }
      if (stage > STAGE_OSMAN_AGREED && stage < STAGE_COMPLETE) {
        return "i-spy-with-my-little-eye-speaking-to-not-osman-in-al-kharid";
      }
    }
    return null;
  }

  // ==========================================================================
  // Conditions
  // ==========================================================================

  function answerCondition({ player, stepId }) {
    switch (stepId) {
      case "qOPORa": // continuing from Icthlarin's Little Helper
        return isQuestComplete(player, ILH_KEY);
      case "al2pYK": // coming back to the High Priest
        return quest.getStage(player) >= STAGE_STARTED;
      case "eHzg2g": // lacks the requirements
        return !meetsRequirements(player);
      case "LIHxRe": // has a tinderbox
        return held(player, TINDERBOX_ITEM_ID);
      case "RN1-ss": // doesn't have a tinderbox
        return !held(player, TINDERBOX_ITEM_ID);
      case "doqSMl": // has a lit or unlit torch
        return hasTorch(player);
      case "953AIu": // doesn't have a lit or unlit torch
        return !hasTorch(player);
      case "IjxRNT": // zero answers right
        return (answersRight.get(player) ?? 0) === 0;
      case "PeJYOi": // one answer right
        return (answersRight.get(player) ?? 0) === 1;
      case "qEP0VV": // both answers right
        return (answersRight.get(player) ?? 0) >= 2;
      case "2GWmuO": // Keris dagger not picked up yet
        return !hasKeris(player);
      case "3M8FWU": // Osman: never took Kaleef's dagger
        return canRecoverKeris(player);
      case "fvwmsv": // enough coins for a replacement Keris
        return !player.getInventory().isFull() && held(player, COINS_ITEM_ID, KERIS_REPLACEMENT_PRICE);
      case "J1tNbh": // not enough coins for a replacement Keris
        return !held(player, COINS_ITEM_ID, KERIS_REPLACEMENT_PRICE);
      case "uFe5fC": // no room for a replacement Keris
        return player.getInventory().isFull();
      case "tREXKm": // bank guard: no tinderbox
        return !held(player, TINDERBOX_ITEM_ID);
      case "aPBeLE": // bank guard: has a tinderbox
        return held(player, TINDERBOX_ITEM_ID);
      case "vfn6Zm": // bank guard: not enough coins for a tinderbox
        return !held(player, COINS_ITEM_ID, TINDERBOX_PRICE);
      case "e8_z0u": // bank guard: enough coins for a tinderbox
        return held(player, COINS_ITEM_ID, TINDERBOX_PRICE);
      case "uVRbPq": // bank guard: not enough coins for a torch
        return !held(player, COINS_ITEM_ID, TORCH_PRICE);
      case "pnDEHH": // bank guard: enough coins for a torch
        return held(player, COINS_ITEM_ID, TORCH_PRICE);
      case "xZ1Dh7": // guard: "You can't. I'd better go." before asking anything
        return guardAsked.get(player) !== true;
      case "97VNU2": // guard: "I'd better go." after asking something
        return guardAsked.get(player) === true;
      case "seRhY5": // Osman: "I don't know." before a wrong persuasion option
        return osmanWrong.get(player) !== true;
      case "S-upHg": // Osman: "Fine. I give up." after a wrong persuasion option
        return osmanWrong.get(player) === true;
      default:
        return null;
    }
  }

  // ==========================================================================
  // Choices
  // ==========================================================================

  function handleChoice(event) {
    const { player, npcId, option } = event;
    const value = norm(option);
    if (HIGH_PRIEST_NPC_IDS.has(npcId)) {
      // The after-the-cut-scene menu, not the opening's "Yes." (stage 0), makes the next talk "Hello again".
      const stage = quest.getStage(player);
      if (event.prompt === START_PROMPT && value === "yes") {
        if (stage !== STAGE_NOT_STARTED || !meetsRequirements(player)) {
          event.end = true;
          return;
        }
        quest.setStage(player, STAGE_STARTED);
        sendVarbit(player, VARBIT_NEVER_HAD_KERIS);
        player.sendMessage(questStartMessage(player, PAGE));
      } else if (stage === STAGE_CUTSCENE_1_DONE) setBit(player, BIT_HP_MENU_SEEN);
      return;
    }
    if (SOPHANEM_GUARD_NPC_IDS.has(npcId)) {
      if (
        value === "what are you doing down here" ||
        value === "do you have a tinderbox" ||
        value === "do you have a torch" ||
        value === "how come you're not spotty"
      ) {
        guardAsked.set(player, true);
      }
      return;
    }
    if (MAISA_NPC_IDS.has(npcId)) {
      if (value === "draynor village" || value === "leela") {
        answersRight.set(player, Math.min(2, (answersRight.get(player) ?? 0) + 1));
      }
      return;
    }
    if (npcId === OSMAN_NPC_ID) {
      const stage = quest.getStage(player);
      if (stage >= STAGE_COMPLETE && value === OSMAN_GARDEN_HELP_OPTION) {
        api.emitCustomEvent("sorceress-s-garden:osman-helped", { player });
        return;
      }
      if (
        value === "it must be boring here" ||
        value === "there might be treasures underneath sophanem" ||
        value === "it would give you the chance to spy first hand" ||
        value === "i don't know"
      ) {
        osmanWrong.set(player, true);
        return;
      }
      if (value === "i want to talk to you about sophanem") {
        if (stage === STAGE_MAISA_CONVINCED) setBit(player, BIT_OSMAN_MET);
      }
    }
  }

  // ==========================================================================
  // Lines (capture 106029: these varbits and stages change as the line shows)
  // ==========================================================================

  /** [speaker test, line start, what it sets], in the order the quest reaches them. */
  const LINE_PROGRESS = [
    // 1037: discussed_menaphos on the High Priest's "Well... I don't know."
    [HIGH_PRIEST_NPC_IDS, "Well... I don't know.", (player) => sendVarbit(player, VARBIT_DISCUSSED_MENAPHOS)],
    // 1106: contact 30 on "In fact, now that I think about it...", not on the menu option before it.
    [HIGH_PRIEST_NPC_IDS, "In fact, now that I think about it", (player) => advance(player, STAGE_ASKED_ABOUT_TUNNELS)],
    // 1194: contact 40 on Jex's "Oh, it's also very dark down there...", before his menu.
    [new Set([JEX_NPC_ID]), "Oh, it's also very dark down there.", (player) => advance(player, STAGE_JEX_TOLD)],
    // 1574: met_maisa as "That's right... I'm Maisa." is continued.
    [MAISA_NPC_IDS, "That's right... I'm Maisa.", (player) => sendVarbit(player, VARBIT_MET_MAISA), "after"],
    // 1600: after the quiz, the player agrees to fetch Osman.
    [MAISA_NPC_IDS, "Alright. I'll go to Al Kharid and see what I can do.", (player) => advance(player, STAGE_MAISA_CONVINCED)],
    // 1743: osman_told on "So, you've convinced Maisa...".
    [new Set([OSMAN_NPC_ID]), "So, you've convinced Maisa", (player) => sendVarbit(player, VARBIT_OSMAN_TOLD)],
    // 1762: Osman agrees after hearing how breaking quarantine would help him.
    [new Set([OSMAN_NPC_ID]), "Hmm... Alright, you have my curiosity.", (player) => advance(player, STAGE_OSMAN_AGREED)],
    // 2082: osman_met on "Give me two hours."
    [new Set([OSMAN_NPC_ID]), "Give me two hours.", (player) => sendVarbit(player, VARBIT_OSMAN_MET)],
    // 2939: told_priest on the player's "Disguised among the dead?"
    [HIGH_PRIEST_NPC_IDS, "Disguised among the dead?", (player) => sendVarbit(player, VARBIT_TOLD_PRIEST)],
  ];

  function sendVarbit(player, id) {
    player.getPacketSender().sendVarbit(id, 1);
  }

  /** Moves contact on to `stage` only from the stage just before it (a replayed line moves nothing). */
  function advance(player, stage) {
    const previous = {
      [STAGE_ASKED_ABOUT_TUNNELS]: [STAGE_CUTSCENE_1_DONE],
      [STAGE_JEX_TOLD]: [STAGE_ASKED_ABOUT_TUNNELS],
      [STAGE_MAISA_CONVINCED]: [STAGE_BODY_SEARCHED],
      [STAGE_OSMAN_AGREED]: [STAGE_MAISA_CONVINCED],
    }[stage] ?? [];
    if (previous.includes(quest.getStage(player))) quest.setStage(player, stage);
  }

  function handleLine(request) {
    scenes.handleLine(request);
    const { player, npcId, step } = request;
    const words = String(step?.text ?? step?.player ?? "");
    for (const [speakers, start, apply, when] of LINE_PROGRESS) {
      if (!speakers.has(npcId) || !words.startsWith(start)) continue;
      const key = when === "after" ? "after" : "before";
      const earlier = request[key];
      request[key] = () => {
        earlier?.();
        apply(player);
      };
      return;
    }
  }

  // ==========================================================================
  // Stage directions / messages
  // ==========================================================================

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    switch (stepId) {
      // Starting out.
      case "DFAYNr": // cut scene 1 begins
        event.handled = true;
        event.end = true;
        if (quest.getStage(player) === STAGE_STARTED) scenes.playBridge(player);
        return;
      case "tEWAER": // end of cut scene 1: the scene sets contact 20 itself, eight ticks after "Fire!"
        event.handled = true;
        event.end = true;
        return;

      // Guard purchases.
      case "vATumM": // Contact guard tinderbox, 50 coins
      case "5mF9rl": // bank guard tinderbox, 50 coins
        if (!buy(player, TINDERBOX_ITEM_ID, TINDERBOX_PRICE)) {
          event.handled = true;
          event.end = true;
        }
        return;
      case "uBuEbx": // Contact guard unlit torch, 200 coins
      case "cnHVxj": // bank guard unlit torch, 200 coins
        if (!buy(player, UNLIT_TORCH_ITEM_ID, TORCH_PRICE)) {
          event.handled = true;
          event.end = true;
        }
        return;

      // I spy with my little eye.
      case "CtRXdK": // cut scene 2 begins
        event.handled = true;
        if (quest.getStage(player) === STAGE_OSMAN_AGREED) scenes.playSpy(player);
        else event.end = true;
        return;
      case "1qe3Gi": // after cut scene 2 ends: the scene sets contact 90 itself
        event.handled = true;
        if (!scenes.isPlaying(player)) spyFinished(player);
        return;

      // Beetle battle.
      case "_dkntA": // the Giant Scarab attacks
        event.handled = true;
        if (!scenes.startFight(player)) event.end = true;
        return;
      case "1Ipn6a": // Osman leaves the cavern
        if (scenes.osmanLeaves(player, event)) return;
        removeTracked(player, "osman");
        osmanLeft(player);
        return;
      case "Rc_Gnh": // Osman hands over the unclaimed Keris
        if (!talks.active(player) || !canRecoverKeris(player)) {
          event.handled = true;
          event.end = true;
          return;
        }
        if (player.getInventory().isFull()) {
          event.handled = true;
          event.end = true;
          player.sendMessage("You don't have enough room to carry the dagger.");
          return;
        }
        player.getInventory().adds(KERIS_ITEM_ID, 1);
        setBit(player, BIT_KERIS_TAKEN);
        return;
      case "wxq343": // replacement Keris, 20,000 coins
        if (buy(player, KERIS_ITEM_ID, KERIS_REPLACEMENT_PRICE)) {
          setBit(player, BIT_KERIS_TAKEN);
        } else {
          event.handled = true;
          event.end = true;
        }
        return;

      // Contact established.
      case "5AdqF8": // Congratulations! Quest complete!
        event.handled = true;
        event.end = true;
        if (quest.getStage(player) >= STAGE_OSMAN_TALKED && !quest.isComplete(player)) {
          quest.complete(player);
        }
        return;
      default:
        return;
    }
  }

  // ==========================================================================
  // Dungeon
  // ==========================================================================

  function removeTracked(player, key) {
    const tracked = trackedNpcs.get(player);
    if (!tracked?.[key]) return;
    api.removeNpc(tracked[key]);
    delete tracked[key];
  }

  function returnToChasm(player) {
    teleport(player, CAVERN_LADDER_LANDING);
  }

  /** The scene's own scarab drops the Keris and brings Osman (Scenes.Contact.js). */
  function handleNpcDeath({ killer, npc, npcId }) {
    if (npcId !== GIANT_SCARAB_NPC_ID || !killer || !npc) return;
    const owner = npc.getOwner?.();
    if (owner && owner !== killer) return;
    scenes.bossDied(killer, npc);
  }

  /** Temple ladder down and the cellar trapdoor: the quest owns both routes. */
  function handleLadderClaim(request) {
    if (request.handled || !request.player) return;
    if (request.objectId === TEMPLE_LADDER_ID) {
      request.handled = true;
      useTempleLadder(request.player);
      return;
    }
    if (request.objectId === CELLAR_TRAPDOOR_ID) {
      request.handled = true;
      useCellarTrapdoor(request.player);
      return;
    }
    if (request.objectId === CELLAR_LADDER_ID) {
      request.handled = true;
      cellar.start(request.player, CLIMB_UP_ANIM, () => teleport(request.player, TEMPLE_LANDING));
      return;
    }
    if (request.objectId === BOSS_LADDER_ID) {
      request.handled = true;
      useBossLadder(request.player);
      return;
    }
    if (request.objectId === CAVERN_LADDER_ID && useCavernLadder(request.player)) request.handled = true;
  }

  /**
   * Climb-up inside the fight copy: the climb, then out of the copy to the real landing a tick later
   * (the real map's ladder is LocTeleports': anim at once, the move a tick later). Leaving before Osman
   * goes keeps contact 110; the next descent finds him on the real map (ensureDungeonOsman).
   */
  function useCavernLadder(player) {
    if (!scenes.inFight(player)) return false;
    climb(player, () => {
      if (scenes.leaveCavern(player)) teleport(player, CAVERN_LADDER_LANDING);
    });
    return true;
  }

  /** Down to the bank once the quest is done (Wiki, Sophanem bank), and to the quest's cellar during it. */
  function useTempleLadder(player) {
    const complete = quest.isComplete(player);
    if (complete || quest.getStage(player) >= STAGE_JEX_TOLD) {
      if (complete) climb(player, () => teleport(player, BANK_LANDING));
      else cellar.start(player, CLIMB_ANIM, () => teleport(player, CELLAR_LANDING));
      return;
    }
    startTranscript(
      api,
      player,
      JEX_NPC_ID,
      JEX_PAGE,
      "standard-dialogue-attempting-to-climb-down-the-nearby-ladder"
    );
  }

  /** The player stands in the Sophanem bank and hasn't finished the quest that opens it. */
  function bankIsShut(player) {
    const location = player.getLocation();
    const x = location.getX();
    const y = location.getY();
    return location.getZ() === 0 && x >= BANK_ROOM.minX && x <= BANK_ROOM.maxX
      && y >= BANK_ROOM.minY && y <= BANK_ROOM.maxY && !quest.isComplete(player);
  }

  /** Every booth, banker and deposit box in the room asks this. */
  function refuseBank(event) {
    if (event.allow !== null || !bankIsShut(event.player)) return;
    event.allow = false;
    event.player.sendMessage(BANK_SHUT);
  }

  /** An item used on a booth or a banker there; their options ask the two around this one. */
  function refuseItems(request) {
    if (!request.item || request.closed || !bankIsShut(request.player)) return;
    request.closed = true;
    request.message = BANK_SHUT;
  }

  /** Collect, on a booth or a banker there. */
  function refuseCollect(request) {
    if (!request.allow || !bankIsShut(request.player)) return;
    request.allow = false;
    request.message = BANK_SHUT;
  }

  /**
   * Down the chasm: at contact 90 cut scene 3 starts as the player reaches it (capture tick 2403, no
   * climb); at 100 straight back into the fight (ours: no capture); otherwise the climb and the landing.
   */
  function useBossLadder(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_JEX_TOLD && !quest.isComplete(player)) {
      player.sendMessage("You should speak to Jex about these tunnels first.");
      return;
    }
    if (stage < STAGE_CAVES) {
      cellar.start(player, CLIMB_ANIM, () => teleport(player, BOSS_LANDING));
      return;
    }
    if (stage === STAGE_CAVES) {
      scenes.playCavern(player);
      return;
    }
    climb(player, () => {
      if (quest.getStage(player) === STAGE_BOSS_FIGHT && scenes.enterFight(player)) return;
      teleport(player, BOSS_LANDING);
      ensureDungeonOsman(player);
    });
  }

  function useCellarTrapdoor(player) {
    const stage = player.getAttribute(STAGE_ATTRIBUTE);
    if (!Number.isInteger(stage) || stage < STAGE_JEX_TOLD || stage > STAGE_COMPLETE) return;
    const first = stage < STAGE_BODY_SEARCHED && !hasBit(player, BIT_BEEN_DOWNSTAIRS);
    cellar.start(player, CLIMB_ANIM, () => descendTrapdoor(player), first);
  }

  function descendTrapdoor(player) {
    teleport(player, MAZE_ENTRY);
    setBit(player, BIT_BEEN_DOWNSTAIRS);
    player.getPacketSender().sendVarbit(VARBIT_CONTACT_BEEN_DOWNSTAIRS, 1);
    ensureDungeonOsman(player);
  }

  function handleObjectInteraction(event) {
    if (event.objectId === CAVERN_LADDER_ID && !event.handled && event.player) {
      if (useCavernLadder(event.player)) event.handled = true;
      return;
    }
    if (event.handled || event.objectId !== KALEEF_BODY_MULTI_ID) return;
    const { player } = event;
    event.handled = true;
    // Wiki, Parchment (Contact!): no replacement after reading. Allow recovery
    // before that point if the original is gone, including from the bank.
    if (player.getAttribute(STAGE_ATTRIBUTE) !== STAGE_JEX_TOLD) return;
    const inventory = player.getInventory();
    if (inventory.isFull() || api.core.Bank.owns(player, PARCHMENT_ITEM_ID)) return;
    inventory.adds(PARCHMENT_ITEM_ID, 1);
    if (!held(player, PARCHMENT_ITEM_ID)) return;
    setBit(player, BIT_BODY_SEARCHED);
    // Capture 106029 tick 1472: found_kaleef and the parchment's box; contact stays 40 until it is read.
    player.getPacketSender().sendVarbit(VARBIT_FOUND_KALEEF, 1);
    const owner = {};
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder()
        .add(new ItemStatementDialogue(0, PARCHMENT_ITEM_ID, BODY_SEARCH_TEXT))
        .add(new EndDialogue(1)), owner
    );
    trackBoxes(player, owner);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function lampWishes(player) {
    return Math.max(0, Math.min(LAMP_WISHES, Number(player.getAttribute(LAMP_WISHES_ATTRIBUTE)) || 0));
  }

  function sendLampWishes(player) {
    player.getPacketSender().sendVarbit(VARBIT_CONTACT_LAMP, lampWishes(player));
  }

  function setLampWishes(player, wishes) {
    player.setAttribute(LAMP_WISHES_ATTRIBUTE, wishes);
    sendLampWishes(player);
  }

  function lampInSlot(player, session) {
    const item = player.getInventory().get(session.slot);
    return item === session.item && item?.getId?.() === COMBAT_LAMP_ITEM_ID;
  }

  function openLampMenu(player, moreOptions) {
    const options = moreOptions
      ? ["Ranged.", "Magic.", "Nothing at the moment.", "Previous wishes."]
      : ["Attack.", "Strength.", "Defence.", "Hitpoints.", "Another wish."];
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new OptionDialogue(0, {
        executeOption(option) {
          chooseLampOption(player, Number(option), moreOptions);
        },
      }, ...options).setTitle(LAMP_MENU_TITLE),
    ));
  }

  function chooseLampOption(player, option, moreOptions) {
    const session = lampSessions.get(player);
    if (!session || session.wishes !== lampWishes(player) || !lampInSlot(player, session)) {
      lampSessions.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    if (moreOptions) {
      if (option === 3) {
        lampSessions.delete(player);
        player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      if (option === 4) {
        openLampMenu(player, false);
        return;
      }
    } else if (option === 5) {
      openLampMenu(player, true);
      return;
    }
    const skill = moreOptions
      ? (option === 1 ? Skill.RANGED : option === 2 ? Skill.MAGIC : null)
      : [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS][option - 1] ?? null;
    if (!skill) return;
    grantLampWish(player, session, skill);
  }

  function grantLampWish(player, session, skill) {
    if (session.wishes >= LAMP_WISHES || lampWishes(player) !== session.wishes || !lampInSlot(player, session)) {
      lampSessions.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    const manager = player.getSkillManager();
    const before = manager.getExperience(skill);
    manager.addExperience(skill, LAMP_XP, true);
    if (manager.getExperience(skill) === before) {
      lampSessions.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      player.sendMessage("You cannot gain experience in that skill right now.");
      return;
    }
    const wishes = session.wishes + 1;
    player.sendMessage(LAMP_MESSAGES.get(skill));
    setLampWishes(player, wishes);
    lampSessions.delete(player);
    if (wishes >= LAMP_WISHES) {
      player.sendMessage("The lamp dissipates into smoke that drifts away.");
      player.getInventory().deleteAtSlot(session.slot, 1);
    }
    player.getPacketSender().sendInterfaceRemoval();
  }

  function rubCombatLamp(event) {
    const { player } = event;
    const wishes = lampWishes(player);
    if (wishes >= LAMP_WISHES) {
      player.sendMessage("The lamp has already granted both of its wishes.");
      return;
    }
    const item = player.getInventory().get(event.slot);
    if (!item || item.getId?.() !== COMBAT_LAMP_ITEM_ID) return;
    lampSessions.set(player, { item, slot: event.slot, wishes });
    openLampMenu(player, false);
  }

  function handleItemAction(event) {
    if (event.itemId === COMBAT_LAMP_ITEM_ID) {
      if (!String(event.option ?? "").toLowerCase().includes("rub")) return;
      event.handled = true;
      rubCombatLamp(event);
      return;
    }
    if (event.itemId !== PARCHMENT_ITEM_ID) return;
    if (event.handled || String(event.option ?? "").toLowerCase() !== "read") return;
    event.handled = true;
    const { player, slot, item } = event;
    // NetworkBuilder resolves the clicked slot at dispatch. A fresh 10585 in
    // that slot is indistinguishable from the one present at queue time.
    const inventory = player.getInventory();
    if (!Number.isInteger(slot) || slot < 0 || slot >= inventory.capacity() || inventory.get(slot) !== item
      || item?.getId() !== PARCHMENT_ITEM_ID || item.getAmount() !== 1) return;
    readParchment(player);
  }

  /** contact_scroll_blood (498) holds the letter; reading it is contact 50 (capture 106029 tick 1478). */
  function readParchment(player) {
    const stage = player.getAttribute(STAGE_ATTRIBUTE);
    if (!Number.isInteger(stage) || stage < STAGE_JEX_TOLD || stage > STAGE_COMPLETE) return;
    if (stage === STAGE_JEX_TOLD) {
      setBit(player, BIT_BODY_SEARCHED);
      sendVarbit(player, VARBIT_FOUND_KALEEF);
      quest.setStage(player, STAGE_BODY_SEARCHED);
    }
    player.getPacketSender().sendInterface(PARCHMENT_INTERFACE);
  }

  function handleGroundItemPickup(event) {
    if (event.groundItemId !== KERIS_ITEM_ID) return;
    if (event.player.getInventory().isFull()) return;
    setBit(event.player, BIT_KERIS_TAKEN);
  }

  // ==========================================================================
  // Login / logout
  // ==========================================================================

  function sendPeopleVisible(player) {
    const stage = quest.getStage(player);
    const sender = player.getPacketSender();
    // Capture 101 sets 3275 when Osman sends the player back (stage 120),
    // before the quest completes; the bankers follow at completion.
    sender.sendVarbit(VARBIT_CONTACT_PEOPLE_VIS, stage >= STAGE_OSMAN_TALKED ? 1 : 0);
    sender.sendVarbit(VARBIT_CONTACT_BANKERS_VIS, quest.isComplete(player) ? 1 : 0);
  }

  function reportDeparture(query) {
    const stage = quest.getStage(query.player);
    if (stage === STAGE_OSMAN_TALKED || stage === STAGE_COMPLETE) query.departed = true;
  }

  function syncContactVarps({ player }) {
    sendPeopleVisible(player);
    sendLampWishes(player);
    syncContactProgress(player);
  }

  /** At login, from the stage each was set before (the lines set them live, LINE_PROGRESS). */
  function syncContactProgress(player) {
    const stage = quest.getStage(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_NEVER_HAD_KERIS, stage >= STAGE_STARTED && !hasKeris(player) ? 1 : 0);
    const downstairs = hasBit(player, BIT_BEEN_DOWNSTAIRS) || stage >= STAGE_BODY_SEARCHED;
    sender.sendVarbit(VARBIT_CONTACT_BEEN_DOWNSTAIRS, downstairs ? 1 : 0);
    sender.sendVarbit(VARBIT_DISCUSSED_MENAPHOS, stage >= STAGE_ASKED_ABOUT_TUNNELS ? 1 : 0);
    sender.sendVarbit(VARBIT_FOUND_KALEEF, hasBit(player, BIT_BODY_SEARCHED) || stage >= STAGE_BODY_SEARCHED ? 1 : 0);
    sender.sendVarbit(VARBIT_MET_MAISA, stage >= STAGE_MAISA_CONVINCED ? 1 : 0);
    sender.sendVarbit(VARBIT_OSMAN_TOLD, stage >= STAGE_OSMAN_AGREED ? 1 : 0);
    sender.sendVarbit(VARBIT_OSMAN_MET, stage >= STAGE_CAVES ? 1 : 0);
    sender.sendVarbit(VARBIT_TOLD_PRIEST, stage >= STAGE_COMPLETE ? 1 : 0);
    syncOsmanVisibility(player);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    sendPeopleVisible(player);
    syncMaisaVisibility(player);
    sendLampWishes(player);
    syncContactProgress(player);
    if (!inDungeonArea(player)) return;
    ensureMaisa(player);
    ensureDungeonOsman(player);
  }

  function inDungeonArea(player) {
    const location = player.getLocation();
    const x = location.getX();
    const y = location.getY();
    return x >= DUNGEON.minX && x <= DUNGEON.maxX && y >= DUNGEON.minY && y <= DUNGEON.maxY;
  }

  function handleLogout({ player }) {
    lampSessions.delete(player);
    scenes.loggedOut({ player });
    removeOwnedNpcs(player);
  }

  // ==========================================================================
  // Journal / reward
  // ==========================================================================

  function buildJournal(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I spoke to the High Priest of Icthlarin about the citizens of</str>",
        "<str>Sophanem trapped in Menaphos.</str>",
        "<str>With Maisa's help they were smuggled home disguised among the</str>",
        "<str>Menaphite dead, and the Giant Scarab in the tunnels was slain.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_OSMAN_TALKED) {
      return [
        "I defeated the <col=800000>Giant Scarab</col> and Osman told me Maisa has",
        "agreed to help the citizens of Sophanem return home.",
        "",
        "I should let the <col=800000>High Priest</col> know the good news.",
      ];
    }
    if (stage >= STAGE_BOSS_DEAD) {
      return [
        "I defeated the <col=800000>Giant Scarab</col> in the tunnels.",
        "",
        "I should speak to <col=800000>Osman</col>.",
      ];
    }
    if (stage === STAGE_CAVES) {
      return [
        "Osman has gone into the tunnels beneath Sophanem. He told me to",
        "give him two hours, so I should look for him in the caves.",
      ];
    }
    if (stage === STAGE_BOSS_FIGHT) {
      return [
        "I should defeat the <col=800000>Giant Scarab</col>.",
      ];
    }
    if (stage >= STAGE_OSMAN_AGREED) {
      return [
        "Osman has agreed to meet Maisa. He told me to meet him outside",
        "the gates to <col=800000>Sophanem</col>.",
      ];
    }
    if (stage === STAGE_MAISA_CONVINCED) {
      return [
        "I found Maisa in the cavern below Sophanem. She will help the",
        "citizens escape if I can convince <col=800000>Osman</col> to meet her.",
        "",
        "He is in <col=800000>Al Kharid</col>, outside the palace.",
      ];
    }
    if (stage === STAGE_BODY_SEARCHED) {
      return [
        "I found Kaleef's body in the tunnels and took a bloody parchment.",
        "It orders him to relieve an agent in Menaphos through tunnels",
        "beneath the Temple of the Lesser Gods.",
        "",
        "There was a woman, <col=800000>Maisa</col>, just to the west.",
      ];
    }
    if (stage === STAGE_JEX_TOLD && held(player, PARCHMENT_ITEM_ID)) {
      return ["I should read the bloody parchment I found on Kaleef's body."];
    }
    if (stage === STAGE_JEX_TOLD && hasBit(player, BIT_BODY_SEARCHED)) {
      return ["I should find the parchment from Kaleef's body and read it."];
    }
    if (stage === STAGE_JEX_TOLD && hasBit(player, BIT_BEEN_DOWNSTAIRS)) {
      return [
        "I climbed down the trapdoor into the tunnels beneath Sophanem.",
        "I should look for a way through to Menaphos.",
      ];
    }
    if (stage === STAGE_JEX_TOLD) {
      return [
        "Jex told me the tunnels were opened when something burst up from",
        "the cellar. He covered the tunnel with a trapdoor, which I can",
        "reach by climbing down the ladder in the temple.",
        "",
        "He warned me to take a light source and a tinderbox.",
      ];
    }
    if (stage === STAGE_ASKED_ABOUT_TUNNELS) {
      return [
        "The High Priest suggested I ask <col=800000>Jex</col> about the Sect of",
        "Scabaras. He is at the <col=800000>Temple of the Lesser Gods</col> in the",
        "north east corner of Sophanem.",
      ];
    }
    if (stage === STAGE_STARTED) {
      return ["I should continue speaking with the <col=800000>High Priest</col> of Icthlarin."];
    }
    if (stage >= STAGE_CUTSCENE_1_DONE) {
      return [
        "The High Priest wants to free the citizens of Sophanem trapped in",
        "Menaphos. I agreed to help, and saw the Menaphites fire on his",
        "delegation when he tried to cross the bridge.",
        "",
        "I should ask him about ways into the city.",
      ];
    }
    return [
      "I can start this quest by talking to the <col=800000>High Priest</col> of",
      "Icthlarin in the <col=800000>Great Temple</col> in Sophanem.",
      "",
      "I must have completed <col=800000>Icthlarin's Little Helper</col> and",
      "<col=800000>Prince Ali Rescue</col>.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.THIEVING, 7000);
    player.getPacketSender().sendVarbit(VARBIT_CONTACT_PEOPLE_VIS, 1);
    removeOwnedNpcs(player);
  }


  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(BITS_ATTRIBUTE, 0);
  api.persistAttribute(LAMP_WISHES_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [GIANT_SCARAB_NPC_ID],
    key: "contact",
    name: "Contact!",
    varpId: VARP_CONTACT_MASTER,
    varbitId: VARBIT_CONTACT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    scrollTitle: "You have completed Contact!",
    scrollItemId: KERIS_ITEM_ID,
    rewardText: ["1 Quest Point", "7,000 Thieving XP", "A Keris", "A Combat Lamp", "Sophanem Bank Access"],
    questPoints: 1,
    xpRewards: [{ skillId: Skill.THIEVING.getIndex(), amount: 7000, label: "Thieving" }],
    rewardItemId: COMBAT_LAMP_ITEM_ID,
    rewardItemLabel: "Combat lamp",
    otherRewards: [
      "Access to the Sophanem dungeon",
      "Access to Sophanem's bank and shops",
      "Keris dagger",
    ],
    buildJournal,
    onReward: grantReward,
  });


  talks.register();
  api.onInterfaceActionClick(guardReply);
  cellar.register();
  api.onNpcInteraction("Jex", { "Talk-to": talkToAgent });
  api.onNpcInteraction("High Priest", { "Talk-to": talkToAgent });
  api.onNpcInteraction("Maisa", { "Talk-to": talkToAgent });
  api.onNpcInteraction("Osman", { "Talk-to": talkToAgent });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-drops:roll", protectKeris);
  api.onCustomEvent("npc-drops:location", placeKeris);
  api.onCustomEvent("ladders:climb", handleLadderClaim);
  api.onCanBank(refuseBank);
  api.onCustomEvent("bank:booth-closed", refuseItems);
  api.onCustomEvent("grand-exchange:can-open", refuseCollect);
  api.onCustomEvent("contact:departure", reportDeparture);
  api.onCustomEvent("player:bootstrap-complete", syncContactVarps);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcRoute(widenMaisaTalkRange);
  api.onItemAction(handleItemAction);
  api.onGroundItemPickup(handleGroundItemPickup);
  api.onNpcDeath(handleNpcDeath);
  api.onCustomEvent("npc:respawn-ticks", scenes.scarabRemoved);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDisconnect(scenes.interruptScene);
  api.onServerShutdown(scenes.settleScenes);
  api.onPlayerDisconnect(scenes.interruptBridge);
  api.onServerShutdown(scenes.settleContactBridges);
  // The dungeon's spike and spear traps (Evade/Disable, stepping on them).
  require("../contact/Traps.Contact")(api);
  // Its wall crushers, sand pits and scarab traps.
  require("../contact/Hazards.Contact")(api);
  // Its Scarab Mages' spell that puts a player's lights out.
  require("../contact/Mages.Contact")(api);
  // The Giant Scarab's and its Scarab Mage's attacks.
  require("../contact/Boss.Contact")(api);
};
