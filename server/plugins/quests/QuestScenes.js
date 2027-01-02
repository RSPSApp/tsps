/**
 * Private quest scenes, as live OSRS plays its quest cutscenes and solo fights (RSProx captures):
 *
 * - The screen fades out (overlay 174 with clientscript 948), the scene's actors and locs appear
 *   for its owner only, in a private area at the source coordinates (live uses an instance), and
 *   the screen fades back in. `cutscene_status` and `minimap_state` follow it.
 * - A scene ends when its owner leaves the area, logs out or the quest ends it: its actors and
 *   locs go, the camera and controls come back and `onEnd(player, scene, logout)` runs.
 *
 * One factory per quest, so each quest keeps its own scenes and end handling:
 *
 *   const Scenes = createQuestScenes(api, { onEnd });
 *   const scene = Scenes.open(player, "judgement", [[minX, maxX, minY, maxY, z]]);
 *   Scenes.actor(scene, npcId, [x, y, z], [faceX, faceY]);
 *   Scenes.later(scene, 2, () => Scenes.fade(player, false));
 *
 * Instance scenes play in a copy of the map, as live's rebuild_region does: pass
 * `{ instance: { sourceChunk: [chunkX, chunkY], size }, at, exit }` to `open`. The copy takes
 * `size` x `size` chunks of every plane (`size: [width, height]` for a block that isn't square), unturned,
 * from the source chunk (with `fill: true`, every ground
 * chunk is a copy of the source chunk itself, and tiles count on from it); the player is moved to
 * `at`. Everything stays in source coordinates: tiles given as `[x, y, z]` arrays to `actor`,
 * `loc`, `face`, `camera`, `place` and `walk` are translated into the copy, while a `Location`
 * (a mobile's own position) is used as it is. Walking out of `bounds` ends the scene on the
 * matching real tile. `{ instance: { layout: { size: [w, h], filler: [chunkX, chunkY, plane], chunks } } }` builds the copy
 * as live's rebuild_region lays it out (Daddy's Home's lecture rooms): every ground chunk a copy of `filler`, then each
 * `[x, y, plane, sourceChunkX, sourceChunkY, sourcePlane]` of `chunks` at its slot. A layout has no one source, so its tiles
 * are offsets from the copy's south-west corner, as the capture's raw coordinates are from the instance's. `swap` replaces a
 * scene's copy with a new one, as a second rebuild_region does, without ending the scene. `plane: 1` copies that plane
 * alone onto the copy's ground (The Fremennik Isles' cave), and tiles keep naming it by its source plane; it takes a square
 * `size` and no `fill` or `layout`. A logout or a server stop inside a scene comes back to `exit`: a factory given
 * `recoveryAttribute` saves the exit while the scene plays and restores it at login. A death inside it leaves its grave at
 * `exit`, and the player respawns as after any death.
 *
 * A cutscene (`controls(player, true, true)`) closes the side tabs, as nearly every recorded one does, so nothing is dropped
 * or used in it: a scene that does not close them itself gets them back with its controls. What lands on the floor while a
 * scene holds the player (a reward a full pack has no room for) could not be picked up, so it comes out with them. Anything
 * they could have picked up goes with the scene, as with live's instances (OSRS Wiki, Dream Mentor), and so do the scene's
 * own floor items, named with `prop`.
 *
 * `ownHold: true` makes `controls`, and so the end of a scene, leave a hold alone that is not the scene's: one that something
 * else has taken since (the player was moved out of the scene and held there) stays. `adopt(player)` makes the hold a player
 * is in already the scene's.
 *
 * `rules.ownEnd: true`: the quest's `beforeEnd` may end the scene itself (`end` with `release: false`) and hand back its own
 * controls and camera; nothing more is released then.
 *
 * With `managesView: true` the caller sets and restores the minimap and camera, including on logout.
 *
 * `cutsceneVarbits: (scene) => [[varbit, value], ...]`: varbits a quest's recordings set and clear with cutscene_status, on
 * top of the shared ones; `scene` is null for a cutscene without one.
 */
const FADE_UID = (161 << 16) | 1;
const FADE_INTERFACE = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const CUTSCENE_STATUS_VARBIT = 542;
// Server-owned cinematic marker Quest Helper reads as its cutscene proxy. The cache's clientscripts
// only read it (script 3459); there is no CS2 setter, so shared scenes must publish it with 542.
const GRAVESTONE_TLI_HIDE_VARBIT = 12139;
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_OFF = 2;
/** The camera rates every captured quest cutscene in this batch moves with. */
const CAMERA_RATES = { rate: 232, rate2: 100 };
/** Live's quest instances copy 13 x 13 chunks (104 x 104 tiles) of every plane. */
const INSTANCE_CHUNKS = 13;
const PLANES = 4;
/** Toplevel 161's side-tab slots and the groups they hold (a cutscene closes these; Making History, Vale Totems). */
const TOPLEVEL = 161;
const COMBAT_TAB = [76, 593];
const MAGIC_TAB = 82;
const MUSIC_TAB = [89, 239];
const TABS = [[77, 320], [78, 629], [79, 149], [80, 387], [81, 541], [87, 116], [88, 216]];
/** Those slots by name, for a caller that closes or reopens only some of them (Swimming.RecipeForDisaster.js). */
const SIDE_TABS = { combat: COMBAT_TAB[0], stats: 77, journal: 78, inventory: 79, worn: 80, prayer: 81, magic: MAGIC_TAB, settings: 87, emotes: 88 };
const ALL_SIDE_TABS = [COMBAT_TAB[0], MAGIC_TAB, ...TABS.map(([tab]) => tab)];

/** `api.core`, kept by `init` and every factory so the module-level tab helpers (also used outside quests) can reach it. */
let core = null;
/** `api.emitCustomEvent`, kept by the factory for callers without their own api. */
let emit = null;

function init(coreApi) {
  if (coreApi) core = coreApi; // a mock api without core must not clear it
}

/**
 * cutscene_status and the gravestone marker, with NPC and ground item menus hidden while it is on.
 * Live toggles hidenpcops, hidelocops and hideobjops with cutscene_status in the same tick
 * (capture facts in the PR); loc ops remain a separate change.
 */
function cinematicState(player, on) {
  const cinematic = on ? 1 : 0;
  player.getPacketSender().sendVarbit(CUTSCENE_STATUS_VARBIT, cinematic);
  player.getPacketSender().sendVarbit(GRAVESTONE_TLI_HIDE_VARBIT, cinematic);
  player.getPacketSender().sendHideNpcOps(cinematic === 1);
  player.getPacketSender().sendHideObjOps(cinematic === 1);
}

/**
 * The side tabs a captured cutscene closes as it starts: combat, stats, journal, inventory, worn, prayer, magic, settings,
 * emotes; or only `slots` of them (`SIDE_TABS`).
 */
function hideSideTabs(player, slots = ALL_SIDE_TABS) {
  const sender = player.getPacketSender();
  for (const slot of slots) sender.closeSubInterface((TOPLEVEL << 16) | slot);
}

/**
 * Every side tab goes back, as live reopens them all (Goblin Diplomacy capture ticks 216, 288), each with its login
 * setup: the client drops a closed tab's op events, so without it the inventory's item options did nothing until a relog
 * (see Scenes.ValeTotems). The login gameframe mounts them as raw packets, so the sender cannot say which were up.
 * `slots` (`SIDE_TABS`) reopens only those, for a caller that closed only those.
 * A caller outside the scene factories passes its own api for the tab owners' mount notifications.
 */
function restoreSideTabs(player, slots = ALL_SIDE_TABS, api = null) {
  const tabCore = api?.core ?? core;
  const announce = api?.emitCustomEvent ?? emit;
  const sender = player.getPacketSender();
  if (slots.includes(COMBAT_TAB[0])) {
    sender.sendTabInterface(0, COMBAT_TAB[1]).sendGameframeTabSetup(COMBAT_TAB[1]);
    // Live sends 593:5 "Category: <name>" after every combat-tab mount; a bare re-mount leaves it blank.
    tabCore?.WeaponInterfaceManager?.sendCategoryText(player);
  }
  if (slots.includes(MAGIC_TAB)) {
    const spellbook = player.getSpellbook().getInterfaceId();
    sender.sendTabInterface(6, spellbook).sendGameframeTabSetup(spellbook);
  }
  // Music is restored only for callers that explicitly closed it (the catapult).
  for (const [slot, group] of [...TABS, MUSIC_TAB]) {
    if (!slots.includes(slot)) continue;
    sender.sendTabInterface(slot, group).sendGameframeTabSetup(group);
    announce?.("gameframe:tab-mounted", { player, group });
  }
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

/**
 * The client side of a cutscene for a quest that runs its own scene areas (Below Ice Mountain):
 * cutscene_status, the minimap, hidden menus and the side tabs, on as the scene starts and off as
 * it ends, the way createQuestScenes' `cutscene` scenes do.
 */
function setCutsceneInterface(player, on) {
  player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, on ? MINIMAP_OFF : 0);
  cinematicState(player, on);
  if (on) hideSideTabs(player);
  else restoreSideTabs(player);
}

/**
 * Whether `player` still stands in `area`, for a scene's own way out: one who died in it is at their respawn when the
 * scene ends, and stays there.
 */
function standsIn(area, player) {
  const at = player.getLocation?.();
  if (!at) return true; // a test's stub player
  if (typeof area?.contains === "function") return area.contains(at);
  // A test's stub area has no boundaries.
  return area?.getBoundaries?.()?.some((boundary) => boundary.inside(at)) ?? true;
}

/** Players whose side tabs a scene has closed: true when `controls` closed them and gives them back itself. */
const closedTabs = new WeakMap();
// Factories share the same gameframe. Even an already-hidden tab can be claimed by a later scene.
const cinematicOwners = new WeakMap();

function watchCinematic(player) {
  const owner = cinematicOwners.get(player);
  return () => cinematicOwners.get(player) === owner;
}

/** For a quest with its own scene and controls: closes the side tabs, once however often it is called. */
function closeSideTabs(player) {
  if (closedTabs.has(player)) return;
  hideSideTabs(player);
  closedTabs.set(player, true);
}

/** Gives them back if a scene closed them, so every way out of a scene may call it. */
function reopenSideTabs(player) {
  if (closedTabs.delete(player)) restoreSideTabs(player);
}

/** The option Examine arrives as, on the pack and on worn items; it closes no chat. */
const EXAMINE_OP = 10;
const INVENTORY = 149, WORN_ITEMS = 387, FIRST_WORN_SLOT = 15;
/**
 * Side tabs whose buttons close an open chat before they act (inventory, worn items, the two prayer books, spells, emotes, quest list), put
 * a question in its place, teleport, or open a window over the scene, which only its cross or Escape would close (character summary, diaries, account, chat channel, the two
 * clan pages, grouping). The other tabs' buttons, among them the settings' sliders and switches, close nothing.
 */
const CHAT_CLOSING_TABS = new Set([149, 387, 541, 77, 218, 216, 399, 712, 259, 109, 7, 701, 702, 76]);
/**
 * Where the journal, the channels tab and a Group Ironman's mount the page they show. Whatever stands there is held: also a page that only
 * some players or worlds have, such as Adventure Paths, a league's panel or a raid's party.
 */
const SIDE_PAGES = [(629 << 16) | 43, (707 << 16) | 7, (727 << 16) | 8];
/**
 * Buttons beside those tabs that do the same: All Settings, House Options and the bonds, the minimap's orbs, which each client layout has its own of, and, in
 * windows that can be up from before, a skill guide's View-journal, the adviser's quest, the log's Combat Achievements and three crosses.
 */
const CHAT_CLOSING_BUTTONS = ["settings_side:settings_open", "settings_side:houseoptions", "settings_side:bondoptions", "skill_guide_v2:quest_journal_button_trigger",
  "cr_ui:quests_journal_buttons", "collection:combat_achievements", "settings:close", "journalscroll:close", "ca_overview:ca_buttons_click",
  ...["orbs", "orbs_nomap", "orbs_osm", "orbs_osm_nomap"].flatMap((orbs) => ["healthbutton", "prayerbutton", "xp_drops"].map((name) => `${orbs}:${name}`)),
  "orbs:triggers"]; // the grid's orb on a Grid Master world
/** The journal's button for Adventure Paths shows their page; its other option, Disable, asks a question in the line's place. */
const PATHS_BUTTON = "side_journal:adventurepath_list", SHOW_PAGE_OP = 1;
/**
 * What a player can type that asks something in the line's place, after which the scene doesn't go on, or opens a window over it.
 * Not `::home`: where a scene lets it, which few do, it is a way out for a player who wants to leave.
 */
const CHAT_CLOSING_COMMANDS = new Set(["skull", "redskull", "displayname", "rares",
  "settings", "keybinds", "commands", "group", "ge", "gecollect", "shops", "teleports", "presets", "kits", "bestiary", "grid", "staff", "house",
  "makeover", "mm", "makeovermage", "maxhits", "maxhit", "mh", "maxrangehit", "mrh", "maxmagehit", "mmh"]);
/** The run orb's setting, which the client switches itself and sends; it closes a chat too. */
const RUN_VARP = 173;

/**
 * For a quest with its own scene, whose next step follows from the open line: while `inScene(player)`, Escape, a world
 * click and the buttons above do nothing. Each closed the line, and the player stayed held in the scene until a relog. Ours:
 * no recording tries them, but live marks the player busy.
 *
 * A window that was open before the scene can't be closed in it either: a scene that can begin under one closes it first (`sendInterfaceRemoval`).
 *
 * A quest that keeps its own record of who is in a scene must drop it on every way out, or the clicks stay held outside:
 * `died(player)` runs when a player dies in it (some scenes have no copy yet, or none at all), and `scene.left` tells `onEnd`
 * that the player was moved out rather than let out by the quest.
 */
function holdSceneClicks(api, inScene, died = null) {
  init(api.core);
  function hold(event) {
    if (event?.player && inScene(event.player)) event.handled = true;
  }
  function closesChat(player, widgetId, option) {
    const groupId = widgetId >>> 16;
    if (option === EXAMINE_OP && (groupId === INVENTORY || (groupId === WORN_ITEMS && (widgetId & 0xffff) >= FIRST_WORN_SLOT))) return false;
    const sender = player.getPacketSender(), is = (name) => api.core.CacheDefinitions.getComponentId(name) === widgetId;
    return CHAT_CLOSING_TABS.has(groupId) || SIDE_PAGES.some((page) => sender.getSubInterfaceAt?.(page)?.groupId === groupId)
      || CHAT_CLOSING_BUTTONS.some(is) || (is(PATHS_BUTTON) && option !== SHOW_PAGE_OP);
  }
  function holdButtons(event) {
    const { type, widgetId, buttonNum } = event?.packet ?? {};
    if (type === "widget_action" && event.player && inScene(event.player) && closesChat(event.player, widgetId, buttonNum)) event.handled = true;
  }
  /** A button's click can also come from the cache's own scripts or as a continue, and the client can say that it has closed the chat. */
  function holdOtherWays(event) {
    const { type, action, widgetId } = event?.packet ?? {};
    if (type === "widget" ? action !== "close" : type !== "local_trigger" && type !== "dialogue_continue") return;
    if (event.player && inScene(event.player) && (type === "widget" || closesChat(event.player, widgetId))) event.handled = true;
  }
  function holdRun(event) {
    if (event?.varpId !== RUN_VARP || event.handled) return; // another scene has held it and answered already
    hold(event);
    // The orb goes back to what the player has.
    if (event.handled) event.player.getPacketSender().sendRunStatus();
  }
  /**
   * Walking by key closes the chat as the key goes down, without a step too. A key held since before the scene stops here as well,
   * and `held` has FreeMovement (plugins/world) answer it as blocked for as long as it is down.
   */
  function holdKeys(event) {
    if (event?.packet && event.player && inScene(event.player)) Object.assign(event.packet, { active: false, held: true });
  }
  api.onCustomEvent("interface:close", hold);
  api.onCustomEvent("player:world-input", hold);
  api.onCommand?.((event) => { if (CHAT_CLOSING_COMMANDS.has(event.base)) hold(event); });
  api.onCustomEvent("player:before-movement-input", holdKeys);
  api.onCustomEvent("player:widget-action", holdButtons);
  api.onCustomEvent("player:input", holdOtherWays);
  api.onCustomEvent("player:varp-transmit", holdRun);
  if (died) api.onCustomEvent("player:died", ({ player }) => { if (player && inScene(player)) died(player); });
}

/** When a scene's `controls` last held a player: { from, until }, `until` null while they do. */
const heldTicks = new WeakMap();
/** Whether the music player is on Single or Shuffle: the player's own song plays, whatever area or scene they are in. */
function playsOwnSong(api, player) {
  const { Music } = api.core;
  return (player.getAudioSettings?.()?.[Music.MODE_VARP] ?? Music.AREA_MODE) !== Music.AREA_MODE;
}

/** Silence with no jingle after it: in Area mode only, as nothing would bring the player's own song back. */
function stopSong(api, player, fades) {
  if (!playsOwnSong(api, player)) player.getPacketSender().sendSong?.(api.core.Music.SILENCE_TRACK, fades);
}

/** Floor items that are a scene's own. */
const floorProps = new WeakSet();

function createQuestScenes(api, { onEnd, recoveryAttribute, ownHold = false, managesView = false, cutsceneVarbits = null } = {}) {
  init(api.core);
  if (api.emitCustomEvent) emit = api.emitCustomEvent;
  const {
    ActionDialogue, Boundary, CountdownTask, DialogueChainBuilder, GameObject, Location, MultiChatboxPrompt,
    PrivateArea, StatementDialogue, TaskManager, TemplatedInstanceArea,
  } = api.core;
  const scenes = new Map();
  const playerKeys = new WeakMap();

  /**
   * A scene's `rules` ({ canTeleport, process, npcAggression, canAttack, multi, allowSummonPet, barsFollowers }) answer for its area.
   * With no canTeleport or npcAggression rule the scene refuses teleports and aggression; a rule that answers null leaves them
   * to the normal checks (a copy of an ordinary dungeon).
   */
  function sceneRules(Base) {
    return class extends Base {
      canTeleport() {
        const rule = scenes.get(this.owner)?.rules?.canTeleport;
        return rule ? rule() ?? null : false;
      }
      process(mobile) { scenes.get(this.owner)?.rules?.process?.(mobile); }
      npcAggression(player, npc) {
        const rule = scenes.get(this.owner)?.rules?.npcAggression;
        return rule ? rule(player, npc) ?? null : false;
      }
      canAttack(attacker, target, method) { return scenes.get(this.owner)?.rules?.canAttack?.(attacker, target, method) ?? null; }
      isMulti() { return scenes.get(this.owner)?.rules?.multi === true; }
      /** `rules.allowSummonPet: false`: no pet is dropped in the scene. */
      allowSummonPet() { return scenes.get(this.owner)?.rules?.allowSummonPet ?? true; }
      /** `rules.barsFollowers: true` keeps the owner's following pet out of the scene (it waits outside). */
      barsFollowers() { return scenes.get(this.owner)?.rules?.barsFollowers === true; }
      /** `rules.musicTrack`: the scene's own track; the area's own music comes back when it ends. */
      getMusicTrack(player) { return scenes.get(this.owner)?.rules?.musicTrack ?? null; }
      postLeave(mobile, logout) {
        const scene = scenes.get(mobile);
        if (mobile === this.owner && scene?.area === this) {
          // Cleared first so end() doesn't leave it again; `leftArea` still tells end() it was a copy.
          scene.area = null;
          scene.leftArea = this;
          scene.left = true;
          end(mobile, logout);
        }
        super.postLeave(mobile, logout);
      }
    };
  }

  class QuestScene extends sceneRules(PrivateArea) {
    constructor(owner, bounds) {
      super(bounds.map(([minX, maxX, minY, maxY, z = 0]) => new Boundary(minX, maxX, minY, maxY, z)));
      this.owner = owner;
    }
  }

  /** The scene in a copy of the map; `bounds` stay in source coordinates and keep the playable box. */
  let QuestInstanceScene = null;
  // Built on first use, so a factory whose core has no instances (a test's stub) still works.
  const instanceScene = () => QuestInstanceScene ??= class extends sceneRules(TemplatedInstanceArea) {
    constructor(owner, bounds, { sourceChunk: [chunkX, chunkY] = [0, 0], size, plane = null, fill = false, layout = null }) {
      super(...(layout ? layout.size : Array.isArray(size) ? size : [size, size]));
      this.owner = owner;
      this.bounds = bounds;
      this.sourceX = chunkX * 8;
      this.sourceY = chunkY * 8;
      this.sourcePlane = plane ?? 0;
      this.layout = layout;
      if (plane !== null && (layout || fill || Array.isArray(size))) throw new Error("A scene's `plane` takes a square size, without fill or layout.");
      if (layout) {
        // `layout`: live's rebuild_region grid, every ground chunk a filler copy and the rooms at their slots.
        const [width, height] = layout.size;
        const [fillX, fillY, fillPlane] = layout.filler;
        for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) {
          this.setChunk(0, x, y, { sourceChunkX: fillX, sourceChunkY: fillY, sourcePlane: fillPlane, rotation: 0 });
        }
        for (const [x, y, plane, sourceChunkX, sourceChunkY, sourcePlane] of layout.chunks) {
          this.setChunk(plane, x, y, { sourceChunkX, sourceChunkY, sourcePlane, rotation: 0 });
        }
        return;
      }
      if (fill) {
        // `fill`: every chunk of the ground plane is a copy of the one source chunk, as live tiles open
        // sea around a view (The Corsair Curse's telescope). Tiles still count on from the source chunk.
        for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) {
          this.setChunk(0, x, y, { sourceChunkX: chunkX, sourceChunkY: chunkY, sourcePlane: 0, rotation: 0 });
        }
        return;
      }
      if (plane !== null) {
        this.copySquare(size, chunkX, chunkY, plane, 0, 0, 0, 0);
        return;
      }
      if (Array.isArray(size)) {
        // A block that isn't square (a Temple Trekking event): chunk by chunk.
        const [width, height] = size;
        for (let z = 0; z < PLANES; z++) for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) {
          this.setChunk(z, x, y, { sourceChunkX: chunkX + x, sourceChunkY: chunkY + y, sourcePlane: z, rotation: 0 });
        }
        return;
      }
      for (let z = 0; z < PLANES; z++) this.copySquare(size, chunkX, chunkY, z, 0, 0, z, 0);
    }
    getName() { return `${scenes.get(this.owner)?.name ?? "quest"} scene`; }
    /** `face` and `camera` have no plane to name, so theirs can lie under a copied one. */
    sourceTile(x, y, z = 0) { return this.tile(x - this.sourceX, y - this.sourceY, Math.max(0, z - this.sourcePlane)); }
    toSource(location) {
      return new Location(location.getX() - this.getBaseX() + this.sourceX, location.getY() - this.getBaseY() + this.sourceY, location.getZ() + this.sourcePlane);
    }
    inBounds(location) {
      const at = this.toSource(location);
      return this.bounds.some(([minX, maxX, minY, maxY, z = 0]) =>
        at.getZ() === z && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY);
    }
    /** Walking out of the playable box ends the scene, as stepping off a private area's tiles did. */
    process(mobile) {
      super.process(mobile);
      const scene = scenes.get(this.owner);
      if (mobile !== this.owner || scene?.area !== this || scene.leaving || this.inBounds(mobile.getLocation())) return;
      scene.leaving = true;
      scene.left = true;
      TaskManager.submit(new CountdownTask(scene, 1, () => { if (scenes.get(mobile) === scene) end(mobile, false); }));
    }
  };

  function instanceOf(scene) {
    const area = scene?.area ?? scene?.leftArea;
    return QuestInstanceScene && area instanceof QuestInstanceScene ? area : null;
  }

  /** The scene a mobile plays in: its own (the owner) or its owner's (an actor). */
  function sceneOf(mobile) {
    return scenes.get(mobile) ?? (mobile?.__questSceneOwner ? scenes.get(mobile.__questSceneOwner) : null) ?? null;
  }

  /** A source tile in the mobile's (or scene's) instance; a Location is a real position already. */
  function tileFor(sceneOrMobile, target) {
    if (target instanceof Location) return target;
    const [x, y, z] = target;
    const scene = sceneOrMobile?.actors ? sceneOrMobile : sceneOf(sceneOrMobile);
    const level = z ?? (sceneOrMobile?.getLocation?.()?.getZ?.() ?? 0);
    const area = instanceOf(scene);
    return area ? area.sourceTile(x, y, level) : new Location(x, y, level);
  }

  /** The source tile a real location stands for, outside any instance itself. */
  function toSource(mobile, location = mobile.getLocation()) {
    const area = instanceOf(sceneOf(mobile));
    return area && area.contains(location) ? area.toSource(location) : location;
  }

  /** Moves the scene's owner to a source tile, inside its instance when it has one. */
  function place(player, target) {
    player.moveTo(tileFor(player, target));
  }

  /**
   * Walks a mobile to a source tile, inside its scene's instance when it has one. Like a live walk,
   * it heads for the tile each step (diagonal, then x, then y), so it goes round what blocks the
   * straight line: a size-4 NPC slides along a cave wall rather than stopping at the first rock.
   */
  function walk(mobile, target) {
    mobile?.getMovementQueue().addCheckpoint(tileFor(mobile, target));
  }

  /**
   * The song of the player's scene from now on (`rules.musicTrack`): the session sends it with this tick's packets. It is
   * not marked with setCurrentMusicTrack, or the session takes it for the song already playing and sends nothing. Silence
   * is marked: the jingle that follows takes it to the client (PacketSender.sendJingle), and it goes out only once. Only
   * in Area mode: in Shuffle and Single the jingle goes with the player's own song, which plays on after it.
   */
  function song(player, track) {
    const { Music } = api.core;
    const scene = scenes.get(player);
    if (scene) scene.rules.musicTrack = track;
    if (track === Music.SILENCE_TRACK && !playsOwnSong(api, player)) player.getSession?.()?.setCurrentMusicTrack?.(track);
  }

  /** Runs `callback` after `ticks`; keyed tasks die with their scene (or their player). */
  function later(key, ticks, callback) {
    let run = callback;
    if (key?.isPlayer?.()) {
      const player = key;
      key = playerKeys.get(player);
      if (!key) {
        key = {};
        playerKeys.set(player, key);
      }
      // A player's task never runs for them once they have logged out (it would open a scene for
      // an offline player that nothing ends).
      run = () => {
        if (player.isRegistered?.() === false) return;
        callback();
      };
    }
    TaskManager.submit(new CountdownTask(key, ticks, run));
  }

  function cancel(player) {
    const key = playerKeys.get(player);
    if (key) TaskManager.cancelTasks(key);
  }

  /**
   * `cycles` is how long script 948 takes (client cycles); most captured scenes take 50. `alpha` is
   * the darkness faded to or from: 255 black, less for a scene that only dims. `colour` is the RGB
   * faded to or from (Temple Trekking fades through a swamp green).
   */
  function fade(player, out, cycles = FADE_CYCLES, alpha = 255, colour = 0) {
    const sender = player.getPacketSender();
    const mount = sender.mountSubInterface(FADE_UID, FADE_INTERFACE, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [colour, alpha, colour, 0, cycles] : [colour, 0, colour, alpha, cycles] }],
    });
    if (!out) TaskManager.submit(new CountdownTask(player, 3, () => sender.closeSubInterfaceMount(mount)));
    return mount;
  }

  function closeFade(player) {
    player.getPacketSender().closeSubInterface(FADE_UID);
  }

  /** With `ownHold`: the generation of the hold each player is in for a scene. */
  const holds = ownHold ? new WeakMap() : null;

  function adopt(player) {
    holds?.set(player, player.getMovementQueue().getBlockMovementGeneration());
  }

  function holdMovement(player, active) {
    const queue = player.getMovementQueue();
    if (holds) {
      const own = holds.get(player) === queue.getBlockMovementGeneration();
      if (!active) holds.delete(player);
      if (!own && (!active || queue.isMovementBlocked())) return;
    }
    queue.reset().setBlockMovement(active);
    if (active) adopt(player);
  }

  /** Movement and the minimap; `cutscene` also sets cutscene_status and stops attacks on the player. */
  function controls(player, active, cutscene = false, { keepMinimap = false, keepCinematic = false } = {}) {
    noteHeld(player, active);
    if (active && cutscene) {
      cinematicOwners.set(player, {});
      closeSideTabs(player);
    } else if (!active && !keepCinematic && closedTabs.get(player) === true) {
      restoreTabs(player);
    }
    holdMovement(player, active);
    if (!keepCinematic) player.setUntargetable(active && cutscene);
    // A scene managing its own view checks for replacement writes before restoring the map and camera.
    if (!keepMinimap && !managesView) player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, active ? MINIMAP_OFF : 0);
    if (!keepCinematic && (cutscene || !active)) {
      cinematicState(player, active && cutscene);
      for (const [varbit, value] of cutsceneVarbits?.(scenes.get(player) ?? null) ?? []) {
        player.getPacketSender().sendVarbit(varbit, active ? value : 0);
      }
    }
  }

  /** For a scene that closes and reopens the side tabs at its own ticks; `controls` then leaves them to it. */
  function hideTabs(player) {
    cinematicOwners.set(player, {});
    if (!closedTabs.has(player)) hideSideTabs(player);
    closedTabs.set(player, false);
  }

  /** `keepMagic` leaves a newer magic tab alone and returns false for it. The quick-prayer setup opened meanwhile gives way to the prayer book. */
  function restoreTabs(player, { keepMagic = false } = {}) {
    closedTabs.delete(player);
    const newer = keepMagic && !player.getPacketSender().isSubInterfaceClosed((TOPLEVEL << 16) | MAGIC_TAB);
    restoreSideTabs(player, newer ? ALL_SIDE_TABS.filter(slot => slot !== MAGIC_TAB) : ALL_SIDE_TABS);
    return !newer;
  }

  const cycle = () => api.core.World?.getProcessCycle?.() ?? 0;

  function noteHeld(player, active) {
    const held = heldTicks.get(player);
    if (!active) {
      if (held && held.until === null) held.until = cycle();
    } else if (held && (held.until === null || cycle() - held.until <= 1)) {
      held.until = null;
    } else {
      heldTicks.set(player, { from: cycle(), until: null });
    }
  }

  /** A floor item that belongs to the scene (a thrown weapon, a victim's bones): it goes with the scene. */
  function prop(groundItem) {
    if (groundItem) floorProps.add(groundItem);
    return groundItem;
  }

  /**
   * The owner's items on the floor of `area`, which is about to go, that landed while the scene held them. They go to the
   * scene's exit (the tile they lie on, for a scene on the real map's tiles), then to the player's feet once the scene
   * has put them where it leaves them. The bones of the owner's own death stay in the scene.
   */
  function keepHeldItems(scene, area) {
    const player = scene.owner;
    const { ItemOnGroundManager: manager, PlayerDeathTask } = api.core;
    const held = heldTicks.get(player);
    if (!area || !held || !manager?.ownedBy || (held.until !== null && cycle() - held.until > 1)) return;
    // `createdTick` counts from the tick before for a stack this tick's floor pass has not aged yet.
    let kept = manager.ownedBy(player.getUsername()).filter((item) => item.getPrivateArea() === area && !item.isStaticSpawn()
      && item.getEnabledOps() !== 0 && !floorProps.has(item) && !PlayerDeathTask?.isDeathBones(item)
      && manager.getTiming(item).createdTick >= held.from - 1);
    if (!kept.length) return;
    kept = kept.map((item) => manager.relocate(item, scene.exit ? new Location(...scene.exit) : item.getPosition().clone(), null));
    TaskManager.submit(new CountdownTask({}, 1, () => {
      if (player.isRegistered?.() === false || player.getPrivateArea?.()) return;
      for (const item of kept) if (!item.isPendingRemoval()) manager.relocate(item, player.getLocation().clone(), null);
    }));
  }

  /** An empty chatbox the player cannot continue: the capture's held moments. */
  function hold(player) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, "", false) }, true)
    ));
  }

  /** `target` is a source tile `[x, y]`, or a Location (another mobile's position) used as it is. */
  function face(mobile, target) {
    if (target instanceof Location) {
      mobile.setPositionToFace(target);
      return;
    }
    const [x, y] = target;
    mobile.setPositionToFace(tileFor(mobile, [x, y, mobile.getLocation().getZ()]));
  }

  /** Camera packets take scene tiles; heights stay as given. `lookRates` default to the move's. */
  function camera(player, [mx, my, mh], [lx, ly, lh], rates = CAMERA_RATES, lookRates = rates) {
    const move = tileFor(player, [mx, my, 0]), look = tileFor(player, [lx, ly, 0]);
    player.getPacketSender().sendCameraMoveTo(move.getX(), move.getY(), mh, rates).sendCameraLookAt(look.getX(), look.getY(), lh, lookRates);
  }

  function open(player, name, bounds, rules = {}, { instance, at, exit } = {}) {
    // A copy goes when its scene ends, so a logout inside one must have somewhere real to save.
    if (instance && !exit) throw new Error(`Quest scene ${name} is an instance without an exit tile.`);
    end(player, false);
    const scene = { name, owner: player, actors: [], locs: [], rules, exit: exit ?? null, area: null };
    scene.area = instance
      ? newCopy(player, bounds, instance)
      : new QuestScene(player, bounds);
    scenes.set(player, scene);
    scene.area.enter(player);
    if (instance && recoveryAttribute && scene.exit) player.setAttribute(recoveryAttribute, scene.exit);
    if (at) place(player, at);
    return scene;
  }

  function newCopy(player, bounds, instance) {
    return new (instanceScene())(player, bounds, {
      sourceChunk: instance.sourceChunk, size: instance.size ?? INSTANCE_CHUNKS, plane: instance.plane ?? null, fill: instance.fill === true, layout: instance.layout ?? null,
    });
  }

  /**
   * A second rebuild_region inside one scene: the owner moves to `at` in a new copy and the old copy goes with its actors
   * and locs (live drops them with the rebuild); the scene plays on with its tasks, rules and exit. `bounds`: the new
   * copy's playable box, when it copies another part of the map (the old one's otherwise).
   */
  function swap(scene, instance, at, bounds = null) {
    const player = scene.owner;
    const old = instanceOf(scene);
    if (!old || scenes.get(player) !== scene) return null;
    for (const npc of scene.actors.splice(0)) if (npc?.isRegistered?.()) api.removeNpc(npc);
    scene.locs.length = 0;
    const copy = newCopy(player, bounds ?? old.bounds, instance);
    keepHeldItems(scene, old);
    // Set first, so leaving the old copy is not the scene's end (postLeave checks scene.area).
    scene.area = copy;
    if (player.getArea?.() === old) old.leave(player, false);
    copy.enter(player);
    place(player, at);
    old.destroy();
    return copy;
  }

  function get(player) {
    return scenes.get(player) ?? null;
  }

  /**
   * An NPC only the owner sees, standing still unless `wanderRadius` lets it walk about its tile; `direction` is
   * a spawn facing (a Direction id) for an actor with no tile to face.
   */
  function actor(scene, id, [x, y, z = 0], faceTile, { wanderRadius = 0, direction } = {}) {
    const at = tileFor(scene, [x, y, z]);
    const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), owner: scene.owner, ownerOnly: true, wanderRadius, face: direction });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__questSceneOwner = scene.owner;
    scene.area?.add(npc);
    scene.actors.push(npc);
    if (faceTile) npc.setPositionToFace(tileFor(scene, [faceTile[0], faceTile[1], z]));
    return npc;
  }

  function removeActor(scene, npc) {
    const index = scene.actors.indexOf(npc);
    if (index >= 0) scene.actors.splice(index, 1);
    if (npc?.isRegistered?.()) api.removeNpc(npc);
  }

  /** A loc only the owner sees; `opFlags` hides its ops. */
  function loc(scene, { id, x, y, z = 0, type = 10, face: rotation = 0 }, opFlags) {
    const object = new GameObject(id, tileFor(scene, [x, y, z]), type, rotation, scene.area);
    if (opFlags !== undefined) object.getOpFlags = () => opFlags;
    scene.area?.add(object);
    scene.locs.push(object);
    api.core.ObjectManager.register(object, true);
    return object;
  }

  /**
   * `release: false` keeps the controls and camera as the scene left them, for a way out whose caller hands them back
   * later (Daddy's Home's lecture: the real map two ticks after the last continue, the controls three ticks after that).
   */
  function end(player, logout, { release = true } = {}) {
    const scene = scenes.get(player);
    if (!scene) return;
    scene.rules?.beforeEnd?.(player, scene);
    if (scene.rules?.ownEnd && scenes.get(player) !== scene) return;
    keepHeldItems(scene, scene.area ?? scene.leftArea);
    const copy = instanceOf(scene);
    // Out of a copy before it goes: a logout is saved at the exit, otherwise the player stands on
    // the real tile their copy's tile stands for (a caller's own move comes after this).
    // A layout's offsets stand for no real tile; its caller moves the player out.
    const inside = copy?.contains(player.getLocation()) === true;
    const from = inside && !copy.layout ? copy.toSource(player.getLocation()) : null;
    // One already out of it is saved where they are: a death that ends after the connection was lost has respawned
    // them on the tick they leave the world.
    if (inside && logout && scene.exit) player.setLocation(new Location(...scene.exit));
    if (copy && recoveryAttribute) player.setAttribute(recoveryAttribute, null);
    scenes.delete(player);
    TaskManager.cancelTasks(scene);
    for (const npc of scene.actors.splice(0)) if (npc?.isRegistered?.()) api.removeNpc(npc);
    // A copy's locs go with it; the real map's rebuild clears them from the client.
    if (!logout && !copy) for (const object of scene.locs.splice(0)) player.getPacketSender().sendObjectRemoval(object);
    const area = scene.area;
    scene.area = null;
    if (area && player.getArea?.() === area) area.leave(player, logout);
    if (copy) {
      copy.destroy();
      if (!logout && from && copy.contains(player.getLocation())) player.moveTo(from);
    }
    if (logout) closedTabs.delete(player);
    if (release || logout) {
      controls(player, false);
      if (!managesView) player.getPacketSender().sendCameraReset();
    }
    onEnd?.(player, scene, logout);
  }

  /** Whether the player still has a chatbox up (a line or a menu). */
  function chatOpen(player) {
    return player.getDialogueManager().isActive?.() === true || !!MultiChatboxPrompt.getPending?.(player);
  }

  /** A player saved inside a copy (the server stopped there) comes back at the scene's exit. */
  function recover({ player }) {
    const exit = player?.getAttribute?.(recoveryAttribute);
    if (!Array.isArray(exit) || scenes.has(player)) return;
    player.setAttribute(recoveryAttribute, null);
    player.moveTo(new Location(...exit));
  }

  /** A death in a copy leaves its grave at the scene's exit, not in a copy that is about to go. */
  function graveAtExit(request) {
    const scene = scenes.get(request?.player);
    if (!instanceOf(scene) || !scene.exit) return;
    const [x, y, z = 0] = scene.exit;
    request.tile = { x, y, z };
  }

  if (recoveryAttribute) {
    api.persistAttribute(recoveryAttribute, null, { boundToPlace: true });
    api.onPlayerLogin(recover);
  }
  api.onCustomEvent?.("gravestones:grave-location", graveAtExit);

  return {
    CAMERA_RATES, song, stopSong: (player, fades) => stopSong(api, player, fades), later, cancel, fade, closeFade, controls, adopt, hold, face, camera, open, swap, get, actor, removeActor, loc, end,
    chatOpen, place, walk, toSource, tileFor, hideTabs, restoreTabs, watchCinematic, prop,
  };
}

module.exports = { SIDE_TABS, init, createQuestScenes, standsIn, CAMERA_RATES, setCutsceneInterface, cinematicState, hideSideTabs, restoreSideTabs, closeSideTabs, reopenSideTabs, holdSceneClicks, playsOwnSong, stopSong };
