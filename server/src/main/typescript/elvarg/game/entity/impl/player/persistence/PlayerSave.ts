import { PrayerHandler, PrayerData } from "../../../../content/PrayerHandler";
import { AggressionTolerance } from "../../npc/AggressionTolerance";
import { CREATION_MENU_LAST_ITEM_ATTRIBUTE } from "../../../../../net/packet/PacketSender";
import { LOGIN_TOKENS_ATTRIBUTE } from "../../../../../net/login/LoginTokens";
import { normalizeSailingState, type SailingState } from "../../../../content/sailing/SailingState";
import { COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE, FightType } from "../../../../content/combat/FightType";
import { WeaponInterfaces } from "../../../../content/combat/WeaponInterfaces";
import { Equipment } from "../../../../model/container/impl/Equipment";
import { CombatSpells } from "../../../../content/combat/magic/CombatSpells";
import { SkillManager, Skills } from "../../../../content/skill/SkillManager";
import { Skill } from "../../../../model/Skill";
import { Player } from "../Player";
import { Item } from "../../../../model/Item";
import { Location } from "../../../../model/Location";
import { MagicSpellbook } from "../../../../model/MagicSpellbook";
import { SkullType } from "../../../../model/SkullType";
import { Bank } from "../../../../model/container/impl/Bank";
import { DonatorRights } from "../../../../model/rights/DonatorRights";
import { PlayerRights } from "../../../../model/rights/PlayerRights";
import { PlayerRanks } from "../../../../model/rights/PlayerRanks";
import { ItemContainer } from "../../../../model/container/ItemContainer";
import { MAX_STACK_AMOUNT, StackType } from "../../../../model/container/StackType";
import { Inventory } from "../../../../model/container/impl/Inventory";
import { Appearance } from "../../../../model/Appearance";
import { CacheDefinitions } from "../../../../cache/CacheDefinitions";

export class PlayerSave {
    /** Save fields that are player attributes now; an older save's value is read once on load. */
    private static readonly LEGACY_FIELD_ATTRIBUTES: Readonly<Record<string, string>> = {
        title: "loyalty:title",
        xpLocked: "skills:xp-locked",
        targetTeleportUnlocked: "bounty-hunter:target-teleport-unlocked",
        preserveUnlocked: "prayer:preserve-unlocked",
        rigourUnlocked: "prayer:rigour-unlocked",
        auguryUnlocked: "prayer:augury-unlocked",
        recoilDamage: "ring-of-recoil:damage",
        crystalBowShotsInStage: "crystal-bow:shots-in-stage",
        crystalBowTrackedStageItemId: "crystal-bow:tracked-item",
        totalKills: "killstreaks:total-kills",
        killstreak: "killstreaks:streak",
        highestKillstreak: "killstreaks:highest-streak",
        deaths: "killstreaks:deaths",
        recentKills: "killstreaks:recent-kills",
        points: "shop:points",
        pcPoints: "pest-control:points",
        pouches: "runecrafting:pouches",
        bankNoteWithdrawal: Player.BANK_NOTE_WITHDRAWAL_ATTRIBUTE,
        bankInsertMode: Player.BANK_INSERT_MODE_ATTRIBUTE,
        bankQuantityMode: Player.BANK_QUANTITY_MODE_ATTRIBUTE,
        bankCustomQuantity: Player.BANK_CUSTOM_QUANTITY_ATTRIBUTE,
        bankPlaceholders: Player.BANK_PLACEHOLDERS_ATTRIBUTE,
    };
    /**
     * Movement privileges borrowed for one crossing are live state, not account state. A save
     * taken mid-crossing must not bring free walking back at login (and an old save that has it
     * is cleaned on load).
     */
    private static readonly TRANSIENT_FLAGS = new Set(["movement:ignore-clipping"]);
    /** Items of an open window that the saved inventory had no room for: [{ id, amount, meta }], or null. */
    public static readonly WINDOW_ITEMS_ATTRIBUTE = Player.WINDOW_ITEMS_ATTRIBUTE;

    /** Core state kept as attributes: logging out doesn't reset aggression tolerance (Wiki). */
    private static readonly persistentAttributeKeys = new Set<string>([
        ...Object.values(PlayerSave.LEGACY_FIELD_ATTRIBUTES),
        AggressionTolerance.ATTRIBUTE,
        CREATION_MENU_LAST_ITEM_ATTRIBUTE,
        LOGIN_TOKENS_ATTRIBUTE,
        Player.STAT_RESTORE_LEFT_ATTRIBUTE,
        COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE,
        // Known before the first load: the login after a crash is what gives these items back.
        PlayerSave.WINDOW_ITEMS_ATTRIBUTE,
    ]);

    /** JSON of each attribute's default: a value equal to it isn't saved, and a save without the key loads it. */
    private static readonly attributeDefaults = new Map<string, string>([
        ["ring-of-recoil:damage", "0"],
        [LOGIN_TOKENS_ATTRIBUTE, "[]"],
        [Player.STAT_RESTORE_LEFT_ATTRIBUTE, String(Player.STAT_RESTORE_TICKS)],
        [COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE, "{}"],
        [PlayerSave.WINDOW_ITEMS_ATTRIBUTE, "null"],
    ]);

    /** Attributes that hold only where the player stands (`boundToPlace`): the mark of being in a room or a scene. */
    private static readonly placeBoundKeys = new Set<string>();
    /** How far from where it was saved such a mark still holds: about the length of a room. */
    private static readonly PLACE_RANGE = 32;
    /** The plugin that registered each attribute, for the log. */
    private static readonly attributeOwners = new Map<string, string>();
    /** The attributes already logged as not wholly storable, per player: every save would repeat it. */
    private static readonly reportedAttributes = new WeakMap<Player, Set<string>>();

    public static persistAttribute(key: string, defaultValue?: unknown, options: { boundToPlace?: boolean } = {}, owner?: string): void {
        if (typeof key !== "string" || !key.trim() || key !== key.trim()) {
            throw new Error("Persistent attribute keys must be non-empty strings without surrounding whitespace");
        }
        PlayerSave.persistentAttributeKeys.add(key);
        if (defaultValue !== undefined) {
            PlayerSave.attributeDefaults.set(key, JSON.stringify(PlayerSave.cloneAttribute(key, defaultValue)));
        }
        if (options.boundToPlace) PlayerSave.placeBoundKeys.add(key);
        if (owner) PlayerSave.attributeOwners.set(key, owner);
    }

    /** Saved attributes nothing on this world registers, as the player's save held them: fromPlayer writes them back. */
    private static readonly unusedAttributes = new WeakMap<Player, Record<string, unknown>>();
    /** Where each of those was saved (`attributePlaces`), for the ones that hold only there. */
    private static readonly unusedPlaces = new WeakMap<Player, Record<string, number[]>>();
    /** Attributes bound to a place that the player's save had, but not for where the player is now. */
    private static readonly displacedAttributes = new WeakMap<Player, Record<string, unknown>>();

    /**
     * What the save held for a `boundToPlace` attribute when the player loaded somewhere else than it was saved:
     * the attribute itself starts at its default. Undefined otherwise.
     */
    public static displacedAttribute(player: Player, key: string): unknown {
        return PlayerSave.displacedAttributes.get(player)?.[key];
    }

    /** Whether the saved attribute `key` still holds where this save stands; one saved without a place does. */
    private holdsHere(key: string): boolean {
        const place = PlayerSave.placeBoundKeys.has(key) ? this.attributePlaces?.[key] : undefined;
        if (!Array.isArray(place) || !this.position) return true;
        const [x, y, z] = place;
        return this.position.getZ() === z
            && Math.abs(this.position.getX() - x) <= PlayerSave.PLACE_RANGE
            && Math.abs(this.position.getY() - y) <= PlayerSave.PLACE_RANGE;
    }

    /** Plugins' skills ({@link Skill.register}) by manifest alias. Keep absent owners and unowned legacy keys untouched. */
    private static readonly PLUGIN_SKILLS_ATTRIBUTE = "skills:plugin-skills";

    /** The saved skills with those of plugins in the places they have now. */
    private withPluginSkills(): Skills {
        const saved = (this.attributes?.[PlayerSave.PLUGIN_SKILLS_ATTRIBUTE] ?? {}) as Record<string, any>;
        const { level, maxLevel, experience } = this.skills;
        for (const [skill, { saveKey: key }] of Skill.registered()) {
            const index = skill.getIndex(), xp = Number(saved[key]?.xp) || 0, max = Number(saved[key]?.max) || 1;
            level[index] = Number(saved[key]?.level ?? max) || 0;
            maxLevel[index] = max;
            experience[index] = xp;
        }
        return this.skills;
    }

    /** The highest level of every skill of this world, plugins' ones in their places, for who shows a save without a login. Changes nothing. */
    public maxLevels(): number[] {
        const saved = (this.attributes?.[PlayerSave.PLUGIN_SKILLS_ATTRIBUTE] ?? {}) as Record<string, any>;
        const levels = [...this.skills.maxLevel];
        for (const [skill, { saveKey: key }] of Skill.registered()) levels[skill.getIndex()] = Number(saved[key]?.max) || 1;
        return levels;
    }

    /** Takes plugins' skills out of a save's lists; what they are by key, or undefined when there is nothing to save. */
    private static takePluginSkills(player: Player, skills: Skills): Record<string, unknown> | undefined {
        const saved: Record<string, unknown> = { ...PlayerSave.unusedAttributes.get(player)?.[PlayerSave.PLUGIN_SKILLS_ATTRIBUTE] as object };
        for (const [skill, { saveKey: key }] of Skill.registered()) {
            const index = skill.getIndex();
            const row = { level: skills.level[index] ?? 1, max: skills.maxLevel[index] ?? 1, xp: skills.experience[index] ?? 0 };
            if (row.level !== 1 || row.max !== 1 || row.xp !== 0) saved[key] = row;
            else delete saved[key];
        }
        for (const list of [skills.level, skills.maxLevel, skills.experience]) list.length = Math.min(list.length, SkillManager.AMOUNT_OF_SKILLS);
        return Object.keys(saved).length ? saved : undefined;
    }

    /** The unused attributes to save again. One registered since the login is its plugin's once the player has been given it. */
    private static unusedAttributesOf(player: Player): Record<string, unknown> {
        return Object.fromEntries(
            Object.entries(PlayerSave.unusedAttributes.get(player) ?? {})
                .map(([key, value]): [string, unknown] => [PlayerSave.migrateAttributeKey(key), value])
                .filter(([key]) => !PlayerSave.persistentAttributeKeys.has(key) || !player.hasAttribute(key))
                .map(([key, value]): [string, unknown] => [key, PlayerSave.storableAttribute(player, key, value)])
                .filter(([, value]) => value !== undefined)
        );
    }

    /** Every persisted attribute the player doesn't have starts at its default; a new account has no save to load them. */
    public static applyAttributeDefaults(player: Player): void {
        for (const [key, value] of PlayerSave.attributeDefaults) {
            if (player.getAttribute(key) === undefined) player.setAttribute(key, JSON.parse(value));
        }
    }

    private static readonly CAMEL_CASE_ATTRIBUTE_KEY = /([a-z0-9])([A-Z])/g;
    /** Save migration: camelCase attribute keys were renamed to kebab-case. */
    private static migrateAttributeKey(key: string): string {
        if (PlayerSave.persistentAttributeKeys.has(key)) return key;
        const kebab = key.replace(PlayerSave.CAMEL_CASE_ATTRIBUTE_KEY, "$1-$2").toLowerCase();
        return PlayerSave.persistentAttributeKeys.has(kebab) ? kebab : key;
    }

    public attributes: Record<string, unknown> = {};
    /** [x, y, z] the player stood at when each `boundToPlace` attribute in `attributes` was saved. */
    public attributePlaces?: Record<string, number[]>;
    private static cloneAttribute(key: string, value: unknown): unknown {
        return JSON.parse(JSON.stringify(value, (_name, entry) => {
            if (entry === null || typeof entry === "string" || typeof entry === "boolean"
                || (typeof entry === "number" && Number.isFinite(entry))
                || Array.isArray(entry)
                || (typeof entry === "object" && (Object.getPrototypeOf(entry) === Object.prototype
                    || Object.getPrototypeOf(entry) === null))) return entry;
            throw new Error(`Persistent attribute ${key} must contain only JSON-compatible values`);
        }));
    }

    /**
     * A copy of an attribute for the save. A part JSON can't hold never stops the player's save: it is left out (null in
     * a list, and for a number that isn't finite), the rest of the attribute is saved as it is now, and the log names it.
     * An older copy of the attribute is not used instead: it could disagree with the inventory saved beside it. Undefined
     * in an object is left out as JSON always does, unlogged. The result is undefined when nothing of the value can be saved.
     */
    private static storableAttribute(player: Player, key: string, value: unknown): unknown {
        const unstorable: string[] = [];
        const parents: unknown[] = [];
        try {
            const json = JSON.stringify(value, function (this: unknown, name, entry) {
                while (parents.length > 0 && parents[parents.length - 1] !== this) parents.pop();
                if (entry === null || typeof entry === "string" || typeof entry === "boolean"
                    || (typeof entry === "number" && Number.isFinite(entry))) return entry;
                if (entry === undefined && !Array.isArray(this)) return undefined;
                if (typeof entry === "object" && !parents.includes(entry)
                    && (Array.isArray(entry) || Object.getPrototypeOf(entry) === Object.prototype || Object.getPrototypeOf(entry) === null)) {
                    parents.push(entry);
                    return entry;
                }
                const kind = typeof entry === "number" ? String(entry)
                    : typeof entry !== "object" ? typeof entry
                    : parents.includes(entry) ? "a value inside itself" : entry.constructor?.name ?? "object";
                unstorable.push(name === "" && parents.length === 0 ? kind : `${kind} at "${name}"`);
                return typeof entry === "number" && parents.length > 0 ? null : undefined;
            });
            return json === undefined ? undefined : JSON.parse(json);
        } catch (error) {
            unstorable.push(error instanceof Error ? error.message : String(error));
            return undefined;
        } finally {
            if (unstorable.length > 0) PlayerSave.reportUnstorable(player, key, unstorable);
        }
    }

    private static reportUnstorable(player: Player, key: string, parts: string[]): void {
        const reported = PlayerSave.reportedAttributes.get(player) ?? new Set<string>();
        if (reported.has(key)) return;
        PlayerSave.reportedAttributes.set(player, reported.add(key));
        console.error(`[persistence] Attribute "${key}" (${PlayerSave.attributeOwners.get(key) ?? "core"}) of ${player.getUsername()} `
            + `holds what a save can't: ${[...new Set(parts)].slice(0, 5).join(", ")}. The rest of the player is saved.`);
    }

    private static readonly MAX_FRIENDS = 200;
    private static readonly MAX_IGNORES = 100;
    private static readonly DEFAULT_MALE_APPEARANCE = [0, 3, 18, 26, 34, 38, 42, 14, 2, 14, 5, 4, 0];
    private static readonly DEFAULT_FEMALE_APPEARANCE = [1, 48, 57, 65, 68, 77, 80, -1, 2, 14, 5, 4, 0];
    private static readonly MALE_LOOK_RANGES: Array<[number, number]> = [
        [0, 8],   // head
        [10, 17], // beard
        [18, 25], // chest
        [26, 31], // arms
        [33, 34], // hands
        [36, 40], // legs
        [42, 43], // feet
    ];
    private static readonly FEMALE_LOOK_RANGES: Array<[number, number]> = [
        [45, 54], // head
        [-1, -1], // no jaw kit; cache-valid styles are preserved separately
        [56, 60], // chest
        [61, 65], // arms
        [67, 68], // hands
        [70, 77], // legs
        [79, 80], // feet
    ];
    /**
     * Valid color index ranges per palette, derived from the real OSRS client
     * palettes (see client/rs/config/player/PlayerDesignColors.ts
     * PLAYER_BODY_RECOLOR_TO_1 lengths: 30/29/29/6/14). Skin keeps all 14,
     * the unlockable green/black/white/blue/purple/red included, since the
     * designer offers them all. Clamping these to
     * narrower ranges silently rewrote players' shirt/pants colors on save,
     * so they came back wrong after relogging.
     */
    private static readonly COLOR_RANGES: Array<[number, number]> = [
        [0, 29], // hair
        [0, 28], // torso
        [0, 28], // legs
        [0, 5],  // feet
        [0, 13], // skin
    ];
    /** The name as the player first typed it, capitals included; later logins keep it. */
    private displayName: string;
    private creationDate: number;
    private passwordHashWithSalt: string;
    private isDiscordLogin: boolean;
    private cachedDiscordAccessToken: string;
    private rights;
    private rankId: number;
    private donatorRights;
    private position: Location;
    private spellBook;
    private fightType;
    private autocastSpellId: number;
    /** The variant the spell was set with: the shield button casts defensively, for Defence XP. */
    private autocastDefensive: boolean;
    private autoRetaliate: boolean;
    private audioSettings: Record<number, number>;
    private hasVengeance: boolean;
    private lastVengeanceTimer: number;
    private specPercentage: number;
    private poisonDamage: number;
    /** Whether poisonDamage represents an active venom (vs. ordinary poison) affliction. */
    private venomed: boolean;
    private lastVenomDamage?: number;
    private poisonImmunityTimer: number;
    private poisonClock?: import("../../../../content/combat/PoisonClock").PoisonClockState;
    private fireImmunityTimer: number;
    private teleblockTimer: number;
    private skullTimer: number;
    private skullType;
    private running: boolean;
    /** Percent (0-100, fractional since run energy moved to units); old integer saves load as-is. */
    private runEnergy: number;
    private inventory: Item[];
    private equipment: Item[];
    private appearance: number[];
    private skills: Skills;
    private quickPrayers: PrayerData[];
    private friends: string[];
    private ignores: string[];
    private friendRanks: Record<string, number>;
    private friendsChatChannelName: string;
    private friendsChatLastOwner: string;
    private friendsChatEntryRank: number;
    private friendsChatTalkRank: number;
    private friendsChatKickRank: number;
    private banks: Map<number, Item[]>;
    private flags: string[];
    public sailing?: SailingState;

    /**
     * Set on a save that only vouches for its account: its name, password, rights and remembered
     * logins. Its character is made at the next login, as a new one (a Hardcore World's Reset), so
     * the account never goes without a save that holds its credentials.
     */
    private unmade?: boolean;

    public isUnmade(): boolean {
        return this.unmade === true;
    }

    /**
     * Empties this save down to its account: the inventory, worn items, bank and levels go (back
     * to a new character's, so a character list shows no old life), and every attribute but the
     * remembered logins. The fields a save must have stay in shape (the SQLite
     * writer validates them); a login ignores them for an unmade save.
     */
    public unmake(): void {
        this.unmade = true;
        const tokens = this.attributes?.[LOGIN_TOKENS_ATTRIBUTE];
        this.attributes = tokens === undefined ? {} : { [LOGIN_TOKENS_ATTRIBUTE]: tokens };
        this.attributePlaces = undefined;
        this.inventory = (this.inventory ?? []).map(() => new Item(-1, 0));
        this.equipment = (this.equipment ?? []).map(() => new Item(-1, 0));
        this.banks = new Map();
        const skills = new Skills();
        skills.level = [...skills.maxLevel];
        this.skills = skills;
    }

    public getDisplayName(): string {
        return this.displayName;
    }
    public getPasswordHashWithSalt(): string {
        return this.passwordHashWithSalt;
    }
    public setPasswordHashWithSalt(passwordHashWithSalt: string): void {
        this.passwordHashWithSalt = passwordHashWithSalt;
    }
    public getRights(): PlayerRights {
        return this.rankId === undefined ? this.rights : PlayerRanks.rights(this.rankId);
    }
    public getRankId(): number {
        return PlayerRanks.resolve(this.rankId === undefined ? this.rights?.getId?.() ?? this.rights?.id ?? 0 : this.rankId).id;
    }
    public setRankId(rankId: number): void {
        this.rankId = PlayerRanks.resolve(rankId).id;
        this.rights = PlayerRanks.rights(this.rankId);
    }
    public setRights(rights: PlayerRights): void {
        this.rankId = undefined;
        this.rights = rights;
    }
    public getDonatorRights(): DonatorRights {
        return this.donatorRights;
    }
    public setDonatorRights(donatorRights: DonatorRights): void {
        this.donatorRights = donatorRights;
    }

    public getPosition(): Location {
        return this.position;
    }

    public setPosition(position: Location): void {
        this.position = position;
    }

    public getSpellBook(): MagicSpellbook {
        return this.spellBook;
    }

    public setSpellBook(spellBook: MagicSpellbook): void {
        this.spellBook = spellBook;
    }

    /** The player may have equipped other gear while a plugin was unavailable. */
    static canRestoreEquipment(equipment: { id: number }[], slot: number, id: number): boolean {
        const definition = new Item(id).getDefinition();
        if (definition.getEquipmentType().getSlot() !== slot) return false;
        if (slot === Equipment.WEAPON_SLOT && definition.isDoubleHanded()) return !(equipment[Equipment.SHIELD_SLOT]?.id > 0);
        const weapon = equipment[Equipment.WEAPON_SLOT]?.id;
        return slot !== Equipment.SHIELD_SLOT || !(weapon > 0) || !new Item(weapon).getDefinition().isDoubleHanded();
    }

    /** Legacy saves contain style fields shared by several weapon families. Resolve in the saved weapon's family. */
    public static resolveSavedFightType(value: unknown, equipment: Item[]): FightType {
        const item = equipment[Equipment.WEAPON_SLOT];
        const weapon = item?.getId() > 0 ? item.getDefinition()?.getWeaponInterface() : null;
        const availableTypes = (weapon ?? WeaponInterfaces.UNARMED).getFightType();
        return FightType.resolve(value, availableTypes) ?? FightType.UNARMED_PUNCH;
    }

    public getFightType(): FightType {
        return this.fightType;
    }

    public setFightType(fightType: FightType): void {
        this.fightType = fightType;
    }

    public isAutoRetaliate(): boolean {
        return this.autoRetaliate;
    }

    public setAutoRetaliate(autoRetaliate: boolean): void {
        this.autoRetaliate = autoRetaliate;
    }

    public isHasVengeance(): boolean {
        return this.hasVengeance;
    }

    public setHasVengeance(hasVengeance: boolean): void {
        this.hasVengeance = hasVengeance;
    }

    public getLastVengeanceTimer(): number {
        return this.lastVengeanceTimer;
    }

    public setLastVengeanceTimer(lastVengeanceTimer: number): void {
        this.lastVengeanceTimer = lastVengeanceTimer;
    }

    public getSpecPercentage(): number {
        return this.specPercentage;
    }

    public setSpecPercentage(specPercentage: number): void {
        this.specPercentage = specPercentage;
    }

    public getPoisonDamage(): number {
        return this.poisonDamage;
    }

    public setPoisonDamage(poisonDamage: number): void {
        this.poisonDamage = poisonDamage;
    }

    public isVenomed(): boolean {
        return this.venomed;
    }

    public setVenomed(venomed: boolean): void {
        this.venomed = venomed;
    }

    public getPoisonImmunityTimer(): number {
        return this.poisonImmunityTimer;
    }

    public setPoisonImmunityTimer(poisonImmunityTimer: number): void {
        this.poisonImmunityTimer = poisonImmunityTimer;
    }

    public getFireImmunityTimer(): number {
        return this.fireImmunityTimer;
    }

    public setFireImmunityTimer(fireImmunityTimer: number): void {
        this.fireImmunityTimer = fireImmunityTimer;
    }

    public getTeleblockTimer(): number {
        return this.teleblockTimer;
    }

    public setTeleblockTimer(teleblockTimer: number): void {
        this.teleblockTimer = teleblockTimer;
    }

    public getSkullTimer(): number {
        return this.skullTimer;
    }

    public setSkullTimer(skullTimer: number): void {
        this.skullTimer = skullTimer;
    }

    public getSkullType(): SkullType {
        return this.skullType;
    }

    public setSkullType(skullType: SkullType): void {
        this.skullType = skullType;
    }

    public isRunning(): boolean {
        return this.running;
    }

    public setRunning(running: boolean): void {
        this.running = running;
    }

    public getRunEnergy(): number {
        return this.runEnergy;
    }

    public setRunEnergy(runEnergy: number): void {
        this.runEnergy = runEnergy;
    }

    public getInventory(): Item[] {
        return this.inventory;
    }

    public setInventory(inventory: Item[]): void {
        this.inventory = inventory;
    }

    public getEquipment(): Item[] {
        return this.equipment;
    }

    public setEquipment(equipment: Item[]): void {
        this.equipment = equipment;
    }

    public getAppearance(): number[] {
        return this.appearance;
    }

    public setAppearance(appearance: number[]): void {
        this.appearance = appearance;
    }

    public getSkills(): Skills {
        return this.skills;
    }

    public setSkills(skills: Skills): void {
        this.skills = skills;
    }

    public getQuickPrayers(): PrayerData[] {
        return this.quickPrayers;
    }

    public setQuickPrayers(quickPrayers: PrayerData[]) {
        this.quickPrayers = quickPrayers;
    }

    public getFriends(): string[] {
        return this.friends;
    }

    public setFriends(friends: string[]) {
        this.friends = friends;
    }

    public getIgnores(): string[] {
        return this.ignores;
    }

    public setIgnores(ignores: string[]) {
        this.ignores = ignores;
    }

    public getFriendRanks(): Record<string, number> {
        return this.friendRanks ?? {};
    }

    public getFriendsChatChannelName(): string {
        return this.friendsChatChannelName ?? "";
    }

    public getFriendsChatEntryRank(): number {
        return Number.isFinite(this.friendsChatEntryRank) ? this.friendsChatEntryRank : -1;
    }

    public getFriendsChatTalkRank(): number {
        return Number.isFinite(this.friendsChatTalkRank) ? this.friendsChatTalkRank : -1;
    }

    public getFriendsChatKickRank(): number {
        return Number.isFinite(this.friendsChatKickRank) ? this.friendsChatKickRank : 2;
    }

    public getBanks(): Map<number, Item[]> {
        return this.banks;
    }

    setBanks(banks: Map<number, Item[]>) {
        this.banks = banks;
    }

    isDiscordLoginReturn(): boolean {
        return this.isDiscordLogin;
    }

    setDiscordLogin(discordLogin: boolean) {
        this.isDiscordLogin = discordLogin;
    }

    getCachedDiscordAccessToken(): string {
        return this.cachedDiscordAccessToken;
    }

    setCachedDiscordAccessToken(cachedDiscordAccessToken: string) {
        this.cachedDiscordAccessToken = cachedDiscordAccessToken;
    }

    getFlags(): string[] {
        return this.flags;
    }

    setFlags(flags: string[]) {
        this.flags = flags;
    }

    private static normalizeRelationListToBigInt(
        values: Array<number | string | bigint> | null | undefined,
        max: number
    ): bigint[] {
        if (!Array.isArray(values) || values.length === 0) {
            return [];
        }
        const out: bigint[] = [];
        const seen = new Set<bigint>();
        for (const value of values) {
            let normalized: bigint;
            try {
                normalized = typeof value === "bigint" ? value : BigInt(String(value));
            } catch {
                continue;
            }
            if (normalized <= 0n || seen.has(normalized)) {
                continue;
            }
            seen.add(normalized);
            out.push(normalized);
            if (out.length >= max) {
                break;
            }
        }
        return out;
    }

    private static normalizeRelationListToStrings(
        values: Array<number | string | bigint> | null | undefined,
        max: number
    ): string[] {
        return PlayerSave
            .normalizeRelationListToBigInt(values, max)
            .map((value) => value.toString());
    }

    private static normalizeFlags(values: unknown): string[] {
        if (!Array.isArray(values) || values.length === 0) {
            return [];
        }
        const out: string[] = [];
        const seen = new Set<string>();
        for (const raw of values) {
            if (typeof raw !== "string") {
                continue;
            }
            const normalized = raw.trim();
            if (normalized.length === 0 || seen.has(normalized) || PlayerSave.TRANSIENT_FLAGS.has(normalized)) {
                continue;
            }
            seen.add(normalized);
            out.push(normalized);
        }
        return out;
    }

    private static toFiniteInt(value: unknown, fallback: number): number {
        if (typeof value === "number" && Number.isFinite(value)) {
            return Math.trunc(value);
        }
        if (typeof value === "string" && value.trim().length > 0) {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
                return Math.trunc(parsed);
            }
        }
        return fallback;
    }

    /** Selectable identity kit ids by body part (0-13), read from the cache once it can be read. */
    private static selectableKits: Map<number, Set<number>> | undefined;

    /**
     * A kit the cache offers players for this body part: the character designer and the makeover
     * styles choose among these, beyond the legacy ranges.
     */
    private static isSelectableKit(kit: number, bodyPart: number): boolean {
        if (PlayerSave.selectableKits === undefined) {
            try {
                const byPart = new Map<number, Set<number>>();
                for (const identKit of CacheDefinitions.getIdentKits()) {
                    if (!identKit || identKit.nonSelectable || identKit.bodyPartId < 0) continue;
                    if (!byPart.has(identKit.bodyPartId)) byPart.set(identKit.bodyPartId, new Set());
                    byPart.get(identKit.bodyPartId)!.add(identKit.id);
                }
                PlayerSave.selectableKits = byPart;
            } catch {
                // No cache loaded (some tools and tests): the legacy ranges alone apply.
                return false;
            }
        }
        return PlayerSave.selectableKits?.get(bodyPart)?.has(kit) ?? false;
    }

    private static clamp(value: number, min: number, max: number): number {
        return Math.min(max, Math.max(min, value));
    }

    private static sanitizeAppearance(appearance: unknown): number[] {
        const raw = Array.isArray(appearance) ? appearance : [];
        const gender = PlayerSave.toFiniteInt(raw[Appearance.GENDER], 0) === 1 ? 1 : 0;
        const defaults = gender === 1
            ? PlayerSave.DEFAULT_FEMALE_APPEARANCE
            : PlayerSave.DEFAULT_MALE_APPEARANCE;
        const lookRanges = gender === 1
            ? PlayerSave.FEMALE_LOOK_RANGES
            : PlayerSave.MALE_LOOK_RANGES;
        const sanitized = [...defaults];

        const lookIndices = [
            Appearance.HEAD,
            Appearance.BEARD,
            Appearance.CHEST,
            Appearance.ARMS,
            Appearance.HANDS,
            Appearance.LEGS,
            Appearance.FEET,
        ];

        // lookIndices are in body part order (head, jaw, torso, arms, hands, legs, feet); female parts are 7-13.
        lookIndices.forEach((lookIndex, idx) => {
            const [min, max] = lookRanges[idx];
            const candidate = PlayerSave.toFiniteInt(raw[lookIndex], defaults[lookIndex]);
            // -1 is "no kit": the jaw is optional (clean-shaven, and females have no beard kit).
            const noJaw = lookIndex === Appearance.BEARD && candidate === -1;
            sanitized[lookIndex] = noJaw || PlayerSave.isSelectableKit(candidate, idx + (gender === 1 ? 7 : 0))
                ? candidate
                : PlayerSave.clamp(candidate, min, max);
        });

        const colorIndices = [
            Appearance.HAIR_COLOUR,
            Appearance.TORSO_COLOUR,
            Appearance.LEG_COLOUR,
            Appearance.FEET_COLOUR,
            Appearance.SKIN_COLOUR,
        ];

        colorIndices.forEach((colorIndex, idx) => {
            const [min, max] = PlayerSave.COLOR_RANGES[idx];
            const candidate = PlayerSave.toFiniteInt(raw[colorIndex], defaults[colorIndex]);
            // An unknown skin (outside the palette) is no nearby colour: it goes back to the default.
            const unknownSkin = colorIndex === Appearance.SKIN_COLOUR && (candidate < min || candidate > max);
            sanitized[colorIndex] = unknownSkin ? defaults[colorIndex] : PlayerSave.clamp(candidate, min, max);
        });

        sanitized[Appearance.GENDER] = gender;
        return sanitized;
    }

    applyToPlayer(player: Player) {
        player.setCreationDate(this.creationDate);
        player.setPasswordHashWithSalt(this.passwordHashWithSalt);
        player.setDiscordLogin(this.isDiscordLogin);
        player.setCachedDiscordAccessToken(this.cachedDiscordAccessToken);
        player.setRankId(this.getRankId());
        player.setDonatorRights(this.donatorRights);
        player.setLocation(this.position);
        player.setSpellbook(this.spellBook);
        player.setFightType(this.fightType);
        player.getCombat().setAutocastSpell(
            Number.isInteger(this.autocastSpellId) && this.autocastSpellId > 0
                ? CombatSpells.getCombatSpell(this.autocastSpellId)
                : null
        );
        player.getCombat().setAutocastDefensive(this.autocastDefensive === true);
        player.getCombat().setCastSpell(null);
        player.setAutoRetaliate(this.autoRetaliate);
        player.setAudioSettings(this.audioSettings);
        // Vengeance is not restored: it ends on logging out (Wiki, Vengeance: "the effect will wear off upon logout").
        // Older saves, made as the server stopped, may still hold it.
        player.getVengeanceTimer().start(this.lastVengeanceTimer);
        player.setRunning(this.running);
        player.setRunEnergy(this.runEnergy);
        player.setSpecialPercentage(this.specPercentage);
        player.setPoisonDamage(this.poisonDamage);
        player.setVenomed(this.venomed);
        player.setLastVenomDamage(this.lastVenomDamage);

        player.getCombat().getPoisonClock().restore(this.poisonClock, this.poisonImmunityTimer);
        player.getCombat().getFireImmunityTimer().start(this.fireImmunityTimer);
        // Tele Block is not restored: it ends on logging out (Wiki, Teleport Block: the 23 August 2018
        // update "The effects of Tele Block now expire upon logging out."). Older saves may still hold seconds.
        // The special attack restore timer is not saved: logging out restarts it, so the
        // first 10% after login takes the full 50 ticks.

        player.setSkullTimer(this.skullTimer);
        player.setSkullType(this.skullType);

        player.setPoisonDamage(this.poisonDamage);

        player.getInventory().setItems(this.inventory);
        player.getEquipment().setItems(this.equipment);
        const sanitizedAppearance = PlayerSave.sanitizeAppearance(this.appearance);
        player.getAppearance().setLookArray(sanitizedAppearance);
        this.appearance = sanitizedAppearance;
        player.getSkillManager().setSkills(this.withPluginSkills());
        player.getQuickPrayers().setPrayers(this.quickPrayers);
        player.setFlags(PlayerSave.normalizeFlags(this.flags));
        player.setSailing(normalizeSailingState(this.sailing));
        if (this.attributes) {
            this.attributes = Object.fromEntries(
                Object.entries(this.attributes).map(([key, value]) => [PlayerSave.migrateAttributeKey(key), value])
            );
        }
        const legacyFields = this as unknown as Record<string, unknown>;
        for (const [field, key] of Object.entries(PlayerSave.LEGACY_FIELD_ATTRIBUTES)) {
            if (legacyFields[field] != null && !Object.prototype.hasOwnProperty.call(this.attributes ?? {}, key)) {
                player.setAttribute(key, PlayerSave.cloneAttribute(key, legacyFields[field]));
            }
        }
        const displaced: Record<string, unknown> = {};
        for (const key of PlayerSave.persistentAttributeKeys) {
            if (!Object.prototype.hasOwnProperty.call(this.attributes ?? {}, key)) continue;
            const value = PlayerSave.cloneAttribute(key, this.attributes[key]);
            if (this.holdsHere(key)) player.setAttribute(key, value);
            else displaced[key] = value;
        }
        PlayerSave.displacedAttributes.set(player, displaced);
        PlayerSave.unusedPlaces.set(player, { ...this.attributePlaces });
        PlayerSave.unusedAttributes.set(player, Object.fromEntries(
            Object.entries(this.attributes ?? {}).filter(([key]) => !PlayerSave.persistentAttributeKeys.has(key))
        ));
        PlayerSave.applyAttributeDefaults(player);

        const friendList = player.getRelations().getFriendList();
        friendList.length = 0;
        friendList.push(
            ...PlayerSave.normalizeRelationListToBigInt(
                this.friends,
                PlayerSave.MAX_FRIENDS
            )
        );

        const ignoreList = player.getRelations().getIgnoreList();
        ignoreList.length = 0;
        ignoreList.push(
            ...PlayerSave.normalizeRelationListToBigInt(
                this.ignores,
                PlayerSave.MAX_IGNORES
            )
        );
        const relations = player.getRelations();
        relations.loadFriendRanks(this.friendRanks);
        relations.setFriendsChatChannelName(this.friendsChatChannelName ?? "");
        relations.setFriendsChatLastOwner(this.friendsChatLastOwner ?? "");
        relations.setFriendsChatRanks(
            this.getFriendsChatEntryRank(),
            this.getFriendsChatTalkRank(),
            this.getFriendsChatKickRank()
        );

        for (let i = 0; i < player.getBanks().length; i++) {
            if (i == Bank.BANK_SEARCH_TAB_INDEX) {
                continue;
            }
            let bankItems = this.banks.get(i);
            if (bankItems != null) {
                // Restore slots, not deposits: a live family variant must not refill a saved
                // placeholder or merge separate stacks. Saves above the current space still load whole.
                const bank = new Bank(player);
                bankItems.forEach((item, slot) => {
                    // Keep addItems' invalid-row rejection and add's quantity ceiling, without shifting saved slots.
                    const restored = item.getId() >= 0 && item.getAmount() >= 0
                        ? item.clone().setAmount(Math.min(item.getAmount(), MAX_STACK_AMOUNT)) : new Item(-1, 0);
                    bank.setItem(slot, restored);
                });
                player.setBank(i, bank);
            }
        }
    }
    /** States saved instead of the player as they are now (`saveAs`). */
    private static readonly savedAs = new WeakMap<Player, PlayerSave>();

    /** Every save of `player` from now on stores `save`, until this is called with null: a death that a server stop could not finish (ShutdownDeaths). */
    static saveAs(player: Player, save: PlayerSave | null): void {
        if (save) PlayerSave.savedAs.set(player, save);
        else PlayerSave.savedAs.delete(player);
    }

    static fromPlayer(player: Player): PlayerSave {
        if (!player) {
            return new PlayerSave();
        }
        const instead = PlayerSave.savedAs.get(player);
        if (instead) return instead;
        let playerSave = new PlayerSave();

        playerSave.displayName = player.getUsername();
        playerSave.creationDate = player.getCreationDate().getTime();
        playerSave.passwordHashWithSalt = (player.getPasswordHashWithSalt() || "").trim();
        playerSave.isDiscordLogin = player.isDiscordLoginReturn();
        playerSave.cachedDiscordAccessToken = player.getCachedDiscordAccessToken();
        playerSave.rights = player.getRights();
        playerSave.rankId = player.getRankId();
        playerSave.donatorRights = player.getDonatorRights();
        playerSave.position = player.getLocation()?.clone?.() ?? new Location(3089, 3524, 0);
        // A Spellbook Swap is never saved, so a save taken during one stores the Lunar book it returns to
        // (changing back also clears the autocast), not the swapped book with no swap left to end it.
        const swapping = !!player.getAttribute("lunar:spellbook-swap");
        playerSave.spellBook = swapping ? MagicSpellbook.LUNAR : player.getSpellbook();
        playerSave.fightType = player.getFightType();
        playerSave.autocastSpellId = swapping ? -1 : player.getCombat().getAutocastSpell()?.spellId?.() ?? -1;
        playerSave.autocastDefensive = swapping ? false : player.getCombat().isAutocastDefensive();
        playerSave.autoRetaliate = player.autoRetaliateReturn();
        playerSave.audioSettings = { ...player.getAudioSettings() };
        playerSave.hasVengeance = false; // Ends on logging out (see applyToPlayer).
        playerSave.lastVengeanceTimer = player.getVengeanceTimer().secondsRemaining();
        playerSave.running = player.isRunningReturn();
        playerSave.runEnergy = player.getRunEnergy();
        playerSave.specPercentage = player.getSpecialPercentage();
        playerSave.poisonDamage = player.getPoisonDamage();
        playerSave.venomed = player.isVenomed();
        playerSave.lastVenomDamage = player.isVenomed() ? player.getLastVenomDamage() : undefined;

        playerSave.poisonImmunityTimer = player.getCombat().getPoisonImmunityTimer().secondsRemaining();
        const poisonClock = player.getCombat().getPoisonClock();
        playerSave.poisonClock = player.isPoisoned() || !poisonClock.finished()
            ? poisonClock.snapshot() : undefined;
        playerSave.fireImmunityTimer = player.getCombat().getFireImmunityTimer().secondsRemaining();

        // Logging out ends a Tele Block (see applyToPlayer), so the save never carries one.
        playerSave.teleblockTimer = 0;

        playerSave.skullTimer = player.getSkullTimer();
        playerSave.skullType = player.getSkullType();

        // Items in an open window have left the inventory but are still the player's: the save has them back in it, as
        // closing the window would, and the live window is not touched. "persistence:window-items" { player, items }:
        // content adds the items its window (or bet) holds. A trade's own offer is added here.
        const { PluginManager } = require("../../../../../plugins/PluginManager") as typeof import("../../../../../plugins/PluginManager");
        const windowItems: Item[] = [...(player.getTrading()?.getContainer()?.getValidItems() ?? [])];
        PluginManager.emitCustomEvent("persistence:window-items", { player, items: windowItems });
        const inventory = new Inventory(player).setItems(player.getInventory().getCopiedItems());
        // What no longer fits (the inventory filled up meanwhile) is saved beside it, for OpenWindowItems to give back.
        const unfitted: { id: number, amount: number, meta: unknown }[] = [];
        for (const item of windowItems) {
            const fits = inventory.getAddableAmount(item);
            if (fits > 0) inventory.add(item.clone().setAmount(fits), false);
            if (fits < item.getAmount()) {
                unfitted.push({ id: item.getId(), amount: item.getAmount() - fits, meta: item.getMeta() ?? null });
            }
        }

        PlayerSave.persistAttribute(Player.BANK_NOTE_WITHDRAWAL_ATTRIBUTE, false);
        PlayerSave.persistAttribute(Player.BANK_INSERT_MODE_ATTRIBUTE, false);
        PlayerSave.persistAttribute(Player.BANK_QUANTITY_MODE_ATTRIBUTE, 0);
        PlayerSave.persistAttribute(Player.BANK_CUSTOM_QUANTITY_ATTRIBUTE, 0);
        PlayerSave.persistAttribute(Player.BANK_PLACEHOLDERS_ATTRIBUTE, false);
        const carried = inventory.getCopiedItems();
        playerSave.inventory = carried;
        playerSave.equipment = player.getEquipment().getCopiedItems();
        playerSave.appearance = PlayerSave.sanitizeAppearance(player.getAppearance().getLook());
        const liveSkills = player.getSkillManager().getSkills();
        const clonedSkills = new Skills();
        clonedSkills.level = [...(liveSkills?.level ?? clonedSkills.level)];
        clonedSkills.maxLevel = [...(liveSkills?.maxLevel ?? clonedSkills.maxLevel)];
        clonedSkills.experience = [...(liveSkills?.experience ?? clonedSkills.experience)];
        const pluginSkills = PlayerSave.takePluginSkills(player, clonedSkills);
        playerSave.skills = clonedSkills;
        playerSave.quickPrayers = [...(player.getQuickPrayers().getPrayers() ?? [])];
        playerSave.flags = PlayerSave.normalizeFlags(player.getFlags());
        playerSave.sailing = normalizeSailingState(player.getSailing());
        const unused = PlayerSave.unusedAttributesOf(player);
        playerSave.attributes = {
            ...unused,
            ...Object.fromEntries(
                [...PlayerSave.persistentAttributeKeys]
                    .filter((key) => player.getAttribute(key) !== undefined)
                    .map((key): [string, unknown] => [key, PlayerSave.storableAttribute(player, key, player.getAttribute(key))])
                    .filter(([key, value]) => value !== undefined && JSON.stringify(value) !== PlayerSave.attributeDefaults.get(key))
            ),
        };

        if (pluginSkills) playerSave.attributes[PlayerSave.PLUGIN_SKILLS_ATTRIBUTE] = pluginSkills;
        else delete playerSave.attributes[PlayerSave.PLUGIN_SKILLS_ATTRIBUTE];

        playerSave.friends = PlayerSave.normalizeRelationListToStrings(
            player.getRelations().getFriendList(),
            PlayerSave.MAX_FRIENDS
        );
        playerSave.ignores = PlayerSave.normalizeRelationListToStrings(
            player.getRelations().getIgnoreList(),
            PlayerSave.MAX_IGNORES
        );
        const relations = player.getRelations();
        playerSave.friendRanks = relations.getFriendRanks();
        playerSave.friendsChatChannelName = relations.getFriendsChatChannelName();
        playerSave.friendsChatLastOwner = relations.getFriendsChatLastOwner();
        playerSave.friendsChatEntryRank = relations.getFriendsChatEntryRank();
        playerSave.friendsChatTalkRank = relations.getFriendsChatTalkRank();
        playerSave.friendsChatKickRank = relations.getFriendsChatKickRank();

        let banks = new Map<number, Item[]>();

        /** BANK **/
        for (let i = 0; i < player.banks.length; i++) {
            if (i === Bank.BANK_SEARCH_TAB_INDEX) {
                continue;
            }
            if (player.getBank(i) !== null) {
                banks.set(
                    i,
                    player
                        .getBank(i)
                        .getValidItems()
                        .map((item) => item?.clone?.() ?? new Item(item?.getId?.() ?? -1, item?.getAmount?.() ?? 0))
                );
            }
        }
        playerSave.banks = banks;

        // "persistence:snapshot" { player, save }: content that lends the player a temporary
        // character (the PvP Arena's fights) writes their own one into the save instead, so a
        // save never holds the lent one. Handlers change `save` (inventory, equipment, skills,
        // spellBook, position, attributes ...), never the live player. One that sets another inventory replaces
        // what the player's windows hold with it; one that only takes some items out edits the array it finds.
        PluginManager.emitCustomEvent("persistence:snapshot", { player, save: playerSave });
        if (unfitted.length > 0 && playerSave.inventory === carried) {
            const waiting = playerSave.attributes[PlayerSave.WINDOW_ITEMS_ATTRIBUTE];
            playerSave.attributes[PlayerSave.WINDOW_ITEMS_ATTRIBUTE] = PlayerSave.storableAttribute(
                player, PlayerSave.WINDOW_ITEMS_ATTRIBUTE, [...(Array.isArray(waiting) ? waiting : []), ...unfitted]);
        }

        // One bound to a place is saved with where the save leaves the player; an unused one keeps the place it had.
        const places: Record<string, number[]> = {};
        const unusedPlaces = PlayerSave.unusedPlaces.get(player) ?? {};
        const { position } = playerSave;
        for (const key of Object.keys(playerSave.attributes ?? {})) {
            if (Object.prototype.hasOwnProperty.call(unused, key)) {
                if (Array.isArray(unusedPlaces[key])) places[key] = [...unusedPlaces[key]];
            } else if (PlayerSave.placeBoundKeys.has(key)) {
                places[key] = [position.getX(), position.getY(), position.getZ()];
            }
        }
        if (Object.keys(places).length > 0) playerSave.attributePlaces = places;

        return playerSave;
    }
}
