/**
 * The Creature Graveyard (Wiki: Mage_Training_Arena/Creature_Graveyard, Bones_(Creature_Graveyard),
 * Animals'_bones, Food_chute, Graveyard_Guardian, Bones_to_Bananas, Bones_to_Peaches):
 * - Bones to Bananas (Magic 15) to go in;
 * - the bone piles give animals' bones; each pile type gives the next kind after every four taken
 *   from it (kept per player), kinds 1 to 4 turning into that many fruit;
 * - Bones to Bananas turns every animals' bone carried into bananas, Bones to Peaches (once
 *   unlocked from the Rewards Guardian) into peaches, a cast's runes and XP at a time;
 * - the food chute takes all the fruit: 1 Graveyard Pizazz Point per 16 (a peach counts as 2, the
 *   rest a chance of one more), at most 3 points a deposit, 5 Magic XP a banana and 10 a peach for
 *   all of it; every point earns a rune, given on leaving in turn from water, earth, nature, death
 *   and blood; the deposit, an empty-handed one and the leaving summary are message boxes;
 * - fruit, the bones the spells turn into fruit, clue scrolls and caskets can't be taken in;
 * - the room's bones and fruit never leave it (they go without a word, rsprox 1757); logging out
 *   keeps them and the trip so far (since 8 May 2024); teleports out are refused (Wiki).
 * - the falling bones: every 10 ticks 40 open-floor tiles show a bone (graphics 520-523) and a
 *   player still on one 3 ticks later takes 2 damage with a human_hit sound; they can be stepped
 *   away from, and a player with the deposit's message box still open takes none (Wiki, rsprox 1757).
 * Sounds, animations, messages and the bones are as captured (rsprox 1757, rev 227; see the graveyard data).
 * Bones to Bananas' sound isn't captured: the Wiki's List of sound IDs gives 114 for both spells.
 * Death costs 10 Graveyard points (Wiki), handled by the shared safe-death policy.
 */
const Entering = require("../../combat/EnteringInCombat");
const Common = require("./Common.MageTrainingArena");

const { PEACHES_UNLOCKED_ATTRIBUTE } = Common;
const PILE_COUNT_ATTRIBUTE = (pile) => `mage-training-arena:bone-pile-${pile}`;
const RUNES_OWED_ATTRIBUTE = "mage-training-arena:graveyard-runes";
/** The trip's fruit portions and points, for the leaving summary (kept over a logout, as the runes owed). */
const TRIP_FRUIT_ATTRIBUTE = "mage-training-arena:graveyard-trip-fruit";
const TRIP_POINTS_ATTRIBUTE = "mage-training-arena:graveyard-trip-points";
const BONES = ["bones1", "bones2", "bones3", "bones4"];

const graveyard = { area: null };
/** Each player's repeating bones task, and the room's open tiles (read once from the map). */
const rains = new Map();
let openTiles = [];

const inGraveyard = (location) => Common.inBox(location, Common.data.graveyard.bounds);

// --- The piles

/** The bone pile type (1-4) of a loc, or 0. */
function pileOf(objectId) {
  const { locs } = Common.ids;
  return [locs.bonePile1, locs.bonePile2, locs.bonePile3, locs.bonePile4].indexOf(objectId) + 1;
}

/** What this pile type gives the player next: its own kind, moving on every 4 taken. */
function nextBone(player, pile) {
  const taken = Number(player.getAttribute(PILE_COUNT_ATTRIBUTE(pile))) || 0;
  return BONES[(pile - 1 + Math.floor(taken / Common.data.graveyard.bonesPerChange)) % BONES.length];
}

function grab({ player, objectId }) {
  const pile = pileOf(objectId);
  if (!pile) return false;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() === 0) {
    player.sendMessage(Common.message("inventoryFull"));
    return true;
  }
  inventory.adds(Common.ids.items[nextBone(player, pile)], 1);
  player.getPacketSender().sendSoundEffect(Common.data.graveyard.pickSound, 1, 0, 255);
  const key = PILE_COUNT_ATTRIBUTE(pile);
  player.setAttribute(key, ((Number(player.getAttribute(key)) || 0) + 1) % (BONES.length * Common.data.graveyard.bonesPerChange));
  return true;
}

// --- The spells

let spells = null;
const LEARN_AT_ARENA = "You can only learn this spell from the Mage Training Arena.";
/** A magic tablet breaking (rsprox_transcripts/229/02804.txt: synth 979 at delay 14). */
const TABLET_BREAK_SOUND = { id: 979, delay: 14 };

/** The two bones spells as Spells, so their runes, staves and level checks are the engine's. */
function defineSpells() {
  const { Spell, Item, CacheDefinitions } = Common.core;
  const out = {};
  for (const [name, data] of Object.entries(Common.data.graveyard.spells)) {
    const widget = CacheDefinitions.getSpellByName(name);
    out[name] = new (class extends Spell {
      spellId() { return widget?.widgetId ?? -1; }
      levelRequired() { return data.level; }
      baseExperience() { return data.xp; }
      itemsRequired() { return data.runes.map(([rune, amount]) => new Item(Common.ids.items[rune], amount)); }
      equipmentRequired() { return []; }
      startCast() {}
    })();
    out[name].data = data;
  }
  return out;
}

/** The fruit animals' bones of each kind turn into: kind n gives n. */
function fruitFor(player) {
  const inventory = player.getInventory();
  return BONES.reduce((sum, key, i) => sum + inventory.getAmount(Common.ids.items[key]) * (i + 1), 0);
}

/** "spell:cast" (emitSpellCast): the bones spells in the room work on the animals' bones. */
function castBonesSpell(event) {
  const { player, spellName } = event;
  spells ??= defineSpells();
  if (!inGraveyard(player.getLocation())) {
    // Wiki (Bones to Peaches): bought from the Arena's Rewards Guardian before it can be cast anywhere. Outside the
    // room the spellbook's own handler would cast it; refuse it there too (live's wording for a spell the Arena
    // teaches, rsprox_transcripts/237/01105.txt tick 15940, a Leagues VI world).
    if (spells[spellName]?.data.unlock && player.getAttribute(PEACHES_UNLOCKED_ATTRIBUTE) !== true) {
      event.handled = true;
      player.sendMessage(LEARN_AT_ARENA);
    }
    return;
  }
  const spell = spells[spellName];
  if (!spell) return;
  event.handled = true;
  if (spell.data.unlock && player.getAttribute(PEACHES_UNLOCKED_ATTRIBUTE) !== true) {
    player.sendMessage(Common.message("peachesLocked"));
    return;
  }
  if (fruitFor(player) <= 0) {
    player.sendMessage(Common.message("noBones"));
    return;
  }
  if (!spell.canCast(player, true)) return;
  turnBonesToFruit(player, spell.data.fruit);
  const { Animation, Graphic, GraphicHeight, Skill } = Common.core;
  player.performAnimation(new Animation(722));
  player.performGraphic(new Graphic(141, 0, GraphicHeight.MIDDLE));
  player.getSkillManager().addExperiences(Skill.MAGIC, spell.baseExperience());
  if (spell.data.sound) player.getPacketSender().sendSoundEffect(spell.data.sound, 1, 0, 255);
}

/**
 * Every animals' bone carried becomes its kind's fruit. Room for the fruit (after the runes or the tablet, which
 * may free a slot): the bones' own slots and any free ones; what doesn't fit is lost, as in OSRS.
 */
function turnBonesToFruit(player, fruitKey) {
  const inventory = player.getInventory();
  const fruit = fruitFor(player);
  const bones = BONES.reduce((sum, key) => sum + inventory.getAmount(Common.ids.items[key]), 0);
  const made = Math.min(fruit, bones + inventory.getFreeSlots());
  for (const key of BONES) {
    const id = Common.ids.items[key];
    const amount = inventory.getAmount(id);
    if (amount > 0) inventory.deleteNumber(id, amount);
  }
  inventory.adds(Common.ids.items[fruitKey], made);
}

/**
 * Break on a Bones to bananas or Bones to peaches tablet inside the Graveyard: the spell on the animals' bones,
 * without runes or experience. Wiki (Bones to peaches (tablet)): the peaches tablet works here only once the spell
 * is unlocked, else "You have to unlock that spell to use it inside of Mage Training Arena." The tablet's
 * animation, spotanim and sounds are the ones captured outside (rsprox_transcripts/229/02804.txt, see
 * BonesTablets.plugin.js); no recording breaks one in the room. Outside the room it falls through to that plugin.
 */
function breakTablet({ player, itemId }, spellName) {
  if (!inGraveyard(player.getLocation())) return false;
  spells ??= defineSpells();
  const spell = spells[spellName];
  if (spell.data.unlock && player.getAttribute(PEACHES_UNLOCKED_ATTRIBUTE) !== true) {
    player.sendMessage(Common.message("peachesLocked"));
    return true;
  }
  if (fruitFor(player) <= 0) {
    player.sendMessage(Common.message("noBones"));
    return true;
  }
  player.getInventory().deleteNumber(itemId, 1);
  turnBonesToFruit(player, spell.data.fruit);
  const { Animation, Graphic, GraphicHeight } = Common.core;
  player.performAnimation(new Animation(722));
  player.performGraphic(Graphic.atHeight(141, GraphicHeight.SPELL_CAST));
  player.getPacketSender().sendSoundEffect(TABLET_BREAK_SOUND.id, 1, TABLET_BREAK_SOUND.delay, 255);
  if (spell.data.sound) player.getPacketSender().sendSoundEffect(spell.data.sound, 1, 0, 255);
  return true;
}

function breakBananasTablet(event) {
  return breakTablet(event, "Bones to Bananas");
}

function breakPeachesTablet(event) {
  return breakTablet(event, "Bones to Peaches");
}

// --- The food chute

/** All the fruit goes in, for its XP; only 48 of it (3 points) counts for points (Wiki). */
function depositFruit(player, random = Math.random) {
  const { graveyard: room } = Common.data;
  const { items } = Common.ids;
  const inventory = player.getInventory();
  const peaches = inventory.getAmount(items.peach);
  const bananas = inventory.getAmount(items.banana);
  const fruit = peaches * 2 + bananas;
  if (fruit <= 0) return null;
  if (peaches > 0) inventory.deleteNumber(items.peach, peaches);
  if (bananas > 0) inventory.deleteNumber(items.banana, bananas);
  const counted = Math.min(fruit, room.fruitPerPoint * room.maxPoints);
  const whole = Math.floor(counted / room.fruitPerPoint);
  const points = Math.min(room.maxPoints, whole + (random() < (counted % room.fruitPerPoint) / room.fruitPerPoint ? 1 : 0));
  const gained = Common.awardPoints(player, "graveyard", points);
  player.getSkillManager().addExperiences(Common.core.Skill.MAGIC, bananas * room.bananaXp + peaches * room.peachXp);
  add(player, RUNES_OWED_ATTRIBUTE, points);
  add(player, TRIP_FRUIT_ATTRIBUTE, fruit);
  add(player, TRIP_POINTS_ATTRIBUTE, gained);
  // A rune for every point (rsprox 1757: "a rune" for 1, "2 runes" for 2).
  Common.mesbox(player, Common.message("fruitDeposited", { runes: points === 1 ? "a rune" : `${points} runes` }));
  player.performAnimation(new Common.core.Animation(room.depositAnimation));
  player.getPacketSender().sendSoundEffect(room.depositSound, 1, 0, 255);
  updateOverlay(player);
  return { fruit, points };
}

function add(player, attribute, amount) {
  player.setAttribute(attribute, (Number(player.getAttribute(attribute)) || 0) + amount);
}

function chute({ player, objectId }) {
  if (objectId !== Common.ids.locs.foodChute) return false;
  if (!depositFruit(player)) Common.mesbox(player, Common.message("noFruit"));
  return true;
}

/**
 * On leaving: a rune for every point earned (Wiki: a water, earth, nature, death or blood rune), in
 * turn from water - 16 points gave 4 water runes and 3 of each other kind (rsprox 1757 t17676).
 */
function payRunes(player) {
  const owed = Number(player.getAttribute(RUNES_OWED_ATTRIBUTE)) || 0;
  player.setAttribute(RUNES_OWED_ATTRIBUTE, 0);
  const given = {};
  const runes = Common.data.graveyard.rewardRunes;
  for (let i = 0; i < owed; i++) {
    const rune = runes[i % runes.length];
    given[rune] = (given[rune] ?? 0) + 1;
  }
  Common.giveRunes(player, given);
  return given;
}

/** The leaving summary's text for a trip, or null when no fruit went in. */
function tripSummary(fruit, points, given) {
  if (fruit <= 0) return null;
  const text = Common.message("graveyardTrip", { fruit: Common.formatNumber(fruit), points: Common.formatNumber(points) });
  const runes = Common.runeList(given, Common.data.graveyard.summaryRunes);
  return runes ? `${text} ${Common.message("graveyardTripRunes", { runes })}` : text;
}

/**
 * Leaving: the runes, then the trip's summary in a message box two ticks on (rsprox 1757 t17674, t17676). A
 * player who logs out in between doesn't get it: the box is only sent to a player still in the world.
 */
function settle(player) {
  const fruit = Number(player.getAttribute(TRIP_FRUIT_ATTRIBUTE)) || 0;
  const points = Number(player.getAttribute(TRIP_POINTS_ATTRIBUTE)) || 0;
  player.setAttribute(TRIP_FRUIT_ATTRIBUTE, 0);
  player.setAttribute(TRIP_POINTS_ATTRIBUTE, 0);
  const text = tripSummary(fruit, points, payRunes(player));
  if (text) Common.later(Common.data.graveyard.summaryTicks, () => {
    if (player.isRegistered?.() !== false) Common.mesbox(player, text);
  });
  return text;
}

/** The room's bones and fruit stay in the room. */
function removeRoomItems(player) {
  const { items } = Common.ids;
  const ids = [...BONES.map((key) => items[key]), items.banana, items.peach];
  Common.api.emitCustomEvent("price-checker:remove-temporary-items", { player, discard: (id) => ids.includes(id), keepOpen: true });
  let removed = 0;
  for (const id of ids) {
    const amount = player.getInventory().getAmount(id);
    if (amount > 0) {
      player.getInventory().deleteNumber(id, amount);
      removed += amount;
    }
  }
  // The room is already behind the player: what does not fit lands where they stand.
  Common.api.emitCustomEvent("price-checker:close", { player, overflowAt: player.getLocation().clone() });
  return removed;
}

// --- The falling bones

/** The room's open-floor tiles: the 580 tiles captured for a bone are all unblocked (rsprox 1757). */
function boneTiles() {
  const { RegionManager, Location } = Common.core;
  const [minX, maxX, minY, maxY] = Common.data.graveyard.bones.tiles;
  const z = Common.data.graveyard.bounds[4];
  const tiles = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) if (!RegionManager.blocked(new Location(x, y, z), null)) tiles.push([x, y]);
  }
  return tiles;
}

/** One burst for a player in the room: bones on distinct open tiles and the four area sounds; the tiles. */
function rain(player, random = Math.random) {
  const { Graphic, Location } = Common.core;
  const { bones } = Common.data.graveyard;
  const z = Common.data.graveyard.bounds[4];
  const sender = player.getPacketSender();
  openTiles = openTiles.length > 0 ? openTiles : boneTiles();
  const pool = openTiles.slice();
  const hit = [];
  for (let i = 0; i < bones.graphicCount && pool.length > 0; i++) {
    const pick = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[pick]] = [pool[pick], pool[i]];
    const [x, y] = pool[i];
    const id = bones.graphics[Math.floor(random() * bones.graphics.length)];
    sender.sendGraphic(Graphic.delayed(id, bones.graphicDelay), new Location(x, y, z));
    hit.push(`${x},${y}`);
  }
  for (const [x, y] of bones.soundPoints) {
    sender.sendAreaSound(bones.sound, x, y, z, 1, 0, bones.soundRadius, bones.soundAttenuation);
  }
  Common.later(bones.landingTicks, () => land(player, hit));
}

/**
 * The bones land: a player still on one of their tiles takes the hit, with human_hit_1 or _2 at
 * delay 20 (rsprox 1757 t17472, t17572, t17602, t17622). One with the deposit's message box still
 * open takes none (Wiki: "leaving open the dialogue box ... prevents damage").
 */
function land(player, tiles, random = Math.random) {
  const { HitDamage, HitMask } = Common.core;
  if (player.isRegistered?.() === false || !inGraveyard(player.getLocation())) return false;
  const here = player.getLocation();
  if (!tiles.includes(`${here.getX()},${here.getY()}`)) return false;
  if (Common.boxOpen(player)) return false;
  const { damage, hitSounds, hitSoundDelay } = Common.data.graveyard.bones;
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
  player.getPacketSender().sendSoundEffect(hitSounds[Math.floor(random() * hitSounds.length)], 1, hitSoundDelay, 255);
  return true;
}

/** Starts the player's repeating bones; it ends itself once they are out of the room. */
function startRain(player) {
  stopRain(player);
  const { Task, TaskManager } = Common.core;
  const task = new (class extends Task {
    constructor() {
      super(Common.data.graveyard.bones.period, null, false);
    }
    execute() {
      if (rains.get(player) !== this || player.isRegistered?.() === false || !inGraveyard(player.getLocation())) {
        this.stop();
        return;
      }
      rain(player);
    }
  })();
  rains.set(player, task);
  TaskManager.submit(task);
}

function stopRain(player) {
  rains.get(player)?.stop?.();
  rains.delete(player);
}

function updateOverlay(player) {
  player.getPacketSender().sendString(Common.points(player, "graveyard").toLocaleString("en-GB"), Common.ids.components.graveyardPoints);
}

/**
 * The Graveyard Teleport: Bones to Bananas (Magic 15, boostable). Bananas, peaches and the bones
 * the spells turn into fruit can't be taken in (Wiki: "certain bones that can be converted into
 * fruit"): every bone in the spells' own list (EffectSpells.FRUIT_BONES), not just bones and big bones.
 */
function enter({ player, objectId }) {
  if (objectId !== Common.ids.locs.graveyardPortal) return false;
  if (Entering.refused(player)) return true;
  const { level, arrive } = Common.data.graveyard;
  if (player.getSkillManager().getCurrentLevel(Common.core.Skill.MAGIC) < level) {
    player.sendMessage(Common.message("level", { level, room: "Creature Graveyard" }));
    return true;
  }
  const { items } = Common.ids;
  const barred = [items.banana, items.peach, ...Common.core.EffectSpells.FRUIT_BONES];
  if (barred.some((id) => player.getInventory().contains(id))) {
    player.sendMessage(Common.message("noFruitIn"));
    return true;
  }
  if (Common.refuseClues(player)) return true;
  Common.warnIfCapped(player, "graveyard");
  player.moveTo(Common.toLocation(arrive));
  Common.spam(player, Common.message("graveyardEntered"));
  return true;
}

function defineArea() {
  const { Area, Boundary } = Common.core;
  const [minX, maxX, minY, maxY, z] = Common.data.graveyard.bounds;
  return class CreatureGraveyard extends Area {
    constructor() {
      super([new Boundary(minX, maxX, minY, maxY, z)]);
    }

    getName() {
      return "Creature Graveyard";
    }

    /** Wiki: "As with the other rooms of the Mage Training Arena, teleporting out is not allowed." */
    canTeleport() {
      return false;
    }

    postEnter(mobile) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      Common.sendOverlay(player, Common.ids.interfaces.graveyard);
      updateOverlay(player);
      startRain(player);
    }

    postLeave(mobile, logout) {
      if (!mobile?.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      Common.closeOverlay(player);
      stopRain(player);
      if (logout) return;
      removeRoomItems(player);
      settle(player);
    }
  };
}

function attach(api) {
  api.persistAttribute(PEACHES_UNLOCKED_ATTRIBUTE, false);
  api.persistAttribute(RUNES_OWED_ATTRIBUTE, 0);
  api.persistAttribute(TRIP_FRUIT_ATTRIBUTE, 0);
  api.persistAttribute(TRIP_POINTS_ATTRIBUTE, 0);
  for (let pile = 1; pile <= BONES.length; pile++) api.persistAttribute(PILE_COUNT_ATTRIBUTE(pile), 0);
  graveyard.area = new (defineArea())();
  Common.registerRoom("graveyard", graveyard.area);
  api.onObjectInteraction("Graveyard Teleport", { Enter: enter });
  api.onObjectInteraction("Bones", { Grab: grab });
  api.onObjectInteraction("Food chute", { Deposit: chute });
  api.onSpellCast(castBonesSpell);
  api.onItemAction("Bones to bananas", { Break: breakBananasTablet });
  api.onItemAction("Bones to peaches", { Break: breakPeachesTablet });
}

module.exports = {
  attach, graveyard, inGraveyard, pileOf, nextBone, grab, fruitFor, castBonesSpell, breakTablet, turnBonesToFruit, depositFruit,
  chute, payRunes, tripSummary, settle, rain, land, boneTiles, removeRoomItems, enter, defineArea, PEACHES_UNLOCKED_ATTRIBUTE,
  RUNES_OWED_ATTRIBUTE, TRIP_FRUIT_ATTRIBUTE, TRIP_POINTS_ATTRIBUTE,
};
