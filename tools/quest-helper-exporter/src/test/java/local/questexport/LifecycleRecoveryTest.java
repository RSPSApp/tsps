package local.questexport;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import net.runelite.api.events.GameTick;
import org.junit.jupiter.api.Test;

class LifecycleRecoveryTest {
  static JsonObject definition(int id) {
    var d = new JsonObject();
    d.addProperty("id", id);
    d.add("impostorIds", JsonNull.INSTANCE);
    return d;
  }

  @Test
  void actualRomeoJulietLetterTransitionRetriesAfterDefinitionHydration() {
    try (var engine = new ReferenceEngine()) {
      // Native QA: Juliet handed over Message 755; actual varp144 becomes20,
      // player3159,3425,plane1. A nonmatching scene object at the stairs makes
      // upstream ObjectStep query its real cache composition during startup.
      var req = ReferenceTest.request("romeo-recovery", 1, "romeo_and_juliet");
      var s = req.getAsJsonObject("snapshot");
      s.addProperty("baseX", 3104);
      s.addProperty("baseY", 3376);
      s.addProperty("plane", 1);
      s.add(
          "localPlayer",
          JsonParser.parseString("{\"name\":\"fixture\",\"x\":3159,\"y\":3425,\"plane\":1}"));
      s.getAsJsonObject("questStates")
          .addProperty(
              "" + com.questhelper.questinfo.QuestHelperQuest.ROMEO__JULIET.getId(), "IN_PROGRESS");
      s.getAsJsonObject("varps").addProperty("144", 10);
      assertEquals("active", engine.evaluate(req).get("status").getAsString());
      s.getAsJsonObject("varps").addProperty("144", 20);
      s.add("inventory", JsonParser.parseString("[{\"id\":755,\"quantity\":1,\"slot\":0}]"));
      s.add(
          "objects",
          JsonParser.parseString("[{\"id\":15552,\"type\":10,\"x\":3156,\"y\":3435,\"plane\":1}]"));
      req.addProperty("sequence", 2);
      var missing = engine.evaluate(req);
      assertEquals(
          "MISSING_STATE",
          missing.getAsJsonArray("diagnostics").get(0).getAsJsonObject().get("code").getAsString(),
          missing.toString());
      var defs = new JsonObject();
      defs.add("15552", definition(15552));
      s.add("objectDefinitions", defs);
      req.addProperty("sequence", 3);
      var recovered = engine.evaluate(req);
      assertEquals("active", recovered.get("status").getAsString(), recovered.toString());
      var step = recovered.getAsJsonObject("activeStep");
      assertFalse(step.get("id").getAsString().contains("ConditionalStep"), recovered.toString());
      assertFalse(step.getAsJsonArray("targets").isEmpty(), recovered.toString());
      assertTrue(step.get("text").toString().contains("Romeo"), recovered.toString());
    }
  }

  private static JsonObject flight(int sequence, int dist, int height) {
    var req = ReferenceTest.request("balloon", sequence, "enlightened_journey");
    var s = req.getAsJsonObject("snapshot");
    s.getAsJsonObject("questStates")
        .addProperty(
            "" + com.questhelper.questinfo.QuestHelperQuest.ENLIGHTENED_JOURNEY.getId(), "IN_PROGRESS");
    var varbits = s.getAsJsonObject("varbits");
    varbits.addProperty("" + com.questhelper.questinfo.QuestVarbits.QUEST_ENLIGHTENED_JOURNEY.getId(), 90);
    varbits.addProperty("" + net.runelite.api.gameval.VarbitID.ZEP_IF_CURRENT_MAP, 1);
    varbits.addProperty("" + net.runelite.api.gameval.VarbitID.ZEP_IF_SCREEN_DIST, dist);
    varbits.addProperty("" + net.runelite.api.gameval.VarbitID.ZEP_IF_BALLOON_HEIGHT, height);
    s.add("widgets", JsonParser.parseString("[{\"id\":" + ((471 << 16) | 1) + ",\"text\":\"Balloon Controls\"}]"));
    return req;
  }

  @Test
  void aPuzzleStepFollowsItsVariables() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(flight(1, 0, 5));
      String[] texts = new String[3];
      int[][] moves = {{0, 5}, {1, 7}, {2, 8}};
      for (int i = 0; i < 3; i++) {
        var result = engine.evaluate(flight(i + 2, moves[i][0], moves[i][1]));
        assertEquals("active", result.get("status").getAsString(), result.toString());
        texts[i] = result.getAsJsonObject("activeStep").get("text").toString();
      }
      assertTrue(texts[1].contains("Burn a log."), String.join(" ", texts));
      assertTrue(texts[2].contains("Press relax."), String.join(" ", texts));
      // The last screen left (no such section): the step's own exception does not take the guide away.
      var last = flight(5, 2, 8);
      last.getAsJsonObject("snapshot")
          .getAsJsonObject("varbits")
          .addProperty("" + net.runelite.api.gameval.VarbitID.ZEP_IF_CURRENT_MAP, 0);
      var result = engine.evaluate(last);
      assertEquals("active", result.get("status").getAsString(), result.toString());
    }
  }

  @Test
  void changedVariablesAreToldAsRuneLiteTellsThem() {
    var state = ReferenceTest.snapshot();
    state.getAsJsonObject("varps").addProperty("10", 1);
    state.getAsJsonObject("varbits").addProperty("20", 1);
    state.getAsJsonObject("varbits").addProperty("21", 4);
    var snapshot = new SnapshotClient(state);
    snapshot.variableEvents.clear();
    snapshot.update(state.deepCopy());
    assertTrue(snapshot.variableEvents.isEmpty());
    var next = state.deepCopy();
    next.getAsJsonObject("varps").remove("10");
    next.getAsJsonObject("varbits").addProperty("20", 3);
    next.getAsJsonObject("varbits").addProperty("22", 7); // asked for since: not a change
    snapshot.update(next);
    assertEquals(
        java.util.List.of("10/-1=0", "-1/20=3"),
        snapshot.variableEvents.stream()
            .map(e -> e.getVarpId() + "/" + e.getVarbitId() + "=" + e.getValue())
            .toList());
  }

  @Test
  void tasteOfHopeRecognisesTheCrateChainAndSavedChains() {
    try (var engine = new ReferenceEngine()) {
      for (int chain : new int[] {32886, 22414}) {
        var session = "flail-" + chain;
        var req = ReferenceTest.request(session, 1, "taste_of_hope");
        var s = req.getAsJsonObject("snapshot");
        s.addProperty("baseX", 3544);
        s.addProperty("baseY", 9560);
        s.add(
            "localPlayer",
            JsonParser.parseString("{\"name\":\"fixture\",\"x\":3600,\"y\":9610,\"plane\":0}"));
        s.getAsJsonObject("questStates")
            .addProperty(
                "" + com.questhelper.questinfo.QuestHelperQuest.A_TASTE_OF_HOPE.getId(), "IN_PROGRESS");
        s.getAsJsonObject("varbits")
            .addProperty("" + com.questhelper.questinfo.QuestVarbits.QUEST_A_TASTE_OF_HOPE.getId(), 125);
        s.add("inventory", JsonParser.parseString("[{\"id\":2963,\"quantity\":1}]"));
        var result = engine.evaluate(req);
        assertEquals("active", result.get("status").getAsString(), result.toString());
        assertTrue(
            result.getAsJsonObject("activeStep").get("text").toString().contains("crate for a chain"),
            result.toString());

        s.add(
            "inventory",
            JsonParser.parseString(
                "[{\"id\":22435,\"quantity\":1},{\"id\":7639,\"quantity\":1},{\"id\":"
                    + chain + ",\"quantity\":1}]"));
        for (int tick = 2; tick <= 3; tick++) {
          if (tick == 3) assertTrue(engine.closeSession(session));
          req.addProperty("sequence", tick);
          s.addProperty("tick", tick);
          result = engine.evaluate(req);
          assertEquals("active", result.get("status").getAsString(), result.toString());
          assertTrue(
              result.getAsJsonObject("activeStep").get("text").toString().contains("rod of ivandis"),
              result.toString());
        }
      }
    }
  }

  @Test
  void crabQuestKnowsTheFlotsamByItsNewIds() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("flotsam", 1, "crab_quest");
      var s = req.getAsJsonObject("snapshot");
      for (var f : net.runelite.api.gameval.VarbitID.class.getFields())
        if (f.getName().startsWith("CRAB_")) s.getAsJsonObject("varbits").addProperty("" + f.getInt(null), 0);
      s.getAsJsonObject("varbits").addProperty("" + net.runelite.api.gameval.VarbitID.CRAB_MAIN, 35);
      s.getAsJsonObject("questStates")
          .addProperty("" + com.questhelper.questinfo.QuestHelperQuest.valueOf("CRAB_QUEST").getId(), "IN_PROGRESS");
      engine.evaluate(req);
      var step = (com.questhelper.steps.NpcStep)
          ReferenceEngine.field(engine.sessions.get("flotsam").helper, "fishSeaSoakedBowstring");
      assertTrue(step.allIds().containsAll(java.util.List.of(16475, 16817, 16818, 16819)));
    } catch (IllegalAccessException error) {
      throw new IllegalStateException(error);
    }
  }
  public static class DefinitionsOnTick {
    final SnapshotClient snapshot;

    DefinitionsOnTick(SnapshotClient snapshot) {
      this.snapshot = snapshot;
    }

    @net.runelite.client.eventbus.Subscribe
    public void onGameTick(GameTick event) {
      snapshot.client.getObjectDefinition(100).getId();
    }
  }

  @Test
  void hydratedDefinitionBatchDoesNotReplayPriorEventBusFailures() {
    var state = ReferenceTest.snapshot();
    var objects = new JsonArray();
    for (int id = 100; id < 620; id++)
      objects.add(
          JsonParser.parseString(
              "{\"id\":"
                  + id
                  + ",\"type\":10,\"x\":"
                  + (3152 + (id - 100) % 104)
                  + ",\"y\":"
                  + (3152 + (id - 100) / 104)
                  + ",\"plane\":0}"));
    state.add("objects", objects);
    var snapshot = new SnapshotClient(state);
    var services = new HeadlessServices(snapshot);
    services.bus.register(new DefinitionsOnTick(snapshot));
    for (int i = 0; i < 20; i++) services.bus.post(new GameTick());
    var missing = assertThrows(ReferenceFailure.class, services::flush);
    assertEquals(512, missing.requests.size());
    var defs = new JsonObject();
    for (int id = 100; id < 620; id++) defs.add("" + id, definition(id));
    state.add("objectDefinitions", defs);
    snapshot.update(state);
    services.bus.post(new GameTick());
    assertDoesNotThrow(services::flush);
    assertTrue(services.eventErrors.isEmpty());
  }

  @Test
  void cookAuthoritativeHistoryIsReplayedAfterHelperReinitialization() throws Exception {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("cook-reinit", 1, "cooks_assistant");
      req.getAsJsonObject("snapshot")
          .add("dialogueHistory", JsonParser.parseString("[\"Here's a bucket of milk.\"]"));
      var first = engine.evaluate(req);
      assertTrue(
          first.getAsJsonObject("activeStep").get("text").toString().contains("Purchase a pot"),
          first.toString());
      var session = engine.sessions.get("cook-reinit");
      session.stop();
      session.started = false;
      var initialized =
          com.questhelper.questhelpers.QuestHelper.class.getDeclaredField("hasInitialized");
      initialized.setAccessible(true);
      initialized.set(session.helper, false);
      req.addProperty("sequence", 2);
      var recovered = engine.evaluate(req);
      assertTrue(
          recovered.getAsJsonObject("activeStep").get("text").toString().contains("Purchase a pot"),
          recovered.toString());
    }
  }

  @Test
  void fatalSubscriberFailureIsNotHiddenByMissingStateOrFailingCallback() {
    var services = new HeadlessServices(new SnapshotClient(ReferenceTest.snapshot()));
    services.eventErrors.add(ReferenceFailure.missing("objectDefinitions", 100));
    services.eventErrors.add(ReferenceFailure.unsupported("known-unimplemented-operation"));
    services.callbacks.add(
        () -> {
          throw ReferenceFailure.missing("widget", 7);
        });
    var error = assertThrows(ReferenceFailure.class, services::flush);
    assertEquals("UNSUPPORTED_API", error.code);
    assertTrue(services.eventErrors.isEmpty());
    assertTrue(services.callbacks.isEmpty());
  }
}
