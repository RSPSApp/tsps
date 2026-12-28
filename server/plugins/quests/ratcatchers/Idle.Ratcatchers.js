/**
 * What Smokin' Joe says to himself: a cough every 100 ticks while a player is in his room, whoever they are and however
 * far they are in the quest (local recordings 1003249 ticks 4554-4854 and 5757-6057, always exactly 100 apart).
 *
 * Ours: the three coughs are drawn evenly.
 */
const COUGHS = ["*Cough*", "*Cough cough*", "*Wheeze*"];
const EVERY = 100;
/** Around the spots he was seen at: 2928-2931, 10212-10215. */
const ROOM = Object.freeze({ minX: 2918, maxX: 2941, minY: 10203, maxY: 10224 });

module.exports = function attachIdle(api) {
  const { NpcIdentifiers, World } = api.core;

  class JoesRoom extends api.core.Area {
    process(mobile) {
      if (!mobile.isNpc() || mobile.getId() !== NpcIdentifiers.SMOKIN_JOE || World.getProcessCycle() % EVERY !== 0) return;
      mobile.forceChat(COUGHS[Math.floor(Math.random() * COUGHS.length)]);
    }
  }
  api.registerArea(new JoesRoom([new api.core.Boundary(ROOM.minX, ROOM.maxX, ROOM.minY, ROOM.maxY, 0)]));
};
Object.assign(module.exports, { COUGHS, EVERY });
