// Run after `yarn build`: node --test tests/off-hand-tools.test.cjs
// Swap on the Imcando hammer and Amy's saw, in the pack and worn, and the quests and the Motherlode Mine that take either
// hammer. The rules that the bruma torch shares are run for it too. A whole world: every plugin loaded, a real Player, the native client packets
// and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("off-hand-tools");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { EquipmentSounds } = require("../dist/game/definition/EquipmentSounds");
const { WeaponInterfaces } = require("../dist/game/content/combat/WeaponInterfaces");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { DuelRule, DuelState } = require("../dist/game/content/Duelling");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Hammers = require("../plugins/items/Hammers");
const Saws = require("../plugins/items/Saws");
const Machine = require("../plugins/areas/motherlode/Machine.MotherlodeMine");
const { questNamed } = require("../plugins/quests/QuestRuntime");

const HOME = [3222, 3218, 0];
const INVENTORY_WIDGET = 149 << 16;
/** The buttons of a pack item's five cache options (ItemActionPacketListener.resolveInventoryWidgetAction). */
const PACK_BUTTONS = [2, 3, 4, 6, 7];
/** The equipment tab's weapon and shield places. */
const WORN = { weapon: 18, shield: 20 };
const REMOVE = 1;
const SWAP = 4;

let core, I, TOOLS, ALL, MAIN, COPY;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  TOOLS = [
    { main: I.IMCANDO_HAMMER, offHand: I.IMCANDO_HAMMER_OFF_HAND_, holds: Hammers.holdsHammer },
    { main: I.AMYS_SAW, offHand: I.AMYS_SAW_OFF_HAND_, holds: Saws.holdsSaw },
  ];
  ALL = [...TOOLS, { main: I.BRUMA_TORCH, offHand: I.BRUMA_TORCH_OFF_HAND_ }];
  MAIN = new Map(ALL.map(({ main, offHand }) => [offHand, main]));
  COPY = new Map(ALL.flatMap(({ main, offHand }) => [[main, offHand], [offHand, main]]));
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { at = HOME, items = [], weapon, shield } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`tools${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  p.getSkillManager().setLevel(core.Skill.ATTACK, 99);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [];
  const sender = p.getPacketSender();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { messages.push(args.at(-1)); return real(...args); };
  }
  const sounds = [];
  const play = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...args) => { sounds.push(id); return play(id, ...args); };
  const sent = [];
  const show = sender.sendItemContainer.bind(sender);
  sender.sendItemContainer = (container, id) => { sent.push(id === core.Equipment.INVENTORY_INTERFACE_ID ? "worn" : "pack"); return show(container, id); };
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  messages.length = sounds.length = sent.length = 0;
  const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  const item = (it) => typeof it === "number" ? new core.Item(it) : it;
  items.forEach(([id, amount = 1], slot) => p.getInventory().setItem(slot, new core.Item(id, amount)));
  if (weapon) p.getEquipment().setItem(WEAPON_SLOT, item(weapon));
  if (shield) p.getEquipment().setItem(SHIELD_SLOT, item(shield));
  core.EquipPacketListener.resetWeapon(p, true);
  core.BonusManager.update(p);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const turn = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      c.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  const f = {
    p, c, messages, sounds, sent, turn,
    ids: () => p.getInventory().getItems().filter((it) => it?.getId() > 0).map((it) => it.getId()),
    hands: () => [WEAPON_SLOT, SHIELD_SLOT].map((slot) => p.getEquipment().getItems()[slot].getId()),
    amount: (id) => p.getInventory().getAmount(id),
    xp: (skill) => p.getSkillManager().getExperience(core.Skill[skill]),
    varbit: (name) => sender.getVarbit(CacheDefinitions.getVarbitId(name)),
    click: (slot, option) => {
      const itemId = p.getInventory().getItems()[slot].getId();
      const buttonNum = PACK_BUTTONS[CacheDefinitions.getItem(itemId).inventoryActions.indexOf(option)];
      return { type: "widget_action", groupId: 149, childId: 0, widgetId: INVENTORY_WIDGET, slot, itemId, buttonNum };
    },
    worn: (hand, buttonNum = SWAP) => ({ type: "widget_action", groupId: 387, childId: WORN[hand], widgetId: (387 << 16) | WORN[hand], slot: -1, buttonNum }),
    send: async (packets, ticks = 1) => { await c.dispatch([].concat(packets)); turn(ticks); },
    /** Every item in the pack, worn and offered in a trade, either form of a tool under its main one. */
    tally: () => {
      const out = {};
      for (const it of [p.getInventory(), p.getEquipment(), p.getTrading().getContainer()].flatMap((held) => held.getItems())) {
        if (!(it?.getId() > 0)) continue;
        const id = MAIN.get(it.getId()) ?? it.getId();
        out[id] = (out[id] ?? 0) + it.getAmount();
      }
      return out;
    },
    /** `send` for clicks that may move items but never make or lose one. */
    same: async (packets, ticks) => {
      const held = f.tally();
      await f.send(packets, ticks);
      assert.deepEqual(f.tally(), held, "the same items as before");
    },
    /** What the combat tab shows and what a blow is worked out from. */
    combat: () => [
      Object.keys(WeaponInterfaces).find((key) => WeaponInterfaces[key] === p.getWeapon()), p.getFightType().getChildId(), sender.getVarbit(WeaponInterfaceManager.WEAPON_CATEGORY_VARBIT),
      p.isSpecialActivated(), p.getBonusManager().getAttackBonus(), p.getBonusManager().getDefenceBonus(), p.getBonusManager().getOtherBonus(),
    ],
  };
  return f;
}

const NONE = -1;

test("Swap in the pack turns each tool into its off-hand version and back, in its own slot", async (t) => {
  for (const { main, offHand, holds } of TOOLS) {
    const f = actor(t, { items: [[I.COAL], [main], ...Array(26).fill([I.COAL])] });
    const swapped = (id) => [I.COAL, id, ...Array(26).fill(I.COAL)];
    await f.same(f.click(1, "Swap"));
    assert.deepEqual(f.ids(), swapped(offHand));
    await f.same(f.click(1, "Swap"));
    assert.deepEqual(f.ids(), swapped(main));
    await f.same([f.click(1, "Swap"), f.click(1, "Swap"), f.click(1, "Swap")]);
    assert.deepEqual(f.ids(), swapped(offHand), "the later clicks name an item that is gone");
    assert.ok(holds(core, f.p));
    await f.same(f.click(1, "Wield"), 2);
    assert.deepEqual(f.hands(), [NONE, offHand]);
    assert.ok(holds(core, f.p));
  }
});

test("Swap on a worn tool moves it to the other hand and back, with a full pack too", async (t) => {
  for (const { main, offHand, holds } of TOOLS) {
    for (const items of [[], Array(28).fill([I.COAL])]) {
      const f = actor(t, { weapon: main, items });
      await f.same(f.worn("weapon"));
      assert.deepEqual([f.hands(), f.ids().length], [[NONE, offHand], items.length]);
      assert.ok(holds(core, f.p));
      await f.same(f.worn("shield"));
      assert.deepEqual([f.hands(), f.ids().length], [[main, NONE], items.length]);
      assert.deepEqual(f.messages, []);
    }
  }
});

test("both clicks in one tick bring a worn tool back; the same click twice moves it once", async (t) => {
  for (const { main, offHand } of TOOLS) {
    const f = actor(t, { weapon: main });
    await f.same([f.worn("weapon"), f.worn("shield")]);
    assert.deepEqual(f.hands(), [main, NONE]);
    await f.same([f.worn("weapon"), f.worn("weapon")]);
    assert.deepEqual(f.hands(), [NONE, offHand]);
    await f.same([f.worn("shield"), f.worn("weapon", REMOVE), f.worn("shield", REMOVE)]);
    assert.deepEqual([f.hands(), f.ids()], [[NONE, NONE], [main]]);
  }
});

// rsprox 233/03263 tick 106: the dragon axe in the other hand goes to the first free pack slot, with its own sound (2229),
// and the client gets the pack before the worn items.
test("what the other hand holds goes to the first free pack slot in the same tick, with its own sound", async (t) => {
  const [hammer, saw] = TOOLS;
  const full = [[hammer.main, saw.offHand], [saw.main, hammer.offHand], [hammer.main, hammer.offHand], [saw.main, saw.offHand]];
  for (const { main, offHand } of ALL) full.push([main, I.WOODEN_SHIELD], [I.DRAGON_AXE, offHand], [I.BRONZE_2H_SWORD, offHand]);
  for (const [weapon, shield] of full) {
    for (const hand of Object.keys(WORN)) {
      const [tool, held] = hand === "weapon" ? [weapon, shield] : [shield, weapon];
      const moved = COPY.get(tool);
      if (moved === undefined) continue;
      const hands = hand === "weapon" ? [NONE, moved] : [moved, NONE];
      for (const free of [28, 1]) {
        const coal = Array(28 - free).fill([I.COAL]);
        const f = actor(t, { weapon, shield, items: coal });
        await f.same(f.worn(hand));
        assert.deepEqual([f.hands(), f.ids()], [hands, [...coal.flat(), held]], `${weapon} ${shield} ${hand}`);
        assert.deepEqual([f.sounds, f.messages], [[EquipmentSounds.soundIdFor(new core.Item(held).getDefinition())], []]);
        assert.deepEqual(f.sent, ["pack", "worn"]);
      }
      const f = actor(t, { weapon, shield, items: Array(28).fill([I.COAL]) });
      await f.same([f.worn(hand), f.worn(hand)]);
      assert.deepEqual([f.hands(), f.amount(I.COAL), f.sounds], [[weapon, shield], 28, []], "a full pack");
      assert.deepEqual(f.messages, Array(2).fill("You don't have enough free inventory space to do that."));
    }
  }
});

test("with both tools worn, Swap on each in one tick keeps both", async (t) => {
  const [hammer, saw] = TOOLS;
  for (const clicks of [["weapon", "shield"], ["shield", "weapon"], ["weapon", "shield", "weapon"]]) {
    const f = actor(t, { weapon: saw.main, shield: hammer.offHand });
    await f.same(clicks.map((hand) => f.worn(hand)));
    assert.deepEqual(f.tally(), { [saw.main]: 1, [hammer.main]: 1 });
    assert.equal(f.hands().filter((id) => id !== NONE).length, 1);
  }
});

test("clicked on every tick a tool goes back and forth, with a shield in the pack and one in the other hand", async (t) => {
  for (const { main, offHand } of TOOLS) {
    const f = actor(t, { weapon: main, shield: I.WOODEN_SHIELD, items: [[offHand], [I.COAL]] });
    for (let tick = 0; tick < 20; tick++) {
      await f.same([f.worn(f.hands()[0] === main ? "weapon" : "shield"), f.click(0, "Swap")]);
      assert.deepEqual(f.hands(), tick % 2 ? [main, NONE] : [NONE, offHand]);
    }
    assert.deepEqual(f.ids(), [offHand, I.COAL, I.WOODEN_SHIELD]);
  }
});

test("a stack or a charged item in the other hand comes off whole", async (t) => {
  const charges = { charges: 1234 };
  for (const { main, offHand } of TOOLS) {
    const tome = actor(t, { weapon: main, shield: new core.Item(I.TOME_OF_FIRE, 1, charges) });
    await tome.same(tome.worn("weapon"));
    assert.deepEqual([tome.hands(), tome.p.getInventory().getItems()[0].getId(), tome.p.getInventory().getItems()[0].getMeta()], [[NONE, offHand], I.TOME_OF_FIRE, charges]);

    const knives = (amount) => new core.Item(I.RUNE_KNIFE, amount);
    const alone = actor(t, { weapon: knives(500), shield: offHand });
    await alone.same(alone.worn("shield"));
    assert.deepEqual([alone.hands(), alone.ids(), alone.amount(I.RUNE_KNIFE)], [[main, NONE], [I.RUNE_KNIFE], 500]);

    const coal = Array(27).fill([I.COAL]);
    const joined = actor(t, { weapon: knives(500), shield: offHand, items: [[I.RUNE_KNIFE, 7], ...coal] });
    await joined.same(joined.worn("shield"));
    assert.deepEqual([joined.hands(), joined.amount(I.RUNE_KNIFE)], [[main, NONE], 507], "a full pack that has the stack");

    const most = actor(t, { weapon: knives(500), shield: offHand, items: [[I.RUNE_KNIFE, 2147483647 - 499]] });
    await most.same(most.worn("shield"));
    assert.deepEqual(most.hands(), [I.RUNE_KNIFE, offHand], "a stack without room for them all");
  }
});

test("wielding an off-hand tool puts a two-handed weapon in the pack, and Swap then takes the free hand", async (t) => {
  for (const { main, offHand } of TOOLS) {
    const f = actor(t, { weapon: I.BRONZE_2H_SWORD, items: [[main]] });
    await f.same(f.click(0, "Swap"));
    await f.same(f.click(0, "Wield"), 2);
    assert.deepEqual([f.hands(), f.ids()], [[NONE, offHand], [I.BRONZE_2H_SWORD]]);
    await f.same(f.worn("shield"));
    assert.deepEqual([f.hands(), f.ids()], [[main, NONE], [I.BRONZE_2H_SWORD]]);
    await f.same(f.click(0, "Wield"), 2);
    assert.deepEqual([f.hands(), f.ids()], [[I.BRONZE_2H_SWORD, NONE], [main]]);
  }
});

test("a moved tool leaves the combat tab, the attack style and the bonuses as Remove and Wield do", async (t) => {
  for (const { main, offHand } of TOOLS) {
    const moved = actor(t, { weapon: main }), dressed = actor(t, { weapon: main });
    for (const f of [moved, dressed]) assert.ok(WeaponInterfaceManager.changeCombatStyle(f.p, 1));
    const wielding = moved.combat();
    await moved.same(moved.worn("weapon"));
    await dressed.same(dressed.worn("weapon", REMOVE));
    const bare = dressed.combat();
    await dressed.same(dressed.click(0, "Swap"));
    await dressed.same(dressed.click(0, "Wield"), 2);
    assert.deepEqual(dressed.hands(), [NONE, offHand]);
    assert.deepEqual(moved.combat(), dressed.combat());
    assert.deepEqual(moved.combat(), bare, "Wiki: no combat stats in the off-hand");
    assert.equal(moved.combat()[0], "UNARMED");
    await moved.same(moved.worn("shield"));
    assert.deepEqual(moved.combat(), wielding, "with the style that was picked for it");
  }
});

test("at 0 hitpoints and during a teleport a tool stays as it is", async (t) => {
  for (const { main, offHand } of ALL) {
    for (const stop of [(p) => p.setHitpoints(0), (p) => p.setTeleporting(true)]) {
      const f = actor(t, { weapon: main, items: [[offHand]] });
      const clicks = [f.worn("weapon"), f.click(0, "Swap")];
      stop(f.p);
      await f.c.dispatch(clicks);
      f.c.processTurnPackets();
      assert.deepEqual([f.hands(), f.ids(), f.messages], [[main, NONE], [offHand], []]);
    }
  }
});

test("where gear can't be changed a worn tool stays: a duel with a locked weapon, or without weapons or shields", async (t) => {
  for (const { main, offHand } of TOOLS) {
    for (const [rule, weapon, shield, hand] of [[DuelRule.LOCK_WEAPON, main, undefined, "weapon"], [DuelRule.NO_SHIELD, main, undefined, "weapon"], [DuelRule.NO_WEAPON, undefined, offHand, "shield"]]) {
      const f = actor(t, { weapon, shield });
      f.p.getDueling().setState(DuelState.IN_DUEL);
      f.p.getDueling().getRules()[rule.getButtonId()] = true;
      const hands = f.hands();
      await f.same(f.worn(hand), 0);
      f.c.processTurnPackets();
      assert.deepEqual(f.hands(), hands);
      f.p.getDueling().getRules()[rule.getButtonId()] = false;
      await f.same(f.worn(hand), 0);
      f.c.processTurnPackets();
      assert.notDeepEqual(f.hands(), hands, "it was the rule");
      f.p.getDueling().setState(DuelState.NONE);
    }
  }
});

test("a preset's tool keeps its marks in either form and either hand", async (t) => {
  const marks = { untradeable: true, unbankable: true, preset: true };
  for (const { main, offHand } of TOOLS) {
    const f = actor(t, { weapon: new core.Item(main, 1, marks) });
    const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
    await f.same(f.worn("weapon"));
    assert.deepEqual([f.hands(), f.p.getEquipment().getItems()[SHIELD_SLOT].getMeta()], [[NONE, offHand], marks]);
    await f.same(f.worn("shield"));
    assert.deepEqual([f.hands(), f.p.getEquipment().getItems()[WEAPON_SLOT].getMeta()], [[main, NONE], marks]);
    await f.same(f.worn("weapon", REMOVE));
    await f.same(f.click(0, "Swap"));
    const tool = f.p.getInventory().getItems()[0];
    assert.deepEqual([tool.getId(), tool.getMeta()], [offHand, marks]);
  }
});

test("while a trade is open a worn tool stays in its hand, and one in the pack still turns into its other version", async (t) => {
  for (const { main, offHand } of ALL) {
    for (const [weapon, shield, hand] of [[main, undefined, "weapon"], [undefined, offHand, "shield"]]) {
      const f = actor(t, { weapon, shield, items: [[main]] });
      const other = actor(t, { at: [HOME[0] + 1, HOME[1], 0] });
      const hands = f.hands();
      f.p.getTrading().requestTrade(other.p);
      other.p.getTrading().requestTrade(f.p);
      assert.equal(f.p.getStatus(), core.PlayerStatus.TRADING);
      await f.same([f.worn(hand), f.click(0, "Swap")]);
      assert.deepEqual([f.hands(), f.ids()], [hands, [offHand]]);
      f.p.getTrading().closeTrade();
      await f.same(f.worn(hand));
      assert.notDeepEqual(f.hands(), hands, "it was the trade");
    }
  }
});

test("a logout straight after the click saves the tool once, in the hand it moved to", async (t) => {
  for (const { main, offHand } of TOOLS) {
    for (const [weapon, shield, hand, hands] of [[main, undefined, "weapon", [NONE, offHand]], [undefined, offHand, "shield", [main, NONE]]]) {
      const f = actor(t, { weapon, shield, items: [[I.COAL, 1]] });
      await f.c.dispatch([f.worn(hand)]);
      f.c.processTurnPackets();
      const codec = new JsonPlayerPersistence();
      const save = JSON.stringify(PlayerSave.fromPlayer(f.p), codec.replacer.bind(codec));
      const back = actor(t);
      codec.hydratePlayerSave(JSON.parse(save, codec.reviver.bind(codec))).applyToPlayer(back.p);
      PM.emitPlayerLogin({ player: back.p, username: back.p.getUsername(), isNewAccount: false });
      assert.deepEqual([back.hands(), back.tally()], [hands, { [main]: 1, [I.COAL]: 1 }]);
    }
  }
});

/** Clicks on through the chat, picking the options that match, until `done()`; false when the ticks run out. */
async function talkUntil(f, done, pick = /^Yes/) {
  for (let i = 0; i < 100 && !done(); i++) {
    const pending = MultiChatboxPrompt.getPending(f.p);
    if (pending) {
      const childIndex = pending.options.findIndex((option) => pick.test(option)) + 1;
      await f.send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
    } else if (f.p.getDialogueManager().getCurrent()) {
      await f.send({ type: "dialogue_continue", widgetId: (f.p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
    } else f.turn();
  }
  return done();
}

/** The quests that ask for a hammer: each does its job with the player and tells whether it got done. */
const HAMMER_JOBS = {
  "Tower of Life, the pressure machine": async (start) => {
    const f = start({ at: [2648, 3221, 1], items: [[I.COLOURED_BALL, 4], [I.METAL_SHEET, 3], [I.VALVE_WHEEL, 4], [I.SAW]] }, "Tower of Life", 8);
    await f.send({ type: "object_option", id: 21873, x: 2648, y: 3222, clickType: 1 }, 3);
    return talkUntil(f, () => f.varbit("tol_pres_prog") === 1);
  },
  "Shades of Mort'ton, the temple wall": async (start) => {
    const f = start({ at: [3504, 3314, 0], items: [[I.LIMESTONE_BRICK], [I.PLANK], [I.SWAMP_PASTE, 5]] }, "Shades of Mort'ton", 50);
    const xp = f.xp("CRAFTING");
    const wall = core.MapObjects.getType(new core.Location(3504, 3315, 0), 10, null).getId(); // it changes as the temple is built
    await f.send({ type: "object_option", id: wall, x: 3504, y: 3315, clickType: 1 }, 12);
    return f.xp("CRAFTING") > xp;
  },
  "Sleeping Giants, the trip hammer and the polishing wheel": async (start) => {
    const f = start({ at: [3361, 11489, 0], items: [[I.OAK_LOGS], [I.OAK_LOGS], [I.OAK_LOGS], [I.STEEL_NAILS, 10], [I.WOOL]] }, "Sleeping Giants", 1);
    f.p.setAttribute("sleeping-giants:introduction", 15);
    f.turn(2);
    const done = [];
    for (const [id, x, y, varbit] of [[44619, 3363, 11496, 13904], [44621, 3362, 11484, 13906]]) {
      await f.send({ type: "object_option", id, x, y, clickType: 1 }, 12);
      done.push(await talkUntil(f, () => f.p.getPacketSender().getVarbit(varbit) === 2));
      await talkUntil(f, () => !f.p.getDialogueManager().getCurrent());
    }
    assert.equal(done[0], done[1]);
    return done[0];
  },
  "Prying Times, Thurgo's crowbar": async (start) => {
    const f = start({ at: [3000, 3145, 0], items: [[I.STEEL_BAR], [I.REDBERRY_PIE]] }, "Prying Times", 15);
    const thurgo = core.NPC.create(core.NpcIdentifiers.THURGO, new core.Location(3001, 3145, 0));
    core.World.getNpcs().add(thurgo);
    await f.send({ type: "npc_option", index: thurgo.getIndex(), clickType: 1 }, 2);
    const made = await talkUntil(f, () => f.amount(I.CROWBAR) === 1, /special key|^Yes/);
    core.World.getNpcs().remove(thurgo);
    return made;
  },
};

// Wiki, Imcando hammer (off-hand): "The hammer functions identically to the normal variant."
test("four quests take the Imcando hammer and its off-hand version, in the pack or worn, and still ask for a hammer", async (t) => {
  t.mock.method(Math, "random", () => 0.1); // a build on the temple wall is a roll
  const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  const hammers = [["none", null], ["pack", I.IMCANDO_HAMMER], ["pack", I.IMCANDO_HAMMER_OFF_HAND_], [WEAPON_SLOT, I.IMCANDO_HAMMER], [SHIELD_SLOT, I.IMCANDO_HAMMER_OFF_HAND_]];
  for (const [job, run] of Object.entries(HAMMER_JOBS)) {
    for (const [where, hammer] of hammers) {
      const done = await run((options, quest, stage) => {
        const f = actor(t, { ...options, items: [...options.items, ...(where === "pack" ? [[hammer]] : [])] });
        f.p.getSkillManager().setLevel(core.Skill.CRAFTING, 99);
        if (Number.isInteger(where)) f.p.getEquipment().setItem(where, new core.Item(hammer));
        questNamed(quest).setStage(f.p, stage);
        return f;
      });
      assert.equal(done, where !== "none", `${job}: ${where} ${hammer}`);
    }
  }
});

// rsprox.com 8b2796bbe2c94e4bb5f6819a0a3e44a9 (rev 242): at the strut at tick 140 with the off-hand hammer worn beside a
// pickaxe, swings at 142 and 146, fixed at 148. The plain hammer keeps the same time (06f19e11ff784c11a4c0d7e9ad24e71d, rev 241,
// ticks 7526, 7528 and 7532). Ours: either Imcando hammer shows its own animation, wherever it is and with a hammer beside it.
test("a Motherlode Mine strut takes the Imcando hammer and its off-hand version, worn or in the pack, and still asks for a hammer", async (t) => {
  const HAMMERING = 3971, IMCANDO_HAMMERING = 8947, HAMMER_SOUND = 1786;
  const RESET = core.Animation.DEFAULT_RESET_ANIMATION.getId();
  let dice = 0.99;
  t.mock.method(Math, "random", () => dice);
  for (const [animation, held] of [
    [IMCANDO_HAMMERING, { weapon: I.DRAGON_PICKAXE, shield: I.IMCANDO_HAMMER_OFF_HAND_ }],
    [IMCANDO_HAMMERING, { weapon: I.IMCANDO_HAMMER }],
    [IMCANDO_HAMMERING, { items: [[I.IMCANDO_HAMMER_OFF_HAND_]] }],
    [IMCANDO_HAMMERING, { items: [[I.IMCANDO_HAMMER]] }],
    [IMCANDO_HAMMERING, { items: [[I.HAMMER]], shield: I.IMCANDO_HAMMER_OFF_HAND_ }],
    [HAMMERING, { items: [[I.HAMMER]] }],
    [null, { weapon: I.DRAGON_PICKAXE }],
  ]) {
    const f = actor(t, { at: [3742, 5672, 0], ...held });
    const [strut] = Machine.struts;
    if (!strut.broken) Machine.forceBreak({ player: f.p });
    const shown = [];
    const perform = f.p.performAnimation.bind(f.p);
    f.p.performAnimation = (it) => { shown.push(it.getId()); return perform(it); };
    const xp = f.xp("SMITHING");
    await f.c.dispatch([{ type: "object_option", id: Machine.BROKEN_STRUT, x: 3742, y: 5669, clickType: 1 }]);
    const seen = [];
    let there = null;
    for (let tick = 0; tick < 14; tick++) {
      dice = there !== null && tick === there + 8 ? 0 : 0.99;
      f.turn();
      if (there === null && f.p.getLocation().equals(new core.Location(3741, 5669, 0))) there = tick;
      for (const id of shown.splice(0)) seen.push([tick - there, id]);
      for (const id of f.sounds.splice(0)) if (id === HAMMER_SOUND) seen.push([tick - there, "sound"]);
      if (!strut.broken && !seen.some(([, what]) => what === "fixed")) seen.push([tick - there, "fixed"]);
    }
    const name = JSON.stringify(held);
    assert.notEqual(there, null, name);
    assert.deepEqual(seen, animation === null ? [] : [[2, animation], [2, "sound"], [6, animation], [6, "sound"], [8, RESET], [8, "fixed"]], name);
    assert.equal(f.xp("SMITHING") > xp, animation !== null, name);
    assert.equal(f.messages.includes("You need a hammer to repair the strut."), animation === null, name);
  }
});
