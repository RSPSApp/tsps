/**
 * Legends' Quest, the trials between the shaman's room and the winch: the crevice behind the bookcase,
 * the locked gate, the three boulders, the heavy gate, the jagged wall and the gate with the orb.
 * Registered by Caves.LegendsQuest.js, which hands over its kit.
 *
 * Every text, kind of message, animation, sound, loc change and tick gap below is the user's capture
 * "Legends' Quest" (rev 243) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - Bookcase 2911 (t1935-1962, t4485-4493, t6484-6492): the box, the menu, "No thanks!", and the squeeze through with its
 *   exact move. Wiki for the 50 Agility and for the crevice 2918 on the way back.
 * - Locked gate 2912/2913: Open (t1968-1973), Search with a lockpick (t1978-1999, t4547, t6506), the swing and its
 *   close two ticks later. Wiki for 50 Thieving and the lever on the far side.
 * - Boulders 2919-2921 (t2002-2033, t4570-4604, t6525-6565): the swing of the pick, the smash two
 *   ticks in, the rubble for seven ticks, the step out, "Another boulder drops down behind you.",
 *   and a failed swing. Wiki for 52 Mining and the Mining level a failure costs.
 * - Heavy gate 2922/2923 (t2043-2085, t4608-4621, t6570-6610): the boxes, the menu, the shouts, a
 *   failure and its Strength loss, a success and the swing. Wiki for 50 Strength, the other shout and
 *   the boxes left out on the way back.
 * - Jagged wall 2926 (t2184-2198, t4650, t6638): both ways. Wiki for 50 Agility, the success chance and
 *   the three lines of a failed jump.
 * - Gate with the orb 2930 (t4674-4720, t6660-6674): Search and its three answers, Open, a Charge Orb
 *   spell. Wiki for the pull back through from the far side.
 */
const PLANE = 0;

const SEQ = Object.freeze({
  REACH: 832, // human_pickuptable
  PUSH: 810,
  CROUCH: 827,
  SQUEEZE: 844,
  JUMP: 741,
  CHARGE_ORB: 726, // human_castchargeorb
  BLOWN: 734, // human_blown_start
});
const SFX = Object.freeze({ GATE: 71, SCRAPE: 2410 });
const HAPPY = 567; // chathap1, the head of "Easy as pie..."

const SWING_TICKS = 2;

/** A two-leaf gate across the corridor: closed leaves on row `y`, open ones a tile south. */
const GATES = Object.freeze({
  lock: Object.freeze({ y: 9332, leaves: Object.freeze([
    Object.freeze({ x: 2809, closed: 2913, open: 2915, openFace: 0 }),
    Object.freeze({ x: 2810, closed: 2912, open: 2914, openFace: 2 }),
  ]) }),
  strength: Object.freeze({ y: 9314, leaves: Object.freeze([
    Object.freeze({ x: 2810, closed: 2922, open: 2924, openFace: 2 }),
    Object.freeze({ x: 2809, closed: 2923, open: 2925, openFace: 0 }),
  ]) }),
});
const GATE_FACE = 3;

const BOOKCASE_FRONT = Object.freeze([2794, 9339]);
const TUNNEL_START = Object.freeze([2795, 9340]);
const TUNNEL_END = Object.freeze([2799, 9341]);
const TUNNEL_OUT = Object.freeze([2800, 9340]);

const RUBBLE_TICKS = 7; // t2004 -> t2011
const ROCK_XP = 35;
// Ours: the capture failed one swing in ten; the Wiki gives no rate.
const BOULDER_FAIL_CHANCE = 0.1;
// Ours: the capture failed three tries of six (t2067, t6581, t6596); the Wiki gives no rate.
const GATE_FAIL_CHANCE = 0.5;

/** The diagonal the wall's two pieces lie on: north of it y - x is larger. */
const JAGGED_LINE = 9296 - 2790;
const JAGGED_NORTH = Object.freeze([2789, 9296]); // t2184
const JAGGED_SOUTH = Object.freeze([2790, 9295]); // t2189
const JUMP_FAIL_DAMAGE = 5; // Ours: the Wiki says a failed jump deals damage, not how much

const ORB_GATE = Object.freeze([2762, 9313, 0]);
const ORB_GATE_FACE = 1;
const ORB_GATE_TICKS = 9; // t4705 -> t4714
const ORB_STAND_BACK = Object.freeze([2763, 9311]);
const ORB_LANDING = Object.freeze([2763, 9320]);
/**
 * The four Charge Orb spells; levels and runes are the cache's. Fire is the capture's (t4705: spotanim
 * 152, sound 117, 73 XP). Wiki: Charge Water/Earth/Air Orb for the others' XP; their spotanims are the
 * cache's charge<element>orb_casting, and their own sounds are not recorded, so none is played.
 */
const ORB_SPELLS = Object.freeze({
  "charge water orb": Object.freeze({ xp: 66, spotanim: 149, sound: null }),
  "charge earth orb": Object.freeze({ xp: 70, spotanim: 151, sound: null }),
  "charge fire orb": Object.freeze({ xp: 73, spotanim: 152, sound: 117 }),
  "charge air orb": Object.freeze({ xp: 76, spotanim: 150, sound: null }),
});

const TEXT = Object.freeze({
  BOOKCASE: "After perusing the empty bookcase for a while, you decide to check<br>behind it. There's a crevice in the wall! You might just be able to<br>force your way through if you were in any way athletic.",
  BOOKCASE_MENU_TITLE: "Would you like to squeeze into the crevice?",
  BOOKCASE_MENU: ["Yes please, I love crevices!", "No thanks!"],
  BOOKCASE_NO: "You decide not to try and squeeze yourself into that ridiculously small crevice.",
  SQUEEZED: "You successfully squeeze through the crevice into a small tunnel.",
  // Wiki: Transcript, "Going back through the crevice".
  CREVICE_LOOK: "It looks like a crevice, you could possibly squeeze through.",
  CREVICE_SEARCH: "You search the crevice. It looks as if you might be able to squeeze through, would you like to try?",
  CREVICE_MENU_TITLE: "Squeeze through incredibly tight crevice?",
  CREVICE_MENU: ["Yes please!", "No thanks."],
  CREVICE_YES: "You squeeze your way through the crevice.",
  CREVICE_NO: "You decide not to try and squeeze your way through the crevice.",

  LOCK_OPEN: "You push on the doors, they're really shut. It looks like the doors<br>have a huge locking mechanism. Although ancient, it looks very<br>sophisticated.",
  PICK: [
    "You attempt to pick the lock...",
    "It looks very sophisticated...",
    "You carefully insert your lockpick into the lock.",
    "You feel for the pins and levers in the mechanism.",
    "CLICK!",
    "You tumble the lock mechanism and the door opens easily.",
  ],
  PICK_SAYS: ["Hmm, interesting...", "This will be a challenge.", "Easy does it..."],
  PICK_HEAD: "Easy as pie...",
  // Wiki: Transcript, "Opening the gate from the other side".
  LEVER: "You see a lever and pull it, opening the door.",
  LEVER_CLOSED: "The doors close with a satisfying click.",

  SWING: "You swing your pick at the rock.",
  SMASHED: "You manage to smash the rock to bits.",
  ROCK: "You get some rock.",
  BEHIND: "Another boulder drops down behind you.",
  SCRATCH: ["You only succeed in scratching the rock.", "The pick clangs heavily against the rock face and the vibrations rattle your nerves."],
  // Ours: live's line at these boulders without a pickaxe is not recorded; this is the rocks' own.
  NO_PICKAXE: "You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.",

  DOORS: [
    "Two huge metal doors bar the way forward. There is an intense and<br>unpleasant feeling from this place and as you peer through the<br>cracks in the door you see why.",
    "You can just about see dark, shadowy shapes flitting around in the<br>still, dark air...",
  ],
  DOORS_PUSH: "You push the doors. They're quite stiff... they won't budge with a<br>normal push. Do you want to try to force them open with brute<br>strength?",
  DOORS_MENU_TITLE: "Use brute strength on the gates?",
  DOORS_MENU: ["Yes, I'm very strong, I'll force them open.", "No, I'm having second thoughts."],
  DOORS_NO: "You decide against forcing the doors.",
  FORCE: [
    "You ripple your muscles and prepare to exert yourself...",
    "You brace yourself against the doors...",
    "You start to force the doors open...",
    "You push and push...",
  ],
  FORCE_SAYS: ["Hup!", "Urghhhhh!", "Arghhhhhhh!"],
  // Wiki: Transcript, "Opening the second ancient gate" ("One of the following is picked"); the capture has the first.
  FORCE_LAST_SAYS: ["Hnnnnnnnngh...!", "Shhhhhhhshshehshsh"],
  FORCE_FAILED: "...but you run out of steam before you're able to force the doors<br>open. You feel exhausted.",
  FORCE_OPEN: "...and your effort results in the doors opening just enough for you<br>to force yourself through.",

  JUMP: ["You prepare to jump over the crumbling wall.", "You take a good run up and sail majestically over the wall."],
  JUMP_LANDED: "You land perfectly!",
  // Wiki: Transcript, "Crossing the jagged wall".
  JUMP_FAILED: [
    "You fail to jump the wall properly and clip it with your leg.",
    "You're thrown off-balance, and hit the floor with a thud.",
    "The fall knocks the wind out of you.",
  ],

  ORB_SEARCH: "Upon searching the gate you discover that the metal bars look like<br>letters. You think you could decipher the message - would you like to<br>try?",
  ORB_MENU_TITLE: "Select an option",
  ORB_MENU: ["Yes, I'll read it.", "No, I don't want to read that.", "Search further..."],
  ORB_READ: "You attempt to read the message on the gate...",
  ORB_MESSAGE: "<col=000080>To all those with learning and supernatural powers, <col=000080>who with book<br><col=000080>and rune spend the long dark hours. <col=000080>If further challenges you would<br><col=000080>endure, <col=000080>give me a taste of your power so pure. ",
  ORB_NO: "You decide not to read the message.",
  ORB_FURTHER: [
    "You scour the gate for any more clues, and something etched into<br>the wall nearby catches your eye.<br>It's a picture of four pillars!",
    "Over the first pillar is a picture of a cloud.<br>Etched over the second pillar are flickering flames.<br>Over the third pillar is the carved image of a dew drop, or a tear.<br>Over the fourth pillar is the likeness of a ploughed field.",
    "All four images are contained within separate spheres, much like the<br>orb attached to the gate...",
  ],
  ORB_OPEN: "This strange-looking gate is covered in mysterious symbols. Weirdly,<br>the handle is a glass orb.",
  ORB_CHANGES: "The gate changes!",
  ORB_THROUGH: "The orb attached to the door glows brightly as you<br>charge it. The illusory doors glow, then fade away.<br>Before you know it, you're sucked through the door<br>and into a different part of the cave system.",
  ORB_PULLED: "You feel yourself being pulled through the portal.", // Wiki: Transcript, "Opening the third gate from the other side"
  // Ours: live's line is not recorded; this is the obelisks' on this server.
  ORB_NEEDED: "You need an unpowered orb to cast this spell.",
});

/** Wiki: Jagged wall, "Success chance" (low 70, high 250 of 256, from level 1 to 99). */
function jumpChance(agility) {
  const level = Math.max(1, Math.min(99, agility));
  return (1 + Math.floor((70 * (99 - level)) / 98 + (250 * (level - 1)) / 98 + 0.5)) / 256;
}

function register(api, common, kit) {
  const { GameObject, Location, Item, Spell, CacheDefinitions } = api.core;
  const { ITEM, LOC } = common;
  const { level, xp, drain, tile, boxes, toScene, meets } = kit;
  const gateState = new Map(Object.values(GATES).map((gate) => [gate, { turn: 0, open: false }]));

  // ---- the bookcase and the crevice ----------------------------------------------------------------

  function squeezeIn(player) {
    if (common.isBusy(player)) return;
    if (!meets(player, "AGILITY", "Agility", 50)) return; // Wiki: Legends' Quest
    common.run(player, [
      { walk: [BOOKCASE_FRONT], arrive: true },
      { wait: 2 },
      { anim: SEQ.CROUCH },
      { wait: 1 },
      { msg: TEXT.SQUEEZED },
      { move: TUNNEL_START, from: BOOKCASE_FRONT, speed: [6, 20], dir: 1536, anim: SEQ.SQUEEZE, delay: 5, ticks: 0 },
      { tele: [...TUNNEL_START, PLANE], preserveForceMovement: true },
      { wait: 1 },
      { tele: [...TUNNEL_END, PLANE] },
      { anim: SEQ.SQUEEZE },
      { wait: 2 },
      { walk: [TUNNEL_OUT], arrive: true },
      { wait: 2 },
    ]);
  }

  function searchBookcase({ player }) {
    if (common.isBusy(player)) return;
    common.mesbox(player, TEXT.BOOKCASE, () => common.menu(player, TEXT.BOOKCASE_MENU_TITLE, [
      [TEXT.BOOKCASE_MENU[0], squeezeIn],
      [TEXT.BOOKCASE_MENU[1], () => common.message(player, TEXT.BOOKCASE_NO)],
    ]));
  }

  function lookCrevice({ player }) {
    common.message(player, TEXT.CREVICE_LOOK);
  }

  /** Wiki for the texts. Ours: the crouch, the tick and the landing in front of the bookcase. */
  function searchCrevice({ player }) {
    if (common.isBusy(player)) return;
    common.mesbox(player, TEXT.CREVICE_SEARCH, () => common.menu(player, TEXT.CREVICE_MENU_TITLE, [
      [TEXT.CREVICE_MENU[0], () => common.run(player, [
        { anim: SEQ.CROUCH },
        { wait: 1 },
        { msg: TEXT.CREVICE_YES },
        { tele: [...BOOKCASE_FRONT, PLANE] },
      ])],
      [TEXT.CREVICE_MENU[1], () => common.message(player, TEXT.CREVICE_NO)],
    ]));
  }

  // ---- the two gates' swing ------------------------------------------------------------------------

  function leafObjects(gate, opening) {
    return gate.leaves.flatMap((leaf) => {
      const at = new Location(leaf.x, gate.y, PLANE);
      if (!opening) return [new GameObject(leaf.closed, at, 0, GATE_FACE, null)];
      return [
        new GameObject(LOC.INVISWALL, at, 0, GATE_FACE, null),
        new GameObject(leaf.open, new Location(leaf.x, gate.y - 1, PLANE), 0, leaf.openFace, null),
      ];
    });
  }

  /** Shows the gate open or shut to every client near it; the server's walls stay as they are. */
  function showGate(gate, opening) {
    const from = leafObjects(gate, !opening);
    const to = leafObjects(gate, opening);
    toScene([gate.leaves[0].x, gate.y], (sender) => {
      for (const object of from) sender.sendObjectRemoval(object);
      for (const object of to) sender.sendObject(object);
    });
  }

  /** The leaves swing open for two ticks; the closing runs on the world's clock. */
  function swing(player, gate, onClose) {
    const state = gateState.get(gate);
    const turn = ++state.turn;
    player.getPacketSender().sendSound(SFX.GATE, 1, 0);
    if (!state.open) showGate(gate, true);
    state.open = true;
    common.worldLater(SWING_TICKS, () => {
      if (state.turn !== turn) return;
      state.open = false;
      showGate(gate, false);
      onClose?.();
    });
  }

  /** The tile across the gate from the player, in their own column (the clicked leaf's when off it). */
  function across(player, gate, object) {
    const [px, py] = tile(player);
    const x = gate.leaves.some((leaf) => leaf.x === px) ? px : object.getLocation().getX();
    const north = py >= gate.y;
    return { north, from: [x, north ? gate.y : gate.y - 1], to: [x, north ? gate.y - 1 : gate.y] };
  }

  /** The swing and the one walked step through it. */
  function passGate(player, gate, object, onClose) {
    const { from, to } = across(player, gate, object);
    const [px, py] = tile(player);
    return [
      (px !== from[0] || py !== from[1]) && { walk: [from], arrive: true, traversalType: 1 },
      { run: () => swing(player, gate, onClose) },
      { walk: [to], arrive: true, traversalType: 1 },
    ];
  }

  // ---- the locked gate -----------------------------------------------------------------------------

  /** Wiki: the lever on the far side. Ours: the swing follows the box's continue. */
  function pullLever(player, object) {
    common.mesbox(player, TEXT.LEVER, () => {
      common.run(player, passGate(player, GATES.lock, object, () => {
        if (player.isRegistered?.() !== false) common.message(player, TEXT.LEVER_CLOSED);
      }), { busyVarbit: false });
    });
  }

  function openLockGate({ player, object }) {
    if (common.isBusy(player)) return;
    if (!across(player, GATES.lock, object).north) return pullLever(player, object);
    common.anim(player, SEQ.PUSH);
    common.later(player, 1, () => common.mesbox(player, TEXT.LOCK_OPEN));
  }

  function searchLockGate({ player, object }) {
    if (common.isBusy(player)) return;
    if (!across(player, GATES.lock, object).north) return pullLever(player, object);
    // Ours: without a lockpick the Search shows what Open shows; live's own answer is not recorded.
    if (!common.has(player, ITEM.LOCKPICK)) return common.mesbox(player, TEXT.LOCK_OPEN);
    if (!meets(player, "THIEVING", "Thieving", 50)) return; // Wiki: Ancient Gate
    boxes(player, [
      { text: TEXT.PICK[0] },
      { text: TEXT.PICK[1], anim: SEQ.REACH },
      { text: TEXT.PICK[2], say: TEXT.PICK_SAYS[0], anim: SEQ.REACH },
    ], () => common.run(player, [
      { say: TEXT.PICK_SAYS[1] },
      { anim: SEQ.REACH },
      { wait: 2 },
      { run: () => boxes(player, [
        { text: TEXT.PICK[3] },
        { text: TEXT.PICK[4], say: TEXT.PICK_SAYS[2], anim: SEQ.REACH },
        { player: TEXT.PICK_HEAD, expression: HAPPY },
        { text: TEXT.PICK[5] },
      ], () => common.run(player, [
        { anim: SEQ.PUSH },
        { run: () => xp(player, "THIEVING", 10) },
        { wait: 1 },
        ...passGate(player, GATES.lock, object),
      ])) },
    ]));
  }

  // ---- the boulders --------------------------------------------------------------------------------

  function bestPickaxe(player) {
    const request = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", request);
    return request.pickaxe;
  }

  /** The rubble in the boulder's place for seven ticks, for every client near it. */
  function showRubble(object) {
    const at = object.getLocation();
    const spot = [at.getX(), at.getY()];
    const rubble = new GameObject(LOC.MINE_BOULDER_RUBBLE, at.clone(), 10, 0, null);
    const boulder = new GameObject(object.getId(), at.clone(), 10, 0, null);
    toScene(spot, (sender) => sender.sendObject(rubble));
    common.worldLater(RUBBLE_TICKS, () => toScene(spot, (sender) => sender.sendObject(boulder)));
  }

  function smashBoulder({ player, object }) {
    if (common.isBusy(player)) return;
    const pickaxe = bestPickaxe(player);
    if (!pickaxe) return common.message(player, TEXT.NO_PICKAXE);
    if (!meets(player, "MINING", "Mining", 52)) return; // Wiki: Legends' Quest
    const at = object.getLocation();
    const [ox, oy] = [at.getX(), at.getY()];
    // From the north the player ends on the boulder's far (southern) row and steps out south (t2004-2007).
    // Ours: the way back north mirrors it; the capture only went south.
    const south = tile(player)[1] > oy;
    const onto = [ox, south ? oy : oy + 1];
    const out = [ox, south ? oy - 1 : oy + 2];
    const failed = Math.random() < BOULDER_FAIL_CHANCE;
    const swingPick = [
      { msg: TEXT.SWING },
      { run: () => player.performAnimation(pickaxe.animation) },
      { wait: 2 },
    ];
    if (failed) {
      return common.run(player, [
        ...swingPick,
        { msg: TEXT.SCRATCH[0] },
        { msg: TEXT.SCRATCH[1] },
        { anim: -1 },
        { run: () => drain(player, "MINING", 1) }, // t6527: 73 to 72
        { wait: 2 },
      ]);
    }
    common.run(player, [
      ...swingPick,
      { msg: TEXT.SMASHED },
      { run: () => {
        // t4587, t4597: with no room for the rock there is no rock, no "You get some rock." and no XP.
        if (common.freeSlots(player) > 0) {
          common.spam(player, TEXT.ROCK);
          player.getInventory().add(new Item(ITEM.ROCK, 1));
          xp(player, "MINING", ROCK_XP);
        }
        showRubble(object);
      } },
      { anim: -1 },
      { walk: [onto], arrive: true, tilesPerTick: 2 },
      { wait: 3 },
      { walk: [out], arrive: true },
      { wait: 3 },
      { msg: TEXT.BEHIND },
    ]);
  }

  // ---- the heavy gate ------------------------------------------------------------------------------

  function forceGate(player, object) {
    if (common.isBusy(player)) return;
    if (!meets(player, "STRENGTH", "Strength", 50)) return; // Wiki: Ancient Gate
    const failed = Math.random() < GATE_FAIL_CHANCE;
    const lastSay = TEXT.FORCE_LAST_SAYS[Math.floor(Math.random() * TEXT.FORCE_LAST_SAYS.length)];
    boxes(player, [
      { text: TEXT.FORCE[0] },
      { text: TEXT.FORCE[1], say: TEXT.FORCE_SAYS[0] },
      { text: TEXT.FORCE[2], say: TEXT.FORCE_SAYS[1], anim: SEQ.PUSH },
      { text: TEXT.FORCE[3], say: TEXT.FORCE_SAYS[2], anim: SEQ.PUSH },
      failed
        // t2067, t6581, t6596: one level as the box opens, one or two more on its continue.
        ? { text: TEXT.FORCE_FAILED, say: lastSay, anim: SEQ.PUSH, with: () => drain(player, "STRENGTH", 1) }
        : { text: TEXT.FORCE_OPEN, say: lastSay, anim: SEQ.PUSH },
    ], () => {
      if (failed) return drain(player, "STRENGTH", 1 + Math.floor(Math.random() * 2));
      common.run(player, passGate(player, GATES.strength, object), { busyVarbit: false });
    });
  }

  function openStrengthGate({ player, object }) {
    if (common.isBusy(player)) return;
    const push = {
      text: TEXT.DOORS_PUSH,
    };
    // Wiki: the first two boxes show only on the way further in.
    const entries = across(player, GATES.strength, object).north ? [{ text: TEXT.DOORS[0] }, { text: TEXT.DOORS[1] }, push] : [push];
    boxes(player, entries, () => common.menu(player, TEXT.DOORS_MENU_TITLE, [
      [TEXT.DOORS_MENU[0], () => forceGate(player, object)],
      [TEXT.DOORS_MENU[1], () => common.message(player, TEXT.DOORS_NO)],
    ]));
  }

  // ---- the jagged wall -----------------------------------------------------------------------------

  function jumpWall({ player }) {
    if (common.isBusy(player)) return;
    if (!meets(player, "AGILITY", "Agility", 50)) return; // Wiki: Jagged wall
    const from = tile(player);
    const north = from[1] - from[0] > JAGGED_LINE;
    const to = north ? JAGGED_SOUTH : JAGGED_NORTH;
    if (Math.random() >= jumpChance(level(player, "AGILITY"))) {
      // Wiki for the three lines. Ours: their spacing, the damage and staying on the near side.
      return common.run(player, [
        { msg: TEXT.JUMP[0] },
        { msg: TEXT.JUMP_FAILED[0] },
        { wait: 2 },
        { msg: TEXT.JUMP_FAILED[1] },
        { hit: JUMP_FAIL_DAMAGE },
        { wait: 2 },
        { msg: TEXT.JUMP_FAILED[2] },
      ]);
    }
    common.run(player, [
      { msg: TEXT.JUMP[0] },
      { msg: TEXT.JUMP[1] },
      { move: to, from, speed: [37, 50], dir: north ? 0 : 1024, anim: SEQ.JUMP, delay: 30, ticks: 0 },
      { tele: [...to, PLANE], preserveForceMovement: true },
      { wait: 2 },
      { msg: TEXT.JUMP_LANDED },
      { wait: 2 },
    ]);
  }

  // ---- the gate with the orb -----------------------------------------------------------------------

  /** North of both gates: the far side, by the winch. */
  const beyondOrbGate = (player) => tile(player)[1] > ORB_GATE[1] + 3;

  let orbSpells = null;
  function chargeSpells() {
    if (orbSpells) return orbSpells;
    class GateChargeOrb extends Spell {
      constructor(name, data) {
        super();
        this.data = data;
        this.members = true;
        const needs = CacheDefinitions.getSpellRequirements(name);
        this.level = needs?.level ?? 99;
        // The cache lists the orb with the runes; the gate takes that one itself.
        this.runeItems = (needs?.runes ?? []).filter((rune) => rune.id !== ITEM.UNPOWERED_ORB).map((rune) => new Item(rune.id, rune.amount));
        this.id = CacheDefinitions.getSpellByName(name)?.widgetId ?? -1;
      }
      spellId() { return this.id; }
      levelRequired() { return this.level; }
      baseExperience() { return this.data.xp; }
      itemsRequired() { return this.runeItems; }
      equipmentRequired() { return []; }
      startCast() {}
    }
    orbSpells = new Map(Object.entries(ORB_SPELLS).map(([name, data]) => [name, new GateChargeOrb(name, data)]));
    return orbSpells;
  }

  /** The gate as 2931 for nine ticks, for every client near it (t2532: a bystander's client is sent it too). */
  function showOrbGateOpen() {
    const at = new Location(...ORB_GATE);
    const open = new GameObject(LOC.MAGIC_GATE_OPEN, at, 10, ORB_GATE_FACE, null);
    const shut = new GameObject(LOC.MAGIC_GATE, at, 10, ORB_GATE_FACE, null);
    toScene(ORB_GATE, (sender) => sender.sendObject(open));
    common.worldLater(ORB_GATE_TICKS, () => toScene(ORB_GATE, (sender) => sender.sendObject(shut)));
  }

  function chargeGate(event) {
    if (event.handled || event.objectId !== LOC.MAGIC_GATE) return;
    const name = CacheDefinitions.getSpellName(event.spellWidget, event.spellItemId)?.trim().toLowerCase();
    const spell = chargeSpells().get(name);
    if (!spell) return;
    event.handled = true;
    const { player } = event;
    if (common.isBusy(player) || beyondOrbGate(player)) return;
    if (!common.has(player, ITEM.UNPOWERED_ORB)) return common.message(player, TEXT.ORB_NEEDED);
    if (!spell.canCast(player, false)) return;
    let cast = false;
    common.run(player, [
      { walk: [ORB_STAND_BACK], arrive: true },
      { wait: 3 },
      { run: () => {
        // The runes and one orb go as the spell is cast (t4705); a cast refused by now opens nothing.
        if (!common.has(player, ITEM.UNPOWERED_ORB) || !spell.canCast(player, true)) return;
        common.take(player, ITEM.UNPOWERED_ORB, 1);
        common.gfx(player, spell.data.spotanim, 92);
        common.anim(player, SEQ.CHARGE_ORB);
        showOrbGateOpen();
        if (spell.data.sound != null) common.sound(player, spell.data.sound);
        common.sound(player, SFX.SCRAPE);
        xp(player, "MAGIC", spell.data.xp);
        cast = true;
      } },
    ], { keepAnimation: true, onFinish: (completed) => { if (completed && cast) throughGate(player); } });
  }

  /** A run of its own: a logout lands a run at its end, and only a spell that was cast and paid for opens the gate. */
  function throughGate(player) {
    common.run(player, [
      { wait: 2 },
      { msg: TEXT.ORB_CHANGES },
      { anim: -1 },
      { wait: 1 },
      { move: ORB_LANDING, from: ORB_STAND_BACK, speed: [0, 130], dir: 1024, anim: SEQ.BLOWN, ticks: 0 },
      { tele: [...ORB_LANDING, PLANE], preserveForceMovement: true },
      { wait: 2 },
      { anim: -1 },
      { run: () => common.itemBox(player, ITEM.UNPOWERED_ORB, TEXT.ORB_THROUGH) },
    ]);
  }

  function searchOrbGate({ player }) {
    if (common.isBusy(player)) return;
    common.mesbox(player, TEXT.ORB_SEARCH, () => common.menu(player, TEXT.ORB_MENU_TITLE, [
      [TEXT.ORB_MENU[0], () => common.chain(player, [{ text: TEXT.ORB_READ }, { text: TEXT.ORB_MESSAGE }])],
      [TEXT.ORB_MENU[1], () => common.message(player, TEXT.ORB_NO)],
      [TEXT.ORB_MENU[2], () => common.chain(player, TEXT.ORB_FURTHER.map((text) => ({ text })))],
    ]));
  }

  function openOrbGate({ player }) {
    if (common.isBusy(player)) return;
    if (!beyondOrbGate(player)) return common.mesbox(player, TEXT.ORB_OPEN);
    // Wiki for the line. Ours: the landing, the tile the capture's cast was made from.
    common.message(player, TEXT.ORB_PULLED);
    common.moveTo(player, [...ORB_STAND_BACK, PLANE]);
  }

  // ---- hooks ---------------------------------------------------------------------------------------

  const CLICKS = new Map([
    [`${LOC.BOOKCASE}:search`, searchBookcase],
    [`${LOC.TRIAL_CREVICE}:look-at`, lookCrevice], [`${LOC.TRIAL_CREVICE}:search`, searchCrevice],
    [`${LOC.LOCK_GATE_L}:open`, openLockGate], [`${LOC.LOCK_GATE_R}:open`, openLockGate],
    [`${LOC.LOCK_GATE_L}:search`, searchLockGate], [`${LOC.LOCK_GATE_R}:search`, searchLockGate],
    [`${LOC.MINE_BOULDER_1}:smash-to-bits`, smashBoulder], [`${LOC.MINE_BOULDER_2}:smash-to-bits`, smashBoulder],
    [`${LOC.MINE_BOULDER_3}:smash-to-bits`, smashBoulder],
    [`${LOC.STRENGTH_GATE_L}:open`, openStrengthGate], [`${LOC.STRENGTH_GATE_R}:open`, openStrengthGate],
    [`${LOC.CRUMBLED_WALL}:jump-over`, jumpWall],
    [`${LOC.MAGIC_GATE}:open`, openOrbGate], [`${LOC.MAGIC_GATE}:search`, searchOrbGate],
  ]);

  function objectClick(event) {
    if (event.handled) return;
    const action = CLICKS.get(`${event.objectId}:${String(event.option ?? "").toLowerCase()}`);
    if (!action) return;
    event.handled = true;
    action(event);
  }

  api.onBeforeObjectInteraction(objectClick);
  // Wiki (quick guide): "Use your lockpick on the gate", as its Search.
  api.onItemOnObject((event) => {
    if (event.handled || event.itemId !== ITEM.LOCKPICK || (event.objectId !== LOC.LOCK_GATE_L && event.objectId !== LOC.LOCK_GATE_R)) return;
    event.handled = true;
    searchLockGate(event);
  }, { noted: false });
  api.onSpellOnObject(chargeGate);
}

module.exports = {
  register, jumpChance, TEXT, SEQ, SFX, GATES, ORB_SPELLS, ORB_GATE, ORB_GATE_TICKS, ORB_LANDING, ORB_STAND_BACK, RUBBLE_TICKS,
  BOOKCASE_FRONT, TUNNEL_OUT, JAGGED_NORTH, JAGGED_SOUTH,
};
