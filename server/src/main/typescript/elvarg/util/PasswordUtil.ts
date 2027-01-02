import { randomBytes, scrypt, timingSafeEqual, randomInt } from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 64;

/** The lengths the web client's login screen accepts (client/common/authentication.ts). */
const MIN_LENGTH = 8;
const MAX_LENGTH = 20;

/** The characters the official client lets you type in a password: printable ASCII but the backtick. */
const CHARACTERS = /^[ -_a-~]*$/;

export class PasswordUtil {
    /** Whether every character can be typed on each client's login screen. */
    public static hasAllowedCharacters(password: string): boolean {
        return CHARACTERS.test(password);
    }

    /** Why a player can't change their password to this one, or null when they can: they must be able to log in with it on each client. */
    public static newPasswordProblem(password: string): string | null {
        if (!PasswordUtil.hasAllowedCharacters(password)) {
            return `it can only have A-Z, a-z, 0-9, space and !"$%^&*()-_=+[{]};:'@#~,<.>/?\\|`;
        }
        if (password.length < MIN_LENGTH || password.length > MAX_LENGTH) {
            return `it must have ${MIN_LENGTH} to ${MAX_LENGTH} characters.`;
        }
        return null;
    }

    /** A random password for a reset: 10 characters from a-z and 0-9. */
    public static randomPassword(): string {
        const characters = "abcdefghijklmnopqrstuvwxyz0123456789";
        return Array.from({ length: 10 }, () => characters[randomInt(characters.length)]).join("");
    }

    public static async generatePasswordHashWithSalt(password: string): Promise<string> {
        const salt = randomBytes(16).toString("hex");
        const hash = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;

        return `${salt}:${hash.toString("hex")}`;
    }

    public static async passwordsMatch(plainTextPassword: string, passwordHashWithSalt: string): Promise<boolean> {
        const [salt, hashHex] = passwordHashWithSalt.split(":");
        if (!/^[0-9a-f]{32}$/i.test(salt) || !/^[0-9a-f]{128}$/i.test(hashHex)) return false;

        const hash = Buffer.from(hashHex, "hex");
        const candidate = (await scryptAsync(plainTextPassword, salt, hash.length)) as Buffer;

        return candidate.length === hash.length && timingSafeEqual(candidate, hash);
    }
}
