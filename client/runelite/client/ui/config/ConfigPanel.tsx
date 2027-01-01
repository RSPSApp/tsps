import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import {
    type ConfigGroupDescriptor,
    type ConfigItemDef,
    type ConfigSectionDef,
} from "@runelite/client/config/ConfigItem";
import { parseConfigValue } from "@runelite/client/config/ConfigManager";
import { FontType } from "@runelite/client/config/FontType";
import { Keybind, keybindLike } from "@runelite/client/config/Keybind";
import { Notification } from "@runelite/client/config/Notification";
import type { ConfigManager } from "@runelite/client/config/ConfigManager";
import { runeliteImage } from "../runeliteImages";

const DEFAULT_SECTION = "";

type OrderedItem = {
    property: string;
    item: ConfigItemDef;
    section: string;
};

function toColorInput(value: unknown): string {
    const color = Number(value) >>> 0;
    const hex = (color & 0xffffff).toString(16).padStart(6, "0");
    return `#${hex}`;
}

function orderItems(descriptor: ConfigGroupDescriptor): OrderedItem[] {
    const items = Object.entries(descriptor.items)
        .filter(([, item]) => !item.hidden)
        .map(([property, item], index) => ({
            property,
            item,
            section: item.section ?? DEFAULT_SECTION,
            index,
        }));
    items.sort((a, b) => {
        const sectionA = a.section === DEFAULT_SECTION ? -1 : descriptor.sections?.[a.section]?.position ?? 0;
        const sectionB = b.section === DEFAULT_SECTION ? -1 : descriptor.sections?.[b.section]?.position ?? 0;
        if (sectionA !== sectionB) return sectionA - sectionB;
        const positionA = a.item.position ?? a.index;
        const positionB = b.item.position ?? b.index;
        return positionA - positionB;
    });
    return items.map(({ property, item, section }) => ({ property, item, section }));
}

function groupBySection(
    descriptor: ConfigGroupDescriptor,
    items: OrderedItem[],
): Array<{ id: string; section?: ConfigSectionDef; items: OrderedItem[] }> {
    const groups: Array<{ id: string; section?: ConfigSectionDef; items: OrderedItem[] }> = [];
    for (const entry of items) {
        let group = groups.find((candidate) => candidate.id === entry.section);
        if (!group) {
            group = {
                id: entry.section,
                section: entry.section === DEFAULT_SECTION ? undefined : descriptor.sections?.[entry.section],
                items: [],
            };
            groups.push(group);
        }
        group.items.push(entry);
    }
    return groups;
}

/** RuneLite's tooltip: "<html>Name:<br>Description</html>". */
export function configTooltip(name: string, description?: string): string | undefined {
    return description ? `${name}:\n${description}` : undefined;
}

function ConfigField({
    descriptor,
    property,
    item,
    configManager,
    onOpenFont,
}: {
    descriptor: ConfigGroupDescriptor;
    property: string;
    item: ConfigItemDef;
    configManager: ConfigManager;
    onOpenFont: (property: string) => void;
}): JSX.Element {
    const key = item.keyName ?? property;
    const raw = configManager.getConfiguration(descriptor.group, key);
    const value = parseConfigValue(item, raw ?? null);
    const update = (next: unknown) => configManager.setConfigValue(descriptor, property, next);
    const disabled = item.disabled?.() === true;
    const warning = typeof item.warning === "function" ? item.warning(configManager) : item.warning;
    const notes = (
        <>
            {item.description ? <span className="rl-config-description">{item.description}</span> : null}
            {disabled && item.disabledReason ? (
                <span className="rl-config-warning">{item.disabledReason}</span>
            ) : null}
            {warning ? <span className="rl-config-warning">{warning}</span> : null}
        </>
    );
    // RuneLite's item: the name with the control to its right on one row; the description is the
    // row's tooltip ("Name:<br>Description"). Text goes below its name. `label` makes the name
    // click through to the control, which a button or a pair of inputs must not.
    const row = (control: JSX.Element, options: { below?: boolean; label?: boolean } = {}): JSX.Element => {
        const Row = options.label === false ? "div" : "label";
        return (
            <div className="rl-config-item" title={configTooltip(item.name, item.description)}>
                <Row className={options.below ? "rl-config-row below" : "rl-config-row"}>
                    <span className="rl-config-name">{item.name}</span>
                    <span className="rl-config-control">{control}</span>
                </Row>
                {notes}
            </div>
        );
    };

    if (item.enum) {
        const enumEntries = Object.entries(item.enum);
        const selectedName =
            enumEntries.find(
                ([, enumValue]) =>
                    enumValue === value || String(enumValue) === String(value),
            )?.[0] ?? String(value);
        return row(
            <select
                value={selectedName}
                disabled={disabled}
                onChange={(event) => {
                    const entry = enumEntries.find(([name]) => name === event.target.value);
                    update(entry ? entry[1] : event.target.value);
                }}
            >
                {enumEntries.map(([name]) => (
                    <option key={name} value={name}>
                        {item.enumLabels?.[name] ?? name}
                    </option>
                ))}
            </select>,
        );
    }

    if (item.keybind) {
        return row(
            <KeybindButton
                value={value instanceof Keybind ? value : Keybind.NOT_SET}
                onChange={(next) => update(keybindLike(item.default, next))}
            />,
            { label: false },
        );
    }

    if (item.fontType) {
        // RuneLite's createFont: a button that opens the font's own panel.
        return row(
            <button
                type="button"
                className="rl-config-font-button"
                onClick={() => onOpenFont(property)}
                aria-label={`${item.name} settings`}
                title="Edit font"
            >
                <img src={runeliteImage("config_edit_icon.png")} alt="" width={18} height={18} />
            </button>,
            { label: false },
        );
    }

    if (typeof item.default === "boolean" || item.default instanceof Notification) {
        return row(
            <input
                type="checkbox"
                checked={value === true || value === Notification.ON}
                disabled={disabled}
                onChange={(event) => update(event.target.checked)}
            />,
        );
    }

    if (item.color) {
        // RuneLite's @Alpha colours: no alpha bits means opaque.
        const argb = Number(value) >>> 0;
        const alpha = item.alpha ? (argb >>> 24) || 255 : 255;
        const withAlpha = (rgb: number, a: number) =>
            item.alpha ? (((a & 0xff) << 24) | (rgb & 0xffffff)) >>> 0 : rgb & 0xffffff;
        return row(
            <>
                {item.alpha && (
                    <input
                        className="rl-sidebar-alpha-input"
                        type="range"
                        min={1}
                        max={255}
                        aria-label={`${item.name} alpha`}
                        title={`Alpha ${alpha}`}
                        value={alpha}
                        onChange={(event) => update(withAlpha(argb, Number(event.target.value)))}
                    />
                )}
                <input
                    className="rl-sidebar-color-input"
                    type="color"
                    aria-label={item.name}
                    value={toColorInput(argb & 0xffffff)}
                    onChange={(event) => {
                        const color = parseInt(event.target.value.slice(1), 16) || 0;
                        update(withAlpha(color, alpha));
                    }}
                />
            </>,
            { label: false },
        );
    }

    if (typeof item.default === "number") {
        return row(
            <span className="rl-config-number">
                <input
                    type="number"
                    min={item.range?.min}
                    max={item.range?.max}
                    step={item.step}
                    value={Number(value)}
                    disabled={disabled}
                    onChange={(event) => {
                        const numeric = Number(event.target.value);
                        update(Number.isFinite(numeric) ? numeric : item.default);
                    }}
                />
                {item.units ? <span className="rl-config-units">{item.units}</span> : null}
            </span>,
        );
    }

    if (item.textArea) {
        return row(
            <textarea
                className="rl-sidebar-textarea"
                rows={3}
                value={String(value)}
                onChange={(event) => update(event.target.value)}
            />,
            { below: true },
        );
    }

    return row(
        <input
            type={item.secret ? "password" : "text"}
            value={String(value)}
            onChange={(event) => update(event.target.value)}
        />,
        { below: true },
    );
}

/**
 * RuneLite's FontPanel for one FontType item: the font family, its size in points and bold.
 * Each change is saved at once. Italic is not offered.
 */
function FontPanel({
    descriptor,
    property,
    item,
    configManager,
    onBack,
}: {
    descriptor: ConfigGroupDescriptor;
    property: string;
    item: ConfigItemDef;
    configManager: ConfigManager;
    onBack: () => void;
}): JSX.Element {
    const load = (): FontType => {
        const raw = configManager.getConfiguration(descriptor.group, item.keyName ?? property);
        const value = parseConfigValue(item, raw ?? null);
        return value instanceof FontType ? value : FontType.REGULAR;
    };
    const save = (font: FontType) => configManager.setConfigValue(descriptor, property, font);
    const font = load();
    return (
        <div className="rl-config-font-panel">
            <div className="rl-config-font-header">
                <button type="button" className="rl-plugin-config-back" onClick={onBack} aria-label="Back" title="Back">
                    <svg viewBox="0 0 12 20" aria-hidden="true">
                        <path d="M8.4 3.1 3.9 10l4.5 6.9" />
                    </svg>
                </button>
                <span className="rl-plugin-config-title">{item.name}</span>
            </div>
            <div className="rl-config-item" title={configTooltip("Font", "Configures the font.")}>
                <label className="rl-config-row">
                    <span className="rl-config-name">Font</span>
                    <span className="rl-config-control">
                        <select value={font.family} onChange={(event) => save(load().withFamily(event.target.value))}>
                            {FontType.FAMILIES.map((family) => (
                                <option key={family} value={family}>
                                    {family}
                                </option>
                            ))}
                        </select>
                    </span>
                </label>
                <span className="rl-config-description">Configures the font.</span>
            </div>
            <div className="rl-config-item" title={configTooltip("Size", "Configures the font size.")}>
                <label className="rl-config-row">
                    <span className="rl-config-name">Size</span>
                    <span className="rl-config-control rl-config-number">
                        <input
                            type="number"
                            min={FontType.MIN_SIZE}
                            max={FontType.MAX_SIZE}
                            step={1}
                            value={font.size}
                            onChange={(event) => {
                                const size = Number(event.target.value);
                                if (event.target.value !== "" && Number.isFinite(size)) save(load().withSize(size));
                            }}
                        />
                        <span className="rl-config-units">pt</span>
                    </span>
                </label>
                <span className="rl-config-description">Configures the font size.</span>
            </div>
            <div className="rl-config-item" title={configTooltip("Bold", "Toggle bold styling for the font.")}>
                <label className="rl-config-row">
                    <span className="rl-config-name">Bold</span>
                    <span className="rl-config-control">
                        <input
                            type="checkbox"
                            checked={font.bold}
                            onChange={(event) => save(load().withBold(event.target.checked))}
                        />
                    </span>
                </label>
                <span className="rl-config-description">Toggle bold styling for the font.</span>
            </div>
        </div>
    );
}

/**
 * RuneLite's HotkeyButton: click, then press the key (with any modifiers) to bind it. Escape
 * cancels; Backspace or Delete clears it to "Not set".
 */
function KeybindButton({ value, onChange }: { value: Keybind; onChange: (next: Keybind) => void }): JSX.Element {
    const [listening, setListening] = useState(false);
    /** Space was just bound: its release must not click the button again (Firefox). */
    const boundSpace = useRef(false);
    return (
        <button
            type="button"
            className="rl-sidebar-keybind"
            data-captures-keys={listening || undefined}
            onKeyUp={(event) => {
                if (event.key === " " && boundSpace.current) event.preventDefault();
                boundSpace.current = false;
            }}
            onClick={() => setListening(true)}
            onBlur={() => setListening(false)}
            onKeyDown={(event) => {
                if (!listening) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.key === "Escape") {
                    setListening(false);
                    return;
                }
                if (event.key === "Backspace" || event.key === "Delete") {
                    onChange(Keybind.NOT_SET);
                } else {
                    boundSpace.current = event.key === " ";
                    onChange(Keybind.fromEvent(event.nativeEvent));
                }
                setListening(false);
            }}
        >
            {listening ? "Press a key…" : value.describe()}
        </button>
    );
}

export function ConfigPanel({
    descriptor,
    configManager,
    title,
    footer,
}: {
    descriptor: ConfigGroupDescriptor;
    configManager: ConfigManager;
    title?: string;
    /** Shown below the settings, and not under a font's own panel. */
    footer?: ReactNode;
}): JSX.Element {
    const [, setVersion] = useState(0);

    useEffect(() => {
        return configManager.addListener((event) => {
            if (event.getGroup() === descriptor.group) setVersion((version) => version + 1);
        });
    }, [configManager, descriptor]);

    // A warning may depend on the window's size (the sidebar's own settings).
    useEffect(() => {
        const dynamic = Object.values(descriptor.items).some((item) => typeof item.warning === "function");
        if (!dynamic || typeof window === "undefined") return undefined;
        const onResize = (): void => setVersion((version) => version + 1);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [descriptor]);

    const groups = useMemo(() => groupBySection(descriptor, orderItems(descriptor)), [descriptor]);
    // Sections fold like RuneLite's: closed at first when `closedByDefault`.
    const [closed, setClosed] = useState<ReadonlySet<string>>(() => {
        const sections = Object.entries(descriptor.sections ?? {});
        return new Set(sections.filter(([, section]) => section.closedByDefault).map(([id]) => id));
    });
    // The FontType item whose FontPanel is open, which replaces the list as RuneLite's does.
    const [fontProperty, setFontProperty] = useState<string>();
    const toggleSection = (id: string): void =>
        setClosed((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
        });

    const fontItem = fontProperty !== undefined ? descriptor.items[fontProperty] : undefined;
    if (fontProperty !== undefined && fontItem) {
        return (
            <div className="rl-config-panel">
                <FontPanel
                    descriptor={descriptor}
                    property={fontProperty}
                    item={fontItem}
                    configManager={configManager}
                    onBack={() => setFontProperty(undefined)}
                />
            </div>
        );
    }

    return (
        <div className="rl-config-panel">
            {title ? <div className="rl-sidebar-panel-title">{title}</div> : null}
            {groups.map((group, index) => (
                <div className="rl-config-group" key={group.id || `section-${index}`}>
                    {group.section ? (
                        <button
                            type="button"
                            className={
                                closed.has(group.id)
                                    ? "rl-config-section-title closed"
                                    : "rl-config-section-title"
                            }
                            aria-expanded={!closed.has(group.id)}
                            onClick={() => toggleSection(group.id)}
                        >
                            {group.section.name}
                        </button>
                    ) : null}
                    {(group.section && closed.has(group.id) ? [] : group.items).map((entry) => (
                        <ConfigField
                            key={entry.property}
                            descriptor={descriptor}
                            property={entry.property}
                            item={entry.item}
                            configManager={configManager}
                            onOpenFont={setFontProperty}
                        />
                    ))}
                </div>
            ))}
            {groups.length === 0 ? (
                <p className="rl-sidebar-panel-copy">This plugin has no settings.</p>
            ) : null}
            {footer}
        </div>
    );
}
