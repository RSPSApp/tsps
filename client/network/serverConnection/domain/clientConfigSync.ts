import { send } from "../connection/send";

export interface ClientConfigSnapshot {
    account?: string;
    entries: Record<string, string>;
}

export interface ClientConfigDelta {
    set?: Record<string, string>;
    remove?: string[];
}

const snapshotListeners = new Set<(snapshot: ClientConfigSnapshot) => void>();
const beforeLogoutListeners = new Set<() => void>();

export function subscribeClientConfigSync(
    listener: (snapshot: ClientConfigSnapshot) => void,
): () => void {
    snapshotListeners.add(listener);
    return () => {
        snapshotListeners.delete(listener);
    };
}

export function emitClientConfigSync(snapshot: ClientConfigSnapshot): void {
    for (const listener of snapshotListeners) {
        try {
            listener(snapshot);
        } catch (error) {
            console.warn("[client_config_sync] listener error:", error);
        }
    }
}

export function subscribeBeforeLogout(listener: () => void): () => void {
    beforeLogoutListeners.add(listener);
    return () => {
        beforeLogoutListeners.delete(listener);
    };
}

export function emitBeforeLogout(): void {
    for (const listener of beforeLogoutListeners) {
        try {
            listener();
        } catch (error) {
            console.warn("[client_config_sync] beforeLogout listener error:", error);
        }
    }
}

export function sendClientConfigSync(delta: ClientConfigDelta): void {
    send({ type: "client_config_sync", payload: delta });
}
