import { GameConstants } from "../../../GameConstants";
import { getNpcViewDistance, MAX_NPC_VIEW_DISTANCE } from "../../../definition/WorldDefinition";
import { MAIN_PROFILE, type PlayerProfile } from "./persistence/PlayerProfile";
import { Sound } from "../../../Sound";
import { PrayerData, PrayerHandler } from "../../../content/PrayerHandler";
import { CombatFactory } from "../../../content/combat/CombatFactory";
import { HitQueue } from "../../../content/combat/hit/HitQueue";
import { CombatSpecial } from "../../../content/combat/CombatSpecial";
import { CombatType } from "../../../content/combat/CombatType";
import { FightType } from "../../../content/combat/FightType";
import { WeaponInterfaces } from "../../../content/combat/WeaponInterfaces";
import { WeaponInterfaceManager } from "../../../content/combat/WeaponInterfaceManager";
import { WeaponProfiles } from "../../../content/combat/WeaponProfile";
import { PendingHit } from "../../../content/combat/hit/PendingHit";
import { Autocasting } from "../../../content/combat/magic/Autocasting";
import { ArceuusSpells } from "../../../content/combat/magic/ArceuusSpells";
import { LunarSpells } from "../../../content/combat/magic/LunarSpells";
import { SkillManager } from "../../../content/skill/SkillManager";
import { ItemDefinition } from "../../../definition/ItemDefinition";
import type { Item } from "../../../model/Item";
import { Mobile } from "../Mobile";
import { NPC } from "../npc/NPC";
import { NpcAggression } from "../npc/NpcAggression";
import { AggressionTolerance } from "../npc/AggressionTolerance";
import { Animation } from "../../../model/Animation";
import { Graphic } from "../../../model/Graphic";
import { Appearance } from "../../../model/Appearance";
import { EnteredAmountAction } from "../../../model/EnteredAmountAction";
import { EnteredSyntaxAction } from "../../../model/EnteredSyntaxAction";
import { Flag } from "../../../model/Flag";
import { ForceMovement } from "../../../model/ForceMovement";
import { Location } from "../../../model/Location";
import { PlayerRelations } from "../../../model/PlayerRelations";
import { PlayerStatus } from "../../../model/PlayerStatus";
import { SecondsTimer } from "../../../model/SecondsTimer";
import { Skill } from "../../../model/Skill";
import { AreaManager } from "../../../model/areas/AreaManager";
import { CacheMaps } from "../../../cache/CacheMaps";
import { RegionManager } from "../../../collision/RegionManager";
import { Bank } from "../../../model/container/impl/Bank";
import { Equipment } from "../../../model/container/impl/Equipment";
import { Inventory } from "../../../model/container/impl/Inventory";
import { DialogueManager } from "../../../model/dialogues/DialogueManager"
import { BonusManager } from "../../../model/equipment/BonusManager";
import { CreationMenu } from "../../../model/menu/CreationMenu"
import { MovementQueue } from "../../../model/movement/MovementQueue";
import { DonatorRights } from "../../../model/rights/DonatorRights"
import { PlayerRights } from "../../../model/rights/PlayerRights";
import { PlayerRanks } from "../../../model/rights/PlayerRanks";
import { TaskManager } from "../../../task/TaskManager";
import { CombatPoisonEffect } from "../../../task/impl/CombatPoisonEffect";
import { PlayerDeathTask } from "../../../task/impl/PlayerDeath"
import { PlayerSession } from "../../../../net/PlayerSession"
import { PacketSender } from "../../../../net/packet/PacketSender"
import { FrameUpdater } from "../../../../util/FrameUpdater"
import { TickStopwatch } from "../../../../util/TickStopwatch";
import { TimerKey } from "../../../../util/timers/TimerKey";
import { emptySailingState, type SailingState } from "../../../content/sailing/SailingState";
import { Trading } from "../../../content/Trading";
import { Dueling } from "../../../content/Duelling";
import { QuickPrayers } from "../../../content/QuickPrayers";
import { MagicSpellbook } from "../../../model/MagicSpellbook";
import { SkullType } from "../../../model/SkullType";
import { EffectTimer } from "../../../model/EffectTimer";
import { Task } from "../../../task/Task";
import { World } from "../../../World";
import { PluginManager } from "../../../../plugins/PluginManager";
import { ServerPerf } from "../../../../util/ServerPerf";
import { getSequenceForcedPriority, getSequenceHold, getSequencePriority } from "../../../cache/NpcAnimationScanner";
import { LOGIN_TOKENS_ATTRIBUTE } from "../../../../net/login/LoginTokens";
import { CacheDefinitions } from "../../../cache/CacheDefinitions";
import type { GameObject } from "../object/GameObject";
import { type LocMergeBounds, validateLocMerge } from "../../../../net/protocol/LocMerge";
import { Music } from "../../../Music";

const ATTR_SKIP_PERSISTENCE = "bot-skip-persistence";
/** The cache's wearpos for the beard: a helm with it as its second or third hides the face. */
const JAW_WEAR_POS = 11;
/** All Settings: this server's main interface, but an overlay on live (IF_OPENSUB type 1), so play goes on behind it. */
const ALL_SETTINGS_INTERFACE_ID = 134;
const DEFAULT_AUDIO_SETTINGS: Readonly<Record<number, number>> = {
    18: 0,
    // The music settings the client sets: only their bits of varp 19 (Music.SETTINGS_MASK).
    [Music.SETTINGS_VARP]: Music.DEFAULT_SETTINGS,
    168: 100,
    169: 100,
    872: 100,
    3796: 100,
    // The levels the mute buttons restore: varbits of options_save_sounds (music, sound effects,
    // area sounds, jingles) and options_save_sounds2 (master). Packed, so not clamped to 100.
    3109: 0,
    3797: 0,
};
const PACKED_AUDIO_VARPS = new Set([3109, 3797]);

/** The switches a bot's plan sets on it (`Player.setBotRules`). */
export interface BotRules { randomEvents?: boolean; fullSpeed?: boolean }

/** The empty animation: the client stops what plays. */
const isReset = (animation: Animation): boolean =>
    animation.getId() < 0 || animation.getId() === Animation.DEFAULT_RESET_ANIMATION.getId();

export class Player extends Mobile {
    public static readonly INFINITE_HEALTH_ATTRIBUTE = "admin:infinite-health";
    public static readonly BANK_NOTE_WITHDRAWAL_ATTRIBUTE = "bank:note-withdrawal";
    public static readonly BANK_INSERT_MODE_ATTRIBUTE = "bank:insert-mode";
    public static readonly BANK_QUANTITY_MODE_ATTRIBUTE = "bank:quantity-mode";
    public static readonly BANK_CUSTOM_QUANTITY_ATTRIBUTE = "bank:custom-quantity";
    public static readonly BANK_PLACEHOLDERS_ATTRIBUTE = "bank:placeholders";
    /** Items of a closed window that the inventory had no room for, given back at the next login: [{ id, amount, meta }], or null. */
    public static readonly WINDOW_ITEMS_ATTRIBUTE = "inventory:window-items";

    getSize(): number {
        return 1;
    }
    /** Wiki (Temporary skill boost, Hitpoints): natural restoration runs on one-minute (100-tick) cycles. */
    public static readonly STAT_RESTORE_TICKS = 100;
    /** Wiki (Rapid Heal): Rapid Heal or a Hitpoints cape heal a point every 30 seconds. */
    public static readonly FAST_HITPOINTS_REGEN_TICKS = 50;
    /** `stat_boosts_hud_update_restore_up_timer`: (0 restore | 1 Rapid Restore, period, ticks left). */
    private static readonly RESTORE_UP_TIMER_SCRIPT = 4517;
    /** `health_regen_timer`: [period ticks, start tick]. The hitpoints orb draws its ring from this. */
    private static readonly HEALTH_REGEN_TIMER_SCRIPT = 4716;
    /** The overlay's timers are resent every quarter of the restore cycle. */
    private static readonly RESTORE_TIMER_SEND_TICKS = 25;
    /**
     * The restore timer's ticks left, saved at each 25-tick send: a relog resumes it from there, as
     * live does (its first send after login reads 50 or 25, rsprox_transcripts/239/04288.txt,
     * 231/02990.txt), instead of starting a fresh minute.
     */
    public static readonly STAT_RESTORE_LEFT_ATTRIBUTE = "stats:restore-ticks-left";
    /** Cycle the next drained-stat restore is due on (-1: not started). */
    private statRestoreDue = -1;
    /** Until this world cycle the player is delayed (delayFor). */
    private delayedUntil = -1;
    /** Cycle Rapid Restore's own restore is due on; it starts when the prayer is switched on. */
    private rapidRestoreDue = -1;
    /** Cycle the Hitpoints countdown started on; switching Rapid Heal or Rejuvenation on or off restarts it. */
    private hitpointsTimerStart = -1;
    private rapidHealWasActive = false;
    private rejuvenationWasActive = false;
    /**
     * Rapid Heal or Rejuvenation was switched on or off, and Rapid Restore switched on, since the last
     * restore check: a click restarts the timer even when a second click the same tick put the prayer
     * back as it was (a 1-tick flick), which comparing the state tick to tick can't see.
     */
    private hitpointsPrayerSwitched = false;
    private rapidRestoreSwitchedOn = false;
    private hitpointsRegen: { player: Player; fast: boolean; amount: number } | null = null;
    private localPlayers: Player[] = [];
    private localNpcs: NPC[] = [];
    public packetSender = new PacketSender(this);
    public appearance = new Appearance(this);
    public skillManager = new SkillManager(this);
    public relations = new PlayerRelations(this);
    private frameUpdater = new FrameUpdater();
    private bonusManager = new BonusManager();
    public quickPrayers = new QuickPrayers(this);
    public inventory = new Inventory(this);
    public equipment = new Equipment(this);
    private clickDelay = new TickStopwatch();
    private lastItemPickup = new TickStopwatch();
    private aggressionTolerance = new AggressionTolerance(this);
    // Delay for restoring special attack
    private specialAttackRestore = new SecondsTimer();
    /*
    * Fields
    */
    private vengeTimer: SecondsTimer = new SecondsTimer();
    // Logout
    public forcedLogoutTimer = new SecondsTimer();
    /** Why the connection ended, for the disconnect hooks fired when the player leaves the world. */
    private disconnectSource: string | null = null;
    /** Whether the server took them out (`requestLogout`) before they left by themselves. */
    private removedByServer = false;
    /** Cycle a removal in combat started waiting, -1 when not waiting. */
    private logoutHoldCycle = -1;
    /** The latest death's task: it takes this player's items, so the player waits for it before leaving (`heldByDeath`). */
    private deathTask: PlayerDeathTask | null = null;
    private deathHoldCycle = -1;
    /** Cycle the latest death began (`isInputHeldByDeath`), -1 before the first. */
    private deathBeganCycle = -1;
    private rewardHoldCycle = -1;
    /** True from the start of onLogout: a task stopped by a logout sweep can tell it apart from a cancel. */
    private loggingOut = false;
    /** Out of the world, with the last save made (`saveLast`). */
    private leftWorld = false;
    /** World.removeNow is taking them out of the world. */
    private removingNow = false;
    // Trading
    private trading = new Trading(this);
    // Owned boats and where they are
    private sailing: SailingState = emptySailingState();
    private dueling = new Dueling(this);
    public dialogueManager = new DialogueManager(this);

    public username: string;
    private displayName = "";
    private passwordHashWithSalt: string;
    private hostAddress: string;
    private isDiscordLogin: boolean = false;
    private cachedDiscordAccessToken: string = "";
    public longUsername: bigint = 0n;
    /** See getProfile. Bots and tests build players outside login, so it defaults to the main profile. */
    private profile: PlayerProfile = MAIN_PROFILE;
    private session: PlayerSession;
    public status: PlayerStatus = PlayerStatus.NONE;
    public interfaceId: number = -1
    /** Counts modal opens (a change to a mounted id), so a held id can be told from the same id mounted again. */
    private interfaceOpens = 0
    private teleportStarts = 0;
    /** The process cycle of the player's last click or key press (0 before any since login). */
    public lastInputCycle = 0;
    private multiIcon: number;
    private isRunning = true;
    private playerBot = false;
    private botRules: BotRules = {};
    /**
     * Whether the player's tile blocks NPC movement. Live (LostCity's PLAYER_OCC): a player who
     * has not moved or teleported since logging in does not block NPCs yet - they walk through -
     * so a login defers it until the first move, and so does an NPC stepping off the tile the
     * player stands on (World.clearPlayerFlag). Only NPC movement reads it.
     */
    private occupiesTile = true;

    public deferTileOccupancy(): void {
        this.occupiesTile = false;
    }

    /** Called when the player first moves: from then on the tile they stand on is occupied. */
    public claimTileOccupancy(): boolean {
        const deferred = !this.occupiesTile;
        this.occupiesTile = true;
        return deferred;
    }

    public isOccupyingTile(): boolean {
        return this.occupiesTile;
    }
    private botAreaProcessTick = 0;
    /** Run energy in OSRS units (0-10,000; 100 units = 1%). */
    private runEnergy = GameConstants.RUN_ENERGY_MAX_UNITS;
    private isDying: boolean;
    public forceMovement: ForceMovement;
    private forceMovementGeneration = 0;
    private skillAnimation: number;
    private renderAnimations: number[] | null = null;
    /** Equipment slot -> item id shown in the appearance instead of the worn item (-1 shows the slot empty). */
    private displayedEquipment: Map<number, number> | null = null;
    private displayedKits: Map<number, number> | null = null;
    /** Items shown in the beard's place: `shown`, or `covered` while a helm hides the face. */
    private displayedJaw: { shown: number; covered: number } | null = null;
    private drainingPrayer = false;
    private prayerPointDrain = 0;
    /**
     * True when a prayer was switched on this tick with no other on. The prayers
     * work at once but this tick's drain is skipped, which is what makes 1-tick
     * "flicking" free. Consumed (read + reset) by PrayerHandler.processDrain each tick.
     */
    private freePrayerTick = false;
    /** A Redemption heal took Prayer to 0: the other prayers stay on until the drain counter next fills. */
    private prayerRunOutDeferred = false;
    private spellbook: MagicSpellbook = MagicSpellbook.NORMAL;

    // Skilling
    private skill: any;
    private creationMenu: CreationMenu;
    // Entering data
    public enteredAmountAction: EnteredAmountAction;
    private enteredSyntaxAction: EnteredSyntaxAction;

    // Time the account was created
    private creationDate = new Date();
    // Combat
    private static readonly PREFERRED_VIEW_DISTANCE = 15;
    private static readonly PREFERRED_LOCAL_PLAYERS = 250;
    private static readonly VIEW_DISTANCE_REGROW_CYCLES = 10;
    public skullType: SkullType;
    private skullIconOverride: number | null = null;
    /** The override shows even without a skull timer (risk skulls); otherwise only while skulled. */
    private skullIconOverrideAlways = false;
    public combatSpecial: CombatSpecial;
    private vengeanceTimer = new SecondsTimer();
    private wildernessLevel: number;
    public skullTimer: number;
    // Banking
    // Java primitive int defaults to 0; initialize explicitly in TS to avoid undefined tab routing.
    public currentBankTab = 0;
    public banks: Bank[] = Array(Bank.TOTAL_BANK_TABS).fill(null); // last index is for bank searches
    private searchingBank = false;
    private searchSyntax = "";
    private fightType = FightType.UNARMED_PUNCH;
    public weapon: WeaponInterfaces = WeaponInterfaces.UNARMED;
    private autoRetaliate = true;
    private audioSettings: Record<number, number> = { ...DEFAULT_AUDIO_SETTINGS };
    /** Traversal for this exact ordinary movement, shared by every observer in the cycle. */
    private temporaryMovementType?: {
        type: 1 | 2; cycle: number; location: Location; x: number; y: number; z: number;
        walk: number; run: number; teleportSerial: number; privateArea: object | null;
    };

    public setTemporaryMovementType(type: 1 | 2 | undefined): void {
        if (type === undefined) { this.temporaryMovementType = undefined; return; }
        if (type !== 1 && type !== 2) throw new RangeError("Invalid temporary movement type");
        const location = this.getLocation();
        this.temporaryMovementType = {
            type, cycle: World.getProcessCycle(), location,
            x: location.getX(), y: location.getY(), z: location.getZ(),
            walk: this.getWalkingDirection().getId(), run: this.getRunningDirection().getId(),
            teleportSerial: this.getTeleportSerial(), privateArea: this.getPrivateArea(),
        };
    }

    public getTemporaryMovementType(): 1 | 2 | undefined {
        const movement = this.temporaryMovementType, location = this.getLocation();
        if (!movement || movement.cycle !== World.getProcessCycle()
            || movement.location !== location || movement.x !== location.getX()
            || movement.y !== location.getY() || movement.z !== location.getZ()
            || movement.walk !== this.getWalkingDirection().getId()
            || movement.run !== this.getRunningDirection().getId()
            || movement.teleportSerial !== this.getTeleportSerial()
            || movement.privateArea !== this.getPrivateArea()
            || (movement.walk < 0 && movement.run < 0)
            || this.isNeedsPlacement() || this.getForceMovement() != null) return undefined;
        return movement.type;
    }

    public resetUpdating(): void {
        super.resetUpdating();
        this.endedPose = null;
        this.temporaryMovementType = undefined;
        const location = this.getLocation();
        // A respawn or a teleport is no way across, however near it ends.
        this.stoodAt.alive = this.isRegistered() && this.getHitpoints() > 0 && !this.isDying && !this.isTeleportingReturn();
        this.stoodAt.x = location.getX();
        this.stoodAt.y = location.getY();
        this.stoodAt.z = location.getZ();
        this.stoodAt.privateArea = this.getPrivateArea();
    }

    /** Where the last tick left the player. */
    private readonly stoodAt: { alive: boolean; x: number; y: number; z: number; privateArea: object | null } =
        { alive: false, x: 0, y: 0, z: 0, privateArea: null };
    /** How far a way across takes a player at most (rsprox: hits land on the tick of moves of 1 to 13 tiles). */
    private static readonly CROSSING_TILES = 15;

    /**
     * Whether this tick's placement only took the player across something: a door, a barrier, an Agility
     * obstacle, a push. They are still in view, on the same floor and in the same private area.
     */
    public isCrossing(): boolean {
        const { alive, x, y, z, privateArea } = this.stoodAt;
        const location = this.getLocation();
        return alive && location.getZ() === z && this.getPrivateArea() === privateArea
            && Math.max(Math.abs(location.getX() - x), Math.abs(location.getY() - y)) <= Player.CROSSING_TILES;
    }

    // Rights
    public rights = PlayerRights.NONE;
    private rankId: number;
    private chatIcons: number[] = [];
    public donatorRights = DonatorRights.NONE;
    public id: number;
    public name: string;

    /**
     * Creates this player with pre defined spawn location.
     *
     * @param playerIO
     */
    constructor(playerIO: PlayerSession, spawnLocation?: Location) {
        super(spawnLocation ?? GameConstants.DEFAULT_LOCATION.clone());
        this.session = playerIO;
        // A session flushes to its player: a server bot's (BotPlayerSession) has no login handshake to bind it. A client's
        // session is bound by its login, so only a bot's is bound here.
        if (playerIO?.bindsPlayerOnCreate === true) playerIO.setPlayer?.(this);
    }

    public onAdd() {
        this.onLogin();
    }

    resetAttributes() {
        this.performAnimation(new Animation(65535));
        this.setSpecialActivated(false);
        CombatSpecial.updateBar(this);
        this.setHasVengeance(false);
        // Antifire is left running, timer and protection both: in every recorded death with one active (rsprox
        // 227/01857, 227/00543, 227/00555, 234/03279...) its varbits count on through the death and respawn and the
        // "about to expire" messages follow, while poison and prayers reset; the Wiki says nothing either way.
        // Stopping only the timer left the protection on, a save wrote fireImmunityTimer 0 and enchanted bolts' fire
        // check disagreed with dragonfire. The one reset the Wiki gives (a "no potions" duel) is the duel's own.
        this.getCombat().getPoisonImmunityTimer().stop();
        this.getCombat().getPoisonClock().resetPhase();
        this.getCombat().getTeleblockTimer().stop();
        this.getTimers().cancel(TimerKey.FREEZE);
        this.getTimers().cancel(TimerKey.FREEZE_IMMUNITY);
        this.getCombat().setCastSpell(null);
        this.getCombat().setPreviousCast(null);
        this.getCombat().getPrayerBlockTimer().stop();
        this.setPoisonDamage(0);
        this.setVenomed(false);
        this.setWildernessLevel(0);
        this.setAttribute(CombatFactory.RECOIL_DAMAGE_ATTRIBUTE, 0);
        this.setSkullTimer(0);
        this.setSkullType(SkullType.WHITE_SKULL);
        WeaponInterfaceManager.assign(this);
        BonusManager.update(this);
        PrayerHandler.deactivatePrayers(this);
        ArceuusSpells.clearStatuses(this);
        LunarSpells.clearStatuses(this);
        this.getEquipment().refreshItems();
        this.getInventory().refreshItems();
        // Every level back to where it rests: the base, raised by a plugin's permanent boost
        // (SkillManager.registerRestingLevelModifier), so a death keeps such a boost.
        for (let skill of Skill.values())
            this.getSkillManager().setCurrentLevels(skill, this.getSkillManager().getRestingLevel(skill));
        this.setRunEnergy(100);
        this.getPacketSender().sendRunEnergy();
        this.getMovementQueue().setBlockMovement(false).reset();
        this.getPacketSender().sendEffectTimer(0, EffectTimer.ANTIFIRE).sendEffectTimer(0, EffectTimer.FREEZE)
            .sendEffectTimer(0, EffectTimer.VENGEANCE).sendEffectTimer(0, EffectTimer.TELE_BLOCK);
        this.getPacketSender().sendSpecialAttackState(false);
        this.setUntargetable(false);
        this.isDying = false;

        this.getUpdateFlag().flag(Flag.APPEARANCE);
    }

    /**
     * Actions that should be done when this character is removed from the world.
     */
    public onRemove() {
        try {
            this.onLogout();
        } finally {
            // A logout step that failed before the save doesn't cost the player it.
            this.saveLast();
            // The NPCs and players it fought forget it, so they don't keep it in memory after it leaves,
            // even when a logout step fails.
            this.getCombat().forgetFights();
        }
    }

    public appendDeath() {
        // Someone who has left the world (saved by onLogout) can't die in it. One still held in it, for
        // combat or for a death, can.
        if (this.loggingOut) return;
        if (!this.isDying) {
            const beforeDeath: { player: Player; preventDeath: boolean; announce: boolean; message?: string; delay?: number; respawnDelay?: number } =
                { player: this, preventDeath: false, announce: true };
            if (PluginManager.emitPlayerBeforeDeath(beforeDeath)) {
                return;
            }
            // A respawn is the same Player object; drop rolls cached against the state it died in.
            CombatFactory.clearHitRollCache(this);
            // Hits still in the air belong to this life too.
            HitQueue.dropHitsFrom(this);
            // Kill credit is per life: damage this player dealt stops counting once they die.
            World.getPlayers().forEach((other) => {
                if (other !== this) other.getCombat().removeDamager(this);
            });
            this.deathTask = new PlayerDeathTask(this, beforeDeath.announce !== false,
                typeof beforeDeath.message === "string" ? beforeDeath.message : undefined,
                typeof beforeDeath.delay === "number" ? beforeDeath.delay : PlayerDeathTask.DEATH_DELAY_TICKS,
                typeof beforeDeath.respawnDelay === "number" ? beforeDeath.respawnDelay : undefined);
            TaskManager.submit(this.deathTask);
            this.isDying = true;
            this.deathBeganCycle = World.getProcessCycle();
        }
    }

    public getHitpoints(): number {
        return this.getSkillManager().getCurrentLevel(Skill.HITPOINTS);
    }

    public getAttackAnim(target?: Mobile): number {
        const fightType = FightType.resolve(this.getFightType()) ?? FightType.UNARMED_PUNCH;
        const againstNpc = target?.isNpc?.() === true;
        return WeaponProfiles.attackAnimation(this, fightType.getAnimationAgainst(againstNpc), againstNpc);
    }

    public getAttackSound(): Sound | null {
        const fightType = FightType.resolve(this.getFightType()) ?? FightType.UNARMED_PUNCH;
        const profileSound = WeaponProfiles.attackSound(this);
        return profileSound !== undefined ? profileSound : fightType.getAttackSound();
    }

    public getBlockAnim(): number {
        let shield = this.getEquipment().getItems()[Equipment.SHIELD_SLOT];
        let weapon = this.getEquipment().getItems()[Equipment.WEAPON_SLOT];
        let definition: ItemDefinition = shield.getId() > 0 ? shield.getDefinition() : weapon.getDefinition();
        return definition.getBlockAnim();
    }

    public setHitpoints(hitpoints: number): Mobile {
        if (this.isDying) {
            return this;
        }

        if (this.getAttribute(Player.INFINITE_HEALTH_ATTRIBUTE) === true) {
            if (this.getSkillManager().getCurrentLevel(Skill.HITPOINTS) > hitpoints) {
                return this;
            }
        }

        const previous = this.getSkillManager().getCurrentLevel(Skill.HITPOINTS);
        if (hitpoints > previous) {
            // A heal, whatever its source: plugins may change `amount` (a league passive). A raised
            // heal reaches full hitpoints at most; an overheal (a brew) keeps its own target.
            const heal = { player: this, previous, amount: hitpoints - previous, hitpoints };
            PluginManager.emitCustomEvent("stats:heal", heal);
            const amount = Number.isFinite(heal.amount) ? Math.max(0, Math.floor(heal.amount)) : hitpoints - previous;
            hitpoints = Math.min(previous + amount, Math.max(hitpoints, this.getSkillManager().getMaxLevel(Skill.HITPOINTS)));
        }

        this.getSkillManager().setCurrentLevels(Skill.HITPOINTS, hitpoints);
        this.getPacketSender().sendSkill(Skill.HITPOINTS);
        if (this.getHitpoints() <= 0 && !this.isDying)
            this.appendDeath();
        return this;
    }
    public heal(amount: number) {
        const current = this.getSkillManager().getCurrentLevel(Skill.HITPOINTS);
        const cap = Math.max(current, this.getSkillManager().getMaxLevel(Skill.HITPOINTS));
        this.setHitpoints(Math.min(current + amount, cap));
    }

    public getBaseAttack(type: CombatType): number {
        if (type == CombatType.RANGED)
            return this.getSkillManager().getCurrentLevel(Skill.RANGED);
        else if (type == CombatType.MAGIC)
            return this.getSkillManager().getCurrentLevel(Skill.MAGIC);
        return this.getSkillManager().getCurrentLevel(Skill.ATTACK);
    }

    public getBaseDefence(type: CombatType): number {
        if (type == CombatType.MAGIC)
            return this.getSkillManager().getCurrentLevel(Skill.MAGIC);
        return this.getSkillManager().getCurrentLevel(Skill.DEFENCE);
    }

    public getBaseAttackSpeed(): number {

        // Gets attack speed for player's weapon
        // If player is using magic, attack speed is
        // Calculated in the MagicCombatMethod class.

        const weapon = this.getWeapon() ?? WeaponInterfaces.UNARMED;
        const baseSpeed = WeaponProfiles.attackSpeed(
            this,
            weapon && typeof weapon.getSpeed === "function" ? weapon.getSpeed() : 4
        );
        let speed = Math.max(baseSpeed, 1);
        const fightType = FightType.resolve(this.getFightType());

        if (fightType?.isRapid()) {
            speed = Math.max(speed - 1, 1);
        }

        return speed;
    }

    public isPlayer(): boolean {
        return true;
    }

    public isNpc(): boolean {
        return false;
    }

    public equals(o: Object): boolean {
        if (!(o instanceof Player)) {
            return false;
        }
        let p = o as Player;
        return p.getUsername() == this.username;
    }

    public size(): number {
        return 1;
    }

    /** An arrival-step animation held for one cycle (see performAnimation). */
    private arrivalAnimation: Animation | null = null;

    isArrivalAnimation(request: Animation): boolean {
        return this.arrivalAnimation === request;
    }

    /** Use a distinct Animation instance per action. Never reset a newer action. */
    cancelOwnedAnimation(request: Animation): void {
        if (this.isArrivalAnimation(request)) {
            this.arrivalAnimation = null;
        } else if (!this.arrivalAnimation && (this.isLastAppliedAnimation(request) || this.holdsPose(request))) {
            this.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        }
    }

    /** Whether the client keeps this pose on the player, whatever weaker animation has been sent since. */
    private holdsPose(request: Animation): boolean {
        return this.heldPose?.animation === request && World.getProcessCycle() < this.heldPose.until;
    }

    /**
     * OSRS p_arrivedelay, applied globally: the client drops a priority-1 seq
     * (skilling loops) that lands in the same update as a step, so one started on
     * the tick the player stepped is held a tick. A further step drops it, as the
     * client would.
     */
    override performAnimation(animation: Animation | string | number, ignoreCachePriority = false) {
        if (typeof animation === "string" || typeof animation === "number") animation = new Animation(animation);
        if (animation != null && this.getMovementQueue().steppedThisWorldCycle() &&
            getSequencePriority(animation.getId()) === 1) {
            this.arrivalAnimation = animation;
            return;
        }
        this.arrivalAnimation = null;
        // This tick's reset ends a pose the client would keep over this one, so the reset is what it must get.
        if (animation != null && this.endedPose != null && !isReset(animation) &&
            getSequenceForcedPriority(animation.getId()) < this.endedPose) return;
        const previousGeneration = this.getAnimationGeneration();
        super.performAnimation(animation, ignoreCachePriority);
        // Wiki: Animation stall. A swing's animation is measured here, the one place every
        // source of one (styles, specials, spells) arrives. Measure the accepted sequence,
        // including any presentation replacement.
        if (this.getAnimationGeneration() !== previousGeneration) {
            this.getCombat().onAnimationStarted(this.getAnimation().getId());
            this.trackHeldPose(this.getAnimation());
        }
    }

    /** The pose the client keeps on this player under anything weaker, from the cycle it has stopped moving. */
    private heldPose: { animation: Animation; forcedPriority: number; from: number; until: number; stepped?: boolean } | null = null;
    /** The interrupt priority of the held pose this tick's reset ends, until the tick is sent. */
    private endedPose: number | null = null;

    private trackHeldPose(animation: Animation): void {
        const id = animation.getId();
        const now = World.getProcessCycle();
        const reset = isReset(animation);
        const held = this.heldPose != null && now < this.heldPose.until ? this.heldPose : null;
        // As the client does it: a weaker animation leaves the one playing as it is.
        if (!reset && held && getSequenceForcedPriority(id) < held.forcedPriority) return;
        if (reset && held) this.endedPose = held.forcedPriority;
        const hold = reset ? null : getSequenceHold(id);
        const from = now + Math.ceil(animation.getDelay() / 30) + (hold?.ticks ?? 0);
        this.heldPose = hold && { animation, forcedPriority: getSequenceForcedPriority(id), from, until: from + hold.heldTicks };
    }

    /**
     * A step of the player's own ends a pose that has nothing left but its hold. The client shows it, and
     * withholds every step, for up to minutes (getSequenceHold), so a player who can walk again must not
     * keep it. A step taken while it still moves ends it as soon as only the hold is left. Content ends its
     * own poses on the recorded tick; this is for a scene left half way.
     */
    endHeldPose(): void {
        const pose = this.heldPose;
        if (pose == null) return;
        const now = World.getProcessCycle();
        if (now < pose.from) pose.stepped = true;
        else if (now < pose.until) this.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        else this.heldPose = null;
    }

    /** The hitpoints orb's poison state as last sent (varp 102); undefined sends it on the first tick. */
    private lastPoisonOrb: number | undefined = undefined;

    /** Sends the orb's poison/venom/immunity value when it changes (CombatPoisonEffect.orbValue). */
    private syncPoisonOrb(): void {
        const value = CombatPoisonEffect.orbValue(this);
        if (value === this.lastPoisonOrb) return;
        this.lastPoisonOrb = value;
        this.getPacketSender().sendConfig(CombatPoisonEffect.ORB_VARP, value);
    }

    private static mapClockVarp: number | null | undefined = undefined;

    /** Sends the varp map_clock as the world's tick count, once a tick. */
    private sendMapClock(): void {
        if (Player.mapClockVarp === undefined) Player.mapClockVarp = CacheDefinitions.getVarpId("map_clock");
        if (Player.mapClockVarp !== null) this.getPacketSender().sendConfig(Player.mapClockVarp, World.getProcessCycle());
    }

    public process() {
        const isBot = this.isPlayerBot();
        const timed = <T>(phase: string, fn: () => T): T =>
            ServerPerf.measurePhase(`player.process.${phase}`, fn);

        // A reward hold under way ends on the first tick nothing is owed (`heldByRewards`).
        if (this.rewardHoldCycle >= 0) this.heldByRewards();
        // Client input first: packets received since the last turn act now, on the tick.
        timed("client_input", () => this.getSession()?.processPackets());
        if (this.leftWorld) return;
        // The tick count, every tick, as live sends it (varp map_clock): the client's timers
        // (buff bar cooldowns, script4678 and script5940) count against it.
        // Client-only packets: a bot an administrator drives has their client, so it gets them as a player does.
        const unwatched = this.isUnwatchedBot();
        if (!unwatched) this.sendMapClock();
        // Queued impacts land before this player acts, matching LostCity's
        // processQueues-then-processInteraction order. A hit that kills them here
        // stops the rest of this turn via the isDying/hitpoints guards below.
        timed("combat_hits", () => this.getCombat().getHitQueue().process(World.getProcessCycle()));

        // Timers
        timed("timers", () => this.getTimers().process());
        if (!unwatched) this.syncPoisonOrb();

        const movement = this.getMovementQueue();
        const combat = this.getCombat();
        movement.beginCycle();
        const processCombat = combat.hasPendingWork();
        if (processCombat) {
            timed("combat_pre_movement", () => combat.preMovementProcess());
        }

        movement.processEntityPursuit();
        // Process walking queue only when movement/follow state exists.
        if (movement.hasPendingWork()) {
            timed("movement", () => movement.process());
        }
        if (movement.isMovings()) {
            this.updateFlag.flag(Flag.APPEARANCE);
        }

        if (processCombat) {
            timed("combat_post_movement", () => combat.postMovementProcess());
        }

        // Release last cycle's held arrival animation, unless this cycle stepped again.
        const held = this.arrivalAnimation;
        this.arrivalAnimation = null;
        if (held && !movement.didMoveThisCycle()) super.performAnimation(held);
        if (this.heldPose?.stepped) this.endHeldPose();

        // Reach checks for walk-to interactions run here, after this cycle's steps,
        // so arriving at an object/npc/ground item resolves on the same cycle.
        timed("walk_to_interaction", () => TaskManager.processWalkTo(this.getIndex()));
        // A click this turn that started no walk leaves the run mode as it was, and a Ctrl-clicked
        // interaction's run choice ends once the player is idle.
        movement.dropPendingClickRunOverride();
        movement.endClickRunOverrideWhenIdle();
        // A click held until an animation ends keeps its tile marked: it is still to be acted on.
        if (!this.getSession().holdsWorldClick?.()) movement.answerWorldClick();

        // Aggressive NPCs attack a bot as they attack a player, and it grows tolerant of them as a player does.
        this.aggressionTolerance.update(this.getLocation());
        timed("npc_aggression", () => NpcAggression.process(this));

        // Process areas..
        // Bots do not need full-frequency area processing while idle.
        // Run immediately when moving/forced movement, otherwise downsample.
        const shouldProcessArea =
            !isBot ||
            this.botRule("fullSpeed") ||
            this.getArea()?.runsEveryTurnForBots?.() === true ||
            this.getMovementQueue().isMovings() ||
            this.getForceMovement() != null ||
            ((this.botAreaProcessTick = (this.botAreaProcessTick + 1) % 3) === 0);
        if (shouldProcessArea) {
            timed("area", () => AreaManager.process(this));
        }

        this.processSkullTimer();

        // Increase run energy every tick not spent running (Wiki: Recovery). An idle bot takes turns on a stride: it
        // stood still on the ticks it skipped, so they count too.
        const delayed = this.isDelayed();
        const energyCycle = World.getProcessCycle();
        const idleTicks = this.lastEnergyCycle < 0 ? 0 : Math.max(0, energyCycle - this.lastEnergyCycle - 1);
        this.lastEnergyCycle = energyCycle;
        if (!delayed && this.runEnergy < GameConstants.RUN_ENERGY_MAX_UNITS
            && (idleTicks > 0 || !this.getMovementQueue().didRunThisCycle())) {
            const ticks = idleTicks + (this.getMovementQueue().didRunThisCycle() ? 0 : 1);
            const restored = MovementQueue.runEnergyRestoreUnits(this) * ticks;
            if (restored > 0) {
                this.addRunEnergyUnits(restored);
                this.getPacketSender().sendRunEnergy();
            }
        }

        if (this.isDrainingPrayer()) {
            timed("prayer_drain", () => PrayerHandler.processDrain(this));
        }

        // Restore lowered stats and regenerate Hitpoints. Boosts other than Hitpoints decay on
        // the Potions plugin's continuous cycle.
        if (this.getHitpoints() > 0) {
            timed("stats", () => this.processStatRestoration(World.getProcessCycle()));
        }
        this.getPacketSender().flushAfterInterfaceRemoval();
    }

    /**
     * Delays the player for `ticks` ticks from now (isDelayed): run energy does not recover (an
     * inference from Wiki: Energy and osrs-docs: Delays), and poison, venom and disease halt at 0
     * (osrs-docs: Timers).
     * Content that delays a player also holds their clicks and hits itself.
     */
    public delayFor(ticks: number): void {
        this.delayedUntil = World.getProcessCycle() + Math.max(0, ticks | 0);
    }

    /** Ends a delay from delayFor early. */
    public endDelay(): void {
        this.delayedUntil = -1;
    }

    public isDelayed(): boolean {
        return World.getProcessCycle() < this.delayedUntil;
    }

    /** The cycle run energy was last looked at; -1 before the first. */
    private lastEnergyCycle = -1;

    /**
     * Natural restoration on cycle deadlines (bots take turns on a stride, so they catch up):
     * - lowered stats other than Hitpoints and Prayer gain a point every minute, and Rapid Restore
     *   adds a point every minute on its own timer from when it is switched on (Wiki: Rapid Restore);
     * - Hitpoints heal a point every minute, every 30 seconds with Rapid Heal or a Hitpoints cape
     *   ("stats:hitpoints-regen", which also lets a regen bracelet double the amount), and Hitpoints
     *   above base drop a point a minute; switching Rapid Heal on or off restarts that countdown
     *   (Wiki: Hitpoints, Rapid Heal). Player bots keep their boosts.
     * Each switch counts, even two in one tick: 1-tick flicking Rapid Heal stops Hitpoints regenerating
     * (Wiki: Prayer 15424031, Prayer flicking), and Rapid Restore counts from when it was last switched on.
     */
    public processStatRestoration(cycle: number): void {
        const skills = this.getSkillManager();
        if (this.statRestoreDue < 0) this.statRestoreDue = cycle + this.savedRestoreTicksLeft();
        const restoreDue = cycle >= this.statRestoreDue;
        if (restoreDue) this.statRestoreDue = cycle + Player.STAT_RESTORE_TICKS;

        const rapidRestore = PrayerHandler.isActivated(this, PrayerHandler.RAPID_RESTORE);
        const rapidRestoreWasOn = this.rapidRestoreDue >= 0;
        const rapidRestoreSwitchedOn = this.rapidRestoreSwitchedOn;
        this.rapidRestoreSwitchedOn = false;
        if (!rapidRestore) this.rapidRestoreDue = -1;
        else if (this.rapidRestoreDue < 0 || rapidRestoreSwitchedOn) this.rapidRestoreDue = cycle + Player.STAT_RESTORE_TICKS;
        const rapidRestoreDue = rapidRestore && cycle >= this.rapidRestoreDue;
        if (rapidRestoreDue) this.rapidRestoreDue = cycle + Player.STAT_RESTORE_TICKS;
        if (!this.isPlayerBot()) this.sendRestoreTimers(cycle, rapidRestore && (!rapidRestoreWasOn || rapidRestoreSwitchedOn || rapidRestoreDue), rapidRestoreWasOn && !rapidRestore);

        if (restoreDue || rapidRestoreDue) {
            // An area can pause non-Hitpoints restoration (Rogues' Den holds a drained Agility/
            // Thieving level for the whole maze). Hitpoints still regenerate below.
            const request = { player: this, allowed: true };
            PluginManager.emitCustomEvent("stats:natural-restore", request);
            if (request.allowed) {
                const points = (restoreDue ? 1 : 0) + (rapidRestoreDue ? 1 : 0);
                for (const skill of Skill.values()) {
                    if (skill === Skill.HITPOINTS || skill === Skill.PRAYER) continue;
                    // Up to the resting level: the base, or above it with a permanent boost.
                    const max = skills.getRestingLevel(skill);
                    if (skills.getCurrentLevel(skill) < max) skills.increaseCurrentLevel(skill, points, max, "regeneration");
                }
            }
        }

        const rapidHeal = PrayerHandler.isActivated(this, PrayerHandler.RAPID_HEAL);
        const rejuvenation = PrayerHandler.isActivated(this, PrayerHandler.REJUVENATION);
        if (this.hitpointsTimerStart < 0 || this.hitpointsPrayerSwitched || rapidHeal !== this.rapidHealWasActive || rejuvenation !== this.rejuvenationWasActive) this.restartHitpointsTimer(cycle);
        this.hitpointsPrayerSwitched = false;
        this.rapidHealWasActive = rapidHeal;
        this.rejuvenationWasActive = rejuvenation;
        // Gear answers once per countdown, again after an equipment change: { fast } halves it,
        // { amount } is what one regen heals. Asking at the start is what the orb's ring is sent.
        this.syncHitpointsRegen(rapidHeal);
        const elapsed = cycle - this.hitpointsTimerStart;
        if (elapsed < Player.FAST_HITPOINTS_REGEN_TICKS) return;
        const current = skills.getCurrentLevel(Skill.HITPOINTS);
        const max = skills.getMaxLevel(Skill.HITPOINTS);
        const regen = this.hitpointsRegen;
        if (!regen) return;
        if (current < max) {
            if (!regen.fast && elapsed < Player.STAT_RESTORE_TICKS) return;
            skills.increaseCurrentLevel(Skill.HITPOINTS, regen.amount, max, "regeneration");
        } else if (elapsed < Player.STAT_RESTORE_TICKS) {
            return;
        } else if (current > max) {
            // Hitpoints above base are a temporary boost like the others: a relic that holds those holds this; `skill` lets an area (Rogues' Den, where Hitpoints still drain) tell them apart.
            const pause = { player: this, skill: "HITPOINTS", allowed: true };
            PluginManager.emitCustomEvent("stats:boost-decay", pause);
            if (pause.allowed) skills.decreaseCurrentLevel(Skill.HITPOINTS, 1, max);
        }
        this.restartHitpointsTimer(cycle);
        this.syncHitpointsRegen(rapidHeal);
    }

    /**
     * One answer for this countdown. The hitpoints orb's ring (`health_regen_timer`, script 4716)
     * is [period, start tick], the same clock as the heal: 50 ticks when the answer is fast and
     * Hitpoints are not above base, otherwise 100. Overheal still decays once a minute.
     */
    private syncHitpointsRegen(rapidHeal: boolean): void {
        if (this.hitpointsRegen !== null) return;
        this.hitpointsRegen = { player: this, fast: rapidHeal, amount: 1 };
        PluginManager.emitCustomEvent("stats:hitpoints-regen", this.hitpointsRegen);
        if (!this.getSession()) return;
        const skills = this.getSkillManager();
        const aboveBase = skills.getCurrentLevel(Skill.HITPOINTS) > skills.getMaxLevel(Skill.HITPOINTS);
        const period = this.hitpointsRegen.fast && !aboveBase
            ? Player.FAST_HITPOINTS_REGEN_TICKS
            : Player.STAT_RESTORE_TICKS;
        this.getPacketSender().sendClientScript(Player.HEALTH_REGEN_TIMER_SCRIPT, period, this.hitpointsTimerStart);
    }

    /**
     * The modified stats overlay's tooltip timers ("Stats restoring", "Boosts draining") count
     * down on the client from what these scripts last set: the restore timer goes out every 25
     * ticks of its cycle (with "stats:restore-timer-sent", for the boost drain timer), and Rapid
     * Restore's own timer when it starts, restores and stops.
     */
    private sendRestoreTimers(cycle: number, rapidRestoreRestarted: boolean, rapidRestoreStopped: boolean): void {
        const remaining = this.statRestoreDue - cycle;
        if (remaining % Player.RESTORE_TIMER_SEND_TICKS === 0) {
            this.setAttribute(Player.STAT_RESTORE_LEFT_ATTRIBUTE, remaining);
            this.getPacketSender().sendClientScript(Player.RESTORE_UP_TIMER_SCRIPT, 0, Player.STAT_RESTORE_TICKS, remaining);
            PluginManager.emitCustomEvent("stats:restore-timer-sent", { player: this, remaining });
        }
        if (rapidRestoreRestarted) {
            this.getPacketSender().sendClientScript(Player.RESTORE_UP_TIMER_SCRIPT, 1, Player.STAT_RESTORE_TICKS, Player.STAT_RESTORE_TICKS);
        } else if (rapidRestoreStopped) {
            this.getPacketSender().sendClientScript(Player.RESTORE_UP_TIMER_SCRIPT, 1, 0, 0);
        }
    }

    /** The restore timer a save left (a whole 25-tick segment), or a full cycle. */
    private savedRestoreTicksLeft(): number {
        const left = Number(this.getAttribute(Player.STAT_RESTORE_LEFT_ATTRIBUTE));
        return Number.isInteger(left) && left > 0 && left <= Player.STAT_RESTORE_TICKS
            && left % Player.RESTORE_TIMER_SEND_TICKS === 0 ? left : Player.STAT_RESTORE_TICKS;
    }

    /** Worn items changed: the next Hitpoints regen asks gear again, keeping the countdown. */
    public onEquipmentChanged(): void {
        this.hitpointsRegen = null;
        // Combat reads the cached totals, so they follow whoever changed the worn set, not only a click.
        if (BonusManager.wornChanged(this)) BonusManager.update(this);
    }

    private restartHitpointsTimer(cycle: number): void {
        this.hitpointsTimerStart = cycle;
        this.hitpointsRegen = null;
    }

    /** PrayerHandler: a prayer was switched on or off. The next restore check restarts the timers it runs. */
    public notePrayerSwitched(prayerId: number, on: boolean): void {
        if (prayerId === PrayerHandler.RAPID_HEAL || prayerId === PrayerHandler.REJUVENATION) this.hitpointsPrayerSwitched = true;
        else if (prayerId === PrayerHandler.RAPID_RESTORE && on) this.rapidRestoreSwitchedOn = true;
    }

    /** Ticks after the last hit taken before the logout button works: "10 seconds" (rsprox captures). */
    public static readonly LOGOUT_COMBAT_TICKS = 16;
    /** Ticks a player removed in combat stays in the world before being forced out: 60 seconds (OSRS Wiki). */
    public static readonly LOGOUT_HOLD_TICKS = 100;
    /** Ticks a leaving player waits for their death to finish: a death takes 7, and 8 in the Theatre of Blood and the Tombs of Amascut (`respawnDelay`), so only a stuck one runs out. */
    public static readonly DEATH_HOLD_TICKS = 10;
    /** Ticks a leaving player waits for the rewards due to them: the longest NPC death (Skotizo's) takes 19. */
    public static readonly REWARD_HOLD_TICKS = 20;

    /** Whether the player was hit in combat too recently to log out. */
    inLogoutCombat(): boolean {
        return this.getCombat().ticksSinceAttacked() < Player.LOGOUT_COMBAT_TICKS;
    }

    /** Why the logout button is refused right now, or null when it works. Plugins add their own refusals. */
    logoutRefusal(): string | null {
        // A live line (rsprox 227/00069, 227/910251), recorded for other waits; its use while dying, or while a
        // kill's rewards are due, is our choice.
        const wait = "You need to wait a few moments before you can log out.";
        if (this.isFinishingDeath()) return wait;
        if (this.inLogoutCombat()) return "You can't log out until 10 seconds after the end of combat.";
        return this.heldByRewards() ? wait : null;
    }

    /** Records why the connection ended; the first reason wins. */
    setDisconnectSource(source: string): void {
        if (this.disconnectSource === null) this.disconnectSource = source;
    }

    getDisconnectSource(): string | null {
        return this.disconnectSource;
    }

    /** Whether a death is still running: from the killing blow until the respawn. */
    isFinishingDeath(): boolean {
        return this.deathTask?.isRunning() === true;
    }

    /** The latest death, over or not (ShutdownDeaths finishes one that a server stop cuts short). */
    getDeathTask(): PlayerDeathTask | null {
        return this.deathTask;
    }

    /**
     * Whether a player queued for removal must wait for their death to finish, so that what is saved is the death's
     * outcome. Every way out waits (a lost connection, a kick, an update). A death that never ends holds them for
     * DEATH_HOLD_TICKS; `onLogout` then drops it.
     */
    heldByDeath(): boolean {
        if (!this.isFinishingDeath()) {
            this.deathHoldCycle = -1;
            return false;
        }
        const cycle = World.getProcessCycle();
        if (this.deathHoldCycle < 0) this.deathHoldCycle = cycle;
        return cycle - this.deathHoldCycle < Player.DEATH_HOLD_TICKS;
    }

    /**
     * Whether a death has the player's input (`ClientConnection.dispatch`): from the tick after the hitpoints reach 0
     * until the respawn. A click on the tick they reach 0 is still answered, as live's is (rsprox 237/01148, 237/01161),
     * since a tick's input comes before its hits. A death that never ends lets go after DEATH_HOLD_TICKS.
     */
    isInputHeldByDeath(): boolean {
        if (!this.isDying || !this.isFinishingDeath()) return false;
        const since = World.getProcessCycle() - this.deathBeganCycle;
        return since > 0 && since <= Player.DEATH_HOLD_TICKS;
    }

    /** The process cycle this player's latest death began on, -1 without one since they logged in. */
    getDeathBeganCycle(): number {
        return this.deathBeganCycle;
    }

    /**
     * Whether a leaving player must wait for a kill of theirs to be settled: someone they fought is still dying, and the
     * rewards come as that ends (`Task.owes`). Counted from the first time it is asked, on a logout click or in the
     * removal queue; kills that follow one another without a break don't extend it. Once nothing is owed it ends
     * (`process` asks every tick while it runs), so a later kill starts it again.
     */
    heldByRewards(): boolean {
        if (!TaskManager.owesRewards(this)) {
            this.rewardHoldCycle = -1;
            return false;
        }
        const cycle = World.getProcessCycle();
        if (this.rewardHoldCycle < 0) this.rewardHoldCycle = cycle;
        return cycle - this.rewardHoldCycle < Player.REWARD_HOLD_TICKS;
    }

    /** Whether a death, theirs or one they are rewarded for, keeps a leaving player in the world for now. Every way out waits. */
    heldToSettle(): boolean {
        return this.heldByDeath() || this.heldByRewards();
    }

    /**
     * Whether a player queued for removal leaves the world this tick. A dying player finishes
     * their death first (`heldByDeath`), and one with a kill's rewards due gets them first
     * (`heldByRewards`). Out of combat they leave at once; a player hit in the last 16 ticks stays
     * (and can still be attacked) until combat ends or 60 seconds pass, as after a disconnect in
     * live OSRS.
     */
    readyToLeaveWorld(): boolean {
        if (this.heldByDeath()) return false;
        const forced = this.forcedLogoutTimer.isRunning() && this.forcedLogoutTimer.finished();
        if (!forced && this.inLogoutCombat()) {
            const cycle = World.getProcessCycle();
            if (this.logoutHoldCycle < 0) this.logoutHoldCycle = cycle;
            if (cycle - this.logoutHoldCycle < Player.LOGOUT_HOLD_TICKS) return false;
        }
        return !this.heldByRewards();
    }

    /** The cycle this leaving player's way out began: when a fight first held them, or now for one nothing holds. */
    public leavingSince(): number {
        return this.logoutHoldCycle >= 0 ? this.logoutHoldCycle : World.getProcessCycle();
    }

    /**
     * Logs the player out from the server's side (content's "log out" buttons, a newer login of
     * the same account): queued for removal, and a connected client told as an accepted logout
     * button tells it (the logout response, then the socket closes), so the browser and the
     * official client through the gateway both return to the login screen. (The old packet 109
     * reached no client: legacy packets are no-ops.)
     */
    requestLogout() {
        if (!World.getRemovePlayerQueue().includes(this)) {
            this.removedByServer = true;
            World.getRemovePlayerQueue().push(this);
        }
        if (World.isPlayerSessionConnected(this)) {
            this.setDisconnectSource("logout");
            this.getSession().logout();
        }
    }

    /**
     * Whether the server ended this session (a kick, an update, an error in their turn) rather than the player, whose logout
     * button or lost connection does: content where leaving is a death counts it only for the latter.
     */
    public wasRemovedByServer(): boolean {
        return this.removedByServer;
    }

    /** Whether onLogout is running (its hooks and task sweeps), so a stopped task can finish rather than abort. */
    public isLoggingOut(): boolean {
        return this.loggingOut;
    }

    /**
     * Whether this player is on the way out: `onLogout` is running, or the removal queue takes them as they are now. A lost
     * connection closes their trade, and the disconnect hooks their windows, before `onLogout`. One whom a fight, a death or
     * a kill's rewards still hold in the world is not leaving yet.
     */
    public isLeavingWorld(): boolean {
        return this.loggingOut || this.removingNow || (World.getRemovePlayerQueue().includes(this) && World.canRemoveNow(this));
    }

    public setRemovingNow(): void {
        this.removingNow = true;
    }

    /** Whether World.removeNow is taking them out: what a window has no room for is always kept, never put on the floor. */
    public isRemovingNow(): boolean {
        return this.removingNow;
    }

    /** Whether this player's connection is gone, or they asked to leave: they are out of the world now or once nothing holds them. */
    public isQueuedToLeave(): boolean {
        return this.loggingOut || World.getRemovePlayerQueue().includes(this);
    }

    /** Whether their connection is gone and a fight, a death or a kill's rewards still hold them in an instance (or on a boat). */
    public isHeldInInstance(): boolean {
        return this.isQueuedToLeave() && this.getPrivateArea() != null && !this.isLeavingWorld();
    }

    /**
     * Whether what a closing window has no room for waits for the next login (`keepForNextLogin`) and not on the floor: as
     * they leave the world, and already while they are held in an instance, whose floor may be gone by then. A dying
     * player's waits for the death, which counts it with the rest of what they own.
     */
    public keepsOverflow(): boolean {
        return this.isLeavingWorld() || this.isHeldInInstance() || this.isFinishingDeath();
    }

    /**
     * Items of a closing window that the inventory has no room for, as the player leaves: they wait beside it and come back
     * at the next login (OpenWindowItems), which may be somewhere else. An activity being left can still take its own.
     */
    public keepForNextLogin(items: Item[]): void {
        if (items.length === 0) return;
        const waiting = this.getAttribute(Player.WINDOW_ITEMS_ATTRIBUTE);
        this.setAttribute(Player.WINDOW_ITEMS_ATTRIBUTE, [...(Array.isArray(waiting) ? waiting : []),
            ...items.map((item) => ({ id: item.getId(), amount: item.getAmount(), meta: item.getMeta() ?? null }))]);
    }

    /** Whether this player is out of the world, with their last save made: they are not saved again. */
    public hasLeftWorld(): boolean {
        return this.leftWorld;
    }

    private saveLast(): void {
        if (this.leftWorld) return;
        try {
            if (this.getAttribute?.(ATTR_SKIP_PERSISTENCE) !== true) {
                GameConstants.PLAYER_PERSISTENCE.cancelRequestedSave(this);
                GameConstants.PLAYER_PERSISTENCE.save(this, "logout");
            }
        } finally {
            this.leftWorld = true;
        }
    }

    /**
     * A death or a teleport that ended on the tick they leave the world has moved the player out of the area they are
     * still recorded in. They leave it here as their own turn would have done, so its logout spot is not used for them;
     * an area they now stand in has its say at the logout. A tile off the world map that no area holds can't be saved:
     * the old area's logout spot stands.
     */
    public leaveAreaBehind(): void {
        const area = this.getArea();
        if (area == null) return;
        const at = this.getLocation();
        if (AreaManager.inside(at, area)) return;
        if (CacheMaps.getArchiveIds(RegionManager.regionIdForTile(at.getX(), at.getY())) || AreaManager.get(at) != null) AreaManager.process(this);
    }

    onLogout() {
        this.loggingOut = true;
        // A death still running here (stuck past its hold) ends with this session: the save below has the items as
        // they are now, and nothing may take them from it afterwards. The task has no key for cancelTasks to match.
        this.deathTask?.stop();
        this.deathTask = null;
        // Notify us
        if (!this.isPlayerBot()) {
            console.log("[World] Deregistering player - [username, host] : [" + this.getUsername() + ", " + this.getHostAddress() + "]");
        }

        // Return offered items to both players before this player is saved.
        this.getTrading().closeTrade();
        this.setFollowing(null);
        this.setMobileInteraction(null);
        this.setPositionToFace(null);
        // Record a boat at sea (and step ashore) before this player is saved.
        (require("../../../content/sailing/Sailing") as typeof import("../../../content/sailing/Sailing"))
            .Sailing.onLogout(this);
        this.getPacketSender().sendInterfaceRemoval();

        // Leave area, through callArea like every other leave: it runs as the area's plugin (tasks and objects
        // it makes are that plugin's) and an area's leave code that throws is logged there and must not stop the
        // rest of the logout: the logout hooks, the task cancel and the save below.
        if (this.getArea() != null) {
            try {
                PluginManager.callArea(this.getArea(), "leave", this, true);
            } catch (err) {
                console.error(`[World] area leave failed on logout (${this.getUsername()})`, err);
            }
        }

        // Do stuff...
        PluginManager.emitPlayerLogout({
            player: this,
            username: this.getUsername(),
        });
        this.getRelations().updateLists(false);
        CombatPoisonEffect.suspend(this);
        TaskManager.cancelTasks(this);
        // Logout hooks may fast-forward an obstacle and create a final movement receipt.
        this.temporaryMovementType = undefined;
        this.setHasVengeance(false);
        this.getVengeanceTimer().stop();
        ArceuusSpells.clearStatuses(this);
        LunarSpells.clearStatuses(this);
        this.saveLast();

        const ch: any = this.getSession()?.getChannel();
        if (ch && ch.connected) {
            ch.disconnect();
        }
    }

    /**
     
    Called by the world's login queue!
    */
    public onLogin() {
        // Attempt to register the player..
        if (!this.isPlayerBot()) {
            console.log("[World] Registering player - [username, host] : [" + this.getUsername() + ", " + this.getHostAddress() + "]");
        }

        // Minimal bring-up until the opcode stream is fully aligned.
        this.setNeedsPlacement(true);
        this.getMovementQueue().reset();
        this.getUpdateFlag().flag(Flag.APPEARANCE);
        this.setResetMovementQueue(true);
        this.getCombat().reset();
        this.getSkillManager().ensureCombatBaseline();
        this.getSkillManager().updateSkill(Skill.PRAYER);
        // Equipment is restored from the save without going through the equip
        // packet path, so the weapon interface/fight-styles/attack animation
        // (all driven by player.weapon, set here) are never assigned on login.
        // A saved spell the weapon can't autocast is dropped before its styles are assigned.
        const savedSpell = this.getCombat().getAutocastSpell();
        const refused = savedSpell != null && this.getEquipment().hasStaffEquipped() && !Autocasting.canAutocast(this, savedSpell);
        if (refused) this.getCombat().setAutocastSpell(null);
        WeaponInterfaceManager.assign(this);
        BonusManager.update(this);
        CombatSpecial.ensureRestoreTask(this);
        const autocastSpell = this.getCombat().getAutocastSpell();
        if (autocastSpell != null && autocastSpell.getSpellbook?.() !== this.getSpellbook()) {
            Autocasting.setAutocast(this, null);
        } else if (autocastSpell == null || this.getEquipment().hasStaffEquipped()) {
            Autocasting.setAutocast(this, autocastSpell);
        }
        CombatPoisonEffect.resume(this);
        ArceuusSpells.syncDeathCharge(this);
        // 3109 also holds All Settings row 316 (bit 31) and "Disable prayer filtering" (bit 30), which this
        // copy may hold stale: the Settings and TabFilters plugins' login restores send them after this, so
        // nothing may resend 3109 from here later.
        for (const [varpId, value] of Object.entries(this.audioSettings)) {
            const id = Number(varpId);
            // The music settings share varp 19 with bits the server owns.
            const sent = id === Music.SETTINGS_VARP
                ? (this.getPacketSender().getVarp(id) & ~Music.SETTINGS_MASK) | value
                : value;
            this.getPacketSender().sendConfig(id, sent);
        }
    }

    closeInterruptibleInterfaces(): void {
        if (
            this.status !== PlayerStatus.TRADING &&
            this.status !== PlayerStatus.DUELING &&
            (this.status !== PlayerStatus.NONE || this.interfaceId >= 0 || this.dialogueManager.isActive() ||
                this.packetSender.hasInterruptibleInterface() || this.packetSender.hasInputPrompt())
        ) {
            this.packetSender.closeInterruptibleInterfaces(true);
        }
    }

    /**
     * Held by a teleport (its cast, until the move) or an agility obstacle (the agility runner's "agility.obstacle"
     * attribute). Other holds (a spell freeze, a boss's stun or knockback, a cutscene, a ride) are not counted.
     */
    isLocked(): boolean {
        return this.isTeleportingReturn() || this.getAttribute("agility.obstacle") != null;
    }

    /** A busy main modal is open (PacketSender.setBusyModal): repeating gathering actions wait. */
    inBusyModal(): boolean {
        return this.packetSender.isBusyModal();
    }

    private mainInterfaceAllowsGameplay(groupId: number): boolean {
        if (groupId === ALL_SETTINGS_INTERFACE_ID) return true;
        const { CustomInterfaceRegistry } = require("../../../interfaces/CustomInterfaceRegistry") as typeof import("../../../interfaces/CustomInterfaceRegistry");
        return CustomInterfaceRegistry.get(groupId)?.lifecycle?.blocksGameplay === false;
    }

    /** Whether a main modal, dialogue or side modal is blocking gameplay. */
    hasBlockingInterface(): boolean {
        const groupId = this.getInterfaceId();
        if (this.dialogueManager.isActive()) return true;
        if (groupId <= 0) return this.packetSender.hasInterruptibleInterface();
        if (!this.mainInterfaceAllowsGameplay(groupId)) return true;
        return this.packetSender.hasModalInterface(groupId);
    }

    busy(): boolean {
        if (this.interfaceId > 0 && !this.mainInterfaceAllowsGameplay(this.interfaceId)) return true;
        if (this.getHitpoints() <= 0) {
            return true;
        }
        if (this.isNeedsPlacement() || this.isTeleportingReturn()) {
            return true;
        }
        if (this.status != PlayerStatus.NONE) {
            return true;
        }
        if (this.forceMovement != null) {
            return true;
        }
        return false;
    }

    /**
     * OSRS hard interruption for item actions inside the inventory: clears the queued
     * interaction (combat target or walk-to callback) but leaves the walk queue intact,
     * so the player keeps walking to the clicked destination without completing the
     * action. osrs-docs: Entity Interactions - Interruptions. A gear change (Wield/Wear)
     * drops the attack with the rest (docs/weapon-switching.md).
     */
    clearPendingAction(): void {
        // As walkToReset: a cast still waiting for the cooldown ends with the attack, or the next one would be that spell.
        this.getCombat().setCastSpell(null);
        this.getCombat().clearInteraction();
        TaskManager.cancelWalkToTasks(this.getIndex());
        // Following is an interaction too, so an inventory item action ends it.
        const following = this.getFollowing();
        if (following) {
            this.setFollowing(null);
            if (this.getInteractingMobile() === following) this.setMobileInteraction(null);
            if (this.getPositionToFace()?.equals(following.getLocation())) this.setPositionToFace(null);
        }
        this.interactionCleared("item");
    }

    /**
     * A full stop, as an interface button that halts the player does on live (View equipment
     * stats): on the click's tick the walk is cleared (it does not resume when the interface
     * closes), a pending object/NPC route and the combat interaction end, the face target and the
     * animation reset, and a repeating skilling action stops (tsps also ends a make-X loop, which
     * live leaves unrecorded). Normal-world rsprox captures 238/01227 t514 and t805 (walk),
     * 228/00603 t270 (route), sequence and spotanim -1 on all 77 distinct normal-world opens in the index (238/01227 t805). The face
     * and skilling stops are recorded only in Leagues V (227/1000296 t5356, 227/1000507 t226,
     * corroboration only). docs/interface-interruption.md.
     */
    stopAction(): void {
        this.getCombat().setCastSpell(null);
        this.getCombat().clearInteraction();
        // As a walk click (MovementQueue.walkToReset): every task keyed to the player ends, the
        // walk-to route and a make-X loop (fletching, herblore) with it.
        TaskManager.cancelTasks(this.getIndex());
        this.getMovementQueue().reset();
        this.getMovementQueue().resetFollow();
        this.getSkillManager().stopSkillable();
        this.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        // Live clears the spotanim with the sequence (rsprox 238/01227 t805, 228/00603 t270: spotanim -1).
        this.performGraphic(new Graphic(-1));
        this.interactionCleared("interface");
    }

    /**
     * The NPC this player last interacted with: the last one they clicked an option on, used an item
     * or cast a spell on, or attacked (auto-retaliate included), reached or not. Kept in memory only,
     * so it lasts through a teleport and ends at logout. An NPC fighting this player that stands over
     * them stays put while they are attempting an interaction, if it is this one (Combat.holdsRedX).
     */
    private lastInteractedNpc: NPC | null = null;

    getLastInteractedNpc(): NPC | null {
        return this.lastInteractedNpc;
    }

    setLastInteractedNpc(npc: NPC): void {
        this.lastInteractedNpc = npc;
    }

    /**
     * `player:interaction-cleared` { player, reason }: the player's interaction was replaced, so a
     * repeating action held outside the task keys (a chop, a fire, a smelt) ends. `reason` is "item"
     * (an inventory or equipment action), "attack" (an Attack click, a spell on a target, or
     * auto-retaliate), "interface" (a full stop from an interface button, `stopAction`) or "teleport"
     * (the player's teleport starts, `TeleportHandler.endActions`).
     * osrs-docs: Entity Interactions - Interruptions.
     */
    interactionCleared(reason: "item" | "attack" | "interface" | "teleport"): void {
        PluginManager.emitCustomEvent("player:interaction-cleared", { player: this, reason });
    }

    isStaff(): boolean {
        return this.getRights() !== PlayerRights.NONE;
    }

    isDonator(): boolean {
        return (this.donatorRights != DonatorRights.NONE);
    }
    /*
         * Getters/Setters
         */
    public getCreationDate(): Date {
        return this.creationDate;
    }

    /** Restore account identity without accepting corrupt or future save dates. */
    public setCreationDate(timestamp: number): void {
        if (Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= Date.now()) {
            this.creationDate = new Date(timestamp);
        }
    }

    public getAudioSettings(): Readonly<Record<number, number>> {
        return this.audioSettings;
    }

    public setAudioSettings(settings?: Record<number, number>): void {
        this.audioSettings = { ...DEFAULT_AUDIO_SETTINGS };
        if (!settings || typeof settings !== "object") return;
        for (const varpId of Object.keys(DEFAULT_AUDIO_SETTINGS).map(Number)) {
            this.setAudioSetting(varpId, settings[varpId]);
        }
    }

    public setAudioSetting(varpId: number, value: number): boolean {
        if (!(varpId in DEFAULT_AUDIO_SETTINGS) || !Number.isFinite(value)) return false;
        if (varpId === Music.SETTINGS_VARP) {
            this.audioSettings[varpId] = Math.trunc(value) & Music.SETTINGS_MASK;
            return true;
        }
        if (PACKED_AUDIO_VARPS.has(varpId)) {
            // Every bit is a setting (live sends 3109 with bits 30 and 31 set, so negative): keep the whole 32-bit
            // value, as the client holds it, rather than clamp it to 0 and wipe the saved levels.
            this.audioSettings[varpId] = Math.trunc(value) | 0;
            return true;
        }
        const maximum = varpId === 18 ? 2 : 100;
        this.audioSettings[varpId] = Math.max(0, Math.min(maximum, Math.trunc(value)));
        return true;
    }

    /**
     * An audio varp the client transmitted. A change is announced as the "audio:setting-changed"
     * custom event ({ player, varpId, previous, value }) so plugins can answer it, as the Music
     * plugin does when the music volume rises from 0.
     */
    public applyAudioSettingFromClient(varpId: number, value: number): boolean {
        const previous = this.audioSettings[varpId];
        if (!this.setAudioSetting(varpId, value)) return false;
        const next = this.audioSettings[varpId];
        // The Music plugin answers its own two varps: it reads the mode as last sent to know which one a playlist
        // click left, and sends the settings back with the bits the server owns.
        if (varpId !== Music.MODE_VARP && varpId !== Music.SETTINGS_VARP) this.getPacketSender().noteClientVarp(varpId, next);
        if (next !== previous) {
            PluginManager.emitCustomEvent("audio:setting-changed", { player: this, varpId, previous, value: next });
        }
        return true;
    }

    public setSession(session: PlayerSession): void {
        if (this.session) session.takeFrameTapsFrom?.(this.session);
        this.session = session;
    }

    public getSession(): PlayerSession {
        return this.session;
    }

    /**
     * Runs `send` for a second client: what it sends this player goes to `capture`. The player's own client gets
     * nothing, and what it is known to have (open interfaces, varps) stays as it was.
     */
    public sendTo(capture: PlayerSession, send: () => void): void {
        const { session, packetSender } = this;
        this.session = capture;
        this.packetSender = new PacketSender(this);
        try {
            send();
        } finally {
            this.session = session;
            this.packetSender = packetSender;
        }
    }

    public getUsername(): string {
        return this.username;
    }

    public setUsername(username: string): Player {
        this.username = username;
        return this;
    }

    /** The name other players see (DisplayNames); the username stays the account's key. */
    public getDisplayName(): string {
        return this.displayName || this.username;
    }

    public setDisplayName(displayName: string): Player {
        this.displayName = displayName;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
        return this;
    }

    /** Which of the account's characters this is: the main one unless login asked for another. Runtime only; the save never carries it. */
    public getProfile(): PlayerProfile {
        return this.profile;
    }

    public setProfile(profile: PlayerProfile): Player {
        this.profile = profile;
        return this;
    }

    public getLongUsername(): bigint {
        return this.longUsername;
    }

    public setLongUsername(longUsername: bigint): Player {
        this.longUsername = longUsername;
        return this;
    }

    public getPasswordHashWithSalt(): string {
        return this.passwordHashWithSalt || "";
    }

    public setPasswordHashWithSalt(passwordHashWithSalt: string): Player {
        // A new password signs out every remembered login.
        if (this.passwordHashWithSalt && this.passwordHashWithSalt !== passwordHashWithSalt) {
            this.setAttribute(LOGIN_TOKENS_ATTRIBUTE, []);
        }
        this.passwordHashWithSalt = passwordHashWithSalt;
        return this;
    }
    public getHostAddress(): string {
        return this.hostAddress;
    }

    public setHostAddress(hostAddress: string): this {
        this.hostAddress = hostAddress;
        return this;
    }

    public getRights(): PlayerRights {
        return this.rankId === undefined ? this.rights : PlayerRanks.rights(this.rankId);
    }

    public getRankId(): number {
        return PlayerRanks.resolve(this.rankId ?? this.rights.getId()).id;
    }

    public setRankId(rankId: number): this {
        this.rankId = PlayerRanks.resolve(rankId).id;
        this.rights = PlayerRanks.rights(this.rankId);
        return this;
    }

    public setRights(rights: PlayerRights): this {
        this.rankId = undefined;
        this.rights = rights;
        return this;
    }

    public getChatIcons(): readonly number[] {
        return this.chatIcons;
    }

    public setChatIcons(chatIcons: readonly number[]): this {
        this.chatIcons = chatIcons
            .filter((icon) => Number.isInteger(icon) && icon >= 0 && icon <= 255)
            .slice(0, 255);
        return this;
    }

    public getPacketSender(): PacketSender {
        return this.packetSender;
    }

    public getSkillManager(): SkillManager {
        return this.skillManager;
    }

    public getAppearance(): Appearance {
        return this.appearance;
    }

    public getForcedLogoutTimer(): SecondsTimer {
        return this.forcedLogoutTimer;
    }

    public isDyingReturn(): boolean {
        return this.isDying;
    }

    /**
     * Per-player view radius for the local-player rebuild. Shrinks while the view is
     * saturated and creeps back when it is not, so per-player cost stays bounded in a
     * crowd instead of growing with density. Ported from upstream's BuildArea.resize.
     */
    private viewDistance = Player.PREFERRED_VIEW_DISTANCE;
    private viewDistanceQuietCycles = 0;

    public getViewDistance(): number {
        return this.fixedViewDistance ?? this.viewDistance;
    }

    public getFixedViewDistance(): number | null { return this.fixedViewDistance; }

    /** Ephemeral appearance visibility; never changes participation or combat policy. */
    private appearanceHidden = false;
    public isAppearanceHidden(): boolean { return this.appearanceHidden; }
    public setAppearanceHidden(hidden: boolean): void {
        if (this.appearanceHidden === hidden) return;
        this.appearanceHidden = hidden;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
    }

    /** A view distance kept regardless of the crowd (a spectator watching a room), or null. */
    private fixedViewDistance: number | null = null;

    /** Fixes how far other players are seen (up to 64), as for a spectator; null resizes again. */
    public setFixedViewDistance(distance: number | null): void {
        this.fixedViewDistance = distance == null ? null : Math.max(1, Math.min(64, Math.trunc(distance)));
    }

    /**
     * How far away NPCs (and their projectiles) are seen: the world's distance (world.json
     * `npcViewDistance`, 15 as in OSRS) unless an area widens it.
     */
    private npcViewDistance = getNpcViewDistance();

    public getNpcViewDistance(): number {
        return this.npcViewDistance;
    }

    /**
     * Widens how far NPCs are seen, as OSRS does in some large arenas (the Doom of Mokhaiotl's
     * fight uses the large NPC update throughout). null puts it back to the world's distance.
     */
    public setNpcViewDistance(distance: number | null): void {
        this.npcViewDistance = distance == null
            ? getNpcViewDistance()
            : Math.max(1, Math.min(MAX_NPC_VIEW_DISTANCE, Math.trunc(distance)));
    }

    public resizeViewDistance(localPlayerCount: number): void {
        if (localPlayerCount >= Player.PREFERRED_LOCAL_PLAYERS) {
            if (this.viewDistance > 1) this.viewDistance--;
            this.viewDistanceQuietCycles = 0;
            return;
        }
        if (++this.viewDistanceQuietCycles < Player.VIEW_DISTANCE_REGROW_CYCLES) {
            return;
        }
        this.viewDistanceQuietCycles = 0;
        if (this.viewDistance < Player.PREFERRED_VIEW_DISTANCE) this.viewDistance++;
    }

    /** Send the legacy loc_merge contract; revision241 consumes it without rendering changes. */
    public mergeObject(object: GameObject, start: number, end: number, bounds: LocMergeBounds): this {
        const location = object.getLocation();
        const merge = {
            ...bounds, locId: object.getId(), tile: { x: location.getX(), y: location.getY() },
            level: location.getZ(), shape: object.getType(), rotation: object.getFace(),
            playerIndex: this.getIndex(), start, end,
        };
        validateLocMerge(merge);
        this.getPacketSender().sendObjectMerge(merge);
        // View membership belongs to the recipient and can be asymmetric at crowded edges.
        World.getPlayers().forEach(viewer => {
            if (viewer !== this && viewer.getLocalPlayers().includes(this)) {
                viewer.getPacketSender().sendObjectMerge(merge);
            }
        });
        return this;
    }

    public getLocalPlayers(): Player[] {
        return this.localPlayers;
    }

    public getLocalNpcs(): NPC[] {
        return this.localNpcs;
    }
    public getInterfaceId(): number {
        return this.interfaceId;
    }

    /** How many modals have opened so far; a new open, even of the same id after a close, moves it. */
    public getInterfaceOpens(): number {
        return this.interfaceOpens;
    }

    public getTeleportStarts(): number {
        return this.teleportStarts;
    }

    public override setTeleporting(teleporting: boolean): void {
        if (teleporting && !this.isTeleportingReturn()) this.teleportStarts++;
        super.setTeleporting(teleporting);
    }

    public setInterfaceId(interfaceId: number): this {
        const previousId = this.interfaceId;
        if (this.interfaceId >= 0 && interfaceId >= 0 && this.interfaceId !== interfaceId) {
            PluginManager.emitCustomEvent("interface:closed", { player: this, interfaceId: this.interfaceId });
        }
        this.interfaceId = interfaceId;
        if (previousId !== interfaceId && interfaceId >= 0) this.interfaceOpens++;
        if (previousId !== interfaceId) {
            PluginManager.emitCustomEvent("interface:changed", { player: this, previousId, interfaceId });
        }
        return this;
    }

    public getRelations(): PlayerRelations {
        return this.relations;
    }

    public isRunningReturn(): boolean {
        return this.isRunning;
    }

    public setRunning(isRunning: boolean): this {
        this.isRunning = isRunning;
        return this;
    }

    /** Content that makes the player walk, by its own key (not saved: content sets it again on login). */
    private readonly walkOnlySources = new Set<string>();

    /**
     * Walk only while any source holds it: every step is a walk, but the run setting (the orb,
     * varp 173) stays as the player left it, as live does with the bedsheet worn (rsprox
     * captures, 20261112T092603-5ab63b4 ticks 1503-1504).
     */
    public setWalkOnly(source: string, walkOnly: boolean): this {
        if (walkOnly) this.walkOnlySources.add(source);
        else this.walkOnlySources.delete(source);
        return this;
    }

    public isWalkOnly(): boolean {
        return this.walkOnlySources.size > 0;
    }

    /** A transformed appearance carries no items, so the equipment tab gets the worn inventory. */
    public setNpcTransformationId(npcTransformationId: number): this {
        super.setNpcTransformationId(npcTransformationId);
        if (npcTransformationId >= 0) {
            this.getEquipment()?.sendWornInventory();
        }
        return this;
    }

    public getFrameUpdater(): FrameUpdater {
        return this.frameUpdater;
    }

    public getBonusManager(): BonusManager {
        return this.bonusManager;
    }

    public getMultiIcon(): number {
        return this.multiIcon;
    }

    public setMultiIcon(multiIcon: number): Player {
        if (this.multiIcon === multiIcon) {
            return this;
        }
        this.multiIcon = multiIcon;
        this.getPacketSender().sendMultiIcon(multiIcon);
        return this;
    }

    public getInventory(): Inventory {
        return this.inventory;
    }

    public getEquipment(): Equipment {
        return this.equipment;
    }

    public getForceMovement(): ForceMovement {
        return this.forceMovement;
    }

    public getForceMovementGeneration(): number {
        return this.forceMovementGeneration;
    }

    public setForceMovement(forceMovement: ForceMovement): Player {
        this.forceMovement = forceMovement;
        if (this.forceMovement != null) {
            this.forceMovementGeneration++;
            this.getUpdateFlag().flag(Flag.FORCED_MOVEMENT);
        }
        return this;
    }

    public getSkillAnimation(): number {
        return this.skillAnimation;
    }

    public setSkillAnimation(animation: number): Player {
        this.skillAnimation = animation;
        return this;
    }

    /** Stand/turn/walk/turn180/turn90cw/turn90ccw/run sequences that replace the weapon's set. */
    public getRenderAnimations(): number[] | null {
        return this.renderAnimations;
    }

    public setRenderAnimations(animations: number[] | null): Player {
        this.renderAnimations = animations;
        return this;
    }

    public getDisplayedEquipment(): ReadonlyMap<number, number> | null {
        return this.displayedEquipment;
    }

    /**
     * Shows other items in some equipment slots without touching the worn equipment, as live
     * shows a magic carpet in the weapon slot for a ride; null shows what is worn again.
     */
    public setDisplayedEquipment(overrides: Record<number, number> | null): Player {
        this.displayedEquipment = overrides
            ? new Map(Object.entries(overrides).map(([slot, itemId]) => [Number(slot), itemId]))
            : null;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
        return this;
    }

    /**
     * Shows other identity kits in some look slots (Appearance.HEAD ... Appearance.FEET) without touching the
     * player's saved look, as live shows a minecart (kit 82, female 83) in the feet slot for a Keldagrim cart
     * ride; null shows the player's own again.
     */
    public setDisplayedKits(overrides: Record<number, number> | null): Player {
        this.displayedKits = overrides
            ? new Map(Object.entries(overrides).map(([slot, kit]) => [Number(slot), kit]))
            : null;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
        return this;
    }

    /** The look the appearance shows: the saved one with any displayed kits over it. */
    public getAppearanceLook(): number[] {
        const look = this.getAppearance().getLook();
        if (!this.displayedKits) return look;
        const shown = look.slice();
        for (const [slot, kit] of this.displayedKits) shown[slot] = kit;
        return shown;
    }

    /**
     * Shows an item in the beard's place, as live shows a Clan wars cape (its cache wearpos is the jaw): `shown`, or
     * `covered` while a helm hides the face. Nothing is worn; null shows the player's own beard again.
     */
    public setDisplayedJaw(items: { shown: number; covered: number } | null): Player {
        this.displayedJaw = items;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
        return this;
    }

    /** The item id shown in the beard's place, or -1 for the player's own beard. */
    public getAppearanceJawItem(): number {
        if (!this.displayedJaw) return -1;
        const head = this.getAppearanceEquipmentIds()[Equipment.HEAD_SLOT];
        const helm = head >= 0 ? CacheDefinitions.getItem(head) : null;
        const covered = helm?.wearPos2 === JAW_WEAR_POS || helm?.wearPos3 === JAW_WEAR_POS;
        return covered ? this.displayedJaw.covered : this.displayedJaw.shown;
    }

    /** The item id each equipment slot shows in the appearance. */
    public getAppearanceEquipmentIds(): number[] {
        return this.getEquipment().getItems().map((item, slot) =>
            this.displayedEquipment?.get(slot) ?? item?.getId?.() ?? -1);
    }

    /** Run energy as a percentage (0-100), for content that works in whole or fractional percent. */
    public getRunEnergy(): number {
        return this.runEnergy / 100;
    }

    public setRunEnergy(runEnergyPercent: number) {
        // A percent read back from units (getRunEnergy, a save, a stash) isn't exact in floating point: 0.29 * 100 is
        // 28.999..., which flooring lost a unit of on every relog. A hair over keeps floor semantics for real fractions.
        this.setRunEnergyUnits(runEnergyPercent * 100 + 1e-6);
    }

    /** Run energy in OSRS units (0-10,000), the precision the formulas and the client use. */
    public getRunEnergyUnits(): number {
        return this.runEnergy;
    }

    public setRunEnergyUnits(units: number) {
        this.runEnergy = Math.max(0, Math.min(GameConstants.RUN_ENERGY_MAX_UNITS, Math.floor(units)));
    }

    public addRunEnergyUnits(units: number) {
        this.setRunEnergyUnits(this.runEnergy + units);
    }

    /**
     * Carried weight in grams: inventory plus equipment, the one total the equipment panel, the
     * run-energy packet and the drain all use. Stackables (coins, runes, notes) weigh nothing
     * (Wiki: Weight, their cache weight is overridden to 0), and plugins can replace a worn
     * slot's weight through "equipment:weights" (graceful's negative weights), so the total
     * can be negative.
     */
    public getCarriedWeightGrams(): number {
        const request = { player: this, slotWeights: {} as Record<number, number> };
        PluginManager.emitCustomEvent("equipment:weights", request);
        const itemGrams = (item: Item | null | undefined): number => {
            if (item == null || item.getId() < 0 || item.getAmount() <= 0) {
                return 0;
            }
            const definition = ItemDefinition.forId(item.getId());
            return definition.isStackable() || definition.isNoted() ? 0 : definition.getWeight();
        };
        let grams = 0;
        const equipment = this.getEquipment().getItems();
        for (let slot = 0; slot < equipment.length; slot++) {
            const override = request.slotWeights[slot];
            if (Number.isFinite(override) && equipment[slot]?.getId() >= 0 && equipment[slot].getAmount() > 0) {
                grams += override * 1000;
            } else {
                grams += itemGrams(equipment[slot]);
            }
        }
        for (const item of this.getInventory().getItems()) {
            grams += itemGrams(item);
        }
        return grams;
    }

    /** Carried weight in whole kilograms, the fraction dropped toward zero as the client shows it. */
    public getWeightKg(): number {
        return Math.trunc(this.getCarriedWeightGrams() / 1000);
    }

    public isDrainingPrayer(): boolean {
        return this.drainingPrayer;
    }

    public setDrainingPrayer(drainingPrayer: boolean) {
        this.drainingPrayer = drainingPrayer;
    }

    public getPrayerPointDrain(): number {
        return this.prayerPointDrain;
    }

    public setPrayerPointDrain(prayerPointDrain: number) {
        this.prayerPointDrain = prayerPointDrain;
    }

    public markFreePrayerTick(): void {
        this.freePrayerTick = true;
    }

    /** Reads and clears the flag in one step so it only ever applies to a single tick. */
    public consumeFreePrayerTick(): boolean {
        const free = this.freePrayerTick;
        this.freePrayerTick = false;
        return free;
    }

    public isPrayerRunOutDeferred(): boolean {
        return this.prayerRunOutDeferred;
    }

    public setPrayerRunOutDeferred(deferred: boolean): void {
        this.prayerRunOutDeferred = deferred;
    }

    public getLastItemPickup(): TickStopwatch {
        return this.lastItemPickup;
    }

    public getCombatSpecial(): CombatSpecial {
        return this.combatSpecial;
    }

    public setCombatSpecial(combatSpecial: CombatSpecial) {
        this.combatSpecial = combatSpecial;
    }

    public getSpellbook() {
        return this.spellbook;
    }

    public setSpellbook(spellbook: MagicSpellbook) {
        this.spellbook = spellbook;
    }

    public getVengeanceTimer(): SecondsTimer {
        return this.vengeTimer;
    }

    public getWildernessLevel(): number {
        return this.wildernessLevel;
    }

    public setWildernessLevel(wildernessLevel: number) {
        this.wildernessLevel = wildernessLevel;
    }

    public isSkulled(): boolean {
        return this.skullTimer > 0;
    }

    /**
     * Counts the skull down a tick; the appearance drops the skull icon on the tick it runs out. It stands still
     * while dying: the items a death keeps follow the skull at the killing blow, not four ticks on.
     */
    public processSkullTimer(): void {
        if (!this.isSkulled() || this.isDying) {
            return;
        }
        // Wiki (Skull (status), 9 December 2021): a skull "cannot disappear during PvP combat". Its last tick waits
        // while a player is this player's target or attacker (the attacker clears six seconds after the last hit),
        // or a player's first hit is still on its way (the attacker is only set when it lands).
        const combat = this.getCombat();
        const inPvpCombat = combat.getTarget?.()?.isPlayer?.() === true || combat.getAttacker?.()?.isPlayer?.() === true
            || combat.getHitQueue?.()?.hasIncomingPlayerHit?.() === true;
        if (this.skullTimer <= 1 && inPvpCombat) {
            return;
        }
        // "player:skull-hold" { player, hold }: a world mode (Deadman) pauses the countdown in instances and when standing still.
        const hold = { player: this, hold: false };
        PluginManager.emitCustomEvent("player:skull-hold", hold);
        if (hold.hold) {
            return;
        }
        if (--this.skullTimer === 0) {
            this.getUpdateFlag().flag(Flag.APPEARANCE);
        }
    }

    public getSkullTimer(): number {
        return this.skullTimer;
    }

    public setSkullTimer(skullTimer: number): void {
        this.skullTimer = skullTimer;
    }

    public getClickDelay(): TickStopwatch {
        return this.clickDelay;
    }

    public getStatus(): PlayerStatus {
        return this.status;
    }

    public setStatus(status: PlayerStatus): Player {
        this.status = status;
        return this;
    }

    public getCurrentBankTab(): number {
        if (!Number.isInteger(this.currentBankTab) || this.currentBankTab < 0 || this.currentBankTab >= Bank.TOTAL_BANK_TABS) {
            this.currentBankTab = 0;
        }
        return this.currentBankTab;
    }

    public setCurrentBankTab(tab: number): Player {
        if (!Number.isInteger(tab) || tab < 0 || tab >= Bank.TOTAL_BANK_TABS) {
            this.currentBankTab = 0;
        } else {
            this.currentBankTab = tab;
        }
        return this;
    }

    public setNoteWithdrawal(noteWithdrawal: boolean): void {
        this.setAttribute(Player.BANK_NOTE_WITHDRAWAL_ATTRIBUTE, noteWithdrawal);
    }

    public withdrawAsNote(): boolean {
        return this.getAttribute(Player.BANK_NOTE_WITHDRAWAL_ATTRIBUTE) === true;
    }

    public setInsertMode(insertMode: boolean): void {
        this.setAttribute(Player.BANK_INSERT_MODE_ATTRIBUTE, insertMode);
    }

    public insertModeReturn(): boolean {
        return this.getAttribute(Player.BANK_INSERT_MODE_ATTRIBUTE) === true;
    }

    public setBankQuantityMode(mode: number): void {
        const quantityMode = Number.isFinite(mode) ? Math.trunc(mode) : 0;
        this.setAttribute(Player.BANK_QUANTITY_MODE_ATTRIBUTE, Math.max(0, Math.min(4, quantityMode)));
    }

    public getBankQuantityMode(): number {
        const mode = Number(this.getAttribute(Player.BANK_QUANTITY_MODE_ATTRIBUTE) ?? 0);
        return Number.isFinite(mode) ? Math.max(0, Math.min(4, Math.trunc(mode))) : 0;
    }

    public setBankCustomQuantity(amount: number): void {
        const quantity = Number.isFinite(amount) ? Math.trunc(amount) : 0;
        this.setAttribute(Player.BANK_CUSTOM_QUANTITY_ATTRIBUTE, Math.max(0, quantity));
    }

    public getBankCustomQuantity(): number {
        const quantity = Number(this.getAttribute(Player.BANK_CUSTOM_QUANTITY_ATTRIBUTE) ?? 0);
        return Number.isFinite(quantity) ? Math.max(0, Math.trunc(quantity)) : 0;
    }

    public getBanks(): Bank[] {
        return this.banks;
    }

    public getBank(index: number): Bank {
        if (!Number.isInteger(index) || index < 0 || index >= Bank.TOTAL_BANK_TABS) {
            index = 0;
        }
        if (this.banks[index] == null) {
            this.banks[index] = new Bank(this);
        }
        return this.banks[index];
    }

    public setBank(index: number, bank: Bank): Player {
        if (!Number.isInteger(index) || index < 0 || index >= Bank.TOTAL_BANK_TABS) {
            index = 0;
        }
        this.banks[index] = bank;
        return this;
    }

    public isSearchingBank(): boolean {
        return this.searchingBank;
    }

    public setSearchingBank(searchingBank: boolean): void {
        this.searchingBank = searchingBank;
    }

    public getSearchSyntax(): string {
        return this.searchSyntax;
    }

    public setSearchSyntax(searchSyntax: string): void {
        this.searchSyntax = searchSyntax;
    }

    public getTrading(): Trading {
        return this.trading;
    }

    public getSailing(): SailingState {
        return this.sailing;
    }

    public setSailing(sailing: SailingState): void {
        this.sailing = sailing;
    }

    public getQuickPrayers(): QuickPrayers {
        return this.quickPrayers;
    }

    public isPlayerBot(): boolean {
        return this.playerBot;
    }

    /**
     * A bot no client is watching: it needs no client packets and wakes no regions. A bot an administrator drives
     * (::botcontrol) has the admin's connection, and a bot the player SDK mirrors has a frame tap, so each gets both, as a
     * player does.
     */
    public isUnwatchedBot(): boolean {
        return this.playerBot && this.getSession?.()?.isObserved?.() !== true;
    }

    public setPlayerBot(playerBot: boolean): void {
        this.playerBot = playerBot;
    }

    /**
     * What the plan a bot runs in sets for it (sdk.plan's `randomEvents` and `fullSpeed`); nothing set is the default for every bot.
     * Meaningless for a real player: only code that already treats a bot apart asks.
     */
    public botRule(name: keyof BotRules): boolean {
        return this.playerBot && this.botRules[name] === true;
    }

    public setBotRules(rules: BotRules): void {
        this.botRules = rules;
    }

    public getSpecialAttackRestore(): SecondsTimer {
        return this.specialAttackRestore;
    }

    public getSkullType(): SkullType {
        return this.skullType;
    }

    public getSkullIconId(): number {
        return this.skullIconOverride ?? this.skullType.getIconId();
    }

    public setSkullIconOverride(iconId: number | null, always = false): void {
        const normalizedIconId = Number.isInteger(iconId) && iconId >= 0 ? iconId : null;
        const normalizedAlways = normalizedIconId !== null && always;
        if (this.skullIconOverride === normalizedIconId && this.skullIconOverrideAlways === normalizedAlways) {
            return;
        }

        this.skullIconOverride = normalizedIconId;
        this.skullIconOverrideAlways = normalizedAlways;
        this.getUpdateFlag().flag(Flag.APPEARANCE);
    }

    /** Whether the skull drawn is one that shows whatever the player's own skull is (risk skulls, the Fight Pits champion's). */
    public hasFixedSkullIcon(): boolean {
        return this.skullIconOverrideAlways;
    }

    /** The skull drawn over the player's head, or -1 for none. */
    public getHeadSkullIcon(): number {
        if (this.skullIconOverrideAlways) {
            return this.skullIconOverride;
        }
        return this.isSkulled() ? this.getSkullIconId() : -1;
    }

    public setSkullType(skullType: SkullType) {
        this.skullType = skullType;
    }

    public getDueling(): Dueling {
        return this.dueling;
    }

    public getAggressionTolerance(): AggressionTolerance {
        return this.aggressionTolerance;
    }

    public getSkill(): any {
        return this.skill;
    }

    public setSkill(skill: any) {
        this.skill = skill;
    }

    public getCreationMenu(): CreationMenu {
        return this.creationMenu;
    }

    public setCreationMenu(creationMenu: CreationMenu): void {
        const previous = this.creationMenu;
        this.creationMenu = creationMenu;
        if (previous && previous !== creationMenu) previous.close?.();
    }

    public getDonatorRights(): DonatorRights {
        return this.donatorRights;
    }

    public setDonatorRights(donatorPrivilege: typeof DonatorRights.NONE): void {
        this.donatorRights = donatorPrivilege;
    }

    public isPlaceholders(): boolean {
        return this.getAttribute(Player.BANK_PLACEHOLDERS_ATTRIBUTE) === true;
    }

    public setPlaceholders(placeholders: boolean): void {
        this.setAttribute(Player.BANK_PLACEHOLDERS_ATTRIBUTE, placeholders);
    }

    public manipulateHit(hit: PendingHit): PendingHit {
        return PluginManager.emitPlayerHitModify(this, hit);
    }

    public getEnteredAmountAction(): EnteredAmountAction {
        return this.enteredAmountAction;
    }

    public setEnteredAmountAction(enteredAmountAction: EnteredAmountAction): void {
        this.enteredAmountAction = enteredAmountAction;
    }

    public getEnteredSyntaxAction(): EnteredSyntaxAction {
        return this.enteredSyntaxAction;
    }

    public setEnteredSyntaxAction(enteredSyntaxAction: EnteredSyntaxAction): void {
        this.enteredSyntaxAction = enteredSyntaxAction;
    }

    public getDialogueManager(): DialogueManager {
        return this.dialogueManager;
    }

    public getWeapon(): WeaponInterfaces {
        return this.weapon;
    }

    public setWeapon(weapon: WeaponInterfaces): void {
        this.weapon = weapon;
    }

    public getFightType(): FightType {
        const resolvedFightType = FightType.resolve(this.fightType);
        if (resolvedFightType) {
            this.fightType = resolvedFightType;
            return resolvedFightType;
        }

        const equippedWeapon = this.getEquipment().getItems()[Equipment.WEAPON_SLOT];
        if (equippedWeapon && equippedWeapon.getId() > 0) {
            const weaponInterface = equippedWeapon.getDefinition()?.getWeaponInterface?.();
            if (weaponInterface) {
                const availableFightTypes = Object.values(weaponInterface.getFightType())
                    .filter((type): type is FightType => type instanceof FightType);
                if (availableFightTypes.length > 0) {
                    this.fightType = availableFightTypes[0];
                    return this.fightType;
                }
            }
        }

        this.fightType = FightType.UNARMED_PUNCH;
        return this.fightType;
    }

    public setFightType(fightType: FightType): void {
        const resolvedFightType = FightType.resolve(fightType);
        if (!resolvedFightType) {
            return;
        }
        this.fightType = resolvedFightType;
    }

    public autoRetaliateReturn(): boolean {
        return this.autoRetaliate;
    }

    public setAutoRetaliate(autoRetaliate: boolean): void {
        this.autoRetaliate = autoRetaliate;
    }

    public isDiscordLoginReturn(): boolean {
        return this.isDiscordLogin;
    }
    public setDiscordLogin(discordLogin: boolean) {
        this.isDiscordLogin = discordLogin;
    }

    public getCachedDiscordAccessToken(): string {
        return this.cachedDiscordAccessToken;
    }

    public setCachedDiscordAccessToken(cachedDiscordAccessToken: string) {
        this.cachedDiscordAccessToken = cachedDiscordAccessToken;
    }

    public climb(down: boolean, location: Location): void {
        this.performAnimation(new Animation(down ? 827 : 828));
        const task = new PlayerTask(1, this.getIndex(), true, () => {
            let ticks = 0;
            ticks++;
            if (ticks === 2) {
                this.moveTo(location);
                task.stop();
            }
        });
        TaskManager.submit(task);
    }
}

class PlayerTask extends Task{
    constructor(n1: number, n2: number, b: boolean, private readonly execFunc: Function){
        super(n1, n2, b)
    }
    execute(): void {
        this.execFunc();
    }
    
}
