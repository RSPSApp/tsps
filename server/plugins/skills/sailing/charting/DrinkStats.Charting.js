// Sealed crate drink mechanics: OSRS Wiki Sealed crate and each bottle's item page.
// Timed/presentation effects live in DrinkScenes; NPC encounters retain DrinkEffects.
const common = require('./Common.Charting');
const warm = require('../../../minigames/wintertodt/Warmth.Wintertodt');
const HAIRSTYLE_ENUM = 496; // hairstyle DB rows in the active cache
const SOUL_ATTRIBUTE = 'charting:soul-first-bottle';
const RANDOM_HEADS = ['ENSOULED_CHAOS_DRUID_HEAD_2', 'ENSOULED_DOG_HEAD_2', 'ENSOULED_ELF_HEAD_2', 'ENSOULED_GIANT_HEAD_2', 'ENSOULED_HELLHOUND_HEAD_2'];
const IMPLINGS = ['BABY', 'YOUNG', 'GOURMET', 'EARTH', 'ESSENCE', 'ECLECTIC', 'NATURE', 'MAGPIE', 'NINJA', 'DRAGON', 'CRYSTAL'];
function skills(player) { return player.getSkillManager(); }
function skill(name) { return common.core().Skill[name]; }
function base(player, name) { return skills(player).getMaxLevel(skill(name)); }
function current(player, name) { return skills(player).getCurrentLevel(skill(name)); }
function drain(player, name, flat, fraction = 0) {
    const now = current(player, name);
    skills(player).setCurrentLevels(skill(name), Math.max(0, now - flat - Math.floor(now * fraction)));
}
function boost(player, name, amount) {
    skills(player).setCurrentLevels(skill(name), Math.max(current(player, name), base(player, name) + amount));
}
function restorePrayer(player, amount) {
    const cap = Math.max(base(player, 'PRAYER'), current(player, 'PRAYER'));
    skills(player).setCurrentLevels(skill('PRAYER'), Math.min(cap, current(player, 'PRAYER') + amount));
}
function damage(player, amount) {
    const { HitDamage, HitMask } = common.core();
    const n = Math.max(0, Math.floor(amount));
    if (n > 0 && player.getHitpoints() > 0)
        player.getCombat().getHitQueue().addPendingDamage([new HitDamage(n, HitMask.RED)]);
}
function potion(player, name) { common.api().emitCustomEvent('potions:apply-effect', { player, name, applied: false }); }
function healthFraction(player, fraction) { damage(player, base(player, 'HITPOINTS') * fraction); }
function reward(player, itemId, amount = 1) {
    const { Item, ItemOnGroundManager } = common.core();
    const item = new Item(itemId, amount), inventory = player.getInventory();
    if (inventory.getAddableAmount(item) >= amount)
        inventory.add(item, true);
    else
        ItemOnGroundManager.registers(player, item);
}
function item(key) { return common.core().ItemIdentifiers[key]; }
function randomOf(values) { return values[Math.floor(Math.random() * values.length)]; }
function smuggled(player) {
    // Level-scaled beer formula fits the Wiki's reported1-5 range and60/62 ->4/4 example.
    boost(player, 'STRENGTH', Math.min(5, 1 + Math.floor(base(player, 'STRENGTH') * .05)));
    drain(player, 'ATTACK', Math.min(5, 1 + Math.floor(current(player, 'ATTACK') * .05)));
}
function bru(player) {
    drain(player, 'DEFENCE', 2, .2);
    for (const name of ['ATTACK', 'STRENGTH', 'RANGED', 'MAGIC'])
        drain(player, name, 2, .1);
    damage(player, 5);
}
function marrow(player) { boost(player, 'FARMING', 5); drain(player, 'AGILITY', 0, .26); }
function stout(player) { for (const name of ['ATTACK', 'STRENGTH', 'RANGED', 'MAGIC'])
    drain(player, name, 2); }
function slug(player) { drain(player, 'STRENGTH', 0, .2); drain(player, 'MAGIC', 0, .2); }
function dognose(player) { boost(player, 'COOKING', Math.min(3, 1 + Math.floor(base(player, 'COOKING') * .03))); drain(player, 'FARMING', Math.min(3, 1 + Math.floor(current(player, 'FARMING') * .03))); }
function poison(player) { common.core().CombatFactory.poisonEntity(player, 21); }
function kisses(player) { poison(player); common.api().emitCustomEvent('disease:inflict', { player, value: 50 }); }
function venom(player) { common.core().CombatFactory.poisonEntity(player, 6, 2); }
function water(player) { potion(player, 'Superantipoison'); }
function lifeWater(player) {
    player.setHitpoints(Math.max(player.getHitpoints(), base(player, 'HITPOINTS')));
    restorePrayer(player, Math.floor(base(player, 'PRAYER') * .5));
    common.api().emitCustomEvent('disease:cure', { player });
    water(player);
}
function wizard(player) {
    for (const [name, n] of [['MAGIC', 4], ['MINING', 2], ['SMITHING', 2]])
        boost(player, name, n);
    for (const name of ['ATTACK', 'STRENGTH', 'DEFENCE'])
        skills(player).setCurrentLevels(skill(name), 0);
}
function cola(player) {
    player.setHitpoints(Math.max(player.getHitpoints(), base(player, 'HITPOINTS')));
    for (const s of common.core().Skill.values()) {
        if (s === skill('HITPOINTS') || s === skill('PRAYER'))
            continue;
        skills(player).setCurrentLevels(s, Math.max(skills(player).getCurrentLevel(s), skills(player).getMaxLevel(s) + 1));
    }
}
function cocktail(player, cape) {
    if (player.getEquipment().contains(common.core().CacheDefinitions.getObjId(cape)))
        return;
    player.performGraphic(new (common.core().Graphic)(common.core().CacheDefinitions.getSpotanimId('saradomin_lightning')));
    healthFraction(player, 1 / 3);
}
function blackLobster(player) {
    skills(player).setCurrentLevels(skill('FISHING'), 0);
    skills(player).setCurrentLevels(skill('COOKING'), 0);
    reward(player, item('RARE_BLACK_LOBSTER'));
}
function heads(player) { while (player.getInventory().getFreeSlots() > 0)
    reward(player, item(randomOf(RANDOM_HEADS))); }
function impling(player) { reward(player, item(randomOf(IMPLINGS) + '_IMPLING_JAR')); }
function clue(player) {
    const request = { player, tier: 'medium', allowed: null };
    common.api().emitCustomEvent('treasure-trails:can-receive', request);
    if (request.allowed !== true) {
        player.sendMessage('You have a sneaking suspicion that you would have received a medium scroll box.');
        return;
    }
    const award = { player, itemId: item('CLUE_SCROLL_MEDIUM_'), box: false };
    common.api().emitCustomEvent('treasure-trails:clue-item', award);
    reward(player, award.itemId);
}
/**
 * The night the bottle of the endless night skips: whether the player spent it on Miscellania, which then thinks less of
 * them by 24 of 127. In rsprox 948 (rev 235, world 367, tick 9690, after Royal Trouble) approval goes from 32 to 8 with
 * the wake-up lines, and in the same tick climbs back through the days still owed to the kingdom (12, 17, 23, 30, 32).
 * The Wiki has the rest: nothing without Throne of Miscellania, 32 from a value below 24 (its own "citation needed"),
 * and an Ultimate Ironman, who takes nothing from the kingdom, remembers nothing. Ours: they lose nothing either.
 */
function night(player) {
    const throne = { player, key: 'throne_of_miscellania', complete: null }, account = { player, mode: 'none' };
    common.api().emitCustomEvent('quest:is-complete', throne);
    common.api().emitCustomEvent('ironman:mode', account);
    if (throne.complete !== true || account.mode === 'ultimate')
        return false;
    const approval = { player, value: 0 };
    common.api().emitCustomEvent('miscellania:get-approval', approval);
    common.api().emitCustomEvent('miscellania:set-approval', { player, value: approval.value >= 24 ? approval.value - 24 : 32 });
    common.api().emitCustomEvent('miscellania:pay-days', { player });
    return true;
}
function lunarshine(player) {
    const { CacheDefinitions: C, Appearance } = common.core();
    const appearance = player.getAppearance();
    for (const rowId of C.getEnumValues(HAIRSTYLE_ENUM).values()) {
        const row = C.getDbRow(Number(rowId));
        if (!row)
            continue;
        const name = C.getDbColumn(row.tableId, 'name');
        if (row.string(name) !== 'Afro')
            continue;
        const type = appearance.isMale() ? 'player_kit_id_type_a' : 'player_kit_id_type_b';
        appearance.setLook(Appearance.HEAD, row.int(C.getDbColumn(row.tableId, type), -1));
        return;
    }
}
function soul(player, key) {
    const other = key === 'soul_bottle' ? 'soul_juice' : 'soul_bottle';
    const first = player.getAttribute(SOUL_ATTRIBUTE)
        || (common.isCharted(player, common.spotByKey('drink_crate_' + other)) ? other : '');
    const repeat = !!first && first !== key;
    const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, Animation, Graphic, CacheDefinitions: C } = common.core();
    const chain = new DialogueChainBuilder(), death = C.getNpcId('death_office_death');
    let step = 0;
    if (repeat) {
        healthFraction(player, .9);
        player.performAnimation(new Animation(C.getSeqId('vengeance_spell_anim_stalling')));
        player.performGraphicInSlot(1, new Graphic(C.getSpotanimId('quest_lunar_spellbook_vengeance_other_spot_anim')));
        chain.add(new StatementDialogue(step++, 'Something grips you hard on the shoulder. You shiver in agony.'));
        chain.add(new NpcDialogue(step++, death, 'Did you forget our last little chat?', 'Death'));
        chain.add(new PlayerDialogue(step++, "Not at all! This isn't another real soul is it?"));
        chain.add(new StatementDialogue(step++, 'You feel death nod inside your head.'));
        chain.add(new NpcDialogue(step++, death, 'Let me extract this poor soul.', 'Death'));
        chain.add(new StatementDialogue(step++, 'You feel a painful shiver in your spine.'));
        chain.add(new NpcDialogue(step++, death, 'It is done. Consider this pain next time you uncork any bottle. Do not let me have to talk to you a third time.', 'Death'));
        chain.add(new PlayerDialogue(step++, "I'll be more careful, I promise!"));
        chain.add(new NpcDialogue(step++, death, 'Hmph.', 'Death'));
    }
    else {
        player.setAttribute(SOUL_ATTRIBUTE, key);
        chain.add(new StatementDialogue(step++, 'Something taps you on the shoulder. You feel the presence of Death.'));
        chain.add(new NpcDialogue(step++, death, 'What do you think you are doing?', 'Death'));
        chain.add(new PlayerDialogue(step++, "Death? I'm just charting the sea!"));
        chain.add(new NpcDialogue(step++, death, 'How does that involve desecrating souls?', 'Death'));
        chain.add(new PlayerDialogue(step++, 'I was just enjoying a drink!'));
        chain.add(new NpcDialogue(step++, death, 'That was a trapped soul, you fool.', 'Death'));
        chain.add(new PlayerDialogue(step++, 'I thought it was just some sort of marketing nonsense!'));
        chain.add(new NpcDialogue(step++, death, "Well it wasn't. Hold still whilst I extract your unfortunate victim.", 'Death'));
        chain.add(new StatementDialogue(step++, 'You feel a painful shiver in your spine.'));
        chain.add(new NpcDialogue(step++, death, 'It is done. Do not be so careless again, or I shall not be so forgiving.', 'Death'));
        chain.add(new PlayerDialogue(step++, "I'm so sorry!"));
    }
    player.getDialogueManager().startDialogues(chain);
}
function mystery(player) { const id = common.core().CacheDefinitions.getVarbitId('sailing_charting_drink_crate_mystery_cider_effect'); player.getPacketSender().sendVarbit(id, 1); }
const HANDLERS = {
    prying_times: stout, smuggled_rum: smuggled, sorodamin_bru: bru, marrow_wine: marrow, slug_balm: slug,
    spinners_gasp: p => common.core().CombatFactory.poisonEntity(p, 16), kharazi_cooler: p => p.setRunEnergy(0), dognose_draught: dognose,
    ogre_prayer: p => { healthFraction(p, .5); potion(p, 'Prayer potion'); },
    ooglug: p => common.api().emitCustomEvent('potions:apply-stamina', { player: p }), myths_mixer: p => healthFraction(p, .25),
    goldless_ale: p => p.getInventory().deleteNumber(item('COINS'), Math.min(100, p.getInventory().getAmount(item('COINS')))),
    destructors_cocktail: p => cocktail(p, 'soul_cape_red'), creators_cocktail: p => cocktail(p, 'soul_cape_blue'),
    zogres_kiss: kisses, zul_rye: venom, crystal_water: water, fishtongue_tonic: p => boost(p, 'FISHING', 3), underground_milk: p => healthFraction(p, 2 / 3),
    soul_bottle: p => soul(p, 'soul_bottle'), soul_juice: p => soul(p, 'soul_juice'),
    suqah_cola: cola, black_lobster: blackLobster, dwarvern_wizard: wizard,
    weiss_meltwater: p => { if (warm.warmItems(p, common.core()) < 4) {
        p.performGraphic(new (common.core().Graphic)(common.core().CacheDefinitions.getSpotanimId('ice_barrage_impact')));
        healthFraction(p, 1 / 3);
    } }, life_water: lifeWater,
    crystal_vodka: p => healthFraction(p, .2), comp_kvass: clue, lunarshine, drunk_impling: impling, mystery_cider: mystery,
};
function apply(player, spot) { const key = spot.key.replace(/^drink_crate_/, ''); HANDLERS[key]?.(player); }
function attach(api) { common.init(api); api.persistAttribute(SOUL_ATTRIBUTE, ''); }
module.exports = { attach, apply, HANDLERS, heads, night, damage, healthFraction, reward, randomOf, item, base };
