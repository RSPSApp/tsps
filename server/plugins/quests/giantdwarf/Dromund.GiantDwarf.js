/**
 * Dromund's round of his display tables. He walks it without a break, also while he is spoken to, stands a tick at each
 * corner and is stopped only by someone on his way (rsprox.com 8017ab2242fd47ef8478bff7deebbb86 t1394-t1493: twenty-two
 * ticks a round, and still from t1425 to t1454, while the player stood at 2836,10221).
 *
 * The left boot can be stolen, and the right one taken with Telekinetic Grab, while he is not looking (OSRS Wiki). What he
 * sees is ours, from the nineteen recorded attempts: what lies ahead of him, no further to the side than twice as far ahead. He
 * spots a grab three tiles ahead and five aside (7328ec504b94480ca2a57879f7893d18 t12757), and misses one two ahead and
 * five aside (598f5cc8f41148bda65c723b8fa1995b t7240); in the other seventeen the boot is level with him or behind.
 */
const DROMUND = 2374;
const CORNERS = [[2835, 10225], [2840, 10225], [2840, 10221], [2835, 10221]];
const PLANE = 0;
const SIDE_PER_AHEAD = 2;

const sign = (n) => (n > 0) - (n < 0);

module.exports = function createDromund(api) {
  const { NPC, Task, TaskManager, World } = api.core;
  let dromund = null;
  /** The corner he walks to, whether he has stood still at the last one, and the way he looks. */
  let next = 0, rested = false, looks = [0, 1];

  function find() {
    if (dromund?.isRegistered?.()) return dromund;
    dromund = null;
    for (const npc of World.getNpcs()) {
      if (npc?.getId() !== DROMUND || npc.getPrivateArea?.()) continue;
      dromund = npc;
      npc.setScriptedMovement(true);
      npc.setFlag(NPC.IGNORES_CONVERSATION_FLAG);
      npc.getMovementQueue().reset();
      const at = npc.getLocation(), corner = CORNERS.findIndex(([x, y]) => x === at.getX() && y === at.getY());
      next = (corner + 1) % CORNERS.length;
      rested = false;
      break;
    }
    return dromund;
  }

  function patrol() {
    if (api.core.Server.isShuttingDown()) return;
    const npc = find(), queue = npc?.getMovementQueue();
    if (!npc || queue.size() > 0) return;
    const at = npc.getLocation();
    if (at.getX() === CORNERS[next][0] && at.getY() === CORNERS[next][1]) {
      next = (next + 1) % CORNERS.length;
      if (!rested) {
        rested = true;
        return;
      }
    }
    rested = false;
    looks = [sign(CORNERS[next][0] - at.getX()), sign(CORNERS[next][1] - at.getY())];
    queue.walkStep(...looks);
  }

  /** Whether he looks towards `x`, `y`: nobody is home without him. */
  function sees({ x, y }) {
    const npc = find();
    if (!npc) return false;
    const at = npc.getLocation();
    if (at.getZ() !== PLANE) return false;
    const dx = x - at.getX(), dy = y - at.getY();
    const ahead = looks[0] * dx + looks[1] * dy, aside = Math.abs(looks[0] * dy - looks[1] * dx);
    return ahead > 0 && aside <= SIDE_PER_AHEAD * ahead;
  }

  function start() {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, "giant-dwarf:dromund", false); }
      execute() { patrol(); }
    })());
  }

  return { sees, start };
};
