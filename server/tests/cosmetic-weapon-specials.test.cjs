// Run after `yarn build`: node --test tests/cosmetic-weapon-specials.test.cjs
// A weapon with an ornament kit, a dye or a paint fights as its plain weapon does (Wiki, Ornament kit: cosmetic only).
// Every worn form in plugins/items/data/ornament-kits.json is compared with its plain item. The borrowed specials
// and the directly registered battleaxe also get real clicks on the special attack button.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { kits } = require("../plugins/items/data/ornament-kits.json");
const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");
const { EquipmentSounds } = require("../dist/game/definition/EquipmentSounds");
const { Autocasting } = require("../dist/game/content/combat/magic/Autocasting");

const TILE = [3222, 3230];
const WILDERNESS = [3160, 3544];
const COMBAT_TAB = 593;
const SPECIAL_BUTTON = 41;
let core, I;
before(async () => { ({ core } = await World.start([TILE, WILDERNESS])); I = core.ItemIdentifiers; });
after(() => World.stop());

/** Each worn cosmetic form with its plain item. */
const forms = () => kits.flatMap(({ base, result, worn }) => [result, worn].filter((id) => id > 0).map((id) => [id, base]))
  .filter(([id]) => core.CacheDefinitions.getItem(id)?.wearPos >= 0);
const isWeapon = (id) => core.CacheDefinitions.getItem(id)?.wearPos === core.Equipment.WEAPON_SLOT;
const label = (id) => `${core.ItemDefinition.forId(id).getName()} (${id})`;
const keyOf = (table, value) => Object.keys(table).find((key) => table[key] === value) ?? null;

/** What wearing an item and fighting with it asks for, by the item's id. */
function behaviour(id) {
  const item = core.ItemDefinition.forId(id);
  const special = core.CombatSpecial.getForWeaponId(id);
  const profile = core.ItemAliases.lookup(WeaponProfiles.byItem, id);
  const ranged = isWeapon(id) ? core.RangedWeapon.forItem(id) : null;
  return {
    special: special?.getId() ?? null,
    cost: special?.getDrainAmountForWeaponId(id) ?? null,
    speed: item.getAttackSpeed(),
    range: item.getAttackRange(),
    profile: profile ? JSON.stringify({ ...profile, itemIds: undefined }) : null,
    ranged: ranged ? keyOf(core.RangedWeapon, ranged) : null,
    selfAmmo: isWeapon(id) && core.RangedWeapon.getSelfAmmo(id) !== undefined,
    autocast: isWeapon(id) ? ["NORMAL", "ANCIENT"].map((book) => Autocasting.selectorList(core.MagicSpellbook[book], id)).join() : null,
    type: isWeapon(id) ? item.getWeaponInterface()?.getName?.() ?? null : null,
    twoHanded: item.isDoubleHanded(),
    bonuses: Array.from({ length: 14 }, (_, index) => item.getBonuses()?.[index] ?? 0).join(),
    levels: (item.getRequirements() ?? []).join(),
    combatLevel: item.getCombatRequirement(),
    sound: EquipmentSounds.soundIdFor(item),
    block: item.getBlockAnim(),
    stance: [item.getStandAnim(), item.getWalkAnim(), item.getRunAnim()].join(),
    swing: ["stab", "slash", "crush"].map((type) => item.getAttackAnim(type)).join(),
  };
}

/** The differences the game itself has: form -> what differs. */
const OWN = {
  "Dragon kiteshield (g)": ["bonuses"], // Wiki: Ranged attack -2, the plain one's is -3
  "Rune crossbow (or)": ["stance"], // human_xbows_league03_*
  "Heavy ballista (or)": ["stance"], // ballista02_ready
  "Blazing blowpipe": ["swing"], // snakeboss_blowpipe_attack_ornament, seen in a live recording
};
/** Not looked into here: the gilded skirt's stance has no effect while a weapon or nothing is held. */
const NOT_FOUGHT_WITH = { "Dragon plateskirt (g)": ["stance"] };

test("every cosmetic form behaves as its plain item", () => {
  const wrong = [];
  for (const [id, base] of forms()) {
    const plain = behaviour(base), form = behaviour(id);
    const name = core.ItemDefinition.forId(id).getName();
    const differs = Object.keys(plain).filter((key) => plain[key] !== form[key]);
    const expected = OWN[name] ?? NOT_FOUGHT_WITH[name] ?? [];
    for (const key of differs) if (!expected.includes(key)) wrong.push(`${label(id)}: ${key} ${form[key]}, ${label(base)}: ${plain[key]}`);
    for (const key of expected) if (!differs.includes(key)) wrong.push(`${label(id)}: ${key} no longer differs`);
  }
  assert.deepEqual(wrong, []);
});

/** The forms whose special comes from their plain weapon. */
const BORROWED = () => forms().filter(([id]) => isWeapon(id) && core.CombatSpecial.getForWeaponId(id)
  && !core.CombatSpecial.all().some((special) => special.getIdentifiers().includes(id)));

test("only the cosmetic forms get a special from their plain weapon, and nothing else changes", () => {
  const known = new Map(forms());
  const own = new Set(core.CombatSpecial.all().flatMap((special) => special.getIdentifiers()));
  const others = [], stale = [];
  for (const [id, gameval] of core.CacheDefinitions.getObjNames()) {
    if (own.has(id) || !core.CombatSpecial.getForWeaponId(id)) continue;
    // Last Man Standing's own copies were aliases before.
    if (!known.has(id) && !/^(br|fake)_/.test(gameval)) others.push(gameval);
  }
  for (const [id, base] of forms()) if (isWeapon(id) && core.ItemAliases.baseOf(id) !== base) stale.push(label(id));
  assert.deepEqual(others, []);
  assert.deepEqual(stale, []);
  // One step only: an item an alias stands in for is never an alias itself.
  assert.deepEqual(forms().filter(([, base]) => core.ItemAliases.baseOf(base) !== null).map(([id]) => label(id)), []);
  const rampage = core.CombatSpecial.getForWeaponId(I.DRAGON_BATTLEAXE_CR_);
  assert.equal(rampage?.getId(), "dragon_battleaxe");
  assert.ok(rampage.getIdentifiers().includes(I.DRAGON_BATTLEAXE_CR_), "Rampage registers the cosmetic battleaxe directly");
  const names = BORROWED().map(([id]) => core.ItemDefinition.forId(id).getName());
  for (const name of ["Armadyl godsword (or)", "Bandos godsword (or)", "Saradomin godsword (or)", "Zamorak godsword (or)",
    "Volcanic abyssal whip", "Frozen abyssal whip", "Abyssal whip (or)", "Dragon 2h sword (cr)",
    "Dragon crossbow (cr)", "Dragon mace (cr)", "Dragon scimitar (cr)", "Dinh's blazing bulwark"]) assert.ok(names.includes(name), name);
});

/** Wields the weapon, clicks the special attack button and attacks: what is seen and spent. */
async function fight(t, weaponId, target, tile, attack) {
  const it = World.player(t, tile);
  World.wear(it, weaponId);
  if (core.RangedWeapon.forItem(weaponId)) World.wear(it, "DRAGONSTONE_BOLTS_E_");
  World.tick(2);
  it.setSpecialPercentage(100);
  const seen = { animations: new Set(), graphics: new Set() };
  for (const [name, into] of [["performAnimation", seen.animations], ["performGraphic", seen.graphics]]) {
    const real = it[name].bind(it);
    it[name] = (shown, ...rest) => { into.add(shown?.getId?.()); return real(shown, ...rest); };
  }
  await World.click(it, COMBAT_TAB, SPECIAL_BUTTON, 65535);
  World.tick(1);
  const armed = it.isSpecialActivated();
  const energy = it.getSpecialPercentage();
  await attack(it, target());
  World.tick(6);
  return { armed, before: energy, left: it.getSpecialPercentage(), animations: [...seen.animations], graphics: [...seen.graphics].filter((id) => id > 0) };
}

/** The ornamented godswords' own animations (cache ags/bgs/sgs/zgs_special_ornate_player). */
const ORNATE = { 7638: 7639, 7640: 7641, 7642: 7643, 7644: 7645 };

test("the special attack button works for every one of them, on an NPC", async (t) => {
  // A giant of its own for each fight: one that is still fighting the last player is taken.
  const giant = (at) => () => {
    const npc = core.NPC.create(core.NpcIdentifiers.HILL_GIANT, new core.Location(...at));
    npc.getMovementCoordinator().setRadius(0);
    npc.setHitpoints(5000);
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
    return npc;
  };
  const attack = (it, on) => World.send(it, { type: "npc_option", index: on.getIndex(), clickType: 2 });
  for (const [id, base] of [...BORROWED(), [I.DRAGON_BATTLEAXE_CR_, I.DRAGON_BATTLEAXE]]) {
    const plain = await fight(t, base, giant(TILE), [TILE[0] - 1, TILE[1]], attack);
    const form = await fight(t, id, giant(TILE), [TILE[0] - 1, TILE[1]], attack);
    const cost = core.CombatSpecial.getForWeaponId(base).getDrainAmountForWeaponId(base);
    const instant = core.CombatSpecial.getForWeaponId(base).getTraits()?.skipAttack === true;
    assert.equal(form.armed, !instant, `${label(id)}: the button`);
    assert.ok(form.left <= 100 - cost + 10 && form.left < 100, `${label(id)}: spends ${cost}, ${form.left} left`);
    assert.equal(form.left, plain.left, `${label(id)}: the energy ${label(base)} leaves`);
    assert.deepEqual(form.graphics, plain.graphics, `${label(id)}: graphics`);
    assert.deepEqual(form.animations.filter((a) => Object.values(ORNATE).includes(a)),
      plain.animations.map((a) => ORNATE[a]).filter(Boolean), `${label(id)}: the ornamented sword's own animation`);
    if (!plain.animations.some((a) => ORNATE[a])) assert.deepEqual(form.animations, plain.animations, `${label(id)}: animations`);
    else assert.ok(!form.animations.some((a) => ORNATE[a]), `${label(id)}: the plain sword isn't shown`);
  }
});

test("an ornamented godsword's special works on a player in the Wilderness", async (t) => {
  const victim = World.player(t, [WILDERNESS[0] + 1, WILDERNESS[1]]);
  const seen = await fight(t, I.ARMADYL_GODSWORD_OR_, () => victim, WILDERNESS,
    (it, on) => World.send(it, { type: "player_option", index: on.getIndex(), option: 1 }));
  assert.equal(seen.armed, true);
  assert.ok(seen.left <= 60, `${seen.left} left`);
  assert.ok(seen.animations.includes(7645));
});

test("a special sees the weapon in hand as itself when it names it, and as the item it stands for when not", async (t) => {
  const it = World.player(t, TILE);
  const seenAs = (id) => {
    it.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
    return core.CombatSpecial.weaponIdFor(it);
  };
  const named = new Set(core.CombatSpecial.all().flatMap((special) => special.getIdentifiers()));
  // The cosmetic forms, and the copies a minigame lends (Last Man Standing).
  const copies = [...core.CacheDefinitions.getObjNames()].filter(([, gameval]) => /^(br|fake)_/.test(gameval)).map(([id]) => id);
  const aliases = [...forms().map(([id]) => id), ...copies].filter((id) => isWeapon(id) && core.ItemAliases.baseOf(id) !== null);
  assert.ok(aliases.filter((id) => named.has(id)).length > 20 && aliases.filter((id) => !named.has(id)).length > 20);
  const wrong = aliases.filter((id) => seenAs(id) !== (named.has(id) ? id : core.ItemAliases.baseOf(id)));
  assert.deepEqual(wrong.map(label), []);
});

test("the forms with a special attack look of their own show it", async (t) => {
  const it = World.player(t, TILE);
  const shown = [];
  for (const name of ["performAnimation", "performGraphic"]) it[name] = (what) => shown.push(what.getId());
  const looks = [
    [I.SOULREAPER_AXE_O_, 4008, I.SOULREAPER_AXE, 2430],
    [I.DRAGON_PICKAXE_3, 334, I.DRAGON_PICKAXE, 7138],
    [I.DRAGON_PICKAXE_OR__3, 11821, I.DRAGON_PICKAXE, 7138],
  ];
  for (const [form, own, plain, theirs] of looks) {
    for (const [id, look, not] of [[form, own, theirs], [plain, theirs, own]]) {
      World.wear(it, id);
      shown.length = 0;
      core.CombatSpecial.getForWeaponId(id).getCombatMethod().start(it, it);
      assert.deepEqual([shown.includes(look), shown.includes(not)], [true, false], `${label(id)}: ${shown}`);
    }
  }
});
