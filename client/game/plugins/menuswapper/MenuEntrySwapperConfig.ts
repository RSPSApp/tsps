import { ConfigGroup, ConfigItem, ConfigSection } from "@runelite/client/config/ConfigItem";

export enum ArdougneCloakMode {
    WEAR = "WEAR",
    MONASTERY = "MONASTERY",
    FARM = "FARM",
}

export enum KaramjaGlovesMode {
    WEAR = "WEAR",
    GEM_MINE = "GEM_MINE",
    SLAYER_MASTER = "SLAYER_MASTER",
}

export enum MorytaniaLegsMode {
    WEAR = "WEAR",
    ECTOFUNTUS = "ECTOFUNTUS",
    BURGH_DE_ROTT = "BURGH_DE_ROTT",
}

export enum RadasBlessingMode {
    EQUIP = "EQUIP",
    KOUREND_WOODLAND = "KOUREND_WOODLAND",
    MOUNT_KARUULM = "MOUNT_KARUULM",
}

export enum DesertAmuletMode {
    WEAR = "WEAR",
    NARDAH = "NARDAH",
    KALPHITE_CAVE = "KALPHITE_CAVE",
}

export enum FairyRingMode {
    ZANARIS = "ZANARIS",
    LAST_DESTINATION = "LAST_DESTINATION",
    CONFIGURE = "CONFIGURE",
    OFF = "OFF",
}

export enum HouseMode {
    ENTER = "ENTER",
    HOME = "HOME",
    BUILD_MODE = "BUILD_MODE",
    FRIENDS_HOUSE = "FRIENDS_HOUSE",
}

export enum StairsMode {
    CLIMB = "CLIMB",
    CLIMB_UP = "CLIMB_UP",
    CLIMB_DOWN = "CLIMB_DOWN",
}

/** What the dropdowns show: RuneLite's enum toString, else Text.titleCase of the name. */
const labels = (values: Record<string, string>) =>
    Object.fromEntries(Object.keys(values).map((name) => [name, ENUM_LABELS[name] ?? titleCase(name)]));
const ENUM_LABELS: Record<string, string> = {
    "BURGH_DE_ROTT": "Burgh de Rott",
    "LAST_DESTINATION": "Last-Destination",
    "BUILD_MODE": "Build mode",
    "FRIENDS_HOUSE": "Friend's House"
};
const titleCase = (name: string) => name.toLowerCase().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/**
 * RuneLite's MenuEntrySwapperConfig: keys, names, descriptions, defaults and order as in RuneLite
 * (its panel sorts by position, then name). The UI swaps and "Remove dead NPC menus" are not here yet.
 */
export const MenuEntrySwapperConfig = ConfigGroup(
    "menuentryswapper",
    {
        leftClickCustomization: ConfigItem({
            name: "Customizable left-click",
            description: "Allows customization of left-clicks on items.",
            section: "items",
            default: true,
        }),
        shiftClickCustomization: ConfigItem({
            name: "Customizable shift-click",
            description: "Allows customization of shift-clicks on items.",
            section: "items",
            default: true,
        }),
        swapArdougneCloakMode: ConfigItem<ArdougneCloakMode>({
            keyName: "swapArdougneCloak",
            name: "Ardougne cloak",
            description: "Swap Wear with Monastery teleport or Farm teleport on the Ardougne cloak.",
            section: "items",
            enum: ArdougneCloakMode,
            enumLabels: labels(ArdougneCloakMode),
            default: ArdougneCloakMode.WEAR,
        }),
        swapBones: ConfigItem({
            name: "Bury",
            description: "Swap Bury with Use on bones.",
            section: "items",
            default: false,
        }),
        swapHerbs: ConfigItem({
            name: "Clean",
            description: "Swap Clean with Use on herbs.",
            section: "items",
            default: false,
        }),
        swapDesertAmuletMode: ConfigItem<DesertAmuletMode>({
            keyName: "swapDesertAmulet",
            name: "Desert amulet",
            description: "Swap Wear with the Nardah or Kalphite cave teleport on Desert amulet 4.",
            section: "items",
            enum: DesertAmuletMode,
            enumLabels: labels(DesertAmuletMode),
            default: DesertAmuletMode.WEAR,
        }),
        swapKaramjaGlovesMode: ConfigItem<KaramjaGlovesMode>({
            keyName: "swapKaramjaGloves",
            name: "Karamja gloves",
            description: "Swap Wear with the Gem Mine or the Slayer master teleport on the Karamja gloves 3 and 4.",
            section: "items",
            enum: KaramjaGlovesMode,
            enumLabels: labels(KaramjaGlovesMode),
            default: KaramjaGlovesMode.WEAR,
        }),
        swapMorytaniaLegsMode: ConfigItem<MorytaniaLegsMode>({
            keyName: "swapMorytaniaLegs",
            name: "Morytania legs",
            description: "Swap Wear with the Ectofuntus or Burgh de Rott teleport on the Morytania legs.",
            section: "items",
            enum: MorytaniaLegsMode,
            enumLabels: labels(MorytaniaLegsMode),
            default: MorytaniaLegsMode.WEAR,
        }),
        swapRadasBlessingMode: ConfigItem<RadasBlessingMode>({
            keyName: "swapRadasBlessing",
            name: "Rada's blessing",
            description: "Swap Equip with the Woodland or Mount Karuulm teleport on Rada's blessing.",
            section: "items",
            enum: RadasBlessingMode,
            enumLabels: labels(RadasBlessingMode),
            default: RadasBlessingMode.EQUIP,
        }),
        swapTeleToPoh: ConfigItem({
            name: "Tele to POH",
            description: "Swap Wear with Tele to POH on the construction cape.",
            section: "items",
            default: false,
        }),
        swapTeleportItem: ConfigItem({
            name: "Teleport item",
            description: "Swap Wear and Wield with Rub, Teleport, and Invoke.",
            section: "items",
            default: false,
        }),
        npcCustomization: ConfigItem({
            keyName: "npcLeftClickCustomization",
            name: "Customizable left- and shift-click",
            description: "Allows customization of left-clicks on NPCs.",
            section: "npcs",
            default: true,
        }),
        npcShiftClickWalkHere: ConfigItem({
            name: "Shift-click Walk here",
            description: "Swaps Walk here on shift-click on all NPCs.",
            section: "npcs",
            default: false,
        }),
        swapAssignment: ConfigItem({
            name: "Assignment",
            description: "Swap Talk-to with Assignment for slayer masters. This will take priority over swapping Trade.",
            section: "npcs",
            default: true,
        }),
        swapBank: ConfigItem({
            keyName: "swapBanker",
            name: "Bank",
            description: "Swap Talk-to with Bank.",
            section: "npcs",
            default: true,
        }),
        swapChase: ConfigItem({
            name: "Chase",
            description: "Allows to left-click your cat to Chase.",
            section: "npcs",
            default: true,
        }),
        swapDepositItems: ConfigItem({
            name: "Deposit items",
            description: "Swap Talk-to with Deposit-items.",
            section: "npcs",
            default: false,
        }),
        swapEssenceMineTeleport: ConfigItem({
            name: "Essence mine teleport",
            description: "Swaps Talk-to with Teleport for NPCs which teleport you to the essence mine.",
            section: "npcs",
            default: false,
        }),
        swapExchange: ConfigItem({
            name: "Exchange",
            description: "Swap Talk-to with Exchange.",
            section: "npcs",
            default: true,
        }),
        swapHelp: ConfigItem({
            name: "Help",
            description: "Swap Talk-to with Help on Arceuus library customers.",
            section: "npcs",
            default: true,
        }),
        swapPay: ConfigItem({
            name: "Pay",
            description: "Swap Talk-to with Pay.",
            section: "npcs",
            default: true,
        }),
        swapAbyssTeleport: ConfigItem({
            name: "Teleport to abyss",
            description: "Swap Talk-to with Teleport for the Mage of Zamorak.",
            section: "npcs",
            default: true,
        }),
        swapTemporossLeave: ConfigItem({
            name: "Tempoross leave",
            description: "Swap Talk-to with Leave after subduing Tempoross.",
            section: "npcs",
            default: false,
        }),
        swapTrade: ConfigItem({
            name: "Trade",
            description: "Swap Talk-to with Trade.",
            section: "npcs",
            default: true,
        }),
        swapTravel: ConfigItem({
            name: "Travel",
            description: "Swap Talk-to with Travel, Take-boat, Pay-fare, Charter, etc.",
            section: "npcs",
            default: true,
        }),
        objectCustomization: ConfigItem({
            keyName: "objectLeftClickCustomization",
            name: "Customizable left- and shift-click",
            description: "Allows customization of left-clicks on objects.",
            section: "objects",
            default: true,
        }),
        objectShiftClickWalkHere: ConfigItem({
            name: "Shift-click Walk here",
            description: "Swaps Walk here on shift-click on all objects.",
            section: "objects",
            default: false,
        }),
        swapAdmire: ConfigItem({
            name: "Admire",
            description: "Swap Admire with Teleport, Spellbook and Perks (max cape) for mounted skill capes.",
            section: "objects",
            default: true,
        }),
        swapBait: ConfigItem({
            name: "Bait",
            description: "Swap Lure and Net with Bait on fishing spots.",
            section: "objects",
            default: false,
        }),
        swapBirdhouseEmpty: ConfigItem({
            name: "Birdhouse",
            description: "Swap Interact with Empty for birdhouses on Fossil Island.",
            section: "objects",
            default: true,
        }),
        swapFairyRing: ConfigItem<FairyRingMode>({
            name: "Fairy ring",
            description: "Swap Zanaris with Last-destination or Configure on fairy rings.",
            section: "objects",
            enum: FairyRingMode,
            enumLabels: labels(FairyRingMode),
            default: FairyRingMode.LAST_DESTINATION,
        }),
        swapHarpoon: ConfigItem({
            name: "Harpoon",
            description: "Swap Cage and N with Harpoon on fishing spots.",
            section: "objects",
            default: false,
        }),
        swapHomePortal: ConfigItem<HouseMode>({
            name: "Home",
            description: "Swap enter with home or build or friend's house on portal.",
            section: "objects",
            enum: HouseMode,
            enumLabels: labels(HouseMode),
            default: HouseMode.HOME,
        }),
        swapJewelleryBox: ConfigItem({
            name: "Jewellery box",
            description: "Swap Teleport with Previous destination on jewellery box.",
            section: "objects",
            default: false,
        }),
        swapPick: ConfigItem({
            name: "Pick",
            description: "Swap Pick with Pick-lots of the Gourd tree in the Chambers of Xeric.",
            section: "objects",
            default: false,
        }),
        swapPortalNexus: ConfigItem({
            name: "Portal nexus",
            description: "Swap Teleport options with Teleport menu on the Portal Nexus",
            section: "objects",
            default: false,
        }),
        swapPrivate: ConfigItem({
            name: "Private",
            description: "Swap Shared with Private on the Chambers of Xeric storage units.",
            section: "objects",
            default: false,
        }),
        swapQuick: ConfigItem({
            name: "Quick pass/open/start/travel",
            description: "Swap Pass with Quick-pass, Open with Quick-open, Ring with Quick-start and Talk-to with Quick-travel.",
            section: "objects",
            default: true,
        }),
        swapBoxTrap: ConfigItem({
            name: "Reset",
            description: "Swap Check with Reset on box trap.",
            section: "objects",
            default: true,
        }),
        swapStairsLeftClick: ConfigItem<StairsMode>({
            name: "Stairs left-click",
            description: "Swap this option when left-clicking stairs. Also works on ladders.",
            section: "objects",
            enum: StairsMode,
            enumLabels: labels(StairsMode),
            default: StairsMode.CLIMB,
        }),
        swapStairsShiftClick: ConfigItem<StairsMode>({
            name: "Stairs shift-click",
            description: "Swap this option when shift-clicking stairs. Also works on ladders.",
            section: "objects",
            enum: StairsMode,
            enumLabels: labels(StairsMode),
            default: StairsMode.CLIMB,
        }),
        groundItemShiftClickWalkHere: ConfigItem({
            name: "Shift-click Walk here",
            description: "Swaps Walk here on shift-click on all ground items.",
            section: "groundItems",
            default: false,
        }),
    },
    {
        sections: {
            items: ConfigSection({ name: "Item swaps", position: 0, closedByDefault: true }),
            npcs: ConfigSection({ name: "NPC swaps", position: 1, closedByDefault: true }),
            objects: ConfigSection({ name: "Object swaps", position: 2, closedByDefault: true }),
            groundItems: ConfigSection({ name: "Ground item swaps", position: 4, closedByDefault: true }),
        },
    },
);
