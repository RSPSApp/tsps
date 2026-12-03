type Availability = { webgpu: boolean; externalFog: boolean; assets: boolean; themes: ReadonlySet<string> };
let read: (() => Availability) | undefined;
const listeners = new Set<() => void>();

export function bindHdpsConfigAvailability(getAvailability?: () => Availability): void {
    read = getAvailability;
    notifyHdpsConfigAvailability();
}

export function hdpsConfigAvailability(): Availability | undefined { return read?.(); }

export function notifyHdpsConfigAvailability(): void {
    for (const listener of listeners) listener();
}

export function subscribeHdpsConfigAvailability(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
