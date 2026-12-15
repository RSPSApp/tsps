"use strict";

/**
 * Wave 12: Sol Heredit.
 *
 * Wiki (Sol Heredit; "Fortis Colosseum/Strategies", Sol Heredit):
 * - Phases at 1350, 1125, 750, 375 and 150 HP, each announced. A transition marks 6 tiles in
 *   the 9x9 around the player (one the player's own) with a beam of light that leaves molten
 *   sand 2 ticks later, and adds a light crystal (four at most). At 150 (enraged) it is 5
 *   tiles, then one more every 3 ticks, and the crystals fire about every 7 seconds.
 * - His AOE attacks need him beside the player and deal up to 44 typeless damage to a player
 *   standing in them. He can't move for 4 ticks from one. A second Spear or Shield in a row uses
 *   the second pattern; a different attack resets it, as does a special; he opens every phase
 *   with a Spear. Spears are 7-tick attacks and Shields 6, a tick faster from 75%.
 * - Triple attack (below 90%): hits 3, 6 and 9 ticks after it starts (the last at 10 from 50%)
 *   for 15/25/35 (15/30/45 from 50%) unless Protect from Melee is on as it lands. A protection
 *   prayer already on in the 2 ticks before a hit is turned off and the hit lands.
 * - Grapple (below 75%): he calls a slot; clicking the worn item there within 4 ticks defends
 *   it, and on the last tick it is a perfect parry: the player's next attack within 5 ticks
 *   is a max hit. Otherwise up to 45 damage and the item is torn off into the inventory (kept,
 *   though the Leagues VI recordings show it staying worn: see GRAPPLE_LINES).
 * - Crystals patrol the arena's edge and periodically charge a beam across it, firing 3 ticks
 *   later (2 when enraged) for up to 75 to a player in its path.
 * - With Totemic, a totem heals him 75 every 7 ticks.
 * Transcript (npc-dialogues.json): every line he says.
 * RuneLite (gameval): his and the crystal's animations and graphics.
 * Offline_Scape: the attack pool and its 2-attack special cooldown, attack timings it
 * measured (triple 12/11 ticks, grapple and transitions 7), the crystals' patrols, the 25-35
 * tick laser cooldown, his landing tile and the player's. RSPS-only facts are marked there in
 * docs/fortis-colosseum.md.
 */

const Shared = require("./Shared.Colosseum");
const Patterns = require("./SolPatterns.Colosseum");
const Hazards = require("./Hazards.Colosseum");
const Effects = require("./ModifierEffects.Colosseum");
const Hud = require("./Hud.Colosseum");
const DIALOGUES = require("../../../data/definitions/npc-dialogues.json")["Sol Heredit"].variants;

const SOL = 12821;
const CRYSTAL = 12824;
const LANDING = { x: 1823, y: 3108 };
const PLAYER_START = { x: 1825, y: 3103 };
const BARRICADE_LOCS = [50753, 50754, 50755, 50756, 50757, 50758];

const ANIM = {
  jump: 10876, land: 10877, spear: 10883, grapple: 10884, shield: 10885, tripleLong: 10886, tripleShort: 10887,
  crystalSpawn: 10798, crystalCharge: 10801, crystalFire: 10802,
};
const GFX = { land: 2666, tripleLong: 2667, tripleShort: 2668, beam: 2698, smoke: [2669, 2670, 2671, 2672], crystalEnd: 2697 };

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
 */
const AOE = { max: 44, landsAfter: 3, frozen: 4 };
const SPEED = { spear: 7, shield: 6, tripleShort: 12, tripleLong: 12, grapple: 7, transition: 7 };
const SPECIAL_COOLDOWN = 2;
const TRIPLE = { early: [15, 25, 35], late: [15, 30, 45], hitsEarly: [3, 6, 9], hitsLate: [3, 6, 10] };
const GRAPPLE = { window: 4, frozen: 5, minDamage: 20, maxDamage: 45, maxHitTicks: 5 };
const SAND = { transition: 6, enraged: 5, enragedEvery: 3, landsAfter: 2 };
/**
 * The crystals' beams. Live (rsprox.net 1150, 1156, 1239, 1247, 4119, 4143): every crystal charges on
 * the same tick and fires 4 ticks later (3 once enraged: 104 of 104, and 9 of the 15 enraged ones, the
 * rest charged before the enrage); the next charge comes 29-39 ticks after the last (most of 95; the
 * rest later), a 25-35 cooldown counted from the fire, and about 12 apart once enraged. No recording
 * shows a beam hitting the player, so its damage stays the Wiki's.
 */
const LASER = { minCooldown: 25, maxCooldown: 35, enragedCooldown: 12, charge: 4, enragedCharge: 3, length: 14, min: 60, max: 75 };

/**
 * The slots he grapples, what he calls out and what the messages name (transcript). The callouts
 * are live's overhead text, red with the body part in white (rsprox.net 1150, 1156, 1239, 4119,
 * 4143, 1247: all 25 grapples).
 */
const GRAPPLES = [
  { slot: "BODY_SLOT", line: "<col=ff0000>I'LL CRUSH YOUR <col=ffffff>BODY<col=FF0000>!", part: "body" },
  { slot: "CAPE_SLOT", line: "<col=ff0000>I'LL BREAK YOUR <col=ffffff>BACK<col=FF0000>!", part: "back" },
  { slot: "HANDS_SLOT", line: "<col=ff0000>I'LL TWIST YOUR <col=ffffff>HANDS<col=FF0000> OFF!", part: "hands" },
  { slot: "LEG_SLOT", line: "<col=ff0000>I'LL BREAK YOUR <col=ffffff>LEGS<col=FF0000>!", part: "legs" },
  { slot: "FEET_SLOT", line: "<col=ff0000>I'LL CUT YOUR <col=ffffff>FEET<col=FF0000> OFF!", part: "feet" },
];

/**
 * Crystals by the order they come: the edge they patrol and the way they fire (Offline_Scape). Each
 * appears on one of the first three tiles of its edge, `spawn` stepped 0-2 along `along` (rsprox.net
 * 1150, 1156, 1239, 1247, 4119, 4143: 132 crystals, north x 1819-1821, east y 3101-3103, south x
 * 1819-1821, west y 3101-3103; the patrols' ends and their step every 2 ticks matched already).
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
/** On his death tick the crystals play their despawn, and go the next tick (1150: four of four, every kill). */
const CRYSTAL_DESPAWN = { anim: 10800, after: 1 };

const ATTR = { ATTEMPTS: "colosseum:sol-attempts", KILLS: "colosseum:sol-kills" };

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

/** Wave 12 starts: Sol's greeting for this attempt, then he jumps down. */
function begin(run) {
  const player = run.player;
  run.stage = "sol";
  const attempts = (Number(player.getAttribute(ATTR.ATTEMPTS)) || 0) + 1;
  player.setAttribute(ATTR.ATTEMPTS, attempts);
  if ((Number(player.getAttribute(ATTR.KILLS)) || 0) > 0) {
    jump(run);
    return;
  }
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
  jumpWhenGreetingEnds(run);
}

/**
 * He jumps once his greeting is gone, however it went: read through, closed, or replaced by another
 * box. Live doesn't wait on it (rsprox.net 1150, 237: the first line closes the tick it opens, with
 * no continue clicked, and he jumps the next tick). A player action such as a prayer click closes
 * the box without ending the chain (`closeChatForPlayerAction`), so the box itself is checked: a
 * greeting only its `ActionDialogue` could finish left him on his seat for the rest of the run.
 */
function jumpWhenGreetingEnds(run) {
  Shared.later(run, 1, () => {
    if (run.stage !== "sol") return;
    const player = run.player;
    const showing = player.getDialogueManager().getOwner() === run && player.getPacketSender().getChatboxGroupId() >= 0;
    if (showing) jumpWhenGreetingEnds(run);
    else jump(run);
  });
}

/** He leaps from his seat, the gladiators close the middle off, and he lands. */
function jump(run) {
  if (run.stage !== "sol") return;
  const { Animation } = Shared.core();
  run.stage = "sol-landing";
  run.sol?.performAnimation(new Animation(ANIM.jump));
  run.player.sendMessage("Sol Heredit jumps down from his seat...");
  Shared.fadeMove(run.player, () => land(run));
}

function land(run) {
  if (run.stage !== "sol-landing") return;
  const { Animation, GameObject, ObjectManager, TimerKey } = Shared.core();
  removeSeat(run);
  run.barricade = Patterns.barricade().map(({ x, y, rotation }) => {
    const object = new GameObject(pick(BARRICADE_LOCS), Shared.loc({ x, y }), 10, rotation, run.area);
    ObjectManager.register(object, true);
    return object;
  });
  run.player.moveTo(Shared.loc(PLAYER_START));
  const npc = run.spawnEnemy({ id: SOL, ...LANDING });
  if (!npc) return;
  npc.performAnimation(new Animation(ANIM.land));
  npc.performGraphic(gfx(GFX.land));
  npc.getTimers?.().registers(TimerKey.FREEZE, 3);
  run.solFight = {
    npc, phase: 0, forced: "spear", last: null, second: false, specialCooldown: 0,
    crystals: [], laserCooldown: LASER.minCooldown, enragedSandIn: SAND.enragedEvery, grapple: null,
    maxHitUntil: -1, triple: null,
    achievements: { onlyAllowedWeapons: true, ran: false, perfectFootwork: true },
  };
  say(run.solFight, line(PHASES[0].variant));
  run.stage = "wave";
  run.waveTicks = 0;
  Hazards.waveStarted(run);
  Hud.landed(run);
}

function removeSeat(run) {
  const { GameObject, ObjectManager } = Shared.core();
  if (run.sol) {
    run.area.detach?.(run.sol);
    Shared.api().removeNpc(run.sol);
    run.sol = null;
  }
  ObjectManager.deregister(new GameObject(Shared.OBJECT.SOL_SEAT_BLOCKER, Shared.loc(Shared.SOL_SEAT), 10, 0, run.area), true);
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
  const { PendingHit, World } = Shared.core();
  const hit = new PendingHit(npc, run.player, solMethod(), {
    delay: 0, rollAccuracy: false, damage: amount, bypassProtectionPrayer: true,
    experience: false, handleAfterHitEffects: false,
  });
  run.player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle());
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
  npc.getTimers?.().registers(TimerKey.FREEZE, AOE.frozen);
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
    const state = { early: false };
    for (const before of [at - 2, at - 1]) {
      Shared.later(run, before, () => {
        if (run.stage !== "wave" || !praying()) return;
        state.early = true;
        PrayerHandler.deactivatePrayer(player, PrayerHandler.PROTECT_FROM_MELEE);
        player.sendMessage(DIALOGUES["standard-dialogue-praying-early-against-the-triple-attack"][0].text);
      });
    }
    Shared.later(run, at, () => {
      if (run.stage !== "wave" || fight.npc.getHitpoints() <= 0) return;
      if (state.early || !praying()) hurtBySolAttack(run, damage[index] + Effects.maxHitBonus(run));
    });
  });
  fight.last = null;
  return late ? SPEED.tripleLong : SPEED.tripleShort - (fight.phase >= 2 ? 1 : 0);
}

/**
 * Live (rsprox.net 1150, 1156, 1247, 4119, 4143: 25 grapples): a click on the called slot defends
 * on that tick (+1 to +3), with the green line and the player's parry animation; a click on the 4th
 * tick, the tick the grab lands, is the perfect parry instead. A wrong slot only gets the red line,
 * and the player can still click the right one. An undefended grab lands on the 4th tick with the
 * red line naming the worn item in cyan.
 *
 * The item is torn off into the inventory, as the Wiki's Sol Heredit page says ("the equipment will
 * be torn from the player ... placing it into the player's inventory"; nothing in its change history
 * takes that back). The recordings contradict it, and it is unexplained: in all 18 failed grapples
 * (1150, 1156, 1247; Leagues VI) the item stayed worn, with 1-16 free inventory slots and no change
 * to the worn items in the 6 ticks after (the same Torag's platelegs were grabbed twice, 42 ticks
 * apart). Every one is a Leagues VI recording; no non-league recording shows a grapple, so a
 * Leagues-only difference or an outdated Wiki can't be told apart. The Wiki's mechanic is kept.
 */
const GRAPPLE_LINES = {
  wrong: "<col=ff3045>You defended the wrong body part!</col>",
  perfect: "<col=229628>You perfectly parry Sol Heredit's grapple!",
  defended: (part) => `<col=229628>You successfully defend your ${part} from Sol Heredit's grapple!</col>`,
  grabbed: (name) => `<col=ff3045>Sol Heredit grabs hold of your <col=00e6e6>${name}</col> <col=ff3045>and deals massive damage!</col>`,
};
const PARRY_ANIM = 4177;
/** Grabs on their way in: the hit, and what its line names once it lands. */
const grabs = new WeakMap();

function grapple(run, fight) {
  const { Animation, Equipment, TimerKey } = Shared.core();
  const choice = pick(GRAPPLES);
  fight.grapple = { ...choice, slot: Equipment[choice.slot], started: cycle(), defended: false, hit: null };
  say(fight, choice.line);
  fight.npc.performAnimation(new Animation(ANIM.grapple));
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
  const item = player.getEquipment?.().getItems?.()[grip.slot];
  const name = item && item.getId() >= 0 ? item.getDefinition?.()?.getName?.() ?? grip.part : grip.part;
  const damage = randomInclusive(GRAPPLE.minDamage, GRAPPLE.maxDamage) + Effects.maxHitBonus(run);
  grip.hit = hurtBySolAttack(run, damage, { footwork: false });
  if (grip.hit) {
    grabs.set(grip.hit, { run, name, slot: grip.slot });
  } else {
    player.sendMessage(GRAPPLE_LINES.grabbed(name));
    tearOff(player, grip.slot);
  }
}

/** A grab landing: its line, the item torn off, and the hit taken fails Perfect Footwork. */
function grabLanded({ hit }) {
  const grab = grabs.get(hit);
  if (!grab) return;
  grabs.delete(hit);
  if (grab.run.solFight?.achievements) grab.run.solFight.achievements.perfectFootwork = false;
  grab.run.player.sendMessage(GRAPPLE_LINES.grabbed(grab.name));
  tearOff(grab.run.player, grab.slot);
}

/** The grabbed item into the inventory (the Wiki; see GRAPPLE_LINES for what the recordings show). */
function tearOff(player, slot) {
  const item = player.getEquipment?.().getItems?.()[slot];
  if (!item || item.getId() < 0) return;
  const { EquipPacketListener } = require("../../../src/main/typescript/elvarg/net/packet/impl/EquipPacketListener");
  EquipPacketListener.unequip(player, slot);
}

/** A slot clicked while he grapples: the item stays on, and the click is the player's answer. */
function defend(event) {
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
  if (grip.hit) Shared.core().HitQueue.dropHitsFrom(fight.npc);
  if (grip.hit) grabs.delete(grip.hit);
  player.performAnimation(new Animation(PARRY_ANIM));
  if (cycle() >= grip.started + GRAPPLE.window) {
    player.sendMessage(GRAPPLE_LINES.perfect);
    fight.maxHitUntil = cycle() + GRAPPLE.maxHitTicks;
  } else {
    player.sendMessage(GRAPPLE_LINES.defended(grip.part[0].toUpperCase() + grip.part.slice(1)));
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

/** The pool he picks from: Spears and Shields, and the specials once off cooldown (Offline_Scape). */
function nextAttack(fight) {
  if (fight.forced) return fight.forced;
  const pool = ["spear", "spear", "shield", "shield"];
  if (fight.specialCooldown <= 0) {
    if (fight.phase >= 1) pool.push("triple");
    if (fight.phase >= 2) pool.push("grapple");
  }
  return pick(pool);
}

function attack(npc) {
  const fight = fightOf(npc);
  const run = npc.__colosseumRun;
  if (!fight || run.stage !== "wave") return SPEED.spear;
  const choice = nextAttack(fight);
  fight.forced = null;
  if (choice === "spear" || choice === "shield") {
    fight.specialCooldown--;
    return aoe(run, fight, choice);
  }
  fight.specialCooldown = SPECIAL_COOLDOWN;
  fight.second = false;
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
  for (const tile of tiles) sender.sendGraphic(gfx(GFX.beam), Shared.loc(tile));
  Shared.later(run, SAND.landsAfter, () => {
    if (run.stage !== "wave") return;
    for (const tile of tiles) Hazards.addSand(run, tile, true, "sol");
  });
}

function transition(run, fight) {
  const { TimerKey } = Shared.core();
  const at = tileOf(run.player);
  const others = fight.phase === ENRAGED ? SAND.enraged - 1 : SAND.transition - 1;
  const taken = (tile) => Hazards.hasSand(run, tile) || sameTile(tile, at);
  placeSand(run, [at, ...Patterns.sandTargets(at, others, run.random, taken)]);
  if (fight.phase < ENRAGED && fight.crystals.length < CRYSTALS.length) spawnCrystal(run, fight);
  if (fight.phase === ENRAGED) fight.laserCooldown = LASER.enragedCooldown;
  fight.npc.getTimers?.().registers(TimerKey.FREEZE, 5);
  fight.npc.getCombat().setAttackDelay(SPEED.transition);
  fight.forced = "spear";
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
  if (sameTile(here, target)) {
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
  for (const tile of path) sender.sendGraphic(gfx(crystal.data.charge, tile.ring * 2, 128), Shared.loc(tile));
  const charge = fight.phase === ENRAGED ? LASER.enragedCharge : LASER.charge;
  crystal.busyUntil = run.waveTicks + charge + 2;
  Shared.later(run, charge, () => {
    if (run.stage !== "wave" || !crystal.npc.isRegistered()) return;
    crystal.npc.performAnimation(new Animation(ANIM.crystalFire));
    for (const tile of path) sender.sendGraphic(gfx(crystal.data.attack, tile.ring * 2, 128), Shared.loc(tile));
    const last = path.at(-1);
    if (last) sender.sendGraphic(gfx(GFX.crystalEnd, last.ring * 2, 80), Shared.loc(last));
    const at = tileOf(run.player);
    if (path.some((tile) => sameTile(tile, at))) run.hurt(randomInclusive(LASER.min, LASER.max), "RED", true);
  });
}

/** Every tick of wave 12: phase changes, enraged sand, the crystals. */
function tick(run) {
  const fight = run.solFight;
  if (!fight || run.stage !== "wave") return;
  if (fight.npc.getHitpoints() <= 0) {
    // Before the run sees the wave cleared this tick and clears its hazards.
    if (fight.crystals.length > 0) despawnCrystals(run, fight);
    return;
  }
  Hud.update(run);
  const phase = fight.phase;
  while (fight.phase + 1 < PHASES.length && fight.npc.getHitpoints() <= PHASES[fight.phase + 1].hp) {
    fight.phase++;
    say(fight, line(PHASES[fight.phase].variant));
    transition(run, fight);
  }
  if (fight.phase !== phase) Hud.phaseChanged(run);
  if (fight.phase === ENRAGED && --fight.enragedSandIn <= 0) {
    fight.enragedSandIn = SAND.enragedEvery;
    placeSand(run, Patterns.sandTargets(tileOf(run.player), 1, run.random, (tile) => Hazards.hasSand(run, tile)));
  }
  for (const crystal of fight.crystals) patrol(run, crystal);
  if (fight.crystals.length > 0 && --fight.laserCooldown <= 0) {
    for (const crystal of fight.crystals) fireCrystal(run, fight, crystal);
    // Counted from the charge: enraged, about 12 apart; otherwise the charge's 4 ticks and then 25-35 from the fire.
    fight.laserCooldown = fight.phase === ENRAGED ? LASER.enragedCooldown
      : LASER.charge + randomInclusive(LASER.minCooldown, LASER.maxCooldown);
  }
}

/** His death tick: the crystals play their despawn and go the tick after, not with the wave's other hazards. */
function despawnCrystals(run, fight) {
  const { Animation } = Shared.core();
  const crystals = fight.crystals;
  fight.crystals = [];
  for (const { npc } of crystals) {
    run.hazards.delete(npc);
    if (!npc.isRegistered()) continue;
    npc.performAnimation(new Animation(CRYSTAL_DESPAWN.anim));
    Shared.later(run, CRYSTAL_DESPAWN.after, () => { if (npc.isRegistered()) Shared.api().removeNpc(npc); });
  }
}

// ---------------------------------------------------------------- the end

/** He falls: his last words, and the kill counts towards how he greets you next time. */
function defeated(run) {
  const fight = run.solFight;
  if (!fight) return;
  Hud.defeated(run);
  say(fight, line("standard-dialogue-death"));
  const player = run.player;
  player.setAttribute(ATTR.KILLS, (Number(player.getAttribute(ATTR.KILLS)) || 0) + 1);
}

function playerDied(run) {
  const fight = run.solFight;
  if (fight && fight.npc.getHitpoints() > 0) say(fight, line("standard-dialogue-killing-the-player"));
}

/** The run is over: the barricade comes down. */
function cleared(run) {
  Hud.drop(run);
  const { ObjectManager } = Shared.core();
  for (const object of run.barricade ?? []) ObjectManager.deregister(object, true);
  run.barricade = [];
  run.solFight = null;
}

module.exports = function registerSolHeredit(api) {
  Shared.bind(api);
  api.persistAttribute(ATTR.ATTEMPTS);
  api.persistAttribute(ATTR.KILLS);
  api.registerNpcCombatMethodProvider([SOL], method(), { singleton: false });
  api.onCanUnequip(defend);
  api.onCombatHitRoll(parried);
  api.onCombatHitResolved(grabLanded);
  api.onCustomEvent("combat:damage-applied", Hud.damageApplied);
};

module.exports.SOL = SOL;
module.exports.ATTR = ATTR;
module.exports.PHASES = PHASES;
module.exports.begin = begin;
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
module.exports._test = { hurtBySolAttack };
