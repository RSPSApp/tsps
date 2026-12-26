/**
 * The Tower of Magic prison (Tale of the Righteous), as five public rsprox.com
 * recordings on normal worlds (revision 243) show it: 44d8e050 ticks 674-795,
 * 4bbd86b7 ticks 9532-9662, 2cb95ba6 ticks 949-1081, 4489e72b ticks 2081-2180
 * and 6a25e3c8 ticks 13153-13276 (docs/quests/tale-of-the-righteous/README.md).
 *
 * Pagida's teleport builds a private copy of the prison: the Strange Device
 * (NPC 7598, size 2, Push and Attack) at 1577,10199 with four invisible
 * blockers (26209) under it, the four crystals at the corners (cyan 31957 at
 * 1574,10203, magenta 31958 at 1581,10203, yellow 31959 at 1574,10196 and
 * white 31960 already clean at 1581,10196) and the closed cell gates (31953
 * and 31954) at 1577-1578,10209. Pushing the device (garden statue push 2572,
 * pyramid scrape 1396) walks it one tile; it stops at x 1574 west and 1580
 * east. Attacking it beams from the device to the crystal beyond it: magic
 * and the waterstrike beam (94) cleanse the yellow crystal from the north,
 * melee and the firestrike beam (100) the cyan from the south, ranged and
 * the earthstrike beam (97) the magenta from the south at the east end, the
 * crystal changing two ticks after the swing (impact spotanims 95/101/98, area
 * sounds 212/161/133). When the last crystal cleanses, varbit 6358 goes to 4,
 * "The cell gates spring open." plays with iron_door_open (71), and the open
 * gates (31955 at 1577,10208, 31956 at 1578,10208) replace the closed ones.
 * One recording (4489e72b tick 2180) then refuses a further attack with
 * "You have no reason to do that anymore." No recording attacks out of the
 * solved order, pushes past an end, pushes north or south, or clicks a
 * crystal or a closed gate.
 *
 * Ours: north and south pushes (bounded so the device never covers a crystal
 * tile), the beam's target and colour rules for those unrecorded positions
 * (the crystal beyond the device in the line of the attack, cleansed only on
 * its colour's style, melee needing a weapon equipped as the Wiki says, all
 * judged on the swing tick), silent clicks on a closed gate, the same refusal
 * message for a post-solve push, the device stepped server-side on a push
 * (live walks it a tile), the blocked 0 an immune NPC shows (live shows no
 * hitsplat and the device's health bar stays 1/1), no combat experience from
 * hitting it, a sealed player who logs in inside the north cell coming back
 * on the landing, and leaving the prison resets the device and the crystals,
 * as the Wiki says of leaving part-way.
 *
 * The visit mirrors the Quidamortem cave's (Quidamortem.TaleOfTheRighteous):
 * a private area over the prison ground, owned by the one player in it. Its
 * floor items move to the shared ground when it closes (portal, teleport,
 * death or logout), keeping their owner and lifetime, and a death in it
 * leaves the grave on the shared ground. While the player has a pile or a
 * grave there, the prison stays the ordinary map so they can collect it, and
 * the skeleton stays shut until the crystals are clean.
 */
const STRANGE_DEVICE_NPC_ID = 7598; // shayzienquest_puzzle_piece
const INVISIBLE_BLOCKER_ID = 26209; // invisible_type8_blocking
const CLOSED_GATE_IDS = [31953, 31954]; // shayzienquest_prisondoor_r / _l
const GATE_TILES = [[1577, 10209], [1578, 10209]];
const OPEN_GATES = [
  { id: 31955, x: 1577, y: 10208, rotation: 0 }, // shayzienquest_prisondoor_open_r
  { id: 31956, x: 1578, y: 10208, rotation: 2 }, // shayzienquest_prisondoor_open_l
];
const WHITE_CRYSTAL_ID = 31960; // shayzienquest_crystal_complete
const PUSH_ANIMATION = 2572; // garden_statue_push
const PUSH_SOUND = 1396; // pyramid_scrape
const GATES_OPEN_SOUND = 71; // iron_door_open
const GATES_OPEN_MESSAGE = "The cell gates spring open.";
const NO_REASON_MESSAGE = "You have no reason to do that anymore.";
// The beam each combat style sends, and the crystal colour it cleanses:
// magic (blue) the yellow, melee (red) the cyan, ranged (green) the magenta.
const BEAMS = {
  magic: { projectile: 94, impact: 95, sound: 212 }, // waterstrike
  melee: { projectile: 100, impact: 101, sound: 161 }, // firestrike
  ranged: { projectile: 97, impact: 98, sound: 133 }, // earthstrike
};
const CRYSTALS = [
  { x: 1574, y: 10196, id: 31959, rotation: 2, style: "magic" }, // yellow, south-west
  { x: 1574, y: 10203, id: 31957, rotation: 1, style: "melee" }, // cyan, north-west
  { x: 1581, y: 10203, id: 31958, rotation: 3, style: "ranged" }, // magenta, north-east
  { x: 1581, y: 10196, id: WHITE_CRYSTAL_ID, rotation: 0, style: null }, // white, south-east
];
const DEVICE_START = { x: 1577, y: 10199 };
// The cell mouth is four tiles wide (1576-1579 at y10209): the two recorded
// gates cover the middle pair, and the map's own prison bars (9544) the
// side tiles, so the cell cannot be flanked while sealed.
// The recorded ends of the east-west run; north and south pushes are ours,
// bounded so the device's 2x2 never covers a crystal tile (its corners are
// 1574/1581 by 10196/10203) or leaves the room's middle rows.
const DEVICE_MIN_X = 1574;
const DEVICE_MAX_X = 1580;
const DEVICE_MIN_Y = 10197;
const DEVICE_MAX_Y = 10201;
// Recorded (44d8e050 t681-684, 4bbd86b7 t9543-9546): the click faces the
// player to the device; the next tick shoves (push animation, scrape sound
// with its 20-cycle delay); the device steps the tick after that; its
// blockers follow a tick later.
const PUSH_SHOVE_TICKS = 1;
const PUSH_MOVE_TICKS = 2;
const PUSH_BLOCKER_TICKS = 3;
const PUSH_SOUND_DELAY = 20;
const CLEANSE_TICKS = 2;
// The beam, as recorded on the swing tick (44d8e050 t706, 714, 770): its
// packet and, with it, the impact on the crystal (a tile spotanim and an
// area sound of range 10), both delayed 60 cycles; the crystal changes two
// ticks later (t708, 716, 772).
const BEAM_DELAY = 20;
const BEAM_FLIGHT = 60;
const BEAM_ANGLE = 50;
const BEAM_START_HEIGHT = 25;
const BEAM_END_HEIGHT = 5;
const IMPACT_DELAY = 60;
const IMPACT_HEIGHT = 20;
const IMPACT_SOUND_RANGE = 10;

function createPrison(api, { zone, outside, visitKind, markSolved }) {
  const c = api.core;
  const visits = new Map();
  const crystalsOf = (visit) => CRYSTALS.map((crystal) => visit.crystals.get(`${crystal.x},${crystal.y}`));
  const inZone = (point) => {
    if (!point) return false;
    const x = point.getX?.() ?? point.x, y = point.getY?.() ?? point.y, z = point.getZ?.() ?? point.z;
    return z === 0 && x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY;
  };
  /** The north cell behind the gate tiles (y10209); the south alcove is open to a sealed player. */
  const inCell = (point) => {
    const x = point?.getX?.() ?? point?.x, y = point?.getY?.() ?? point?.y;
    return x >= 1576 && x <= 1579 && y >= 10210 && y <= 10213;
  };
  const visitOf = (player) => visits.get(player) ?? null;
  const owns = (player) => {
    const visit = visitOf(player);
    return Boolean(visit && player.getPrivateArea() === visit.room);
  };
  const sealed = (player) => visitKind(player) === "sealed";
  /** Whether the northern cell is still shut to this player (the skeleton guard). */
  const sealedHere = (player) => sealed(player) && inCell(player.getLocation());

  /**
   * Whether the player has a floor pile or a grave on the shared prison ground (a drop
   * drained from a closed visit, or a death in it). Until they collect it the prison is the
   * ordinary map, so they can, and no visit is built (as the Quidamortem cave does).
   */
  function hasRetrieval(player) {
    const ground = api.getItemOnGroundManager();
    if (ground.ownedBy(player.getUsername()).some((item) => !item.getPrivateArea() && inZone(item.getPosition()))) return true;
    const query = { player, grave: null };
    api.emitCustomEvent("gravestones:state", query);
    return query.grave?.items?.length > 0 && inZone(query.grave.location);
  }

  /** Moves a closing visit's floor items onto the shared ground, keeping owner, age and lifetime. */
  function drain(room) {
    const ground = api.getItemOnGroundManager();
    for (const item of [...c.World.getItems()]) {
      if (!item.isPendingRemoval() && item.getPrivateArea() === room) {
        ground.relocate(item, item.getPosition().clone(), null);
      }
    }
  }

  class PrisonVisit extends c.PrivateArea {
    constructor(owner) {
      super([new c.Boundary(zone.minX, zone.maxX, zone.minY, zone.maxY, 0)]);
      this.owner = owner;
    }
    destroy() {
      if (this.isDestroyed() || this.closing) return;
      this.closing = true;
      drain(this); // Before PrivateArea.destroy's floor removal, on every exit.
      if (visits.get(this.owner)?.room === this) visits.delete(this.owner);
      super.destroy();
    }
  }

  function afterTicks(player, room, ticks, run) {
    let elapsed = 0;
    c.TaskManager.submit(new (class extends c.Task {
      constructor() { super(1, room, false); }
      execute() {
        if (++elapsed < ticks) return;
        if (!room.isDestroyed() && visits.get(player)?.room === room && player.isRegistered()) run();
        return this.stop();
      }
    }));
  }

  function placeBlockers(visit) {
    for (const object of visit.blockers) c.ObjectManager.deregister(object, true);
    visit.blockers = [];
    for (let dx = 0; dx < 2; dx++) {
      for (let dy = 0; dy < 2; dy++) {
        const object = new c.GameObject(INVISIBLE_BLOCKER_ID,
          new c.Location(visit.deviceX + dx, visit.deviceY + dy, 0), 10, 0, visit.room);
        c.ObjectManager.register(object, true);
        visit.blockers.push(object);
      }
    }
  }

  function placeObject(visit, id, x, y, shape, rotation) {
    const object = new c.GameObject(id, new c.Location(x, y, 0), shape, rotation, visit.room);
    c.ObjectManager.register(object, true);
    return object;
  }

  function swapGatesOpen(visit) {
    for (const object of visit.gates) c.ObjectManager.deregister(object, true);
    visit.gates = OPEN_GATES.map((gate) => placeObject(visit, gate.id, gate.x, gate.y, 0, gate.rotation));
  }

  function ensure(player) {
    if (!player || !visitKind(player)) return;
    const existing = visitOf(player);
    if (existing) {
      if (player.getPrivateArea() !== existing.room) existing.room.enter(player);
      return;
    }
    if (hasRetrieval(player)) return;
    const room = new PrisonVisit(player);
    const visit = {
      room,
      kind: visitKind(player),
      deviceX: DEVICE_START.x,
      deviceY: DEVICE_START.y,
      device: null,
      blockers: [],
      crystals: new Map(),
      gates: [],
      pushing: false,
      pending: new Set(),
      solved: visitKind(player) === "open",
    };
    visits.set(player, visit);
    room.enter(player);
    visit.device = api.spawnNpc({
      id: STRANGE_DEVICE_NPC_ID, x: visit.deviceX, y: visit.deviceY, z: 0,
      wanderRadius: 0, owner: player, ownerOnly: true,
    });
    if (visit.device) room.add(visit.device);
    placeBlockers(visit);
    for (const crystal of CRYSTALS) {
      const clean = visit.solved || !crystal.style;
      const object = placeObject(visit, clean ? WHITE_CRYSTAL_ID : crystal.id,
        crystal.x, crystal.y, 10, crystal.rotation);
      visit.crystals.set(`${crystal.x},${crystal.y}`, { ...crystal, clean, object });
    }
    visit.gates = visit.solved
      ? OPEN_GATES.map((gate) => placeObject(visit, gate.id, gate.x, gate.y, 0, gate.rotation))
      : GATE_TILES.map(([x, y], index) => placeObject(visit, CLOSED_GATE_IDS[index], x, y, 0, 3));
  }

  function leave(player) {
    const visit = visitOf(player);
    if (!visit) return;
    if (player.getPrivateArea() === visit.room) visit.room.leave(player, false);
    else visit.room.destroy();
  }

  /**
   * A sealed player saved inside the north cell could not be there with the
   * gates shut: they come back on the landing, and the visit is built afresh
   * there (ours: a private visit is never saved, as the cave's is not).
   */
  function login(player) {
    if (!sealed(player) || !inZone(player.getLocation())) return;
    if (inCell(player.getLocation())) {
      leave(player);
      player.moveTo(new c.Location(outside.x, outside.y, outside.z));
    }
    ensure(player);
  }

  function playerDying({ player }) {
    leave(player);
  }

  /** Closed gates clicked while the cell is shut: nothing happens (ours: no recorded line). */
  function interact(event) {
    const id = event.definition?.id ?? event.objectId;
    if (!CLOSED_GATE_IDS.includes(id)) return;
    const visit = visitOf(event.player);
    if (!visit || visit.solved) return;
    event.handled = true;
  }

  function footprintSide(playerTile, deviceX, deviceY) {
    const dx = playerTile.x < deviceX ? -1 : playerTile.x > deviceX + 1 ? 1 : 0;
    const dy = playerTile.y < deviceY ? -1 : playerTile.y > deviceY + 1 ? 1 : 0;
    if (dx && dy) {
      const fromCentreX = Math.abs(playerTile.x - (deviceX + 0.5));
      const fromCentreY = Math.abs(playerTile.y - (deviceY + 0.5));
      return fromCentreX > fromCentreY ? { x: dx, y: 0 } : { x: 0, y: dy };
    }
    return { x: dx, y: dy };
  }

  function pushDirection(player, visit) {
    const at = player.getLocation();
    const side = footprintSide({ x: at.getX(), y: at.getY() }, visit.deviceX, visit.deviceY);
    if (!side.x && !side.y) return null;
    return { x: -side.x, y: -side.y };
  }

  function pushTarget(visit, direction) {
    const x = visit.deviceX + direction.x;
    const y = visit.deviceY + direction.y;
    if (x < DEVICE_MIN_X || x > DEVICE_MAX_X || y < DEVICE_MIN_Y || y > DEVICE_MAX_Y) return null;
    for (const crystal of CRYSTALS) {
      if (x <= crystal.x && crystal.x <= x + 1 && y <= crystal.y && crystal.y <= y + 1) return null;
    }
    return { x, y };
  }

  /** Push: the player faces the device, shoves, and the device walks a tile on. */
  function push(event) {
    const { player, npc } = event;
    const visit = visitOf(player);
    if (!visit || visit.device !== npc || !owns(player)) return;
    event.handled = true;
    if (visit.solved) {
      player.sendMessage(NO_REASON_MESSAGE);
      return;
    }
    if (visit.pushing) return;
    const direction = pushDirection(player, visit);
    const target = direction && pushTarget(visit, direction);
    if (!target) return;
    visit.pushing = true;
    player.setPositionToFace(new c.Location(visit.deviceX, visit.deviceY, 0));
    afterTicks(player, visit.room, PUSH_SHOVE_TICKS, () => {
      if (visits.get(player) !== visit) return;
      player.performAnimation(new c.Animation(PUSH_ANIMATION));
      player.getPacketSender().sendSound(PUSH_SOUND, 1, PUSH_SOUND_DELAY);
    });
    afterTicks(player, visit.room, PUSH_MOVE_TICKS, () => {
      visit.deviceX = target.x;
      visit.deviceY = target.y;
      visit.device?.moveTo?.(new c.Location(target.x, target.y, 0));
    });
    afterTicks(player, visit.room, PUSH_BLOCKER_TICKS, () => {
      placeBlockers(visit);
      visit.pushing = false;
    });
  }
  /** The device takes no damage, ever (its health bar stays full on live). */
  function immune(event) {
    const visit = [...visits.values()].find((entry) => entry.device === event.npc);
    if (visit) event.immune = true;
  }

  const styleOf = (combatType) => {
    if (combatType === c.CombatType.MAGIC) return "magic";
    if (combatType === c.CombatType.MELEE) return "melee";
    if (combatType === c.CombatType.RANGED) return "ranged";
    return null;
  };

  const hasWeapon = (player) => {
    const weapon = player.getEquipment?.()?.get?.(c.Equipment.WEAPON_SLOT);
    return Number(weapon?.getId?.() ?? 0) > 0;
  };

  /** The crystal a beam from the device reaches when the attacker stands on `side`. */
  function beamTarget(visit, side) {
    const away = { x: -side.x, y: -side.y };
    if (!away.x && !away.y) return null;
    const aligned = crystalsOf(visit).filter((crystal) => {
      if (away.y !== 0) {
        const inColumns = crystal.x >= visit.deviceX && crystal.x <= visit.deviceX + 1;
        const beyond = away.y > 0 ? crystal.y > visit.deviceY + 1 : crystal.y < visit.deviceY;
        return inColumns && beyond;
      }
      const inRows = crystal.y >= visit.deviceY && crystal.y <= visit.deviceY + 1;
      const beyond = away.x > 0 ? crystal.x > visit.deviceX + 1 : crystal.x < visit.deviceX;
      return inRows && beyond;
    });
    if (aligned.length === 0) return null;
    const distance = (crystal) => Math.abs(crystal.x - visit.deviceX) + Math.abs(crystal.y - visit.deviceY);
    return aligned.sort((a, b) => distance(a) - distance(b))[0];
  }

  /** The crystal's change, two ticks after the swing, decided by what the swing was. */
  function cleanse(player, visit, crystal, eligible) {
    if (crystal.clean || !eligible) return;
    c.ObjectManager.deregister(crystal.object, true);
    crystal.clean = true;
    crystal.object = placeObject(visit, WHITE_CRYSTAL_ID, crystal.x, crystal.y, 10, crystal.rotation);
    if (crystalsOf(visit).every((entry) => entry.clean)) solvePuzzle(player, visit);
  }

  function solvePuzzle(player, visit) {
    visit.solved = true;
    visit.kind = "open";
    markSolved(player);
    player.sendMessage(GATES_OPEN_MESSAGE);
    player.getPacketSender().sendSound(GATES_OPEN_SOUND, 1, 0);
    swapGatesOpen(visit);
  }

  /** A swing lands: the beam flies now, and the crystal changes two ticks on, as recorded. */
  function hitPrepare(event) {
    const { attacker, target } = event;
    if (!attacker?.isPlayer?.()) return;
    const visit = visitOf(attacker);
    if (!visit || visit.device !== target || visit.solved || !owns(attacker)) return;
    const style = styleOf(event.combatType);
    if (!style) return;
    const at = attacker.getLocation();
    const side = footprintSide({ x: at.getX(), y: at.getY() }, visit.deviceX, visit.deviceY);
    const crystal = beamTarget(visit, side);
    if (!crystal) return;
    const key = `${crystal.x},${crystal.y}`;
    if (visit.pending.has(key)) return;
    visit.pending.add(key);
    // Only the crystal's own colour's style cleanses it, melee only with a weapon in hand:
    // judged on the swing, so a weapon taken off or put on during the beam changes nothing.
    const eligible = crystal.style === style && (style !== "melee" || hasWeapon(attacker));
    const beam = BEAMS[style];
    const sender = attacker.getPacketSender();
    const atCrystal = new c.Location(crystal.x, crystal.y, 0);
    sender.sendProjectile(
      new c.Location(visit.deviceX, visit.deviceY, 0), atCrystal,
      0, BEAM_FLIGHT, beam.projectile, BEAM_START_HEIGHT, BEAM_END_HEIGHT, null,
      BEAM_DELAY, BEAM_ANGLE, 0,
    );
    sender.sendGraphic(c.Graphic.delayed(beam.impact, IMPACT_DELAY, IMPACT_HEIGHT), atCrystal);
    sender.sendAreaSound(beam.sound, crystal.x, crystal.y, 0, 1, IMPACT_DELAY, IMPACT_SOUND_RANGE);
    afterTicks(attacker, visit.room, CLEANSE_TICKS, () => {
      visit.pending.delete(key);
      if (!visit.solved) cleanse(attacker, visit, crystal, eligible);
    });
  }

  /** Once the gates are open the device refuses further attacks, as recorded. */
  function canAttack(event) {
    const { attacker, target } = event;
    if (!attacker?.isPlayer?.()) return;
    const visit = visitOf(attacker);
    if (!visit || visit.device !== target || !visit.solved) return;
    event.allow = false;
    event.message = NO_REASON_MESSAGE;
  }

  /** The crystal object now standing in the prison at a tile, for tests. */
  function crystalAt(player, x, y) {
    return visitOf(player)?.crystals.get(`${x},${y}`)?.object ?? null;
  }

  function deviceOf(player) {
    return visitOf(player)?.device ?? null;
  }

  return {
    ensure, leave, login, playerDying, interact, push, immune, hitPrepare, canAttack,
    sealedHere, crystalAt, deviceOf, owns,
  };
}

module.exports = { createPrison };
