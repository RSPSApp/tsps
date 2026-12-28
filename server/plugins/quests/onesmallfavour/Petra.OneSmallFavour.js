/**
 * Petra in the goblin cave north of Seers' Village (stage 95 to 160), from the capture:
 *   The sculpture scene (t3787): walking up to the sculpture at stage 95 plays a short camera pan over it, the
 *     player held, the "petra cutscene" jingle; varbit 259 marks it seen. It starts as the player comes up the
 *     passage to 2608,9834 (CHAMBER).
 *   Look at the sculpture (t3800): two game messages; Search (t3806): a messagebox and stage 100.
 *   Read the animate rock scroll (t5442, t5545): the player walks to 2616,9835 and faces the sculpture, then "You
 *     prepare to cast the spell...", the wave cast (anim 727, spotanims 158/160, projectile 159, sound 1724).
 *     First cast (150): the rock pile becomes the Slagilith's birth (1364, sound 780) as the player's two shocked
 *     lines show without a continue; two ticks on a Slagilith (1362) the player alone sees rises in its place with a
 *     hint arrow, and the rock pile is back about five ticks later. Killing it: 152. Wiki (Slagilith): "The
 *     Slagilith will disappear within 5 minutes after it is summoned." Ours: exactly five minutes, the longest
 *     "within" allows; it goes as a logout takes it, and another cast brings a new one.
 *     Second cast (155): the impact on the wall; four ticks on Petra (1360) steps out facing west and talks, and the player
 *     is free again. She wanders about as she talks (c5626bac t205-t240, 7f3bb30e t3993). Her "Oh, right..." line sets 160
 *     and she goes when the player's last line is continued. A talk left before that leaves her standing there at 155: she
 *     can be talked to, from the start, and the scroll read again only says that the player is too busy fighting
 *     (7f3bb30e t3984-t4022).
 */
module.exports = function attachPetra(api, osf) {
  const { STAGE, BIT, NPC, state, scenes } = osf;
  const { Location, Animation, Graphic, Projectile, Area, Boundary, World } = api.core;

  const A = "the-various-favours-are-asked-searching-for-petra-in-the-goblin-cave-";
  const B = "heading-back-to-complete-the-favours-petra-";
  const SCULPTURE = new Location(2621, 9835, 0);
  const CAST_TILE = new Location(2616, 9835, 0);
  const ROCK_PILE_TILE = new Location(2620, 9836, 0);
  const PETRA_WANDER = 5; // up to four tiles from the sculpture in the recordings
  const TOO_BUSY = "You're a little too busy fighting to cast that right now.";
  /**
   * Where the scene starts. The recordings that walk in start it a tick after 2608,9834, past 2607,9832 and up the passage at
   * x 2608 from 9826 (fc1f7ab9 t2774-t2779, a21ec6db t7773-t7781; the README's own capture t3787 too). Its far sides are Ours.
   */
  const CHAMBER = [2608, 2624, 9833, 9844, 0];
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
  /** The world's rock pile a cast has woken, until it is hidden and restored: the caster's tasks stop at logout. */
  const wokenPiles = new WeakMap();

  const nearSculpture = (player) => {
    const at = player.getLocation();
    return at.getZ() === 0 && Math.abs(at.getX() - SCULPTURE.getX()) <= CAST_RANGE && Math.abs(at.getY() - SCULPTURE.getY()) <= CAST_RANGE;
  };
  const play = (player, variant, npcId = NPC.PETRA) => osf.talks.play(player, npcId, variant);

  function shot(player, look, move) {
    const sender = player.getPacketSender();
    sender.sendCameraLookAt(look[0], look[1], look[2], { rate: look[3], rate2: look[4], heightRelative: false });
    sender.sendCameraMoveTo(move[0], move[1], move[2], { rate: move[3], rate2: move[4], heightRelative: false });
  }

  // --------------------------------------------------------------------------
  // The sculpture
  // --------------------------------------------------------------------------

  /** Left early, varbit 259 stays unset and the scene plays again when the player is back. */
  function sculptureScene(player) {
    if (state.getStage(player) !== STAGE.FARSIGHT || state.bit(player, BIT.PETRA_CAMERA) === 1 || scenes.inScene(player) || !scenes.free(player)) return;
    const sender = player.getPacketSender();
    // The walk goes on after it (a21ec6db t7780-t7792: on to 2614,9836 with no new click).
    const scene = scenes.start(player, () => sender.sendCameraReset(), { keepsRoute: true });
    sender.sendSong(SONG_SILENCE);
    sender.sendJingle(JINGLE_PETRA, 0);
    for (const [ticks, look, move] of SCULPTURE_CAMERA) {
      if (ticks === 0) shot(player, look, move);
      else scenes.later(player, scene, ticks, () => shot(player, look, move));
    }
    scenes.later(player, scene, SCULPTURE_SCENE_TICKS, () => {
      state.setBit(player, BIT.PETRA_CAMERA);
      scenes.stop(player, false);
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
    const sender = player.getPacketSender();
    if (npc) npc.performGraphic(new Graphic(IMPACT_GRAPHIC, 86, 124));
    else sender.sendGraphic(Graphic.delayed(IMPACT_GRAPHIC, 96, 144), target); // on the wall (c5626bac t196, 7f3bb30e t3980)
    // The first cast is heard around the rock pile as it lands (c5626bac t28), the second by the caster alone (t196).
    if (npc) sender.sendAreaSound(SPELL_SOUND, target.getX(), target.getY(), 0, 1, 86, 10);
    else sender.sendSoundEffect(SPELL_SOUND, 4, 0, 255);
  }

  function readScroll(event) {
    const { player } = event;
    const stage = state.getStage(player);
    if (stage < STAGE.SCROLL || stage >= STAGE.PETRA_FREED) return false;
    event.handled = true;
    if (scenes.inScene(player)) return true;
    if (!nearSculpture(player)) {
      play(player, `${B}using-the-animate-rock-scroll`);
      return true;
    }
    // 7f3bb30e t3985 has it with Petra out; with the Slagilith up it is Ours, by its words.
    if (petras.has(player) || (stage === STAGE.FIRST_CAST && slagiliths.has(player))) {
      player.sendMessage(TOO_BUSY);
      return true;
    }
    // Busy from the click on (c5626bac t22, t189): the walk is the scene's too.
    const scene = scenes.start(player, castEnded, { walks: true });
    player.getMovementQueue().addCheckpoint?.(CAST_TILE);
    waitToCast(player, scene, player.getLocation().equals(CAST_TILE) ? 1 : 2);
    return true;
  }

  /**
   * The walk to the casting tile, and the cast three ticks after its last step (c5626bac t25-t28 and t193-t196, 7f3bb30e
   * t3977-t3980) or two after the click of a player already there (7f3bb30e t3912-t3914). Ours: given up after 15 ticks.
   */
  function waitToCast(player, scene, still, waited = 0) {
    scenes.later(player, scene, 1, () => {
      const there = player.getLocation().equals(CAST_TILE);
      if (!there) return waited < 15 ? waitToCast(player, scene, still, waited + 1) : scenes.stop(player);
      scenes.still(player);
      player.setPositionToFace(SCULPTURE);
      return scenes.later(player, scene, still, () => cast(player, scene));
    });
  }

  /** A rock pile a cast left awake with no Slagilith risen sleeps again. */
  function castEnded(player) {
    wokenPiles.get(player)?.setNpcTransformationId(-1);
    wokenPiles.delete(player);
  }

  function cast(player, scene) {
    const stage = state.getStage(player);
    if (stage < STAGE.SCROLL || stage >= STAGE.PETRA_FREED || !osf.has(player, osf.ITEM.ANIMATE_ROCK_SCROLL)) return scenes.stop(player);
    player.sendMessage("You prepare to cast the spell...");
    player.forceChat("Um nahi listic durooo-rah!");
    if (stage === STAGE.SLAGILITH_KILLED || stage === STAGE.SECOND_CAST) return freePetra(player, scene);
    state.advance(player, STAGE.SCROLL, STAGE.FIRST_CAST);
    const rockPile = findRockPile();
    const risesAt = rockPile ? rockPile.getLocation().clone() : ROCK_PILE_TILE;
    castGraphics(player, risesAt, rockPile);
    // t5451-5452: two shocked lines with no continue; the rock pile wakes with the second.
    scenes.later(player, scene, 2, () => {
      scenes.held(player, scene, "Whoooah! That was a bit of a misfire.");
      scenes.later(player, scene, 1, () => {
        scenes.held(player, scene, "And this doesn't look good!");
        if (rockPile) {
          rockPile.setNpcTransformationId(NPC.SLAGILITH_BIRTH);
          wokenPiles.set(player, rockPile);
        }
        player.getPacketSender().sendSound(BIRTH_SOUND, 255, 0);
        scenes.later(player, scene, 2, () => {
          wokenPiles.delete(player);
          if (rockPile) {
            rockPile.setVisible(false);
            rockPile.setNpcTransformationId(-1);
            api.core.TaskManager.submit(new api.core.CountdownTask({ rockPile }, 5, () => rockPile.setVisible(true)));
          }
          player.getPacketSender().closeChatboxFor(scene.owner);
          scenes.stop(player, false);
          spawnSlagilith(player, risesAt);
        });
      });
    });
    return undefined;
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

  function freePetra(player, scene) {
    state.advance(player, STAGE.SLAGILITH_KILLED, STAGE.SECOND_CAST);
    castGraphics(player, SCULPTURE, null);
    scenes.later(player, scene, 4, () => {
      const petra = api.spawnNpc({ id: NPC.PETRA, x: SCULPTURE.getX(), y: SCULPTURE.getY(), z: 0,
        owner: player, ownerOnly: true, wanderRadius: PETRA_WANDER });
      if (petra) {
        petra.__skipDefaultRespawn = true;
        petra.setPositionToFace(new Location(SCULPTURE.getX() - 1, SCULPTURE.getY(), 0));
        petras.set(player, petra);
      }
      scenes.stop(player, false);
      play(player, `${B}freeing-petra`);
    });
  }

  /** Talk-to with her after a talk left early (7f3bb30e t3992). */
  function talkPetra(event) {
    const { player } = event;
    if (!petras.has(player) || state.getStage(player) !== STAGE.SECOND_CAST) return false;
    play(player, `${B}freeing-petra`);
    return true;
  }

  function removePetra(player) {
    const petra = petras.get(player);
    petras.delete(player);
    if (petra) api.removeNpc(petra);
  }

  /** Ours: with 160 set and the player's last line left, Petra goes too. */
  function onStageLine(event, to) {
    if (to !== STAGE.PETRA_FREED) return;
    const { player, after } = event;
    event.after = () => {
      after?.();
      if (state.getStage(player) === to) osf.whenChatCloses(player, () => removePetra(player));
    };
  }

  /** Petra's lines: she goes with the player's last. */
  function onLine(event, npcId, stage) {
    const { player } = event;
    const text = String(event.text ?? "");
    if (text === "Um nahi listic durooo-rah!" && stage === STAGE.SECOND_CAST) {
      event.skip = true; // already said overhead with the cast
      return;
    }
    if (npcId !== NPC.PETRA || !petras.has(player)) return;
    if (text.startsWith("No problem...I'll probably see you back at the Seers Village.")) {
      const after = event.after;
      event.after = () => { after?.(); removePetra(player); };
    }
  }

  function onLogout(player) {
    const slagilith = slagiliths.get(player);
    if (slagilith) api.removeNpc(slagilith);
    slagiliths.delete(player);
    removePetra(player);
  }

  function onAction(event) {
    if (event.stepId === "xzC4Vz") event.handled = true; // the sculpture scene, played by the chamber area
  }

  api.registerArea(new SculptureChamber());
  api.onObjectInteraction("Sculpture", { Look: lookSculpture, Search: searchSculpture });
  api.onItemAction("Animate rock scroll", { Read: readScroll });
  api.onNpcInteraction("Petra Fiyed", { "Talk-to": talkPetra });
  api.onNpcDeath(onNpcDeath);

  Object.assign(osf, { nearSculpture, sculptureScene, readScroll, spawnSlagilith, SCULPTURE_CAMERA, CAST_TILE });
  osf.chain("onStageLine", onStageLine);
  osf.chain("onLine", onLine);
  osf.chain("onAction", onAction);
  osf.chain("onLogout", onLogout);
};
