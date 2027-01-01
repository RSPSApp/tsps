"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Quest Helper

const { MAIN_MODAL_UID, cacheDefinitions, track } = require("../../runtime/Sdk.PlayerSdk").shared;
const { NO_MODEL, PUZZLE_GROUPS } = require("../../../quests/questhelper/CacheWidgets.QuestHelper");
const { PLAYER_INTERACTION_OFFSET } = require("../mirror/ClientScene.PlayerSdk");
const SCENE_TILES = 104;
/** RuneLite's name for a skill, where it is not the game's. */
const RUNELITE_SKILL = { RUNECRAFTING: "RUNECRAFT" };

/** The child of a window's frame that the client's frame script writes the title in. */
const TITLE_CHILD = 1;

/** A loc's size in the cache, when it covers more than its own tile: a client's scene has it on each of them, and Quest Helper looks there. */
function wideSize({ id, type }) {
  if (type !== 10 && type !== 11) return null;
  const { sizeX = 1, sizeY = 1 } = cacheDefinitions().getObject(id) ?? {};
  return sizeX > 1 || sizeY > 1 ? { sizeX, sizeY } : null;
}

/** An open interface's components as the client draws them: the cache's look (a piano's key letters are never sent), then what the server sent. */
function drawnComponents(view, group) {
  const looks = cacheDefinitions().getInterfaceLooks(group);
  const uid = (id) => (group << 16) | id;
  // As the server said, of it or of what it is inside. What the cache starts hidden a client script may show, and those are not run here.
  const hidden = (id) => looks.has(id) && (view.hidden.get(uid(id)) === true || hidden(looks.get(id).parent));
  const drawn = new Map([...looks].map(([id, look]) => {
    const at = view.widgets.position.get(uid(id)) ?? look;
    const text = view.widgets.text.get(uid(id)) ?? look.text;
    const model = view.widgets.model.get(uid(id)) ?? look.model ?? NO_MODEL;
    return [id, { id: uid(id), originalX: at.x, originalY: at.y, hidden: hidden(id), modelId: model, ...(text && { text }),
      ...(look.title && { dynamicChildren: [{ id: uid(id), index: TITLE_CHILD, text: look.title }] }) }];
  }));
  // What each holds, in the cache's order: Quest Helper reads a window's words off the children of the one that holds its lines.
  // A child is the listed component itself: the bridge keeps the first it meets of an id, so a shorter copy would hide the rest.
  for (const [id, { parent }] of looks) {
    const holder = drawn.get(parent);
    if (holder) (holder.staticChildren ??= []).push(drawn.get(id));
  }
  return [...drawn.values()];
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadQuestHelper {
  /**
   * What the Quest Helper panel shows, from this run’s last local guide or the world’s plugin messages. The quest
   * list (`catalog`), the newest step (`result`: text, targets, dialogue choices, requirements, the quest's progress) and the last
   * few (`results`), or the `error` the server sent instead. A player who runs Quest Helper sees all of it.
   */
  getQuestHelper() {
    const local = require("../mirror/ClientQuestHelper.PlayerSdk").localScreen(this);
    if (local) return local;
    const qh = track(this.player(), this.core.World).questHelper; // the quest-helper plugin messages the client was sent
    if (!qh) return { catalog: null, result: null, results: [], error: null };
    return { catalog: qh.catalog, result: qh.results[qh.results.length - 1] ?? null, results: [...qh.results], error: qh.error };
  }

  /**
   * The snapshot a client's Quest Helper sends with an evaluate request, built from what this client holds: its scene (NPCs, locs and
   * ground items in view), what it carries and wears, its skills, the variables and interface text it was sent, and its position.
   * The same shape the agent MCP's headless snapshot has (Snapshot.QuestHelper.js); the server then puts its own vars, quest
   * states, containers and position over it, as it does for a browser.
   */
  getQuestHelperSnapshot({ radius = 32 } = {}) {
    const view = track(this.player(), this.core.World); // what the client was sent
    const me = this.getPlayer();
    const looks = view.scene?.players.get(view.scene.localIndex)?.appearance; // its own appearance block, as last sent
    // Inside a private copy of a place, the map the client was sent names the zones it copies, counted from where that map was built.
    const region = view.scene?.region;
    const copy = region?.instance ? region : null;
    const base = (zone) => (zone - 6) * 8;
    // The scene's corner stays where the client last built its map while the player walks in it (Quest Helper reads scene tiles).
    const holds = (zone, tile) => zone != null && tile >= base(zone) && tile < base(zone) + SCENE_TILES;
    const built = region && holds(region.regionX, me.x) && holds(region.regionY, me.y) ? region : null;
    const baseX = base(copy?.regionX ?? built?.regionX ?? me.x >> 3);
    const baseY = base(copy?.regionY ?? built?.regionY ?? me.y >> 3);
    // A client has nothing past its scene's edge, and a bridge built before it left such objects out fails on the first one.
    const inScene = ({ x, y }) => x >= baseX && x < baseX + SCENE_TILES && y >= baseY && y < baseY + SCENE_TILES;
    const items = (list) => list.map((item) => ({ id: item.id, quantity: item.amount ?? item.count ?? 1, slot: item.slot }));
    const skills = {};
    for (const skill of this.getSkills()) {
      const name = String(skill.name).toUpperCase();
      skills[RUNELITE_SKILL[name] ?? name] = { real: skill.baseLevel, boosted: skill.level, xp: skill.experience };
    }
    const modals = [...view.widgets.mounts].filter(([group, mount]) => mount.targetUid === MAIN_MODAL_UID || PUZZLE_GROUPS.has(group)); // Balloon Controls is a side panel
    const open = new Set([...modals, ...[...view.widgets.opened].filter(([, opened]) => opened?.modal)].map(([group]) => group));
    const widgets = [...open].flatMap((group) => drawnComponents(view, group));
    const listed = new Set(widgets.map((widget) => widget.id));
    for (const group of open) if (!listed.has(group << 16)) widgets.push({ id: group << 16 });
    for (const [id, text] of view.widgets.text) if (typeof text === "string" && text.length && !listed.has(id) && widgets.length < 2000) widgets.push({ id, text });
    require("../../../quests/questhelper/DrawnButtons.QuestHelper").addDrawnButtons(widgets, (group) => open.has(group));
    // The bridge refuses a snapshot that names an actor it does not hold, and adds the offset to a player's index: the snapshot holds
    // this player and the NPCs within `radius`, no other player.
    const npcs = this.getNearbyNpcs({ radius });
    const held = new Set(npcs.map((npc) => npc.index));
    const faced = (npc) => {
      const index = npc.interactingIndex ?? -1;
      if (npc.interactingPlayer) return index === me.index ? PLAYER_INTERACTION_OFFSET + index : -1;
      return held.has(index) ? index : -1;
    };
    return {
      hintArrowNpcIndex: view.hint?.kind === "npc" ? view.hint.index : -1, // the arrow the client was last sent, as its own hint arrow
      varps: { ...view.widgets.vars.varps }, varbits: { ...view.widgets.vars.varbits }, varbitDefinitions: {}, questStates: {},
      inventory: items(this.getInventory()), equipment: items(this.getEquipment()),
      localPlayer: { index: me.index, name: me.name, x: me.x, y: me.y, plane: me.z, ...(looks ? { gender: looks.gender, combatLevel: looks.combatLevel } : {}) },
      skills,
      npcs: npcs.map((npc) => ({
        index: npc.index, ecsIndex: npc.index, id: npc.id, transformedId: npc.shownId, name: npc.name ?? "", x: npc.x, y: npc.y, plane: npc.z,
        animation: npc.animation ?? -1, orientation: 0, combatLevel: npc.combatLevel ?? 0, interactingIndex: faced(npc),
      })),
      objects: this.getNearbyLocs({ radius }).filter(inScene).map((loc) => ({ id: loc.id, x: loc.x, y: loc.y, plane: loc.z ?? me.z, type: loc.type ?? 10, orientation: loc.orientation ?? 0, ...wideSize(loc) })),
      groundItems: this.getGroundItems({ radius }).filter(inScene).map((item) => ({ id: item.id, quantity: item.amount, x: item.x, y: item.y, plane: item.z })),
      widgets, weight: Math.trunc(view.weightKg ?? 0),
      baseX, baseY, ...(copy && { instanceTemplateChunks: copy.instance }), plane: me.z, tick: this.tick(),
    };
  }
}

module.exports = { Sdk: SdkReadQuestHelper };
