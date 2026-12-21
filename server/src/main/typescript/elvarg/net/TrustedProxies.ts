import { BlockList, isIP } from "net";

const MAX_WARNED = 50;

/**
 * The proxies on other hosts whose `X-Real-IP` names the player (nginx, or a forward the
 * RuneLite gateway is reached through): TRUSTED_PROXY_ADDRESSES, IP addresses or CIDR ranges, comma apart. None by default:
 * any client can send the header, so an address that isn't listed is only ever itself. A proxy
 * listed here must overwrite the header its own clients send.
 */
export class TrustedProxies {
  private static source: string | undefined;
  private static list = new BlockList();
  /** The unlisted hosts already warned about; any client can be one, so only so many are. */
  private static readonly warned = new Set<string>();

  static includes(address: string): boolean {
    const source = process.env.TRUSTED_PROXY_ADDRESSES ?? "";
    if (source !== TrustedProxies.source) {
      TrustedProxies.source = source;
      TrustedProxies.list = TrustedProxies.parse(source);
    }
    const plain = plainAddress(address);
    const family = isIP(plain);
    return family !== 0 && TrustedProxies.list.check(plain, family === 6 ? "ipv6" : "ipv4");
  }

  /** Says once per host that an unlisted one sent X-Real-IP: a proxy left off the list looks like this. */
  static warnUnlisted(address: string): void {
    if (TrustedProxies.warned.has(address) || TrustedProxies.warned.size >= MAX_WARNED) return;
    TrustedProxies.warned.add(address);
    console.warn(`[network] ignoring X-Real-IP from ${address}, which TRUSTED_PROXY_ADDRESSES doesn't list. `
      + "If that is your own proxy, list it; until then all its players count as one address.");
  }

  /** An entry that isn't an address or a range is reported and trusts nothing. */
  private static parse(source: string): BlockList {
    const list = new BlockList();
    for (const entry of source.split(",").map((part) => part.trim()).filter(Boolean)) {
      const [, host, bits] = /^([^/]+?)(?:\/(\d{1,3}))?$/.exec(entry) ?? [];
      const address = plainAddress(host ?? "");
      const family = isIP(address);
      const prefix = bits === undefined ? undefined : Number(bits);
      if (family === 0 || (prefix !== undefined && prefix > (family === 6 ? 128 : 32))) {
        console.error(`[network] TRUSTED_PROXY_ADDRESSES: "${entry}" is not an IP address or CIDR range; ignored`);
        continue;
      }
      const type = family === 6 ? "ipv6" : "ipv4";
      if (prefix === undefined) list.addAddress(address, type);
      else list.addSubnet(address, prefix, type);
    }
    return list;
  }
}

/** An IPv4 address a dual-stack socket reports as IPv6 ("::ffff:1.2.3.4"), as itself; no IPv6 zone. */
function plainAddress(address: string): string {
  return address.split("%")[0].replace(/^::ffff:(?=\d+\.)/i, "");
}
