// The way in (Wiki: King Black Dragon Lair, Lava Maze Dungeon): the Lava Maze ladder (3017, 3849)
// leads down to a small poison spider room, whose lever (3067, 10253) teleports into the lair. The
// lair's lever (2271, 4680) teleports back beside the spider room's lever, and that room's ladder
// (3069, 10256) climbs back up to the Lava Maze. Landing tiles as the Shortest Path plugin's
// transports record them; the entrance lever's pull, as rsprox_transcripts/242/900155.txt records it
// (docs/king-black-dragon.md).
const KBD_LADDER_DOWN_OBJECT_ID = 18987; // wildymirrorladdertop1
const KBD_LADDER_UP_OBJECT_ID = 18988; // wildymirrorladder1
const KBD_ENTRANCE_LEVER_OBJECT_ID = 1816; // dragonkinginlever
const KBD_LAIR_LEVER_OBJECT_ID = 1817; // dragonkingoutlever

const KING_BLACK_DRAGON_LAIR = [2271, 4680, 0];
const LAIR_BOUNDS = Object.freeze({ minX: 2240, maxX: 2303, minY: 4672, maxY: 4735, z: 0 });
const SPIDER_ROOM_LADDER_LANDING = [3069, 10255, 0];
const SPIDER_ROOM_LEVER_LANDING = [3067, 10254, 0];
const ENTRANCE_LEVER_TILE = [3067, 10253, 0];
const LAVA_MAZE_LADDER_LANDING = [3016, 3849, 0];
// The entrance lever's lines, both spam (rsprox_transcripts/242/900155.txt ticks 1109 and 1114).
// The lair lever's pull and landing lines are both spam (rsprox.com recording
// 4e067f435fb347878b852d8f71da2924, rev 243, ticks 1455 and 1460).
const PULL_MESSAGE = { spam: "You pull the lever..." };
const INTO_LAIR_MESSAGE = { spam: "... and teleport into the Dragon's lair." };
const OUT_OF_LAIR_MESSAGE = { spam: "... and teleport out of the Dragon's lair." };

const Banks = require("./Banks.Bosses");
const { DragonfireProtectionTier, emitDragonfireBreath, getDragonfireProtectionTier, sendDragonfireMessages } = require("../combat/DragonfireProtection");

const Echo = require("./kingblackdragon/Echo.KingBlackDragon");
const Instance = require("./kingblackdragon/Instance.KingBlackDragon");

const Breath = {
  DRAGON: 0,
  ICE: 1,
  POISON: 2,
  SHOCK: 3,
};

/**
 * Wiki (Dragonfire/King_Black_Dragon): maximum damage of the fiery breath and of the three
 * special breaths, by the protection the player has. The plugin resolves KBD's dragonfire
 * itself because his table (65/50) is higher than the chromatic dragons' (50).
 */
const FIERY_BREATH_MAX = Object.freeze({
  unprotected: 65,
  shield: 15,
  prayer: 20,
  shieldPrayer: 15,
  antifire: 50,
  superAntifire: 0,
  shieldAntifire: 0,
  shieldSuperAntifire: 0,
  prayerAntifire: 5,
  prayerSuperAntifire: 0,
  shieldPrayerAntifire: 0,
  shieldPrayerSuperAntifire: 0,
});
const SPECIAL_BREATH_MAX = Object.freeze({
  unprotected: 50,
  shield: 10,
  prayer: 15,
  shieldPrayer: 10,
  antifire: 50,
  superAntifire: 50,
  shieldAntifire: 10,
  shieldSuperAntifire: 10,
  prayerAntifire: 15,
  prayerSuperAntifire: 15,
  shieldPrayerAntifire: 10,
  shieldPrayerSuperAntifire: 10,
});

/** Wiki: shock drains two levels from every stat, poison starts at 8, ice freezes 10 ticks. */
const SHOCK_DRAIN = 2;
/** Severity, which poisonEntity takes: hit x 5 (the first hit is 8). */
const POISON_SEVERITY = 40;
const ICE_FREEZE_TICKS = 10;
/** Wiki (Mod Ash): 1/2 unprotected, 1/8 with a shield and/or Protect from Magic. */
const EFFECT_DENOMINATOR_PROTECTED = 7;
const EFFECT_DENOMINATOR_UNPROTECTED = 1;

const BURN_MESSAGE = "You're horribly burnt by the dragon fire!";
const SHIELD_MESSAGE = "Your shield absorbs most of the dragon fire!";
const PRAYER_MESSAGE = "Your prayers resist some of the dragon fire!";
const ANTIFIRE_MESSAGE = "Your antifire potion helps to protect you from the dragon's breath!";
const SUPER_ANTIFIRE_MESSAGE = "Your super antifire potion completely protects you from the dragon fire!";

function breathMax(special, { shield, prayer, tier }) {
  const superAntifire = tier >= DragonfireProtectionTier.SUPER_ANTIFIRE;
  const antifire = tier >= DragonfireProtectionTier.ANTIFIRE;
  const table = special ? SPECIAL_BREATH_MAX : FIERY_BREATH_MAX;
  if (shield && prayer && superAntifire) return table.shieldPrayerSuperAntifire;
  if (shield && prayer && antifire) return table.shieldPrayerAntifire;
  if (shield && superAntifire) return table.shieldSuperAntifire;
  if (shield && antifire) return table.shieldAntifire;
  if (prayer && superAntifire) return table.prayerSuperAntifire;
  if (prayer && antifire) return table.prayerAntifire;
  if (shield && prayer) return table.shieldPrayer;
  if (shield) return table.shield;
  if (prayer) return table.prayer;
  if (superAntifire) return table.superAntifire;
  if (antifire) return table.antifire;
  return table.unprotected;
}

function sendBreathMessages(player, { shield, prayer, tier }) {
  const superAntifire = tier >= DragonfireProtectionTier.SUPER_ANTIFIRE;
  if (superAntifire) {
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, SUPER_ANTIFIRE_MESSAGE);
    return;
  }
  if (shield) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, SHIELD_MESSAGE);
  else if (prayer) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, PRAYER_MESSAGE);
  else player.sendMessage(BURN_MESSAGE);
  if (tier >= DragonfireProtectionTier.ANTIFIRE) {
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, ANTIFIRE_MESSAGE);
  }
}

function drainAllStats(player, core) {
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) {
    if (skill === core.Skill.HITPOINTS) continue;
    skills.decreaseCurrentLevel(skill, SHOCK_DRAIN, 1);
  }
}

let api = null;
let core = null;
let Location, Misc, PendingHit, Projectile, CombatEquipment;
let PrayerHandler;
let CombatFactory;
const ECHO_BOSS = "king-black-dragon";
const ECHO_INSIDE_ATTRIBUTE = "king-black-dragon:echo-inside";
const echoSessions = new Map();

function hasEchoSession(player) {
  return echoSessions.has(player);
}

/** The Echo King Black Dragon: the normal one's breath tables, protection and effects, fighting as
 * kingblackdragon/Echo.KingBlackDragon.js says (six breaths, no melee, the brood at half health, the enrage).
 * Wiki does not specify an Echo breath cap, so the normal 65/50 tables remain. EchoBosses gives this instance the
 * Echo HP, stats and attack speed. */
function startEcho(request) {
  if (request.boss !== ECHO_BOSS || request.handled) return;
  request.handled = true;
  const { player } = request;
  if (echoSessions.has(player)) return;
  // "Yes." is answered at the spider room's lever: it is pulled as for the normal lair, and the
  // private lair is made when the teleport lands. Another player's pull may have it down while the
  // prompt was open: its down loc has no options, so nothing happens, as for a click on it (without
  // the lever, lever:teleport would teleport plainly, with no pull and no lines).
  const lever = entranceLever();
  if (!lever) return;
  api.emitCustomEvent("lever:teleport", {
    player,
    object: lever,
    message: PULL_MESSAGE,
    landed: INTO_LAIR_MESSAGE,
    destination: new Location(...KING_BLACK_DRAGON_LAIR),
    onArrival: () => beginEcho(player),
  });
}

function echoLair(player) {
  const { PrivateArea, Boundary } = core;
  return new (class extends PrivateArea {
    constructor() { super([new Boundary(LAIR_BOUNDS.minX, LAIR_BOUNDS.maxX, LAIR_BOUNDS.minY, LAIR_BOUNDS.maxY, LAIR_BOUNDS.z)]); }
    isMulti() { return true; }
    postLeave(mobile, logout) {
      if (mobile === player) {
        if (logout) player.setLocation(new Location(...SPIDER_ROOM_LEVER_LANDING));
        const current = echoSessions.get(player);
        if (current?.area === this) endEcho(current);
      }
      super.postLeave(mobile, logout);
    }
  })();
}

// Keep the lair and its loot, but give each King its own claim and combat state.
// Old breath callbacks still point to the completed fight, even on a fast respawn.
function beginEcho(player, previous) {
  if (echoSessions.get(player) !== previous) return;
  if (previous) {
    if (previous.ended || player.getPrivateArea() !== previous.area || player.getHitpoints() <= 0) return;
    api.emitCustomEvent("echo-boss:release", { player, token: previous.token });
    previous.token = null;
  }
  const claim = { player, boss: ECHO_BOSS, token: null };
  api.emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return;
  const session = { player, token: claim.token, variant: "echo", role: "boss", npc: null, ended: false };
  echoSessions.set(player, session);
  try {
    session.area = previous?.area ?? echoLair(player);
    session.npc = api.spawnNpc({ id: core.NpcIdentifiers.KING_BLACK_DRAGON, x: 2269, y: 4697, z: 0, owner: player, ownerOnly: true, wanderRadius: 0 });
    if (!session.npc) throw new Error("Echo KBD spawn failed");
    session.npc.__skipDefaultRespawn = true;
    session.npc.__kbdEchoSession = session;
    session.area.add(session.npc);
    const configure = { player, boss: ECHO_BOSS, role: "boss", npc: session.npc, token: session.token, configured: false };
    api.emitCustomEvent("echo-boss:configure", configure);
    if (!configure.configured) throw new Error("Echo KBD could not be configured");
    Echo.begin(session);
    if (previous) return;
    session.area.enter(player);
    player.moveTo(new Location(...KING_BLACK_DRAGON_LAIR));
    player.setAttribute(ECHO_INSIDE_ATTRIBUTE, true);
  } catch (error) {
    endEcho(session);
    // Landed in the public lair without the private one: back beside the lever, as before the pull.
    player.moveTo(new Location(...SPIDER_ROOM_LEVER_LANDING));
    player.sendMessage("The Echo encounter could not be started.");
  }
}

function endEcho(session) {
  if (!session || session.ended) return;
  session.ended = true;
  if (session.pools) Echo.clearPools(session);
  echoSessions.delete(session.player);
  session.player.setAttribute(ECHO_INSIDE_ATTRIBUTE, null);
  session.player.getCombat().reset();
  session.player.getCombat().getHitQueue().clear();
  session.npc?.getCombat().reset();
  session.npc?.getCombat().getHitQueue().clear();
  if (session.area) {
    core.TaskManager.cancelTasks(session.area);
    session.area.destroy();
  }
  if (session.token) api.emitCustomEvent("echo-boss:release", { player: session.player, token: session.token });
}

function echoDeath({ npc }) {
  const session = npc?.__kbdEchoSession;
  if (!session || session.ended || session.completed || npc !== session.npc) return; // the brood's deaths do not complete the fight
  session.completed = true;
  Echo.clearPools(session);
  Echo.clearBrood(session);
  api.emitCustomEvent("echo-boss:completed", { player: session.player, boss: ECHO_BOSS, token: session.token, npcs: [npc], location: Projectile.centreOf(npc) });
  Instance.scheduleRespawn(session.area, npc, () => beginEcho(session.player, session));
}
function echoLogout({ player }) {
  const session = echoSessions.get(player);
  if (session) player.setLocation?.(new Location(...SPIDER_ROOM_LEVER_LANDING));
  endEcho(session);
}
function echoPlayerDeath({ player }) { endEcho(echoSessions.get(player)); }
/** A death in the echo's copy leaves the grave by the lever (Wiki, Instance: a private King Black Dragon). */
function graveOutside(request) {
  if (!echoSessions.has(request.player)) return;
  const [x, y, z = 0] = SPIDER_ROOM_LEVER_LANDING;
  request.tile = { x, y, z };
}

function echoShutdown() { for (const session of [...echoSessions.values()]) echoLogout({ player: session.player }); }
function echoLogin({ player }) {
  if (!player.getAttribute(ECHO_INSIDE_ATTRIBUTE)) return;
  player.setAttribute(ECHO_INSIDE_ATTRIBUTE, null);
  player.moveTo(new Location(...SPIDER_ROOM_LEVER_LANDING));
}

/** The Lava Maze ladder: down to the spider room, not into the lair. */
function climbDownToSpiderRoom({ player }) {
  api.emitCustomEvent("ladders:climbDown", { player, destination: new Location(...SPIDER_ROOM_LADDER_LANDING) });
  return true;
}

/** The spider room's ladder: back up to the Lava Maze. */
function climbUpToLavaMaze({ player }) {
  api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(...LAVA_MAZE_LADDER_LANDING) });
  return true;
}

/**
 * The spider room's lever into the lair; a league character carrying the echo orb is asked first
 * ("echo-boss:entry"). Its Private option is handled by kingblackdragon/Instance.KingBlackDragon.js;
 * Commune is not implemented.
 */
function pullEntranceLever({ player, object }) {
  const entry = { player, boss: "king-black-dragon", enter: () => teleportIntoLair(player, object), handled: false };
  api.emitCustomEvent("echo-boss:entry", entry);
  if (!entry.handled) entry.enter();
  return true;
}

/**
 * Both levers are pulled as the entrance lever's capture shows: the pull, the lever flipping down,
 * then the teleport (lever:teleport given the lever plays the Wilderness levers' captured sequence).
 */
function teleportIntoLair(player, lever) {
  api.emitCustomEvent("lever:teleport", {
    player,
    object: lever,
    message: PULL_MESSAGE,
    landed: INTO_LAIR_MESSAGE,
    destination: new Location(...KING_BLACK_DRAGON_LAIR),
    // The easy Wilderness Diary's "Enter the King Black Dragon's lair.", once the teleport has landed.
    onArrival: () => api.emitCustomEvent("diary:task", { player, diary: "wilderness", task: "enter-the-king-black-dragon-s-lair" }),
  });
}

/** The lair's lever, back out beside the spider room's lever. */
function pullLairLever({ player, object }) {
  const payload = {
    player,
    object,
    message: PULL_MESSAGE,
    landed: OUT_OF_LAIR_MESSAGE,
    destination: new Location(...SPIDER_ROOM_LEVER_LANDING),
  };
  if (Instance.inInstance(player)) payload.onArrival = () => Instance.leave(player);
  api.emitCustomEvent("lever:teleport", payload);
  return true;
}

/** The spider room's lever on the map, for the echo orb prompt's "Yes." (which has no click event). */
function entranceLever() {
  const [x, y, z] = ENTRANCE_LEVER_TILE;
  return core.MapObjects?.get?.(KBD_ENTRANCE_LEVER_OBJECT_ID, new Location(x, y, z), null) ?? undefined;
}

/** The combat method, built on api.core's classes. */
function combatClass(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ({ Location, Misc, PendingHit, Projectile, CombatEquipment } = pluginApi.core);
  PrayerHandler = pluginApi.getPrayerHandler();
  CombatFactory = pluginApi.getCombatFactory();
  const { Animation, CombatMethod, CombatType } = pluginApi.core;

  class KingBlackDragonCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.currentAttackType = CombatType.MAGIC;
      this.currentBreath = Breath.DRAGON;
    }

    start(character, target) {
      const echo = character.__kbdEchoSession;
      if (echo && echo.npc === character) {
        // Standard dragonfire is a hit, so the method is a magic one; the other breaths act on their own ticks.
        this.currentAttackType = CombatType.MAGIC;
        this.currentBreath = Breath.DRAGON;
        Echo.start(echo, character, target);
        return;
      }
      if (this.currentAttackType === CombatType.MAGIC) {
        character.performAnimation(new Animation(84));
        let projectileId = 393;
        switch (this.currentBreath) {
          case Breath.DRAGON:
            projectileId = 393;
            break;
          // The cache names 395 dragon_ranged_ice_attack and 396 dragon_ranged_lightning_attack (Vorkath's icy breath is 395: rsprox 227/127).
          case Breath.ICE:
            projectileId = 395;
            break;
          case Breath.POISON:
            projectileId = 394;
            break;
          case Breath.SHOCK:
            projectileId = 396;
            break;
          default:
            break;
        }
        // Leaves the head (43) for the target's chest (31), not the ground for their scalp.
        Projectile.createProjectile(
          character,
          target,
          projectileId,
          40,
          Projectile.arrivalCycles(character, target),
          43,
          31
        ).sendProjectile();
      } else if (this.currentAttackType === CombatType.MELEE) {
        character.performAnimation(new Animation(91));
      }
    }

    attackDistance() {
      return 8;
    }

    type() {
      return this.currentAttackType;
    }

    hits(character, target) {
      const echo = character.__kbdEchoSession;
      if (echo && echo.npc === character && !Echo.isStandard(echo)) return [];
      // The burn lands when the fire does, not before it.
      const hitDelay = echo?.npc === character ? Echo.flightTicks(echo) :
        this.currentAttackType === CombatType.MAGIC ? Projectile.arrivalTicks(character, target) : 1;
      if (this.currentAttackType !== CombatType.MAGIC) {
        return [new PendingHit(character, target, this, hitDelay)];
      }

      const special = this.currentBreath !== Breath.DRAGON;
      const hit = new PendingHit(character, target, this, { delay: hitDelay, rollAccuracy: false });
      // The breath's own table replaces the generic magic roll (and its protection stage).
      hit.markProtectionBypassed();
      if (!target.isPlayer()) {
        hit.setTotalDamage(Misc.randomInclusive(0, special ? SPECIAL_BREATH_MAX.unprotected : FIERY_BREATH_MAX.unprotected));
        return [hit];
      }

      const player = target.getAsPlayer();
      const shield = CombatEquipment.hasDragonProtectionGear(player);
      const prayer = PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MAGIC);
      const tier = getDragonfireProtectionTier(player);
      const damage = Misc.randomInclusive(0, breathMax(special, { shield, prayer, tier }));
      hit.setTotalDamage(damage);
      sendBreathMessages(player, { shield, prayer, tier });
      // Wiki (Dragonfire shield): each adult dragon's dragonfire attack charges a worn shield.
      sendDragonfireMessages(player, emitDragonfireBreath(character, player, []));

      // Wiki: a special breath has a 1/2 chance of its effect unprotected, 1/8 with a
      // shield and/or Protect from Magic, and only on a hit that dealt damage.
      if (special && damage > 0) {
        const denominator = shield || prayer ? EFFECT_DENOMINATOR_PROTECTED : EFFECT_DENOMINATOR_UNPROTECTED;
        if (Misc.randomInclusive(0, denominator) === 0) {
          switch (this.currentBreath) {
            case Breath.ICE:
              CombatFactory.freezeTicks(player, ICE_FREEZE_TICKS, "You're chilled to the bone by the dragon's icy breath!", null, "icy-breath");
              break;
            case Breath.POISON:
              CombatFactory.poisonEntity(player, POISON_SEVERITY);
              break;
            case Breath.SHOCK:
              drainAllStats(player, core);
              break;
            default:
              break;
          }
        }
      }
      return [hit];
    }

    finished(character, target) {
      const echo = character.__kbdEchoSession;
      if (echo && echo.npc === character) {
        Echo.choose(echo);
        return;
      }
      // Distance from the dragon's body, not its south-west corner: standing at its east
      // side read as 5 tiles away, so it breathed on you point blank instead of biting.
      // In melee range he bites a third of the time and breathes the rest (1/3 fire, 1/3
      // one of the specials), never the other way round (Wiki, Mod Ash).
      if (character.calculateDistance(target) <= 1 && Misc.randomInclusive(0, 2) === 0) {
        this.currentAttackType = CombatType.MELEE;
      } else {
        this.currentAttackType = CombatType.MAGIC;
      }
      if (this.currentAttackType === CombatType.MAGIC) {
        // Wiki (Mod Ash): 50% fiery breath, otherwise the three special breaths equally often.
        if (Misc.randomInclusive(0, 1) === 0) {
          this.currentBreath = Breath.DRAGON;
        } else {
          this.currentBreath = [Breath.ICE, Breath.POISON, Breath.SHOCK][Misc.randomInclusive(0, 2)];
        }
      }
    }
  }

  return KingBlackDragonCombatMethod;
}

let KBD_IDS = new Set();

/**
 * Only his toxic breath poisons, starting at 8, and hits() applies that itself. The shared
 * roll for a poisonous definition (severity for a 6 start) must not also poison on his
 * fiery, icy or shocking breaths, or on his bite (Wiki: King Black Dragon, Attack styles).
 */
function npcPoison(event) {
  if (!event || event.handled) return;
  const attacker = event.attacker;
  const id = attacker?.getRealId?.() ?? attacker?.getId?.();
  if (KBD_IDS.has(id)) event.handled = true;
}

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: "King Black Dragon",
  restingStyle: "melee",
  bank: Banks.EDGEVILLE,
  lair: LAIR_BOUNDS,
  // Ours: where to wait for it, out of sight of the lever.
  centre: [2271, 4689, 0],
  entrance: { object: KBD_ENTRANCE_LEVER_OBJECT_ID, tile: SPIDER_ROOM_LEVER_LANDING, options: { public: "Pull" } },
  exit: { object: KBD_LAIR_LEVER_OBJECT_ID, option: "Pull" },
};

module.exports = {
  bossFight,
  name: "KingBlackDragon",
  description: "The King Black Dragon: the Lava Maze ladder, the spider room's lever into the lair and the lair's lever out, and the fight with dragonfire checked against antifire protection.",
  members: true,
  register(pluginApi) {
    const { NpcIdentifiers } = pluginApi.core;
    KBD_IDS = new Set([
      NpcIdentifiers.KING_BLACK_DRAGON, NpcIdentifiers.KING_BLACK_DRAGON_2,
      NpcIdentifiers.KING_BLACK_DRAGON_3, NpcIdentifiers.KING_BLACK_DRAGON_4,
    ].filter((id) => Number.isInteger(id)));
    pluginApi.onCustomEvent("combat:npc-poison", npcPoison);
    pluginApi.registerNpcCombatMethodProvider(
      [NpcIdentifiers.KING_BLACK_DRAGON, NpcIdentifiers.KING_BLACK_DRAGON_2, NpcIdentifiers.KING_BLACK_DRAGON_3],
      combatClass(pluginApi),
    );
    Echo.init(pluginApi, {
      drain: (player, amount) => {
        const skills = player.getSkillManager();
        for (const skill of core.Skill.values()) if (skill !== core.Skill.HITPOINTS) skills.decreaseCurrentLevel(skill, amount, skill === core.Skill.PRAYER ? 0 : 1);
      },
      freeze: (player, ticks) => CombatFactory.freezeTicks(player, ticks, null, null, "icy-breath"),
      envenom: (player) => CombatFactory.poisonEntity(player, 6, 2),
      dragonfire: (player, attacker) => {
        const shield = CombatEquipment.hasDragonProtectionGear(player);
        const tier = getDragonfireProtectionTier(player);
        sendBreathMessages(player, { shield, prayer: false, tier });
        sendDragonfireMessages(player, emitDragonfireBreath(attacker, player, []));
        return Misc.randomInclusive(0, breathMax(false, { shield, prayer: false, tier }));
      },
    });
    pluginApi.onObjectFirstClick(KBD_LADDER_DOWN_OBJECT_ID, climbDownToSpiderRoom);
    pluginApi.onObjectFirstClick(KBD_LADDER_UP_OBJECT_ID, climbUpToLavaMaze);
    pluginApi.onObjectFirstClick(KBD_ENTRANCE_LEVER_OBJECT_ID, pullEntranceLever);
    pluginApi.onObjectFirstClick(KBD_LAIR_LEVER_OBJECT_ID, pullLairLever);
    Instance.init(pluginApi, { hasOtherSession: hasEchoSession });
    pluginApi.persistAttribute(ECHO_INSIDE_ATTRIBUTE, undefined, { boundToPlace: true });
    pluginApi.onCustomEvent("echo-boss:start", startEcho);
    pluginApi.onNpcDeath(echoDeath);
    pluginApi.onPlayerLogout(echoLogout);
    pluginApi.onPlayerDeath(echoPlayerDeath);
    pluginApi.onPlayerLogin(echoLogin);
    pluginApi.onCustomEvent("gravestones:grave-location", graveOutside);
    pluginApi.onServerShutdown(echoShutdown);
  },
  _test: { breathMax, FIERY_BREATH_MAX, SPECIAL_BREATH_MAX, DragonfireProtectionTier, npcPoison },
};
