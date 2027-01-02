/*
 * Copyright (c) 2020, melky <https://github.com/melkypie>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

/** The country a world is in. Canada, the Netherlands, Sweden and Finland aren't RuneLite's: worlds here are hosted there too. */
export class WorldRegion {
    static readonly UNITED_STATES_OF_AMERICA = new WorldRegion(0, "US", "USA");
    static readonly UNITED_KINGDOM = new WorldRegion(1, "GB", "GBR");
    static readonly CANADA = new WorldRegion(2, "CA", "CAN");
    static readonly AUSTRALIA = new WorldRegion(3, "AU", "AUS");
    static readonly NETHERLANDS = new WorldRegion(4, "NL", "NLD");
    static readonly SWEDEN = new WorldRegion(5, "SE", "SWE");
    static readonly FINLAND = new WorldRegion(6, "FI", "FIN");
    static readonly GERMANY = new WorldRegion(7, "DE", "DEU");
    static readonly BRAZIL = new WorldRegion(8, "BR", "BRA");
    static readonly JAPAN = new WorldRegion(9, "JP", "JPN");
    static readonly SINGAPORE = new WorldRegion(10, "SG", "SGP");
    static readonly SOUTH_AFRICA = new WorldRegion(12, "ZA", "ZAF");

    private constructor(private readonly id: number, private readonly alpha2: string, private readonly alpha3: string) {}

    static values(): WorldRegion[] {
        return Object.values(WorldRegion).filter((value): value is WorldRegion => value instanceof WorldRegion);
    }

    /** Null for a location that is no country we know. */
    static fromLocationId(locationId: number): WorldRegion | null {
        return WorldRegion.values().find((region) => region.id === locationId) ?? null;
    }

    /** The game's number for the country. */
    getId(): number {
        return this.id;
    }

    /** The ISO 3166-1 code of two letters. */
    getAlpha2(): string {
        return this.alpha2;
    }

    /** The ISO 3166-1 code of three letters. */
    getAlpha3(): string {
        return this.alpha3;
    }
}
