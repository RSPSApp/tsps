/**
 * Hazelmere links his mind with the player's, as four public rsprox.com recordings time it
 * (docs/quests/eyes-of-glouphrie-mind-link.md); the ticks below are 7b489d53's.
 */
const { stageFor } = require("./Stage.EyesOfGlouphrie");

const PLAYER_ANIMATION = 4586; // eyeglo_mind_meld_player
const HAZELMERE_ANIMATION = 4585; // eyeglo_hazelmere_mind_meld
const LINK_GRAPHIC = 774; // eyeglo_hazelmere_mind_meld_spot_anim
const LINK_SOUND = 2939; // eyeglo_mind_meld

/** The camera cuts to the hut and then drifts round it: three moves in one tick, one look. */
const LOOK = [2677, 3086, 90];
const CUT_TO = [2674, 3082, 600], DRIFT_BY = [[2677, 3078, 600], [2680, 3082, 600]];
const CUT = { rate: 232, rate2: 232 }, DRIFT = { rate: 1, rate2: 1 };

/** The recorded boxes, in the colour live gives everything that is only thought. */
const THOUGHT = "<col=000080>";
const STRANGE = `${THOUGHT}You feel very strange - as if Hazelmere has started poking around<br>${THOUGHT}in your head.`;
const LINKED = `${STRANGE} And yet everything seems a lot clearer.`;
const VOICE = `${THOUGHT}You can hear Hazelmere's voice in your head, but he's not moving<br>${THOUGHT}his lips. Very strange. You understand what he's saying though,<br>`
  + `${THOUGHT}which is a bonus.`;

function createMindLink(api) {
  const { Animation, Graphic } = api.core;
  const stage = stageFor(api);

  /** `hazelmere` can be missing (a talk without its NPC): then only the player's side plays. */
  const link = (hazelmere) => function* mindLink(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    stage.holdBox(run, STRANGE); // 12200
    stage.Scenes.camera(player, CUT_TO, LOOK, CUT);
    for (const [x, y, height] of DRIFT_BY) sender.sendCameraMoveTo(x, y, height, DRIFT);
    yield 2;
    player.performAnimation(new Animation(PLAYER_ANIMATION)); // 12202
    hazelmere?.performGraphic(new Graphic(LINK_GRAPHIC));
    hazelmere?.performAnimation(new Animation(HAZELMERE_ANIMATION));
    sender.sendSound(LINK_SOUND, 1, 0);
    yield 14;
    sender.sendCameraReset(); // 12216
    stage.closeChat(player);
  };

  return {
    THOUGHT, LINKED, VOICE,
    play: (player, hazelmere, done) => stage.play(player, link(hazelmere), { done }),
  };
}

module.exports = { createMindLink };
