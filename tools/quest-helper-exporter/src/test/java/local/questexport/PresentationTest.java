package local.questexport;

import static org.junit.jupiter.api.Assertions.*;

import com.questhelper.requirements.item.ItemRequirement;
import com.questhelper.steps.*;
import net.runelite.api.coords.WorldPoint;
import org.junit.jupiter.api.Test;

class PresentationTest {
  @Test
  void targetsIncludeNpcWithoutWorldPointAndItemOnGround() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("targets", 1, "CooksAssistant"));
      var s = engine.sessions.get("targets");
      var npc = new NpcStep(s.helper, 80, "Speak to this NPC.");
      var result = s.export(npc);
      assertEquals(
          80, result.getAsJsonArray("targets").get(0).getAsJsonObject().get("id").getAsInt());
      // The client only counts NPCs closer than the step's roam range to its point.
      assertEquals(
          48, result.getAsJsonArray("targets").get(0).getAsJsonObject().get("roam").getAsInt());
      npc.setMaxRoamRange(10);
      assertEquals(
          10,
          s.export(npc).getAsJsonArray("targets").get(0).getAsJsonObject().get("roam").getAsInt());
      var item =
          new ItemStep(
              s.helper,
              new WorldPoint(3177, 3296, 0),
              "Get the egg",
              new ItemRequirement("Egg", 1944));
      result = s.export(item);
      assertEquals(
          "item",
          result.getAsJsonArray("targets").get(0).getAsJsonObject().get("kind").getAsString());
      assertEquals(
          1944,
          result
              .getAsJsonArray("targets")
              .get(0)
              .getAsJsonObject()
              .getAsJsonArray("ids")
              .get(0)
              .getAsInt());
    }
  }

  @Test
  void preservesAdditionalMarkedPuzzleTiles() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("tiles", 1, "CooksAssistant"));
      var s = engine.sessions.get("tiles");
      var step = new DetailedQuestStep(s.helper, "Stand on these tiles.");
      step.addTileMarkers(new WorldPoint(3200, 3200, 0), new WorldPoint(3201, 3201, 0));
      assertEquals(2, s.export(step).getAsJsonArray("targets").size());
    }
  }

  @Test
  void exportsWhatDecidesTheWorldArrow() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("arrows", 1, "CooksAssistant"));
      var s = engine.sessions.get("arrows");
      var step = new DetailedQuestStep(s.helper, new WorldPoint(3208, 3213, 0), "Go here.");
      step.addTileMarker(new WorldPoint(3200, 3200, 0), 0);
      var result = s.export(step);
      // Only the defined point gets an arrow (DetailedQuestStep.renderArrow), not marked tiles.
      var targets = result.getAsJsonArray("targets");
      assertFalse(targets.get(0).getAsJsonObject().has("marked"));
      assertTrue(targets.get(1).getAsJsonObject().get("marked").getAsBoolean());
      assertFalse(result.has("hideWorldArrow"));
      step.setHideWorldArrow(true);
      assertTrue(s.export(step).get("hideWorldArrow").getAsBoolean());
    }
  }

  @Test
  void inventoryHighlightsCarryOnlyTheStepsHighlightedRequirements() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("highlights", 1, "CooksAssistant"));
      var s = engine.sessions.get("highlights");
      var knife = new ItemRequirement("Knife", 946);
      var step =
          new DetailedQuestStep(
              s.helper, "Use a knife on the marked painting.", knife.highlighted());
      var ids = s.export(step).getAsJsonArray("inventoryHighlights");
      assertEquals(1, ids.size(), "the highlighted requirement is exported");
      assertEquals(946, ids.get(0).getAsInt());

      // An unhighlighted requirement stays out: it is a checklist entry, not a hint.
      var plain = new DetailedQuestStep(s.helper, "Use a knife on the marked painting.", knife);
      assertEquals(0, s.export(plain).getAsJsonArray("inventoryHighlights").size());
    }
  }

  @Test
  void inventoryHighlightsSkipAStepThatHidesItsRequirements() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("hidden", 1, "CooksAssistant"));
      var s = engine.sessions.get("hidden");
      var step =
          new DetailedQuestStep(
              s.helper, "Get the key.", new ItemRequirement("Knife", 946).highlighted());
      // DetailedQuestStep.makeWidgetOverlayHint returns first when hideRequirements is set.
      step.hideRequirements = true;
      var o = s.export(step);
      assertEquals(0, o.getAsJsonArray("inventoryHighlights").size());
      // Its teleports are skipped too; the client reads this to leave them unhighlighted.
      assertTrue(o.get("hideRequirements").getAsBoolean());
    }
  }

  @Test
  void inventoryHighlightsIncludeTheEnclosingConditionalStepsRequirements() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("lostTribe", 1, "the_lost_tribe");
      var snapshot = req.getAsJsonObject("snapshot");
      snapshot
          .getAsJsonObject("varbits")
          .addProperty(
              "" + com.questhelper.questinfo.QuestVarbits.QUEST_THE_LOST_TRIBE.getId(), 3);
      snapshot
          .getAsJsonObject("questStates")
          .addProperty(
              "" + com.questhelper.questinfo.QuestHelperQuest.THE_LOST_TRIBE.getId(),
              "IN_PROGRESS");
      var result = engine.evaluate(req);
      var active = result.getAsJsonObject("activeStep");
      assertNotNull(active, result.toString());
      // TheLostTribe stage 3: goMineRubble holds pickaxe.highlighted() itself, and its current
      // step (goDownToBasement, another ConditionalStep) leads to a step without the pickaxe.
      // ConditionalStep.makeWidgetOverlayHint highlights its own item requirements as well.
      var ids = new java.util.HashSet<Integer>();
      active.getAsJsonArray("inventoryHighlights").forEach(e -> ids.add(e.getAsInt()));
      assertTrue(ids.contains(1265), "bronze pickaxe highlighted: " + active);
    }
  }

  @Test
  void bankHighlightsSplitTheEnclosingStepsFromTheStartedStep() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("lostTribeBank", 1, "the_lost_tribe");
      var snapshot = req.getAsJsonObject("snapshot");
      snapshot
          .getAsJsonObject("varbits")
          .addProperty(
              "" + com.questhelper.questinfo.QuestVarbits.QUEST_THE_LOST_TRIBE.getId(), 3);
      snapshot
          .getAsJsonObject("questStates")
          .addProperty(
              "" + com.questhelper.questinfo.QuestHelperQuest.THE_LOST_TRIBE.getId(),
              "IN_PROGRESS");
      var active = engine.evaluate(req).getAsJsonObject("activeStep");
      // goMineRubble (a ConditionalStep) holds the pickaxe; ConditionalStep.makeWidgetOverlayHint
      // calls renderBank with it whether or not the Quest Helper bank tab is open.
      var bank = active.getAsJsonObject("bankHighlights");
      assertNotNull(bank, active.toString());
      var always = new java.util.HashSet<Integer>();
      bank.getAsJsonArray("always").forEach(e -> always.add(e.getAsInt()));
      assertTrue(always.contains(1265), "bronze pickaxe in the bank: " + bank);
    }
  }

  @Test
  void bankHighlightsOfTheStartedStepSkipHiddenRequirements() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("bankHidden", 1, "CooksAssistant"));
      var s = engine.sessions.get("bankHidden");
      // Unhighlighted and met or not: renderBank draws every item requirement's ids.
      var step = new DetailedQuestStep(s.helper, "Get the key.", new ItemRequirement("Knife", 946));
      var bank = s.export(step).getAsJsonObject("bankHighlights");
      assertEquals(946, bank.getAsJsonArray("outsideQuestTab").get(0).getAsInt());
      assertEquals(0, bank.getAsJsonArray("always").size());
      step.hideRequirements = true;
      assertEquals(
          0, s.export(step).getAsJsonObject("bankHighlights").getAsJsonArray("outsideQuestTab").size());
    }
  }

  @Test
  void widgetHighlightsAreTheStartedStepsWidgetHintsAsRules() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("widgetHints", 1, "CooksAssistant"));
      var s = engine.sessions.get("widgetHints");
      var widgetStep = new com.questhelper.steps.WidgetStep(s.helper, "Play the D key.", 554, 20);
      var withHint = new DetailedQuestStep(s.helper, "Buy a knife.");
      withHint.addWidgetHighlight(
          com.questhelper.steps.widget.WidgetHighlight.createShopItemHighlight(946));
      withHint.addSpellHighlight(com.questhelper.steps.widget.NormalSpells.VARROCK_TELEPORT);
      var emote =
          new com.questhelper.steps.EmoteStep(
              s.helper, com.questhelper.steps.emote.QuestEmote.CLAP, "Clap.");
      var sync =
          new com.questhelper.steps.QuestSyncStep(
              s.helper, com.questhelper.questinfo.QuestHelperQuest.COOKS_ASSISTANT, "Open the quest list.");
      var buttons = new java.util.HashSet<com.questhelper.steps.widget.WidgetDetails>();
      buttons.add(new com.questhelper.steps.widget.WidgetDetails(369, 12));
      var puzzle = new com.questhelper.steps.PuzzleStep(s.helper, () -> buttons);
      puzzle.startUp();
      var rules =
          PresentationExport.widgetHighlights(java.util.List.of(widgetStep, withHint, emote, sync, puzzle));
      assertEquals(
          "[{\"kind\":\"step\",\"id\":"
              + (554 << 16 | 20)
              + "},{\"kind\":\"widget\",\"id\":"
              + net.runelite.api.gameval.InterfaceID.Shopmain.ITEMS
              + ",\"children\":true,\"itemId\":946},{\"kind\":\"spell\",\"id\":"
              + (net.runelite.api.gameval.InterfaceID.MAGIC_SPELLBOOK << 16 | 3)
              + ",\"name\":\"Varrock Teleport\"},{\"kind\":\"emote\",\"id\":"
              + net.runelite.api.gameval.InterfaceID.Emote.CONTENTS
              + ",\"window\":"
              + net.runelite.api.gameval.InterfaceID.Emote.UNIVERSE
              + ",\"spriteId\":"
              + com.questhelper.steps.emote.QuestEmote.CLAP.getSpriteId()
              + "},{\"kind\":\"quest\",\"id\":"
              + (399 << 16 | 7)
              + ",\"list\":"
              + (399 << 16 | 6)
              + ",\"name\":\"Cook's Assistant\"},{\"kind\":\"button\",\"id\":"
              + (369 << 16 | 12)
              + "}]",
          rules.toString());
      // DetailedQuestStep.makeWidgetOverlayHint returns before its highlights when it hides
      // its requirements; DetailedOwnerStep only passes the call on to its current step.
      withHint.hideRequirements = true;
      assertEquals("[]", PresentationExport.widgetHighlights(java.util.List.of(withHint)).toString());
    }
  }

  @Test
  void activeStepCarriesWidgetHighlights() {
    try (var engine = new ReferenceEngine()) {
      var result = engine.evaluate(ReferenceTest.request("widgetHintsActive", 1, "CooksAssistant"));
      var active = result.getAsJsonObject("activeStep");
      assertNotNull(active, result.toString());
      assertNotNull(active.getAsJsonArray("widgetHighlights"), active.toString());
    }
  }

  @Test
  void dialogChoicesIncludeTheEnclosingConditionalStepsChoices() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("lostTribeDuke", 1, "the_lost_tribe");
      var snapshot = req.getAsJsonObject("snapshot");
      snapshot
          .getAsJsonObject("varbits")
          .addProperty(
              "" + com.questhelper.questinfo.QuestVarbits.QUEST_THE_LOST_TRIBE.getId(), 2);
      snapshot
          .getAsJsonObject("questStates")
          .addProperty(
              "" + com.questhelper.questinfo.QuestHelperQuest.THE_LOST_TRIBE.getId(),
              "IN_PROGRESS");
      // Next to Duke Horacio, on the first floor of Lumbridge Castle.
      var player = snapshot.getAsJsonObject("localPlayer");
      player.addProperty("x", 3210);
      player.addProperty("y", 3221);
      player.addProperty("plane", 1);
      snapshot.addProperty("plane", 1);
      var result = engine.evaluate(req);
      var active = result.getAsJsonObject("activeStep");
      assertNotNull(active, result.toString());
      // TheLostTribe stage 2: goTalkToDukeAfterHans holds the "... says he saw something"
      // choices; its current step, talkToDuke, has none. Both steps are on the event bus, so
      // QuestStep.onWidgetLoaded highlights the ConditionalStep's choices as well.
      var texts = new java.util.ArrayList<String>();
      active
          .getAsJsonArray("choiceRules")
          .forEach(e -> texts.add(e.getAsJsonObject().get("text").getAsString()));
      assertTrue(
          texts.contains("Hans says he saw something in the cellar"),
          "Duke choices highlighted: " + active);
    }
  }

  @Test
  void mapPointIsTheStartedStepsDefinedPoint() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("lostTribeMap", 1, "the_lost_tribe");
      var snapshot = req.getAsJsonObject("snapshot");
      snapshot
          .getAsJsonObject("varbits")
          .addProperty(
              "" + com.questhelper.questinfo.QuestVarbits.QUEST_THE_LOST_TRIBE.getId(), 2);
      snapshot
          .getAsJsonObject("questStates")
          .addProperty(
              "" + com.questhelper.questinfo.QuestHelperQuest.THE_LOST_TRIBE.getId(),
              "IN_PROGRESS");
      var player = snapshot.getAsJsonObject("localPlayer");
      player.addProperty("x", 3210);
      player.addProperty("y", 3221);
      player.addProperty("plane", 1);
      snapshot.addProperty("plane", 1);
      var active = engine.evaluate(req).getAsJsonObject("activeStep");
      // talkToDuke: new NpcStep(..., new WorldPoint(3210, 3222, 1), ...). DetailedQuestStep.startUp
      // puts its QuestHelperWorldMapPoint there.
      var point = active.getAsJsonObject("mapPoint");
      assertNotNull(point, active.toString());
      assertEquals(3210, point.get("x").getAsInt());
      assertEquals(3222, point.get("y").getAsInt());
      assertEquals(1, point.get("plane").getAsInt());
    }
  }

  /** Like JugPuzzle: a DetailedOwnerStep with its own, never-set currentStep field. */
  static class ShadowingOwner extends DetailedOwnerStep {
    @SuppressWarnings("unused")
    protected QuestStep currentStep;

    ShadowingOwner(com.questhelper.questhelpers.QuestHelper helper, QuestStep child)
        throws ReflectiveOperationException {
      super(helper, "Solve the puzzle.");
      // What startUpStep does to the field, without starting the child on an event bus.
      var f = DetailedOwnerStep.class.getDeclaredField("currentStep");
      f.setAccessible(true);
      f.set(this, child);
    }
  }

  @Test
  void inventoryHighlightsReachPastAnOwnerStepThatShadowsCurrentStep() throws Exception {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("owner", 1, "CooksAssistant"));
      var s = engine.sessions.get("owner");
      var child =
          new DetailedQuestStep(
              s.helper, "Light the furnace.", new ItemRequirement("Knife", 946).highlighted());
      var ids =
          PresentationExport.inventoryHighlights(new ShadowingOwner(s.helper, child), s.snapshot.client);
      // DetailedOwnerStep.makeWidgetOverlayHint reads DetailedOwnerStep's own currentStep.
      assertEquals(1, ids.size(), ids.toString());
      assertEquals(946, ids.get(0).getAsInt());
    }
  }

  /** The Forsaken Tower's PotionPuzzle has no words of its own: exported itself, it left a player with an empty step. */
  @Test
  void theActiveStepIsTheOneAnOwnerThatShadowsCurrentStepHasStarted() throws Exception {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("active", 1, "CooksAssistant"));
      var s = engine.sessions.get("active");
      var child = new DetailedQuestStep(s.helper, "Leave the tower's basement.");
      assertSame(child, PresentationExport.activeStep(new ShadowingOwner(s.helper, child)));
      var idle = new ShadowingOwner(s.helper, null);
      assertSame(idle, PresentationExport.activeStep(idle));
      assertSame(child, PresentationExport.activeStep(child));
    }
  }

  @Test
  void requirementCarriesItsWikiUrlForTheItemSourcesLink() {
    try (var engine = new ReferenceEngine()) {
      engine.evaluate(ReferenceTest.request("wiki", 1, "CooksAssistant"));
      var s = engine.sessions.get("wiki");
      var step =
          new DetailedQuestStep(s.helper, "Get the egg.", new ItemRequirement("Egg", 1944));
      var requirement = s.export(step).getAsJsonArray("requirements").get(0).getAsJsonObject();
      // ItemRequirement.getWikiUrl: the item's page, straight at its sources.
      var url = requirement.get("wikiUrl").getAsString();
      assertTrue(url.startsWith("https://oldschool.runescape.wiki/w/"), url);
      assertTrue(url.endsWith("#Item_sources"), url);
    }
  }

  @Test
  void standardWidgetStepIsARuleNotARecordedDrawing() {
    try (var engine = new ReferenceEngine()) {
      var req = ReferenceTest.request("widget", 1, "CooksAssistant");
      req.getAsJsonObject("snapshot")
          .add(
              "widgets",
              com.google.gson.JsonParser.parseString(
                  "[{\"id\":65538,\"bounds\":{\"x\":20,\"y\":30,\"width\":40,\"height\":50}}]"));
      engine.evaluate(req);
      var s = engine.sessions.get("widget");
      var step = new WidgetStep(s.helper, "Press this", 1, 2);
      s.services.inject(step);
      // The client draws WidgetStep's widget on its live widgets (widgetHighlights), so the
      // recorded overlays no longer hold it.
      assertEquals(0, s.export(step).getAsJsonArray("overlays").size());
      assertEquals(
          "[{\"kind\":\"step\",\"id\":65538}]",
          PresentationExport.widgetHighlights(java.util.List.of(step)).toString());
    }
  }
}
