"use strict";

/**
 * The cave between the tunnel under The Hollows (43759 at 3500,9803) and the Meiyerditch Laboratories (the cleared
 * strange wall, 43840 at 3535,9768): 93 Agility, no XP, once the wall's rubble is cleared from the laboratory side
 * (Wiki: Cave (Meiyerditch Laboratories advanced), Meiyerditch Laboratories). The rubble itself is
 * areas/MeiyerditchLabCaveWall.plugin.js, which keeps its varbit.
 *
 * From rsprox captures 1632 and 1636 (rev 226, members world, Agility 99), both clicked from the tunnel, the player
 * arriving on 3500,9804. Ticks from that arrival:
 * - Cleared (1632, ticks 142-145): +1 faces the cave; +2 the long crawl (2796) and sound 2454 (2 loops, delay 4);
 *   +3 on 3536,9768, still facing south, the animation reset.
 * - Not cleared (1636, ticks 4741-4760), a dead end: +1 faces the cave; +2 the screen fades out and the first box opens
 *   without "Click here to continue"; the next three replace it at +5, +8 and +11; +14 the screen fades in with the
 *   player's own line. The fade overlay closes with that line. The player never leaves 3500,9804.
 *
 * - Below 93 Agility, the rubble still there (rsprox 227/910252, a Leagues world, Agility 43, ticks 1717-1721): +1
 *   faces the cave, +2 the box "You need an Agility level of 93 to do that.", so the level comes before the dead end.
 *   Recorded differences: here the box opens on +1, when every shortcut's refusal is answered, and BUSY (12393), which
 *   live holds while the box is up (also 227/01840 ticks 10947-10948), is not sent.
 *
 * Ours: the way back from the wall mirrors the recorded way (it was not recorded); the line for Darkness of Hallowvale,
 * which the Wiki asks for; and a dead end cut short (a death, a teleport) takes the overlay and the box down.
 */
const ObstacleRunner = require("../ObstacleRunner.Agility");
const { ShortcutAnim } = require("./Builders.Agility");

const TUNNEL_CAVE = 43759; // myq5_wall_cave_shortcut_5
const TUNNEL_END = [3500, 9804, 0];
const WALL_END = [3536, 9768, 0];
const CLEARED_VARBIT = 13719; // myq5_lab_sc_unlocked
const CRAWL_SOUND = 2454;
const PLAYER_DIALOGUE = 217;
const PUZZLED = 555; // chatquiz2
const BOX_TICKS = 3;
const DEAD_END_BOXES = Object.freeze([
  "You nimbly enter the tunnel...",
  "and continue down it for some time.",
  "You reach a dead end...",
  "and make your way back up the tunnel.",
]);
const DEAD_END_LINE = "That's strange, I wonder where this leads? Perhaps I can clear it from the other side.";
/** Set while the dead end's last line is up: its close takes the fade overlay down. */
const DEAD_END_ATTRIBUTE = "agility:meiyerditch-dead-end";

let core = null;

function init(api) {
  core = api.core;
}

/** "interface:closed": the player's line closing, by its continue or by walking away. */
function lineClosed({ player, interfaceId }) {
  if (interfaceId !== PLAYER_DIALOGUE || !player.getAttribute(DEAD_END_ATTRIBUTE)) return;
  player.setAttribute(DEAD_END_ATTRIBUTE, null);
  ObstacleRunner.closeFade(player);
}

function backAtTheCave({ player }) {
  const { DialogueChainBuilder, PlayerDialogue } = core;
  ObstacleRunner.sendFade(player, false);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, DEAD_END_LINE, PUZZLED)));
  player.setAttribute(DEAD_END_ATTRIBUTE, true);
}

function deadEndSteps({ obj }) {
  const boxes = DEAD_END_BOXES.flatMap((text) => [
    { run: ({ player }) => core.StatementDialogue.send(player, text, false) },
    { wait: BOX_TICKS },
  ]);
  return [
    { face: [obj.x, obj.y] },
    { wait: 1 },
    { run: ({ player }) => ObstacleRunner.sendFade(player, true) },
    ...boxes,
    { run: backAtTheCave },
  ];
}

function playDeadEnd(context) {
  const { player } = context;
  ObstacleRunner.run(context, deadEndSteps(context), {
    agility: true,
    keepAnimation: true, // nothing was animated, so there is nothing to reset
    onFinish: (completed) => {
      if (completed) return;
      ObstacleRunner.closeFade(player);
      player.getPacketSender().sendInterfaceRemoval();
    },
  });
}

/**
 * Behind the rubble the cave leads nowhere: the dead end plays by itself, not as a crossing, so nothing counts it as a
 * shortcut used. The empty list refuses the crossing without a line of its own.
 */
function blockedByRubble(context) {
  if (context.player.getPacketSender().getVarbit(CLEARED_VARBIT) === 1) return null;
  if (context.obj.id === TUNNEL_CAVE) playDeadEnd(context);
  return [];
}

/** The clicked object's own end, then the other: the ends are apart, so the one nearest the player may be the wrong one. */
const endsFrom = ({ obj }) => (obj.id === TUNNEL_CAVE ? [TUNNEL_END, WALL_END] : [WALL_END, TUNNEL_END]);

function crossing(context) {
  const { obj } = context;
  const [, to] = endsFrom(context);
  return [
    { face: [obj.x, obj.y] },
    { wait: 1 },
    { anim: ShortcutAnim.LONG_CRAWL },
    { sound: CRAWL_SOUND, loops: 2, delay: 4 },
    { wait: 1 },
    { tele: to },
    { faceDir: to === WALL_END ? "south" : "west" },
    { anim: -1 },
  ];
}

/** The cave's script (agility-shortcuts.json "meiyerditchCave"): tick 0 here is capture tick +1. */
function meiyerditchCave() {
  return { xp: 0, route: (context) => endsFrom(context)[0], precondition: blockedByRubble, steps: crossing };
}

module.exports = { init, lineClosed, meiyerditchCave, DEAD_END_ATTRIBUTE, DEAD_END_BOXES, DEAD_END_LINE };
