/**
 * Beneath Cursed Sands: what its units share.
 *
 * State is live's, read from the cache: varp 3421 (`bcs_primary`) holds the stage in bits 0-8 (varbit 13841 `bcs`)
 * and the quest's flags above it; varp 3423 holds the four urns (13859-13862, 3 bits each); varp 3424 the burner
 * meters (13863-13865, 10 bits each). The user's capture "BeneathCursedSands" (rev 243, recording ticks 0-9817) moves
 * the stage through every even value 2-108 in order; docs/quests/beneathcursedsands lists the ticks.
 *
 * The quest NPCs are world spawns at their capture tiles with their base ids (bcs_maisa_camp 3885, the necropolis
 * citizens and guards, ...): the cache's multinpcs show each to a player by these varbits, as live does.
 */
const PAGE = "Beneath Cursed Sands";
const KEY = "beneath_cursed_sands";

const VARP = 3421;
const VARP_URNS = 3423;
const VARP_BURNERS = 3424;

/** Varbit 13841's values, each with the capture tick it was set at. */
const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 2, // "Yes." to Jamila's start prompt (t125)
  MESSAGE: 4, // the double objectbox: she slips you the message (t132)
  READ: 6, // the message read (t153)
  MAISA_MET: 8, // Maisa's "Citizens from Menaphos have been disappearing" (t352)
  CAMP: 10, // "Well let me know when you're ready" (t381)
  NECROPOLIS_SCENE: 12, // "Let's go." (t400, the necropolis scene)
  NECROPOLIS: 14, // the scene's end (t429)
  GUARD_SCENE: 16, // the blocked entry inspected, Maisa told (t551)
  GUARD_FIGHT: 18, // "Die..." (t582)
  GUARD_DEFEATED: 20, // the guard down (t932)
  GUARD_TALKED: 22, // the aftermath scene's end (t1015)
  LEADS: 24, // Maisa's "First up we have Kemesis" (t1500)
  RUINS: 26, // "Maisa leaves the camp." (t1544)
  FURNACE_INSPECTED: 28, // t1703
  FURNACE_FUELLED: 30, // t1712
  FURNACE_LIT: 32, // t1724
  EMBLEM: 34, // "You craft a scarab emblem." (t1831)
  EMBLEM_PLACED: 36, // the emblem in the pillar (t1861)
  ENTRY_OPEN: 38, // the rotation confirmed (t1886)
  TOMB: 40, // into the tomb (t1946)
  MAGES_DEAD: 42, // t2092
  LOWER_FLOOR: 44, // down the stairs (t2168)
  LEVERS: 46, // the second lever in time (t2476)
  URNS: 48, // the urn lever with the riddle solved (t2739)
  MEHHAR: 50, // t3316
  MEHHAR_TOMB: 52, // t3414
  MEHHAR_INCANTATION: 54, // t3451
  KEY: 56, // the rusty key from the urn (t3559)
  UPPER_DOOR: 58, // the key in the upper door (t3625)
  CHAMPION: 60, // the champion's scene over (t3648)
  CHAMPION_DEAD: 62, // t5757
  PRIEST_FREED: 64, // "Majaan, Manand, Almuk." (t5777)
  PRIEST_INFO: 66, // t5803
  PRIEST_DONE: 68, // t5817
  NARDAH: 70, // Zahur met (t6966)
  MAISA_LEFT: 72, // "Maisa departs." (t7091)
  ROGER: 74, // "Roger stares at you." (t7377)
  ROGER_FED: 76, // t7387
  LILY: 78, // "You pick the lily." (t7406)
  LILY_GIVEN: 80, // t7456
  BURNER: 82, // Zahur's equipment explained (t7462)
  CURE_MADE: 84, // the burner solved (t7524)
  MAISA_NECROPOLIS: 86, // "Maisa departs for the necropolis." (t7540)
  CRATE: 88, // the crate given (t7547)
  CRATE_DELIVERED: 90, // to the High Priest (t7776)
  PRIEST_TALKED: 92, // t7800
  FINALE_SCENE: 94, // Maisa at the necropolis (t8449)
  CAMP_SCENE: 96, // t8534
  AKH_FIGHT: 98, // t8745
  AKH_DEAD: 100, // t9105
  OSMAN_LEFT: 102, // "Osman departs." (t9172)
  ENDING_SCENE: 104, // Maisa in Sophanem (t9318)
  ENDING: 106, // t9439
  COMPLETE: 108, // t9447
});

/** Varp 3421's flags: name -> [first bit, width] (cache varbits 13842-13854). */
const FIELD = Object.freeze({
  MEHHAR_RETURNED: [9, 1], // 13842
  EXCAVATION: [10, 2], // 13843 bcs_excavation_status
  INVESTIGATED_ENTRY: [12, 1], // 13844
  INVESTIGATED_CITIZENS: [13, 1], // 13845
  FOUND_PILLAR: [14, 1], // 13846
  FOUND_MOULD: [15, 3], // 13847: 1 tablet found, 2 read, 3 chest dug, 4 mould
  FOUND_TOMB: [18, 1], // 13848
  EMBLEM_ROTATION: [19, 6], // 13849
  LILY_TYPE: [25, 2], // 13850
  QUESTCOMPLETE_TYPE: [27, 2], // 13851
  MET_SELIM: [29, 1], // 13852
  OWED_PARTISAN: [30, 1], // 13853
  OWED_CIRCLET: [31, 1], // 13854
});
const VARBIT = Object.freeze({
  STAGE: 13841, URN: [13859, 13860, 13861, 13862], BURNER: [13863, 13864, 13865], TOA_ENTRANCE_OPEN: 13837,
  MET_ZAHUR: 13873, MULTIWAY: 4605, MINIMAP: 6719,
});

const NPC = Object.freeze({
  JAMILA: 6176, // contact_market_craft_multi (shown 3892)
  MAISA_CAMP: 3885, MAISA_OUTER: 3886, MAISA_NARDAH: 4190, MAISA_SOPHANEM: 4191, // shown as bcs_maisa_vis 11474
  MAISA_SCENE: 11475, MAISA_ARMED: 11476, MAISA_COMBAT: 11477,
  MEHHAR: 4200, // bcs_mehhar: 11478 (no name) before stage 50's talk names him, 11479 after
  ZAHUR: 4753, // elid_herbalist
  TOWN_PRIEST: 6192, // ics_little_hipriest_town (shown 4206)
  CITIZENS: [5289, 11614, 11615, 11632, 11625, 6193, 11619, 11628], // s1 n2 n3 w4 e5 s6 n7 e8
  GUARDS: [4281, 4282, 4283, 5288], // bcs_necropolis_guard_1..4
  CITIZEN_NOOP: [11541, 11542, 11543, 11544, 11545, 11546, 11547, 11548],
  /** bcs_necropolis_citizen_N_cutscene is 11548 + N (N 1-8). */
  CITIZEN_SCENE: [11549, 11550, 11551, 11552, 11553, 11554, 11555, 11556],
  GUARD_NOOP: [11519, 11520, 11521, 11522],
  GUARD_1_SCENE: 11523, GUARD_2_SCENE: 11524, GUARD_1_SCENE_ALT: 11525, GUARD_2_SCENE_ALT: 11526, GUARD_2_COMBAT: 11527,
  HEADGUARD_SCENE: 11528, HEADGUARD: 11529, HEADGUARD_UNCONSCIOUS: 11531, HEADGUARD_INJURED: 11532,
  SCARAB_MAGE: 11508, SCARAB_SWARM: 11509, BOLT: 11559,
  PRIEST_SCENE: 11481, PRIEST: 11480, CHAMPION_SCENE: 11482, CHAMPION: 11483, CHAMPION_SWARM: 11484, CHAMPION_RIFT: 11485,
  CROCODILE: 11512, // bcs_crocodile, Roger (shown 11513 at lily_type 1)
  OSMAN_SCENE: 11487, OSMAN: 11488, // bcs_osman_postfight (multinpc 11486)
  OSMAN_CAMP: 4201, SELIM: 4275, // bcs_osman_camp, bcs_selim (shown through 11486 / 11489)
  HIGH_PRIEST_NOSPOTS: 11605,
  AKH_SPAWNING: 11491, AKH_SCENE: 11490, AKH: 11492, AKH_CHARGING: 11493, AKH_SHADOW: 11462,
  ENDING_PRIEST: 11503, ENDING_HIGH_PRIEST: 11502, KEMESIS: 11501, JABARI: 11500, COENUS: 11499,
  MENAPHOS_GUARDS: [11504, 11505, 11506, 11507],
});

const ITEM = Object.freeze({
  MESSAGE: 26942, MOULD: 26952, EMBLEM: 26953, TABLET: 26954, CHEST: 26955,
  RIDDLE_SCARAB: 26956, RIDDLE_HUMAN: 26957, RIDDLE_BABOON: 26958, RIDDLE_CROCODILE: 26959,
  KEY: 26960, LILY: 26961, CRATE: 26962,
  GOLD_RING: 1635, TINDERBOX: 590, COAL: 453, IRON_BAR: 2351, SPADE: 952,
  KERIS_PARTISAN: 25979, CIRCLET: 26967, CIRCLET_CHARGED: 26969, JOURNAL: 27300,
  COOKED_MEAT: 2142, RAW_BEEF: 2132,
});

/** Riddle emblems by urn value (bcs_urn_N): 1 baboon, 2 human, 3 crocodile, 4 scarab (t2604-t2633). */
const EMBLEMS = Object.freeze([
  null,
  { type: 1, name: "baboon", item: ITEM.RIDDLE_BABOON, title: "goddess of companionship", gift: "some linen" },
  { type: 2, name: "human", item: ITEM.RIDDLE_HUMAN, title: "god of health", gift: "some wine" },
  { type: 3, name: "crocodile", item: ITEM.RIDDLE_CROCODILE, title: "goddess of resourcefulness", gift: "a necklace" },
  { type: 4, name: "scarab", item: ITEM.RIDDLE_SCARAB, title: "god of isolation", gift: "a carving" },
]);
/** Urn N (bcs_urn_N, loc bcs_tomb_urn_N) south to north: its words and tile (t2604-t2633). */
const URNS = Object.freeze([
  { index: 0, loc: 44587, name: "southernmost", tile: [3394, 9245, 0] },
  { index: 1, loc: 44588, name: "centre-south", tile: [3394, 9247, 0] },
  { index: 2, loc: 44589, name: "centre-north", tile: [3394, 9249, 0] },
  { index: 3, loc: 44590, name: "northernmost", tile: [3394, 9251, 0] },
]);

const LOC = Object.freeze({
  CAMP_EQUIPMENT: 43889, FURNACE: 2883, PILLAR: 6579, WELL: 6630,
  TOMB_ENTRANCE: 6643, TOMB_EXIT: 43955, STAIRS_DOWN: 43959, STAIRS_UP: 43957, STAIRS_DOWN_NORTH: 43958, STAIRS_UP_NORTH: 43956,
  DOOR_UPPER_OUTER: 43960, DOOR_LOWER_OUTER: 43961, DOOR_LOWER_INNER: 43962, DOOR_NORMAL: 43963, DOOR_OPEN: 43964,
  DOOR_NOOP: 43965, DOOR_ESCAPE: 43966, LEVER_OFF: 43967, LEVER_ON: 43968, WALL_LEVER: 20288, WALL_LEVER_ON: 43970,
  RIDDLE_PLAQUE: 20391, EMBLEM_PLAQUE: 20392, GOD_PLAQUES: [43975, 43976, 43977, 43978], KEY_URN: 44591,
  STEPPING_STONE: 43988, LILY: 44593, CHEMISTRY_TABLE: 44594, NECROPOLIS_ENTRY: 44595, TOA_ENTRANCE: 44596,
  TOA_ENTRANCE_BLOCKED_NOOP: 44009, INVISWALL: 38848, MAGIC_FIRE: 44022, MAGIC_FIRE_SMALL: [44023, 44024],
  FIRE_ESCAPE_NOOP: 44025, FIRE_ESCAPE: 44026, FIRE_LEAVE: 44027, CHAMPION_FIRE: 44028, OBELISK: 44001,
});

const SEQ = Object.freeze({
  WALK_STYLE: 839, PICKUP_TABLE: 832, CREATE_FIRE: 733, FURNACE: 899, DIG: 830, BOX_LEVER: 798, PULL_LEVER: 3611,
  SPOT_JUMP: 741, PICK_LILY: 9417, BLOCK: 424, DEATH: 836, STAKE: 929, UNCONSCIOUS: 9434, FADE_IN: 12216,
  FADE_OUT: 12214, PICKUP: 827,
});
const SOUND = Object.freeze({
  PICK: 2582, PUT_DOWN: 2739, FIRE_LIT: 2596, DIG: 1470, UNLOCK: 2419, HOPPER_LEVER: 2575, FURNACE: 2725,
  LEVER: 2400, CLOCK_TICK: 4195, RUMBLE: 5589, DOOR_OPEN: 62, PUT_URN: 5578, URN_FIRST: 1792, FIND_KEY: 5581,
  SPIRIT: 5579, JUMP: 2461, PICK_LILY: 2581, FOUND_GEM: 2655, STUNNED: 2727, HIT_3: 520, HIT_4: 521,
  CLIMBING: 2454, HUMAN_DEATH: 512, THROWING_KNIFE: 2707, LEATHER_HIT: 2813,
});
const GFX = Object.freeze({ STUNNED: 1575 });

const BUSY_VARBIT = 12393;
const SCENE_WALK = "beneath-cursed-sands:scene-walk";
const STATE_ATTRIBUTE = "quest.beneath_cursed_sands.varp3421";
const URNS_ATTRIBUTE = "quest.beneath_cursed_sands.urns";
const BURNERS_ATTRIBUTE = "quest.beneath_cursed_sands.burners";
/** The urn riddle's gods north to south (the Wiki: random per player, kept). */
const RIDDLE_ATTRIBUTE = "quest.beneath_cursed_sands.riddle";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const LINES = require("./data/lines.json").lines;

function createCommon(api) {
  const {
    DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, ActionDialogue,
    EndDialogue, TaskManager, CountdownTask, Animation, Graphic, Location, Item,
  } = api.core;
  const { startTranscript, giveReward } = require("../QuestRuntime");

  let quest = null;
  const stage = (player) => quest?.getStage(player) ?? 0;
  /** Stages only move forward. */
  function advance(player, value) {
    if (quest && value > quest.getStage(player)) quest.setStage(player, value);
  }

  // ---- varp 3421's flags -------------------------------------------------------------------
  const bits = (player) => Number(player.getAttribute(STATE_ATTRIBUTE)) >>> 0;
  function field(player, name) {
    const [bit, width] = FIELD[name];
    return (bits(player) >>> bit) & ((1 << width) - 1);
  }
  const varbitOf = (name) => 13842 + Object.keys(FIELD).indexOf(name);
  function setField(player, name, value) {
    const [bit, width] = FIELD[name];
    const max = (1 << width) - 1;
    const clamped = Math.max(0, Math.min(max, value | 0));
    const mask = (max << bit) >>> 0;
    const next = ((bits(player) & ~mask) | ((clamped << bit) >>> 0)) >>> 0;
    if (next === bits(player)) return;
    // Saved as a signed int (the attribute store's number); bit 31 is the owed circlet.
    player.setAttribute(STATE_ATTRIBUTE, next | 0);
    player.getPacketSender().sendVarbit(varbitOf(name), clamped);
  }
  const flag = (player, name) => field(player, name) === 1;
  const setFlag = (player, name, on = true) => setField(player, name, on ? 1 : 0);

  // ---- urns and burners (varps 3423, 3424) -------------------------------------------------
  const urns = (player) => {
    const saved = player.getAttribute(URNS_ATTRIBUTE);
    return Array.isArray(saved) && saved.length === 4 ? saved.map((value) => value | 0) : [0, 0, 0, 0];
  };
  function setUrn(player, index, type) {
    const next = urns(player);
    next[index] = type | 0;
    player.setAttribute(URNS_ATTRIBUTE, next);
    player.getPacketSender().sendVarbit(VARBIT.URN[index], type | 0);
  }
  const burners = (player) => {
    const saved = player.getAttribute(BURNERS_ATTRIBUTE);
    return Array.isArray(saved) && saved.length === 3 ? saved.map((value) => value | 0) : [0, 0, 0];
  };
  function setBurners(player, values) {
    const before = burners(player);
    player.setAttribute(BURNERS_ATTRIBUTE, values.map((value) => value | 0));
    values.forEach((value, index) => {
      if (value !== before[index]) player.getPacketSender().sendVarbit(VARBIT.BURNER[index], value | 0);
    });
  }

  /** The riddle's gods north to south (EMBLEMS types), drawn once per player. */
  function riddle(player) {
    const saved = player.getAttribute(RIDDLE_ATTRIBUTE);
    if (Array.isArray(saved) && saved.length === 4 && [1, 2, 3, 4].every((type) => saved.includes(type))) return saved;
    const order = [1, 2, 3, 4];
    for (let index = order.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [order[index], order[other]] = [order[other], order[index]];
    }
    player.setAttribute(RIDDLE_ATTRIBUTE, order);
    return order;
  }

  /** Every saved flag out to the client (login; the stage varbit is QuestRuntime's). */
  function login(player) {
    const sender = player.getPacketSender();
    // A quest started before the excavation was kept (the earlier implementation) shows the necropolis's citizens.
    const s = stage(player);
    if (s >= STAGE.STARTED && s < STAGE.CAMP_SCENE && field(player, "EXCAVATION") === 0) setField(player, "EXCAVATION", 1);
    for (const name of Object.keys(FIELD)) sender.sendVarbit(varbitOf(name), field(player, name));
    urns(player).forEach((value, index) => sender.sendVarbit(VARBIT.URN[index], value));
    burners(player).forEach((value, index) => sender.sendVarbit(VARBIT.BURNER[index], value));
    sender.sendVarbit(VARBIT.TOA_ENTRANCE_OPEN, stage(player) >= STAGE.COMPLETE ? 1 : 0);
    sender.sendVarbit(VARBIT.MET_ZAHUR, stage(player) >= STAGE.NARDAH ? 1 : 0);
  }

  // ---- inventory ---------------------------------------------------------------------------
  const inventory = (player) => player.getInventory();
  const has = (player, itemId, amount = 1) => inventory(player).getAmount(itemId) >= amount;
  const wearing = (player, id) => player.getEquipment?.()?.contains?.(id) === true;
  const banked = (player, id) => (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(id) ?? 0) > 0);
  /** Held, worn or banked. */
  const owns = (player, id) => has(player, id) || wearing(player, id) || banked(player, id);
  function freeSlots(player) {
    const inv = inventory(player);
    return typeof inv.getFreeSlots === "function" ? inv.getFreeSlots() : inv.isFull() ? 0 : 28;
  }
  const give = (player, id, amount = 1) => giveReward(player, id, amount);
  const take = (player, id, amount = 1) => { inventory(player).delete(id, amount); };
  /** Swaps an item in its own slot (the capture's inventory updates keep the slot: the chest becomes the mould). */
  function replaceInSlot(player, fromId, toId) {
    const inv = inventory(player);
    const slot = inv.getItems().findIndex((item) => item && item.getId() === fromId);
    if (slot < 0) return false;
    inv.set(slot, new Item(toId, 1));
    inv.refreshItems();
    return true;
  }

  // ---- chatbox -----------------------------------------------------------------------------
  function play(player, npcId, variant, select, npc = null) {
    return startTranscript(api, player, npcId, PAGE, variant, select, npc);
  }
  /**
   * Plays chatbox entries in order: `{ text }` messagebox, `{ item, text }` objectbox, `{ items: [a, b], text }`
   * objectbox_double, `{ run: (player) => {} }` a step run when the chain reaches it; `then` after the last.
   */
  function chain(player, entries, then) {
    const builder = new DialogueChainBuilder();
    let index = 0;
    for (const entry of entries) {
      if (entry.run) builder.add(new ActionDialogue(index++, { execute: () => entry.run(player) }));
      else if (entry.items) builder.add(new DoubleItemStatementDialogue(index++, entry.items[0], entry.items[1], entry.text));
      else if (entry.item !== undefined) builder.add(new ItemStatementDialogue(index++, entry.item, entry.text));
      else builder.add(new StatementDialogue(index++, entry.text));
    }
    const manager = player.getDialogueManager();
    const close = (entry) => {
      if (manager.getCurrent?.() !== entry) return;
      manager.reset();
      player.getPacketSender().sendInterfaceRemoval();
    };
    if (then) {
      const action = new ActionDialogue(index++, { execute: () => { then(player); close(action); } });
      builder.add(action);
    }
    if (EndDialogue) builder.add(new EndDialogue(index));
    manager.startDialogues(builder);
  }
  const mesbox = (player, text, then) => chain(player, [{ text }], then);
  const itemBox = (player, item, text, then) => chain(player, [{ item, text }], then);
  const closeChat = (player) => {
    player.getDialogueManager().reset?.();
    player.getPacketSender().sendInterfaceRemoval();
  };
  /** The chathead animation the capture sent with a line (data/lines.json), keyed "Speaker|text" or "player|text". */
  function lineAnim(speaker, text) {
    const key = `${speaker}|${String(text ?? "").replace(/<br>/g, " ").replace(/\s+/g, " ").trim()}`;
    return LINES[key];
  }

  // ---- timing and effects -------------------------------------------------------------------
  /** Runs `fn` `ticks` ticks from now, unless the player has logged out by then. */
  function later(player, ticks, fn) {
    if (ticks <= 0) return fn(player);
    TaskManager.submit(new CountdownTask({ player, unit: "beneath-cursed-sands" }, ticks, () => {
      if (player.isRegistered?.() === false) return;
      fn(player);
    }));
  }
  const anim = (mobile, id, delay = 0) => mobile?.performAnimation?.(new Animation(id, delay));
  const gfx = (mobile, id, height = 0, delay = 0) =>
    mobile?.performGraphic?.(height > 0 ? new Graphic(id, delay, height) : new Graphic(id, delay));
  const sound = (player, id, delay = 0, loops = 1) => player.getPacketSender().sendSoundEffect(id, loops, delay, 255);
  const message = (player, text) => player.sendMessage(text);
  /**
   * A scripted track (the scenes' and the fights', e.g. Thrall of the Devourer at t3648, t5092 and t8746): sent, and
   * the session's current track, so a jingle resumes it.
   */
  function song(player, id) {
    player.getSession?.()?.setCurrentMusicTrack?.(id);
    player.getPacketSender().sendSong(id);
  }
  /**
   * The player walks a scene's path at walking speed, one tile a tick, as live's scenes walk them (t402, t552, t3630,
   * t8454, t8489, t8538): run is off for it and movement is held again on arrival while `still()` (the scene plays on).
   * The walk needs movement unblocked, so the player's own clicks can't take it over (Ours: no recording clicks during
   * one): a walk click is refused, and any other route (an object or NPC click) is dropped and the scene's tiles still
   * ahead queued again on the next tick.
   */
  const sceneWalks = new WeakMap(); // player -> { Scenes, tiles, at: steps to each tile, elapsed }
  sceneWalkView.has = (player) => sceneWalks.has(player);
  const EXTRA_TICKS = 3; // a walk set back a tick by a click still ends on its tile
  const onTile = (Scenes, player, tile) => {
    const here = Scenes.toSource(player);
    return here.getX() === tile[0] && here.getY() === tile[1];
  };
  function requeue(player, walk) {
    // Not walkToReset: it cancels every task of the player's, the scene's own with them.
    player.getMovementQueue().reset();
    walk.tiles.forEach((tile, i) => {
      if (walk.at[i] < walk.elapsed || onTile(walk.Scenes, player, tile)) return;
      walk.Scenes.walk(player, tile);
    });
  }
  function sceneWalk(Scenes, player, tiles, still = () => true) {
    const queue = player.getMovementQueue();
    queue.setBlockMovement(false);
    player.setWalkOnly?.(SCENE_WALK, true);
    let from = Scenes.toSource(player);
    let steps = 0;
    const at = [];
    for (const tile of tiles) {
      Scenes.walk(player, tile);
      steps += Math.max(Math.abs(tile[0] - from.getX()), Math.abs(tile[1] - from.getY()));
      at.push(steps);
      from = { getX: () => tile[0], getY: () => tile[1] };
    }
    const walk = { Scenes, tiles, at, elapsed: 0, clicked: false };
    sceneWalks.set(player, walk);
    const last = tiles[tiles.length - 1];
    const done = () => {
      sceneWalks.delete(player);
      player.setWalkOnly?.(SCENE_WALK, false);
      if (still()) queue.setBlockMovement(true);
    };
    const tick = () => later(player, 1, () => {
      if (sceneWalks.get(player) !== walk) return;
      walk.elapsed++;
      const arrived = onTile(Scenes, player, last);
      if (walk.elapsed > steps && (arrived || !walk.clicked || walk.elapsed > steps + EXTRA_TICKS)) return done();
      // A click besides a walk (requestWalk's is refused below) has dropped the queued tiles.
      if (!arrived && queue.getDestination() == null) { walk.clicked = true; requeue(player, walk); }
      tick();
    });
    tick();
  }
  /** A walk click during a scene walk: refused, and the scene's tiles still ahead queued again (requestWalk cleared them). */
  api.onWalkRoute((event) => {
    const walk = sceneWalks.get(event.player);
    if (!walk) return;
    event.handled = true;
    walk.clicked = true;
    requeue(event.player, walk);
  });
  const endSceneWalk = (player) => {
    sceneWalks.delete(player);
    player.setWalkOnly?.(SCENE_WALK, false);
  };
  const at = ([x, y, z = 0]) => new Location(x, y, z);
  /** An obstacle as ObstacleRunner steps (it holds the player and restores movement at the end). */
  const run = (player, steps, options = {}) => ObstacleRunner.run({ player }, steps.filter(Boolean), options);

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }
  /** The Wiki's requirements: 62 Agility, 55 Crafting, 55 Firemaking (unboosted), Contact!. */
  function meetsRequirements(player) {
    const { Skill } = api.core;
    const skills = player.getSkillManager();
    return skills.getMaxLevel(Skill.AGILITY) >= 62 && skills.getMaxLevel(Skill.CRAFTING) >= 55
      && skills.getMaxLevel(Skill.FIREMAKING) >= 55 && questComplete(player, "contact");
  }
  function unlockMusic(player, trackId) {
    api.emitCustomEvent("music:unlock-track", { player, trackId });
  }

  return {
    PAGE, KEY, STAGE, FIELD, VARBIT, NPC, ITEM, LOC, SEQ, SOUND, GFX, EMBLEMS, URNS, BUSY_VARBIT,
    setQuest: (handle) => { quest = handle; },
    quest: () => quest,
    stage, advance, bits, field, setField, flag, setFlag, urns, setUrn, burners, setBurners, riddle, login,
    has, wearing, owns, freeSlots, give, take, replaceInSlot,
    play, chain, mesbox, itemBox, closeChat, lineAnim,
    later, anim, gfx, sound, message, at, run, questComplete, meetsRequirements, unlockMusic, song, sceneWalk, endSceneWalk,
  };
}

/** Read-only view of the players in a scene walk, for the tests. */
const sceneWalkView = { has: () => false };
module.exports = {
  sceneWalks: sceneWalkView,
  createCommon, PAGE, KEY, VARP, VARP_URNS, VARP_BURNERS, STAGE, FIELD, VARBIT, NPC, ITEM, LOC, SEQ, SOUND, EMBLEMS, URNS,
  STATE_ATTRIBUTE, URNS_ATTRIBUTE, BURNERS_ATTRIBUTE, RIDDLE_ATTRIBUTE,
};
