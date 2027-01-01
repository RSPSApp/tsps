/*
 * Copyright (c) 2017, Adam <Adam@sigterm.info>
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
import type { RuneScapeProfileType } from "./RuneScapeProfileType";
import { profileTypeOrdinal } from "./RuneScapeProfileType";
import { RuneScapeProfile } from "./RuneScapeProfile";

export const RSPROFILE_GROUP = "rsprofile";
export const RSPROFILE_DISPLAY_NAME = "displayName";
export const RSPROFILE_TYPE = "type";
const RSPROFILE_ACCOUNT_HASH = "accountHash";

type Settings = {
    getConfiguration(group: string, profile: string, key: string): string | undefined;
    setConfiguration(group: string, profile: string, key: string, value: string | number): void;
    unsetConfiguration(group: string, profile: string, key: string): void;
};

export function readProfile(settings: Settings, key: string): RuneScapeProfile {
    const read = (name: string) => settings.getConfiguration(RSPROFILE_GROUP, key, name);
    return new RuneScapeProfile(
        read(RSPROFILE_DISPLAY_NAME),
        read(RSPROFILE_TYPE) as RuneScapeProfileType | undefined,
        Number(read(RSPROFILE_ACCOUNT_HASH) ?? RuneScapeProfile.ACCOUNT_HASH_INVALID),
        key,
    );
}

export function findProfile(profiles: readonly RuneScapeProfile[], accountHash: number, type: RuneScapeProfileType): RuneScapeProfile | undefined {
    if (accountHash === RuneScapeProfile.ACCOUNT_HASH_INVALID) return undefined;
    return profiles.find((profile) => profile.getType() === type && profile.getAccountHash() === accountHash);
}

/** The key follows from the account and the kind of world, so two tabs make the same one. */
export function createProfile(settings: Settings, profiles: readonly RuneScapeProfile[], accountHash: number, type: RuneScapeProfileType, displayName: string | undefined): RuneScapeProfile {
    const keys = new Set(profiles.map((profile) => profile.getKey()));
    const bytes = Uint8Array.from({ length: 6 }, (_, i) => Math.floor(accountHash / 2 ** (8 * i)) % 256);
    bytes[0] += profileTypeOrdinal(type);
    for (let i = 0; i < 0xff; i++, bytes[1]++) {
        const key = `${RSPROFILE_GROUP}.${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_")}`;
        if (keys.has(key)) continue;
        try {
            settings.setConfiguration(RSPROFILE_GROUP, key, RSPROFILE_ACCOUNT_HASH, accountHash);
            settings.setConfiguration(RSPROFILE_GROUP, key, RSPROFILE_TYPE, type);
            if (displayName) settings.setConfiguration(RSPROFILE_GROUP, key, RSPROFILE_DISPLAY_NAME, displayName);
        } catch (error) {
            // The browser's storage is full: half a profile would keep its key from the whole one.
            for (const name of [RSPROFILE_ACCOUNT_HASH, RSPROFILE_TYPE]) settings.unsetConfiguration(RSPROFILE_GROUP, key, name);
            throw error;
        }
        return new RuneScapeProfile(displayName, type, accountHash, key);
    }
    throw new Error("too many rs profiles");
}
