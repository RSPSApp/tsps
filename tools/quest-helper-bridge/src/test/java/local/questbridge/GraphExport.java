package local.questbridge;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import com.questhelper.questinfo.QuestHelperQuest;
import com.questhelper.requirements.Requirement;
import com.questhelper.steps.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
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
      if (x == null
          || x instanceof String
          || x instanceof Boolean
          || x instanceof Number
          || x instanceof Character) return x;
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
            && map.keySet().stream().allMatch(Integer.class::isInstance)) map = new TreeMap<>(map);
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
        if (o instanceof OwnerStep owner) node.put("children", encode(owner.getSteps()));
        for (Class<?> c = t;
            c != null && c.getName().startsWith("com.questhelper.");
            c = c.getSuperclass()) {
          var fields = c.getDeclaredFields();
          Arrays.sort(fields, Comparator.comparing(Field::getName));
          for (Field f : fields) {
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
    try (var engine = new BridgeEngine()) {
      for (var route : engine.routes) {
        var row = route.getAsJsonObject();
        if (row.get("native").getAsBoolean()) continue;
        var key = row.get("questKey").getAsString();
        for (var variant : row.getAsJsonArray("variants")) {
          var info =
              QuestHelperQuest.valueOf(
                  variant.getAsJsonObject().get("helperVariant").getAsString());
          assertTrue(exported.add(info.name()), info.name());
          engine.evaluate(CoverageTest.stageRequest(info, key));
          var session = engine.sessions.get(info.name());
          assertNotNull(session, info.name());
          var g = new Graph();
          var out = new LinkedHashMap<String, Object>();
          var h = session.helper;
          out.put("quest", key);
          out.put("variant", info.name());
          out.put("helper", h.getClass().getName());
          var meta = new JsonObject();
          BridgeEngine.metadata(meta, info);
          out.put("name", info.getName());
          out.put("questId", meta.get("questId"));
          if (meta.has("varbitId")) out.put("varbit", meta.get("varbitId"));
          if (meta.has("varpId")) out.put("varp", meta.get("varpId"));
          if (h instanceof com.questhelper.questhelpers.BasicQuestHelper basic)
            out.put("stages", g.encode(new TreeMap<>(basic.getStepList())));
          else out.put("root", g.encode(h.getCurrentStep()));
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
          Files.writeString(dir.resolve(info.name() + ".json"), gson.toJson(out) + "\n");
          engine.closeSession(info.name());
        }
      }
    }
    assertEquals(209, exported.size());
  }
}
