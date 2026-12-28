/**
 * Troll Stronghold (members).
 *
 * The words come from the "Troll Stronghold" transcript page; this plugin
 * supplies the variant selector for Denulth, Tenzing, Dunstan, Eadgar, Godric,
 * Dad, Twig and Berry (all indexed), the start hook, the prose-condition
 * answers, the prison-key drops and the prison break that completes the quest.
 *
 * Stages (varp 317): 10 started, 20 Dad killed, 30 prison door unlocked, 40 both
 * cell keys, 45 Godric and Eadgar freed, 50 complete. The varp itself stays 30 with
 * the cell keys and is 40 once Godric is freed (questVarpValue).
 *
 * Requires Death Plateau. The rock climbs and stile are the shared Agility
 * shortcuts; the arena gates and the prison door are Doors pass-through gates
 * that this plugin guards. Dad calls out as the entrance opens, and talking to
 * him plays his whole challenge; he surrenders instead of dying ("Stop! You win."), which advances
 * the stage, and only the transcript's "Prepare to die!" kills him, turning the
 * spectators on the player. Dad's arena menu has a missing first option in the
 * dump ("Why are you called Dad?"), so it is replayed with that text patched in.
 * A Troll general's drop table carries the prison key; this plugin only says
 * whether the killer may have one. Twig and Berry can be pickpocketed
 * (30 Thieving) through their transcript variants or killed for the keys; the
 * cell doors unlock with Cell key 1 (Godric) and Cell key 2 (Eadgar); the freed
 * prisoner walks out through his door, which locks again behind him, and is back
 * in his cell later, so every player frees their own prisoners. The prison's
 * Exit and the Secret Door outside are the back way in and out.
 */
const guardPickpocket = require("../data/troll-stronghold-pickpocket.json");
const CHATHEADS = require("../data/troll-stronghold-chatheads.json");
const guardAttempts = new WeakMap();
// Select the result locally: generic condition hooks can answer these prose
// conditions for other quests before this quest sees its own attempt.
const GUARD_OUTCOMES = {
  twig: { success: "Qio_9h", failure: "2LzxsX", message: "UsQIS6" },
  berry: { success: "XCkq4i", failure: "IJvVTc", message: "kUE-LP" },
};

function guardAttemptMatches(attempt, player, npc, npcId) {
  return !!attempt && attempt.npc === npc && attempt.npcId === npcId
    && player.isRegistered() && npc.isRegistered() && npc.getId() === npcId
    && player.getHitpoints() > 0 && npc.getHitpoints() > 0
    && attempt.quest.getStage(player) >= attempt.stage
    && player.getSkillManager().getCurrentLevel(attempt.skill) >= guardPickpocket.minimumLevel
    && player.getInventory().getAmount(attempt.keyId) === 0 && !player.getInventory().isFull();
}

/** Keep the generated words but select the failure an attempt has already rolled (a success plays no page: takeGuardKey). */
function selectGuardOutcome(steps, attempt, ids) {
  const found = new Map();
  function find(list) {
    for (const step of list) {
      if (step.type === "condition" && (step.id === ids.success || step.id === ids.failure)) {
        if (found.has(step.id)) return false;
        found.set(step.id, { step, siblings: list });
      }
      if (Array.isArray(step.steps) && !find(step.steps)) return false;
    }
    return true;
  }
  if (!find(steps)) return [];
  const successEntry = found.get(ids.success), failureEntry = found.get(ids.failure);
  if (!successEntry || !failureEntry || successEntry.siblings !== failureEntry.siblings) return [];
  const succeeded = successEntry.step, failed = failureEntry.step;
  if (!Array.isArray(succeeded.steps) || !Array.isArray(failed.steps)) return [];
  if (succeeded.steps.filter(step => step.type === "message" && step.id === ids.message).length !== 1) return [];
  const overhead = failed.steps.filter(step => step.type === "line" && step.presentation === "overhead");
  if (overhead.length !== 1) return [];
  attempt.failureStep = overhead[0];
  function select(list) {
    return list.flatMap(step => {
      if (step === succeeded) return [];
      if (step === failed) return step.steps;
      return Array.isArray(step.steps) ? [{ ...step, steps: select(step.steps) }] : [step];
    });
  }
  return select(steps);
}

/** Wake only when this attempt's own failure line is actually reached. */
function wakePickpocketGuard(request) {
  const { player, npc, npcId, step } = request;
  const attempt = guardAttempts.get(player);
  if (!attempt || attempt.failureStep !== step) return;
  const previousBefore = request.before;
  request.before = () => {
    const manager = player.getDialogueManager();
    const current = manager.getCurrent();
    if (typeof previousBefore === "function") previousBefore();
    if (current && manager.getCurrent() !== current) return;
    if (guardAttempts.get(player) !== attempt || !guardAttemptMatches(attempt, player, npc, npcId)) {
      if (current && manager.getCurrent() === current) manager.reset();
      return;
    }
    guardAttempts.delete(player);
    npc.setNpcTransformationId(attempt.awakeId);
    npc.getCombat().attack(player);
  };
}

module.exports = function registerTrollStrongholdQuest(api) {
  const {
    Skill, Location, GameObject, ObjectManager, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers,
    World, TaskManager, CountdownTask, CombatType, Sound, Sounds, Area, Boundary, Animation, CacheDefinitions,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage } = require("../QuestRuntime");
  const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");

  const DENULTH_NPC_IDS = new Set([NpcIdentifiers.DENULTH, NpcIdentifiers.DENULTH_2]);
  const TENZING_NPC_ID = NpcIdentifiers.TENZING;
  const DUNSTAN_NPC_ID = NpcIdentifiers.DUNSTAN;
  const EADGAR_NPC_ID = NpcIdentifiers.EADGAR;
  const GODRIC_NPC_ID = NpcIdentifiers.GODRIC;
  const DAD_NPC_ID = NpcIdentifiers.DAD;
  const TWIG_NPC_IDS = new Set([NpcIdentifiers.TWIG_2, NpcIdentifiers.TWIG_3]);
  const BERRY_NPC_IDS = new Set([NpcIdentifiers.BERRY, NpcIdentifiers.BERRY_2]);
  const TROLL_GENERAL_NPC_IDS = new Set([
    NpcIdentifiers.TROLL_GENERAL,
    NpcIdentifiers.TROLL_GENERAL_2,
    NpcIdentifiers.TROLL_GENERAL_3,
  ]);

  const VARP_TROLL_STRONGHOLD = 317;
  const VARBIT_EADGAR_FREED = 0;
  const VARBIT_PRISON_EXIT_USED = 1;
  const STAGE_STARTED = 10;
  const STAGE_DAD_KILLED = 20;
  const STAGE_HAS_PRISON_KEY = 30; // reached by using it: the prison door is unlocked
  const STAGE_HAS_CELL_KEYS = 40;
  const STAGE_GODRIC_FREED = 45;
  const STAGE_COMPLETE = 50;

  const PRISON_KEY_ITEM_ID = ItemIdentifiers.PRISON_KEY;
  const CELL_KEY_1_ITEM_ID = ItemIdentifiers.CELL_KEY_1;
  const CELL_KEY_2_ITEM_ID = ItemIdentifiers.CELL_KEY_2;
  const CLIMBING_BOOTS_ITEM_ID = ItemIdentifiers.CLIMBING_BOOTS;
  const SPIKED_BOOTS_ITEM_ID = ItemIdentifiers.SPIKED_BOOTS;
  const IRON_BAR_ITEM_ID = ItemIdentifiers.IRON_BAR;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;

  // Godric's locked cell door (3767) takes Cell key 1, Eadgar's (3765) Cell
  // key 2. As the prisoner reaches the door its nameless open leaf (closed id + 1)
  // swings into the cell tile west, and it locks again two ticks later.
  const CELL_DOOR_GODRIC_ID = ObjectIdentifiers.CELL_DOOR_5;
  const CELL_DOOR_EADGAR_ID = ObjectIdentifiers.CELL_DOOR_4;
  const CELL_DOOR_OPEN_LEAF_IDS = new Map([[CELL_DOOR_GODRIC_ID, 3768], [CELL_DOOR_EADGAR_ID, 3766]]);
  const CELL_DOOR_BLOCKER_ID = CacheDefinitions.getLocId("inviswall");
  const CELL_DOOR_OPEN_TICKS = 2;
  const CELL_DOOR_UNLOCK_SOUND_ID = 1631;
  // A freed prisoner's walk (docs/quests/troll-stronghold/README.md, Recordings): out through his door,
  // down the corridor, and gone the tick after the last tile. Eadgar is back 59 ticks after that.
  const PRISONER_LEAVES_AFTER_TICKS = 2;
  const PRISONER_CORRIDOR_X = 2835;
  const PRISONER_CORRIDOR_END_Y = 10062;
  const PRISONER_LAST_TILE = [2832, 10059];
  const PRISONER_RETURN_TICKS = 59;
  const PRISONER_SEARCH_RADIUS = 12;
  const GUARD_THIEVING_LEVEL = guardPickpocket.minimumLevel;

  const ARENA_ENTRANCE_IDS = new Set([ObjectIdentifiers.ARENA_ENTRANCE, ObjectIdentifiers.ARENA_ENTRANCE_2]);
  const ARENA_EXIT_IDS = new Set([ObjectIdentifiers.ARENA_EXIT, ObjectIdentifiers.ARENA_EXIT_2]);
  // The entrance is the arena's west wall (x 2897), the exit its north wall (y 3629).
  const ARENA_ENTRANCE_X = 2897;
  const ARENA_EXIT_Y = 3629;
  const ARENA_SEARCH_RADIUS = 24;
  // Inside the arena's walls, where Dad and his spectators stand. Single-way combat: one challenger at a time.
  const TROLL_ARENA = { minX: 2896, maxX: 2927, minY: 3595, maxY: 3630, z: 0 };
  const ARENA_SPECTATOR_IDS = new Set([
    NpcIdentifiers.TROLL_SPECTATOR, NpcIdentifiers.TROLL_SPECTATOR_2, NpcIdentifiers.TROLL_SPECTATOR_3,
    NpcIdentifiers.TROLL_SPECTATOR_4, NpcIdentifiers.TROLL_SPECTATOR_5, NpcIdentifiers.TROLL_SPECTATOR_6,
    NpcIdentifiers.TROLL_SPECTATOR_7,
  ]);
  const CAVE_ENTRANCE_ID = ObjectIdentifiers.CAVE_ENTRANCE_22;
  const CAVE_EXIT_ID = ObjectIdentifiers.CAVE_EXIT_11;
  const STRONGHOLD_ENTRANCE_ID = ObjectIdentifiers.STRONGHOLD;
  const STRONGHOLD_EXIT_IDS = new Set([ObjectIdentifiers.EXIT_2, ObjectIdentifiers.EXIT_3, ObjectIdentifiers.EXIT_4]);
  const PRISON_DOOR_ID = ObjectIdentifiers.PRISON_DOOR_9;
  const PRISON_EXIT_ID = ObjectIdentifiers.EXIT;
  const SECRET_DOOR_ID = ObjectIdentifiers.SECRET_DOOR;
  // Capture 740 tick 1471: the unlock sound plays with the door's own (Doors sends that one).
  const PRISON_DOOR_UNLOCK_SOUND_ID = 1631;
  // Cache-map tiles: the entrance emerges on the top floor beside the exits;
  // the cave tunnel's south and north mouths both surface beside the arena path.
  // Recorded: in, 21 times (e.g. rsprox 233/739 t2051-2052); out by the right half (241/911661 t3950) and the left (t6023).
  const STRONGHOLD_INTERIOR = new Location(2837, 10090, 2);
  const STRONGHOLD_SURFACE = new Location(2840, 3690, 0);
  // Shortest Path's links and Quest Helper's steps: the arena side is the tunnel's low-y end.
  const CAVE_SOUTH_INTERIOR = new Location(2907, 10019, 0);
  const CAVE_SOUTH_SURFACE = new Location(2904, 3643, 0);
  const CAVE_NORTH_INTERIOR = new Location(2907, 10035, 0);
  const CAVE_NORTH_SURFACE = new Location(2908, 3654, 0);
  // The prison's south Exit (2823,10048) and the Secret Door (2827,3647) in the
  // mountain pass: the tiles in front of each (cache map, no capture).
  const PRISON_EXIT_INTERIOR = new Location(2824, 10050, 0);
  const SECRET_DOOR_SURFACE = new Location(2827, 3646, 0);
  // The prison's cells and corridor, where Godric and Eadgar are held.
  const PRISON_CELLS = { minX: 2820, maxX: 2840, minY: 10070, maxY: 10095, z: 0 };
  const LAW_TALISMAN_PRICE = 1000;
  const BUY_LAW_TALISMAN_ACTION_ID = "JpNnpQ";

  const GODRIC_FREED_ATTRIBUTE = "troll-stronghold:godric-freed";
  const EADGAR_FREED_ATTRIBUTE = "troll-stronghold:eadgar-freed";
  const PRISON_DOOR_ATTRIBUTE = "troll-stronghold:prison-door-unlocked";
  const PRISON_EXIT_ATTRIBUTE = "troll-stronghold:prison-exit-used";

  const PAGE = "Troll Stronghold";
  const TWIG_KEY_VARIANT = "entering-the-prison-retrieving-the-keys-from-twig";
  const BERRY_KEY_VARIANT = "entering-the-prison-retrieving-the-keys-from-berry";
  const FREEING_VARIANT = "entering-the-prison-freeing-eadgar-and-godric";
  const DAD_ARENA_VARIANT = "getting-started-entering-dad-s-arena";
  const DAD_DEFEATED_VARIANT = "getting-started-after-dad-has-been-defeated";
  // The dump lost the first arena option's text ({{topt||Why are you called Dad?}}).
  const DAD_MISSING_OPTION_TEXT = "Why are you called Dad?";
  const DAD_BLOCKS_EXIT_TEXT = "No human pass through arena without defeating Dad!";
  const DAD_REFIGHT_MESSAGE = "You don't need to fight him again.";
  const DAD_WONT_TALK_MESSAGE = "He doesn't seem interested in talking right now.";
  /** "I accept your challenge!" and "I'm not done yet! Prepare to die!" */
  const DAD_ACCEPT_ACTION_ID = "AL-4op";
  const DAD_FATAL_BLOW_ACTION_ID = "yw_WWY";
  // Rsprox 740/741 (after the quest): the prisoners' Talk-to from inside their cells.
  const PRISONER_LINES = new Map([
    [NpcIdentifiers.GODRIC, { speaker: "Godric", text: "Don't worry about me, I'll be out again soon enough." }],
    [NpcIdentifiers.EADGAR, { speaker: "Eadgar", text: "Don't worry about me, I'll be out in a jiffy. Talk to me at my home." }],
  ]);

  const START_HOOK = "quest:troll-stronghold:start";
  const START_LINE = "I'll get Godric back!";
  /** Dunstan's family heirloom ("a Law talisman") ends the quest. */
  const COMPLETE_ACTION_ID = "GT_EpY";

  let quest;
  /** Dads being killed after surrendering ("Prepare to die!"), whose death goes ahead. */
  const dadExecutions = new WeakSet();

  /** Prisoners on their way out or gone. Theirs, not the player's: a logout must not strand them outside. */
  const releasedPrisoners = new WeakSet();

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const hasBothCellKeys = (player) =>
    held(player, CELL_KEY_1_ITEM_ID) && held(player, CELL_KEY_2_ITEM_ID);
  /** Both keys in hand, or used: a killed guard's key comes off the floor, which moves no stage. */
  const ownsBothCellKeys = (player) => (held(player, CELL_KEY_1_ITEM_ID) || godricFreed(player))
    && (held(player, CELL_KEY_2_ITEM_ID) || eadgarFreed(player));
  const agilityLevel = (player) => player.getSkillManager().getCurrentLevel(Skill.AGILITY);
  const godricFreed = (player) => player.getAttribute(GODRIC_FREED_ATTRIBUTE) === true;
  const eadgarFreed = (player) => player.getAttribute(EADGAR_FREED_ATTRIBUTE) === true;
  const prisonDoorUnlocked = (player) => player.getAttribute(PRISON_DOOR_ATTRIBUTE) === true;

  function syncFreedHelperState(player) {
    player.getPacketSender().sendVarbit(VARBIT_EADGAR_FREED, eadgarFreed(player) ? 1 : 0);
  }

  /** Varp 317: still 30 with both cell keys, 40 from the unlocking of Godric's door (all four recordings). */
  function questVarpValue(stage, player) {
    if (stage < STAGE_HAS_PRISON_KEY || stage >= STAGE_COMPLETE) return stage;
    return godricFreed(player) ? STAGE_HAS_CELL_KEYS : STAGE_HAS_PRISON_KEY;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I entered the Troll Stronghold.</str>",
        "<str>I rescued Godric from the troll prison.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_GODRIC_FREED) {
      return [
        "I have freed <col=800000>Godric</col> and <col=800000>Eadgar</col>.",
        "I should return to <col=800000>Dunstan</col>.",
      ];
    }
    if (stage >= STAGE_HAS_CELL_KEYS || stage >= STAGE_HAS_PRISON_KEY && ownsBothCellKeys(player)) {
      return [
        "I have both cell keys.",
        "I should unlock <col=800000>Godric's</col> and <col=800000>Eadgar's</col> cells.",
      ];
    }
    if (stage >= STAGE_HAS_PRISON_KEY) {
      return [
        "I unlocked the prison with a Troll General's key.",
        "I need the two cell keys carried by <col=800000>Twig and Berry</col>.",
      ];
    }
    if (stage >= STAGE_DAD_KILLED) {
      return [
        "I defeated Dad and may enter the stronghold.",
        "I should defeat a <col=800000>Troll General</col> for the prison key.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Dunstan's son Godric is held in the Troll Stronghold.",
        "I must climb the mountain and defeat <col=800000>Dad</col>.",
      ];
    }
    return ["I can start this quest by talking to <col=800000>Denulth</col> in <col=800000>Burthorpe</col>."];
  }

  function grantReward(_player) {
    // Reward item (Law talisman) is granted by registerQuest.
  }

  /** Pockets hold one key each; once both cell keys are held, the stage moves on. */
  function addCellKey(player, itemId) {
    if (quest.getStage(player) < STAGE_HAS_PRISON_KEY) return;
    if (!held(player, itemId)) {
      const inventory = player.getInventory();
      const before = inventory.getAmount(itemId);
      inventory.adds(itemId, 1);
      if (inventory.getAmount(itemId) <= before) {
        inventory.full?.();
        return;
      }
    }
    if (quest.getStage(player) >= STAGE_HAS_CELL_KEYS) return;
    if (hasBothCellKeys(player)) quest.setStage(player, STAGE_HAS_CELL_KEYS);
  }

  const { Item, ItemOnGroundManager } = api.core;
  const GUARD_KEY_DESPAWN_TICKS = 200;
  /** Dying Twigs and Berrys and who killed them, from the last hit to the death animation. */
  const guardKillers = new WeakMap();
  const guardCellKey = (npcId) => TWIG_NPC_IDS.has(npcId) ? CELL_KEY_1_ITEM_ID
    : BERRY_NPC_IDS.has(npcId) ? CELL_KEY_2_ITEM_ID : null;

  /** A killed guard's drop table lists his cell key too; dropGuardKey puts it down earlier than the rest. */
  function withholdGuardKey({ npcId, context }) {
    const keyId = guardCellKey(npcId);
    if (keyId !== null) context?.handledItemIds?.add(keyId);
  }

  function noteGuardKiller({ npc }) {
    if (!npc || guardCellKey(npc.getId()) === null) return;
    const killer = npc.getCombat().getKiller(false);
    if (killer) guardKillers.set(npc, killer);
  }

  /** The key lands as the guard falls, for the killer only, 200 ticks; his other drops follow with his death. */
  function dropGuardKey({ npc, npcId, location }) {
    const killer = npc && guardKillers.get(npc);
    if (!killer) return;
    guardKillers.delete(npc);
    const keyId = guardCellKey(npcId);
    if (keyId === null || !killer.isRegistered()) return;
    ItemOnGroundManager.registerLocation(killer, new Item(keyId, 1), new Location(location.x, location.y, location.z),
      npc.getPrivateArea() ?? null, { goesGlobal: false, despawnDelay: GUARD_KEY_DESPAWN_TICKS });
  }

  /** After a key/door interaction, stage 45 once both prisoners have been freed. */
  function updateFreedStage(player) {
    syncFreedHelperState(player);
    const stage = quest.getStage(player);
    if (stage < STAGE_GODRIC_FREED && godricFreed(player) && eadgarFreed(player)) {
      quest.setStage(player, STAGE_GODRIC_FREED); // sends the varp too
    } else if (godricFreed(player)) {
      player.getPacketSender().sendConfig(VARP_TROLL_STRONGHOLD, quest.varpValue(stage, player));
    }
  }

  /**
   * rsprox 233/00740.txt:14465-14472 (after the quest): "You attempt to pick the guard's pocket." on the click,
   * then human_pickpocket (881), its sound (2581) and "You pick the guard's pocket but find nothing." a tick later.
   */
  function findNothing(player) {
    player.sendMessage("You attempt to pick the guard's pocket.");
    TaskManager.submit(new CountdownTask(player, 1, () => {
      player.performAnimation(new Animation(CacheDefinitions.getSeqId("human_pickpocket")));
      Sounds.sendSound(player, Sound.THIEVING_PICKPOCKET);
      player.sendMessage("You pick the guard's pocket but find nothing.");
    }));
  }

  /** The attempt's line on the click; the hand, its sound, the find and the key together a tick later. */
  function takeGuardKey(attempt, player) {
    player.sendMessage("You attempt to pick the guard's pocket.");
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (guardAttempts.get(player) !== attempt) return; // clicked again meanwhile
      guardAttempts.delete(player);
      if (!guardAttemptMatches(attempt, player, attempt.npc, attempt.npcId)) return;
      player.performAnimation(new Animation(CacheDefinitions.getSeqId("human_pickpocket")));
      Sounds.sendSound(player, Sound.THIEVING_PICKPOCKET);
      player.sendMessage("You pick the guard's pocket and find a key.");
      addCellKey(player, attempt.keyId);
    }));
  }

  /** Wiki: 30 Thieving; the first successful pocket holds the key. */
  function pickpocketGuard(event, keyId, variant, asleepId, awakeId, outcomeIds) {
    const { player, npc, npcId } = event;
    guardAttempts.delete(player);
    const stage = quest.getStage(player);
    if (stage < STAGE_HAS_PRISON_KEY || stage >= STAGE_COMPLETE) {
      findNothing(player);
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.THIEVING) < GUARD_THIEVING_LEVEL) {
      player.sendMessage(`You need a Thieving level of at least ${GUARD_THIEVING_LEVEL} to do this.`);
      return;
    }
    if (held(player, keyId)) {
      findNothing(player);
      return;
    }
    if (player.getInventory().isFull()) {
      player.getInventory().full();
      return;
    }
    if (!npc || npcId !== asleepId || npc.getId() !== asleepId || !npc.isRegistered()) return;
    // Wiki Twig/Berry success charts give these integer-level values from 30 to 81.
    // Above that guaranteed endpoint TSPS keeps 100%; modifiers are not established here.
    const level = player.getSkillManager().getCurrentLevel(Skill.THIEVING);
    const index = Math.min(level - guardPickpocket.minimumLevel, guardPickpocket.successOutOf256.length - 1);
    const success = Math.random() * 256 < guardPickpocket.successOutOf256[index];
    const attempt = { npc, npcId, keyId, awakeId, success, quest,
      stage: STAGE_HAS_PRISON_KEY, skill: Skill.THIEVING };
    guardAttempts.set(player, attempt);
    if (success) {
      takeGuardKey(attempt, player);
      return;
    }
    if (!startTranscript(api, player, npcId, PAGE, variant,
      steps => selectGuardOutcome(steps, attempt, outcomeIds), npc)) guardAttempts.delete(player);
  }

  function pickpocketTwig(event) {
    pickpocketGuard(event, CELL_KEY_1_ITEM_ID, TWIG_KEY_VARIANT, NpcIdentifiers.TWIG_3, NpcIdentifiers.TWIG_2, GUARD_OUTCOMES.twig);
  }

  function pickpocketBerry(event) {
    pickpocketGuard(event, CELL_KEY_2_ITEM_ID, BERRY_KEY_VARIANT, NpcIdentifiers.BERRY_2, NpcIdentifiers.BERRY, GUARD_OUTCOMES.berry);
  }

  /** South mouth (arena side) and north mouth (Trollheim side) of the pass tunnel. */
  function enterCave(event) {
    const { player, object, objectId } = event;
    if (objectId !== CAVE_ENTRANCE_ID || !object) return false;
    const at = object.getLocation();
    const south = at.getY() <= 3648;
    player.moveTo(new Location(
      south ? CAVE_SOUTH_INTERIOR.getX() : CAVE_NORTH_INTERIOR.getX(),
      south ? CAVE_SOUTH_INTERIOR.getY() : CAVE_NORTH_INTERIOR.getY(),
      south ? CAVE_SOUTH_INTERIOR.getZ() : CAVE_NORTH_INTERIOR.getZ()
    ));
    event.handled = true;
    return true;
  }

  function exitCave(event) {
    const { player, object, objectId } = event;
    if (objectId !== CAVE_EXIT_ID || !object) return false;
    const at = object.getLocation();
    const north = at.getY() > 10030;
    player.moveTo(new Location(
      north ? CAVE_NORTH_SURFACE.getX() : CAVE_SOUTH_SURFACE.getX(),
      north ? CAVE_NORTH_SURFACE.getY() : CAVE_SOUTH_SURFACE.getY(),
      north ? CAVE_NORTH_SURFACE.getZ() : CAVE_SOUTH_SURFACE.getZ()
    ));
    event.handled = true;
    return true;
  }

  const STRONGHOLD_ENTERED_ATTRIBUTE = "troll-stronghold:entered";
  const VARBIT_STRONGHOLD_ENTERED = 2;

  /** The prison key comes from inside, so a save older than the attribute that is past it has been in. */
  function syncStrongholdEntered(player) {
    const entered = player.getAttribute(STRONGHOLD_ENTERED_ATTRIBUTE) === true || quest.getStage(player) >= STAGE_HAS_PRISON_KEY;
    player.getPacketSender().sendVarbit(VARBIT_STRONGHOLD_ENTERED, entered ? 1 : 0);
  }

  function enterStronghold(event) {
    const { player, objectId } = event;
    if (objectId !== STRONGHOLD_ENTRANCE_ID) return false;
    player.setAttribute(STRONGHOLD_ENTERED_ATTRIBUTE, true);
    syncStrongholdEntered(player);
    player.moveTo(new Location(STRONGHOLD_INTERIOR.getX(), STRONGHOLD_INTERIOR.getY(), STRONGHOLD_INTERIOR.getZ()));
    event.handled = true;
    return true;
  }

  function exitStronghold(event) {
    const { player, objectId } = event;
    if (!STRONGHOLD_EXIT_IDS.has(objectId)) return false;
    player.moveTo(new Location(STRONGHOLD_SURFACE.getX(), STRONGHOLD_SURFACE.getY(), STRONGHOLD_SURFACE.getZ()));
    event.handled = true;
    return true;
  }

  /** Cell Door "Unlock": key 1 for Godric's cell, key 2 for Eadgar's. */
  function unlockCellDoor(event) {
    const { player, objectId } = event;
    const isGodric = objectId === CELL_DOOR_GODRIC_ID;
    const isEadgar = objectId === CELL_DOOR_EADGAR_ID;
    if (!isGodric && !isEadgar) return false;
    const keyId = isGodric ? CELL_KEY_1_ITEM_ID : CELL_KEY_2_ITEM_ID;
    const otherKeyId = isGodric ? CELL_KEY_2_ITEM_ID : CELL_KEY_1_ITEM_ID;
    const alreadyFreed = isGodric ? godricFreed(player) : eadgarFreed(player);
    const npcId = isGodric ? GODRIC_NPC_ID : EADGAR_NPC_ID;

    if (alreadyFreed) {
      player.sendMessage("You have no need to do this.");
      return true;
    }
    if (!held(player, keyId)) {
      player.sendMessage(held(player, otherKeyId) || held(player, PRISON_KEY_ITEM_ID)
        ? "This key doesn't open this door."
        : "You need a key to unlock this door.");
      return true;
    }
    player.getInventory().deleteNumber(keyId, 1);
    player.setAttribute(isGodric ? GODRIC_FREED_ATTRIBUTE : EADGAR_FREED_ATTRIBUTE, true);
    player.sendMessage("You unlock the cell door.");
    Sounds.sendSound(player, new Sound(CELL_DOOR_UNLOCK_SOUND_ID, 1, 0, 0));
    updateFreedStage(player);
    if (event.object) releasePrisoner(player, npcId, event.object);
    startTranscript(api, player, npcId, PAGE, FREEING_VARIANT);
    return true;
  }

  const prisonerTask = (npc, ticks, action) => TaskManager.submit(new CountdownTask(npc, ticks, action));

  /**
   * The player turns to the unlocked cell's prisoner, wherever he stands in it (all eight unlocks recorded), and he walks
   * out. One already out for another player stays out, and the player is not turned (no public recording of two players).
   */
  function releasePrisoner(player, npcId, door) {
    const at = door.getLocation();
    const npc = World.getNpcsNear(at, PRISONER_SEARCH_RADIUS, door.getPrivateArea() ?? null)
      .find((candidate) => candidate.getId() === npcId && inPrisonCells(candidate.getSpawnPosition()));
    if (!npc || releasedPrisoners.has(npc)) return;
    releasedPrisoners.add(npc);
    player.setPositionToFace(npc.getLocation().clone());
    const radius = npc.getMovementCoordinator().getRadius();
    prisonerTask(npc, PRISONER_LEAVES_AFTER_TICKS, () => {
      npc.getMovementCoordinator().setRadius(0); // no wandering, and no walking home, on the way out
      npc.getMovementQueue().reset();
      walkOut(npc, door, radius);
    });
  }

  /** The next tile of the way out, or null at its end: to the door (diagonally first), the corridor, its end. */
  function nextTileOut(at, doorway) {
    const x = at.getX(), y = at.getY();
    if (x === PRISONER_LAST_TILE[0] && y === PRISONER_LAST_TILE[1]) return null;
    let target;
    if (x < doorway.getX() - 1 || (x < doorway.getX() && y !== doorway.getY())) target = [doorway.getX() - 1, doorway.getY()];
    else if (y <= PRISONER_CORRIDOR_END_Y) target = PRISONER_LAST_TILE;
    else if (x < PRISONER_CORRIDOR_X) target = [PRISONER_CORRIDOR_X, y];
    else target = [PRISONER_CORRIDOR_X, PRISONER_CORRIDOR_END_Y];
    return new Location(x + Math.sign(target[0] - x), y + Math.sign(target[1] - y), at.getZ());
  }

  function walkOut(npc, door, radius) {
    const doorway = door.getLocation();
    const next = nextTileOut(npc.getLocation(), doorway);
    if (!next) {
      npc.setVisible(false);
      prisonerTask(npc, PRISONER_RETURN_TICKS, () => {
        npc.telejump(npc.getSpawnPosition().clone());
        npc.getMovementCoordinator().setRadius(radius);
        npc.setVisible(true);
        releasedPrisoners.delete(npc);
      });
      return;
    }
    npc.teleportInView(next);
    if (next.equals(doorway)) swingCellDoor(door);
    prisonerTask(npc, 1, () => walkOut(npc, door, radius));
  }

  /** Swings a cell door into its cell, an invisible wall in the doorway, and locks it again two ticks later. */
  function swingCellDoor(object) {
    const location = object.getLocation();
    const privateArea = object.getPrivateArea() ?? null;
    const wall = (id, x, face) => new GameObject(id, new Location(x, location.getY(), location.getZ()),
      object.getType(), face, privateArea);
    const closed = wall(object.getId(), location.getX(), object.getFace());
    const blocker = wall(CELL_DOOR_BLOCKER_ID, location.getX(), object.getFace());
    const opened = wall(CELL_DOOR_OPEN_LEAF_IDS.get(object.getId()), location.getX() - 1, 1);
    ObjectManager.deregister(closed, true);
    ObjectManager.register(blocker, true);
    ObjectManager.register(opened, true);
    TaskManager.submit(new CountdownTask(`troll-stronghold:cell-door:${location.getX()},${location.getY()}`,
      CELL_DOOR_OPEN_TICKS, () => {
        ObjectManager.deregister(opened, true);
        ObjectManager.deregister(blocker, true);
        ObjectManager.register(closed, true);
      }));
  }

  /**
   * The prison key opens the prison door, which is the quest's next stage (ddea51bf t972, eccb0e89 t1077,
   * 13e499ba t8011, 6246aaf5 t22744), and is gone from the inventory on that tick. No recording comes back to the door
   * during the quest: that it then stays open for this player, key or not, is inferred from the key being used up.
   * After the quest it needs none (capture 740).
   */
  function unlockPrisonDoor(event) {
    const { player, object, objectId } = event;
    if (objectId !== PRISON_DOOR_ID) return false;
    event.handled = true;
    const firstUnlock = !prisonDoorUnlocked(player) && !quest.isComplete(player);
    if (firstUnlock && !held(player, PRISON_KEY_ITEM_ID)) {
      player.sendMessage("You need a key to unlock this door.");
      return true;
    }
    if (firstUnlock) {
      player.setAttribute(PRISON_DOOR_ATTRIBUTE, true);
      player.getInventory().deleteNumber(PRISON_KEY_ITEM_ID, 1);
      if (quest.getStage(player) >= STAGE_DAD_KILLED && quest.getStage(player) < STAGE_HAS_PRISON_KEY) {
        quest.setStage(player, STAGE_HAS_PRISON_KEY);
      }
      player.sendMessage("You unlock the prison door.");
    }
    Sounds.sendSound(player, new Sound(PRISON_DOOR_UNLOCK_SOUND_ID, 1, 0, 0));
    if (object) api.emitCustomEvent("door:open", { player, object, handled: false });
    return true;
  }

  const usedPrisonExit = (player) => player.getAttribute(PRISON_EXIT_ATTRIBUTE) === true;

  function sendPrisonExitState({ player }) {
    player.getPacketSender().sendVarbit(VARBIT_PRISON_EXIT_USED, usedPrisonExit(player) ? 1 : 0);
  }

  /**
   * The prison's back exit leads out to the Secret Door in the pass: "You open the door.", varbit 1 and the
   * landing together (rsprox.com eccb0e8991794333b2b680e655c7bfc1 t1330, the one public recording of it).
   */
  function leavePrison(event) {
    const { player, objectId } = event;
    if (objectId !== PRISON_EXIT_ID) return false;
    player.sendMessage("You open the door.");
    if (!usedPrisonExit(player)) {
      player.setAttribute(PRISON_EXIT_ATTRIBUTE, true);
      sendPrisonExitState({ player });
    }
    player.moveTo(new Location(SECRET_DOOR_SURFACE.getX(), SECRET_DOOR_SURFACE.getY(), SECRET_DOOR_SURFACE.getZ()));
    event.handled = true;
    return true;
  }

  /** The Secret Door is the back way into the prison once the prisoners have been freed. */
  function enterSecretDoor(event) {
    const { player, objectId } = event;
    if (objectId !== SECRET_DOOR_ID) return false;
    event.handled = true;
    if (quest.getStage(player) < STAGE_GODRIC_FREED) {
      // No capture of the refusal; the Wiki only says the way opens during the quest.
      player.sendMessage("The door won't open.");
      return true;
    }
    player.moveTo(new Location(PRISON_EXIT_INTERIOR.getX(), PRISON_EXIT_INTERIOR.getY(), PRISON_EXIT_INTERIOR.getZ()));
    return true;
  }

  const inPrisonCells = (location) => location.getZ() === PRISON_CELLS.z
    && location.getX() >= PRISON_CELLS.minX && location.getX() <= PRISON_CELLS.maxX
    && location.getY() >= PRISON_CELLS.minY && location.getY() <= PRISON_CELLS.maxY;

  /** Godric and Eadgar talk from behind their cell doors; Eadgar at home keeps his own pages. */
  function talkToPrisoner(event) {
    const { player, npc, npcId } = event;
    const line = PRISONER_LINES.get(npcId);
    if (!line || !npc || !inPrisonCells(npc.getLocation())) return false;
    startDialogue(api, event, [{ type: "line", ...line, expression: CHATHEADS[line.speaker][line.text] }], {},
      { player, npc, npcId, definition: event.definition });
    return true;
  }

  /**
   * The dump's arena menu dropped the first option's text, which makes the
   * multi-option prompt fail to send. Replay the variant with it restored.
   */
  function patchEmptyOptionText(steps) {
    return steps.map((step) => {
      const copy = { ...step };
      if (Array.isArray(copy.options)) {
        copy.options = copy.options.map((option) =>
          typeof option.text === "string" && option.text.trim()
            ? option
            : { ...option, text: DAD_MISSING_OPTION_TEXT }
        );
      }
      if (Array.isArray(copy.steps)) copy.steps = patchEmptyOptionText(copy.steps);
      return copy;
    });
  }

  const dadDefeated = (player) => quest.getStage(player) >= STAGE_DAD_KILLED;

  /** Dad's first line has been heard; anyone who has beaten him has heard it. */
  const DAD_CHALLENGED_ATTRIBUTE = "troll-stronghold:dad-challenged";
  const VARBIT_DAD_CHALLENGED = 4;

  function syncDadChallenged(player) {
    const challenged = player.getAttribute(DAD_CHALLENGED_ATTRIBUTE) === true || dadDefeated(player);
    player.getPacketSender().sendVarbit(VARBIT_DAD_CHALLENGED, challenged ? 1 : 0);
  }

  function findDad(location) {
    return World.getNpcsNear(location, ARENA_SEARCH_RADIUS, null)
      .find((npc) => npc.getId() === DAD_NPC_ID && npc.getHitpoints() > 0) ?? null;
  }

  function playDadChallenge(player, dad) {
    startTranscript(api, player, DAD_NPC_ID, PAGE, DAD_ARENA_VARIANT, patchEmptyOptionText, dad);
  }

  /** Before the fight, Dad's challenge; after his surrender he has nothing to say until the quest is done. */
  function talkToDad(event) {
    const { player } = event;
    if (quest.isComplete(player)) return false; // Dad's own post-quest page
    if (dadDefeated(player)) {
      player.sendMessage(DAD_WONT_TALK_MESSAGE);
      return true;
    }
    playDadChallenge(player, event.npc);
    return true;
  }

  /** The player has taken up Dad's challenge; anyone who has beaten him has. */
  const DAD_ACCEPTED_ATTRIBUTE = "troll-stronghold:dad-accepted";
  const VARBIT_DAD_ACCEPTED = 3;
  const VARBIT_DAD_BEATEN = 5;
  const DAD_ACCEPTED_TEXT = "Tiny human brave. Dad squish!";
  const DAD_ACCEPTED_BY_ATTACK_ACTION_ID = "troll-stronghold:accepted-by-attack";
  /** Player -> { dad, line }: Dad's answer to their first Attack, until the fight starts. */
  const answers = new WeakMap();
  /** The recorded clicks were answered from as far as this (6246aaf5: clicked at 14 tiles, answered once within 10). */
  const DAD_ANSWER_RANGE = 10;

  const acceptedChallenge = (player) => player.getAttribute(DAD_ACCEPTED_ATTRIBUTE) === true || dadDefeated(player);

  function syncDadFight(player) {
    player.getPacketSender().sendVarbit(VARBIT_DAD_ACCEPTED, acceptedChallenge(player) ? 1 : 0);
    player.getPacketSender().sendVarbit(VARBIT_DAD_BEATEN, dadDefeated(player) ? 1 : 0);
  }

  /** Kept from the start of the quest on: anyone may talk to Dad, and fight him, before it. */
  function acceptChallenge(player) {
    if (quest.getStage(player) < STAGE_STARTED) return;
    player.setAttribute(DAD_ACCEPTED_ATTRIBUTE, true);
    syncDadFight(player);
  }

  /**
   * Dad stays on the player he is fighting (ours: no public recording has two challengers): the one he is after, or
   * whoever hit him last, as the engine's single-way combat has it.
   */
  function dadIsTaken(player, dad) {
    const target = dad.getCombat().getTarget(), attacker = dad.getCombat().getAttacker();
    const another = (mobile) => mobile?.isPlayer?.() && mobile !== player && mobile.isRegistered();
    return another(attacker) || (another(target) && target.getHitpoints() > 0 && arena.hasMember(target));
  }
  const DAD_IS_TAKEN_MESSAGE = "Someone else is fighting that.";

  /**
   * The first Attack takes up Dad's challenge (ddea51bf t515, eccb0e89 t479, 13e499ba t7433, 6246aaf5 t22032);
   * the next ones just attack. Once he has been defeated he
   * can no longer be attacked. While somebody else fights him the click is an ordinary attack, which is refused.
   */
  function attackDad(event) {
    const { player, npc, npcId } = event;
    if (npcId !== DAD_NPC_ID) return;
    if (dadDefeated(player)) {
      player.sendMessage(DAD_REFIGHT_MESSAGE);
      event.handled = true;
    } else if (quest.getStage(player) >= STAGE_STARTED && !acceptedChallenge(player) && !dadIsTaken(player, npc)) {
      event.handled = true;
      player.getMovementQueue().walkToEntity(npc, () => answerAttack(player, npc), DAD_ANSWER_RANGE);
    }
  }

  function answerAttack(player, dad) {
    if (player.busy() || dad.getHitpoints() <= 0 || acceptedChallenge(player)) return;
    if (dadIsTaken(player, dad)) {
      player.sendMessage(DAD_IS_TAKEN_MESSAGE);
      return;
    }
    acceptChallenge(player);
    startTranscript(api, player, DAD_NPC_ID, PAGE, DAD_ARENA_VARIANT, acceptedLine, dad);
    answers.set(player, { dad, line: player.getDialogueManager().getCurrent() });
  }

  /** The line was continued: both fight, on that tick. */
  function continueAnswer(player) {
    const answer = answers.get(player);
    answers.delete(player);
    player.getPacketSender().sendInterfaceRemoval(); // first: closing it ends Dad's talk, and a target he has with it
    startDadFight(player, answer?.dad, true);
  }

  /** The line was closed by something else: Dad comes on that tick, and the player does as they were (6246aaf5 t22036). */
  function checkAnswer(player) {
    const answer = answers.get(player);
    if (!answer || player.getDialogueManager().getCurrent() === answer.line) return;
    answers.delete(player);
    startDadFight(player, answer.dad, false);
  }

  const acceptedLine = (steps) => steps.flatMap((step) => step.options ?? []).flatMap((option) => option.steps ?? [])
    .filter((step) => step.text === DAD_ACCEPTED_TEXT)
    .concat({ type: "action", id: DAD_ACCEPTED_BY_ATTACK_ACTION_ID, text: "" });

  /**
   * His roar and the arrow over him, on the tick the line goes: ddea51bf t523, eccb0e89 t488, 13e499ba t7437,
   * 6246aaf5 t22036.
   */
  function startDadFight(player, dad, playerAttacks) {
    if (!player.isRegistered() || player.getHitpoints() <= 0 || !arena.hasMember(player) || dadDefeated(player)) return;
    if (player.isTeleportingReturn() || !dad?.isRegistered() || dad.getHitpoints() <= 0) return;
    if (dadIsTaken(player, dad)) { // since the line came up
      if (playerAttacks) player.sendMessage(DAD_IS_TAKEN_MESSAGE);
      return;
    }
    const at = dad.getLocation();
    const sender = player.getPacketSender();
    sender.sendAreaSound(DAD_FIGHT_SOUND_ID, at.getX(), at.getY(), at.getZ(), 1, 0, DAD_FIGHT_SOUND_RANGE);
    pointAtDad(player, dad);
    dad.getCombat().attack(player);
    if (playerAttacks) player.getCombat().attack(dad);
  }

  const DAD_FIGHT_SOUND_ID = 167;
  const DAD_FIGHT_SOUND_RANGE = 10;
  /** current_hint_arrow, and its value for an arrow over an NPC. */
  const VARBIT_HINT_ARROW = 14192;
  const HINT_ARROW_NPC = 7;
  /** Player -> the Dad their arrow is over. */
  const arrows = new Map();

  /** Live takes the arrow away and sets it again each time. */
  function pointAtDad(player, dad) {
    arrows.set(player, dad);
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_HINT_ARROW, 0);
    sender.sendEntityHintRemoval();
    sender.sendVarbit(VARBIT_HINT_ARROW, HINT_ARROW_NPC);
    sender.sendEntityHint(dad);
  }

  function clearDadArrow(player) {
    if (!arrows.delete(player)) return;
    player.getPacketSender().sendVarbit(VARBIT_HINT_ARROW, 0);
    player.getPacketSender().sendEntityHintRemoval();
  }

  /**
   * Every hit of a challenger's sets the arrow again, a 0 too, and so does the one he gives in on; a splash doesn't.
   * So it is back for one who left the arena and returned.
   */
  function renewDadArrow({ attacker, target, hit }) {
    if (target?.getId?.() !== DAD_NPC_ID || !attacker?.isPlayer?.() || !arena.hasMember(attacker)) return;
    if (arrows.get(attacker) !== target && (dadDefeated(attacker) || !acceptedChallenge(attacker))) return;
    if (hit.getCombatType() === CombatType.MAGIC && !hit.isAccurate()) return;
    pointAtDad(attacker, target);
  }

  const refusesRefight = (player, npc) => player?.isPlayer?.() && npc?.isNpc?.()
    && npc.getId() === DAD_NPC_ID && dadDefeated(player);

  /**
   * The troll arena keeps a player who has beaten Dad from fighting him again by any route:
   * a combat spell cast on him is refused like the Attack option (attackDad), and the combat
   * permission refuses whatever else would start the fight. Dad's own attacks, and the
   * scripted killing blow, are untouched. It also ends what goes with being there: the arrow over
   * Dad, when the player or Dad leaves, and an answer of his that has not come to a fight.
   */
  function createArenaArea() {
    class TrollArena extends Area {
      getName() {
        return "Troll arena";
      }

      canCastOnNpc(player, npc) {
        if (!refusesRefight(player, npc)) return null;
        player.sendMessage(DAD_REFIGHT_MESSAGE);
        return false;
      }

      canAttack(attacker, target) {
        if (refusesRefight(attacker, target)) return false;
        // The engine refuses once the other has hit him; this also while Dad is only after them.
        if (target?.getId?.() !== DAD_NPC_ID || !attacker?.isPlayer?.() || !dadIsTaken(attacker, target)) return null;
        attacker.sendMessage(DAD_IS_TAKEN_MESSAGE);
        return false;
      }

      process(character) {
        if (character.isPlayer()) checkAnswer(character.getAsPlayer());
      }

      postLeave(character) {
        if (character.isPlayer()) {
          answers.delete(character.getAsPlayer());
          clearDadArrow(character.getAsPlayer());
          return;
        }
        for (const [player, dad] of [...arrows]) if (dad === character) clearDadArrow(player);
      }
    }
    const { minX, maxX, minY, maxY, z } = TROLL_ARENA;
    return new TrollArena([new Boundary(minX, maxX, minY, maxY, z)]);
  }
  const arena = createArenaArea();

  /**
   * Doors' arena gates ask before opening. Dad speaks up as the entrance opens (ddea51bf t506, eccb0e89 t467,
   * 13e499ba t7426, 6246aaf5 t22021); he won't let anyone out through the north gate who hasn't defeated him.
   */
  function guardArenaGate(request) {
    const { player, objectId } = request;
    if (request.handled || dadDefeated(player)) return;
    if (ARENA_ENTRANCE_IDS.has(objectId) && player.getLocation().getX() < ARENA_ENTRANCE_X) {
      challengeEntrant(player);
      return;
    }
    if (ARENA_EXIT_IDS.has(objectId) && player.getLocation().getY() < ARENA_EXIT_Y) {
      request.handled = true;
      const dad = findDad(player.getLocation());
      if (!dad) return;
      dad.forceChat(DAD_BLOCKS_EXIT_TEXT);
      dad.getCombat().attack(player);
    }
  }

  /**
   * Only his first line: the rest of his challenge is in his Talk-to. Inferred: a player who has not started the quest
   * hears it too, without the varbit; the recordings show stage 10 only.
   */
  function challengeEntrant(player) {
    const dad = findDad(player.getLocation());
    if (!dad) return;
    if (quest.getStage(player) >= STAGE_STARTED) {
      player.setAttribute(DAD_CHALLENGED_ATTRIBUTE, true);
      syncDadChallenged(player);
    }
    startTranscript(api, player, DAD_NPC_ID, PAGE, DAD_ARENA_VARIANT,
      (steps) => steps.filter((step) => step.text === DAD_BLOCKS_EXIT_TEXT), dad);
  }

  /**
   * Dad gives in on the hit that leaves him under 20 hitpoints. His health bar's fill, over the hits, gives ranges:
   * he fights on with 19 or 20 left (ddea51bf t606, eccb0e89 t596) and stops with 19 or 20 (13e499ba t7474), 17 to
   * 20 (6246aaf5 t22137) and 9 to 12 (eccb0e89 t601, ddea51bf t611). On at 20 and stopped at 19 is the only whole
   * number that fits them all.
   */
  const DAD_FIGHTS_ON_AT = 20;
  /** The world cycle each Dad gave in on: other hits landing then, or before his health is back, count for nobody. */
  const gaveInOn = new WeakMap();
  const hasGivenIn = (dad) => World.getProcessCycle() - (gaveInOn.get(dad) ?? -Infinity) <= 1;

  /**
   * Who made him give in, among those who have not beaten him yet: whoever hurt him most, else whose hit it was (a
   * ring of recoil's or Vengeance's damage is credited to nobody), else whom he is fighting.
   */
  function winnerOver(dad, source = null) {
    const combat = dad.getCombat();
    return [combat.getKiller(false), source, combat.getTarget()]
      .find((mobile) => mobile?.isPlayer?.() && mobile.isRegistered() && !dadDefeated(mobile)) ?? null;
  }

  /** After any damage of his: a weapon's, poison's, a recoil's. */
  function dadIsHit({ target, hit }) {
    if (target?.getId?.() !== DAD_NPC_ID || target.isDyingFunction() || hasGivenIn(target)) return;
    if (target.getHitpoints() < DAD_FIGHTS_ON_AT) surrender(target, winnerOver(target, hit.getSource()));
  }

  /**
   * A hit that would kill him outright ends the same way: he keeps his life and the player may pass. Only
   * the transcript's "Prepare to die!" lets the killing blow through.
   */
  function spareDad(event) {
    const { npc } = event;
    if (npc?.getId?.() !== DAD_NPC_ID) return;
    // The killing blow goes through once; a respawned Dad surrenders again.
    if (dadExecutions.delete(npc)) return;
    event.preventDeath = true;
    const player = hasGivenIn(npc) ? null : winnerOver(npc);
    // With nobody to give in to yet, the hit that brought him here follows (dadIsHit).
    npc.setHitpoints(player || hasGivenIn(npc) ? npc.getMaxHitpoints() : 1);
    if (player) surrender(npc, player);
  }

  /**
   * He stops. Without a `player` (they logged out, or have beaten him before) nobody wins; one who died on that tick
   * wins, but is not shown his talk.
   */
  function surrender(npc, player) {
    gaveInOn.set(npc, World.getProcessCycle());
    endDadFight(npc, player);
    // Hits still in flight this tick retaliate and pick the fight up again; end it once more after them.
    // His health comes back then too, so the last hit's bar shows what it left him.
    TaskManager.submit(new CountdownTask(npc, 1, () => {
      endDadFight(npc, player);
      if (npc.getHitpoints() > 0) npc.setHitpoints(npc.getMaxHitpoints());
    }));
    if (!player) return;
    clearDadArrow(player);
    if (quest.getStage(player) >= STAGE_STARTED && !dadDefeated(player)) quest.setStage(player, STAGE_DAD_KILLED);
    syncDadFight(player);
    if (player.getHitpoints() > 0) startTranscript(api, player, DAD_NPC_ID, PAGE, DAD_DEFEATED_VARIANT, undefined, npc);
  }

  function endDadFight(dad, player) {
    dad.getCombat().reset();
    dad.getCombat().clearDamageMap();
    if (player?.getCombat().getTarget() === dad) player.getCombat().reset();
  }

  /** Killing Dad after he surrendered turns the arena's spectators on the player. */
  function deliverFatalBlow(player) {
    const dad = findDad(player.getLocation());
    if (!dad) return;
    dadExecutions.add(dad);
    dad.setHitpoints(0);
    for (const npc of World.getNpcsNear(player.getLocation(), ARENA_SEARCH_RADIUS, null)) {
      if (ARENA_SPECTATOR_IDS.has(npc.getId()) && npc.getHitpoints() > 0) npc.getCombat().attack(player);
    }
  }

  /** Taking up the challenge in his talk: he comes, on that tick. */
  function acceptByTalk(player) {
    const dad = findDad(player.getLocation());
    const taken = dad && dadIsTaken(player, dad);
    if (!taken) acceptChallenge(player);
    player.getPacketSender().sendInterfaceRemoval(); // first, as in continueAnswer
    if (taken) player.sendMessage(DAD_IS_TAKEN_MESSAGE);
    else startDadFight(player, dad, false);
  }

  /** Which transcript variant each speaker plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (DENULTH_NPC_IDS.has(npcId)) {
      if (stage === 0) return { page: "Troll Stronghold", variant: "getting-started-talking-to-denulth" }; // also on the Death Plateau page
      if (stage < STAGE_STARTED) return "getting-started-talking-to-denulth-after-starting-the-quest";
      if (stage >= STAGE_COMPLETE) {
        return { page: "Denulth", variant: "standard-dialogue-after-completing-troll-stronghold" };
      }
      if (stage < STAGE_GODRIC_FREED) {
        return "entering-the-prison-talking-to-denulth-again-before-freeing-the-prisoners";
      }
      return "after-freeing-the-prisoners-talking-to-denulth";
    }
    if (npcId === TENZING_NPC_ID) return "getting-started-talking-to-tenzig";
    if (npcId === DUNSTAN_NPC_ID) {
      // Post-quest Dunstan's own page carries the 1,000-coin Law talisman reclaim.
      if (stage >= STAGE_COMPLETE) return null;
      if (stage >= STAGE_GODRIC_FREED) return "after-freeing-the-prisoners-talking-to-dunstan";
      return "getting-started-talking-to-dunstan";
    }
    // Dad's Talk-to (talkToDad) and the arena gate pick his pages themselves.
    if (npcId === DAD_NPC_ID) return null;
    if (TWIG_NPC_IDS.has(npcId)) return TWIG_KEY_VARIANT;
    if (BERRY_NPC_IDS.has(npcId)) return BERRY_KEY_VARIANT;
    return null;
  }

  /** An iron bar and climbing boots into spiked boots, in place (setId keeps the boots' meta). */
  function spikeClimbingBoots(player) {
    const inventory = player.getInventory();
    inventory.deleteNumber(IRON_BAR_ITEM_ID, 1);
    const boots = inventory.getItems?.().find((item) => item?.getId() === CLIMBING_BOOTS_ITEM_ID);
    if (boots) boots.setId(SPIKED_BOOTS_ITEM_ID);
    else { inventory.deleteNumber(CLIMBING_BOOTS_ITEM_ID, 1); inventory.adds(SPIKED_BOOTS_ITEM_ID, 1); }
    inventory.refreshItems?.();
    player.sendMessage("You give Dunstan an iron bar and the climbing boots.");
    player.sendMessage("Dunstan has given you the spiked boots.");
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npc, npcId, text }) {
    const value = String(text).toLowerCase();
    const has = (itemId, amount = 1) => held(player, itemId, amount);
    // Fight Arena and Fairytale I ask this too, about the combat level alone; Denulth's also asks about the skills.
    if (value.includes("combat level is lower than 50")) {
      return lacksCombat(player) || (DENULTH_NPC_IDS.has(npcId) && lacksAgility(player));
    }
    // Post-quest Dunstan's own page: the 1,000-coin Law talisman reclaim.
    if (value.includes("less than five law talismans")) {
      const banked = (player.getBanks?.() ?? []).reduce(
        (total, bank) => total + (bank?.getAmount?.(ItemIdentifiers.LAW_TALISMAN) ?? 0), 0);
      return player.getInventory().getAmount(ItemIdentifiers.LAW_TALISMAN) + banked < 5;
    }
    if (npcId === DUNSTAN_NPC_ID && value.includes("does not have enough coins")) {
      return !has(COINS_ITEM_ID, LAW_TALISMAN_PRICE);
    }
    if (npcId === DUNSTAN_NPC_ID && value.includes("does not have enough inventory space")) {
      return player.getInventory().isFull();
    }
    if (value.includes("has 12 gp")) return has(COINS_ITEM_ID, 12);
    if (value.includes("does not have enough money")) return !has(COINS_ITEM_ID, 12);
    // Dunstan's spikes: the page's one branch is the refusal, so the hand-over happens as the
    // condition is answered (an iron bar and climbing boots become spiked boots, as the Death
    // Plateau page does on its hand-over box; its lines are sent as messages here).
    if (npcId === DUNSTAN_NPC_ID && value.includes("doesn't have an iron bar in their inventory")) {
      if (!has(IRON_BAR_ITEM_ID) || !has(CLIMBING_BOOTS_ITEM_ID)) return true;
      spikeClimbingBoots(player);
      return false;
    }
    if (value.includes("does not have level 15 agility")) return agilityLevel(player) < 15;
    if (value.includes("does not have the climbing boots equipped")) {
      return agilityLevel(player) >= 15 && !has(CLIMBING_BOOTS_ITEM_ID) && !has(SPIKED_BOOTS_ITEM_ID);
    }
    if (value.includes("succeeds in climbing up the rocks")) return agilityLevel(player) >= 15;
    if (value.includes("slips whilst climbing up the rocks")) return agilityLevel(player) < 15;
    if (value.includes("attempts to attack dad again")) return true;
    if (value.includes("attempts to talk to dad")) return true;
    if (value.includes("chooses to pickpocket twig") || value.includes("chooses to pickpocket berry")) {
      return true;
    }
    if (value.includes("succeeds in pickpocketing twig") || value.includes("succeeds in pickpocketing berry")) {
      const attempt = guardAttempts.get(player);
      return guardAttemptMatches(attempt, player, npc, npcId) && attempt.success;
    }
    if (value.includes("fails to pickpocket twig") || value.includes("fails to pickpocket berry")) {
      const attempt = guardAttempts.get(player);
      return guardAttemptMatches(attempt, player, npc, npcId) && !attempt.success;
    }
    if (value.includes("pickpockets twig again") || value.includes("pickpockets berry again")) {
      return false;
    }
    if (value.includes("attempts to open the door without a key")) {
      return !has(PRISON_KEY_ITEM_ID) && !hasBothCellKeys(player) && !godricFreed(player) && !eadgarFreed(player);
    }
    if (value.includes("uses cell key 1 or 2 on either of the doors")) {
      return false; // wrong-key attempts are answered by the door itself
    }
    if (value.includes("opens eadgar's cell with cell key 2")) {
      return npcId === EADGAR_NPC_ID && eadgarFreed(player);
    }
    if (value.includes("opens godric's cell with cell key 1")) {
      return npcId === GODRIC_NPC_ID && godricFreed(player);
    }
    return null;
  }

  /** Wiki: 15 Agility for the climb, "not required to start"; the transcript warns below it and below combat level 50. */
  const CLIMB_AGILITY_LEVEL = 15;
  const RECOMMENDED_COMBAT_LEVEL = 50;
  const START_WARNING_MESSAGE_ID = "usObIw";
  const lacksAgility = (player) => player.getSkillManager().getMaxLevel(Skill.AGILITY) < CLIMB_AGILITY_LEVEL;
  const lacksCombat = (player) => player.getSkillManager().getCombatLevel() < RECOMMENDED_COMBAT_LEVEL;

  /** The transcript has only the text for lacking both. The one for the skills, and the box, are Rag and Bone Man II's (docs/quests/troll-stronghold). */
  function startWarning(player) {
    const level = `lower than the recommended level of ${RECOMMENDED_COMBAT_LEVEL}.`;
    if (!lacksAgility(player)) return `Before starting this quest, be aware that your combat level is ${level}`;
    return "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it."
      + (lacksCombat(player) ? ` Your combat level is also ${level}` : "");
  }

  function deathPlateauComplete(player) {
    const request = { player, key: "death_plateau", complete: undefined };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** "Yes." says what is missing; the quest itself starts two lines on (startOnPromise). */
  function handleStartHook({ player, npcId, hook }) {
    if (!DENULTH_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    if (!deathPlateauComplete(player)) player.sendMessage("You must complete Death Plateau to start this quest.");
  }

  /** The quest starts as the player says "I'll get Godric back!" (all four recordings, docs/quests/troll-stronghold). */
  function startOnPromise(request) {
    const { player, npcId, step } = request;
    if (!DENULTH_NPC_IDS.has(npcId) || step?.player !== START_LINE) return;
    request.before = () => {
      if (quest.getStage(player) >= STAGE_STARTED || !deathPlateauComplete(player)) return;
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, quest.name));
    };
  }

  /**
   * Wiki (Troll general drops): the prison key drops "only before completion of the
   * Troll Stronghold quest if the player doesn't have one". Once the prison door is
   * unlocked it needs no key, so it is not needed either.
   */
  function owesPrisonKey(player) {
    const stage = quest.getStage(player);
    return stage >= STAGE_DAD_KILLED && stage < STAGE_COMPLETE
      && !prisonDoorUnlocked(player) && !held(player, PRISON_KEY_ITEM_ID);
  }

  /** The general's table always lists the key; it stays off the floor for anyone not owed one. */
  function withholdPrisonKey({ player, npcId, context }) {
    if (!TROLL_GENERAL_NPC_IDS.has(npcId) || !context) return;
    if (!player || !owesPrisonKey(player)) context.handledItemIds.add(PRISON_KEY_ITEM_ID);
  }

  /** Dad's death opens the stronghold. */
  function handleNpcDeath({ killer, npcId }) {
    if (!killer) return;
    const stage = quest.getStage(killer);
    if (npcId === DAD_NPC_ID && stage >= STAGE_STARTED) {
      if (stage < STAGE_DAD_KILLED) quest.setStage(killer, STAGE_DAD_KILLED);
      return;
    }
  }

  /** The pages Denulth and Dunstan talk from once the quest is complete; Tenzing has his before it as well. */
  const PAGES_AFTER_THE_QUEST = new Set(["Denulth", "Dunstan"]);
  const TENZING_PAGE = "Tenzing";

  /** The recorded chat head of a line in this quest's talks and in those after it; a line no public recording shows keeps the default. */
  function setRecordedHead(request) {
    const { player, step, definition } = request;
    const page = request.playing?.page;
    if (page !== PAGE && page !== TENZING_PAGE && !(PAGES_AFTER_THE_QUEST.has(page) && quest.isComplete(player))) return;
    const speaker = typeof step.player === "string" ? "player" : step.speaker ?? definition?.getName();
    const head = CHATHEADS[speaker]?.[step.player ?? step.npc ?? step.text];
    if (head !== undefined) request.expression = head;
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (stepId === START_WARNING_MESSAGE_ID) {
      event.text = startWarning(player);
      event.box = { statement: true };
      return;
    }
    if (npcId === DUNSTAN_NPC_ID && stepId === BUY_LAW_TALISMAN_ACTION_ID) {
      if (quest.getStage(player) < STAGE_COMPLETE) return;
      if (!held(player, COINS_ITEM_ID, LAW_TALISMAN_PRICE)) return;
      if (player.getInventory().isFull()) {
        player.getInventory().full();
        return;
      }
      const inventory = player.getInventory();
      const talismansBefore = inventory.getAmount(ItemIdentifiers.LAW_TALISMAN);
      inventory.adds(ItemIdentifiers.LAW_TALISMAN, 1);
      if (inventory.getAmount(ItemIdentifiers.LAW_TALISMAN) <= talismansBefore) {
        inventory.full();
        return;
      }
      inventory.deleteNumber(COINS_ITEM_ID, LAW_TALISMAN_PRICE);
      return;
    }
    if (npcId === DUNSTAN_NPC_ID && stepId === COMPLETE_ACTION_ID) {
      if (quest.getStage(player) >= STAGE_GODRIC_FREED && !quest.isComplete(player)) {
        quest.complete(player);
      }
      return;
    }
    if (npcId === DAD_NPC_ID && stepId === DAD_ACCEPTED_BY_ATTACK_ACTION_ID) {
      continueAnswer(player);
      return;
    }
    if (npcId === DAD_NPC_ID && stepId === DAD_ACCEPT_ACTION_ID) {
      acceptByTalk(player);
      return;
    }
    if (npcId === DAD_NPC_ID && stepId === DAD_FATAL_BLOW_ACTION_ID) {
      deliverFatalBlow(player);
      return;
    }
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    syncStrongholdEntered(player);
    syncDadChallenged(player);
    syncDadFight(player);
    syncFreedHelperState(player);
  }

  // The 3 November 2026 update's quest XP (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion; held back for a completion not played through (experience: false).
  const COMPLETION_XP = [[api.core.Skill.AGILITY, 2000, "Agility"]];
  function grantCompletionXp(player, _quest, options = {}) {
    if (options.experience === false) return;
    for (const [skill, amount] of COMPLETION_XP) player.getSkillManager().addExperiences(skill, amount);
  }

  function rewardOnCompletion(player, completed, options) {
    grantReward(player, completed, options);
    grantCompletionXp(player, completed, options);
  }

  quest = registerQuest(api, {
    key: "troll_stronghold",
    name: "Troll Stronghold",
    varpId: VARP_TROLL_STRONGHOLD,
    varpValue: questVarpValue,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: COMPLETION_XP.map(([skill, amount, label]) => ({ skillId: skill.getIndex(), amount, label })),
    rewardItemId: ItemIdentifiers.LAW_TALISMAN,
    // The jingle, model and lines of the four public recordings (docs/quests/troll-stronghold/README.md).
    // Open: on that tick live also silences the area's music (song 147); the shared jingle code sends the area's track again.
    rewardItemLabel: "A Law Talisman",
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: rewardOnCompletion,
  });

  api.persistAttribute(GODRIC_FREED_ATTRIBUTE);
  api.persistAttribute(EADGAR_FREED_ATTRIBUTE);
  api.persistAttribute(PRISON_DOOR_ATTRIBUTE, false);
  api.persistAttribute(STRONGHOLD_ENTERED_ATTRIBUTE, false);
  api.persistAttribute(DAD_CHALLENGED_ATTRIBUTE, false);
  api.persistAttribute(DAD_ACCEPTED_ATTRIBUTE, false);
  api.persistAttribute(PRISON_EXIT_ATTRIBUTE, false);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("Dad", { "Talk-to": talkToDad });
  api.onNpcAttackOption(attackDad);
  api.registerArea(arena);
  api.onNpcBeforeDeath(spareDad);
  api.onCustomEvent("combat:damage-applied", dadIsHit);
  api.onCombatHitResolved(renewDadArrow);
  api.onNpcInteraction("Twig", { Pickpocket: pickpocketTwig });
  api.onNpcInteraction("Berry", { Pickpocket: pickpocketBerry });
  api.onNpcBeforeDeath(noteGuardKiller);
  api.onNpcDeathAnimation(dropGuardKey);
  api.onCustomEvent("npc-drops:context", withholdGuardKey);
  api.onNpcsInteraction(["Godric", "Eadgar"], { "Talk-to": talkToPrisoner });
  api.onObjectInteraction("Cell Door", { Unlock: unlockCellDoor });
  api.onObjectInteraction("Cave Entrance", { Enter: enterCave });
  api.onObjectInteraction("Cave Exit", { Exit: exitCave });
  api.onObjectInteraction("Stronghold", { Enter: enterStronghold });
  api.onObjectInteraction("Exit", { Use: exitStronghold, Leave: exitStronghold, Open: leavePrison });
  api.onObjectInteraction("Secret Door", { Open: enterSecretDoor });
  api.onObjectInteraction("Prison Door", { Unlock: unlockPrisonDoor });
  api.onCustomEvent("door:toggle", guardArenaGate);
  api.onCustomEvent("npc-drops:context", withholdPrisonKey);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", startOnPromise);
  api.onCustomEvent("npc-dialogue:line", wakePickpocketGuard);
  api.onCustomEvent("npc-dialogue:line", setRecordedHead);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(sendPrisonExitState);
  api.onPlayerLogin(handleLogin);
};
