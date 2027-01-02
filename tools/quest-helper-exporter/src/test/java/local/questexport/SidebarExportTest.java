package local.questexport;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

class SidebarExportTest {
  static JsonObject cook(String session, int sequence) {
    return ReferenceTest.request(session, sequence, "CooksAssistant");
  }

  @Test
  void exportsOverviewSectionsAndOverlayPanel() {
    try (var engine = new ReferenceEngine()) {
      var result = engine.evaluate(cook("sidebar", 1));
      assertEquals("active", result.get("status").getAsString(), result.toString());
      var overview = result.getAsJsonObject("overview");
      assertEquals("Cook's Assistant", overview.get("name").getAsString());
      assertEquals("NOVICE", overview.get("difficulty").getAsString());
      assertTrue(overview.get("wikiUrl").getAsString().startsWith("https://oldschool.runescape.wiki/"));
      var items = overview.getAsJsonArray("itemRequirements");
      assertEquals(3, items.size(), overview.toString());
      assertEquals("fail", items.get(0).getAsJsonObject().get("state").getAsString());
      assertTrue(overview.getAsJsonArray("rewards").size() > 0);
      var sections = result.getAsJsonArray("sections");
      assertTrue(sections.size() > 0);
      var first = sections.get(0).getAsJsonObject();
      assertTrue(first.get("active").getAsBoolean(), sections.toString());
      assertEquals(1, first.getAsJsonArray("steps").asList().stream()
          .filter(st -> st.getAsJsonObject().get("active").getAsBoolean()).count());
      var step = new com.questhelper.steps.NpcStep(engine.sessions.get("sidebar").helper, 80, "Talk.");
      step.addDialogStep("Yes.");
      var rules = engine.sessions.get("sidebar").export(step).getAsJsonArray("choiceRules");
      assertEquals(1, rules.size());
      var rule = rules.get(0).getAsJsonObject();
      assertEquals(219, rule.get("groupId").getAsInt());
      assertEquals("Yes.", rule.get("text").getAsString());
      assertTrue(rule.get("number").getAsBoolean());
      var lines = result.getAsJsonArray("overlayPanel");
      assertEquals("Cook's Assistant", lines.get(0).getAsJsonObject().get("left").getAsString(), lines.toString());
    }
  }

  @Test
  void aSidebarPartAsksForTheStateItLacks() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("dig", 1, "the_dig_site");
      var snapshot = req.getAsJsonObject("snapshot");
      snapshot
          .getAsJsonObject("questStates")
          .addProperty(
              "" + com.questhelper.questinfo.QuestHelperQuest.THE_DIG_SITE.getId(), "NOT_STARTED");
      for (var skill : net.runelite.api.Skill.values())
        snapshot
            .getAsJsonObject("skills")
            .add(skill.name(), JsonParser.parseString("{\"real\":1,\"boosted\":1,\"xp\":0}"));
      var result = engine.evaluate(req);
      // The step is fine; only the sidebar reads a varbit the snapshot lacks.
      assertEquals("active", result.get("status").getAsString(), result.toString());
      assertFalse(result.has("sections"), result.toString());
      var requests = result.getAsJsonArray("requests");
      assertEquals(
          JsonParser.parseString("[{\"kind\":\"varbit\",\"id\":2544}]"),
          requests,
          result.toString());
      for (var diagnostic : result.getAsJsonArray("diagnostics"))
        assertFalse(diagnostic.getAsJsonObject().has("requests"), diagnostic.toString());
      for (int sequence = 2; sequence < 20 && !requests.isEmpty(); sequence++) {
        for (var request : requests)
          snapshot
              .getAsJsonObject("varbits")
              .addProperty(request.getAsJsonObject().get("id").getAsString(), 0);
        req.addProperty("sequence", sequence);
        result = engine.evaluate(req);
        requests = result.getAsJsonArray("requests");
      }
      assertTrue(result.getAsJsonArray("sections").size() > 0, result.toString());
      assertTrue(result.getAsJsonObject("overview").has("itemRequirements"), result.toString());
    }
  }

  @Test
  void aFailedPartAsksForEveryMissingDefinition() {
    var result = new com.google.gson.JsonObject();
    result.add("diagnostics", new com.google.gson.JsonArray());
    result.add("requests", new com.google.gson.JsonArray());
    var missing = ReferenceFailure.missingMany("objectDefinitions", java.util.List.of(100, 101));
    ReferenceEngine.report(result, PresentationExport.diagnostic("sections", missing));
    ReferenceEngine.report(result, PresentationExport.diagnostic("overview", missing));
    assertEquals(2, result.getAsJsonArray("requests").size(), result.toString());
    assertEquals(2, result.getAsJsonArray("diagnostics").size(), result.toString());
  }

  @Test
  void catalogCarriesUpstreamOrderingFields() {
    try (var engine = new ReferenceEngine()) {
      var cook =
          engine.catalog().getAsJsonArray("quests").asList().stream()
              .map(q -> q.getAsJsonObject())
              .filter(q -> q.get("questKey").getAsString().equals("cooks_assistant"))
              .findFirst()
              .orElseThrow();
      assertEquals("F2P", cook.get("questType").getAsString());
      assertEquals("NOVICE", cook.get("difficulty").getAsString());
      assertTrue(cook.has("releaseOrder") && cook.has("optimalOrder") && cook.has("ironmanOrder"));
      assertEquals(1, cook.get("questPoints").getAsInt());
      assertTrue(cook.getAsJsonArray("filterSkills").toString().contains("Cooking"), cook.toString());
    }
  }

  @Test
  void forwardsClientConfigToUpstreamConfig() {
    try (var engine = new ReferenceEngine()) {
      var req = cook("config", 1);
      req.add(
          "config",
          JsonParser.parseString(
              "{\"solvePuzzles\":false,\"passColour\":" + 0xff112233 + ",\"nested\":{}}"));
      engine.evaluate(req);
      var config = engine.sessions.get("config").services.config;
      assertFalse(config.solvePuzzles());
      assertEquals(0x112233, config.passColour().getRGB() & 0xffffff);
      assertTrue(config.showWidgetHints());
      engine.evaluate(cook("config", 2));
      assertTrue(config.solvePuzzles());
    }
  }

  @Test
  void rejectsLockingAnUnknownSection() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(cook("lock", 1));
      var req = cook("lock", 2);
      req.add("lockSection", JsonParser.parseString("{\"section\":999,\"locked\":true}"));
      var result = engine.evaluate(req);
      assertEquals(
          "INVALID_SECTION",
          result.getAsJsonArray("diagnostics").get(0).getAsJsonObject().get("code").getAsString());
    }
  }
}
