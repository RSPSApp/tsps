import { ConfigGroup, ConfigItem, ConfigSection } from "./ConfigItem";
import { FontType } from "./FontType";
import { dockedMinWidth, dockedPanelFits } from "../ui/SidebarLayout";

export const SidebarMode = { Docked: "docked", Overlay: "overlay" } as const;
export type SidebarModeValue = (typeof SidebarMode)[keyof typeof SidebarMode];

/**
 * The client's own settings, RuneLite's `RuneLiteConfig` (group `runelite`, which also holds
 * each plugin's on/off key). The plugin hub opens them from its pinned client row.
 */
export const RuneLiteConfig = ConfigGroup("runelite", {
    portraitMode: ConfigItem<boolean>({
        keyName: "portraitmode",
        name: "Portrait Mode",
        description: "Allow upright play on mobile with chat at the top and controls at the bottom.",
        default: true,
        position: 0.75,
    }),
    showProtocolCompatibilityNotices: ConfigItem<boolean>({
        keyName: "showProtocolCompatibilityNotices",
        name: "Show protocol compatibility notices",
        description: "Show compatibility notices in the game for three seconds. Incompatible worlds still cannot log in when notices are hidden.",
        default: true,
        position: 1,
    }),
    sidebarMode: ConfigItem<SidebarModeValue>({
        keyName: "sidebarMode",
        name: "Sidebar panels",
        description:
            "Docked: panels open beside the game, which narrows to make room, as in RuneLite. Overlay: panels open over the game.",
        enum: SidebarMode,
        default: SidebarMode.Docked,
        position: 0,
        // A window too narrow for the game beside a panel overlays whatever is chosen here.
        warning: (configManager): string | undefined => {
            if (typeof window === "undefined") return undefined;
            const largeIcons = configManager.getConfig(RuneLiteConfig).largeSidebarIcons();
            return dockedPanelFits(window.innerWidth, largeIcons)
                ? undefined
                : `This window is narrower than ${Math.ceil(dockedMinWidth(largeIcons))} px, so panels open over the game.`;
        },
    }),
    largeSidebarIcons: ConfigItem<boolean>({
        keyName: "largeSidebarIcons",
        name: "Large sidebar icons",
        description:
            "Draws the sidebar's icon strip half as big again, for high-resolution screens. Off keeps RuneLite's proportions.",
        default: false,
        position: 0.5,
    }),
    /** The plugin hub's starred plugins, by name, comma-separated (RuneLite's `pinnedPlugins`). */
    pinnedPlugins: ConfigItem<string>({
        keyName: "pinnedPlugins",
        name: "Pinned plugins",
        hidden: true,
        default: "",
    }),
    dynamicOverlayFont: ConfigItem<FontType>({
        keyName: "fontType",
        name: "Dynamic overlay font",
        description: "Configures what font is used for in-game overlays such as player name, ground items, etc.",
        fontType: true,
        default: FontType.SMALL,
        position: 30,
        section: "overlaySettings",
    }),
    tooltipFont: ConfigItem<FontType>({
        keyName: "tooltipFontType",
        name: "Tooltip font",
        description: "Configures what font is used for in-game tooltips such as food stats, NPC names, etc.",
        fontType: true,
        default: FontType.SMALL,
        position: 31,
        section: "overlaySettings",
    }),
    interfaceFont: ConfigItem<FontType>({
        keyName: "interfaceFontType",
        name: "Interface font",
        description:
            "Configures what font is used for in-game interface overlays such as panels, opponent info, clue scrolls etc.",
        fontType: true,
        default: FontType.REGULAR,
        position: 32,
        section: "overlaySettings",
    }),
    infoboxFont: ConfigItem<FontType>({
        keyName: "infoboxFontType",
        name: "Infobox font",
        description: "Configures what font is used for infoboxes.",
        fontType: true,
        default: FontType.REGULAR,
        position: 33,
        section: "overlaySettings",
    }),
    infoBoxSize: ConfigItem<number>({
        keyName: "infoBoxSize",
        name: "Infobox size",
        description: "Configures the size of each infobox in pixels.",
        units: "px",
        range: { min: 2 },
        default: 35,
        position: 42,
        section: "overlaySettings",
    }),
    infoBoxTextOutline: ConfigItem<boolean>({
        keyName: "infoBoxTextOutline",
        name: "Outline infobox text",
        description: "Draw a full outline instead of a simple shadow for infobox text.",
        default: false,
        position: 43,
        section: "overlaySettings",
    }),
    overlayBackgroundColor: ConfigItem<number>({
        keyName: "overlayBackgroundColor",
        name: "Overlay color",
        description: "Configures the background color of infoboxes and overlays.",
        color: true,
        alpha: true,
        // ComponentConstants.STANDARD_BACKGROUND_COLOR
        default: 0x9c463d32,
        position: 44,
        section: "overlaySettings",
    }),
}, {
    sections: {
        overlaySettings: ConfigSection({ name: "Overlay settings", position: 2 }),
    },
});
