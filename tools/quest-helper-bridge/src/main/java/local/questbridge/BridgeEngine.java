package local.questbridge;

import com.google.gson.*;
import com.questhelper.managers.QuestContainerManager;
import com.questhelper.questhelpers.*;
import com.questhelper.questinfo.QuestHelperQuest;
import com.questhelper.requirements.*;
import com.questhelper.requirements.item.ItemRequirement;
import com.questhelper.steps.*;
import java.io.*;
import java.lang.reflect.*;
import java.util.*;
import net.runelite.api.events.*;

/**
 * Atomic evaluations serialize access to upstream static container caches. Helper instances are
 * session-owned.
 */
public final class BridgeEngine implements AutoCloseable {
  /** A caller's events the snapshots already tell of (npcEvents). */
  static final Set<String> SNAPSHOT_EVENTS = Set.of("npcSpawned", "npcDespawned", "npcChanged");

  public static final String SOURCE = "06da90f982518a093f2fe1c9cfac5547fa7053d3";
  static final Gson GSON = new Gson();
  static final int DEFAULT_MAX_SESSIONS = 128;
  static final long DEFAULT_IDLE_MS = 30 * 60 * 1000L;
  final Map<String, Session> sessions = new HashMap<>();
  final JsonArray routes;
  final int maxSessions;
  /** Open sessions one caller may hold (0: no quota), so one caller can't take every slot. */
  int maxSessionsPerCaller;
  final long idleMs;
  final java.util.function.LongSupplier clock;

  public BridgeEngine() {
    this(DEFAULT_MAX_SESSIONS, DEFAULT_IDLE_MS, System::currentTimeMillis);
  }

  /**
   * A world that goes away without {@code /close} (a closed browser tab, a killed server) leaves
   * its sessions behind; they are stopped once idle for {@code idleMs}, so a bridge shared by many
   * worlds doesn't fill up.
   */
  public BridgeEngine(int maxSessions, long idleMs, java.util.function.LongSupplier clock) {
    if (maxSessions < 1 || idleMs < 1) throw new IllegalArgumentException("Invalid session limits");
    this.maxSessions = maxSessions;
    this.idleMs = idleMs;
    this.clock = clock;
    try (var in = BridgeEngine.class.getResourceAsStream("/catalog.json")) {
      routes =
          JsonParser.parseReader(
                  new InputStreamReader(
                      Objects.requireNonNull(in), java.nio.charset.StandardCharsets.UTF_8))
              .getAsJsonArray();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  public JsonObject catalog() {
    JsonObject o = new JsonObject();
    o.addProperty("protocol", 1);
    o.addProperty("sourceCommit", SOURCE);
    JsonArray quests = routes.deepCopy();
    for (var e : quests) {
      var q = e.getAsJsonObject();
      q.addProperty(
          "name",
          q.get("native").getAsBoolean() ? "Tutorial Island" : q.get("sourceKey").getAsString());
      q.addProperty("supported", true);
      if (q.getAsJsonArray("variants").size() > 0) {
        var v = q.getAsJsonArray("variants").get(0).getAsJsonObject();
        var info = QuestHelperQuest.valueOf(v.get("helperVariant").getAsString());
        metadata(q, info);
        PresentationExport.catalogMetadata(q, info);
        q.add("helperClass", v.get("helperClass"));
        q.add("helperVariant", v.get("helperVariant"));
        for (var variant : q.getAsJsonArray("variants")) {
          var vv = variant.getAsJsonObject();
          var variantInfo = QuestHelperQuest.valueOf(vv.get("helperVariant").getAsString());
          metadata(vv, variantInfo);
          PresentationExport.catalogMetadata(vv, variantInfo);
        }
      }
    }
    o.add("quests", quests);
    o.add("diagnostics", new JsonArray());
    return o;
  }

  static void metadata(JsonObject row, QuestHelperQuest info) {
    row.addProperty("name", info.getName());
    row.addProperty("questId", info.getId());
    Object varbit = field(info, "varbit"), varp = field(info, "varPlayer");
    if (varbit != null)
      row.addProperty("varbitId", ((com.questhelper.questinfo.QuestVarbits) varbit).getId());
    if (varp != null)
      row.addProperty("varpId", ((com.questhelper.questinfo.QuestVarPlayer) varp).getId());
  }

  JsonObject route(String key) {
    for (JsonElement e : routes)
      if (e.getAsJsonObject().get("questKey").getAsString().equals(key)
          || e.getAsJsonObject().get("sourceKey").getAsString().equals(key))
        return e.getAsJsonObject();
    throw new BridgeFailure("UNKNOWN_QUEST", "questKey", "Unknown quest " + key);
  }

  public JsonObject evaluate(JsonObject req) {
    return evaluate(req, "");
  }

  /** {@code caller} is the address the request came from, for the per-caller session quota. */
  public synchronized JsonObject evaluate(JsonObject req, String caller) {
    JsonObject result = new JsonObject();
    Session current = null;
    result.addProperty("protocol", 1);
    result.addProperty("sourceCommit", SOURCE);
    for (String k : List.of("session", "sequence", "questKey"))
      if (req.has(k)) result.add(k, req.get(k));
    result.add("activeStep", JsonNull.INSTANCE);
    result.add("panels", new JsonArray());
    result.add("diagnostics", new JsonArray());
    result.add("requests", new JsonArray());
    try {
      if (!req.has("protocol") || req.get("protocol").getAsInt() != 1)
        throw new BridgeFailure("PROTOCOL", "protocol", "Expected protocol 1");
      String id = req.get("session").getAsString(), key = req.get("questKey").getAsString();
      long seq = req.get("sequence").getAsLong();
      long now = clock.getAsLong();
      expireIdle(now);
      if (id.length() > 160 || sessions.size() >= maxSessions && !sessions.containsKey(id))
        throw new BridgeFailure("LIMIT", "session", "Session limit exceeded");
      if (maxSessionsPerCaller > 0 && !sessions.containsKey(id)) {
        int held = 0;
        for (Session other : sessions.values()) if (other.caller.equals(caller)) held++;
        if (held >= maxSessionsPerCaller)
          throw new BridgeFailure("LIMIT", "session", "Session limit exceeded for this caller");
      }
      Session s = sessions.get(id);
      if (s != null && seq <= s.sequence)
        throw new BridgeFailure("STALE_SEQUENCE", "sequence", "Sequence must increase");
      JsonObject route = route(key);
      String variant =
          req.has("helperVariant")
              ? req.get("helperVariant").getAsString()
              : route.getAsJsonArray("variants").isEmpty()
                  ? ""
                  : route
                      .getAsJsonArray("variants")
                      .get(0)
                      .getAsJsonObject()
                      .get("helperVariant")
                      .getAsString();
      if (!variant.isEmpty()) {
        boolean allowed = false;
        for (var v : route.getAsJsonArray("variants"))
          if (v.getAsJsonObject().get("helperVariant").getAsString().equals(variant))
            allowed = true;
        if (!allowed)
          throw new BridgeFailure(
              "INVALID_VARIANT", "helperVariant", "Variant does not belong to selected quest");
      }
      JsonObject snapshot = req.getAsJsonObject("snapshot");
      if (s == null || !s.key.equals(key) || !s.variant.equals(variant)) {
        if (s != null) s.dispose();
        s = new Session(key, variant, snapshot);
        s.caller = caller;
        sessions.put(id, s);
      } else s.snapshot.update(snapshot);
      s.sequence = seq;
      s.lastUsed = now;
      current = s;
      s.services.applyClientConfig(
          req.has("config") && req.get("config").isJsonObject()
              ? req.getAsJsonObject("config")
              : null);
      s.containers();
      try (var projection = new SnapshotProjection(s.snapshot)) {
        if (!s.started) {
          s.snapshot.deltaEvents.clear();
          s.snapshot.variableEvents.clear();
          s.start();
          s.snapshot.npcsTold(); // it read the scene as it started
          s.started = true;
        }
        // Before updateQuest: a step that starts there reads the scene itself, and would count an NPC told after it twice.
        for (Object event : s.snapshot.npcEvents()) {
          s.services.bus.post(event);
          if (event instanceof NpcDespawned gone) s.npcGone(gone);
        }
        s.snapshot.npcsTold();
        boolean changed = s.updateQuest();
        // QuestManager.handleVarbitChanged: a quest that has just become finished (or whose
        // helper has no step left) is shut down and the sidebar returns to the quest list.
        // Known difference: live OSRS only holds the stages the helper has steps for, but tsps
        // also holds others (A Kingdom Divided 1, 11, 25...). A quest still in progress at such
        // a stage stays open as "unavailable" instead of shutting down.
        if (changed && s.helper.getCurrentStep() == null && s.helper.isCompleted()
            || s.helper.hasQuestStateBecomeFinished()) {
          sessions.remove(id);
          s.dispose();
          result.add("pluginMessages", s.drainPluginMessages());
          result.addProperty("status", "closed");
          return result;
        }
        s.syncShortestPath();
        if (req.has("lockSection") && req.get("lockSection").isJsonObject()) s.lock(req.getAsJsonObject("lockSection"));
        s.tellVariables();
        for (Object event : s.snapshot.deltaEvents) s.services.bus.post(event);
        s.snapshot.deltaEvents.clear();
        s.services.flush();
        s.replayHistory();
        boolean actualTick = false;
        if (req.has("events"))
          for (JsonElement event : req.getAsJsonArray("events")) {
            JsonObject dto = event.getAsJsonObject();
            String type = dto.get("type").getAsString();
            if (SNAPSHOT_EVENTS.contains(type)) continue;
            if (type.equals("gameTick")) actualTick = true;
            s.event(dto);
          }
        if (!actualTick) s.services.bus.post(new GameTick());
        s.services.flush();
        QuestStep step = s.helper.getCurrentStep();
        if (step != null) {
          step = PresentationExport.activeStep(step);
          if (step instanceof ConditionalStep && !(Boolean) field(step, "started"))
            throw new BridgeFailure(
                "INCOMPLETE_LIFECYCLE",
                "ConditionalStep.startUp",
                "Conditional step has not completed startup");
          JsonObject active = s.export(step);
          // Enclosing ConditionalSteps highlight their own item requirements and dialog
          // choices as well.
          active.add(
              "inventoryHighlights",
              PresentationExport.inventoryHighlights(s.helper.getCurrentStep(), s.snapshot.client));
          var started = PresentationExport.currentSteps(s.helper.getCurrentStep());
          active.add("choiceRules", PresentationExport.choiceRules(started, s.snapshot.client));
          var mapPoint = PresentationExport.mapPoint(started);
          if (mapPoint != null) active.add("mapPoint", mapPoint);
          active.add("bankHighlights", PresentationExport.bankHighlights(started));
          active.add("widgetHighlights", PresentationExport.widgetHighlights(started));
          result.add("activeStep", active);
        }
        JsonArray panels = new JsonArray();
        for (var panel : s.helper.getPanels()) {
          JsonObject p = new JsonObject();
          p.addProperty("title", panel.getHeader());
          JsonArray text = new JsonArray();
          for (var ps : panel.getSteps())
            if (ps.getText() != null) for (String t : ps.getText()) text.add(t);
          p.add("text", text);
          panels.add(p);
        }
        result.add("panels", panels);
        JsonArray presentation = new JsonArray();
        final Session cur = s;
        QuestStep shown = step;
        var client = cur.snapshot.client;
        var config = cur.services.config;
        PresentationExport.part(
            result,
            "overview",
            presentation,
            () -> PresentationExport.overview(cur.helper, client, config, presentation));
        PresentationExport.part(
            result,
            "sections",
            presentation,
            () -> {
              cur.sectionIndex.clear();
              return PresentationExport.sections(
                  cur.helper.getPanels(), shown, cur.helper.getVar(), client, config, cur.sectionIndex);
            });
        if (cur.helper.getCurrentStep() != null)
          PresentationExport.part(
              result,
              "overlayPanel",
              presentation,
              () ->
                  PresentationExport.overlayPanel(
                      cur.helper.getCurrentStep(), cur.helper.getQuestHelperPlugin()));
        if (req.has("bankTab") && req.get("bankTab").getAsBoolean())
          PresentationExport.part(result, "bankTab", presentation, cur::bankTab);
        // A part (the item list of The Dig Site) that needs state the snapshot lacks asks for it like a step does.
        for (var diagnostic : presentation) report(result, diagnostic.getAsJsonObject());
        result.addProperty(
            "status",
            s.helper.isCompleted() ? "complete" : step != null ? "active" : "unavailable");
      }
    } catch (Throwable error) {
      Throwable t = error;
      while ((t instanceof InvocationTargetException
              || t instanceof java.lang.reflect.UndeclaredThrowableException)
          && t.getCause() != null) t = t.getCause();
      BridgeFailure f =
          t instanceof BridgeFailure b
              ? b
              : new BridgeFailure(
                  "ENGINE_ERROR", t.getClass().getName(), String.valueOf(t.getMessage()));
      result.add("activeStep", JsonNull.INSTANCE);
      result.addProperty(
          "status", f.code.equals("UNSUPPORTED_API") ? "unsupported" : "unavailable");
      report(result, f.diagnostic());
      if (!(t instanceof BridgeFailure)) t.printStackTrace();
    }
    result.add("pluginMessages", current == null ? new JsonArray() : current.drainPluginMessages());
    return result;
  }

  /** Adds a failure to the result's diagnostics, and the state it lacked to its requests, each once. */
  static void report(JsonObject result, JsonObject diagnostic) {
    var asked = (JsonArray) diagnostic.remove("requests");
    var requests = result.getAsJsonArray("requests");
    if (asked != null)
      for (var request : asked) if (!requests.contains(request)) requests.add(request);
    result.getAsJsonArray("diagnostics").add(diagnostic);
  }

  /** Stops and drops every session nobody has evaluated for {@code idleMs}. */
  synchronized int expireIdle(long now) {
    int expired = 0;
    for (var it = sessions.values().iterator(); it.hasNext(); ) {
      Session s = it.next();
      if (now - s.lastUsed < idleMs) continue;
      it.remove();
      s.dispose();
      expired++;
    }
    return expired;
  }

  public synchronized boolean closeSession(String session) {
    Session s = sessions.remove(session);
    if (s == null) return false;
    s.dispose();
    return true;
  }

  @Override
  public synchronized void close() {
    for (Session s : sessions.values()) s.dispose();
    sessions.clear();
  }

  final class Session {
    final String key, variant;
    final SnapshotClient snapshot;
    final HeadlessServices services;
    final QuestHelper helper;
    long sequence = -1;
    long lastUsed;
    String caller = "";
    boolean started;
    /** useShortestPath as the steps last saw it (QuestHelperPlugin.onConfigChanged's toggle). */
    boolean shortestPath;
    final Set<String> history = new HashSet<>();
    final List<com.questhelper.panel.PanelDetails> sectionIndex = new ArrayList<>();

    /** QuestStepPanel.lockSection: the sidebar's "mark section as complete" toggle. */
    void lock(JsonObject request) {
      int index = request.get("section").getAsInt();
      if (index < 0 || index >= sectionIndex.size())
        throw new BridgeFailure("INVALID_SECTION", "lockSection", "Unknown section " + index);
      QuestStep locking = sectionIndex.get(index).getLockingQuestSteps();
      if (locking == null)
        throw new BridgeFailure("INVALID_SECTION", "lockSection", "Section is not lockable");
      locking.setLockedManually(request.get("locked").getAsBoolean());
    }

    Session(String key, String variant, JsonObject state) throws ReflectiveOperationException {
      this.key = key;
      this.variant = variant;
      snapshot = new SnapshotClient(state);
      services = new HeadlessServices(snapshot);
      if (variant.isEmpty())
        throw new BridgeFailure(
            "NATIVE_ROUTE", "questKey", "Tutorial Island is provided by the native client route");
      QuestHelperQuest info = QuestHelperQuest.valueOf(variant);
      helper = info.getQuestHelper().getClass().getDeclaredConstructor().newInstance();
      helper.setQuest(info);
      helper.setConfig(services.config);
      services.selectedQuest = helper;
      helper.setInjector(
          (com.google.inject.Injector) services.service(com.google.inject.Injector.class));
      helper.setQuestHelperPlugin(
          (com.questhelper.QuestHelperPlugin)
              services.service(com.questhelper.QuestHelperPlugin.class));
      services.inject(helper);
    }

    void containers() {
      int tick = snapshot.number("tick");
      for (var c : QuestContainerManager.getOrderedListOfContainers()) {
        c.setSpecialMethodToObtainItems(null);
        c.update(-1, new net.runelite.api.Item[0]);
      }
      QuestContainerManager.getInventoryData().update(tick, snapshot.items("inventory"));
      QuestContainerManager.getEquippedData().update(tick, snapshot.items("equipment"));
      if (snapshot.state.has("bank"))
        QuestContainerManager.getBankData().update(tick, snapshot.items("bank"));
    }

    void start() {
      // Rebuilt requirements need the authoritative dialogue history again.
      history.clear();
      try {
        shortestPath = services.config.useShortestPath();
        helper.init();
        // Sailing replaced the quest chain (22414) with the ordinary chain. Saved chains still work.
        if (key.equals("taste_of_hope")
            && field(helper, "chain") instanceof ItemRequirement chain
            && !chain.getAllIds().contains(32886)) {
          chain.addAlternates(32886);
        }
        helper.startUp(services.config);
        renumberNpcs();
        services.bus.register(helper);
        services.flush();
      } catch (RuntimeException error) {
        abortCurrentStep(error);
        services.bus.unregister(helper);
        throw error;
      }
    }

    /** Revision 242 gave Crab Quest's floatsam (16475-16477) new ids; the pinned helper's are someone else's now. */
    private void renumberNpcs() {
      if (!key.equals("crab_quest")) return;
      for (var member : helper.getClass().getDeclaredFields()) {
        if (!NpcStep.class.isAssignableFrom(member.getType())) continue;
        NpcStep step = (NpcStep) field(helper, member.getName());
        if (step == null || !step.allIds().contains(16475)) continue;
        step.addAlternateNpcs(16817, 16818, 16819);
        if (helper.getCurrentStep() != null && helper.getCurrentStep().getActiveStep() == step) step.scanForNpcs();
      }
    }

    /**
     * QuestHelperPlugin.onConfigChanged("useShortestPath"): QuestManager.activateShortestPath or
     * disableShortestPath on the current step's active step.
     */
    void syncShortestPath() {
      boolean use = services.config.useShortestPath();
      if (use == shortestPath) return;
      shortestPath = use;
      QuestStep step = helper.getCurrentStep();
      if (step == null) return;
      step = PresentationExport.activeStep(step);
      if (use) step.setShortestPath();
      // DetailedQuestStep.disableShortestPath reads definedPoint without a null check.
      else if (!(step instanceof DetailedQuestStep d) || d.getDefinedPoint() != null)
        step.disableShortestPath();
      services.flush();
    }

    /** The "shortestpath" messages upstream posted since the last evaluation, as JSON. */
    JsonArray drainPluginMessages() {
      JsonArray out = new JsonArray();
      for (var message : services.pluginMessages) {
        JsonObject m = new JsonObject();
        m.addProperty("namespace", message.getNamespace());
        m.addProperty("name", message.getName());
        JsonObject data = new JsonObject();
        if (message.getData() != null)
          for (var e : message.getData().entrySet()) {
            if (e.getValue() instanceof net.runelite.api.coords.WorldPoint p) {
              JsonObject point = new JsonObject();
              point.addProperty("x", p.getX());
              point.addProperty("y", p.getY());
              point.addProperty("plane", p.getPlane());
              data.add(e.getKey(), point);
            } else data.add(e.getKey(), GSON.toJsonTree(e.getValue()));
          }
        m.add("data", data);
        out.add(m);
      }
      services.pluginMessages.clear();
      return out;
    }

    /**
     * QuestHelperPlugin.getPluginBankTagItemsForSections: upstream's QuestHelperBankTagService
     * sections (all items), and itemsToTag (the missing items) for the Grand Exchange search.
     */
    JsonObject bankTab() {
      var service = new com.questhelper.bank.banktab.QuestHelperBankTagService();
      services.inject(service);
      JsonArray sections = new JsonArray();
      for (var tab : service.getPluginBankTagItemsForSections(false)) {
        JsonObject t = new JsonObject();
        t.addProperty("name", tab.getName());
        t.add("items", bankTabItems(tab.getItems()));
        t.add("recommendedItems", bankTabItems(tab.getRecommendedItems()));
        sections.add(t);
      }
      JsonObject o = new JsonObject();
      o.add("sections", sections);
      List<Integer> missing = new ArrayList<>();
      for (var tab : service.getPluginBankTagItemsForSections(true))
        for (var item : tab.getItems())
          for (Integer id : item.getItemIDs()) if (id != null && !missing.contains(id)) missing.add(id);
      o.add("missingItems", GSON.toJsonTree(missing));
      return o;
    }

    JsonArray bankTabItems(List<com.questhelper.bank.banktab.BankTabItem> items) {
      JsonArray out = new JsonArray();
      for (var item : items) {
        JsonObject i = new JsonObject();
        i.addProperty("quantity", item.getQuantity());
        if (item.getText() != null) i.addProperty("text", item.getText());
        i.add("itemIds", GSON.toJsonTree(item.getItemIDs()));
        i.addProperty("displayId", item.getDisplayID());
        if (item.getDetails() != null) i.addProperty("details", item.getDetails());
        // QuestBankTab.makeBankText's tick or cross.
        i.addProperty("met", item.getItemRequirement().check(snapshot.client));
        out.add(i);
      }
      return out;
    }

    boolean updateQuest() {
      Object previousVar = helper instanceof BasicQuestHelper ? field(helper, "var") : null;
      try {
        return helper.updateQuest();
      } catch (RuntimeException error) {
        if (helper instanceof BasicQuestHelper
            && !Objects.equals(previousVar, field(helper, "var"))) {
          // BasicQuestHelper stores its new var and current root BEFORE startup.
          // Roll back only this failed transition, retaining the helper instance
          // and its earlier custom solver/history state. Next snapshot retries.
          setField(helper, "var", previousVar);
          abortCurrentStep(error);
        }
        throw error;
      }
    }

    void abortCurrentStep(RuntimeException original) {
      QuestStep root = helper.getCurrentStep();
      Set<QuestStep> visited = Collections.newSetFromMap(new IdentityHashMap<>());
      Deque<QuestStep> pending = new ArrayDeque<>();
      if (root != null) pending.add(root);
      while (!pending.isEmpty()) {
        QuestStep step = pending.removeFirst();
        if (!visited.add(step)) continue;
        if (step instanceof OwnerStep owner && owner.getSteps() != null)
          for (QuestStep child : owner.getSteps()) if (child != null) pending.add(child);
        if (step.getSubsteps() != null)
          for (QuestStep child : step.getSubsteps()) if (child != null) pending.add(child);
      }
      try {
        if (root != null) root.shutDown();
      } catch (RuntimeException cleanup) {
        throw new BridgeFailure(
            "LIFECYCLE_RECOVERY_FAILED",
            root.getClass().getName(),
            "Failed step cleanup: " + cleanup + "; original failure: " + original);
      } finally {
        // ConditionalStep registers a child BEFORE calling child.startUp, and
        // records currentStep only afterwards. Unregister the entire reachable
        // subtree so an interrupted child cannot remain an orphan subscriber.
        for (QuestStep step : visited) services.bus.unregister(step);
        setField(helper, "currentStep", null);
        services.callbacks.clear();
        services.eventErrors.clear();
        history.clear();
      }
    }

    void replayHistory() {
      if (snapshot.state.has("dialogueHistory"))
        for (var line : snapshot.state.getAsJsonArray("dialogueHistory")) {
          String text = line.getAsString();
          if (history.add(text))
            services.bus.post(
                new ChatMessage(null, net.runelite.api.ChatMessageType.DIALOG, "", text, "", 0));
        }
    }

    void stop() {
      if (started) {
        helper.shutDown();
        services.bus.unregister(helper);
      }
      services.callbacks.clear();
    }

    /** Stops a session that is being dropped, and lets the JVM collect it. */
    void dispose() {
      try {
        stop();
      } finally {
        services.releaseMocks();
      }
    }

    /**
     * Tells the steps of changed variables: puzzle steps work out their next click only then. A step's own exception is
     * dropped, as RuneLite's event bus logs it and goes on; a missing definition is asked for and the changes told again.
     */
    void tellVariables() {
      for (var event : snapshot.variableEvents) services.bus.post(event);
      services.eventErrors.removeIf(error -> !(error instanceof BridgeFailure));
      services.flush();
      snapshot.variableEvents.clear();
    }

    void event(JsonObject e) {
      services.bus.post(ClientEvents.convert(snapshot, e));
      services.flush();
    }

    /**
     * Only the current stage's steps hear the events. A client forgets the NPCs of the others when it
     * loads the next scene (ConditionalStep.onGameStateChanged); these snapshots have no such load,
     * so an NPC that goes is told to every stage's steps.
     */
    void npcGone(NpcDespawned gone) {
      if (!(helper instanceof BasicQuestHelper basic)) return;
      for (QuestStep step : basic.getStepList().values())
        if (step instanceof ConditionalStep conditional) conditional.handleNpcDespawned(gone, true);
    }

    JsonObject export(QuestStep step) {
      JsonObject o = new JsonObject();
      o.addProperty(
          "id",
          step.getClass().getName()
              + ":"
              + Objects.toString(
                  step.getId(), Integer.toHexString(Objects.toString(step.getText()).hashCode())));
      o.add("text", GSON.toJsonTree(step.getText() == null ? List.of() : step.getText()));
      JsonArray targets = new JsonArray(), reqs = new JsonArray(), choices = new JsonArray();
      if (step instanceof DetailedQuestStep d) {
        JsonObject target = new JsonObject();
        String kind =
            step instanceof NpcStep
                ? "npc"
                : step instanceof ObjectStep
                    ? "object"
                    : step instanceof ItemStep ? "item" : "tile";
        target.addProperty("kind", kind);
        boolean hasTarget = false;
        if (d.getDefinedPoint() != null && d.getDefinedPoint().getWorldPoint() != null) {
          var point = d.getDefinedPoint().getWorldPoint();
          target.addProperty("x", point.getX());
          target.addProperty("y", point.getY());
          target.addProperty("plane", point.getPlane());
          hasTarget = true;
        }
        List<Integer> ids = new ArrayList<>();
        if (step instanceof NpcStep || step instanceof ObjectStep) {
          String main = step instanceof NpcStep ? "npcID" : "objectID",
              alternate = step instanceof NpcStep ? "alternateNpcIDs" : "alternateObjectIDs";
          int id = (Integer) field(step, main);
          if (id >= 0) {
            target.addProperty("id", id);
            ids.add(id);
          }
          for (Object value : (Collection<?>) field(step, alternate))
            if ((Integer) value >= 0 && !ids.contains((Integer) value)) ids.add((Integer) value);
          if (!ids.isEmpty()) hasTarget = true;
          // NpcStep only highlights NPCs closer than this to its point.
          if (step instanceof NpcStep) target.addProperty("roam", (Integer) field(step, "maxRoamRange"));
        }
        if (step instanceof ItemStep)
          for (Requirement r : d.getRequirements())
            if (r instanceof ItemRequirement item
                && item.isActualItem()
                && item.shouldDisplayText(snapshot.client))
              for (int id : item.getAllIds()) if (id >= 0 && !ids.contains(id)) ids.add(id);
        if (!ids.isEmpty()) {
          target.add("ids", GSON.toJsonTree(ids));
          hasTarget = true;
        }
        if (hasTarget) targets.add(target);
        // DetailedQuestStep.renderArrow skips the world arrow of a step that hides it.
        if ((Boolean) field(d, "hideWorldArrow")) o.addProperty("hideWorldArrow", true);
        for (Object marked : (Collection<?>) field(d, "markedTiles")) {
          var point = ((com.questhelper.tools.QuestTile) marked).getWorldPoint();
          JsonObject t = new JsonObject();
          t.addProperty("kind", "tile");
          // Marked tiles are highlighted but get no arrow: only the defined point does.
          t.addProperty("marked", true);
          t.addProperty("x", point.getX());
          t.addProperty("y", point.getY());
          t.addProperty("plane", point.getPlane());
          targets.add(t);
        }
        reqs = PresentationExport.requirements(d.getRequirements(), snapshot.client, services.config);
        o.add(
            "recommended",
            PresentationExport.requirements(
                PresentationExport.castList(field(d, "recommended")), snapshot.client, services.config));
        o.add(
            "teleports",
            PresentationExport.requirements(
                PresentationExport.castList(field(d, "teleport")), snapshot.client, services.config));
        o.add("inventoryHighlights", PresentationExport.inventoryHighlights(d, snapshot.client));
        o.add("bankHighlights", PresentationExport.bankHighlights(List.of(d)));
        // DetailedQuestStep.makeWidgetOverlayHint skips its teleports too.
        if (d.hideRequirements) o.addProperty("hideRequirements", true);
      }
      for (var c : step.getChoices().getChoices()) {
        JsonObject x = new JsonObject();
        if (c.getChoice() != null) x.addProperty("text", c.getChoice());
        else x.addProperty("text", Objects.toString(field(c, "choiceById")));
        choices.add(x);
      }
      o.add("targets", targets);
      o.add("requirements", reqs);
      o.add("dialogueChoices", choices);
      o.add("choiceRules", PresentationExport.choiceRules(List.of(step), snapshot.client));
      // QuestStep.getGeInterfaceIcon: the items a Grand Exchange search shows for this step.
      if (field(step, "geInterfaceIcon") instanceof List<?> ge && !ge.isEmpty())
        o.add("geItems", GSON.toJsonTree(ge));
      o.add("widgets", new JsonArray());
      // A custom overlay may project through Perspective. A snapshot without camera geometry
      // (headless evaluation) must lose the drawing, not the step.
      JsonArray overlayDiagnostics = new JsonArray();
      PresentationExport.part(o, "overlays", overlayDiagnostics, () -> overlays(step));
      if (!o.has("overlays")) o.add("overlays", new JsonArray());
      o.add("overlayDiagnostics", overlayDiagnostics);
      return o;
    }

    JsonArray overlays(QuestStep step) {
      PortableGraphics graphics = new PortableGraphics(800, 600);
      try {
        for (String method :
            List.of(
                "makeWorldOverlayHint",
                "makeWidgetOverlayHint",
                "makeWorldArrowOverlayHint",
                "makeWorldLineOverlayHint")) {
          var m =
              step.getClass()
                  .getMethod(
                      method, java.awt.Graphics2D.class, com.questhelper.QuestHelperPlugin.class);
          boolean custom =
              m.getDeclaringClass().getName().startsWith("com.questhelper.helpers.quests.");
          boolean widgetMethod = method.equals("makeWidgetOverlayHint");
          // QuestHelperWidgetOverlay and QuestHelperWorldLineOverlay check these first.
          if (widgetMethod && !services.config.showWidgetHints()) continue;
          if (method.equals("makeWorldLineOverlayHint") && !services.config.showWorldLines())
            continue;
          boolean lines =
              method.equals("makeWorldLineOverlayHint")
                  && step instanceof DetailedQuestStep
                  && field(step, "linePoints") != null;
          if (custom || lines) {
            m.setAccessible(true);
            m.invoke(step, graphics, helper.getQuestHelperPlugin());
          } else if (widgetMethod && step instanceof WidgetStep) {
            // The client draws the widgets themselves (widgetHighlights); a solver's extra
            // drawing on a WidgetStep stays recorded.
            @SuppressWarnings("unchecked")
            var extras =
                (List<java.util.function.BiConsumer<java.awt.Graphics2D, com.questhelper.QuestHelperPlugin>>)
                    field(step, "extraWidgetOverlayHintFunctions");
            for (var extra : extras) extra.accept(graphics, helper.getQuestHelperPlugin());
          }
        }
      } catch (InvocationTargetException e) {
        if (e.getCause() instanceof RuntimeException r) throw r;
        throw new RuntimeException(e.getCause());
      } catch (ReflectiveOperationException e) {
        throw new IllegalStateException(e);
      } finally {
        graphics.dispose();
      }
      return graphics.commands;
    }
  }

  static Object field(Object o, String name) {
    for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass())
      try {
        Field f = c.getDeclaredField(name);
        f.setAccessible(true);
        return f.get(o);
      } catch (NoSuchFieldException ignored) {
      } catch (IllegalAccessException e) {
        throw new IllegalStateException(e);
      }
    throw BridgeFailure.unsupported("field " + name);
  }

  static void setField(Object o, String name, Object value) {
    for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass())
      try {
        Field f = c.getDeclaredField(name);
        f.setAccessible(true);
        f.set(o, value);
        return;
      } catch (NoSuchFieldException ignored) {
      } catch (IllegalAccessException e) {
        throw new IllegalStateException(e);
      }
    throw BridgeFailure.unsupported("field " + name);
  }
}
