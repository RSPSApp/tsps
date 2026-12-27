/**
 * Mourning's End Part I: the fixed device's Aim and Fire screen, and its Empty option.
 *
 * Sources:
 *  - Wiki "Mourning's End Part I", Sheep: wield the loaded device, "select Aim and Fire in Combat Options, and
 *    aim the crosshair at any of the sheep in the flock. Shoot by pressing the red button in the centre of the
 *    crosshair. Successfully hitting one will coat the entire flock of sheep", and the toad "will be used up if
 *    you miss". Its picture "The aim and fire interface" (File:Fixed_device_aim.png) is a scope over the game
 *    view, the loaded toad in the top left, the arrows with the red button in the bottom right.
 *  - Wiki "Fixed device": "To hit a specific object, aim at the square it's on." Options Wield, Empty, Drop;
 *    worn option Empty; its styles are Aim and fire and Kick.
 *  - Transcript "Aiming the device" (npc-dialogues.json): "Use the arrows to aim at your target. ...".
 *  - Cache: interface mourning_gun (143), the scope: Aim left, Aim right, Aim up, Aim down, FIRE!, Close, and
 *    the toad model mourning_toad_init draws from varbit 804 mourning_gun_ammo; mourning_gun_side (150), one
 *    text component; combat_interface:0, the first style button (Aim and Fire); seq human_toadcannon_fire;
 *    spotanims toad_cannon_travel_<colour> and toad_cannon_impact_<colour>. The scope has no power control.
 *  - Recordings of the shot (normal worlds): rsprox_transcripts/243/921028.txt tick 18446, 242/920082 tick 3328,
 *    243/920834, 243/923116 and 243/923775 lock the projectile on to the sheep it hits, and send that sheep
 *    toad_cannon_impact_<colour> at height 50 in the same tick, delayed to the landing. The projectile starts at
 *    cycle 11 and lands at 11 + 5 a tile (21 at 2 tiles, 41 at 6), angle 2, progress 60, heights 40 to 30. A shot
 *    at a bare tile has its impact sent at launch too, delayed to the landing (36 in 243/923056 tick 1108). So the
 *    hit is decided at launch, on the sheep standing on the aimed tile.
 *
 * Ours (no recording shows the screen): the aim starts on the player's tile and each arrow moves it one tile
 * (up north, right east), at most AIM_RANGE tiles from the player; the camera stands south of the aimed tile and
 * looks at it; the side text goes in mourning_gun_side, mounted in the side panel as other *_side groups are;
 * the screen opens only for a loaded, wielded device and closes when it fires; the flock is dyed when the shot
 * lands (no recording shows when the dye shows); a toad on the wrong colour of sheep dyes nothing; Empty puts the
 * toad back in the pack and needs a free slot for it.
 */

const SCOPE = "mourning_gun";
const SIDE = "mourning_gun_side";
const SIDE_MODAL = "toplevel_osrs_stretch:sidemodal";
const AIM_AND_FIRE_BUTTON = "combat_interface:0";
const FIRE_SEQ = "human_toadcannon_fire";
/** The scope's arrows: tiles moved per click. */
const AIM_STEPS = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };
const AIM_RANGE = 10;
const CAMERA = { back: 3, height: 800, lookHeight: 100, motion: { rate: 232, rate2: 100 } };
const SHOT = { delay: 11, perTile: 5, startHeight: 40, endHeight: 30, angle: 2, progress: 60, impactHeight: 50 };
const NO_ROOM_MESSAGE = "You don't have enough inventory space.";

/**
 * @param ctx {
 *   FIXED_DEVICE, TOAD_BY_COLOUR: Map<colour, itemId>, loadedColour(player), unload(player),
 *   flockColour(npcId) -> colour | undefined, dyeFlock(player, colour), aimingLine() -> string
 * }
 */
function createDevice(api, ctx) {
  const { Animation, CacheDefinitions, CountdownTask, Equipment, Graphic, Location, Projectile, TaskManager } = api.core;
  /** player -> the tile being aimed at, while the scope is open. */
  const aims = new WeakMap();
  /** player -> the shot in flight, so a later shot or a relog's leftovers never land twice. */
  const shots = new WeakMap();
  let ids;

  function cacheIds() {
    if (ids) return ids;
    const component = (name) => CacheDefinitions.getComponentId(name);
    const colours = [...ctx.TOAD_BY_COLOUR.keys()];
    ids = {
      scope: CacheDefinitions.getInterfaceId(SCOPE),
      side: CacheDefinitions.getInterfaceId(SIDE),
      sideText: component(`${SIDE}:text`),
      sideModal: component(SIDE_MODAL),
      aimAndFire: component(AIM_AND_FIRE_BUTTON),
      fire: component(`${SCOPE}:fire`),
      close: component(`${SCOPE}:close`),
      steps: new Map(Object.entries(AIM_STEPS).map(([name, step]) => [component(`${SCOPE}:${name}`), step])),
      fireSeq: CacheDefinitions.getSeqId(FIRE_SEQ),
      travel: new Map(colours.map((colour) => [colour, CacheDefinitions.getSpotanimId(`toad_cannon_travel_${colour}`)])),
      impact: new Map(colours.map((colour) => [colour, CacheDefinitions.getSpotanimId(`toad_cannon_impact_${colour}`)])),
    };
    return ids;
  }

  const wielding = (player) => player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() === ctx.FIXED_DEVICE;
  const able = (player) => player.getHitpoints() > 0 && !player.isTeleportingReturn();

  function point(player, aim) {
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(aim.x, aim.y - CAMERA.back, CAMERA.height, CAMERA.motion);
    sender.sendCameraLookAt(aim.x, aim.y, CAMERA.lookHeight, CAMERA.motion);
  }

  /** Aim and Fire picked from the combat tab: the scope opens over a loaded, wielded device. */
  function openScope(player) {
    if (!wielding(player) || !ctx.loadedColour(player) || player.busy()) return;
    const { scope, side, sideText, sideModal } = cacheIds();
    const at = player.getLocation();
    const aim = { x: at.getX(), y: at.getY(), z: at.getZ() };
    const sender = player.getPacketSender();
    sender.sendInterface(scope);
    sender.sendSubInterface(sideModal, side, 0);
    sender.sendString(ctx.aimingLine(), sideText);
    aims.set(player, aim);
    point(player, aim);
  }

  function step(player, aim, [dx, dy]) {
    const at = player.getLocation();
    const x = aim.x + dx;
    const y = aim.y + dy;
    if (Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY())) > AIM_RANGE) return;
    aim.x = x;
    aim.y = y;
    point(player, aim);
  }

  /** The first flock sheep standing on the tile, with its flock's colour: only NPCs in the player's view (AIM_RANGE is inside it). */
  function sheepOn(player, tile) {
    for (const npc of player.getLocalNpcs()) {
      if (!npc?.isRegistered?.() || !npc.canBeObservedBy(player)) continue;
      const at = npc.getLocation();
      const size = Math.max(1, npc.getSize?.() ?? 1);
      if (at.getZ() !== tile.getZ() || tile.getX() < at.getX() || tile.getX() >= at.getX() + size
        || tile.getY() < at.getY() || tile.getY() >= at.getY() + size) continue;
      const colour = ctx.flockColour(npc.getContentId(player));
      if (colour) return { npc, colour };
    }
    return null;
  }

  /** The shot is judged as it leaves: on a sheep, the projectile locks on to it and its impact is sent now, delayed. */
  function fire(player, aim) {
    const colour = ctx.loadedColour(player);
    player.getPacketSender().sendInterfaceRemoval();
    if (!colour || !wielding(player) || !able(player)) return;
    const { fireSeq, travel, impact } = cacheIds();
    ctx.unload(player);
    const from = player.getLocation();
    const target = new Location(aim.x, aim.y, aim.z);
    const sheep = sheepOn(player, target);
    player.setPositionToFace(target);
    player.performAnimation(new Animation(fireSeq));
    const end = Projectile.arrivalCycles(from, sheep?.npc ?? target, SHOT.delay, SHOT.perTile);
    const projectile = sheep
      ? Projectile.createProjectile(player, sheep.npc, travel.get(colour), SHOT.delay, end, SHOT.startHeight, SHOT.endHeight)
      : new Projectile(from, target, null, travel.get(colour), SHOT.delay, end, SHOT.startHeight, SHOT.endHeight,
        player.getPrivateArea());
    projectile.withAngle(SHOT.angle).withProgress(SHOT.progress).sendProjectile();
    if (sheep) sheep.npc.performGraphic(Graphic.delayed(impact.get(colour), end, SHOT.impactHeight));
    else player.getPacketSender().sendGlobalGraphic(Graphic.delayed(impact.get(colour), end), target);
    const shot = { hit: sheep?.colour === colour, colour };
    shots.set(player, shot);
    TaskManager.submit(new CountdownTask(player, Projectile.ticksToLand(end), () => land(player, shot)));
  }

  function land(player, shot) {
    if (shots.get(player) !== shot) return;
    shots.delete(player);
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    if (shot.hit) ctx.dyeFlock(player, shot.colour);
  }

  /** "player:widget-action": the combat tab's Aim and Fire, and the scope's own buttons. */
  function widgetAction(event) {
    const { player, packet } = event;
    if (!player || !packet) return;
    const { scope, aimAndFire, fire: fireButton, close, steps } = cacheIds();
    // The style is still picked by the combat tab's own handler: only the scope is added.
    if (packet.widgetId === aimAndFire) {
      openScope(player);
      return;
    }
    if (packet.groupId !== scope) return;
    event.handled = true;
    const aim = aims.get(player);
    if (!aim || player.getInterfaceId() !== scope) return;
    if (packet.widgetId === close) player.getPacketSender().sendInterfaceRemoval();
    else if (packet.widgetId === fireButton) fire(player, aim);
    else if (steps.has(packet.widgetId)) step(player, aim, steps.get(packet.widgetId));
  }

  /** "interface:closed": however the scope closes (Close, walking, a teleport, death), the camera comes back. */
  function closed({ player, interfaceId }) {
    if (!player || !aims.has(player) || interfaceId !== cacheIds().scope) return;
    aims.delete(player);
    player.getPacketSender().sendCameraReset();
  }

  /** Empty, in the pack or worn: the loaded toad comes back out. */
  function empty({ player }) {
    const colour = ctx.loadedColour(player);
    if (!colour) return false;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage(NO_ROOM_MESSAGE);
      return true;
    }
    ctx.unload(player);
    player.getInventory().adds(ctx.TOAD_BY_COLOUR.get(colour), 1);
    return true;
  }

  return { widgetAction, closed, empty };
}

module.exports = { createDevice };
