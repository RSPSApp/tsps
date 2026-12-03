import { useCallback, useId, useState, useSyncExternalStore, type CSSProperties } from "react";
import { NavigationButton } from "@runelite/client/ui/NavigationButton";
import { imageIcon, runeliteImage } from "@runelite/client/ui/runeliteImages";
import { resolveSceneryFogRange } from "../../../render/RenderDistancePolicy";
import { clampDistantWorldNumber, DistantWorldConfig, fogModes, performanceModes, scalingOptions,
    type DistantWorldNumberKey, type FogMode, type PerformanceMode } from "./DistantWorldConfig";
import { FOG_DISTANCE_PRESETS, FOG_RATE_PRESETS, NPC_DENSITY_PRESETS, NPC_DISTANCE_PRESETS, VIEW_DISTANCE_PRESETS,
    presetLabel, type NpcDensity } from "./DistantWorldPresets";
import type { DistantWorldPlugin } from "./DistantWorldPlugin";
import "./DistantWorldPanel.css";

function NumberControl({ plugin, setting, disabled }: {
    plugin: DistantWorldPlugin;
    setting: DistantWorldNumberKey;
    disabled?: boolean;
}) {
    const id = useId();
    const [draft, setDraft] = useState<string | null>(null);
    const { name, units, range } = DistantWorldConfig.items[setting];
    const value = plugin.getNumber(setting);

    return <div className="dw-field">
        <label htmlFor={id}>{name}</label>
        <div className="dw-number">
            <input id={id} type="number" min={range?.min} max={range?.max} step={1} disabled={disabled}
                aria-describedby={units ? `${id}-unit` : undefined} value={draft ?? value}
                onChange={event => setDraft(event.currentTarget.value)}
                onBlur={event => {
                    const next = event.currentTarget.valueAsNumber;
                    if (draft !== null && Number.isFinite(next)) plugin.setConfig(setting, clampDistantWorldNumber(setting, next));
                    setDraft(null);
                }}
                onKeyDown={event => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                        event.stopPropagation();
                        setDraft(null);
                    }
                }}
            />
            {units && <span id={`${id}-unit`}>{units}</span>}
        </div>
    </div>;
}

function DistanceControl({ plugin, setting, presets, label, disabled }: {
    plugin: DistantWorldPlugin;
    setting: "distance" | "npcDistance";
    presets: Readonly<Record<string, number>>;
    label: string;
    disabled?: boolean;
}) {
    const value = plugin.getNumber(setting);
    return <label className="dw-field">
        <span>{label}</span>
        <select value={value} disabled={disabled} onChange={event => plugin.setConfig(setting, Number(event.currentTarget.value))}>
            {!presetLabel(presets, value) && <option value={value}>Custom ({value} tiles)</option>}
            {Object.entries(presets).map(([name, tiles]) => <option key={name} value={tiles}>
                {name} ({tiles === 0 ? "live only" : `${tiles} tiles`})
            </option>)}
        </select>
    </label>;
}

function DistantWorldPanel({ plugin }: { plugin: DistantWorldPlugin }) {
    const subscribe = useCallback((listener: () => void) => plugin.subscribe(listener), [plugin]);
    const snapshot = useCallback(() => plugin.getState(), [plugin]);
    const state = useSyncExternalStore(subscribe, snapshot, snapshot);
    const showNpcs = plugin.config.npcs();
    const fogConfig = plugin.getFog();
    const fogMode = fogConfig.mode === "relative" ? "automatic" : fogConfig.mode;
    const performanceMode = plugin.config.performanceMode();
    const canSetScenery = !state.sceneryOwner;
    const fogDistance = Math.max(1, state.sceneryActive ? state.distance : plugin.getNumber("distance"));
    const fog = resolveSceneryFogRange(fogConfig, fogDistance);
    const fogStart = Number(fog.fogDepth.toFixed(1));
    const fogEnd = Number(fog.fogEnd.toFixed(1));
    const npcTarget = plugin.getNumber("npcDistance");
    const npcDensity = plugin.requestedDensity();
    const activeDensity = Object.entries(NPC_DENSITY_PRESETS).find(([, value]) => value === state.npcDensity)?.[0];
    const activeView = presetLabel(VIEW_DISTANCE_PRESETS, state.distance);
    const activeNpcDistance = presetLabel(NPC_DISTANCE_PRESETS, state.npcDistanceTier);
    const targetFps = plugin.getNumber("targetFps");
    const minimumFps = plugin.getNumber("minimumFps");

    return <div className="rl-sidebar-panel-content rl-sidebar-scrollable distant-world">
        <header className="dw-header">
            <h2>Distant World</h2>
        </header>
        {state.sceneryActive && state.fps !== undefined && <div className="dw-quality-status">
            <span>{performanceMode === "off" ? "Auto quality off" : "Auto quality on"}</span><span>{state.fps} FPS</span>
        </div>}
        {!state.sceneryActive && <p className="dw-notice">{state.status}</p>}

        <section className="dw-section" aria-label="Terrain">
            <h3>Terrain</h3>
            <DistanceControl plugin={plugin} setting="distance" presets={VIEW_DISTANCE_PRESETS} label="View distance" disabled={!canSetScenery} />
            {state.sceneryOwner && <p className="dw-note">{state.sceneryOwner} controls terrain and fog.</p>}
            {state.sceneryActive && <p className="dw-note">{activeView && !state.sceneryOwner && state.distance !== plugin.getNumber("distance")
                ? `Auto quality is using ${activeView} at ${state.distance} tiles.` : `Drawing ${state.distance} tiles.`}</p>}
        </section>

        <section className="dw-section" aria-label="Fog">
            <h3>Fog</h3>
            <label className="dw-field">
                <span>Mode</span>
                <select aria-label="Fog mode" value={fogMode} disabled={!canSetScenery}
                    onChange={event => plugin.setConfig("fogMode", event.currentTarget.value as FogMode)}>
                    {Object.entries(fogModes).map(([label, value]) => <option key={value} value={value}>
                        {value === "automatic" ? "Presets" : label}
                    </option>)}
                </select>
            </label>
            {fogConfig.mode === "relative" && <>
                <label className="dw-field">
                    <span>Fog distance</span>
                    <select value={fogConfig.endFraction} disabled={!canSetScenery}
                        onChange={event => plugin.setConfig("fogDistance", Number(event.currentTarget.value))}>
                        {Object.entries(FOG_DISTANCE_PRESETS).map(([name, value]) => <option key={value} value={value}>{name}</option>)}
                    </select>
                </label>
                <label className="dw-field">
                    <span>Fade rate</span>
                    <select value={fogConfig.fadeFraction} disabled={!canSetScenery}
                        onChange={event => plugin.setConfig("fogRate", Number(event.currentTarget.value))}>
                        {Object.entries(FOG_RATE_PRESETS).map(([name, value]) => <option key={value} value={value}>{name}</option>)}
                    </select>
                </label>
            </>}
            {canSetScenery && fogMode === "off" && <p className="dw-note">The edge of the loaded terrain can be visible.</p>}
            {fogMode === "custom" && <>
                <NumberControl plugin={plugin} setting="fogStart" disabled={!canSetScenery} />
                <NumberControl plugin={plugin} setting="fogEnd" disabled={!canSetScenery} />
            </>}
            {fogMode !== "off" && <NumberControl plugin={plugin} setting="fogHeight" disabled={!canSetScenery} />}
            {canSetScenery && fogMode !== "off" && <div className="dw-fog-scale">
                <div className="dw-fog-track" aria-hidden="true"
                    style={{ "--dw-fog-start": `${fog.fogDepth / fogDistance * 100}%`, "--dw-fog-end": `${fog.fogEnd / fogDistance * 100}%` } as CSSProperties} />
                <div className="dw-scale-labels"><span>Starts at {fogStart}</span><span>Full at {fogEnd} tiles</span></div>
            </div>}
        </section>

        <section className="dw-section" aria-label="Distant NPCs">
            <h3>Distant NPCs</h3>
            <label className="dw-check">
                <input type="checkbox" checked={showNpcs} onChange={event => plugin.setConfig("npcs", event.currentTarget.checked)} />
                <span>Show spawn previews</span>
            </label>
            {showNpcs && <>
                <DistanceControl plugin={plugin} setting="npcDistance" presets={NPC_DISTANCE_PRESETS} label="NPC distance" />
                <label className="dw-field">
                    <span>NPC density</span>
                    <select value={npcDensity} onChange={event => plugin.setConfig("npcDensity", event.currentTarget.value as NpcDensity)}>
                        {Object.entries(NPC_DENSITY_PRESETS).map(([label, value]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                {npcDensity === "minimal" && <p className="dw-note">One preview per nearby group of matching spawns.</p>}
                {state.sceneryActive && state.npcDensity !== npcDensity && <p className="dw-note">Active density is {activeDensity}.</p>}
                {state.sceneryActive && state.npcDistanceTier !== npcTarget && activeNpcDistance &&
                    <p className="dw-note">Active NPC distance is {activeNpcDistance}.</p>}
                {state.sceneryActive && state.npcDistance < npcTarget && state.npcDistance > 0 &&
                    <p className="dw-note">Showing previews up to {state.npcDistance} tiles.</p>}
                <label className="dw-check">
                    <input type="checkbox" checked={plugin.config.deferredActions()}
                        onChange={event => plugin.setConfig("deferredActions", event.currentTarget.checked)} />
                    <span>Interact on arrival</span>
                </label>
                <p className="dw-note">Right-click a spawn preview to walk to it. Actions need a matching live NPC when you arrive.</p>
                {state.sceneryActive && <p className="dw-npc-status">{state.status ??
                    (state.eligible > 0
                        ? `${state.previews} of ${state.eligible} previews in view`
                        : "No previews in view.")}</p>}
                {state.approachStatus && <div className="dw-approach">
                    <p role="status">{state.approachStatus}</p>
                    {state.approaching && <button type="button"
                        onClick={() => plugin.approach.cancel("Approach cancelled.", true)}>Cancel approach</button>}
                </div>}
            </>}
        </section>

        <details className="dw-section dw-advanced">
            <summary>Advanced</summary>
            <div className="dw-advanced-controls">
                <div className="dw-scaling">
                    <h4>Performance</h4>
                    <label className="dw-field">
                        <span>Mode</span>
                        <select aria-label="Performance mode" value={performanceMode}
                            onChange={event => plugin.setConfig("performanceMode", event.currentTarget.value as PerformanceMode)}>
                            {Object.entries(performanceModes).map(([label, value]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                    </label>
                    {performanceMode !== "off" && <>
                        <NumberControl plugin={plugin} setting="targetFps" />
                        <NumberControl plugin={plugin} setting="minimumFps" />
                        <p className="dw-note">Reduce NPC density and distance first. The lowest presets unlock below the minimum FPS.</p>
                        {state.fpsCap !== undefined && state.fpsCap < Math.max(targetFps, minimumFps)
                            ? <p className="dw-note">The renderer caps the active target at {state.fpsCap} FPS.</p>
                            : minimumFps > targetFps &&
                                <p className="dw-note">The active target follows the {minimumFps} FPS minimum.</p>}
                    </>}
                </div>
                {performanceMode === "custom" && <div className="dw-scaling">
                    <h4>Custom scaling</h4>
                    <p className="dw-note">Choose what scales and set its lowest allowed value.</p>
                    {Object.entries(scalingOptions).map(([key, { toggle, floor }]) => {
                        const checked = plugin.config[toggle]();
                        const disabled = key === "distance" ? !canSetScenery : !showNpcs;
                        return <div key={key} className="dw-scaling-option">
                            <label className="dw-check">
                                <input type="checkbox" checked={checked} disabled={disabled}
                                    onChange={event => plugin.setConfig(toggle, event.currentTarget.checked)} />
                                <span>{DistantWorldConfig.items[toggle].name}</span>
                            </label>
                            {checked && <NumberControl plugin={plugin} setting={floor} disabled={disabled} />}
                        </div>;
                    })}
                </div>}
                <NumberControl plugin={plugin} setting="distance" disabled={!canSetScenery} />
                <NumberControl plugin={plugin} setting="npcDistance" disabled={!showNpcs} />
                <NumberControl plugin={plugin} setting="npcLimit" disabled={!showNpcs} />
                <NumberControl plugin={plugin} setting="memoryBudget" disabled={!canSetScenery || performanceMode === "off"
                    || (performanceMode === "custom" && !plugin.config.scaleTerrain())} />
                {state.sceneryActive && <p className="dw-note">{state.gpuMiB} MiB in use. At budget, auto quality waits before raising view distance.</p>}
                <label className="dw-check">
                    <input type="checkbox" checked={plugin.config.showRange()}
                        onChange={event => plugin.setConfig("showRange", event.currentTarget.checked)} />
                    <span>Outline live NPC range</span>
                </label>
                {showNpcs && state.truncated && <p className="dw-note">The server reached its spawn limit. Move closer to see more previews.</p>}
            </div>
        </details>
    </div>;
}

export function createDistantWorldNavigationButton(plugin: DistantWorldPlugin): NavigationButton {
    return NavigationButton.builder().tooltip("Distant World").icon(imageIcon(runeliteImage("tile_packs_icon.png")))
        .priority(5).panel(() => <DistantWorldPanel plugin={plugin} />).build();
}
