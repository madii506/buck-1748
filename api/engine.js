// /api/engine: the hourly payout engine and its public board.
// The hourly clock (GitHub Actions, or Vercel Cron) calls it with `Authorization: Bearer <CRON_SECRET>`; only then
// does it run, as a dry run unless BUCK_ENGINE_LIVE is 1 (or ?dry=1 forces one). Without that header it answers what
// anyone may know: the coin, the rules, the payout wallet and the last payouts, all read from the chain.
// ?op=wallet&addr=<address> checks one wallet: its $BUCK, its share of the supply and whether it qualifies.
import { conf, isAddr, engineAddress, board, wallet, runEngine } from './_buck.js';

let CACHE = { t: 0, v: null };
function send(res, code, body, cache = 'no-store') {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', cache);
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(body));
}
const clean = e => String(e?.message || e).replace(/api-key=[^&\s"]+/g, 'api-key=…').slice(0, 300);

export default async function handler(req, res) {
  try {
    const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const secret = process.env.CRON_SECRET || '';
    if (secret.length >= 16 && req.headers.authorization === `Bearer ${secret}`) {
      const out = await runEngine({ dry: q.dry === '1' || !conf().live });
      CACHE = { t: 0, v: null };
      return send(res, 200, { ok: out.status !== 'error', ...out });
    }
    if (q.op === 'wallet') {
      const a = String(q.addr || '');
      if (!isAddr(a)) return send(res, 400, { ok: false, error: 'That is not a Solana address.' });
      return send(res, 200, { ok: true, ...(await wallet(a)) }, 'public, s-maxage=20');
    }
    if (CACHE.v && Date.now() - CACHE.t < 30_000) return send(res, 200, CACHE.v, 'public, s-maxage=30, stale-while-revalidate=60');
    const c = conf(), engine = await engineAddress().catch(() => '');
    let runs = [], boardError = '';
    if (c.ca && engine) { try { runs = await board(engine); } catch (e) { boardError = clean(e); } }
    const v = { ok: true, ca: c.ca, live: c.live && !!c.ca && !!engine, engine, minHold: c.minHold, every: 'hour', paidIn: '$BUCK', clock: secret.length >= 16, runs, ...(boardError ? { boardError } : {}) };
    CACHE = { t: Date.now(), v };
    return send(res, 200, v, 'public, s-maxage=30, stale-while-revalidate=60');
  } catch (e) {
    return send(res, 500, { ok: false, error: clean(e) });
  }
}
