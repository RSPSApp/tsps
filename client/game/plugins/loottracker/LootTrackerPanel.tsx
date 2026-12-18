import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { NavigationButton } from "@runelite/client/ui/NavigationButton";
import sidebarIcon from "./icon.png";
import { imageIcon, runeliteImage } from "@runelite/client/ui/runeliteImages";
import { getDefinitionArchiveKey } from "../../../custom/archives/ArchivedDefinitionStore";
import { CustomItemRegistry } from "../../../custom/items/CustomItemRegistry";
import { CustomModelRegistry } from "../../../custom/items/CustomModelRegistry";
import { getPaletteRevision } from "../../../rs/util/ColorUtil";
import { ItemIconRenderer } from "../../../ui/item/ItemIconRenderer";
import type { OsrsClient } from "../../OsrsClient";
import { PopupMenu, useSpriteUrl, type MenuItem, type MenuState } from "../xptracker/XpPanel";
import type { LootRecordType, LootTrackerItem, LootTrackerPlugin, LootTrackerState } from "./LootTrackerPlugin";

/** RuneLite's ColorScheme. */
const DARKER_GRAY = "var(--rl-darker-gray)";
const LIGHT_GRAY = "var(--rl-light-gray)";
const INVENTORY_SIDE_ICON = 900;
/** A collapsed box's labels, as RuneLite's applyDimmer (Color.darker(): 70%). */
const DIM_WHITE = "rgb(178, 178, 178)";
const DIM_GRAY = "rgb(115, 115, 115)";
const FONT = "var(--rl-font-small)";
const ITEMS_PER_ROW = 5;
const COINS = 995;
const MAX_STACK = 2_147_483_647;
const ICON_CACHE_MAX = 512;
/** Redraws for a sprite whose model was still downloading (sparse cache), then the text stays. */
const ICON_RETRY_DELAYS = [250, 1000];

/**
 * RuneLite's QuantityFormatter.quantityToStackSize: whole numbers with commas below 10,000, then
 * three significant figures, rounded down, with K, M or B (2,097, 17.6K, 165K, 1.45M, 29.8M).
 */
export function formatQuantity(amount: number): string {
    const value = Math.floor(Number(amount) || 0);
    if (value < 0) return `-${formatQuantity(-value)}`;
    if (value < 10_000) return value.toLocaleString("en-US");
    const suffixes = ["K", "M", "B"];
    let divisor = 1000;
    let index = 0;
    while (index < suffixes.length - 1 && value >= divisor * 1000) {
        divisor *= 1000;
        index++;
    }
    const digits = String(Math.floor(value / divisor)).length;
    const decimals = Math.max(0, 3 - digits);
    const scale = 10 ** decimals;
    const text = (Math.floor((value * scale) / divisor) / scale).toFixed(decimals);
    return (decimals > 0 ? text.replace(/\.?0+$/, "") : text) + suffixes[index];
}

const itemValue = (item: LootTrackerItem) => item.quantity * item.unitPrice;
const itemsValue = (items: readonly LootTrackerItem[]) => items.reduce((sum, item) => sum + itemValue(item), 0);
const byValue = (a: LootTrackerItem, b: LootTrackerItem) => itemValue(b) - itemValue(a) || a.name.localeCompare(b.name);

/** The number the item sprite draws on a stack (ItemIconRenderer's OSRS stack text). */
function stackText(quantity: number): string {
    if (quantity <= 1) return "";
    if (quantity < 100_000) return String(quantity);
    if (quantity < 10_000_000) return `${Math.floor(quantity / 1000)}K`;
    return `${Math.floor(quantity / 1_000_000)}M`;
}

export function itemTooltip(item: LootTrackerItem): string {
    const many = item.quantity > 1;
    const lines = [`${item.name}${many ? ` × ${item.quantity.toLocaleString("en-US")}` : ""}`];
    const ge = itemValue(item);
    if (ge > 0) lines.push(`GE: ${ge.toLocaleString("en-US")} gp${many ? ` (${item.unitPrice.toLocaleString("en-US")} ea)` : ""}`);
    const ha = item.quantity * item.haPrice;
    if (ha > 0 && item.itemId !== COINS) lines.push(`HA: ${ha.toLocaleString("en-US")} gp${many ? ` (${item.haPrice.toLocaleString("en-US")} ea)` : ""}`);
    return lines.join("\n");
}

const iconRenderers = new WeakMap<object, ItemIconRenderer>();
/** Sprite data URLs per item loader, by item, stack text and content revision, least recently used first. */
const iconUrls = new WeakMap<object, Map<string, string>>();

function iconCache(client: OsrsClient | undefined): Map<string, string> | undefined {
    const loader = client?.objTypeLoader;
    if (!loader) return undefined;
    let urls = iconUrls.get(loader);
    if (!urls) iconUrls.set(loader, (urls = new Map()));
    return urls;
}

function cachedIcon(urls: Map<string, string> | undefined, key: string): string | undefined {
    const url = urls?.get(key);
    if (urls && url !== undefined) {
        urls.delete(key);
        urls.set(key, url);
    }
    return url;
}

/** RuneLite's ItemManager.getImage: the 36x32 sprite with its outline, shadow and stack number. */
function renderIcon(client: OsrsClient | undefined, itemId: number, quantity: number): string | undefined {
    const { objTypeLoader, modelLoader, textureLoader } = (client ?? {}) as Partial<OsrsClient>;
    if (!objTypeLoader || !modelLoader || !textureLoader || typeof document === "undefined") return undefined;
    let renderer = iconRenderers.get(objTypeLoader);
    if (!renderer) {
        renderer = new ItemIconRenderer(objTypeLoader, modelLoader, textureLoader, client!.cacheSystem);
        iconRenderers.set(objTypeLoader, renderer);
    }
    const canvas = renderer.renderToCanvas(itemId, quantity, {
        outline: 1,
        shadow: 0x302020,
        quantityMode: quantity > 1 ? 1 : 0,
    });
    return canvas?.toDataURL();
}

function useItemIcon(client: OsrsClient | undefined, itemId: number, rawQuantity: number, retry: number): string | undefined {
    const quantity = Math.min(rawQuantity, MAX_STACK);
    // As ItemIconRenderer keys its own cache: custom items, models, definitions and palette.
    const content = `${CustomItemRegistry.revision}:${CustomModelRegistry.revision}:${getDefinitionArchiveKey()}:${getPaletteRevision()}`;
    const key = `${itemId}:${stackText(quantity)}:${content}`;
    const urls = iconCache(client);
    const [icon, setIcon] = useState<{ key: string; url?: string }>(() => ({ key, url: cachedIcon(urls, key) }));
    const [attempt, setAttempt] = useState(0);
    const loadedCache = client?.loadedCache;
    useEffect(() => setAttempt(0), [client, loadedCache, key, retry]);
    useEffect(() => {
        let url = cachedIcon(urls, key);
        if (!url) {
            try {
                url = renderIcon(client, itemId, quantity);
            } catch {}
            if (url && urls) {
                urls.set(key, url);
                if (urls.size > ICON_CACHE_MAX) urls.delete(urls.keys().next().value as string);
            }
        }
        setIcon((prev) => (prev.key === key && prev.url === url ? prev : { key, url }));
        // A loaded item whose model is still downloading: try again shortly, a bounded number of times.
        if (url || !client?.objTypeLoader || attempt >= ICON_RETRY_DELAYS.length) return;
        const timer = setTimeout(() => setAttempt((n) => n + 1), ICON_RETRY_DELAYS[attempt]);
        return () => clearTimeout(timer);
        // `quantity` only matters through `key`: one sprite serves every stack drawn the same.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [client, urls, loadedCache, key, retry, attempt]);
    return icon.key === key ? icon.url : cachedIcon(urls, key);
}

function ItemCell({ client, item, retry }: { client?: OsrsClient; item: LootTrackerItem; retry: number }): JSX.Element {
    const url = useItemIcon(client, item.itemId, item.quantity, retry);
    return (
        <div className="rl-loot-cell" title={itemTooltip(item)} data-item-id={item.itemId}>
            {url
                ? <img src={url} alt={item.name} draggable={false} />
                : <span className="rl-loot-cell-fallback">{stackText(item.quantity) || item.name}</span>}
        </div>
    );
}

type Box = { id: string; name: string; subtitle?: string; items: readonly LootTrackerItem[]; reset: () => void };

/** RuneLite's LootTrackerBox: a title bar and, unless collapsed, the loot five to a row. */
function LootBox({
    box, collapsed, toggle, openMenu, resetAll, client, retry,
}: {
    box: Box;
    collapsed: boolean;
    toggle: () => void;
    openMenu: (e: React.MouseEvent, items: MenuItem[]) => void;
    resetAll: () => void;
    client?: OsrsClient;
    retry: number;
}): JSX.Element {
    const items = [...box.items].sort(byValue);
    const padding = items.length % ITEMS_PER_ROW === 0 ? 0 : ITEMS_PER_ROW - (items.length % ITEMS_PER_ROW);
    const value = itemsValue(box.items);
    const menu: MenuItem[] = [
        { label: collapsed ? "Expand" : "Collapse", run: toggle },
        { label: "Reset", run: box.reset },
        { label: "Reset All", run: resetAll },
    ];
    return (
        <div className="rl-loot-box" style={{ marginTop: 5 }} onContextMenu={(e) => openMenu(e, menu)}>
            <div className="rl-loot-header" onClick={toggle}>
                <span style={{ color: collapsed ? DIM_WHITE : "white", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {box.name}
                </span>
                {box.subtitle && (
                    <span style={{ color: collapsed ? DIM_GRAY : LIGHT_GRAY, whiteSpace: "nowrap", flexShrink: 0 }}>{box.subtitle}</span>
                )}
                <span style={{ marginLeft: "auto", paddingLeft: 6, color: collapsed ? DIM_GRAY : LIGHT_GRAY, whiteSpace: "nowrap", flexShrink: 0 }}>
                    {`${formatQuantity(value)} gp`}
                </span>
            </div>
            {!collapsed && items.length > 0 && (
                <div className="rl-loot-grid">
                    {items.map((item) => <ItemCell key={item.itemId} client={client} item={item} retry={retry} />)}
                    {Array.from({ length: padding }, (_, i) => <div key={`empty-${i}`} className="rl-loot-cell" />)}
                </div>
            )}
        </div>
    );
}

/** The view a reopened panel comes back to, as RuneLite keeps its panel for the session. */
export const viewMemory: { grouped: boolean; collapsed: Set<string> } = { grouped: true, collapsed: new Set() };

/** A pickpocket's box says so, so it can't be mistaken for the kills' box of the same NPC. */
const boxTitle = (name: string, type: LootRecordType) => type === "pickpocket" ? `${name} (pickpocket)` : name;

function boxesFor(plugin: LootTrackerPlugin, state: LootTrackerState, grouped: boolean): Box[] {
    if (grouped) {
        return [...state.sources]
            .sort((a, b) => b.lastAt - a.lastAt)
            .map((source) => ({
                id: `source:${source.type}:${source.name}`,
                name: boxTitle(source.name, source.type),
                subtitle: `× ${formatQuantity(source.count)}`,
                items: source.items,
                reset: () => plugin.resetSource(source.name, source.type),
            }));
    }
    return [...state.kills]
        .sort((a, b) => b.timestamp - a.timestamp)
        .map((kill) => ({ id: `kill:${kill.id}`, name: boxTitle(kill.sourceName, kill.type), items: kill.items, reset: () => plugin.resetKill(kill.id) }));
}

/** RuneLite's LootTrackerPanel, without its ignored-items toggle. */
export function LootTrackerPanel({ plugin }: { plugin: LootTrackerPlugin }): JSX.Element {
    const subscribe = useCallback((listener: () => void) => plugin.subscribe(listener), [plugin]);
    const getSnapshot = useCallback(() => plugin.getState(), [plugin]);
    const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const [grouped, setGroupedState] = useState(viewMemory.grouped);
    const [collapsed, setCollapsedState] = useState<ReadonlySet<string>>(viewMemory.collapsed);
    const [menu, setMenu] = useState<MenuState>();
    /** RuneLite's header uses the inventory side-icon sprite (SpriteID.SideIcons.INVENTORY). */
    const headerIcon = useSpriteUrl(plugin.getClient(), INVENTORY_SIDE_ICON);
    const close = useCallback(() => setMenu(undefined), []);
    const openMenu = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY, items });
    }, []);
    const setGrouped = (value: boolean) => {
        viewMemory.grouped = value;
        setGroupedState(value);
    };
    const setCollapsed = (value: Set<string>) => {
        viewMemory.collapsed = value;
        setCollapsedState(value);
    };
    const resetAll = useCallback(() => {
        const ask = () => {
            const ok = typeof window === "undefined" || typeof window.confirm !== "function"
                || window.confirm("Are you sure you want to reset all loot tracking data?");
            if (ok) plugin.clear();
        };
        // After the menu has closed and the page repainted: the confirm dialog blocks it while open.
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(ask, 0));
        else setTimeout(ask, 0);
    }, [plugin]);

    const client = plugin.getClient();
    const boxes = boxesFor(plugin, state, grouped);
    const anyExpanded = boxes.some((box) => !collapsed.has(box.id));
    const totalCount = grouped ? state.totalCount : state.kills.length;
    const totalValue = grouped ? state.totalValue : state.kills.reduce((sum, kill) => sum + itemsValue(kill.items), 0);
    const toggleBox = (id: string) => {
        const next = new Set(collapsed);
        if (!next.delete(id)) next.add(id);
        setCollapsed(next);
    };
    const toggleAll = () => {
        const next = new Set(collapsed);
        for (const box of boxes) {
            if (anyExpanded) next.add(box.id);
            else next.delete(box.id);
        }
        setCollapsed(next);
    };
    const resetAllMenu: MenuItem[] = [{ label: "Reset All", run: resetAll }];

    if (state.sources.length === 0 && state.kills.length === 0) {
        return (
            <div className="rl-sidebar-panel-content" style={{ fontFamily: FONT }}>
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                    <div style={{ color: "white", fontFamily: "var(--rl-font)" }}>Loot tracker</div>
                    <div style={{ color: LIGHT_GRAY }}>You have not received any loot yet.</div>
                </div>
            </div>
        );
    }

    return (
        <div
            className="rl-sidebar-panel-content rl-sidebar-scrollable"
            style={{ gap: 0, fontFamily: FONT }}
            onContextMenu={(e) => openMenu(e, resetAllMenu)}
        >
            <div className="rl-loot-actions">
                <button
                    type="button"
                    className="rl-loot-action"
                    title={anyExpanded ? "Collapse All" : "Expand All"}
                    aria-label={anyExpanded ? "Collapse All" : "Expand All"}
                    onClick={toggleAll}
                >
                    <img src={runeliteImage(anyExpanded ? "loot_expanded.png" : "loot_collapsed.png")} alt="" />
                </button>
                <button
                    type="button"
                    className={`rl-loot-action${grouped ? "" : " off"}`}
                    title="Group loot by source"
                    aria-label="Group loot by source"
                    aria-pressed={grouped}
                    onClick={() => setGrouped(true)}
                >
                    <img src={runeliteImage("loot_grouped.png")} alt="" />
                </button>
                <button
                    type="button"
                    className={`rl-loot-action${grouped ? " off" : ""}`}
                    title="Show each kill separately"
                    aria-label="Show each kill separately"
                    aria-pressed={!grouped}
                    onClick={() => setGrouped(false)}
                >
                    <img src={runeliteImage("loot_single.png")} alt="" />
                </button>
            </div>
            <div
                onContextMenu={(e) => openMenu(e, resetAllMenu)}
                style={{ display: "flex", alignItems: "center", marginTop: 5, padding: "8px 10px", background: DARKER_GRAY }}
            >
                {headerIcon && <img src={headerIcon} alt="" style={{ imageRendering: "pixelated", flexShrink: 0 }} />}
                <div style={{ display: "grid", gridTemplateRows: "1fr 1fr", padding: "2px 0 2px 10px", lineHeight: 1, minWidth: 0 }}>
                    <span style={{ color: LIGHT_GRAY, whiteSpace: "nowrap" }}>
                        Total count: <span style={{ color: "white" }}>{formatQuantity(totalCount)}</span>
                    </span>
                    <span style={{ color: LIGHT_GRAY, whiteSpace: "nowrap" }}>
                        Total value: <span style={{ color: "white" }}>{formatQuantity(totalValue)}</span>
                    </span>
                </div>
            </div>
            {boxes.map((box) => (
                <LootBox
                    key={box.id}
                    box={box}
                    collapsed={collapsed.has(box.id)}
                    toggle={() => toggleBox(box.id)}
                    openMenu={openMenu}
                    resetAll={resetAll}
                    client={client}
                    retry={state.version}
                />
            ))}
            <PopupMenu menu={menu} close={close} />
        </div>
    );
}

export function createLootTrackerNavigationButton(plugin: LootTrackerPlugin): NavigationButton {
    return NavigationButton.builder()
        .tooltip("Loot Tracker")
        .icon(imageIcon(sidebarIcon))
        .priority(8)
        .panel(() => <LootTrackerPanel plugin={plugin} />)
        .build();
}
