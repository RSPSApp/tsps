import { Mobile } from "../../../entity/impl/Mobile";
import { Player } from "../../../entity/impl/player/Player";
import { Item } from "../../../model/Item";
import { MagicSpellbook } from "../../../model/MagicSpellbook";
import { Skill } from "../../../model/Skill";
import { GameConstants } from "../../../GameConstants";
import { World } from "../../../World";
import { PluginManager } from "../../../../plugins/PluginManager";

/** Runtime-only, per-paid-cast plugin snapshots; never shared with later casts or saves. */
export interface SpellCastContext {
    readonly spell: Spell;
    readonly tick: number;
    readonly data: Map<string, unknown>;
}

export abstract class Spell {
    /**
     * Spellbook Swap (Wiki): one spell from the other book, then back to Lunar. Every cast that pays (or is spared) its
     * runes ends it: combat and utility spells here, alchemy and Telekinetic Grab in MagicOnItemPacketListener.
     */
    public static endSpellbookSwap(player: any): void {
        if (player?.getAttribute?.("lunar:spellbook-swap")) {
            player.setAttribute("lunar:spellbook-swap", null);
            MagicSpellbook.changeSpellbook(player, MagicSpellbook.LUNAR, true);
        }
    }

    private static readonly castContexts = new WeakMap<Mobile, SpellCastContext>();
    private static readonly calculationContexts = new WeakMap<Mobile, SpellCastContext>();
    public static getCastContext(caster: Mobile, spell: Spell | null): SpellCastContext | null {
        const context = Spell.castContexts.get(caster);
        return context && context.spell === spell && context.tick === World.getProcessCycle() ? context : null;
    }
    /** Explicit synchronous roll scope keeps paid-cast snapshots out of later previews. */
    public static withCastContext<T>(caster: Mobile, context: SpellCastContext | null, action: () => T): T {
        const previous = Spell.calculationContexts.get(caster);
        if (context) Spell.calculationContexts.set(caster, context);
        else Spell.calculationContexts.delete(caster);
        try { return action(); }
        finally {
            if (previous) Spell.calculationContexts.set(caster, previous);
            else Spell.calculationContexts.delete(caster);
        }
    }
    public static getCalculationContext(caster: Mobile, spell: Spell | null): SpellCastContext | null {
        const context = Spell.calculationContexts.get(caster);
        return context && context.spell === spell ? context : null;
    }
    private static readonly NEXT_CAST_AT = "magic:next-cast-at";
    private static readonly CAST_DELAY_TICKS = 1;

    abstract spellId(): number;
    abstract levelRequired(): number;
    abstract itemsRequired(player: Player): Item[];
    abstract equipmentRequired(player: Player): Item[];
    abstract startCast(cast: Mobile, castOn: Mobile): void
    abstract baseExperience();

    /**
     * Whether the spell accepts this target. Combat spells override it; utility spells (Telekinetic
     * Grab on the Theatre's guardian) cast on scripted NPCs by default.
     */
    public canCastOnTarget(cast: Mobile, target: Mobile): boolean {
        return true;
    }

    /** The line for a cast without the required equipment; the god spells name their own staves. */
    public missingEquipmentMessage(player: Player): string {
        return "You do not have the required equipment to cast this spell.";
    }

    /** The sound played on an accepted scripted cast; combat spells override it. */
    public castSound(): any {
        return null;
    }

    /** Members-only on the standard spellbook; free-to-play worlds disable it (other books are all members). */
    public members = false;

    public isMembers(): boolean {
        return this.members;
    }

    public getSpellbook(): MagicSpellbook {
        return MagicSpellbook.NORMAL;
    }

    /** Extra per-spell cooldowns, for the casting player (content may shorten one per player). */
    protected getCastCooldown(_player?: Player): { attribute: string, duration: number } | null {
        return null;
    }

    /** Direct-damage spells share a one-tick cast gate; utility spells do not. */
    protected usesSharedCastDelay(): boolean {
        return false;
    }

    public itemsToConsume(player: Player, items = this.itemsRequired(player)): Item[] {
        if (!Array.isArray(items) || PluginManager.emitSpellRuneBypass(
            player, this.getSpellbook(), this.spellId()
        ) === true) {
            return [];
        }
        // `covered`: the runes a staff or tome supplies (the per-rune bypass), which the cast never spends.
        const paid: Item[] = [];
        const covered: Item[] = [];
        for (const item of items) {
            if (item == null) continue;
            const bypassed = PluginManager.emitSpellRuneBypass(player, this.getSpellbook(), this.spellId(), item.id) === true;
            (bypassed ? covered : paid).push(item);
        }
        const cost = { player, spell: this, items: paid, covered };
        PluginManager.emitCustomEvent("magic:spell-cost", cost);
        return cost.items;
    }

    /**
     * The refusal for a cast short of `shortfall` (rsprox captures, regular worlds: "You do not have enough Law Runes to
     * cast this spell.", "...Cosmic Runes...", "...bananas..."): the first item no rune source covers, a rune by its
     * name in title case and plural, anything else in lower case and plural. "First" is in `order`, the cache spell's
     * own rune list when given (live names Fire Surge's wrath runes, rsprox 226/01696, Water Blast's death runes,
     * 227/01710), with anything it doesn't list (the Ape Atoll banana) last.
     */
    public static missingItemsMessage(player: Player, shortfall: Item[], order: number[] | null = null): string {
        const rank = (item: Item) => {
            const at = order ? order.indexOf(item.getId()) : -1;
            return at >= 0 ? at : Number.MAX_SAFE_INTEGER;
        };
        const sorted = order ? [...shortfall].sort((a, b) => rank(a) - rank(b)) : shortfall;
        const first = sorted.find((item) => !PluginManager.checkSpellRuneSource(player, [item])) ?? sorted[0];
        const name = first ? String(first.getDefinition?.()?.getName?.() ?? "") : "";
        if (!name) return "You do not have the required items to cast this spell.";
        const plural = /rune$/i.test(name) ? name.replace(/\b\w/g, (letter) => letter.toUpperCase()) + "s" : name.toLowerCase() + "s";
        return `You do not have enough ${plural} to cast this spell.`;
    }

    private cachedRuneOrder?: number[] | null;

    /**
     * The rune ids in the order the cache's spell obj lists them (params 365/367/369/371), or null when the cache has
     * no such spell. Found by the spell's obj id, its widget, or (for spells keyed by an old button id, Wind Strike's
     * 1152) the cache spells of this spell's level whose runes are all among this spell's: the fullest, if they agree.
     */
    public cacheRuneOrder(): number[] | null {
        if (this.cachedRuneOrder !== undefined) return this.cachedRuneOrder;
        const { CacheDefinitions } = require("../../../cache/CacheDefinitions");
        const id = this.spellId();
        const { ItemDefinition } = require("../../../definition/ItemDefinition");
        // The cache's own list, runes only: its staff requirements (god, Iban and Slayer staves) are no part of the order.
        const runesOf = (spellName: string): number[] => (CacheDefinitions.getSpellRequirements(spellName)?.runes ?? [])
            .map((rune: { id: number }) => rune.id)
            .filter((runeId: number) => /rune$/i.test(String(ItemDefinition.forId(runeId)?.getName?.() ?? "")));
        const name: string | undefined = CacheDefinitions.getSpellName(-1, id) ?? CacheDefinitions.getSpellName(id, -1);
        if (name) {
            const order = runesOf(name);
            return this.cachedRuneOrder = order.length ? order : null;
        }
        let listed: Item[] = [];
        try { listed = this.itemsRequired(null as any) ?? []; } catch { listed = []; }
        const own = new Set(listed.filter(Boolean).map((item: Item) => item.getId()));
        const candidates = (CacheDefinitions.getSpellNames() as string[])
            .filter((candidate) => CacheDefinitions.getSpellRequirements(candidate)?.level === this.levelRequired())
            .map((candidate) => runesOf(candidate))
            // Every rune the cache lists is this spell's (the cache may list fewer: Smoke Rush's obj has no fire rune).
            .filter((order) => order.length > 0 && order.every((runeId) => own.has(runeId)));
        // Ties (Fire Bolt and Ghostly Grasp at 35, Shadow Burst and Lesser Corruption at 64): the fullest lists, used when
        // they agree.
        const most = Math.max(0, ...candidates.map((order) => order.length));
        const fullest = candidates.filter((order) => order.length === most);
        const agree = fullest.length > 0 && fullest.every((order) => order.join(",") === fullest[0].join(","));
        return this.cachedRuneOrder = agree ? fullest[0] : null;
    }

    /** The part of `items` the inventory cannot fully supply, aggregated per item. */
    public static inventoryShortfall(player: Player, items: Item[]): Item[] {
        const required = new Map<number, number>();
        for (const item of items) {
            if (item == null) {
                continue;
            }
            required.set(item.id, (required.get(item.id) ?? 0) + item.getAmount());
        }
        const missing: Item[] = [];
        for (const [id, amount] of required) {
            const short = amount - player.getInventory().getAmount(id);
            if (short > 0) {
                missing.push(new Item(id, short));
            }
        }
        return missing;
    }

    /** World and area restrictions can supply their own refusal. */
    public refuseIfDisabled(player: Player): boolean {
        if (PluginManager.emitSpellDisabled(player, this.getSpellbook(), this.spellId(), this) !== true) return false;
        player.getCombat().setCastSpell(null);
        player.getCombat().reset();
        return true;
    }

    canCast(player: Player, del: boolean, target?: Mobile): boolean {
        if (player.getSkillManager().getCurrentLevel(Skill.MAGIC) < this.levelRequired()) {
            player.sendMessage(`You need a Magic level of ${this.levelRequired()} to cast this spell.`);
            player.getCombat().reset();
            return false;
        }

        if (this.refuseIfDisabled(player)) return false;

        if (player.getSpellbook() !== this.getSpellbook()) {
            const { Autocasting } = require("./Autocasting");
            Autocasting.setAutocast(player, null);
            player.getCombat().setCastSpell(null);
            player.getCombat().reset();
            return false;
        }

        const items = this.itemsRequired(player);
        let itemsToConsume: Item[] = [];
        let runeShortfall: Item[] = [];
        if (Array.isArray(items) && items.length > 0) {
            itemsToConsume = this.itemsToConsume(player, items);
            runeShortfall = Spell.inventoryShortfall(player, itemsToConsume);

            // A rune source (rune pouch) may cover what the inventory cannot.
            if (runeShortfall.length > 0 && !PluginManager.checkSpellRuneSource(player, runeShortfall)) {
                player.sendMessage(Spell.missingItemsMessage(player, runeShortfall, this.cacheRuneOrder()));
                player.getCombat().setCastSpell(null);
                player.getCombat().reset();
                return false;
            }

            const equipment = this.equipmentRequired(player);
            if (Array.isArray(equipment) && equipment.length > 0 && !player.getEquipment().containsAllItem(equipment)) {
                player.sendMessage(this.missingEquipmentMessage(player));
                // rsprox_transcripts/235/03344.txt tick 5691: the refused autocast goes off with the line.
                if (player.getCombat().getAutocastSpell() === (this as Spell)) {
                    const { Autocasting } = require("./Autocasting");
                    Autocasting.clearForRefusal(player);
                }
                player.getCombat().setCastSpell(null);
                player.getCombat().reset();
                return false;
            }

        }

        if (!del) {
            return true;
        }

        const now = World.getProcessCycle();
        const cooldown = this.getCastCooldown(player);
        if ((this.usesSharedCastDelay() && Number(player.getAttribute(Spell.NEXT_CAST_AT) ?? 0) > now) ||
            (cooldown != null && Number(player.getAttribute(cooldown.attribute) ?? 0) > now)) {
            return false;
        }

        // Plugins (staff of the dead, Kodai wand) may negate the rune cost of a combat spell.
        const runeSaving = { player, target, offensive: typeof (this as any).maximumHit === "function", saved: false, message: null as string | null };
        PluginManager.emitCustomEvent("magic:rune-saving", runeSaving);
        if (runeSaving.saved) {
            if (runeSaving.message) {
                player.sendMessage(runeSaving.message);
            }
        } else {
            for (const item of itemsToConsume) {
                player.getInventory().deletes(item);
            }
            if (runeShortfall.length > 0) {
                PluginManager.consumeSpellRuneSource(player, runeShortfall);
            }
        }
        // A cast whose runes a weapon saved is still the swap's one spell.
        Spell.endSpellbookSwap(player);

        if (this.usesSharedCastDelay()) {
            player.setAttribute(Spell.NEXT_CAST_AT, now + Spell.CAST_DELAY_TICKS);
        }
        if (cooldown != null) {
            player.setAttribute(
                cooldown.attribute,
                now + Math.ceil(cooldown.duration / GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE)
            );
        }

        const context: SpellCastContext = { spell: this, tick: World.getProcessCycle(), data: new Map() };
        Spell.castContexts.set(player, context);
        PluginManager.emitCustomEvent("magic:cast-committed", { player, spell: this, context, runesSaved: runeSaving.saved });

        return true;
    }

}
