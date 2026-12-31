/**
 * The skill obstacles, shown by the floor layout's *_state varbits (1 out, 2 done). Recorded
 * (rsprox 1862): the F3 grapple pillars, the F1 bridge and the F3 portal. The Saradomin Brazier and
 * its Holy barrier on floors 2-4 are local 1000598 (rev 227, Leagues V; XP recorded / 16).
 * Their moves come from the loc's own place, which reproduces those recordings:
 *
 * - Pillars stand in pairs two tiles apart; the swing crosses between them, from five tiles out on
 *   one side to five on the other (1862: 2413 -> 2408 -> 2403 at y 5868).
 * - A bridge has a loc at each end; the crossing runs from a tile past one end to a tile past the
 *   other (1862: 5981 -> 5975).
 * - A portal frame is five tiles wide; the pass goes through its middle tile, two tiles either side
 *   (1862: x 2386, y 5839 -> 5843).
 * - A Holy barrier is one tile between the brazier's two halves; the pass walks from the tile on
 *   one side to the tile on the other in a single tick, a two-tile walk (1000598: 2519 -> 2521 and
 *   2529 -> 2527 at y 5960, 2413 -> 2415 at y 5828), two ticks after arriving, with the XP and the
 *   busy varbit for two ticks.
 *
 * The requirements are the Wiki's; once a floor is sealed they refuse.
 *
 * Timing from the player's last step A (the handler runs at A+1; rsprox 1862 checked against
 * 101743): the grapple line at A+1 on the swing tile, A+3 after a step onto it, the bridge's repair at A+1 and crossing at A+2, the portal's
 * cast at A+1 and pass at A+1, and the floor 5 portal three tiles either side (101743).
 */
const Common = require("./Common.HallowedSepulchre");
const Obstacles = require("./Obstacles.HallowedSepulchre");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const Hammers = require("../../items/Hammers");
const Saws = require("../../items/Saws");

const PILLAR_REACH = 5;
const BRIDGE_NAILS = 5;
const BRIDGE_PLANKS = 2;
/**
 * Holy barrier: the walk one tick after the click is handled (two after arrival), then busy for two
 * (recorded without the symbol: 5 ticks from arrival). The Wiki's Hallowed symbol, worn, makes it
 * 4 ticks; ours: the busy hold is the tick it saves (no recording with the symbol worn).
 */
const BUSY_VARBIT = 12393;
const BARRIER_DELAY = 1;
const BARRIER_BUSY = 2;
const BARRIER_BUSY_SYMBOL = 1;

function stateOf(run, name) {
  return run.variant?.varbits?.[name] ? (run.states?.[name] ?? 1) : 0;
}

function setState(run, name, value) {
  run.states = { ...(run.states ?? {}), [name]: value };
  Common.varbit(run.player, name, value);
}

/** Agility XP for the first crossing and the return only (the *_xp_earned varbits). */
function crossingXp(run, skill, amount) {
  const name = `hallowed_${skill}_xp_earned`;
  const earned = run.xpEarned.get(skill) ?? 0;
  if (earned >= 2) return;
  run.xpEarned.set(skill, earned + 1);
  if (Common.data.varbits[name] != null) Common.varbit(run.player, name, earned + 1);
  Common.xp(run.player, "AGILITY", amount);
}

/** A template loc `ids` (one id or a list) at `tile`, in the run's instance. */
function locAt(run, ids, [x, y, z]) {
  const wanted = [].concat(ids);
  return run.area.getTemplateObjects(run.area.at([x, y, z])).some((object) => wanted.includes(object.getId()));
}

function floorXp(table) {
  return (run) => table[String(run.floorNumber)] ?? 0;
}

// ------------------------------------------------------------------ the grapple

function hasGrapple(player) {
  const { items } = Common.data;
  const inventory = player.getInventory();
  if (inventory.contains(items.grapple)) return true;
  const equipment = player.getEquipment().getItems();
  const weapon = equipment[Common.core.Equipment.WEAPON_SLOT];
  if (weapon?.getId?.() === items.grapple) return true;
  const name = weapon?.getId?.() > 0 ? Common.core.CacheDefinitions.getItem(weapon.getId())?.name ?? "" : "";
  if (!/crossbow/i.test(name)) return false;
  const ammo = equipment[Common.core.Equipment.AMMUNITION_SLOT];
  return ammo?.getId?.() === items.mithGrapple || inventory.contains(items.mithGrapple);
}

/** The swing past a pillar pair, from the player's side: { from, middle, to, side } or null. */
function pillarSwing(run, [x, y, z], here) {
  const partner = [[0, 2], [0, -2], [2, 0], [-2, 0]].find(([dx, dy]) => locAt(run, Common.data.pillar, [x + dx, y + dy, z]));
  if (!partner) return null;
  const middle = [x + partner[0] / 2, y + partner[1] / 2, z];
  // The swing crosses the pair: along x for a pair on a north-south line, along y otherwise.
  const along = partner[0] === 0 ? [1, 0] : [0, 1];
  // Swing from whichever end the player can walk to: the far one is reached only by swinging.
  const ends = [1, -1].map((s) => [middle[0] + s * PILLAR_REACH * along[0], middle[1] + s * PILLAR_REACH * along[1], z]);
  const start = Obstacles.reachableEnd(run, here, ends);
  const side = start === ends[0] ? 1 : -1;
  const from = [middle[0] + side * PILLAR_REACH * along[0], middle[1] + side * PILLAR_REACH * along[1], z];
  const to = [middle[0] - side * PILLAR_REACH * along[0], middle[1] - side * PILLAR_REACH * along[1], z];
  return { from, middle, to, side, approach: pillarApproach(run, from, [x - middle[0], y - middle[1]]) };
}

/**
 * Where a click on a pillar walks the player: the tile in line with the clicked pillar beside the
 * swing tile (recorded, 1862 and 101743: (2413,5869) for (2408,5869), (2283,5834) for (2288,5834)),
 * or the swing tile itself if that one is blocked.
 */
function pillarApproach(run, from, [dx, dy]) {
  const { RegionManager } = Common.core;
  const at = run.area.at(from);
  const open = RegionManager.canMove(at.getX(), at.getY(), at.getX() + dx, at.getY() + dy, at.getZ(), 1, 1, run.area);
  return open ? [from[0] + dx, from[1] + dy, from[2]] : from;
}

const sameTile = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function pillar(event) {
  const found = Obstacles.runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const { player } = run;
  if (!stateOf(run, "hallowed_ranged_state")) return false;
  if (run.expired) {
    player.sendMessage(Common.message("grappleExpired"));
    return true;
  }
  if (Common.level(player, "RANGED") < Common.data.requirements.ranged) {
    player.sendMessage(Common.message("skillLevel", { skill: "Ranged", level: Common.data.requirements.ranged }));
    return true;
  }
  if (!hasGrapple(player)) {
    player.sendMessage(Common.message("noGrapple"));
    return true;
  }
  const here = run.area.templateOf(player.getLocation());
  const swing = pillarSwing(run, tile, here);
  if (!swing) return false;
  const { from, middle, to } = swing;
  // Recorded (1862 twice, 101743 twice): arriving beside the swing tile, the player steps onto it at
  // A+1, faces the pillar at A+2 and fires at A+3; arriving on it, the line is at A+1. Clicked while
  // already standing beside it (1862 T19458-T19461), the step is at click+1 and the line at click+3;
  // that handler runs on the click's own tick, so it waits one more.
  const stepping = sameTile(here, swing.approach) && !sameTile(here, from);
  const stepAt = stepping && run.clickedInPlace === run.ticks ? 1 : 0;
  run.clickedInPlace = null;
  const lead = stepping ? stepAt + 2 : 0;
  if (!run.act(6 + lead, { agility: true })) return true;
  const facing = Obstacles.facingOf(to[0] - from[0], to[1] - from[1]);
  player.getMovementQueue().reset();
  if (stepping) {
    const step = () => {
      const at = run.area.at(from);
      run.crossing = ObstacleRunner.run({ player, object: event.object }, [{ walk: [[at.getX(), at.getY()]], arrive: true }], { agility: true });
      run.motion = Common.journey(player);
    };
    if (stepAt) run.schedule(stepAt, step);
    else step();
    run.schedule(stepAt + 1, () => player.forcePositionToFace(run.area.at(tile)));
  }
  // The line facing the way across, the swing animation and its sounds the tick after, the two
  // moves 4 and 5 ticks after the line, the landing line at +6.
  const fire = () => {
    Common.spam(player, Common.message("grappleFire"));
    Common.face(player, Common.facingName(from, to));
  };
  if (lead) run.schedule(lead, fire);
  else fire();
  run.schedule(lead + 1, () => {
    Common.animate(player, "grapple", 6);
    Common.graphic(player, "grapple", 82, 6);
    Common.sound(player, "grappleFire");
    Common.sound(player, "grappleLine", 6);
    const grapple = grappleLoc(run, swing);
    if (grapple) {
      const towards = (grapple.tile[0] - middle[0]) * (to[0] - from[0]) + (grapple.tile[1] - middle[1]) * (to[1] - from[1]) > 0;
      player.getPacketSender().sendObjectAnimation(grapple.object, new Common.core.Animation(Common.seq(towards ? "pillarSwing" : "pillarSwingReverse")));
    }
  });
  run.schedule(lead + 4, () => Obstacles.exactMove(run, from, middle, [15, 29], facing));
  run.schedule(lead + 5, () => Obstacles.exactMove(run, middle, to, [0, 21], facing));
  run.schedule(lead + 6, () => {
    Common.spam(player, Common.message("grappleSwing"));
    Common.sound(player, "grappleLand");
    crossingXp(run, "ranged", floorXp(Common.data.xp.pillar)(run));
  });
  return true;
}

/**
 * The pair's grapple loc (hallowed_ranged_grapple), on the swing's line within its reach of the
 * middle: { object, tile } or null (recorded, 1862 and 101743: one tile short of the west end).
 */
function grappleLoc(run, { from, middle }) {
  const along = [Math.sign(from[0] - middle[0]), Math.sign(from[1] - middle[1])];
  for (let offset = -PILLAR_REACH; offset <= PILLAR_REACH; offset++) {
    const tile = [middle[0] + along[0] * offset, middle[1] + along[1] * offset, middle[2]];
    const object = run.area.getTemplateObjects(run.area.at(tile)).find((entry) => entry.getId() === Common.data.grapple);
    if (object) return { object, tile };
  }
  return null;
}

// ------------------------------------------------------------------ the bridge

/** Two planks of one kind with five of their own nails (recorded refusal: steel, mithril, adamant, rune), a saw and a hammer. */
function bridgeMaterials(player) {
  const inventory = player.getInventory();
  const { bridgeNails } = Common.data.xp;
  const plank = Common.data.xp.bridgeConstruction.find(([id]) => (
    inventory.getAmount(id) >= BRIDGE_PLANKS && inventory.getAmount(bridgeNails[String(id)]) >= BRIDGE_NAILS));
  const nails = plank ? bridgeNails[String(plank[0])] : null;
  const saw = Saws.holdsSaw(Common.core, player);
  const hammer = Hammers.holdsHammer(Common.core, player) || holdsHallowedHammer(player);
  return plank && nails && saw && hammer ? { plank, nails } : null;
}

/**
 * Wiki (Hallowed Sepulchre/Strategies): "Having a Hallowed hammer equipped or in the inventory"; it
 * wields in the weapon slot and is a hammer only inside the crypt, so it isn't in items/Hammers.js.
 */
function holdsHallowedHammer(player) {
  const id = Common.data.items.hammer;
  if (player.getInventory().getAmount(id) > 0) return true;
  return player.getEquipment().getItems()[Common.core.Equipment.WEAPON_SLOT]?.getId?.() === id;
}

/** The crossing from the bridge end `tile` to its other end: { from, to } or null. */
function bridgeCrossing(run, [x, y, z]) {
  let partner = null;
  for (let distance = 1; distance <= 8 && !partner; distance++) {
    partner = [[0, distance], [0, -distance], [distance, 0], [-distance, 0]]
      .find(([dx, dy]) => locAt(run, Common.data.bridge, [x + dx, y + dy, z])) ?? null;
  }
  if (!partner) return null;
  const out = [-Math.sign(partner[0]), -Math.sign(partner[1])];
  return { from: [x + out[0], y + out[1], z], to: [x + partner[0] - out[0], y + partner[1] - out[1], z] };
}

function bridge(event) {
  const found = Obstacles.runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const { player } = run;
  const state = stateOf(run, "hallowed_construction_state");
  if (!state) return false;
  if (state === 1) return repairBridge(run);
  const crossing = bridgeCrossing(run, tile);
  if (!crossing) return false;
  const ticks = Math.ceil(115 / 30);
  if (!run.act(ticks + 1, { agility: true })) return true;
  const { from, to } = crossing;
  player.getMovementQueue().reset();
  // Recorded: the crossing starts at A+2 and ends 4 ticks later.
  run.schedule(1, () => {
    Common.animate(player, "logBalance", 5);
    Obstacles.exactMove(run, from, to, [5, 115], Obstacles.facingOf(to[0] - from[0], to[1] - from[1]), ticks);
  });
  run.schedule(ticks + 1, () => {
    player.performAnimation(new Common.core.Animation(-1));
    Common.spam(player, Common.message("bridgeCross"));
    crossingXp(run, "construction", floorXp(Common.data.xp.bridge)(run));
  });
  return true;
}

function repairBridge(run) {
  const { player } = run;
  if (run.expired) {
    player.sendMessage(Common.message("bridgeExpired"));
    return true;
  }
  if (Common.level(player, "CONSTRUCTION") < Common.data.requirements.construction) {
    player.sendMessage(Common.message("skillLevel", { skill: "Construction", level: Common.data.requirements.construction }));
    return true;
  }
  const materials = bridgeMaterials(player);
  if (!materials) {
    Common.box(player, Common.message("noBridgeMaterials"));
    return true;
  }
  if (!run.act(2)) return true;
  player.getMovementQueue().reset();
  // Recorded: human_smithing at A+1, the repair at A+2.
  Common.animate(player, "smith");
  run.schedule(1, () => {
    const current = bridgeMaterials(player);
    if (!current) return;
    player.getInventory().delete(current.plank[0], BRIDGE_PLANKS);
    player.getInventory().delete(current.nails, BRIDGE_NAILS);
    Common.spam(player, Common.message("bridgeRepair"));
    setState(run, "hallowed_construction_state", 2);
    Common.xp(player, "CONSTRUCTION", current.plank[1]);
  });
  return true;
}

// ------------------------------------------------------------------ the portal

/**
 * The enchantment spell the portal takes: [level, runes] or null. The highest one the player can
 * cast, or with the Hallowed focus worn the lowest (Wiki, Hallowed Sepulchre/Strategies: it "causes
 * you to cast the lowest enchantment spell you have the runes and level for").
 */
function enchantment(player) {
  const { Item, MagicSpellbook, PluginManager, Spell } = Common.core;
  const magic = Common.level(player, "MAGIC");
  const spells = focusWorn(player) ? [...Common.data.enchants].reverse() : Common.data.enchants;
  for (const [level, runes] of spells) {
    if (magic < level) continue;
    const paid = runes
      .filter(([id]) => PluginManager.emitSpellRuneBypass(player, MagicSpellbook.NORMAL, -1, id) !== true)
      .map(([id, amount]) => new Item(id, amount));
    // As a cast pays (magic:spell-cost, no Spell object): combination runes first.
    const cost = { player, spell: null, spellId: -1, items: paid, covered: [] };
    if (paid.length) PluginManager.emitCustomEvent("magic:spell-cost", cost);
    const costs = Array.isArray(cost.items) ? cost.items : paid;
    const missing = Spell.inventoryShortfall(player, costs);
    if (missing.length === 0 || PluginManager.checkSpellRuneSource(player, missing)) return costs;
  }
  return null;
}

function focusWorn(player) {
  return player.getEquipment().getItems()[Common.core.Equipment.SHIELD_SLOT]?.getId?.() === Common.data.items.focus;
}

function takeRunes(player, costs) {
  const { PluginManager, Spell } = Common.core;
  const missing = Spell.inventoryShortfall(player, costs);
  for (const rune of costs) {
    player.getInventory().delete(rune.getId(), Math.min(rune.getAmount(), player.getInventory().getAmount(rune.getId())));
  }
  if (missing.length) PluginManager.consumeSpellRuneSource(player, missing);
}

/**
 * The pass through a portal frame from the player's side: { from, to }. Two tiles either side of
 * the middle; floor 5's portal three (recorded, 101743: 2261 <-> 2255 at y 5835).
 */
function portalPass(run, [x, y, z], face, here) {
  // Five tiles wide: through the middle, along y for faces 0/2 and along x for 1/3.
  const alongY = face % 2 === 0;
  const reach = run.floorNumber === 5 ? 3 : 2;
  const middle = alongY ? [x + 2, y, z] : [x, y + 2, z];
  const ends = [1, -1].map((s) => (alongY ? [middle[0], middle[1] + reach * s, z] : [middle[0] + reach * s, middle[1], z]));
  const side = Obstacles.reachableEnd(run, here, ends) === ends[0] ? 1 : -1;
  const from = alongY ? [middle[0], middle[1] + reach * side, z] : [middle[0] + reach * side, middle[1], z];
  const to = alongY ? [middle[0], middle[1] - reach * side, z] : [middle[0] - reach * side, middle[1], z];
  return { from, to };
}

function portal(event) {
  const found = Obstacles.runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const { player } = run;
  const state = stateOf(run, "hallowed_magic_state");
  if (!state) return false;
  if (state === 1) return powerPortal(run);
  if (!run.act(3, { agility: true })) return true;
  const { from, to } = portalPass(run, tile, event.object.getFace?.() ?? 0, run.area.templateOf(player.getLocation()));
  player.getMovementQueue().reset();
  Common.animate(player, "floatUp", 10);
  run.schedule(1, () => {
    Common.spam(player, Common.message("portalPass"));
    Obstacles.exactMove(run, from, to, [10, 60], Obstacles.facingOf(to[0] - from[0], to[1] - from[1]), 2);
  });
  run.schedule(2, () => Common.animate(player, "floatDown"));
  run.schedule(3, () => {
    Common.resetAnimation(player);
    crossingXp(run, "magic", floorXp(Common.data.xp.portal)(run));
  });
  return true;
}

function powerPortal(run) {
  const { player } = run;
  if (run.expired) {
    player.sendMessage(Common.message("portalExpired"));
    return true;
  }
  const costs = enchantment(player);
  if (!costs) {
    player.sendMessage(Common.message("portalNoSpell"));
    return true;
  }
  if (!run.act(3)) return true;
  player.getMovementQueue().reset();
  // Recorded: human_casting at A+1 (on arriving, 1862), the power two ticks later.
  Common.animate(player, "cast");
  run.schedule(2, () => {
    const current = enchantment(player);
    if (!current) return;
    takeRunes(player, current);
    Common.spam(player, Common.message("portalPower"));
    setState(run, "hallowed_magic_state", 2);
    Common.xp(player, "MAGIC", Common.data.xp.portalMagic);
  });
  return true;
}

// ------------------------------------------------------------------ the brazier

/**
 * Either half of the Saradomin Brazier. Recorded (1000598): the offering takes the dust, sets
 * hallowed_prayer_ashes_offered and the state, plays human_bone_sacrifice and sound 958, with
 * "You see the flame change as your offerings are accepted."
 */
function brazier(event) {
  const found = Obstacles.runAt(event);
  if (!found) return false;
  const { run } = found;
  const { player } = run;
  const state = stateOf(run, "hallowed_prayer_state");
  if (!state) return false;
  if (state === 2) return true;
  if (run.expired) {
    player.sendMessage(Common.message("brazierExpired"));
    return true;
  }
  if (Common.level(player, "PRAYER") < Common.data.requirements.prayer) {
    player.sendMessage(Common.message("skillLevel", { skill: "Prayer", level: Common.data.requirements.prayer }));
    return true;
  }
  const { items, requirements } = Common.data;
  // Wiki (Hallowed symbol): one dust "with the necklace equipped".
  const dust = symbolWorn(player) ? 1 : requirements.brazierDust;
  if (player.getInventory().getAmount(items.vampyreDust) < dust) {
    Common.box(player, Common.message("brazierOffering"));
    return true;
  }
  player.getInventory().delete(items.vampyreDust, dust);
  Common.varbit(player, "hallowed_prayer_ashes_offered", 1);
  setState(run, "hallowed_prayer_state", 2);
  Common.spam(player, Common.message("brazierLit"));
  Common.animate(player, "sacrifice");
  player.getPacketSender().sendSound(Common.data.sounds.brazierLit, 1, 0);
  Common.xp(player, "PRAYER", Common.data.xp.brazierPrayer);
  return true;
}

function symbolWorn(player) {
  const amulet = player.getEquipment().getItems()[Common.core.Equipment.AMULET_SLOT];
  return amulet?.getId?.() === Common.data.items.symbol;
}

/**
 * The pass through a Holy barrier at template tile `tile`, from the player's side: { from, to }.
 * The brazier's halves stand north and south of it, so the pass runs east-west; a barrier without
 * a half beside it would be crossed north-south.
 */
function barrierPass(run, [x, y, z], here) {
  const alongX = Common.data.brazier.some((id) => locAt(run, id, [x, y + 1, z]));
  const ends = alongX ? [[x - 1, y, z], [x + 1, y, z]] : [[x, y - 1, z], [x, y + 1, z]];
  const from = Obstacles.reachableEnd(run, here, ends);
  return { from, to: from === ends[0] ? ends[1] : ends[0] };
}

function barrier(event) {
  const found = Obstacles.runAt(event);
  if (!found) return false;
  const { run, tile } = found;
  const { player } = run;
  if (stateOf(run, "hallowed_prayer_state") !== 2) return false;
  const { from, to } = barrierPass(run, tile, run.area.templateOf(player.getLocation()));
  const busy = symbolWorn(player) ? BARRIER_BUSY_SYMBOL : BARRIER_BUSY;
  if (!run.act(BARRIER_DELAY + busy, { agility: true })) return true;
  player.getMovementQueue().reset();
  run.schedule(BARRIER_DELAY, () => {
    // Walked off the start tile in the gap tick: the pass is given up, with no XP (ours: no recording).
    const here = run.area.templateOf(player.getLocation());
    if (here[0] !== from[0] || here[1] !== from[1] || here[2] !== from[2]) {
      // Nothing was crossed: the next click isn't held back, and run energy recovers again.
      run.busyUntil = run.ticks;
      ObstacleRunner.holdAgilityCrossing(player, 0);
      return;
    }
    const at = run.area.at(to);
    // A later BUSY write, even another 1, belongs to its own interaction.
    const sender = player.getPacketSender();
    sender.sendVarbit(BUSY_VARBIT, 1);
    const writes = sender.getBusyWrites?.();
    function onFinish() {
      if (sender.getBusyWrites?.() === writes) sender.sendVarbit(BUSY_VARBIT, 0);
    }
    run.crossing = ObstacleRunner.run({ player, object: event.object }, [
      { walk: [[at.getX(), at.getY()]], tilesPerTick: 2, traversalType: 1, arrive: true },
      { wait: busy },
    ], { onFinish, agility: true });
    crossingXp(run, "prayer", floorXp(Common.data.xp.barrier)(run));
  });
  return true;
}

function attachSkills(api) {
  const { data } = Common;
  ObstacleRunner.init(api);
  Obstacles.registerStart(data.pillar, (run, tile, here) => pillarSwing(run, tile, here)?.approach ?? null);
  // Mended or not, a bridge end and a portal frame are used from the tile before them (recorded).
  Obstacles.registerStart(data.bridge, (run, tile) => (
    stateOf(run, "hallowed_construction_state") ? bridgeCrossing(run, tile)?.from ?? null : null));
  Obstacles.registerStart(data.portal, (run, tile, here) => {
    if (!stateOf(run, "hallowed_magic_state")) return null;
    const face = run.area.getTemplateObjects(run.area.at(tile)).find((o) => o.getId() === data.portal)?.getFace?.() ?? 0;
    return portalPass(run, tile, face, here).from;
  });
  Obstacles.registerStart(data.barrier, (run, tile, here) => (
    stateOf(run, "hallowed_prayer_state") === 2 ? barrierPass(run, tile, here).from : null));
  api.onObjectClick(data.pillar, 1, pillar);
  api.onObjectClick(data.bridge, 1, bridge);
  api.onObjectClick(data.portal, 1, portal);
  api.onObjectClick(data.brazier, 1, brazier);
  api.onObjectClick(data.barrier, 1, barrier);
}

module.exports = { attachSkills, stateOf, _test: { enchantment, takeRunes, barrierPass, bridgeMaterials } };
