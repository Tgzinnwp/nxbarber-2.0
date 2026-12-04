import { BlockList, isIP, SocketAddress } from 'node:net';

function normalizeIp(value) {
  if (!value || value.includes('%')) return null;
  const version = isIP(value);
  if (version === 4) return value;
  if (version !== 6) return null;
  const { address } = new SocketAddress({ address:value, family:'ipv6' });
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

function sourceKey(ip) {
  if (!ip || isIP(ip) === 4) return ip ?? 'unknown';
  const [prefix, suffix] = ip.split('::');
  const leading = prefix ? prefix.split(':') : [];
  const trailing = suffix ? suffix.split(':') : [];
  const groups = suffix === undefined ? leading : [...leading, ...Array(8 - leading.length - trailing.length).fill('0'), ...trailing];
  return groups.slice(0, 4).join(':') + '::/64';
}

export function createClientSource(trustedProxies = '') {
  const trusted = new BlockList();
  for (const rule of trustedProxies.split(',').map(value => value.trim()).filter(Boolean)) {
    const [address, prefix, extra] = rule.split('/');
    const ip = normalizeIp(address);
    if (!ip || extra !== undefined || (prefix !== undefined && !/^\d{1,3}$/.test(prefix))) {
      throw new Error('Informe IPs ou redes CIDR válidos em NXBARBER_TRUSTED_PROXIES.');
    }
    const family = isIP(ip) === 4 ? 'ipv4' : 'ipv6';
    if (prefix === undefined) trusted.addAddress(ip, family);
    else trusted.addSubnet(ip, Number(prefix), family);
  }
  const isTrusted = ip => trusted.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6');

  return (remoteAddress, forwardedFor) => {
    const peer = normalizeIp(remoteAddress);
    if (peer && isTrusted(peer) && forwardedFor) {
      for (const hop of forwardedFor.split(',').reverse()) {
        const ip = normalizeIp(hop.trim());
        if (!ip) break;
        if (!isTrusted(ip)) return sourceKey(ip);
      }
    }
    return sourceKey(peer);
  };
}
