import { useState, useSyncExternalStore } from "react";
import { NavigationButton } from "@runelite/client/ui/NavigationButton";
import { imageIcon, runeliteImage } from "@runelite/client/ui/runeliteImages";
import type { QuestHelperPlugin, QuestHelperSettings } from "./QuestHelperPlugin";
import type { HelperOverview, HelperQuest, HelperSection, HelperWidget, PixelBounds, RequirementState } from "./QuestHelperProtocol";
import { wikiHref } from "./QuestHelperProtocol";
import { recommendedQuests } from "./QuestHelperRecommendations";
import { questLabel } from "./QuestHelperMenus";
import { Difficulty, QuestFilter, QuestHelperConfig, QuestOrdering } from "./QuestHelperConfig";
import { FILTER_SKILLS, filterTitle, questListSections, type AssistanceLevel } from "./QuestHelperOrdering";

/** The plugin surface the panel uses; tests pass a partial one. */
type PanelPlugin = Pick<QuestHelperPlugin, "getState" | "subscribe" | "selectQuest" | "retry"> & Partial<Pick<QuestHelperPlugin,
    "getConfig" | "setConfig" | "lockSection" | "applyAssistance" | "assistanceLevel" | "assistanceChosen" | "filteredSkills" | "setSkillFiltered">>;

const clean = (text: string): string => text.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]+>/g, "");
const css = (argb: number): string => `#${(argb >>> 0).toString(16).padStart(8, "0").slice(2)}`;
const enumLabel = (value: string): string => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ");

/** The config defaults, for a plugin that can't read config (and for the first render). */
export function defaultSettings(): QuestHelperSettings {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(QuestHelperConfig.items)) out[key] = item.default;
    return out as QuestHelperSettings;
}

/** QuestRequirementsPanel colours: pass, fail, partially passed (bank), boostable, or gray. */
function requirementColor(requirement: RequirementState, settings: QuestHelperSettings): string {
    const state = requirement.state ?? (requirement.met ? "pass" : "fail");
    if (state === "pass") return css(settings.passColour);
    if (state === "partial") return css(settings.partialSuccessColour);
    if (state === "boost") return css(settings.boostColour);
    if (state === "neutral") return "var(--rl-light-gray)";
    return css(settings.failColour);
}

function Requirements({ items, settings, none = "None" }: { items?: readonly RequirementState[]; settings: QuestHelperSettings; none?: string }): JSX.Element {
    if (!items?.length) return <p className="rl-qh-none">{none}</p>;
    // QuestRequirementsPanel.update: the label's colour is the only visible met/not-met sign; a
    // screen reader still hears it.
    return <ul className="rl-qh-reqs">{items.map((requirement, index) => {
        // QuestRequirementsPanel's "Go to wiki..": an item link lands on its Item sources. Only the
        // wiki is ever linked, so a payload cannot turn a requirement into a link elsewhere.
        const href = wikiHref(requirement.wikiUrl);
        return <li key={index} style={{ color: requirementColor(requirement, settings) }} title={requirement.tooltip}>
            <span className="rl-qh-sr">{requirement.met ? "Met: " : "Not met: "}</span>
            {href
                ? <a className="rl-qh-req-link" href={href} target="_blank" rel="noopener noreferrer" title={requirement.tooltip ?? "Open this item's sources on the wiki."}>{clean(requirement.name)}</a>
                : clean(requirement.name)}
        </li>;
    })}</ul>;
}

/** QuestRequirementsPanel.createHeader / createGenericGroup: a white "Title:" over a list box. */
function Group({ title, generic = false, children }: { title: string; generic?: boolean; children: React.ReactNode }): JSX.Element {
    return <section className={generic ? "rl-qh-group rl-qh-group-generic" : "rl-qh-group"} aria-label={title.replace(/:$/, "")}>
        <h4 className="rl-qh-group-header">{title}</h4>
        <div className="rl-qh-group-list">{children}</div>
    </section>;
}

/** QuestOverviewPanel's intro panel: always shown above the steps, never collapsed. A requirement
 *  group with nothing to show is hidden (QuestRequirementsPanel.update); the rest say "None". */
function Overview({ overview, settings }: { overview: HelperOverview; settings: QuestHelperSettings }): JSX.Element {
    const rewards = overview.rewards ?? [];
    // Same rule as a requirement link: only the wiki is ever linked.
    const wiki = wikiHref(overview.wikiUrl);
    const requirements = (title: string, items?: readonly RequirementState[]) => items?.length
        ? <Group title={title}><Requirements items={items} settings={settings}/></Group> : null;
    return <div className="rl-qh-intro">
        {requirements("General requirements:", overview.generalRequirements)}
        {requirements("Recommended:", overview.generalRecommended)}
        {requirements("Item requirements:", overview.itemRequirements)}
        {requirements("Recommended items:", overview.itemRecommended)}
        <Group title="Enemies to defeat:" generic>
            <p className="rl-qh-none rl-qh-text">{overview.combatRequirements?.length ? overview.combatRequirements.map(clean).join("\n") : "None"}</p>
        </Group>
        {!!overview.notes?.length && <Group title="Notes:" generic><p className="rl-qh-note rl-qh-text">{overview.notes.map(clean).join("\n\n")}</p></Group>}
        {/* QuestRewardsPanel.setRewards: one reward a line, a blank line between reward types. */}
        <Group title="Rewards:">
            {settings.hideQuestRewards ? <p className="rl-qh-none">Hidden by the "Hide quest rewards" config</p>
                : !rewards.length ? <p className="rl-qh-none">None</p>
                : <p className="rl-qh-text">{rewards.map((reward, i) => (i === 0 ? "" : reward.type === rewards[i - 1].type ? "\n" : "\n\n") + clean(reward.text)).join("")}</p>}
        </Group>
        {wiki && <Group title="External Resources:" generic><a className="rl-qh-wiki" href={wiki} target="_blank" rel="noopener noreferrer" title="Open the official wiki in your browser.">Open RuneScape Wiki</a></Group>}
    </div>;
}

/** A section is current when it holds the current step, or (QuestSectionSection) one of its
 *  child sections does. */
const isCurrent = (section: HelperSection): boolean => section.active || !!section.children?.some(child => !child.hidden && isCurrent(child));

/** QuestStepPanel / QuestSectionSection: only the current section is open (collapse() unless it
 *  holds the current step). Its header is orange with black text; the others are near-black and
 *  dimmed while collapsed. A header click opens or closes it; the player's lock box collapses it
 *  and unticking reopens it (lockSection); a lock the game forces collapses it once (updateLock).
 *  Steps are plain text, not numbered. */
function Section({ section, plugin, settings, step }: { section: HelperSection; plugin: PanelPlugin; settings: QuestHelperSettings; step?: string }): JSX.Element | null {
    const current = isCurrent(section);
    const forced = section.unlockable === false;
    const [open, setOpen] = useState(current);
    const [seen, setSeen] = useState({ current, forced, step });
    // On every new active step (QuestManager's lastStep check) updateHighlight expands the section
    // holding it and removeHighlight collapses all the others, undoing what the player opened or closed.
    if (seen.current !== current || seen.forced !== forced || seen.step !== step) {
        setSeen({ current, forced, step });
        if (seen.current !== current || seen.step !== step) setOpen(current);
        else if (forced) setOpen(false);
    }
    if (section.hidden) return null;
    const lock = section.lockable && plugin.lockSection ? <input type="checkbox" className="rl-qh-lock" checked={!!section.locked} disabled={forced}
        title={section.locked ? "Mark section as incomplete" : "Mark section as complete"} aria-label={section.locked ? "Mark section as incomplete" : "Mark section as complete"}
        onChange={event => { plugin.lockSection!(section.index, event.target.checked); setOpen(!event.target.checked); }}/> : null;
    const className = `rl-qh-section${current ? " rl-qh-active" : ""}${open ? "" : " rl-qh-collapsed"}`;
    return <section className={className}>
        <div className="rl-qh-section-header">
            <button type="button" className="rl-qh-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{clean(section.title)}</button>
            {lock}
        </div>
        {open && <div className="rl-qh-section-body">
            {!!section.requirements.length && <Group title="Bring the following items:"><Requirements items={section.requirements} settings={settings}/></Group>}
            {!!section.recommended.length && <Group title="Optionally bring the following items:"><Requirements items={section.recommended} settings={settings}/></Group>}
            <ul className="rl-qh-steps">{section.steps.map((step, i) =>
                <li key={i} className={step.active ? "rl-qh-step-active" : step.faded ? "rl-qh-step-faded" : undefined} title={step.tooltip} aria-current={step.active ? "step" : undefined}>
                    {step.text.map(clean).join("\n")}
                </li>)}</ul>
            {section.children?.map(child => <Section key={child.index} section={child} plugin={plugin} settings={settings} step={step}/>)}
        </div>}
    </section>;
}

/** AssistLevelPanel: "Choose Assist Level", then Full, Medium and Minimum, each with its button. It replaces
 *  the search bar and the quest view while it is open, as RuneLite's settings view does. */
function Assistance({ plugin, onDone }: { plugin: PanelPlugin; onDone?: () => void }): JSX.Element {
    const current = plugin.assistanceLevel?.();
    const levels: [AssistanceLevel, string, string][] = [
        ["full", "Full Assistance", "Gives you the full helper experience, highlighting objects & dialogue options, puzzler solvers, and with arrows so you know where to go."],
        ["medium", "Medium Assistance", "This enables most overlay-based help, but hides puzzle solutions. This is a good option if you want to still have guidance, but still solve certain parts for yourself."],
        ["minimum", "Minimum Assistance", "This disables most overlay-based help, and hides puzzle solutions. This is a good option if you just want the sidebar with helpful information, as it will still track where you are in the quest, and show items needed."],
    ];
    return <section aria-label="Choose Assist Level" className="rl-qh-assist">
        <p className="rl-qh-assist-title">Choose Assist Level</p>
        {levels.map(([level, title, description]) => <div key={level} className="rl-qh-assist-level">
            <p className="rl-qh-assist-name">{title}</p><p className="rl-qh-assist-text">{description}</p>
            <button type="button" className={`rl-qh-assist-button${current === level ? " rl-qh-assist-button-active" : ""}`} onClick={() => { plugin.applyAssistance?.(level); onDone?.(); }}>Use {level} assistance</button>
        </div>)}
    </section>;
}

function Dropdown({ label, value, values, onChange, title = enumLabel }: { label: string; value: string; values: readonly string[]; onChange: (value: string) => void; title?: (value: string) => string }): JSX.Element {
    return <label className="rl-sidebar-field rl-qh-dropdown">
        <span>{label}</span>
        <select value={value} onChange={event => onChange(event.target.value)}>{values.map(v => <option key={v} value={v}>{title(v)}</option>)}</select>
    </label>;
}

/** QuestSelectPanel row: name in its state colour and the start button. */
function QuestRow({ quest, catalog, plugin, settings, selected }: { quest: HelperQuest; catalog: readonly HelperQuest[]; plugin: PanelPlugin; settings: QuestHelperSettings; selected: boolean }): JSX.Element {
    const color = quest.status === "FINISHED" ? css(settings.passColour) : quest.status === "IN_PROGRESS" ? "#f0cf7b" : "var(--rl-text)";
    const detail = quest.status === "FINISHED" ? "Complete" : !quest.supported ? "Unsupported route" : quest.eligibility?.eligible ? "Requirements met" : quest.eligibility?.missing.join("; ") || "Requirements not checked";
    return <button type="button" className="rl-qh-quest" aria-pressed={selected} onClick={() => plugin.selectQuest(quest.questKey, quest.helperVariant)}>
        <span className="rl-qh-quest-name" style={{ color }}>{questLabel(quest, catalog)}</span>
        <img src={runeliteImage("quest_helper_start.png")} alt="" width={16} height={16}/>
        <small className={quest.supported ? "rl-qh-quest-detail" : "rl-qh-quest-detail rl-qh-warn"}>{detail}</small>
    </button>;
}

export function QuestHelperPanel({ plugin }: { plugin: PanelPlugin }): JSX.Element {
    const state = useSyncExternalStore(plugin.subscribe, plugin.getState, plugin.getState);
    const settings = plugin.getConfig?.() ?? defaultSettings();
    const [search, setSearch] = useState("");
    const [showAssist, setShowAssist] = useState(false);
    const [showSkills, setShowSkills] = useState(false);
    const catalog = state.catalog?.quests ?? [];
    const skills = plugin.filteredSkills?.() ?? new Set<string>();
    const sections = questListSections(catalog, { ...settings, filteredSkills: skills, search, label: q => questLabel(q, catalog) });
    const selected = catalog.find(quest => quest.questKey === state.selected && (!state.variant || quest.helperVariant === state.variant));
    const recommendations = recommendedQuests(catalog, state.result?.status === "complete" ? "" : state.selected);
    const tutorial = recommendations.find(quest => quest.questKey === "learning_the_ropes");
    const technicalStatus = /(?:\b[A-Za-z_$]\w*\.){2,}|\b[A-Z]\w*\.[A-Za-z_$]\w*/.test(state.status);
    const showQuest = !!state.selected && !search;
    const needsAssist = showQuest && plugin.assistanceChosen && !plugin.assistanceChosen();
    const settingsView = !!plugin.applyAssistance && (showAssist || !!needsAssist);
    // RuneLite has no status line: only a grey message under the search bar while there is nothing to list,
    // and no diagnostics. Ours keep them for when the helper is actually in trouble.
    const unusable = state.result?.status === "unsupported" || state.result?.status === "unavailable";
    const waiting = showQuest ? !state.result || unusable : !state.catalog;
    const noMatches = !showQuest && !!state.catalog && !sections.some(section => section.quests.length);
    const message = noMatches ? "There are no quests available that match your current filters"
        : !waiting || technicalStatus ? "" : state.status === "Log in to use Quest Helper." ? "Please log in to see available quests" : state.status;
    const trouble = technicalStatus || !!state.failed || !!state.result?.diagnostics.length || state.result?.status === "unavailable";
    // The cog closes the settings view; a quest still waiting for its first level goes back to the list, unstarted.
    const toggleSettings = () => { if (!settingsView) return setShowAssist(true); if (needsAssist) plugin.selectQuest(""); setShowAssist(false); };
    const set = (key: keyof QuestHelperSettings) => (value: string | boolean) => plugin.setConfig?.(key, value);

    return <div className="rl-sidebar-scrollable rl-qh-panel">
        <div className="rl-qh-title">
            <span>Quest Helper</span>
            {plugin.applyAssistance && <button type="button" className="rl-qh-icon-button rl-qh-settings" aria-pressed={settingsView} title="Change your settings" onClick={toggleSettings}>
                <img src={runeliteImage("quest_helper_settings_icon.png")} alt="Change your settings" width={16} height={16}/>
            </button>}
        </div>
        {settingsView ? <Assistance plugin={plugin} onDone={() => setShowAssist(false)}/> : <>
        <div className="rl-qh-search-panel">
            <label className="rl-plugin-search rl-qh-search">
                <img className="rl-plugin-search-icon" src={runeliteImage("search.png")} alt="" width={24} height={24}/>
                <input type="search" value={search} aria-label="Search quests" onChange={event => setSearch(event.target.value)}
                    onKeyDown={event => { if (event.key === "Escape" && search) { event.stopPropagation(); setSearch(""); } }}/>
            </label>
            {message && <p role="status" className="rl-qh-message">{message}</p>}
        </div>

        {showQuest ? <section aria-label="Selected quest" className="rl-qh-overview">
            <div className="rl-qh-quest-header">
                <h3>{selected ? questLabel(selected, catalog) : state.result?.overview?.name ?? "Selected quest"}</h3>
                <button type="button" className="rl-qh-icon-button" title="Stop helping" aria-label="Stop helping" onClick={() => plugin.selectQuest("")}>
                    <img src={runeliteImage("quest_helper_close.png")} alt="" width={14} height={14}/>
                </button>
            </div>
            {state.result?.status === "complete" && <p role="alert" className="rl-qh-complete">Quest complete! Choose your next guide below.</p>}
            {state.result?.overview && <Overview overview={state.result.overview} settings={settings}/>}
            {state.result?.sections ? state.result.sections.map(section => <Section key={`${state.result!.questKey}:${state.variant ?? ""}:${section.index}`} section={section} plugin={plugin} settings={settings} step={state.result!.activeStep?.id}/>)
                : state.result?.panels.map((panel, index) => <details key={index}><summary>{clean(panel.title)}</summary>{panel.text?.map((text, i) => <p key={i}>{clean(text)}</p>)}{panel.requirements && <Requirements items={panel.requirements} settings={settings}/>}</details>)}
        </section> : <>
            {plugin.setConfig && <div className="rl-qh-filters">
                <Dropdown label="Filters" value={settings.filterListBy} values={Object.keys(QuestFilter)} onChange={set("filterListBy")} title={filterTitle}/>
                <Dropdown label="Difficulty" value={settings.difficulty} values={Object.keys(Difficulty)} onChange={set("difficulty")}/>
                <Dropdown label="Ordering" value={settings.orderListBy} values={Object.keys(QuestOrdering)} onChange={set("orderListBy")}/>
                <label className="rl-sidebar-check"><input type="checkbox" checked={settings.showCompletedQuests} onChange={event => set("showCompletedQuests")(event.target.checked)}/>Show completed quests</label>
                {plugin.setSkillFiltered && <>
                    <button type="button" className="rl-qh-button" aria-expanded={showSkills} onClick={() => setShowSkills(!showSkills)}>{skills.size ? `Skill filters (${skills.size})` : "Skill filters"}</button>
                    {showSkills && <div className="rl-qh-skills" aria-label="Skill filters">{FILTER_SKILLS.map(skill =>
                        <button type="button" key={skill} className={`rl-qh-skill${skills.has(skill) ? " rl-qh-skill-off" : ""}`} aria-pressed={skills.has(skill)}
                            title={skills.has(skill) ? `Show quests involving ${skill}` : `Hide quests involving ${skill}`} onClick={() => plugin.setSkillFiltered!(skill, !skills.has(skill))}>
                            <img src={runeliteImage(`skill_icons_small/${skill.toLowerCase()}.png`)} alt={skill} width={17} height={17}/>
                        </button>)}</div>}
                </>}
            </div>}
            {!search && !!recommendations.length && <section aria-label="Recommended quests">
                <h3>Recommended next</h3>
                <p className="rl-sidebar-panel-copy">{tutorial ? "Finish Tutorial Island first. The guide follows your progress through each lesson." : "Based on your base levels, completed quests, quest points and combat level. These quests meet the cache's start requirements."}</p>
                {recommendations.map(quest => <button type="button" key={quest.questKey} className="rl-qh-quest" onClick={() => plugin.selectQuest(quest.questKey, quest.helperVariant)}>
                    <span className="rl-qh-quest-name">{questLabel(quest, catalog)}</span>
                    <small className="rl-qh-quest-detail rl-qh-accent">{quest.status === "IN_PROGRESS" ? "Continue guide" : "Start guide"}</small>
                    {!!quest.eligibility?.recommendedMissing.length && <small className="rl-qh-quest-detail rl-qh-warn">Suggested preparation: {quest.eligibility.recommendedMissing.join("; ")}</small>}
                </button>)}
            </section>}
            {!search && state.catalog && !recommendations.length && <p className="rl-sidebar-panel-copy">No other eligible quests found yet. Check the quest list below for missing requirements.</p>}
            <div aria-label="Quest catalog">{sections.map((section, i) => <div key={i}>
                {section.title && <div className="rl-qh-section-title">{section.title}</div>}
                {section.quests.map(quest => <QuestRow key={`${quest.questKey}:${quest.helperVariant ?? ""}`} quest={quest} catalog={catalog} plugin={plugin} settings={settings}
                    selected={quest.questKey === state.selected && quest.helperVariant === state.variant}/>)}
            </div>)}
            </div>
        </>}

        {trouble && <><details aria-label="Helper diagnostics" className="rl-qh-diagnostics"><summary>Helper diagnostics</summary>
            {technicalStatus && <p className="rl-qh-wrap">{state.status}</p>}
            {state.result?.diagnostics.map((diagnostic, index) => <p key={index} className="rl-qh-warn rl-qh-wrap">{diagnostic.code}: {diagnostic.message}{diagnostic.method ? ` (${diagnostic.method})` : ""}{diagnostic.helper ? ` — ${diagnostic.helper}` : ""}</p>)}
            {state.catalog && <p className="rl-sidebar-panel-copy rl-qh-wrap">Helper source: {state.catalog.sourceCommit}</p>}
        </details>
        <button type="button" className="rl-qh-button" onClick={() => plugin.retry()}>Reconnect helper</button></>}
        </>}
    </div>;
}

export function createQuestHelperNavigationButton(plugin: QuestHelperPlugin): NavigationButton { return NavigationButton.builder().tooltip("Quest Helper").icon(imageIcon(runeliteImage("quest_icon.png"))).priority(6).panel(() => <QuestHelperPanel plugin={plugin}/>).build(); }

export function visibleHelperWidgetBounds(widgets: readonly HelperWidget[], ids: ReadonlySet<number>, itemIds: ReadonlySet<number>): PixelBounds[] {
    const result: PixelBounds[] = [];
    const emitted = new Set<string>();
    const walk = (widget: HelperWidget, ancestorHidden = false) => {
        const hidden = ancestorHidden || widget.hidden;
        if (!hidden && widget.bounds && (ids.has(widget.id) || (widget.itemId !== undefined && itemIds.has(widget.itemId)))) {
            const key = `${widget.runtimeId ?? widget.id}:${widget.index ?? -1}`;
            if (!emitted.has(key)) { result.push(widget.bounds); emitted.add(key); }
        }
        for (const child of [...(widget.children ?? []), ...(widget.staticChildren ?? []), ...(widget.dynamicChildren ?? []), ...(widget.nestedChildren ?? [])]) if (child) walk(child, hidden);
    };
    widgets.forEach(widget => walk(widget));
    return result;
}

/** The engine's portable drawings: widget hints, world lines and puzzle solutions. */
export function QuestHelperOverlay({ plugin }: { plugin: QuestHelperPlugin }): JSX.Element | null {
    const state = useSyncExternalStore(plugin.subscribe, plugin.getState, plugin.getState);
    const snapshot = plugin.getSnapshot();
    const config = plugin.getConfig();
    const step = state.result?.activeStep;
    if (!plugin.isStarted() || !plugin.isEnabled() || state.result?.status !== "active" || !snapshot?.geometry || !step)
        return null;
    const widgetIds = new Set([...step.widgets.map(widget => widget.id), ...step.targets.filter(target => target.kind === "widget").flatMap(target => [...(target.id === undefined ? [] : [target.id]), ...(target.ids ?? [])])]);
    const bounds = config.showWidgetHints ? visibleHelperWidgetBounds(snapshot.widgets, widgetIds, new Set()) : [];
    const color = css(config.targetOverlayColor);
    return <svg aria-hidden="true" viewBox={`0 0 ${snapshot.geometry.width} ${snapshot.geometry.height}`} preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "hidden" }}>
        {bounds.map((rect, index) => <rect key={index} {...rect} fill="none" stroke={color} strokeWidth="2"/>)}
        {step.overlays.map((overlay, index) => {
            const stroke = overlay.color === undefined ? color : typeof overlay.color === "string" ? overlay.color : `#${(overlay.color >>> 0).toString(16).padStart(6, "0").slice(-6)}`;
            if (overlay.kind === "path")
                return <path key={index} d={overlay.path?.map(part => `${part.op}${part.values.join(" ")}`).join(" ")} fill={overlay.fill ?? "none"} stroke={overlay.stroke} strokeWidth={overlay.lineWidth ?? 1}/>;
            if (overlay.kind === "image")
                return <image key={index} href={overlay.dataUrl} x={overlay.x} y={overlay.y} width={overlay.width} height={overlay.height}/>;
            if (overlay.kind === "rect")
                return <rect key={index} x={overlay.x} y={overlay.y} width={overlay.width} height={overlay.height} fill="none" stroke={stroke} strokeWidth="2"/>;
            if (overlay.kind === "line")
                return <line key={index} x1={overlay.x} y1={overlay.y} x2={overlay.x2} y2={overlay.y2} stroke={stroke} strokeWidth="2"/>;
            if (overlay.kind === "text")
                return <text key={index} x={overlay.x} y={overlay.y} fill={stroke} stroke="#111" paintOrder="stroke" strokeWidth="2" fontSize={overlay.fontSize ?? 14}>{overlay.text}</text>;
            return <polygon key={index} points={overlay.points?.map(point => `${point.x},${point.y}`).join(" ")} stroke={stroke} fill="none" strokeWidth="2"/>;
        })}
    </svg>;
}
