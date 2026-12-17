import { useEffect, useState } from "react";

import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import {
    RuneLiteConfig,
    SidebarMode,
    type SidebarModeValue,
} from "@runelite/client/config/RuneLiteConfig";
import { dockedPanelFits } from "@runelite/client/ui/SidebarLayout";

function windowWidth(): number {
    return typeof window === "undefined" ? Infinity : window.innerWidth;
}

export interface SidebarLayoutState {
    mode: SidebarModeValue;
    /** "Large sidebar icons" (never on mobile, whose strip has its own size). */
    largeIcons: boolean;
}

/**
 * How panels open: the "Sidebar panels" setting, except that a window too narrow to fit the game
 * beside a docked panel, and mobile, always overlay. The setting's own row says when that is so.
 */
export function useSidebarMode(configManager: ConfigManager, mobile: boolean): SidebarLayoutState {
    const config = configManager.getConfig(RuneLiteConfig);
    const [setting, setSetting] = useState<SidebarModeValue>(() => config.sidebarMode());
    const [large, setLarge] = useState<boolean>(() => config.largeSidebarIcons());
    const [width, setWidth] = useState(windowWidth);

    useEffect(
        () =>
            configManager.addListener((event) => {
                if (event.getGroup() !== RuneLiteConfig.group) return;
                setSetting(config.sidebarMode());
                setLarge(config.largeSidebarIcons());
            }),
        [configManager, config],
    );
    useEffect(() => {
        const onResize = (): void => setWidth(windowWidth());
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    const largeIcons = large && !mobile;
    const mode = mobile || !dockedPanelFits(width, largeIcons) ? SidebarMode.Overlay : setting;
    return { mode, largeIcons };
}
