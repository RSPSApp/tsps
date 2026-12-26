export type UrlLogin = { username: string; password: string };

/**
 * Takes a login (?username=X&password=Y) out of the page address, for local tools and tests.
 * Both leave the address on every page; only a page on this computer gets the login back.
 */
export function takeUrlLogin(): UrlLogin | undefined {
    try {
        const url = new URL(window.location.href);
        const username = url.searchParams.get("username");
        const password = url.searchParams.get("password");
        if (username === null && password === null) return undefined;

        url.searchParams.delete("username");
        url.searchParams.delete("password");
        window.history.replaceState({}, "", url.toString());

        if (!username || !password) return undefined;
        return /^(127\.0\.0\.1|\[::1\]|(.+\.)?localhost)$/.test(url.hostname) ? { username, password } : undefined;
    } catch {
        return undefined;
    }
}
