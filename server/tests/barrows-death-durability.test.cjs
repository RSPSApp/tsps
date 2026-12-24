// Run after `yarn build`: node --test tests/barrows-death-durability.test.cjs
// Every Barrows piece was broken on every death, protected or not, PvM or PvP. Wiki (Items Kept on Death): an
// unprotected piece goes to the grave unbroken after a PvM death, and to the PKer as its broken version; a protected
// piece is kept as it is. Real engine: every plugin loaded, real Players, the real PlayerDeathTask.dropItems.
// The last case covers the shared bank placeholder for partially degraded pieces (Update: Bank Placeholders & PID).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
let core, I, L;
before(async () => { await CachePipeline.initialize(path.resolve(__dirname, "..")); PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); core = PM.getCoreApi(); I = core.ItemIdentifiers; L = require("../plugins/items/LootKeys.plugin"); PM.emitServerStartup({}); });
after(() => PM.emitServerShutdown({}));
let next = 9010;
function wp(t) { const ch = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(ch)); p.setIndex(next++); p.setUsername("dk" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3100, 3600, 0)); t.after(() => p.setRegistered(false)); return p; }
const keysOf = (p) => [I.LOOT_KEY, I.LOOT_KEY_2, I.LOOT_KEY_3, I.LOOT_KEY_4, I.LOOT_KEY_5].reduce((n, id) => n + p.getInventory().getAmount(id), 0);
const Barrows = () => require("../plugins/items/BarrowsEquipment.plugin");
const stand = (p) => { p.setLocation(new core.Location(3222, 3218, 0)); return p; }; // Lumbridge, not the Wilderness
function dressed(p) {
  const kept = new core.Item(I.DHAROKS_PLATEBODY, 1);
  const lost = new core.Item(I.DHAROKS_PLATELEGS, 1);
  p.getEquipment().setItem(core.Equipment.BODY_SLOT, kept);
  p.getEquipment().setItem(core.Equipment.LEG_SLOT, lost);
  // Three pricier items take the kept slots after the platebody's place: an AGS and two dragon claws.
  p.getInventory().setItem(0, new core.Item(I.ARMADYL_GODSWORD, 1));
  p.getInventory().setItem(1, new core.Item(I.DRAGON_CLAWS, 1));
  return { kept, lost };
}
const broken = (item) => String(core.ItemDefinition.forId(item.getId()).getName()).endsWith(" 0");

test("a PvM death breaks no Barrows piece, kept or sent to the grave", (t) => {
  const victim = stand(wp(t));
  const { kept, lost } = dressed(victim);
  const keptItems = PlayerDeathTask.dropItems(victim, null, victim.getLocation());
  assert.equal(broken(kept) || broken(lost), false, "neither piece broken");
  assert.ok(keptItems.length > 0);
});

test("a PvP death breaks only the unprotected Barrows piece", (t) => {
  const killer = wp(t), victim = wp(t);
  const { kept, lost } = dressed(victim);
  const keptItems = PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  const wasKept = (item) => keptItems.includes(item);
  assert.notEqual(wasKept(kept), wasKept(lost), "one piece protected, the other lost");
  for (const item of [kept, lost]) assert.equal(broken(item), !wasKept(item), `${wasKept(item) ? "kept" : "lost"} piece`);
});

test("a developer, who keeps everything, killed in the Wilderness keeps every Barrows piece unbroken", (t) => {
  const killer = wp(t), victim = wp(t);
  victim.setRights(core.PlayerRights.DEVELOPER);
  core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const { kept, lost } = dressed(victim);
  PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  assert.equal(broken(kept) || broken(lost), false, "neither piece broken");
});

// Wiki (Amulet of the Damned): dying with a degraded one turns it to dust, dying with a full one drops it.
for (const [death, by] of [["a PvM death", () => null], ["a death to a player in the Wilderness", (t) => wp(t)]]) {
  test(`${death} loses an unprotected full amulet of the damned whole; a used one crumbles and takes no kept slot`, (t) => {
    const dies = (amuletId, pricier) => {
      const killer = by(t), victim = killer ? wp(t) : stand(wp(t));
      const lost = [];
      t.mock.method(PM, "emitPlayerDeathDrops", ({ items }) => { lost.push(...items.map((item) => item.getId())); });
      victim.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(amuletId, 1));
      for (let slot = 0; slot < 3; slot++) victim.getInventory().setItem(slot, new core.Item(pricier ? I.ARMADYL_GODSWORD : I.SHARK, 1));
      const kept = PlayerDeathTask.dropItems(victim, killer, victim.getLocation()).map((item) => item.getId());
      return { kept, lost };
    };
    const FULL = I.AMULET_OF_THE_DAMNED_FULL_, USED = I.AMULET_OF_THE_DAMNED;
    const swords = Array(3).fill(I.ARMADYL_GODSWORD), sharks = Array(3).fill(I.SHARK);
    assert.deepEqual(dies(FULL, true), { kept: swords, lost: [FULL] });
    assert.deepEqual(dies(FULL, false), { kept: [FULL, I.SHARK, I.SHARK], lost: [I.SHARK] });
    assert.deepEqual(dies(USED, true), { kept: swords, lost: [] });
    assert.deepEqual(dies(USED, false), { kept: sharks, lost: [] });
  });
}

/** The Items Kept on Death screen's last item snapshot (as ring-of-wealth-death.test.cjs reads it). */
function preview(t, player, { pvp = false, wilderness = false } = {}) {
  const sender = player.getPacketSender(), snapshots = [];
  const send = sender.sendInterfaceScript;
  t.mock.method(sender, "sendInterfaceScript", function (...args) {
    if (args[0] === 972) snapshots.push({ args: args[1], inventories: args[4] });
    return send.apply(this, args);
  });
  assert.equal(PM.emitInterfaceActionClick({ player, buttonId: (387 << 16) | 5, action: 0 }), true);
  for (const action of [...(pvp ? [2] : []), ...(wilderness ? [3] : [])]) {
    assert.equal(PM.emitInterfaceActionClick({ player, buttonId: (4 << 16) | 12, action }), true);
  }
  return snapshots.at(-1);
}

test("the Items Kept on Death PvP preview shows an unkept degraded Barrows piece lost, in the Wilderness and outside", (t) => {
  const p = wp(t);
  p.setSkullTimer(1000);
  const helm = new core.Item(I.DHAROKS_HELM, 1);
  Barrows()._test.setDurability(helm, 500); // Dharok's helm 50, untradeable
  p.getInventory().setItem(0, helm);
  const { inventories } = preview(t, p, { pvp: true, wilderness: true });
  assert.deepEqual(inventories[584].slots.map(({ itemId }) => itemId), [I.DHAROKS_HELM_50]);
  assert.deepEqual(inventories[468].slots.map(({ itemId }) => itemId), [1991], "lost, not kept (323)");
  // A player's kill outside the Wilderness does not break the piece, but it goes to the killer too.
  const outside = preview(t, p, { pvp: true });
  assert.deepEqual(outside.inventories[468].slots.map(({ itemId }) => itemId), [1991]);
});

test("a player kill outside the Wilderness breaks no Barrows piece, as Death.BrokenItems breaks nothing there", (t) => {
  const killer = stand(wp(t)), victim = stand(wp(t));
  const { kept, lost } = dressed(victim);
  PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  assert.equal(broken(kept) || broken(lost), false, "neither piece broken");

  Barrows()._test.setDurability(lost, 500);
  victim.getInventory().resetItems().setItem(0, lost);
  victim.getEquipment().resetItems();
  victim.setSkullTimer(1000);
  assert.deepEqual(PlayerDeathTask.dropItems(victim, killer, victim.getLocation()), [], "a degraded piece does not stay");
});

test("a partially degraded Barrows piece leaves its family's bank placeholder", (t) => {
  const p = wp(t);
  p.setStatus(core.PlayerStatus.BANKING);
  p.setInterfaceId(core.Bank.MAIN_INTERFACE_ID);
  p.setPlaceholders(true);
  const bank = p.getBank(0);
  bank.add(new core.Item(I.DHAROKS_HELM_25, 1), false);
  const slot = bank.getSlotForItemId(I.DHAROKS_HELM_25);
  core.Bank.withdraw(p, I.DHAROKS_HELM_25, slot, 1, 0);

  assert.equal(p.getInventory().getAmount(I.DHAROKS_HELM_25), 1, "the 25% helm is withdrawn");
  const left = bank.getItems()[slot];
  assert.equal(left.getAmount(), 0, "the slot becomes a placeholder");
  assert.equal(left.getId(), I.DHAROKS_HELM, "it holds the family's undegraded item");
  assert.equal(core.Bank.displayItemId(left), I.DHAROKS_HELM_4, "and draws the cache's Dharok's helm placeholder");

  // The real bank shares placeholders between a Barrows item's stages, so the 25% helm goes back
  // into the placeholder slot instead of opening a second one.
  core.Bank.deposits(p, I.DHAROKS_HELM_25, p.getInventory().getSlotForItemId(I.DHAROKS_HELM_25), 1);
  assert.equal(bank.getValidItems().length, 1, "still one bank slot");
  assert.equal(bank.getAmount(I.DHAROKS_HELM_25), 1);
});

// A hand-cast clears its combat target in MagicCombatMethod.finished, before the next Barrows task.
// Keep actual Player/Equipment/Combat/HitQueue/TaskManager and only replace the network transport.
function combatant(t, x) {
  const p = wp(t);
  p.setLocation(new core.Location(x, 3600, 0));
  p.setRights(core.PlayerRights.NONE);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99);
  }
  p.setHitpoints(99);
  p.setAutoRetaliate(false);
  p.setNeedsPlacement(false);
  p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(4716));
  p.getInventory().adds(556, 100);
  p.getInventory().adds(558, 100);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  p.getPacketSender().sendInterfaceRemoval();
  require('../dist/game/model/areas/AreaManager').AreaManager.process(p);
  t.after(() => { PM.emitPlayerLogout({ player: p }); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const wear = p => Barrows()._test.durability(p.getEquipment().get(core.Equipment.HEAD_SLOT));
function combatTicks(players, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const p of players) p.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}
function handCast(caster, target) {
  caster.getCombat().setCastSpell(core.CombatSpells.WIND_STRIKE);
  caster.getCombat().attack(target);
  assert.equal(caster.getCombat().performNewAttack(true), true, 'real Wind Strike swing accepted');
  assert.equal(caster.getCombat().getTarget(), null, 'manual spell teardown clears the target');
}

test('one manual spell spends the caster first-use point after target teardown, before delayed defender impact', t => {
  const caster = combatant(t, 3100), target = combatant(t, 3107);
  core.World.processCycle = 100;
  caster.getCombat().attack(target);
  combatTicks([caster, target], 2);
  assert.equal(wear(caster), 1000, 'approach without a swing does not wear gear');
  assert.equal(wear(target), 1000);
  handCast(caster, target);
  assert.equal(target.getCombat().getHitQueue().hasPendingWork(), true);
  assert.equal(wear(caster), 1000, 'no wear on the swing tick');
  combatTicks([caster, target]);
  assert.equal(wear(caster), 999, 'a genuine outgoing first use survives manual target teardown');
  assert.equal(wear(target), 1000, 'incoming-only record must wait for impact');
  combatTicks([caster, target], 7);
  assert.equal(wear(caster), 999, 'the isolated cast is consumed only once');
  assert.equal(wear(target), 999, 'delayed incoming impact still spends its first-use point');
});

test('isolated manual casts each consume one entry and do not leave stale wear on a later approach', t => {
  const caster = combatant(t, 3100), target = combatant(t, 3107);
  core.World.processCycle = 200;
  handCast(caster, target);
  combatTicks([caster, target], 8);
  assert.equal(wear(caster), 999);
  handCast(caster, target);
  combatTicks([caster, target], 8);
  assert.equal(wear(caster), 998, 'existing combat-exit policy makes an isolated later cast a new entry');
  caster.getCombat().attack(target);
  combatTicks([caster, target], 100);
  assert.equal(wear(caster), 998, 'an old consumed swing cannot wear gear while merely approaching');
});

test('continuous combat and repeated manual spells keep one entry point and the 90-tick wear cadence', t => {
  const caster = combatant(t, 3100), target = combatant(t, 3101);
  core.World.processCycle = 400;
  target.getCombat().attack(caster);
  assert.equal(target.getCombat().performNewAttack(true), true);
  let firstWear;
  for (let i = 0; i < 8 && firstWear === undefined; i++) {
    combatTicks([caster, target]);
    if (wear(caster) === 999) firstWear = core.World.getProcessCycle();
  }
  assert.ok(firstWear, 'real incoming hit establishes the continuous fight');
  assert.equal(core.CombatFactory.inCombat(caster), true);
  for (let i = 0; i < 3; i++) {
    handCast(caster, target);
    combatTicks([caster, target], 5);
    assert.equal(wear(caster), 999, 'manual target teardown does not double-charge an active fight');
  }
  combatTicks([caster, target], firstWear + 89 - core.World.getProcessCycle());
  assert.equal(wear(caster), 999, 'no second wear before tick 90');
  combatTicks([caster, target]);
  assert.equal(wear(caster), 998, 'next point exactly 90 task ticks after entry');
});

test('an incoming hit spends the defender first-use point on the tick it lands (rsprox 3926 tick 624)', t => {
  const caster = combatant(t, 3100), target = combatant(t, 3107);
  core.World.processCycle = 1200;
  handCast(caster, target);
  let landed;
  for (let i = 0; i < 10 && landed === undefined; i++) {
    combatTicks([caster, target]);
    if (!target.getCombat().getHitQueue().hasPendingWork()) landed = core.World.getProcessCycle();
    else assert.equal(wear(target), 1000, 'nothing before the hit lands');
  }
  assert.ok(landed, 'the Wind Strike lands');
  assert.equal(wear(target), 999, 'the point on the impact tick, not the tick after');
  combatTicks([caster, target]);
  assert.equal(wear(target), 999, 'and only once');
  // A second hit in the same fight spends nothing more.
  handCast(caster, target);
  for (let i = 0; i < 10 && target.getCombat().getHitQueue().hasPendingWork(); i++) combatTicks([caster, target]);
  assert.equal(target.getCombat().getHitQueue().hasPendingWork(), false, 'the second Wind Strike lands');
  assert.equal(wear(target), 999, 'one entry point per fight');
});

function npcAt(id, x, y, bystander = false) {
  const npc = core.NPC.create(id, new core.Location(x, y, 0));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setMultiCombat(true);
  if (bystander) npc.setFlag(core.CombatFactory.BYSTANDER_FLAG);
  return npc;
}

test('a bystander (a Nechryael death spawn) hitting a player out of combat spends nothing', t => {
  const p = combatant(t, 3120);
  const spawn = npcAt(core.NpcIdentifiers.DEATH_SPAWN, 3121, 3600, true);
  core.World.processCycle = 1400;
  for (let i = 0; i < 48; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    if (i % 4 === 0) {
      spawn.getCombat().attack(p);
      assert.equal(spawn.getCombat().performNewAttack(true), true, 'the spawn swings');
    }
    p.getCombat().getHitQueue().process(core.World.getProcessCycle());
    assert.equal(core.CombatFactory.inCombat(p), false, 'its hits never put the player in combat');
  }
  assert.equal(wear(p), 1000);
});

test('a bystander swing leaves no record: picking a distant target afterwards spends nothing', t => {
  const p = combatant(t, 3130);
  const spawn = npcAt(core.NpcIdentifiers.DEATH_SPAWN, 3131, 3600, true);
  const far = npcAt(core.NpcIdentifiers.NECHRYAEL, 3130, 3615);
  core.World.processCycle = 1600;
  for (let i = 0; i < 3; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    if (i === 0) {
      spawn.getCombat().attack(p);
      assert.equal(spawn.getCombat().performNewAttack(true), true, 'the spawn swings');
    }
    p.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
  p.getCombat().attack(far); // picked, still running at it: no swing
  combatTicks([p], 3);
  assert.ok(p.getCombat().getTarget(), 'the player has a target');
  assert.equal(wear(p), 1000, 'merely selecting a target spends nothing');
});

for (const cancellation of ['clearIncoming', 'attacker logout', 'target logout']) {
  test(`cancelled delayed defender hit (${cancellation}) does not consume an incoming first-use point`, t => {
    const caster = combatant(t, 3100), target = combatant(t, 3107);
    core.World.processCycle = 600;
    handCast(caster, target);
    if (cancellation === 'clearIncoming') target.getCombat().getHitQueue().clearIncoming();
    else if (cancellation === 'attacker logout') {
      // A real logout clears outgoing hits and cancels owner tasks.
      caster.onLogout();
      caster.setRegistered(false);
    } else {
      target.onLogout();
      target.setRegistered(false);
    }
    combatTicks([caster, target], 12);
    assert.equal(wear(target), 1000, 'no impact, no defender wear');
    if (cancellation === 'clearIncoming') {
      assert.equal(wear(caster), 999, 'cancelling impact does not undo the outgoing use');
      target.getCombat().attack(caster);
      combatTicks([caster, target], 5);
      assert.equal(wear(target), 1000, 'expired incoming record cannot charge a later approach');
    }
    // A new session must not inherit a pending entry from the logged-out player object.
    const relogged = combatant(t, 3107);
    combatTicks([relogged], 12);
    assert.equal(wear(relogged), 1000);
  });
}

test('real remove and return preserves canonical durability metadata without stale repeated first-use wear', t => {
  const caster = combatant(t, 3100), target = combatant(t, 3107);
  const { EquipPacketListener } = require('../dist/net/packet/impl/EquipPacketListener');
  core.World.processCycle = 800;
  handCast(caster, target);
  combatTicks([caster, target], 8);
  assert.equal(wear(caster), 999);
  assert.equal(EquipPacketListener.unequip(caster, core.Equipment.HEAD_SLOT), true);
  const slot = caster.getInventory().getSlotForItemId(4880);
  assert.ok(slot >= 0);
  assert.deepEqual(caster.getInventory().get(slot).getMetaValue('barrows'), { remaining: 999 });
  EquipPacketListener.equip(caster, 4880, slot, core.Inventory.INTERFACE_ID);
  assert.equal(caster.getEquipment().get(core.Equipment.HEAD_SLOT).getId(), 4880);
  assert.equal(wear(caster), 999);
  combatTicks([caster, target], 100);
  assert.equal(wear(caster), 999, 'returning gear while idle does not replay the consumed swing');
  handCast(caster, target);
  combatTicks([caster, target], 8);
  assert.equal(wear(caster), 998, 'legitimate next use still consumes one point');
});

test('another genuine swing before the next task cannot postpone the first outgoing use', t => {
  const caster = combatant(t, 3100), target = combatant(t, 3107);
  core.World.processCycle = 1000;
  handCast(caster, target);
  // A bypass swing can run before this player's next task; keep the first unconsumed use's tick.
  core.World.processCycle++;
  handCast(caster, target);
  core.TaskManager.process();
  assert.equal(wear(caster), 999, 'later outgoing activity cannot starve first-use wear');
});

test('the Civitas blacksmith repairs Barrows gear for coins, only at NPC 13332', (t) => {
  const B = Barrows();
  const p = stand(wp(t));
  const helm = new core.Item(I.GUTHANS_HELM, 1);
  B._test.setDurability(helm, 250); // 25% remaining: 750 points x 60 = 45,000 coins
  p.getInventory().setItem(0, helm);
  p.getInventory().adds(I.COINS, 100000);

  assert.equal(B._test.blacksmithCost(p), 45000);
  assert.equal(B._test.blacksmithCondition({ player: p, npcId: 13332, text: 'If the player has enough coins:' }), true);
  assert.equal(B._test.blacksmithCondition({ player: p, npcId: 13332, text: 'If the player has no repairable equipment:' }), false);

  const line = { player: p, npcId: 13332, text: "I'll need [x] coins to repair that." };
  B._test.blacksmithLine(line);
  assert.equal(line.text, "I'll need 45,000 coins to repair that.");

  const notice = { player: p, npcId: 13332, options: [{ text: 'Repair that item: [x] coins.' }, { text: 'Cancel.' }] };
  B._test.blacksmithMenu(notice);
  assert.equal(notice.options[0].text, 'Repair that item: 45,000 coins.');
  assert.equal(notice.options[1].text, 'Cancel.');

  B._test.blacksmithChoice({ player: p, npcId: 13332, option: 'Repair that item: 45,000 coins.' });
  assert.equal(p.getInventory().getAmount(I.COINS), 55000);
  assert.equal(helm.getId(), I.GUTHANS_HELM);
  assert.equal(B._test.durability(helm), 1000);

  // The other blacksmiths share the cache name; the handlers answer only the Civitas one.
  assert.equal(B._test.civitasRepair({ player: p, npcId: 13038, clickType: 3, option: 'Repair' }), false);
  assert.equal(B._test.blacksmithCondition({ player: p, npcId: 13038, text: 'If the player has enough coins:' }), null);
});

test('the Civitas blacksmith repairs an Echo Ahrim\'s piece to its Echo form', (t) => {
  const B = Barrows();
  const p = stand(wp(t));
  const hood = new core.Item(I.ECHO_AHRIMS_HOOD, 1);
  B._test.setDurability(hood, 999); // one point: 60 coins
  assert.equal(hood.getId(), I.ECHO_AHRIMS_HOOD_100);
  p.getInventory().setItem(0, hood);
  p.getInventory().adds(I.COINS, 1000);
  B._test.blacksmithChoice({ player: p, npcId: 13332, option: 'Repair that item: 60 coins.' });
  assert.equal(p.getInventory().getAmount(I.COINS), 940);
  assert.equal(hood.getId(), I.ECHO_AHRIMS_HOOD, 'not the plain Ahrim\'s hood');
});

// --- The real transcript, driven by native dialogue_continue packets -------------------------------
// The repair row is drawn with a fee; the repair runs when it is chosen. A refused repair must not play
// the NPC's thank-you line, and a fee that changed while the menu stayed open must not be charged.

async function continueDialogue(f, choice) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.c.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: choice ?? -1 }]);
  f.c.processTurnPackets();
}

async function nextPrompt(f) {
  for (let i = 0; i < 40; i++) {
    const pending = core.MultiChatboxPrompt.getPending(f.p);
    if (pending) return pending.options;
    if (!f.p.getDialogueManager().getCurrent()) return [];
    await continueDialogue(f);
  }
  return [];
}

async function drain(f) {
  for (let i = 0; i < 10 && f.p.getDialogueManager().getCurrent(); i++) await continueDialogue(f);
}

function blacksmithActor(t, name, { talk = true } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9600 + name.length); p.setUsername(name); p.setRegistered(true); p.setAttribute('bot-skip-persistence', true);
  p.needsPlacement = false;
  p.setLocation(new core.Location(1657, 3142, 0)); // Civitas illa Fortis
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => p.setRegistered(false));
  const messages = [];
  p.sendMessage = (text) => { messages.push(String(text)); };
  const lines = [];
  const send = core.NpcDialogue.prototype.send;
  t.mock.method(core.NpcDialogue.prototype, 'send', function (player) { lines.push(this.getText()); return send.call(this, player); });
  const npc = core.NPC.create(13332, p.getLocation());
  if (talk) PM.emitCustomEvent('npc-dialogue:start', { player: p, npc, npcId: 13332, handled: false });
  return { p, c, messages, lines, npc };
}

async function repairMenu(f) {
  const opts = await nextPrompt(f);
  const question = opts.findIndex((option) => /^Can you repair something for me\?/.test(String(option)));
  assert.ok(question >= 0, 'the blacksmith offers to repair something');
  await continueDialogue(f, question + 1);
  return nextPrompt(f);
}

const repairRow = (opts, fee = '45,000') => opts.findIndex((option) => String(option) === `Repair that item: ${fee} coins.`);

test('the Civitas blacksmith repairs on the transcript menu and says his thank-you line', async (t) => {
  const f = blacksmithActor(t, 'bshappy');
  const helm = new core.Item(I.GUTHANS_HELM, 1);
  Barrows()._test.setDurability(helm, 250);
  f.p.getInventory().setItem(0, helm);
  f.p.getInventory().adds(I.COINS, 100000);

  const opts = await repairMenu(f);
  const row = repairRow(opts);
  assert.ok(row >= 0, `the menu quotes 45,000 coins: ${JSON.stringify(opts)}`);
  await continueDialogue(f, row + 1);
  await drain(f);

  assert.equal(f.p.getInventory().getAmount(I.COINS), 55000, 'charged the quoted 45,000');
  assert.equal(helm.getId(), I.GUTHANS_HELM);
  assert.ok(f.lines.includes('There you go, happy doing business with you!'), f.lines.join(' | '));
});

test("the Civitas blacksmith's Repair option plays his transcript's repair branch, not the old prompt", async (t) => {
  const f = blacksmithActor(t, 'bsrepairop', { talk: false });
  const helm = new core.Item(I.GUTHANS_HELM, 1);
  Barrows()._test.setDurability(helm, 250);
  f.p.getInventory().setItem(0, helm);
  f.p.getInventory().adds(I.COINS, 100000);
  const repair = () => PM.emitNpcInteraction({ player: f.p, npc: f.npc, npcId: 13332, clickType: 4, handled: false });

  assert.equal(repair(), true);
  // Ours: straight to his menu, without the player's "Can you repair something for me?" (as Bob's Repair option).
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p),
    { title: 'What would you like to do?', options: ['Repair that item: 45,000 coins.', 'Cancel.'] });
  await continueDialogue(f, 1);
  await drain(f);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 55000);
  assert.equal(helm.getId(), I.GUTHANS_HELM);
  assert.ok(f.lines.includes('There you go, happy doing business with you!'), f.lines.join(' | '));

  assert.equal(repair(), true);
  await drain(f);
  assert.ok(f.lines.includes("You don't have anything I can repair."), f.lines.join(' | '));
  assert.ok(!f.messages.some((message) => /Barrows equipment/.test(message)), f.messages.join(' | '));
});

test('a repair refused at the choice ends the chat without the thank-you line', async (t) => {
  const f = blacksmithActor(t, 'bsshort');
  const helm = new core.Item(I.GUTHANS_HELM, 1);
  Barrows()._test.setDurability(helm, 250);
  f.p.getInventory().setItem(0, helm);
  f.p.getInventory().adds(I.COINS, 100000);

  const opts = await repairMenu(f);
  const row = repairRow(opts);
  assert.ok(row >= 0);
  // The menu stayed open; the coins left the inventory before the row was chosen.
  f.p.getInventory().deleteNumber(I.COINS, 90000);
  await continueDialogue(f, row + 1);
  await drain(f);

  assert.equal(f.p.getInventory().getAmount(I.COINS), 10000, 'nothing was charged');
  assert.equal(helm.getId(), I.GUTHANS_HELM_25, 'the helm is still damaged');
  assert.ok(!f.messages.some((message) => /Barrows equipment/.test(message)), 'the old flow\'s game message is gone');
  assert.ok(!f.lines.includes('There you go, happy doing business with you!'), f.lines.join(' | '));
});

test('a fee that changed while the menu stayed open is not charged', async (t) => {
  const f = blacksmithActor(t, 'bsstale');
  const helm = new core.Item(I.GUTHANS_HELM, 1);
  Barrows()._test.setDurability(helm, 250);
  f.p.getInventory().setItem(0, helm);
  f.p.getInventory().adds(I.COINS, 100000);

  const opts = await repairMenu(f);
  const row = repairRow(opts);
  assert.ok(row >= 0, 'the menu quoted the helm alone');
  // A broken platebody enters the inventory while the menu is open: the total is now 135,000.
  const body = new core.Item(I.GUTHANS_PLATEBODY, 1);
  Barrows()._test.setDurability(body, 0);
  f.p.getInventory().setItem(5, body);
  assert.equal(Barrows()._test.blacksmithCost(f.p), 135000);
  await continueDialogue(f, row + 1);
  await drain(f);

  assert.equal(f.p.getInventory().getAmount(I.COINS), 100000, 'the stale 45,000 quote charges nothing');
  assert.equal(helm.getId(), I.GUTHANS_HELM_25, 'the helm is still damaged');
  assert.equal(body.getId(), I.GUTHANS_PLATEBODY_0, 'the platebody is still broken');
  assert.ok(!f.lines.includes('There you go, happy doing business with you!'), f.lines.join(' | '));
});
