"use strict";

/**
 * Wave 12: Sol Heredit.
 *
 * Wiki (Sol Heredit; "Fortis Colosseum/Strategies", Sol Heredit):
 * - Phases at 1350, 1125, 750, 375 and 150 HP, each announced. A transition marks 6 tiles in
 *   the 9x9 around the player (one the player's own) with a beam of light at D+1 that leaves
 *   molten sand at D+6, and adds a light crystal at D+2 (four at most); the next attack is D+7.
 *   At 150 (enraged) it is 5 tiles at once, then one more every 3 ticks, and the crystals fire
 *   every 12 ticks.
 * - His AOE attacks need him beside the player and deal up to 44 typeless damage to a player
 *   standing in them. He can't move for 4 ticks from one. A second Spear or Shield in a row uses
 *   the second pattern; a different attack resets it, as does a special; he opens every phase
 *   with a Spear. Spears are 7-tick attacks and Shields 6, a tick faster from 75%.
 * - Specials (triple and grapple) come 2-8 plain attacks apart (the one recorded fight:
 *   2, 3, 5, 5, 6, 7, 7, 8), once a phase has unlocked them.
 * - Triple attack (below 90%): hits 3, 6 and 9 ticks after it starts (the last at 10 from 50%)
 *   for 15/25/35 (15/30/45 from 50%) unless Protect from Melee is on at the end of the hit's
 *   tick. Any protection prayer on at H-1 is "praying early": it is switched off and the blow
 *   lands. A click on the hit tick itself blocks.
 * - Grapple (below 75%): he calls a slot; clicking the worn item there defends it on the click,
 *   and a click on the 4th tick, as the grab lands, is a perfect parry: the player's next attack
 *   within 5 ticks is a max hit. Otherwise up to 45 damage. The Wiki has the item torn off into
 *   the inventory; every recorded grab leaves it worn (see GRAPPLE_LINES), so it stays on.
 * - Crystals patrol the arena's edge and periodically charge a beam across it, firing 4 ticks
 *   later (3 when enraged) for up to 75 to a player in its path.
 * - With Totemic, a totem heals him 75 every 7 ticks.
 * Transcript (npc-dialogues.json): every line he says.
 * RuneLite (gameval): his and the crystal's animations and graphics.
 * Offline_Scape: the attack pool, attack timings it measured (triple 12/11 ticks, grapple and
 * transitions 7), the crystals' patrols, the 25-35 tick laser cooldown, his landing tile and the
 * player's. RSPS-only facts are marked there in docs/fortis-colosseum.md.
 */

const CameraShake = require("../../interface/CameraShake.plugin");
const Shared = require("./Shared.Colosseum");
const Patterns = require("./SolPatterns.Colosseum");
const Hazards = require("./Hazards.Colosseum");
const Effects = require("./ModifierEffects.Colosseum");
const Hud = require("./Hud.Colosseum");
const EchoSol = require("./Echo.Colosseum");
const Waves = require("./Waves.Colosseum");
const DIALOGUES = require("../../../data/definitions/npc-dialogues.json")["Sol Heredit"].variants;

const SOL = 12821;
const CRYSTAL = 12824;
/** Tiles he may cover in a tick: two, a run (movement steps 2). */
const RUN_STEPS = 2;
/** His footprint, in tiles a side. */
const SIZE = 5;
/** Ticks from his landing to the first swing. */
const FIRST_ATTACK_TICKS = 5;
/**
 * The landing's freeze. It is registered before his timers tick that tick, so a register of N frees him N-1 ticks
 * later: 7 puts his first step at landing+6.
 */
const LANDING_FREEZE = 7;
const LANDING = { x: 1823, y: 3108 };
const PLAYER_START = { x: 1825, y: 3103 };
const BARRICADE_LOCS = [50753, 50754, 50755, 50756, 50757, 50758];

const ANIM = {
  jump: 10876, land: 10877, spear: 10883, grapple: 10884, shield: 10885, tripleLong: 10886, tripleShort: 10887,
  crystalSpawn: 10798, crystalCharge: 10801, crystalFire: 10802,
};
const GFX = { land: 2666, tripleLong: 2667, tripleShort: 2668, beam: 2698, smoke: [2669, 2670, 2671], crystalEnd: 2697, death: 2680 };
/** The animations the crystals and the molten sand despawn with on the kill tick (capture). */
const DESPAWN = { crystal: 10800, sand: 10814 };
/** The phase burst's per-tile delay, in client cycles (capture: every tile 30). */
const BURST_DELAY = 30;
/**
 * The cutscene's camera, minimap and the landing's facing (capture, anchored on the wave-start tick):
 * minimap off at +1 and back on at +6, `cam_forceangle(181, 0)` at +5, `cam_shake` on all three axes
 * at +7 (random amplitude 5), `cam_reset` at +10, and he lands facing (1825, 3106).
 */
const CAMERA_ANGLE = { pitch: 181, yaw: 0 };
const CAMERA_SHAKE = 5;
const CAMERA_RESET_TICKS = 4;
const LANDING_FACE = { x: 1825, y: 3106 };
/** minimap_state: 2 hides the minimap, 0 shows it (capture 0 -> 2 -> 0 around the landing). */
const MINIMAP_STATE_VARBIT = 6719;
/**
 * The first visit's establishing shot. Capture: rsprox.net 1150, the only recorded first visit - its
 * first entry ever, t14753 to t14765, the one entry of 33 that carries a page or a camera packet.
 * The wave start fades the screen out and sets `colosseum_boss_cutscene_seen`; two ticks later
 * `cutscene_status` comes on and the camera swings from the arena to his seat as the minimap hides;
 * three ticks later the screen clears and the camera settles on the seat; six ticks later comes his
 * greeting, and the jump. Coordinates, heights and rates are the wire's values, not a movement
 * model: one sample.
 */
const CUTSCENE = {
  move: { x: 1824, y: 3104, height: 1390, rate: 232, rate2: 100 },
  look: { x: 1824, y: 3122, height: 990, rate: 232, rate2: 232 },
  settle: { x: 1824, y: 3112, height: 1390, rate: 7, rate2: 0 },
  cameraAt: 2, clearAt: 3, greetAt: 6,
};
/** colosseum_boss_cutscene_seen: set with the shot, never cleared (capture t14753, once in twelve). */
const BOSS_CUTSCENE_SEEN_VARBIT = 9809;
/** cutscene_status: on for the shot, off when it hands the camera back (capture t14755 -> t14764). */
const CUTSCENE_STATUS_VARBIT = 542;
/** The landing's HUD replaces the greeting's box five ticks after its page opens (t14759 -> t14764). */
const GREETING_BOX_TICKS = 5;

const PHASES = [
  { hp: 1500, variant: "standard-dialogue-during-the-fight-start-of-fight" },
  { hp: 1350, variant: "standard-dialogue-during-the-fight-upon-reaching-1350-hitpoints" },
  { hp: 1125, variant: "standard-dialogue-during-the-fight-upon-reaching-1125-hitpoints" },
  { hp: 750, variant: "standard-dialogue-during-the-fight-upon-reaching-750-hitpoints" },
  { hp: 375, variant: "standard-dialogue-during-the-fight-upon-reaching-375-hitpoints" },
  { hp: 150, variant: "standard-dialogue-during-the-fight-upon-reaching-150-hitpoints" },
];
const ENRAGED = 5;
/**
 * Spear and Shield land 3 ticks after their animation, smoke and damage together (rsprox.net 1150,
 * 1156, 1239, 1247, 4119, 4143: 490 of 490 smokes, 185 of 228 hits on the player; the triples'
 * +3/+6/+9 and the grapple's +4 already matched live in the same count).
 *
 * The smoke is one of **three** graphics - `spotanim_colossi_finalboss_01/02/03_melee` (2669/2670/
 * 2671) drawn at random per tile. The cache's fourth variant (2672, `..._04_melee`) never appears:
 * 0 of about 13,000 live impact sends across R1 and rsprox.net 1150, 1239, 1247 and 4143.
 */
/**
 * Ticks he cannot move from the animation. The freeze is registered in his attack, after his timers ticked that tick,
 * so a register of N frees him on the Nth tick after it (the landing's, registered before, frees him a tick sooner). Replayed
 * through the real chase against the live captures (the first live run, rsprox.net 3285 and 15 Leagues VI, 46 fights): after a
 * Shield he moves from the 4th tick, 172 of the 173 ticks the chase would have moved him; after a Spear, 0 of 535
 * at the 4th and 5th and 213 of 245 at the 6th - the Spear holds him two ticks longer.
 */
const AOE = { max: 44, landsAfter: 3, frozen: { spear: 6, shield: 4 } };
const SPEED = { spear: 7, shield: 6, tripleShort: 12, tripleLong: 12, grapple: 7, transition: 7 };
/**
 * Capture (the one recorded fight): the gaps between specials, in plain attacks, were
 * 2, 3, 5, 5, 6, 7, 7, 8. The special is forced once the gap is up rather than drawn from a
 * pool, so the range is the whole rule; it rests on that single fight.
 */
const SPECIAL_GAP = { min: 2, max: 8 };
function specialCooldown() {
  return SPECIAL_GAP.min + Math.floor(Math.random() * (SPECIAL_GAP.max - SPECIAL_GAP.min + 1));
}
const TRIPLE = { early: [15, 25, 35], late: [15, 30, 45], hitsEarly: [3, 6, 9], hitsLate: [3, 6, 10] };
/** The prayers the triple's "eager prayer" rule switches off (t23563: protect-from-magic, not melee). */
const EAGER_PRAYERS = ["PROTECT_FROM_MAGIC", "PROTECT_FROM_MISSILES", "PROTECT_FROM_MELEE"];
const GRAPPLE = { animDelay: 30, window: 4, frozen: 5, minDamage: 20, maxDamage: 45, maxHitTicks: 5 };
/**
 * Capture (R1, 13 of 13 beams - five transitions and eight enraged ones): the molten sand appears
 * five ticks after its beam is sent, and every beam comes with the two crystal sounds (8053 at
 * delay 30, 10046 at delay 90). A transition is Sol's attack due tick: the line is said on it
 * (D), the beam and its sounds go out at D+1, the new crystal at D+2, the sand at D+6, and the
 * next attack is D+7 (5 of 5).
 */
const SAND = { transition: 6, enraged: 5, enragedEvery: 3, landsAfter: 5, beamAfter: 1, crystalAfter: 2 };
/**
 * The crystals' beams. Live (rsprox.net 1150, 1156, 1239, 1247, 4119, 4143): every crystal charges on
 * the same tick and fires 4 ticks later (3 once enraged: 104 of 104, and 9 of the 15 enraged ones, the
 * rest charged before the enrage); the next charge comes 29-39 ticks after the last (most of 95; the
 * rest later; the normal-world fight: 28-47, nine gaps), a 25-35 cooldown counted from the fire, and
 * about 12 apart once enraged (13, 13 in the normal-world fight). No recording shows a beam hitting
 * the player, so its damage stays the Wiki's.
 */
const LASER = { minCooldown: 25, maxCooldown: 35, enragedCooldown: 12, charge: 4, enragedCharge: 3, length: 14, min: 60, max: 75 };
/**
 * Capture (R1, 12 beams, every one the same): a beam travels **three** client cycles a tile, the
 * first tile at 3 and the thirteenth at 39, and its impact graphic (2697, height 128) plays on the
 * tile one step **past** the last beam tile at the last tile's own delay.
 */
const BEAM = { cyclesPerTile: 3, height: 128 };

/**
 * The grapple call as live sends it: the words in red with the body part in white, overhead as a `say`
 * and in the chatbox as a game message under his name (capture): the chat copy is the say text with
 * `@mes_hl_red@` in place of the opening red colour tag. " OFF!" is in the calls that have it (the feet
 * call; body and legs have none). The hands call has no capture; it is built like the feet one.
 */
const GRAPPLE_CALLS = {
  body: { say: "I'LL CRUSH YOUR <col=ffffff>BODY<col=ff0000>!" },
  back: { say: "I'LL BREAK YOUR <col=ffffff>BACK<col=ff0000>!" },
  hands: { say: "I'LL TWIST YOUR <col=ffffff>HANDS<col=ff0000> OFF!" },
  legs: { say: "I'LL BREAK YOUR <col=ffffff>LEGS<col=ff0000>!" },
  feet: { say: "I'LL CUT YOUR <col=ffffff>FEET<col=ff0000> OFF!" },
};

/** The slots he grapples and what the defence messages name (transcript). */
const GRAPPLES = [
  { slot: "BODY_SLOT", part: "body" },
  { slot: "CAPE_SLOT", part: "back" },
  { slot: "HANDS_SLOT", part: "hands" },
  { slot: "LEG_SLOT", part: "legs" },
  { slot: "FEET_SLOT", part: "feet" },
];

function grappleSay(part) {
  return "<col=ff0000>" + (GRAPPLE_CALLS[part]?.say ?? "");
}

function grappleChat(part) {
  return "@mes_hl_red@" + (GRAPPLE_CALLS[part]?.say ?? "");
}

/** The body part as the defence line names it: "Legs", "Feet", ... (capture). */
function partName(part) {
  return part ? part[0].toUpperCase() + part.slice(1) : part;
}

/**
 * Crystals by the order they come: the edge they patrol and the way they fire (Offline_Scape). Each
 * appears on one of the first three tiles of its edge, `spawn` stepped 0-2 along `along` (rsprox.net
 * 1150, 1156, 1239, 1247, 4119, 4143: 132 crystals, north x 1819-1821, east y 3101-3103, south x
 * 1819-1821, west y 3101-3103; the normal-world fight's four fit too: 1821, 3103, 1819, 3102; the
 * patrols' ends and their step every 2 ticks matched already).
 */
const CRYSTALS = (() => {
  const { minX, maxX, minY, maxY } = Patterns.ARENA;
  return [
    { spawn: { x: minX + 1, y: maxY }, along: [1, 0], ends: [{ x: maxX - 1, y: maxY }, { x: minX + 1, y: maxY }], fire: "S", charge: 2689, attack: 2693 },
    { spawn: { x: maxX, y: minY + 1 }, along: [0, 1], ends: [{ x: maxX, y: maxY - 1 }, { x: maxX, y: minY + 1 }], fire: "W", charge: 2690, attack: 2694 },
    { spawn: { x: minX + 1, y: minY }, along: [1, 0], ends: [{ x: maxX - 1, y: minY }, { x: minX + 1, y: minY }], fire: "N", charge: 2691, attack: 2695 },
    { spawn: { x: minX, y: minY + 1 }, along: [0, 1], ends: [{ x: minX, y: maxY - 1 }, { x: minX, y: minY + 1 }], fire: "E", charge: 2692, attack: 2696 },
  ];
})();
const CRYSTAL_SPAWN_TILES = 3;
const CRYSTAL_STEP_TICKS = 2;
const CRYSTAL_SPAWN_LOCK = 4;

const ATTR = {
  ATTEMPTS: "colosseum:sol-attempts", KILLS: "colosseum:sol-kills", CUTSCENE: "colosseum:sol-cutscene",
};

function randomInclusive(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/** One line of a transcript variant, choosing among its options when it has them. */
function line(variant) {
  const step = DIALOGUES[variant]?.[0];
  if (!step) return null;
  return step.type === "random" ? pick(step.options).steps[0].npc : step.npc;
}

function gfx(id, delay = 0, height = 0) {
  const { Graphic } = Shared.core();
  return Object.assign(new Graphic(id), { delay, height });
}

function tileOf(entity) {
  return { x: entity.getLocation().getX(), y: entity.getLocation().getY() };
}

function sameTile(a, b) {
  return a.x === b.x && a.y === b.y;
}

function cycle() {
  return Shared.core().World.getProcessCycle();
}

function say(fight, text) {
  if (text) fight.npc?.forceChat(text);
}

function fightOf(npc) {
  return npc?.__colosseumRun?.solFight?.npc === npc ? npc.__colosseumRun.solFight : null;
}

// ---------------------------------------------------------------- the start

/**
 * Wave 12 starts: the first visit's establishing shot, then his greeting for this attempt, then he
 * jumps down. Live says the page and starts the jump on the same tick (capture, below).
 */
function begin(run) {
  const player = run.player;
  run.stage = "sol";
  const attempts = (Number(player.getAttribute(ATTR.ATTEMPTS)) || 0) + 1;
  player.setAttribute(ATTR.ATTEMPTS, attempts);
  if (firstVisit(player)) shot(run);
  else greet(run);
}

/**
 * The shot belongs to the account, not the attempt: `colosseum_boss_cutscene_seen` (9809) is set
 * with it and never cleared (rsprox.net 1150 t14753; the other eleven captures never print it, and
 * their 32 entries jump with no page and no camera packet). A player with a kill has seen it too,
 * which also covers saves written before the flag existed.
 */
function firstVisit(player) {
  return !player.getAttribute(ATTR.CUTSCENE) && (Number(player.getAttribute(ATTR.KILLS)) || 0) <= 0;
}

/**
 * The first visit's establishing shot, tick for tick from rsprox.net 1150 (t14753 to t14765): the
 * screen fades out with the wave start, the camera swings to his seat, the screen clears for the
 * greeting six ticks in, and the jump runs from there.
 */
function shot(run) {
  const player = run.player;
  const sender = player.getPacketSender();
  player.setAttribute(ATTR.CUTSCENE, 1);
  run.solShot = true;
  sender.sendVarbit(BOSS_CUTSCENE_SEEN_VARBIT, 1);
  sender.setBusyModal(true);
  Shared.fade(player, true);
  run.faded = true;
  Shared.later(run, CUTSCENE.cameraAt, () => {
    if (run.stage !== "sol") return;
    sender.sendVarbit(CUTSCENE_STATUS_VARBIT, 1);
    moveCamera(sender, CUTSCENE.move);
    moveCamera(sender, CUTSCENE.look, true);
    sender.sendVarbit(MINIMAP_STATE_VARBIT, 2);
  });
  Shared.later(run, CUTSCENE.clearAt, () => {
    if (run.stage !== "sol") return;
    Shared.fade(player, false);
    run.faded = false;
    moveCamera(sender, CUTSCENE.settle);
  });
  Shared.later(run, CUTSCENE.greetAt, () => {
    if (run.stage !== "sol") return;
    greet(run, true);
  });
}

/** cam_moveto / cam_lookat with the capture's rates (they are the wire's own fields, not a speed). */
function moveCamera(sender, at, look = false) {
  const motion = { rate: at.rate, rate2: at.rate2 };
  if (look) sender.sendCameraLookAt(at.x, at.y, at.height, motion);
  else sender.sendCameraMoveTo(at.x, at.y, at.height, motion);
}

/**
 * His greeting for this attempt - nothing once he has been beaten - and the jump, on the same tick.
 *
 * Live does not wait for the box (rsprox.net 1150 t14759-14763, the only recorded first visit): the
 * page opens with "Click here to continue", no continue is clicked and none is needed, he jumps the
 * next tick, and the box is replaced by the landing's HUD five ticks after the page opened. The
 * chain stays live in between, so a player who clicks does get the Wiki's later lines. Upstream waits
 * for the box to go instead, which strands a player who never clicks.
 */
function greet(run, fromShot = false) {
  const player = run.player;
  if ((Number(player.getAttribute(ATTR.KILLS)) || 0) <= 0) {
    const attempts = Number(player.getAttribute(ATTR.ATTEMPTS)) || 1;
    const variant = attempts === 1 ? "standard-dialogue-first-attempt"
      : attempts === 2 ? "standard-dialogue-second-attempt"
        : attempts === 3 ? "standard-dialogue-third-attempt"
          : "standard-dialogue-subsequent-attempts-without-defeating-heredit";
    const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = Shared.core();
    const lines = DIALOGUES[variant].filter((step) => step.npc);
    const chain = new DialogueChainBuilder();
    lines.forEach((step, index) => chain.add(new NpcDialogue(index, SOL, step.npc)));
    chain.add(new ActionDialogue(lines.length, { execute: () => jump(run) }));
    player.getDialogueManager().startDialogues(chain, run);
    Shared.later(run, GREETING_BOX_TICKS, () => {
      // Only if the greeting is still what the chatbox shows.
      const sender = player.getPacketSender();
      const stillShowing = player.getDialogueManager().getOwner?.() === run && sender.getChatboxGroupId() >= 0;
      if (stillShowing) sender.closeChatForPlayerAction?.();
    });
  }
  jump(run, fromShot);
}

/** He leaps from his seat, the gladiators close the middle off, and he lands. */
function jump(run, fromShot = false) {
  if (run.stage !== "sol") return;
  const { Animation } = Shared.core();
  run.stage = "sol-landing";
  const sender = run.player.getPacketSender();
  // Capture, anchored on the wave-start tick:
  // +0 the seated Sol plays the arena jump and busy comes on; +1 the screen fades to black, the jump
  //    line is said and the minimap goes; +4 the player is put on (1825, 3103); +5 the camera is forced
  //    and the seat's blocker goes; +6 he lands at (1823, 3108) with the barricade and the minimap
  //    comes back; +8 the boss bar opens.
  run.sol?.performAnimation(new Animation(ANIM.jump));
  sender.setBusyModal(true);
  Shared.later(run, 1, () => {
    if (run.stage !== "sol-landing") return;
    Shared.fade(run.player, true);
    run.faded = true;
    // Capture: red, closed with </col>.
    run.player.sendMessage("@mes_hl_red@Sol Heredit jumps down from his seat...</col>");
    sender.sendVarbit(MINIMAP_STATE_VARBIT, 2);
  });
  Shared.later(run, 4, () => {
    if (run.stage !== "sol-landing") return;
    run.player.moveTo(Shared.loc(PLAYER_START));
  });
  Shared.later(run, 5, () => {
    if (run.stage !== "sol-landing") return;
    // Capture (the first visit, t14764): the shot ends on this tick, handing the camera back
    // (cam_reset, cutscene_status off) before the forced angle is set.
    if (fromShot) {
      run.solShot = false;
      sender.sendCameraReset();
      sender.sendVarbit(CUTSCENE_STATUS_VARBIT, 0);
    }
    // cam_forceangle(181, 0): the camera looks north from behind the player while he lands.
    Shared.forceAngle(run.player, CAMERA_ANGLE.pitch, CAMERA_ANGLE.yaw);
    // Capture: at +5 his seat becomes a visible throne (R1 t4921 adds throne_civitas_colosseum01_big01
    // there); the invisible seat blocker stays underneath for the rest of the run.
    const { GameObject, ObjectManager } = Shared.core();
    ObjectManager.register(new GameObject(Shared.OBJECT.SOL_THRONE, Shared.loc(Shared.SOL_SEAT), 10, 0, run.area), true);
  });
  Shared.later(run, 6, () => land(run));
}

function land(run) {
  if (run.stage !== "sol-landing") return;
  const { Animation, GameObject, ObjectManager, TimerKey } = Shared.core();
  const sender = run.player.getPacketSender();
  // The seated Sol goes on the landing tick, and the barricade goes up.
  if (run.sol) {
    run.area.detach?.(run.sol);
    Shared.api().removeNpc(run.sol);
    run.sol = null;
  }
  run.barricade = Patterns.barricade().map(({ x, y, rotation }) => {
    const object = new GameObject(pick(BARRICADE_LOCS), Shared.loc({ x, y }), 10, rotation, run.area);
    ObjectManager.register(object, true);
    return object;
  });
  const npc = run.spawnEnemy({ id: SOL, ...LANDING });
  if (!npc) return;
  // Raging Echoes' Echo Sol Heredit: the normal Sol with the Wiki's Echo profile (Echo.Colosseum). A session that
  // no longer holds (the orb is gone) ends the run rather than fighting an undressed Sol.
  const echo = run.echoToken ? EchoSol.configure(run, npc) : false;
  if (run.echoToken && !echo) {
    run.player.sendMessage("The Echo could not be summoned.");
    run.end("left");
    return;
  }
  npc.performAnimation(new Animation(ANIM.land));
  npc.performGraphic(gfx(GFX.land, 15));
  npc.faceTile?.(Shared.loc(LANDING_FACE));
  /**
   * Capture: the first telegraph comes at landing+5 - R1 4922 -> 4927, and the first Sol fight of
   * each of the six rsprox.net captures that lands him (rsprox.net 1150 14765 -> 14770, rsprox.net 1156 9687 -> 9692,
   * rsprox.net 1239 751 -> 756, rsprox.net 1247 741 -> 746, rsprox.net 4119 8603 -> 8608, rsprox.net 4143 647 -> 652), 7 of 7.
   *
   * That swing is the attack timer below, not this freeze: the freeze only stops him moving (LANDING_FREEZE),
   * and holds his first step to landing+6.
   */
  npc.getTimers?.().registers(TimerKey.FREEZE, LANDING_FREEZE);
  // Capture (46 fights): the first swing is at landing+5 even with the player already beside him (38 of 46; the
  // others waited for the player to arrive) - a freeze holds him from moving, not from a swing in reach.
  npc.getCombat().setAttackDelay(FIRST_ATTACK_TICKS);
  // Capture (the first live run: 9 moves in 445 ticks as the player strays out of his reach): he follows like any
  // melee fighter, routed around what stands between them.
  npc.setFlag?.("combat:smart-pathing");
  // He runs: a move is two tiles when two or more steps are needed to stand beside the player and
  // one when a single step is (the first live run, landing t4922: 2 runs of 9 moves, t5172 and t5283; rsprox.net 3285: 11 of
  // 19; 940 of 940 moves over those and 15 Leagues VI captures, the player's tile read a tick
  // stale). Two steps per tick is what the queue takes of an NPC with movement steps 2, and it
  // stops when the path ends, so a one-step chase is still one tile.
  npc.setMovementSteps?.(RUN_STEPS);
  run.solFight = {
    npc, phase: 0, forced: "spear", last: null, second: false, specialCooldown: 0,
    crystals: [], laserCooldown: LASER.minCooldown, enragedSandIn: SAND.enragedEvery, grapple: null, echo,
    maxHitUntil: -1, triple: null, queued: null,
    achievements: { onlyAllowedWeapons: true, ran: false, perfectFootwork: true, saluted: new Set() },
  };
  // Capture: the fade clears and busy (12393) and the minimap come back on the landing tick; the
  // camera shakes on the next one (+7) on all three axes and is released four ticks later (+10).
  Shared.fade(run.player, false);
  run.faded = false;
  sender.setBusyModal(false);
  sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
  Shared.later(run, 1, () => {
    for (const axis of [0, 1, 2]) CameraShake.send(sender, "combat", axis, CAMERA_SHAKE);
  });
  Shared.later(run, CAMERA_RESET_TICKS, () => sender.sendCameraReset());
  run.stage = "wave";
  run.waveTicks = 0;
  // Capture (the twelve Leagues VI recordings): the final wave's modifiers start three ticks after
  // the landing, where waves 1-11 start theirs on the wave's first tick - the four orbs are added at
  // landing+3 in all 18 Sol fights that have them, and the bee jars are thrown then in all 7 with
  // Bees!. Sol's speech comes on the same tick as the jar (landing+3). Quartet's warbander joins on
  // the same tick (four runs that had it, 4 of 4).
  Shared.later(run, 3, () => {
    if (run.stage !== "wave") return;
    const quartet = Waves.solQuartetNpc(run.modifiers, run.random, run.area);
    if (quartet) run.spawnEnemy(quartet);
    Hazards.waveStarted(run);
  });
  Hud.landed(run);
  // Capture: he speaks three ticks after landing, not on the landing tick.
  const greeting = line(PHASES[0].variant);
  Shared.later(run, 3, () => {
    if (run.stage !== "wave" || !run.solFight || run.solFight.npc.getHitpoints() <= 0) return;
    tell(run, greeting);
  });
}

/** Sol's lines are said overhead and in the chatbox (capture: 9 npc_say lines in a clean run). */
function tell(run, text) {
  if (!text) return;
  say(run.solFight, text);
  Shared.npcSay(run.player, "Sol Heredit", text);
}

// ---------------------------------------------------------------- his attacks

function hurtIfOn(run, tiles, max) {
  const at = tileOf(run.player);
  if (tiles.some((tile) => sameTile(tile, at))) hurtBySolAttack(run, randomInclusive(1, max + Effects.maxHitBonus(run)));
}

/**
 * One of his attacks landing (spear, shield, a triple blow, the grapple): his hit on the player,
 * through the hit queue, so what answers an NPC's hit answers it. Live, Demonic Pacts' Thorns
 * (hitsplat 43 on him the tick after) and shield reflect (hitsplat 18 and leagues_6_fire_shield on
 * the player) answer all four (rsprox.net 1150, 1156, 1239, 1247, 4119, 4143: 35 reflects in his
 * fights, after melee/spear 21, shield slam 4, triple 9 and grapple 1; none from his lasers or
 * sand, which stay `run.hurt`). Its damage is already decided and typeless: no accuracy roll, and
 * no protection prayer. The run counts it as an enemy's blow when it lands (Glory, Doom,
 * Blasphemy: ModifierEffects' `enemyHitLanded`).
 */
function hurtBySolAttack(run, amount, { footwork = true } = {}) {
  // `footwork: false`: the caller fails Perfect Footwork itself, when the hit lands (a grab a last-tick click can still parry).
  if (footwork && amount > 0 && run.solFight?.achievements) run.solFight.achievements.perfectFootwork = false;
  const npc = run.solFight?.npc;
  if (amount <= 0 || run.stage === "ended" || run.dying) return null;
  if (!npc) {
    run.hurt(amount, "RED", true);
    return null;
  }
  const { CombatFactory, PendingHit, World } = Shared.core();
  const hit = new PendingHit(npc, run.player, solMethod(), {
    delay: 0, rollAccuracy: false, damage: amount, bypassProtectionPrayer: true,
    experience: false, handleAfterHitEffects: false,
  });
  const queue = run.player.getCombat().getHitQueue();
  const now = World.getProcessCycle();
  if (queue.hasProcessed(now)) {
    // The player's turn is over (a triple blow read after this tick's input): the hit is resolved
    // and its splat landed on this tick, not queued for the next.
    CombatFactory.executeHit(hit);
    queue.landDueNow(now);
    return null;
  }
  queue.addPendingHit(hit, now);
  return hit;
}

let SolMethod = null;
/** His attacks' combat method: melee (spear, shield, blows and grapple), with no hits of its own. */
function solMethod() {
  if (!SolMethod) {
    const { CombatMethod, CombatType } = Shared.core();
    SolMethod = new (class extends CombatMethod {
      type() {
        return CombatType.MELEE;
      }
      hits() {
        return [];
      }
    })();
  }
  return SolMethod;
}

function smoke(run, tiles, delay) {
  const sender = run.player.getPacketSender();
  for (const tile of tiles) sender.sendGraphic(gfx(pick(GFX.smoke), delay + tile.ring * 2), Shared.loc(tile));
}

/** Spear or Shield: smoke over the pattern now, damage as it lands. */
function aoe(run, fight, style) {
  const { Animation, TimerKey } = Shared.core();
  const second = fight.last === style && !fight.second;
  fight.second = second;
  fight.last = style;
  const npc = fight.npc;
  npc.performAnimation(new Animation(style === "spear" ? ANIM.spear : ANIM.shield));
  npc.getTimers?.().registers(TimerKey.FREEZE, AOE.frozen[style]);
  const sol = tileOf(npc);
  Shared.later(run, AOE.landsAfter, () => {
    if (run.stage !== "wave" || npc.getHitpoints() <= 0) return;
    const tiles = style === "spear" ? Patterns.spear(sol, tileOf(run.player), second) : Patterns.shield(sol, second);
    smoke(run, tiles, 0);
    hurtIfOn(run, tiles, AOE.max);
  });
  const faster = fight.phase >= 2 ? 1 : 0;
  return SPEED[style] - faster;
}

/** Three blows, each blocked only by Protect from Melee switched on as it lands. */
function triple(run, fight) {
  const { Animation, PrayerHandler } = Shared.core();
  const late = fight.phase >= 3;
  fight.npc.performAnimation(new Animation(late ? ANIM.tripleLong : ANIM.tripleShort));
  fight.npc.performGraphic(gfx(late ? GFX.tripleLong : GFX.tripleShort));
  const damage = late ? TRIPLE.late : TRIPLE.early;
  const hits = late ? TRIPLE.hitsLate : TRIPLE.hitsEarly;
  const player = run.player;
  const praying = () => PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE);
  hits.forEach((at, index) => {
    // Every read below is the prayer as it stands at the END of its tick - after that tick's
    // clicks - because that is what live's varbit shows (R1, 11 triples: protect-from-melee
    // switched on at H blocks the blow on H, switched off at H+1, and the next "H-1" reads it
    // off, so the usual flick draws nothing). The engine runs its tasks BEFORE the player's input,
    // so a plain task would read the tick before: the click on H would still take the hit, and
    // the off-click at H+1 would still look "on" to the next blow's early check.
    //   H-1: any protection prayer standing is "praying early": switched off, the line, and the
    //        blow lands (a magic prayer standing is condemned too).
    //        A click on H-1 therefore IS early, while a click on H blocks.
    //   H:   the blow lands unless Protect from Melee is on.
    const state = { early: false };
    Shared.afterInput(run, at - 1, () => {
      if (run.stage !== "wave") return;
      const standing = EAGER_PRAYERS.filter((prayer) => PrayerHandler.isActivated(player, PrayerHandler[prayer]));
      if (standing.length === 0) return;
      state.early = true;
      for (const prayer of standing) PrayerHandler.deactivatePrayer(player, PrayerHandler[prayer]);
      player.sendMessage(DIALOGUES["standard-dialogue-praying-early-against-the-triple-attack"][0].text);
    });
    Shared.afterInput(run, at, () => {
      if (run.stage !== "wave" || fight.npc.getHitpoints() <= 0) return;
      if (!state.early && praying()) {
        // Capture (R1, every triple): a parried blow shows a BLUE 0 hitsplat on the player on
        // the blow's own tick (t5001 -> 5004/5007/5010; late triples +3/+6/+10).
        parrySplat(run);
        return;
      }
      // The player's turn is over: hurtBySolAttack lands the splat on this tick, not the next.
      hurtBySolAttack(run, damage[index] + Effects.maxHitBonus(run));
    });
  });
  fight.last = null;
  return late ? SPEED.tripleLong : SPEED.tripleShort - (fight.phase >= 2 ? 1 : 0);
}

/** A parried blow: a zero-damage BLUE hitsplat on the player, landed on its own tick. */
function parrySplat(run) {
  const { HitDamage, HitMask, World } = Shared.core();
  const queue = run.player.getCombat().getHitQueue();
  queue.addPendingDamage([new HitDamage(0, HitMask.BLUE)]);
  queue.landDueNow(World.getProcessCycle());
}

/**
 * Live (rsprox.net 1150, 1156, 1247, 4119, 4143: 25 grapples; the normal-world fight's three agree):
 * a click on the called slot defends on that tick (+1 to +3), with the green line and the player's
 * parry animation; a click on the 4th tick, the tick the grab lands, is the perfect parry instead. A
 * wrong slot only gets the red line, and the player can still click the right one. An undefended
 * grab lands on the 4th tick with the red line naming the worn item in cyan. The window is the same
 * when he is enraged (the normal-world fight's enraged grapple was a +3 click, an ordinary defend).
 *
 * The item stays worn. The Wiki's Sol Heredit page has it torn off into the inventory, but no
 * recording shows that: the 18 failed grapples in rsprox.net 1150, 1156 and 1247 (Leagues VI) all
 * leave it worn with 1-16 free inventory slots, and so does the one in the normal-world fight (the
 * boots, with 16 free slots, no change to the worn items after it).
 *
 * The lines are rev 243's: `@mes_hl_red@`/`@mes_hl_gre@`/`@mes_hl_cya@` where the Leagues VI
 * recordings (rev 237-238) carry the colours themselves (ff3045, 229628, 00e6e6).
 */
const GRAPPLE_LINES = {
  wrong: "@mes_hl_red@You defended the wrong body part!</col>",
  // Live leaves the perfect-parry line without a closing tag.
  perfect: "@mes_hl_gre@You perfectly parry Sol Heredit's grapple!",
  defended: (part) => `@mes_hl_gre@You successfully defend your ${partName(part)} from Sol Heredit's grapple!</col>`,
  grabbed: (name) => `@mes_hl_red@Sol Heredit grabs hold of your @mes_hl_cya@${name}</col> @mes_hl_red@and deals massive damage!</col>`,
};
const PARRY_ANIM = 4177;
/** colosseum_sol_grapple_pending: 1 from the call until the grab is defended or lands (every live grapple). */
const GRAPPLE_PENDING_VARBIT = 9800;
/** Grabs on their way in: the hit, and what its line names once it lands. */
const grabs = new WeakMap();

function grapple(run, fight) {
  const { Animation, Equipment, TimerKey } = Shared.core();
  const choice = pick(GRAPPLES);
  fight.grapple = { ...choice, slot: Equipment[choice.slot], started: cycle(), defended: false, hit: null };
  run.player.getPacketSender().sendVarbit(GRAPPLE_PENDING_VARBIT, 1);
  say(fight, grappleSay(choice.part));
  // Capture: the chat copy is a game message under his name, `@mes_hl_red@` for the opening red,
  // the say text otherwise (" OFF!" included).
  run.player.sendMessage(`Sol Heredit: ${grappleChat(choice.part)}`);
  // Capture: the cape grapple has its own crack (varl_colossi_back_break_02).
  if (choice.part === "back") Shared.sound(run.player, Shared.SOUND.BACK_BREAK);
  // Capture (R1, 3 of 3 grapples): the telegraph is sent with delay=30 - a tick after the call
  // (the spear, shield and triple animations carry none).
  fight.npc.performAnimation(new Animation(ANIM.grapple, GRAPPLE.animDelay));
  fight.npc.getTimers?.().registers(TimerKey.FREEZE, GRAPPLE.frozen);
  Shared.later(run, GRAPPLE.window, () => grappleLands(run, fight));
  fight.last = null;
  return SPEED.grapple;
}

/**
 * The 4th tick: an undefended grab is queued. This tick's clicks come after its tasks and before its
 * hits land, so a click now can still parry it (`defend` drops it); its line goes with its damage.
 */
function grappleLands(run, fight) {
  const grip = fight.grapple;
  if (!grip) return;
  // The grapple stays open through this tick's clicks.
  Shared.later(run, 1, () => { if (fight.grapple === grip) fight.grapple = null; });
  if (grip.defended || run.stage !== "wave" || fight.npc.getHitpoints() <= 0) return;
  const player = run.player;
  player.getPacketSender().sendVarbit(GRAPPLE_PENDING_VARBIT, 0);
  const item = player.getEquipment?.().getItems?.()[grip.slot];
  const name = item && item.getId() >= 0 ? item.getDefinition?.()?.getName?.() ?? grip.part : grip.part;
  const damage = randomInclusive(GRAPPLE.minDamage, GRAPPLE.maxDamage) + Effects.maxHitBonus(run);
  grip.hit = hurtBySolAttack(run, damage, { footwork: false });
  if (grip.hit) grabs.set(grip.hit, { run, name });
  else player.sendMessage(GRAPPLE_LINES.grabbed(name));
}

/** A grab landing: its line, and the hit taken fails Perfect Footwork. The item stays worn (GRAPPLE_LINES). */
function grabLanded({ hit }) {
  const grab = grabs.get(hit);
  if (!grab) return;
  grabs.delete(hit);
  if (grab.run.solFight?.achievements) grab.run.solFight.achievements.perfectFootwork = false;
  grab.run.player.sendMessage(GRAPPLE_LINES.grabbed(grab.name));
}

/** A slot clicked while he grapples: the item stays on, and the click is the player's answer. */
function defend(event) {
  if (event.replacement) return; // Wearing something else is not a click on the worn item (Wiki).
  const { Animation } = Shared.core();
  const run = require("./Run.Colosseum").runOf(event.player);
  const fight = run?.solFight;
  const grip = fight?.grapple;
  if (!grip) return;
  event.allow = false;
  if (grip.defended) return;
  const player = event.player;
  if (event.slot !== grip.slot) {
    player.sendMessage(GRAPPLE_LINES.wrong);
    return;
  }
  grip.defended = true;
  player.getPacketSender().sendVarbit(GRAPPLE_PENDING_VARBIT, 0);
  if (grip.hit) Shared.core().HitQueue.dropHitsFrom(fight.npc);
  if (grip.hit) grabs.delete(grip.hit);
  player.performAnimation(new Animation(PARRY_ANIM));
  if (cycle() >= grip.started + GRAPPLE.window) {
    player.sendMessage(GRAPPLE_LINES.perfect);
    fight.maxHitUntil = cycle() + GRAPPLE.maxHitTicks;
  } else {
    player.sendMessage(GRAPPLE_LINES.defended(grip.part));
  }
}

/** A perfect parry: the player's next blow within 5 ticks is a max hit. */
function parried(event) {
  const fight = fightOf(event.target);
  if (!fight || event.attacker !== event.target.__colosseumRun.player) return;
  if (cycle() > fight.maxHitUntil) return;
  fight.maxHitUntil = -1;
  event.forceAccurate = true;
  event.forceMaxHit = true;
}

/** The specials a phase has unlocked, or none. */
function specialFor(fight) {
  const pool = [];
  if (fight.phase >= 1) pool.push("triple");
  if (fight.phase >= 2) pool.push("grapple");
  return pool.length > 0 ? pick(pool) : null;
}

/**
 * Whether the swing he is about to make is a triple. What he swings is drawn the first time it is asked and kept
 * (`fight.queued`) until he swings, because his movement that tick depends on it.
 */
function tripleNext(fight) {
  if (fight.forced) return fight.forced === "triple";
  if (!fight.queued) fight.queued = nextAttack(fight);
  return fight.queued === "triple";
}

/** The pool he picks from: Spears and Shields, and a forced special once its gap is up. */
function nextAttack(fight) {
  if (fight.forced) return fight.forced;
  if (fight.queued) return fight.queued;
  if (fight.specialCooldown <= 0) {
    const special = specialFor(fight);
    if (special) return special;
  }
  return pick(["spear", "shield"]);
}

function attack(npc) {
  const fight = fightOf(npc);
  const run = npc.__colosseumRun;
  if (!fight || run.stage !== "wave") return SPEED.spear;
  if (phaseDue(fight)) return transition(run, fight);
  const choice = nextAttack(fight);
  fight.forced = null;
  fight.queued = null;
  if (choice === "spear" || choice === "shield") {
    fight.specialCooldown--;
    return aoe(run, fight, choice);
  }
  fight.specialCooldown = specialCooldown();
  // A special resets the Spear / Shield alternation (Wiki): the next one is a first again. With that, the variant a Spear or
  // Shield draws is the one the smoke shows on 639 of 639 recorded Spears and 394 of 394 Shields; without it, 552 and 371.
  fight.second = false;
  fight.last = null;
  return choice === "triple" ? triple(run, fight) : grapple(run, fight);
}

let MethodClass = null;

function method() {
  if (MethodClass) return MethodClass;
  const { CombatMethod, CombatType } = Shared.core();
  MethodClass = class SolHereditMethod extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackSpeed() {
      return SPEED.spear;
    }

    attackDistance() {
      return 1;
    }

    /**
     * His attacks are areas around him, so reach hardly matters to them. Capture (the first live run, rsprox.net 3285 and 15 Leagues
     * VI): 65 of his 1,169 swings go out with the player under him and 31 with the player off one of his corners (an
     * open edge is what the engine asks), always on the tick they are due; between swings he steps off or in as usual.
     * A phase change comes due the same way whatever the distance: 15 of the 212 were said with the player two or
     * three tiles off.
     */
    canAttackInPlace(npc, target) {
      const fight = fightOf(npc);
      if (!fight) return false;
      if (phaseDue(fight)) return true;
      const sol = tileOf(npc);
      const at = tileOf(target);
      const dx = Math.max(sol.x - at.x, 0, at.x - (sol.x + SIZE - 1));
      const dy = Math.max(sol.y - at.y, 0, at.y - (sol.y + SIZE - 1));
      return Math.max(dx, dy) <= 1;
    }

    /**
     * He arrives on one tick and swings on a later one: 5 of his 1,169 swings share a tick with a step of his, and the
     * chase's step-and-swing in one tick would have made 30.
     */
    canAttackAfterStepping() {
      return false;
    }

    /**
     * The five that do are triples swung from under the player (3 of 4) or off a corner (2 of 2): a triple doesn't hold him
     * still, so he steps off or in as he would anyway, and swings on that tick as well. A spear, shield or grapple from
     * there (90 of 90) stands still. From further off the triple waits for his arrival like the rest (rsprox.net 1150 t30145 and t30146).
     */
    canMoveWhileAttackingInPlace(npc) {
      const fight = fightOf(npc);
      return !!fight && phaseDue(fight) === false && tripleNext(fight);
    }

    start(npc) {
      npc.getCombat().setAttackDelay(attack(npc));
    }

    hits() {
      return [];
    }
  };
  return MethodClass;
}

// ---------------------------------------------------------------- phases, sand and crystals

function placeSand(run, tiles) {
  const sender = run.player.getPacketSender();
  // Capture: each tile's beam graphic is sent with the same 30-cycle delay.
  for (const tile of tiles) sender.sendGraphic(gfx(GFX.beam, BURST_DELAY), Shared.loc(tile));
  // Capture (13 of 13 beams): the crystal's two charge sounds, once per beam, not per tile.
  Shared.sound(run.player, Shared.SOUND.CRYSTAL_CHARGE, { delay: 30 });
  Shared.sound(run.player, Shared.SOUND.CRYSTAL_CHARGE_TOP, { delay: 90 });
  Shared.later(run, SAND.landsAfter, () => {
    if (run.stage !== "wave") return;
    for (const tile of tiles) Hazards.addSand(run, tile, true, "sol");
  });
}

/**
 * A phase change is one of his attacks: when his next attack comes due with his hitpoints under
 * the next phase's mark, he says the new line and sets the sand beams instead of attacking
 * (R1, 5 of 5: the line on the due tick, the beam one tick later - the hitpoints crossed the
 * mark 1 to 5 ticks before the beam, never on it, except one crossing on the due tick itself). A
 * special in progress is never cut into.
 */
function phaseDue(fight) {
  // The Echo's phases come at the same percentages of its 1,725 hitpoints (Wiki: "the regular phase change HP percentages").
  const scale = fight.echo ? fight.npc.getMaxHitpoints() / PHASES[0].hp : 1;
  return fight.phase + 1 < PHASES.length && fight.npc.getHitpoints() <= PHASES[fight.phase + 1].hp * scale;
}

function transition(run, fight) {
  const { TimerKey } = Shared.core();
  fight.phase++;
  tell(run, line(PHASES[fight.phase].variant));
  Hud.phaseChanged(run);
  if (fight.phase === ENRAGED) fight.laserCooldown = LASER.enragedCooldown;
  // Echo: after each phase change healing totems rise (Wiki); the last phase's stand in the corners.
  if (fight.echo) Hazards.echoTotems(run, fight.phase === ENRAGED);
  fight.npc.getTimers?.().registers(TimerKey.FREEZE, 5);
  fight.forced = "spear";
  fight.queued = null;
  // The tiles are drawn around the player where he stands at the beam, not the due tick.
  Shared.later(run, SAND.beamAfter, () => {
    if (run.stage !== "wave" || fight.npc.getHitpoints() <= 0) return;
    const at = tileOf(run.player);
    const others = fight.phase === ENRAGED ? SAND.enraged - 1 : SAND.transition - 1;
    const taken = (tile) => Hazards.hasSand(run, tile) || sameTile(tile, at);
    placeSand(run, [at, ...Patterns.sandTargets(at, others, run.random, taken)]);
  });
  Shared.later(run, SAND.crystalAfter, () => {
    if (run.stage !== "wave" || fight.npc.getHitpoints() <= 0) return;
    if (fight.phase < ENRAGED && fight.crystals.length < CRYSTALS.length) spawnCrystal(run, fight);
  });
  return SPEED.transition;
}

function spawnCrystal(run, fight) {
  const { Animation } = Shared.core();
  const data = CRYSTALS[fight.crystals.length];
  const step = Math.floor(run.random() * CRYSTAL_SPAWN_TILES);
  const npc = run.spawnNpc(CRYSTAL, { x: data.spawn.x + data.along[0] * step, y: data.spawn.y + data.along[1] * step });
  if (!npc) return;
  npc.setFlag?.("combat:no-retaliate");
  npc.setFlag?.(Shared.core().NPC.WALK_THROUGH_ENTITIES_FLAG);
  npc.performAnimation(new Animation(ANIM.crystalSpawn));
  run.hazards.add(npc);
  fight.crystals.push({ npc, data, end: 0, busyUntil: run.waveTicks + CRYSTAL_SPAWN_LOCK });
}

function patrol(run, crystal) {
  if (run.waveTicks < crystal.busyUntil || run.waveTicks % CRYSTAL_STEP_TICKS !== 0) return;
  const here = tileOf(crystal.npc);
  let target = crystal.data.ends[crystal.end];
  // Echo: the first crystal keeps lining up with the player along its edge (Wiki: the orbs "line up with the player more
  // aggressively, with at least one of them constantly following"). Ours: the first, one tile a step.
  if (run.solFight?.echo && run.solFight.crystals[0] === crystal) {
    const [ax, ay] = crystal.data.along;
    const ends = crystal.data.ends;
    const at = tileOf(run.player);
    target = ax
      ? { x: Math.min(Math.max(at.x, Math.min(ends[0].x, ends[1].x)), Math.max(ends[0].x, ends[1].x)), y: here.y }
      : { x: here.x, y: Math.min(Math.max(at.y, Math.min(ends[0].y, ends[1].y)), Math.max(ends[0].y, ends[1].y)) };
    if (sameTile(here, target)) return;
  } else if (sameTile(here, target)) {
    crystal.end = (crystal.end + 1) % crystal.data.ends.length;
    target = crystal.data.ends[crystal.end];
  }
  const step = { x: here.x + Math.sign(target.x - here.x), y: here.y + Math.sign(target.y - here.y) };
  Shared.core().PathFinder.calculateWalkRoute(crystal.npc, step.x, step.y);
}

/** A beam across the arena from the crystal's side: charged now, fired a few ticks later. */
function fireCrystal(run, fight, crystal) {
  const { Animation } = Shared.core();
  const [dx, dy] = Patterns.DIRECTIONS[crystal.data.fire];
  const here = tileOf(crystal.npc);
  const path = [];
  for (let n = 1; n <= LASER.length && Patterns.inside(here.x + dx * n, here.y + dy * n); n++) {
    path.push({ x: here.x + dx * n, y: here.y + dy * n, ring: n - 1 });
  }
  const sender = run.player.getPacketSender();
  crystal.npc.performAnimation(new Animation(ANIM.crystalCharge));
  for (const tile of path) sender.sendGraphic(gfx(crystal.data.charge, (tile.ring + 1) * BEAM.cyclesPerTile, BEAM.height), Shared.loc(tile));
  // The four sounds are per volley, not per crystal: the two charge calls go out three ticks before
  // the charge (tick()) and the beam pair belongs to the sand placement (placeSand).
  const charge = fight.phase === ENRAGED ? LASER.enragedCharge : LASER.charge;
  // Capture: the crystal stops patrol four ticks before its charge and moves again seven after it
  // (a pause of 10-12 ticks around the volley, against 4-5 before + the charge + 2 before).
  crystal.busyUntil = run.waveTicks + charge + 3;
  Shared.later(run, charge, () => {
    if (run.stage !== "wave" || !crystal.npc.isRegistered()) return;
    crystal.npc.performAnimation(new Animation(ANIM.crystalFire));
    Shared.areaSound(run.player, Shared.SOUND.CRYSTAL_BEAM, tileOf(crystal.npc), { radius: 20 });
    for (const tile of path) sender.sendGraphic(gfx(crystal.data.attack, (tile.ring + 1) * BEAM.cyclesPerTile, BEAM.height), Shared.loc(tile));
    const last = path.at(-1);
    if (last) {
      const beyond = { x: last.x + dx, y: last.y + dy };
      sender.sendGraphic(gfx(GFX.crystalEnd, path.length * BEAM.cyclesPerTile, BEAM.height), Shared.loc(beyond));
    }
    const at = tileOf(run.player);
    if (path.some((tile) => sameTile(tile, at))) run.hurt(randomInclusive(LASER.min, LASER.max), "RED", true);
  });
}

/** Every tick of wave 12: phase changes, enraged sand, the crystals. */
function tick(run) {
  const fight = run.solFight;
  if (!fight || run.stage !== "wave" || fight.npc.getHitpoints() <= 0) return;
  // Capture: he faces the player on every tick of the fight (R1 re-sends the facing 126 times),
  // which needs the interaction:keep pattern to survive the facing-dedup (like the Inferno trio).
  if (run.player.isRegistered()) {
    fight.npc.setFlag?.("interaction:keep", true);
    fight.npc.setMobileInteraction?.(run.player);
  }
  Hud.tick(run);
  // Echo: the pools come every 3 ticks from the start, as the enraged phase's do (Wiki).
  if ((fight.phase === ENRAGED || fight.echo) && --fight.enragedSandIn <= 0) {
    fight.enragedSandIn = SAND.enragedEvery;
    placeSand(run, Patterns.sandTargets(tileOf(run.player), 1, run.random, (tile) => Hazards.hasSand(run, tile)));
  }
  for (const crystal of fight.crystals) patrol(run, crystal);
  if (fight.crystals.length > 0) {
    const due = --fight.laserCooldown;
    // Capture: the volley locks every crystal's patrol four ticks before its charge (last move
    // charge-4/-5) and releases it seven ticks after (first move charge+7).
    if (due === 4) {
      for (const crystal of fight.crystals) crystal.busyUntil = run.waveTicks + 11;
    }
    // Capture: the two charge sounds are sent once per volley, three ticks before the charge, with
    // their own delays (75 and 210 cycles); 8253 plays just before the charge and 8213 at its beam.
    if (due === 3) {
      Shared.sound(run.player, Shared.SOUND.CRYSTAL_TOTEM_FIRST_BEAM, { delay: 75 });
      Shared.sound(run.player, Shared.SOUND.CRYSTAL_TOTEM_FUSE, { delay: 210 });
    }
    if (due <= 0) {
      for (const crystal of fight.crystals) fireCrystal(run, fight, crystal);
      // Counted from the charge: enraged, about 12 apart; otherwise the charge's 4 ticks and then 25-35 from the fire.
      fight.laserCooldown = fight.phase === ENRAGED ? LASER.enragedCooldown
        : LASER.charge + randomInclusive(LASER.minCooldown, LASER.maxCooldown);
    }
  }
}

// ---------------------------------------------------------------- the end

/** He falls: his last words, and the kill counts towards how he greets you next time. */
function defeated(run) {
  const fight = run.solFight;
  if (!fight) return;
  Hud.defeated(run);
  // Capture: the line is said one tick after the wave-completed message (R1 5358 -> 5359).
  const lastWords = line("standard-dialogue-death");
  Shared.later(run, 1, () => {
    if (run.solFight === fight) tell(run, lastWords);
  });
  const player = run.player;
  // An Echo kill is its own count (Progress.EchoBosses), not the normal Sol's.
  if (!run.echoToken) player.setAttribute(ATTR.KILLS, (Number(player.getAttribute(ATTR.KILLS)) || 0) + 1);
}

/**
 * The killing blow (capture R1 t5357-5358): on the hit's own tick the crystals play their despawn
 * animation and the molten sand its, everything still in the world; one tick later his death graphic
 * joins the death animation and the sand goes, its pools reverting to the tiles' base locs. These used
 * to ride `onNpcDeath`, which fires when his body leaves the world ten ticks later - long after the
 * crystals were `del`d, so none of it ever reached the wire.
 */
function killed(event) {
  const npc = event.target;
  const run = npc?.__colosseumRun;
  const fight = run?.solFight;
  if (!fight || fight.npc !== npc || npc.getHitpoints() > 0 || fight.killed) return;
  fight.killed = true;
  const { Animation, ObjectManager } = Shared.core();
  for (const crystal of fight.crystals) crystal.npc.performAnimation?.(new Animation(DESPAWN.crystal));
  sandDespawn(run);
  Shared.later(run, 1, () => {
    if (run.stage === "ended") return;
    npc.performGraphic?.(gfx(GFX.death));
    sandDespawn(run);
    for (const [key, pool] of [...run.sand]) {
      if (pool.kind !== "sol") continue;
      ObjectManager.deregister(pool.object, true);
      run.sand.delete(key);
    }
  });
}

/** The molten sand's despawn animation, sent for every pool still placed. */
function sandDespawn(run) {
  const { Animation } = Shared.core();
  for (const pool of run.sand.values()) {
    run.player.getPacketSender().sendObjectAnimation?.(pool.object, new Animation(DESPAWN.sand));
  }
}

function playerDied(run) {
  const fight = run.solFight;
  if (fight && fight.npc.getHitpoints() > 0) tell(run, line("standard-dialogue-killing-the-player"));
}

/** The run is over: the barricade comes down. */
function cleared(run) {
  Hud.drop(run);
  // The establishing shot can end mid-flight (a death, a logout): hand the camera back here, as live
  // does on the tick the shot finishes, so a player is not left looking at the seat.
  if (run.solShot) {
    run.solShot = false;
    run.player.getPacketSender().sendCameraReset();
    run.player.getPacketSender().sendVarbit(CUTSCENE_STATUS_VARBIT, 0);
  }
  const { ObjectManager } = Shared.core();
  for (const object of run.barricade ?? []) ObjectManager.deregister(object, true);
  run.barricade = [];
  run.solFight = null;
}

module.exports = function registerSolHeredit(api) {
  Shared.bind(api);
  api.persistAttribute(ATTR.ATTEMPTS);
  api.persistAttribute(ATTR.KILLS);
  api.persistAttribute(ATTR.CUTSCENE);
  api.registerNpcCombatMethodProvider([SOL], method(), { singleton: false });
  api.onCanUnequip(defend);
  api.onCombatHitRoll(parried);
  api.onCombatHitResolved(grabLanded);
  api.onCustomEvent("combat:damage-applied", Hud.damageApplied);
  api.onCustomEvent("combat:damage-applied", killed);
};

module.exports.SOL = SOL;
module.exports.ATTR = ATTR;
module.exports.PHASES = PHASES;
module.exports.begin = begin;
module.exports.jump = jump;
module.exports.land = land;
module.exports.tick = tick;
module.exports.attack = attack;
module.exports.defend = defend;
module.exports.parried = parried;
module.exports.defeated = defeated;
module.exports.playerDied = playerDied;
module.exports.cleared = cleared;
module.exports.method = method;
module.exports.nextAttack = nextAttack;
module.exports.SPECIAL_GAP = SPECIAL_GAP;
module.exports._test = { hurtBySolAttack, method, AOE, phaseDue, patrol, tileOf };
/** What his wind-ups tell and when what follows lands (Facts.Colosseum). */
module.exports.facts = {
  animations: { [ANIM.spear]: "spear", [ANIM.shield]: "shield", [ANIM.tripleShort]: "triple", [ANIM.tripleLong]: "tripleLong", [ANIM.grapple]: "grapple" },
  aoe: { hits: AOE.max, landsAfter: AOE.landsAfter },
  triple: { triple: TRIPLE.hitsEarly, tripleLong: TRIPLE.hitsLate },
  grapple: { window: GRAPPLE.window, slots: GRAPPLES.map(({ slot, part }) => ({ slot: slot.replace("_SLOT", "").toLowerCase(), says: part.toUpperCase() })) },
  sand: { beam: GFX.beam, landsAfter: SAND.landsAfter },
  laser: { charges: CRYSTALS.map(({ charge }) => charge), after: LASER.charge, enragedAfter: LASER.enragedCharge, hits: LASER.max },
  enragedAt: PHASES[ENRAGED].hp,
};
