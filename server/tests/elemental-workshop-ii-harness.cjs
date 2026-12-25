// Elemental Workshop II on the real engine, for the elemental-workshop-ii-*.test.cjs files: the first quest's harness, its players
// on the machine floor, and more of what the client is sent, read in the recordings' own words and tiles.
const h = require("./elemental-workshop-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

/** ServerPackets.ts (a const enum, so not exported). */
const PACKET = {
  VARBIT: 42, OPEN_SUB: 103, SET_TEXT: 105, WIDGET_ANIMATION: 114, CHAT_MESSAGE: 120, SOUND: 131, LOC_ADD_CHANGE: 134, LOC_DEL: 135, LOC_ANIM: 136,
  CAMERA: 137,
};
/** varbit -> [name, varp, first bit]. */
const VARBITS = {
  2639: ["main", 0], 2640: ["hide_key", 896, 5], 2641: ["hatch", 896, 6], 2642: ["jig_pos", 896, 7], 2643: ["jig_state", 896, 9], 2644: ["fire_state", 896, 12],
  2645: ["fire_pos", 896, 14], 2646: ["pipe_1", 896, 16], 2647: ["pipe_2", 896, 20], 2648: ["pipe_3", 896, 24], 2650: ["water_state", 896, 28],
  2651: ["valve_1", 896, 29], 2652: ["valve_2", 896, 30], 2653: ["water_door", 897, 1], 2654: ["water_level", 897, 5], 2655: ["cog_1", 897, 6],
  2656: ["cog_2", 897, 8], 2657: ["cog_3", 897, 10], 2659: ["air_state", 897, 12], 2660: ["fan_state", 897, 13], 2662: ["mind_jig", 897, 15],
  2663: ["earth_fixed", 897, 17], 12393: ["busy", 0],
};
const ID = Object.fromEntries(Object.entries(VARBITS).map(([id, [name]]) => [name, Number(id)]));
const e = { ...h, ID, SOLVED: { pipe_1: 5, pipe_2: 6, pipe_3: 13 }, COGS: { cog_1: 1, cog_2: 2, cog_3: 3 } };

e.start = async () => {
  await h.start();
  e.core = h.core;
  for (const [x, y] of [[1950, 5150], [3366, 3335]]) h.core.RegionManager.loadMapFiles(x, y);
};
/** The first quest as if it were never finished. */
e.revokeFirst = (f) => h.quest().setStage(f.p, 0);
e.quest = () => QuestRuntime.getRegisteredQuests().findLast((quest) => quest.key === "elemental_workshop_ii");
e.stage = (f) => e.quest().getStage(f.p);
e.bit = (f, name) => f.p.getPacketSender().getVarbit(ID[name]);

/** The recordings' tile for one of the instance's; any other is itself. */
const source = (f, x, y, z) => {
  const area = f.p.getPrivateArea?.();
  const at = new h.core.Location(x, y, z);
  const from = area?.toSource && area.contains(at) ? area.toSource(at) : at;
  return `${from.getX()},${from.getY()},${from.getZ()}`;
};

function read(f, frame) {
  const p = frame.length;
  switch (frame[0]) {
    case PACKET.VARBIT: { const name = VARBITS[frame.readUInt16BE(1)]?.[0]; return name && `${name}=${frame.readInt32BE(3)}`; }
    case PACKET.CHAT_MESSAGE: return `chat ${frame.toString("latin1", 3, frame.indexOf(0, 3))}`;
    case PACKET.SOUND: {
      if (frame[p - 6] !== 0) return null;
      const loops = frame[p - 5], delay = frame.readUInt16BE(p - 4);
      return `sound ${frame.readUInt16BE(p - 8)}${loops > 1 ? ` loops ${loops}` : ""}${delay ? ` delay ${delay}` : ""}`;
    }
    case PACKET.LOC_ANIM: return `loc_anim ${source(f, frame.readUInt16BE(3), frame.readUInt16BE(5), frame[7])} shape ${frame[8] >> 2}: ${frame.readUInt16BE(9)}`;
    case PACKET.LOC_ADD_CHANGE: return `loc ${source(f, frame.readUInt16BE(4), frame.readUInt16BE(6), frame[8])}: ${frame.readUInt16BE(2)}`;
    case PACKET.LOC_DEL: return `loc_del ${source(f, frame.readUInt16BE(2), frame.readUInt16BE(4), frame[6])}`;
    case PACKET.OPEN_SUB: { const group = frame.readUInt16BE(7); return `open ${group}`; }
    case PACKET.SET_TEXT: {
      const uid = frame.readInt32BE(3), end = frame.indexOf(0, 7);
      return [(229 << 16) | 3, (193 << 16) | 2, (217 << 16) | 6].includes(uid) ? `box ${frame.toString("latin1", 7, end < 0 ? p : end).replace(/<br>/g, " ")}` : null;
    }
    case PACKET.WIDGET_ANIMATION: return `head ${frame.readInt16BE(5)}`;
    default: return null;
  }
}

/** A player who has done the first quest, outside the hatch unless `at` says where; `f.log`: [tick, line] of what they are sent. */
e.visitor = (t, { stage = 6, bits = {}, items = [], at = [2719, 9892] } = {}) => {
  const { core } = h;
  const f = h.actor(t, at, { stage: h.BIT.finished, items });
  const skills = f.p.getSkillManager();
  for (const skill of [core.Skill.MAGIC, core.Skill.SMITHING, core.Skill.CRAFTING]) {
    skills.setMaxLevels(skill, 70, false).setExperience(skill, core.SkillManager.getExperienceForLevel(70)).setCurrentLevels(skill, 70, false);
  }
  e.quest().setStage(f.p, stage);
  f.p.setAttribute("quest.elemental_workshop_ii.scheme", 2);
  const varps = { 896: 0, 897: 0 };
  for (const [name, value] of Object.entries({ ...(stage >= 5 && { hatch: 1 }), ...bits })) {
    const [, varp, first] = VARBITS[ID[name]];
    varps[varp] = (varps[varp] | (value << first)) >>> 0;
  }
  for (const varp of [896, 897]) f.p.setAttribute(`quest.elemental_workshop_ii.varp${varp}`, varps[varp]);
  h.PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  f.log = [];
  const session = f.p.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => { const line = read(f, frame); if (line) f.log.push([f.clock, line]); return send(frame); };
  const animate = f.p.performAnimation.bind(f.p);
  f.p.performAnimation = (animation) => { f.log.push([f.clock, `anim ${animation.getId()}`]); return animate(animation); };
  return f;
};

/** The same down the hatch, by its own click. */
e.below = async (t, options) => {
  const f = e.visitor(t, options);
  await h.click(f, 3413, 2719, 9890);
  e.tick(f, 4);
  if (!f.p.getPrivateArea()) throw new Error("not on the machine floor");
  return f;
};

e.where = (f) => { const at = f.p.getLocation(); return source(f, at.getX(), at.getY(), at.getZ()); };
e.tile = (f, x, y, z) => f.p.getPrivateArea()?.sourceTile(x, y, z) ?? new h.core.Location(x, y, z);
/** Ticks, with the player's steps in the log. */
e.tick = (f, count = 1) => {
  for (let i = 0; i < count; i++) {
    const from = e.where(f);
    h.tick(f);
    if (e.where(f) !== from) f.log.push([f.clock, `at ${e.where(f)}`]);
  }
};
/** Stands the player on a source tile, at rest. */
e.stand = (f, x, y, z = 2) => {
  f.p.moveTo(e.tile(f, x, y, z));
  f.p.setNeedsPlacement(false);
  e.tick(f, 3);
};
e.click = (f, id, x, y, clickType = 1) => {
  const at = e.tile(f, x, y, f.p.getLocation().getZ());
  return h.click(f, id, at.getX(), at.getY(), clickType);
};
e.walk = (f, x, y) => { const at = e.tile(f, x, y, f.p.getLocation().getZ()); return h.walk(f, at.getX(), at.getY()); };
e.use = (f, itemId, id, x, y) => {
  const at = e.tile(f, x, y, f.p.getLocation().getZ());
  return f.connection.dispatch([{
    type: "inventory_use_on", slot: f.p.getInventory().getSlotForItemId(itemId), itemId, target: { kind: "loc", id, x: at.getX(), y: at.getY(), level: at.getZ() },
  }]);
};
e.cart = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === 6285 && npc.getOwner?.() === f.p) ?? null;
e.useOnCart = (f, itemId) => f.connection.dispatch([{
  type: "inventory_use_on", slot: f.p.getInventory().getSlotForItemId(itemId), itemId, target: { kind: "npc", id: e.cart(f).getIndex() },
}]);
e.takeFromCart = (f) => f.connection.dispatch([{ type: "npc_option", index: e.cart(f).getIndex(), clickType: 1 }]);
/** Run the close through the whole turn, including afterInterfaceRemoval, without advancing a tick. */
e.closeWindow = async (f) => {
  await f.connection.dispatch([{ type: "interface_close" }]);
  f.connection.processTurnPackets();
};
/** The Continue of the open box, or a menu's choice. */
e.next = (f, choice = -1) => {
  const group = f.p.getPacketSender().getChatboxGroupId();
  const child = { 229: 4, 193: 0, 217: 5, 219: 1 }[group];
  return f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: choice }]);
};
/** An option of an item in the pack, as the client sends it. */
e.pack = (f, itemId, option, slot = f.p.getInventory().getSlotForItemId(itemId)) => {
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const op = [1, 2, 3, 4, 5, 6, 7].find((n) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, n)?.option === option);
  if (!op) throw new Error(`the cache gives item ${itemId} no ${option}`);
  return f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId }], true);
};
/** An item used from a slot of the pack on a loc of the floor. */
e.useSlot = (f, slot, id, x, y) => {
  const at = e.tile(f, x, y, f.p.getLocation().getZ());
  return f.connection.dispatch([{
    type: "inventory_use_on", slot, itemId: f.p.getInventory().getItems()[slot].getId(), target: { kind: "loc", id, x: at.getX(), y: at.getY(), level: at.getZ() },
  }]);
};
/** Ticks until a log line starts so (at most `most`); returns its tick. */
e.until = (f, line, most = 15) => {
  for (let i = 0; i < most; i++) {
    e.tick(f);
    if (f.log.some(([tick, seen]) => tick === f.clock && seen.startsWith(line))) return f.clock;
  }
  throw new Error(`no "${line}" in ${most} ticks: ${JSON.stringify(f.log.slice(-14))}`);
};
/** What came on one tick, sorted: every kind but the player's own steps. */
e.on = (f, tick) => f.log.filter(([at, line]) => at === tick && !line.startsWith("at ")).map(([, line]) => line).sort();
e.lastStep = (f) => f.log.findLast(([, line]) => line.startsWith("at "))?.[0];
e.held = (f) => f.p.getMovementQueue().isMovementBlocked() || f.p.getCombat().isHeldStall();

/** Every lever's pull: the player, the lever, its click. */
const pull = (x, y) => ["anim 4909", `loc_anim ${x},${y},2 shape 10: 4904`, "sound 2400 delay 10"];
const CRANE = "1952,5143,2", DOOR = "1953,5162,2", TANK = "1951,5164,2", HAMMER = "1946,5155,2";
const RAISE = [18622, 1953, 5148], ROTATE = [18621, 1955, 5148], CART = [18620, 1953, 5151], PRESS = [18640, 1950, 5153];
const DOOR_LEVER = [18648, 1953, 5161], CORKSCREW = [18649, 1955, 5161], INLET = [18646, 1949, 5161], DRAIN = [18647, 1957, 5161], FAN = [18663, 1959, 5154];
const raise = pull(1953, 5148), turn = pull(1955, 5148), swing = pull(1953, 5161), screw = ["anim 4905", "loc_anim 1955,5161,2 shape 10: 4912", "sound 3182 delay 10"];
const OPENED = "box You open the valve.";
const READY = { ...e.SOLVED, ...e.COGS, water_state: 1, fire_state: 1 };

/** name, [loc id, x, y], where they stand, the machines before, { ticks after the action: what is sent }, the last tick. */
const MACHINES = [
  ["the crane down onto the track (t741-745)", RAISE, [1953, 5149], { fire_state: 0 }, {
    0: raise, 1: ["fire_pos=1", `loc_anim ${CRANE} shape 10: 4887`, "sound 3169"], 4: [`loc ${CRANE}: 18636`],
  }],
  ["the crane up with the cold bar (t1068-1073)", RAISE, [1953, 5149], { ...READY, fire_pos: 1, jig_state: 1 }, {
    0: raise, 1: ["fire_pos=0", "fire_state=2", "jig_state=0", `loc ${CRANE}: 18628`], 2: [`loc_anim ${CRANE} shape 10: 4888`, "sound 3169"], 5: [`loc ${CRANE}: 18627`],
  }],
  ["the crane round to the lava (t1077-1081)", ROTATE, [1955, 5149], { ...READY, fire_state: 2 }, {
    0: turn, 1: ["fire_pos=2", `loc_anim ${CRANE} shape 10: 4892`, "sound 3170"], 4: [`loc ${CRANE}: 18629`],
  }],
  ["the crane down into the lava (t1085-1089)", RAISE, [1953, 5149], { ...READY, fire_pos: 2, fire_state: 2 }, {
    0: raise, 1: ["fire_pos=3", `loc_anim ${CRANE} shape 10: 4889`, "sound 3169"], 4: ["fire_state=3", `loc ${CRANE}: 18634`],
  }],
  ["the crane up out of the lava (t1090-1094)", RAISE, [1953, 5149], { ...READY, fire_pos: 3, fire_state: 3 }, {
    0: raise, 1: ["fire_pos=2", `loc_anim ${CRANE} shape 10: 4890`, "sound 3169"], 4: [`loc ${CRANE}: 18633`],
  }],
  ["the crane back over the track (t1098-1102)", ROTATE, [1955, 5149], { ...READY, fire_pos: 2, fire_state: 3 }, {
    0: turn, 1: ["fire_pos=0", `loc_anim ${CRANE} shape 10: 4892`, "sound 3170"], 4: [`loc ${CRANE}: 18631`],
  }],
  ["the crane up from the hot bar it leaves (t1114-1119)", RAISE, [1953, 5149], { ...READY, fire_pos: 1, fire_state: 3 }, {
    0: raise, 1: ["fire_pos=0", "fire_state=1", "jig_state=2", `loc ${CRANE}: 18624`], 2: [`loc_anim ${CRANE} shape 10: 4888`, "sound 3169"], 5: [`loc ${CRANE}: 18623`],
  }],
  ["the press (t1132-1136)", PRESS, [1951, 5153], { ...READY, jig_pos: 1, jig_state: 2 }, {
    0: pull(1950, 5153), 1: [`loc ${HAMMER}: 18644`],
    2: ["box You pull the lever and the press responds. The hardy comes down, hitting the elemental bar. The bar has been flattened.", "earth_fixed=1", "jig_state=3", `loc_anim ${HAMMER} shape 10: 4908`, "sound 3180"],
    4: [`loc_del ${HAMMER}`],
  }, 2],
  ["the tank door open (t1158-1161)", DOOR_LEVER, [1953, 5160], READY, {
    0: swing, 1: [`loc_anim ${DOOR} shape 10: 4875`, "sound 71"], 3: ["water_door=1", `loc ${DOOR}: 18652`],
  }],
  ["the rack out (t1164-1166)", CORKSCREW, [1955, 5160], { ...READY, water_door: 1 }, {
    0: [...screw, `loc_anim ${DOOR} shape 10: 4877`, "sound 3184 delay 50"], 2: ["water_door=2", `loc ${DOOR}: 18653`],
  }],
  ["the rack in with the hot bar (t1169-1172)", CORKSCREW, [1955, 5160], { ...READY, water_door: 2, jig_pos: 2, jig_state: 3 }, {
    0: [...screw, "jig_state=6", "water_door=5", `loc ${DOOR}: 18656`], 1: [`loc_anim ${DOOR} shape 10: 4878`, "sound 3184 delay 10"], 3: ["water_door=4", `loc ${DOOR}: 18655`],
  }],
  ["the tank door shut (t1177-1180)", DOOR_LEVER, [1953, 5160], { ...READY, water_door: 4, jig_pos: 2, jig_state: 6 }, {
    0: swing, 1: [`loc_anim ${DOOR} shape 10: 4876`, "sound 70", "sound 3185 delay 5"], 3: ["water_door=3", `loc ${DOOR}: 18654`],
  }],
  ["the water in, over the hot bar (t1184-1188)", INLET, [1949, 5160], { ...READY, water_door: 3, jig_pos: 2, jig_state: 6 }, {
    0: ["valve_1=1", "water_level=1", `loc ${TANK}: 18660`, "sound 3185"], 1: [`loc_anim ${TANK} shape 10: 4902`, "sound 3183 loops 2"],
    4: [OPENED, "water_door=6", `loc ${TANK}: 18661`, `loc ${DOOR}: 18657`, "sound 3168"],
  }],
  ["the water out (t1207-1210)", DRAIN, [1957, 5160], { ...READY, water_door: 6, jig_pos: 2, jig_state: 6, valve_1: 1, water_level: 1 }, {
    0: ["valve_2=1", `loc_anim ${TANK} shape 10: 4903`, "sound 3183 loops 2", "sound 3185"], 3: [OPENED, `loc ${TANK}: 18660`],
  }],
  ["the fan on, drying the bar (t1272-1273)", FAN, [1958, 5154], { ...READY, jig_pos: 3, jig_state: 4 }, {
    0: pull(1959, 5154),
    1: ["air_state=1", "fan_state=1", "jig_state=5", "box The fan starts to blow.", "loc_anim 1959,5157,2 shape 10: 4906", "loc_anim 1959,5157,2 shape 4: 4896", "loc_anim 1959,5156,2 shape 10: 4896"],
  }],
  ["the fan off (t1278-1279)", FAN, [1958, 5154], { ...READY, air_state: 1, fan_state: 1 }, {
    0: pull(1959, 5154),
    1: ["air_state=0", "fan_state=0", "box The machine grinds to a standstill.", "loc_anim 1959,5157,2 shape 10: 4907", "loc_anim 1959,5157,2 shape 4: 4907", "loc_anim 1959,5156,2 shape 10: 4907"],
  }],
];
const LEVERS = new Set([RAISE, ROTATE, CART, PRESS, DOOR_LEVER, FAN]);
/** The first thing a machine sends. */
const started = (table) => table[0][0];
Object.assign(e, { MACHINES, LEVERS, READY, pull, started, LOCS: { RAISE, ROTATE, CART, PRESS, DOOR_LEVER, CORKSCREW, INLET, DRAIN, FAN } });
/** The tick a machine lets go on. */
e.heldFor = ([, , , , table, held = Math.max(...Object.keys(table))]) => held;

/** The ways out of the workshop, or of a player's own hands. */
e.EXITS = {
  async death(f) { f.p.setHitpoints(0); f.p.appendDeath(); },
  async teleport(f) { h.core.TeleportHandler.teleport(f.p, new h.core.Location(3213, 3424, 0), h.core.TeleportType.NORMAL, false); },
  async "being moved"(f) { f.p.moveTo(e.tile(f, 1955, 5155, 2)); },
  async "a forced move"(f) { f.p.setForceMovement(new h.core.ForceMovement(f.p.getLocation().clone(), new h.core.Location(0, 1), 0, 30, 0, -1)); },
  async logout(f) { e.logout(f); },
};

/** Whole server ticks for several players at once. */
e.tickAll = (all, count = 1) => {
  for (let i = 0; i < count; i++) {
    const from = all.map(e.where);
    for (const f of all) f.clock++;
    h.core.World.process();
    all.forEach((f, n) => { if (e.where(f) !== from[n]) f.log.push([f.clock, `at ${e.where(f)}`]); });
  }
};
/** One player on the machine floor for each of `specs` ({ at, ...visitor's options }), at rest on their tiles, all on the same tick. */
e.crowd = async (t, specs) => {
  const all = specs.map((spec) => e.visitor(t, { ...spec, at: undefined }));
  for (const f of all) await h.click(f, 3413, 2719, 9890);
  e.tickAll(all, 4);
  all.forEach((f, n) => {
    const [x, y, z = 2] = specs[n].at;
    f.p.moveTo(e.tile(f, x, y, z));
    f.p.setNeedsPlacement(false);
  });
  e.tickAll(all, 3);
  for (const f of all) f.log.length = 0;
  return all;
};

e.HAT = [18690, 1962, 5150];
e.BESIDE_HAT = [1961, 5150, 0];
/** A player beside the extractor's hat with the primed bar under the gun. */
e.seated = async (t, options = {}) => {
  const f = await e.below(t, { stage: 9, bits: { ...READY, mind_jig: 1 }, ...options });
  e.stand(f, ...e.BESIDE_HAT);
  f.log.length = 0;
  return f;
};
e.magic = (f) => f.p.getSkillManager().getCurrentLevel(h.core.Skill.MAGIC);

const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568;
const sender = (f) => f.p.getPacketSender();
e.mounted = (f, target = CHAT_MODAL) => sender(f).getSubInterfaceAt(target)?.groupId;
/** Another feature's boxes, sent by the calls features send them with: the group each is. */
e.FOREIGN = {
  229: (f) => h.core.StatementDialogue.send(f.p, "Something else entirely."),
  193: (f) => h.core.ItemStatementDialogue.send(f.p, h.core.ItemIdentifiers.BRONZE_DAGGER, "Something else entirely."),
  217: (f) => new h.core.PlayerDialogue(0, "Something else entirely.").send(f.p),
  219: (f) => h.core.OptionDialogue.send(f.p, "Something else?", ["Yes.", "No."]),
};
/** Windows, opened by the calls features open them with: how, and whether it is still there. */
e.WINDOWS = {
  "the bank": [(f) => f.p.getBank(0).open(), (f) => f.p.getInterfaceId() === 12 && e.mounted(f, MAIN_MODAL) === 12],
  "a main modal": [(f) => sender(f).sendSubInterface(MAIN_MODAL, 259, 0), (f) => e.mounted(f, MAIN_MODAL) === 259],
  "a creation menu": [(f) => {
    f.theirs = new h.core.CreationMenu("How many?", [h.core.ItemIdentifiers.BRONZE_DAGGER], { execute: (...pick) => { f.picked = pick; } });
    sender(f).sendCreationMenu(f.theirs);
  }, (f) => e.mounted(f) === 270 && f.p.getCreationMenu() === f.theirs],
  "an amount prompt": [(f) => { f.p.setEnteredAmountAction({ execute() {} }); sender(f).sendEnterAmountPrompt("How many?"); }, (f) => f.p.getEnteredAmountAction() !== null],
  "a name prompt": [(f) => { f.p.setEnteredSyntaxAction({ execute() {} }); sender(f).sendEnterInputPrompt("What name?"); }, (f) => f.p.getEnteredSyntaxAction() !== null],
};

module.exports = e;
