/**
 * The battle map and the battle of Atarisundri, as Hazelmere shows them in his story. Four public rsprox.com recordings time them
 * alike (docs/quests/eyes-of-glouphrie-battle.md); the ticks below are 7b489d53's.
 */
const { stageFor } = require("./Stage.EyesOfGlouphrie");

const THOUGHT = "<col=000080>";
const HAZELMERE = 1422; // the narrator
const YOUNG_HAZELMERE = 4647, OAKNOCK = 4644, GLOUPHRIE = 4645;
const HEALTHORG_ON_TORTOISE = 4912; // eyeglo_king_healthorg_tortoise
/** eyeglo_goblin_soldier_1 to _4. */
const GOBLINS = [4902, 4903, 4904, 4905];

const BATTLE_MAP = 439, BATTLE_MAP_TICKS = 7;
const MAIN_MODAL_OPEN_SCRIPT = 2524;
const JINGLE = { BATTLE: 207, TORTOISES: 208, FLIGHT: 209 };
const SOUND = { FIGHTING: 0, SCARED: 2, GNOMES: 3, SCARED_AGAIN: 5, GOBLINS: 7, TORTOISE: 2942 };

const BATTLE = { zone: [268, 620], bounds: [[2130, 2175, 4940, 4985]], at: [2149, 4963, 0] };
const TORTOISE_LOC = 17208, TORTOISE_ANIMATION = 4577, SUMMON_ANIMATION = 4583;
/** The illusions, one a tick from the middle outwards. */
const TORTOISES = [[2145, 4961], [2151, 4961], [2142, 4962], [2154, 4962], [2139, 4963], [2157, 4963], [2136, 4964], [2160, 4964]];
/** The camera pulls back with the first, the third and the fifth. */
const PULL_BACK = new Map([[0, [2149, 4955, 500]], [2, [2149, 4952, 850]], [4, [2149, 4947, 1500]]]);

const CUT = { rate: 232, rate2: 232 };
const rate = (value) => ({ rate: value, rate2: value });

function createBattle(api) {
  const { Animation } = api.core;
  const stage = stageFor(api);
  const { Scenes, say } = stage;
  const thinks = (text, head) => say(HAZELMERE, "Hazelmere", THOUGHT + text, head);

  function sounds(player, ...ids) {
    for (const id of ids) player.getPacketSender().sendSound(id, 1, 0);
  }

  function sceneTile(run, x, y) {
    const tile = Scenes.tileFor(run.scene, [x, y, 0]);
    return [tile.getX(), tile.getY()];
  }

  function* battleMap(run) {
    const sender = run.player.getPacketSender();
    stage.closeChat(run.player); // 12343
    sender.sendInterfaceScript(MAIN_MODAL_OPEN_SCRIPT, [0, 0]);
    sender.sendInterface(BATTLE_MAP);
    yield BATTLE_MAP_TICKS;
    sender.sendInterfaceRemoval(); // 12350
  }

  function* battle(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    yield 3;
    stage.curtain(run); // 12360
    Scenes.fade(player, true);
    sender.sendJingle(JINGLE.BATTLE, 108000);
    yield 4;
    const scene = stage.open(run, "atarisundri", BATTLE.zone, BATTLE.bounds, BATTLE.at); // 12364
    yield 3;
    stage.unseen(player, true); // 12367
    const south = (id, x, y) => Scenes.actor(scene, id, [x, y, 0], [x, y - 1]);
    const leaders = [south(HEALTHORG_ON_TORTOISE, 2148, 4960), south(OAKNOCK, 2147, 4960), south(YOUNG_HAZELMERE, 2151, 4960)];
    const glouphrie = south(GLOUPHRIE, 2149, 4959);
    Scenes.camera(player, [2136, 4966, 400], [2139, 4967, 300], CUT);
    sounds(player, SOUND.FIGHTING);
    yield 1;
    Scenes.fade(player, false); // 12368
    yield thinks("And so it came to pass the Goblin and Gnome armies met at the Battle of Atarisundri.", 13983);
    stage.holdBox(run); // 12374
    sounds(player, SOUND.GNOMES);
    Scenes.camera(player, [2152, 4970, 375], [2153, 4973, 100], rate(2), rate(30));
    yield 15;
    sounds(player, SOUND.FIGHTING, SOUND.GOBLINS); // 12389
    sender.sendSound(SOUND.GNOMES, 1, 250);
    Scenes.camera(player, [2148, 4954, 425], [2155, 4952, 300], rate(5), rate(10));
    yield thinks("Both sides faced each other on the Battlefield. A bloody battle was in prospect, our gnomes were brave, but we were no match for the mass of brute goblin stupidity...", 13985);
    stage.holdBox(run); // 12400
    sounds(player, SOUND.GOBLINS);
    sender.sendCameraMoveTo(...sceneTile(run, 2133, 4953), 425, rate(2));
    yield 9;
    Scenes.camera(player, [2149, 4956, 200], [2149, 4961, 100], rate(3), rate(5)); // 12409
    yield 7;
    yield thinks("... but Glouphrie and King Healthorg had devised a plan...", 13983); // 12416
    yield thinks("... If you don't lead an invincible army - pretend you do...", 13983);
    stage.holdBox(run); // 12424
    sender.sendJingle(JINGLE.TORTOISES, 102000);
    yield 1;
    glouphrie.forceChat("Em Gal lauf rei!"); // 12425
    glouphrie.performAnimation(new Animation(SUMMON_ANIMATION));
    yield 3;
    glouphrie.forceChat("Emeto Laufolly egramentos umesco lamiten gan!"); // 12428
    glouphrie.performAnimation(new Animation(SUMMON_ANIMATION));
    yield 4;
    for (const [index, tile] of TORTOISES.entries()) { // 12432 to 12439
      if (index > 0) yield 1;
      const loc = Scenes.loc(scene, { id: TORTOISE_LOC, x: tile[0], y: tile[1] });
      sender.sendObjectAnimation(loc, new Animation(TORTOISE_ANIMATION));
      sounds(player, SOUND.TORTOISE);
      const [x, y, height] = PULL_BACK.get(index) ?? [];
      if (x) sender.sendCameraMoveTo(...sceneTile(run, x, y), height, CUT);
    }
    yield thinks("And so, Glouphrie created an army of illusory Giant tortoises, knowing that goblins would be scared of anything bigger than they were.", 13985);
    for (const npc of [...leaders, glouphrie]) Scenes.removeActor(scene, npc); // 12448
    const second = Scenes.actor(scene, GOBLINS[1], [2148, 4953, 0], [2151, 4960]);
    const first = Scenes.actor(scene, GOBLINS[0], [2147, 4953, 0], [2148, 4953]);
    Scenes.camera(player, [2148, 4958, 625], [2148, 4953, 125], CUT);
    yield say(GOBLINS[0], "Goblin", "Big Boss didn' say nuffin 'bout de nomiez havin' monsta tortisses!", 597);
    yield say(GOBLINS[1], "Goblin", "Dey be huges! Tortisses too scary and pointy. We runz away!", 597);
    stage.holdBox(run); // 12454
    sender.sendJingle(JINGLE.FLIGHT, 30000);
    sounds(player, SOUND.SCARED);
    stage.walk(run, first, [[2147, 4952], [2148, 4952], [2149, 4952], [2150, 4951], [2151, 4950]]);
    yield 5;
    Scenes.removeActor(scene, first); // 12459
    yield 1;
    stage.walk(run, second, [[2149, 4952], [2150, 4951], [2151, 4950], [2151, 4949]]);
    yield 4;
    Scenes.removeActor(scene, second); // 12464
    const fourth = south(GOBLINS[3], 2148, 4956), third = south(GOBLINS[2], 2148, 4956);
    yield 1;
    stage.walk(run, fourth, [[2148, 4955], [2148, 4954], [2148, 4953]]);
    yield 3;
    stage.walk(run, third, [[2147, 4955], [2147, 4954]]); // 12468
    yield 2;
    fourth.forceChat("Scarey tortisses! Runz!"); // 12470
    third.forceChat("Runz away!");
    sounds(player, SOUND.SCARED_AGAIN);
    yield 1;
    stage.walk(run, fourth, [[2149, 4952], [2150, 4951], [2151, 4950], [2151, 4949], [2151, 4948]]);
    yield 5;
    stage.walk(run, third, [[2148, 4954], [2148, 4953], [2149, 4952], [2150, 4951], [2151, 4950]]); // 12476
    yield 5;
    for (const npc of [fourth, third]) Scenes.removeActor(scene, npc); // 12481
    Scenes.fade(player, true);
    yield 3;
    stage.closeChat(player);
    stage.leave(run); // 12484
    yield 4;
    stage.lift(run); // 12488
  }

  const play = (script, cut) => (player, done) => stage.play(player, script, { done, cut });
  return { battleMap: play(battleMap, (player) => player.getPacketSender().closeInterface(BATTLE_MAP)), battle: play(battle) };
}

module.exports = { createBattle };
