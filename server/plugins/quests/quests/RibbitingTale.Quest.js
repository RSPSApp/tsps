/**
 * The Ribbiting Tale of a Lily Pad Labour Dispute (members).
 *
 * The words come from the "The Ribbiting Tale of a Lily Pad Labour Dispute"
 * transcript page in data/definitions/npc-dialogues.json; this plugin supplies
 * the NPC variant selector for Marcellus, the blue frogs (Gary/Sue), the yellow
 * frogs (Dave/Jane) and Cuthbert, the prose-condition answers for the bed/chest
 * searches, the object interactions (orange tree, lily pad, bed, chest, dung,
 * the axe on the logs), the Cuthbert fight and the completion.
 *
 * Stage varbit 9844 "frog_quest" (varp 4152 "frog_quest_primary", bits 0-6):
 * cache CS2 script 4024 (the quest-progress lookup the quest list reads) maps
 * quest id 3515 (DB row 3515, RuneLite Quest.THE_RIBBITING_TALE...) to
 * get_varbit 9844. The step values follow RuneLite quest-helper's stage map and
 * the cache's own multilocs on 9844 (dump:loc):
 *   50891 (Lily pad, 1692,2983):   8-12 -> 50892 "Sabotage"
 *   52977 (Orange tree, 1695,2980): 10 -> 50888 "Chop down", else 50889 stump
 *   52978 (Bed, 1680,2973):        22-24 -> 50893 "Search"
 *   52979 (Capybara Dung, 1694,2976): 22-23 -> 50898 "Plant-evidence"
 * Stage map: 0 not started, 2 sent to the frogs, 4 frogs met, 6 Marcellus
 * wants a leader, 8 election planned, 10 chop the orange tree, 12 tree chopped
 * (pad sabotagable), 14 sabotaged, 15 hop-off cutscene, 16 Sue's terms,
 * 18 Marcellus wants proof, 20 steal something, 22 bed/chest/dung phase,
 * 24 chest unlocked, 26 plushy planted (fight Cuthbert), 28 Cuthbert
 * defeated, 30 Marcellus accepts, 32 complete.
 *
 * Rewards per the OSRS Wiki: 1 Quest point, 2,000 Woodcutting XP and access to
 * the new hardwood Farming patch (varbit 9845 "frog_quest_patch_unlocked").
 *
 * Packet evidence: RSProx database capture 1695, ticks 8893-9360. The
 * hop-off uses its camera, actor positions, forced hops, fades and pauses;
 * the chest uses the cache's native five-letter combination interface.
 * Unrecorded alternate branches remain based on the Wiki transcript.
 */
module.exports = function registerRibbitingTaleQuest(api) {
  const {
    Animation, Boundary, ChatTextLayout, CountdownTask, DialogueChainBuilder, ActionDialogue,
    ChatType, GameObject, Graphic, Location, ObjectManager, PrivateArea,
    StatementDialogue, Task, TaskManager,
    Equipment,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { holdSceneClicks, setCutsceneInterface } = require("../QuestScenes");
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");
  const { afterArrival, ignoreInputWhenDue } = require("../../objects/ArriveDelay");

  const PAGE = "The Ribbiting Tale of a Lily Pad Labour Dispute";
  const START_HOOK = "quest:the-ribbiting-tale-of-a-lily-pad-labour-dispute:start";

  // Varbit 9844 frog_quest (CS2 4024 case 3515), 9845 frog_quest_patch_unlocked.
  const VARBIT_PATCH_UNLOCKED = 9845;

  const STAGE_STARTED = 2;
  const STAGE_FROGS = 4;
  const STAGE_LEADER = 6;
  const STAGE_ELECTION = 8;
  const STAGE_TREE = 10;
  const STAGE_SABOTAGED = 12;
  const STAGE_DEMOCRACY_DONE = 14;
  const STAGE_HOP_OFF = 15;
  const STAGE_TERMS = 16;
  const STAGE_PROOF = 18;
  const STAGE_BLAME = 20;
  const STAGE_STEAL = 22;
  const STAGE_CHEST = 24;
  const STAGE_PLANTED = 26;
  const STAGE_CUTHBERT_DEAD = 28;
  const STAGE_ACCEPTED = 30;
  const STAGE_COMPLETE = 32;

  // Every line's chat head in the four public recordings (docs/quests/the-ribbiting-tale-of-a-lily-pad-labour-dispute),
  // which agree. A line repeated in a talk none of them shows gets the same head there (inferred).
  const CHATHEADS = require("../data/ribbiting-tale-chatheads.json");
  const NAME_PLACEHOLDER = "[player name]";
  const CHATHEAD_NAME = "a"; // the heads of lines with a name are kept for a name that adds no row

  const WOODCUTTING_REQUIREMENT = 15;
  // The completion scroll, the same in all four public recordings (rsprox.com 00f9e47a tick 1368, 5c233a3a tick 1306,
  // ebad4536 tick 5516, 1cd8a386 tick 8705).
  const COMPLETION_JINGLE = 154;
  const SCROLL_ITEM_ZOOM = 400;
  const SCROLL_ITEM_POSITION = [78, 128];
  const REWARD_TEXT = ["1 Quest Point", "Access to a new Hardwood", "Farming Patch", "2,000 Woodcutting XP"];
  const CHILDREN_OF_THE_SUN_KEY = "children_of_the_sun";

  const MARCELLUS_NPC_IDS = new Set([NpcIdentifiers.MARCELLUS, NpcIdentifiers.MARCELLUS_2]);
  const BLUE_FROG_NPC_IDS = new Set([
    NpcIdentifiers.FROG_12, NpcIdentifiers.FROG_16, // unnamed-at-first Gary/Sue
    13402, 13404, // cache per-player Gary/Sue parents, both present in1695

    NpcIdentifiers.GARY,
    NpcIdentifiers.GARY_2,
    NpcIdentifiers.SUE,
    NpcIdentifiers.SUE_2,
  ]);
  const YELLOW_FROG_NPC_IDS = new Set([
    13403, 13405, // cache Dave/Jane parents

    NpcIdentifiers.DAVE_2,
    NpcIdentifiers.DAVE_3,
    NpcIdentifiers.JANE,
    NpcIdentifiers.JANE_2,
  ]);
  const CUTHBERT_NPC_IDS = new Set([NpcIdentifiers.CUTHBERT, NpcIdentifiers.CUTHBERT_2, 13406]);
  // Transform-parent Marcellus is also indexed to the quest page.
  const CUTSCENE_MARCELLUS_NPC_ID = 13401;
  const OWNED_NPC_IDS = new Set([
    ...MARCELLUS_NPC_IDS,
    ...BLUE_FROG_NPC_IDS,
    ...YELLOW_FROG_NPC_IDS,
    ...CUTHBERT_NPC_IDS,
    CUTSCENE_MARCELLUS_NPC_ID,
    NpcIdentifiers.CUTHBERT_LORD_OF_DREAD,
  ]);

  const JANE_NPC_ID = NpcIdentifiers.JANE;
  // Talk-to resolves the cache transform parent (13405), not the named child (12951).
  const JANE_NPC_IDS = new Set([NpcIdentifiers.JANE, NpcIdentifiers.JANE_2, 13405]);
  const MARCELLUS_NPC_ID = NpcIdentifiers.MARCELLUS;
  const CUTHBERT_COMBAT_NPC_ID = NpcIdentifiers.CUTHBERT_LORD_OF_DREAD;

  const LOVE_LETTER_ITEM_ID = ItemIdentifiers.LOVE_LETTER; // 28986
  const PLUSHY_ITEM_ID = ItemIdentifiers.PLUSHY; // 28987
  const BRONZE_AXE_ITEM_ID = ItemIdentifiers.BRONZE_AXE; // 1351
  const AXE_ITEM_IDS = [
    ItemIdentifiers.BRONZE_AXE,
    ItemIdentifiers.IRON_AXE,
    ItemIdentifiers.STEEL_AXE,
    ItemIdentifiers.BLACK_AXE,
    ItemIdentifiers.MITHRIL_AXE,
    ItemIdentifiers.ADAMANT_AXE,
    ItemIdentifiers.RUNE_AXE,
    ItemIdentifiers.DRAGON_AXE,
    ItemIdentifiers.INFERNAL_AXE,
    ItemIdentifiers._3RD_AGE_AXE,
    ItemIdentifiers.CRYSTAL_AXE,
    ItemIdentifiers.DRAGON_FELLING_AXE,
  ];

  // Null-named multilocs on varbit 9844; the resolved ids are the identifiers.
  const LILY_PAD_MULTILOC_ID = 50891; // -> 50890 / 50892 (LILY_PAD_2)
  const ORANGE_TREE_MULTILOC_ID = 52977; // -> 50887 / 50889 / 50888 (ORANGE_TREE_16)
  const BED_MULTILOC_ID = 52978; // -> 50894 / 50893 (BED_219)
  const DUNG_MULTILOC_ID = 52979; // -> 50897 / 50898 (CAPYBARA_DUNG_2) / 50899
  const CHEST_OBJECT_ID = ObjectIdentifiers.CHEST_246; // 50895
  const LOGS_OBJECT_ID = ObjectIdentifiers.LOGS; // 5581

  // Captures 1102, 1695, 105696 and 106075 all spawn him here, then he walks to the player.
  const CUTHBERT_SPAWN_TILE = { x: 1689, y: 2979, z: 0 };
  const CUTHBERT_SHOUT = "You! Prepare to face the Lord of Dread!";
  const CUTHBERT_NAME = "Cuthbert, Lord of Dread";
  const LILY_PAD_APPROACH_RANGE = 2;
  const PAD_TICKS = 4;
  const PAD_STOOP_ANIMATION = 827, PAD_THROW_ANIMATION = 385; // human_pickupfloor, human_throw
  const PAD_THROW_SOUND = 2708, PAD_THROW_SOUND_DELAY = 20; // thrown
  const TREE_TICKS = 4;
  const TREE_FALL_SOUND = 2734; // tree_fall
  const CHOP_MESSAGE = "You swing your axe at the tree.";
  // Live's two lines (recordings 1467 tick 31, 1509 ticks 52-56).
  const NO_AXE = "You need an axe to chop down this tree.<br>You do not have an axe which you have the woodcutting level to use.";
  const CUTHBERT_MUSIC_TRACK = 29; // "Attack 6": unlocked and played when he appears.
  const LOOT_TRACKER_NPC_SCRIPT = 7191; // loottracker_register_source_npc: npc, the kill's key, count, -1
  /** From his end (stage 28) to his health bar's fade out. */
  const CUTHBERT_BAR_TICKS = 4;
  const LOCUS_LOGS_TILE = { x: 1683, y: 2975, z: 0 };

  const PATCH_UNLOCKED_ATTRIBUTE = "ribbiting-tale:patch-unlocked";
  const MARCELLUS_GREETED_ATTRIBUTE = "ribbiting-tale:marcellus-greeted";
  const MARCELLUS_PAGE = "Marcellus";
  const MARCELLUS_ONCE_VARIANT = "standard-dialogue-once-after-completing-the-ribbiting-tale-of-a-lily-pad-labour-dispute";
  const MARCELLUS_ONCE_CONTINUES_STEP = "Gp6bkr"; // "Continues as below": into his farmer's menu
  const HARDWOOD_PATCH_ID = 50692;
  const LEGACY_CHEST_ATTRIBUTE = "quest.ribbiting-tale.chest-unlocked";
  const STAGE_VERSION_ATTRIBUTE = "ribbiting-tale:stage-version";
  const QUEST_KEY = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";

  const LOVE_LETTER_LINES = [
    "My dearest Nalia,",
    "As I gaze into the night sky, the stars shine like diamonds, reminding me of your " +
      "radiant beauty. Over the years, my love for you has only grown. It matures like a " +
      "fine cheese, developing a scent that is truly unforgettable. I pray to Ralos that we " +
      "will soon be united, and I also pray that this letter is not mysteriously lost like " +
      "the last 28 I sent.",
    "Forever yours, Marcellus",
  ];

  const CHEST_INTERFACE = 809;
  const CHEST_CODE_ROW = 3511;
  const CHEST_OPEN_ANIMATION = 536, CHEST_OPEN_ANIMATION_DELAY = 10; // human_openchest
  const CHEST_UNLOCK_SOUND = 2419, CHEST_OPEN_SOUND = 52, CHEST_OPEN_SOUND_DELAY = 10; // unlock, chest_open
  const CHEST_CLOSE_SOUND = 51, CHEST_CLOSE_SOUND_DELAY = 45; // chest_close
  const DUNG_STOOP_ANIMATION = 827, DUNG_SOUND = 2285; // human_pickupfloor, apple_splat
  const NALIA_CODE = 334490; // Captured resume_p_countdialog value for the NALIA combination.
  const BUSY_VARBIT = 12393; // busy
  const FADE_UID = (161 << 16) | 1;
  const MINIMAP_STATE_VARBIT = 6719; // minimap_state
  const MINIMAP_OFF = 2;
  const DUNG_CHECK_TICKS = 4;
  /** Live's view of the hop-off beside cutscene_status, the same in all four public recordings. */
  const HOP_FOV_CLAMP = 3, HOP_AREA_SOUNDS_VOLUME = 25;
  const FOV_CLAMP_VARBIT = 4606; // fov_clamp
  const DRAW_DISTANCE_OVERRIDE_VARBIT = 18141; // draw_distance_max_override
  const HIDE_ROOFTOPS_OVERRIDE_VARBIT = 17775; // option_hide_rooftops_override
  const AREA_SOUNDS_VOLUME_VARP = 5589; // option_areasounds_override
  const AREA_SOUNDS_OVERRIDE_VARP = 5588; // areasounds_override
  const SET_DRAW_DISTANCE_SCRIPT = 6021, APPLY_REMOVE_ROOF_SCRIPT = 7917; // settings_set_draw_distance, settings_apply_remove_roof
  const HIGHLIGHTING_OFF_SCRIPT = 5485, HIGHLIGHTING_ON_SCRIPT = 5487; // highlighting_off, highlighting_on
  const XP_DROPS_UID = (161 << 16) | 9, XP_DROPS_GROUP = 122; // toplevel_osrs_stretch:xp_drops, xp_drops
  const HOP_VARIANT = "democracy-at-work-watching-the-frog-hop-off";
  const TERMS_VARIANT = "peace-talks-talking-to-gary-or-sue";
  const scenes = new WeakMap();
  const pendingChests = new WeakMap();
  const playerTasks = new WeakMap();
  const actions = new WeakSet();
  const checkingDung = new WeakSet();
  const busyPlayers = new WeakSet();
  const acceptedStarts = new WeakSet();
  const HEADS = { Marcellus: 13401, Gary: 13402, Dave: 13403, Sue: 13404, Jane: 13405, Cuthbert: 13406 };
  const HOP_ACTORS = [
    ["sue", 12948, 1694, 2982, 1692, 2982],
    ["cuthbert", 12956, 1694, 2983, 1692, 2983],
    ["gary", 12940, 1696, 2982, 1694, 2982],
    ["jane", 12952, 1692, 2988, 1690, 2986],
    ["dave", 12944, 1693, 2986, 1691, 2984],
    ["frog", 12960, 1694, 2988, 1692, 2986],
    ["capybara-a", 12958, 1700, 2981, 1691, 2983],
    ["capybara-b", 12959, 1699, 2979, 1691, 2983],
    ["capybara-c", 12958, 1696, 2986, 1694, 2984],
  ];
  let quest;

  function later(key, ticks, callback) {
    if (key?.isPlayer?.()) {
      const player = key;
      key = playerTasks.get(player);
      if (!key) { key = {}; playerTasks.set(player, key); }
    }
    TaskManager.submit(new CountdownTask(key, ticks, callback));
  }
  function fade(player, out) {
    player.getPacketSender().sendSubInterface(FADE_UID, 174, 1, {
      postScripts: [{ scriptId: 948, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }],
    });
  }
  /**
   * The hop-off's client side: cutscene_status, no minimap, no side tabs, no npc or ground item menus, no experience
   * drops, and the field of view, draw distance, roofs and area sounds of the scene.
   */
  function cutscene(player, scene, on) {
    if (Boolean(scene.cutscene) === on) return;
    scene.cutscene = on;
    setCutsceneInterface(player, on);
    const sender = player.getPacketSender();
    sender.sendVarbit(FOV_CLAMP_VARBIT, on ? HOP_FOV_CLAMP : 0)
      .sendConfig(AREA_SOUNDS_VOLUME_VARP, on ? HOP_AREA_SOUNDS_VOLUME : 0).sendConfig(AREA_SOUNDS_OVERRIDE_VARP, on ? 1 : 0)
      .sendVarbit(DRAW_DISTANCE_OVERRIDE_VARBIT, on ? 1 : 0).sendVarbit(HIDE_ROOFTOPS_OVERRIDE_VARBIT, on ? 1 : 0)
      .sendInterfaceScript(SET_DRAW_DISTANCE_SCRIPT).sendInterfaceScript(APPLY_REMOVE_ROOF_SCRIPT)
      .sendInterfaceScript(on ? HIGHLIGHTING_OFF_SCRIPT : HIGHLIGHTING_ON_SCRIPT);
    if (on) sender.closeSubInterface(XP_DROPS_UID);
    else if (player.getAttribute(api.core.XPDROPS_ENABLED_ATTRIBUTE) === true) sender.sendSubInterface(XP_DROPS_UID, XP_DROPS_GROUP, 1);
  }
  /** The song that is on, sent again: live does at both ends of the hop-off. */
  function repeatSong(player) {
    const track = player.getSession?.()?.getCurrentMusicTrack?.() ?? -1;
    if (track >= 0) player.getPacketSender().sendSong(track);
  }
  function controls(player, active) {
    player.getMovementQueue().reset().setBlockMovement(active);
    player.setUntargetable(active);
    player.getPacketSender().sendVarbit(12393, active ? 1 : 0).sendVarbit(6719, active ? 2 : 0);
  }
  /**
   * Holds the player in place for a short action: `steps[n]` runs n ticks in, and the last one lets them go. One who is
   * moved, killed or logged out first is let go there and then, and no more steps run. `busy` goes on with the action
   * for a player who walked up to it and a tick later for one already there (rsprox.com 00f9e47a ticks 817 and 809),
   * and stays on until the box or line the action opened closes (endBusy).
   */
  function act(player, walkedUp, steps) {
    const sender = player.getPacketSender();
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    const start = player.getLocation().clone();
    const area = player.getPrivateArea();
    const last = Math.max(...Object.keys(steps).map(Number));
    actions.add(player);
    if (walkedUp) setBusy(player, true);
    // Not keyed by the player: whatever cancels a player's tasks would leave them held.
    let ticks = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        ticks++;
        const here = actions.has(player) && player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
          && player.getLocation().equals(start) && player.getPrivateArea() === area;
        if (here && ticks < last) {
          if (ticks === 1 && !walkedUp) setBusy(player, true);
          return void steps[ticks]?.();
        }
        this.stop();
        actions.delete(player);
        if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
        if (here) steps[last]();
        else if (player.isRegistered()) sender.sendInterfaceRemoval(); // the action's box goes with it
        if (!here || sender.getChatboxGroupId() < 0) setBusy(player, false);
      }
    })(1));
  }

  function setBusy(player, on) {
    if (busyPlayers.has(player) === on) return;
    if (on) busyPlayers.add(player);
    else busyPlayers.delete(player);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, on ? 1 : 0);
  }

  /**
   * `busy` goes off as the chat box closes, however it does: continued (rsprox.com 00f9e47a ticks 825 and 1245) or
   * walked away from (816 and 1184). One line giving way to the next does not close it.
   */
  function endBusy({ player }) {
    if (!actions.has(player) && player.getPacketSender().getChatboxGroupId() < 0) setBusy(player, false);
  }

  /** World clicks do nothing during an action, and leave its box up (rsprox.com 00f9e47a tick 820). */
  function ignoreInputWhileActing(input) {
    if (actions.has(input.player)) input.handled = true;
  }

  function freeze(player) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, "", false) }, true)
    ));
  }
  class HopOff extends PrivateArea {
    constructor(player) { super([new Boundary(1664, 1727, 2944, 3007, 0)]); this.owner = player; }
    canAttack() { return false; }
    canTeleport() { return false; }
    postLeave(actor, logout) {
      if (actor === this.owner && scenes.get(actor)?.area === this) {
        scenes.get(actor).area = null; // it is being left already
        cleanScene(actor, false);
      }
      super.postLeave(actor, logout);
    }
  }
  function cleanScene(player, returnPlayer = true) {
    const scene = scenes.get(player);
    if (!scene) return;
    scenes.delete(player);
    TaskManager.cancelTasks(scene);
    if (!returnPlayer) player.getDialogueManager().reset(); // taken out of it: its line goes too
    for (const actor of scene.actors.values()) api.removeNpc(actor);
    // Only the scene's own hold: a death or a teleport that has taken the player over keeps its own.
    const movement = player.getMovementQueue();
    if (movement.getBlockMovementGeneration() === scene.hold) movement.reset().setBlockMovement(false);
    player.setUntargetable(false);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    cutscene(player, scene, false);
    player.getPacketSender().sendCameraUnlock(false).sendCameraReset().closeSubInterface(FADE_UID);
    // One who died in it leaves the area with the respawn.
    if (scene.area && player.getArea() === scene.area && (returnPlayer || isAlive(player))) {
      scene.area.leave(player, false);
      if (returnPlayer) player.moveTo(scene.returnTo);
    }
  }
  const isAlive = (player) => !player.isDyingReturn() && player.getHitpoints() > 0;
  /**
   * Ends the scene, on every tick from its first dark to Sue's talk, for a player who is not where it has them: moved,
   * teleported, dead or gone. Submitted before the scene's steps, so it runs ahead of them; no key, so nothing cancels it.
   */
  function watchScene(player, scene) {
    TaskManager.submit(new (class extends Task {
      execute() {
        if (scenes.get(player) === scene) {
          if (player.isRegistered() && isAlive(player) && player.getLocation().equals(scene.at)) return;
          cleanScene(player, false);
        }
        this.stop();
      }
    })(1));
  }
  /** Closes the talk the scene ends in, on any tick, for a player who is no longer where it began. */
  function watchTalk(player, tile) {
    TaskManager.submit(new (class extends Task {
      execute() {
        const talking = player.isRegistered() && player.getPacketSender().getChatboxGroupId() >= 0;
        if (talking && isAlive(player) && player.getLocation().equals(tile)) return;
        if (talking) player.getPacketSender().sendInterfaceRemoval();
        this.stop();
      }
    })(1));
  }
  function playHop(player, anchor) {
    startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, HOP_VARIANT, steps => {
      if (!anchor) return steps;
      return steps.slice(steps.findIndex(step => step.id === anchor) + 1);
    });
  }
  function beginHop(player) {
    if (scenes.has(player)) return;
    const returnTo = player.getLocation().clone();
    const scene = { returnTo, at: returnTo, actors: new Map(), area: null };
    scenes.set(player, scene);
    const movement = player.getMovementQueue();
    movement.reset().setBlockMovement(true);
    scene.hold = movement.getBlockMovementGeneration();
    player.setUntargetable(true);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    watchScene(player, scene);
    freeze(player); fade(player, true);
    // In the dark, two ticks in (rsprox.com 00f9e47a tick 861, 5c233a3a 821, ebad4536 5029, 1cd8a386 7830).
    later(scene, 2, () => {
      cutscene(player, scene, true);
      scene.area = new HopOff(player); scene.area.enter(player);
      scene.at = new Location(1696, 2983, 0);
      player.moveTo(scene.at.clone());
      player.forcePositionToFace(new Location(1694, 2983, 0)); // west, at the hoppers, with the teleport
      for (const [key, id, x, y, faceX, faceY] of HOP_ACTORS) {
        const npc = api.spawnNpc({ id, x, y, z: 0, owner: player, ownerOnly: true, wanderRadius: 0 });
        if (npc) { scene.actors.set(key, npc); scene.area.enter(npc); npc.setPositionToFace(new Location(faceX, faceY, 0)); }
      }
      repeatSong(player);
    });
    later(scene, 3, () => {
      const rates = { rate: 232, rate2: 100, heightRelative: false };
      player.getPacketSender().sendCameraMoveTo(1685, 2989, 550, rates).sendCameraLookAt(1697, 2981, 350, rates);
    });
    later(scene, 4, () => fade(player, false));
    later(scene, 6, () => playHop(player));
  }
  function frogHop(player, stepId, cuthbert) {
    const scene = scenes.get(player);
    if (!scene) return;
    freeze(player);
    later(scene, 1, () => {
      const npc = scene.actors.get(cuthbert ? "cuthbert" : "sue");
      const y = cuthbert ? 2983 : 2982;
      const delay = cuthbert ? 13 : 7, animation = cuthbert ? 1797 : 10957;
      if (npc) {
        npc.performAnimation(new Animation(animation, cuthbert ? 6 : 0));
        npc.exactMove(new Location(1692, y, 0), { startCycles: delay, endCycles: cuthbert ? 30 : 24, angle: 512 });
      }
      player.getPacketSender().sendSoundEffect(2461, 1, delay).sendSoundEffect(842, 1, delay);
      if (cuthbert) player.getPacketSender().sendGraphic(new Graphic(68, 20), new Location(1692, 2983, 0)).sendSoundEffect(2496, 1, 20);
    });
    if (cuthbert) later(scene, 2, () => {
      const npc = scene.actors.get("cuthbert"); if (npc) api.removeNpc(npc);
      scene.actors.delete("cuthbert");
      scene.actors.get("sue")?.setPositionToFace(new Location(1692, 2983, 0)); // where he sank
      ObjectManager.register(new GameObject(29733, new Location(1692, 2983, 0), 10, 0, scene.area), true);
      player.getPacketSender().sendSoundEffect(843, 1, 0);
    });
    later(scene, cuthbert ? 7 : 3, () => playHop(player, stepId));
  }
  function finishHop(player) {
    const scene = scenes.get(player);
    if (!scene) return;
    advance(player, STAGE_TERMS); freeze(player); fade(player, true);
    later(scene, 2, () => {
      const area = scene.area; scene.area = null;
      scene.at = scene.returnTo;
      if (area) { area.leave(player, false); player.moveTo(scene.returnTo); }
      // Two ticks into the closing dark: 00f9e47a tick 908, 5c233a3a 872, ebad4536 5079, 1cd8a386 7914.
      cutscene(player, scene, false);
      player.getPacketSender().sendCameraUnlock(false).sendCameraReset();
    });
    // With the light, live sends the song again (00f9e47a tick 910, 5c233a3a 877, ebad4536 5084, 1cd8a386 7916).
    later(scene, 4, () => { fade(player, false); repeatSong(player); });
    later(scene, 6, () => {
      cleanScene(player);
      startTranscript(api, player, NpcIdentifiers.SUE, PAGE, TERMS_VARIANT);
      watchTalk(player, scene.returnTo);
    });
  }


  /** Cuthbert, Lord of Dread spawn per player (owner-only). */
  const cuthbertByPlayer = new Map();
  /** Players his arrival started the battle music for: the area's song comes back at his end. */
  const battleMusic = new WeakSet();

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  function wearingAxe(player) {
    const weapon = player.getEquipment().get(Equipment.WEAPON_SLOT);
    return Boolean(weapon && AXE_ITEM_IDS.includes(weapon.getId?.()));
  }



  function meetsRequirements(player) {
    if (player.getSkillManager().getMaxLevel(Skill.WOODCUTTING) < WOODCUTTING_REQUIREMENT) {
      return false;
    }
    const request = { player, key: CHILDREN_OF_THE_SUN_KEY, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Advances the stage without ever regressing. */
  function advance(player, stage) {
    if (quest.getStage(player) >= stage) return;
    quest.setStage(player, stage);
  }

  // ==========================================================================
  // Cuthbert, Lord of Dread
  // ==========================================================================

  function spawnCuthbert(player, announce = true) {
    if (cuthbertByPlayer.has(player)) return;
    const npc = api.spawnNpc({
      id: CUTHBERT_COMBAT_NPC_ID,
      x: CUTHBERT_SPAWN_TILE.x,
      y: CUTHBERT_SPAWN_TILE.y,
      z: CUTHBERT_SPAWN_TILE.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) {
      cuthbertByPlayer.set(player, npc);
      npc.forceChat(CUTHBERT_SHOUT);
      const sender = player.getPacketSender();
      // Recorded on the planting tick: the hint arrow, the chatbox line and the battle music.
      sender.sendEntityHint(npc);
      if (announce) {
        sender.sendTypedMessage(ChatType.NPC_SAY, `${CUTHBERT_NAME}|${CUTHBERT_SHOUT}`);
        api.emitCustomEvent("music:unlock-track", { player, trackId: CUTHBERT_MUSIC_TRACK });
        sender.sendSong(CUTHBERT_MUSIC_TRACK);
        battleMusic.add(player);
      }
      watchCuthbert(player, npc, false);
      npc.getCombat().attack(player);
    }
  }

  /**
   * His health bar, up from the tick he appears (rsprox.com 00f9e47a tick 1245, 5c233a3a 1187, ebad4536 5405,
   * 1cd8a386 8535). Ours: it goes when the player leaves him out of sight and is back when they return.
   *
   * It also sees him gone from the world. `onNpcDeath` names a killer, and reflected or poison damage has none (a ring of
   * recoil, Vengeance): killed that way the fight ends here, a tick later. Taken out alive, he comes back.
   */
  function watchCuthbert(player, npc, shown, arrived = false) {
    if (cuthbertByPlayer.get(player) !== npc) return;
    if (!npc.isRegistered()) {
      if (npc.getHitpoints() <= 0) endFight(player);
      else if (arrived) ensureCuthbert(player);
      else later(player, 1, () => watchCuthbert(player, npc, shown)); // still waiting for a place in the world
      return;
    }
    const near = npc.getLocation().isWithinDistance(player.getLocation(), player.getNpcViewDistance());
    if (near && !shown) {
      api.emitCustomEvent("boss-hud:show", { player, npcId: CUTHBERT_COMBAT_NPC_ID, current: npc.getHitpoints(), maximum: npc.getMaxHitpoints() });
    } else if (!near && shown) hideBar(player);
    later(player, 1, () => watchCuthbert(player, npc, near, true));
  }

  /** Its container is emptied as it clears (script 2249: rsprox.com 00f9e47a tick 1280, 5c233a3a 1203, ebad4536 5421, 1cd8a386 8555). */
  function hideBar(player) {
    api.emitCustomEvent("boss-hud:hide", { player, npcId: CUTHBERT_COMBAT_NPC_ID, clearContainer: true });
  }

  const isCuthbert = (mobile) => mobile?.isNpc?.() === true && mobile.getId() === CUTHBERT_COMBAT_NPC_ID;

  function handleDamageApplied({ target }) {
    if (!isCuthbert(target)) return;
    const player = target.getOwner?.();
    if (cuthbertByPlayer.get(player) !== target) return;
    api.emitCustomEvent("boss-hud:update", { player, npcId: CUTHBERT_COMBAT_NPC_ID, current: target.getHitpoints() });
  }

  /** What played before the battle music: the area's song, or the player's own choice in the other music modes. */
  function endBattleMusic(player) {
    if (!battleMusic.delete(player)) return;
    const track = player.getSession().getCurrentMusicTrack();
    if (track >= 0) player.getPacketSender().sendSong(track);
  }

  /**
   * Continue on the plushy box spawns Cuthbert (its `after`). A box closed any other way (a walk
   * click, Escape, a dialogue that replaces it) drops that callback, so until he is out, check each
   * tick and bring him in once the box is gone; stage 26 is saved already and nothing else would.
   */
  function watchPlantedBox(player) {
    later(player, 1, () => {
      if (quest.getStage(player) !== STAGE_PLANTED || cuthbertByPlayer.has(player)) return;
      if (player.getDialogueManager().getCurrent?.()) {
        watchPlantedBox(player);
        return;
      }
      spawnCuthbert(player);
    });
  }

  function removeCuthbert(player) {
    const npc = cuthbertByPlayer.get(player);
    cuthbertByPlayer.delete(player);
    battleMusic.delete(player);
    if (npc) {
      hideBar(player);
      api.removeNpc(npc);
      player.getPacketSender().clearHintArrow?.();
    }
  }

  /** Respawning on login covers a logout (or death) mid-fight while the fight is pending. */
  function ensureCuthbert(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_PLANTED || stage >= STAGE_CUTHBERT_DEAD) {
      removeCuthbert(player);
      return;
    }
    removeCuthbert(player);
    spawnCuthbert(player, false); // a relog mid-fight only brings him back, with his arrow
  }

  function handleNpcDeath(event) {
    const { npc, killer } = event;
    if (event.npcId !== CUTHBERT_COMBAT_NPC_ID) return;
    const owner = killer?.isPlayer?.() && cuthbertByPlayer.get(killer) === npc
      ? killer
      : npc?.getOwner?.();
    if (!owner || !owner.isPlayer?.() || cuthbertByPlayer.get(owner) !== npc) return;
    endFight(owner);
  }

  /** His end, once per fight, whoever or whatever killed him. */
  function endFight(owner) {
    cuthbertByPlayer.delete(owner);
    const stage = quest.getStage(owner);
    if (stage >= STAGE_PLANTED && stage < STAGE_CUTHBERT_DEAD) {
      quest.setStage(owner, STAGE_CUTHBERT_DEAD);
    }
    // Live's loot tracker hears of him, who drops nothing, on this tick in all four (00f9e47a 1272, 5c233a3a 1195,
    // ebad4536 5413, 1cd8a386 8547).
    const kill = { player: owner, key: undefined };
    api.emitCustomEvent("loot-tracker:next-key", kill);
    if (Number.isInteger(kill.key)) owner.getPacketSender().sendClientScript(LOOT_TRACKER_NPC_SCRIPT, CUTHBERT_COMBAT_NPC_ID, kill.key, 1, -1);
    endBattleMusic(owner);
    later(owner, CUTHBERT_BAR_TICKS, () => hideBar(owner));
  }

  function resetRunState(player) {
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, 1);
    removeCuthbert(player);
  }

  // ==========================================================================
  // Transcript variant selection
  // ==========================================================================

  function selectVariant(event) {
    const { player, npcId } = event;
    if (!player || !npcId) return null;
    if (MARCELLUS_NPC_IDS.has(npcId) || npcId === CUTSCENE_MARCELLUS_NPC_ID) {
      return marcellusVariant(player);
    }
    if (BLUE_FROG_NPC_IDS.has(npcId)) return blueFrogVariant(player);
    if (YELLOW_FROG_NPC_IDS.has(npcId)) return yellowFrogVariant(player, npcId);
    if (CUTHBERT_NPC_IDS.has(npcId)) return cuthbertVariant(player);
    return null;
  }

  function marcellusVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= 0) {
      return meetsRequirements(player)
        ? "crazy-frogs-talking-to-marcellus"
        : "crazy-frogs-talking-to-marcellus-without-the-requirements-to-start";
    }
    if (stage <= STAGE_STARTED) return "crazy-frogs-talking-to-marcellus-talking-to-marcellus-again";
    if (stage <= STAGE_FROGS) return "crazy-frogs-talking-to-marcellus-after-talking-to-gary-and-sue";
    // 16 is Sue's terms still unheard; the terms reach Marcellus at 18 (capture 106075 tick 998).
    if (stage <= STAGE_TERMS) {
      return "crazy-frogs-talking-to-marcellus-after-talking-to-gary-and-sue-talking-to-marcellus-again";
    }
    if (stage <= STAGE_PROOF) return "peace-talks-talking-to-marcellus-after-talking-to-gary-and-sue";
    if (stage <= STAGE_CHEST) {
      return "peace-talks-talking-to-marcellus-after-talking-to-gary-and-sue-talking-to-marcellus-again";
    }
    if (stage < STAGE_CUTHBERT_DEAD) {
      return "peace-talks-talking-to-dave-jane-or-marcellus-before-defeating-cuthbert";
    }
    if (stage <= STAGE_CUTHBERT_DEAD) return "peace-talks-telling-marcellus-of-the-evidence";
    if (stage <= STAGE_ACCEPTED) {
      return "peace-talks-telling-marcellus-of-the-evidence-talking-to-marcellus-again";
    }
    return "post-quest-dialogue-talking-to-marcellus";
  }

  function blueFrogVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= STAGE_STARTED) return "crazy-frogs-talking-to-the-blue-frogs";
    if (stage <= STAGE_FROGS) return "crazy-frogs-talking-to-the-blue-frogs-talking-to-gary-or-sue-again";
    if (stage <= STAGE_LEADER) return "democracy-at-work-talking-to-gary-or-sue";
    if (stage <= STAGE_SABOTAGED) {
      return "democracy-at-work-talking-to-gary-or-sue-talking-to-gary-or-sue-again";
    }
    if (stage <= STAGE_DEMOCRACY_DONE) {
      return "democracy-at-work-talking-to-gary-or-sue-after-sabotaging-the-lily-pad";
    }
    if (stage <= STAGE_HOP_OFF) return "democracy-at-work-watching-the-frog-hop-off";
    if (stage <= STAGE_TERMS) return "peace-talks-talking-to-gary-or-sue";
    if (stage <= STAGE_PROOF) return "peace-talks-talking-to-gary-or-sue-talking-to-gary-or-sue-again";
    if (stage <= STAGE_BLAME) return "peace-talks-talking-to-gary-or-sue-2";
    if (stage < STAGE_PLANTED) {
      return held(player, PLUSHY_ITEM_ID)
        ? "peace-talks-talking-to-gary-or-sue-with-the-plushy"
        : "peace-talks-talking-to-gary-or-sue-talking-to-gary-or-sue-again-2";
    }
    if (stage < STAGE_CUTHBERT_DEAD) {
      return "peace-talks-talking-to-gary-or-sue-before-defeating-cuthbert";
    }
    if (stage <= STAGE_CUTHBERT_DEAD) return "peace-talks-talking-to-gary-or-sue-after-defeating-cuthbert";
    if (stage <= STAGE_ACCEPTED) {
      return "peace-talks-talking-to-gary-or-sue-after-marcellus-accepts-the-terms";
    }
    return "post-quest-dialogue-talking-to-gary-or-sue";
  }

  function yellowFrogVariant(player, npcId) {
    const stage = quest.getStage(player);
    if (stage <= STAGE_FROGS) return "crazy-frogs-talking-to-the-blue-frogs-talking-to-dave-or-jane";
    if (stage <= STAGE_ELECTION) return "democracy-at-work-talking-to-dave-or-jane";
    if (stage < STAGE_SABOTAGED) return "democracy-at-work-talking-to-dave-or-jane-again";
    if (stage <= STAGE_DEMOCRACY_DONE) {
      return JANE_NPC_IDS.has(npcId)
        ? "democracy-at-work-after-chopping-down-the-orange-tree"
        : "democracy-at-work-after-chopping-down-the-orange-tree-talking-to-dave-or-jane-after-chopping-down-the-orange-tree";
    }
    if (stage <= STAGE_BLAME) {
      return "peace-talks-talking-to-gary-or-sue-talking-to-dave-or-jane-after-the-hop-off";
    }
    if (stage < STAGE_PLANTED) return "peace-talks-talking-to-dave-or-jane";
    if (stage < STAGE_CUTHBERT_DEAD) {
      return "peace-talks-talking-to-dave-jane-or-marcellus-before-defeating-cuthbert";
    }
    if (stage < STAGE_COMPLETE) return "peace-talks-talking-to-dave-or-jane";
    return "post-quest-dialogue-talking-to-dave-or-jane";
  }

  function cuthbertVariant(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_LEADER) return "crazy-frogs-talking-to-the-blue-frogs-talking-to-cuthbert";
    return "democracy-at-work-talking-to-cuthbert";
  }

  // ==========================================================================
  // Conditions and dialogue side effects
  // ==========================================================================

  /** The bed/chest prose conditions. */
  function answerCondition(event) {
    const { player, npcId, stepId } = event;
    if (!player || !stepId || !OWNED_NPC_IDS.has(npcId)) return null;
    switch (stepId) {
      case "GN3nQt": // already holding the love letter
        return held(player, LOVE_LETTER_ITEM_ID);
      case "WUQXah": // no inventory space (bed)
      case "_ZWnSn": // no inventory space (unlock)
      case "H_pAp7": // no inventory space (open chest)
        return player.getInventory().isFull();
      case "17ktkp": // already has the plushy
        return held(player, PLUSHY_ITEM_ID);
      default:
        return null;
    }
  }

  function handleMessage(player, stepId, event) {
    switch (stepId) {
      case "vEJVh9": // searched the bed and found a love letter
        if (!held(player, LOVE_LETTER_ITEM_ID)) {
          player.getInventory().adds(LOVE_LETTER_ITEM_ID, 1);
        }
        return;
      case "5F55jc": // unlocked the chest and found a plushy
      case "yJRrAJ": // opened the chest and found a plushy
        if (!held(player, PLUSHY_ITEM_ID)) {
          player.getInventory().adds(PLUSHY_ITEM_ID, 1);
        }
        event.box = { items: [PLUSHY_ITEM_ID] }; // captures 1695, 105696, 106075: a plushy item box
        return;
      case "1Fi7pF": // Marcellus goes to check on the dung
        checkDung(player, event);
        return;
      case "dYtaJi": // sabotaged the lily pad: its continue comes as the stone has hit
        event.box = { statement: true, holdTicks: PAD_TICKS };
        return;
      case "6_EtxY": // placed the plushy in the dung
        if (held(player, PLUSHY_ITEM_ID)) {
          player.getInventory().deleteNumber(PLUSHY_ITEM_ID, 1);
        }
        advance(player, STAGE_PLANTED);
        event.box = { items: [PLUSHY_ITEM_ID] };
        // Captures 1102, 1695, 105696 and 106075: the stage lands with the box, and Cuthbert
        // (shout, hint arrow, battle music) appears the tick the player continues past it.
        event.after = () => spawnCuthbert(player);
        watchPlantedBox(player);
        return;
      default:
        return;
    }
  }

  /**
   * Marcellus goes to look, in all four public recordings (rsprox.com 00f9e47a ticks 1294-1307, 5c233a3a 1215-1231,
   * ebad4536 5430-5445, 1cd8a386 from 8573): the box and the fade out come on one tick, the minimap goes off the next,
   * and on the fourth the screen and the minimap come back and the box gets its continue. Until then the player is held:
   * ebad4536 and 5c233a3a click Marcellus twice for nothing.
   */
  function checkDung(player, event) {
    event.box = { statement: true, holdTicks: DUNG_CHECK_TICKS };
    const sender = player.getPacketSender();
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    const start = player.getLocation().clone();
    checkingDung.add(player);
    fade(player, true);
    // Not keyed by the player: whatever cancels a player's tasks would leave them held in the dark.
    let ticks = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (!player.isRegistered()) {
          checkingDung.delete(player);
          return void this.stop();
        }
        ticks++;
        const here = !player.isDyingReturn() && player.getHitpoints() > 0 && player.getLocation().equals(start);
        if (here && ticks < DUNG_CHECK_TICKS) {
          if (ticks === 1) sender.sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_OFF);
          return;
        }
        this.stop();
        checkingDung.delete(player);
        if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
        sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
        fade(player, false);
        if (!here) sender.sendInterfaceRemoval(); // moved or killed: the talk is over
        closeFadeAfterTalk(player);
      }
    })(1));
  }

  /** The clear overlay stays up for the talk, as live's does; one that breaks off closes it the next tick. */
  function closeFadeAfterTalk(player) {
    TaskManager.submit(new (class extends Task {
      execute() {
        if (player.isRegistered() && player.getDialogueManager().getCurrent()) return;
        this.stop();
        if (player.isRegistered() && !scenes.has(player)) player.getPacketSender().closeSubInterface(FADE_UID);
      }
    })(1));
  }

  function handleAction(event) {
    const { player, npcId, stepId, kind } = event;
    if (!player || !stepId || !OWNED_NPC_IDS.has(npcId)) return;
    if (kind === "message") {
      handleMessage(player, stepId, event);
      return;
    }
    switch (stepId) {
      case "En6MC0":
        event.handled = true;
        return;
      case MARCELLUS_ONCE_CONTINUES_STEP: { // the greeting runs on into the farmer's menu
        event.handled = true;
        const npc = event.npc ?? player.getInteractingEntity?.();
        if (npc) api.emitNpcInteraction({ player, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 1,
          location: npc.getLocation(), handled: false });
        return;
      }
      case "l-aVfO":
      case "cmWjC-":
        event.handled = true;
        frogHop(player, stepId, stepId === "cmWjC-");
        return;
      case "OnL648":
        event.handled = true;
        finishHop(player);
        return;
      case "vUhq-Q": // the fade comes with the box that follows it (checkDung)
        event.handled = true;
        return;
      default:
        return;
    }
  }

  /**
   * The animation live gives a line's chat head. A talk head's last digit is the number of rows the words take (567 to
   * 570 for one to four), as on every recorded line, so a line that names the player goes by the rows their name makes.
   */
  function recordedHead({ player, playing, step }) {
    if (playing?.page !== PAGE) return undefined;
    const words = step?.player ?? step?.text;
    const head = CHATHEADS[step?.player === undefined ? step?.speaker : "player"]?.[words];
    if (head === undefined || !words.includes(NAME_PLACEHOLDER)) return head;
    const rows = (name) => ChatTextLayout.wrap(words.replaceAll(NAME_PLACEHOLDER, name)).length;
    return head + rows(player.getDisplayName?.() ?? CHATHEAD_NAME) - rows(CHATHEAD_NAME);
  }

  /** Stage changes carried by the final line of the wiki conversations. */
  function handleDialogueLine(event) {
    const { player, npcId } = event;
    if (!player || !OWNED_NPC_IDS.has(npcId)) return;
    event.expression = recordedHead(event) ?? event.expression;
    const text = String(event.text ?? "");
    // His shout comes with him (spawnCuthbert): over his head and as his own chat line, and no third time.
    if (event.step?.presentation === "overhead" && text === CUTHBERT_SHOUT) {
      event.skip = true;
      return;
    }
    const scene = scenes.get(player);
    const speaker = scene?.actors.get(String(event.step?.speaker ?? "").toLowerCase());
    if (speaker) event.speakerId = speaker.getId();
    else if (HEADS[event.step?.speaker]) event.speakerId = HEADS[event.step.speaker];
    // Recorded: the player turns to Gary to question him, and he turns back to answer.
    if (scene && text === "I'm sorry, what?!") {
      event.before = () => player.forcePositionToFace(new Location(1696, 2982, 0));
    } else if (scene && text.startsWith("Yeah, totally slipped my mind")) {
      event.before = () => scene.actors.get("gary")?.setPositionToFace(new Location(1696, 2983, 0));
    }
    const stage = quest.getStage(player);
    if (text.includes("Please feel free to use my farming patch")) {
      event.before = () => {
        player.setAttribute(PATCH_UNLOCKED_ATTRIBUTE, true);
        player.getPacketSender().sendVarbit(VARBIT_PATCH_UNLOCKED, 1);
      };
    }
    if (BLUE_FROG_NPC_IDS.has(npcId)) {
      if (stage === STAGE_STARTED && text.includes("Okay, I'll be back shortly")) {
        event.before = () => advance(player, STAGE_FROGS);
      } else if (stage === STAGE_LEADER && text.includes("I'm off to sabotage a lily pad")) {
        event.before = () => advance(player, STAGE_ELECTION);
      } else if (stage === STAGE_DEMOCRACY_DONE && text.includes("Let's!")) {
        event.after = () => beginHop(player);
      } else if (stage === STAGE_TERMS && text.includes("I'll take these terms to him")) {
        event.before = () => advance(player, STAGE_PROOF);
      } else if (stage === STAGE_BLAME && text === "Fine.") {
        event.before = () => advance(player, STAGE_STEAL);
      } else if (stage === STAGE_ACCEPTED && text.includes("true hero")) {
        event.after = () => { if (!quest.isComplete(player)) quest.complete(player); };
      }
      return;
    }
    if (MARCELLUS_NPC_IDS.has(npcId) || npcId === CUTSCENE_MARCELLUS_NPC_ID) {
      if (stage === 0 && /^Okay then\.\.\. Well,? provided/.test(text)) {
        event.before = () => {
          if (!acceptedStarts.has(player) || !meetsRequirements(player)) return;
          acceptedStarts.delete(player);
          quest.setStage(player, STAGE_STARTED);
          player.sendMessage(questStartMessage(player, PAGE));
        };
      } else if (stage === STAGE_FROGS && text.includes("I'll go and ask them about their leader")) {
        event.before = () => advance(player, STAGE_LEADER);
      } else if (stage === STAGE_PROOF && text.includes("Fine, I'll find this proof")) {
        event.before = () => advance(player, STAGE_BLAME);
      } else if (stage === STAGE_CUTHBERT_DEAD && text.includes("Tell them we have a deal")) {
        event.before = () => advance(player, STAGE_ACCEPTED);
        event.after = () => player.getPacketSender().closeSubInterface(FADE_UID);
      }
      return;
    }
    if (YELLOW_FROG_NPC_IDS.has(npcId)) {
      if (stage === STAGE_ELECTION && text === "Hmm...") event.before = () => advance(player, STAGE_TREE);
    }
  }

  /**
   * Gary and Sue are the unnamed "Frog" (12938, 12946; parents 13402, 13404) until they introduce
   * themselves. The id index has no entry for that form, so Talk-to would fall to the name
   * fallback and play Kiss the Frog's "Hurrah for the frog prince!". Capture 106075 tick 433 has
   * Sue's "Oh, hello there." from it.
   */
  function handleUnnamedFrog(event) {
    const { player, npc, definition } = event;
    if (definition?.getName?.() !== "Frog" || quest.getStage(player) <= 0) return false;
    event.handled = true;
    const variant = blueFrogVariant(player);
    startTranscript(api, player, definition.getId?.() ?? npc.getId(), PAGE, variant, null, npc);
    return true;
  }

  /**
   * Marcellus is also the hardwood patch's farmer, and the farming plugin answers his Talk-to with
   * the farmer's menu. The first talk after the quest is the Wiki's one-off greeting
   * ("Hello again. You helped forge my alliance ...") that then continues into that menu.
   */
  function handleMarcellusTalk(event) {
    const { player, npc, definition } = event;
    if (!quest.isComplete(player) || player.getAttribute(MARCELLUS_GREETED_ATTRIBUTE) === true) return false;
    player.setAttribute(MARCELLUS_GREETED_ATTRIBUTE, true);
    event.handled = true;
    startTranscript(api, player, definition?.getId?.() ?? npc.getId(), MARCELLUS_PAGE, MARCELLUS_ONCE_VARIANT, null, npc);
    return true;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (hook !== START_HOOK) return;
    if (!MARCELLUS_NPC_IDS.has(npcId) && npcId !== CUTSCENE_MARCELLUS_NPC_ID) return;
    if (quest.getStage(player) !== 0) return;
    if (!meetsRequirements(player)) return;
    resetRunState(player);
    acceptedStarts.add(player);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemAction(event) {
    if (!event || event.handled || event.itemId !== LOVE_LETTER_ITEM_ID) return;
    if (event.option !== undefined ? event.option !== "Read" : event.clickType !== 1) return;
    event.handled = true;
    // shortcut: the capture skips reading this letter; verify its native layout when captured.
    for (const line of LOVE_LETTER_LINES) event.player.sendMessage(line);
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleLilyPad(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_ELECTION || stage > STAGE_SABOTAGED) return;
    event.handled = true;
    if (stage < STAGE_SABOTAGED) {
      startTranscript(api, player, JANE_NPC_ID, PAGE, "democracy-at-work-attempting-to-sabotage-the-lily-pad");
      return;
    }
    if (scenes.has(player)) return;
    // The core runs an op with an approach range on the walk's last step. Live throws on the tick after it (00f9e47a ticks
    // 816-817, 5c233a3a 765-766, 1cd8a386 7766-7767), and at once from in range (ebad4536 tick 4975).
    const walkedUp = player.getMovementQueue().didMoveThisCycle();
    if (!walkedUp) return throwStone(player, false);
    const start = player.getLocation().clone();
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0 && player.getLocation().equals(start)
        && quest.getStage(player) === STAGE_SABOTAGED) throwStone(player, true);
    }));
  }

  /**
   * All four public recordings (rsprox.com 00f9e47a ticks 817-825, 5c233a3a 766-775, ebad4536 4975-4983, 1cd8a386
   * 7767-7780): the box is up without its continue from the first tick, and with it from the fourth until the player goes on.
   */
  function throwStone(player, walkedUp) {
    if (actions.has(player)) return;
    player.performAnimation(new Animation(PAD_STOOP_ANIMATION));
    act(player, walkedUp, {
      1: () => player.getPacketSender().sendSoundEffect(PAD_THROW_SOUND, 1, PAD_THROW_SOUND_DELAY),
      2: () => player.performAnimation(new Animation(PAD_THROW_ANIMATION)),
      [PAD_TICKS]: () => advance(player, STAGE_DEMOCRACY_DONE),
    });
    startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, "democracy-at-work-sabotaging-the-lily-pad");
  }

  /**
   * The pad sits off the shore with water on the tiles beside it, so nothing is adjacent to
   * reach. Captures 1102, 105696 and 106075 click it from two tiles away on (1694, 2983).
   */
  function approachLilyPad(event) {
    if (event.objectId !== LILY_PAD_MULTILOC_ID && event.objectId !== ObjectIdentifiers.LILY_PAD_2) return;
    event.approachRange = LILY_PAD_APPROACH_RANGE;
  }

  function handleOrangeTree(event) {
    const { player } = event;
    if (quest.getStage(player) !== STAGE_TREE) return;
    event.handled = true;
    // The woodcutting plugin names the best axe the player can use (level, worn or carried).
    const request = { player, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    if (!request.axe) { // none held or worn, or only ones above the player's level
      player.sendMessage(NO_AXE);
      return;
    }
    // One who walks up swings two ticks after the last step (rsprox.com 1cd8a386 ticks 7754-7756), one already there on
    // the click (00f9e47a tick 808, 5c233a3a 748, ebad4536 4956).
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    afterArrival(api.core, player, () => {
      if (!actions.has(player) && quest.getStage(player) === STAGE_TREE) chopOrangeTree(player, request.axe, walkedUp);
    });
  }

  function chopOrangeTree(player, axe, walkedUp) {
    player.performAnimation(new Animation(axe.animationId));
    player.sendMessage(CHOP_MESSAGE); // the recorded spam-filtered line on the swing
    act(player, walkedUp, {
      [TREE_TICKS]: () => {
        player.performAnimation(new Animation(-1));
        player.getPacketSender().sendSoundEffect(TREE_FALL_SOUND, 1, 0);
        advance(player, STAGE_SABOTAGED);
        startTranscript(api, player, JANE_NPC_ID, PAGE, "democracy-at-work-after-chopping-down-the-orange-tree");
      },
    });
  }

  function handleBed(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_STEAL || stage > STAGE_PLANTED) return;
    event.handled = true;
    startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, "peace-talks-searching-marcellus-bed");
  }

  function handleChest(event) {
    const { player } = event;
    if (quest.getStage(player) < STAGE_STEAL) return;
    event.handled = true;
    // Two ticks after the last step in all four public recordings (rsprox.com 00f9e47a ticks 1132-1134, 5c233a3a 1130-1132,
    // ebad4536 5331-5333, 1cd8a386 8252-8254). At once for a player already there is inferred: none of them shows it.
    afterArrival(api.core, player, () => { if (!actions.has(player)) openChest(player); });
  }

  function openChest(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_PLANTED) {
      startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, "peace-talks-opening-the-chest-after-planting-the-evidence");
      return;
    }
    if (stage >= STAGE_CHEST) {
      startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, "peace-talks-opening-the-chest-after-unlocking-it");
      return;
    }
    const sender = player.getPacketSender();
    sender.sendInterface(CHEST_INTERFACE).sendInterfaceScript(6963, [
      (CHEST_INTERFACE << 16) | 1, (CHEST_INTERFACE << 16) | 4, 5, CHEST_CODE_ROW, 1, -1,
    ]);
    setBusy(player, true); // with the lock, and until the found box closes (rsprox.com 00f9e47a ticks 1134 and 1184)
    pendingChests.set(player, player.getLocation().clone());
    player.setEnteredAmountAction({ execute: code => unlockChest(player, code) });
  }
  function unlockChest(player, code) {
    const origin = pendingChests.get(player);
    pendingChests.delete(player);
    if (!origin || quest.getStage(player) !== STAGE_STEAL || player.getLocation().getDistance(origin) > 1) return;
    const opens = code === NALIA_CODE && !player.getInventory().isFull();
    if (opens) actions.add(player); // act() below takes over: the lock closes, and `busy` stays on for the box
    player.getPacketSender().sendInterfaceRemoval();
    if (code !== NALIA_CODE) { player.sendMessage("The combination doesn't seem to work."); return; }
    if (!opens) { player.sendMessage("You don't have enough inventory space."); return; }
    advance(player, STAGE_CHEST);
    player.performAnimation(new Animation(CHEST_OPEN_ANIMATION, CHEST_OPEN_ANIMATION_DELAY));
    // The unlock sound goes out twice in all four (00f9e47a tick 1178, 5c233a3a 1155, ebad4536 5376, 1cd8a386 8322).
    player.getPacketSender().sendSoundEffect(CHEST_UNLOCK_SOUND, 1, 0).sendSoundEffect(CHEST_UNLOCK_SOUND, 1, 0)
      .sendSoundEffect(CHEST_OPEN_SOUND, 1, CHEST_OPEN_SOUND_DELAY);
    act(player, true, { 1: () => {
      startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, "peace-talks-unlocking-marcellus-chest");
      player.getPacketSender().sendObject(new GameObject(ObjectIdentifiers.CHEST_247, new Location(1676, 2974, 0), 10, 1, player.getPrivateArea()));
      player.getPacketSender().sendSoundEffect(CHEST_CLOSE_SOUND, 1, CHEST_CLOSE_SOUND_DELAY);
    } });
    later(player, 3, () => player.getPacketSender().sendObject(new GameObject(CHEST_OBJECT_ID, new Location(1676, 2974, 0), 10, 1, player.getPrivateArea())));
  }

  function handleDung(event) {
    const { player } = event;
    if (!canPlant(player)) return;
    event.handled = true;
    // Two ticks after the last step in all four public recordings (rsprox.com 00f9e47a ticks 1239-1241, 5c233a3a 1180-1182,
    // ebad4536 5399-5401, 1cd8a386 8390-8392). At once for a player already there is inferred, as at the chest.
    const walkedUp = player.getMovementQueue().didMovePreviousCycle();
    afterArrival(api.core, player, () => { if (canPlant(player) && !actions.has(player)) plantEvidence(player, walkedUp); });
  }

  const canPlant = (player) => quest.getStage(player) >= STAGE_STEAL && quest.getStage(player) <= STAGE_CHEST;

  function plantEvidence(player, walkedUp) {
    if (held(player, PLUSHY_ITEM_ID)) {
      player.performAnimation(new Animation(DUNG_STOOP_ANIMATION));
      act(player, walkedUp, { 1: () => {
        if (!held(player, PLUSHY_ITEM_ID)) return;
        player.getPacketSender().sendSoundEffect(DUNG_SOUND, 1, 0);
        startTranscript(api, player, CUTHBERT_COMBAT_NPC_ID, PAGE, "peace-talks-planting-the-plushy");
      } });
      return;
    }
    if (held(player, LOVE_LETTER_ITEM_ID)) {
      startTranscript(api, player, CUTHBERT_COMBAT_NPC_ID, PAGE, "peace-talks-attempting-to-plant-the-letter");
      return;
    }
    startTranscript(api, player, CUTHBERT_COMBAT_NPC_ID, PAGE, "peace-talks-planting-without-evidence");
  }

  /** The quest's own "Logs" at the Locus Oasis; the id is also scenery elsewhere. */
  function handleLogs(event) {
    const { player, location } = event;
    if (!location || location.x !== LOCUS_LOGS_TILE.x || location.y !== LOCUS_LOGS_TILE.y
      || (location.z ?? 0) !== LOCUS_LOGS_TILE.z) {
      return;
    }
    event.handled = true;
    if (held(player, BRONZE_AXE_ITEM_ID) || wearingAxe(player)) return;
    if (player.getInventory().isFull()) {
      player.sendMessage("You need some free inventory space to take the axe.");
      return;
    }
    player.getInventory().adds(BRONZE_AXE_ITEM_ID, 1);
    player.getPacketSender().sendSoundEffect(2733, 1, 0);
    StatementDialogue.send(player, "You take a bronze axe from the logs.");
  }

  // ==========================================================================
  // Login
  // ==========================================================================

  function markStageVersion({ player, key }) {
    if (key === QUEST_KEY) player.setAttribute(STAGE_VERSION_ATTRIBUTE, 1);
  }
  function handleLogin({ player }) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) !== 1) {
      const stage = quest.getStage(player);
      const migrated = stage >= 24 ? Math.min(STAGE_COMPLETE, stage + 2)
        : stage === STAGE_STEAL && player.getAttribute(LEGACY_CHEST_ATTRIBUTE) === true ? STAGE_CHEST
        : stage === STAGE_HOP_OFF ? STAGE_DEMOCRACY_DONE : stage;
      if (migrated !== stage) quest.setStage(player, migrated);
      player.setAttribute(STAGE_VERSION_ATTRIBUTE, 1);
      player.setAttribute(LEGACY_CHEST_ATTRIBUTE, false);
    }
    // Saves completed before the reward wrote the patch flag still own the patch.
    if (quest.isComplete(player) && player.getAttribute(PATCH_UNLOCKED_ATTRIBUTE) !== true) {
      player.setAttribute(PATCH_UNLOCKED_ATTRIBUTE, true);
    }
    player.getPacketSender().sendVarbit(VARBIT_PATCH_UNLOCKED, player.getAttribute(PATCH_UNLOCKED_ATTRIBUTE) === true ? 1 : 0);
    refreshQuestList(player);
    ensureCuthbert(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    cleanScene(player, false);
    pendingChests.delete(player);
    actions.delete(player);
    busyPlayers.delete(player);
    acceptedStarts.delete(player);
    const key = playerTasks.get(player); if (key) TaskManager.cancelTasks(key);
    controls(player, false);
    removeCuthbert(player);
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped Marcellus and the frogs of the Locus Oasis make peace,</str>",
        "<str>and earned access to a new hardwood Farming patch.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_ACCEPTED) {
      return [
        "Marcellus accepted the frogs' peace terms.",
        "I should let <col=800000>Sue and Gary</col> know.",
      ];
    }
    if (stage >= STAGE_CUTHBERT_DEAD) {
      return [
        "I defeated Cuthbert, Lord of Dread.",
        "I should tell <col=800000>Marcellus</col> about the plushy in the dung.",
      ];
    }
    if (stage >= STAGE_PLANTED) {
      return [
        "I planted the plushy in the capybara dung, and Cuthbert attacked me.",
        "I must defeat <col=800000>Cuthbert, Lord of Dread</col>.",
      ];
    }
    if (stage >= STAGE_STEAL) {
      return [
        "Sue and Gary suggested planting something of Marcellus' on the flies.",
        "I should search <col=800000>Marcellus' bed and chest</col> in his house for",
        "something to steal, then plant it in the <col=800000>capybara dung</col>.",
      ];
    }
    if (stage >= STAGE_BLAME) {
      return [
        "Marcellus wants proof that the flies are a threat.",
        "I should ask <col=800000>Sue and Gary</col> for suggestions.",
      ];
    }
    if (stage >= STAGE_PROOF) {
      return [
        "Sue gave me her peace terms: the frogs deal with the flies in return",
        "for oranges. <col=800000>Marcellus</col> wants proof first.",
      ];
    }
    if (stage >= STAGE_TERMS) {
      return [
        "Cuthbert sank during the hop-off and Sue won the election.",
        "Sue gave me peace terms to take to <col=800000>Marcellus</col>.",
      ];
    }
    if (stage >= STAGE_DEMOCRACY_DONE) {
      return [
        "The lily pad is sabotaged.",
        "I should let <col=800000>Sue and Gary</col> know so the election can begin.",
      ];
    }
    if (stage >= STAGE_SABOTAGED) {
      return [
        "The orange tree is down.",
        "Now I can sabotage the <col=800000>lily pad</col> unnoticed.",
      ];
    }
    if (stage >= STAGE_TREE) {
      return [
        "The frogs will hold an election, but Cuthbert will start a war if he wins.",
        "I need to sabotage his lily pad; I should chop the",
        "<col=800000>orange tree</col> by Dave and Jane to distract them.",
      ];
    }
    if (stage >= STAGE_ELECTION) {
      return [
        "Sue and Gary want me to sabotage Cuthbert's lily pad before the",
        "election, without Dave and Jane seeing me.",
      ];
    }
    if (stage >= STAGE_LEADER) {
      return [
        "Marcellus will only negotiate with the frogs' leader.",
        "I should ask the frogs if they have one.",
      ];
    }
    if (stage >= STAGE_FROGS) {
      return [
        "The frogs can talk, and they are on strike rather than plotting",
        "against humanity. They agreed to peace talks; I should return",
        "to <col=800000>Marcellus</col>.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Marcellus at the Locus Oasis believes the frogs are planning to",
        "overthrow humanity. I agreed to investigate them.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Marcellus</col> at the",
      "<col=800000>Locus Oasis</col> south of Civitas illa Fortis.",
      "",
      "I need level 15 Woodcutting and to have completed Children of the Sun.",
    ];
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.WOODCUTTING, 2000);
    // The hardwood patch is a completion reward, not a post-quest conversation unlock.
    player.setAttribute(PATCH_UNLOCKED_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_PATCH_UNLOCKED, 1);
  }
  function canUsePatch(event) {
    const { player, patch } = event;
    if (patch.id !== HARDWOOD_PATCH_ID || player.getAttribute(PATCH_UNLOCKED_ATTRIBUTE) === true) return;
    event.allowed = false;
    startTranscript(api, player, MARCELLUS_NPC_ID, PAGE, quest.isComplete(player)
      ? "post-quest-dialogue-talking-to-marcellus"
      : "crazy-frogs-talking-to-marcellus-without-the-requirements-to-start-interacting-with-the-hardwood-patch");
  }

  api.persistAttribute(LEGACY_CHEST_ATTRIBUTE, false); // Read once when migrating existing saves.
  api.persistAttribute(PATCH_UNLOCKED_ATTRIBUTE, false);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(MARCELLUS_GREETED_ATTRIBUTE, false);

  quest = registerQuest(api, {
    combatNpcIds: () => [CUTHBERT_COMBAT_NPC_ID],
    key: QUEST_KEY,
    name: "The Ribbiting Tale of a Lily Pad Labour Dispute",
    varpId: 4152,
    varbitId: 9844,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.WOODCUTTING.getIndex(), amount: 2000, label: "Woodcutting" }],
    rewardText: REWARD_TEXT,
    scrollItemId: ItemIdentifiers.ORANGE,
    scrollItemZoom: SCROLL_ITEM_ZOOM,
    scrollItemPosition: SCROLL_ITEM_POSITION,
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 5869,
    buildJournal,
    onReward: grantReward,
  });

  api.onCustomEvent("farming:can-use-patch", canUsePatch);
  api.onCustomEvent("quest:stage-changed", markStageVersion);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onItemAction(handleItemAction);
  api.onObjectRoute(approachLilyPad);
  api.onObjectClick([LILY_PAD_MULTILOC_ID, ObjectIdentifiers.LILY_PAD_2], 1, handleLilyPad);
  api.onObjectClick([ORANGE_TREE_MULTILOC_ID, ObjectIdentifiers.ORANGE_TREE_16], 1, handleOrangeTree);
  api.onObjectClick([BED_MULTILOC_ID, ObjectIdentifiers.BED_219], 1, handleBed);
  api.onObjectClick([DUNG_MULTILOC_ID, ObjectIdentifiers.CAPYBARA_DUNG_2], 1, handleDung);
  api.onObjectClick(CHEST_OBJECT_ID, 1, handleChest);
  api.onObjectClick(LOGS_OBJECT_ID, 1, handleLogs);
  api.onNpcClick([...MARCELLUS_NPC_IDS, CUTSCENE_MARCELLUS_NPC_ID], 1, handleMarcellusTalk);
  api.onNpcClick([NpcIdentifiers.FROG_12, NpcIdentifiers.FROG_16, 13402, 13404], 1, handleUnnamedFrog);
  api.onNpcDeath(handleNpcDeath);
  api.onCustomEvent("combat:damage-applied", handleDamageApplied);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  holdSceneClicks(api, (player) => scenes.has(player) || checkingDung.has(player));
  api.onCustomEvent("player:world-input", ignoreInputWhileActing);
  api.onCustomEvent("interface:closed", endBusy);
  ignoreInputWhenDue(api);
};
