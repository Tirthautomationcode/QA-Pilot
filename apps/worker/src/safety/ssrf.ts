import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  blocked.addSubnet(net, bits, 'ipv6');

const BLOCKED_NAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/** True for private, loopback, link-local, metadata and other non-public addresses. */
export function isPrivateAddress(address: string): boolean {
  const ip = stripBrackets(address).toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped?.[1]) return isPrivateAddress(mapped[1]);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (mappedHex?.[1] && mappedHex[2]) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const family = isIP(ip);
  if (family === 0) return true; // unparseable: treat as unsafe
  return blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

export type Lookup = (host: string) => Promise<string[]>;
const defaultLookup: Lookup = async (host) =>
  (await dns.lookup(host, { all: true })).map((a) => a.address);

/**
 * Throws SsrfError if `hostname` is, or resolves to, a non-public address.
 * Note: DNS is resolved here and again by the browser; a DNS-rebinding window remains (see DECISIONS.md).
 */
export async function assertPublicHost(
  hostname: string,
  opts: { allowPrivate?: boolean; lookup?: Lookup } = {},
): Promise<void> {
  if (opts.allowPrivate) return;
  const host = stripBrackets(hostname).toLowerCase().replace(/\.$/, '');
  if (BLOCKED_NAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.internal'))
    throw new SsrfError(`Host "${host}" is not allowed (internal name).`);
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new SsrfError(`Address ${host} is private or reserved.`);
    return;
  }
  let addresses: string[];
  try {
    addresses = await (opts.lookup ?? defaultLookup)(host);
  } catch {
    throw new SsrfError(`Host "${host}" could not be resolved.`);
  }
  if (addresses.length === 0) throw new SsrfError(`Host "${host}" has no addresses.`);
  const bad = addresses.find(isPrivateAddress);
  if (bad)
    throw new SsrfError(`Host "${host}" resolves to a private or reserved address (${bad}).`);
}
