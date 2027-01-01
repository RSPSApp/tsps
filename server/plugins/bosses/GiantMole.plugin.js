/**
 * Giant Mole - Falador Mole Hole boss (npc 5779).
 *
 * Melee-only, max hit 21. Between 5% and 50% hitpoints every player attack has
 * a 25% chance to make her burrow to one of the lair's fixed resurface spots,
 * dropping aggression (Mod Ash: 1/4). Poison damage and magic splashes never
 * trigger a burrow, and she stops digging at or below 10 hitpoints.
 *
 * A burrow: she stops fighting and plays mole_burrow_down (3314, 97 client cycles, about 3.2
 * ticks) with the mud cloud where she stands, untargetable but still seen. After 3 ticks she
 * is hidden, and 4 ticks later she comes up at another spot with mole_burrow_up.
 * That spot becomes her home until she dies: the burrow spots lie far outside her wander
 * radius, and measured from her lair spawn she would count as away and walk back there.
 * Her death restores the lair spawn, so she respawns where she always has. Burrowing does not
 * stop her regenerating: she heals 1 hitpoint every 100 ticks (Wiki, User:Orion/Regen: Giant Mole).
 *
 * Entering: standing on a Falador Park mole hill (loc 12202, one walkable tile) and digging
 * with a spade drops the player into the lair 2 ticks later at (1752, 5237) with a spam line, as
 * captured (rsprox_transcripts/226/01638.txt ticks 272-274; Wiki, Mole Hole: "digging in one of
 * the mole hills in Falador Park with a spade").
 * Using the spade on the hill does the same. The Mole Hole is dark (Darkness.plugin.js): without a
 * light source, or the Fire of Eternal Light built in its fire pit, the dig is refused with the
 * line captured on the north-west spade (rsprox_transcripts/240/911352.txt tick 45: no animation,
 * no move); the mole hills are taken to refuse the same way (Wiki, Mole Hole: entered "with a
 * light source such as a lit candle or lantern"). With a light, the dig (anim 830, synth sound
 * 1470) starts and the dark-area warning (cws_warning_3, "Falador Mole Lair", shown by
 * WarningScreens) opens on the same tick until it is turned off, its lines rewritten to the mole
 * hill's (rsprox_transcripts/227/910326.txt tick 1288). Yes asks "What kind of tunnels would you
 * like to enter?" (Public./Private.); either choice digs again (830, 1470) and drops the player a
 * tick later with the spam line, Private into a rented instance as Fight-privately rents one
 * (227/910326.txt ticks 1292-1295, 227/910356.txt ticks 13201-13207). With the screen turned off
 * (state 7) WarningScreens proceeds at once, so the same prompt opens on the dig and Private. stays
 * reachable (no recording shows the screen off). Only without a WarningScreens entry at all does the
 * dig go straight into the public lair 2 ticks later.
 *
 * For her combat achievements (GiantMole.CombatAchievements.js) each life keeps, on the NPC
 * (a respawn is a new clone, so it starts clean): how often she burrowed, the tick she last
 * resurfaced and the tick she died.
 *
 * Drops (npc-drops.json) and lair spawns (npc-spawns.json) are data-driven and
 * not repeated here.
 *
 * Look-inside on a mole hill counts the players in the Mole Hole (lookInsideText), not those in
 * private instances.
 *
 * Private instance (Wiki, Giant Mole / Mole Hole / Instance): Fight-privately on the spade in the
 * north-west of Falador Park (loc 29460) rents a private Mole Hole with her own Giant Mole for
 * 25,000 coins, 12,500 once the hard Combat Achievement tier is done (ca_tier_status_hard, as
 * Sarachnis reads it), halved again for ironmen. As Sarachnis' instance does, the coins come from
 * the bank and the player is moved in on the tick they are paid, so nothing in between can take
 * the coins without the instance. The light check comes first (captured). The instance lasts until
 * its player leaves; logging out in it logs back in by the spade, and a death there leaves its
 * grave by the spade, outside the entrance (Wiki, Instance). Ours: the
 * payment and short-of-coins lines are Sarachnis' instance wording (no Giant Mole payment was
 * recorded; 227/910356.txt shows no payment line for Private on a hill, the Wiki's fee is still taken),
 * and Fight-privately sends no "dropped down" line (only the mole hill's choice was recorded). Her
 * next life comes 16 ticks after a kill, while the instance has a player.
 *
 * A Falador shield 3 or 4 worn or carried points the hint arrow at her while the player is in this
 * lair, including a private one (Wiki, Falador shield 3). It follows her burrow because it tracks
 * the same NPC, and it is sent again when she respawns.
 *
 * Her dirt putting out open light sources when she burrows is skipped (the Wiki gives no chance
 * for it).
 */

const Banks = require("./Banks.Bosses");
const Darkness = require("../world/Darkness.plugin");
const NPC_SPAWNS = require("../../data/definitions/npc-spawns.json");
const { died } = require("../world/Landing");

/** cws_warning_3 (568): "This area is very dark. Do not extinquish your light source!" */
const MOLE_LAIR_WARNING = 3;
/** The mole hill's lines on that screen (568:14, 17 and 18), as live rewrites them. */
const MOLE_LAIR_WARNING_TEXTS = {
  14: "It would probably be a good idea to bring a tinderbox<br>in case your light source is extinguished.",
  17: "Proceed regardless.",
  18: "Don't go down yet.",
};
const DIG_SOUND = 1470;

const BURIED_ATTRIBUTE = "giant-mole:buried";
const BURROWS_ATTRIBUTE = "giant-mole:burrows";
const SURFACED_TICK_ATTRIBUTE = "giant-mole:surfaced-tick";
const DIED_TICK_ATTRIBUTE = "giant-mole:died-tick";
/** Set while the player is in a rented instance (persisted: a logout there logs in outside). */
const INSTANCE_ATTRIBUTE = "giant-mole:in-instance";
/** Her lair spawn, kept while a resurface spot stands in for it. */
const HOME_ATTRIBUTE = "giant-mole:home";
const MOLE_HILL_ID = 12202;
const GIANT_MOLE_ID = 5779;
const MOLE_HOLE_ROPE_ID = 12230;
const PARK_HILL = [2987, 3387, 0];
/** Captured on Fight-privately without a light (rsprox_transcripts/240/911352.txt tick 45). */
const NEED_LIGHT_MESSAGE = "It's going to be dark down there, I should bring a light source.";
/** Wiki: 25,000 coins, 12,500 with the hard Combat Achievement tier; halved for ironmen. */
const INSTANCE_FEE = 25000;
const INSTANCE_DISCOUNTED_FEE = 12500;
const HARD_TIER_VARBIT = "ca_tier_status_hard";
/** Her lair spawn in npc-spawns.json, where the instance's Mole appears. */
const INSTANCE_BOSS_SPAWN = { x: 1759, y: 5189 };
/** By the north-west spade, where the recorded player stood to use it (240/911352 tick 43). */
const SPADE_STAND = { x: 2983, y: 3387 };
/** The Large spade cannot dig (Wiki: Large spade); Spade.plugin.js gives its refusal. */
const SPADES = ["Spade", "Eastfloor spade"];
/** Captured: the dig animates a tick after the click and lands 2 ticks after it (226/01638 ticks 272-274). */
const DIG_IN_TICKS = 2;
/** After Yes on the warning (rsprox_transcripts/227/910326.txt tick 1292, 227/910356.txt tick 13201). */
const TUNNELS_PROMPT = "What kind of tunnels would you like to enter?";
const PUBLIC_TUNNELS = "Public.";
const PRIVATE_TUNNELS = "Private.";
/** The choice digs again and drops a tick later (910326 ticks 1294-1295, 910356 ticks 13206-13207). */
const TUNNELS_DIG_IN_TICKS = 1;
/** mole_burrow_down runs 97 client cycles (3.2 ticks): hidden after 3, before she would stand back up. */
const DIG_TICKS = 3;
const BURROW_TICKS = 4; // ponytail: eyeballed; tune against live if she reads fast/slow
const BURROW_HP_FLOOR = 10;
const BURROW_MIN_FRACTION = 0.05;
const BURROW_MAX_FRACTION = 0.5;
const BURROW_SUBSPOT_COUNT = 4;
/** Wiki: she respawns 16 ticks after dying (the definition's default is 25). */
const RESPAWN_TICKS = 16;

const DIG_ANIMATION_ID = 830;
const BURROW_DOWN_ANIMATION_ID = 3314;
const BURROW_UP_ANIMATION_ID = 3315;
const MUD_CLOUD_GRAPHIC_ID = 571;
const MUD_HOLE_UP_GRAPHIC_ID = 573;

/** Captured landing tile (rsprox_transcripts/226/01638.txt tick 274). */
const MOLE_LAIR_ENTRANCE = { x: 1752, y: 5237 };
const DROPPED_IN_MESSAGE = "You seem to have dropped down into a network of mole tunnels.";
const MOLE_HOLE_WELL_EXIT = { x: 2984, y: 3314 };
const MOLE_HOLE_ROPE = { x: 1752, y: 5136 };
/**
 * The Mole Hole for Look-inside: the Falador Diary's kill bounds, extended south to the
 * bottom of map square 27,80 so the corridor to the exit rope (1752, 5136) counts too.
 */
const MOLE_LAIR = { minX: 1720, maxX: 1795, minY: 5120, maxY: 5250, z: 0 };

// OSRS Wiki map data: the lair's fixed burrow spots.
const BURROW_LOCATIONS = [
  [1739, 5220], [1775, 5232], [1737, 5208], [1778, 5207], [1753, 5197],
  [1778, 5187], [1741, 5177], [1758, 5179], [1746, 5170], [1775, 5173],
  [1778, 5164], [1760, 5163], [1753, 5150],
];

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: GIANT_MOLE_ID,
  restingStyle: "melee",
  bank: Banks.FALADOR_WEST,
  lair: MOLE_LAIR,
  haunts: [[INSTANCE_BOSS_SPAWN.x, INSTANCE_BOSS_SPAWN.y], ...BURROW_LOCATIONS],
  // One of the hills in Falador Park (map loc 12202), which is dug from on top of it.
  entrance: { item: "Spade", tile: PARK_HILL, options: { public: "Dig" }, confirm: PUBLIC_TUNNELS },
  exit: { object: MOLE_HOLE_ROPE_ID, option: "Climb", tile: [MOLE_HOLE_ROPE.x, MOLE_HOLE_ROPE.y + 1, 0] },
};

function isGiantMole({ NpcIdentifiers }, entity) {
  return entity?.isNpc?.() === true && entity.getId() === NpcIdentifiers.GIANT_MOLE;
}

function setRespawn({ NpcDefinition, NpcIdentifiers }) {
  NpcDefinition.forId(NpcIdentifiers.GIANT_MOLE).setRespawn(RESPAWN_TICKS);
}

/** Players digging their way in, so a second click mid-dig does not queue another move. */
const diggingIn = new WeakSet();

function digIntoLair(api, player) {
  const { core } = api;
  const { Location } = core;
  if (diggingIn.has(player)) return;
  if (!Darkness.canSeeAt(player, new Location(MOLE_LAIR_ENTRANCE.x, MOLE_LAIR_ENTRANCE.y, 0))) {
    player.sendMessage(NEED_LIGHT_MESSAGE);
    return;
  }
  playDig(core, player);
  const warning = { player, warning: MOLE_LAIR_WARNING, texts: MOLE_LAIR_WARNING_TEXTS, proceed: () => chooseTunnels(api, player) };
  core.PluginManager.emitCustomEvent("warning-screen:show", warning);
  // Handled covers the screen turned off too: proceed() has already opened the tunnels prompt.
  if (!warning.handled) digIn(core, player, DIG_IN_TICKS);
}

function playDig({ Animation }, player) {
  player.performAnimation(new Animation(DIG_ANIMATION_ID));
  player.getPacketSender().sendSound(DIG_SOUND, 1, 0);
}

/**
 * Yes on the warning: "What kind of tunnels would you like to enter?" (Public./Private.), then the dig
 * again and the drop a tick later (rsprox_transcripts/227/910326.txt ticks 1292-1295 Public,
 * 227/910356.txt ticks 13201-13207 Private).
 */
function chooseTunnels(api, player) {
  api.sendMultiChatboxPrompt(player, TUNNELS_PROMPT,
    PUBLIC_TUNNELS, () => enterTunnels(api, player, false),
    PRIVATE_TUNNELS, () => enterTunnels(api, player, true));
}

function enterTunnels(api, player, rented) {
  const { core } = api;
  if (diggingIn.has(player) || inInstance(player)) return;
  playDig(core, player);
  if (!rented) {
    digIn(core, player, TUNNELS_DIG_IN_TICKS);
    return;
  }
  diggingIn.add(player);
  const task = new core.Task(TUNNELS_DIG_IN_TICKS, player, false);
  task.execute = () => {
    task.stop();
    diggingIn.delete(player);
    if (player.isRegistered?.() === false) return;
    if (rentInstance(api, player)) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, DROPPED_IN_MESSAGE);
  };
  core.TaskManager.submit(task);
}

/** Through the hill: in `ticks` with a spam line, as captured. */
function digIn(core, player, ticks) {
  const { Location, Task, TaskManager } = core;
  if (diggingIn.has(player)) return;
  diggingIn.add(player);
  const task = new Task(ticks, player, false);
  task.execute = () => {
    task.stop();
    diggingIn.delete(player);
    if (player.isRegistered?.() === false || died(player)) return;
    player.moveTo(new Location(MOLE_LAIR_ENTRANCE.x, MOLE_LAIR_ENTRANCE.y, 0));
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, DROPPED_IN_MESSAGE);
  };
  TaskManager.submit(task);
}

function digMoleHill(api, { player }) {
  digIntoLair(api, player);
  return true;
}

function onMoleHill({ MapObjects }, player) {
  const objects = MapObjects.getObjectsAt(player.getLocation(), player.getPrivateArea?.() ?? null);
  return objects.some((object) => object.getId() === MOLE_HILL_ID);
}

/** A spade's Dig on top of a mole hill; anywhere else the click stays open for other digs. */
function digOnMoleHill(api, { player }) {
  if (!onMoleHill(api.core, player)) return false;
  digIntoLair(api, player);
  return true;
}

function inMoleLair(at) {
  return at.getZ() === MOLE_LAIR.z && at.getX() >= MOLE_LAIR.minX && at.getX() <= MOLE_LAIR.maxX
    && at.getY() >= MOLE_LAIR.minY && at.getY() <= MOLE_LAIR.maxY;
}

/**
 * Captured (rsprox 1638 tick 267): "You look inside the mole hill and see no adventurers
 * inside the mole tunnels." One follows the Kalphite Queen's and
 * Sarachnis's captured "one adventurer"; Ours: two or more use the digits, as the scrying
 * pool's capture does.
 */
function lookInsideText(count) {
  if (count === 0) return "You look inside the mole hill and see no adventurers inside the mole tunnels.";
  if (count === 1) return "You look inside the mole hill and see one adventurer inside the mole tunnels.";
  return `You look inside the mole hill and see ${count} adventurers inside the mole tunnels.`;
}

function lookInsideMoleHill({ World }, { player }) {
  let count = 0;
  World.getPlayers().forEach((other) => {
    if (other && inMoleLair(other.getLocation()) && !inInstance(other)) count++;
  });
  player.sendMessage(lookInsideText(count));
}

let InstanceArea = null;

/** A private Mole Hole over the lair's tiles, dark like the public one, ending when its player leaves. */
function instanceClass({ PrivateArea, Boundary }) {
  InstanceArea ??= class GiantMoleInstance extends PrivateArea {
    constructor(owner) {
      super([new Boundary(MOLE_LAIR.minX, MOLE_LAIR.maxX, MOLE_LAIR.minY, MOLE_LAIR.maxY, MOLE_LAIR.z)]);
      this.owner = owner;
      this.boss = null;
      this.respawn = null;
    }

    getName() {
      return "Mole Hole";
    }

    // Attacking in the dark here is refused by Darkness's onCanAttack, which reads the tile, not the area.
    process(mobile) {
      if (mobile.isPlayer?.()) Darkness.processDarknessAt(mobile.getAsPlayer());
    }

    /** Leaving, teleporting, dying or logging out ends the instance with its Mole. */
    postLeave(mobile, logout) {
      if (mobile.isPlayer?.()) {
        const player = mobile.getAsPlayer();
        Darkness.leaveDarkness(player);
        player.setAttribute(INSTANCE_ATTRIBUTE, logout === true);
      }
      super.postLeave(mobile, logout);
      if (this.getPlayers().length === 0 || this.isDestroyed?.()) this.respawn?.stop();
    }
  };
  return InstanceArea;
}

function inInstance(entity) {
  return InstanceArea != null && entity.getPrivateArea?.() instanceof InstanceArea;
}

function isIronman(api, player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode !== "none";
}

function instanceFee(api, player) {
  const id = api.core.CacheDefinitions.getVarbitId(HARD_TIER_VARBIT);
  const hard = id == null ? 0 : Number(player.getPacketSender().getVarbit(id) ?? 0);
  const fee = hard >= 1 ? INSTANCE_DISCOUNTED_FEE : INSTANCE_FEE;
  return isIronman(api, player) ? Math.floor(fee / 2) : fee;
}

/** Takes `fee` coins from the bank tab holding them; false, with nothing taken, when short. */
function takeBankFee({ Bank, ItemIdentifiers }, player, fee) {
  const tab = Bank.getTabForItem(player, ItemIdentifiers.COINS);
  if (tab == null || tab < 0) return false;
  const bank = player.getBank(tab);
  if (bank.getAmount(ItemIdentifiers.COINS) < fee) return false;
  bank.delete(ItemIdentifiers.COINS, fee);
  return true;
}

/** Cache: mole_baby_01/02/03, the public lair's baby moles (npc-spawns.json rows in her lair). */
const BABY_MOLE_IDS = [5780, 5781, 5782];
const SPAWN_ROWS = Array.isArray(NPC_SPAWNS) ? NPC_SPAWNS : Object.values(NPC_SPAWNS).flat();
const BABY_MOLE_SPAWNS = SPAWN_ROWS.filter((row) =>
  BABY_MOLE_IDS.includes(row.id)
  && row.x >= MOLE_LAIR.minX && row.x <= MOLE_LAIR.maxX
  && row.y >= MOLE_LAIR.minY && row.y <= MOLE_LAIR.maxY
  && (row.level ?? 0) === MOLE_LAIR.z);

function spawnInstanceMole(api, area) {
  const { x, y } = INSTANCE_BOSS_SPAWN;
  const npc = api.spawnNpc({ id: api.core.NpcIdentifiers.GIANT_MOLE, x, y, z: 0 });
  if (!npc) return null;
  npc.__skipDefaultRespawn = true;
  area.add(npc);
  area.boss = npc;
  return npc;
}

/** The public lair's baby moles ride along into a rented instance, at their lair tiles. */
function spawnInstanceBabies(api, area) {
  for (const row of BABY_MOLE_SPAWNS) {
    // The public rows carry no wanderRadius, so the spawn loader's default is 5; an
    // explicit spawn without one stands still.
    const wanderRadius = row.wanderRadius ?? 5;
    const npc = api.spawnNpc({ id: row.id, x: row.x, y: row.y, z: MOLE_LAIR.z, wanderRadius });
    if (!npc) continue;
    npc.__skipDefaultRespawn = true;
    npc.__moleBabySpawn = { id: row.id, x: row.x, y: row.y, wanderRadius };
    area.add(npc);
  }
}

/** A baby mole killed in an instance comes back at its tile, on its definition's respawn. */
function respawnInstanceBaby(api, { npc }) {
  const home = npc?.__moleBabySpawn;
  if (!home || !inInstance(npc)) return;
  const area = npc.getPrivateArea();
  const delay = Math.max(1, npc.getDefinition?.()?.getRespawn?.() ?? 25);
  const task = new api.core.Task(delay, area, false);
  task.execute = () => {
    task.stop();
    if (area.isDestroyed?.() === true || area.getPlayers().length === 0) return;
    const baby = api.spawnNpc({ id: home.id, x: home.x, y: home.y, z: MOLE_LAIR.z, wanderRadius: home.wanderRadius ?? 5 });
    if (!baby) return;
    baby.__skipDefaultRespawn = true;
    baby.__moleBabySpawn = home;
    area.add(baby);
  };
  api.core.TaskManager.submit(task);
}

/** Fight-privately on the north-west spade: the light check, then the fee, then in. */
function fightPrivately(api, { player, objectId }) {
  const { core } = api;
  if (objectId !== core.ObjectIdentifiers.SPADE_5) return false;
  if (inInstance(player)) return true;
  rentInstance(api, player);
  return true;
}

/** The light check, then the fee from the bank, then into a new instance; true once in. */
function rentInstance(api, player) {
  const { core } = api;
  const entrance = new core.Location(MOLE_LAIR_ENTRANCE.x, MOLE_LAIR_ENTRANCE.y, 0);
  if (!Darkness.canSeeAt(player, entrance)) {
    player.sendMessage(NEED_LIGHT_MESSAGE);
    return false;
  }
  const fee = instanceFee(api, player);
  const amount = fee.toLocaleString("en-US");
  if (!takeBankFee(core, player, fee)) {
    player.sendMessage(`You need ${amount} coins in your bank to rent a private instance.`);
    return false;
  }
  player.sendMessage(`<col=ef1020>${amount} coins is taken from your bank to rent a private instance.</col>`);
  player.getMovementQueue().reset();
  player.moveTo(entrance);
  const Instance = instanceClass(core);
  const instance = new Instance(player);
  instance.enter(player);
  player.setAttribute(INSTANCE_ATTRIBUTE, true);
  spawnInstanceMole(api, instance);
  spawnInstanceBabies(api, instance);
  pointLocator(core, player);
  return true;
}

/** A kill in an instance: her next life 16 ticks later, while it has a player. */
function respawnInstanceMole(api, { npc }) {
  if (!isGiantMole(api.core, npc) || !inInstance(npc)) return;
  const area = npc.getPrivateArea();
  if (area.boss !== npc) return;
  area.boss = null;
  const task = new api.core.Task(RESPAWN_TICKS, area, false);
  task.execute = () => {
    task.stop();
    if (area.isDestroyed?.() !== true && area.getPlayers().length > 0) spawnInstanceMole(api, area);
  };
  area.respawn = task;
  api.core.TaskManager.submit(task);
}

/** Wiki, Instance (Giant Mole row): the grave of a death in a rented instance is outside its entrance. */
function graveOutsideInstance(event) {
  if (!event.player || !inInstance(event.player)) return;
  event.tile = { x: SPADE_STAND.x, y: SPADE_STAND.y, z: 0 };
}

/** A player who logged out in an instance logs in by the spade. */
function leaveInstanceOnLogin({ Location }, { player }) {
  if (player.getAttribute(INSTANCE_ATTRIBUTE) !== true) return;
  player.setAttribute(INSTANCE_ATTRIBUTE, false);
  if (inMoleLair(player.getLocation())) player.moveTo(new Location(SPADE_STAND.x, SPADE_STAND.y, 0));
}

function climbMoleHoleExit({ Location }, { player, location }) {
  if (location.x !== MOLE_HOLE_ROPE.x || location.y !== MOLE_HOLE_ROPE.y) {
    return false;
  }
  player.moveTo(new Location(MOLE_HOLE_WELL_EXIT.x, MOLE_HOLE_WELL_EXIT.y, 0));
  return true;
}

function watchBurrow(core, { target, hit }) {
  if (!isGiantMole(core, target)) return;
  // Regular attacks, cannonballs and thralls carry the player's source. Poison,
  // reflected damage and magic splashes must not start a dig (splashes apply no hit).
  if (!hit.getSource()?.isPlayer() || hit.isReflected() || hit.getHitmask() === core.HitMask.GREEN) return;
  hit.onApplied(() => tryBurrow(core, target));
}

function tryBurrow(core, target) {
  if (target.getAttribute(BURIED_ATTRIBUTE) != null) return;
  const hitpoints = target.getHitpoints();
  const maxHitpoints = target.getDefinition().getHitpoints();
  if (maxHitpoints <= 0 || hitpoints <= BURROW_HP_FLOOR) return;
  if (
    hitpoints < maxHitpoints * BURROW_MIN_FRACTION ||
    hitpoints > maxHitpoints * BURROW_MAX_FRACTION
  ) return;
  if (core.Misc.getRandom(BURROW_SUBSPOT_COUNT - 1) !== 0) return;
  startBurrow(core, target);
}

function startBurrow(core, npc) {
  const { Animation, Graphic, Task, TaskManager } = core;
  const token = {};
  npc.setAttribute(BURIED_ATTRIBUTE, token);
  npc.setAttribute(BURROWS_ATTRIBUTE, (npc.getAttribute(BURROWS_ATTRIBUTE) ?? 0) + 1);
  npc.getCombat().reset();
  npc.getMovementQueue().reset();
  npc.setUntargetable(true);
  npc.performAnimation(new Animation(BURROW_DOWN_ANIMATION_ID));
  npc.performGraphic(new Graphic(MUD_CLOUD_GRAPHIC_ID));

  // Dug in: hidden once the animation has her underground, then up elsewhere.
  const dig = new Task(DIG_TICKS, npc, false);
  dig.execute = () => {
    dig.stop();
    if (npc.getAttribute(BURIED_ATTRIBUTE) !== token) return;
    npc.setVisible(false);
    const underground = new Task(BURROW_TICKS, npc, false);
    underground.execute = () => {
      underground.stop();
      emerge(core, npc, token);
    };
    TaskManager.submit(underground);
  };
  TaskManager.submit(dig);
}

function emerge(core, npc, token) {
  const { Animation, Graphic } = core;
  if (npc.getAttribute(BURIED_ATTRIBUTE) !== token) {
    return;
  }

  npc.setAttribute(BURIED_ATTRIBUTE, null);
  npc.setUntargetable(false);
  npc.setVisible(true);

  const spot = pickBurrowLocation(core, npc.getLocation());
  if (spot) {
    npc.moveTo(spot);
    settleAt(npc, spot);
  }
  npc.performAnimation(new Animation(BURROW_UP_ANIMATION_ID));
  npc.performGraphic(new Graphic(MUD_HOLE_UP_GRAPHIC_ID));
  npc.setAttribute(SURFACED_TICK_ATTRIBUTE, core.World.getProcessCycle());
}

/** Her resurface spot is home for now: no walk back to the lair spawn, no retreat regeneration. */
function settleAt(npc, spot) {
  if (npc.getAttribute(HOME_ATTRIBUTE) == null) npc.setAttribute(HOME_ATTRIBUTE, npc.getSpawnPosition().clone());
  npc.setSpawnPosition(spot);
  npc.getMovementQueue().reset();
  npc.getMovementCoordinator().updateCoordinator();
}

function pickBurrowLocation({ Misc, Location }, current) {
  const candidates = BURROW_LOCATIONS.filter(
    ([x, y]) => x !== current.getX() || y !== current.getY()
  );
  if (candidates.length === 0) {
    return null;
  }
  const [x, y] = candidates[Misc.getRandom(candidates.length - 1)];
  return new Location(x, y, current.getZ());
}

const LOCATOR_ATTRIBUTE = "giant-mole:locator";
const HINT_ARROW_NPC = 9;
const LOCATOR_SHIELDS = ["falador_shield_hard", "falador_shield_elite"];
let locatorItemIds = null;

function locatorIds(core) {
  if (!locatorItemIds) {
    locatorItemIds = LOCATOR_SHIELDS
      .map((name) => core.CacheDefinitions.getObjId(name))
      .filter((id) => Number.isInteger(id));
  }
  return locatorItemIds;
}

function carriesLocator(core, player) {
  const inventory = player.getInventory();
  const equipment = player.getEquipment();
  return locatorIds(core).some((id) => inventory.contains(id) || equipment.contains(id));
}

function clearLocator(core, player) {
  if (player.getAttribute(LOCATOR_ATTRIBUTE) == null) return;
  player.setAttribute(LOCATOR_ATTRIBUTE, null);
  const varbit = core.CacheDefinitions.getVarbitId("current_hint_arrow");
  if (varbit != null) player.getPacketSender().sendVarbit(varbit, 0);
  player.getPacketSender().clearHintArrow();
}

function moleFor(core, player) {
  const area = player.getPrivateArea?.() ?? null;
  let found = null;
  core.World.getNpcs().forEach((npc) => {
    if (found || !isGiantMole(core, npc)) return;
    if ((npc.getPrivateArea?.() ?? null) !== area) return;
    if (npc.isRegistered?.() === false || npc.getHitpoints() <= 0) return;
    if (!inMoleLair(npc.getLocation())) return;
    found = npc;
  });
  return found;
}

/** Shield 3 or 4, worn or carried, points at her while the player is in her lair. */
function pointLocator(core, player) {
  if (!player) return;
  if (player.isRegistered?.() === false || !inMoleLair(player.getLocation()) || !carriesLocator(core, player)) {
    clearLocator(core, player);
    return;
  }
  const mole = moleFor(core, player);
  if (!mole) {
    clearLocator(core, player);
    return;
  }
  const index = mole.getIndex();
  if (player.getAttribute(LOCATOR_ATTRIBUTE) === index) return;
  player.setAttribute(LOCATOR_ATTRIBUTE, index);
  const sender = player.getPacketSender();
  const varbit = core.CacheDefinitions.getVarbitId("current_hint_arrow");
  if (varbit != null) sender.sendVarbit(varbit, 0);
  sender.clearHintArrow();
  if (varbit != null) sender.sendVarbit(varbit, HINT_ARROW_NPC);
  sender.sendEntityHint(mole);
}

function refreshLocators(core, area) {
  const visit = (player) => {
    if (!player || !inMoleLair(player.getLocation())) return;
    if ((player.getPrivateArea?.() ?? null) !== area) return;
    pointLocator(core, player);
  };
  if (area?.getPlayers) {
    for (const player of area.getPlayers()) visit(player);
    return;
  }
  core.World.getPlayers().forEach((player) => {
    if ((player?.getPrivateArea?.() ?? null) == null) visit(player);
  });
}

function locatorOnMove(core, { player }) {
  pointLocator(core, player);
}

function locatorIfInside(core, { player }) {
  if (player && inMoleLair(player.getLocation())) pointLocator(core, player);
}

/** Login hooks clear the arrow after it is sent. Send it again once they have finished. */
function locatorAfterBootstrap(core, { player }) {
  if (!player || !inMoleLair(player.getLocation())) return;
  player.setAttribute(LOCATOR_ATTRIBUTE, null);
  pointLocator(core, player);
}

function locatorAfterDeath(api, { npc }) {
  if (!isGiantMole(api.core, npc)) return;
  const area = npc.getPrivateArea?.() ?? null;
  refreshLocators(api.core, area);
  const task = new api.core.Task(RESPAWN_TICKS + 1, npc, false);
  task.execute = () => {
    task.stop();
    refreshLocators(api.core, area);
  };
  api.core.TaskManager.submit(task);
}

function revealBuriedMole(core, { npc }) {
  if (!isGiantMole(core, npc)) return;
  npc.setAttribute(DIED_TICK_ATTRIBUTE, core.World.getProcessCycle());
  // Respawn (a clone at the spawn position) where she always has, not where she last came up.
  const home = npc.getAttribute(HOME_ATTRIBUTE);
  if (home) {
    npc.setSpawnPosition(home);
    npc.setAttribute(HOME_ATTRIBUTE, null);
  }
  if (npc.getAttribute(BURIED_ATTRIBUTE) == null) {
    return;
  }
  npc.setAttribute(BURIED_ATTRIBUTE, null);
  npc.setUntargetable(false);
  npc.setVisible(true);
}

module.exports = {
  bossFight,
  name: "GiantMole",
  description: "The Giant Mole in the Falador Mole Hole: melee only, burrowing to fixed resurface spots between 5% and 50% hitpoints.",
  members: true,
  register(api) {
    api.onItemOnObject("Spade", "Mole hill", digMoleHill.bind(null, api));
    for (const spade of SPADES) api.onItemAction(spade, { Dig: digOnMoleHill.bind(null, api) });
    api.onObjectInteraction("Mole hill", { "Look-inside": lookInsideMoleHill.bind(null, api.core) });
    api.onObjectFirstClick(api.core.ObjectIdentifiers.ROPE_17, climbMoleHoleExit.bind(null, api.core));
    api.onObjectInteraction("Spade", { "Fight-privately": fightPrivately.bind(null, api) });
    api.persistAttribute(INSTANCE_ATTRIBUTE, false);
    api.onPlayerLogin(leaveInstanceOnLogin.bind(null, api.core));
    api.onNpcDeath(respawnInstanceMole.bind(null, api));
    api.onNpcDeath(respawnInstanceBaby.bind(null, api));
    api.onCustomEvent("gravestones:grave-location", graveOutsideInstance);
    api.onCustomEvent("combat:damage-apply", watchBurrow.bind(null, api.core));
    api.onNpcBeforeDeath(revealBuriedMole.bind(null, api.core));
    api.onNpcDeath(locatorAfterDeath.bind(null, api));
    api.onPlayerLocationChange(locatorOnMove.bind(null, api.core));
    api.onPlayerLogin(locatorIfInside.bind(null, api.core));
    api.onCustomEvent("player:bootstrap-complete", locatorAfterBootstrap.bind(null, api.core));
    api.onCustomEvent("equipment:changed", locatorIfInside.bind(null, api.core));
    api.onCustomEvent("inventory:acquired", locatorIfInside.bind(null, api.core));
    api.onServerStartup(setRespawn.bind(null, api.core));
  },
  BURROWS_ATTRIBUTE,
  SURFACED_TICK_ATTRIBUTE,
  DIED_TICK_ATTRIBUTE,
  HOME_ATTRIBUTE,
  INSTANCE_ATTRIBUTE,
  MOLE_HILL_ID,
  NEED_LIGHT_MESSAGE,
  DROPPED_IN_MESSAGE,
};
