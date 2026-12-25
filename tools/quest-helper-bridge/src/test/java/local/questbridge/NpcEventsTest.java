package local.questbridge;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import com.questhelper.questinfo.QuestHelperQuest;
import net.runelite.api.gameval.NpcID;
import org.junit.jupiter.api.Test;

/**
 * Quest Helper hears of an NPC that comes, goes or changes only from the client's events (NpcCondition). The bridge
 * works them out from the snapshots, for callers that send none, and skips those of a caller that does (the web
 * client). Lost City: Shamus comes out of his tree. Fight Arena: the ogre comes into the arena.
 */
class NpcEventsTest {
  static final String TALK = "Talk to Shamus.", CHOP = "Try cutting the tree";

  final JsonObject req = BridgeTest.request("npcs", 0, "lost_city");
  int sequence = 0;

  JsonObject evaluate(BridgeEngine engine, int... ids) {
    req.addProperty("sequence", ++sequence);
    JsonObject snapshot = req.getAsJsonObject("snapshot");
    snapshot.add("varps", JsonParser.parseString("{\"147\":1}"));
    snapshot.getAsJsonObject("questStates").addProperty("" + QuestHelperQuest.LOST_CITY.getId(), "IN_PROGRESS");
    JsonArray npcs = new JsonArray();
    for (int i = 0; i < ids.length; i++)
      npcs.add(JsonParser.parseString("{\"id\":" + ids[i] + ",\"index\":" + (7 + i) + ",\"name\":\"n\",\"x\":3206,\"y\":3213,\"plane\":0}"));
    snapshot.add("npcs", npcs);
    return engine.evaluate(req);
  }

  static void shows(String text, JsonObject result) {
    assertEquals("active", result.get("status").getAsString(), result.toString());
    assertTrue(result.getAsJsonObject("activeStep").get("text").toString().contains(text), result.toString());
  }

  @Test
  void anNpcThatComesGoesOrChangesMovesTheStep() {
    try (var engine = new BridgeEngine()) {
      shows(CHOP, evaluate(engine));
      shows(TALK, evaluate(engine, NpcID.ZANARISLEPRECHAUN));
      shows(TALK, evaluate(engine, NpcID.ZANARISLEPRECHAUN));
      shows(CHOP, evaluate(engine));
      shows(CHOP, evaluate(engine, 1));
      shows(TALK, evaluate(engine, NpcID.ZANARISLEPRECHAUN));
      shows(CHOP, evaluate(engine, 1));
    }
  }

  @Test
  void anNpcThatWentDuringAFailedEvaluationIsNotForgotten() {
    try (var engine = new BridgeEngine()) {
      shows(CHOP, evaluate(engine));
      shows(TALK, evaluate(engine, NpcID.ZANARISLEPRECHAUN));
      JsonElement inventory = req.getAsJsonObject("snapshot").remove("inventory");
      assertEquals("unavailable", evaluate(engine).get("status").getAsString());
      req.getAsJsonObject("snapshot").add("inventory", inventory);
      shows(CHOP, evaluate(engine));
    }
  }

  static final String SAMMY = "Talk to Sammy", OGRE = "Kill the Ogre";

  final JsonObject arena = BridgeTest.request("arena", 0, "fight_arena");

  /** Fight Arena at a stage with the player in the arena, the ogre there or not, and the events a client sent. */
  JsonObject arena(BridgeEngine engine, int stage, boolean ogre, String... events) {
    arena.addProperty("sequence", ++sequence);
    JsonObject snapshot = arena.getAsJsonObject("snapshot");
    snapshot.add("varps", JsonParser.parseString("{\"17\":" + stage + "}"));
    snapshot.getAsJsonObject("questStates").addProperty("" + QuestHelperQuest.FIGHT_ARENA.getId(), "IN_PROGRESS");
    snapshot.getAsJsonObject("localPlayer").addProperty("x", 2600);
    snapshot.getAsJsonObject("localPlayer").addProperty("y", 3160);
    snapshot.addProperty("baseX", 2552);
    snapshot.addProperty("baseY", 3112);
    JsonArray npcs = new JsonArray();
    if (ogre) npcs.add(ogre());
    snapshot.add("npcs", npcs);
    JsonArray sent = new JsonArray();
    for (String type : events) {
      JsonObject event = new JsonObject();
      event.addProperty("type", type);
      event.add("npc", ogre());
      sent.add(event);
    }
    arena.add("events", sent);
    return engine.evaluate(arena);
  }

  static JsonObject ogre() {
    return JsonParser.parseString("{\"id\":" + NpcID.ARENA_OGRE + ",\"index\":7,\"name\":\"Khazard Ogre\",\"x\":2601,\"y\":3163,\"plane\":0}")
        .getAsJsonObject();
  }

  @Test
  void anNpcTheClientAlsoReportsIsToldOnce() {
    try (var engine = new BridgeEngine()) {
      shows(SAMMY, arena(engine, 6, false));
      shows(OGRE, arena(engine, 6, true, "npcSpawned"));
      shows(SAMMY, arena(engine, 6, false, "npcDespawned"));
      shows(SAMMY, arena(engine, 6, false));
    }
  }

  @Test
  void anNpcThatComesWithTheNextStepIsToldOnce() {
    for (boolean reported : new boolean[] {false, true})
      try (var engine = new BridgeEngine()) {
        arena(engine, 8, false);
        shows(OGRE, reported ? arena(engine, 6, true, "npcSpawned") : arena(engine, 6, true));
        shows(SAMMY, reported ? arena(engine, 6, false, "npcDespawned") : arena(engine, 6, false));
      }
  }

  /** The new step reads the scene as it starts; an NPC that went in the same snapshot must not linger there. */
  @Test
  void anNpcThatGoesWithTheNextStepIsForgotten() {
    try (var engine = new BridgeEngine()) {
      arena(engine, 8, true);
      shows(SAMMY, arena(engine, 6, false));
      shows(OGRE, arena(engine, 6, true));
      shows(SAMMY, arena(engine, 6, false));
    }
  }

  final JsonObject camp = BridgeTest.request("camp", 0, "nature_spirit");

  /** Nature Spirit at a stage, Filliman at his camp or gone, and what the game said since. */
  JsonObject camp(BridgeEngine engine, int stage, boolean filliman, String... messages) {
    camp.addProperty("sequence", ++sequence);
    JsonObject snapshot = camp.getAsJsonObject("snapshot");
    snapshot.add("varps", JsonParser.parseString("{\"307\":" + stage + "}"));
    snapshot.getAsJsonObject("questStates").addProperty("" + QuestHelperQuest.NATURE_SPIRIT.getId(), "IN_PROGRESS");
    snapshot.add("npcs", JsonParser.parseString(filliman
        ? "[{\"id\":" + NpcID.FILLIMAN_TARLOCK_SPIRIT + ",\"index\":9,\"name\":\"Filliman Tarlock\",\"x\":3206,\"y\":3213,\"plane\":0}]"
        : "[]"));
    JsonArray events = new JsonArray();
    for (String message : messages) {
      JsonObject event = new JsonObject();
      event.addProperty("type", "chatMessage");
      event.addProperty("message", message);
      events.add(event);
    }
    camp.add("events", events);
    return engine.evaluate(camp);
  }

  /**
   * Filliman leaves during a stage whose steps do not ask for him. A client forgets him when it loads the next scene; here his
   * leaving is told to every stage, or the ritual's asks the player to talk to somebody who is gone.
   */
  @Test
  void anNpcThatWentDuringAnotherStageIsForgotten() {
    try (var engine = new BridgeEngine()) {
      camp(engine, 30, false);
      shows("Use the journal on Filliman", camp(engine, 30, true));
      camp(engine, 35, true);
      camp(engine, 35, false);
      camp(engine, 50, false, "The stone seems to absorb the fungus.", "The stone seems to absorb the used spell scroll.");
      shows("Attempt to enter the Grotto", camp(engine, 50, false));
      shows("orange stone", camp(engine, 50, true));
      shows("Attempt to enter the Grotto", camp(engine, 50, false));
    }
  }
}
