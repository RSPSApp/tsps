import type { World } from "@runelite/api/World";
import type { WorldType } from "@runelite/api/WorldType";

/** An empty world for a plugin to fill in. */
export class WorldImpl implements World {
    private types = new Set<WorldType>();
    private playerCount = 0;
    private location = 0;
    private id = 0;
    private activity = "";
    private address = "";

    getTypes(): Set<WorldType> {
        return new Set(this.types);
    }

    setTypes(types: Set<WorldType>): void {
        this.types = new Set(types);
    }

    getPlayerCount(): number {
        return this.playerCount;
    }

    setPlayerCount(playerCount: number): void {
        this.playerCount = playerCount;
    }

    getLocation(): number {
        return this.location;
    }

    setLocation(location: number): void {
        this.location = location;
    }

    getId(): number {
        return this.id;
    }

    setId(id: number): void {
        this.id = id;
    }

    getActivity(): string {
        return this.activity;
    }

    setActivity(activity: string): void {
        this.activity = activity;
    }

    getAddress(): string {
        return this.address;
    }

    setAddress(address: string): void {
        this.address = address;
    }
}
