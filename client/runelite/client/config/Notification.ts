/**
 * RuneLite's `Notification`: a setting that turns one of a plugin's notifications on or off, for
 * `notifier.notify(config.x(), message)`. How a notification looks and sounds can't be set per
 * setting here.
 */
export class Notification {
    static readonly OFF = new Notification(false);
    static readonly ON = new Notification(true);

    private constructor(private readonly enabled: boolean) {}

    static of(enabled: boolean): Notification {
        return enabled ? Notification.ON : Notification.OFF;
    }

    /** A stored one: `true` or `false`, or the JSON of a profile from RuneLite. */
    static parse(raw: string, fallback: Notification): Notification {
        try {
            const value: unknown = JSON.parse(raw);
            return Notification.of(typeof value === "boolean" ? value : (value as { enabled?: unknown }).enabled === true);
        } catch {
            return fallback;
        }
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    /** As it is stored, which RuneLite reads too. */
    toString(): string {
        return String(this.enabled);
    }
}
