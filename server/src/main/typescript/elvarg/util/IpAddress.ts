import { isIP } from "net";

/**
 * One spelling for an IP address, so two of them can be compared as text: an IPv4 address seen
 * through IPv6 ("::ffff:1.2.3.4", as a dual-stack socket reports a direct connection) as that IPv4
 * address, other IPv6 in its short lower-case form without a zone. Text that is no address (a
 * headless client's "headless", "") is only trimmed.
 */
export function canonicalAddress(address: string): string {
  const text = address.trim();
  const plain = text.split("%")[0];
  if (isIP(plain) !== 6) return isIP(plain) === 4 ? plain : text;
  const short = new URL(`http://[${plain}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(short);
  if (!mapped) return short;
  const [high, low] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}
