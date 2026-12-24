export class SkullType {
    public static readonly WHITE_SKULL = new SkullType(0);
    public static readonly RED_SKULL = new SkullType (1);
    /** A white skull whose wearer has the Forinthry surge (Wiki: Skull (status)). Frame 3 of the cache's headicons_pk. */
    public static readonly FORINTHRY_SURGE = new SkullType(3);

    iconId: number;

    constructor(iconId: number) {
        this.iconId = iconId;
    }

    public getIconId(): number {
        return this.iconId;
    }
}