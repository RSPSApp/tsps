package local.questbridge;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import com.questhelper.questinfo.QuestHelperQuest;
import net.runelite.api.gameval.NpcID;
import org.junit.jupiter.api.Test;

/**
 * Quest Helper hears of an NPC that comes, goes or changes only from the client's events (NpcCondition), and no
 * client of the bridge sends those: it works them out from the snapshots. Lost City: Shamus comes out of his tree.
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
}
