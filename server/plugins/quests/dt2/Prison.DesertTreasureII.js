/**
 * The Ghorrock prison route between Sucellus' cell and the asylum, as rsprox 1703 records it
 * (lines 174400-205800; the prison instance de-instances at -8768/+4160). The progress attribute
 * is dt2_ghorrock (15127) from 22, when the Assassin leaves the player at the cell door, to 60.
 */
const { died, onTheWay, staying } = require("../../world/Landing");
const { setCutsceneInterface } = require("../QuestScenes");
const { sceneLayers } = require("../../world/AtmosphereOverlay");
const createGhorrock = require("./Ghorrock.DesertTreasureII");

module.exports = function registerSucellusPrison(api) {
  const { ItemIdentifiers: I, NpcIdentifiers: N } = api.core;
  const ghorrock = createGhorrock(api);
  const { later, sound, fadeOut, fadeIn, blackout, fadeMove, objectbox, doubleObjectbox, mesbox, confirm, openLock, passGate, showOpenChest } = ghorrock;
  const { startTranscript, openLongScroll } = require("../QuestRuntime");
  const PAGE = "Desert Treasure II - The Fallen Empire";
  const AREA = "desert-treasure-ii:sucellus-area";
  const PROGRESS = "desert-treasure-ii:sucellus-prison-progress";
  const ESCAPED = "desert-treasure-ii:sucellus-cell-escaped";
  const COMPLETE = "desert-treasure-ii:sucellus-prison-complete";
  const CREVICE_CLEARED = "desert-treasure-ii:sucellus-prison-crevice-cleared";
  const GEAR_RETURNED = "desert-treasure-ii:sucellus-prison-gear-returned";
  const FIREWORKS = "desert-treasure-ii:sucellus-prison-fireworks";
  const DEFENCE_START = "desert-treasure-ii:sucellus-prison-defence-start";
  const PURSUER = "desert-treasure-ii:sucellus-prison-jhallan-pursuer";
  const PURSUER_DISMISSED = "desert-treasure-ii:sucellus-prison-jhallan-pursuer-dismissed";
  const PURSUER_APPEARANCES = "desert-treasure-ii:sucellus-prison-jhallan-appearances";
  const ASSASSIN = "desert-treasure-ii:sucellus-prison-assassin";
  const JHALLAN = "desert-treasure-ii:sucellus-prison-jhallan";
  const SLIDER_INSPECTED = "desert-treasure-ii:sucellus-prison-slider-inspected";
  const CLUES_READ = "desert-treasure-ii:sucellus-prison-clues-read";
  // dt2_ghorrock_crevice_unblocked (15178) turns multiloc 49517 from Unblock into Enter; dt2_ghorrock_gear_returned (15177).
  const BLOCKAGE_VARBIT = 15178, GEAR_VARBIT = 15177;
  const RATION_CRATE_ID = 49141; // dt2_ghorrock_ration_crate_op
  const RATION_LIMIT = 12;
  const LOCKPICK = I.LOCKPICK_4;
  const KEYS = { sapphire: I.SAPPHIRE_KEY_3, emerald: I.EMERALD_KEY_3, ruby: I.RUBY_KEY_3, diamond: I.DIAMOND_KEY };
  const PRISON_LETTER = I.PRISONERS_LETTER;
  // 1703 ids the generated identifiers do not name: the Assassin beside frozen Jhallan (204086).
  const ASSASSIN_FROZEN_SCENE = 12413;
  const ASSASSIN_IDS = [N.ASSASSIN_7, N.ASSASSIN_8, ASSASSIN_FROZEN_SCENE];
  const SQUEEZE = { start: 2489, land: 2490, anim: 2595 };
  // The prison's fades run from and back to its 200 tint, not the usual 255 (1703, 9096-10228).
  const PRISON_FADE_OPACITY = 200, FADE_CYCLES = 50;
  const CLUE_MODAL_SCRIPT = 2524;
  const CLUE_INTERFACES = { codeConverter: 826, strangeSlider: 827, requisitionNote: 840, gridNote: 841 };
  const WARNING_LETTER_TEXT = "Caeso,<br><br>If you're reading this, you've no doubt already seen the horrifying truth for yourself. The Duke thinks he's destined to restore the empire, at the small cost of all our lives! You need to get out, as soon as you can. I left a key for you in the chest in this room. To unlock it, simply look to that which gives light. Once you have the key, head for the storeroom in administration. From there, you're on your own. Good luck.";
  const LIBRARY_NOTE_TEXT = "Have you visited the library recently? I find most of the books there to not be worth looking at, but I hear they've recently added some of Duke Quirinius' work. Be sure to take a look when you're next up there, but when you do, I'd recommend taking careful note of each book's location. Oh, and remember: Various people emerged near us.";
  // The Assassin's exit after the gear chest: ticks from the departure box (1703, 9793 -> 9796, 9797).
  const ASSASSIN_EXIT = { leave: 3, fadeIn: 4 };
  const SAFE_ROOMS = [
    [2900, 2912, 6439, 6450], // enclosed north-west room containing the Emerald chests
    [2957, 2971, 6413, 6421], // the seven-bed room, west of its eastern gate
    [2887, 2898, 6372, 6382], // the western cells around the Diamond chest
    [2962, 2985, 6366, 6383], // enclosed refugee camp between its north and south gates
    [2956, 2964, 6424, 6432], // small room containing the blocked crevice
    [2965, 2970, 6423, 6436], // chamber west of its gate at 2971,6428
    [2927, 2936, 6427, 6438], // library
    [2914, 2919, 6425, 6434], // enclosed records office containing a ration crate
  ];
  const LIBRARY_SHELVES = [[2931, 6430], [2931, 6432], [2932, 6430]];
  const LIBRARY_BOOKS = ["Innocence", "Longing", "Harmonious"];
  const RUBY_CLUE_CHESTS = [[2959, 6414], [2959, 6419], [2962, 6414], [2962, 6419], [2965, 6414], [2965, 6419], [2968, 6419]];
  const RUBY_NAMES = ["Vedius", "Grazon", "Phalina", "Marcus", "Nithrak", "Baelys", "Atreus"];
  // The four key chests: the lock (Ghorrock module), the progress that opens it and the one it sets (1703).
  const CODE_CHESTS = {
    "2980,6346,2": { key: "sapphire", from: 24, to: 26, article: "a" },
    "2902,6445,2": { key: "emerald", from: 28, to: 30, article: "an", note: "A note on the chest reads 'Vials'." },
    "2968,6414,2": { key: "ruby", from: 34, to: 36, article: "a" },
    "2890,6375,2": { key: "diamond", from: 38, to: 40, article: "a" },
  };
  const TILES = {
    padlock: [2945, 6389, 2], altar: [2974, 6347, 2], gear: [2899, 6376, 2], fireworks: [2972, 6367, 2],
    blockage: [2960, 6427, 2], creviceExit: [2965, 6427, 2], asylum: [2973, 6440, 2], diamondGate: [2903, 6375, 2],
  };
  // Key gates: the tiles each key opens, and the crossings 1703 raises dt2_ghorrock on.
  const KEY_GATES = {
    49122: { key: "sapphire", tiles: [[2912, 6418], [2954, 6406], [2975, 6373]], milestones: { "2912,6418": [26, 28] } },
    49124: { key: "emerald", tiles: [[2903, 6361], [2940, 6367], [2972, 6418]], milestones: { "2972,6418": [32, 34] } },
    49126: { key: "ruby", tiles: [[2900, 6354], [2897, 6395], [2926, 6433], [2968, 6384]], milestones: { "2900,6354": [36, 38] } },
    49128: { key: "diamond", tiles: [[2903, 6375]], milestones: { "2903,6375": [46, 48] } },
  };
  // 49118 out of the emerald room (2913,6444) raises 30 to 32 (1703, 184045).
  const PLAIN_GATE_MILESTONES = { "2913,6444": [30, 32] };
  // Crevices: the tile, where they land, the line and how long the crossing takes (1703).
  const CREVICES = [
    { id: 49108, tile: [2983, 6399, 2], to: [2899, 6361, 2], ticks: 4, text: "You squeeze through the crevice and into a very long tunnel...", from: 30 },
    { id: 49107, tile: [2898, 6360, 2], to: [2984, 6400, 2], ticks: 4, text: "You squeeze through the crevice and into a very long tunnel...", from: 30 },
    { id: 49105, tile: [2940, 6353, 2], to: [2948, 6354, 2], ticks: 2, text: "You squeeze through the crevice...", from: 22 },
    { id: 49106, tile: [2965, 6427, 2], to: [2959, 6428, 2], ticks: 2, text: "You squeeze through the crevice...", from: 30, cleared: true },
  ];
  // Jhallan's defence (1703, ticks 9928-10128): the freeze cues, the four copies and the end, from its start.
  const DEFENCE_FREEZES = [19, 50, 62, 87, 124, 148, 189];
  const DEFENCE_COPIES_AT = 106;
  const DEFENCE_ENDS_AT = 200;
  const DEFENCE_TILE = [2975, 6362];
  const DEFENCE_COPY_TILES = [[2971, 6362], [2979, 6362], [2975, 6366], [2975, 6358]];
/** The frozen ending (1703 ticks 10128-10143, from its fade): the cutscene copy in source tiles. */
const FROZEN_ENDING = {
  startTicks: 2, cameraTicks: 3, fadeInTicks: 4, walkTicks: 4, projectileTicks: 5, spotanimTicks: 8,
  stateTicks: 13, restoreTicks: 15,
  playerTile: [2985, 6358], frozenTile: [2977, 6368], frozenEnd: [2978, 6364],
  projectileFrom: [2978, 6371], cameraMove: [2985, 6362, 470], cameraLook: [2976, 6365, 370],
  rates: { rate: 232, rate2: 100 }, projectile: 368, spotanim: 2378,
};
  const JHALLAN_HP = 1500;
  const JHALLAN_LINES = ["There you are!", "You won't escape me!", "Did you think I wouldn't find you?", "Going somewhere?"];
  const defences = new WeakMap();
  /** Players whose frozen ending is playing: its record is deleted at the ending's second tick,
   * eleven ticks before the quest step moves, so the per-tick process must not start it again. */
  const endings = new WeakSet();
  const rationCrates = new WeakMap();

  api.persistAttribute?.(PROGRESS);
  api.persistAttribute?.(COMPLETE);
  api.persistAttribute?.(GEAR_RETURNED);
  api.persistAttribute?.(FIREWORKS);
  api.persistAttribute?.(DEFENCE_START);
  api.persistAttribute?.(CLUES_READ);
  api.persistAttribute?.("desert-treasure-ii:sucellus-prison-ruby-chests");
  api.persistAttribute?.("desert-treasure-ii:sucellus-prison-library-books");
  api.persistAttribute?.(CREVICE_CLEARED);
  api.persistAttribute?.(SLIDER_INSPECTED);

  const state = (player) => Number(player?.getAttribute(PROGRESS)) || 0;
  const setState = (player, value) => {
    player.setAttribute(PROGRESS, value);
    api.emitCustomEvent("dt2:sucellus-prison-journal", { player, lines: journal(value) });
    api.emitCustomEvent("dt2:sucellus-progress", { player });
  };
  const advance = (player, from, to) => { if (state(player) === from) setState(player, to); };
  const has = (player, id) => player.getInventory().getAmount(id) > 0;
  const atArea = (player, area) => Boolean(area && player.getAttribute(AREA) === area && player.getPrivateArea?.() === area);
  const areaLocation = (area, x, y, z) => area.tile(x - 2872, y - 6336, z);
  const worldTile = (player, area) => {
    const p = player.getLocation();
    return [p.getX() - area.getBaseX() + 2872, p.getY() - area.getBaseY() + 6336, p.getZ?.() ?? p.z ?? 0];
  };
  const eventTile = (event, area) => {
    const p = event.location ?? event.object?.getLocation?.();
    if (!p) return null;
    const x = Number(p.getX?.() ?? p.x);
    const y = Number(p.getY?.() ?? p.y);
    const z = Number(p.getZ?.() ?? p.z ?? 0);
    return [x - area.getBaseX() + 2872, y - area.getBaseY() + 6336, z];
  };
  const isTile = (tile, expected) => tile && tile[0] === expected[0] && tile[1] === expected[1] && tile[2] === expected[2];
  const journal = (value) => {
    if (value < 24) return ["Open the padlocked prison gate with the lockpick."];
    if (value < 26) return ["Search the altar room and solve the sapphire chest lock."];
    if (value < 30) return ["Use the sapphire key to reach the north-west chest and solve its lock."];
    if (value < 36) return ["Clear the crevice, enter the beds room and solve the ruby chest lock."];
    if (value < 40) return ["Use the ruby key on the western gate and solve the diamond chest lock."];
    if (value < 46) return ["Talk to the Assassin about the diamond key."];
    if (value < 50) return ["Open the nearby equipment chest to recover your belongings."];
    if (value < 52) return ["Talk to the Assassin again after reclaiming your equipment."];
    if (value < 54) return ["Search the firecracker pack in the refugee camp and prepare for Jhallan."];
    if (value < 56) return ["Survive Jhallan's attack until the Assassin arrives."];
    if (value < 58) return ["Speak to the Assassin after Jhallan is frozen."];
    return ["Enter the asylum through the northern gate."];
  };

  function objectId(event) {
    return event.definition?.id ?? api.core.ObjectDefinition?.forPlayer?.(event.objectId, event.player)?.id ?? event.objectId;
  }

  /** A gate of the player's own copied prison, crossed once (Ghorrock module). */
  function crossGate(event) {
    const { object, player } = event;
    const area = player?.getAttribute(AREA);
    const objectArea = object?.getPrivateArea?.();
    // A copied cache loc in a TemplatedInstanceArea can have no owner field;
    // the interaction itself is already scoped to the player's private area.
    if (!object || !atArea(player, area) || (objectArea && objectArea !== area)) return false;
    passGate(player, area, object);
    return true;
  }

  /** "You squeeze through the crevice...": sound 2489, a fade, and the far side with anim 2595 and sound 2490. */
  function squeeze(player, area, crevice) {
    player.sendMessage(crevice.text);
    sound(player, SQUEEZE.start, 17);
    fadeMove(player, crevice.ticks, () => {
      player.moveTo(areaLocation(area, ...crevice.to));
      player.performAnimation?.(new api.core.Animation(SQUEEZE.anim));
      sound(player, SQUEEZE.land);
    }, 0, FADE_CYCLES, PRISON_FADE_OPACITY);
  }

  /** "Squeeze through the crevice?" (Yes./No.) at the cleared blockage. */
  function confirmBlockageSqueeze(player, area) {
    confirm(player, "Squeeze through the crevice?", () => squeeze(player, area,
      { to: [2966, 6428, 2], ticks: 2, text: "You squeeze through the crevice..." }));
  }

  function pickPadlock(player, event) {
    openLock(player, "padlock", () => {
      if (state(player) >= 24) return;
      player.sendMessage("You manage to pick the lock on the gate.");
      player.getInventory().deleteNumber(LOCKPICK, 1);
      setState(player, 24);
      crossGate(event);
    });
  }

  /** Room for one more of `itemId` (`adds` never reports a failure). */
  function hasRoom(player, itemId) {
    const inventory = player.getInventory();
    if (typeof inventory.getAddableAmount === "function") return inventory.getAddableAmount(new api.core.Item(itemId, 1)) >= 1;
    return (inventory.getFreeSlots?.() ?? 1) > 0;
  }
  function roomForKey(player, chest) {
    if (hasRoom(player, KEYS[chest.key])) return true;
    player.sendMessage("You need an empty inventory slot to take the key.");
    return false;
  }

  /**
   * The key chests (1703): sounds 2419 x2 and 52, then the key's objectbox with sound 51. The key and
   * the step are given together, so a logout before the box can't lose the key; only the box waits,
   * with the chest shown open (Ghorrock showOpenChest).
   */
  function openCodeChest(player, chest, object) {
    if (!roomForKey(player, chest)) return;
    openLock(player, chest.key, () => {
      if (state(player) !== chest.from || !roomForKey(player, chest)) return;
      sound(player, 52, 10);
      player.getInventory().adds(KEYS[chest.key], 1);
      setState(player, chest.to);
      const there = staying(player);
      later(player, 1, () => {
        if (!there()) return;
        showOpenChest(object, player.getAttribute(AREA));
        sound(player, 51, 45);
        objectbox(player, KEYS[chest.key], `You unlock the chest and find ${chest.article} ${chest.key} key inside.`);
        if (chest.key === "ruby") spawnAssassin(player, player.getAttribute(AREA));
      });
    });
  }

  function spawnAssassin(player, area) {
    if (!area) return null;
    const progress = state(player);
    const frozenScene = progress >= 56;
    const id = frozenScene ? ASSASSIN_FROZEN_SCENE : N.ASSASSIN_7;
    // 1703: in the diamond cell from the ruby key (186380), beside frozen Jhallan after the defence (204086).
    const [x, y] = frozenScene ? [2978, 6371] : [2903, 6376];
    const target = areaLocation(area, x, y, 2);
    const current = player.getAttribute(ASSASSIN);
    if (current && area.entities.includes(current) && current.getId?.() === id) {
      current.moveTo(target);
      return current;
    }
    if (current) removeOwnedNpc(area, current);
    // The parent quest places the Assassin as the cell escape cutscene ends.
    // Reuse that owner-visible NPC rather than layering a second one.
    const existing = area.entities.find(npc => npc.getId?.() === id);
    if (existing) {
      existing.moveTo(target);
      player.setAttribute(ASSASSIN, existing);
      return existing;
    }
    const npc = api.core.NPC.create(id, target);
    npc.setOwner?.(player);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    player.setAttribute(ASSASSIN, npc);
    return npc;
  }

  function removeOwnedNpc(area, npc) {
    if (!npc) return;
    const add = api.core.World.getAddNPCQueue();
    for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
    if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
    area.remove?.(npc);
  }

  function spawnJhallan(area, player, id, x, y, hitpoints) {
    const npc = api.core.NPC.create(id, areaLocation(area, x, y, 2));
    if (hitpoints) {
      npc.setMaxHitpoints?.(hitpoints);
      npc.setHitpoints?.(hitpoints);
    }
    npc.setOwner?.(player);
    npc.setOwnerOnly?.(true);
    npc.setScriptedMovement?.(false);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    return npc;
  }

  function isPrisonSafeRoom(x, y, z) {
    return z === 2 && SAFE_ROOMS.some(([minX, maxX, minY, maxY]) =>
      x >= minX && x <= maxX && y >= minY && y <= maxY);
  }

  function clearPursuer(player, area) {
    removeOwnedNpc(area, player.getAttribute(PURSUER));
    player.setAttribute(PURSUER, null);
  }

  /** "Jhallan teleports away." with anim 9890 and spotanim 2387 (1703, 188157, 188997). */
  function teleportPursuerAway(player, area) {
    const npc = player.getAttribute(PURSUER);
    if (!npc) return;
    player.sendMessage("Jhallan teleports away.");
    npc.performAnimation?.(new api.core.Animation(9890));
    npc.performGraphic?.(new api.core.Graphic(2387));
    player.setAttribute(PURSUER, null);
    later(player, 1, () => removeOwnedNpc(area, npc));
  }

  /**
   * Jhallan hunts the player from the ruby gate (38) until the diamond gate's conversation (46),
   * outside the prison's enclosed rooms (1703, 187666-188997).
   */
  function processJhallanPursuit(player, area, progress, x, y, z) {
    const current = player.getAttribute(PURSUER);
    if (progress < 38 || progress >= 46) {
      if (current) teleportPursuerAway(player, area);
      player.setAttribute(PURSUER_DISMISSED, false);
      return;
    }
    if (isPrisonSafeRoom(x, y, z)) {
      if (current) teleportPursuerAway(player, area);
      player.setAttribute(PURSUER_DISMISSED, false);
      return;
    }
    if (current && area.entities.includes(current) && (current.getHitpoints?.() ?? 1) > 0) return;
    if (current) {
      clearPursuer(player, area);
      player.setAttribute(PURSUER_DISMISSED, true);
    }
    if (player.getAttribute(PURSUER_DISMISSED)) return;
    const appearances = Number(player.getAttribute(PURSUER_APPEARANCES)) || 0;
    const npc = spawnJhallan(area, player, N.JHALLAN_3, x - 4, y - 1, JHALLAN_HP);
    player.setAttribute(PURSUER, npc);
    player.setAttribute(PURSUER_APPEARANCES, appearances + 1);
    // Anim 9889, spotanim 2387, the overhead and sound 6767 (1703, 187666-187675).
    npc.performAnimation?.(new api.core.Animation(9889));
    npc.performGraphic?.(new api.core.Graphic(2387));
    npc.forceChat?.(appearances < 2 ? JHALLAN_LINES[appearances] : JHALLAN_LINES[Math.floor(Math.random() * JHALLAN_LINES.length)]);
    sound(player, 6767);
    npc.getCombat?.().attack?.(player);
  }

  /** Whether a death here is Jhallan's catch, and not a death. */
  function wakesInPrison(player) {
    if (!player?.getAttribute(ESCAPED) || !atArea(player, player.getAttribute(AREA))) return false;
    const progress = state(player);
    return progress >= 38 && progress < 58;
  }

  /** The Items Kept on Death screen: a safe area. */
  function deathNotice(notice) {
    if (wakesInPrison(notice.player)) notice.safe = true;
  }

  function handlePrisonBeforeDeath(event) {
    const player = event?.player;
    if (!wakesInPrison(player)) return;
    const area = player.getAttribute(AREA);
    const progress = state(player);
    // Wiki: Jhallan's victim wakes in the emerald-key room, retaining prison progress.
    event.preventDeath = true;
    clearPursuer(player, area);
    endDefence(player, area);
    player.setAttribute(PURSUER_DISMISSED, false);
    if (progress === 54) {
      player.setAttribute(DEFENCE_START, null);
      player.setAttribute(FIREWORKS, false);
      setState(player, 52);
    }
    player.getCombat()?.getHitQueue?.().clear?.();
    player.getCombat()?.reset?.();
    player.getMovementQueue?.().reset?.();
    player.setHitpoints(player.getSkillManager().getMaxLevel(api.core.Skill.HITPOINTS));
    player.moveTo(areaLocation(area, 2907, 6444, 2));
  }

  function handlePrisonAssassinInteraction(event) {
    const { player, npcId } = event;
    const progress = state(player);
    if (!player?.getAttribute(ESCAPED) || !ASSASSIN_IDS.includes(npcId)) return false;
    // From 58 the Assassin waits in the west room, and talkSucellusWestAssassin has him.
    if (progress >= 58) return false;
    const area = player.getAttribute(AREA);
    if (!atArea(player, area)) return false;
    event.handled = true;
    if (progress <= 22) {
      // Still outside the cell: the talk that ends with his lockpick and his leaving hasn't been heard out.
      startTranscript(api, player, npcId, PAGE, "duke-sucellus-of-the-sixth-legion-escaping-the-prison-cell");
    } else if (progress >= 50 && progress < 52) {
      startTranscript(api, player, npcId, PAGE, "duke-sucellus-of-the-sixth-legion-talking-to-the-assassin-after-getting-your-items-back");
    } else if (progress >= 56 && progress < 58) {
      startTranscript(api, player, npcId, PAGE, "duke-sucellus-of-the-sixth-legion-talking-to-the-assassin-after-jhallan-is-frozen");
    } else {
      startTranscript(api, player, npcId, PAGE, "duke-sucellus-of-the-sixth-legion-talking-to-the-assassin-again-before-getting-your-items-back");
    }
    return true;
  }

  /** The Assassin vanishing (1703, 175696-175722, 204532-204580): anim 9854, sound 6646, spotanim 86, sound 1930, anim 9960. */
  function assassinDeparts(player, npc) {
    npc?.performAnimation?.(new api.core.Animation(9854));
    sound(player, 6646);
    const at = npc?.getLocation?.();
    if (at) player.getPacketSender().sendGraphic?.(api.core.Graphic.delayed?.(86, 10) ?? new api.core.Graphic(86), at);
    sound(player, 1930, 10);
    npc?.performAnimation?.(new api.core.Animation(9960));
  }

  function handlePrisonDialogueAction(event) {
    const { player, stepId, npcId } = event;
    const area = player?.getAttribute(AREA);
    if (!player?.getAttribute(ESCAPED) || !atArea(player, area) || !ASSASSIN_IDS.includes(npcId)) return false;
    // "The assassin collects his sword and departs." (1703, 191925-191987, ticks 9793-9797): the
    // mesbox opens without its continue as the fade starts; the Assassin goes and 52 is set three
    // ticks in; the fade lifts a tick later and the box is sent again with its continue.
    if (stepId === "FyTltG" && state(player) === 50) {
      event.box = { statement: true, holdTicks: ASSASSIN_EXIT.fadeIn };
      const there = onTheWay(player), screen = blackout(player, 0, FADE_CYCLES, PRISON_FADE_OPACITY);
      later(player, ASSASSIN_EXIT.leave, () => {
        removeOwnedNpc(area, player.getAttribute(ASSASSIN));
        player.setAttribute(ASSASSIN, null);
        advance(player, 50, 52);
      });
      later(player, ASSASSIN_EXIT.fadeIn, () => screen.lift(there()));
      return true;
    }
    if (stepId === "IME-83" && state(player) === 56) {
      const npc = player.getAttribute(ASSASSIN);
      assassinDeparts(player, npc);
      setState(player, 58);
      player.setAttribute(COMPLETE, true);
      api.emitCustomEvent("dt2:sucellus-prison-complete", { player });
      later(player, 2, () => removeOwnedNpc(area, npc));
      player.setAttribute(ASSASSIN, null);
      return true;
    }
    return false;
  }

  function handlePrisonObject(event) {
    const { player } = event;
    const area = player?.getAttribute(AREA);
    if (!player?.getAttribute(ESCAPED) || !atArea(player, area)) return false;
    const progress = state(player);
    const tile = eventTile(event, area);
    const id = objectId(event);
    const option = String(event.option ?? "").toLowerCase();
    const onTile = (key) => isTile(tile, TILES[key]);
    const key2 = tile ? `${tile[0]},${tile[1]}` : "";

    if (id === RATION_CRATE_ID && option === "search" && progress >= 22 && progress < 50 && tile?.[2] === 2) {
      event.handled = true;
      const inventory = player.getInventory();
      if (inventory.getAmount(I.RATIONS) >= RATION_LIMIT) return player.sendMessage("You cannot carry more than twelve rations.");
      const key = tile.join(",");
      const crates = rationCrates.get(player) ?? new Map();
      const now = api.core.World.getProcessCycle();
      if ((crates.get(key) ?? -1) > now) return player.sendMessage("The crate is empty for now.");
      if (inventory.getFreeSlots?.() === 0 || !inventory.adds(I.RATIONS, 1)) return player.sendMessage("You need space for the rations.");
      // shortcut: Wiki confirms replenishing crates but not their cadence; calibrate against a capture.
      crates.set(key, now + 100);
      rationCrates.set(player, crates);
      player.sendMessage("You take some rations from the crate.");
      return true;
    }

    // The padlocked gate: lock_tumbler (811), live's only way through (1703, 177167-177501).
    if (id === 49120 && onTile("padlock")) {
      event.handled = true;
      if (progress >= 24) return crossGate(event);
      if (progress < 22 || !has(player, LOCKPICK)) return false;
      pickPadlock(player, event);
      return true;
    }

    // Plain prison gates, the other cell doors and the asylum's Dragonstone gate open for a crossing.
    const asylumGate = id === 49130 && isTile(tile, [2974, 6435, 2]);
    if ((id === 49118 || id === 49120 || asylumGate) && option === "open") {
      event.handled = true;
      crossGate(event);
      const milestone = PLAIN_GATE_MILESTONES[key2];
      if (id === 49118 && milestone && tile[2] === 2) advance(player, ...milestone);
      return true;
    }

    const gate = KEY_GATES[id];
    if (gate && gate.tiles.some(([x, y]) => x === tile?.[0] && y === tile?.[1] && tile?.[2] === 2)) {
      // The diamond gate first plays the Assassin's questions (1703, 189537-190703).
      if (id === 49128 && progress >= 40 && progress < 46 && has(player, KEYS.diamond)) {
        event.handled = true;
        if (player.getAttribute(PURSUER)) teleportPursuerAway(player, area);
        startTranscript(api, player, N.ASSASSIN_7, PAGE, "duke-sucellus-of-the-sixth-legion-talking-to-the-assassin-after-getting-the-diamond-key");
        return true;
      }
      if (!has(player, KEYS[gate.key])) {
        // The gear chest (50) takes the keys; after it the gates open with sound 71 alone (1703 [9779], [10166], [10197], [10222]).
        if (progress < 50) return false;
        event.handled = true;
        crossGate(event);
        return true;
      }
      event.handled = true;
      // "You use the sapphire key to unlock the gate.", sounds 2419 and 71; the key is kept (1703, 180571).
      player.sendMessage(`You use the ${gate.key} key to unlock the gate.`);
      sound(player, 2419);
      crossGate(event);
      const milestone = gate.milestones[key2];
      if (milestone) advance(player, ...milestone);
      return true;
    }

    const chest = CODE_CHESTS[tile?.join(",")];
    // A key lost after its chest (dropped, destroyed) is still in the chest until the gear chest (50)
    // takes the keys back; ours, as live's loss isn't captured.
    if (chest && progress > chest.from && progress < 50 && !has(player, KEYS[chest.key])) {
      event.handled = true;
      if (!roomForKey(player, chest)) return true;
      player.getInventory().adds(KEYS[chest.key], 1);
      objectbox(player, KEYS[chest.key], `You unlock the chest and find ${chest.article} ${chest.key} key inside.`);
      return true;
    }
    if (chest && progress === chest.from && !has(player, KEYS[chest.key])) {
      event.handled = true;
      if (chest.note) {
        api.sendMultiChatboxPrompt(player, chest.note, "Attempt to open the chest.", () => openCodeChest(player, chest, event.object), "Do nothing.", () => {});
      } else openCodeChest(player, chest, event.object);
      return true;
    }

    if (onTile("altar") && option === "search" && progress === 24) {
      event.handled = true;
      player.sendMessage("You search the altar and find a warning note about the prison's locks.");
      if (!has(player, I.WARNING_LETTER)) player.getInventory().adds(I.WARNING_LETTER, 1);
      return;
    }

    const objectName = String(event.definition?.name ?? "").toLowerCase();
    if (objectName.includes("crate") && progress === 28 && tile?.[0] === 2912 && tile?.[1] === 6450) {
      if (!has(player, I.REQUISITION_NOTE)) {
        event.handled = true;
        player.getInventory().adds(I.REQUISITION_NOTE, 1);
        player.getInventory().adds(I.GRID_NOTE, 1);
        player.sendMessage("You find a requisition note among the prison records.");
        return;
      }
    }

    if (progress === 34 && objectName.includes("chest")) {
      const chestIndex = RUBY_CLUE_CHESTS.findIndex(([x, y]) => x === tile?.[0] && y === tile?.[1]);
      if (chestIndex >= 0) {
        event.handled = true;
        const bit = 1 << chestIndex;
        const opened = Number(player.getAttribute("desert-treasure-ii:sucellus-prison-ruby-chests")) || 0;
        player.setAttribute("desert-treasure-ii:sucellus-prison-ruby-chests", opened | bit);
        player.sendMessage(`This chest is marked with the name ${RUBY_NAMES[chestIndex]}.`);
        return;
      }
    }

    if (progress === 34 && objectName.includes("crate") && tile?.[0] >= 2967 && tile?.[0] <= 2971 && tile?.[1] >= 6414 && tile?.[1] <= 6418) {
      event.handled = true;
      if (!has(player, I.CODE_CONVERTER)) player.getInventory().adds(I.CODE_CONVERTER, 1);
      if (!has(player, I.MAGIC_LANTERN)) player.getInventory().adds(I.MAGIC_LANTERN, 1);
      player.sendMessage("You take the code converter and magic lantern from the crate.");
      return;
    }

    if (progress >= 36 && progress < 40 && objectName.includes("bed") && tile?.[0] === 2889 && tile?.[1] === 6373) {
      event.handled = true;
      if (!has(player, I.LIBRARY_NOTE)) player.getInventory().adds(I.LIBRARY_NOTE, 1);
      if (!has(player, I.STRANGE_SLIDER)) player.getInventory().adds(I.STRANGE_SLIDER, 1);
      player.sendMessage("You find a library note and a strange slider beneath the bed.");
      return;
    }

    if ((objectName.includes("bookcase") || objectName === "books") && progress >= 36 && progress < 40) {
      const shelfIndex = LIBRARY_SHELVES.findIndex(([x, y]) => x === tile?.[0] && y === tile?.[1]);
      if (shelfIndex >= 0) {
        event.handled = true;
        const mask = Number(player.getAttribute("desert-treasure-ii:sucellus-prison-library-books")) || 0;
        player.setAttribute("desert-treasure-ii:sucellus-prison-library-books", mask | (1 << shelfIndex));
        player.sendMessage(`You find Duke Quirinius's book ${LIBRARY_BOOKS[shelfIndex]}.`);
        return;
      }
    }

    // Multiloc 49517: Unblock until 15178 is set, then Enter (1703, 185536-185722). Continuing the
    // unblock's mesbox goes straight to the squeeze prompt (1703, 9483 -> 9486).
    if (onTile("blockage") && option === "unblock" && progress >= 30 && !player.getAttribute(CREVICE_CLEARED)) {
      event.handled = true;
      player.setAttribute(CREVICE_CLEARED, true);
      player.getPacketSender().sendVarbit(BLOCKAGE_VARBIT, 1);
      sound(player, 1470);
      mesbox(player, "You remove the ice blocking the crevice, opening the way to the<br>other side.",
        () => confirmBlockageSqueeze(player, area));
      return true;
    }
    if (onTile("blockage") && option === "enter" && player.getAttribute(CREVICE_CLEARED)) {
      event.handled = true;
      confirmBlockageSqueeze(player, area);
      return true;
    }

    // 1703: the gear chest, 49115 (191208-191394).
    if (onTile("gear") && progress === 48) {
      event.handled = true;
      if (!player.getAttribute(GEAR_RETURNED)) {
        const request = { player, restored: false };
        api.emitCustomEvent("dt2:sucellus-prison-return-stash", request);
        if (request.restored !== true) return;
        player.setAttribute(GEAR_RETURNED, true);
      }
      sound(player, 52, 10);
      player.getPacketSender().sendVarbit(GEAR_VARBIT, 1);
      setState(player, 50);
      showOpenChest(event.object, area);
      sound(player, 51, 45);
      sound(player, 2582);
      mesbox(player, "You find your items in the chest.");
      return;
    }

    // The firecracker pack, 49515 (1703, 193701-193872).
    if (onTile("fireworks") && progress === 52) {
      event.handled = true;
      doubleObjectbox(player, I.TINDERBOX, I.STRANGE_OBJECT,
        "The assassin has left everything you could ever need to<br>make a significant amount of noise.",
        () => confirm(player, "Light the firecrackers?", () => lightFirecrackers(player, area)));
      return;
    }

    const crevice = CREVICES.find(entry => entry.id === id && isTile(tile, entry.tile));
    if (crevice && option === "enter" && progress >= crevice.from && (!crevice.cleared || player.getAttribute(CREVICE_CLEARED))) {
      event.handled = true;
      squeeze(player, area, crevice);
      return true;
    }

    if (id === 49100 && isTile(tile, TILES.asylum) && option === "climb") {
      if (progress < 58 || !player.getAttribute(COMPLETE)) return false;
      event.handled = true;
      climbToAsylum(player, area);
      return true;
    }
  }

  /**
   * Stairs 49100: a fade from the prison's 200, 3039,6417 in the asylum three ticks later with 60,
   * and the fade lifting to the asylum's 255 two ticks after that (1703, 205747-205857, 10228-10233).
   */
  function climbToAsylum(player, area) {
    const screen = blackout(player, 0, FADE_CYCLES, PRISON_FADE_OPACITY);
    let there = onTheWay(player);
    later(player, 3, () => {
      if (!there()) return;
      player.moveTo(areaLocation(area, 3039, 6417, 0));
      there = onTheWay(player); // asked anew: the stairs' own move is not the player leaving
      advance(player, 58, 60);
    });
    later(player, 5, () => screen.lift(there(), 255));
  }

  function handlePrisonStairs(request) {
    const { player, object } = request ?? {};
    const area = player?.getAttribute(AREA);
    if (!player?.getAttribute(ESCAPED) || !atArea(player, area)
      || state(player) < 58 || !player.getAttribute(COMPLETE)) return false;
    const id = request.objectId ?? objectId({ objectId: object?.getId?.(), player });
    const tile = eventTile({ object }, area);
    if (id !== 49100 || !isTile(tile, TILES.asylum)) return false;
    request.handled = true;
    climbToAsylum(player, area);
    return true;
  }

  /** Sounds 2598, 2396 and 2384 under a fade; Jhallan arrives on the far side (1703, 193775-194061). */
  function lightFirecrackers(player, area) {
    if (state(player) !== 52 || player.getAttribute(FIREWORKS)) return;
    clearPursuer(player, area);
    player.setAttribute(PURSUER_DISMISSED, false);
    player.setAttribute(FIREWORKS, true);
    player.setAttribute(DEFENCE_START, null);
    sound(player, 2598, 15);
    sound(player, 2396, 110);
    sound(player, 2384, 135);
    const there = onTheWay(player), screen = blackout(player, 0, FADE_CYCLES, PRISON_FADE_OPACITY);
    later(player, 2, () => {
      setState(player, 54);
      startDefence(player, area);
      screen.lift(there());
    });
  }

  function startDefence(player, area) {
    if (!atArea(player, area)) return; // left since the click: they are lit again on the way back (`handleResume`)
    // 1703: Jhallan 12354, attackable, his 1,500 hitpoints on the boss bar (6099/6100, 12401), spotanim 2387.
    const jhallan = spawnJhallan(area, player, N.JHALLAN_4, ...DEFENCE_TILE, JHALLAN_HP);
    jhallan.setHitpointsLocked?.(true);
    jhallan.performGraphic?.(new api.core.Graphic(2387));
    jhallan.forceChat?.("I have you now!");
    const sender = player.getPacketSender();
    sender.sendVarbit(6099, JHALLAN_HP);
    sender.sendVarbit(6100, JHALLAN_HP);
    sender.sendVarbit(12401, 1);
    defences.set(player, { copies: [], copiesSpawned: false, freezes: 0, ending: false });
    player.setAttribute(JHALLAN, jhallan);
  }

  function endDefence(player, area) {
    const defence = defences.get(player);
    removeOwnedNpc(area, player.getAttribute(JHALLAN));
    for (const copy of defence?.copies ?? []) removeOwnedNpc(area, copy);
    defences.delete(player);
    player.setAttribute(JHALLAN, null);
    player.getPacketSender().sendVarbit(12401, 0);
  }

  /** Jhallan and his bar go with a player who leaves the prison; the firecrackers can be lit again on the way back. */
  function handleLeave({ player, area }) {
    if (defences.has(player)) endDefence(player, area);
  }

  /** "<col=e00a19>You have been frozen!</col>" (1703): anim 9888 and spotanim 2302 on Jhallan, sound 6656, spotanim 369. */
  function defenceFreeze(player, jhallan) {
    jhallan?.performAnimation?.(new api.core.Animation(9888));
    jhallan?.performGraphic?.(new api.core.Graphic(2302));
    sound(player, 6656);
    player.sendMessage("<col=e00a19>You have been frozen!</col>");
    player.performGraphic?.(new api.core.Graphic(369));
    player.getTimers?.()?.registers?.(api.core.TimerKey?.FREEZE, 5);
  }

  /**
   * The Assassin freezes Jhallan (1703 ticks 10128-10143): a fade to the prison's 200 and the boss
   * HUD off, then the cutscene copy with the camera at 2985,6362/2976,6365, Jhallan (12355) walking
   * south to 2978,6364 under projectile 368 from 2978,6371, spotanim 2378, 56 with the fade out at
   * +13, and at +15 the interface and camera back with the player at 2978,6370 beside the Assassin.
   * A death or teleport out stops it where the player is: the interface, camera and movement are
   * given back and no later step moves them or sets 56.
   */
  function playFrozenEnding(player, area) {
    const sender = player.getPacketSender();
    sender.sendVarbit?.(6099, 0);
    sender.sendVarbit?.(6100, 0);
    sender.sendVarbit?.(12401, 0);
    let screen = sceneLayers(player, fadeOut(player, 0, FADE_CYCLES, PRISON_FADE_OPACITY));
    const reopen = () => fadeIn(player, 0, FADE_CYCLES, PRISON_FADE_OPACITY);
    // The prison's own dusk (97) is this scene's family: if it retook the slot after somebody else's layer came and went
    // over the black, the scene's fade still opens the screen; over somebody else's layer it does not (as at the state tick).
    const liftOwnFade = () => {
      const mountedLayer = sender.getSubInterfaceAt?.((161 << 16) | 1);
      if (mountedLayer && mountedLayer !== screen.black() && mountedLayer.groupId === 97) sender.closeSubInterfaceMount?.(mountedLayer);
      screen.lift(reopen);
    };
    endings.add(player);
    let frozen = null;
    let interfaceOn = false;
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      endings.delete(player);
      if (frozen) removeOwnedNpc(area, frozen);
      frozen = null;
      if (interfaceOn) {
        setCutsceneInterface(player, false);
        sender.sendCameraReset?.();
      }
      player.getMovementQueue?.().setBlockMovement?.(false);
    };
    let still = onTheWay(player);
    const stillPlaying = () => {
      if (still() && atArea(player, area) && !died(player) && (state(player) === 54 || state(player) === 56)) return true;
      cleanup();
      screen.lift(reopen, false);
      return false;
    };
    const tileX = (tile) => tile.getX?.() ?? tile.x;
    const tileY = (tile) => tile.getY?.() ?? tile.y;
    later(player, FROZEN_ENDING.startTicks, () => {
      if (!stillPlaying()) return;
      endDefence(player, area);
      setCutsceneInterface(player, true);
      interfaceOn = true;
      player.getMovementQueue?.().reset?.();
      player.getMovementQueue?.().setBlockMovement?.(true);
      player.getCombat?.()?.reset?.();
      player.moveTo(areaLocation(area, ...FROZEN_ENDING.playerTile, 2));
      still = onTheWay(player); // asked anew: the scene's own move (serial) is not the player leaving
      player.setPositionToFace?.(areaLocation(area, FROZEN_ENDING.playerTile[0], FROZEN_ENDING.playerTile[1] - 1, 2));
      frozen = spawnJhallan(area, player, N.JHALLAN_5, ...FROZEN_ENDING.frozenTile);
      frozen.setScriptedMovement?.(true);
      frozen.setPositionToFace?.(areaLocation(area, FROZEN_ENDING.frozenTile[0], 6348, 2));
    });
    later(player, FROZEN_ENDING.cameraTicks, () => {
      if (!stillPlaying()) return;
      const move = areaLocation(area, FROZEN_ENDING.cameraMove[0], FROZEN_ENDING.cameraMove[1], 2);
      const look = areaLocation(area, FROZEN_ENDING.cameraLook[0], FROZEN_ENDING.cameraLook[1], 2);
      sender.sendCameraMoveTo?.(tileX(move), tileY(move), FROZEN_ENDING.cameraMove[2], FROZEN_ENDING.rates);
      sender.sendCameraLookAt?.(tileX(look), tileY(look), FROZEN_ENDING.cameraLook[2], FROZEN_ENDING.rates);
    });
    later(player, FROZEN_ENDING.fadeInTicks, () => {
      if (!stillPlaying()) return;
      liftOwnFade();
    });
    later(player, FROZEN_ENDING.walkTicks, () => {
      if (!stillPlaying()) return;
      frozen?.getMovementQueue?.().addCheckpoint?.(areaLocation(area, ...FROZEN_ENDING.frozenEnd, 2));
    });
    later(player, FROZEN_ENDING.projectileTicks, () => {
      if (!stillPlaying()) return;
      const target = frozen?.getLocation?.() ?? areaLocation(area, ...FROZEN_ENDING.frozenEnd, 2);
      sender.sendProjectile?.(areaLocation(area, ...FROZEN_ENDING.projectileFrom, 2), target, 0, 60, FROZEN_ENDING.projectile, 40, 20, null, 30, 16, 64, null);
      sound(player, 171);
    });
    later(player, FROZEN_ENDING.spotanimTicks, () => {
      if (!stillPlaying()) return;
      frozen?.performGraphic?.(new api.core.Graphic(FROZEN_ENDING.spotanim));
      sound(player, 168, 10);
    });
    later(player, FROZEN_ENDING.stateTicks, () => {
      if (!stillPlaying() || state(player) !== 54) return;
      setState(player, 56);
      // Over the prison's own dusk (97) or an open screen the fade takes the slot; over somebody else's layer it does not.
      const mountedLayer = sender.getSubInterfaceAt?.((161 << 16) | 1);
      if (!mountedLayer || mountedLayer === screen.black() || mountedLayer.groupId === 97) {
        screen = sceneLayers(player, fadeOut(player, 0, FADE_CYCLES, PRISON_FADE_OPACITY));
      }
    });
    later(player, FROZEN_ENDING.restoreTicks, () => {
      const [x, y] = worldTile(player, area);
      const atCutsceneTile = x === FROZEN_ENDING.playerTile[0] && y === FROZEN_ENDING.playerTile[1];
      if (!stillPlaying()) {
        if (state(player) === 56 && atArea(player, area)) spawnAssassin(player, area);
        return;
      }
      if (!atCutsceneTile) {
        cleanup();
        screen.lift(reopen, false);
        if (state(player) === 56) spawnAssassin(player, area);
        return;
      }
      cleanup();
      player.moveTo(areaLocation(area, 2978, 6370, 2));
      still = onTheWay(player); // asked anew: the scene's own move is not the player leaving
      player.setPositionToFace?.(areaLocation(area, 2978, 6369, 2));
      spawnAssassin(player, area);
    });
    later(player, FROZEN_ENDING.restoreTicks + 2, () => { if (stillPlaying()) liftOwnFade(); });
  }

  function handleProcess(event) {
    const { player, area, cycle } = event ?? {};
    if (!player || !atArea(player, area)) return false;
    const progress = state(player);
    const [x, y, z] = worldTile(player, area);
    processJhallanPursuit(player, area, progress, x, y, z);
    if (progress !== 54) return false;
    if (endings.has(player)) return true; // the frozen ending is playing out its ticks
    const storedStart = player.getAttribute(DEFENCE_START);
    let started = Number(storedStart);
    if (storedStart == null || !Number.isFinite(started)) {
      if (player.getDialogueManager?.().isActive?.()) return false;
      started = cycle;
      player.setAttribute(DEFENCE_START, started);
      player.getAttribute(JHALLAN)?.getCombat?.().attack?.(player);
    }
    const jhallan = player.getAttribute(JHALLAN);
    const defence = defences.get(player) ?? { copies: [], copiesSpawned: false, freezes: 0, ending: false };
    defences.set(player, defence);
    const elapsed = cycle - started;
    while (defence.freezes < DEFENCE_FREEZES.length && elapsed >= DEFENCE_FREEZES[defence.freezes]) {
      defence.freezes++;
      defenceFreeze(player, jhallan);
    }
    // Four more copies of 12354 at 10034-10037, five in all (1703, 198111-198292).
    if (elapsed >= DEFENCE_COPIES_AT && !defence.copiesSpawned) {
      defence.copiesSpawned = true;
      for (const [copyX, copyY] of DEFENCE_COPY_TILES) {
        const copy = spawnJhallan(area, player, N.JHALLAN_4, copyX, copyY, JHALLAN_HP);
        copy.setHitpointsLocked?.(true);
        copy.performGraphic?.(new api.core.Graphic(2387));
        copy.getCombat?.().attack?.(player);
        defence.copies.push(copy);
      }
    }
    if (elapsed < DEFENCE_ENDS_AT || defence.ending) return true;
    // The Assassin freezes Jhallan (12355, projectile 368), and the player is left beside him (1703, 203731-204086).
    defence.ending = true;
    playFrozenEnding(player, area);
    return true;
  }

  function handleStart({ player, area }) {
    if (!player || !area || !player.getAttribute(ESCAPED) || !atArea(player, area)) return false;
    if (!Number.isFinite(Number(player.getAttribute(PROGRESS))) || !player.getAttribute(PROGRESS)) setState(player, 22);
    const cutsceneAssassin = area.entities.find((npc) => npc.getId?.() === N.ASSASSIN_7);
    if (cutsceneAssassin) removeOwnedNpc(area, cutsceneAssassin);
    return true;
  }
  function handleResume({ player, area }) {
    if (!player || !area || !player.getAttribute(ESCAPED) || !atArea(player, area)) return false;
    clearPursuer(player, area);
    player.setAttribute(PURSUER_DISMISSED, false);
    if (player.getAttribute(CREVICE_CLEARED)) player.getPacketSender().sendVarbit(BLOCKAGE_VARBIT, 1);
    if (player.getAttribute(GEAR_RETURNED)) player.getPacketSender().sendVarbit(GEAR_VARBIT, 1);
    if (state(player) === 54) {
      endDefence(player, area);
      player.setAttribute(DEFENCE_START, null);
      setState(player, 52);
    }
    // Lit at the click, 54 two ticks later: a logout or a server stop in between saves 52 with the firecrackers lit.
    if (state(player) === 52) player.setAttribute(FIREWORKS, false);
    for (const frozen of area.entities.filter((npc) => npc.getId?.() === N.JHALLAN_5)) removeOwnedNpc(area, frozen);
    const progress = state(player);
    if ((progress >= 36 && progress <= 50) || progress === 56) spawnAssassin(player, area);
    else {
      const cutsceneAssassin = area.entities.find((npc) => npc.getId?.() === N.ASSASSIN_7);
      if (cutsceneAssassin) removeOwnedNpc(area, cutsceneAssassin);
      player.setAttribute(ASSASSIN, null);
    }
    return true;
  }
  function allowPrisonFood(request) {
    if (request?.area !== "ghorrock-prison") return;
    const player = request.player;
    request.inside = Boolean(player && atArea(player, player.getAttribute(AREA)) && state(player) >= 22 && state(player) < 50);
  }
  function talkJhallan(event) {
    if (!event.player?.getAttribute(ESCAPED) || state(event.player) !== 54 || !atArea(event.player, event.player.getAttribute(AREA))) return false;
    event.handled = true;
    startTranscript(api, event.player, event.npcId, PAGE, "duke-sucellus-of-the-sixth-legion-getting-ambushed-by-jhallan");
    return true;
  }
  /**
   * The clues, as the cache and the Wiki have them: the two letters are long scrolls (625) with the
   * Wiki transcripts (Transcript:Warning letter, Transcript:Library note), as 1703 shows the
   * prisoner's letter; the rest open their own cache interfaces (morse_code_converter 826,
   * ghorrock_requisition_note 840, ghorrock_square_cipher 841, sliding_cipher 827), each
   * self-contained.
   */
  function readClue(event, itemId, bit, show) {
    if (!event.player?.getAttribute(ESCAPED) || !has(event.player, itemId)) return false;
    event.handled = true;
    event.player.setAttribute(CLUES_READ, (Number(event.player.getAttribute(CLUES_READ)) || 0) | bit);
    show(event.player);
    return true;
  }
  function openClueInterface(player, group) {
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(CLUE_MODAL_SCRIPT, [-1, -1]);
    sender.sendInterface(group);
  }
  function readWarningLetter(event) { return readClue(event, I.WARNING_LETTER, 1, (player) => openLongScroll(player, "", [WARNING_LETTER_TEXT])); }
  function readRequisitionNote(event) { return readClue(event, I.REQUISITION_NOTE, 2, (player) => openClueInterface(player, CLUE_INTERFACES.requisitionNote)); }
  function readGridNote(event) { return readClue(event, I.GRID_NOTE, 16, (player) => openClueInterface(player, CLUE_INTERFACES.gridNote)); }
  function readCodeConverter(event) { return readClue(event, I.CODE_CONVERTER, 4, (player) => openClueInterface(player, CLUE_INTERFACES.codeConverter)); }
  function readLibraryNote(event) { return readClue(event, I.LIBRARY_NOTE, 8, (player) => openLongScroll(player, "", [LIBRARY_NOTE_TEXT])); }
  function inspectStrangeSlider(event) {
    if (!event.player?.getAttribute(ESCAPED) || !has(event.player, I.STRANGE_SLIDER)) return false;
    event.handled = true;
    event.player.setAttribute(SLIDER_INSPECTED, true);
    openClueInterface(event.player, CLUE_INTERFACES.strangeSlider);
    return true;
  }
  function handleJournal(event) {
    const area = event?.player?.getAttribute(AREA);
    if (!event?.player?.getAttribute(ESCAPED) || !atArea(event.player, area)) return false;
    event.lines = journal(state(event.player));
    return true;
  }
  /** The diamond gate's conversation ends on this line, with 46 (1703, 190703). */
  function handlePrisonDialogueLine(event) {
    const area = event.player?.getAttribute(AREA);
    if (event.npcId !== N.ASSASSIN_7 || event.text !== "Now, once again, let's get this cell open."
      || !event.player?.getAttribute(ESCAPED) || !atArea(event.player, area) || state(event.player) !== 40) return false;
    event.after = () => advance(event.player, 40, 46);
    return true;
  }

  api.onCustomEvent("dt2:sucellus-prison-start", handleStart);
  api.onCustomEvent("dt2:sucellus-prison-resume", handleResume);
  api.onCustomEvent("dt2:sucellus-prison-process", handleProcess);
  api.onCustomEvent("dt2:sucellus-prison-leave", handleLeave);
  api.onCustomEvent("food:area", allowPrisonFood);
  api.onPlayerBeforeDeath(handlePrisonBeforeDeath);
  api.onCustomEvent("items-kept-on-death:notice", deathNotice);
  api.onNpcInteraction("Assassin", { "Talk-to": handlePrisonAssassinInteraction });
  api.onNpcInteraction("Jhallan", { "Talk-to": talkJhallan });
  api.onObjectInteraction(handlePrisonObject);
  api.onCustomEvent("ladders:climb", handlePrisonStairs);
  api.onCustomEvent("npc-dialogue:action", handlePrisonDialogueAction);
  api.onItemAction("Warning letter", { Read: readWarningLetter });
  api.onItemAction("Requisition note", { Read: readRequisitionNote });
  api.onItemAction("Grid note", { Read: readGridNote });
  api.onItemAction("Code converter", { Read: readCodeConverter });
  api.onItemAction("Library note", { Read: readLibraryNote });
  api.onItemAction("Strange slider", { Inspect: inspectStrangeSlider });
  api.onCustomEvent("dt2:sucellus-prison-journal", handleJournal);
  api.onCustomEvent("npc-dialogue:line", handlePrisonDialogueLine);
};
