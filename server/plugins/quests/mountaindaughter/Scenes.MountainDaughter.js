/**
 * Mountain Daughter's scene at the Ancient Rock, with ObstacleRunner's steps: a teleport, a death, a logout or a
 * cancelled task lets go of the player on that tick.
 *
 * Ticks: rsprox.com a35486c48f65468fb04055209e28f1aa (rev 243) t1271-t1283; the same in 3ac3fac39b014acebf189be44eec969e
 * t13494-t13506, 53fafec2fb674c3eb73e5a90199f92af t21656-t21668 and 1989c111de5d4aea8fcdb52a06e1c23d t1476-t1488.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const SEQ = Object.freeze({ PICK: 625, NONE: -1 });
const LOC_SEQ = Object.freeze({ ROCK_SPLITS: 1761 });
const SOUND = Object.freeze({ PICK: 1708 });
const PICK_LOOPS = 5;
const SPLIT_ROCK_OBJECT_ID = 5896;
/** The two halves stand for nine ticks (t1274-t1283). */
const SPLIT_TICKS = 9;
const VIEW_DISTANCE = 15;

module.exports = function createScenes(api) {
  const { Animation, CountdownTask, GameObject, MapObjects, ObjectManager, TaskManager, World } = api.core;
  ObstacleRunner.init(api);

  function run(player, steps, onFinish = null) {
    if (!ObstacleRunner.isBusy(player)) ObstacleRunner.run({ player }, steps, { keepAnimation: true, onFinish });
  }

  /** The rock is drawn split for everyone near, and is whole again nine ticks later. False while it already is. */
  function splitAncientRock(rock) {
    const at = rock.getLocation();
    if (MapObjects.get(SPLIT_ROCK_OBJECT_ID, at)) return false;
    const split = new GameObject(SPLIT_ROCK_OBJECT_ID, at.clone(), rock.getType(), rock.getFace(), null);
    ObjectManager.deregister(rock, true);
    ObjectManager.register(split, true);
    for (const player of World.getPlayers()) {
      if (player && player.getLocation().isWithinDistance(at, VIEW_DISTANCE)) player.getPacketSender().sendObjectAnimation(split, new Animation(LOC_SEQ.ROCK_SPLITS));
    }
    TaskManager.submit(new CountdownTask(split, SPLIT_TICKS, () => {
      ObjectManager.deregister(split, true);
      ObjectManager.register(rock, true);
    }));
    return true;
  }

  /** `take` hands the half over; `taken` is said when another player splits the rock first. */
  function pickAncientRock(player, rock, { take, taken }) {
    let split = false;
    run(player, [
      { anim: SEQ.PICK },
      { sound: SOUND.PICK, loops: PICK_LOOPS },
      { wait: 3 },
      { run: () => { split = splitAncientRock(rock); if (!split) taken(); } },
      { wait: 3 },
      { anim: SEQ.NONE },
      { run: () => { if (split) take(); } },
    ]);
  }

  return { pickAncientRock, SPLIT_ROCK_OBJECT_ID };
};
