import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { NavigationButton } from "@runelite/client/ui/NavigationButton";
import sidebarIcon from "./icon.png";
import { imageIcon, runeliteImage } from "@runelite/client/ui/runeliteImages";
import { IndexType } from "../../../rs/cache/IndexType";
import { OVERALL_ICON_SPRITE, skillIconSprite } from "../../../rs/skill/skillIcons";
import { MAX_XP, SKILL_NAME, getXpForLevel, type SkillId } from "../../../rs/skill/skills";
import { SpriteLoader } from "../../../rs/sprite/SpriteLoader";
import { spriteToCanvas } from "../../../ui/item/ItemIcon";
import type { OsrsClient } from "../../OsrsClient";
import { skillColorCss } from "./skillColor";
import { XP_PANEL_LABELS, type XpPanelLabel, type XpProgressBarLabel } from "./XpTrackerConfig";
import {
    isActionLabel,
    isCombatSkill,
    panelLabelValue,
    progressBarLabelValue,
    quantityToRSDecimalStack,
} from "./xpState";
import type { XpSkillView, XpTrackerPlugin } from "./XpTrackerPlugin";

/** RuneLite's ColorScheme, as the sidebar panels use it. */
const DARK_GRAY = "rgb(40, 40, 40)";
const DARKER_GRAY = "rgb(30, 30, 30)";
const LIGHT_GRAY = "rgb(165, 165, 165)";
const BAR_BACKGROUND = "rgb(61, 56, 49)";
/** FontManager.getRunescapeSmallFont(): RuneScape Small at 16 (Sidebar.css's variables). */
const FONT = "var(--rl-font-small)";
const FONT_SIZE = "var(--rl-font-size)";
/** A JLabel in that font is 12px tall: RuneLite's rows sit 12px apart. */
const LINE_HEIGHT = "12px";

export type MenuItem = { label: string; run: () => void };
export type MenuState = { x: number; y: number; items: MenuItem[] } | undefined;

const spriteUrls = new Map<number, string>();

/** A cache sprite as a data URL, decoded once. */
export function useSpriteUrl(client: OsrsClient, id: number): string | undefined {
    const [url, setUrl] = useState(() => spriteUrls.get(id));
    useEffect(() => {
        if (url || !client?.cacheSystem) return;
        try {
            const index = client.cacheSystem.getIndex(IndexType.DAT2.sprites);
            const sprite = SpriteLoader.loadIntoIndexedSprite(index, id);
            if (!sprite) return;
            const data = spriteToCanvas(sprite).toDataURL();
            spriteUrls.set(id, data);
            setUrl(data);
        } catch {}
    }, [client, client?.cacheSystem, id, url]);
    return url;
}

function useView(plugin: XpTrackerPlugin) {
    const subscribe = useCallback((listener: () => void) => plugin.subscribe(listener), [plugin]);
    const snapshot = useCallback(() => plugin.getView(), [plugin]);
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** "Key: " in light gray and the value in white (RuneLite's htmlLabel). */
function Label({ name, value }: { name: string; value: string }): JSX.Element {
    if (!name) return <span />;
    return (
        <span style={{ color: LIGHT_GRAY, whiteSpace: "nowrap" }}>
            {name}
            <span style={{ color: "white" }}>{value}</span>
        </span>
    );
}

export function PopupMenu({ menu, close }: { menu: MenuState; close: () => void }): JSX.Element | null {
    const ref = useRef<HTMLDivElement>(null);
    // Kept on screen: a menu opened near the right or bottom edge opens left or up of the pointer.
    useLayoutEffect(() => {
        const element = ref.current;
        if (!menu || !element || typeof window === "undefined") return;
        const { width, height } = element.getBoundingClientRect();
        element.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - width - 4))}px`;
        element.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - height - 4))}px`;
    }, [menu]);
    useEffect(() => {
        if (!menu) return;
        const onDown = () => close();
        window.addEventListener("mousedown", onDown);
        return () => window.removeEventListener("mousedown", onDown);
    }, [menu, close]);
    if (!menu) return null;
    return (
        <div
            ref={ref}
            role="menu"
            style={{
                position: "fixed", left: menu.x, top: menu.y, zIndex: 1000, background: DARKER_GRAY,
                border: "1px solid rgb(60, 60, 60)", padding: "2px 0", minWidth: 140, fontFamily: FONT,
            }}
        >
            {menu.items.map((item) => (
                <div
                    key={item.label}
                    role="menuitem"
                    onMouseDown={(e) => {
                        e.stopPropagation();
                        close();
                        item.run();
                    }}
                    style={{ padding: "4px 10px", color: "white", cursor: "default" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "rgb(50, 50, 50)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "")}
                >
                    {item.label}
                </div>
            ))}
        </div>
    );
}

/** The panel's progress bar: skill colour, level labels, centre label and level markers. */
function ProgressBar({ plugin, view }: { plugin: XpTrackerPlugin; view: XpSkillView }): JSX.Element {
    const { snapshot, paused, skill } = view;
    const config = plugin.config;
    const progress = Math.max(0, Math.min(100, Math.trunc(snapshot.skillProgressToGoal)));
    const center = paused
        ? "Paused"
        : progressBarLabelValue(config.progressBarLabel() as XpProgressBarLabel, snapshot);
    const right = snapshot.endGoalXp === MAX_XP ? "200M" : `Lvl. ${snapshot.endLevel}`;
    const tooltipLabel = config.progressBarTooltipLabel() as XpProgressBarLabel;
    const tooltipValue = progressBarLabelValue(tooltipLabel, snapshot);
    const suffix = tooltipLabel === "PERCENTAGE" ? "of goal" : "till goal lvl";
    const tooltip = isCombatSkill(skill)
        ? `${tooltipValue} ${suffix}`
        : `${snapshot.actionsInSession} Actions done\n${snapshot.actionsPerHour} Actions/hr\n${tooltipValue} ${suffix}`;
    const markers: number[] = [];
    if (config.intermediateLevelMarkers() && snapshot.endLevel - snapshot.startLevel > 1) {
        const span = snapshot.endGoalXp - snapshot.startGoalXp;
        for (let level = snapshot.startLevel + 1; level <= snapshot.endLevel; level++) {
            markers.push(Math.trunc(((getXpForLevel(level) - snapshot.startGoalXp) / span) * 100));
        }
    }
    return (
        <div
            title={tooltip}
            style={{
                position: "relative", height: 16, background: BAR_BACKGROUND, opacity: paused ? 0.5 : 1,
                fontSize: FONT_SIZE, lineHeight: "16px", color: "white", textShadow: "1px 1px 0 black",
            }}
        >
            <div style={{ position: "absolute", inset: 0, width: `${progress}%`, background: skillColorCss(skill) }} />
            {markers.map((m) => (
                <div key={m} style={{ position: "absolute", top: 0, bottom: 0, left: `${m}%`, width: 1, background: "black" }} />
            ))}
            <span style={{ position: "absolute", left: 4 }}>Lvl. {snapshot.startLevel}</span>
            <span style={{ position: "absolute", left: 0, right: 0, textAlign: "center" }}>{center}</span>
            <span style={{ position: "absolute", right: 4 }}>{right}</span>
        </div>
    );
}

function InfoBox({
    plugin, view, openMenu, onDragStart, onDrop,
}: {
    plugin: XpTrackerPlugin;
    view: XpSkillView;
    openMenu: (e: React.MouseEvent, items: MenuItem[]) => void;
    onDragStart: () => void;
    onDrop: () => void;
}): JSX.Element {
    const { skill, snapshot, compact } = view;
    const client = plugin.getClient();
    const icon = useSpriteUrl(client, skillIconSprite(skill));
    const config = plugin.config;
    const labels = [config.xpPanelLabel1(), config.xpPanelLabel2(), config.xpPanelLabel3(), config.xpPanelLabel4()]
        .map((label) => label as XpPanelLabel)
        .map((label) => (isCombatSkill(skill) && isActionLabel(label)
            ? { name: "", value: "" }
            : { name: `${XP_PANEL_LABELS[label]}: `, value: panelLabelValue(label, snapshot) }));
    const items: MenuItem[] = [
        { label: "Reset", run: () => plugin.resetSkillState(skill) },
        { label: "Reset others", run: () => plugin.resetOtherSkillState(skill) },
        { label: "Reset/hr", run: () => plugin.resetSkillPerHour(skill) },
        view.paused
            ? { label: "Unpause", run: () => plugin.pauseSkill(skill, false) }
            : { label: "Pause", run: () => plugin.pauseSkill(skill, true) },
        view.hasOverlay
            ? { label: "Remove from canvas", run: () => plugin.removeOverlay(skill) }
            : { label: "Add to canvas", run: () => plugin.addOverlay(skill) },
    ];
    return (
        <div
            data-skill={SKILL_NAME[skill]}
            draggable
            onDragStart={onDragStart}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            onClick={() => plugin.toggleCompactView(skill)}
            onContextMenu={(e) => openMenu(e, items)}
            style={{
                // XpInfoBox: EmptyBorder(5, 0, 0, 0) above each box.
                background: DARKER_GRAY, marginTop: 5,
                fontFamily: FONT, fontSize: FONT_SIZE, lineHeight: LINE_HEIGHT, cursor: "default",
            }}
        >
            {!compact && (
                // headerPanel: the 35px icon WEST, centred; statsPanel CENTER with EmptyBorder(9, 2, 9, 2).
                <div style={{ display: "flex", alignItems: "center" }}>
                    <div style={{ width: 35, height: 35, flex: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {icon && <img src={icon} alt={SKILL_NAME[skill]} />}
                    </div>
                    {/* DynamicGridLayout(2, 2): columns as wide as their text, spare width shared in
                        proportion, which is what an auto table layout does. */}
                    <div style={{ flex: 1, padding: "9px 2px" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <tbody>
                                {[0, 2].map((row) => (
                                    <tr key={row}>
                                        {[row, row + 1].map((i) => (
                                            <td key={i} style={{ padding: 0, lineHeight: LINE_HEIGHT, verticalAlign: "top" }}>
                                                <Label name={labels[i].name} value={labels[i].value} />
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            {/* progressWrapper: EmptyBorder(0, 7, 7, 7), or EmptyBorder(5, 1, 5, 5) when compact. */}
            <div style={{ display: "flex", alignItems: "center", padding: compact ? "5px 5px 5px 1px" : "0 7px 7px 7px" }}>
                {compact && (
                    // RuneLite's small skill icon, centred in a 25x16 box WEST of the bar.
                    <div style={{ width: 25, height: 16, flex: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={runeliteImage(`skill_icons_small/${SKILL_NAME[skill].toLowerCase()}.png`)} alt={SKILL_NAME[skill]} />
                    </div>
                )}
                <div style={{ flex: 1 }}>
                    <ProgressBar plugin={plugin} view={view} />
                </div>
            </div>
        </div>
    );
}

/** RuneLite's XpPanel: the overall row and one info box per skill trained this session. */
export function XpPanel({ plugin }: { plugin: XpTrackerPlugin }): JSX.Element {
    const view = useView(plugin);
    const [menu, setMenu] = useState<MenuState>();
    const [dragging, setDragging] = useState<SkillId>();
    const overallIcon = useSpriteUrl(plugin.getClient(), OVERALL_ICON_SPRITE);
    const close = useCallback(() => setMenu(undefined), []);
    const openMenu = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY, items });
    }, []);
    const overallItems = useMemo<MenuItem[]>(() => [
        { label: "Reset All", run: () => plugin.resetAndInitState() },
        { label: "Reset All/hr", run: () => plugin.resetAllSkillsPerHour() },
        { label: "Pause All", run: () => plugin.pauseAllSkills(true) },
        { label: "Unpause All", run: () => plugin.pauseAllSkills(false) },
    ], [plugin]);
    const drop = (target: SkillId) => {
        if (dragging === undefined || dragging === target) return;
        const order = view.skills.map((s) => s.skill).filter((s) => s !== dragging);
        order.splice(order.indexOf(target), 0, dragging);
        plugin.setOrder(order);
        setDragging(undefined);
    };

    return (
        // XpPanel: EmptyBorder(6, 6, 6, 6); boxes space themselves with their own top border.
        <div className="rl-sidebar-panel-content" style={{ background: DARK_GRAY, padding: 6, gap: 0, fontFamily: FONT }}>
            {view.overall.gained === 0 ? (
                // PluginErrorPanel: EmptyBorder(50, 10, 0, 10), JShadowedLabels: white title over a Color.GRAY description.
                <div style={{ textAlign: "center", padding: "50px 10px 0", color: "rgb(128, 128, 128)", textShadow: "1px 1px 0 black" }}>
                    <div style={{ color: "white", fontFamily: "var(--rl-font)" }}>Exp trackers</div>
                    <div>You have not gained experience yet.</div>
                </div>
            ) : (
                <div
                    onContextMenu={(e) => openMenu(e, overallItems)}
                    // overallPanel: EmptyBorder(10, 10, 10, 10); overallInfo: EmptyBorder(0, 10, 0, 0).
                    style={{ display: "flex", alignItems: "center", background: DARKER_GRAY, padding: 10, lineHeight: LINE_HEIGHT }}
                >
                    {overallIcon && <img src={overallIcon} alt="Overall" />}
                    <div style={{ display: "flex", flexDirection: "column", paddingLeft: 10 }}>
                        <Label name="Gained: " value={quantityToRSDecimalStack(view.overall.gained)} />
                        <Label name="Per hour: " value={quantityToRSDecimalStack(view.overall.perHour)} />
                    </div>
                </div>
            )}
            {view.skills.map((skill) => (
                <InfoBox
                    key={skill.skill}
                    plugin={plugin}
                    view={skill}
                    openMenu={openMenu}
                    onDragStart={() => setDragging(skill.skill)}
                    onDrop={() => drop(skill.skill)}
                />
            ))}
            <PopupMenu menu={menu} close={close} />
        </div>
    );
}

/** RuneLite's nav button: "XP Tracker", priority 2. */
export function createXpTrackerNavigationButton(plugin: XpTrackerPlugin): NavigationButton {
    return NavigationButton.builder()
        .tooltip("XP Tracker")
        .icon(imageIcon(sidebarIcon))
        .priority(2)
        .panel(() => <XpPanel plugin={plugin} />)
        .build();
}
