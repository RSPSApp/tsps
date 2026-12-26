/**
 * The Fremennik Trials: Warrior unit. Thorvald the Warrior's trial: the battleground under his
 * hut and Koschei the deathless (see State.FremennikTrials.js for the shared context).
 *
 * Live (rsprox 1002236 rev 242 t8254-9696; 1001646 rev 241 t2279-2722):
 *
 * - Accepting ("Yes") only ends Thorvald's talk: no NPC, no varp, no message (1002236 t8381).
 * - viking_warrior_ladder (4187) op2 Climb-down: seq 828 and the move to 2671,10098,2 on the
 *   same tick (t8388), then "Explore this battleground and find your foe..." 3 ticks later
 *   (t8391). Dropping in the arena: "You cannot drop items in this area." (1001646 t2291).
 * - Koschei comes 24-65 ticks after the player enters, walking or not (242: 24, t8388 -> t8412;
 *   241: 52; 243: 55, 1002313 t4728 -> t4783; 243: 65, 922958 t5136 -> t5201), on a free tile next to the player, facing south,
 *   with a random overhead, smokepuff 86 and area sound 1930 (range 10) on his tile, varbit
 *   current_hint_arrow 14192 = 7 and a hint arrow on him. He attacks first (t8415).
 * - One NPC through four forms: at 0 HP, next tick seq sanctuary 1057 and the transformation
 *   to the next id (3898/3899/3900, healed to 50/70/255), the player busy (varbit 12393); the
 *   tick after, the new form's chat line (t8443-8444, t8542-8543, t8794-8795). Form 4 with
 *   prayer: the long line and prayer set to 0 that tick; without prayer (1001646 t2582) only the
 *   line's first sentence. On continue: busy 0, an overhead, and he fights on (t8449-8450).
 * - Form 4 hits every tick for 0-1. The hit that would take the player below 1 HP lands with
 *   no hitsplat; that tick the trial passes (varp 347 +1) and the player is busy (t9635); +2
 *   seq viking_drop_to_knee 1331 (t9637); +6 "Oh dear you are...", the move to 2667,3692,1,
 *   Koschei gone, the hint arrow reset (t9641); +11 "...still alive somehow?" and
 *   "Congratulations! You have passed the warrior's trial!", HP and prayer restored, seq 1332
 *   and Thorvald's talk (head anim chatlaugh2 606) (t9646; 1001646 t2692-2703 the same).
 * - The balcony's viking_warrior_ladder_down (4189) Climb-down: seq 828, the move to
 *   2666,3694,0 a tick later (t9695-9696), closing the talk. A click while busy does nothing.
 *
 * Wiki only (no capture): the armour/weapon refusal (data YSTKi0) and what counts; deaths in
 * forms 1-3 are safe; killing form 4 gives the Fremennik blade (data -dImPE); the 10-minute
 * timeout in forms 3/4 (data ppj2xU); prayer kept at 0 through form 4. Ours: see the notes
 * at each constant and docs/fremennik-trials.md.
 */
const { shutRemoteSupplies } = require("../../interface/RemoteSupplies");
const { died, taken } = require("../../world/Landing");
const { away, forced } = require("./Talk.FremennikTrials");

module.exports = function attachFremennikTrialsWarrior(api, ctx) {
  const { Location, Animation, Graphic, Area, Boundary, Equipment, CacheDefinitions, NpcIdentifiers, ObjectIdentifiers, Skill } = api.core;
  const { loadTranscripts } = require("../QuestRuntime");
  const { holdSceneClicks } = require("../QuestScenes");
  const { formatPlayerText } = require("../../npcs/NpcDialogues.plugin.js");
  const RunePouch = require("../../items/runepouch/Common.RunePouch");
  const { T, NPC, I } = ctx;

  const THORVALD = NPC.THORVALD;
  /** viking_thorvald 3896: the head on the post-fight talk (1002236 t9646). */
  const THORVALD_ID = NpcIdentifiers.THORVALD_THE_WARRIOR;
  /** viking_enemy1..4 (3897-3900): one NPC that transforms through them. */
  const FORMS = [
    NpcIdentifiers.KOSCHEI_THE_DEATHLESS,
    NpcIdentifiers.KOSCHEI_THE_DEATHLESS_2,
    NpcIdentifiers.KOSCHEI_THE_DEATHLESS_3,
    NpcIdentifiers.KOSCHEI_THE_DEATHLESS_4,
  ];
  const KOSCHEI = new Set(FORMS);
  const LAST_FORM = FORMS.length;

  /** viking_warrior_ladder 4187 (Thorvald's hut): op2 Climb-down into the arena. */
  const LADDER_HUT = ObjectIdentifiers.LADDER_37;
  const OP_CLIMB_DOWN = 2;
  /** viking_warrior_ladder_up 4188 (the arena): Climb-up. */
  const LADDER_ARENA = ObjectIdentifiers.LADDER_38;
  /** viking_warrior_ladder_down 4189 (the balcony): Climb-down. */
  const LADDER_BALCONY = ObjectIdentifiers.LADDER_39;

  const ARENA_ENTRY = [2671, 10098, 2];
  /** Thorvald's balcony, where the pass lands (1002236 t9641). */
  const BALCONY = [2667, 3692, 1];
  /** Below the balcony ladder (1002236 t9696, 1001646 t2722). */
  const HUT = [2666, 3694, 0];
  /**
   * The arena: every tile reachable from the entry (2642-2672, 10065-10099 on plane 2, from the
   * cache's collision), with a tile of margin.
   */
  const ARENA = { minX: 2641, maxX: 2673, minY: 10064, maxY: 10100, z: 2 };

  const SEQ_LADDER = 828; // human_reachforladder
  const SEQ_TRANSFORM = 1057; // sanctuary
  const SEQ_KNEEL = 1331; // viking_drop_to_knee
  const SEQ_STAND = 1332; // viking_drop_to_knee's rise
  const GFX_SMOKEPUFF = 86; // smokepuff map_anim
  const SOUND_SMOKEPUFF = 1930;
  const SOUND_RANGE = 10;
  const HINT_VARBIT = 14192; // current_hint_arrow
  const HINT_NPC = 7;
  const BUSY_VARBIT = 12393;
  const CHATNEU2 = 589;
  const CHATLAUGH2 = 606;

  /**
   * Ticks in the arena before Koschei comes, walking or not: 24 (1002236 t8388 -> t8412), 48 (rsprox
   * 243/923876 t3462 -> t3510), 52 (1001646 t2279 -> t2331), 55 (1002313 t4728 -> t4783, the player
   * walking the whole time), 62 (242/920001 t3566 -> t3628) and 65 (243/922958 t5136 -> t5201, the
   * player standing still). Ours: any tick in that range.
   */
  const SPAWN_AFTER_MIN = 24;
  const SPAWN_AFTER_MAX = 65;
  /**
   * Ticks after he appears that he starts his attack. Live's first slash shows 3 ticks after the spawn
   * (1002236 t8412 -> t8415); the engine swings on the combat tick after the attack starts.
   */
  const FIRST_ATTACK_TICKS = 2;
  /** Form change: transform the tick after 0 HP, the chat line the tick after that. */
  const TRANSFORM_TICKS = 1;
  const LINE_TICKS = 2;
  /** The pass, from the tick of the hit (1002236 t9635/9637/9641/9646). */
  const PASS_KNEEL = 2;
  const PASS_MOVE = 6;
  const PASS_END = 11;
  /** Balcony ladder: the move a tick after the climb animation (t9695 -> t9696). */
  const BALCONY_MOVE_TICKS = 1;
  /** "Explore this battleground..." 3 ticks after the move (t8388 -> t8391). */
  const ENTRY_MESSAGE_TICKS = 3;
  /**
   * Wiki: 10 minutes in his third form and he leaves (data ppj2xU). Not the fourth: 1002313 fought
   * form 4 for 1409 ticks (t5138 -> t6547) with no timeout.
   */
  const TIMEOUT_TICKS = 1000;
  const TIMEOUT_FORM = 3;
  /**
   * Form 4 drains prayer (data 8Ne7ZC "quickly depletes"); restores still work. Wiki (The Fremennik
   * Trials): "in intervals of 1-2 every second", so 1 point a tick (1.7 a second). Recorded difference:
   * 1002313 t5151-5188 drained faster from high points (36, 32, 29, 26, 23, 21 ...), with Protect from
   * Melee on.
   */
  const PRAYER_DRAIN_PER_TICK = 1;

  const MSG_NO_DROP = "You cannot drop items in this area."; // 1001646 t2291
  /** Ours: the standard death line for the Wiki's safe death in forms 1-3 (no capture). */
  const MSG_SAFE_DEATH = "Oh dear, you are dead!";

  const V_OFFER = "the-council-members-thorvald-the-warrior";
  const V_AGAIN = "the-council-members-thorvald-the-warrior-talking-to-thorvald-again";
  const V_DONE = "the-council-members-peer-the-seer-after-defeating-koschei-talking-to-thorvald";
  const V_DOWN_AGAIN = "the-council-members-peer-the-seer-after-defeating-koschei-attempting-to-climb-down-the-stairs-again";
  const V_ENTER = "the-council-members-peer-the-seer-entering-the-arena";
  const V_FIGHT = "the-council-members-peer-the-seer-during-the-fight";
  const V_RANDOM = "the-council-members-peer-the-seer-koschei-s-random-dialogue";
  /** The new form's chat line: form 2, 3, 4 (variant, condition step id). */
  const FORM_LINES = {
    2: ["the-council-members-peer-the-seer-during-the-fight-second-phase", "h5yzdR"],
    3: ["the-council-members-peer-the-seer-during-the-fight-third-phase", "mY4kck"],
    4: ["the-council-members-peer-the-seer-during-the-fight-fourth-phase", "Liuu-2"],
  };
  const V_FOURTH = FORM_LINES[4][0];
  /** A raw sardine used on him while his trial runs, after his joke about five of them (Wiki transcript). */
  const STEP_SARDINE = "57ztwd";
  const STEP_REFUSE = "YSTKi0";
  const STEP_ENTERED = "U98HqS";
  const STEP_TIMEOUT_A = "MeGDzT";
  const STEP_TIMEOUT_B = "pUIxg9";
  const STEP_OH_DEAR = "ibN1vU";
  const STEP_STILL_ALIVE = "vFYLg2";
  const STEP_KILLED = "WSyuYN";
  const STEP_BLADE = "6Tdk9I";
  const STEP_PASSED_TALK = "WzpjVF";
  const STEP_PASSED_MESSAGE = "KVGiuL";

  /**
   * What the battleground refuses (Wiki "The Fremennik Trials", Thorvald: "You cannot use any
   * weapons, armour, fletching materials (such as logs/arrowtips), or bring runes"; "you can use
   * food, Prayer, god books, and jewellery"; boots of lightness and H.A.M. clothing are allowed):
   * worn or carried, anything the cache gives a worn slot other than the amulet and ring slots,
   * except god books, boots of lightness and H.A.M. pieces; and, carried, runes and fletching
   * materials, a looting bag whatever is in it, shop packs, clue scrolls ("count as armour") and a
   * rune pouch with runes in it. Ours: the name patterns below stand in for the Wiki's item classes.
   */
  const JEWELLERY_SLOTS = new Set([Equipment.AMULET_SLOT, Equipment.RING_SLOT]);
  // A combat bracelet (hands slot) is jewellery too: 1002313 t4724 went in wearing one.
  const ALLOWED_WEARABLE = [/bracelet/i, /^(holy|unholy|damaged) book/i, /^book of (balance|law|war|darkness)/i, /^boots of lightness/i, /^ham (hood|shirt|robe|cloak|logo|gloves|boots)/i];
  const RUNE = /\brunes?$/i;
  const REFUSED_CONTAINERS = [/^looting bag$/i, /\bpack$/i, /^clue scroll/i];
  const FLETCHING = [/\blogs$/i, /arrowtips$/i, /^arrow shaft$/i, /^headless arrow$/i, /bolt tips$/i, /\(unf\)$/i, /\(u\)$/i];

  /**
   * player -> { npc, form, still (ticks in the arena), threshold, formTicks, transforming (Koschei is between two forms),
   * held (the player is, by the change or the pass), chat (that scene's), lineShown, passing,
   * place (the pass: the teleport serial of where it goes on) }.
   */
  const fights = new WeakMap();
  /** Koschei -> his player. */
  const owners = new WeakMap();

  // --- Data --------------------------------------------------------------------------------------

  function variantSteps(variant) {
    return loadTranscripts(api)?.[ctx.PAGE]?.variants?.[variant] ?? [];
  }

  /** The inner steps of condition `id` in `variant`. */
  function conditionSteps(variant, id) {
    return ctx.stepsById(id)(variantSteps(variant))[0]?.steps ?? [];
  }

  /** A message step's text, by id (the data's words, not ours). */
  function stepText(variant, id) {
    return ctx.stepsById(id)(variantSteps(variant))[0]?.text ?? null;
  }

  function say(player, variant, id) {
    const text = stepText(variant, id);
    if (text) player.sendMessage(text);
  }

  /** Koschei's random overheads (data V_RANDOM, presentation overhead). */
  function randomOverhead(player) {
    const lines = (variantSteps(V_RANDOM)[0]?.options ?? []).map((option) => option.steps?.[0]?.text).filter(Boolean);
    if (!lines.length) return null;
    return formatPlayerText(lines[Math.floor(Math.random() * lines.length)], player);
  }

  // --- Helpers -----------------------------------------------------------------------------------

  const inArena = (player) => ctx.inBox(player, ARENA.minX, ARENA.maxX, ARENA.minY, ARENA.maxY, ARENA.z);
  const alive = (npc) => npc?.isRegistered?.() === true;
  const at = ([x, y, z]) => new Location(x, y, z);

  function itemName(id) {
    return String(CacheDefinitions.getItem(id)?.name ?? "");
  }

  function forbiddenWearable(id) {
    const wearPos = CacheDefinitions.getItem(id)?.wearPos;
    if (!Number.isInteger(wearPos) || wearPos < 0 || JEWELLERY_SLOTS.has(wearPos)) return false;
    const name = itemName(id);
    return !ALLOWED_WEARABLE.some((pattern) => pattern.test(name));
  }

  function forbiddenCarried(id) {
    if (forbiddenWearable(id)) return true;
    const name = itemName(id);
    return [RUNE, ...FLETCHING, ...REFUSED_CONTAINERS].some((pattern) => pattern.test(name));
  }

  /** What the ladder refuses, worn or carried (see the patterns above). */
  function hasForbiddenItems(player) {
    const ids = (container) => (container.getValidItems?.() ?? []).map((item) => item.getId());
    return ids(player.getEquipment()).some(forbiddenWearable) || ids(player.getInventory()).some(forbiddenCarried)
      || (RunePouch.findPouch(player) !== null && !RunePouch.isEmpty(player));
  }

  function lock(player) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    player.getMovementQueue().reset().setBlockMovement(true);
    player.getCombat().reset();
  }

  /** A death or a teleport under way holds the player itself, and lets go itself. A forced move does not. */
  function unlock(player) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    if (died(player) || player.isTeleportingReturn()) return;
    player.getMovementQueue().reset().setBlockMovement(false);
    player.setUntargetable(false);
  }

  /** Whether the pass still has the player: nothing has moved them but the pass itself, and no death or teleport has them. */
  function inPass(player, state) {
    return state?.passing === true && state.place === player.getTeleportSerial() && !died(player) && !player.isTeleportingReturn()
      && !forced(player);
  }

  /** Koschei's change or the pass, on the spot: the player is busy, and no click does anything. */
  function inScene(player) {
    const state = fights.get(player);
    if (state?.held !== true) return false;
    return state.passing ? inPass(player, state) : inArena(player) && !away(player);
  }

  function setHint(player, npc) {
    const sender = player.getPacketSender();
    sender.sendVarbit(HINT_VARBIT, npc ? HINT_NPC : 0);
    if (npc) sender.sendEntityHint(npc);
    else sender.clearHintArrow();
  }

  function restore(player) {
    const skills = player.getSkillManager();
    for (const s of [Skill.HITPOINTS, Skill.PRAYER]) skills.setCurrentLevel(s, skills.getMaxLevel(s), true);
  }

  /**
   * Runs `fn` after `ticks` if the fight still has its player. In the fight itself a forced move only puts it off
   * to the tick after its landing: on that tick the player is still being placed, and an attack on them is dropped.
   */
  function laterInFight(player, state, ticks, fn) {
    ctx.later(player, ticks, () => {
      if (fights.get(player) !== state) return;
      if (state.passing) {
        if (inPass(player, state)) fn();
      } else if (inArena(player) && !taken(player)) {
        if (forced(player) || player.isNeedsPlacement()) laterInFight(player, state, 1, fn);
        else fn();
      }
    });
  }

  function newFight(player) {
    const state = {
      npc: null, form: 0, still: 0,
      threshold: SPAWN_AFTER_MIN + Math.floor(Math.random() * (SPAWN_AFTER_MAX - SPAWN_AFTER_MIN + 1)),
      formTicks: 0, transforming: false, held: false, chat: null, lineShown: false, passing: false, place: null,
      longLine: false,
    };
    fights.set(player, state);
    return state;
  }

  function removeKoschei(player, state) {
    if (alive(state.npc)) api.removeNpc(state.npc);
    state.npc = null;
    if (player.isRegistered?.() !== false) setHint(player, null);
  }

  /** Ends the fight: Koschei goes, the player is free; the trial stays started (retryable). */
  function endFight(player) {
    const state = fights.get(player);
    if (!state) return;
    removeKoschei(player, state);
    fights.delete(player);
    // A pass cut short (moved, another chat, a logout) keeps its vote; the player is not left on their knees.
    if (state.held || state.passing) unlock(player);
    state.chat?.close();
    if (state.passing) ctx.stopAnimation(player);
  }

  // --- The ladders -------------------------------------------------------------------------------

  /** Claims the three warrior ladders before the generic Ladders plugin guesses. */
  function claimLadder(request) {
    const { player, objectId, clickType } = request;
    if (objectId === LADDER_HUT && clickType === OP_CLIMB_DOWN) {
      request.handled = true;
      climbIntoArena(player);
    } else if (objectId === LADDER_ARENA) {
      request.handled = true;
      leaveArena(player);
    } else if (objectId === LADDER_BALCONY) {
      request.handled = true;
      climbFromBalcony(player);
    }
  }

  function climbIntoArena(player) {
    const stage = ctx.quest?.getStage(player) ?? 0;
    const state = ctx.trialState(player, T.WARRIOR);
    if (stage >= ctx.STAGE_STARTED && state === 2) {
      ctx.play(player, THORVALD_ID, V_DOWN_AGAIN);
      return;
    }
    // Ours: before accepting the trial the ladder does nothing (no capture, no data line).
    if (stage < ctx.STAGE_STARTED || state !== 1) return;
    if (hasForbiddenItems(player)) {
      // Data YSTKi0 (Wiki only): Thorvald repeats the rule; the player stays.
      ctx.play(player, THORVALD_ID, V_ENTER, () => conditionSteps(V_ENTER, STEP_REFUSE).filter((step) => step.type !== "end"));
      return;
    }
    player.performAnimation(new Animation(SEQ_LADDER));
    player.moveTo(at(ARENA_ENTRY));
    ctx.later(player, ENTRY_MESSAGE_TICKS, () => {
      if (inArena(player) && !away(player)) say(player, V_FIGHT, STEP_ENTERED);
    });
  }

  /** Ours (Wiki: leaving fails the trial, retry later): the fight resets, back below the balcony. */
  function leaveArena(player) {
    const state = fights.get(player);
    if (state?.held) return;
    endFight(player);
    climbToHut(player);
  }

  function climbFromBalcony(player) {
    if (fights.get(player)?.passing) return;
    player.getPacketSender().sendInterfaceRemoval();
    climbToHut(player);
  }

  /** Down the ladder: held for the climb, then in the hut, unless something else moved the player or they died. */
  function climbToHut(player) {
    player.performAnimation(new Animation(SEQ_LADDER));
    player.getMovementQueue().reset().setBlockMovement(true);
    ctx.later(player, BALCONY_MOVE_TICKS, () => ctx.release(player));
    ctx.laterHere(player, BALCONY_MOVE_TICKS, () => player.moveTo(at(HUT)));
  }

  // --- The arena ---------------------------------------------------------------------------------

  class WarriorArena extends Area {
    /** Koschei comes after a wait, drains Prayer and gives up, all by the tick. */
    runsEveryTurnForBots() { return true; }

    process(mobile) {
      if (mobile.isPlayer()) arenaTick(mobile.getAsPlayer());
    }

    postLeave(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      // The pass moves the player out itself; anything else (a teleport, a logout) ends the fight.
      if (!inPass(player, fights.get(player))) endFight(player);
    }
  }

  function arenaTick(player) {
    if (ctx.trialState(player, T.WARRIOR) !== 1 || player.getHitpoints() <= 0) return;
    const state = fights.get(player) ?? newFight(player);
    if (state.passing) return;
    if (state.npc) {
      if (!alive(state.npc)) {
        state.npc = null;
        state.form = 0;
        return;
      }
      fightTick(player, state);
      return;
    }
    if (++state.still >= state.threshold) spawnKoschei(player, state);
  }

  function fightTick(player, state) {
    if (state.transforming) {
      watchChange(player, state);
      return;
    }
    const skills = player.getSkillManager();
    const prayer = skills.getCurrentLevel(Skill.PRAYER);
    if (state.form === LAST_FORM && prayer > 0) {
      skills.setCurrentLevel(Skill.PRAYER, Math.max(0, prayer - PRAYER_DRAIN_PER_TICK), true);
    }
    if (state.form === TIMEOUT_FORM && ++state.formTicks >= TIMEOUT_TICKS) timeout(player, state);
  }

  /** Wiki (data ppj2xU): too long in his third form and he leaves; the fight starts over. */
  function timeout(player, state) {
    say(player, V_FIGHT, STEP_TIMEOUT_A);
    say(player, V_FIGHT, STEP_TIMEOUT_B);
    endFight(player);
  }

  /**
   * Any free tile within 2 of the player, all 24 alike: adjacent in 1002236, 1001646, 1002313 t4783 and 243/922958,
   * 2 tiles away from a standing player in 242/920001 and 243/923876. Uniform is inferred from those six samples only.
   */
  const SPAWN_OFFSETS = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (dx || dy) SPAWN_OFFSETS.push([dx, dy]);
  function spawnTile(player) {
    const here = player.getLocation();
    const area = player.getPrivateArea?.() ?? null;
    const free = SPAWN_OFFSETS
      .map(([dx, dy]) => new Location(here.getX() + dx, here.getY() + dy, here.getZ()))
      .filter((tile) => !api.core.RegionManager.blocked(tile, area));
    return free.length ? free[Math.floor(Math.random() * free.length)] : here.clone();
  }

  function spawnKoschei(player, state) {
    const tile = spawnTile(player);
    const npc = api.spawnNpc({ id: FORMS[0], x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    owners.set(npc, player);
    Object.assign(state, { npc, form: 1, formTicks: 0, still: 0 });
    // He arrives facing south in all three captures, before he turns to attack.
    npc.setPositionToFace(new Location(tile.getX(), tile.getY() - 1, tile.getZ()));
    const line = randomOverhead(player);
    if (line) npc.forceChat(line);
    const sender = player.getPacketSender();
    sender.sendGraphic(new Graphic(GFX_SMOKEPUFF), tile);
    sender.sendAreaSound(SOUND_SMOKEPUFF, tile.getX(), tile.getY(), tile.getZ(), 1, 0, SOUND_RANGE);
    setHint(player, npc);
    laterInFight(player, state, FIRST_ATTACK_TICKS, () => {
      if (alive(npc) && !state.transforming && !state.passing) npc.getCombat().attack(player);
    });
  }

  // --- Forms -------------------------------------------------------------------------------------

  function koscheiBeforeDeath(event) {
    const player = owners.get(event.npc);
    if (!player) return;
    const state = fights.get(player);
    event.preventDeath = true;
    if (!state || state.npc !== event.npc || state.transforming || state.passing) return;
    if (state.form < LAST_FORM) transform(player, state);
    else killedLastForm(player, state);
  }

  function transform(player, state) {
    const { npc } = state;
    Object.assign(state, { transforming: true, lineShown: false });
    npc.getCombat().reset();
    npc.setUntargetable(true);
    if (!ctx.inChat(player) && !forced(player)) hold(player, state);
    laterInFight(player, state, TRANSFORM_TICKS, () => {
      watchChange(player, state);
      state.form++;
      state.formTicks = 0;
      npc.performAnimation(new Animation(SEQ_TRANSFORM));
      npc.setNpcTransformationId(FORMS[state.form - 1]);
      npc.setHitpoints(npc.getMaxHitpoints());
      laterInFight(player, state, LINE_TICKS - TRANSFORM_TICKS, () => {
        losePrayer(player, state);
        if (watchChange(player, state)) formLine(player, state);
        else resume(player, state);
      });
    });
  }

  /**
   * The player is held while he changes and says his line. Ours (no public recording): not over another chat, a level-up's
   * pop-ups with it. That one stays, and he changes behind it all the same, says no line and fights on: nobody can keep him waiting.
   */
  function hold(player, state) {
    state.held = true;
    state.chat = ctx.sceneChat(player);
    player.setUntargetable(true);
    lock(player);
  }

  /** Whether the change still holds the player; they are let go of when another chat or a forced move has them, and he goes on. */
  function watchChange(player, state) {
    if (!state.held) return false;
    if (!state.chat.lost() && !forced(player)) return true;
    letGo(player, state);
    state.chat.close();
    if (state.lineShown) resume(player, state);
    return false;
  }

  function letGo(player, state) {
    state.held = false;
    unlock(player);
  }

  /** As the scene's chat closes or changes. */
  function watchFight(player) {
    const state = fights.get(player);
    if (!state?.held) return;
    if (state.passing) watchPass(player, state);
    else watchChange(player, state);
  }

  /** "...you lose your prayer" and prayer 0 the same tick (1002236 t8795). */
  function losePrayer(player, state) {
    state.longLine = state.form === LAST_FORM && player.getSkillManager().getCurrentLevel(Skill.PRAYER) > 0;
    if (state.longLine) player.getSkillManager().setCurrentLevel(Skill.PRAYER, 0, true);
  }

  function formLine(player, state) {
    const [variant, id] = FORM_LINES[state.form];
    state.lineShown = true;
    state.chat.speak(() => ctx.play(player, FORMS[state.form - 1], variant,
      () => conditionSteps(variant, id).filter((step) => step.type === "line")));
  }

  /** The form line's continue: busy off, an overhead, and he fights on the next tick. */
  function resume(player, state) {
    if (!state.transforming || fights.get(player) !== state) return;
    state.transforming = false;
    state.lineShown = false;
    if (state.held) letGo(player, state);
    const { npc } = state;
    if (!alive(npc)) return;
    npc.setUntargetable(false);
    const line = randomOverhead(player);
    if (line) npc.forceChat(line);
    laterInFight(player, state, 1, () => {
      if (alive(npc) && !state.transforming && !state.passing) npc.getCombat().attack(player);
    });
  }

  /**
   * Wiki (data -dImPE): he vanishes in smoke and the player gets the Fremennik blade. The trial
   * passes either way, so with a full inventory the blade goes on the floor rather than being lost.
   */
  function killedLastForm(player, state) {
    const tile = state.npc.getLocation().clone();
    endFight(player);
    player.getCombat().reset();
    player.getPacketSender().sendGraphic(new Graphic(GFX_SMOKEPUFF), tile);
    ctx.giveReward(player, I.FREMENNIK_BLADE, 1);
    ctx.completeTrial(player, T.WARRIOR);
    say(player, V_FOURTH, STEP_KILLED);
  }

  // --- The pass ----------------------------------------------------------------------------------

  /** Form 4's hit that would leave the player below 1 HP lands with no hitsplat: the pass. */
  function koscheiHitLands(event) {
    const { player, hit } = event;
    const state = fights.get(player);
    if (!state || !hit || hit.getAttacker?.() !== state.npc || !state.npc) return;
    if (state.passing || state.transforming) {
      hit.withoutHitsplat();
      return;
    }
    if (state.form !== LAST_FORM || hit.getTotalDamage() < player.getHitpoints()) return;
    hit.withoutHitsplat();
    pass(player, state);
  }

  /**
   * The vote counts and the two are apart at once. Ours (no public recording): the player kneels once no chat is open, so
   * the last blow's level-up and every pop-up queued behind it can be read first.
   */
  function pass(player, state) {
    state.passing = true;
    state.place = player.getTeleportSerial();
    ctx.completeTrial(player, T.WARRIOR);
    player.getCombat().reset();
    player.setUntargetable(true);
    if (alive(state.npc)) {
      state.npc.getCombat().reset();
      state.npc.setUntargetable(true);
    }
    // Taken away meanwhile (a teleport, a death, any other move), or with another chat on screen once kneeling: the vote
    // stands, the rest of the scene is dropped at once.
    ctx.everyTick(player, () => watchPass(player, state) && (state.held || ctx.inChat(player) || kneel(player, state)));
    if (!ctx.inChat(player)) kneel(player, state);
  }

  function kneel(player, state) {
    state.held = true;
    state.chat = ctx.sceneChat(player);
    lock(player);
    const step = (ticks, fn) => laterInFight(player, state, ticks, () => { if (watchPass(player, state)) fn(); });
    step(PASS_KNEEL, () => player.performAnimation(new Animation(SEQ_KNEEL)));
    step(PASS_MOVE, () => {
      say(player, V_FOURTH, STEP_OH_DEAR);
      player.moveTo(at(BALCONY));
      state.place = player.getTeleportSerial();
      removeKoschei(player, state);
    });
    step(PASS_END, () => finishPass(player, state));
    return true;
  }

  function watchPass(player, state) {
    if (fights.get(player) !== state) return false;
    if (inPass(player, state) && !(state.held && state.chat.lost())) return true;
    endFight(player);
    return false;
  }

  function finishPass(player, state) {
    say(player, V_FOURTH, STEP_STILL_ALIVE);
    say(player, V_DONE, STEP_PASSED_MESSAGE);
    restore(player);
    player.performAnimation(new Animation(SEQ_STAND));
    fights.delete(player);
    unlock(player);
    // The data's WzpjVF lines without its message (sent above, before the talk, as live).
    ctx.play(player, THORVALD_ID, V_DONE, () => passedTalk());
  }

  function passedTalk() {
    return conditionSteps(V_DONE, STEP_PASSED_TALK).filter((step) => step.type !== "message" && step.type !== "end");
  }

  /** Whether the fight, not a death, is what a fall here ends: only in the arena, and on the balcony while the pass lasts. */
  function isFighting(player) {
    const state = fights.get(player);
    if (!state) return false;
    return state.passing ? inPass(player, state) : ctx.trialState(player, T.WARRIOR) === 1 && inArena(player);
  }

  /** The Items Kept on Death screen: a safe area. */
  function deathNotice(notice) {
    if (isFighting(notice.player)) notice.safe = true;
  }

  /** Any other way to 0 HP in the arena. */
  function playerBeforeDeath(event) {
    const { player } = event;
    if (!isFighting(player)) return;
    const state = fights.get(player);
    event.preventDeath = true;
    // Ours (no public recording): the pass leaves 1 HP, as Koschei's own blow would.
    if (state.passing || state.form === LAST_FORM && !state.transforming) player.setHitpoints(Math.max(1, player.getHitpoints()));
    if (state.passing) return;
    if (state.form === LAST_FORM && !state.transforming) {
      pass(player, state);
      return;
    }
    // Wiki: a safe death in forms 1-3, respawning outside the room. Ours: no items lost, HP and
    // prayer back, below the balcony; the trial stays started. "Unsafe" for Hardcore groups and on
    // Hardcore Worlds (Wiki, The Fremennik Trials), so the death is told all the same, with the
    // player healed (they may be saved with it) and still where they died.
    const killer = player.getCombat().getKiller?.(true) ?? null;
    restore(player);
    api.emitCustomEvent("player:died", { player, killer, itemsLost: false, groupDangerous: true, area: player.getArea() });
    endFight(player);
    player.sendMessage(MSG_SAFE_DEATH);
    player.moveTo(at(HUT));
  }

  function dropInArena(event) {
    if (!inArena(event.player)) return;
    event.handled = true;
    event.dropToGround = false;
    event.player.sendMessage(MSG_NO_DROP);
  }

  function handleLogout({ player }) {
    endFight(player);
  }

  // --- Thorvald's talk ---------------------------------------------------------------------------

  /** Thorvald's own trial talks (the Merchant unit's chain answers his chain variants first). */
  function thorvaldVariant(player, stage) {
    if (stage < ctx.STAGE_STARTED) return undefined;
    const state = ctx.trialState(player, T.WARRIOR);
    if (state === 2) return V_DONE;
    return state === 1 ? V_AGAIN : V_OFFER;
  }

  function thorvaldOffer(player) {
    return thorvaldVariant(player, ctx.quest.getStage(player)) ?? V_OFFER;
  }

  function acceptTrial(event, text) {
    const { player, npcId } = event;
    if (!THORVALD.has(npcId) || (text !== "yes" && text !== "yes.")) return;
    if (ctx.trialState(player, T.WARRIOR) === 0) ctx.setTrialState(player, T.WARRIOR, 1);
  }

  function answerCondition({ player, npcId, value }) {
    if (!THORVALD.has(npcId)) return null;
    if (value.includes("does not manage to defeat koschei")) return false;
    if (value.includes("manages to defeat koschei")) return ctx.trialState(player, T.WARRIOR) === 2;
    if (value.includes("does not have any weapons or armour")) return !hasForbiddenItems(player);
    if (value.includes("has any weapons or armour")) return hasForbiddenItems(player);
    if (value.includes("raw sardine on thorvald")) return false;
    if (value.includes("4th form") || value.includes("in 10 minutes") || value.includes("wield the blade")) return false;
    if (value.includes("enters the arena") || value.includes("another player's koschei")) return false;
    if (value.includes("prayer potion") || value.includes("nearly dead") || value.includes("phase")) return false;
    return null;
  }

  /** Wiki (transcript): a raw sardine used on Thorvald while his trial runs. */
  function sardineOnThorvald(event) {
    const { player, itemId } = event;
    const npcId = event.npcId ?? event.target?.getId?.();
    if (itemId !== I.RAW_SARDINE || !THORVALD.has(npcId) || ctx.trialState(player, T.WARRIOR) !== 1) return;
    event.handled = ctx.play(player, npcId, V_AGAIN, () => conditionSteps(V_AGAIN, STEP_SARDINE)) !== false;
  }

  /** Old saves: a done message step that plays still passes the trial (as the old plugin did). */
  function passStep({ player }) {
    ctx.completeTrial(player, T.WARRIOR);
  }

  /** Koschei's form lines and Thorvald's post-fight talk. */
  function shapeLine(event) {
    const { player, npcId, step } = event;
    const state = fights.get(player);
    if (state?.transforming && state.lineShown && KOSCHEI.has(npcId)) {
      // Without prayer to take, form 4 says only the line's first sentence (1001646 t2582).
      if (state.form === LAST_FORM && !state.longLine) {
        const end = String(event.text).indexOf("!");
        if (end > 0) event.text = String(event.text).slice(0, end + 1);
        event.expression = CHATNEU2; // rsprox.com 8178bcaa t2584; the long line's is 590
      }
      event.after = () => resume(player, state);
      return;
    }
    if (THORVALD.has(npcId) && step && step === passedTalk()[0]) event.expression = CHATLAUGH2;
  }

  ctx.variant(THORVALD, thorvaldVariant);
  ctx.offer(THORVALD, thorvaldOffer);
  ctx.choice(acceptTrial);
  ctx.condition(answerCondition);
  ctx.action(STEP_PASSED_MESSAGE, passStep);
  ctx.action(STEP_KILLED, passStep);
  ctx.action(STEP_BLADE, passStep);
  ctx.line(shapeLine);
  api.registerArea(new WarriorArena([new Boundary(ARENA.minX, ARENA.maxX, ARENA.minY, ARENA.maxY, ARENA.z)]));
  api.onCustomEvent("ladders:climb", claimLadder);
  api.onItemOnNpc(sardineOnThorvald);
  api.onNpcBeforeDeath(koscheiBeforeDeath);
  api.onPlayerHitModify(koscheiHitLands);
  api.onPlayerBeforeDeath(playerBeforeDeath);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onItemDropPolicy(dropInArena);
  shutRemoteSupplies(api, inArena); // Thorvald's rule at the ladder holds below it
  holdSceneClicks(api, inScene, endFight);
  ctx.watchScene(inScene, watchFight);
  api.onPlayerLogout(handleLogout);
};
