// Run after `yarn build`: node --test tests/deadman-cosmetics.test.cjs
//
// Nigel's Deadman cosmetic unlocks and switching (Armageddon weapon scroll, Armageddon cape fabric,
// Annihilation weapon scroll), the Deadman forms of weapons, capes, crystal armour and bow, and their
// PvP death handling. Real plugins, cache, players and death task; only ground-item placement is recorded.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { ItemStatementDialogue } = require("../dist/game/model/dialogues/entries/impl/ItemStatementDialogue");
const DeadmanCosmetics = require("../plugins/items/DeadmanCosmetics.plugin");

const NIGEL = 8390;
const WILDERNESS_10 = [3090, 3600, 0];
let core, I, Deadman, Npc;
let next = 8400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "annihilation" };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  Deadman = DeadmanCosmetics._test;
  Npc = core.NpcIdentifiers ?? require("../dist/util/NpcIdentifiers").NpcIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, at = WILDERNESS_10) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(`dm${p.getIndex()}`);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  p.setLocation(new core.Location(...at));
  p.messages = [];
  p.sendMessage = (message) => p.messages.push(message);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

function nigelUse(p, item, slot = 0, npcId = NIGEL, definition = core.NpcDefinition.forId(npcId)) {
  p.getInventory().setItem(slot, item);
  const target = core.NPC.create(npcId, p.getLocation());
  const event = {
    player: p, target, definition, npcId, targetIndex: 1,
    item, itemId: item.getId(), slot, interfaceId: core.Inventory.INTERFACE_ID, handled: false,
  };
  PM.emitItemOnNpc(event);
  return event;
}

function choose(p, option) {
  assert.equal(typeof core.MultiChatboxPrompt.handleInterfaceActionClick, "function");
  return core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: option,
  });
}

const obj = (name) => core.CacheDefinitions.getObjId(name);

test("Nigel's unlocks are recognised by his NPC ids and by his name", (t) => {
  assert.deepEqual([Npc.NIGEL, Npc.NIGEL_2, core.CacheDefinitions.getNpcId("deadman_nigel")], [8390, 8391, 6093]);
  assert.deepEqual([...Deadman.unlockByItem().values()].map((unlock) => unlock.attribute).sort(), [
    "deadman-cosmetics:annihilation-weapons",
    "deadman-cosmetics:armageddon-capes",
    "deadman-cosmetics:armageddon-weapons",
  ]);
  for (const npcId of [NIGEL, Npc.NIGEL_2, core.CacheDefinitions.getNpcId("deadman_nigel")]) {
    const p = player(t);
    p.setAttribute("deadman-cosmetics:armageddon-weapons", true);
    const ags = new core.Item(I.ARMADYL_GODSWORD, 1);
    const event = nigelUse(p, ags, 0, npcId, core.NpcDefinition.forId(npcId));
    assert.equal(event.handled, true, `NPC id ${npcId}`);
    assert.equal(ags.getId(), I.ARMADYL_GODSWORD_DEADMAN_);
  }
  const byName = player(t);
  byName.setAttribute("deadman-cosmetics:armageddon-weapons", true);
  const ags = new core.Item(I.ARMADYL_GODSWORD, 1);
  const event = nigelUse(byName, ags, 0, Npc.HANS, { getName: () => "Nigel" });
  assert.equal(event.handled, true, "a Nigel by name is enough");
  assert.equal(ags.getId(), I.ARMADYL_GODSWORD_DEADMAN_);
  const outsider = player(t);
  outsider.setAttribute("deadman-cosmetics:armageddon-weapons", true);
  const other = new core.Item(I.ARMADYL_GODSWORD, 1);
  const no = nigelUse(outsider, other, 0, Npc.HANS, core.NpcDefinition.forId(Npc.HANS));
  assert.equal(no.handled, false, "not Nigel");
  assert.equal(other.getId(), I.ARMADYL_GODSWORD);
});

test("each scroll or fabric asks to be consumed, unlocks on Yes, and is kept on Cancel or when already unlocked", (t) => {
  const cases = [
    { id: I.ARMAGEDDON_WEAPON_SCROLL, option: "Unlock Deadman: Armageddon weapon ornaments.", attr: "deadman-cosmetics:armageddon-weapons",
      reply: "Bring me an Armadyl godsword, Dark bow, Voidwaker or Volatile Nightmare staff and I'll give it a trim." },
    { id: I.ARMAGEDDON_CAPE_FABRIC, option: "Unlock Deadman: Armageddon cape ornaments.", attr: "deadman-cosmetics:armageddon-capes",
      reply: "Bring me an imbued Zamorak, Guthix or Saradomin Cape and I'll give it a trim." },
    { id: I.ANNIHILATION_WEAPON_SCROLL, option: "Unlock Deadman: Annihilation weapon ornaments.", attr: "deadman-cosmetics:annihilation-weapons",
      reply: "Bring me a Toxic Staff of the Dead, Bow of Faerdhinen (c) or Crystal armour and I'll give it a trim." },
  ];
  for (const entry of cases) {
    const p = player(t);
    const scroll = new core.Item(entry.id, 1);
    const event = nigelUse(p, scroll, 0);
    assert.equal(event.handled, true, `used ${entry.id}`);
    assert.equal(p.getAttribute(entry.attr), undefined, "not yet unlocked");
    assert.equal(p.getInventory().getAmount(entry.id), 1, "not yet consumed");
    assert.deepEqual(core.MultiChatboxPrompt.getPending(p), {
      title: "This will consume the scroll.", options: [entry.option, "Cancel."],
    });
    assert.equal(choose(p, 2), true, "Cancel.");
    assert.equal(p.getAttribute(entry.attr), undefined);
    assert.equal(p.getInventory().getAmount(entry.id), 1);

    const cancelThenYes = player(t);
    nigelUse(cancelThenYes, new core.Item(entry.id, 1), 0);
    assert.equal(choose(cancelThenYes, 1), true, "Yes");
    assert.equal(cancelThenYes.getAttribute(entry.attr), true);
    assert.equal(cancelThenYes.getInventory().getAmount(entry.id), 0, "the scroll is consumed");
    const dialogue = cancelThenYes.getDialogueManager().getCurrent();
    assert.equal(dialogue?.getText?.(), entry.reply);

    const again = player(t);
    again.setAttribute(entry.attr, true);
    const leftover = new core.Item(entry.id, 1);
    const used = nigelUse(again, leftover, 0);
    assert.equal(used.handled, true);
    assert.equal(again.getInventory().getAmount(entry.id), 1, "already unlocked keeps the scroll");
    assert.deepEqual(again.messages, [Deadman.ALREADY_UNLOCKED]);
    assert.equal(core.MultiChatboxPrompt.getPending(again), null);

    const full = player(t);
    const scrollFull = new core.Item(entry.id, 1);
    const prompt = nigelUse(full, scrollFull, 0);
    assert.equal(prompt.handled, true);
    full.getInventory().deleteAtSlot(0, 1);
    assert.equal(choose(full, 1), true);
    assert.equal(full.getAttribute(entry.attr), undefined, "the item gone before Yes does not unlock");
  }
});

test("switching works for every mapped item and form, keeps metadata, and shows the pre-swap item in its box", (t) => {
  const switches = Deadman.switchByItem();
  assert.equal(switches.size, 83, "all weapon, cape, crystal (Hefin included) and bow forms and both directions");
  for (const [fromId, entry] of switches) {
    const p = player(t);
    p.setAttribute(entry.unlock, true);
    const item = new core.Item(fromId, 1, { marker: fromId });
    const event = nigelUse(p, item, 0);
    assert.equal(event.handled, true, `${fromId} -> ${entry.toId}`);
    assert.equal(item.getId(), entry.toId, `${fromId} -> ${entry.toId}`);
    assert.deepEqual(item.getMeta(), { marker: fromId }, "metadata travels with the swap");
    const box = p.getDialogueManager().getCurrent();
    assert.ok(box instanceof ItemStatementDialogue, `${fromId} switch box`);
    assert.equal(box.getItemId(), fromId, "the box shows the item before Nigel changed it");
    const fromName = core.CacheDefinitions.getItem(fromId).name;
    assert.equal(box.getText(), entry.toDeadman
      ? `Nigel adds a trim to your ${fromName}.`
      : `Nigel removes the trim from your ${fromName}.`);
  }
  for (const [fromId, entry] of switches) {
    const p = player(t);
    const item = new core.Item(fromId, 1);
    const event = nigelUse(p, item, 0);
    assert.equal(event.handled, false, `${fromId} needs its unlock`);
    assert.equal(item.getId(), fromId);
    assert.equal(p.getDialogueManager().getCurrent(), undefined);
  }
});

test("crystal pieces switch by colour and state and return to the default Meilyr/Hefin forms; crystal armour recognises Deadman pieces", (t) => {
  const colours = ["ithell", "iorwerth", "trahaearn", "cadarn", "crwys", "amlodd"];
  const armourColours = [...colours, "hefin"];
  for (const piece of ["crystal_helmet", "crystal_chestplate", "crystal_platelegs"]) {
    for (const state of ["", "_inactive"]) {
      for (const colour of armourColours) {
        const normal = obj(`${piece}${state}_${colour}`);
        assert.equal(Deadman.switchByItem().get(normal)?.toId, obj(`${piece}${state}_deadman`), `${piece}${state} ${colour}`);
      }
      const deadman = obj(`${piece}${state}_deadman`);
      assert.equal(Deadman.switchByItem().get(deadman)?.toId, obj(`${piece}${state}`), `${piece}${state} reverts to base`);
    }
  }
  assert.deepEqual(["crystal_helmet_hefin", "crystal_chestplate_hefin", "crystal_platelegs_hefin",
    "crystal_helmet_inactive_hefin", "crystal_chestplate_inactive_hefin", "crystal_platelegs_inactive_hefin"].map(obj),
  [27705, 27697, 27701, 27707, 27699, 27703], "the armour's Hefin ids");
  for (const colour of [...colours, "meilyr"]) {
    assert.equal(Deadman.switchByItem().get(obj(`bow_of_faerdhinen_infinite_${colour}`))?.toId, 33021);
  }
  assert.equal(Deadman.switchByItem().get(33021)?.toId, obj("bow_of_faerdhinen_infinite"));
  assert.equal(obj("crystal_helmet"), 23971);
  assert.equal(obj("crystal_helmet_deadman"), 33031);
  assert.equal(obj("crystal_helmet_inactive_deadman"), 33033);
  assert.equal(obj("crystal_chestplate_deadman"), 33023);
  assert.equal(obj("crystal_platelegs_deadman"), 33027);
  const CrystalArmour = require("../plugins/items/CrystalArmour.plugin");
  const armour = CrystalArmour._test;
  assert.equal(armour.inactiveOf(33031), 33033);
  assert.equal(armour.activeOf(33033), 33031);
  assert.equal(armour.pieceOf(33031)?.gameval, "crystal_helmet");
  assert.equal(armour.inactiveOf(33023), 33025);
  assert.equal(armour.inactiveOf(33027), 33029);
  const Bow = require("../dist/game/content/combat/ranged/CrystalBow");
  assert.ok(Bow.BOW_OF_FAERDHINEN_IDS.includes(33021), "the Deadman bow fires Faerdhinen's crystal arrows");
});

test("the mapped Deadman weapon aliases resolve to their plain weapons", () => {
  const aliases = core.ItemAliases;
  for (const [deadman, plain] of [
    [I.ARMADYL_GODSWORD_DEADMAN_, I.ARMADYL_GODSWORD],
    [I.DARK_BOW_DEADMAN_, I.DARK_BOW],
    [I.VOIDWAKER_DEADMAN_, I.VOIDWAKER],
    [I.VOLATILE_NIGHTMARE_STAFF_DEADMAN_, I.VOLATILE_NIGHTMARE_STAFF],
    [I.TOXIC_STAFF_DEADMAN_, I.TOXIC_STAFF_OF_THE_DEAD],
    [I.TOXIC_STAFF_UNCHARGED__3, I.TOXIC_STAFF_UNCHARGED_],
    [33021, 25867],
  ]) {
    assert.equal(aliases.baseOf(deadman), plain, `${deadman} alias`);
  }
});

/** A skulled death (nothing kept); ground drops are recorded as [owner, id, amount], the grave as item ids. */
function die(t, victim, killer, at = victim.getLocation()) {
  const drops = [];
  const original = ItemOnGroundManager.registerLocation;
  let kept;
  let grave;
  ItemOnGroundManager.registerLocation = (owner, item) => { drops.push([owner, item.getId(), item.getAmount()]); };
  try {
    victim.setSkullTimer(500);
    kept = PlayerDeathTask.dropItems(victim, killer, at);
    grave = (victim.getAttribute("gravestones:grave")?.items ?? []).map((entry) => entry.id);
    PlayerDeathTask.returnKeptItems(victim, kept);
    PM.emitCustomEvent("player:died", { player: victim, killer, itemsLost: true });
  } finally {
    ItemOnGroundManager.registerLocation = original;
  }
  return { drops: drops.filter(([, id]) => id !== I.BONES), kept, grave };
}

test("unprotected Deadman weapons drop as their normal forms for a PvP killer", (t) => {
  for (const [deadman, normal] of [
    [I.ARMADYL_GODSWORD_DEADMAN_, I.ARMADYL_GODSWORD],
    [I.DARK_BOW_DEADMAN_, I.DARK_BOW],
    [I.VOIDWAKER_DEADMAN_, I.VOIDWAKER],
  ]) {
    const victim = player(t);
    const killer = player(t);
    const item = new core.Item(deadman, 1);
    victim.getInventory().setItem(0, item);
    const { drops, kept, grave } = die(t, victim, killer);
    assert.deepEqual(drops, [[killer, normal, 1]], `${deadman} -> ${normal}`);
    assert.deepEqual(kept, []);
    assert.deepEqual(grave, []);
    assert.equal(item.getId(), normal);
  }
});

test("an unprotected Deadman Volatile Nightmare staff comes apart into the Nightmare staff and Volatile orb for the killer", (t) => {
  const victim = player(t);
  const killer = player(t);
  const item = new core.Item(I.VOLATILE_NIGHTMARE_STAFF_DEADMAN_, 1);
  victim.getInventory().setItem(0, item);
  const { drops, kept, grave } = die(t, victim, killer);
  assert.deepEqual(drops.map(([owner, id, amount]) => [owner, id, amount]).sort((a, b) => a[1] - b[1]), [
    [killer, I.NIGHTMARE_STAFF, 1], [killer, I.VOLATILE_ORB, 1],
  ]);
  assert.deepEqual(kept, []);
  assert.deepEqual(grave, []);
  const query = { item: new core.Item(I.VOLATILE_NIGHTMARE_STAFF_DEADMAN_, 1), wildernessLevel: 10, lost: false };
  PM.emitCustomEvent("items:lost-to-pvp-killer", query);
  assert.equal(query.lost, true, "the preview marks the staff lost to the killer");
});

test("unprotected Deadman crystal pieces revert to seeds for the killer; the bow becomes its plain form and follows it to the victim's grave", (t) => {
  const { pieceOf } = require("../plugins/items/CrystalArmour.plugin")._test;
  for (const [deadman, normal] of [
    [33031, 23971], [33033, 23973], [33023, 23975], [33025, 23977],
    [33027, 23979], [33029, 23981], [33021, 25867],
  ]) {
    const victim = player(t);
    const killer = player(t);
    const item = new core.Item(deadman, 1);
    victim.getInventory().setItem(0, item);
    const { drops, kept, grave } = die(t, victim, killer);
    const piece = pieceOf(normal);
    const query = { item: new core.Item(deadman, 1), wildernessLevel: 10, lost: false };
    PM.emitCustomEvent("items:lost-to-pvp-killer", query);
    if (piece) {
      assert.deepEqual(drops, [[killer, I.CRYSTAL_ARMOUR_SEED, piece.seeds]], `${deadman} drops its seeds to the killer`);
      assert.deepEqual(kept, []);
      assert.deepEqual(grave, [], `${deadman} does not reach the grave`);
      assert.equal(item.getId(), I.CRYSTAL_ARMOUR_SEED);
      assert.equal(query.lost, true, `${deadman} is marked lost to the killer`);
    } else {
      assert.deepEqual(drops, [], `${deadman} does not drop to the killer`);
      assert.deepEqual(kept, []);
      assert.deepEqual(grave, [normal], `${deadman} lies in the grave as ${normal}`);
      assert.equal(item.getId(), normal);
      assert.equal(query.lost, false, `${deadman} is not marked lost to the killer`);
    }
  }
});

test("Deadman imbued god capes work with Charge and keep the battle mages calm", (t) => {
  const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
  const BattleMages = require("../plugins/minigames/magearena/BattleMages.MageArena");
  const gods = BattleMages._test.createGods(core);
  for (const [spellId, npcId, capeId] of [
    [1190, Npc.BATTLE_MAGE_2, I.IMBUED_SARADOMIN_CAPE_DEADMAN_],
    [1191, Npc.BATTLE_MAGE_3, I.IMBUED_GUTHIX_CAPE_DEADMAN_],
    [1192, Npc.BATTLE_MAGE, I.IMBUED_ZAMORAK_CAPE_DEADMAN_],
  ]) {
    const p = player(t);
    p.getEquipment().set(core.Equipment.CAPE_SLOT, new core.Item(capeId, 1));
    p.setAttribute(CombatSpells.CHARGE_UNTIL, Number.MAX_SAFE_INTEGER);
    assert.equal(CombatSpells.applyChargeMaxHit(p, 20, { spellId: () => spellId }), 30, `${capeId} Charge cap`);
    assert.equal(BattleMages._test.wearsCape(p, gods[npcId]), true, `${capeId} keeps the battle mage calm`);
  }
});

test("the Deadman Toxic staff casts Magic Dart and counts as a Zamorak item in the God Wars Dungeon", (t) => {
  const SlayersStaff = require("../plugins/items/SlayersStaff.plugin");
  const Common = require("../plugins/bosses/godwars/Common.GodWars");
  const staff = new core.Item(I.TOXIC_STAFF_DEADMAN_, 1);
  assert.equal(SlayersStaff._test.castsDart(staff), true, "Deadman charged staff casts Magic Dart");
  assert.equal(SlayersStaff._test.castsDart(new core.Item(I.TOXIC_STAFF_OF_THE_DEAD, 1)), true, "plain charged staff");
  assert.equal(SlayersStaff._test.castsDart(new core.Item(I.TOXIC_STAFF_UNCHARGED__3, 1)),
    SlayersStaff._test.castsDart(new core.Item(I.TOXIC_STAFF_UNCHARGED_, 1)), "uncharged forms agree");
  const zamorak = Common.factionByKey("zamorak");
  assert.equal(Common.isGodItem(zamorak, I.TOXIC_STAFF_DEADMAN_, "Toxic staff (Deadman)"), true);
  const p = player(t);
  p.getEquipment().set(core.Equipment.WEAPON_SLOT, staff);
  assert.equal(Common.godItemCount(p, zamorak), 1, "counts as one Zamorak item");
});

test("the Items Kept on Death preview marks a charged Toxic staff of the dead lost to the killer", () => {
  for (const id of [I.TOXIC_STAFF_OF_THE_DEAD, I.TOXIC_STAFF_OF_THE_DEAD_2, I.TOXIC_STAFF_DEADMAN_]) {
    const query = { item: new core.Item(id, 1), wildernessLevel: 10, lost: false };
    PM.emitCustomEvent("items:lost-to-pvp-killer", query);
    assert.equal(query.lost, true, `${id} lost to the killer`);
  }
  for (const [id, meta] of [
    [I.TOXIC_STAFF_UNCHARGED_, undefined],
    [I.TOXIC_STAFF_OF_THE_DEAD, { [core.Item.PRESET_META]: true }],
    [I.TOXIC_STAFF_OF_THE_DEAD, { [core.Item.UNTRADEABLE_META]: true }],
  ]) {
    const query = { item: new core.Item(id, 1, meta), wildernessLevel: 10, lost: false };
    PM.emitCustomEvent("items:lost-to-pvp-killer", query);
    assert.equal(query.lost, false, `${id} not lost as a preview`);
  }
});

test("a charged Toxic staff (Deadman) loses its scales to the killer and becomes the normal uncharged staff", (t) => {
  for (const charges of [1, 500, 11000]) {
    const victim = player(t);
    const killer = player(t);
    const item = new core.Item(I.TOXIC_STAFF_DEADMAN_, 1);
    item.setMetaValue("toxic-staff-charges", charges);
    victim.getInventory().setItem(0, item);
    const { drops } = die(t, victim, killer);
    assert.deepEqual(drops.map(([, id, amount]) => [id, amount]).sort((a, b) => a[0] - b[0]), [
      [I.TOXIC_STAFF_UNCHARGED_, 1], [I.ZULRAHS_SCALES, charges],
    ]);
    assert.ok(drops.every(([owner]) => owner === killer));
    assert.equal(item.getId(), I.TOXIC_STAFF_UNCHARGED_);
    assert.equal(item.getMetaValue("toxic-staff-charges"), undefined);
  }
  const victim = player(t);
  const killer = player(t);
  const item = new core.Item(I.TOXIC_STAFF_UNCHARGED__3, 1);
  victim.getInventory().setItem(0, item);
  const { drops } = die(t, victim, killer);
  assert.deepEqual(drops, [[killer, I.TOXIC_STAFF_UNCHARGED_, 1]]);
  assert.equal(item.getId(), I.TOXIC_STAFF_UNCHARGED_);
});

test("Deadman imbued capes break for the victim and pay the killer 96,000 coins", (t) => {
  const capes = [
    [I.IMBUED_ZAMORAK_CAPE_DEADMAN_, I.IMBUED_ZAMORAK_CAPE_BROKEN_],
    [I.IMBUED_GUTHIX_CAPE_DEADMAN_, I.IMBUED_GUTHIX_CAPE_BROKEN_],
    [I.IMBUED_SARADOMIN_CAPE_DEADMAN_, I.IMBUED_SARADOMIN_CAPE_BROKEN_],
  ];
  const ancient = core.CacheDefinitions.getObjId("imbued_ancient_cape_deadman");
  if (ancient != null) {
    const broken = core.CacheDefinitions.getObjId("imbued_ancient_cape_broken");
    if (broken != null) capes.push([ancient, broken]);
  }
  for (const [deadman, broken] of capes) {
    const victim = player(t);
    const killer = player(t);
    const item = new core.Item(deadman, 1);
    victim.getInventory().setItem(0, item);
    const { drops, kept } = die(t, victim, killer);
    assert.deepEqual(drops, [[killer, I.COINS, 96000]], `${deadman} coins`);
    assert.deepEqual(kept.map((entry) => entry.getId()), [broken], `${deadman} broken for the victim`);
    assert.equal(item.getId(), broken);
  }
});

test("protected Deadman cosmetics, other deaths and preset copies are left alone; the preview marks them lost", (t) => {
  const victim = player(t);
  const killer = player(t);
  victim.getInventory().setItem(0, new core.Item(I.ARMADYL_GODSWORD_DEADMAN_, 1));
  const kept = PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  assert.deepEqual(kept.map((item) => item.getId()), [I.ARMADYL_GODSWORD_DEADMAN_], "one of the three kept");

  for (const [where, killerPresent] of [[WILDERNESS_10, false], [[3090, 3490, 0], true]]) {
    const victim = player(t, where);
    const attacker = killerPresent ? player(t) : null;
    const item = new core.Item(I.VOIDWAKER_DEADMAN_, 1);
    victim.getInventory().setItem(0, item);
    const kept = PlayerDeathTask.dropItems(victim, attacker, victim.getLocation());
    assert.equal(item.getId(), I.VOIDWAKER_DEADMAN_, "PvM or a non-Wilderness death does not normalise");
    assert.ok(kept.some((entry) => entry === item || entry.getId?.() === I.VOIDWAKER_DEADMAN_));
  }

  for (const meta of [{ [core.Item.UNTRADEABLE_META]: true }, { [core.Item.PRESET_META]: true }]) {
    const victim = player(t);
    const attacker = player(t);
    const item = new core.Item(I.ARMADYL_GODSWORD_DEADMAN_, 1, meta);
    victim.getInventory().setItem(0, item);
    PM.emitCustomEvent("player-death:preview-began", { player: victim, killer: attacker });
    const query = { item, wildernessLevel: 10, lost: false };
    PM.emitCustomEvent("items:lost-to-pvp-killer", query);
    PM.emitCustomEvent("player-death:preview-over", { player: victim });
    assert.equal(query.lost, false, "preset/untradeable copies are not lost as normal loot");
    const event = { player: victim, killer: attacker, item, kept: false, shouldDropItems: true, location: victim.getLocation(), extraDrops: [], handled: false };
    Deadman.normalizeOnPvpDeath(event);
    assert.equal(item.getId(), I.ARMADYL_GODSWORD_DEADMAN_);
    assert.equal(event.handled, false);
  }
  const preview = player(t);
  const query = { item: new core.Item(I.ARMADYL_GODSWORD_DEADMAN_, 1), wildernessLevel: 10, lost: false };
  PM.emitCustomEvent("items:lost-to-pvp-killer", query);
  assert.equal(query.lost, true);
  assert.equal(query.item.getId(), I.ARMADYL_GODSWORD_DEADMAN_, "the preview changes nothing");
});


test("a charged plain Toxic staff of the dead loses its scales the same way on a PvP death", (t) => {
  for (const plainCharged of [I.TOXIC_STAFF_OF_THE_DEAD, I.TOXIC_STAFF_OF_THE_DEAD_2]) {
    const victim = player(t);
    const killer = player(t);
    const item = new core.Item(plainCharged, 1);
    item.setMetaValue("toxic-staff-charges", 750);
    victim.getInventory().setItem(0, item);
    const { drops } = die(t, victim, killer);
    assert.deepEqual(drops.map(([, id, amount]) => [id, amount]).sort((a, b) => a[0] - b[0]), [
      [I.TOXIC_STAFF_UNCHARGED_, 1], [I.ZULRAHS_SCALES, 750],
    ]);
    assert.ok(drops.every(([owner]) => owner === killer));
    assert.equal(item.getId(), I.TOXIC_STAFF_UNCHARGED_);
    assert.equal(item.getMetaValue("toxic-staff-charges"), undefined);
  }
});

test("Deadman cosmetic rows carry their plain item's static weapon, armour and animation data", () => {
  const rows = new Map(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "definitions", "item-gameplay.json"), "utf8")).map((row) => [row.id, row]));
  const fields = ["equipmentType", "weaponInterface", "doubleHanded", "equipSound", "blockAnim", "standAnim", "walkAnim", "runAnim", "standTurnAnim", "turn180Anim", "turn90CWAnim", "turn90CCWAnim"];
  for (const [deadman, plain] of [
    [29605, 11802], [29607, 27690], [29609, 24424], [29611, 11235],
    [33035, 12902], [33036, 12904],
    [29613, 21795], [29615, 21793], [29617, 21791],
    [33021, 25867], [33023, 23975], [33025, 23977], [33027, 23979], [33029, 23981], [33031, 23971], [33033, 23973],
  ]) {
    const target = rows.get(deadman);
    const base = rows.get(plain);
    assert.ok(target && base, `${deadman} and ${plain} rows`);
    assert.deepEqual(target.requirements, base.requirements, `${deadman} requirements`);
    for (const field of fields) assert.equal(target[field], base[field], `${deadman} ${field} matches ${plain}`);
  }
});
