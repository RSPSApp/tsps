// Real server, packets, definitions and ticks shared by A Ruff Situation's tests.
const assert = require("node:assert/strict");
const h = require("../quest-capture-harness.cjs");
const { PlayerDialogue } = require("../../dist/game/model/dialogues/entries/impl/PlayerDialogue");

const STAGE = 15889, BUSY = 12393, MINIMAP = 6719, FADE = (161 << 16) | 1;
const LUMBRIDGE = [3222, 3218, 0], SHELTER = [3038, 3455, 0], BANK = [3178, 3425, 0], DEN = [3196, 3415, 0], COOKS = [3149, 3455, 0],
  GOBLINS = [3130, 3438, 0], CAMP = [3136, 3466, 0], RESCUE = [3136, 3475, 0], GERTRUDE = [3152, 3412, 0];
const WORDS_229 = 3;
let core, I, N;

async function setup() {
  h.key = "a_ruff_situation";
  await h.setup([SHELTER, BANK, DEN, COOKS, GOBLINS, CAMP, LUMBRIDGE, [3165, 3463]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  return { core, I, N };
}

const PUPPIES = () => [I.STRAY_PUPPY, I.STRAY_PUPPY_2, I.STRAY_PUPPY_3];
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const spot = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
const varbit = (f, id) => Number(f.player.getPacketSender().getVarbit(id)) || 0;
const pack = (f, id) => f.player.getInventory().getAmount(id);
const owned = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);
const own = (f, id) => owned(f).find((npc) => npc.getId() === id);

/** One actor's scope, taken out of the world after: a sweep over lines and ticks stays quick. */
async function each(play) {
  const hooks = [];
  try { return await play({ after: (hook) => hooks.push(hook) }); } finally {
    for (const hook of hooks.reverse()) hook();
    core.World.getNpcs().releaseHeldSlots();
  }
}

/** Logged in at `stage`. `f.log`: what the client and the player's own NPCs were sent or did, by tick. */
function actor(t, { stage = 0, at: tile = SHELTER, items = [], attributes = {}, done = ["gertrude_s_cat", "gertrudes_cat"], crafting = 60, login = true } = {}) {
  const f = h.actor(t, { stage, at: tile, items, attributes: { "account:onboarded": true, "a-ruff-situation:stage-version": 1, ...attributes },
    done: done.filter((key) => h.quest(key)) });
  f.log = [];
  const note = (kind, ...args) => f.log.push([f.tick, kind, ...args]);
  const sender = f.player.getPacketSender();
  const spy = (target, name, write) => {
    const real = target[name];
    assert.equal(typeof real, "function", name);
    target[name] = function (...args) { write(...args); return real.apply(this, args); };
  };
  // The harness resets update flags immediately after flushClient. Read the real player view before that reset.
  const session = f.player.getSession();
  spy(session, "flushClient", () => {
    if (!f.player.getUpdateFlag().flagged(core.Flag.FACE_POSITION)) return;
    const tile = f.player.getPositionToFace();
    if (tile) note("face", session.createPlayerView(f.player).faceDirection, tile.getX(), tile.getY());
  });
  spy(sender, "sendSoundEffect", (id) => note("synth", id));
  spy(sender, "sendAreaSound", (id, x, y, z, loops, delay, range) => {
    note("sound", id, x, y);
    note("area", id, x, y, z, loops, delay, range);
  });
  // The camera packets with their rates, height mode, cycles, easing and tracking.
  f.cameras = [];
  for (const [name, kind] of [["sendCameraMoveTo", "eye"], ["sendCameraLookAt", "look"]]) spy(sender, name, (x, y, height, options) => {
    note(kind, x, y, height);
    f.cameras.push([kind, x, y, height, options]);
  });
  spy(sender, "sendCameraReset", () => note("camera reset"));
  spy(sender, "sendJingle", (id, length) => note("jingle", id, length));
  spy(sender, "sendVarbit", (id, value) => note("varbit", id, value));
  spy(sender, "sendConfig", (id, value) => note("varp", id, value));
  spy(sender, "sendInterface", (id) => note("interface", id));
  f.dark = false;
  for (const name of ["sendSubInterface", "mountSubInterface"]) spy(sender, name, (uid, group, type, { postScripts = [] } = {}) => {
    if (uid !== FADE) return;
    f.dark = postScripts[0].args[3] === 0;
    note("fade", f.dark ? "out" : "in", postScripts[0].args[4]);
  });
  // Every chatbox as the client gets it: [interface, head or item, animation, name, words].
  f.boxes = [];
  const box = (uid) => (f.boxes.at(-1)?.[0] === uid >>> 16 ? f.boxes.at(-1) : null);
  spy(sender, "sendChatboxInterface", (group) => { f.boxes.push([group, 0, null, "", ""]); });
  spy(sender, "sendNpcHeadOnInterface", (id, uid) => { const row = box(uid); if (row) row[1] = id; });
  spy(sender, "sendItemOnInterfaces", (uid, id) => { const row = box(uid); if (row) row[1] = id; });
  spy(sender, "sendInterfaceAnimation", (uid, id) => { const row = box(uid); if (row) row[2] = id; });
  spy(sender, "sendString", (words, uid) => {
    const row = box(uid), child = uid & 0xffff, talking = [217, 231].includes(uid >>> 16);
    if (!row) return;
    if (talking && child === 4) row[3] = words === f.player.getDisplayName() ? "You" : words;
    else if (child === (talking ? 6 : row[0] === 193 ? 2 : row[0] === 229 ? WORDS_229 : -1)) row[4] = String(words).replace(/<br>/g, " ");
  });
  const watched = new WeakSet();
  f.watch = () => {
    for (const npc of owned(f)) {
      if (watched.has(npc)) continue;
      watched.add(npc);
      note("npc", npc.getId(), ...spot(npc));
      spy(npc, "forceChat", (text) => note("say", npc.getId(), text));
      spy(npc, "performAnimation", (animation) => note("animation", npc.getId(), animation.getId()));
    }
  };
  if (login) h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  f.player.getSkillManager().setMaxLevels(core.Skill.CRAFTING, crafting).setCurrentLevel(core.Skill.CRAFTING, crafting, false);
  tick(f, 1);
  return f;
}

/** World ticks: the player's, then the player's own NPCs' steps, and the dead leave the world. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of owned(f)) npc.process();
    const dead = core.World.getRemoveNPCQueue();
    for (const npc of dead.splice(0)) core.World.getNpcs().remove(npc);
    f.watch?.();
  }
}
const send = (f, packet) => f.connection.dispatch([packet]);
const packetFor = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : [11, 229].includes(group) ? 4 : 0), childIndex: -1 };
};
const proceed = (f) => send(f, packetFor(f));
async function goOn(f) { await proceed(f); tick(f); }
async function choose(f, text) {
  const pending = h.MultiChatboxPrompt.getPending(f.player);
  const index = pending?.options.indexOf(text) ?? -1;
  assert.ok(index >= 0, `"${text}" in ${pending?.options}`);
  await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
  tick(f);
}

/** Clicks an NPC (its id, or one of its own) and ticks until something shows. */
async function click(f, npc, option = 1, limit = 20) {
  const target = typeof npc === "number" ? own(f, npc) ?? [...core.World.getNpcs()].find((other) => other?.getId?.() === npc) : npc;
  assert.ok(target, `npc ${npc}`);
  await send(f, { type: "npc_option", index: target.getIndex(), clickType: option });
  for (let i = 0; i < limit && !h.shown(f); i++) tick(f);
}
async function clickLoc(f, id, [x, y]) {
  await send(f, { type: "object_option", id, x, y, clickType: 1 });
  for (let i = 0; i < 20 && !h.shown(f); i++) tick(f);
}

/** One item of the pack used on another. */
async function combine(f, itemId, onto) {
  const slot = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  await send(f, { type: "inventory_use_on", slot: slot(itemId), itemId, target: { kind: "inventory", slot: slot(onto), itemId: onto } });
  tick(f);
}

/** Follows the dog's walk as the player would, until the quest's stage is `stage`. */
function follow(f, stage, limit = 400) {
  for (let i = 0; i < limit && h.stage(f) < stage; i++) {
    const dog = own(f, 16504);
    const [x, y] = dog ? spot(dog) : at(f);
    if (Math.max(Math.abs(x - at(f)[0]), Math.abs(y - at(f)[1])) > 2) f.player.moveTo(new core.Location(x, y, 0));
    tick(f);
  }
  assert.equal(h.stage(f), stage, "the walk's end");
}
const go = (f, tile) => { f.player.moveTo(new core.Location(...tile)); tick(f); };
/** An outlaw is beaten: his death is the real one, his body gone two ticks after he falls. */
function beat(f, id) {
  own(f, id).setHitpoints(0);
  for (let i = 0; i < 12 && own(f, id); i++) tick(f);
}

const text = (f) => h.shown(f)?.text ?? null;
const says = (words) => (f) => h.shown(f)?.who !== "menu" && text(f)?.startsWith(words);
/** Reads on until `done`, a tick at a time; menus take the next of `picks`. */
async function until(f, done, picks = [], limit = 500) {
  const left = [...picks];
  for (let i = 0; i < limit; i++) {
    if (done(f)) return;
    const line = h.shown(f);
    if (line?.who === "menu" && left.length) await choose(f, left.shift());
    else if (line?.text && line.who !== "menu") await goOn(f);
    else tick(f);
  }
  assert.fail(`not reached; stage ${h.stage(f)}, "${text(f)}", at ${at(f)}`);
}
/** The log from `tick` on, one entry a string, without what `leave` matches. */
const since = (f, from, only) => f.log.filter(([tick_, kind]) => tick_ >= from && only.includes(kind)).map(([tick_, ...rest]) => `${tick_ - from} ${rest.join(" ")}`);

const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType[type], false);
const AWAY = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a spell": teleport("NORMAL"),
  "a teleport tab": teleport("TELE_TAB"),
  "a move by the server": (f) => { f.player.moveTo(new core.Location(...LUMBRIDGE)); },
  "a move to their own tile": (f) => { f.player.moveTo(f.player.getLocation().clone()); },
  // The real task: a step east over three ticks.
  "a forced move": (f) => core.TaskManager.submit(new core.ForceMovementTask(f.player, 3,
    new core.ForceMovement(f.player.getLocation().clone(), new core.Location(1, 0, 0), 0, 90, 1, -1))),
};
/** Those of them that leave the player about where they were. */
const STAYS = new Set(["a move to their own tile", "a forced move"]);
const widget = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, itemId: -1, ...extra });
const CLICKS = {
  "a one-tile walk": (f) => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1] - 1, modifierFlags: 0, run: false }),
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: 173, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, widget(216, 2, { slot: 0 })),
  "Inventory tab": (f) => send(f, widget(161, 62)),
  "coin action": (f) => {
    assert.equal(f.player.getInventory().getItems()[0]?.getId(), 995);
    return send(f, widget(149, 0, { buttonNum: 2, slot: 0, itemId: 995 }));
  },
};
const OTHER = "Something else has your attention.";
/** A chat of something else's over the quest's; none closes what is open first. */
const CHATS = {
  "another dialogue": [(f) => f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, OTHER))), 229],
  "a lone message box": [(f) => core.StatementDialogue.send(f.player, OTHER), 229],
  "a lone item box": [(f) => core.ItemStatementDialogue.send(f.player, 995, OTHER), 193],
  "a player line": [(f) => PlayerDialogue.send(f.player, OTHER, 588), 217],
  "a menu": [(f) => core.MultiChatboxPrompt.showPrompt("RuffTest", f.player, OTHER, ["One", () => {}, "Two", () => {}]), 219],
};
const WINDOWS = {
  bank: [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
  "a creation menu": [(f) => {
    f.menu = new core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() {} });
    f.player.getPacketSender().sendCreationMenu(f.menu);
  }, (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction(f.input = { execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); },
    (f) => f.player.getEnteredAmountAction() === f.input],
};

function logout(f) {
  const area = f.player.getArea();
  if (area) h.PM.callArea(area, "leave", f.player, true);
  f.player.onLogout();
  f.player.setRegistered(false);
}

/** The player's save, written and read again as the server's files are, on a new login. `last`: what an older save holds. */
function relog(t, f, last = {}, extra = {}) {
  const { PlayerSave } = require("../../dist/game/entity/impl/player/persistence/PlayerSave");
  const codec = new (require("../../plugins/persistence/JsonPlayerPersistence.plugin").JsonPlayerPersistence)();
  for (const [key, value] of Object.entries(last)) f.player.setAttribute(key, value);
  const save = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)));
  Object.assign(save.attributes, extra);
  const written = JSON.stringify(save);
  const next = actor(t, { at: [...at(f), 0], login: false, done: [] });
  next.player.setAttribute("a-ruff-situation:stage-version", undefined); // set with the actor's stage
  codec.hydratePlayerSave(JSON.parse(written, codec.reviver.bind(codec))).applyToPlayer(next.player);
  next.written = JSON.parse(written);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername(), isNewAccount: false });
  tick(next);
  return next;
}

/** The world's NPCs as the player's client has them this tick: [the id it draws, tile, the NPC]; an id of -1 is not drawn. */
function seen(f) {
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()].filter(Boolean));
  const vars = { getVarbit: (id) => varbit(f, id), getVarp: (id) => f.player.getPacketSender().getVarp(id) || 0 };
  return f.player.getLocalNpcs().map((npc) => [core.CacheDefinitions.resolveNpc(npc.getRealId?.() ?? npc.getId(), vars)?.id ?? -1, ...spot(npc), npc]);
}

/** Nothing of a scene is left on the player. */
function free(f, what) {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
  assert.equal(f.player.isUntargetable(), false, `${what}: untargetable`);
  for (const id of [MINIMAP, 542, 12139, 4606, 17775, 18141]) assert.equal(varbit(f, id), 0, `${what}: varbit ${id}`);
  for (const id of [5588, 5589]) assert.equal(f.player.getPacketSender().getVarp(id) || 0, 0, `${what}: varp ${id}`);
  assert.equal(f.dark && f.player.getPacketSender().getSubInterfaceAt(FADE) !== undefined, false, `${what}: the dark`);
  assert.ok(!f.player.getPrivateArea?.(), `${what}: a scene`);
}

module.exports = {
  h, STAGE, BUSY, MINIMAP, LUMBRIDGE, SHELTER, BANK, DEN, COOKS, GOBLINS, CAMP, RESCUE, GERTRUDE, OTHER, AWAY, STAYS, CLICKS, CHATS, WINDOWS, PUPPIES,
  setup, at, spot, varbit, pack, owned, own, each, actor, tick, send, proceed, goOn, choose, click, clickLoc, combine, follow, go, beat, text, says, until, since, logout, relog, seen, free,
};
