/**
 * Sins of the Father, the ending (stages 134-138): the copy of Old Man Ral's Meiyerditch hideout,
 * Veliaf leaving, the way out to the surface and the completion (RSProx capture local 1140 ticks
 * 22997-23033; the other four agree). Tiles are source tiles; ticks count from the rebuild or the
 * Continue before them.
 *
 * Ours (not captured): a talk shut early or a logout leaves the player in the hideout, where the
 * Veliaf (134) or Ivan (136) there plays the ending again.
 */
const SCENE_NAME = "hideout";
const COPY = { instance: { sourceChunk: [448, 1200], size: 13 }, bounds: [[3590, 3615, 9605, 9625, 0]] };
const PLAYER_TILE = [3598, 9613, 0];
const SURFACE = [3606, 3215, 0];
const ENDING_VARIANT = "shattered-after-escaping-from-castle-drakan";
const IVAN_SCENE_ID = 9535;
const VELIAF_SCENE_ID = 9526;
const SONG_HIDEOUT = 665; // Lament for the Hallowed
const SONG_SURFACE = 646;

module.exports = function createSinsHideout(api, { cutscenes, play, complete }) {
  const { Animation } = api.core;

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const speakers = { "Ivan Strom": IVAN_SCENE_ID, "Veliaf Hurtz": VELIAF_SCENE_ID };

  /** From the escape's copy (`cut`), or by talking to the one left in the hideout. */
  function start(player, cut = null) {
    if (cut) {
      cut.unwatch();
      cut.name = SCENE_NAME;
      cut.exit = PLAYER_TILE;
      cut.speakers = speakers;
      cut.data = {};
      open(cut);
      return;
    }
    const fresh = cutscenes.start(player, { name: SCENE_NAME, exit: PLAYER_TILE, speakers });
    player.getMovementQueue().reset().setBlockMovement(true);
    fresh.blackout({ box: false });
    fresh.hold();
    fresh.later(2, () => fresh.state(true));
    fresh.later(3, () => open(fresh));
  }

  function open(cut) {
    const { player } = cut;
    cut.open({ instance: COPY.instance, bounds: COPY.bounds, at: PLAYER_TILE });
    cut.state(true, { song: SONG_HIDEOUT });
    cut.hold();
    cut.data.ivan = cut.actor(IVAN_SCENE_ID, [3600, 9614, 0], [3600, 9613]);
    cut.data.veliaf = cut.actor(VELIAF_SCENE_ID, [3600, 9612, 0], [3600, 9613]);
    cut.face(player, [3600, 9613]);
    cut.later(1, () => cut.camera([3594, 9613, 500], [3601, 9613, 10]));
    cut.later(7, () => cut.fadeIn({ cycles: 80 }));
    cut.later(10, () => {
      play(player, IVAN_SCENE_ID, ENDING_VARIANT);
      cut.watch(() => cut.leave({ to: PLAYER_TILE }));
    });
  }

  /** "Veliaf leaves the hideout." */
  function veliafLeaves(cut) {
    const { veliaf } = cut.data;
    if (!veliaf) return;
    cut.walk(veliaf, [3601, 9611, 0], [3602, 9611, 0], [3603, 9611, 0]);
    cut.later(3, () => veliaf.performAnimation(new Animation(828)));
    cut.later(4, () => cut.removeActor(veliaf));
  }

  /** "The player leaves the hideout.": a walk to the way out and the surface (1140 t23023-23033). */
  function playerLeaves(cut) {
    const { player } = cut;
    cut.later(1, () => {
      cut.walkPlayer([3602, 9611, 0], 3);
      cut.leave({
        to: SURFACE, backAt: 4, fadeInAfter: 3, fadeOutCycles: 80,
        onBack: () => player.getPacketSender().sendSong(SONG_SURFACE),
      });
    });
  }

  const BEATS = { zy9VRQ: [6, veliafLeaves], xuMLe9: [10, playerLeaves] };

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player) return;
    if (stepId === "epguG1") {
      event.handled = true;
      event.end = true;
      complete(player);
      return;
    }
    const cut = sceneOf(player);
    const beat = BEATS[stepId];
    if (!cut || !beat) return;
    event.handled = true;
    const [ticks, run] = beat;
    cut.beat(event, ticks, () => run(cut));
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);

  return { start };
};
