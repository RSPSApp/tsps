/**
 * King's Ransom's scenes and faded moves (recording local 1003265). While one runs the player is `held`: their clicks
 * wait, as live marks them busy; a death or a logout lets go of it, and a logout inside a copy is saved at its exit.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const PUFF = { graphic: 1180, height: 124, sound: 1930 }; // kr_smoke_puff_player, smokepuff
/** Camera rates: a cut, and the slow glide the court and the statue scene use. */
const CUT = Object.freeze({ rate: 232, rate2: 232 });
const GLIDE = Object.freeze({ rate: 5, rate2: 5 });

module.exports = function createScenes(api) {
  const { Animation, Graphic, Location } = api.core;
  const listeners = new Set();
  const held = new Set();
  const Scenes = createQuestScenes(api, {
    recoveryAttribute: "kings-ransom:scene-exit",
    onEnd: (player, scene, logout) => {
      held.delete(player);
      for (const listener of listeners) listener(player, scene, logout);
    },
  });

  const alive = (player) => player.isRegistered?.() !== false && player.getHitpoints() > 0;
  const hold = (player) => held.add(player);
  const release = (player) => held.delete(player);

  function forget(player) {
    if (!held.delete(player)) return;
    Scenes.cancel(player);
    if (Scenes.get(player)) Scenes.end(player, false);
    Scenes.closeFade(player);
  }
  holdSceneClicks(api, (player) => held.has(player), forget);
  api.onPlayerLogout(({ player }) => {
    held.delete(player);
    Scenes.cancel(player);
    if (Scenes.get(player)) Scenes.end(player, true);
  });

  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 1, delay);
  const animate = (mobile, id) => mobile?.performAnimation(new Animation(id));

  /** The quest's puff of smoke on a source tile. */
  function puff(player, tile, silent = false) {
    player.getPacketSender().sendGraphic(Graphic.atHeight(PUFF.graphic, PUFF.height), Scenes.tileFor(player, tile));
    if (!silent) sound(player, PUFF.sound);
  }

  /**
   * Fades out now, moves the player after `ticks`, and fades back in `rest` ticks later. `moved` runs with the move,
   * `shown` with the fade in.
   */
  function travel(player, tile, { ticks = 3, rest = 0, moved, shown } = {}) {
    if (held.has(player)) return;
    hold(player);
    Scenes.fade(player, true);
    Scenes.later(player, ticks, () => {
      if (!alive(player)) return forget(player);
      player.getMovementQueue().reset();
      player.moveTo(new Location(...tile));
      moved?.(player);
      const arrive = () => {
        shown?.(player);
        Scenes.fade(player, false);
        Scenes.later(player, 2, () => release(player));
      };
      if (rest) Scenes.later(player, rest, arrive);
      else arrive();
    });
  }

  return Object.assign(Scenes, { alive, hold, release, held: (player) => held.has(player), puff, travel, sound, animate, onEnd: (fn) => listeners.add(fn) });
};
Object.assign(module.exports, { CUT, GLIDE, PUFF });
