/**
 * Desert Treasure II, the Whisperer chapter: the Lassar Undercity as recorded in rsprox 1703
 * (232200-310100). The main quest file keeps the chapter's state (`ctx.LASSAR`, varbit 15126) and
 * hands this module its Lassar objects, items, doors, dialogue steps and ticks. The fight itself is
 * the Whisperer boss plugin's, started for a quest player through "whisperer:quest-eligible".
 */
const { died, aboard, onTheWay } = require("../../world/Landing");
const { setCutsceneInterface, cinematicState, restoreSideTabs } = require("../QuestScenes");
const { ownsAnywhere } = require("../OwnedItems.Quests");

module.exports = function registerLassar(api, ctx) {
  const { LASSAR, setLassar, has, talk, nextTicks, showChapterTitle, statement } = ctx;
  const core = api.core;
  const I = core.ItemIdentifiers, N = core.NpcIdentifiers;
  const inChapter = (p) => ctx.inChapter(p, "whisperer");
  const stateOf = (p) => p.getAttribute(LASSAR) ?? {};
  const update = (p, patch) => { const next = { ...stateOf(p), ...patch }; setLassar(p, next); return next; };
  const sender = (p) => p.getPacketSender();
  const sound = (p, id, delay = 0) => sender(p).sendSoundEffect?.(id, 1, delay, 255);
  const animate = (p, id) => core.Animation && p.performAnimation?.(new core.Animation(id));
  const tileOf = (location) => location && {
    x: location.getX?.() ?? location.x, y: location.getY?.() ?? location.y, z: location.getZ?.() ?? location.z ?? 0,
  };
  const here = (p) => tileOf(p.getLocation?.());
  const key = (x, y) => `${x},${y}`;
  const inside = (p) => p.getAttribute("whisperer:inside") === true; // the boss plugin's fight
  const strangeVoice = (p, line) => sender(p).sendTypedMessage?.(116, `Strange Voice|${line}`);

  const SHADOW = 256; // the Shadow Realm is the material city 256 tiles west
  const inLassar = (t) => t && t.x >= 2304 && t.x <= 2815 && t.y >= 6272 && t.y <= 6463;
  const OVERLAY = (161 << 16) | 1;
  const MINIMAP_VARBIT = 6719; // 2 hides the minimap, as MinimapToggle(2) does live
  const FADE = 174, FADE_SCRIPT = 948, TRANSITION = 634, SANITY_HUD = 834;
  const SINKHOLE = [2922, 5827], SINKHOLE_LOCS = [49477, 48195, 48196, 48197];
  const ARRIVAL = [2588, 6435]; // rsprox 1703, 240576
  const KETLA_TILE = [2648, 6441];
  const OBJ_BLACK_STONE = 28359; // Ketla's fragment of strange black stone: no generated name

  const fade = (p, out) => sender(p).sendSubInterface?.(OVERLAY, FADE, 1,
    { postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }] });
  /** The fade is still up on the overlay (and nothing else has taken it). */
  const fadeUp = (p) => sender(p).getSubInterfaceAt?.(OVERLAY)?.groupId === FADE;
  const minimap = (p, hidden) => sender(p).sendVarbit?.(MINIMAP_VARBIT, hidden ? 2 : 0);
  function freeze(p, frozen) {
    const movement = p.getMovementQueue?.();
    movement?.setBlockMovement?.(frozen);
    if (frozen) movement?.reset?.();
  }
  function itemBox(p, itemId, text, then) {
    const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = core;
    const chain = new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text));
    if (then) chain.add(new ActionDialogue(1, { execute() { p.getDialogueManager().reset(); then(); } }));
    p.getDialogueManager().startDialogues(chain);
  }
  function statementThen(p, text, then) {
    const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = core;
    p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text),
      new ActionDialogue(1, { execute() { p.getDialogueManager().reset(); then(); } })));
  }
  const yesNo = (p, title, yes) => api.sendMultiChatboxPrompt(p, title,
    "Yes.", () => { sender(p).sendInterfaceRemoval?.(); yes(); }, "No.", () => sender(p).sendInterfaceRemoval?.());
  const freeSlots = (p) => p.getInventory().getFreeSlots?.() ?? 28;

  // ---- Owner-only locs ------------------------------------------------------------------------
  const owned = new WeakMap(); // player -> Map(name -> GameObject)
  function setLoc(p, name, spec) {
    const locs = owned.get(p) ?? new Map();
    const current = locs.get(name);
    const same = current && spec && current.__spec === `${spec.join(",")}`;
    if (same) return current;
    if (current) { core.ObjectManager.deregister(current, true); locs.delete(name); }
    if (spec) {
      const [id, x, y, z = 0, shape = 10, rotation = 0] = spec;
      const object = new core.GameObject(id, new core.Location(x, y, z), shape, rotation, null).setOwner(p);
      object.__spec = `${spec.join(",")}`;
      core.ObjectManager.register(object, true);
      locs.set(name, object);
    }
    if (locs.size) owned.set(p, locs); else owned.delete(p);
    return locs.get(name) ?? null;
  }
  function clearLocs(p) {
    for (const object of owned.get(p)?.values() ?? []) core.ObjectManager.deregister(object, true);
    owned.delete(p);
  }

  // ---- Arrival: Prescott's rope, the sinkhole and the ring -----------------------------------
  const descending = new WeakSet();
  function tieRope(p) {
    const state = stateOf(p);
    if (state.ropeTied || !has(p, I.VERY_LONG_ROPE)) return false;
    p.getInventory().deleteNumber(I.VERY_LONG_ROPE, 1);
    animate(p, 827);
    sound(p, 1774);
    strangeVoice(p, "Come... Come... Come... Down into the depths... Come...");
    update(p, { ropeTied: true, rope: true });
    // rsprox 1703 [11920]-[11923]: the item box, then straight into "Climb down the rope?".
    itemBox(p, I.VERY_LONG_ROPE, "You attach the rope to the rock.", () => askToDescend(p));
    return true;
  }
  function askToDescend(p) {
    yesNo(p, "Climb down the rope?", () => descend(p));
  }
  // rsprox 1703, 240388-240600: the first descent fades, shows the Lassar Undercity title at +3 and
  // lands at +16, the ring taken two ticks after that. A later climb (291096-291351, ticks
  // 15628-15641) has no title: the fade, the landing at +3, the fade in at +5 and the overlay gone at +7.
  const FIRST_DESCENT = { land: 16, done: 18 }, RETURN_DESCENT = { land: 3, fadeIn: 5, done: 7 };
  function descend(p) {
    const state = stateOf(p);
    if (descending.has(p) || !state.ropeTied) return;
    descending.add(p);
    const first = !state.entered;
    const timing = first ? FIRST_DESCENT : RETURN_DESCENT;
    freeze(p, true);
    fade(p, true);
    minimap(p, true);
    if (first) nextTicks(p, 3, () => showChapterTitle(p, "Lassar Undercity"));
    const onRope = aboard(p);
    nextTicks(p, timing.land, () => {
      if (!onRope()) return first && fade(p, false);
      p.moveTo(new core.Location(ARRIVAL[0], ARRIVAL[1], 0));
      update(p, { entered: true, inShadow: false, sanity: 100 });
      if (first) fade(p, false);
    });
    if (!first) nextTicks(p, timing.fadeIn, () => { fade(p, false); minimap(p, false); });
    nextTicks(p, timing.done, () => {
      descending.delete(p);
      freeze(p, false);
      minimap(p, false);
      sender(p).closeSubInterface?.(OVERLAY);
      stripRing(p);
    });
  }
  function ringSlot() { return core.Equipment?.RING_SLOT ?? 12; }
  function stripRing(p) {
    const ring = p.getEquipment?.()?.getItems?.()?.[ringSlot()];
    if (ring?.getId?.() !== I.RING_OF_VISIBILITY) return;
    core.EquipPacketListener?.unequip?.(p, ringSlot());
    sender(p).sendVarbit?.(15152, 0);
    sound(p, 2238);
    p.sendMessage("A strange magic rips your ring of visibility from your finger.");
  }
  function blockRing(event) {
    const p = event.player;
    if (!p || Number(event.item?.getId?.() ?? event.itemId) !== I.RING_OF_VISIBILITY) return;
    if (!inChapter(p) || !stateOf(p).entered || !inLassar(here(p))) return;
    event.allow = false;
    p.sendMessage("A strange magic prevents you from putting the ring on.");
  }
  function climbOut(p) {
    // Devices go back to Ketla's workbench when the player leaves Lassar (rsprox 1703).
    for (const id of DEVICE_ITEMS) p.getInventory().deleteNumber(id, p.getInventory().getAmount(id));
    clearLocs(p);
    update(p, { placed: {}, idolUsed: {}, inShadow: false, puddle: null, ...legacyPlacement({}) });
    animate(p, 828);
    p.moveTo(new core.Location(SINKHOLE[0], SINKHOLE[1] - 1, 0));
    return true;
  }

  // ---- Realm switching ------------------------------------------------------------------------
  // Material puddle -> Shadow Realm landing, and the material tile the fragment brings you back to
  // (rsprox 1703, 248414-248572 and 249677-251903).
  const PUDDLES = new Map([
    ["2598,6365", { land: [2341, 6365], back: [2597, 6365] }],
    ["2618,6404", { land: [2362, 6406], back: [2618, 6406] }],
    ["2665,6418", { land: [2410, 6420], back: [2666, 6420] }],
  ]);
  const switching = new WeakSet();
  function switchRealm(p, toShadow, destination, patch = {}) {
    if (switching.has(p)) return;
    switching.add(p);
    questHud.delete(p); // the transition takes the overlay
    restoring.delete(p);
    const s = sender(p);
    s.sendSubInterface?.(OVERLAY, TRANSITION, 1);
    s.sendClientScript?.(2893, (TRANSITION << 16) | 1, (TRANSITION << 16) | 2, 38743, 0, -1, -1);
    sound(p, 3952);
    minimap(p, true);
    freeze(p, true);
    // Teleported out or dead meanwhile: the puddle does not take them, and the screen, minimap and movement are given back.
    let here = onTheWay(p);
    nextTicks(p, 1, () => {
      if (!here()) return;
      p.moveTo(new core.Location(destination[0], destination[1], 0));
      here = onTheWay(p);
      const state = update(p, { ...patch, inShadow: toShadow });
      if (toShadow) drainsFrom.set(p, Infinity);
      syncScene(p, state);
    });
    nextTicks(p, 3, () => {
      sender(p).sendClientScript?.(2894, (TRANSITION << 16) | 1, (TRANSITION << 16) | 2, -1, -1);
      minimap(p, false);
      freeze(p, false);
    });
    nextTicks(p, 4, () => {
      switching.delete(p);
      if (toShadow) drainsFrom.set(p, now() + 1);
      if (here()) {
        showQuestHud(p);
        if (!toShadow) restoring.set(p, null);
      }
      else if ([undefined, TRANSITION].includes(sender(p).getSubInterfaceAt?.(OVERLAY)?.groupId)) sender(p).closeSubInterface?.(OVERLAY);
    });
  }
  const FRAGMENTS = () => [I.BLACKSTONE_FRAGMENT, I.BLACKSTONE_FRAGMENT_2, I.BLACKSTONE_FRAGMENT_3];
  const holdsFragment = (p) => FRAGMENTS().some((id) => has(p, id));
  function usePuddle(p, x, y) {
    const puddle = PUDDLES.get(key(x, y));
    const state = stateOf(p);
    if (!puddle || state.inShadow || !holdsFragment(p)) return true;
    switchRealm(p, true, puddle.land, { puddle: key(x, y) });
    return true;
  }
  function leaveShadow(p) {
    const state = stateOf(p);
    const position = here(p);
    let puddle = PUDDLES.get(state.puddle);
    if (!puddle) {
      // A save from before the puddle was recorded: the nearest one to this tile's material twin.
      puddle = [...PUDDLES.values()].sort((a, b) =>
        Math.hypot(a.back[0] - position.x - SHADOW, a.back[1] - position.y)
        - Math.hypot(b.back[0] - position.x - SHADOW, b.back[1] - position.y))[0];
    }
    switchRealm(p, false, puddle.back, { puddle: null });
  }

  // ---- Sanity and whispers --------------------------------------------------------------------
  let fallbackTick = 0;
  const now = () => core.World?.getProcessCycle?.() ?? fallbackTick;
  const sanityLostAt = new WeakMap(); // player -> the tick the realm last took sanity (live's varbit 15069)
  // rsprox 1703, sixteen ways in (12433-15749): the realm takes the first point the tick after the HUD is up (14588, 14589).
  const drainsFrom = new WeakMap(); // player -> that tick; Infinity while the screen is still covered
  const loseSanity = (p, sanity) => { sanityLostAt.set(p, now()); update(p, { sanity }); };
  const whispers = new WeakMap(); // player -> { next, queue }
  // The transcript's sixteen lines and the one more heard in rsprox 1703 (the king).
  const WHISPERS = [
    "There is an avalanche of horrors which has discovered your name.", "There is a bard who sings of your final moments.",
    "There is a blood-soaked record of your darkest moments.", "There is a choir of souls who you will one day meet.",
    "There is a city of blackstone where the screams are ever silent.", "There is an empire of darkness where hope flickers and dies.",
    "There is a judge who has already passed your sentence.", "There is a king who presides over a court of corpses.",
    "There is a library of sorrow where your final fate is written.", "There is a monument built in honour of the suffering you desire.",
    "There is an ocean of souls where you are one day fated to swim.", "There is an open wound that bleeds only darkness.",
    "There is a priest who prays for the oceans of the dead.", "There is a reaper who has a thousand gibbering faces.",
    "There is a song so loud that you only hear silence.", "There is a stranger who wears a black mask under their skin.",
    "There is a void that echoes with the cries of those you failed to save.",
  ];
  const WHISPER_GAP = 50, WHISPER_LINE_TICKS = 4;
  function whisperLines(p) {
    const name = p.getDisplayName?.() ?? p.getUsername?.() ?? "";
    const pool = [...WHISPERS];
    const picked = [0, 1, 2].map(() => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    const closer = Math.random() < 0.5 ? `Your fate is sealed, ${name}, and only one question remains...`
      : `You only have one future, ${name}, so ask yourself this...`;
    return [`${name}...`, ...picked, closer, "Do you really think you can save them?"];
  }
  function processWhispers(p) {
    let entry = whispers.get(p);
    if (!entry) whispers.set(p, entry = { next: now() + WHISPER_GAP, queue: [] });
    if (now() < entry.next) return;
    if (!entry.queue.length) entry.queue = whisperLines(p);
    strangeVoice(p, entry.queue.shift());
    entry.next = now() + (entry.queue.length ? WHISPER_LINE_TICKS : WHISPER_GAP);
  }
  // rsprox 1703, sixteen ways back (261998-326973): 10 a tick from the ninth tick after the last loss, or, when that has
  // passed, from the tick the HUD is back (299187-299732, 309171-309732).
  const SANITY_RESTORE_DELAY = 9;
  /**
   * Wiki, Sanity: at 0 "the player will receive the message", then "damage every 2 ticks; this starts at 5 damage, and
   * doubles afterwards; 10 damage at 4 ticks, 20 at 6, 40 at 8, 80 at 10", and a sixth hit of 160.
   */
  const INSANITY = { line: "<col=ef1020>The darkness of the Shadow Realm begins to consume your mind!", every: 2, first: 5 };
  const insanity = new WeakMap(); // player -> ticks spent at 0
  function loseMind(p) {
    const ticks = (insanity.get(p) ?? -1) + 1;
    insanity.set(p, ticks);
    sanityLostAt.set(p, now()); // none left to lose: the wait still counts from the realm's last tick
    if (ticks === 0) p.sendMessage(INSANITY.line);
    else if ((ticks + 1) % INSANITY.every === 0) { // a hit queued here lands on the next tick
      const damage = INSANITY.first * 2 ** ((ticks + 1) / INSANITY.every - 1);
      p.getCombat?.()?.getHitQueue?.()?.addPendingDamage?.([new core.HitDamage(damage, core.HitMask.RED)]);
    }
  }
  function processSanity(p, state) {
    if (!state.entered || inside(p)) return;
    const sanity = Math.max(0, Math.min(100, Number(state.sanity ?? 100)));
    if (sanity > 0 || !state.inShadow) insanity.delete(p);
    if (state.inShadow) {
      if (now() < (drainsFrom.get(p) ?? 0)) return;
      if (shielded(p, state)) return; // next to a shadow blocker (Wiki)
      // shortcut: a conversation holds the drain (1703: 43 at t14627, 42 at t14637, over the remnant's talk).
      if (p.getDialogueManager?.()?.isActive?.()) return;
      if (sanity === 0) loseMind(p);
      else loseSanity(p, sanity - 1);
      return;
    }
    if (sanity >= 100 || switching.has(p)) return;
    const lost = sanityLostAt.get(p);
    if (lost != null && now() - lost < SANITY_RESTORE_DELAY) return;
    update(p, { sanity: Math.min(100, sanity + 10) });
  }

  // ---- Shadow Realm NPCs ------------------------------------------------------------------------
  // Lost souls, wall creatures and crawling hands as rsprox 1703 shows them, de-instanced from
  // the visits at 248414-279678 (each landing tile matched to its puddle). They are the player's
  // own and only exist while they stand in the Shadow Realm outside the Whisperer's fight.
  const LOST_SOUL = 12234, CRAWLING_HAND = 12249; // dt2_lassar_ghost, dt2_shadow_creature_crawling_hand
  // Wall creatures never move; each faces the way its name says (FaceCoord in the capture).
  const WALL_FACING = { 12250: [0, 1], 12251: [0, -1], 12252: [1, 0], 12253: [-1, 0] };
  const SHADOW_NPCS = [
    // Science district (first visit, from 248414).
    [LOST_SOUL, 2330, 6364], [LOST_SOUL, 2348, 6361], [LOST_SOUL, 2360, 6350],
    [12251, 2327, 6373], [12253, 2342, 6379], [12252, 2339, 6345], [CRAWLING_HAND, 2361, 6368],
    // Residential district.
    [LOST_SOUL, 2400, 6406], [LOST_SOUL, 2406, 6435], [LOST_SOUL, 2413, 6412], [LOST_SOUL, 2417, 6434],
    [LOST_SOUL, 2422, 6411], [LOST_SOUL, 2425, 6430],
    [CRAWLING_HAND, 2408, 6407], [12250, 2407, 6411], [12251, 2415, 6428], [12252, 2420, 6430], [12253, 2417, 6410],
    // Around the pub: the capture shows souls across 2378-2391, 6418-6431; these two tiles are picked
    // from that spread (inference).
    [LOST_SOUL, 2380, 6420], [LOST_SOUL, 2389, 6429],
    // The rest of the city.
    [12251, 2372, 6420], [12251, 2391, 6404], [12251, 2393, 6437], [12251, 2434, 6426],
    [12252, 2383, 6412], [12252, 2385, 6425], [12252, 2428, 6441], [12252, 2439, 6433],
    [12253, 2413, 6443], [12250, 2374, 6434],
    [CRAWLING_HAND, 2374, 6442], [CRAWLING_HAND, 2379, 6441], [CRAWLING_HAND, 2409, 6443], [CRAWLING_HAND, 2431, 6441],
  ];
  // A soul walks up and drains sanity once the player is close: seq 10119 and sound 436, then two
  // ticks later a type-71 splat of 9-10 taken off sanity, with seq 10095 and sound 2407 on the player
  // (rsprox 1703, 248737-248790). The Wiki gives 8-10% and a 4-tick attack (the capture repeats every
  // 5 ticks; the Wiki wins).
  const SOUL = {
    attack: 10119, sound: 436, hitDelay: 2, speed: 4, drain: [8, 10], splat: 71, struck: 10095, struckSound: 2407,
    projectile: { id: 1907, startHeight: 35, endHeight: 32, delay: 20, cycles: 60, angle: 15, progress: 32 },
    aggro: 4, // "If players get too close" (Wiki): the radius is inferred
    leash: 8, // how far a soul follows from its spawn (inference)
  };
  const BLOCKER_RADIUS = 1; // Wiki: being next to a shadow blocker protects sanity
  const PORTAL_RADIUS = 8; // Wiki: souls attack an anima portal instead; the radius is inferred
  const shadowNpcs = new WeakMap(); // player -> [{ npc, id, home, nextAttack }]
  const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  function shadowDevices(state, itemId) {
    return Object.entries(state.placed ?? {}).filter(([, id]) => id === itemId).map(([tile]) => {
      const [x, y] = tile.split(",").map(Number);
      return { x: x - SHADOW, y };
    });
  }
  // Next to a placed blocker's shadow twin the realm cannot touch the player's sanity.
  const shielded = (p, state) => shadowDevices(state, I.SHADOW_BLOCKER).some((tile) => chebyshev(tile, here(p)) <= BLOCKER_RADIUS);
  function spawnShadowNpcs(p) {
    if (shadowNpcs.has(p) || typeof api.spawnNpc !== "function") return;
    const list = [];
    for (const [id, x, y] of SHADOW_NPCS) {
      const wall = WALL_FACING[id];
      // Crawling hands roam; how far is not in the capture (inference).
      const npc = api.spawnNpc({ id, x, y, z: 0, owner: p, ownerOnly: true, wanderRadius: wall ? 0 : id === LOST_SOUL ? 2 : 3 });
      if (!npc) continue;
      if (wall) npc.setPositionToFace?.(new core.Location(x + wall[0], y + wall[1], 0));
      list.push({ npc, id, home: { x, y }, nextAttack: 0 });
    }
    shadowNpcs.set(p, list);
  }
  function clearShadowNpcs(p) {
    for (const { npc } of shadowNpcs.get(p) ?? []) api.removeNpc?.(npc);
    shadowNpcs.delete(p);
  }
  function stepToward(entry, target) {
    const at = tileOf(entry.npc.getLocation?.());
    if (!at || chebyshev(at, target) <= 1) return;
    const dx = Math.sign(target.x - at.x), dy = Math.sign(target.y - at.y);
    const movement = entry.npc.getMovementQueue?.();
    for (const [sx, sy] of [[dx, dy], [dx, 0], [0, dy]]) {
      if (!sx && !sy) continue;
      if (chebyshev({ x: at.x + sx, y: at.y + sy }, entry.home) > SOUL.leash) continue;
      if (movement?.canWalk && !movement.canWalk(sx, sy)) continue;
      movement?.walkStep?.(sx, sy);
      return;
    }
  }
  function soulAttack(p, entry, target, atPortal) {
    const { npc } = entry;
    entry.nextAttack = now() + SOUL.speed;
    npc.setPositionToFace?.(new core.Location(target.x, target.y, 0));
    if (core.Animation) npc.performAnimation?.(new core.Animation(SOUL.attack));
    sound(p, SOUL.sound);
    if (atPortal) return; // the anima portal takes the attack instead (Wiki)
    const g = SOUL.projectile;
    sender(p).sendProjectile?.(npc.getLocation(), p.getLocation(), 0, g.cycles, g.id, g.startHeight, g.endHeight, p, g.delay, g.angle, g.progress);
    nextTicks(p, SOUL.hitDelay, () => {
      const state = stateOf(p);
      if (!state.inShadow || inside(p) || shielded(p, state)) return;
      const drain = SOUL.drain[0] + Math.floor(Math.random() * (SOUL.drain[1] - SOUL.drain[0] + 1));
      loseSanity(p, Math.max(0, Number(state.sanity ?? 100) - drain));
      p.showHitsplat?.(drain, { mine: SOUL.splat, others: SOUL.splat }, false);
      animate(p, SOUL.struck);
      sound(p, SOUL.struckSound, 5);
    });
  }
  function processShadowNpcs(p, state) {
    if (!state.inShadow || inside(p) || switching.has(p)) { clearShadowNpcs(p); return; }
    spawnShadowNpcs(p);
    const player = here(p);
    const portals = shadowDevices(state, I.ANIMA_PORTAL);
    const safe = shielded(p, state);
    for (const entry of shadowNpcs.get(p) ?? []) {
      if (entry.id !== LOST_SOUL || entry.npc.isRegistered?.() === false) continue;
      const at = tileOf(entry.npc.getLocation?.());
      if (!at) continue;
      const portal = portals.find((tile) => chebyshev(tile, at) <= PORTAL_RADIUS);
      const target = portal ?? (!safe && chebyshev(player, at) <= SOUL.aggro ? player : null);
      if (!target) continue;
      if (chebyshev(target, at) > 1) { stepToward(entry, target); continue; }
      if (now() >= entry.nextAttack) soulAttack(p, entry, target, !!portal);
    }
  }

  // ---- Ground items ---------------------------------------------------------------------------
  // Live tiles from arrival, one in each realm; taking either takes both (rsprox 1703). `spent` is set once the
  // item has done its work: its door or chest is open, or Ketla has the schematic.
  const GROUND = [
    { item: () => I.SHADOW_BLOCKER_SCHEMATIC, tile: [2590, 6380], flag: "blockerSchematic", spent: "blockerDesigned" },
    { item: () => I.SHADOW_KEY_5, tile: [2581, 6387], flag: "greenKey", spent: "greenKeyUsed" },
    { item: () => I.SHADOW_KEY, tile: [2593, 6352], flag: "purpleKey", spent: "doorUnlocked" },
    { item: () => I.BASIC_SHADOW_TORCH_SCHEMATIC, tile: [2609, 6367], flag: "torchSchematicFound", spent: "torchSchematic" },
    { item: () => I.REVITALISING_IDOL_SCHEMATIC, tile: [2677, 6422], flag: "idolSchematicFound", spent: "idolSchematic" },
    { item: () => I.SHADOW_KEY_2, tile: [2672, 6443], flag: "blueKey", spent: "pubOpened" },
    { item: () => I.SUPERIOR_SHADOW_TORCH_SCHEMATIC, tile: [2637, 6423], flag: "superiorSchematicFound", spent: "superiorTorchSchematic" },
    { item: () => I.ANIMA_PORTAL_SCHEMATIC, tile: [2580, 6402], flag: "animaSchematicFound", spent: "animaSchematic" },
    { item: () => I.SHADOW_KEY_3, tile: [2597, 6392], flag: "whiteKey", spent: "fakeSchematicFound" },
    { item: () => I.SHADOW_KEY_4, tile: [2638, 6405], flag: "redKey", spent: "redKeyUsed" },
  ];
  const groundTiles = (entry) => [entry.tile, [entry.tile[0] - SHADOW, entry.tile[1]]];
  function groundItem(p, itemId, x, y) {
    const manager = api.getItemOnGroundManager?.();
    return manager?.getGroundItem?.(p.getUsername(), itemId, new core.Location(x, y, 0), p.getPrivateArea?.() ?? null) ?? null;
  }
  function syncGroundItems(p, state) {
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation || !state.entered) return;
    for (const entry of GROUND) {
      if (state.taken?.[entry.item()]) continue;
      for (const [x, y] of groundTiles(entry)) {
        if (groundItem(p, entry.item(), x, y)) continue;
        // Owner-only: one that went public would be found here for the next player, who can neither see nor take it.
        manager.registerLocation(p, new core.Item(entry.item(), 1), new core.Location(x, y, 0), undefined, { goesGlobal: false });
      }
    }
  }
  /** "ground-items:taken": the item is in the pack. A take refused for want of room never gets here, so it stays lying. */
  function pickUp(event) {
    const { player: p, itemId: groundItemId, groundItem: taken } = event;
    if (!p || !inChapter(p)) return;
    const entry = GROUND.find((candidate) => candidate.item() === groundItemId);
    const tile = tileOf(taken?.getPosition?.());
    if (!entry || !tile || !groundTiles(entry).some(([x, y]) => x === tile.x && y === tile.y)) return;
    const state = stateOf(p);
    update(p, { taken: { ...(state.taken ?? {}), [groundItemId]: true }, [entry.flag]: true });
    if (groundItemId === I.SHADOW_BLOCKER_SCHEMATIC) { animate(p, 832); sound(p, 2582); }
    const manager = api.getItemOnGroundManager?.();
    for (const [x, y] of groundTiles(entry)) {
      if (x === tile.x && y === tile.y) continue;
      const twin = groundItem(p, groundItemId, x, y);
      if (twin) manager.deregister?.(twin);
    }
  }

  // ---- What Ketla gives back -------------------------------------------------------------------
  /** The quest items the player has had, still needs and has nowhere. */
  function lostItems(p, state) {
    const had = [
      ...GROUND.map((entry) => [entry.item(), state.taken?.[entry.item()] && !state[entry.spent]]),
      [I.PERFECTED_SHADOW_TORCH_SCHEMATIC_2, state.fakeSchematicFound && !state.perfectSchematicGiven],
      [I.ICON_SEGMENT, state.iconSegment1 && !state.strangeIcon],
      [I.ICON_SEGMENT_2, state.iconSegment2 && !state.strangeIcon],
      [I.STRANGE_ICON_2, state.strangeIcon && !state.iconUsed],
    ];
    return had.filter(([itemId, needed]) => needed && !ownsAnywhere(api, p, itemId)).map(([itemId]) => itemId);
  }
  /**
   * Wiki (Desert Treasure II, rev 15401542, change of 27 March 2024): "Players in Lassar during the quest
   * can now reclaim lost quest items from Ketla." No transcript or recording has that talk: her line and
   * the box are the ones she gives a lost blackstone fragment with. The items are in the pack before she
   * speaks, so walking away loses nothing; `then` is her usual talk, and `reserved` the slots it needs.
   */
  function returnLost(p, npcId, then, reserved = 0) {
    const state = stateOf(p);
    if (!state.cameTo) return false;
    const lost = lostItems(p, state);
    if (!lost.length) return false;
    const given = lost.slice(0, Math.max(0, freeSlots(p) - reserved));
    if (!given.length) {
      if (freeSlots(p) < 1) p.sendMessage("You don't have enough inventory space.");
      return false;
    }
    const { DialogueChainBuilder, NpcDialogue, ItemStatementDialogue, ActionDialogue, ItemDefinition } = core;
    const chain = new DialogueChainBuilder().add(new NpcDialogue(0, npcId, "You will need this."));
    given.forEach((itemId, index) => {
      p.getInventory().adds(itemId, 1);
      chain.add(new ItemStatementDialogue(index + 1, itemId, `Ketla gives you the ${ItemDefinition.forId(itemId).getName().toLowerCase()}.`));
    });
    chain.add(new ActionDialogue(given.length + 1, { execute() { p.getDialogueManager().reset(); then(); } }));
    p.getDialogueManager().startDialogues(chain);
    return true;
  }

  // ---- Tentacle barriers ----------------------------------------------------------------------
  // dt2_lassar_barrier_shadow_t1..t3 (48205/48208/48211); each burns for its torch or a better one.
  const BARRIER_IDS = [48205, 48208, 48211];
  const BURNING_IDS = [48206, 48209, 48212];
  const BARRIERS = [
    // 2349,6343 is a tier 1 (48205) in 1703 (282235).
    ...[[2417, 6413], [2424, 6439], [2349, 6343]].map(([x, y]) => ({ x, y, tier: 1 })),
    ...[[2392, 6411], [2383, 6408], [2351, 6386], [2322, 6398]].map(([x, y]) => ({ x, y, tier: 2 })),
    ...[2396, 2397, 2398, 2399, 2400, 2401, 2402, 2403, 2404].map((x) => ({ x, y: 6393, tier: 3, cathedral: true })),
  ];
  const TORCHES = () => [[I.BASIC_SHADOW_TORCH, 1], [I.SUPERIOR_SHADOW_TORCH, 2], [I.PERFECTED_SHADOW_TORCH, 3]];
  const torchTier = (p) => Math.max(0, ...TORCHES().filter(([id]) => has(p, id)).map(([, tier]) => tier));
  const burned = (state, barrier) => barrier.cathedral ? !!state.cathedralTentacles : !!state.tentacles?.[key(barrier.x, barrier.y)];
  function burnBarrier(p, x, y) {
    const state = stateOf(p);
    const barrier = BARRIERS.find((candidate) => candidate.x === x && candidate.y === y);
    if (!barrier || !state.inShadow || burned(state, barrier)) return false;
    if (torchTier(p) < barrier.tier) return true;
    // rsprox 1703, 251424-251572: seq 5212, the burning loc and spotanim 2455 on each tile, sound 2596;
    // two ticks later the barrier is gone. No message.
    const row = barrier.cathedral ? BARRIERS.filter((candidate) => candidate.cathedral) : [barrier];
    animate(p, 5212);
    sound(p, 2596);
    for (const tile of row) {
      setLoc(p, `barrier:${tile.x},${tile.y}`, [BURNING_IDS[tile.tier - 1], tile.x, tile.y, 0, 10, 0]);
      if (core.Graphic) sender(p).sendGraphic?.(new core.Graphic(2455), new core.Location(tile.x, tile.y, 0));
    }
    const patch = barrier.cathedral ? { cathedralTentacles: true }
      : { tentacles: { ...(state.tentacles ?? {}), [key(x, y)]: true } };
    // The names the journal and older saves read.
    if (x === 2351 && y === 6386) patch.plazaTentacle = true;
    if (x === 2392 && y === 6411) patch.choirSouth = true;
    if (x === 2383 && y === 6408) patch.choirWest = true;
    if (x === 2349 && y === 6343) patch.green = true;
    update(p, patch);
    nextTicks(p, 2, () => row.forEach((tile) => setLoc(p, `barrier:${tile.x},${tile.y}`, null)));
    return true;
  }

  // ---- Shadow devices -------------------------------------------------------------------------
  const DEVICE_ITEMS = [];
  const DEVICES = () => ({
    [I.SHADOW_BLOCKER]: { name: "Shadow Blocker", material: 48213, shadow: 48214 },
    [I.REVITALISING_IDOL]: { name: "Revitalising Idol", material: 48215, shadow: 48216 },
    [I.ANIMA_PORTAL]: { name: "Anima Portal", material: 48218, shadow: 48219 },
  });
  // Live placements (rsprox 1703, 248213-279678); a device goes down on the player's own tile.
  const SLOTS = () => [
    [I.SHADOW_BLOCKER, 2606, 6359], [I.SHADOW_BLOCKER, 2641, 6428], [I.SHADOW_BLOCKER, 2649, 6406], [I.SHADOW_BLOCKER, 2574, 6449],
    [I.REVITALISING_IDOL, 2688, 6415], [I.REVITALISING_IDOL, 2578, 6445], [I.ANIMA_PORTAL, 2576, 6447],
  ];
  function placeDevice(p, itemId) {
    const device = DEVICES()[itemId];
    if (!device || !has(p, itemId)) return false;
    const state = stateOf(p);
    const position = here(p);
    const slot = !state.inShadow && position?.z === 0 && SLOTS().find(([id, x, y]) => id === itemId
      && Math.max(Math.abs(position.x - x), Math.abs(position.y - y)) <= 1
      && !state.placed?.[key(x, y)]);
    if (!slot) {
      p.sendMessage("This isn't a suitable location to place that.");
      return true;
    }
    p.getInventory().deleteNumber(itemId, 1);
    animate(p, 827);
    sound(p, 2739, 20);
    const placed = { ...(state.placed ?? {}), [key(position.x, position.y)]: itemId };
    const idolUsed = { ...(state.idolUsed ?? {}) };
    delete idolUsed[key(position.x, position.y)];
    const next = update(p, { placed, idolUsed, ...legacyPlacement(placed) });
    nextTicks(p, 1, () => syncDevices(p, next));
    return true;
  }
  // The flags the journal reads, from the slots now filled.
  function legacyPlacement(placed) {
    const near = (x, y) => Object.keys(placed).some((tile) => {
      const [px, py] = tile.split(",").map(Number);
      return Math.max(Math.abs(px - x), Math.abs(py - y)) <= 1;
    });
    return {
      blockerPlaced: near(2606, 6359), pubBlocker: near(2641, 6428), redBlockerPlaced: near(2649, 6406),
      whiteBlockerPlaced: near(2574, 6449), whiteAnimaPlaced: near(2576, 6447), whiteIdolPlaced: near(2578, 6445),
      idolPlaced: near(2688, 6415),
    };
  }
  function syncDevices(p, state) {
    const wanted = new Set();
    for (const [tile, itemId] of Object.entries(state.placed ?? {})) {
      const device = DEVICES()[itemId];
      if (!device) continue;
      const [x, y] = tile.split(",").map(Number);
      const used = itemId === I.REVITALISING_IDOL && state.idolUsed?.[tile];
      setLoc(p, `device:${tile}`, [device.material, x, y, 0, 10, 0]);
      setLoc(p, `device-shadow:${tile}`, [used ? 48217 : device.shadow, x - SHADOW, y, 0, 10, 0]);
      wanted.add(`device:${tile}`).add(`device-shadow:${tile}`);
    }
    for (const name of [...(owned.get(p)?.keys() ?? [])]) {
      if (name.startsWith("device") && !wanted.has(name)) setLoc(p, name, null);
    }
  }
  function pickUpDevice(p, x, y) {
    const state = stateOf(p);
    const itemId = state.placed?.[key(x, y)];
    if (!itemId) return false;
    if (freeSlots(p) < 1) { statement(p, "You don't have enough inventory space to do that."); return true; }
    const placed = { ...state.placed };
    delete placed[key(x, y)];
    p.getInventory().adds(itemId, 1);
    sound(p, 2581);
    syncDevices(p, update(p, { placed, ...legacyPlacement(placed) }));
    return true;
  }
  function recall(p) {
    const state = stateOf(p);
    const items = Object.values(state.placed ?? {});
    if (!items.length) return true;
    if (freeSlots(p) < items.length) { statement(p, "You don't have enough inventory space to do that."); return true; }
    yesNo(p, "Recall your devices?", () => {
      const current = Object.values(stateOf(p).placed ?? {});
      if (!current.length) return;
      if (freeSlots(p) < current.length) { statement(p, "You don't have enough inventory space to do that."); return; }
      current.forEach((id) => p.getInventory().adds(id, 1));
      syncDevices(p, update(p, { placed: {}, idolUsed: {}, ...legacyPlacement({}) }));
      sound(p, 1296);
      if (current.length === 1) itemBox(p, current[0], "You recall your device.");
      else ctx.doubleItemStatement(p, current[0], current[1], "You recall your devices.");
    });
    return true;
  }
  const IDOL_RESTORE = 50;
  function useIdol(p, x, y) {
    const state = stateOf(p);
    const tile = key(x + SHADOW, y);
    if (!state.inShadow || state.placed?.[tile] !== I.REVITALISING_IDOL || state.idolUsed?.[tile]) return false;
    p.sendMessage("The Revitalising Idol restores some of your sanity.");
    sound(p, 4723);
    // Wiki and rsprox 1703 (14423: 35 -> 85; 56 and 52 -> 100): 50 back, capped at 100.
    const sanity = Math.min(100, Number(state.sanity ?? 100) + IDOL_RESTORE);
    syncDevices(p, update(p, { sanity, idolUsed: { ...(state.idolUsed ?? {}), [tile]: true } }));
    return true;
  }

  // ---- Ketla's workbench ----------------------------------------------------------------------
  // What Ketla has built (the schematic varbits) and the player does not hold or have placed.
  function workbenchItems(p, state) {
    const placed = Object.values(state.placed ?? {});
    const out = [];
    const add = (earned, itemId, name) => {
      if (earned && !has(p, itemId) && !placed.includes(itemId)) out.push({ itemId, name });
    };
    add(state.blockerDesigned, I.SHADOW_BLOCKER, "Shadow Blocker");
    const torch = state.perfectTorchSchematic ? I.PERFECTED_SHADOW_TORCH : state.superiorTorchSchematic ? I.SUPERIOR_SHADOW_TORCH
      : state.torchSchematic ? I.BASIC_SHADOW_TORCH : null;
    if (torch) add(true, torch, "Shadow Torch");
    add(state.idolSchematic, I.REVITALISING_IDOL, "Revitalising Idol");
    add(state.animaSchematic, I.ANIMA_PORTAL, "Anima Portal");
    // Wiki: a lost blackstone fragment comes back from Ketla or her workbench. From the vision on
    // she can't be spoken to (12399 has no options, as live), so the workbench has it.
    const ownsFragment = FRAGMENTS().some((id) => has(p, id) || ctx.hasBanked?.(p, id));
    if (state.blackstone && !ownsFragment) out.push({ itemId: I.BLACKSTONE_FRAGMENT_2, name: "blackstone fragment" });
    return out;
  }
  function take(p, items) {
    if (freeSlots(p) < items.length) { statement(p, "You don't have enough inventory space to do that."); return; }
    const { DialogueChainBuilder, ItemStatementDialogue } = core;
    const chain = new DialogueChainBuilder();
    items.forEach(({ itemId, name }, index) => {
      // A better torch replaces the one before it (rsprox 1703, 264406).
      if (name === "Shadow Torch") TORCHES().forEach(([id]) => id !== itemId && p.getInventory().deleteNumber(id, p.getInventory().getAmount(id)));
      p.getInventory().adds(itemId, 1);
      chain.add(new ItemStatementDialogue(index, itemId, `You take the ${name} from the workbench.`));
    });
    const state = stateOf(p);
    const patch = {};
    for (const { itemId } of items) {
      if (itemId === I.SHADOW_BLOCKER) patch.blocker = true;
      if (itemId === I.BASIC_SHADOW_TORCH) patch.basicTorch = true;
      if (itemId === I.SUPERIOR_SHADOW_TORCH) patch.superiorTorch = true;
      if (itemId === I.PERFECTED_SHADOW_TORCH) patch.perfectTorch = true;
      if (itemId === I.REVITALISING_IDOL) patch.idol = true;
      if (itemId === I.ANIMA_PORTAL) patch.animaPortal = true;
    }
    if (Object.keys(patch).some((name) => !state[name])) update(p, patch);
    sound(p, 2582);
    p.getDialogueManager().startDialogues(chain);
  }
  function useWorkbench(p) {
    const items = workbenchItems(p, stateOf(p));
    if (!items.length) return true;
    const close = () => sender(p).sendInterfaceRemoval?.();
    if (items.length === 1) {
      api.sendMultiChatboxPrompt(p, `There's ${/^[AEIOU]/.test(items[0].name) ? "an" : "a"} ${items[0].name} on the workbench.`,
        "Take it.", () => { close(); take(p, items); }, "Leave it.", close);
      return true;
    }
    const options = items.flatMap((item) => [`Take the ${item.name}.`, () => { close(); take(p, [item]); }]);
    api.sendMultiChatboxPrompt(p, "There's a selection of items on the workbench.", ...options,
      "Take everything.", () => { close(); take(p, items); }, "Leave the items.", close); // rsprox 1703, 292462
    return true;
  }

  // ---- Locked doors and chests ----------------------------------------------------------------
  // Shadow Realm leaves of the furnace and pub doors; their material twins stay locked and silent.
  const DOORS = [
    { tiles: [[2350, 6360], [2350, 6359]], key: () => I.SHADOW_KEY, flag: "doorUnlocked" },
    { tiles: [[2385, 6427], [2385, 6428], [2384, 6427], [2384, 6428]], key: () => I.SHADOW_KEY_2, flag: "pubOpened" },
  ];
  const MATERIAL_LOCKED = [[2606, 6360], [2606, 6359], [2641, 6427], [2641, 6428]];
  const picking = new WeakMap();
  const PICK_LINES = ["You attempt to unlock the doors...", "The lock is quite fiddly...",
    "It's almost like it's fighting back...", "You feel like you're nearly there..."];
  // rsprox 1703, 248780-249493: 36 ticks, a line every 8, seq 10095 and sound 2407 every 4.
  function pickDoor(p, door, object) {
    if (picking.has(p)) return;
    const start = here(p);
    let ticks = 0;
    const task = new (class extends core.Task {
      constructor() { super(1, p, true); }
      execute() {
        const now = here(p);
        if (!now || now.x !== start.x || now.y !== start.y || p.isRegistered?.() === false) { picking.delete(p); this.stop(); return; }
        if (ticks < 36) {
          if (ticks % 8 === 0 && ticks / 8 < PICK_LINES.length) p.sendMessage(PICK_LINES[ticks / 8]);
          if (ticks % 4 === 0) { animate(p, 10095); sound(p, 2407, 5); }
          ticks++;
          return;
        }
        picking.delete(p);
        this.stop();
        if (!has(p, door.key())) return;
        p.getInventory().deleteNumber(door.key(), 1);
        sound(p, 2419);
        update(p, { [door.flag]: true, ...(door.flag === "doorUnlocked" ? { purpleKey: false } : { blueKey: false }) });
        itemBox(p, door.key(), "You unlock the doors.");
        if (object) api.emitCustomEvent("door:open", { player: p, object, handled: false });
      }
    })();
    picking.set(p, task);
    core.TaskManager.submit(task);
  }
  function doorToggle(event) {
    const p = event?.player;
    if (!p || event.handled || event.clickType !== 1 || !inChapter(p)) return;
    const tile = tileOf(event.location);
    if (!tile || tile.z !== 0 && !(tile.x === 2784 && tile.y === 6287)) return;
    const state = stateOf(p);
    if (tile.x === 2784 && tile.y === 6287 && tile.z === 1) return cisternGate(event, p, state);
    if (MATERIAL_LOCKED.some(([x, y]) => x === tile.x && y === tile.y)) { event.handled = true; return; }
    const door = DOORS.find((candidate) => candidate.tiles.some(([x, y]) => x === tile.x && y === tile.y));
    if (door) {
      if (state[door.flag]) return; // unlocked: the Doors plugin swings it
      event.handled = true;
      if (state.inShadow && has(p, door.key())) pickDoor(p, door, event.object);
      return;
    }
    // A shadow door behind a tentacle barrier stays shut until the barrier burns.
    const blocked = BARRIERS.some((barrier) => !barrier.cathedral && !burned(state, barrier)
      && Math.max(Math.abs(barrier.x - tile.x), Math.abs(barrier.y - tile.y)) <= 1);
    if (state.inShadow && blocked) event.handled = true;
  }
  // rsprox 1703, 274093-274216 and 280627-282858: a 4-tick pick, then the key and a box.
  const CHESTS = () => [
    { name: "palace", x: 2316, y: 6450, id: 48235, open: 48243, rotation: 0, key: I.SHADOW_KEY_3, flag: "fakeSchematicFound",
      reward: I.PERFECTED_SHADOW_TORCH_SCHEMATIC_2, text: "You unlock the chest and find a schematic inside." },
    { name: "red", x: 2392, y: 6405, id: 48232, open: 48240, rotation: 1, key: I.SHADOW_KEY_4, flag: "redKeyUsed",
      reward: I.ICON_SEGMENT, text: "You unlock the chest and find part of a strange icon inside." },
    { name: "green", x: 2354, y: 6339, id: 48232, open: 48240, rotation: 1, key: I.SHADOW_KEY_5, flag: "greenKeyUsed",
      reward: I.ICON_SEGMENT_2, text: "You unlock the chest and find part of a strange icon inside." },
  ];
  function chestShown(state, chest) {
    if (!state.inShadow || state[chest.flag]) return false;
    return chest.name !== "palace" || !!state.braziersComplete;
  }
  function openChest(p, chest) {
    const state = stateOf(p);
    if (!chestShown(state, chest) || picking.has(p) || !has(p, chest.key)) return true;
    if (freeSlots(p) < 1 && p.getInventory().getAmount(chest.key) !== 1) { statement(p, "You don't have enough inventory space to do that."); return true; }
    p.sendMessage("You attempt to unlock the chest...");
    animate(p, 536);
    const start = here(p);
    picking.set(p, true);
    nextTicks(p, 4, () => {
      picking.delete(p);
      const now = here(p);
      if (!now || now.x !== start.x || now.y !== start.y || !has(p, chest.key)) return;
      p.getInventory().deleteNumber(chest.key, 1);
      p.getInventory().adds(chest.reward, 1);
      sound(p, 2419); sound(p, 52); sound(p, 51);
      const patch = { [chest.flag]: true };
      if (chest.name === "palace") patch.whiteKey = false;
      if (chest.name === "red") Object.assign(patch, { redKey: false, iconSegment1: true });
      if (chest.name === "green") Object.assign(patch, { greenKey: false, iconSegment2: true });
      update(p, patch);
      setLoc(p, `chest:${chest.name}`, [chest.open, chest.x, chest.y, 0, 10, chest.rotation]);
      nextTicks(p, 2, () => setLoc(p, `chest:${chest.name}`, null));
      itemBox(p, chest.reward, chest.text);
    });
    return true;
  }

  // ---- Braziers, the pub remnant, the cistern and the pillar ----------------------------------
  const BRAZIERS = [[2318, 6446], [2321, 6449], [2323, 6455], [2312, 6444]];
  function lightBrazier(p, x, y) {
    const state = stateOf(p);
    if (!state.inShadow || state.braziersComplete || !BRAZIERS.some(([bx, by]) => bx === x && by === y)) return false;
    if (state.braziers?.[key(x, y)] || torchTier(p) < 1) return true;
    const braziers = { ...(state.braziers ?? {}), [key(x, y)]: true };
    animate(p, 5212);
    sound(p, 2596);
    p.sendMessage("You light the brazier.");
    const complete = BRAZIERS.every(([bx, by]) => braziers[key(bx, by)]);
    const next = update(p, { braziers, braziersComplete: complete });
    if (complete) sender(p).sendAreaSound?.(438, x, y, 0, 1, 0, 10);
    syncScene(p, next);
    return true;
  }
  function touchRemnant(p) {
    const state = stateOf(p);
    if (!state.inShadow || state.pubRemnant) return false;
    sound(p, 5579);
    syncScene(p, update(p, { pubRemnant: true }));
    talk(p, N.MYSTERIOUS_VOICE_8, "the-whisperer-viewing-the-remnant-in-the-pub");
    return true;
  }
  function enterDrain(p) {
    if (!stateOf(p).pubRemnant) return false; // 49488 is the inactive drain before 15126 reaches 31
    freeze(p, true);
    fade(p, true);
    nextTicks(p, 2, () => {
      if (!died(p)) {
        p.moveTo(new core.Location(2784, 6282, 1)); // rsprox 1703, 284079-284102
        update(p, { drainEntered: true });
      }
      fade(p, false);
      freeze(p, false);
    });
    nextTicks(p, 4, () => sender(p).closeSubInterface?.(OVERLAY));
    return true;
  }
  function cisternGate(event, p, state) {
    if (event.objectId !== 48301 && event.objectId !== 48302) return;
    if (state.iconUsed) return; // the Doors plugin swings it
    event.handled = true;
    const icon = I.STRANGE_ICON_2;
    if (!has(p, icon)) return;
    p.getInventory().deleteNumber(icon, 1);
    update(p, { iconUsed: true, drainGateOpen: true });
    sound(p, 2412);
    sound(p, 2419, 20);
    itemBox(p, icon, "You raise the icon towards the gate and it disintegrates. As it does, you hear the click of the gate unlocking.");
    if (event.object) api.emitCustomEvent("door:open", { player: p, object: event.object, handled: false });
  }
  function inspectPillar(p) {
    const state = stateOf(p);
    if (!state.iconUsed || state.escapedVision) return false;
    statementThen(p, "As you look upon the pillar, you feel a coldness wash over you unlike anything you've felt before...",
      () => talk(p, N.KETLA, "the-whisperer-inspecting-the-totem-in-the-cistern"));
    return true;
  }

  // ---- Teleporters ----------------------------------------------------------------------------
  const TELEPORTERS = [
    [2593, 6424, 49479, "Palace"], [2617, 6417, 49480, "Plaza"], [2611, 6379, 49482, "Northern Science District"],
    [2599, 6341, 49483, "Southern Science District"], [2643, 6434, 49484, "Western Residential District"],
    [2652, 6405, 49481, "Cathedral"], [2691, 6415, 49485, "Eastern Residential District"],
  ];
  function useTeleporter(p, index, option) {
    const state = stateOf(p);
    const active = TELEPORTERS.map((_, i) => Boolean(state.teleporters?.[i]));
    if (!active[index]) {
      active[index] = true;
      update(p, { teleporters: active });
      sound(p, 4794);
      statement(p, "You activate the teleporter.");
      return true;
    }
    if (option === "activate") return true;
    // shortcut: the destination interface was not captured; a chatbox list of the active teleporters.
    const destinations = TELEPORTERS.map(([x, y, , name], i) => active[i] && i !== index
      ? [`${name}.`, () => { sender(p).sendInterfaceRemoval?.(); p.moveTo(new core.Location(x, y, 0)); }] : null).filter(Boolean);
    showDestinations(p, destinations, 0);
    return true;
  }
  function showDestinations(p, destinations, offset) {
    if (!destinations.length) return;
    const visible = destinations.slice(offset, offset + 4);
    const options = visible.flat();
    if (offset + visible.length < destinations.length) options.push("More...", () => showDestinations(p, destinations, offset + visible.length));
    api.sendMultiChatboxPrompt(p, "Select an Option", ...options);
  }

  // ---- The cathedral ---------------------------------------------------------------------------
  const scenes = new WeakSet();
  // rsprox 1703, 244456-244512: seq 8584, sound 4311 and a fade at 2656,6395; seven ticks later the
  // player wakes beside Ketla's workshop.
  function cameToCathedral(p) {
    scenes.add(p);
    freeze(p, true);
    animate(p, 8584);
    sound(p, 4311);
    fade(p, true);
    minimap(p, true);
    const stillComing = onTheWay(p);
    let left = false;
    nextTicks(p, 7, () => {
      // Teleported out or dead meanwhile: they do not wake beside Ketla, and the scene is not told again.
      if (!stillComing()) {
        left = true;
        if (fadeUp(p)) fade(p, false);
        minimap(p, false);
        return;
      }
      p.moveTo(new core.Location(KETLA_TILE[0], KETLA_TILE[1], 0));
      update(p, { cameTo: true });
      ctx.ensureKetla?.(p);
      fade(p, false);
      minimap(p, false);
    });
    nextTicks(p, 10, () => {
      scenes.delete(p);
      freeze(p, false);
      sender(p).closeSubInterface?.(OVERLAY);
      if (!left) talk(p, N.KETLA, "the-whisperer-talking-to-ketla-after-coming-to");
    });
  }
  // rsprox 1703, 293586-294175 (ticks 15802-15829), counted from the fade: the cutscene starts at +2,
  // fades in at +4, the cutscene Whisperer (12213, whisperer_cutscene) rises at +9 with seq 10228
  // facing the player, the "The Whisperer" title opens at +10, the fade out comes at +25 and the
  // fight starts at +27. The capture's cutscene is its own instance; the figure stands on the boss's
  // tile (2655,6368) with the player 1 east and 8 north of it, as in the capture (tile inferred).
  const CUTSCENE_NPC = 12213, CUTSCENE_SEQ = 10228, CUTSCENE_TILE = [2655, 6368], CUTSCENE_PLAYER = [2656, 6376];
  // 15829: the player 1 east and 14 north of the Odd Figure (2655,6368), as the boss plugin's site.arrival.
  const FIGHT_LANDING = [2656, 6382];
/** rsprox 1703 [15805]: the cathedral camera, a tick after the cutscene opens at +2. */
const CUTSCENE_CAMERA = { ticks: 3, move: [2656, 6384, 500], look: [2656, 6379, 498], settledMove: [2656, 6380, 500], rates: { rate: 232, rate2: 100 } };
  const cutsceneNpcs = new WeakMap();
  function clearCutscene(p) {
    const npc = cutsceneNpcs.get(p);
    if (npc) api.removeNpc?.(npc);
    cutsceneNpcs.delete(p);
  }
  function enterCathedral(p) {
    scenes.add(p);
    freeze(p, true);
    fade(p, true);
    // Teleported out or dead meanwhile, the scene ends for them: nothing more moves or tells them, and their last steps
    // (the fade, the freeze) are still lifted. Their own moves below are taken into account.
    let here = onTheWay(p);
    let left = false;
    let interfaceOn = false;
    const releaseInterface = () => {
      if (!interfaceOn) return;
      interfaceOn = false;
      cinematicState(p, false);
      restoreSideTabs(p);
      sender(p).sendCameraReset?.();
    };
    const present = () => {
      if (left || !here()) {
        left = true;
        clearCutscene(p);
        releaseInterface();
        return false;
      }
      return true;
    };
    nextTicks(p, 2, () => {
      if (!present()) return;
      setCutsceneInterface(p, true);
      interfaceOn = true;
      p.moveTo(new core.Location(CUTSCENE_PLAYER[0], CUTSCENE_PLAYER[1], 0));
      here = onTheWay(p);
    });
    nextTicks(p, CUTSCENE_CAMERA.ticks, () => {
      if (!present()) return;
      const s = sender(p);
      s.sendCameraMoveTo?.(CUTSCENE_CAMERA.move[0], CUTSCENE_CAMERA.move[1], CUTSCENE_CAMERA.move[2], CUTSCENE_CAMERA.rates);
      s.sendCameraLookAt?.(CUTSCENE_CAMERA.look[0], CUTSCENE_CAMERA.look[1], CUTSCENE_CAMERA.look[2], CUTSCENE_CAMERA.rates);
      s.sendCameraMoveTo?.(CUTSCENE_CAMERA.settledMove[0], CUTSCENE_CAMERA.settledMove[1], CUTSCENE_CAMERA.settledMove[2], { cycles: 1, easing: "linear", ignoreTerrain: false }); // captured as 0 cycles; the encoder needs at least one
      s.sendCameraRotateToCoordinate?.(CUTSCENE_CAMERA.look[0], CUTSCENE_CAMERA.look[1], CUTSCENE_CAMERA.look[2], 1, "linear");
    });
    nextTicks(p, 4, () => fade(p, false));
    nextTicks(p, 9, () => {
      if (!present()) return;
      clearCutscene(p);
      const npc = api.spawnNpc?.({ id: CUTSCENE_NPC, x: CUTSCENE_TILE[0], y: CUTSCENE_TILE[1], z: 0, owner: p, ownerOnly: true, wanderRadius: 0 });
      if (!npc) return;
      cutsceneNpcs.set(p, npc);
      npc.setPositionToFace?.(new core.Location(CUTSCENE_TILE[0] + 1, CUTSCENE_TILE[1] + 20, 0));
      if (core.Animation) npc.performAnimation?.(new core.Animation(CUTSCENE_SEQ));
    });
    nextTicks(p, 10, () => present() && showChapterTitle(p, "The Whisperer"));
    // 15827 (+25): dt2_lassar 42 with the fade out.
    nextTicks(p, 25, () => {
      if (!present()) return;
      update(p, { cathedralEntered: true });
      fade(p, true);
    });
    nextTicks(p, 27, () => {
      if (!present()) return;
      clearCutscene(p);
      ctx.markBossStarted(p);
      p.moveTo(new core.Location(FIGHT_LANDING[0], FIGHT_LANDING[1], 0));
      here = onTheWay(p);
      releaseInterface();
    });
    // 15830-15833: the fade in and the minimap at +28, the overlay closed at +30 and the sanity HUD
    // (834) opened in its place at +31, before the Odd Figure is disturbed.
    nextTicks(p, 28, () => {
      scenes.delete(p);
      freeze(p, false);
      fade(p, false);
      minimap(p, false);
    });
    // A fight started in between already holds the HUD there; only the fade is closed.
    const fadeShown = () => [undefined, FADE].includes(sender(p).getSubInterfaceAt?.(OVERLAY)?.groupId);
    nextTicks(p, 30, () => { if (fadeShown()) sender(p).closeSubInterface?.(OVERLAY); });
    nextTicks(p, 31, () => {
      if (present() && !stateOf(p).whispererDefeated && fadeShown()) showQuestHud(p);
    });
  }
  function processCathedral(p, state, position) {
    if (scenes.has(p) || state.inShadow || position.z !== 0 || position.x < 2640 || position.x > 2676) return;
    if (!state.cameTo && position.x >= 2650 && position.x <= 2662 && position.y >= 6386 && position.y <= 6395) {
      cameToCathedral(p);
      return;
    }
    if (!state.cameTo || state.whispererDefeated) return;
    // The tentacles in the Shadow Realm's doorway hold the material one shut (rsprox 1703, 291974).
    if (!state.cathedralTentacles && position.x >= 2650 && position.x <= 2662 && position.y <= 6393 && position.y >= 6386) {
      p.moveTo(new core.Location(position.x, 6394, 0));
      p.sendMessage("A strange magic seems to be blocking your path.");
      sound(p, 1970);
      return;
    }
    if (state.cathedralTentacles && !state.cathedralEntered && position.y <= 6384) enterCathedral(p);
  }
  function questEligible(request) {
    const p = request?.player;
    if (!p || !inChapter(p) || !ctx.medallionOpen(p)) return;
    const state = stateOf(p);
    if (state.cathedralEntered && !state.whispererDefeated) request.allow = true;
  }
  function questKill({ player: p, x, y }) {
    if (!p || !inChapter(p)) return;
    const state = update(p, { whispererDefeated: true, whispererStarted: true, remains: [x, y], inShadow: false });
    ctx.syncWhispererRemains(p, state);
    // rsprox 1703, 16251-16273: the fight's HUD goes, and six ticks after the kill the sanity HUD comes
    // back on the overlay until the player leaves Lassar.
    nextTicks(p, POST_KILL_HUD_DELAY, () => {
      if (!inLassar(here(p)) || inside(p) || switching.has(p)) return;
      showQuestHud(p);
    });
  }
  const POST_KILL_HUD_DELAY = 6;
  /** Players whose sanity HUD the chapter opened. It goes as they leave Lassar; in the fight the HUD is the boss plugin's. */
  const questHud = new WeakSet();
  /**
   * Back from the Shadow Realm the HUD stays until sanity is full, and closes three ticks after that (rsprox 1703, thirteen
   * times, first 262930-263059); a puddle used in those three keeps it (266717-267321). Player -> the tick it closes, null until full.
   */
  const restoring = new WeakMap();
  const RESTORED_HUD_TICKS = 3;
  function showQuestHud(p) {
    sender(p).sendSubInterface?.(OVERLAY, SANITY_HUD, 1);
    questHud.add(p);
    restoring.delete(p);
  }
  function processRestoredHud(p, state) {
    if (!restoring.has(p) || Number(state.sanity ?? 100) < 100) return;
    const closes = restoring.get(p);
    if (closes === null) restoring.set(p, now() + RESTORED_HUD_TICKS);
    else if (now() >= closes) closeQuestHud(p);
  }
  /** A login in the Shadow Realm, once the client has its game frame. Inferred: no recording logs in there. */
  function onBootstrap({ player: p }) {
    if (p && inChapter(p) && stateOf(p).inShadow && inLassar(tileOf(p.getLocation())) && !inside(p)) showQuestHud(p);
  }
  function closeQuestHud(p) {
    restoring.delete(p);
    if (!questHud.delete(p) || inside(p)) return;
    if ((sender(p).getSubInterfaceAt?.(OVERLAY)?.groupId ?? SANITY_HUD) === SANITY_HUD) sender(p).closeSubInterface?.(OVERLAY);
  }

  // ---- Scene ------------------------------------------------------------------------------------
  function syncScene(p, state) {
    const shadow = !!state.inShadow;
    for (const barrier of BARRIERS) {
      const name = `barrier:${barrier.x},${barrier.y}`;
      const current = owned.get(p)?.get(name);
      if (current && BURNING_IDS.includes(current.id)) continue;
      setLoc(p, name, shadow && state.entered && !burned(state, barrier)
        ? [BARRIER_IDS[barrier.tier - 1], barrier.x, barrier.y, 0, 10, 0] : null);
    }
    for (const chest of CHESTS()) {
      const current = owned.get(p)?.get(`chest:${chest.name}`);
      if (current && current.id === chest.open) continue;
      setLoc(p, `chest:${chest.name}`, chestShown(state, chest) ? [chest.id, chest.x, chest.y, 0, 10, chest.rotation] : null);
    }
    for (const [x, y] of BRAZIERS) {
      const lit = state.braziers?.[key(x, y)];
      // Once all four burn the map's own lit brazier (48252) shows.
      setLoc(p, `brazier:${x},${y}`, shadow && !state.braziersComplete ? [lit ? 48251 : 48253, x, y, 0, 10, 0] : null);
    }
    setLoc(p, "remnant", shadow && state.entered ? [state.pubRemnant ? 48246 : 48245, 2380, 6430, 1, 10, 0] : null);
    syncDevices(p, state);
  }

  function process({ player: p }) {
    if (!p) return;
    if (questHud.has(p) && (inside(p) || !inLassar(here(p)))) closeQuestHud(p);
    if (!inChapter(p)) return;
    const state = stateOf(p);
    if (!state.entered) return;
    const position = here(p);
    if (!inLassar(position)) { clearShadowNpcs(p); return; }
    syncGroundItems(p, state);
    syncScene(p, state);
    processCathedral(p, state, position);
    processSanity(p, state);
    processRestoredHud(p, stateOf(p));
    processShadowNpcs(p, state);
    if (state.inShadow && !inside(p)) processWhispers(p);
  }
  function onTick() { fallbackTick++; }

  // ---- Dialogue ---------------------------------------------------------------------------------
  const KETLAS = () => [N.KETLA, N.KETLA_2, 12399];
  function dialogueAction(event) {
    const { player: p, stepId } = event;
    if (!p || !inChapter(p)) return;
    const state = stateOf(p);
    switch (stepId) {
      case "em2ULK": case "ws5gAK": // "The archaeologist gives you some rope." (rsprox 1703, 239644)
        if (!has(p, I.VERY_LONG_ROPE) && !state.ropeTied) p.getInventory().adds(I.VERY_LONG_ROPE, 1);
        event.box = { items: [I.VERY_LONG_ROPE] };
        update(p, { rope: true });
        return;
      case "45ZEIK":
        event.box = { items: [I.STRANGE_ICON_2] };
        return;
      case "foYwmu": {
        // The came-to talk's ring branch ends in a Wiki "continue" jump the runner can't follow; live
        // goes straight on into the ring talk (rsprox 1703, 245738-245785), so its box and lines play here.
        const ringTalk = ringTalkSteps();
        if (ringTalk) { event.steps = ringTalk; return; }
        event.box = { items: [I.RING_OF_VISIBILITY] };
        if (has(p, I.RING_OF_VISIBILITY)) update(p, { ringShown: true });
        return;
      }
      case "sBouA5":
        event.box = { items: [I.RING_OF_VISIBILITY] };
        if (has(p, I.RING_OF_VISIBILITY)) update(p, { ringShown: true });
        return;
      case "JQeeJF":
        event.box = { items: [OBJ_BLACK_STONE] };
        if (state.ringShown) update(p, { fragmentShown: true });
        return;
      case "5mQjA2": case "FLyW0o": {
        // "Ketla gives you the blackstone fragment." (rsprox 1703, 246724): the plain fragment.
        if (!state.cameTo || !state.ringShown && !state.blackstone) return;
        const owns = FRAGMENTS().some((id) => has(p, id) || ctx.hasBanked?.(p, id));
        if (!owns && freeSlots(p) < 1) {
          // shortcut: 1703 had room; with none the fragment and its step wait for the next talk.
          event.text = "You don't have enough inventory space.";
          event.box = { statement: true };
          return;
        }
        if (!owns) p.getInventory().adds(I.BLACKSTONE_FRAGMENT_2, 1);
        event.box = { items: [I.BLACKSTONE_FRAGMENT_2] };
        update(p, { blackstone: true, fragmentShown: true });
        return;
      }
      case "tOep7b": handInSchematic(p, event); return;
      case "AYDmc1":
        // Always the blocker schematic's picture (rsprox 1703, 247014).
        event.box = { items: [I.SHADOW_BLOCKER_SCHEMATIC] };
        if (has(p, I.PERFECTED_SHADOW_TORCH_SCHEMATIC_2)) {
          p.getInventory().deleteNumber(I.PERFECTED_SHADOW_TORCH_SCHEMATIC_2, 1);
          update(p, { perfectSchematicGiven: true });
        }
        return;
      case "1Y6l8H": update(p, { visionStarted: true }); return;
      case "dUbk4i": p.moveTo(new core.Location(3232, 6308, 0)); return;
      case "8nNqFG": // rsprox 1703, 285957: back beside Ketla, 36 -> 38
        p.moveTo(new core.Location(KETLA_TILE[0], KETLA_TILE[1], 0));
        update(p, { escapedVision: true });
        return;
      default:
    }
  }
  // "the-whisperer-talking-to-ketla-with-the-ring-of-visibility" from its ring box (sBouA5) on.
  const DIALOGUE_PAGE = "Desert Treasure II - The Fallen Empire", RING_TALK = "the-whisperer-talking-to-ketla-with-the-ring-of-visibility";
  let ringTalk;
  function ringTalkSteps() {
    if (ringTalk === undefined) {
      const steps = require("../../../data/definitions/npc-dialogues.json")[DIALOGUE_PAGE]?.variants?.[RING_TALK] ?? [];
      const from = steps.findIndex((step) => step.id === "sBouA5");
      ringTalk = from >= 0 ? steps.slice(from) : null;
    }
    return ringTalk && structuredClone(ringTalk);
  }
  function handInSchematic(p, event) {
    event.box = { items: [I.SHADOW_BLOCKER_SCHEMATIC] }; // the live box shows 28377 for every schematic
    const order = [
      [I.SHADOW_BLOCKER_SCHEMATIC, { blockerSchematic: true, blockerDesigned: true }],
      [I.BASIC_SHADOW_TORCH_SCHEMATIC, { torchSchematic: true }],
      [I.REVITALISING_IDOL_SCHEMATIC, { idolSchematic: true }],
      [I.SUPERIOR_SHADOW_TORCH_SCHEMATIC, { superiorTorchSchematic: true }],
      [I.ANIMA_PORTAL_SCHEMATIC, { animaSchematic: true }],
    ];
    const found = order.find(([id]) => has(p, id));
    if (!found) return;
    p.getInventory().deleteNumber(found[0], 1);
    // Saved with the deletion, so a logout can't lose both; the varbits follow a tick later
    // (rsprox 1703, 247090).
    p.setAttribute(LASSAR, { ...stateOf(p), ...found[1], ketlaBriefed: true });
    nextTicks(p, 1, () => update(p, {}));
  }
  function dialogueLine(event) {
    const p = event?.player;
    if (!p || !inChapter(p) || !KETLAS().includes(event.npcId)) return;
    const state = stateOf(p);
    // The end of the vision (rsprox 1703, 286434): 38 -> 40 and the perfected torch schematic (15087).
    if (String(event.text ?? "").startsWith("Farewell, ") && state.escapedVision && !state.perfectTorchSchematic) {
      update(p, { perfectTorchSchematic: true });
    }
    // The end of the fake schematic's talk (rsprox 1703, 275543): 28 -> 30.
    if (state.perfectSchematicGiven && !state.silentChoir && /Silent Choir/i.test(String(event.text ?? ""))) {
      update(p, { silentChoir: true });
    }
  }
  function dialogueCondition({ player: p, npcId, stepId }) {
    if (!p || !inChapter(p)) return null;
    const state = stateOf(p);
    if (npcId === N.PRESCOTT) {
      // The Ramarno branch is Below Ice Mountain's post-quest chat; this server does not track it.
      if (stepId === "kMM5yZ") return false;
      if (stepId === "yRRbfR") return true;
      if (stepId === "1os4H_") return !has(p, I.VERY_LONG_ROPE);
      if (stepId === "G_Oyly") return has(p, I.VERY_LONG_ROPE);
    }
    if (KETLAS().includes(npcId)) {
      if (stepId === "ZZryZO") return !has(p, I.RING_OF_VISIBILITY);
      if (stepId === "DTumBz") return has(p, I.RING_OF_VISIBILITY);
      if (stepId === "CQzHJn") return !!state.pubRemnant;
      if (stepId === "ac80uN") return !state.pubRemnant;
    }
    return null;
  }

  // ---- Entry points the main file calls ---------------------------------------------------------
  /**
   * Once the quest is finished the workbench is the way to a new blackstone fragment (Wiki, Blackstone fragment: "After quest:
   * You might be able to get another from Ketla's workbench"). It shows the fragment alone, whatever the quest left built
   * (rsprox 234/03285, 20828-20830: "There's a Blackstone Fragment on the workbench." Take it. | Leave it.), and nothing
   * when one is carried or banked. Ketla is not there. The sinkhole and the exit are the Whisperer plugin's.
   */
  function afterQuest(p, tile, visibleId) {
    if (![ctx.KETLA_WORKBENCH, 49486].includes(visibleId) || tile.x !== 2645 || tile.y < 6438 || tile.y > 6442) return null;
    if (FRAGMENTS().some((id) => has(p, id) || ctx.hasBanked?.(p, id))) return true;
    const item = { itemId: I.BLACKSTONE_FRAGMENT_2, name: "Blackstone Fragment" };
    const close = () => sender(p).sendInterfaceRemoval?.();
    api.sendMultiChatboxPrompt(p, "There's a Blackstone Fragment on the workbench.",
      "Take it.", () => { close(); if (!FRAGMENTS().some((id) => has(p, id) || ctx.hasBanked?.(p, id))) take(p, [item]); }, "Leave it.", close);
    return true;
  }

  /** Lassar's objects. true/false is the answer; null is "not a Lassar object". */
  function handleObject(event, visibleId, option) {
    const p = event.player;
    const tile = tileOf(event.location);
    if (!tile) return null;
    if (!inChapter(p)) return ctx.finished?.(p) ? afterQuest(p, tile, visibleId) : null;
    const { x, y, z } = tile;
    const state = stateOf(p);
    if (x === SINKHOLE[0] && y === SINKHOLE[1] && z === 0 && SINKHOLE_LOCS.includes(visibleId)) {
      if (option === "attach-rope") return tieRope(p) || true;
      // Only attaching the rope asks "Climb down the rope?"; Climb-rope goes straight down (1703, 15628).
      if (option === "climb-rope" || option === "climb-down") { if (state.ropeTied) descend(p); return true; }
      return null;
    }
    if (!state.entered) return null;
    if (visibleId === 48198 && option === "climb-up") return climbOut(p);
    if (visibleId === 48199 && option === "use") return usePuddle(p, x, y);
    if (BARRIER_IDS.includes(visibleId) && option === "destroy") return burnBarrier(p, x, y) || true;
    if ([48213, 48215, 48218].includes(visibleId) && option === "pick-up") return pickUpDevice(p, x, y) || true;
    if (visibleId === 48216 && option === "use") return useIdol(p, x, y) || true;
    if (visibleId === 48253 && option === "light") return lightBrazier(p, x, y) || true;
    const chest = CHESTS().find((candidate) => candidate.x === x && candidate.y === y);
    if (chest && (visibleId === chest.id) && option === "open") return openChest(p, chest);
    if (visibleId === 48245 && option === "touch" && x === 2380 && y === 6430 && z === 1) return touchRemnant(p) || true;
    if (visibleId === 47817 && x === 2372 && y === 6429 && z === 0 && state.inShadow && option.startsWith("climb")) {
      p.moveTo(new core.Location(2373, 6428, 1)); // rsprox 1703, 276815
      return true;
    }
    if ([ctx.CISTERN_DRAIN, 48295].includes(visibleId)) return enterDrain(p) || true;
    if ([48305, 47734].includes(visibleId) && x === 2783 && y === 6303 && z === 0) return inspectPillar(p) || true;
    if ([ctx.KETLA_WORKBENCH, 49486].includes(visibleId) && x === 2645 && y >= 6438 && y <= 6442) return useWorkbench(p);
    const teleporter = TELEPORTERS.findIndex(([tx, ty, id]) => tx === x && ty === y && [id, 48201, 48202, 48203].includes(visibleId));
    if (teleporter >= 0 && z === 0) return useTeleporter(p, teleporter, option);
    return null;
  }
  function handleItemAction(event) {
    const { player: p, itemId } = event;
    const option = String(event.option || "").trim().toLowerCase();
    if (!inChapter(p) || !stateOf(p).entered) return false;
    let handled = false;
    if (option === "place" && DEVICES()[itemId]) handled = placeDevice(p, itemId);
    else if (FRAGMENTS().includes(itemId) && !inside(p)) {
      if (option === "recall") handled = recall(p);
      else if (option === "activate" || option === "use") {
        if (stateOf(p).inShadow) leaveShadow(p);
        handled = true;
      }
    }
    if (handled) event.handled = true;
    return handled;
  }
  function handleItemOnObject(event) {
    const { player: p, itemId, objectId } = event;
    const tile = tileOf(event.location);
    if (!tile || !inChapter(p)) return false;
    if (itemId === I.VERY_LONG_ROPE && tile.x === SINKHOLE[0] && tile.y === SINKHOLE[1] && SINKHOLE_LOCS.includes(objectId)) {
      event.handled = true;
      tieRope(p);
      return true;
    }
    return false;
  }
  function handleItemOnItem(event) {
    const { player: p, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!inChapter(p) || !pair.has(I.ICON_SEGMENT) || !pair.has(I.ICON_SEGMENT_2)) return false;
    if (!has(p, I.ICON_SEGMENT) || !has(p, I.ICON_SEGMENT_2)) return false;
    p.getInventory().deleteNumber(I.ICON_SEGMENT, 1);
    p.getInventory().deleteNumber(I.ICON_SEGMENT_2, 1);
    p.getInventory().adds(I.STRANGE_ICON_2, 1);
    update(p, { strangeIcon: true });
    sound(p, 1177);
    itemBox(p, I.STRANGE_ICON_2, "As you move them near each other, the two icon segments magically fuse together.");
    event.handled = true;
    return true;
  }
  function onLogout({ player: p }) {
    if (!p) return;
    clearLocs(p);
    clearShadowNpcs(p);
    clearCutscene(p);
    whispers.delete(p);
    picking.delete(p);
    questHud.delete(p);
    restoring.delete(p);
    sanityLostAt.delete(p);
    drainsFrom.delete(p);
  }

  [I.SHADOW_BLOCKER, I.REVITALISING_IDOL, I.ANIMA_PORTAL, I.BASIC_SHADOW_TORCH, I.SUPERIOR_SHADOW_TORCH, I.PERFECTED_SHADOW_TORCH]
    .forEach((id) => DEVICE_ITEMS.push(id));

  api.onCustomEvent("door:toggle", doorToggle);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onCustomEvent("npc-dialogue:line", dialogueLine);
  api.onCustomEvent("whisperer:quest-eligible", questEligible);
  api.onCustomEvent("whisperer:quest-kill", questKill);
  api.onNpcDialogueCondition?.(dialogueCondition);
  api.onCustomEvent("ground-items:taken", pickUp);
  api.onCanEquip?.(blockRing);
  api.onPlayerLogout?.(onLogout);
  api.onCustomEvent("player:bootstrap-complete", onBootstrap);

  return {
    returnLost, handleObject, handleItemAction, handleItemOnObject, handleItemOnItem, process, syncScene, clearLocs,
    // for tests
    PUDDLES, BARRIERS, GROUND, SLOTS, workbenchItems, questEligible, questKill, dialogueAction, dialogueLine, dialogueCondition,
    doorToggle, pickUp, blockRing, onTick,
  };
};
