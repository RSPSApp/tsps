package local.questexport;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import com.questhelper.helpers.miniquests.enchantedkey.*;
import com.questhelper.helpers.miniquests.themagearenaii.*;
import com.questhelper.helpers.quests.monkeymadnessii.MM2AgilityNodes;
import com.questhelper.helpers.quests.monkeymadnessii.MM2Route;
import com.questhelper.helpers.quests.whileguthixsleeps.*;
import com.questhelper.questinfo.QuestHelperQuest;
import com.questhelper.requirements.ConfigRequirement;
import com.questhelper.requirements.Requirement;
import com.questhelper.requirements.item.ItemRequirement;
import com.questhelper.requirements.quest.QuestRequirement;
import com.questhelper.steps.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import net.runelite.api.gameval.VarbitID;
import org.junit.jupiter.api.Test;

class GraphExport {
  static class Graph {
    // Injected services, rendering internals and mutable state from the initialization tick.
    private static final Set<String> SKIP =
        Set.of(
            "questHelper",
            "client",
            "config",
            "eventBus",
            "questHelperPlugin",
            "plugin",
            "currentStep",
            "icon",
            "mapPoint",
            "tileHighlights",
            "objects",
            "npcs",
            "lastDialogSeen",
            "started",
            "currentRender",
            "clientThread",
            "worldMapPointManager",
            "itemManager",
            "spriteManager",
            "overlayManager",
            "chatConditions",
            "npcConditions",
            "dialogConditions",
            "runeliteConditions",
            "tooltipManager",
            "modelOutlineRenderer",
            "visibilityHelper",
            "configManager",
            "questHelperConfig",
            "matchesFound",
            "lastCheckedTick",
            "knownContainerStates",
            "hasPassed",
            "hasSeenDialog",
            "hasFiredWarning",
            "hasReceivedChatMessage",
            "hasScrolled",
            "hasFoundItemThisLoad",
            "lastDock",
            "lastPlane",
            "revalidateObjects",
            "ARROW_SHIFT_Y",
            "MAX_RENDER_SIZE");
    final IdentityHashMap<Object, Integer> seen = new IdentityHashMap<>();
    final List<Object> queue = new ArrayList<>();
    final List<Object> nodes = new ArrayList<>();

    Object encode(Object x) {
      if (x instanceof String s) return s.replace("fixture", "{playerName}");
      if (x instanceof java.awt.geom.Point2D p) return List.of(p.getX(), p.getY());
      if (x == null || x instanceof Boolean || x instanceof Number || x instanceof Character)
        return x;
      if (x instanceof Enum<?> e) return e.name();
      if (x instanceof net.runelite.api.coords.WorldPoint p)
        return List.of(p.getX(), p.getY(), p.getPlane());
      if (x instanceof java.util.regex.Pattern p)
        return new TreeMap<>(Map.of("regex", p.pattern(), "flags", p.flags()));
      if (x instanceof Map<?, ?> map) {
        var a = new ArrayList<>();
        // Map.of randomizes iteration. Conditional branches use a LinkedHashMap and must retain
        // priority.
        if (!(map instanceof SequencedMap<?, ?>)
            && (map.keySet().stream().allMatch(Integer.class::isInstance)
                || map.keySet().stream().allMatch(Enum.class::isInstance)))
          map = new TreeMap<>(map);
        map.forEach((k, v) -> a.add(Arrays.asList(encode(k), encode(v))));
        return a;
      }
      if (x instanceof Collection<?> c) return c.stream().map(this::encode).toList();
      Class<?> t = x.getClass();
      String name = t.getName();
      if (t.isArray()) {
        var a = new ArrayList<>();
        for (int i = 0; i < Array.getLength(x); i++) a.add(encode(Array.get(x, i)));
        return a;
      }
      if (!(x instanceof com.questhelper.tools.QuestTile
              || x instanceof com.questhelper.helpers.quests.templeoftheeye.RunicEnergy
              || name.equals("com.questhelper.helpers.quests.recruitmentdrive.LadyTableStep$Statue")
              || name.equals("com.questhelper.helpers.quests.icthlarinslittlehelper.RowSolution")
              || x instanceof com.questhelper.helpers.quests.theheartofdarkness.StatueDetails
              || x instanceof com.questhelper.helpers.quests.songoftheelves.BaxtorianPillar
              || x instanceof com.questhelper.helpers.quests.thepathofglouphrie.Solution
              || x instanceof com.questhelper.util.QuestStepIcon
              || name.equals(
                  "com.questhelper.helpers.quests.thebloodmoonrises.CastleDrakanRoomNetwork")
              || name.equals(
                  "com.questhelper.helpers.quests.thebloodmoonrises.CastleDrakanRoomNetwork$Room")
              || name.equals(
                  "com.questhelper.helpers.quests.thebloodmoonrises.CastleDrakanRoomNetwork$Edge")
              || x instanceof QuestStep
              || x instanceof Requirement
              || name.matches("com[.]questhelper[.](requirements|steps|panel|rewards)[.].*"))
          || t.isSynthetic()) return Map.of("unhandled", name.split("[$][$]Lambda|/")[0]);
      if (!seen.containsKey(x)) {
        seen.put(x, queue.size());
        queue.add(x);
      }
      return Map.of("ref", seen.get(x));
    }

    void drain() throws Exception {
      for (int i = nodes.size(); i < queue.size(); i++) {
        Object o = queue.get(i);
        Class<?> t = o.getClass();
        var node = new LinkedHashMap<String, Object>();
        node.put("type", t.getName().replace("com.questhelper.", ""));
        node.put(
            "kind",
            o instanceof QuestStep ? "step" : o instanceof Requirement ? "condition" : "data");
        if (o instanceof QuestStep && t.getName().startsWith("com.questhelper.helpers.")) {
          Class<?> base = t.getSuperclass();
          while (!base.getName().startsWith("com.questhelper.steps.")) base = base.getSuperclass();
          node.put("baseStep", base.getName().substring("com.questhelper.".length()));
        }
        if (o instanceof com.questhelper.helpers.quests.monkeymadnessii.AgilityDungeonSteps) {
          node.put(
              "fifthSectionMap",
              Arrays.stream(MM2AgilityNodes.values()).map(a -> encode(a.getPaths())).toList());
          node.put(
              "routes",
              Arrays.stream(MM2Route.values())
                  .map(
                      r ->
                          List.of(
                              r.name(),
                              r.getIdStart(),
                              r.getIdEnd(),
                              encode(r.getStartWp()),
                              encode(r.getEndWp()),
                              encode(r.getWrongWay()),
                              encode(r.getPath())))
                  .toList());
        }
        if (o instanceof HerblorePuzzle) {
          node.put(
              "dolmens",
              Arrays.stream(DolmenType.values())
                  .map(
                      d ->
                          Arrays.asList(
                              d.name(),
                              d.getObjectID(),
                              d.getCompleteState(),
                              encode(d.getItemRequirements())))
                  .toList());
          node.put(
              "locations",
              Arrays.stream(StatueLocation.values())
                  .map(
                      s ->
                          Arrays.asList(
                              s.getVarbitID(),
                              encode(s.getLocation()),
                              s.getDirectionText(),
                              encode(s.getPath())))
                  .toList());
        }
        if (o instanceof MageArenaBossStep) {
          node.put(
              "locations",
              Arrays.stream(MageArenaSpawnLocation.values())
                  .map(l -> List.of(l.ordinal(), encode(l.getWorldPoint()), l.getArea()))
                  .toList());
          node.put(
              "temperatures",
              Arrays.stream(MageArenaTemperature.values())
                  .map(v -> List.of(v.getText(), v.getMinDistance(), v.getMaxDistance()))
                  .toList());
        }
        if (o instanceof EnchantedKeyDigStep) {
          node.put(
              "locations",
              Arrays.stream(EnchantedKeyDigLocation.values())
                  .map(l -> List.of(l.getBit(), encode(l.getWorldPoint()), l.getArea()))
                  .toList());
          node.put(
              "temperatures",
              Arrays.stream(EnchantedKeyTemperature.values())
                  .map(v -> List.of(v.getText(), v.getMinDistance(), v.getMaxDistance()))
                  .toList());
        }
        if (t.getName().endsWith(".EggSolver$EggPieceRequirement"))
          node.put("widgetId", net.runelite.api.gameval.InterfaceID.Jigsaw.PIECES);
        if (t.getName().endsWith(".CastleDrakanRoomNetwork$1")) {
          var network = ReferenceEngine.field(o, "this$0");
          var rooms = (Map<?, ?>) ReferenceEngine.field(network, "rooms");
          var room = rooms.get(ReferenceEngine.field(o, "val$key"));
          node.put("location", encode(ReferenceEngine.field(room, "location")));
        }
        if (o instanceof ConfigRequirement) {
          // All four constructor sites at this pinned revision use config::solvePuzzles.
          node.put("configKey", "solvePuzzles");
          node.put("configDefault", true);
        }
        if (o instanceof QuestRequirement r) {
          var meta = new JsonObject();
          ReferenceEngine.metadata(meta, r.getQuest());
          node.put("questId", meta.get("questId"));
          node.put("completeValue", ReferenceEngine.field(r.getQuest(), "completeValue"));
          if (meta.has("varbitId")) node.put("varbitID", meta.get("varbitId"));
          if (meta.has("varpId")) node.put("varPlayerID", meta.get("varpId"));
        }
        if (o instanceof ItemRequirement item
            && Boolean.TRUE.equals(ReferenceEngine.field(item, "isChargedItem"))) {
          var charges = new TreeMap<Integer, Integer>();
          for (int id : item.getAllIds()) {
            var charge = com.questhelper.collections.ItemWithCharge.findItem(id);
            if (charge != null) charges.put(id, charge.getCharges());
          }
          node.put("charges", charges);
        }
        if (o instanceof com.questhelper.requirements.npc.DialogRequirement)
          node.put("chatModalId", net.runelite.api.gameval.InterfaceID.Chatbox.CHATMODAL);
        if (o instanceof com.questhelper.requirements.npc.NoFollowerRequirement)
          node.put("varPlayerID", net.runelite.api.gameval.VarPlayerID.FOLLOWER_NPC);
        if (o instanceof com.questhelper.requirements.player.SpellbookRequirement)
          node.put("varbitID", VarbitID.SPELLBOOK);
        if (o instanceof com.questhelper.requirements.player.PrayerRequirement)
          node.put(
              "varbitID", ((net.runelite.api.Prayer) ReferenceEngine.field(o, "prayer")).getVarbit());
        if (o instanceof com.questhelper.requirements.player.ShipInPortRequirement) {
          node.put(
              "portId",
              ((com.questhelper.requirements.util.Port) ReferenceEngine.field(o, "port")).getId());
          node.put(
              "dockVarbits",
              (boolean) ReferenceEngine.field(o, "strictOnRecentShip")
                  ? List.of(VarbitID.SAILING_BOARDED_BOAT_LAST_DOCK)
                  : List.of(
                      VarbitID.SAILING_BOAT_1_PORT,
                      VarbitID.SAILING_BOAT_2_PORT,
                      VarbitID.SAILING_BOAT_3_PORT,
                      VarbitID.SAILING_BOAT_4_PORT,
                      VarbitID.SAILING_BOAT_5_PORT));
        }
        // The research-note solver returns a fixed set and highlights each parent widget.
        // Evaluate that callback at export. All other calculators must still fail closed.
        boolean researchNotes =
            o instanceof PuzzleStep
                && ReferenceEngine.field(o, "questHelper")
                    instanceof com.questhelper.helpers.quests.animalmagnetism.AnimalMagnetism;
        boolean towerSolver = false;
        if (o instanceof PuzzleStep
            && ReferenceEngine.field(o, "questHelper")
                instanceof com.questhelper.helpers.quests.toweroflife.TowerOfLife tower) {
          for (String machine : List.of("PressureMachine", "PipeMachine", "Cage")) {
            var wrapper = ReferenceEngine.field(tower, "solve" + machine + "Puzzle");
            if (ReferenceEngine.field(wrapper, "solvingStep") == o) {
              towerSolver = true;
              node.put("type", "helpers.quests.toweroflife." + machine);
              node.put("baseStep", "steps.QuestStep");
              break;
            }
          }
        }
        if (researchNotes) {
          var buttons = new com.questhelper.helpers.quests.animalmagnetism.PuzzleSolver().solver();
          node.put("type", "steps.DetailedQuestStep");
          node.put(
              "widgetDetails",
              encode(
                  buttons.stream()
                      .sorted(Comparator.comparingInt(w -> w.childID))
                      .map(
                          w -> new com.questhelper.steps.widget.WidgetDetails(w.groupID, w.childID))
                      .toList()));
        }
        if (o instanceof OwnerStep owner) node.put("children", encode(owner.getSteps()));
        for (Class<?> c = t;
            c != null && c.getName().startsWith("com.questhelper.");
            c = c.getSuperclass()) {
          var fields = c.getDeclaredFields();
          Arrays.sort(fields, Comparator.comparing(Field::getName));
          for (Field f : fields) {
            if ((researchNotes || towerSolver)
                && Set.of("highlightCalculator", "highlightedButtons").contains(f.getName()))
              continue;
            if (o instanceof EnchantedKeyDigStep && f.getName().equals("enchantedKeySolver"))
              continue;
            // The owner supplies the initial steps. Do not traverse back to the entire quest.
            if (o instanceof com.questhelper.helpers.quests.piratestreasure.RumSmugglingStep
                && f.getName().equals("pt")) continue;
            // MetalDoorSolver supplies the click-count text in the local widget overlay.
            if (o instanceof WidgetStep
                && f.getName().equals("extraWidgetOverlayHintFunctions")
                && ReferenceEngine.field(o, "questHelper")
                    instanceof com.questhelper.helpers.quests.thecurseofarrav.TheCurseOfArrav)
              continue;
            if (o instanceof ConfigRequirement && f.getName().equals("booleanSupplier")) continue;
            if (Modifier.isStatic(f.getModifiers())
                || f.isSynthetic()
                || SKIP.contains(f.getName())) continue;
            f.setAccessible(true);
            Object v = f.get(o);
            if (v == null || v instanceof Collection<?> a && a.isEmpty()) continue;
            node.putIfAbsent(f.getName(), encode(v));
          }
        }
        nodes.add(node);
      }
    }
  }

  @Test
  void export() throws Exception {
    var dir = Files.createDirectories(Path.of("build/export"));
    var gson = new GsonBuilder().serializeNulls().create();
    var exported = new HashSet<String>();
    var baseline = CoverageTest.stageRequest(QuestHelperQuest.COOKS_ASSISTANT, "cooks_assistant");
    Files.writeString(dir.resolve("baseline.json"), gson.toJson(baseline.get("snapshot")) + "\n");
    try (var engine = new ReferenceEngine()) {
      for (var route : engine.routes) {
        var row = route.getAsJsonObject();
        if (row.get("native").getAsBoolean()) continue;
        var key = row.get("questKey").getAsString();
        for (var variant : row.getAsJsonArray("variants")) {
          var info =
              QuestHelperQuest.valueOf(
                  variant.getAsJsonObject().get("helperVariant").getAsString());
          assertTrue(exported.add(info.name()), info.name());
          var base = CoverageTest.stageRequest(info, key);
          var out = graph(engine, info, key, base);
          engine.closeSession(info.name());
          var gates = thresholds(info);
          if (!gates.isEmpty()) {
            var profiles = new ArrayList<Object>();
            int combinations =
                switch (info) {
                  case CURSE_OF_THE_EMPTY_LORD -> 4;
                  case THE_FREMENNIK_ISLES -> 5; // Four skill combinations and one Ironman route.
                  default -> 1 << gates.size();
                };
            for (int mask = 0; mask < combinations; mask++) {
              var request = CoverageTest.stageRequest(info, key);
              var snapshot = request.getAsJsonObject("snapshot");
              var when = new ArrayList<Object>();
              for (int i = 0; i < gates.size(); i++) {
                var gate = gates.get(i);
                boolean alternate = (mask & (1 << i)) != 0;
                if (info == QuestHelperQuest.THE_FREMENNIK_ISLES
                    && mask == 4
                    && !gate.skill.equals("ironman")) continue;
                if (gate.skill.equals("charos") || gate.skill.equals("ironman")) {
                  var condition = new LinkedHashMap<String, Object>();
                  int id =
                      gate.skill.equals("ironman")
                          ? VarbitID.IRONMAN
                          : com.questhelper.questinfo.QuestVarbits.QUEST_GARDEN_OF_TRANQUILLITY
                              .getId();
                  condition.put("varbit", id);
                  condition.put("min", gate.min);
                  condition.put("pass", alternate);
                  when.add(condition);
                  snapshot
                      .getAsJsonObject("varbits")
                      .addProperty("" + id, alternate ? gate.min : 0);
                } else if (gate.skill.equals("varbit")) {
                  var condition = new LinkedHashMap<String, Object>();
                  condition.put("varbit", gate.min);
                  condition.put("value", mask);
                  when.add(condition);
                  snapshot.getAsJsonObject("varbits").addProperty("" + gate.min, mask);
                } else if (gate.skill.equals("quest")) {
                  var condition = new LinkedHashMap<String, Object>();
                  condition.put("questId", gate.min);
                  condition.put("pass", alternate);
                  when.add(condition);
                  if (alternate)
                    snapshot.getAsJsonObject("questStates").addProperty("" + gate.min, "FINISHED");
                } else if (gate.skill.equals("gender")) {
                  int gender = alternate ? 1 : 0;
                  snapshot.getAsJsonObject("localPlayer").addProperty("gender", gender);
                  when.add(Map.of("gender", gender));
                } else {
                  if (alternate) {
                    var skill = snapshot.getAsJsonObject("skills").getAsJsonObject(gate.skill);
                    skill.addProperty("real", gate.min - 1);
                    skill.addProperty("boosted", gate.min - 1);
                  }
                  var requirement = new LinkedHashMap<String, Object>();
                  requirement.put("skill", gate.skill);
                  requirement.put("stat", gate.stat);
                  requirement.put("min", gate.min);
                  requirement.put("pass", !alternate);
                  when.add(requirement);
                }
              }
              if (mask == 0) {
                out.put("when", when);
                continue;
              }
              var alternate = graph(engine, info, key, request);
              var session = engine.sessions.get(info.name());
              var answers = new JsonArray();
              CoverageTest.recordStages(engine, info, key, request, session.helper, answers);
              engine.closeSession(info.name());
              var profile = new LinkedHashMap<String, Object>();
              profile.put("when", when);
              profile.put("graph", alternate);
              profile.put("oracle", answers);
              profiles.add(profile);
            }
            out.put("profiles", profiles);
          }
          Files.writeString(dir.resolve(info.name() + ".json"), gson.toJson(out) + "\n");
        }
      }
    }
    assertEquals(209, exported.size());
  }

  // Construction-time branches in the pinned helpers. The default probe has all skills at 99.
  record Threshold(String skill, String stat, int min) {
    Threshold(String skill, int min) {
      this(skill, "real", min);
    }
  }

  static List<Threshold> thresholds(QuestHelperQuest info) {
    return switch (info.name()) {
      case "BONE_VOYAGE" -> List.of(new Threshold("WOODCUTTING", "max", 60));
      case "THE_GRAND_TREE" ->
          List.of(new Threshold("quest", QuestHelperQuest.TREE_GNOME_VILLAGE.getId()));
      case "EADGARS_RUSE" -> List.of(new Threshold("THIEVING", 30));
      case "CURSE_OF_THE_EMPTY_LORD" ->
          List.of(new Threshold("varbit", VarbitID.SECRET_GHOST_RANDOMISER));
      case "THE_FREMENNIK_ISLES" ->
          List.of(
              new Threshold("WOODCUTTING", 56),
              new Threshold("CRAFTING", 46),
              new Threshold("ironman", 1));
      case "GHOSTS_AHOY" -> List.of(new Threshold("charos", 3));
      case "HEROES_QUEST", "RAG_AND_BONE_MAN_II" -> List.of(new Threshold("AGILITY", 70));
      case "LUNAR_DIPLOMACY" -> List.of(new Threshold("gender", 1));
      case "MONKEY_MADNESS_II" -> List.of(new Threshold("AGILITY", "boosted", 71));
      case "MOURNINGS_END_PART_II" -> List.of(new Threshold("SLAYER", 86));
      case "ROYAL_TROUBLE" -> List.of(new Threshold("MINING", 30));
      case "THRONE_OF_MISCELLANIA" ->
          List.of(
              new Threshold("FARMING", 10),
              new Threshold("MINING", 30),
              new Threshold("WOODCUTTING", 45));
      case "TROLL_STRONGHOLD" ->
          List.of(new Threshold("AGILITY", 47), new Threshold("THIEVING", 30));
      default -> List.of();
    };
  }

  static Map<String, Object> graph(
      ReferenceEngine engine, QuestHelperQuest info, String key, JsonObject request) throws Exception {
    engine.evaluate(request);
    var session = engine.sessions.get(info.name());
    assertNotNull(session, info.name());
    var g = new Graph();
    var out = new LinkedHashMap<String, Object>();
    var h = session.helper;
    out.put("quest", key);
    out.put("variant", info.name());
    out.put("helper", h.getClass().getName());
    var meta = new JsonObject();
    ReferenceEngine.metadata(meta, info);
    PresentationExport.catalogMetadata(meta, info);
    out.put("metadata", meta);
    out.put("name", info.getName());
    out.put("questId", meta.get("questId"));
    if (meta.has("varbitId")) out.put("varbit", meta.get("varbitId"));
    if (meta.has("varpId")) out.put("varp", meta.get("varpId"));
    if (h instanceof com.questhelper.questhelpers.BasicQuestHelper basic)
      out.put("stages", g.encode(new TreeMap<>(basic.getStepList())));
    else {
      var root = g.encode(h.getCurrentStep());
      out.put("root", root);
      out.put("stages", CoverageTest.ROOT_PROBES.stream().map(v -> List.of(v, root)).toList());
    }
    var bindings = new LinkedHashMap<String, Object>();
    var names =
        switch (info) {
          case THE_HEART_OF_DARKNESS ->
              "hasReadCompletedNote knowPoemSolution inputArrows statueActivateSteps"
                  + " activateStatueRequirements elementalStatueDetails tellJanusPasscode";
          case SHEEP_SHEARER -> "skipIfFullInventory totalBallsNeeded totalWoolNeeded";
          case THE_GREAT_BRAIN_ROBBERY -> "neededStaples neededJars";
          case RAG_AND_BONE_MAN_I, RAG_AND_BONE_MAN_II ->
              "potOfVinegarNeeded potNeeded jugOfVinegarNeeded potOfVinegar";
          case HIS_FAITHFUL_SERVANTS ->
              "inAhrim isAhrimTunnel inDharok isDharokTunnel inVerac isVeracTunnel inGuthan"
                  + " isGuthanTunnel inKaril isKarilTunnel inTorag isToragTunnel";
          case THE_FINAL_DAWN ->
              "inMoonPuzzleRoom northPlatformSolutionKnown southPlatformSolutionKnown placeRoots"
                  + " kindling";
          default -> "";
        };
    if (!names.isEmpty())
      for (var name : names.split(" ")) {
        var value = ReferenceEngine.field(h, name);
        assertNotNull(value, info.name() + "." + name);
        bindings.put(name, g.encode(value));
      }
    if (info == QuestHelperQuest.RAG_AND_BONE_MAN_I
        || info == QuestHelperQuest.RAG_AND_BONE_MAN_II) {
      var map =
          (Map<?, ?>)
              ReferenceEngine.field(
                  h,
                  info == QuestHelperQuest.RAG_AND_BONE_MAN_I
                      ? "stepsForRagAndBoneManI"
                      : "stepsForRagAndBoneManII");
      var bones = new ArrayList<Object>();
      for (var bone : map.keySet())
        bones.add(
            g.encode(
                ((com.questhelper.helpers.quests.ragandboneman.RagBoneState) bone)
                    .hadBoneInVinegarItem()));
      bindings.put("bones", bones);
    }
    if (!bindings.isEmpty()) out.put("bindings", bindings);
    g.drain();
    out.put("stageNodes", g.nodes.size());
    out.put("items", g.encode(h.getItemRequirements()));
    out.put("recommended", g.encode(h.getItemRecommended()));
    out.put("requires", g.encode(h.getGeneralRequirements()));
    out.put("panels", g.encode(h.getPanels()));
    out.put("rewards", g.encode(h.getQuestRewards()));
    out.put("combat", g.encode(h.getCombatRequirements()));
    g.drain();
    out.put("nodes", g.nodes);
    assertEquals(g.seen.size(), g.nodes.size());

    return out;
  }
}
