// Fetches a recipe web page for the importer, safely. The server must never be tricked into reading its own network
// ("server-side request forgery"), so: http(s) only, no private / loopback / link-local addresses (checked on EVERY redirect),
// at most 3 redirects, 8 seconds, 1.5 MB, HTML or text only.
const dns = require('node:dns').promises;
const net = require('node:net');

const MAX_BYTES = 1.5 * 1024 * 1024;
const TIMEOUT_MS = 8000;

/** An IPv6 address as 16 bytes (handles ::, and a dotted IPv4 tail), or null if it is not a valid IPv6 address. */
function ipv6Bytes(ip) {
  let x = String(ip).toLowerCase().split('%')[0];
  if (!net.isIPv6(x)) return null;
  const tail = x.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) { const o = tail[1].split('.').map(Number); x = x.slice(0, -tail[1].length) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16); }
  const [head, rest] = x.split('::');
  const h = head ? head.split(':') : []; const r = rest !== undefined && rest ? rest.split(':') : [];
  const groups = rest === undefined ? h : [...h, ...Array(8 - h.length - r.length).fill('0'), ...r];
  if (groups.length !== 8) return null;
  const out = [];
  for (const g of groups) { const n = parseInt(g || '0', 16); out.push((n >> 8) & 255, n & 255); }
  return out;
}

function isBlockedV4(a, b, c) {
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 192 && b === 88 && c === 99) || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || (a === 192 && b === 0 && c === 2) || a >= 224;
}

/** True for any address a recipe importer must never reach. IPv6 is judged on its bytes, so every spelling is caught (::ffff:7f00:1, ::ffff:a9fe:a9fe,
 *  NAT64 64:ff9b::/96, 6to4 2002::/16, Teredo, IPv4-compatible ::a.b.c.d ...): the embedded IPv4 address is extracted and judged as IPv4. */
function isBlockedIp(ip) {
  if (net.isIPv4(ip)) { const [a, b, c] = ip.split('.').map(Number); return isBlockedV4(a, b, c); }
  const by = ipv6Bytes(ip);
  if (!by) return true;
  const v4 = (i) => isBlockedV4(by[i], by[i + 1], by[i + 2]);
  if (by.slice(0, 15).every((x) => x === 0)) return true;                                      // :: and ::1
  if (by.slice(0, 10).every((x) => x === 0) && by[10] === 255 && by[11] === 255) return v4(12);  // IPv4-mapped (any spelling)
  if (by.slice(0, 12).every((x) => x === 0)) return v4(12);                                    // IPv4-compatible ::a.b.c.d
  if (by[0] === 0x00 && by[1] === 0x64 && by[2] === 0xff && by[3] === 0x9b) return v4(12);      // NAT64 64:ff9b::/96
  if (by[0] === 0x20 && by[1] === 0x02) return v4(2);                                          // 6to4 2002::/16 (embedded v4 at bytes 2-5)
  if (by[0] === 0x20 && by[1] === 0x01 && by[2] === 0x00 && by[3] === 0x00) return true;       // Teredo 2001::/32
  if (by[0] === 0x20 && by[1] === 0x01 && by[2] === 0x0d && by[3] === 0xb8) return true;       // documentation 2001:db8::/32
  if (by[0] === 0x01 && by[1] === 0x00 && by.slice(2, 8).every((x) => x === 0)) return true;   // discard 100::/64
  if ((by[0] & 0xfe) === 0xfc) return true;                                                    // unique local fc00::/7
  if (by[0] === 0xfe && (by[1] & 0xc0) >= 0x80) return true;                                  // link-local fe80::/10 and old site-local fec0::/10
  if (by[0] === 0xff) return true;                                                             // multicast
  return false;
}

/** A DNS lookup for the connecting socket that refuses private addresses. Because THIS is the lookup the connection uses, the address that was
 *  checked is the address that is dialled: there is no second resolution an attacker's DNS could answer differently (DNS rebinding). */
function guardedLookup(hostname, options, cb) {
  const opts = typeof options === 'function' ? {} : (options || {});
  const done = typeof options === 'function' ? options : cb;
  dns.lookup(hostname, { ...opts, all: true }).then((addrs) => {
    if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) return done(Object.assign(new Error('That address is not allowed.'), { code: 'EBLOCKED' }));
    if (opts.all) return done(null, addrs);
    return done(null, addrs[0].address, addrs[0].family);
  }, (e) => done(e));
}

/** A small fetch() for the importer that connects only through guardedLookup. Returns what fetchPage needs: status, ok, headers.get, body.getReader, text. */
function pinnedFetch(url, { signal, headers } = {}) {
  const lib = url.protocol === 'https:' ? require('node:https') : require('node:http');
  return new Promise((resolve, reject) => {
    const req = lib.request(url, { method: 'GET', headers, lookup: guardedLookup, signal }, (res) => {
      const chunks = res[Symbol.asyncIterator]();
      resolve({
        status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300,
        headers: { get: (k) => { const v = res.headers[String(k).toLowerCase()]; return Array.isArray(v) ? v[0] : v || null; } },
        body: { getReader: () => ({ read: async () => { const r = await chunks.next(); return r.done ? { done: true } : { done: false, value: r.value }; }, cancel: async () => { res.destroy(); } }) },
        text: async () => { const b = []; for await (const c of res) b.push(c); return Buffer.concat(b).toString('utf8'); },
      });
    });
    req.on('error', reject);
    req.end();
  });
}

/** Throws a plain Error('...') with a message that is safe to show the person. */
async function assertPublicUrl(raw, lookup = dns.lookup) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { throw new Error('That does not look like a web link.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links can be imported.');
  if (u.username || u.password) throw new Error('Links with a username or password are not allowed.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.local$|\.internal$/i.test(host)) throw new Error('That address is not allowed.');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => { throw new Error('Could not find that website.'); });
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) throw new Error('That address is not allowed.');
  return u;
}

async function fetchPage(raw, { lookup = dns.lookup, fetchImpl = pinnedFetch } = {}) {
  let url = await assertPublicUrl(raw, lookup);
  for (let hop = 0; hop <= 3; hop += 1) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res;
    try { res = await fetchImpl(url, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MyDailyOSRecipeImport/1.0)', Accept: 'text/html,application/xhtml+xml' } }); }
    catch { throw new Error('Could not open that page.'); } finally { clearTimeout(timer); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = await assertPublicUrl(new URL(res.headers.get('location'), url).toString(), lookup); continue; }
    if (!res.ok) throw new Error(`That page answered with an error (${res.status}).`);
    const type = String(res.headers.get('content-type') || '');
    if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) throw new Error('That link is not a web page.');
    const reader = res.body && res.body.getReader ? res.body.getReader() : null;
    if (!reader) return await res.text();
    const chunks = []; let size = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { try { await reader.cancel(); } catch { /* ignore */ } throw new Error('That page is too large to import.'); } chunks.push(value); }
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new Error('That link redirects too many times.');
}

module.exports = { isBlockedIp, ipv6Bytes, guardedLookup, assertPublicUrl, fetchPage, MAX_BYTES };
