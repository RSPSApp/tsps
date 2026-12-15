/**
 * Petra in the goblin cave north of Seers' Village (stage 95 to 160), from the capture:
 *   The sculpture scene (t3787): walking up to the sculpture at stage 95 plays a short camera pan over it, the
 *     player held, the "petra cutscene" jingle; varbit 259 marks it seen. Where it triggers is Ours (an area around
 *     the sculpture's chamber).
 *   Look at the sculpture (t3800): two game messages; Search (t3806): a messagebox and stage 100.
 *   Read the animate rock scroll (t5442, t5545): the player walks to 2616,9835 and faces the sculpture, then "You
 *     prepare to cast the spell...", the wave cast (anim 727, spotanims 158/160, projectile 159, sound 1724).
 *     First cast (150): the rock pile becomes the Slagilith's birth (1364, sound 780) as the player's two shocked
 *     lines show without a continue; two ticks on a Slagilith (1362) the player alone sees rises in its place with a
 *     hint arrow, and the rock pile is back about five ticks later. Killing it: 152. Wiki (Slagilith): "The
 *     Slagilith will disappear within 5 minutes after it is summoned." Ours: exactly five minutes, the longest
 *     "within" allows; it goes as a logout takes it, and another cast brings a new one.
 *     Second cast (155): the impact on the wall; four ticks on Petra (1360) steps out facing west and talks; she walks
 *     to 2617,9836 during her second line and goes when the player's last line is continued. Her "Oh, right..." line
 *     sets 160.
 */
module.exports = function attachPetra(api, osf) {
  const { STAGE, BIT, NPC, PAGE, state } = osf;
  const { Location, Animation, Graphic, Projectile, Area, Boundary, World } = api.core;
  const { startTranscript } = require("../QuestRuntime");

  const A = "the-various-favours-are-asked-searching-for-petra-in-the-goblin-cave-";
  const B = "heading-back-to-complete-the-favours-petra-";
  const SCULPTURE = new Location(2621, 9835, 0);
  const CAST_TILE = new Location(2616, 9835, 0);
  const ROCK_PILE_TILE = new Location(2620, 9836, 0);
  const PETRA_EXIT = [new Location(2621, 9836, 0), new Location(2617, 9836, 0)];
  /** The sculpture's chamber (Ours: live triggers the scene as the player nears it; t3787 at 2608,9834). */
  const CHAMBER = [2604, 2624, 9826, 9844, 0];
  const CAST_RANGE = 6; // Ours: the Wiki's "near the sculpture"; the capture cast from 5 tiles

  const SONG_SILENCE = 147;
  const JINGLE_PETRA = 146;
  const CAST_ANIMATION = 727; // human_castwave
  const CAST_GRAPHIC = 158; // windwave_casting, height 92
  const IMPACT_GRAPHIC = 160; // windwave_impact
  const TRAVEL_PROJECTILE = 159;
  const SPELL_SOUND = 1724; // animaterock_spell
  const BIRTH_SOUND = 780; // slagilith_appear
  /** The scene's camera by ticks from its start (t3787-3796): [look, move], each [x, y, height, rate, rate2]. */
  const SCULPTURE_CAMERA = [
    [0, [2615, 9835, 150, 100, 100], [2606, 9835, 500, 100, 100]],
    [1, [2623, 9835, 150, 20, 2], [2618, 9835, 350, 20, 2]],
    [3, [2623, 9837, 150, 3, 3], [2618, 9833, 325, 3, 3]],
    [5, [2623, 9838, 150, 4, 4], [2620, 9832, 300, 4, 4]],
  ];
  const SCULPTURE_SCENE_TICKS = 9;
  const SLAGILITH_LIFETIME_TICKS = 500; // five minutes

  const slagiliths = new WeakMap();
  const petras = new WeakMap();
  const casting = new WeakSet();
  /** The world's rock pile a cast has woken, until it is hidden and restored: the caster's tasks stop at logout. */
  const wokenPiles = new WeakMap();

  const nearSculpture = (player) => {
    const at = player.getLocation();
    return at.getZ() === 0 && Math.abs(at.getX() - SCULPTURE.getX()) <= CAST_RANGE && Math.abs(at.getY() - SCULPTURE.getY()) <= CAST_RANGE;
  };
  const play = (player, variant, npcId = NPC.PETRA) => startTranscript(api, player, npcId, PAGE, variant);

  function shot(player, look, move) {
    const sender = player.getPacketSender();
    sender.sendCameraLookAt(look[0], look[1], look[2], { rate: look[3], rate2: look[4], heightRelative: false });
    sender.sendCameraMoveTo(move[0], move[1], move[2], { rate: move[3], rate2: move[4], heightRelative: false });
  }

  function hold(player, on) {
    player.getMovementQueue().reset().setBlockMovement(on);
  }

  // --------------------------------------------------------------------------
  // The sculpture
  // --------------------------------------------------------------------------

  function sculptureScene(player) {
    if (state.getStage(player) !== STAGE.FARSIGHT || state.bit(player, BIT.PETRA_CAMERA) === 1 || casting.has(player)) return;
    casting.add(player);
    hold(player, true);
    const sender = player.getPacketSender();
    sender.sendSong(SONG_SILENCE);
    sender.sendJingle(JINGLE_PETRA, 0);
    for (const [ticks, look, move] of SCULPTURE_CAMERA) {
      if (ticks === 0) shot(player, look, move);
      else osf.later(player, ticks, () => shot(player, look, move));
    }
    osf.later(player, SCULPTURE_SCENE_TICKS, () => {
      casting.delete(player);
      state.setBit(player, BIT.PETRA_CAMERA);
      hold(player, false);
      sender.sendCameraReset();
    });
  }

  class SculptureChamber extends Area {
    constructor() { super([new Boundary(...CHAMBER)]); }
    postEnter(mobile) {
      if (mobile.isPlayer?.()) sculptureScene(mobile.getAsPlayer());
    }
    process(mobile) {
      if (mobile.isPlayer?.()) sculptureScene(mobile.getAsPlayer());
    }
  }

  function lookSculpture(event) {
    if (state.getStage(event.player) < STAGE.FARSIGHT) return false;
    event.handled = true;
    play(event.player, `${A}looking-at-the-sculpture`);
    return true;
  }

  function searchSculpture(event) {
    const { player } = event;
    if (state.getStage(player) < STAGE.FARSIGHT) return false;
    event.handled = true;
    state.advance(player, STAGE.FARSIGHT, STAGE.SCULPTURE); // t3806: on the click, with the box
    play(player, `${A}searching-the-sculpture`);
    return true;
  }

  // --------------------------------------------------------------------------
  // The scroll
  // --------------------------------------------------------------------------

  function castGraphics(player, target, npc) {
    player.performAnimation(new Animation(CAST_ANIMATION));
    player.performGraphic(new Graphic(CAST_GRAPHIC, 92));
    new Projectile(player.getLocation().clone(), target, npc ?? null, TRAVEL_PROJECTILE, 25, npc ? 86 : 96, 144, 124, null)
      .withAngle(16).withProgress(64).withSource(player).sendProjectile();
    if (npc) npc.performGraphic(new Graphic(IMPACT_GRAPHIC, 86, 124));
    player.getPacketSender().sendAreaSound(SPELL_SOUND, target.getX(), target.getY(), 0, npc ? 1 : 4, npc ? 86 : 0, 10);
  }

  function readScroll(event) {
    const { player } = event;
    const stage = state.getStage(player);
    if (stage < STAGE.SCROLL || stage >= STAGE.PETRA_FREED) return false;
    event.handled = true;
    if (casting.has(player)) return true;
    if (!nearSculpture(player) || (stage === STAGE.FIRST_CAST && slagiliths.has(player))) {
      play(player, `${B}using-the-animate-rock-scroll`);
      return true;
    }
    casting.add(player);
    hold(player, false);
    player.getMovementQueue().reset().addCheckpoint?.(CAST_TILE);
    waitToCast(player, 0);
    return true;
  }

  /** The walk to the casting tile (five steps and two still ticks at t5442-5448); Ours: given up after 15 ticks. */
  function waitToCast(player, waited) {
    osf.later(player, 1, () => {
      const at = player.getLocation();
      if (!at.equals(CAST_TILE) && waited < 15) return waitToCast(player, waited + 1);
      if (!at.equals(CAST_TILE)) {
        casting.delete(player);
        return;
      }
      player.setPositionToFace(SCULPTURE);
      osf.later(player, 1, () => cast(player));
    });
  }

  function cast(player) {
    hold(player, true);
    player.sendMessage("You prepare to cast the spell...");
    player.forceChat("Um nahi listic durooo-rah!");
    const stage = state.getStage(player);
    if (stage === STAGE.SLAGILITH_KILLED || stage === STAGE.SECOND_CAST) return freePetra(player);
    state.advance(player, STAGE.SCROLL, STAGE.FIRST_CAST);
    const rockPile = findRockPile();
    const risesAt = rockPile ? rockPile.getLocation().clone() : ROCK_PILE_TILE;
    castGraphics(player, risesAt, rockPile);
    // t5451-5452: two shocked lines with no continue; the rock pile wakes with the second.
    osf.later(player, 2, () => {
      osf.held(player, "Whoooah! That was a bit of a misfire.");
      osf.later(player, 1, () => {
        osf.held(player, "And this doesn't look good!");
        if (rockPile) {
          rockPile.setNpcTransformationId(NPC.SLAGILITH_BIRTH);
          wokenPiles.set(player, rockPile);
        }
        player.getPacketSender().sendSound(BIRTH_SOUND, 255, 0);
        osf.later(player, 2, () => {
          wokenPiles.delete(player);
          if (rockPile) {
            rockPile.setVisible(false);
            rockPile.setNpcTransformationId(-1);
            api.core.TaskManager.submit(new api.core.CountdownTask({ rockPile }, 5, () => rockPile.setVisible(true)));
          }
          player.getPacketSender().sendInterfaceRemoval();
          spawnSlagilith(player, risesAt);
          hold(player, false);
          casting.delete(player);
        });
      });
    });
  }

  /** The rock pile spawned at 2620,9836 (t5449); it may have wandered a few tiles, so the nearest one counts. */
  function findRockPile() {
    let best = null;
    let bestDistance = 5;
    for (const npc of World.getNpcs()) {
      if (!npc || npc.getId?.() !== NPC.ROCK_PILE || npc.isVisible?.() === false) continue;
      const at = npc.getLocation();
      if (at.getZ() !== 0) continue;
      const distance = Math.max(Math.abs(at.getX() - ROCK_PILE_TILE.getX()), Math.abs(at.getY() - ROCK_PILE_TILE.getY()));
      if (distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }

  function spawnSlagilith(player, at = ROCK_PILE_TILE) {
    const existing = slagiliths.get(player);
    if (existing && existing.getHitpoints() > 0 && existing.isRegistered?.() !== false) return;
    const npc = api.spawnNpc({ id: NPC.SLAGILITH, x: at.getX(), y: at.getY(), z: 0,
      owner: player, ownerOnly: true, wanderRadius: 0 });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    slagiliths.set(player, npc);
    player.getPacketSender().sendEntityHint(npc);
    npc.getCombat().attack(player);
    osf.later(player, SLAGILITH_LIFETIME_TICKS, () => expire(player, npc));
  }

  /** Five minutes on, a Slagilith still standing goes with its hint arrow. */
  function expire(player, npc) {
    if (slagiliths.get(player) !== npc || npc.getHitpoints() <= 0) return; // gone, or dying: the kill counts
    slagiliths.delete(player);
    player.getPacketSender().sendEntityHintRemoval(false);
    api.removeNpc(npc);
  }

  function onNpcDeath(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    const npc = event?.npc;
    if (!npc || npc.getId?.() !== NPC.SLAGILITH) return;
    for (const owner of [player, npc.getOwner?.()]) {
      if (!owner || slagiliths.get(owner) !== npc) continue;
      slagiliths.delete(owner);
      owner.getPacketSender().sendEntityHintRemoval(false);
      state.advance(owner, STAGE.FIRST_CAST, STAGE.SLAGILITH_KILLED);
      return;
    }
  }

  function freePetra(player) {
    state.advance(player, STAGE.SLAGILITH_KILLED, STAGE.SECOND_CAST);
    castGraphics(player, SCULPTURE, null);
    osf.later(player, 4, () => {
      const petra = api.spawnNpc({ id: NPC.PETRA, x: SCULPTURE.getX(), y: SCULPTURE.getY(), z: 0,
        owner: player, ownerOnly: true, wanderRadius: 0 });
      if (petra) {
        petra.__skipDefaultRespawn = true;
        // t5567: she walks west over 2620,9836, where the rock pile stands again (re-added t5459).
        petra.setFlag?.(api.core.NPC?.WALK_THROUGH_NPCS_FLAG ?? "movement:walk-through-npcs", true);
        petra.setPositionToFace(new Location(SCULPTURE.getX() - 1, SCULPTURE.getY(), 0));
        petras.set(player, petra);
      }
      casting.delete(player);
      play(player, `${B}freeing-petra`);
      osf.whenChatCloses(player, () => removePetra(player)); // closed before her last line: she goes, the player is free
    });
  }

  function removePetra(player) {
    const petra = petras.get(player);
    petras.delete(player);
    if (petra) api.removeNpc(petra);
    hold(player, false);
  }

  /** Petra's lines: she walks out during the second, 160 with her last, and she goes with the player's last. */
  function onLine(event, npcId, stage) {
    const { player } = event;
    const text = String(event.text ?? "");
    if (text === "Um nahi listic durooo-rah!" && stage === STAGE.SECOND_CAST) {
      event.skip = true; // already said overhead with the cast
      return;
    }
    if (npcId !== NPC.PETRA || !petras.has(player)) return;
    if (text.startsWith("Well, at least I'm ok")) {
      // `before` runs as the line is reached: she walks out while it shows (t5564-5570).
      const petra = petras.get(player);
      const before = event.before;
      event.before = () => {
        before?.();
        osf.later(player, 1, () => { for (const tile of PETRA_EXIT) petra?.getMovementQueue().addCheckpoint?.(tile); });
      };
    }
    if (text.startsWith("No problem...I'll probably see you back at the Seers Village.")) {
      const after = event.after;
      event.after = () => { after?.(); removePetra(player); };
    }
  }

  function onLogout(player) {
    const slagilith = slagiliths.get(player);
    if (slagilith) api.removeNpc(slagilith);
    slagiliths.delete(player);
    if (petras.has(player)) removePetra(player);
    // Logging out between the rock pile waking and the Slagilith rising would leave the shared pile transformed.
    const pile = wokenPiles.get(player);
    if (pile) pile.setNpcTransformationId(-1);
    wokenPiles.delete(player);
    casting.delete(player);
  }

  function onAction(event) {
    if (event.stepId === "xzC4Vz") event.handled = true; // the sculpture scene, played by the chamber area
  }

  api.registerArea(new SculptureChamber());
  api.onObjectInteraction("Sculpture", { Look: lookSculpture, Search: searchSculpture });
  api.onItemAction("Animate rock scroll", { Read: readScroll });
  api.onNpcDeath(onNpcDeath);

  Object.assign(osf, { nearSculpture, sculptureScene, readScroll, spawnSlagilith, SCULPTURE_CAMERA, CAST_TILE });
  osf.chain("onLine", onLine);
  osf.chain("onAction", onAction);
  osf.chain("onLogout", onLogout);
};
