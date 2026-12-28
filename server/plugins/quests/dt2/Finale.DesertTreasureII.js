/**
 * Desert Treasure II: the last medallion's trial and the finale, as live plays them (rsprox 1703,
 * ticks 16260-18142): the knockout at the vault door, the hideout cell (hairclip, lockpicking,
 * gate, chest), the altar scene and the Mysterious Figure's fight with its barrier, Asgarnia
 * Smith's betrayal, the horn room, the four wights, the aftermath, the completion scroll and the
 * ancient lamps. The main quest file keeps the shared state and calls in through the returned
 * functions.
 */
const { holds, sceneLayers } = require("../../world/AtmosphereOverlay");
const { onTheWay, taken, talkOn, watchScene } = require("../../world/Landing");

module.exports = function registerDesertTreasureIIFinale(api, dt2) {
  const { createQuestLockpicking } = require("../QuestLockpicking");
  const { setCutsceneInterface } = require("../QuestScenes");
  const core = api.core;
  const { I, N, S, PAGE, attrs: A } = dt2;

  // ---------------------------------------------------------------- ids (rsprox 1703 and the cache)
  const VAULT_DOOR_SOUND = 228;
  const KNOCKOUT_GRAPHIC = 157, KNOCKOUT_ANIM = 836, KNOCKOUT_SOUNDS = [163, 512, 2727];
  const KNOCKOUT_HEAD = N.MYSTERIOUS_FIGURE_3; // 12298, chathead of "Pathetic."
  const KNOCKOUT_HEAD_ANIM = 588;
  const WAKE_ANIM = 8328;
  const PRISON_SONG = 147;
  const HOLDING_INVENTORY_VARBIT = 14283; // holding_inventory_location: 3 while the gear is in the chest
  const CELL_LOCK_PICKED_VARBIT = 15124; // varp 3786 bit 31
  const HORN_ROOM_VARBIT = 15158; // varp 3956 bit 0
  const HORN_SCENE_VARBIT = 15174; // varp 3958 bits 13-15
  const QUEST_FINISHED_VARBIT = 15175; // varp 3958 bits 16-17
  const HAIRCLIP = I.HAIR_CLIP_3; // 28408
  const ITEM_FOUND_SOUND = 2582;
  const LOCK_FAIL_SOUND = 2402, LOCK_PICKED_SOUND = 2419;
  const LOCK_PINS = 5;
  const GATE_SOUND = 71;
  const CELL_GATE = 48774, CELL_GATE_OPEN_FRAME = 38848, CELL_GATE_OPEN_LEAF = 48776;
  const CELL_GATE_TILE = [3107, 9248], CELL_GATE_LEAF_TILE = [3107, 9249], CELL_INSIDE_TILE = [3106, 9248];
  const CELL_BED = 48777, CELL_BED_TILE = [3103, 9246];
  const CELL_CHEST = 48771, CELL_CHEST_OPEN = 48773, CELL_CHEST_TILE = [3115, 9263];
  const CHEST_ANIM = 536, CHEST_SOUND = 52, CHEST_OPEN_SOUND = 51;
  const CELL_ALTAR_TILE = [3086, 9259];
  const WARD_TILE = [3098, 9260], WARD_GRAPHIC = 2287, WARD_SOUND = 6847;
  const CELL_PORTAL = 48767;
  const RETURN_PORTAL = 48770, RETURN_PORTAL_TILE = [3175, 2887];
  const CELL_LANDING = [3105, 9247, 0];
  const FIGHT_LANDING = [3087, 9260, 0];
  const QUARRY_LANDING = [3175, 2888, 0];
  const FIGURE_SCENE_TILE = [3101, 9260, 0]; // 14 tiles east of the altar landing
  // The fight's locs, as live's fight instance has them (t16443): the escape barrier and the
  // cell's furniture swapped for forms without ops. [id, x, y, shape, rotation]
  const BARRIER_ESCAPE = 48781, BARRIER_LEAVE = 48782;
  const FIGHT_LOCS = [
    [BARRIER_ESCAPE, 3099, 9260, 0, 0],
    [48768, 3104, 9266, 10, 3], // the portal
    [48775, 3107, 9248, 0, 1], // the gate
    [48772, 3115, 9263, 10, 0], // the chest
    [48780, 3086, 9259, 10, 3], // the altar
    [48778, 3103, 9246, 10, 3], // the bed
  ];
  const FIGURE_DEATH_SOUNDS = [2663, 2663, 512];
  // Six shouts in turn, each worded by her hitpoints as she says it: [above 120, 120 or fewer] (Wiki transcript, rev
  // 15410007; t16891-17161: one to six, then one to three again, then "Yes! Show me what you've got!").
  const FIGURE_TAUNTS = [
    ["Come on! Show me a challenge!", "That's more like it!"],
    ["You can do better than that!", "Now we're getting somewhere!"],
    ["Is that all you have to give?!", "Better! Much better!"],
    ["I don't know how you lasted this long!", "Yes! Show me what you've got!"],
    ["Some fighter you are!", "Finally, a proper challenger!"],
    ["Really? Is that it?", "Good! Now keep it up!"],
  ];
  const TAUNT_LOW_HITPOINTS = 120;
  // The first taunt 22 ticks into the fight, then every 24-30 ticks (t16445-17161).
  const FIRST_TAUNT_TICKS = 22, TAUNT_TICKS = [24, 30];
  const PRAYER_HEAD_ICONS = 440; // headicons_prayer: 0 melee, 1 ranged, 2 magic
  // Smith's betrayal (t17302-17348).
  const SMITH_CAST_ANIM = 7617, SMOKE_BOMB_PROJECTILE = 2295, SMOKE_BOMB_SOUND = 2708;
  const SMOKE_CLOUD = 46622, SMOKE_SOUND = 2412, DAZED_SOUNDS = [1678, 1464];
  const ATMOSPHERE_GROUP = 845, ATMOSPHERE_SCRIPT = 7057;
  const SMITH_SCENE_SOUND = 4195;
  const VAULT_LANDING = [3165, 6431, 1];
  const LANDING_SOUND = 2607;
  const VAULT_STEPS = 48797, VAULT_STEPS_TILE = [3167, 6429, 1];
  // The finished player's ways in and down: the door's landing in the opened vault (rsprox 3168 t10446,
  // 1827 t477), the steps' beside the Mysterious Bandit (3168 t11097, 1827 t524), and the horn room's
  // south door, Exit 48894 of multiloc 49508 (2337 t66, 3168 t12667).
  const VAULT_DOOR_LANDING = [3161, 6431, 1], VAULT_STEPS_LANDING = [3296, 6416, 0];
  const HORN_DOOR = 49508, HORN_DOOR_TILE = [3295, 6427, 0], HORN_DOOR_LANDING = [3296, 6425, 0];
  // The horn room, at the FinalVaultArea's source coordinates (live's cutscene shifted by -4736,+3650).
  const HORN_SCENE_START = [3296, 6430], HORN_SCENE_STEPS = 11;
  const HORN_SMITH_TILE = [3296, 6444], HORN_TILE = [3296, 6448];
  const HORN_ROOM_SOUND = 3924, ARRIVAL_SOUND = 6767, SPELL_SOUND = 6656, DEPART_SOUND = 6833;
  const MUSIC = { tickTock: 748, masterOfPuppets: 752, hisFaithfulServants: 746 };
  const REVEAL_JINGLE = 300;
  const DISGUISED = { smith: 12421, azzanadra: 12420, persten: 12423, assassin: 12422, ketla: 12418, kasonde: 12419 };
  const AFTERMATH_HAZEEL = 12406, AFTERMATH_AZZANADRA = 12407;
  const AFTERMATH_LANDING = [3296, 6442, 0];
  const SLISKE_WIGHTS_TILE = [3295, 6441]; // live: (-1,+3) from the player's start, as the wights' tiles in the main file
  const BARROWS = [
    [N.GUTHAN_THE_INFESTED_2, 3292], [N.DHAROK_THE_WRETCHED_2, 3293], [N.AHRIM_THE_BLIGHTED_2, 3294],
    [N.TORAG_THE_CORRUPTED_2, 3298], [N.KARIL_THE_TAINTED_2, 3299], [N.VERAC_THE_DEFILED_2, 3300],
  ];
  // The aftermath's chatheads as live sends them; the transcript's speaker ids list older forms.
  const LIVE_HEADS = {
    "Asgarnia Smith": 12292, "Mysterious Voice": 12295, "Dr Banikan": 12294, "Hazeel": 12303, "Azzanadra": 12306,
    "Enakhra": 12309, "Akthanakos": 12311, "Sliske": 12314, "Wizard Persten": 12381, "Assassin": 12350,
    "Ketla": 12233, "Kasonde": 12260, "Mysterious Figure": 12298,
  };
  const STATIC_ROOM_HEADS = { "Hazeel": AFTERMATH_HAZEEL, "Azzanadra": AFTERMATH_AZZANADRA };
  const FINALE_VARIANTS = new Set(["the-desert-treasure-disputes-of-the-mahjarrat", "the-desert-treasure-aftermath",
    "the-desert-treasure-inspecting-the-altar-in-the-temple"]);
  const DISPUTES = "the-desert-treasure-disputes-of-the-mahjarrat";
  const SMOKE_BOMB_STEP = "lnBBaf", STATIC_ROOM_STEP = "THImb4", HAZEEL_LEAVES_STEP = "aP86Oy";
  const RING_NOT_BROUGHT_STEP = "5SaTEj", RING_BROUGHT_STEP = "ZicU9h";
  const LAMP_SOUND = 2655, LAMP_XP = 100000, LAMP_MIN_LEVEL = 60;
  // Wiki (Ancient lamp): "Three are given to the player"; a destroyed one, or one that had no room at
  // completion, is claimed again from the Mysterious Bandit.
  const REWARD_LAMPS = 3;
  const LAMPS_USED = "desert-treasure-ii:reward-lamps-used";
  const LAMPS_OWED = "desert-treasure-ii:reward-lamps-owed", LAMPS_COUNTED = "desert-treasure-ii:reward-lamps-counted";
  // The aftermath's blank message boxes and how long each holds (rsprox 1703): the wights' fade
  // (t17912), Sliske leaving (t17937, next line t17952), Enakhra (t17956 -> t17959), Akthanakos (t17960).
  const SLISKE_LEAVES_HOLD = 15, ENAKHRA_LEAVES_HOLD = 3;

  // ---------------------------------------------------------------- the Mysterious Bandit (post-quest)
  // The vault's multinpc 12412 (npc-spawns.json, rsprox 3168) shows 12347 while dt2_ring_npc_vis is
  // 1: live sets it the first time a finished player enters the Ancient Vault (rsprox 2337 t56; 1703
  // leaves it 0 at completion). dt2_ring_npc_met_before is set as his first talk's menu opens (3168
  // t12784). "I need another ring." and Trade open his shop: one uncharged ring (3168 t13638, inv
  // 816) at the Wiki's 75,000 coins.
  const BANDIT_VISIBLE_VARBIT = 15151, BANDIT_MET_VARBIT = 15143;
  const BANDIT_VISIBLE = "desert-treasure-ii:bandit-visible", BANDIT_MET = "desert-treasure-ii:bandit-met";
  const BANDIT_PAGE = "Mysterious Bandit", BANDIT_SHOP_NAME = "Mysterious Bandit";
  const BANDIT_FIRST_TIME = "first-time-speaking", BANDIT_STANDARD = "standard-dialogue";
  const BANDIT_MET_LINE = "Indeed.";
  const BANDIT_LAMP_CONDITIONS = new Set(["UUYlO3", "czT0FW"]), BANDIT_LAMP_HANDOUTS = new Set(["v4Qwiy", "9A4bvb"]);
  const BANDIT_RING_NOT_GIVEN = "Aq6SKx", BANDIT_RING_HANDOUT = "rD9gb-", BANDIT_SHOP_STEP = "zNvs5S";
  // Transcript (Mysterious Bandit): a player who "did not receive a ring of shadows after completing
  // Desert Treasure II" asks him for it. Here that is a completion with no room for the ring.
  const RING_OWED = "desert-treasure-ii:ring-owed";
  const BANDIT_SHOP_ID = 1950, RING_PRICE = 75000, RING_SHOP_RESTOCK_TICKS = 1;
  const BANDIT_MULTINPC = 12412; // dt2_vault_bandit: transforms [-1, 12347, -1] on 15151 (cache)

  const FADE_MOUNT = (161 << 16) | 1, FADE_GROUP = 174, FADE_SCRIPT = 948;
  const FADE_OUT = [0, 255, 0, 0, 50], FADE_IN = [0, 0, 0, 255, 50], FADE_BLACK = [0, 0, 0, 0, 0];

  const GATE_OPENED = A.FINAL_CELL_GATE_OPENED;
  const HORN_REVEALED = "desert-treasure-ii:final-horn-revealed";
  api.persistAttribute?.(GATE_OPENED, false);
  api.persistAttribute?.(HORN_REVEALED, false);
  api.persistAttribute?.(LAMPS_USED, 0);
  api.persistAttribute?.(LAMPS_OWED, 0);
  api.persistAttribute?.(LAMPS_COUNTED, false);
  api.persistAttribute?.(BANDIT_VISIBLE, false);
  api.persistAttribute?.(BANDIT_MET, false);
  api.persistAttribute?.(RING_OWED, false);

  const scenes = new WeakMap(); // player -> the scene playing (knockout, altar, betrayal ...)
  const fightLocs = new WeakMap(); // player -> the owner-only locs of the Figure's fight
  const figureClock = new WeakMap(); // the Figure -> { ticks, nextTaunt, taunt }
  const wardTiles = new WeakMap(); // player -> the last tile seen in the cell
  const hornRoom = new WeakSet(); // players shown the horn room (dt2_hornroom 15158)
  const cutscenes = new WeakMap(); // player -> the private area whose cutscene has their clicks

  // ---------------------------------------------------------------- helpers
  const tile = (x, y, z = 0) => new core.Location(x, y, z);
  const at = (p) => {
    const location = p?.getLocation?.();
    return location ? { x: location.getX?.() ?? location.x, y: location.getY?.() ?? location.y, z: location.getZ?.() ?? location.z ?? 0 } : null;
  };
  const sender = (p) => p.getPacketSender();
  function later(p, ticks, action) {
    if (ticks <= 0) return action();
    core.TaskManager.submit(new (class extends core.Task {
      constructor() { super(ticks, p); }
      execute() { this.stop(); if (p.isRegistered?.() !== false) action(); }
    })());
  }
  /**
   * Runs [tick, action] pairs; the scene's name holds `inScene` until its last step. `there`, which an action gets and the scene
   * returns: whether the player is alive and nothing but the scene has moved them since it began. With `letGo` the scene ends on the
   * tick after they have died or landed elsewhere: no later step runs, and `letGo` gives back what the scene itself has taken.
   */
  function scene(p, name, steps, letGo) {
    let still = onTheWay(p);
    const there = () => still();
    const leave = letGo && (() => {
      if (scenes.get(p) !== playing && scenes.has(p)) return; // a successor scene owns the player now
      scenes.delete(p);
      sender(p).sendInterfaceRemoval?.();
      letGo();
      closeFade(p);
    });
    const playing = { name, leave };
    const over = () => scenes.get(p) !== playing;
    scenes.set(p, playing);
    if (leave) watchScene(p, later, { over: () => scenes.get(p) !== playing && !cutsceneHeld.has(p), there, letGo: leave });
    const last = Math.max(...steps.map(([ticks]) => ticks));
    for (const [ticks, action] of steps) {
      later(p, ticks, () => {
        if (over()) return;
        const here = there();
        if (!here && leave) return leave();
        action(there);
        if (here) still = onTheWay(p);
        if (ticks === last && !over()) scenes.delete(p);
      });
    }
    return there;
  }
  const inScene = (p, name) => (name ? scenes.get(p)?.name === name : scenes.has(p));
  /**
   * Smith's betrayal, the horn room and Sliske's last words have the player's clicks from the landing in their copy until the smoke
   * bomb has carried them off, the wights fight and the static room is reached: every option is hidden that long, and a click on the
   * ground is refused (rsprox 1703 t17313-17345, t17355-17576, t17914-17966; the click is t17316's). Nobody there tries Escape: that it
   * leaves the talk up is ours.
   */
  const inCutscene = (p) => cutscenes.has(p) && p.getPrivateArea?.() === cutscenes.get(p)
    && (inScene(p) || p.getDialogueManager?.().isActive?.() === true);
  /**
   * What the finale has over a player's screen, one scene after the other: each layer opens only in the place of its own last one
   * or over an open screen.
   */
  const screens = new WeakMap();
  function screenOf(p) {
    if (!screens.has(p)) screens.set(p, sceneLayers(p));
    return screens.get(p);
  }
  const mount = (p, group, options) => sender(p).mountSubInterface?.(FADE_MOUNT, group, 1, options);
  const fade = (p, args) => mount(p, FADE_GROUP, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  const darken = (p, args = FADE_OUT) => screenOf(p).darken(() => fade(p, args));
  const lift = (p, there = () => true, args = FADE_IN) => screenOf(p).lift(() => fade(p, args), there());
  const closeFade = (p) => screenOf(p).close();
  const sound = (p, id, delay = 0, loops = 1) => sender(p).sendSoundEffect?.(id, loops, delay, 1);
  const unlockMusic = (p, trackId) => api.emitCustomEvent("music:unlock-track", { player: p, trackId });
  /** OSRS angles: 0 south, 512 west, 1024 north, 1536 east. */
  function face(entity, angle) {
    const here = at(entity);
    if (!here) return;
    const [dx, dy] = { 0: [0, -1], 512: [-1, 0], 1024: [0, 1], 1536: [1, 0] }[angle];
    entity.setPositionToFace?.(tile(here.x + dx, here.y + dy, here.z));
  }
  const animate = (entity, id, delay = 0) => entity?.performAnimation?.(new core.Animation(id, delay));
  const graphic = (entity, id) => entity?.performGraphic?.(new core.Graphic(id));
  const blockMovement = (p, blocked) => p.getMovementQueue?.()?.setBlockMovement?.(blocked)?.reset?.();
  // Captured camera packets (rsprox 1703: moveto/lookat at rates 232/100, glide/arc/rotate shots with
  // their cycles and easing). Horn-room and aftermath coords are source coords; in the final room's
  // copy they go through its tile(), on the real map they stand as they are.
  const CAMERA_RATES = { rate: 232, rate2: 100 };
  const cutsceneHeld = new WeakSet();
  function hornXY(p, x, y) {
    const tile = p.getPrivateArea?.()?.tile?.(x - 3264, y - 6400, 0);
    return tile ? [tile.getX?.() ?? tile.x, tile.getY?.() ?? tile.y] : [x, y];
  }
  function camTo(p, [x, y, h], motion, horn = false) {
    const [tx, ty] = horn ? hornXY(p, x, y) : [x, y];
    sender(p).sendCameraMoveTo?.(tx, ty, h, motion);
  }
  function camShot(p, [mx, my, mh], [lx, ly, lh], horn = false) {
    camTo(p, [mx, my, mh], CAMERA_RATES, horn);
    const [tx, ty] = horn ? hornXY(p, lx, ly) : [lx, ly];
    sender(p).sendCameraLookAt?.(tx, ty, lh, CAMERA_RATES);
  }
  function camGlide(p, at, cycles, easing = "linear", horn = false) {
    camTo(p, at, { cycles, easing, ignoreTerrain: true }, horn);
  }
  function camArc(p, [cx, cy], [dx, dy], height, cycles, easing, horn = false) {
    const [ccx, ccy] = horn ? hornXY(p, cx, cy) : [cx, cy];
    const [tx, ty] = horn ? hornXY(p, dx, dy) : [dx, dy];
    sender(p).sendCameraMoveArc?.(ccx, ccy, tx, ty, height, cycles, easing, true);
  }
  function camRotateTo(p, [x, y, h], cycles, easing, horn = false) {
    const [tx, ty] = horn ? hornXY(p, x, y) : [x, y];
    sender(p).sendCameraRotateToCoordinate?.(tx, ty, h, cycles, easing);
  }
  const camRotateBy = (p, pitch, yaw, cycles, easing) => sender(p).sendCameraRotateBy?.(pitch, yaw, cycles, easing);
  const camReset = (p) => sender(p).sendCameraReset?.();
  /** cutscene_status and tabs through setCutsceneInterface, remembering who holds them so death/logout can give them back. */
  function setCutscene(p, on) {
    setCutsceneInterface(p, on);
    if (on) cutsceneHeld.add(p); else cutsceneHeld.delete(p);
  }
  function releaseCutscene(p) {
    if (!cutsceneHeld.delete(p)) return;
    setCutsceneInterface(p, false);
    camReset(p);
  }
  const owned = (p) => {
    let actors = dt2.spawned().get(p);
    if (!actors) dt2.spawned().set(p, actors = {});
    return actors;
  };
  function removeNpc(npc) {
    if (!npc) return;
    const add = core.World.getAddNPCQueue();
    for (let index = add.indexOf(npc); index >= 0; index = add.indexOf(npc)) add.splice(index, 1);
    if (npc.isRegistered?.() && !core.World.getRemoveNPCQueue().includes(npc)) core.World.getRemoveNPCQueue().push(npc);
    npc.getArea?.()?.detach?.(npc);
  }
  function spawnOwned(p, id, [x, y, z = 0]) {
    return api.spawnNpc({ id, x, y, z, wanderRadius: 0, owner: p, ownerOnly: true });
  }
  const typed = (p, speaker, line) => sender(p).sendTypedMessage?.(116, `${speaker}|${line}`);
  /** Live's blank message box over a scene, with no "Click here to continue" (229, rsprox 1703). */
  const blankBox = (p) => core.StatementDialogue?.send?.(p, "", false);
  /** Holds the aftermath's transcript behind a blank box for `ticks`, then carries on. */
  function holdAftermath(event, ticks) {
    const p = event.player;
    event.wait = (resume) => {
      blankBox(p);
      later(p, ticks, talkOn(p, resume));
    };
  }

  // ---------------------------------------------------------------- varbits
  /** Players whose client shows the chest's hold. Other content holds things on the same varbit, so only its own hold is cleared. */
  const heldShown = new WeakSet();
  function syncHeld(p) {
    if (p.getAttribute(A.FINAL_CELL_GEAR)) {
      heldShown.add(p);
      sender(p).sendVarbit(HOLDING_INVENTORY_VARBIT, 3);
    } else if (heldShown.delete(p)) sender(p).sendVarbit(HOLDING_INVENTORY_VARBIT, 0);
  }

  /** The finale's varbits that the main file's progress sync does not send. */
  function syncVarbits(p) {
    const out = sender(p);
    const complete = dt2.quest().isComplete?.(p) === true;
    out.sendVarbit(CELL_LOCK_PICKED_VARBIT, p.getAttribute(A.FINAL_CELL_OPEN) === true ? 1 : 0);
    syncHeld(p);
    out.sendVarbit(HORN_ROOM_VARBIT, hornRoom.has(p) ? 1 : 0);
    out.sendVarbit(QUEST_FINISHED_VARBIT, complete ? 1 : 0);
    out.sendVarbit(BANDIT_VISIBLE_VARBIT, complete && p.getAttribute(BANDIT_VISIBLE) === true ? 1 : 0);
    out.sendVarbit(BANDIT_MET_VARBIT, p.getAttribute(BANDIT_MET) === true ? 1 : 0);
  }
  /** Every way out of the horn room: the options on NPCs, which its scene hides until the wights fight, come back with it. */
  function leaveHornRoom(p) {
    if (!hornRoom.delete(p)) return;
    sender(p).sendVarbit(HORN_ROOM_VARBIT, 0);
    sender(p).sendHideNpcOps?.(false);
  }

  // ---------------------------------------------------------------- the knockout (t16333-16354)
  /** The vault door with the last medallion: the Figure knocks the player out and locks them up. */
  function startKnockout(p) {
    if (inScene(p)) return true;
    blockMovement(p, true);
    sound(p, VAULT_DOOR_SOUND);
    scene(p, "knockout", [
      [2, () => face(p, 1536)],
      [3, () => {
        graphic(p, KNOCKOUT_GRAPHIC);
        KNOCKOUT_SOUNDS.forEach(id => sound(p, id));
        animate(p, KNOCKOUT_ANIM);
      }],
      [5, () => {
        new core.NpcDialogue(-1, KNOCKOUT_HEAD, "Pathetic.", "Mysterious Figure", KNOCKOUT_HEAD_ANIM).sendHeld(p);
        darken(p);
      }],
      [8, () => imprison(p)],
      [9, () => dt2.syncNativeProgress(p)],
      [16, () => {
        animate(p, WAKE_ANIM);
        sender(p).sendInterfaceRemoval();
        lift(p, undefined, [0, 0, 0, 255, 80]);
        blockMovement(p, false);
      }],
      [19, () => closeFade(p)],
    ], () => blockMovement(p, taken(p)));
    return true;
  }
  function imprison(p) {
    if (!dt2.inLastMedallionTrial(p) || p.getAttribute(A.FINAL_CELL_ACTIVE)) return;
    p.setAttribute(A.FINAL_CELL_ACTIVE, true);
    p.setAttribute("desert-treasure-ii:final-cell-pending", false);
    p.getInventory().deleteNumber(dt2.lastMedallion(p), 1);
    dt2.storeFinalCellGear(p);
    p.moveTo(tile(...CELL_LANDING));
    face(p, 1024);
    sender(p).sendSong?.(PRISON_SONG);
    syncVarbits(p);
  }

  // ---------------------------------------------------------------- the cell
  // The lock's own logout and death hooks would come after the quest's; the quest's handlers
  // cancel it instead (handleLogout, handleDeath), so its hook order is unchanged.
  const lockApi = new Proxy(api, {
    get: (target, key) => {
      if (key === "onPlayerLogout" || key === "onPlayerDeath") return () => {};
      const value = target[key];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const lockpicking = createQuestLockpicking(lockApi, {
    activePins: LOCK_PINS,
    target: () => Math.floor(Math.random() * 6 ** LOCK_PINS),
    failSound: LOCK_FAIL_SOUND,
    onSolved: lockPicked,
  });
  function lockPicked(p) {
    if (!p.getAttribute(A.FINAL_CELL_ACTIVE)) return;
    p.setAttribute(A.FINAL_CELL_OPEN, true);
    const inventory = p.getInventory();
    if (inventory.getAmount(HAIRCLIP) > 0) inventory.deleteNumber(HAIRCLIP, 1);
    syncVarbits(p);
    sound(p, LOCK_PICKED_SOUND);
    sound(p, LOCK_PICKED_SOUND);
    dt2.statement(p, "You manage to pick the lock on the gate.");
  }
  function searchBed(p) {
    if (p.getAttribute(A.FINAL_CELL_OPEN)) return true;
    if (!dt2.has(p, HAIRCLIP)) p.getInventory().adds(HAIRCLIP, 1);
    sound(p, ITEM_FOUND_SOUND);
    dt2.itemStatement(p, HAIRCLIP, "You find a hairclip hidden in the bed.");
    return true;
  }
  /** Gate 48774's Open: the lockpicking until 15124 is set, then the gate swings for one pass (dt2 88 -> 90). */
  function useCellGate(p) {
    if (inScene(p)) return true;
    if (!p.getAttribute(A.FINAL_CELL_OPEN)) {
      if (dt2.has(p, HAIRCLIP)) {
        face(p, 1536);
        lockpicking.open(p);
      }
      return true;
    }
    if (!p.getAttribute(GATE_OPENED)) {
      p.setAttribute(GATE_OPENED, true);
      dt2.syncNativeProgress(p);
    }
    sound(p, GATE_SOUND);
    const here = at(p);
    // The cell is south and west of the gate (the lock is picked from 3106,9248); the way out is north.
    const inside = !here || here.y <= CELL_GATE_TILE[1];
    const [first, second] = inside ? [CELL_GATE_TILE, CELL_GATE_LEAF_TILE] : [CELL_GATE_LEAF_TILE, CELL_GATE_TILE];
    const shut = new core.GameObject(CELL_GATE, tile(...CELL_GATE_TILE), 0, 1, null);
    const frame = new core.GameObject(CELL_GATE_OPEN_FRAME, tile(...CELL_GATE_TILE), 0, 1, null);
    const leaf = new core.GameObject(CELL_GATE_OPEN_LEAF, tile(...CELL_GATE_LEAF_TILE), 0, 2, null);
    p.moveTo(tile(...first));
    let swung = false;
    const close = () => {
      if (!swung) return;
      sender(p).sendObjectRemoval?.(leaf);
      sender(p).sendObject?.(shut);
    };
    scene(p, "gate", [
      [2, () => {
        sender(p).sendObject?.(frame);
        sender(p).sendObject?.(leaf);
        swung = true;
        p.moveTo(tile(...(inside ? second : CELL_INSIDE_TILE)));
      }],
      [4, close],
    ], close);
    return true;
  }
  /** The chest outside the cell gives the gear back (t16387-16399). */
  function searchChest(p) {
    if (inScene(p) || !p.getAttribute(GATE_OPENED) && !p.getAttribute(A.FINAL_CELL_CHEST)) return true;
    if (p.getAttribute(A.FINAL_CELL_CHEST)) return true;
    face(p, 1024);
    const closed = new core.GameObject(CELL_CHEST, tile(...CELL_CHEST_TILE), 10, 0, null);
    const open = new core.GameObject(CELL_CHEST_OPEN, tile(...CELL_CHEST_TILE), 10, 0, null);
    const close = () => sender(p).sendObject?.(closed);
    scene(p, "chest", [
      [1, () => {
        animate(p, CHEST_ANIM, 10);
        sound(p, CHEST_SOUND, 10);
      }],
      [2, () => {
        // Refused (bank full): the gear stays in the chest, and the chest can be searched again.
        if (!dt2.restoreFinalCellGear(p)) return;
        p.setAttribute(A.FINAL_CELL_CHEST, true);
        syncVarbits(p);
        sender(p).sendObject?.(open);
        sound(p, CHEST_OPEN_SOUND, 45);
        sound(p, ITEM_FOUND_SOUND);
        dt2.statement(p, "You find your items in the chest, but the medallion is missing.");
      }],
      [4, close],
    ], close);
    return true;
  }
  /** The altar: a cutscene with the Figure, then the fight once she says "Very well..." (t16408-16445). */
  function inspectAltar(p) {
    if (inScene(p) || !p.getAttribute(A.FINAL_CELL_CHEST) || p.getAttribute(A.FINAL_FIGURE_STARTED)) return true;
    face(p, 512);
    blockMovement(p, true);
    // Whoever dies, lands elsewhere or loses her talk has all of it back, and the altar plays its scene again. A death or a
    // teleport under way keeps hold of their feet until its own end.
    const leave = () => {
      scenes.delete(p);
      endAltar(p);
      blockMovement(p, taken(p));
    };
    const step = (action) => (there) => (there() ? action() : leave());
    const there = scene(p, "altar", [
      [1, step(() => {
        darken(p);
        dt2.statement(p, "");
      })],
      [3, step(() => {
        sender(p).sendInterfaceRemoval();
        // rsprox 1703 [16418] (344124-344246): cutscene_status 1, minimap_state 2, the options
        // hidden and the side tabs closed, so nothing can end the altar's chat halfway.
        setCutscene(p, true);
        p.moveTo(tile(...FIGHT_LANDING));
        face(p, 1536);
        const figure = spawnOwned(p, N.MYSTERIOUS_FIGURE_3, FIGURE_SCENE_TILE);
        if (figure) {
          face(figure, 512);
          owned(p).altarFigure = figure;
        }
      })],
      // rsprox 1703 [16419]: the camera over the altar (3081,9263 at 540, looking at 3100,9257 at 240).
      [4, step(() => camShot(p, [3081, 9263, 540], [3100, 9257, 240]))],
      [5, step(() => lift(p, there))],
      [10, step(() => {
        closeFade(p);
        p.setAttribute("desert-treasure-ii:final-altar-scene", true);
        dt2.startTranscript(api, p, N.MYSTERIOUS_FIGURE_3, PAGE, "the-desert-treasure-inspecting-the-altar-in-the-temple");
      })],
    ]);
    // Asked every tick until the fight. Whatever closes a window closes her talk too, and only her last word starts the fight.
    const watch = () => later(p, 1, () => {
      const talking = p.getAttribute("desert-treasure-ii:final-altar-scene") === true;
      if (!inScene(p, "altar") && !talking) return;
      if (there() && !(talking && p.getDialogueManager().isActive() === false)) watch();
      else leave();
    });
    watch();
    return true;
  }
  /** What the altar's scene took: her figure and talk, the tabs, the minimap and the screen. */
  function endAltar(p) {
    if (p.getAttribute("desert-treasure-ii:final-altar-scene") === true) p.getDialogueManager?.()?.reset?.();
    sender(p).sendInterfaceRemoval?.();
    const actors = owned(p);
    if (actors.altarFigure) { api.removeNpc(actors.altarFigure); actors.altarFigure = null; }
    p.setAttribute("desert-treasure-ii:final-altar-scene", false);
    setCutscene(p, false);
    closeFade(p);
  }
  function startFigureFight(p) {
    p.setAttribute("desert-treasure-ii:final-altar-scene", false);
    p.setAttribute(A.FINAL_FIGURE_STARTED, true);
    dt2.syncNativeProgress(p);
    darken(p);
    scene(p, "fight", [
      [2, () => {
        const actors = owned(p);
        if (actors.altarFigure) { api.removeNpc(actors.altarFigure); actors.altarFigure = null; }
        setCutscene(p, false); // rsprox 1703 [16443] (344584-344734): the tabs come back
        camReset(p);
        placeFightLocs(p);
        p.moveTo(tile(...FIGHT_LANDING));
        blockMovement(p, false);
        dt2.spawnFinalFigure(p);
      }],
      [4, () => lift(p)],
      [6, () => closeFade(p)],
    ], () => {
      endAltar(p);
      blockMovement(p, taken(p));
    });
  }

  // ---------------------------------------------------------------- the fight's locs
  function placeFightLocs(p) {
    const defeated = p.getAttribute(A.FINAL_FIGURE_DEFEATED) === true;
    const current = fightLocs.get(p);
    if (current && current.defeated === defeated) return;
    clearFightLocs(p);
    const objects = FIGHT_LOCS.map(([id, x, y, shape, rotation]) => {
      const object = new core.GameObject(id === BARRIER_ESCAPE && defeated ? BARRIER_LEAVE : id, tile(x, y), shape, rotation, null);
      object.setOwner?.(p);
      core.ObjectManager.register(object, true);
      return object;
    });
    fightLocs.set(p, { objects, defeated });
  }
  function clearFightLocs(p) {
    const current = fightLocs.get(p);
    if (!current) return;
    for (const object of current.objects) core.ObjectManager.deregister(object, true);
    fightLocs.delete(p);
  }
  const fightActive = (p) => dt2.inLastMedallionTrial(p)
    && (p.getAttribute(A.FINAL_FIGURE_STARTED) === true || p.getAttribute(A.FINAL_FIGURE_DEFEATED) === true);
  /** Leaves the temple to the south of the Desert Quarry. */
  function leaveTemple(p, delay = 0) {
    scene(p, "leave", [
      [delay, () => darken(p)],
      [delay + 2, () => {
        dt2.dismissFinalFigure(p);
        clearFightLocs(p);
        blockMovement(p, false);
        p.moveTo(tile(...QUARRY_LANDING));
        face(p, 1024);
      }],
      [delay + 4, () => lift(p)],
      [delay + 6, () => closeFade(p)],
    ], () => {});
  }
  function useBarrier(p, visibleId, option) {
    if (!fightActive(p) || inScene(p)) return true;
    if (visibleId === BARRIER_LEAVE) {
      face(p, 1536);
      leaveTemple(p, 3);
      return true;
    }
    if (option === "quick-escape") {
      leaveTemple(p);
      return true;
    }
    api.sendMultiChatboxPrompt(p, "Are you sure you want to leave?", "Yes.", () => leaveTemple(p, 1), "No.", () => {});
    return true;
  }
  /**
   * Loc 49497's Use at the quarry: back to the altar, where the Figure is waiting (t16857-16867).
   * Wiki (quick guide): "If you die or leave, you can return to the fight via a portal just south of
   * the quarry." Before the fight starts (a death in the cell, the knockout or the altar's talk) it
   * takes the player back too: to the cell until its chest is searched, else beside the altar (ours;
   * no recording has a death there).
   */
  function useReturnPortal(p) {
    if (inScene(p)) return true;
    if (!dt2.lastMedallionUnclaimed(p) && (!dt2.inLastMedallionTrial(p) || !p.getAttribute(A.FINAL_CELL_ACTIVE)
      || p.getAttribute(A.FINAL_FIGURE_DEFEATED))) return true;
    const inCell = !dt2.lastMedallionUnclaimed(p) && !p.getAttribute(A.FINAL_CELL_CHEST);
    face(p, 0);
    scene(p, "return", [
      [1, () => darken(p)],
      [3, () => {
        if (p.getAttribute(A.FINAL_FIGURE_STARTED)) placeFightLocs(p);
        p.moveTo(tile(...(inCell ? CELL_LANDING : FIGHT_LANDING)));
      }],
      [5, () => lift(p)],
      [7, () => closeFade(p)],
    ], () => {});
    return true;
  }

  /** The temple's own objects; true when one was answered. */
  function handleObject(event, visibleId, option) {
    const { player: p, location } = event;
    const x = location?.x, y = location?.y, z = location?.z ?? 0;
    if ([BARRIER_ESCAPE, BARRIER_LEAVE].includes(visibleId) && z === 0 && x >= 3082 && x <= 3122 && y >= 9243 && y <= 9271
      && ["escape", "quick-escape", "leave"].includes(option)) return useBarrier(p, visibleId, option);
    if (visibleId === CELL_PORTAL && x === 3104 && y === 9266 && z === 0 && option === "use") return dt2.inLastMedallionTrial(p);
    if (visibleId === RETURN_PORTAL && x === RETURN_PORTAL_TILE[0] && y === RETURN_PORTAL_TILE[1] && z === 0 && option === "use") {
      return useReturnPortal(p);
    }
    if (visibleId === VAULT_STEPS && x === VAULT_STEPS_TILE[0] && y === VAULT_STEPS_TILE[1] && z === VAULT_STEPS_TILE[2]
      && option === "climb-down") {
      return finished(p) ? crossVault(p, event, VAULT_STEPS_LANDING) : climbVaultSteps(p);
    }
    if (event.objectId === HORN_DOOR && x === HORN_DOOR_TILE[0] && y === HORN_DOOR_TILE[1] && z === HORN_DOOR_TILE[2]
      && option === "exit" && finished(p)) return crossVault(p, event, HORN_DOOR_LANDING);
    if (!p.getAttribute(A.FINAL_CELL_ACTIVE) || z !== 0) return false;
    if (visibleId === CELL_BED && x === CELL_BED_TILE[0] && y === CELL_BED_TILE[1] && option === "search") return searchBed(p);
    if (visibleId === CELL_GATE && x === CELL_GATE_TILE[0] && y === CELL_GATE_TILE[1] && option === "open") return useCellGate(p);
    if (visibleId === CELL_CHEST && x === CELL_CHEST_TILE[0] && y === CELL_CHEST_TILE[1] && option === "search") return searchChest(p);
    if (visibleId === core.ObjectIdentifiers.ALTAR_91 && x === CELL_ALTAR_TILE[0] && y === CELL_ALTAR_TILE[1] && option === "inspect") {
      return inspectAltar(p);
    }
    return false;
  }
  /** Doors.plugin owns Gate/Open before the quest's object hook; the cell gate answers through door:toggle. */
  function handleGateToggle(event) {
    const p = event?.player;
    const location = event?.location;
    const x = location?.getX?.() ?? location?.x, y = location?.getY?.() ?? location?.y, z = location?.getZ?.() ?? location?.z;
    if (!p?.getAttribute?.(A.FINAL_CELL_ACTIVE) || event.objectId !== CELL_GATE || event.clickType !== 1
      || x !== CELL_GATE_TILE[0] || y !== CELL_GATE_TILE[1] || z !== 0) return false;
    useCellGate(p);
    event.handled = true;
    return true;
  }

  // ---------------------------------------------------------------- the cell area
  /** Runs each tick for a player in the temple. */
  function processCell(player) {
    const here = at(player);
    const key = here && `${here.x},${here.y},${here.z}`;
    const before = wardTiles.get(player);
    wardTiles.set(player, key);
    if (before && key !== before && here.x === WARD_TILE[0] && here.y === WARD_TILE[1] && here.z === 0) {
      graphic(player, WARD_GRAPHIC);
      sound(player, WARD_SOUND);
    }
    if (inScene(player)) return;
    if (fightActive(player) && player.getAttribute(A.FINAL_CELL_ACTIVE) !== false
      && here && here.x <= WARD_TILE[0] + 1) placeFightLocs(player);
    else if (player.getAttribute(A.FINAL_FIGURE_DEFEATED) && fightLocs.has(player)) placeFightLocs(player);
    const figure = owned(player).finalFigure;
    if (figure?.isRegistered?.() && figure.getHitpoints?.() > 0) tauntTick(player, figure);
  }
  function tauntTick(player, figure) {
    let clock = figureClock.get(figure);
    if (!clock) figureClock.set(figure, clock = { ticks: 0, next: FIRST_TAUNT_TICKS, line: 0 });
    if (++clock.ticks < clock.next) return;
    const line = FIGURE_TAUNTS[clock.line++ % FIGURE_TAUNTS.length][figure.getHitpoints() > TAUNT_LOW_HITPOINTS ? 0 : 1];
    figure.forceChat?.(line);
    typed(player, "Mysterious Figure", line);
    clock.next = clock.ticks + TAUNT_TICKS[0] + Math.floor(Math.random() * (TAUNT_TICKS[1] - TAUNT_TICKS[0] + 1));
  }
  /** The Figure's overhead prayer as she switches (headicons_prayer: 0 melee, 1 ranged, 2 magic). */
  function figurePrays(player, figure, style) {
    const index = style === 4 ? 1 : style === 3 ? 2 : 0;
    if (Number.isInteger(figure?.getIndex?.())) sender(player).sendNpcHeadIconSpecific?.(figure, 0, PRAYER_HEAD_ICONS, index);
  }
  function leaveCell(player) {
    clearFightLocs(player);
    wardTiles.delete(player);
  }
  function figureBeforeDeath(event) {
    const npc = event?.npc;
    if (!npc?.__dt2FinalFigure || event.preventDeath) return;
    event.animateAtOnce = true;
    const owner = npc.getOwner?.();
    npc.forceChat?.("A worthy foe...");
    animate(npc, KNOCKOUT_ANIM);
    if (!owner) return;
    typed(owner, "Mysterious Figure", "A worthy foe...");
    FIGURE_DEATH_SOUNDS.forEach(id => sound(owner, id));
  }
  /** The Figure is dead: the barrier becomes Leave (t17206). */
  function figureDefeated(p) {
    if (fightLocs.has(p)) placeFightLocs(p);
  }
  function medallionPickup(event) {
    const p = event?.player;
    if (!p || !dt2.lastMedallionUnclaimed(p) || event.groundItemId !== dt2.lastMedallion(p)) return;
    sound(p, ITEM_FOUND_SOUND);
  }

  // ---------------------------------------------------------------- Smith's betrayal (t17302-17348)
  function startBetrayal(p) {
    if (inScene(p)) return true;
    face(p, 1536);
    scene(p, "betrayal", [
      [1, () => {
        darken(p);
        dt2.statement(p, "");
      }],
      [3, () => {
        sender(p).sendInterfaceRemoval();
        cutscenes.set(p, dt2.enterVault(p));
        setCutscene(p, true);
        p.setAttribute("desert-treasure-ii:final-cutscene-started", true);
        const smith = dt2.vaultSmith(p);
        smith?.setNpcTransformationId?.(N.ASGARNIA_SMITH_3);
        face(p, 1536);
      }],
      // rsprox 1703 [17314]: the camera east over the vault hall (3925,9631 at 700, looking at
      // 3937,9631 at 10), held through Smith's lines until the smoke bomb.
      [4, () => camShot(p, [3925, 9631, 700], [3937, 9631, 10])],
      [5, () => {
        lift(p);
        sound(p, SMITH_SCENE_SOUND, 0, 3);
      }],
      [9, () => {
        closeFade(p);
        playDisputes(p, N.ASGARNIA_SMITH_3);
      }],
    ], () => releaseCutscene(p));
    return true;
  }
  /** Smith's lines up to the smoke bomb; the rest plays once the player climbs down to the horn. */
  function playDisputes(p, npcId) {
    dt2.startTranscript(api, p, npcId, PAGE, DISPUTES, (steps) => {
      const bomb = steps.findIndex(step => step.id === SMOKE_BOMB_STEP);
      return bomb >= 0 ? steps.slice(0, bomb + 1) : steps;
    });
  }
  function playHornScene(p) {
    dt2.startTranscript(api, p, N.ASGARNIA_SMITH_3, PAGE, DISPUTES, (steps) => {
      const bomb = steps.findIndex(step => step.id === SMOKE_BOMB_STEP);
      return steps.slice(bomb + 1);
    });
  }
  function smokeBomb(p) {
    const smith = dt2.vaultSmith(p);
    const area = p.getPrivateArea?.() ?? null;
    let cloud = null, smoke = null;
    const clear = () => cloud && sender(p).sendObjectRemoval?.(cloud);
    scene(p, "smoke", [
      [0, () => {
        animate(smith, SMITH_CAST_ANIM);
        const from = smith?.getLocation?.(), to = p.getLocation?.();
        if (from && to && core.Projectile) new core.Projectile(from, to, null, SMOKE_BOMB_PROJECTILE, 40, 50, 29, 2, area).sendProjectile?.();
        sound(p, SMOKE_BOMB_SOUND);
      }],
      [3, () => {
        const here = p.getLocation?.();
        if (here) {
          cloud = new core.GameObject(SMOKE_CLOUD, here.clone?.() ?? here, 10, 0, area);
          sender(p).sendObject?.(cloud);
        }
        sound(p, SMOKE_SOUND);
        const uid = (ATMOSPHERE_GROUP << 16) | 2;
        screenOf(p).show(() => (smoke = mount(p, ATMOSPHERE_GROUP)));
        if (smoke) sender(p).sendClientScript?.(ATMOSPHERE_SCRIPT, 5592405, 255, 5592405, 5, 20, uid);
      }],
      [4, () => holds(p, smoke) && sender(p).sendClientScript?.(ATMOSPHERE_SCRIPT, 5592405, 5, 0, 0, 30, (ATMOSPHERE_GROUP << 16) | 2)],
      [7, () => DAZED_SOUNDS.forEach(id => sound(p, id))],
      [13, () => {
        if (dt2.inLastMedallionTrial(p) && p.getAttribute(A.FINAL_FIGURE_DEFEATED)) dt2.giveSmithLastMedallion(p);
        syncVarbits(p);
        darken(p, FADE_BLACK);
        dt2.statement(p, "");
      }],
      [15, () => {
        clear();
        sender(p).sendInterfaceRemoval();
        setCutscene(p, false);
        camReset(p);
        p.moveTo(tile(...VAULT_LANDING));
        face(p, 1536);
      }],
      [17, () => lift(p)],
      [18, () => sound(p, LANDING_SOUND)],
      [20, () => closeFade(p)],
    ], () => { clear(); releaseCutscene(p); });
  }
  // ---------------------------------------------------------------- the vault after the quest
  const finished = (p) => dt2.quest().isComplete?.(p) === true;
  /**
   * One of the finished vault's ways: the fade two ticks after arriving at the loc and the move two
   * later (rsprox 3168 t10442-10449, t11093-11098, t12663-12670), played as LocTeleports does the
   * vault's other two (49507, 48890).
   */
  function crossVault(p, { objectId, location }, to) {
    api.emitCustomEvent("loc-teleports:travel", {
      player: p, handled: false,
      entry: { id: objectId, x: location.x, y: location.y, z: location.z ?? 0, to, animTick: 2, tick: 4, fade: true },
    });
    return true;
  }
  /** The Vault Door north-east of Nardah (46743). */
  const enterOpenedVault = (p, event) => crossVault(p, event, VAULT_DOOR_LANDING);

  /** Steps 48797 above the horn room: Tick Tock, dt2_hornroom and the horn-room scene (t17352-17373). */
  function climbVaultSteps(p) {
    if (dt2.stage(p) !== S.FINALE || p.getAttribute(A.FINAL_WIGHTS_COMPLETE)) return false;
    if (inScene(p)) return true;
    if (p.getAttribute("desert-treasure-ii:final-cutscene-started") && p.getAttribute(A.FINAL_WIGHTS_STARTED) !== true
      && p.getAttribute(HORN_REVEALED)) {
      // The reveal already played: straight back to the wights.
      dt2.enterFinalRoom(p);
      hornAction(p, "2at3Ae");
      return true;
    }
    face(p, 1536);
    scene(p, "horn", [
      [0, () => darken(p)],
      [3, () => {
        sender(p).sendVarbit(HORN_SCENE_VARBIT, 1);
        unlockMusic(p, MUSIC.tickTock);
        hornRoom.add(p);
        syncVarbits(p);
        p.setAttribute("desert-treasure-ii:final-cutscene-started", true);
        sender(p).sendHideNpcOps?.(true);
        sender(p).sendInterfaceRemoval();
        setCutscene(p, true);
        const area = dt2.enterFinalRoom(p);
        cutscenes.set(p, area);
        const smith = dt2.spawnFinalActor(p, N.ASGARNIA_SMITH_3, ...HORN_SMITH_TILE);
        if (smith) {
          smith.setPositionToFace?.(area.tile(HORN_TILE[0] - 3264, HORN_TILE[1] - 6400, 0));
          owned(p).finalSmith = smith;
        }
        p.moveTo(area.tile(HORN_SCENE_START[0] - 3264, HORN_SCENE_START[1] - 6400, 0));
        face(p, 1024);
        camShot(p, [3296, 6436, 420], [3296, 6425, 220], true);
        sound(p, HORN_ROOM_SOUND);
      }],
      [5, () => {
        lift(p);
        p.getMovementQueue?.()?.walkStep?.(0, HORN_SCENE_STEPS);
      }],
      [7, () => closeFade(p)],
      // rsprox 1703 [17365-17367]: the glide north, then the arc east with its turn to match,
      // while the player walks in and Smith watches the horn.
      [12, () => camGlide(p, [3296, 6439, 420], 90, "linear", true)],
      [14, () => {
        camArc(p, [3297, 6440], [3302, 6442], 420, 270, "ease_out_sine", true);
        camRotateTo(p, [3282, 6435, 220], 270, "ease_out_sine", true);
      }],
      [18, () => playHornScene(p)],
    ], () => { leaveHornRoom(p); releaseCutscene(p); });
    return true;
  }

  // ---------------------------------------------------------------- the horn room's actors (t17378-17547)
  function actor(p, key, id, x, y, anim, spot) {
    const npc = dt2.spawnFinalActor(p, id, x, y);
    if (!npc) return null;
    owned(p)[key] = npc;
    if (Number.isInteger(anim)) animate(npc, anim);
    if (Number.isInteger(spot)) graphic(npc, spot);
    sound(p, ARRIVAL_SOUND);
    return npc;
  }
  /** Turns an actor into a disguised form, then (3 ticks later, unless it changed again) its final one. */
  function morph(p, npc, between, form, ticks = 3) {
    if (!npc) return;
    npc.setNpcTransformationId?.(between);
    npc.__dt2Form = between;
    later(p, ticks, () => {
      if (npc.__dt2Form !== between) return;
      npc.setNpcTransformationId?.(form);
      npc.__dt2Form = form;
    });
  }
  function hornAction(p, stepId) {
    const actors = owned(p);
    const out = sender(p);
    switch (stepId) {
      // [17376] after Smith's "beautiful!": the high arc back over the horn room.
      case "OKeago":
        out.sendVarbit(HORN_SCENE_VARBIT, 2);
        camArc(p, [3300, 6439], [3296, 6436], 850, 240, "ease_out_sine", true);
        camRotateTo(p, [3302, 6455, 250], 240, "ease_out_sine", true);
        break;
      case "2ucP4K": actor(p, "finalBanikan", N.DR_BANIKAN_2, 3296, 6437); break;
      case "s3g1xZ":
        out.sendVarbit(HORN_SCENE_VARBIT, 3);
        animate(actors.finalBanikan, 10136);
        sound(p, ARRIVAL_SOUND);
        morph(p, actors.finalBanikan, DISGUISED.azzanadra, N.AZZANADRA_4, 2);
        actors.finalAzzanadra = actors.finalBanikan;
        break;
      // [17429] with Hazeel's arrival: the arc west and the quarter turn.
      case "CQXcy8":
        out.sendVarbit(HORN_SCENE_VARBIT, 4);
        actor(p, "finalHazeel", N.HAZEEL_6, 3292, 6438, 9871);
        camArc(p, [3300, 6441], [3296, 6443], 430, 210, "ease_out_sine", true);
        camRotateBy(p, 0, 304, 210, "ease_out_sine");
        break;
      // [17442] before Enakhra shows herself: the glide down the room, looking south.
      case "F2TgOo":
        actor(p, "finalEnakhra", N.ENAKHRA_4, 3292, 6435, 10126, 2389);
        camGlide(p, [3296, 6446, 580], 120, "ease_out_sine", true);
        camRotateTo(p, [3294, 6431, 15], 120, "ease_out_sine", true);
        break;
      case "t8wSqb":
        out.sendVarbit(HORN_SCENE_VARBIT, 5);
        actor(p, "finalAkthanakos", N.AKTHANAKOS_2, 3297, 6434, 9880, 2391);
        break;
      // [17460] as the fifth Mahjarrat is sensed: the long pan up to the horn.
      case "P2nG_c":
        out.sendVarbit(HORN_SCENE_VARBIT, 6);
        if (actors.finalAzzanadra) removeNpc(actors.finalAzzanadra);
        actors.finalBanikan = null;
        actor(p, "finalAzzanadra", N.AZZANADRA_3, 3299, 6437);
        camGlide(p, [3296, 6432, 560], 300, "ease_out_sine", true);
        camRotateTo(p, [3296, 6463, 120], 300, "ease_out_sine", true);
        break;
      case "fknd65": {
        animate(actors.finalEnakhra, 10123);
        const from = actors.finalEnakhra?.getLocation?.(), to = actors.finalSmith?.getLocation?.();
        if (from && to && core.Projectile) new core.Projectile(from, to, null, 168, 40, 50, 43, 31, p.getPrivateArea?.() ?? null).sendProjectile?.();
        sound(p, SPELL_SOUND);
        actors.finalSliske = actors.finalSmith;
        later(p, 3, () => {
          out.sendVarbit(HORN_SCENE_VARBIT, 0);
          unlockMusic(p, MUSIC.masterOfPuppets);
          out.sendJingle?.(REVEAL_JINGLE);
          animate(actors.finalSliske, 10155);
          // The Smith's disguise falls (12421), then Sliske himself 15 ticks later (t17477-17492).
          morph(p, actors.finalSliske, DISGUISED.smith, N.SLISKE, 15);
          animate(actors.finalSliske, 10156);
        });
        p.setAttribute(HORN_REVEALED, true);
        break;
      }
      case "VyE7pP": disguise(p, 10147, 2392, DISGUISED.persten, N.WIZARD_PERSTEN_7); break;
      case "j4r_NI": disguise(p, 10132, 2414, DISGUISED.assassin, N.ASSASSIN_10); break;
      case "2PDmE7": disguise(p, 10132, 2417, DISGUISED.ketla, N.KETLA_2); break;
      case "-qlPgg": disguise(p, 10164, 2548, DISGUISED.kasonde, N.KASONDE_6); break;
      case "3rolVc": disguise(p, 10136, undefined, DISGUISED.smith, N.SLISKE); break;
      case "FG6aPB":
        animate(actors.finalSliske, 10145);
        graphic(actors.finalSliske, 2393);
        sound(p, SPELL_SOUND);
        later(p, 2, () => {
          actors.finalBarrows = BARROWS.map(([id, x]) => {
            const brother = dt2.spawnFinalActor(p, id, x, 6446);
            animate(brother, 10159);
            graphic(brother, 2410);
            return brother;
          }).filter(Boolean);
          sound(p, ARRIVAL_SOUND);
        });
        later(p, 7, () => unlockMusic(p, MUSIC.hisFaithfulServants));
        // [17548] eight ticks after the Barrows are raised: the arc around Sliske as the fight
        // is joined (centre 3299,6434 to 3301,6438 at 810, pitch 62, yaw 212, 240 cycles).
        later(p, 8, () => {
          camArc(p, [3299, 6434], [3301, 6438], 810, 240, "ease_out_sine", true);
          camRotateBy(p, 62, 212, 240, "ease_out_sine");
        });
        break;
      case "2at3Ae": {
        // rsprox 1703 t17576: Sliske (12315) watches from beside the horn while the wights fight.
        out.sendHideNpcOps?.(false);
        cutscenes.delete(p);
        setCutscene(p, false);
        camReset(p);
        let sliske = actors.finalSliske;
        if (!sliske?.isRegistered?.() && !core.World.getAddNPCQueue().includes(sliske)) {
          sliske = actors.finalSliske = dt2.spawnFinalActor(p, N.SLISKE_2, ...SLISKE_WIGHTS_TILE);
        }
        sliske?.setNpcTransformationId?.(N.SLISKE_2);
        if (sliske) sliske.__dt2Form = N.SLISKE_2;
        dt2.startFinalWights(p);
        break;
      }
      default: return false;
    }
    return true;
  }
  function disguise(p, anim, spot, between, form) {
    const sliske = owned(p).finalSliske;
    if (!sliske) return;
    animate(sliske, anim);
    if (Number.isInteger(spot)) graphic(sliske, spot);
    sound(p, ARRIVAL_SOUND);
    morph(p, sliske, between, form);
  }

  // ---------------------------------------------------------------- the aftermath (t17912-18010)
  /** The four wights are dead: no message; a fade, then the aftermath scene. */
  function wightsDefeated(p) {
    p.setAttribute(A.FINAL_WIGHTS_COMPLETE, true);
    sender(p).sendEntityHintRemoval?.(false);
    dt2.syncNativeProgress(p);
    cutscenes.set(p, p.getAttribute(A.FINAL_ROOM));
    sender(p).sendInterfaceRemoval(); // a window opened in the fight, whose cross would close his talk
    darken(p);
    blankBox(p);
    scene(p, "aftermath", [
      [2, () => {
        const sliske = owned(p).finalSliske;
        // rsprox 1703 [17914-17937]: cutscene_status on as the wights fall, and the camera over
        // the group (3301,6438 at 800, looking at 3294,6452 at 100) before Sliske speaks.
        setCutscene(p, true);
        camShot(p, [3301, 6438, 800], [3294, 6452, 100], true);
        sliske?.setNpcTransformationId?.(N.SLISKE);
        lift(p);
      }],
      [4, () => {
        closeFade(p);
        dt2.talkAftermath(p, N.SLISKE_2);
      }],
    ], () => releaseCutscene(p));
  }
  function depart(p, npc, anim, spot) {
    if (!npc) return;
    if (Number.isInteger(anim)) animate(npc, anim);
    graphic(npc, spot);
    sound(p, DEPART_SOUND);
    later(p, 2, () => (npc.getArea?.() ? removeNpc(npc) : api.removeNpc(npc)));
  }
  /** Hazeel and Azzanadra in the static room, before they have gone by themselves. */
  function removeStaticPair(p) {
    const actors = dt2.spawned().get(p);
    if (actors) for (const key of ["aftermathHazeel", "aftermathAzzanadra"]) {
      if (actors[key]) api.removeNpc(actors[key]);
      actors[key] = null;
    }
  }
  /**
   * In the static room the player has their own clicks back before the two talk (t17966, t17970), and the cache gives both a Talk-to there
   * (12302 at dt2 112, 12305 until 116). What a click on them says isn't recorded. Ours: the talk goes on from its last step, their
   * arrival or Hazeel's leave.
   */
  function talkStaticPair({ player: p, npc, npcId }) {
    const actors = dt2.spawned().get(p);
    if (!actors || !npc || ![actors.aftermathHazeel, actors.aftermathAzzanadra].includes(npc)) return false;
    dt2.talkAftermath(p, npcId, (Number(p.getAttribute(A.FINAL_AFTERMATH_PROGRESS)) || 0) >= 114 ? HAZEEL_LEAVES_STEP : STATIC_ROOM_STEP);
  }
  function aftermathAction(event) {
    const { player: p, stepId } = event;
    const actors = owned(p);
    // The shot before "You fought well...": the glide to (3301,6438) at 575 over 90 cycles
    // with its small turn (rsprox 1703, before Sliske's first aftermath line).
    if (stepId === "acAj3M") {
      camGlide(p, [3301, 6438, 575], 90, "linear", true);
      camRotateBy(p, 0, 68, 90, "ease_out_sine");
      return;
    }
    if (stepId === "nMmtg3") {
      depart(p, actors.finalSliske, 10147, 2392);
      actors.finalSliske = null;
      for (const brother of actors.finalBarrows ?? []) {
        animate(brother, 10160);
        graphic(brother, 2411);
        later(p, 2, () => removeNpc(brother));
      }
      actors.finalBarrows = [];
      // "The camera pans towards the rest of the group" ([17966]): the arc to (3298,6449) at
      // 520 over 300 cycles, pitch 31, yaw 740, as Sliske and the Barrows go.
      camArc(p, [3300, 6444], [3298, 6449], 520, 300, "ease_out_sine", true);
      camRotateBy(p, 31, 740, 300, "ease_out_sine");
      holdAftermath(event, SLISKE_LEAVES_HOLD);
      return;
    }
    if (stepId === "A-dpq5") {
      depart(p, actors.finalEnakhra, 10127, 2389);
      actors.finalEnakhra = null;
      holdAftermath(event, ENAKHRA_LEAVES_HOLD);
      return;
    }
    if (stepId === STATIC_ROOM_STEP) {
      depart(p, actors.finalAkthanakos, 9881, 2391);
      actors.finalAkthanakos = null;
      event.wait = (resume) => scene(p, "static-room", [
        [0, () => blankBox(p)],
        [4, () => {
          dt2.setFinalAftermath(p, 112);
          darken(p);
        }],
        [6, () => {
          const area = p.getAttribute(A.FINAL_ROOM);
          for (const key of ["finalHazeel", "finalAzzanadra", "finalSmith", "finalBanikan"]) actors[key] = null;
          if (area && !area.isDestroyed?.()) {
            hornRoom.delete(p); // live leaves dt2_hornroom at 1 from this room into the static one, which counts them in again
            area.leave?.(p, false);
            area.destroy?.();
          }
          p.setAttribute(A.FINAL_ROOM, null);
          p.moveTo(tile(...AFTERMATH_LANDING));
          face(p, 0);
          actors.aftermathHazeel = spawnOwned(p, AFTERMATH_HAZEEL, [3293, 6440, 0]);
          face(actors.aftermathHazeel, 1536);
          actors.aftermathAzzanadra = spawnOwned(p, AFTERMATH_AZZANADRA, [3298, 6440, 0]);
          face(actors.aftermathAzzanadra, 512);
          // [17976]: the cutscene ends with the rebuild: status off, camera reset.
          setCutscene(p, false);
          camReset(p);
        }],
        [8, () => lift(p)],
        [10, () => {
          closeFade(p);
          resume();
        }],
      ], () => { removeStaticPair(p); releaseCutscene(p); });
      return;
    }
    if (stepId === HAZEEL_LEAVES_STEP) {
      depart(p, actors.aftermathHazeel, undefined, 2385);
      actors.aftermathHazeel = null;
      dt2.setFinalAftermath(p, 114);
      return;
    }
    if (stepId === "xGIiPZ") {
      dt2.rewardFinalQuest(p);
      syncVarbits(p); // dt2_hornroom stays 1 until the player leaves (rsprox 1703 t18142)
    }
  }
  /** Azzanadra's farewell line: he leaves before the completion scroll (t18008). */
  function azzanadraLeaves(p) {
    const actors = owned(p);
    depart(p, actors.aftermathAzzanadra, undefined, 2390);
    actors.aftermathAzzanadra = null;
  }

  // ---------------------------------------------------------------- dialogue hooks
  function handleDialogueAction(event) {
    const p = event?.player;
    if (!p) return;
    const { stepId } = event;
    if (stepId === SMOKE_BOMB_STEP && (dt2.stage(p) === S.FINALE
      || dt2.inLastMedallionTrial(p) && p.getAttribute(A.FINAL_FIGURE_DEFEATED))) {
      event.handled = true;
      event.end = true;
      smokeBomb(p);
      return;
    }
    if (dt2.stage(p) === S.FINALE && !p.getAttribute(A.FINAL_WIGHTS_COMPLETE) && hornAction(p, stepId)) return;
    if (p.getAttribute(A.FINAL_WIGHTS_COMPLETE) && dt2.stage(p) >= S.FINALE) aftermathAction(event);
  }
  function variantOf(event) {
    return event?.playing?.variant ?? event?.pages?.[0]?.variants?.[0];
  }
  function handleDialogueLine(event) {
    const p = event?.player;
    if (!p) return;
    if (event.text === "Very well..." && p.getAttribute("desert-treasure-ii:final-altar-scene")
      && [N.MYSTERIOUS_FIGURE_2, N.MYSTERIOUS_FIGURE_3].includes(event.npcId)) {
      event.after = () => startFigureFight(p);
    }
    const variant = variantOf(event);
    const speaker = event.step?.speaker;
    if (FINALE_VARIANTS.has(variant) && speaker && event.step?.type === "line") {
      const staticRoom = variant === "the-desert-treasure-aftermath" && (Number(p.getAttribute(A.FINAL_AFTERMATH_PROGRESS)) || 0) >= 112;
      const head = (staticRoom && STATIC_ROOM_HEADS[speaker]) || LIVE_HEADS[speaker];
      if (head) event.speakerId = head;
    }
    // The horn room's two shots with no action step of their own (rsprox 1703 [17388], [17402]):
    // the glide in as Smith senses the power, and the arc as the Mysterious Voice speaks.
    if (variant === DISPUTES && dt2.stage(p) === S.FINALE && !p.getAttribute(A.FINAL_WIGHTS_COMPLETE)) {
      if (String(event.text ?? "").startsWith("Do you feel that?")) {
        camGlide(p, [3296, 6436, 370], 150, "linear", true);
      } else if (String(event.text ?? "").startsWith("Its rediscovery would be revolutionary")) {
        camArc(p, [3300, 6437], [3302, 6439], 430, 240, "ease_out_sine", true);
        camRotateBy(p, 0, 640, 240, "ease_out_sine");
      }
    }
    if (variant === "the-desert-treasure-aftermath" && speaker === "Azzanadra"
      && /^And on that note, I must leave you/.test(event.text ?? "")) event.after = () => azzanadraLeaves(p);
  }
  /**
   * The aftermath's ring of visibility branch (the transcript leaves it to the server). Live counts a
   * banked ring as brought: rsprox 1703 played "Thank you." (t18005) with the ring only in the bank
   * (inv 95 at t16616, never in the pack or worn after the cell).
   */
  function resolveRingCondition({ player, stepId }) {
    if (stepId !== RING_NOT_BROUGHT_STEP && stepId !== RING_BROUGHT_STEP) return null;
    const ring = I.RING_OF_VISIBILITY;
    const banked = (player.getBanks?.() ?? []).some((bank, tab) =>
      tab !== core.Bank?.BANK_SEARCH_TAB_INDEX && Number(bank?.getAmount?.(ring) ?? 0) > 0);
    const brought = player.getInventory().getAmount(ring) > 0 || (player.getEquipment?.()?.getAmount?.(ring) ?? 0) > 0 || banked;
    return stepId === RING_BROUGHT_STEP ? brought : !brought;
  }

  // ---------------------------------------------------------------- ancient lamps (t18048+)
  const LAMP_SKILLS = [
    ["Attack.", "Attack", core.Skill?.ATTACK], ["Strength.", "Strength", core.Skill?.STRENGTH],
    ["Defence.", "Defence", core.Skill?.DEFENCE], ["Ranged.", "Ranged", core.Skill?.RANGED],
    ["Magic.", "Magic", core.Skill?.MAGIC], ["Hitpoints.", "Hitpoints", core.Skill?.HITPOINTS], ["Prayer", "Prayer", core.Skill?.PRAYER],
  ];
  function rubLamp(event) {
    const { player: p, item, slot } = event;
    if (!dt2.quest().isComplete(p)) return false;
    event.handled = true;
    if (!item || p.getInventory().get(slot) !== item) return true;
    chooseLampSkill(p, item, slot, 0);
    return true;
  }
  function chooseLampSkill(p, item, slot, page) {
    const options = [];
    const entries = page === 0 ? LAMP_SKILLS.slice(0, 4) : LAMP_SKILLS.slice(4);
    for (const [label, name, skill] of entries) options.push(label, () => confirmLamp(p, item, slot, name, skill));
    if (page === 0) options.push("More options...", () => chooseLampSkill(p, item, slot, 1));
    else options.push("Previous options...", () => chooseLampSkill(p, item, slot, 0));
    api.sendMultiChatboxPrompt(p, "Choose the skill you wish to gain XP in.", ...options);
  }
  function confirmLamp(p, item, slot, name, skill) {
    api.sendMultiChatboxPrompt(p, `Use the lamp to receive 100,000 ${name} experience?`,
      "Yes.", () => useLamp(p, item, slot, name, skill), "No.", () => {});
  }
  function useLamp(p, item, slot, name, skill) {
    const inventory = p.getInventory();
    if (inventory.get(slot) !== item) return;
    const skills = p.getSkillManager();
    if (skills.getMaxLevel(skill) < LAMP_MIN_LEVEL) {
      // Wiki: the lamps need level 60 in the chosen skill. No capture shows the refusal; the wording is ours.
      dt2.statement(p, `You need at least level ${LAMP_MIN_LEVEL} ${name} to use the lamp on it.`);
      return;
    }
    const before = skills.getExperience(skill);
    skills.addExperience(skill, LAMP_XP, true);
    if (skills.getExperience(skill) === before) return;
    inventory.deleteAtSlot(slot, 1);
    const used = lampsUsed(p);
    // dt2_reward_lamp is set by the first lamp used (rsprox 1703).
    p.setAttribute(A.REWARD_LAMP_USED, true);
    p.setAttribute(LAMPS_USED, used + 1);
    dt2.syncNativeProgress(p);
    sound(p, LAMP_SOUND);
    dt2.statement(p, `<col=0000ff>Your wish has been granted!</col><br>You have been awarded 100,000 ${name} experience!`);
  }

  // ---------------------------------------------------------------- the Mysterious Bandit
  /** Lamps used; a save from before the count knows only that one was (treated as all three). */
  function lampsUsed(p) {
    const counted = Number(p.getAttribute(LAMPS_USED)) || 0;
    return counted === 0 && p.getAttribute(A.REWARD_LAMP_USED) === true ? REWARD_LAMPS : counted;
  }
  /**
   * Lamps the bandit still holds for the player. Wiki (Ancient lamp, Mysterious Bandit): only lamps
   * with no room at completion and destroyed lamps are reclaimed, so those are counted as they
   * happen and handed out from the count. Where the player's lamps are (a grave, Death's Office,
   * a storage) never makes one owed.
   */
  function lampsOwed(p) {
    if (dt2.quest().isComplete?.(p) !== true) return 0;
    if (p.getAttribute(LAMPS_COUNTED) !== true) {
      // A completion from before the count: seed it once from the lamps neither used nor held.
      const held = p.getInventory().getAmount(I.ANCIENT_LAMP) + bankedLamps(p);
      setLampsOwed(p, REWARD_LAMPS - lampsUsed(p) - held);
    }
    return Math.max(0, Number(p.getAttribute(LAMPS_OWED)) || 0);
  }
  function setLampsOwed(p, owed) {
    p.setAttribute(LAMPS_OWED, Math.max(0, Math.min(REWARD_LAMPS, owed)));
    p.setAttribute(LAMPS_COUNTED, true);
  }
  function lampDestroyed({ player, itemId, amount }) {
    if (!player || itemId !== I.ANCIENT_LAMP || dt2.quest().isComplete?.(player) !== true) return;
    // The event comes after the lamp is gone, so a first count seeded now already owes it.
    if (player.getAttribute(LAMPS_COUNTED) !== true) { lampsOwed(player); return; }
    const owed = lampsOwed(player) + Math.max(1, Number(amount) || 1);
    setLampsOwed(player, Math.min(owed, REWARD_LAMPS - lampsUsed(player)));
  }
  /** Lamps banked before banking them was refused (older saves) are held when the count is seeded. */
  function bankedLamps(p) {
    const banks = p.getBanks?.() ?? [];
    let total = 0;
    banks.forEach((bank, tab) => {
      if (tab !== core.Bank?.BANK_SEARCH_TAB_INDEX) total += Number(bank?.getAmount?.(I.ANCIENT_LAMP) ?? 0);
    });
    return total;
  }
  // Wiki (Ancient lamp): "Bankable: No". Banking one would let the bandit count it as owed.
  function preventBankingLamps(event) {
    if (event.item?.getId?.() !== I.ANCIENT_LAMP) return;
    event.allow = false;
    if (!event.quiet) event.player?.sendMessage?.("The lamp cannot be placed in the bank.");
  }
  const isBandit = (npcId) => npcId === N.MYSTERIOUS_BANDIT || npcId === BANDIT_MULTINPC;
  /** His first talk until its menu has opened once, then the standard one ("historical" predates his shop). */
  function selectBanditVariant({ player, npcId }) {
    if (!player || !isBandit(npcId)) return null;
    // Only his first talk has "Azzanadra offered me a ring..." (transcript): it stays his talk
    // until an owed ring is handed over.
    if (player.getAttribute(RING_OWED) === true) return BANDIT_FIRST_TIME;
    return player.getAttribute(BANDIT_MET) === true ? BANDIT_STANDARD : BANDIT_FIRST_TIME;
  }
  function resolveBanditCondition({ player, npcId, stepId }) {
    if (!player || !isBandit(npcId)) return null;
    if (BANDIT_LAMP_CONDITIONS.has(stepId)) return lampsOwed(player) > 0;
    if (stepId === BANDIT_RING_NOT_GIVEN) return player.getAttribute(RING_OWED) === true;
    return null;
  }
  function banditLine(event) {
    const p = event?.player;
    if (!p || !isBandit(event.npcId) || event.text !== BANDIT_MET_LINE || p.getAttribute(BANDIT_MET) === true) return;
    event.after = () => {
      p.setAttribute(BANDIT_MET, true);
      syncVarbits(p);
    };
  }
  function banditAction(event) {
    const p = event?.player;
    if (!p || !isBandit(event.npcId)) return;
    if (BANDIT_LAMP_HANDOUTS.has(event.stepId)) {
      // An owed ring keeps a slot for itself: his lamps come first in the talk.
      const room = (p.getInventory().getFreeSlots?.() ?? 0) - (p.getAttribute(RING_OWED) === true ? 1 : 0);
      const lamps = Math.min(lampsOwed(p), Math.max(0, room));
      if (lamps > 0) {
        p.getInventory().adds(I.ANCIENT_LAMP, lamps);
        setLampsOwed(p, lampsOwed(p) - lamps);
      }
      event.handled = true;
      return;
    }
    if (event.stepId === BANDIT_RING_HANDOUT) {
      if (p.getAttribute(RING_OWED) !== true) { event.handled = true; return; }
      if ((p.getInventory().getFreeSlots?.() ?? 0) < 1) {
        p.sendMessage("You don't have enough inventory space.");
        event.handled = true;
        event.end = true;
        return;
      }
      p.getInventory().adds(I.RING_OF_SHADOWS_UNCHARGED_, 1);
      p.setAttribute(RING_OWED, false);
      return;
    }
    if (event.stepId === BANDIT_SHOP_STEP) {
      // The chat closes as the shop opens (3168 t13638).
      event.wait = () => openBanditShop(p);
    }
  }
  function openBanditShop(p) {
    const { ShopDefinition, ShopManager } = core;
    if (!ShopManager.hasShop(BANDIT_SHOP_ID)) {
      const stock = [{ id: I.RING_OF_SHADOWS_UNCHARGED_, amount: 1, restockTicks: RING_SHOP_RESTOCK_TICKS, price: RING_PRICE }];
      ShopManager.registerShop(new ShopDefinition(BANDIT_SHOP_ID, BANDIT_SHOP_NAME, "COINS", stock, 100, 100, 100,
        "desert-treasure-ii", { buysNothing: true }));
    }
    ShopManager.open(p, BANDIT_SHOP_ID);
  }
  function tradeBandit({ player }) {
    if (dt2.quest().isComplete?.(player) !== true) return false;
    openBanditShop(player);
    return true;
  }
  /** The first visit after the quest makes him visible for good (rsprox 2337 t56). */
  function revealBandit(player) {
    if (player.getAttribute(BANDIT_VISIBLE) === true || dt2.quest().isComplete?.(player) !== true) return;
    player.setAttribute(BANDIT_VISIBLE, true);
    syncVarbits(player);
  }

  // ---------------------------------------------------------------- the static vault chamber
  /** The Mysterious Bandit's room, south of the horn room's door. */
  class StaticChamberArea extends core.Area {
    getName() { return "Elder Vault"; }
    postEnter(actor) {
      if (actor?.isPlayer?.()) revealBandit(actor.getAsPlayer?.() ?? actor);
    }
  }
  /**
   * The horn room: dt2_hornroom is 1 while the player is in it, by the ring (rsprox 2337 t56) or by the
   * door (3168 t12571, 1827 t602), and 0 again as they leave by the door or a teleport (3168 t12667, 1827
   * t631). It shows Exit on the door's inside (49508) and takes Enter off its outside (49507).
   */
  class StaticHornRoomArea extends StaticChamberArea {
    postEnter(actor) {
      super.postEnter(actor);
      const p = actor?.isPlayer?.() ? actor.getAsPlayer?.() ?? actor : null;
      if (!p) return;
      hornRoom.add(p);
      sender(p).sendVarbit(HORN_ROOM_VARBIT, 1);
    }
    postLeave(actor) {
      const p = actor?.isPlayer?.() ? actor.getAsPlayer?.() ?? actor : null;
      if (!p) return;
      leaveHornRoom(p);
      removeStaticPair(p);
    }
  }

  /**
   * Until the quest is done the static vault (after the smoke bomb) and the static horn chamber (after
   * THImb4) have no walkable way out. A player who logs out there comes back at the vault entrance, as
   * the main file does for the instanced vault and final room; Smith resumes the finale. A finished
   * player walks out (crossVault, and LocTeleports' 48795 and 48890), so a logout leaves them be.
   */
  const STATIC_FINALE_EXIT = [3510, 2971, 0];
  function inStaticFinale(player) {
    const here = at(player);
    if (!here) return false;
    if (here.z === 0) return here.x >= 3264 && here.x <= 3319 && here.y >= 6400 && here.y <= 6463;
    return here.z === 1 && here.x >= 3150 && here.x <= 3180 && here.y >= 6420 && here.y <= 6440;
  }
  function leaveStaticFinale(player) {
    if (!inStaticFinale(player) || finished(player)) return false;
    player.moveTo(tile(...STATIC_FINALE_EXIT));
    return true;
  }
  function handleLogin(player) {
    leaveStaticFinale(player);
    syncVarbits(player);
  }
  function handleDeath(player) {
    lockpicking.cancel(player);
    leaveHornRoom(player); // dt2_hornroom clears as the player leaves the vault
    // A death mid-scene ends it: its later steps would otherwise run on after the respawn.
    const playing = scenes.get(player)?.name;
    scenes.get(player)?.leave?.();
    // The altar's chat outlives its scene steps (it opens on the last one), so the flag counts too.
    const inAltar = inScene(player, "altar") || playing === "fight";
    scenes.delete(player);
    if (inAltar || player.getAttribute("desert-treasure-ii:final-altar-scene") === true) {
      endAltar(player);
      camReset(player);
      blockMovement(player, false);
    }
    // A death in the betrayal, horn-room or aftermath dialogue (the scenes' steps are long gone
    // by then): the camera and cutscene interface come back, and the scene does not resume.
    // A death inside those scenes' own steps also takes their fade down, or the screen stays black.
    releaseCutscene(player);
    if (["betrayal", "smoke", "horn", "aftermath", "static-room"].includes(playing)) closeFade(player);
  }
  function handleLogout(player) {
    lockpicking.cancel(player);
    leaveStaticFinale(player);
    clearFightLocs(player);
    removeStaticPair(player); // here too: the quest forgets its actors before the player leaves the area
    scenes.delete(player);
    hornRoom.delete(player);
    releaseCutscene(player);
  }

  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onNpcDialogueCondition(resolveRingCondition);
  api.onNpcDialogueVariant(selectBanditVariant);
  api.onNpcDialogueCondition(resolveBanditCondition);
  api.onCustomEvent("npc-dialogue:line", banditLine);
  api.onCustomEvent("npc-dialogue:action", banditAction);
  api.onNpcInteraction(BANDIT_PAGE, { Trade: tradeBandit });
  for (const name of ["Hazeel", "Azzanadra"]) api.onNpcInteraction(name, { "Talk-to": talkStaticPair });
  api.onNpcBeforeDeath(figureBeforeDeath);
  api.onGroundItemPickup(medallionPickup);
  api.onCanBankItem(preventBankingLamps);
  api.onCustomEvent("destroy-item:destroyed", lampDestroyed);
  api.registerArea(new StaticChamberArea([new core.Boundary(3264, 3319, 6400, 6426, 0)]));
  api.registerArea(new StaticHornRoomArea([new core.Boundary(3264, 3319, 6427, 6463, 0)]));

  /** Completion had no room for the ring of shadows: the Mysterious Bandit hands it over later. */
  function markRingOwed(p) { p.setAttribute(RING_OWED, true); }

  return {
    markRingOwed, setLampsOwed, startKnockout, startBetrayal, enterOpenedVault, handleObject, handleGateToggle, processCell, leaveCell, figurePrays,
    figureDefeated, wightsDefeated, handleLogin, handleLogout, handleDeath, resumeHornRoom: climbVaultSteps, rubLamp, syncVarbits, leaveHornRoom, inScene, inCutscene, lockpicking, placeFightLocs, clearFightLocs,
    /** Whoever holds the cutscene camera and tabs (the quest's close guard reads this). */
    holdsCutscene: (p) => cutsceneHeld.has(p),
  };
};
