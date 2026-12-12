import { parseHelperCatalog, parseHelperResponse, type HelperCatalog, type HelperResponse, type OrderedClientEvent, type ReadonlyClientSnapshot } from "./QuestHelperProtocol";
export type HelperSessionState = {
    selected: string;
    variant?: string;
    catalog: HelperCatalog | null;
    result: HelperResponse | null;
    status: string;
    /** The status is an error (a failed request or a server error frame), not a wait. */
    failed?: boolean;
    version: number;
};
export class QuestHelperSession {
    private account: string | null = null;
    private session = "";
    private sequence = 0;
    private lastTick = -1;
    private inFlight = false;
    private autoSelectTutorial = true;
    private lastCatalogTick = -1;
    private pendingLock?: { section: number; locked: boolean };
    /** Settings the engine reads (QuestHelperConfig), sent with every evaluation. */
    engineConfig: () => Record<string, boolean | number> | undefined = () => undefined;
    /** Whether the next evaluation should include the quest bank tab (the bank is open). */
    wantsBankTab: () => boolean = () => false;
    /** Quests that went from not started to started since the last call (QuestManager's autostart). */
    private started: string[] = [];
    private state: HelperSessionState = { selected: "", catalog: null, result: null, status: "Log in to use Quest Helper.", version: 0 };
    private readonly listeners = new Set<() => void>();
    constructor(private readonly send: (data: unknown) => void, private readonly sessionId = () => globalThis.crypto.randomUUID()) { }
    getState = (): HelperSessionState => this.state;
    hasPendingEvaluation(): boolean { return this.inFlight; }
    /** The browser session the server knows this helper by, or "" between sessions. */
    currentSession(): string { return this.session; }
    isCurrentMessage(data: {
        protocol?: unknown;
        session?: unknown;
    }): boolean { return !!this.account && !!this.session && data.protocol === 1 && data.session === this.session; }
    acceptError(data: {
        protocol?: unknown;
        session?: unknown;
        sequence?: unknown;
        message?: unknown;
        code?: unknown;
    }): boolean {
        if (!this.isCurrentMessage(data) || (data.sequence !== undefined && data.sequence !== this.sequence) || typeof data.message !== "string")
            return false;
        if (data.code === "QUEST_HELPER_REUSE_STALE") {
            // The server lost the sections this snapshot reused: the guide shown still holds, so it stays up
            // while the next tick resends every section in full.
            this.inFlight = false;
            this.lastTick = -1;
            return true;
        }
        this.fail(data.message.slice(0, 16384));
        return true;
    }
    restart(message: string): void { this.endSession(); this.lastTick = -1; this.patch({ result: null, status: message, failed: false }); }
    subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
    select(questKey: string, variant?: string): void {
        this.autoSelectTutorial = false;
        if (questKey === this.state.selected && variant === this.state.variant)
            return;
        this.endSession();
        this.patch({ selected: questKey, variant, result: null, status: questKey ? "Waiting for a fresh game snapshot…" : "Choose a quest.", failed: false });
        this.lastTick = -1;
    }
    update(account: string | null, snapshot?: ReadonlyClientSnapshot, events: readonly OrderedClientEvent[] = []): void {
        if (account !== this.account) {
            this.endSession();
            this.account = account;
            this.autoSelectTutorial = true;
            this.lastTick = -1;
            this.patch({ result: null, catalog: null, status: account ? "Loading quest catalog…" : "Log in to use Quest Helper.", failed: false });
        }
        if (!account)
            return;
        if (!this.session) {
            this.session = this.sessionId();
            this.sequence = 0;
            this.lastCatalogTick = snapshot?.tick ?? -1;
            this.send({ type: "catalog", protocol: 1, session: this.session });
            if (this.state.selected)
                this.send({ type: "select", protocol: 1, session: this.session, questKey: this.state.selected, helperVariant: this.state.variant });
        }
        if (!snapshot)
            return;
        if (!this.state.selected && (this.lastCatalogTick < 0 || snapshot.tick - this.lastCatalogTick >= 10)) {
            this.lastCatalogTick = snapshot.tick;
            this.send({type:"catalog",protocol:1,session:this.session});
        }
        if (!this.state.selected || snapshot.tick === this.lastTick || this.inFlight)
            return;
        this.lastTick = snapshot.tick;
        const lockSection = this.pendingLock;
        this.pendingLock = undefined;
        const request = { type: "evaluate", protocol: 1, session: this.session, sequence: ++this.sequence, questKey: this.state.selected, helperVariant: this.state.variant, snapshot, events, config: this.engineConfig(), lockSection, ...(this.wantsBankTab() ? { bankTab: true } : {}) };
        this.inFlight = true;
        this.send(request);
    }
    accept(data: unknown): boolean {
        const result = parseHelperResponse(data);
        if (!result || !this.account || result.session !== this.session || result.sequence !== this.sequence || result.questKey !== this.state.selected)
            return false;
        this.inFlight = false;
        this.noteStarted(result.questProgress ?? []);
        const updated = new Map(result.questProgress?.map(quest=>[quest.questKey,quest]) ?? []);
        const currentCatalog = this.state.catalog ? {...this.state.catalog,quests:this.state.catalog.quests.map(quest=>({...quest,...updated.get(quest.questKey)}))} : null;
        // A shut-down helper ("closed") does not mean finished: questProgress says whether it is.
        const catalog = result.status === "complete" && currentCatalog ? {
            ...currentCatalog,
            quests: currentCatalog.quests.map(quest => quest.questKey === result.questKey ? { ...quest, status: "FINISHED" as const } : quest),
        } : currentCatalog;
        this.patch({ result, catalog, status: result.status === "active" ? "Guided route active" : result.status === "complete" || result.status === "closed" && updated.get(result.questKey)?.status === "FINISHED" ? "Quest complete" : result.status === "unsupported" ? "This route is unsupported" : "Quest Helper is unavailable", failed: false });
        return true;
    }
    acceptCatalog(data: unknown): boolean {
        if (!data || typeof data !== "object" || (data as {
            session?: unknown;
        }).session !== this.session || !this.account)
            return false;
        const catalog = parseHelperCatalog(data);
        if (!catalog)
            return false;
        this.noteStarted(catalog.quests);
        this.patch({ catalog, status: this.state.selected ? this.state.status : "Choose a quest.", failed: !!this.state.selected && this.state.failed });
        if (this.state.selected === "learning_the_ropes" && catalog.quests.some(quest => quest.questKey === this.state.selected && quest.eligibility?.eligible === false)) {
            this.select("");
        }
        if (this.autoSelectTutorial && !this.state.selected) {
            this.autoSelectTutorial = false;
            const tutorial = catalog.quests.find(quest => quest.questKey === "learning_the_ropes" && quest.supported && quest.eligibility?.eligible !== false && (quest.status === "NOT_STARTED" || quest.status === "IN_PROGRESS"));
            if (tutorial) this.select(tutorial.questKey, tutorial.helperVariant);
        }
        return true;
    }
    /** QuestStepPanel.lockSection: marks a section complete (or not) on the next evaluation. */
    lockSection(section: number, locked: boolean): void { this.pendingLock = { section, locked }; this.lastTick = -1; }
    /** Re-renders the panel after a change it shows but the session doesn't own (a list filter). */
    touch(): void { this.patch({}); }
    takeStartedQuests(): string[] { const started = this.started; this.started = []; return started; }
    private noteStarted(progress: readonly { questKey: string; status?: string }[]): void {
        const known = this.state.catalog?.quests;
        if (!known) return;
        for (const quest of progress) {
            const before = known.find(q => q.questKey === quest.questKey)?.status;
            if (before === "NOT_STARTED" && quest.status === "IN_PROGRESS" && !this.started.includes(quest.questKey)) this.started.push(quest.questKey);
        }
    }
    fail(message: string): void { this.inFlight = false; this.patch({ result: null, status: message, failed: true }); }
    /** Like fail(), but the helper is only waiting, so the panel offers no Reconnect. */
    wait(message: string): void { this.inFlight = false; this.patch({ result: null, status: message, failed: false }); }
    close(): void { this.endSession(); this.account = null; this.lastTick = -1; this.patch({ result: null, catalog: null, status: "Quest Helper is stopped.", failed: false }); }
    private endSession(): void { if (this.session)
        this.send({ type: "close", protocol: 1, session: this.session }); this.session = ""; this.sequence = 0; this.inFlight = false; }
    private patch(patch: Partial<HelperSessionState>): void { this.state = { ...this.state, ...patch, version: this.state.version + 1 }; for (const listener of this.listeners)
        listener(); }
}
