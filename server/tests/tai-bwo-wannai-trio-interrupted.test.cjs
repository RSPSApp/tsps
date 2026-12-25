// Run after `yarn build`: node --test tests/tai-bwo-wannai-trio-interrupted.test.cjs
// Tai Bwo Wannai Trio's hand-ins, hand-outs and timed talks, each left at every one of its steps in every way a player can:
// real packets for a step, a far walk, a teleport spell, a broken tablet, Escape, the run orb, an emote and a side tab, a real
// death and a logout. Nothing handed in
// is lost, nothing comes free or twice, no talk goes on without the player, and the quest can be finished afterwards.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Graves = require("../plugins/world/gravestones/Storage.Gravestones");
h.key = "tai_bwo_wannai_trio";

const TIMFRAKU = 4698, TIADECHE = 4699, TINSAY = 4701, TAMAYU = 4703, LUBUFU = 4707;
const AT = {
  [TIMFRAKU]: [2782, 3088, 1], [TIADECHE]: [2911, 3117, 0], [TINSAY]: [2767, 2971, 0], [TAMAYU]: [2842, 3044, 0], [LUBUFU]: [2773, 3171, 0],
};
const [KARAMBWANJI, KARAMBWAN, VESSEL, BAITED, MANUAL, RUM] = [3150, 3142, 3157, 3159, 3161, 3164];
const [STUFFED, SEAWEED] = [3169, 401];
const [CORPSE, SKIN, MONKEY_BONES, SANDWICH, BONES, POTION, SPEAR, SPEAR_KP, COINS] = [3166, 3167, 3183, 3168, 3130, 3032, 3171, 3175, 995];
const RUNES = [556, 557, 554, 563], TABLET = 8007;
const SCROLL = 153, FILLER = 1925, RUN = 173;
const K = (name) => `quest.tai_bwo_wannai_trio.${name}`;
const attrs = (values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [K(name), value]));
let S, varrock, atScrollClose = null;

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // its save is shared with the files run beside this
  await h.setup([[2782, 3089], [2773, 3170], [2912, 3118], [2841, 3044], [2766, 2971], [2919, 3065]]);
  S = h.core.Skill;
  h.PM.createApi("TrioScrollClose").onCustomEvent("interface:closed", ({ player, interfaceId }) => { if (interfaceId === SCROLL) atScrollClose?.(player); });
  for (const [id, [x, y, z]] of Object.entries(AT)) partners.set(Number(id), h.spawn({ npcs: [] }, Number(id), [x + 1, y, z]));
  for (let child = 0; child < 400; child++) if (h.core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === "Varrock Teleport") varrock = child;
});
after(() => h.teardown());

const state = (f, name) => Number(f.player.getAttribute(K(name))) || 0;
const stage = (f) => h.stage(f);
const xp = (f, skill) => f.player.getSkillManager().getExperience(S[skill]);
const pack = (f, id) => f.player.getInventory().getAmount(id);
/** How many of `id` the player has: carried, in their grave, or theirs on the floor. */
function owned(f, id) {
  const grave = (Graves.grave(f.player)?.items ?? []).reduce((sum, item) => sum + (item?.id === id ? item.amount : 0), 0);
  const floor = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id && !item.isPendingRemoval())
    .reduce((sum, item) => sum + item.getItem().getAmount(), 0);
  return pack(f, id) + grave + floor;
}

/**
 * The scenes: who, how it starts, the answers it gives, and what must hold however it was left (`sound`) and once it has
 * been played again to its end (`done`; `again` hands over a new one of what a death or the scene may have taken).
 */
const SCENES = {
  "Tiadeche's catch": {
    npc: TIADECHE, use: BAITED, attributes: { tiadeche: 2 }, picks: ["Yes"],
    sound: (f) => assert.equal(owned(f, BAITED), state(f, "tiadeche") >= 3 ? 0 : 1),
    done: (f) => { assert.equal(state(f, "tiadeche"), 4); },
  },
  "Tiadeche's empty vessel": {
    npc: TIADECHE, use: VESSEL, attributes: { tiadeche: 2 },
    sound: (f) => assert.equal(owned(f, VESSEL), 1),
  },
  "the manual, the last of the three": {
    npc: TIADECHE, items: [MANUAL], attributes: { tiadeche: 5, karambwan: 1, tinsay: 7, tamayu: 4 },
    sound: (f) => { assert.equal(owned(f, MANUAL), state(f, "tiadeche") >= 6 ? 0 : 1); },
    done: (f) => { assert.equal(state(f, "tiadeche"), 6); assert.equal(stage(f), 4); assert.equal(owned(f, MANUAL), 0); },
  },
  "the rum": {
    npc: TINSAY, items: [RUM], attributes: { tinsay: 2 }, picks: ["Yes."],
    sound: (f) => assert.equal(owned(f, RUM), state(f, "tinsay") >= 4 ? 0 : 1),
    done: (f) => assert.equal(state(f, "tinsay"), 4),
  },
  "the sandwich": {
    npc: TINSAY, items: [SANDWICH], attributes: { tinsay: 4 }, picks: ["Yes."],
    sound: (f) => assert.equal(owned(f, SANDWICH), state(f, "tinsay") >= 6 ? 0 : 1),
    done: (f) => assert.equal(state(f, "tinsay"), 6),
  },
  "the marinated bones, the last of the three": {
    npc: TINSAY, items: [BONES], attributes: { tinsay: 6, tiadeche: 6, tamayu: 4 }, picks: ["Yes."],
    sound: (f) => assert.equal(owned(f, BONES), state(f, "tinsay") >= 7 ? 0 : 1),
    done: (f) => { assert.equal(state(f, "tinsay"), 7); assert.equal(stage(f), 4); },
  },
  "the vessel studied": {
    npc: TINSAY, use: BAITED, attributes: { tinsay: 7, tiadeche: 4 },
    sound: (f) => {
      assert.equal(owned(f, BAITED) + owned(f, MANUAL), 1, "the vessel, or the manual for it");
      assert.equal(state(f, "tiadeche"), owned(f, MANUAL) ? 5 : 4);
    },
    done: (f) => assert.equal(state(f, "tiadeche"), 5),
  },
  "the potion": {
    npc: TAMAYU, use: POTION, attributes: { tamayu: 3 },
    sound: (f) => assert.equal(owned(f, POTION), state(f, "agility") >= 4 ? 0 : 1),
    done: (f) => assert.equal(state(f, "agility"), 4),
  },
  "the spear": {
    npc: TAMAYU, use: SPEAR, attributes: { tamayu: 3 },
    sound: (f) => assert.equal(owned(f, SPEAR), state(f, "spear") ? 0 : 1),
    done: (f) => assert.equal(state(f, "spear"), 7),
  },
  "the monkey": {
    npc: TAMAYU, use: CORPSE, attributes: { tamayu: 4 },
    sound: (f) => {
      assert.equal(owned(f, CORPSE) + owned(f, SKIN), 1, "the corpse, or its skin");
      assert.equal(owned(f, MONKEY_BONES), owned(f, SKIN));
    },
    done: (f) => assert.equal(owned(f, SKIN), 1),
  },
  "twenty Karambwanji": {
    npc: LUBUFU, items: Array(20).fill(KARAMBWANJI), attributes: { lubufu: 5 },
    sound: (f) => assert.equal(owned(f, KARAMBWANJI), state(f, "lubufu") >= 25 ? 0 : 20),
    done: (f) => assert.equal(state(f, "lubufu"), 25),
  },
  "the apprentice's vessel": {
    npc: LUBUFU, attributes: { lubufu: 27 }, picks: ["What do you use to catch Karambwan?", "Yes!"],
    sound: (f) => { const has = state(f, "lubufu") >= 31 ? 1 : 0; assert.equal(owned(f, VESSEL), has); assert.equal(xp(f, "FISHING") - f.fishing, has * 1500); },
    done: (f) => assert.equal(state(f, "lubufu"), 31),
  },
  "the reward": {
    npc: TIMFRAKU, stage: 4, picks: ["Oh it was nothing really.", "Ok, thanks."],
    sound: (f) => assert.equal(owned(f, COINS), stage(f) >= 5 ? 2000 : 0),
    done: (f) => assert.equal(stage(f), 6),
  },
  "Tiadeche home": {
    npc: TIADECHE, stage: 6, attributes: { tiadeche: 6 },
    sound: (f) => assert.equal(xp(f, "FISHING") - f.fishing, state(f, "tiadeche") >= 7 ? 5000 : 0),
    done: (f) => assert.equal(state(f, "tiadeche"), 7),
  },
  "Tinsay home": {
    npc: TINSAY, stage: 6, attributes: { tinsay: 7 },
    sound: (f) => assert.equal(xp(f, "COOKING") - f.cooking, state(f, "tinsay") >= 8 ? 5000 : 0),
    done: (f) => assert.equal(state(f, "tinsay"), 8),
  },
  "Tamayu home": {
    npc: TAMAYU, stage: 6, attributes: { tamayu: 4 },
    sound: (f) => { const has = state(f, "tamayu") >= 5 ? 1 : 0; assert.equal(owned(f, SPEAR_KP), has); assert.equal(xp(f, "ATTACK") - f.attack, has * 2500); },
    done: (f) => assert.equal(state(f, "tamayu"), 5),
  },
};

/** One of each for the whole file: without World.process, a slot of the NPC list is never free again. */
const partners = new Map();

function begin(t, scene, { full = false } = {}) {
  const items = [...(scene.use ? [scene.use] : []), ...(scene.items ?? [])];
  const f = h.actor(t, { done: ["jungle_potion"], at: scene.at ?? AT[scene.npc], stage: scene.stage ?? 3, items, attributes: attrs(scene.attributes ?? {}) });
  const sender = f.player.getPacketSender();
  f.sent = [];
  for (const name of ["sendSound", "sendJingle"]) {
    const original = sender[name];
    sender[name] = function (...args) { f.sent.push([f.tick, name, args[0]]); return original.apply(this, args); };
  }
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  f.player.getSkillManager().setMaxLevels(S.MAGIC, 99).setCurrentLevel(S.MAGIC, 99, false);
  if (full) while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(FILLER, 1), false);
  else if (f.player.getInventory().getFreeSlots() >= RUNES.length + 3) for (const id of [...RUNES, TABLET]) f.player.getInventory().add(new h.core.Item(id, id === TABLET ? 1 : 100), false);
  [f.fishing, f.cooking, f.attack] = [xp(f, "FISHING"), xp(f, "COOKING"), xp(f, "ATTACK")];
  h.tick(f);
  f.partner = partners.get(scene.npc);
  return f;
}

async function start(f, scene, use = scene.use) {
  f.queue = [...(scene.picks ?? [])];
  if (!use || !pack(f, use)) return h.talk(f, f.partner);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === use);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: f.partner.getIndex(), itemId: use, slot, widgetId: 149 << 16 });
}

/** One step of the scene: a line continued, a menu answered, the scroll closed, or a tick waited; false once it is over. */
async function step(f) {
  const line = h.shown(f);
  if (!line) {
    if (f.player.getInterfaceId() === SCROLL) await f.connection.dispatch([{ type: "interface_close" }]);
    h.tick(f);
    f.idle = h.shown(f) || f.player.getDialogueManager().isActive() ? 0 : (f.idle ?? 0) + 1;
    return f.idle < 8;
  }
  f.idle = 0;
  if (line.who !== "menu") await h.continueLine(f);
  else if (f.queue.length) await h.choose(f, f.queue.shift());
  else return false;
  return true;
}
async function finish(f) {
  for (let i = 0; i < 150; i++) if (!await step(f)) return;
  assert.fail("the scene never ends");
}

const button = (groupId, childId, extra) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: -1, itemId: -1, buttonNum: 1, ...extra });
const send = (f, packet) => f.connection.dispatch([packet]);
const move = (f, dx, dy) => send(f, { type: "move", worldX: f.player.getLocation().getX() + dx, worldY: f.player.getLocation().getY() + dy, modifierFlags: 0, run: false });
const breakTablet = (f) => send(f, { type: "inventory_action", itemId: TABLET, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === TABLET), widgetId: 149 << 16, option: "Break" });
const WAYS = {
  "a step": (f) => move(f, -1, 0),
  "a far walk": (f) => move(f, -6, 0),
  "a teleport spell": (f) => send(f, button(218, varrock, { option: "Cast" })),
  "a teleport tablet": breakTablet,
  Escape: (f) => send(f, { type: "interface_close" }),
  "the run orb": (f) => send(f, { type: "varp_transmit", varpId: RUN, value: f.player.isRunningReturn() ? 0 : 1 }),
  "an emote": (f) => send(f, button(216, 2, { slot: 0 })),
  "a side tab": (f) => send(f, button(399, 7, { slot: 0 })),
  "a real death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a logout": (f) => f.player.onLogout(),
};

function isDone(f, scene) {
  try { scene.done(f); } catch { return false; }
  return true;
}

for (const [name, scene] of Object.entries(SCENES)) test(`${name}: left at every step in every way`, async (t) => {
  const faults = [];
  for (const [way, leave] of Object.entries(WAYS)) {
    for (let at = 0; at < 150; at++) {
      const over = [], f = begin({ after: (leave) => over.push(leave) }, scene), where = `${way} at step ${at}`;
      await start(f, scene);
      let going = true;
      for (let i = 0; i < at && going; i++) going = await step(f);
      if (!going) {
        over[0]();
        break;
      }
      const left = h.shown(f), scroll = f.player.getInterfaceId() === SCROLL;
      await leave(f);
      const mark = f.said.length;
      const settled = way === "a logout" ? 0 : 20;
      h.ticks(f, settled);
      try {
        if (way === "a side tab") {
          // It leaves the chat as it is, and the talk goes on to its end.
          assert.equal(h.shown(f)?.text ?? null, left?.text ?? h.shown(f)?.text ?? null, "still there");
          await finish(f);
          scene.done?.(f);
        }
        scene.sound(f);
        if (way === "a teleport spell" || way === "a teleport tablet") {
          // The spell is refused over the scroll; a tablet closes it and goes.
          if (!(scroll && way === "a teleport spell")) assert.notDeepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], AT[scene.npc].slice(0, 2), "teleported");
        }
        // The run orb and an emote close a chatbox; with none up (a pause), the player is still there and the talk goes on.
        // Timfraku goes on once Escape has closed the scroll.
        if (way !== "a side tab" && settled && (left || !["the run orb", "an emote"].includes(way)) && !(scroll && way === "Escape")) {
          assert.equal(h.shown(f), null, "no menu either");
          assert.equal(f.player.getDialogueManager().isActive(), false, `the talk is over (left at ${JSON.stringify(left?.text)})`);
          assert.deepEqual(f.said.slice(mark).map((line) => line.text).filter((text) => text !== left?.text), [], "nothing more is said");
        }
        if (scene.done && !["a real death", "a logout"].includes(way) && !isDone(f, scene)) {
          f.player.moveTo(new h.core.Location(...AT[scene.npc]));
          h.ticks(f, 2);
          await start(f, scene);
          await finish(f);
          scene.sound(f);
          scene.done(f);
        }
      } catch (error) {
        faults.push(`${where} (${JSON.stringify(left?.text ?? null)}): ${error.message.replace(/\s+/g, " ")}`);
      }
      over[0]();
    }
  }
  assert.deepEqual(faults, []);
});

// Taken out of it by a real teleport or a real death before the exchange, the player has what they handed in, and nothing for it.
for (const [name, scene, back, box] of [
  ["the vessel studied", { npc: TINSAY, use: VESSEL, attributes: { tinsay: 7, tiadeche: 4 } }, [VESSEL], "You hand over the Karambwan vessel to Tinsay."],
  ["the baited vessel studied", { npc: TINSAY, use: BAITED, attributes: { tinsay: 7, tiadeche: 4 } }, [BAITED], "You hand over the Karambwan vessel to Tinsay."],
  ["the monkey", { npc: TAMAYU, use: CORPSE, attributes: { tamayu: 4 } }, [CORPSE], "You hand over the monkey corpse to Tamayu."],
  ["the stuffed monkey", { npc: TAMAYU, use: STUFFED, attributes: { tamayu: 3, agility: 4, spear: 7 } }, [CORPSE, SEAWEED], "You hand over the stuffed monkey corpse to Tamayu."],
]) for (const way of ["a teleport spell", "a teleport tablet", "a real death"]) test(`${name}: ${way} at its box or on any tick of the pause gives it back, and nothing for it`, async (t) => {
  // A cast is taken up at the end of the next tick: one sent on the pause's last tick comes after the exchange, with its box up.
  for (let at = -1; at < (way === "a real death" ? 4 : 3); at++) {
    const f = begin(t, scene);
    await start(f, scene);
    for (let i = 0; i < 10 && h.shown(f)?.text !== box; i++) await step(f);
    assert.equal(h.shown(f)?.text, box);
    if (at >= 0) {
      // Its own turn, so that `at` counts the pause's ticks.
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: group << 16, childIndex: -1 });
      for (let i = 0; i < 2 && h.shown(f)?.text === box; i++) h.tick(f);
      h.ticks(f, at);
      assert.equal(h.shown(f), null, `still paused, tick ${at}`);
    }
    await WAYS[way](f);
    h.ticks(f, 20);
    if (way !== "a real death") assert.notDeepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], AT[scene.npc].slice(0, 2), "teleported");
    assert.deepEqual(back.map((id) => owned(f, id)), back.map(() => 1), `tick ${at}`);
    assert.deepEqual([MANUAL, SKIN, MONKEY_BONES].map((id) => owned(f, id)), [0, 0, 0], `tick ${at}`);
    assert.equal(state(f, "tiadeche"), scene.attributes.tiadeche ?? 0, `tick ${at}`);
  }
});

const ELSE = "Something else altogether.";
/** The ways another plugin opens a chatbox: a dialogue of its own, a message or an item box on its own, a menu. */
const OTHERS = {
  "a dialogue": (player) => player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, ELSE))),
  "a lone message box": (player) => h.core.StatementDialogue.send(player, ELSE),
  "a lone item box": (player) => h.core.ItemStatementDialogue.send(player, FILLER, ELSE),
  "a menu": (player) => h.PM.createApi("TrioOtherMenu").sendMultiChatboxPrompt(player, ELSE, "One", () => {}, "Two", () => {}),
};
const GROUP = { "a dialogue": 229, "a lone message box": 229, "a lone item box": 193, "a menu": 219 };
/** Opens `kind`; the check returned is whether it is still the one up, untouched since. */
function openOther(f, kind) {
  const sender = f.player.getPacketSender(), open = sender.sendChatboxInterface;
  OTHERS[kind](f.player);
  let since = 0;
  sender.sendChatboxInterface = function (...args) { since++; return open.apply(this, args); };
  return () => sender.getChatboxGroupId() === GROUP[kind] && since === 0;
}
/** Answers it, and it closes with nothing in its place. */
async function closeOther(f, kind) {
  await send(f, { type: "dialogue_continue", widgetId: { 229: (229 << 16) | 4, 193: 193 << 16, 219: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID }[GROUP[kind]], childIndex: kind === "a menu" ? 1 : -1 });
  h.ticks(f, 5);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${kind} closes`);
}
/** The held steps: the scene, the line or box before the pause, its ticks, and what comes back to the pack. */
for (const [name, scene, last, ticks, back] of [
  ["Timfraku concentrates", { npc: TIMFRAKU, stage: 1 }, "Then it must be true.", 4],
  ["Lubufu thinks", SCENES["the apprentice's vessel"], "My, you're keen aren't you?", 3],
  ["Tiadeche tries the vessel", SCENES["Tiadeche's catch"], "As you say, Bwana.", 12],
  ["Tiadeche tries the empty vessel", SCENES["Tiadeche's empty vessel"], "As you say, Bwana.", 12, VESSEL],
  ["Tinsay mutters", { npc: TINSAY }, "Right ... what do you need?", 4],
  ["Tinsay drinks", SCENES["the rum"], "You hand Tinsay the sliced bananas in Karamjan rum.", 4],
  ["Tinsay thinks", SCENES["the rum"], "I'm thinking...", 4],
  ["Tinsay eats the sandwich", SCENES["the sandwich"], "You hand Tinsay the seaweed in monkey skin sandwich.", 5],
  ["Tinsay eats the bones", SCENES["the marinated bones, the last of the three"], "You hand Tinsay the burnt Jogre bones marinated in Karambwanji.", 9],
  ["Tinsay studies the vessel", SCENES["the vessel studied"], "You hand over the Karambwan vessel to Tinsay.", 4, BAITED],
  ["Tamayu drinks", SCENES["the potion"], "Thank you Bwana. Now I must prepare for my next hunt.", 4],
  ["Tamayu skins the monkey", SCENES["the monkey"], "You hand over the monkey corpse to Tamayu.", 4, CORPSE],
]) for (const kind of Object.keys(OTHERS)) test(`${name}: ${kind} opened there or on any tick of the pause, the talk closed first or not, nothing more of it happens and that stays`, async (t) => {
  let paused = 0;
  for (const close of [true, false]) for (let at = -1; at < ticks; at++) {
    const over = [], f = begin({ after: (leave) => over.push(leave) }, scene), where = `${close ? "closed" : "replaced"}, tick ${at}`;
    await start(f, scene);
    for (let i = 0; i < 40 && h.shown(f)?.text !== last; i++) await step(f);
    assert.equal(h.shown(f)?.text, last, name);
    if (at >= 0) {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
      for (let i = 0; i < 2 && h.shown(f)?.text === last; i++) h.tick(f); // taken up by the next tick at the latest
      h.ticks(f, at);
      if (h.shown(f)) { over[0](); break; } // the pause is over
      paused++;
    }
    const gestures = [], animate = f.partner.performAnimation;
    f.partner.performAnimation = (animation) => gestures.push(animation.getId());
    if (close) f.player.getPacketSender().sendInterfaceRemoval();
    const stays = openOther(f, kind);
    const keys = ["tiadeche", "tinsay", "tamayu", "lubufu", "agility", "spear", "karambwan"], all = () => [stage(f), ...keys.map((key) => state(f, key))];
    const [was, sent, messages] = [all(), f.sent.length, f.messages.length];
    h.ticks(f, 25);
    f.partner.performAnimation = animate;
    assert.ok(stays(), where);
    assert.deepEqual(all(), was, where);
    assert.deepEqual([gestures, f.sent.slice(sent), f.messages.slice(messages)], [[], [], []], where);
    assert.deepEqual([MANUAL, SKIN, MONKEY_BONES].map((id) => owned(f, id)), [0, 0, 0], where);
    if (back) assert.equal(owned(f, back), 1, where);
    await closeOther(f, kind);
    assert.deepEqual([h.shown(f), f.player.getDialogueManager().isActive(), all()], [null, false, was], `${where}: nor once that is closed`);
    over[0]();
  }
  assert.ok(paused >= 2 * (ticks - 1), `${paused} ticks of the pause tried`);
});

for (const kind of Object.keys(OTHERS)) test(`${kind} opened as the scroll closes, or right after: it stays, and Timfraku's words do not come over it`, async (t) => {
  for (const during of [true, false]) {
    const f = await toScroll(t);
    let stays = null;
    atScrollClose = during ? (player) => { if (player === f.player) stays = openOther(f, kind); } : null;
    await send(f, { type: "interface_close" });
    h.tick(f); // the turn Escape is taken up on
    atScrollClose = null;
    if (!during) stays = openOther(f, kind);
    const mark = f.said.length;
    h.ticks(f, 25);
    assert.ok(stays(), during ? "as it closes" : "right after");
    assert.ok(!f.said.slice(mark).some(({ text }) => text === SONS));
    await closeOther(f, kind);
    assert.equal(h.shown(f), null);
  }
});

for (const [name, scene, last] of [
  ["I'm thinking...", SCENES["the rum"], "I'm thinking..."],
  ["the sandwich", SCENES["the sandwich"], "You hand Tinsay the seaweed in monkey skin sandwich."],
]) for (const kind of Object.keys(OTHERS)) test(`${name}: moved away in the pause, ${kind} opened there is not closed with it`, async (t) => {
  const f = begin(t, scene);
  await start(f, scene);
  for (let i = 0; i < 40 && h.shown(f)?.text !== last; i++) await step(f);
  await step(f);
  assert.equal(h.shown(f), null, "paused");
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  const stays = openOther(f, kind);
  h.ticks(f, 25);
  assert.ok(stays());
  await closeOther(f, kind);
});

test("a talk begun over another's box goes on: that one was up before it", async (t) => {
  for (const kind of Object.keys(OTHERS)) {
    const f = begin(t, SCENES["the rum"]);
    OTHERS[kind](f.player);
    const queue = [...SCENES["the rum"].picks];
    // Not h.talk: it takes any chat up for the talk's.
    await send(f, { type: "npc_option", index: f.partner.getIndex(), clickType: 1 });
    for (let i = 0; i < 20 && h.shown(f)?.who !== "Tinsay"; i++) h.tick(f);
    f.queue = queue;
    await finish(f);
    assert.equal(state(f, "tinsay"), 4, kind);
  }
});

test("Talk-to starts a talk with an owner of its own, with each of the five", async (t) => {
  for (const npc of [TIMFRAKU, LUBUFU, TIADECHE, TINSAY, TAMAYU]) {
    const f = begin(t, { npc });
    await start(f, {});
    const owner = f.player.getDialogueManager().getOwner();
    assert.ok(owner, String(npc));
    assert.equal(f.player.getPacketSender().getChatboxOwner(), owner);
  }
});

/** Timfraku's reward up to the open scroll. */
async function toScroll(t) {
  const f = begin(t, SCENES["the reward"]);
  await start(f, SCENES["the reward"]);
  for (let i = 0; i < 30 && f.player.getInterfaceId() !== SCROLL; i++) await step(f);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  return f;
}
const SONS = "You should go and see my sons in the village. I think they have something for you.";
test("Timfraku's words after the scroll: as it is closed by its button, the rating's or Escape, on that turn (ec55f06b t2988)", async (t) => {
  for (const close of [button(SCROLL, 16), button(983, 5), { type: "interface_close" }]) {
    const f = await toScroll(t);
    await send(f, close);
    h.ticks(f, 1);
    assert.equal(h.shown(f)?.text, SONS, JSON.stringify(close));
  }
});

test("Timfraku's words after the scroll never open over another screen: the equipment stats opened over it", async (t) => {
  const f = await toScroll(t), mark = f.said.length;
  await send(f, button(387, 1));
  h.ticks(f, 10);
  assert.equal(f.player.getInterfaceId(), 84);
  assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId()], [null, -1]);
  await send(f, { type: "interface_close" });
  h.ticks(f, 10);
  assert.deepEqual(f.said.slice(mark), [], "nor once that is closed");
});

/** The line before each box that takes something. */
const BEFORE_THE_BOX = {
  "Tiadeche's catch": "Tiadeche, instead of using your net, try using this vessel.",
  "Tiadeche's empty vessel": "Tiadeche, instead of using your net, try using this vessel.",
  "the manual, the last of the three": "Yes. He gave me this.",
  "the rum": "Yes, I have it right here.",
  "the sandwich": "Yes, I have it right here.",
  "the marinated bones, the last of the three": "Yes, I have it right here.",
  "the vessel studied": "Very well - hand it over.",
  "the potion": "I've noticed you commenting on the Shaikahan's agility. Try drinking this potion.",
  "the spear": "Tamayu, try using this weapon.",
  "the monkey": "Let me guess - you want me to skin that monkey. Very well: I shall, since you have assisted me.",
  "twenty Karambwanji": "Yes, I have some here.",
};
for (const [name, before] of Object.entries(BEFORE_THE_BOX)) test(`${name}: gone from the pack on the line before its box, nothing is taken, given or told`, async (t) => {
  const scene = SCENES[name], f = begin(t, scene), item = scene.use ?? scene.items[0];
  const progress = () => ["tiadeche", "tinsay", "tamayu", "lubufu", "agility", "spear", "karambwan"].map((key) => state(f, key));
  await start(f, scene);
  for (let i = 0; i < 20 && h.shown(f)?.text !== before; i++) await step(f);
  assert.equal(h.shown(f)?.text, before);
  const from = f.said.length, messages = f.messages.length, was = progress();
  f.player.getInventory().deleteNumber(item, pack(f, item));
  await finish(f);
  assert.deepEqual(progress(), was);
  for (const id of [MANUAL, SKIN, MONKEY_BONES, KARAMBWAN, VESSEL, item]) assert.equal(owned(f, id), 0, `item ${id}`);
  assert.ok(!f.said.slice(from).concat(f.messages.slice(messages)).some(({ text }) => /You hand|\[#\]|Thank you/.test(text)), JSON.stringify(f.said.slice(from)));
  assert.deepEqual(f.sent.filter(([, sent]) => sent === "sendJingle"), []);
});

for (const name of ["Tiadeche's catch", "the vessel studied", "the monkey", "the apprentice's vessel", "the reward", "Tamayu home"]) test(`${name}, with a full pack: what does not fit lies at the player's feet, once`, async (t) => {
  const scene = SCENES[name], f = begin(t, scene, { full: true });
  await start(f, scene);
  await finish(f);
  scene.sound(f);
  scene.done(f);
  if (name === "Tiadeche's catch") assert.equal(owned(f, KARAMBWAN), 1);
});

test("the manual is his, but the player left before \"I will meet you in the village\": he asks for no second one, and that line ends it", async (t) => {
  const scene = SCENES["the manual, the last of the three"], f = begin(t, scene);
  await start(f, scene);
  for (let i = 0; i < 20 && h.shown(f)?.text !== "You hand over the crafting manual to Tiadeche."; i++) await step(f);
  await send(f, { type: "interface_close" });
  h.ticks(f, 3);
  assert.deepEqual([state(f, "tiadeche"), stage(f), pack(f, MANUAL)], [6, 3, 0]);
  const from = f.said.length;
  await start(f, scene);
  await finish(f);
  assert.deepEqual(f.said.slice(from).map(({ text }) => text), [
    "Will you return to the village now?", "Yes. I will do as I promised.", "I am glad to hear this. Let us go.",
    "Not yet. I will stay here a while to catch more Karambwan.",
    "I will meet you in the village once you have helped my brothers and spoken to my father.",
  ]);
  assert.equal(stage(f), 4);
});

// ------------------------------------------------------------------ one manual, one vessel

const NOTED_VESSEL = 3158, NOTED_BAITED = 3160;
/** Puts one of the player's where it says. */
const PUT = {
  "in the pack": (f, id) => f.player.getInventory().add(new h.core.Item(id, 1), false),
  "in the bank": (f, id) => f.player.getBank(2).add(new h.core.Item(id, 1), false),
  "on the ground": (f, id) => h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(id, 1), f.player.getLocation().clone(), null),
};
const banked = (f, id) => f.player.getBank(2).getAmount(id);

for (const [where, put] of Object.entries(PUT)) for (const vessel of [VESSEL, BAITED]) test(`Tinsay writes no second manual: one ${where}, and ${vessel === BAITED ? "a baited" : "an empty"} vessel`, async (t) => {
  const f = begin(t, { npc: TINSAY, items: [vessel], attributes: { tinsay: 7, tiadeche: 5 } });
  put(f, MANUAL);
  await start(f, {}, vessel);
  await finish(f);
  assert.deepEqual([owned(f, vessel), owned(f, MANUAL) + banked(f, MANUAL), state(f, "tiadeche"), f.said.length], [1, 1, 5, 0]);
});

for (const [when, values] of [
  ["once Tiadeche has the manual", { stage: 3, attributes: { tinsay: 7, tiadeche: 6 } }],
  ["with all three on their way", { stage: 4, attributes: { tinsay: 7, tiadeche: 6, tamayu: 4 } }],
  ["after the quest", { stage: 6, attributes: { tinsay: 8, tiadeche: 7, tamayu: 5 } }],
]) test(`Tinsay takes no vessel for a manual of no use: ${when}`, async (t) => {
  for (const vessel of [VESSEL, BAITED]) {
    const f = begin(t, { npc: TINSAY, items: [vessel], ...values });
    await start(f, {}, vessel);
    await finish(f);
    assert.deepEqual([owned(f, vessel), owned(f, MANUAL), f.said.length], [1, 0, 0]);
  }
});

test("Tinsay writes another manual for one lost, and only one: a second vessel used while he studies the first brings that one back", async (t) => {
  for (let wait = 0; wait < 6; wait++) {
    const f = begin(t, { npc: TINSAY, items: [VESSEL, BAITED], attributes: { tinsay: 7, tiadeche: 5 } });
    await start(f, {}, VESSEL);
    for (let i = 0; i < 20 && h.shown(f)?.text !== "You hand over the Karambwan vessel to Tinsay."; i++) await step(f);
    await h.continueLine(f);
    h.ticks(f, wait);
    await start(f, {}, BAITED);
    await finish(f);
    assert.deepEqual([owned(f, VESSEL), owned(f, BAITED), owned(f, MANUAL)], wait < 3 ? [1, 0, 1] : [0, 1, 1], `${wait} ticks on`);
  }
});

for (const ending of ["continued", "walked away from"]) test(`Tinsay: a second vessel used, and its lines continued, in one turn while he studies the first, then ${ending}: one manual`, async (t) => {
  for (let wait = 0; wait < 4; wait++) {
    const f = begin(t, { npc: TINSAY, items: [VESSEL, BAITED], attributes: { tinsay: 7, tiadeche: 4 } });
    await start(f, {}, VESSEL);
    for (let i = 0; i < 20 && h.shown(f)?.text !== "You hand over the Karambwan vessel to Tinsay."; i++) await step(f);
    const go = (group, child) => ({ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 });
    await send(f, go(193, 0));
    h.ticks(f, wait);
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === BAITED);
    await f.connection.dispatch([
      { type: "item_on_npc", targetIndex: f.partner.getIndex(), itemId: BAITED, slot, widgetId: 149 << 16 }, go(217, 5), go(231, 5), go(193, 0),
    ]);
    if (ending === "walked away from") await move(f, -1, 0);
    await finish(f);
    h.ticks(f, 10);
    assert.deepEqual([owned(f, VESSEL), owned(f, BAITED), owned(f, MANUAL), state(f, "tiadeche")], ending === "continued" ? [1, 0, 1, 5] : [1, 1, 0, 4], `${wait} ticks on`);
  }
});

const LOST = "Actually, I've lost my Karambwan vessel.";
async function lubufusMenu(t, prepare) {
  const f = begin(t, { npc: LUBUFU, attributes: { lubufu: 31 } });
  prepare(f);
  await start(f, {}, null);
  await h.continueLine(f);
  return [f, h.shown(f).text.split("|")];
}
for (const [name, id] of [["an empty vessel", VESSEL], ["a baited vessel", BAITED], ["a noted vessel", NOTED_VESSEL], ["a noted baited vessel", NOTED_BAITED]]) test(`Lubufu replaces no vessel the player still has: ${name}`, async (t) => {
  for (const place of ["in the pack", ...(id === VESSEL || id === BAITED ? ["in the bank"] : [])]) {
    const [, options] = await lubufusMenu(t, (f) => PUT[place](f, id));
    assert.deepEqual(options, ["I'm fine thanks.", "I've been catching a whole load of Karambwan!", "Awful!"], place);
  }
});

test("Lubufu replaces a vessel just dropped, as recorded (fbeb42e0 t5949-5982, ec55f06b t1144, 8c29c761 t17270), and none picked up again before his box", async (t) => {
  for (const back of [false, true]) {
    const [f, options] = await lubufusMenu(t, (g) => PUT["on the ground"](g, VESSEL));
    assert.ok(options.includes(LOST));
    f.queue = [LOST, "... a shark ate it!"];
    for (let i = 0; i < 30 && h.shown(f)?.text !== "In the meantime, you can practise with this."; i++) await step(f);
    if (back) PUT["in the pack"](f, VESSEL);
    await finish(f);
    assert.equal(pack(f, VESSEL), 1);
  }
});

// ------------------------------------------------------------------ the items' own timers

const [TINDERBOX, JOGRE_BONES, BURNT_BONES] = [590, 3125, 3127];
const useOn = (itemId, slot, targetItemId, targetSlot) => ({ type: "inventory_use_on", itemId, slot, target: { kind: "inventory", itemId: targetItemId, slot: targetSlot } });
for (const [name, items, use, left] of [
  ["the jogre bones lit", [TINDERBOX, JOGRE_BONES], useOn(TINDERBOX, 0, JOGRE_BONES, 1),
    (f) => assert.equal(owned(f, JOGRE_BONES) + owned(f, BURNT_BONES), 1, "the bones, or the burnt ones")],
  ["three vessels baited", [KARAMBWANJI, KARAMBWANJI, KARAMBWANJI, VESSEL, VESSEL, VESSEL], useOn(KARAMBWANJI, 0, VESSEL, 1), (f) => {
    assert.equal(owned(f, VESSEL) + owned(f, BAITED), 3);
    assert.equal(owned(f, KARAMBWANJI) + owned(f, BAITED), 3);
  }],
]) test(`${name}: left on every tick in every way, nothing is lost or doubled, and one dead or on the way out with a teleport does no more`, async (t) => {
  t.mock.method(Math, "random", () => 0);
  for (const [way, leave] of Object.entries(WAYS)) for (let at = 0; at < 8; at++) {
    const over = [], f = begin({ after: (done) => over.push(done) }, { at: [2919, 3065, 0], items });
    f.player.getSkillManager().setMaxLevels(S.FIREMAKING, 99).setCurrentLevel(S.FIREMAKING, 99, false);
    await f.connection.dispatch([use]);
    h.ticks(f, at);
    await leave(f);
    if (way.startsWith("a teleport")) {
      h.tick(f); // the tick the cast is taken up
      assert.ok(f.player.isTeleportingReturn(), `${way} at tick ${at}: on the way out`);
    }
    const firemaking = xp(f, "FIREMAKING"), baited = owned(f, BAITED);
    // The fire is the world's: it burns on without the player.
    for (let i = 0; i < 50; i++) if (way === "a logout") h.core.TaskManager.process(); else h.tick(f);
    try { left(f); } catch (error) { assert.fail(`${way} at tick ${at}: ${error.message}`); }
    if (["a real death", "a teleport spell", "a teleport tablet"].includes(way)) assert.deepEqual([xp(f, "FIREMAKING"), owned(f, BAITED)], [firemaking, baited], `${way} at tick ${at}`);
    over[0]();
  }
});
