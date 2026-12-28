// Run after `yarn build`: node --test tests/rat-bone-weapons.test.cjs
// Rat bone weapons: the ids against the cache, the rats they're for, the +10 and the rats-only rule,
// making them (yourself or through Historian Aldo), and the bone staff's charges and spell, each
// against the Wiki and the captures in docs/scurrius.md.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Gamevals, GamevalKind } = require("../dist/game/cache/Gamevals");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");
const { FightType } = require("../dist/game/content/combat/FightType");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const RatBoneWeapons = require("../plugins/items/RatBoneWeapons.plugin");
const Common = require("../plugins/items/ratboneweapons/Common.RatBoneWeapons");
const Creation = require("../plugins/items/ratboneweapons/Creation.RatBoneWeapons");
const Staff = require("../plugins/items/ratboneweapons/Staff.RatBoneWeapons");
const Combat = require("../plugins/items/ratboneweapons/Combat.RatBoneWeapons");

const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;
const events = new Map();
const api = new Proxy({ core, onCustomEvent: (name, handler) => events.set(name, handler), registerWeaponProfile: (profile) => WeaponProfiles.register(profile) }, { get: (target, key) => target[key] ?? (() => {}) });
let gamevals = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  gamevals = new Gamevals();
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  RatBoneWeapons.register(api);
});

function createPlayer({ items = {}, levels = {}, weapon = -1 } = {}) {
  const log = [];
  const inventory = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  const added = [];
  const player = {
    log, inventory, added,
    isPlayer: () => true,
    getAsPlayer: () => player,
    sendMessage: (text) => log.push(`message ${text}`),
    performAnimation: (animation) => log.push(`anim ${animation.getId?.() ?? animation.id}`),
    performGraphic: (graphic) => log.push(`gfx ${graphic.id}`),
    getPacketSender: () => new Proxy({}, { get: (_t, method) => (...args) => { if (method === "sendSound") log.push(`sound ${args[0]}`); return undefined; } }),
    getEquipment: () => ({ getItems: () => { const items = []; items[core.Equipment.WEAPON_SLOT] = weapon > 0 ? new core.Item(weapon, 1) : null; return items; } }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels[skill] ?? 99,
      addExperience: (skill, xp) => log.push(`xp ${xp}`),
    }),
    getInventory: () => ({
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      getAmount: (id) => inventory.get(id) ?? 0,
      delete: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      deleteNumber: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      addItem: (item) => { added.push(item); inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount()); },
      getFreeSlots: () => 5,
      getAddableAmount: (item) => item.getAmount(),
      refreshItems: () => {},
    }),
    getDialogueManager: () => ({ startDialogues: () => log.push("dialogue") }),
    getCombat: () => ({ getTarget: () => player.target }),
  };
  return player;
}

const npcNamed = (name, attributes = []) => ({
  isNpc: () => true,
  getCurrentDefinition: () => ({ getName: () => name, hasAttribute: (attribute) => attributes.includes(attribute) }),
});

test("the weapons are the cache's rat bone objs", () => {
  const obj = gamevals.namesOf(GamevalKind.OBJ);
  assert.equal(obj.get(I.BONE_MACE), "rat_bone_mace");
  assert.equal(obj.get(I.BONE_SHORTBOW), "rat_bone_bow");
  assert.equal(obj.get(I.BONE_STAFF), "rat_bone_staff");
  assert.deepEqual(CacheDefinitions.getItem(I.BONE_STAFF).inventoryActions.filter(Boolean), ["Wield", "Check", "Uncharge", "Drop"]);
  const seq = gamevals.namesOf(GamevalKind.SEQ);
  assert.deepEqual(Common.weapons.map((weapon) => seq.get(weapon.anim)), ["human_smithing", "stringing_yew_shortbow", "human_battlestaff_crafting"]);
  const spotanim = gamevals.namesOf(GamevalKind.SPOTANIM);
  assert.equal(spotanim.get(2637), "battlestaff_rat_bone_crafting_spotanim");
  assert.equal(spotanim.get(2645), "vfx_weapon_staff_rat01_spotanim");
  assert.equal(spotanim.get(2646), "vfx_weapon_staff_rat01_impact_01");
  assert.equal(spotanim.get(2647), "spells_ratbone01_travel01");
  assert.equal(RatBoneWeapons.members, true);
});

test("rats are the Wiki's rat attribute list, and its look-alikes aren't", () => {
  for (const name of ["Rat", "Giant rat", "Scurrius", "Brine rat", "Zombie rat"]) assert.ok(Common.isRat(npcNamed(name)), name);
  for (const name of ["Mouse", "Angry giant rat", "Experiment No.2", "Goblin"]) assert.ok(!Common.isRat(npcNamed(name)), name);
  assert.ok(Common.isRat(npcNamed("Anything", ["rat"])), "a dump's rat attribute counts too");
});

test("they only attack rats, with 10 more maximum hit", () => {
  const player = createPlayer({ weapon: I.BONE_MACE });
  const goblin = { attacker: player, target: npcNamed("Goblin"), allow: null };
  Combat._test.onlyRats(goblin);
  assert.equal(goblin.allow, false);
  assert.equal(goblin.message, "You can only use this weapon against rats.", "the core says it on the player's attack");
  assert.ok(!player.log.includes("message You can only use this weapon against rats."), "not the check itself");
  const rat = { attacker: player, target: npcNamed("Giant rat"), allow: null };
  Combat._test.onlyRats(rat);
  assert.equal(rat.allow, null);
  player.target = npcNamed("Giant rat");
  assert.equal(Combat._test.ratbane(player, 20), 30);
  const unarmed = createPlayer();
  unarmed.target = npcNamed("Giant rat");
  assert.equal(Combat._test.ratbane(unarmed, 20), 20);
});

test("making them needs the tool, level 35 and the materials", () => {
  const { craft, LEVEL, EXPERIENCE } = Creation._test;
  assert.equal(LEVEL, 35);
  const [mace, bow, staff] = Common.weapons;
  const noTool = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.YEW_SHORTBOW]: 1 } });
  craft(noTool, bow);
  assert.deepEqual(noTool.log, ["message You'll need a Knife to do that."]);
  const noRunes = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.BATTLESTAFF]: 1, [I.CHISEL]: 1, [I.CHAOS_RUNE]: 999 } });
  craft(noRunes, staff);
  assert.deepEqual(noRunes.log, ["message You need 1,000 chaos runes and a Scurrius' spine to create the Bone staff."]);
  const fletcher = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.YEW_SHORTBOW]: 1, [I.KNIFE]: 1 } });
  craft(fletcher, bow);
  assert.equal(fletcher.inventory.get(I.BONE_SHORTBOW), 1);
  assert.equal(fletcher.inventory.get(I.SCURRIUS_SPINE), 0);
  assert.ok(fletcher.log.includes("anim 6682") && fletcher.log.includes(`xp ${EXPERIENCE}`));
  const crafter = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.BATTLESTAFF]: 1, [I.CHISEL]: 1, [I.CHAOS_RUNE]: 1500 } });
  craft(crafter, staff);
  assert.equal(crafter.inventory.get(I.CHAOS_RUNE), 500);
  assert.equal(Staff.chargesOf(crafter.added[0]), 1000);
  assert.ok(crafter.log.includes("gfx 2637") && crafter.log.includes("sound 2585"));
  const unskilled = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.RUNE_MACE]: 1, [I.HAMMER]: 1 }, levels: { [core.Skill.SMITHING]: 34 } });
  craft(unskilled, mace);
  assert.deepEqual(unskilled.log, ["message You need a Smithing level of 35 to do that."]);
  const handed = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.RUNE_MACE]: 1 } });
  Creation._test.spineOnItem({ player: handed, usedItemId: I.SCURRIUS_SPINE, usedWithItemId: I.RUNE_MACE });
  assert.deepEqual(handed.log, ["message I should probably smith this at an anvil..."]);
});

test("the spine on an anvil without a rune mace falls through to the default line", () => {
  const { spineOnAnvil } = Creation._test;
  const noMace = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.HAMMER]: 1 } });
  assert.equal(spineOnAnvil({ player: noMace }), false);
  assert.deepEqual(noMace.log, []);
  assert.equal(noMace.inventory.get(I.SCURRIUS_SPINE), 1);
  const smith = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.RUNE_MACE]: 1, [I.HAMMER]: 1 } });
  assert.equal(spineOnAnvil({ player: smith }), true);
  assert.equal(smith.inventory.get(I.BONE_MACE), 1);
});

test("the Imcando hammer smiths the Bone mace (Wiki: Imcando hammer)", () => {
  for (const id of [I.IMCANDO_HAMMER, I.IMCANDO_HAMMER_OFF_HAND_]) {
    const player = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.RUNE_MACE]: 1, [id]: 1 } });
    assert.equal(Creation._test.spineOnAnvil({ player }), true);
    assert.equal(player.inventory.get(I.BONE_MACE), 1);
  }
});

test("Historian Aldo makes one for 50,000 coins", () => {
  const { dialogueCondition, dialogueAction, ALDO_FEE } = Creation._test;
  const definition = { getName: () => "Historian Aldo" };
  const poor = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.RUNE_MACE]: 1, [I.COINS]: ALDO_FEE - 1 } });
  assert.equal(dialogueCondition({ player: poor, definition, text: "If the player does not have the materials in their inventory:" }), true);
  const ready = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.RUNE_MACE]: 1, [I.COINS]: ALDO_FEE } });
  assert.equal(dialogueCondition({ player: ready, definition, text: "If the player does have the materials in their inventory:" }), true);
  const message = { kind: "message", definition, player: ready, text: "Aldo handed the Bone mace to you.", npc: { getId: () => 7615 } };
  dialogueAction(message);
  assert.deepEqual(message.box, { items: [I.BONE_MACE] });
  assert.equal(ready.inventory.get(I.COINS), 0);
  assert.equal(ready.inventory.get(I.BONE_MACE), 1);
});

test("the bone staff's spell and charges", () => {
  const { maxHit, flightCycles, check, uncharge, MAX_CHARGES } = Staff._test;
  assert.equal(MAX_CHARGES, 20000);
  assert.equal(maxHit(createPlayer({ levels: { [core.Skill.MAGIC]: 75 } })), 25 + 5 + 10);
  const at = (x) => ({ getLocation: () => new core.Location(x, 3200, 0) });
  assert.deepEqual([3, 4, 6].map((distance) => flightCycles(at(3200), at(3200 + distance))), [76, 86, 106]);
  const staff = new core.Item(I.BONE_STAFF, 1);
  Staff.setCharges(staff, 1234);
  const player = createPlayer();
  check({ player, item: staff });
  assert.ok(player.log.includes("message Your Bone staff has 1,234 charges remaining."));
  uncharge({ player, item: staff });
  assert.equal(player.inventory.get(I.CHAOS_RUNE), 1234);
  assert.equal(Staff.chargesOf(staff), 0);
  uncharge({ player, item: staff });
  assert.ok(player.log.includes("message Your Bone staff has no charges to remove."));
});

// The local RSProx capture 20261220T070125 (revision 243, a normal world): a Scurrius fight, 3x3.
function fighter(t, weapon, x, y) {
  const player = new Player(new PlayerSession({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
  player.setUsername("ratboner");
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => core.TaskManager.cancelTasks(player));
  player.setLocation(new core.Location(x, y, 0));
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  const sent = { sounds: [], areaSounds: [], projectiles: [] };
  t.mock.method(core.Sounds, "sendSound", (_player, sound) => sent.sounds.push(sound.getId()));
  t.mock.method(core.Sounds, "playAreaSound", ({ soundId, delay, exclude }) => { if (exclude !== player) sent.areaSounds.push([soundId, delay]); });
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { sent.projectiles.push(this); });
  return { player, sent };
}

test("the bone mace sounds flail_crush, and flail_stab on Spike", (t) => {
  const { player } = fighter(t, I.BONE_MACE, 3303, 9867);
  const heard = (style) => { player.setFightType(style); return player.getAttackSound().getId(); };
  assert.deepEqual([FightType.MACE_POUND, FightType.MACE_PUMMEL, FightType.MACE_SPIKE, FightType.MACE_BLOCK].map(heard), [1323, 1323, 1324, 1323]);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_MACE, 1));
  assert.deepEqual([FightType.MACE_POUND, FightType.MACE_SPIKE].map(heard), [2508, 2509], "another mace keeps its type's sounds");
});

test("a bone staff cast matches the capture: animation, sounds, flight, impact and landing tick", (t) => {
  // [captured tick, caster x, y, Scurrius' south-west x, y, projectile end, ticks to the hit]
  const casts = [
    [338, 3301, 9870, 3302, 9868, 56, 2],
    [334, 3301, 9871, 3304, 9868, 76, 3],
    [350, 3293, 9869, 3298, 9867, 96, 4],
    [355, 3292, 9872, 3298, 9867, 106, 4],
    [321, 3303, 9871, 3304, 9866, 76, 3],
    // The second recording, 20261220T072816.
    [316, 3294, 9868, 3296, 9867, 66, 3],
    [344, 3293, 9866, 3297, 9861, 86, 3],
  ];
  for (const accurate of [true, false]) {
    for (const [tick, x, y, bossX, bossY, end, ticks] of casts) {
      const { player, sent } = fighter(t, I.BONE_STAFF, x, y);
      Staff.setCharges(player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT], 10);
      const boss = new core.NPC(core.NpcIdentifiers.SCURRIUS, new core.Location(bossX, bossY, 0));
      assert.equal(boss.getSize(), 3);
      const shown = [];
      t.mock.method(player, "performAnimation", (animation) => shown.push(animation.getId()));
      const graphics = [];
      t.mock.method(boss, "performGraphic", (graphic) => graphics.push([graphic.id, graphic.delay, graphic.height]));
      t.mock.method(core.PendingHit.prototype, "isAccurate", () => accurate);
      const method = Staff._test.resolveStaff(player);
      const said = t.mock.method(player, "sendMessage", () => {});
      assert.equal(method.canAttack(player, boss), true);
      method.start(player, boss);
      assert.equal(said.mock.callCount(), 0, "a cast sends no charge message");
      const [hit] = method.hits(player, boss);
      const at = `tick ${tick}, ${accurate ? "hit" : "splash"}`;
      assert.deepEqual(shown, [393], `${at}: animation`);
      assert.deepEqual(sent.sounds, [178], `${at}: the caster's synth`);
      assert.deepEqual(sent.projectiles.map((projectile) => [projectile.projectileId, projectile.getTiming().endCycleOffset]), [[2647, end]], `${at}: flight`);
      assert.deepEqual(sent.areaSounds, [[accurate ? 7617 : 227, end]], `${at}: impact sound`);
      assert.deepEqual(graphics, [[accurate ? 2646 : 85, end, 124]], `${at}: impact graphic`);
      // The queue shows a hit its delay plus one tick after the cast (measured in game).
      assert.equal(hit.getDelay() + 1, ticks, `${at}: landing`);
      t.mock.restoreAll();
    }
  }
});

test("the bone staff blocks with human_stafforb_block, or its wearer's shield's own block", (t) => {
  const { player } = fighter(t, I.BONE_STAFF, 3294, 9868);
  assert.equal(player.getBlockAnim(), 420);
  player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(I.DRAGON_DEFENDER, 1));
  assert.equal(player.getBlockAnim(), 4177);
});

test("a bone shortbow shot matches the capture: animation, sound, flight and landing tick", (t) => {
  // [captured tick, archer x, y, Scurrius' south-west x, y, projectile end, ticks to the hit]
  const shots = [[161, 3296, 9862, 3296, 9863, 51, 2], [158, 3296, 9862, 3296, 9866, 66, 3], [191, 3299, 9866, 3297, 9873, 81, 3], [183, 3299, 9860, 3297, 9869, 91, 4]];
  for (const [tick, x, y, bossX, bossY, end, ticks] of shots) {
    const { player, sent } = fighter(t, I.BONE_SHORTBOW, x, y);
    player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.RUNE_ARROW, 100));
    player.setWeapon(core.WeaponInterfaces.SHORTBOW);
    const boss = new core.NPC(core.NpcIdentifiers.SCURRIUS, new core.Location(bossX, bossY, 0));
    const shown = [];
    t.mock.method(player, "performAnimation", (animation) => shown.push(animation.getId()));
    const method = core.CombatFactory.getMethod(player);
    method.start(player, boss);
    const [hit] = method.hits(player, boss);
    assert.deepEqual([shown, sent.sounds], [[426], [2693]], `tick ${tick}`);
    assert.deepEqual(sent.projectiles.map((projectile) => [projectile.projectileId, projectile.getTiming().endCycleOffset]), [[15, end]], `tick ${tick}: flight`);
    assert.equal(hit.getDelay() + 1, ticks, `tick ${tick}: landing`);
    t.mock.restoreAll();
  }
});

test("the bone staff reaches 8 tiles, 10 on Longrange (Wiki: Attack range)", () => {
  const player = createPlayer({ weapon: I.BONE_STAFF });
  const method = Staff._test.resolveStaff(player);
  // The powered staff styles: Accurate, Accurate, Longrange.
  const [accurate, , longrange] = core.WeaponInterfaces.POWERED_STAFF.getFightType();
  const style = (fightType) => { player.getFightType = () => fightType; return method.attackDistance(player); };
  assert.equal(style(accurate), 8);
  assert.equal(style(longrange), 10);
});

test("the bone shortbow is a ranged weapon: shortbow speed and range, arrows up to amethyst (issue #4060)", () => {
  const { Ammunition, RangedWeapon } = require("../dist/game/content/combat/ranged/RangedData");
  const bow = RangedWeapon.BONE_SHORTBOW;
  assert.deepEqual(bow.getWeaponIds(), [I.BONE_SHORTBOW]);
  // Wiki: identical offensive stats to the magic shortbow, so the same speed, range and fight styles.
  assert.equal(bow.getType().getDefaultDistance(), 7, "Wiki: 7 tiles");
  assert.equal(bow.getType().getLongRangeDistance(), 9, "Wiki: 9 tiles on Longrange");
  assert.equal(bow.getType().getLongRangeFightType(), RangedWeapon.MAGIC_SHORTBOW.getType().getLongRangeFightType());
  const ammo = bow.getAmmunitionData();
  assert.ok(ammo.includes(Ammunition.AMETHYST_ARROW), "fires up to amethyst arrows");
  assert.ok(!ammo.includes(Ammunition.DRAGON_ARROW), "no dragon arrows");
  const player = { getEquipment: () => ({ getItems: () => ({ 3: { getId: () => I.BONE_SHORTBOW } }) }) };
  assert.equal(RangedWeapon.getFor(player), bow, "wielding it picks ranged combat, not melee");
});

test("Aldo's Talk-to weapon menu skips one eligible weapon and lists only makeable choices when there are several", () => {
  const allSteps = require("../data/definitions/npc-dialogues.json")["Historian Aldo"].variants["standard-dialogue"];
  const talk = allSteps.find(step => step.type === "choice").options
    .find(option => option.text === "Can you make a bone weapon for me please?");
  const menu = talk.steps.find(step => step.text === "If the player does have the materials in their inventory:").steps;

  function open(extra = {}) {
    const player = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.YEW_SHORTBOW]: 1, [I.COINS]: 50000, ...extra } });
    const prompts = [], shown = [];
    player.getDialogueManager = () => ({
      reset() {},
      startDialogues(chain) {
        for (const entry of chain.getDialogues().values()) {
          if (entry instanceof core.ActionDialogue) entry.send(player);
          else if (entry instanceof core.NpcDialogue) shown.push(entry.getText());
        }
      },
    });
    const { startDialogue } = require("../plugins/npcs/NpcDialogues.plugin");
    const definition = { getName: () => "Historian Aldo", getId: () => 7615 };
    startDialogue({
      core,
      sendMultiChatboxPrompt(_player, title, ...pairs) {
        prompts.push([title, pairs.filter(value => typeof value === "string")]);
        return true;
      },
      emitCustomEvent(name, payload) { events.get(name)?.(payload); },
    }, { player, npcId: 7615, definition }, menu);
    return { prompts, shown };
  }

  assert.deepEqual(open(), { prompts: [], shown: ["Okay, I'll make you the Bone shortbow."] });
  assert.deepEqual(open({ [I.RUNE_MACE]: 1 }), {
    prompts: [["Which bone weapon do you want?", ["Bone mace.", "Bone shortbow."]]], shown: [],
  });
});
