// Umleitungsserver (TURN) von Cloudflare: holt mit dem eigenen Schlüssel Zugangsdaten, die nach 24 Stunden verfallen.
const TTL = 86400; // Sekunden

function check({ id, secret } = {}) {
  if (!/^[0-9a-f]{32}$/i.test(id || '')) return 'Die Key ID stimmt nicht. Sie hat 32 Zeichen, nur Ziffern und a bis f.';
  if (!/^[\w-]{40,300}$/.test(secret || '')) return 'Das Secret stimmt nicht. Kopiere es noch einmal vollständig.';
  return '';
}

async function fetchServers(fetch, { id, secret }) {
  let r;
  try {
    r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }), signal: AbortSignal.timeout(4000),
    });
  } catch { throw new Error('Cloudflare ist gerade nicht erreichbar.'); }
  if ([400, 401, 403, 404].includes(r.status)) throw new Error('Cloudflare kennt diese Werte nicht. Prüfe Key ID und Secret.');
  if (!r.ok) throw new Error(`Cloudflare meldet einen Fehler (${r.status}).`);
  const turn = (await r.json()).iceServers?.find((s) => s.credential);
  // Zwei Wege reichen: UDP ist schnell, TLS auf 443 kommt auch durch strenge Netze. Mehr bremst den Verbindungsaufbau.
  const urls = turn?.urls.filter((u) => /:3478\?transport=udp$|^turns:.*:443\?/.test(u));
  if (!urls?.length) throw new Error('Cloudflare hat keinen Umleitungsserver genannt.');
  return [{ urls, username: turn.username, credential: turn.credential }];
}

module.exports = { check, fetchServers, TTL };
