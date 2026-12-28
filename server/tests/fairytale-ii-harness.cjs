// Shared by the Fairytale II tests against the public recordings: the quest-capture harness (real packets, dialogue, plugins,
// cache and map) in the server's boot order, with every packet the client is sent kept. Recordings, all on rsprox.com and on
// normal worlds: 31ae2e183e8f41c5b7bbb6367b949c67 (31ae), e4097f31bef3486c90fefed1b76982c8 (e409),
// bd5a527fbe1c408c8bb1e6e1f34b54b9 (bd5a), babfd30feea449b28afc486f74586d88 (babf), df2bbb33c8a84c9b9981b3d8de62df5d (df2b)
// and 4db25cfc13354f28a25100ce7d2b694d (4db2), revision 243; d53c688b24434f6e8f477502f0e8de91 (d53c), revision 242.
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const PLACES = {
  martin: [3077, 3260, 0], godfather: [2446, 4427, 0], coordinator: [2453, 4456, 0], fixit: [2410, 4437, 0], chef: [2386, 4441, 0],
  nuff: [2353, 4458, 0], queen: [2353, 4456, 0], bed: [2351, 4456, 0], way: [2391, 4464, 0], room: [2388, 4471, 0],
  stars: [2075, 4848, 0], goraks: [3038, 5348, 0], sign: [2409, 4369, 0], ring: [2412, 4434, 0],
};
const HOME = [3222, 3218, 0];
const A = (key) => `quest.fairytale-ii-cure-a-queen:${key}`;
const ATTR = { studied: A("certificate-studied"), taken: A("certificate-taken"), sign: A("sign-read"), denied: A("godfather-denied"),
  planes: A("planes"), woke: A("queen-woke"), wait: A("martin-wait-ticks"), talkAt: A("martin-talk-at"), pan: A("nuff-room-pan"),
  gorak: A("gorak-killed"), chef: A("chef-chat"), recap: A("recap-done") };
const DONE = ["lost_city", "nature_spirit", "fairytale_i_growing_pains"];
const CERTIFICATE = { [ATTR.studied]: 1, [ATTR.taken]: 1 };

async function setup() {
  h.key = "fairytale_ii_cure_a_queen";
  await h.setup([...Object.values(PLACES), [2388, 4460], [3186, 3211], [3139, 3260], [3139, 3228], HOME, [2700, 3247], [2070, 4820]], { definitions: true });
  h.core.CombatPoisonData.init(); // GameBuilder does this at startup
  // Timings here depend on the walk up. The rest of a world tick is an actor's own: Rocco's walk, and what lies on the floor.
  h.tick = (f) => {
    h.worldTick(f);
    f.rocco?.getMovementQueue().process();
    if (f.floor) h.core.ItemOnGroundManager.process();
  };
}

const id = (name) => h.core.ItemIdentifiers[name];
const count = (f, name) => f.player.getInventory().getAmount(id(name));
const varbit = (f, key) => f.player.getPacketSender().getVarbit(key);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const beside = ([x, y, z]) => [x, y - 1, z];
const texts = (f) => f.messages.map(({ text }) => text);

/** A player of the quest, as after a login, with every varbit, sound, jingle and packet they are sent kept by tick. */
function enter(t, { place = "martin", items = [], name, levels = { HERBLORE: 57, THIEVING: 40, FARMING: 49 }, ...options } = {}) {
  const f = h.actor(t, { done: DONE, at: beside(PLACES[place]), items: items.map(id), ...options });
  if (name) f.player.setUsername(name);
  for (const [skill, level] of Object.entries(levels)) level_(f, skill, level);
  const sender = f.player.getPacketSender(), session = f.player.getSession(), link = f.connection;
  session.setTurnPacketProcessor(() => link.processTurnPackets(), () => link.hasTurnInput(), () => link.lastQueuedWorldClick());
  f.packets = []; f.varbits = []; f.heads = {}; f.sent = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  const set = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (key, value) => {
    if (sender.getVarbit(key) !== value) f.varbits.push([f.tick, key, value]);
    return set(key, value);
  };
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  for (const kind of ["sendJingle", "sendCameraReset", "sendCameraMoveTo", "closeSubInterface", "sendInterfacePosition"]) {
    const original = sender[kind].bind(sender);
    sender[kind] = (...args) => { f.sent.push([f.tick, kind, ...args]); return original(...args); };
  }
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.tick(f);
  f.varbits.length = 0;
  return f;
}
function level_(f, skill, level, current = level) {
  f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], level);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill[skill], current, false);
}

const npc = (f, name, place) => {
  const one = h.spawn(f, h.core.NpcIdentifiers[name], PLACES[place]);
  one.getMovementQueue().setBlockMovement(true);
  return one;
};

/** Continues until `text` is in the box or the menu that is up. */
async function until(f, text, limit = 90) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line?.text?.includes(text)) return line;
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never showed; said ${JSON.stringify(f.said.slice(-4))}`);
}
const ticksUntil = (f, done, what, limit = 40) => {
  for (let i = 0; i < limit; i++) {
    if (done()) return f.tick;
    h.tick(f);
  }
  assert.fail(`never: ${what}`);
};

const slotOf = (f, name) => f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === id(name));
/** One inventory item used on another, by the client's packet, with no tick after it. */
const use = (f, a, b, slots = [slotOf(f, a), slotOf(f, b)]) => f.connection.dispatch([{ type: "inventory_use_on", slot: slots[0], itemId: id(a),
  target: { kind: "inventory", slot: slots[1], itemId: id(b) } }]);

const BUSY = 12393, FADE = (161 << 16) | 1, FADE_GROUP = 174;
const of = (f, key) => f.varbits.filter(([, one]) => one === key).map(([tick, , value]) => [tick, value]);
const blocked = (f) => f.player.getMovementQueue().isMovementBlocked();
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const faded = (f) => f.sent.filter(([, kind, uid]) => kind === "closeSubInterface" && uid === FADE).length;

/** Everything that takes a player out of a talk or a scene. */
const LEFT = {
  "moved away": (f) => f.player.moveTo(new h.core.Location(...HOME)),
  "moved to the same tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
  "in a teleport": (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...HOME), h.core.TeleportType.NORMAL, false),
  "in a tablet's teleport": (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...HOME), h.core.TeleportType.TELE_TAB, false),
  "in a forced move": (f) => h.core.TaskManager.submit(new h.core.ForceMovementTask(f.player, 6, new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, -1, 0), 0, 170, 2, 0))),
  "dead": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
};
const logout = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });

/**
 * The two tests every scene that holds the player has. `scene`: { open(t) -> actor, ticks into it, camera, fade, left(f): what
 * the quest has after it is cut short, end: { ticks, check(f) } once it has been let run }.
 */
function heldScene(test, name, scene) {
  test(`${name}: every way out lets go of the player, with nothing left behind`, async (t) => {
    for (const [how, out] of Object.entries({ ...LEFT, "logged out": logout })) {
      const f = await scene.open(t);
      h.ticks(f, scene.ticks);
      assert.equal(blocked(f), true, `${how}: held before`);
      out(f);
      h.tick(f);
      if (how.includes("teleport")) {
        assert.equal(f.player.isTeleportingReturn(), true);
        assert.equal(varbit(f, BUSY), 1, how);
        assert.deepEqual(of(f, BUSY).filter(([, value]) => !value), [], how);
      }
      h.ticks(f, 24);
      if (how !== "logged out") assert.equal(blocked(f), false, `${how}: free`);
      assert.equal(varbit(f, BUSY), 0, `${how}: not busy`);
      if (scene.camera && how !== "logged out") assert.ok(f.sent.some(([, kind]) => kind === "sendCameraReset"), `${how}: the camera is back`);
      if (scene.fade) assert.ok(faded(f) >= 1, `${how}: the fade is gone`);
      assert.equal(h.shown(f), null, `${how}: no line of the scene`);
      scene.left(f);
      if (["moved away", "in a teleport"].includes(how)) assert.deepEqual(at(f), HOME, how);
    }
  });
  test(`${name}: Escape, a walk click, the run orb, an emote and a side tab do nothing while it holds the player`, async (t) => {
    const f = await scene.open(t);
    h.ticks(f, scene.ticks);
    const [x, y] = at(f);
    await f.connection.dispatch([{ type: "interface_close" }, { type: "varp_transmit", varpId: 173, value: 1 }]);
    await walk(f, [x + 1, y - 1]);
    await f.connection.dispatch([{ type: "widget_action", groupId: 216, childId: 2, widgetId: (216 << 16) | 2, buttonNum: 1, slot: 1 }]);
    h.ticks(f, scene.end.ticks);
    scene.end.check(f);
  });
}

/** Fails the file when one of the quest's hooks threw meanwhile. */
function watchHooks(before, after) {
  const warnings = [], warn = console.warn;
  before(() => {
    console.warn = (...args) => { if (/hook threw/.test(String(args[0]))) warnings.push(args.join(" ")); else warn(...args); };
  });
  after(() => {
    console.warn = warn;
    h.teardown();
    assert.deepEqual(warnings.filter((line) => /Fairytale|FairyRings|NpcDialogues/.test(line)), [], "no hook threw");
  });
}

/** Misc.randomInclusive fixed while `run` is on. */
async function rolled(value, run) {
  const { Misc } = h.core, roll = Misc.randomInclusive;
  Misc.randomInclusive = () => value;
  try { return await run(); } finally { Misc.randomInclusive = roll; }
}

const talkTo = (name, place) => async (f) => { await h.talk(f, f.npc ??= npc(f, name, place)); };
/** Opens `box` ({ ...options of enter, open(f), picks, shows }) and goes on to it. */
async function bringUp(t, box) {
  const f = enter(t, box);
  await box.open(f);
  for (const pick of box.picks ?? []) {
    await until(f, pick);
    await h.choose(f, pick);
  }
  await until(f, box.shows);
  return f;
}
/** Another feature's boxes and windows, opened as they open them, and whether a window is still up. */
const OTHERS = {
  "another's statement": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Something else."))),
  "a lone message box": (f) => h.core.StatementDialogue.send(f.player, "Something else."),
  "another's item box": (f) => h.core.ItemStatementDialogue.send(f.player, id("CHEESE"), "Something else."),
};
const MAIN_MODAL = (161 << 16) | 16, FRIENDS_SETUP = 94;
const WINDOWS = {
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && f.player.getPacketSender().isSubInterfaceOpen(12)],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_MODAL, FRIENDS_SETUP, 0), (f) => f.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL)?.groupId === FRIENDS_SETUP],
  "a make menu": [(f) => f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("What would you like to make?", [id("CHEESE")], { execute() {} })), (f) => f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(270)],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
  "a text prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); f.player.getPacketSender().sendEnterInputPrompt("Who?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
};

function busyWindows(test, name, open) {
  test(name + ": a bank, busy modal or teleport keeps busy without an intervening clear", async (t) => {
    for (const [how, replace] of Object.entries({
      bank: WINDOWS["the bank"][0],
      equipment: (f) => f.player.getPacketSender().setBusyModal(true).sendSubInterface(MAIN_MODAL, 84, 0),
      spell: LEFT["in a teleport"], tablet: LEFT["in a tablet's teleport"],
    })) {
      const f = await open(t);
      assert.equal(varbit(f, BUSY), 1);
      f.varbits.length = 0;
      replace(f);
      h.tick(f);
      if (how === "bank" || how === "equipment") {
        h.ticks(f, 30);
        assert.ok(f.player.getPacketSender().isSubInterfaceOpen(how === "bank" ? 12 : 84));
      } else assert.equal(f.player.isTeleportingReturn(), true);
      assert.equal(varbit(f, BUSY), 1, how);
      assert.deepEqual(of(f, BUSY).filter(([, value]) => !value), [], how);
    }
  });
}

async function answerPrompt(f, kind, ...more) {
  const sender = f.player.getPacketSender(), answers = [];
  const action = { execute: (value) => answers.push(value) };
  const amount = kind === "amount";
  if (amount) {
    f.player.setEnteredAmountAction(action);
    sender.sendEnterAmountPrompt("How many?");
  } else {
    f.player.setEnteredSyntaxAction(action);
    sender.sendEnterInputPrompt("Who?");
  }
  assert.ok(sender.hasInputPrompt());
  await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "rune" }, ...more], true);
  assert.deepEqual(answers, [amount ? 7 : "rune"]);
  assert.equal(sender.hasInputPrompt(), false);
}

module.exports = {
  busyWindows, answerPrompt,
  h, PLACES, HOME, ATTR, CERTIFICATE, DONE, BUSY, FADE, FADE_GROUP, LEFT, OTHERS, WINDOWS, setup, watchHooks, enter, npc, talkTo, bringUp, until, ticksUntil,
  id, count, varbit, of, at, blocked, walk, faded, texts, slotOf, use, rolled, setLevel: level_, heldScene,
};
