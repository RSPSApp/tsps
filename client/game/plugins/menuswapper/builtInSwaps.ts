import { MenuTargetType } from "../../../rs/MenuEntry";
import { asLeftClickEntry, type SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import {
    ArdougneCloakMode,
    DesertAmuletMode,
    FairyRingMode,
    HouseMode,
    KaramjaGlovesMode,
    MorytaniaLegsMode,
    RadasBlessingMode,
    StairsMode,
} from "./MenuEntrySwapperConfig";

/** The settings the built-in swaps read (RuneLite's MenuEntrySwapperConfig accessors). */
export interface BuiltInSwapSettings {
    swapAbyssTeleport: boolean;
    swapBank: boolean;
    swapExchange: boolean;
    swapHelp: boolean;
    swapAssignment: boolean;
    swapPay: boolean;
    swapTrade: boolean;
    swapTravel: boolean;
    swapQuick: boolean;
    swapEssenceMineTeleport: boolean;
    swapDepositItems: boolean;
    swapTemporossLeave: boolean;
    swapHarpoon: boolean;
    swapBait: boolean;
    swapHomePortal: HouseMode;
    swapFairyRing: FairyRingMode;
    swapBoxTrap: boolean;
    swapChase: boolean;
    swapBirdhouseEmpty: boolean;
    swapAdmire: boolean;
    swapJewelleryBox: boolean;
    swapPortalNexus: boolean;
    swapPrivate: boolean;
    swapPick: boolean;
    swapTeleToPoh: boolean;
    swapTeleportItem: boolean;
    swapArdougneCloakMode: ArdougneCloakMode;
    swapKaramjaGlovesMode: KaramjaGlovesMode;
    swapRadasBlessingMode: RadasBlessingMode;
    swapMorytaniaLegsMode: MorytaniaLegsMode;
    swapDesertAmuletMode: DesertAmuletMode;
    swapBones: boolean;
    swapHerbs: boolean;
    swapStairsLeftClick: StairsMode;
    swapStairsShiftClick: StairsMode;
}

type Enabled = (settings: BuiltInSwapSettings, shift: boolean) => boolean;

/** RuneLite's Swap: on an entry with `option` whose target passes, bring up `swapped`. */
interface Swap {
    target: (target: string) => boolean;
    swapped: string;
    enabled: Enabled;
    /** Strict: the swapped option is equal, else it only contains `swapped`. */
    strict: boolean;
}

const ESSENCE_MINE_NPCS = new Set(["aubury", "archmage sedridor", "wizard distentor", "wizard cromperty", "brimstail"]);
const TEMPOROSS_NPCS = new Set(["captain dudi", "captain pudi", "first mate deri", "first mate peri"]);

const any = () => true;
const SWAPS = new Map<string, Swap[]>();

function add(option: string, target: (target: string) => boolean, swapped: string, enabled: Enabled, strict: boolean) {
    const list = SWAPS.get(option) ?? [];
    list.push({ target, swapped, enabled, strict });
    SWAPS.set(option, list);
}
/** swap(option, swapped, enabled), or swap(option, target, swapped, enabled) for one target. */
function swap(option: string, a: string | ((t: string) => boolean), b: string | Enabled, c?: Enabled) {
    if (c === undefined) add(option, any, a as string, b as Enabled, true);
    else add(option, typeof a === "string" ? (t) => t === a : a, b as string, c, true);
}
const swapContains = (option: string, swapped: string, enabled: Enabled) => add(option, any, swapped, enabled, false);

const on = (key: keyof BuiltInSwapSettings): Enabled => (s) => s[key] === true;

// RuneLite's setupSwaps, in its order (the first that applies to an entry wins); the UI swaps
// (Grand Exchange, shops, tanning) are left out.
swap("talk-to", "mage of zamorak", "teleport", on("swapAbyssTeleport"));
swap("talk-to", "bank", on("swapBank"));
swap("talk-to", "exchange", on("swapExchange"));
swap("talk-to", "help", on("swapHelp"));
// make sure assignment swap is higher priority than trade swap for slayer masters
swap("talk-to", "assignment", on("swapAssignment"));
// make sure pay swaps are higher priority than trade swap for farmers
swap("talk-to", "pay", on("swapPay"));
swapContains("talk-to", "pay (", on("swapPay"));
swap("talk-to", "trade", on("swapTrade"));
swap("talk-to", "trade-with", on("swapTrade"));
swap("talk-to", "shop", on("swapTrade"));
for (const travel of [
    "travel", "pay-fare", "charter", "take-boat", "fly", "jatizso", "neitiznot", "rellekka", "ungael",
    "pirate's cove", "waterbirth island", "island of stone", "miscellania", "follow", "transport",
]) {
    swap("talk-to", travel, on("swapTravel"));
}
swap("talk-to", "quick-travel", on("swapQuick"));
swap("talk-to", (t) => ESSENCE_MINE_NPCS.has(t), "teleport", on("swapEssenceMineTeleport"));
swap("talk-to", "deposit-items", on("swapDepositItems"));
swap("talk-to", (t) => TEMPOROSS_NPCS.has(t), "leave", on("swapTemporossLeave"));

swap("pass", "energy barrier", "pay-toll(2-ecto)", on("swapTravel"));
swap("open", "gate", "pay-toll(10gp)", on("swapTravel"));

swap("inspect", "trapdoor", "travel", on("swapTravel"));
swap("board", "travel cart", "pay-fare", on("swapTravel"));

swap("board", "sacrificial boat", "quick-board", on("swapQuick"));

swap("cage", "harpoon", on("swapHarpoon"));
swap("big net", "harpoon", on("swapHarpoon"));
swap("net", "harpoon", on("swapHarpoon"));

swap("lure", "bait", on("swapBait"));
swap("net", "bait", on("swapBait"));
swap("small net", "bait", on("swapBait"));

swap("enter", "portal", "home", (s) => s.swapHomePortal === HouseMode.HOME);
swap("enter", "portal", "build mode", (s) => s.swapHomePortal === HouseMode.BUILD_MODE);
swap("enter", "portal", "friend's house", (s) => s.swapHomePortal === HouseMode.FRIENDS_HOUSE);

for (const option of ["zanaris", "tree"]) {
    swapContains(option, "last-destination", (s) => s.swapFairyRing === FairyRingMode.LAST_DESTINATION);
    swapContains(option, "configure", (s) => s.swapFairyRing === FairyRingMode.CONFIGURE);
}
swapContains("configure", "last-destination", (s) =>
    s.swapFairyRing === FairyRingMode.LAST_DESTINATION || s.swapFairyRing === FairyRingMode.ZANARIS);
swapContains("tree", "zanaris", (s) => s.swapFairyRing === FairyRingMode.ZANARIS);

swap("check", "reset", on("swapBoxTrap"));
swap("dismantle", "reset", on("swapBoxTrap"));
swap("take", "lay", on("swapBoxTrap"));

swap("pick-up", "chase", on("swapChase"));

swap("interact", (t) => t.endsWith("birdhouse"), "empty", on("swapBirdhouseEmpty"));

swap("enter", "quick-enter", on("swapQuick"));
swap("enter-crypt", "quick-enter", on("swapQuick"));
swap("ring", "quick-start", on("swapQuick"));
swap("pass", "quick-pass", on("swapQuick"));
swap("pass", "quick pass", on("swapQuick"));
swap("open", "quick-open", on("swapQuick"));
swap("climb-down", "quick-start", on("swapQuick"));
swap("climb-down", "pay", on("swapQuick"));

swap("admire", "teleport", on("swapAdmire"));
swap("admire", "spellbook", on("swapAdmire"));
swap("admire", "perks", on("swapAdmire"));

for (const destination of [
    "emir's arena", "castle wars", "ferox enclave", "fortis colosseum", "burthorpe", "barbarian outpost",
    "corporeal beast", "tears of guthix", "wintertodt camp", "warriors' guild", "champions' guild", "monastery",
    "ranging guild", "fishing guild", "mining guild", "crafting guild", "cooking guild", "woodcutting guild",
    "farming guild", "miscellania", "grand exchange", "falador park", "dondakan's rock", "edgeville", "karamja",
    "draynor village", "al kharid",
]) {
    swap("teleport menu", destination, on("swapJewelleryBox"));
}

for (const location of [
    "annakarl", "ape atoll dungeon", "ardougne", "barrows", "battlefront", "camelot", "carrallanger",
    "catherby", "cemetery", "draynor manor", "falador", "fenkenstrain's castle", "fishing guild", "ghorrock",
    "grand exchange", "great kourend", "harmony island", "kharyrll", "lumbridge", "arceuus library",
    "lunar isle", "marim", "mind altar", "salve graveyard", "seers' village", "senntisten", "troll stronghold",
    "varrock", "watchtower", "waterbirth island", "weiss", "west ardougne", "yanille",
]) {
    swap(location, "portal nexus", "teleport menu", on("swapPortalNexus"));
}

swap("shared", "private", on("swapPrivate"));

swap("pick", "pick-lots", on("swapPick"));

swap("wear", "tele to poh", on("swapTeleToPoh"));

swap("wear", "rub", on("swapTeleportItem"));
swap("wear", "teleport", on("swapTeleportItem"));
swap("wield", "teleport", on("swapTeleportItem"));
swap("wield", "invoke", on("swapTeleportItem"));
swap("wear", "teleports", on("swapTeleportItem"));

swap("wear", "farm teleport", (s) => s.swapArdougneCloakMode === ArdougneCloakMode.FARM);
swap("wear", "monastery teleport", (s) => s.swapArdougneCloakMode === ArdougneCloakMode.MONASTERY);

swap("wear", "gem mine", (s) => s.swapKaramjaGlovesMode === KaramjaGlovesMode.GEM_MINE);
swap("wear", "slayer master", (s) => s.swapKaramjaGlovesMode === KaramjaGlovesMode.SLAYER_MASTER);

swap("equip", "kourend woodland", (s) => s.swapRadasBlessingMode === RadasBlessingMode.KOUREND_WOODLAND);
swap("equip", "mount karuulm", (s) => s.swapRadasBlessingMode === RadasBlessingMode.MOUNT_KARUULM);

swap("wear", "ecto teleport", (s) => s.swapMorytaniaLegsMode === MorytaniaLegsMode.ECTOFUNTUS);
swap("wear", "burgh teleport", (s) => s.swapMorytaniaLegsMode === MorytaniaLegsMode.BURGH_DE_ROTT);

swap("wear", "nardah", (s) => s.swapDesertAmuletMode === DesertAmuletMode.NARDAH);
swap("wear", "kalphite cave", (s) => s.swapDesertAmuletMode === DesertAmuletMode.KALPHITE_CAVE);

swap("bury", "use", on("swapBones"));

swap("clean", "use", on("swapHerbs"));

const stairs = (s: BuiltInSwapSettings, shift: boolean) => (shift ? s.swapStairsShiftClick : s.swapStairsLeftClick);
swap("climb", "climb-up", (s, shift) => stairs(s, shift) === StairsMode.CLIMB_UP);
swap("climb", "climb-down", (s, shift) => stairs(s, shift) === StairsMode.CLIMB_DOWN);

/** Text.removeTags(...).toLowerCase(), as RuneLite compares options and targets. */
const plain = (text: string | undefined) => String(text ?? "").replace(/<[^>]*>/g, "").toLowerCase();

/**
 * RuneLite's built-in swaps, on a menu in display order (top first). RuneLite walks its entries
 * bottom up; on an entry whose option has swaps, the first enabled one whose option is below it
 * on the same target (the nearest one) trades places with it. Only an NPC with the hint arrow
 * (it usually needs Talk-to for a clue) is left as it is.
 */
export function applyBuiltInSwaps(
    entries: SimpleMenuEntry[],
    settings: BuiltInSwapSettings,
    shift: boolean,
    hintArrowNpc?: number,
    /**
     * The player's own swap, checked first for each entry as RuneLite's swapMenuEntry does; it may
     * rearrange `out` and returns true when the entry's built-in swaps are to be skipped.
     */
    custom?: (out: SimpleMenuEntry[], index: number) => boolean,
): SimpleMenuEntry[] {
    const out = entries.slice();
    for (let index = out.length - 1; index >= 0; index--) {
        if (custom?.(out, index)) continue;
        const entry = out[index];
        const swaps = SWAPS.get(plain(entry.option));
        if (!swaps) continue;
        if (hintArrowNpc !== undefined && entry.targetType === MenuTargetType.NPC && entry.npcServerId === hintArrowNpc) continue;
        const target = plain(entry.target);
        for (const rule of swaps) {
            if (!rule.target(target) || !rule.enabled(settings, shift)) continue;
            const found = findBelow(out, index, rule.swapped, target, rule.strict);
            if (found < 0) continue;
            // Item op4/op5 are low priority (right-click only); RuneLite makes both normal ops.
            out[index] = asLeftClickEntry(out[found]);
            out[found] = asLeftClickEntry(entry);
            break;
        }
    }
    return out;
}

/** The nearest entry below `index` with the option (strict) or containing it, on the same target. */
function findBelow(entries: SimpleMenuEntry[], index: number, option: string, target: string, strict: boolean): number {
    for (let i = index + 1; i < entries.length; i++) {
        const entryOption = plain(entries[i].option);
        if ((strict ? entryOption === option : entryOption.includes(option)) && plain(entries[i].target) === target) return i;
    }
    return -1;
}
