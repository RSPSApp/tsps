import { runeliteImage } from "@runelite/client/ui/runeliteImages";
import { useEffect, useId, useReducer, useState, type ReactNode } from "react";
import type { RealWeatherPlugin } from "./RealWeatherPlugin";
import { regionAllowsWeather } from "./WeatherClimate";
import { WeatherConfig, weatherPresetEnabled, type WeatherOptions } from "./WeatherConfig";
import "./WeatherPanel.css";

const QUICK_PRESETS = [
    ["Clear", "Sunny"],
    ["Storm", "Storm"],
    ["Fog", "Foggy"],
    ["Blizzard", "Blizzard"],
] as const;

type SettingsState = ReturnType<RealWeatherPlugin["getPanelState"]>;
type SelectKey = "previewWeather" | "previewTime" | "timeMode" | "season" | "windDirection" | "quality" | "weatherVolatility";
type ToggleKey = "lighting" | "weather" | "wetSurfaces" | "snowAccumulation" | "fog" | "interactiveFog" |
    "lightning" | "weatherAudio" | "reducedEffects" | "sunShowers" | "hailstorms" | "fantasyWeather" | "showForecast" | "regionalLogic" | "extremeWeather" | "rainbows" | "auroraLights" |
    "windTracers" | "weatherDistortion" | "ambientMotes" | "iceGlaze";
type RangeKey = "nightBrightness" | "fogAmount" | "groundMist" | "skyEffectIntensity" | "distortionStrength";
type NumberKey = "dayNightCycleMinutes" | "weatherChangeMinutes" | "weatherTransitionSeconds";

function compassDirection([east, north]: readonly [number, number]): string {
    const headings = ["E", "NE", "N", "NW", "W", "SW", "S", "SE"];
    return headings[(Math.round(Math.atan2(north, east) * 4 / Math.PI) + 8) % 8];
}

function formatTime(hour: number): string {
    const minutes = Math.floor(hour * 60) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function weatherLabel(kind: WeatherOptions["previewWeather"]): string {
    if (kind === "Clear") return "Sunny";
    if (kind === "Fog") return "Foggy";
    return kind;
}

function presetHint(options: WeatherOptions): string | undefined {
    if (options.previewWeather === "Sun shower" && options.rainbows && options.skyEffectIntensity > 0) {
        return "Set Time of day to Dawn and look opposite the sun to see the rainbow.";
    }
    if (options.previewWeather === "Arcane aurora" && options.auroraLights && options.skyEffectIntensity > 0) {
        return "Set Time of day to Night and look north to see the aurora.";
    }
    if (options.previewWeather === "Fey lights" && options.ambientMotes) {
        return "Set Time of day to Night to see the lights.";
    }
}

function formatForecastTime(minutesUntil: number): string {
    if (minutesUntil < 1) return "Under 1 min";
    const minutes = Math.ceil(minutesUntil);
    if (minutes < 60) return `In ${minutes} min`;
    const hour = Math.floor(minutes / 60);
    return minutes % 60 === 0 ? `In ${hour} hr` : `In ${hour} hr ${minutes % 60} min`;
}

function fitsClimate(kind: WeatherOptions["previewWeather"], { frame, options }: SettingsState): boolean {
    return kind === "Automatic" || !frame || !options.regionalLogic || regionAllowsWeather(frame.climate, kind);
}

function climateTone(kind: WeatherOptions["previewWeather"]): string {
    switch (kind) {
        case "Sun shower": return "sun-shower";
        case "Hail":
        case "Freezing rain": return "hail";
        case "Heatwave":
        case "Pollen drift": return "heat";
        case "Fey lights": return "fey";
        case "Windy":
        case "Gale": return "wind";
        case "Dust devils":
        case "Sandstorm": return "dust";
        case "Arcane aurora": return "aurora";
        case "Drizzle":
        case "Rain":
        case "Storm":
        case "Thunderstorm":
        case "Hurricane": return "rain";
        case "Light snow":
        case "Snow":
        case "Heavy snow":
        case "Blizzard":
        case "Thundersnow":
        case "Diamond dust": return "snow";
        case "Fog":
        case "Extreme fog": return "fog";
        case "Overcast":
        case "Automatic": return "cloud";
        default: return "clear";
    }
}

function liveStatus(state: SettingsState): string {
    const { enabled, loggedIn, renderer, frame, options, failed } = state;
    if (!enabled) return "Turn on Real Weather to apply these settings.";
    if (failed) return "Real Weather could not start. Switch it off and back on to retry.";
    if (!loggedIn) return "Log in to see the weather.";
    if (!frame) return `Waiting for a world frame${renderer ? ` on ${renderer === "webgpu" ? "WebGPU" : "WebGL"}` : ""}.`;
    if (!options.weather && !options.lighting) return "Weather and daylight are paused.";
    if (!options.weather) return "Weather effects are paused.";
    if (!frame.surface) return "Weather resumes outdoors.";
    if (!fitsClimate(options.previewWeather, state)) return "This preset is unavailable here. Following the local forecast.";
    if (!frame.outdoor) return "You’re under cover. Weather continues outside.";
    if (options.previewWeather !== "Automatic" && options.previewWeather !== frame.kind) return "Applying the selected preset.";
    return options.previewWeather === "Automatic" ? "Following the local forecast" : "Manual weather";
}

function SelectSetting<K extends SelectKey>({ plugin, setting, value, disabled, label, hint, isChoiceEnabled }: {
    plugin: RealWeatherPlugin;
    setting: K;
    value: WeatherOptions[K];
    disabled?: boolean;
    label?: string;
    hint?: string;
    isChoiceEnabled?: (choice: WeatherOptions[K]) => boolean;
}) {
    const item = WeatherConfig.items[setting];
    const id = useId();
    const descriptionId = `${id}-description`;
    const choices = Object.entries(item.enum ?? {}) as [string, WeatherOptions[K]][];
    return <div className="rl-sidebar-field">
        <label htmlFor={id}>{label ?? item.name}</label>
        <select id={id} value={value} disabled={disabled} aria-describedby={hint ? descriptionId : undefined} onChange={event => {
            plugin.setWeatherSetting(setting, event.currentTarget.value as WeatherOptions[K]);
        }}>
            {choices.filter(([, choice]) => !isChoiceEnabled || isChoiceEnabled(choice)).map(([name, choice]) =>
                <option key={name} value={String(choice)}>{item.enumLabels?.[name] ?? name}</option>)}
        </select>
        {hint && <span className="rl-config-description" id={descriptionId}>{hint}</span>}
    </div>;
}

function ToggleSetting({ plugin, setting, value, disabled, hint }: {
    plugin: RealWeatherPlugin;
    setting: ToggleKey;
    value: boolean;
    disabled?: boolean;
    hint?: string;
}) {
    const descriptionId = useId();
    return <label className="rl-sidebar-check">
        <input type="checkbox" checked={value} disabled={disabled} aria-describedby={hint ? descriptionId : undefined}
            onChange={event => plugin.setWeatherSetting(setting, event.currentTarget.checked)} />
        <span className="rl-config-label">
            <span>{WeatherConfig.items[setting].name}</span>
            {hint && <span className="rl-config-description" id={descriptionId}>{hint}</span>}
        </span>
    </label>;
}

function RangeSetting({ plugin, setting, value, disabled }: {
    plugin: RealWeatherPlugin;
    setting: RangeKey;
    value: number;
    disabled?: boolean;
}) {
    const id = useId();
    const { name, range, step, units } = WeatherConfig.items[setting];
    const display = setting === "groundMist" ? `${Number(value.toFixed(2))} ${units}` : `${Math.round(value * 100)}%`;
    return <div className="rl-sidebar-field rw-range">
        <div className="rw-range-label">
            <label htmlFor={id}>{name}</label>
            <span className="rl-config-units" aria-hidden="true">{display}</span>
        </div>
        <input id={id} type="range" value={value} min={range?.min} max={range?.max} step={step}
            aria-valuetext={display} disabled={disabled}
            onChange={event => plugin.setWeatherSetting(setting, event.currentTarget.valueAsNumber)} />
    </div>;
}

function NumberSetting({ plugin, setting, value, disabled }: {
    plugin: RealWeatherPlugin;
    setting: NumberKey;
    value: number;
    disabled?: boolean;
}) {
    const [draft, setDraft] = useState<string>();
    const { name, range, units } = WeatherConfig.items[setting];
    return <label className="rl-sidebar-field">
        <span>{name} <span className="rl-config-units">{units}</span></span>
        <input type="number" value={draft ?? value} min={range?.min} max={range?.max} disabled={disabled}
            onChange={event => setDraft(event.currentTarget.value)}
            onBlur={event => {
                const next = event.currentTarget.valueAsNumber;
                if (!disabled && draft !== undefined && Number.isFinite(next)) {
                    const bounded = Math.min(range?.max ?? Infinity, Math.max(range?.min ?? -Infinity, Math.round(next)));
                    plugin.setWeatherSetting(setting, bounded);
                }
                setDraft(undefined);
            }}
            onKeyDown={event => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                } else if (event.key === "Escape" && draft !== undefined) {
                    event.preventDefault();
                    event.stopPropagation();
                    setDraft(undefined);
                }
            }} />
    </label>;
}

function SettingsSection({ title, initiallyOpen = false, children }: {
    title: string;
    initiallyOpen?: boolean;
    children: ReactNode;
}) {
    const id = useId();
    const [open, setOpen] = useState(initiallyOpen);
    return <div>
        <button type="button" className={open ? "rl-config-section-title" : "rl-config-section-title closed"}
            aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            {title}
        </button>
        <div id={id} hidden={!open}>
            {open && <div className="rl-config-panel">{children}</div>}
        </div>
    </div>;
}

export function WeatherPanel({ plugin }: { plugin: RealWeatherPlugin }) {
    const forecastTitleId = useId();
    const [, refresh] = useReducer((version: number) => version + 1, 0);
    useEffect(() => plugin.subscribePanel(refresh), [plugin]);
    const state = plugin.getPanelState();
    const { enabled, frame, renderer, options } = state;
    const selectedFits = fitsClimate(options.previewWeather, state);
    const followsForecast = options.previewWeather === "Automatic" || !selectedFits;
    const kind = followsForecast ? frame?.kind ?? "Automatic" : options.previewWeather;
    const condition = kind === "Automatic" ? "Local forecast" : weatherLabel(kind);
    const forecast = options.showForecast && options.weather && followsForecast ? frame?.forecast : undefined;
    const presetAllowed = (choice: WeatherOptions["previewWeather"]) =>
        weatherPresetEnabled(choice, options) && fitsClimate(choice, state);
    const weatherPaused = !options.weather;
    const lightPaused = !options.lighting;
    const fogPaused = weatherPaused || !options.fog;
    const mistPaused = weatherPaused || !options.interactiveFog;
    const skyEffectsPaused = weatherPaused || (!options.sunShowers || !options.rainbows) &&
        (!options.fantasyWeather || !options.auroraLights);
    const distortionPaused = weatherPaused || !options.weatherDistortion;
    const clockPaused = lightPaused && mistPaused && (skyEffectsPaused || options.skyEffectIntensity <= 0) &&
        (distortionPaused || options.distortionStrength <= 0) && (weatherPaused || !options.ambientMotes);
    const night = frame ? frame.night > 0.55 : options.previewTime === "Night" || options.previewTime === "Pre-dawn";

    return <div className="rl-config-panel rw-panel">
        <div className="rl-sidebar-plugin-toggle">
            <span>Enable Real Weather</span>
            <button type="button" role="switch" aria-checked={enabled} aria-label="Enable Real Weather"
                className={enabled ? "rl-switch on" : "rl-switch"} onClick={() => void plugin.toggleWeather(!enabled)}>
                <img src={runeliteImage("switcher_on.png")} alt="" width={25} height={15} />
            </button>
        </div>

        <section className="rw-sky" aria-label={followsForecast ? "Current conditions" : "Selected weather"}
            data-tone={climateTone(kind)} data-night={night}>
            <h2>{condition}</h2>
            <div className="rw-sky-details">
                {frame ? <span>{formatTime(frame.hour)}</span> : null}
                {(frame?.groundFogWeight ?? 0) > 0.12 ? <span>Ground mist</span> : null}
                {frame && frame.surface ? <span>{Math.round(frame.windSpeed * 3.6)} km/h toward {compassDirection(frame.windDirection)}</span> : null}
                {renderer ? <span>{renderer === "webgpu" ? "WebGPU" : "WebGL"}</span> : null}
            </div>
        </section>
        <p className="rl-config-description rw-status" role="status">{liveStatus(state)}</p>

        {forecast && forecast.length > 0 && <section className="rw-forecast" aria-labelledby={forecastTitleId}>
            <h3 id={forecastTitleId}>Local forecast</h3>
            <ol role="list">
                {forecast.map((entry, index) => <li key={index}>
                    <span>{weatherLabel(entry.kind)}</span>
                    <span className="rl-config-units">{formatForecastTime(entry.minutesUntil)}</span>
                </li>)}
            </ol>
        </section>}

        <section className="rl-config-panel" aria-label="Presets">
            <SelectSetting plugin={plugin} setting="previewWeather" value={options.previewWeather}
                disabled={weatherPaused} label="Weather preset" hint={weatherPaused || !selectedFits ? undefined : presetHint(options)}
                isChoiceEnabled={choice => choice === options.previewWeather || presetAllowed(choice)} />
            <div className="rw-quick" aria-label="Quick weather presets" role="group">
                {QUICK_PRESETS.map(([value, label]) => <button key={value} type="button" className="rl-sidebar-text-button" disabled={weatherPaused || !presetAllowed(value)}
                    aria-pressed={options.previewWeather === value && selectedFits} onClick={() => plugin.setWeatherSetting("previewWeather", value)}>
                    {label}
                </button>)}
            </div>
            <SelectSetting plugin={plugin} setting="previewTime" value={options.previewTime}
                disabled={clockPaused} label="Time of day" />
        </section>

        <SettingsSection title="Lighting &amp; weather" initiallyOpen>
            <ToggleSetting plugin={plugin} setting="lighting" value={options.lighting} />
            <ToggleSetting plugin={plugin} setting="weather" value={options.weather} />
            <ToggleSetting plugin={plugin} setting="lightning" value={options.lightning}
                disabled={weatherPaused || options.reducedEffects}
                hint={options.reducedEffects ? "Paused by Reduced effects." : WeatherConfig.items.lightning.description} />
            <ToggleSetting plugin={plugin} setting="weatherAudio" value={options.weatherAudio} disabled={weatherPaused} />
            <RangeSetting plugin={plugin} setting="nightBrightness" value={options.nightBrightness} disabled={lightPaused} />
        </SettingsSection>

        <SettingsSection title="Fog &amp; terrain">
            <ToggleSetting plugin={plugin} setting="wetSurfaces" value={options.wetSurfaces} disabled={weatherPaused} />
            <ToggleSetting plugin={plugin} setting="snowAccumulation" value={options.snowAccumulation} disabled={weatherPaused} />
            <ToggleSetting plugin={plugin} setting="fog" value={options.fog} disabled={weatherPaused} />
            <RangeSetting plugin={plugin} setting="fogAmount" value={options.fogAmount} disabled={fogPaused} />
            <ToggleSetting plugin={plugin} setting="interactiveFog" value={options.interactiveFog}
                disabled={weatherPaused} hint={WeatherConfig.items.interactiveFog.description} />
            <RangeSetting plugin={plugin} setting="groundMist" value={options.groundMist}
                disabled={mistPaused} />
        </SettingsSection>

        <SettingsSection title="Forecast &amp; weather types">
            <ToggleSetting plugin={plugin} setting="regionalLogic" value={options.regionalLogic}
                disabled={weatherPaused} hint={WeatherConfig.items.regionalLogic.description} />
            <ToggleSetting plugin={plugin} setting="showForecast" value={options.showForecast} disabled={weatherPaused} />
            <SelectSetting plugin={plugin} setting="weatherVolatility" value={options.weatherVolatility}
                disabled={weatherPaused} hint={WeatherConfig.items.weatherVolatility.description} />
            <NumberSetting plugin={plugin} setting="weatherChangeMinutes" value={options.weatherChangeMinutes} disabled={weatherPaused} />
            <NumberSetting plugin={plugin} setting="weatherTransitionSeconds" value={options.weatherTransitionSeconds} disabled={weatherPaused} />
            <SelectSetting plugin={plugin} setting="season" value={options.season} disabled={weatherPaused} />
            <ToggleSetting plugin={plugin} setting="sunShowers" value={options.sunShowers} disabled={weatherPaused} />
            <ToggleSetting plugin={plugin} setting="hailstorms" value={options.hailstorms} disabled={weatherPaused} />
            <ToggleSetting plugin={plugin} setting="extremeWeather" value={options.extremeWeather}
                disabled={weatherPaused} hint={WeatherConfig.items.extremeWeather.description} />
            <ToggleSetting plugin={plugin} setting="fantasyWeather" value={options.fantasyWeather}
                disabled={weatherPaused} hint={WeatherConfig.items.fantasyWeather.description} />
        </SettingsSection>

        <SettingsSection title="Visual effects">
            <ToggleSetting plugin={plugin} setting="rainbows" value={options.rainbows} disabled={weatherPaused || !options.sunShowers} />
            <ToggleSetting plugin={plugin} setting="auroraLights" value={options.auroraLights} disabled={weatherPaused || !options.fantasyWeather} />
            <RangeSetting plugin={plugin} setting="skyEffectIntensity" value={options.skyEffectIntensity} disabled={skyEffectsPaused} />
            <ToggleSetting plugin={plugin} setting="windTracers" value={options.windTracers} disabled={weatherPaused} />
            <ToggleSetting plugin={plugin} setting="weatherDistortion" value={options.weatherDistortion} disabled={weatherPaused}
                hint={WeatherConfig.items.weatherDistortion.description} />
            <RangeSetting plugin={plugin} setting="distortionStrength" value={options.distortionStrength}
                disabled={distortionPaused} />
            <ToggleSetting plugin={plugin} setting="ambientMotes" value={options.ambientMotes} disabled={weatherPaused}
                hint={WeatherConfig.items.ambientMotes.description} />
            <ToggleSetting plugin={plugin} setting="iceGlaze" value={options.iceGlaze} disabled={weatherPaused} />
        </SettingsSection>

        <SettingsSection title="Clock &amp; wind">
            <SelectSetting plugin={plugin} setting="timeMode" value={options.timeMode} disabled={clockPaused} />
            <NumberSetting plugin={plugin} setting="dayNightCycleMinutes" value={options.dayNightCycleMinutes}
                disabled={clockPaused || options.timeMode === "Local time"} />
            <SelectSetting plugin={plugin} setting="windDirection" value={options.windDirection} disabled={weatherPaused} />
        </SettingsSection>

        <SettingsSection title="Performance">
            <SelectSetting plugin={plugin} setting="quality" value={options.quality} />
            <ToggleSetting plugin={plugin} setting="reducedEffects" value={options.reducedEffects} />
        </SettingsSection>
    </div>;
}
