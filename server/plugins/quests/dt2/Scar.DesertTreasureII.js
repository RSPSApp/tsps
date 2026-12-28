/**
 * Desert Treasure II, Perseriya's chapter: the Scar's live effects, as rsprox 1703 (lines 83500-167000)
 * shows them. The quest file keeps its rooms and state; this unit owns what the player sees and hears:
 * the disturbance messages, the shipwreck searches, tablets and burning, the stepping-stone hops,
 * the sanguispheras' blood spell and the Leviathan's exit.
 *
 * Passage names follow the quest file (`one` = the 2160 region, `two` = 1696, `three` = 1856).
 */
const { died, landing, onTheWay, taken, watchScene } = require("../../world/Landing");
const CameraShake = require("../../interface/CameraShake.plugin");
const { createQuestScenes } = require("../QuestScenes");
const { holds, sceneLayers } = require("../../world/AtmosphereOverlay");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

/** Chat lines rsprox 1703 sends for each level of disturbance (type 0, with sound 2655). */
const DISTURBED = {
  partial: "<col=06600c>You partially disturb this level of the Scar, but there seems to be more sources of energy you should investigate.",
  further: "<col=06600c>You further disturb this level of the Scar.",
  full: "<col=06600c>You fully disturb this level of the Scar!",
};
const DISTURB_SOUND = 2655;
const FULL_DISTURB_SOUND = 1678;
const FULL_DISTURB_SHAKE = 5;
const SEARCH_SOUND = 2582;
const STONE_PLAQUE_GROUP = 748;
const TABLET_MODEL = 48279;
const SHIP_BURN_ANIM = 733;
const SHIP_BURN_SOUND = 2596;
const EJECT_LANDING_ANIM = 4367;
const EJECT_LANDING_SOUND = 1695;
const PASSAGE_ANIM = 6103;
const PASSAGE_SOUND = 2452;
const STONE_HOP_ANIM = 741;
const STONE_HOP_SOUND = 2461;
const HANDHOLD_DOWN_ANIM = 827;
const HANDHOLD_UP_ANIM = 828;
const SHIP_BURNED = "You burn the ship, causing the Scar to spit you out...";
const SHIP_TOO_DAMP = "You try to light the ship's wood, but it's too damp. You will need something else to accelerate the burning.";
const SMOKE_WARNING = "The area down this passage has filled with smoke. While your face protection will help, there will still be some risk.";
const SMOKE_PROMPT = "The area down this passage is dangerous.";
/**
 * The burnt ships' smoke in the second and the final passage (`two` and `three`). Wiki, quest page: "subsequent
 * passages will require a slayer helmet or facemask, or you will periodically choke and take 10 damage. The final
 * passage will deal damage to the player even with a facemask, although it will be reduced". rsprox 1703, the final
 * passage with a mask, landed on 7205: the line on 7606, 7656, 7806, 7856 and 7906 and 2 off the tick after, and
 * nothing on the ticks between that found the player in one of the three puzzle rooms. The line without a mask is
 * not recorded, so it is the same one.
 */
const SMOKE = {
  every: 50,
  line: "Your lungs feel the effects of the smoke.",
  unmasked: 10,
  /** Each passage's map corner, what its smoke does through a mask, and its puzzle rooms ([x, y, x, y] on that map). */
  passages: {
    two: { source: [1696, 6400], masked: 0, rooms: [
      [1731, 6418, 1755, 6423], [1731, 6424, 1752, 6429], [1732, 6412, 1752, 6417], // the axons
      [1770, 6424, 1789, 6441], [1773, 6420, 1787, 6423], // the nerve endings
      [1735, 6439, 1754, 6450], [1738, 6451, 1749, 6456], // the summoning circle
    ] },
    three: { source: [1856, 6400], masked: 2, rooms: [
      [1899, 6429, 1916, 6446], // the growths
      [1888, 6402, 1906, 6410], // the brain pillar
      [1862, 6423, 1876, 6440], // the unlit veins
    ] },
  },
};
/** Live's stoneplaque (748) lines ms1..ms11 (components 3..13) for each tablet, read with its op2. */
const TABLET_LINES = {
  28438: ["", "By order of the Praefectus Classis, all vessels are to be prepared for", "battle.", "",
    "With artefact 'Imperium' safely delivered to the east, focus must", "return to artefact 'Primus'.", "",
    "New intelligence has confirmed its location and it is expected",
    "attempts to recover it will be met with heavy resistance from", "Saradominist forces.", ""],
  28439: ["", "Incident Report #422", "", "Due to the nature of the incident, eyewitness reports are conflicting.",
    "Consensus is that while on duty guarding artefact 'Imperium',",
    "Legionary Gellius broke protocol and interacted with the artefact. This",
    "resulted in Legionary Valgus entering a frenzied state. Four",
    "legionaries were killed before Valgus was apprehended. By order of",
    "the Praefectus Classis, both Gellius and Valgus were later executed.", "", ""],
  28440: ["", "", "", "With artefact 'Imperium' safely secured, the Praefectus Classis has",
    "given consent for a day of celebration before the return voyage. All",
    "are invited to join her in her ancestral home. There, we will rejoice, for",
    "we have now secured the future of the Empire.", "", "", "", ""],
};
/** The passage-challenge flags the Scar's HUD reads; a burnt ship clears all four (rsprox 1703:113503). */
const CHALLENGE_VARBITS = [15258, 15259, 15260, 15261];

/*
 * The pathfinder room (passage `one`, source region 2160,6400), rsprox 1703:115113-120200.
 *
 * Every cerebral orb is there from the start: four pathfinders (green, 12356) and five pathbreakers
 * (orange, 12357). Each orb lights the floor round it, every tick: loc 49180 round a pathfinder,
 * 49181 round a pathbreaker, on the eight tiles about it that are floor (the cache's walls cut the
 * ring). The rest of the room's floor is electrified. A push ("Move", seq 422, sounds 2565 and
 * 3017) starts the orb two ticks later, one tile every two ticks; a pathfinder goes the way it is
 * pushed, a pathbreaker the opposite way (the Wiki's "green ... orange"). When it can go no
 * further it vanishes three ticks after its last step (sound 1197) and its ring goes with it.
 * Ending a second tick off the lit tiles (1703:5958-5960, 5980-5981) knocks the player out.
 */
const PATHFINDER = 12356;
const PATHBREAKER = 12357;
const RING_LOC = { pathfinder: 49180, pathbreaker: 49181 };
const MAZE_ONE_SOURCE = [2160, 6400];
/**
 * The room's floor from 2193,6451 (top-left) down: `#` is electrified. It is every ring tile the
 * capture lights over three attempts, plus the walkable cache floor of 2193-2208, 6434-6451 that no
 * ring happened to reach (inferred: the same floor, so the same current). 2196,6452 (where a
 * knock-out lands) and the tether's ledge at 2209,6433-6434 are outside it, as the capture's safe
 * standing there shows.
 */
const NEURON_FLOOR_X = 2193;
const NEURON_FLOOR_TOP = 6451;
const NEURON_FLOOR = [
  "#####....###.###...", // 6451
  "########.##.####...", // 6450
  ".#######.#######...", // 6449
  ".######..#######...", // 6448
  ".##..##............", // 6447
  "###..##...####.....", // 6446
  ".##..###########...", // 6445
  ".###########..##...", // 6444
  ".###########..#####", // 6443
  ".##......###..###.#", // 6442
  "###......#########.", // 6441
  "###......#######...", // 6440
  "################...", // 6439
  "#######..#######...", // 6438
  "...##....######....", // 6437
  "...##....######....", // 6436
  "..#############....", // 6435
  "..#######..#####...", // 6434
  ".............###.#.", // 6433
];
/** The orbs as the room is entered and after every knock-out (1703:5911, 5965, 5986). */
const ORB_SPAWNS = [
  ["pathfinder", 2195, 6450], ["pathfinder", 2198, 6444], ["pathfinder", 2202, 6441], ["pathfinder", 2210, 6442],
  ["pathbreaker", 2193, 6439], ["pathbreaker", 2199, 6438], ["pathbreaker", 2195, 6435], ["pathbreaker", 2207, 6437],
  ["pathbreaker", 2205, 6445],
];
/**
 * Where each push the capture makes comes to rest, keyed "x,y,dx,dy" from the orb's spawn (the
 * Wiki's route; 1703:5989-6082 and again 6094-6167). Live's stopping rule is not plain collision
 * (three of these stop on open floor), so other pushes fall back to sliding until the next tile is
 * off the floor or holds an orb (inferred).
 */
const ORB_STOPS = {
  "2195,6450,0,-1": [2195, 6441],
  "2198,6444,1,0": [2204, 6444],
  "2202,6441,0,-1": [2202, 6437],
  "2199,6438,-1,0": [2193, 6438],
  "2195,6435,1,0": [2204, 6435],
  "2207,6437,0,-1": [2207, 6434],
};
const ORB_PUSH_ANIM = 422;
const ORB_PUSH_SOUNDS = [2565, 3017];
const ORB_VANISH_SOUND = 1197;
const KNOCKED_OUT = "<col=e00a19>You get knocked out by the electrified neurons.";
const KNOCKOUT_LANDING = [2196, 6452];
const TETHER = { x: 2210, y: 6433, severed: 49393, sound: 2566, snapSound: 2383 };

/*
 * The sanguispheras' blood spell (crimson 12369, radiant 12370), rsprox 1703 ticks 5629-5728, nine casts.
 * Each plays seq 1789, area sound 106 (range 10) round the sphere and projectile 374 (launched at 20
 * cycles, landing at 46 + 5 a tile, angle 15, progress 0, heights 0 to 19). An accurate cast sends the
 * line (type 105) on its tick with graphic 375 and sound 104 timed to the landing: the eight lines
 * follow the eight such casts, and the splash at 5728 (graphic 85 at height 124, sound 227) sends none.
 * The damage shows 1 + (1 + tiles) / 3 ticks later (3 at 5 tiles, 2 at 2 and 3) and heals the sphere
 * as much, as a heal splat of the same value (5678, 5682, 5702). The recorded hits go up to 6, the
 * highest of the nine casts, so that is the spell's maximum (the definition's max hit of 1, from the
 * Wiki, is not what 1703 shows; Ours: no higher hit is known). A cast at a player praying Protect from Magic
 * splashes (graphic 85, sound 227, no line), as 1703's cast made with the prayer on does (cited in the
 * review of #10622).
 */
const SANGUISPHERA = {
  line: "<col=e00a19>The Sanguisphera leeches some of your life using blood magic.",
  anim: 1789,
  castSound: 106,
  soundRadius: 10,
  projectile: 374,
  launch: 20,
  landingBase: 46,
  landingPerTile: 5,
  angle: 15,
  heights: [0, 19],
  impact: 375,
  impactSound: 104,
  splash: 85,
  splashHeight: 124,
  splashSound: 227,
  maxHit: 6,
};
/** Hitsplat 6, the heal splat the spheres show (rsprox 1703 `hit id=6`). */
const HEAL_SPLAT = Object.freeze({ mine: 6, others: 6 });

/*
 * The summoning room (passage `two`, source region 1696,6400), rsprox 1703:142513-144545. Four
 * lesser demons (12376) kneel round the circle at 1744,6447 (seq 4630 every four ticks), each a
 * worshipper; four scarred imps (12377) feed the circle (projectile 2009, area sound 5237) and,
 * while any lives, the worshippers take no damage (the Wiki's "protection prayers"). The circle
 * summons a scarred hellhound (12379) or scarred lesser demon (12378) with spotanim 144. Each
 * worshipper killed severs a link (type 105); the fourth fully disturbs the level, breaks the
 * circle (loc 49451, map anim 775, area sound 2945), kills what it summoned and opens the passage
 * to the wreck (49418, rotation 0, at 1771,6459).
 */
const SUMMONING = {
  source: [1696, 6400],
  centre: [1744, 6447],
  worshipper: 12376,
  worshippers: [[1742, 6447], [1744, 6445], [1746, 6447], [1744, 6449]],
  imp: 12377,
  /**
   * The capture never logs the imps' spawn (it is in the passage's rebuild); these are where each
   * is first seen (1703:7208-7219). Inferred spawn tiles.
   */
  imps: [[1748, 6441], [1736, 6447], [1742, 6452], [1752, 6448]],
  worshipAnim: 4630,
  linkProjectile: 2009,
  linkSound: 5237,
  /** 1703:7717 a hellhound at 1746,6450, 7737 a lesser demon at 1742,6448: twenty ticks apart (cadence inferred). */
  summons: [[12379, 1746, 6450], [12378, 1742, 6448]],
  summonEvery: 20,
  summonSpot: 144,
  severed: "<col=06600c>You manage to sever one of the worshipper's links to the summoning circle.",
  brokenCircle: { id: 49451, x: 1743, y: 6446 },
  breakAnim: 775,
  breakSound: 2945,
  wreckPassage: { id: 49418, x: 1771, y: 6459, rotation: 0 },
};

/*
 * The first rowboat (49212, 2065,6435), rsprox 1703:98876-99962: the boarding scene. Live rebuilds
 * a copy of the Scar for it with the player where they stood (2064,6436), so it plays here in the
 * Scar's own instance: Persten (12381) comes in from the west, the camera sits south of the boat,
 * the transcript plays, then both walk back west and the scene fades to the camp.
 */
const BOARDING = {
  player: [2064, 6436],
  persten: 12381,
  perstenFrom: [2055, 6436],
  perstenTo: [2060, 6436],
  camera: [[2062, 6429, 480], [2062, 6443, 280]],
  /** Ticks from the fade out: actors in (2), camera (3), fade in (4), the first line (8). */
  at: { actors: 2, camera: 3, fadeIn: 4, talk: 8 },
  /** After the last line: both walk west, the fade out (2), the camp (4). */
  exit: { perstenTo: [2058, 6436], playerTo: [2061, 6436], fade: 2, camp: 4 },
};

const STATEMENT_BOX = 229;

/*
 * The second rowboat: the Leviathan's reveal, rsprox 1703:152877-153400. Live plays it in another
 * rebuild with the camera panning east at height 900 towards "The Leviathan?" (12221), which rises
 * as the Leviathan (12219, seq 10291, sound 7037) under the chapter title. The capture's map for
 * it is not decoded, so the scene plays over the lair the boat lands in, the orb at the boss's
 * tile and the camera kept where live keeps it from the orb (25 to 9 tiles west, 3 north).
 */
const LEVIATHAN_REVEAL = {
  dormant: 12221,
  risen: 12219,
  riseAnim: 10291,
  riseSound: 7037,
  at: [2078, 6368],
  camera: { from: -25, to: -9, north: 3, height: 900 },
  /** Ticks from the fade out (1703:8333): the lair (2), camera (3), fade in (4), title (6), rise (14), gone (16), fade (22), out (24). */
  ticks: { enter: 2, camera: 3, fadeIn: 4, title: 6, rise: 14, dormantGone: 16, fadeOut: 22, end: 24 },
};

/*
 * The Leviathan's lair (source chunk 257,792, so 2056,6336 is its corner), rsprox 1703:153488-165279.
 * The boss (12215) is already lying on 2078,6369 facing west when the lair loads (153662); the brain
 * holds (47593, 2070,6368) become the wall 49224 on the tick "The brain holds fall away..." shows
 * (153849). The island rowboat is 49215 (Escape, Quick-escape) until the kill and 49216 (no ops) from
 * the kill on (153488, 162740); 49213/49214 are the boss plugin's, after the quest.
 */
const LEVIATHAN_LAIR = {
  source: [2056, 6336],
  boss: [2078, 6369],
  bossFacing: [2064, 6369],
  holds: [2070, 6368],
  holdsWall: 49224,
  boat: [2065, 6371],
  boatRotation: 3,
  boatEscape: 49215,
  boatNoop: 49216,
  killsVarp: 3968,
};
/** rsprox 1703:163925-164083: the second hop's box (no continue) and fade, Persten on 2098,6374, the box again. */
const PERSTEN_ROWS_OUT = {
  text: "As you cross the stepping stones, Persten rows out to join you.",
  /** Ticks from the first hop: the box and fade (2), minimap off (3), Persten (5), fade in and the box (6). */
  at: { box: 2, minimap: 3, arrive: 5, fadeIn: 6 },
};

/**
 * @param api the quest's plugin API
 * @param ctx the quest's own state and helpers: setScarVarbit, enterScar, has and the attribute keys
 */
module.exports = function createScar(api, ctx) {
  const { DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, PlayerDialogue, ActionDialogue,
    ForceMovement, ForceMovementTask, TaskManager, Location, Animation } = api.core;
  const Scenes = createQuestScenes(api);

  function later(p, ticks, action) {
    TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(ticks, p); }
      execute() { this.stop(); if (p.isRegistered?.() !== false) action(); }
    })());
  }
  /** A scene the player left (a teleport, a death) stops short of its fade in: its own `black` lifts all the same, and what has taken the overlay since stays. */
  function reopen(p, black) {
    if (holds(p, black)) Scenes.fade(p, false);
  }
  function animate(p, id) { p.performAnimation?.(new Animation(id)); }
  function sound(p, id, delay = 0) { p.getPacketSender().sendSound(id, 0, delay); }
  /** A filterable chat line (message type 105). */
  function spam(p, text) {
    const sender = p.getPacketSender?.();
    if (sender?.sendTypedMessage && api.core.ChatType?.SPAM !== undefined) sender.sendTypedMessage(api.core.ChatType.SPAM, text);
    else p.sendMessage(text);
  }
  function chain(p, dialogue, then) {
    const builder = new DialogueChainBuilder().add(dialogue);
    if (then) builder.add(new ActionDialogue(1, { execute() { p.getDialogueManager().reset(); then(); } }));
    p.getDialogueManager().startDialogues(builder);
  }
  /** A message box (229), its text also in chat as type 115, as live writes every one of these. */
  function mesbox(p, text, then) { chain(p, new StatementDialogue(0, text), then); }
  /** An objectbox (193) showing the item found, with the search sound. */
  function objectBox(p, itemId, text, withSound = true) {
    if (withSound) sound(p, SEARCH_SOUND);
    chain(p, new ItemStatementDialogue(0, itemId, text));
  }
  function playerLine(p, text) { chain(p, new PlayerDialogue(0, text)); }

  /**
   * The blood spell of the Scar's sanguispheras (SANGUISPHERA above): the quest registers it for both. Made on first
   * use, so a unit built over a partial core (the lair tests) needs no combat classes.
   */
  let sanguispheraCombat = null;
  function sanguispheraCombatClass() {
    if (sanguispheraCombat) return sanguispheraCombat;
    const { MagicCombatMethod, PendingHit, Projectile, Graphic, Sound, Sounds, PrayerHandler } = api.core;
    /** The spheres already given the spell's maximum (SANGUISPHERA.maxHit). */
    const armed = new WeakSet();
    const sphereTiles = (npc, target) => Projectile.flightDistance(npc.getLocation(), target.getLocation(), target);
    const sphereLanding = (npc, target) => SANGUISPHERA.landingBase + sphereTiles(npc, target) * SANGUISPHERA.landingPerTile;
    sanguispheraCombat = class SanguispheraCombat extends MagicCombatMethod {
      start(npc, target) {
        animate(npc, SANGUISPHERA.anim);
        Sounds.playAreaSoundAt(npc, new Sound(SANGUISPHERA.castSound, 1, 0, 0), SANGUISPHERA.soundRadius);
        Projectile.createProjectile(npc, target, SANGUISPHERA.projectile, SANGUISPHERA.launch, sphereLanding(npc, target), ...SANGUISPHERA.heights)
          .withAngle(SANGUISPHERA.angle).withProgress(0).sendProjectile();
      }
      hits(npc, target) {
        if (!armed.has(npc)) {
          npc.setCombatOverride({ maxHit: SANGUISPHERA.maxHit });
          armed.add(npc);
        }
        const hit = new PendingHit(npc, target, this, { delay: 1 + Math.floor((1 + sphereTiles(npc, target)) / 3), handleAfterHitEffects: true });
        const landing = sphereLanding(npc, target);
        const prayed = target.isPlayer?.() && PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MAGIC);
        if (hit.isAccurate() && !prayed) {
          target.performGraphic(Graphic.delayed(SANGUISPHERA.impact, landing));
          if (target.isPlayer?.()) {
            spam(target, SANGUISPHERA.line);
            sound(target, SANGUISPHERA.impactSound, landing);
          }
        } else {
          target.performGraphic(Graphic.delayed(SANGUISPHERA.splash, landing, SANGUISPHERA.splashHeight));
          if (target.isPlayer?.()) sound(target, SANGUISPHERA.splashSound, landing);
        }
        return [hit];
      }
      /** The life it leeches heals the sphere, unless it died meanwhile. Ours: a 0 hit heals nothing (1703 has none). */
      handleAfterHitEffects(hit) {
        const sphere = hit.getAttacker();
        const damage = hit.getTotalDamage();
        if (!hit.isAccurate() || damage <= 0 || !sphere?.isRegistered?.() || sphere.getHitpoints() <= 0) return;
        sphere.heal(damage);
        sphere.showHitsplat(damage, HEAL_SPLAT);
      }
    };
    return sanguispheraCombat;
  }

  /** "You ... disturb this level of the Scar": a full disturbance also shakes the camera for three ticks. */
  function disturb(p, level) {
    p.sendMessage(DISTURBED[level]);
    sound(p, DISTURB_SOUND);
    if (level !== "full") return;
    sound(p, FULL_DISTURB_SOUND);
    const sender = p.getPacketSender();
    for (let slot = 0; slot < 3; slot++) CameraShake.send(sender, "atmospheric", slot, FULL_DISTURB_SHAKE, 0, 0);
    later(p, 3, () => p.getPacketSender().sendCameraReset?.());
  }

  /** Crossing one of the Scar's passages (49412 and its kin): a crawl and its sound, then the far side. */
  function crawl(p, to) {
    animate(p, PASSAGE_ANIM);
    sound(p, PASSAGE_SOUND);
    p.moveTo(to);
  }

  /** A neural teleporter: seq 547 and sound 200 as it carries the player (rsprox 1703:132040). */
  function neuralTeleport(p, to) {
    animate(p, 547);
    sound(p, 200);
    p.moveTo(to);
  }

  /** A search that hands over a passage item: the live objectbox, once while the item is carried. */
  function search(p, itemId, text, foundAttribute) {
    if (ctx.has(p, itemId)) return objectBox(p, itemId, text, false);
    // shortcut: a full bag's line is not in 1703; the server's usual one, and nothing found.
    if (p.getInventory().getFreeSlots?.() < 1 && !api.core.ItemDefinition?.forId?.(itemId)?.isStackable?.()) {
      p.sendMessage("You don't have enough inventory space.");
      return;
    }
    p.getInventory().adds(itemId, 1);
    if (foundAttribute) p.setAttribute(foundAttribute, true);
    objectBox(p, itemId, text);
  }
  const searchSkeletonKey = (p, attr) => search(p, api.core.ItemIdentifiers.SLIMY_KEY, "You search the skeleton and find a slimy key.", attr);
  const searchCrate = (p, attr) => search(p, api.core.ItemIdentifiers.TINDERBOX, "You search the crate and find a tinderbox.", attr);
  /** Crate 49201 by the catalyst: the notebook "Abyssal observations" (rsprox 1703:123690, sound 2582). */
  const searchNotebook = (p) => search(p, api.core.ItemIdentifiers.ABYSSAL_OBSERVATIONS, "You find a tattered old notebook in the crate.");
  const searchSkeletonPowder = (p, attr) => search(p, api.core.ItemIdentifiers.GUNPOWDER_2, "You search the skeleton and find a small handful of gunpowder.", attr);

  /**
   * The wreck's chest: live opens it with the slimy key carried (not used on it), with sounds 2419/52/51,
   * and keeps the key until the ship burns. Returns false when it can't open.
   */
  function openChest(p, tabletId, openAttribute) {
    const { SLIMY_KEY } = api.core.ItemIdentifiers;
    if (!p.getAttribute(openAttribute) && !ctx.has(p, SLIMY_KEY)) return false;
    if (ctx.has(p, tabletId)) {
      objectBox(p, tabletId, "You find a tablet inside the chest.", false);
      return true;
    }
    p.getInventory().adds(tabletId, 1);
    p.setAttribute(openAttribute, true);
    sound(p, 2419);
    sound(p, 52, 10);
    sound(p, 51, 45);
    chain(p, new ItemStatementDialogue(0, tabletId, "You find a tablet inside the chest."));
    return true;
  }

  /** Reading a tablet: live's stoneplaque, and on the first read the chapter's +2 (16->18, 24->26, 32->34). */
  function readTablet(p, tabletId, readAttribute, progress) {
    const lines = TABLET_LINES[tabletId];
    if (!lines) return false;
    const sender = p.getPacketSender();
    lines.forEach((line, i) => sender.sendString(line, (STONE_PLAQUE_GROUP << 16) | (3 + i)));
    sender.sendInterfaceRawModel?.((STONE_PLAQUE_GROUP << 16) | 1, TABLET_MODEL);
    sender.sendInterface(STONE_PLAQUE_GROUP);
    if (!p.getAttribute(readAttribute)) {
      p.setAttribute(readAttribute, true);
      if ((Number(p.getAttribute(ctx.SCAR_VARBIT_SENT)) || 0) < progress) ctx.setScarVarbit(p, progress);
    }
    return true;
  }

  /**
   * Burning a shipwreck (op1 "Burn", or the tinderbox on it). The gates are the transcript's
   * "attempting to burn ... prematurely" branches; the burn itself is rsprox 1703:113415-113553: the
   * gunpowder goes, seq 733, the four challenge flags clear and dt2_scar steps, then the Scar spits
   * the player out at Persten's camp (2043,6436) with seq 4367 and sound 1695, taking the slimy key.
   */
  function burnShip(p, passage) {
    const { TINDERBOX, GUNPOWDER_2, SLIMY_KEY } = api.core.ItemIdentifiers;
    if (p.getAttribute(passage.burned) || p.getAttribute(ctx.SCAR_SHIP_BURNING)) return true;
    if (!ctx.has(p, passage.tablet)) {
      playerLine(p, passage.first
        ? "I should probably look around and see if I can find anything of interest before I go burning everything."
        : "There's probably more answers lying around here. I'd better check before I burn it all.");
      return true;
    }
    if (!p.getAttribute(passage.read)) return readTablet(p, passage.tablet, passage.read, passage.readProgress);
    if (!ctx.has(p, GUNPOWDER_2)) { mesbox(p, SHIP_TOO_DAMP); return true; }
    if (!ctx.has(p, TINDERBOX)) { p.sendMessage("You need a tinderbox to light the gunpowder."); return true; }
    p.getInventory().deleteNumber(GUNPOWDER_2, 1);
    p.setAttribute(passage.burned, true);
    p.setAttribute(ctx.SCAR_SHIP_BURNING, true);
    const stillComing = onTheWay(p);
    animate(p, SHIP_BURN_ANIM);
    ctx.setScarVarbit(p, passage.value);
    CHALLENGE_VARBITS.forEach((id) => p.getPacketSender().sendVarbit(id, 0));
    const queue = p.getMovementQueue?.();
    queue?.reset?.();
    queue?.setBlockMovement?.(true);
    const screen = sceneLayers(p);
    let hidden = false; // the minimap, by this scene
    later(p, 3, () => {
      p.sendMessage(SHIP_BURNED);
      if (!stillComing()) return;
      screen.darken(() => Scenes.fade(p, true));
      hidden = true;
      p.getPacketSender().sendVarbit(6719, 2);
    });
    later(p, 6, () => { for (let i = 0; i < 5; i++) sound(p, SHIP_BURN_SOUND, i * 30); });
    later(p, 10, () => {
      p.setAttribute(ctx.SCAR_SHIP_BURNING, false);
      const maze = p.getAttribute(passage.area);
      if (maze && !maze.isDestroyed?.()) {
        maze.leave?.(p, false);
        maze.destroy?.();
      }
      p.setAttribute(passage.area, null);
      passage.leave?.(p);
      p.getMovementQueue?.().setBlockMovement?.(false);
      // Teleported out or dead meanwhile: the Scar does not spit them out, and they keep the key.
      if (!stillComing()) {
        reopen(p, screen.black());
        if (hidden) p.getPacketSender().sendVarbit(6719, 0);
        return;
      }
      screen.show(() => Scenes.fade(p, false));
      const camp = ctx.enterScar(p);
      p.moveTo(camp.tile(43, 36, 0));
      if (ctx.has(p, SLIMY_KEY)) p.getInventory().deleteNumber(SLIMY_KEY, 1);
      animate(p, EJECT_LANDING_ANIM);
      sound(p, EJECT_LANDING_SOUND);
      p.getPacketSender().sendVarbit(6719, 0);
    });
    return true;
  }

  /**
   * Stepping stones: one click, a two-tile exact move per hop every two ticks with seq 741 and
   * sound 2461 (entry stones rsprox 1703:98175, the Leviathan's 163782/163931). `then` runs on landing. Whoever has died or been
   * taken elsewhere on the way is not brought back by a landing, and the next hop is only for one who stands on its stone.
   */
  function hopStones(p, start, dx, hops, then) {
    const direction = dx > 0 ? 1 : 3;
    p.getMovementQueue?.().reset?.();
    p.moveTo(start);
    const hop = (index) => {
      const from = new Location(start.getX() + dx * index, start.getY(), start.getZ?.() ?? 0);
      const landed = () => !died(p) && p.getLocation().getX() === from.getX() + dx && p.getLocation().getY() === from.getY();
      sound(p, STONE_HOP_SOUND);
      TaskManager.submit(landing(new ForceMovementTask(p, 2, new ForceMovement(from, new Location(dx, 0, 0), 30, 45, direction, STONE_HOP_ANIM)),
        p, onTheWay(p)));
      if (index + 1 < hops) later(p, 2, () => landed() && hop(index + 1));
      else if (then) later(p, 2, () => landed() && then());
    };
    hop(0);
  }

  /** The handholds out of the Leviathan's lair (47594): seq 827 and the step onto the ledge. */
  function climbHandholds(p, to) {
    animate(p, HANDHOLD_DOWN_ANIM);
    const stillComing = onTheWay(p);
    later(p, 1, () => stillComing() && p.moveTo(to));
  }

  /**
   * The brain holds into the lair (47593): seq 828, then a tick later the move, the line and the holds
   * gone (wall 49224 in their place, rsprox 1703:153849), then the fight. Used once per lair.
   */
  function useBrainHolds(p, area, to, then) {
    if (area.dt2BrainHoldsUsed) return;
    area.dt2BrainHoldsUsed = true;
    animate(p, HANDHOLD_UP_ANIM);
    const stillComing = onTheWay(p);
    later(p, 1, () => {
      if (!stillComing()) return void (area.dt2BrainHoldsUsed = false);
      p.moveTo(to);
      spam(p, "The brain holds fall away as you use them.");
      if (!area.isDestroyed?.()) replaceLairLoc(area, LEVIATHAN_LAIR.holds, LEVIATHAN_LAIR.holdsWall, 0);
      then?.();
    });
  }

  /** The quest kill counts as the boss's first kill: live sends the same line and varp 3968 as Leviathan.plugin. */
  function announceLeviathanKill(p) {
    const own = (Math.trunc(Number(p.getAttribute("leviathan:kills"))) || 0) + 1;
    let announced = false;
    const announce = (kills) => {
      announced = true;
      sendBossKillCount(p, `Your Leviathan kill count is: <col=ff0000>${kills}</col>.`);
    };
    // In the kill count, in no task.
    const request = { player: p, monster: "Leviathan, The", count: own, announce, quest: true };
    api.emitCustomEvent("combat-achievements:kill", request);
    const kills = Number.isInteger(request.total) ? request.total : own;
    if (!announced) announce(kills);
    p.setAttribute("leviathan:kills", kills);
    p.getPacketSender().sendConfig(LEVIATHAN_LAIR.killsVarp, kills);
  }

  // ---- The Leviathan's lair ----

  const lairTile = (area, [x, y]) => sourceTile(area, LEVIATHAN_LAIR.source, x, y);
  /** A loc of the lair swapped in place for this instance (the boss plugin's replaceLoc). */
  function replaceLairLoc(area, at, id, rotation) {
    const { ObjectManager, GameObject } = api.core;
    const location = lairTile(area, at);
    const current = ObjectManager.objectsAt?.(location)?.find?.((o) => o.getType() === 10 && o.getPrivateArea?.() === area)
      ?? area.getTemplateObject?.(location, 10);
    if (current?.getId?.() === id) return current;
    const object = new GameObject(id, location, 10, current?.getFace?.() ?? rotation, area);
    if (current) ObjectManager.replaceInPlace(current, object);
    else ObjectManager.register(object, true);
    area.add?.(object);
    return object;
  }
  /** The island rowboat: Escape until the kill, the inert boat after it (1703:153488, 162740). */
  function setLairBoat(area, killed) {
    return replaceLairLoc(area, LEVIATHAN_LAIR.boat, killed ? LEVIATHAN_LAIR.boatNoop : LEVIATHAN_LAIR.boatEscape, LEVIATHAN_LAIR.boatRotation);
  }
  /** Escape asks first, Quick-escape doesn't (the boss plugin's capture wording; the quest's is not in 1703). */
  function escapeLair(p, quick, leave) {
    if (quick) return leave();
    api.sendMultiChatboxPrompt(p, "Are you sure you want to leave?", "Yes.", () => {
      p.getPacketSender().sendInterfaceRemoval?.();
      leave();
    }, "No.", () => p.getPacketSender().sendInterfaceRemoval?.());
  }
  /** The boss as the lair loads: lying on its tile facing west, not attackable until the brain holds. */
  function spawnRestingLeviathan(p, area, id) {
    const npc = spawnOwned(p, area, id, lairTile(area, LEVIATHAN_LAIR.boss), true);
    npc.__dt2Leviathan = true;
    npc.__dt2LeviathanResting = true;
    npc.setPositionToFace?.(lairTile(area, LEVIATHAN_LAIR.bossFacing));
    return npc;
  }

  /**
   * Crossing the stones after the kill: on the second hop the box (no continue) and a fade; Persten
   * (`arrive`) comes on 2098,6374 three ticks later; then the fade in and the box to continue. The
   * talk waits for a click on him.
   */
  function perstenRowsOut(p, arrive) {
    const { at, text } = PERSTEN_ROWS_OUT;
    const screen = sceneLayers(p), from = p.getLocation(), [x, y] = [from.getX(), from.getY()];
    // By the distance, not `onTheWay`: the hops themselves move the player.
    const here = () => !died(p) && Math.max(Math.abs(p.getLocation().getX() - x), Math.abs(p.getLocation().getY() - y)) <= 16;
    later(p, at.box, () => {
      if (!here()) return;
      p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new ActionDialogue(0, { execute: () => StatementDialogue.send(p, text, false) }, true)));
      screen.darken(() => Scenes.fade(p, true));
    });
    later(p, at.minimap, () => { if (here()) Scenes.controls(p, true); });
    later(p, at.arrive, () => here() && arrive());
    later(p, at.fadeIn, () => {
      Scenes.controls(p, false);
      p.getMovementQueue?.()?.setBlockMovement?.(taken(p)); // a death or a teleport under way lets go of them itself
      if (!here()) return reopen(p, screen.black());
      screen.show(() => Scenes.fade(p, false));
      mesbox(p, text);
    });
  }

  /**
   * The memory room's fourth growth (rsprox 1703:103470-103688): sound 2195 and a fade, out to
   * 1913,6426 with the room's dry passages (49419) in place, then the partial disturbance.
   */
  function finishMemoryRoom(p, { area, exit, passages, done }) {
    const stillComing = onTheWay(p);
    sound(p, 2195);
    const screen = sceneLayers(p, Scenes.fade(p, true));
    later(p, 4, () => {
      // Teleported out or dead meanwhile: the room isn't left, the growths can be touched again, and the screen opens.
      if (!stillComing()) return reopen(p, screen.black());
      p.moveTo(exit);
      for (const passage of passages) {
        area?.add?.(passage);
        p.getPacketSender().sendObject(passage);
      }
      screen.show(() => Scenes.fade(p, false));
      const inRoom = onTheWay(p);
      later(p, 2, () => {
        done();
        if (inRoom()) disturb(p, "partial");
      });
    });
  }

  /** The smoke-filled passage's warning, then live's option box (rsprox 1703:134621-134687). */
  function smokeWarning(p, enter) {
    mesbox(p, SMOKE_WARNING, () => api.sendMultiChatboxPrompt(p, SMOKE_PROMPT, "I'll be alright.", enter, "I'll come back later.", () => {}));
  }

  /** Each tick of a smoke-filled passage: the count starts at the landing and runs on through the puzzle rooms. */
  function smokeTick(p, area, passage) {
    area.smokeTicks = (area.smokeTicks ?? -1) + 1;
    if (area.smokeTicks <= 1 || area.smokeTicks % SMOKE.every !== 1) return;
    const { source, masked, rooms } = SMOKE.passages[passage];
    const [x, y] = toSource(area, source, p.getLocation());
    if (rooms.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)) return;
    const damage = require("../../skills/Mining.plugin.js").wearsBreathingFilter(p) ? masked : SMOKE.unmasked;
    if (damage <= 0) return;
    spam(p, SMOKE.line);
    later(p, 1, () => {
      if (p.getPrivateArea?.() !== area || !(p.getHitpoints() > 0)) return;
      p.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED)]);
    });
  }

  /** An NPC only `p` sees, in `area`, added as the quest file adds its own. */
  function spawnOwned(p, area, id, tile, scripted = false) {
    const npc = api.core.NPC.create(id, tile);
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    if (scripted) npc.setScriptedMovement?.(true);
    npc.__skipDefaultRespawn = true;
    area?.add?.(npc);
    api.core.World.getAddNPCQueue().push(npc);
    return npc;
  }
  function despawn(area, npc) {
    if (!npc) return;
    const add = api.core.World.getAddNPCQueue();
    for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
    const remove = api.core.World.getRemoveNPCQueue();
    if (npc.isRegistered?.() !== false && !remove.includes(npc)) remove.push(npc);
    area?.remove?.(npc);
  }
  const sourceTile = (area, [baseX, baseY], x, y) => area.tile(x - baseX, y - baseY, 0);
  const toSource = (area, [baseX, baseY], location) =>
    [location.getX() - area.getBaseX() + baseX, location.getY() - area.getBaseY() + baseY];
  function areaSound(p, id, tile, radius = 10) {
    p.getPacketSender().sendAreaSound?.(id, tile.getX(), tile.getY(), tile.getZ?.() ?? 0, 1, 0, radius);
  }

  // ---- The pathfinder room ----

  const onNeuronFloor = (x, y) => NEURON_FLOOR[NEURON_FLOOR_TOP - y]?.[x - NEURON_FLOOR_X] === "#";
  const mazeOneTile = (area, x, y) => sourceTile(area, MAZE_ONE_SOURCE, x, y);
  function neuronState(area) {
    if (!area.neuron) area.neuron = { orbs: [], rings: new Map(), tick: 0, offTicks: 0, knockout: false };
    return area.neuron;
  }
  /** Lit tiles: the floor tiles about each orb, keyed "x,y" to the loc that lights them. */
  function ringTiles(state) {
    const tiles = new Map();
    for (const orb of state.orbs) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if ((dx || dy) && onNeuronFloor(orb.x + dx, orb.y + dy)) tiles.set(`${orb.x + dx},${orb.y + dy}`, RING_LOC[orb.kind]);
        }
      }
    }
    return tiles;
  }
  function ringLoc(area, key, id) {
    const [x, y] = key.split(",").map(Number);
    return new api.core.GameObject(id, mazeOneTile(area, x, y), 10, 0, area);
  }
  function syncRings(p, area) {
    const state = neuronState(area);
    const next = ringTiles(state);
    const sender = p.getPacketSender();
    for (const [key, id] of state.rings) if (!next.has(key)) sender.sendObjectRemoval?.(ringLoc(area, key, id));
    for (const [key, id] of next) if (state.rings.get(key) !== id) sender.sendObject?.(ringLoc(area, key, id));
    state.rings = next;
  }
  /** The orbs gone, with a 1197 where each stood when `withSound` (the tether, 1703:6175). */
  function clearNeuronOrbs(p, area, withSound = false) {
    const state = neuronState(area);
    for (const orb of state.orbs.splice(0)) {
      if (withSound) areaSound(p, ORB_VANISH_SOUND, mazeOneTile(area, orb.x, orb.y));
      despawn(area, orb.npc);
    }
    syncRings(p, area);
  }
  /** All nine orbs at their spawns, as the room starts and after each knock-out. */
  function spawnNeuronOrbs(p, area) {
    const state = neuronState(area);
    clearNeuronOrbs(p, area);
    state.orbs = ORB_SPAWNS.map(([kind, x, y]) => ({
      kind, x, y, moving: false,
      npc: spawnOwned(p, area, kind === "pathfinder" ? PATHFINDER : PATHBREAKER, mazeOneTile(area, x, y), true),
    }));
    for (const orb of state.orbs) orb.npc.__dt2NeuronOrb = orb;
    state.offTicks = 0;
    syncRings(p, area);
    return state.orbs;
  }
  function neuronOrb(area, npc) {
    return area?.neuron?.orbs.find((orb) => orb.npc === npc) ?? null;
  }
  /** "Move" on an orb from beside it (orthogonally; a diagonal push is ignored, inferred). */
  function pushNeuronOrb(p, area, npc) {
    const state = area?.neuron;
    const orb = neuronOrb(area, npc);
    if (!orb) return false;
    if (state.knockout || orb.moving || orb.vanishAt !== undefined) return true;
    const [px, py] = toSource(area, MAZE_ONE_SOURCE, p.getLocation());
    const dx = orb.x - px, dy = orb.y - py;
    if (Math.abs(dx) + Math.abs(dy) !== 1) return true;
    p.setPositionToFace?.(npc.getLocation?.());
    animate(p, ORB_PUSH_ANIM);
    ORB_PUSH_SOUNDS.forEach((id) => sound(p, id));
    const sign = orb.kind === "pathbreaker" ? -1 : 1;
    orb.dx = dx * sign;
    orb.dy = dy * sign;
    orb.stop = ORB_STOPS[`${orb.x},${orb.y},${orb.dx},${orb.dy}`] ?? null;
    orb.moving = true;
    orb.nextMove = state.tick + 2;
    return true;
  }
  function knockOut(p, area) {
    const state = neuronState(area);
    state.knockout = true;
    state.offTicks = 0;
    const queue = p.getMovementQueue?.();
    queue?.reset?.();
    queue?.setBlockMovement?.(true);
    const stillComing = onTheWay(p);
    // 1703:5960-5966: the message, spotanim 560, seq 3170 and sound 577; seq 836; the fade; back at
    // 2196,6452 saying "Ouch!" as the orbs reset; then the hit (7 in the capture; the Wiki's 5-10).
    p.sendMessage(KNOCKED_OUT);
    p.performGraphic?.(new api.core.Graphic(560));
    animate(p, 3170);
    sound(p, 577);
    later(p, 1, () => animate(p, 836));
    const screen = sceneLayers(p);
    later(p, 3, () => { if (stillComing()) screen.darken(() => Scenes.fade(p, true, 25)); });
    later(p, 5, () => {
      p.getMovementQueue?.()?.setBlockMovement?.(false);
      state.knockout = false;
      // Teleported out or dead meanwhile: the room does not take them back, nor strike them, and the screen opens.
      if (!stillComing()) return reopen(p, screen.black());
      screen.show(() => Scenes.fade(p, false));
      animate(p, -1); // rsprox 1703 t5965, 5986 and 6090; 836 lies there for over six minutes
      if (!area.isDestroyed?.()) {
        p.moveTo(mazeOneTile(area, ...KNOCKOUT_LANDING));
        spawnNeuronOrbs(p, area);
      }
      p.forceChat?.("Ouch!");
      // Asked anew: the room's own move above is not the player leaving.
      const stillHere = onTheWay(p);
      later(p, 1, () => stillHere() && p.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([
        new api.core.HitDamage(5 + Math.floor(Math.random() * 6), api.core.HitMask.RED),
      ]));
    });
  }
  /** One tick of the room, from the passage's area process: the orbs move, the rings follow, the floor bites. */
  function neuronTick(p, area) {
    const state = area?.neuron;
    if (!state) return;
    state.tick++;
    for (const orb of [...state.orbs]) {
      if (orb.vanishAt !== undefined) {
        if (state.tick < orb.vanishAt) continue;
        state.orbs.splice(state.orbs.indexOf(orb), 1);
        areaSound(p, ORB_VANISH_SOUND, mazeOneTile(area, orb.x, orb.y));
        despawn(area, orb.npc);
        continue;
      }
      if (!orb.moving || state.tick < orb.nextMove) continue;
      const nx = orb.x + orb.dx, ny = orb.y + orb.dy;
      const stopped = orb.stop
        ? orb.x === orb.stop[0] && orb.y === orb.stop[1]
        : !onNeuronFloor(nx, ny) || state.orbs.some((other) => other !== orb && other.x === nx && other.y === ny);
      if (stopped) {
        orb.moving = false;
        orb.vanishAt = state.tick + 1;
        continue;
      }
      orb.x = nx;
      orb.y = ny;
      orb.nextMove = state.tick + 2;
      const tile = mazeOneTile(area, nx, ny);
      api.core.PathFinder?.calculateWalkRoute?.(orb.npc, tile.getX(), tile.getY());
    }
    syncRings(p, area);
    if (state.knockout) return;
    const [px, py] = toSource(area, MAZE_ONE_SOURCE, p.getLocation());
    const lit = state.orbs.some((orb) => Math.abs(orb.x - px) <= 1 && Math.abs(orb.y - py) <= 1);
    state.offTicks = onNeuronFloor(px, py) && !lit ? state.offTicks + 1 : 0;
    if (state.offTicks >= 2) knockOut(p, area);
  }
  /**
   * The abyssal tether (49179, 2210,6433), 1703:6173-6175: seq 422 and sound 2566; next tick it
   * snaps (loc 49393, rotation 3, sound 2383) with the partial disturbance; the tick after, every
   * orb goes. `done` saves the room at once.
   */
  function severTether(p, area, done) {
    animate(p, ORB_PUSH_ANIM);
    sound(p, TETHER.sound);
    done();
    later(p, 1, () => {
      if (area && !area.isDestroyed?.()) {
        const snapped = new api.core.GameObject(TETHER.severed, mazeOneTile(area, TETHER.x, TETHER.y), 10, 3, area);
        area.add?.(snapped);
        p.getPacketSender().sendObject?.(snapped);
      }
      sound(p, TETHER.snapSound);
      disturb(p, "partial");
    });
    later(p, 2, () => { if (area?.neuron) clearNeuronOrbs(p, area, true); });
  }

  // ---- The summoning room ----

  const alive = (npc) => !!npc && npc.isRegistered?.() !== false && (npc.getHitpoints?.() ?? 1) > 0;
  /** Spawns the room into `owned` (scarSummonImps / scarSummonDemons, the quest's protection and death hooks). */
  function startSummoningRoom(p, area, owned) {
    const tile = (x, y) => sourceTile(area, SUMMONING.source, x, y);
    const centre = tile(...SUMMONING.centre);
    owned.scarSummonDemons = SUMMONING.worshippers.map(([x, y]) => {
      const npc = spawnOwned(p, area, SUMMONING.worshipper, tile(x, y), true);
      npc.__dt2SummonDemon = true;
      npc.setPositionToFace?.(centre);
      return npc;
    });
    owned.scarSummonImps = SUMMONING.imps.map(([x, y]) => {
      const npc = spawnOwned(p, area, SUMMONING.imp, tile(x, y));
      npc.__dt2SummonImp = true;
      return npc;
    });
    owned.scarSummoned = [];
    area.summoning = { tick: 0, owned, next: 0 };
  }
  function summoningTick(p, area) {
    const state = area?.summoning;
    if (!state || state.done) return;
    state.tick++;
    const { owned } = state;
    const tile = (x, y) => sourceTile(area, SUMMONING.source, x, y);
    const centre = tile(...SUMMONING.centre);
    const worshippers = (owned.scarSummonDemons ?? []).filter(alive);
    if (state.tick % 4 === 0) worshippers.forEach((npc) => npc.performAnimation?.(new Animation(SUMMONING.worshipAnim)));
    if (state.tick % 2 === 0) {
      for (const imp of (owned.scarSummonImps ?? []).filter(alive)) {
        p.getPacketSender().sendProjectile?.(imp.getLocation(), centre, 0, 40, SUMMONING.linkProjectile, 0, 0, null, 0, 25);
        areaSound(p, SUMMONING.linkSound, imp.getLocation(), 3);
      }
    }
    owned.scarSummoned = (owned.scarSummoned ?? []).filter(alive);
    if (worshippers.length && state.tick % SUMMONING.summonEvery === 0 && owned.scarSummoned.length < SUMMONING.summons.length) {
      const [id, x, y] = SUMMONING.summons[state.next++ % SUMMONING.summons.length];
      const npc = spawnOwned(p, area, id, tile(x, y));
      npc.performGraphic?.(new api.core.Graphic(SUMMONING.summonSpot));
      npc.getCombat?.()?.attack?.(p);
      owned.scarSummoned.push(npc);
    }
  }
  /** A worshipper's death: the severed link; the fourth breaks the circle (1703:7786-7793). */
  function worshipperKilled(p, area, owned, complete) {
    spam(p, SUMMONING.severed);
    if ((owned.scarSummonDemons ?? []).some(alive)) return false;
    if (area?.summoning) area.summoning.done = true;
    complete();
    disturb(p, "full");
    if (area && !area.isDestroyed?.()) {
      const tile = (x, y) => sourceTile(area, SUMMONING.source, x, y);
      const { id, x, y } = SUMMONING.brokenCircle;
      const circle = new api.core.GameObject(id, tile(x, y), 10, 0, area);
      area.add?.(circle);
      p.getPacketSender().sendObject?.(circle);
      const centre = tile(...SUMMONING.centre);
      p.getPacketSender().sendGraphic?.(new api.core.Graphic(SUMMONING.breakAnim), centre);
      areaSound(p, SUMMONING.breakSound, centre);
    }
    for (const npc of (owned.scarSummoned ?? []).filter(alive)) {
      npc.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([new api.core.HitDamage(npc.getHitpoints?.() ?? 1, api.core.HitMask.RED)]);
    }
    owned.scarSummoned = [];
    return true;
  }
  /** The wreck passage the broken circle leaves (49418, rotation 0 in live). */
  function wreckPassage(area) {
    const { id, x, y, rotation } = SUMMONING.wreckPassage;
    return new api.core.GameObject(id, sourceTile(area, SUMMONING.source, x, y), 10, rotation, area);
  }

  // ---- The rowboat scenes ----

  function cinematic(p, on) {
    Scenes.controls(p, on, true);
    if (on) Scenes.hideTabs(p);
    else Scenes.restoreTabs(p);
  }
  function camera(p, [mx, my, mh], [lx, ly, lh], toTile, rates = Scenes.CAMERA_RATES) {
    const move = toTile(mx, my), look = toTile(lx, ly);
    p.getPacketSender().sendCameraMoveTo?.(move.getX(), move.getY(), mh, rates);
    p.getPacketSender().sendCameraLookAt?.(look.getX(), look.getY(), lh, rates);
  }
  /**
   * The first boarding: `talk` opens the transcript at the capture's tick; its closing action
   * (4b6oDl) calls endBoardingScene. `area` is the Scar camp (source 2000,6400). Whoever dies in the scene, is taken elsewhere or
   * loses Persten's talk is let go at once, and the boat plays it again.
   */
  function boardingScene(p, area, talk) {
    const toTile = (x, y) => area.tile(x - 2000, y - 6400, 0);
    p.getMovementQueue?.()?.reset?.();
    p.setPositionToFace?.(toTile(BOARDING.player[0] + 1, BOARDING.player[1]));
    const screen = sceneLayers(p, Scenes.fade(p, true));
    Scenes.hold(p);
    const scene = { area, screen, held: false };
    let there = onTheWay(p), talking = false;
    p.__dt2BoardingScene = scene;
    const over = () => p.__dt2BoardingScene !== scene, letGo = (here) => leaveBoat(p, scene, here);
    watchScene(p, later, { over, there: () => there(), talking: () => talking, letGo });
    const step = (ticks, action) => later(p, ticks, () => over() || (there() ? action() : letGo(false)));
    step(BOARDING.at.actors, () => {
      cinematic(p, true);
      scene.held = true;
      p.moveTo(toTile(...BOARDING.player));
      there = onTheWay(p); // the scene's own move is not the player leaving
      scene.persten = spawnOwned(p, area, BOARDING.persten, toTile(...BOARDING.perstenFrom));
      scene.persten.setPositionToFace?.(toTile(...BOARDING.player));
    });
    step(BOARDING.at.camera, () => camera(p, BOARDING.camera[0], BOARDING.camera[1], toTile));
    step(BOARDING.at.fadeIn, () => {
      screen.lift(() => Scenes.fade(p, false));
      scene.persten?.getMovementQueue?.()?.addCheckpoint?.(toTile(...BOARDING.perstenTo));
    });
    step(BOARDING.at.talk, () => {
      p.setPositionToFace?.(toTile(...BOARDING.perstenTo));
      talk();
      talking = true;
    });
  }
  /** What the boat's scene has taken goes back: Persten of the scene, her talk, the tabs, the minimap, their feet, the camera and the screen. */
  function leaveBoat(p, scene, here) {
    if (p.__dt2BoardingScene === scene) p.__dt2BoardingScene = null;
    despawn(scene.area, scene.persten);
    p.getDialogueManager().reset();
    p.getPacketSender().sendInterfaceRemoval?.();
    if (scene.held) {
      cinematic(p, false);
      p.getMovementQueue?.()?.setBlockMovement?.(taken(p)); // a death or a teleport under way lets go of them itself
      p.getPacketSender().sendCameraReset?.();
    }
    scene.screen.lift(() => Scenes.fade(p, false), here);
  }
  /** After "Absolutely! Come, I'll explain back at my camp.": the walk west, the fade, then `atCamp`. */
  function endBoardingScene(p, atCamp) {
    const scene = p.__dt2BoardingScene;
    p.__dt2BoardingScene = null;
    const area = scene?.area;
    if (!area) return atCamp();
    const toTile = (x, y) => area.tile(x - 2000, y - 6400, 0);
    scene.persten?.getMovementQueue?.()?.addCheckpoint?.(toTile(...BOARDING.exit.perstenTo));
    p.getMovementQueue?.()?.addCheckpoint?.(toTile(...BOARDING.exit.playerTo));
    const there = onTheWay(p);
    let over = false;
    const letGo = () => { over = true; leaveBoat(p, scene, false); };
    watchScene(p, later, { over: () => over, there, letGo });
    const step = (ticks, action) => later(p, ticks, () => over || (there() ? action() : letGo()));
    step(BOARDING.exit.fade, () => scene.screen.darken(() => Scenes.fade(p, true)));
    step(BOARDING.exit.camp, () => {
      over = true;
      despawn(area, scene.persten);
      cinematic(p, false);
      p.getPacketSender().sendCameraReset?.();
      atCamp();
      scene.screen.lift(() => Scenes.fade(p, false));
    });
  }
  /**
   * The ride to the Leviathan. `enterLair()` moves the player into the lair (returning its area);
   * `title()` shows "The Leviathan". The camera's pan is a slow cam_moveto here (live uses
   * cam_moveto_cycles over 600 client cycles; the rate is inferred to cover the 16 tiles in that time).
   */
  function leviathanReveal(p, enterLair, title, revealed) {
    const { ticks, at: [bx, by], camera: { from, to, north, height } } = LEVIATHAN_REVEAL;
    p.getMovementQueue?.()?.reset?.();
    const screen = sceneLayers(p, Scenes.fade(p, true));
    Scenes.hold(p);
    let stillThere = onTheWay(p), area = null, orb = null, risen = null;
    const toTile = (x, y) => area.tile(x - 2056, y - 6336, 0);
    const moments = {
      [ticks.enter]: () => {
        area = enterLair();
        stillThere = onTheWay(p); // asked anew: the boat's own move is not the player leaving
        cinematic(p, true);
        orb = spawnOwned(p, area, LEVIATHAN_REVEAL.dormant, toTile(bx, by), true);
        orb.setPositionToFace?.(toTile(bx - 30, by));
      },
      [ticks.camera]: () => camera(p, [bx + from, by + north, height], [bx + from + 1, by + north, height - 1], toTile),
      [ticks.fadeIn]: () => {
        screen.show(() => Scenes.fade(p, false));
        camera(p, [bx + to, by + north, height], [bx + to + 1, by + north, height - 1], toTile, { rate: 4, rate2: 0 });
      },
      [ticks.title]: () => title(screen),
      [ticks.rise]: () => {
        risen = spawnOwned(p, area, LEVIATHAN_REVEAL.risen, toTile(bx, by), true);
        risen.performAnimation?.(new Animation(LEVIATHAN_REVEAL.riseAnim));
        sound(p, LEVIATHAN_REVEAL.riseSound);
      },
      [ticks.dormantGone]: () => despawn(area, orb),
      [ticks.fadeOut]: () => screen.darken(() => Scenes.fade(p, true)),
    };
    let tick = 0;
    // One task with a key of its own: a TaskManager.cancelTasks(player) elsewhere must not leave the player in the scene.
    TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(1, {}); }
      execute() {
        if (p.isRegistered?.() === false) return this.stop();
        tick++;
        // Asked on every tick, so whoever teleports out or dies gets their own camera, tabs and screen back at once, not at the
        // scene's end. The boat does not take a player whose teleport has begun.
        const there = stillThere() && !(area === null && taken(p));
        if (there && tick < ticks.end) return moments[tick]?.();
        this.stop();
        despawn(area, risen);
        despawn(area, orb);
        p.getDialogueManager?.()?.reset?.();
        p.getPacketSender().closeInterface?.(STATEMENT_BOX); // the empty one `hold` opened (1703:8357, 162:565)
        if (area) {
          cinematic(p, false); // the death holds one who has died, in the same tick
          p.getPacketSender().sendCameraReset?.();
        }
        // The lair as live loads it after the reveal: the boss already lying there (1703:153662).
        if (there && !area.isDestroyed?.()) revealed?.(area);
        if (there) ctx.openAfterLanding(p, screen.black());
        else reopen(p, screen.black());
      }
    })());
  }

  return {
    DISTURBED, SHIP_BURNED, SMOKE_WARNING, SMOKE, TABLET_LINES, CHALLENGE_VARBITS,
    PATHFINDER, PATHBREAKER, KNOCKED_OUT, ORB_SPAWNS, SUMMONING, BOARDING, LEVIATHAN_REVEAL, LEVIATHAN_LAIR,
    PERSTEN_ROWS_OUT,
    get SanguispheraCombat() { return sanguispheraCombatClass(); },
    setLairBoat, escapeLair, spawnRestingLeviathan, perstenRowsOut,
    onNeuronFloor, spawnNeuronOrbs, clearNeuronOrbs, pushNeuronOrb, neuronTick, neuronOrb, severTether,
    startSummoningRoom, summoningTick, worshipperKilled, wreckPassage, boardingScene, endBoardingScene, leviathanReveal,
    later, animate, sound, spam, mesbox, objectBox, playerLine, disturb, crawl, neuralTeleport, searchSkeletonKey, searchCrate, searchSkeletonPowder, searchNotebook,
    openChest, readTablet, burnShip, hopStones, climbHandholds, useBrainHolds, announceLeviathanKill, smokeWarning, smokeTick, finishMemoryRoom,
    /** `clear`: how far the screen opens, or was open (255: all of it). Returns the fade's mount. */
    fade: (p, out, clear = 255) => Scenes.fade(p, out, 50, clear),
    controls: (p, held) => Scenes.controls(p, held),
  };
};
