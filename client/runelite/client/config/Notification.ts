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

    isEnabled(): boolean {
        return this.enabled;
    }

    /** As it is stored, which RuneLite reads too. */
    toString(): string {
        return String(this.enabled);
    }
}
