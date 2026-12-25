// Eadgar's Ruse's people, places and packets, for eadgars-ruse-*.test.cjs: real players, NPCs, maps and every plugin.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
// The ticks run far enough for a star to land: the noticeboard stays in memory and writes no save.
require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();

const IN_MENU = 219;
/** NPC -> where the player and the NPC stand. */
const PLACES = {
  SANFEW: [[2898, 3428, 1], [2899, 3428, 1]],
  EADGAR: [[2891, 10087, 2], [2891, 10088, 2]],
  BURNTMEAT: [[2844, 10056, 1], [2844, 10057, 1]],
  PARROTY_PETE: [[2610, 3284, 0], [2610, 3285, 0]],
  TEGID: [[2912, 3417, 0], [2913, 3417, 0]],
};
const LOCS = {
  hatch: { objectId: 4043, x: 2611, y: 3287, at: [2610, 3287, 0], item: "ALCO_CHUNKS" },
  rack: { objectId: 3821, x: 2828, y: 10096, at: [2828, 10095, 0] },
};
const REGIONS = [[2899, 3429], [2891, 10087], [2844, 10057], [2828, 10096], [2611, 3287], [2913, 3417], [2857, 10074], [2852, 10049], [2891, 3676], [2848, 3677], [3222, 3218]];

async function setup() {
  h.key = "eadgars_ruse";
  await h.setup(REGIONS, { definitions: true });
}

const id = (name) => h.core.ItemIdentifiers[name];

/** A player at a stage with these items (by name), with Herblore 60 and the quests before this one done. */
function player(t, { stage = 0, items = [], at, attributes = {}, herblore = 60 }) {
  const f = h.actor(t, { at, stage, done: ["druidic_ritual", "troll_stronghold"], items: items.map(id), attributes: { "account:onboarded": true, ...attributes } });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.HERBLORE, herblore, false);
  skills.setCurrentLevel(h.core.Skill.HERBLORE, herblore, false);
  h.ticks(f, 2);
  return f;
}

/** Clicks the NPC, or searches the rack or uses the chunks on the hatch, and waits for the first line. */
async function open(t, { npc, on, ...start }) {
  const loc = LOCS[on];
  const f = player(t, { at: npc ? PLACES[npc][0] : loc.at, ...start });
  if (npc) {
    f.npc = h.spawn(f, h.core.NpcIdentifiers[npc], PLACES[npc][1]);
    f.watch = watch(f);
    await h.talk(f, f.npc);
    return f;
  }
  if (on === "hatch") f.npc = h.spawn(f, h.core.NpcIdentifiers.PARROTY_PETE, PLACES.PARROTY_PETE[1]);
  f.watch = watch(f);
  if (loc.item) await useOnLoc(f, loc.item, loc);
  else await h.clickObject(f, loc.objectId, [loc.x, loc.y]);
  return f;
}

async function useOnLoc(f, item, { objectId, x, y }) {
  const itemId = id(item), slot = f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "item_on_object", objectId, x, y, itemId, slot, widgetId: 149 << 16 });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
}

async function useOnItem(f, item, other) {
  const inventory = f.player.getInventory(), slot = (name) => inventory.getSlotForItemId(id(name));
  await h.dispatch(f, { type: "inventory_use_on", widgetId: 149 << 16, slot: slot(item), itemId: id(item), target: { kind: "inventory", slot: slot(other), itemId: id(other) } });
}

/** Reads packets from now on: the last chat head's animation, a varp's last value, and every named call. */
function watch(f) {
  if (f.watch) return f.watch;
  const sender = f.player.getPacketSender(), calls = [];
  for (const name of ["sendInterfaceAnimation", "sendConfig", "sendSound", "sendSoundEffect", "sendJingle", "sendTypedMessage", "sendInterfacePosition", "sendItemOnInterfaces", "sendString", "sendSubInterface", "closeInterface"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { calls.push({ tick: f.tick, name, args }); return send(...args); };
  }
  return {
    calls,
    of: (name) => calls.filter((call) => call.name === name),
    head: () => calls.findLast(({ name, args }) => name === "sendInterfaceAnimation" && [217, 231].includes(args[0] >>> 16))?.args[1],
    varp: (varp) => calls.findLast(({ name, args }) => name === "sendConfig" && args[0] === varp)?.args[1],
  };
}

/** Continues the line or box, or picks the menu's option (from 1), as the client sends it. */
async function goOn(f, pick = 1) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const packet = group === IN_MENU
    ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: pick }
    : { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 };
  await f.connection.dispatch([packet]);
  h.tick(f);
}

/** The pack's items by name, sorted. */
function pack(f) {
  const names = new Map(Object.entries(h.core.ItemIdentifiers).filter(([, value]) => Number.isInteger(value)).map(([name, value]) => [value, name]).reverse());
  return f.player.getInventory().getItems().filter((item) => item && item.getId() > 0).map((item) => names.get(item.getId())).sort();
}

const count = (f, name) => f.player.getInventory().getAmount(id(name));
/** Those of the player's on the ground. */
const dropped = (f, name) => h.PM.createApi("EadgarsRuseTest").getItemOnGroundManager().ownedBy(f.player.getUsername())
  .filter((ground) => ground.getItem().getId() === id(name));
const fill = (f, name = "BRONZE_DAGGER") => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(id(name), 1), false); };

/** Continues to the end, answering each menu with the next pick ("?..." only where it is offered); the lines as "who: text". */
async function play(f, picks = []) {
  const said = [], left = [...picks];
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (!line) return said;
    while (line.who === "menu" && left[0]?.startsWith("?") && !line.text.split("|").includes(left[0].slice(1))) left.shift();
    said.push(`${line.who === "PLAYER" ? "player" : line.who}: ${line.text}`);
    if (line.who === "menu" && !left.length) return said;
    if (line.who === "menu") {
      const at = line.text.split("|").indexOf(left[0].replace(/^\?/, ""));
      assert.ok(at >= 0, `"${left[0]}" in ${line.text}`);
      left.shift();
      await goOn(f, at + 1);
    } else await goOn(f);
  }
  return assert.fail(`no end: ${said.slice(-6)}`);
}

/** The world's own logout. */
const leaveWorld = (f) => h.core.World.removeNow(f.player);

module.exports = { h, leaveWorld, PLACES, LOCS, setup, id, player, open, watch, goOn, pack, count, dropped, fill, play, useOnLoc, useOnItem };
