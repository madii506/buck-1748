// The BUCK payout engine. Once an hour it claims the coin's pump.fun creator fees, spends them on $BUCK through
// Jupiter and sends that $BUCK to every holder of at least BUCK_MIN_HOLD, split by how much each wallet holds.
// It keeps no key in code: the creator wallet's secret key comes from the BUCK_ENGINE_KEY environment variable that
// the owner sets in Vercel. Nothing is sent unless BUCK_ENGINE_LIVE is 1; otherwise every run is a dry run.
// Every payout transaction carries a memo, `buck:pay:<hour>:<batch>/<batches>:<recipients>:<amount>`, so the public
// board on the site is read straight from the chain. No database.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);   // the pump SDK's ESM build cannot load anchor's CommonJS exports

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddr = s => typeof s === 'string' && B58.test(s);
const SOL = 'So11111111111111111111111111111111111111112';
const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const BURN = ['1nc1nerator11111111111111111111111111111111'];

export function conf() {
  const e = process.env;
  return {
    ca: isAddr(e.BUCK_CA || '') ? e.BUCK_CA : '',
    live: e.BUCK_ENGINE_LIVE === '1',
    minHold: Math.max(0, Number(e.BUCK_MIN_HOLD || 100000)),          // whole $BUCK a wallet must hold to be paid
    maxRecipients: Math.max(1, Math.min(3000, Number(e.BUCK_MAX_RECIPIENTS || 600))),
    reserveSol: Math.max(0.01, Number(e.BUCK_RESERVE_SOL || 0.03)),   // SOL kept for network fees
    minClaimSol: 0.003, minSpendSol: 0.005, batch: 15, budgetMs: 240_000,
    exclude: new Set([...String(e.BUCK_EXCLUDE || '').split(/[\s,]+/).filter(isAddr), ...BURN]),
    rpc: /^https:\/\//.test(e.RPC_URL || '') ? e.RPC_URL : '',
  };
}
export const hourKey = (d = new Date()) => d.toISOString().slice(0, 13);   // 2026-12-06T14
const clean = e => String(e?.message || e).replace(/api-key=[^&\s"]+/g, 'api-key=…').slice(0, 400);

// ---------------- the key: from the environment only, base58 or a JSON array, never logged
const B58A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s) {
  let n = 0n; for (const ch of s) { const i = B58A.indexOf(ch); if (i < 0) throw new Error('BUCK_ENGINE_KEY is not base58'); n = n * 58n + BigInt(i); }
  const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const ch of s) { if (ch !== '1') break; out.unshift(0); }
  return Uint8Array.from(out);
}
export function engineSecret() {
  const raw = String(process.env.BUCK_ENGINE_KEY || '').trim(); if (!raw) return null;
  const bytes = raw.startsWith('[') ? Uint8Array.from(JSON.parse(raw)) : b58decode(raw);
  if (bytes.length !== 64) throw new Error('BUCK_ENGINE_KEY must be the 64-byte secret key, in base58 or as a JSON array');
  return bytes;
}
export async function engineAddress() {
  const s = engineSecret(); if (!s) return isAddr(process.env.BUCK_ENGINE || '') ? process.env.BUCK_ENGINE : '';
  const { Keypair } = await import('@solana/web3.js'); return Keypair.fromSecretKey(s).publicKey.toBase58();
}

// ---------------- reads (RPC_URL first, then public fallbacks)
export async function get(url, opt = {}, ms = 8000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: ac.signal, headers: { accept: 'application/json', ...(opt.headers || {}) } });
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
const RPCS = () => [conf().rpc, 'https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'].filter(Boolean);
export async function rpc(method, params = [], only) {
  let last;
  for (const url of only ? [only] : RPCS()) {
    try {
      const j = await get(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 'buck', method, params }) }, 15000);
      if (j.error) throw new Error(`${method}: ${j.error.message || 'rpc error'}`);
      return j.result;
    } catch (e) { last = e; }
  }
  throw last || new Error('rpc unreachable');
}

// every holder of the coin by owner, with the owner's biggest token account (Helius DAS, else getProgramAccounts)
export async function holders(ca, rpcUrl) {
  const owners = new Map();
  const add = (owner, account, amount) => { const o = owners.get(owner); if (!o) owners.set(owner, { amount, account, top: amount }); else { o.amount += amount; if (amount > o.top) { o.top = amount; o.account = account; } } };
  try {
    for (let page = 1; page <= 80; page++) {
      const r = await rpc('getTokenAccounts', { mint: ca, page, limit: 1000, options: { showZeroBalance: false } }, rpcUrl);
      const list = r?.token_accounts || [];
      for (const a of list) { const amt = BigInt(a.amount || 0); if (amt > 0n) add(a.owner, a.address, amt); }
      if (list.length < 1000) break;
    }
    return owners;
  } catch (e) { if (!/getTokenAccounts|not found|Method|-32601/i.test(String(e.message))) throw e; owners.clear(); }
  const mint = await rpc('getAccountInfo', [ca, { encoding: 'base64' }], rpcUrl);
  const program = mint?.value?.owner; if (!program) throw new Error('the coin mint was not found');
  const filters = [{ memcmp: { offset: 0, bytes: ca } }]; if (program === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') filters.push({ dataSize: 165 });
  const accs = await rpc('getProgramAccounts', [program, { encoding: 'jsonParsed', filters }], rpcUrl);
  for (const a of accs || []) { const i = a.account?.data?.parsed?.info; if (!i) continue; const amt = BigInt(i.tokenAmount?.amount || '0'); if (amt > 0n) add(i.owner, a.pubkey, amt); }
  return owners;
}

// ---------------- the public board, read from the payout memos on the engine wallet
export async function board(engine) {
  if (!isAddr(engine)) return [];
  const sigs = await rpc('getSignaturesForAddress', [engine, { limit: 300 }]);
  const runs = new Map();
  for (const s of sigs || []) {
    if (s.err || !s.memo) continue;
    const m = /buck:pay:(\d{4}-\d\d-\d\dT\d\d):(\d+)\/(\d+):(\d+):([\d.]+)(?::sol=([\d.]+))?/.exec(s.memo); if (!m) continue;
    const r = runs.get(m[1]) || { hour: m[1], bought: 0, holders: 0, sol: 0, batches: +m[3], sigs: [], at: 0 };
    r.bought += +m[5]; r.holders += +m[4]; if (m[6]) r.sol = +m[6]; r.sigs.push(s.signature); r.at = Math.max(r.at, s.blockTime || 0);
    runs.set(m[1], r);
  }
  return [...runs.values()].sort((a, b) => (a.hour < b.hour ? 1 : -1)).slice(0, 48).map(r => ({ ...r, bought: Math.round(r.bought * 100) / 100 }));
}

// ---------------- one wallet: balance, share of supply, eligibility
export async function wallet(addr) {
  const c = conf(); if (!c.ca) return { ca: '' };
  const [acc, sup] = await Promise.all([
    rpc('getTokenAccountsByOwner', [addr, { mint: c.ca }, { encoding: 'jsonParsed' }]),
    rpc('getTokenSupply', [c.ca]),
  ]);
  const balance = (acc?.value || []).reduce((s, a) => s + Number(a.account?.data?.parsed?.info?.tokenAmount?.uiAmountString || 0), 0);
  const supply = Number(sup?.value?.uiAmountString || 0);
  const { PublicKey } = await import('@solana/web3.js');
  let onCurve = false; try { onCurve = PublicKey.isOnCurve(new PublicKey(addr).toBytes()); } catch {}
  const engine = (await engineAddress().catch(() => '')) === addr;
  return { ca: c.ca, addr, balance, supply, pct: supply ? (balance / supply) * 100 : 0, minHold: c.minHold, engine, eligible: !engine && onCurve && !c.exclude.has(addr) && balance >= c.minHold };
}

// ---------------- the run
export async function runEngine({ dry = !conf().live, log = () => {} } = {}) {
  const c = conf(), t0 = Date.now(), steps = [], note = (step, ok, info = {}) => { steps.push({ step, ok, ...info }); log(step, ok, info); };
  const out = { mode: dry ? 'dry run' : 'live', hour: hourKey(), steps };
  try {
    if (!c.ca) throw new Error('BUCK_CA is not set: there is no coin yet');
    if (!c.rpc) throw new Error('RPC_URL is not set (a Helius mainnet RPC URL with your API key)');
    const secret = engineSecret(); if (!secret) throw new Error('BUCK_ENGINE_KEY is not set');
    const W = await import('@solana/web3.js');
    const { Connection, Keypair, PublicKey, VersionedTransaction, TransactionMessage, TransactionInstruction, ComputeBudgetProgram } = W;
    const conn = new Connection(c.rpc, 'confirmed'), kp = Keypair.fromSecretKey(secret), me = kp.publicKey;
    out.engine = me.toBase58();
    if (process.env.BUCK_ENGINE && process.env.BUCK_ENGINE !== out.engine) throw new Error('BUCK_ENGINE does not match the key in BUCK_ENGINE_KEY');

    // 0. one live run an hour, however often the clock fires
    if (!dry) {
      const recent = await conn.getSignaturesForAddress(me, { limit: 60 });
      if (recent.some(r => (r.memo || '').includes(`buck:pay:${out.hour}:`))) return { ...out, skipped: 'this hour already ran' };
    }
    const confirm = async sig => {
      for (let k = 0; k < 40; k++) {
        await new Promise(r => setTimeout(r, k ? 1500 : 700));
        const st = (await conn.getSignatureStatuses([sig])).value[0];
        if (st?.err) throw new Error('transaction failed: ' + sig);
        if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return sig;
      }
      throw new Error('not confirmed in time: ' + sig);
    };
    const build = async (ixs, units, hash) => {
      const blockhash = hash || (await conn.getLatestBlockhash('confirmed')).blockhash;
      return new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 60_000 }), ...ixs] }).compileToV0Message());
    };
    const simulate = async tx => { const s = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true }); if (s.value.err) throw new Error('simulation failed: ' + JSON.stringify(s.value.err) + ' ' + (s.value.logs || []).slice(-3).join(' | ')); return s.value.unitsConsumed; };
    const sendTx = async tx => { tx.sign([kp]); return conn.sendRawTransaction(tx.serialize(), { maxRetries: 3 }); };
    out.sigs = [];

    // 1. claim the creator fees from both pump.fun vaults (bonding curve and PumpSwap)
    const { OnlinePumpSdk } = require('@pump-fun/pump-sdk');
    const pump = new OnlinePumpSdk(conn);
    const waiting = Number(await pump.getCreatorVaultBalanceBothPrograms(me)) / 1e9;
    out.waitingSol = waiting;
    if (waiting >= c.minClaimSol) {
      const tx = await build(await pump.collectCoinCreatorFeeInstructions(me, me), 200_000);
      if (dry) { await simulate(tx); note('claim', true, { sol: waiting, simulated: true }); }
      else { const sig = await confirm(await sendTx(tx)); out.sigs.push(sig); note('claim', true, { sol: waiting, sig }); }
    } else note('claim', true, { skipped: `${waiting.toFixed(4)} SOL waiting` });

    // 2. everything above the reserve buys $BUCK through Jupiter
    const mint = new PublicKey(c.ca), mi = await conn.getParsedAccountInfo(mint);
    const tokenProgram = mi.value?.owner; if (!tokenProgram) throw new Error('the coin mint was not found');
    const decimals = mi.value.data?.parsed?.info?.decimals ?? 6, unit = 10n ** BigInt(decimals);
    const myAta = PublicKey.findProgramAddressSync([me.toBuffer(), tokenProgram.toBuffer(), mint.toBuffer()], new PublicKey(ATA_PROGRAM))[0];
    const tokBal = async () => { try { return BigInt((await conn.getTokenAccountBalance(myAta, 'confirmed')).value.amount); } catch { return 0n; } };
    const solNow = (await conn.getBalance(me, 'confirmed')) / 1e9;
    const spend = (dry ? solNow + (waiting >= c.minClaimSol ? waiting : 0) : solNow) - c.reserveSol;
    out.spendSol = Math.max(0, Math.round(spend * 1e6) / 1e6);
    if (spend < c.minSpendSol) { note('buy', true, { skipped: `only ${Math.max(0, spend).toFixed(4)} SOL above the ${c.reserveSol} SOL reserve` }); return { ...out, status: 'nothing to pay this hour', ms: Date.now() - t0 }; }
    const lamports = Math.floor(spend * 1e9);
    const quote = await get(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL}&outputMint=${c.ca}&amount=${lamports}&slippageBps=300&restrictIntermediateTokens=true`, {}, 12000);
    if (!quote?.outAmount) throw new Error('no Jupiter route to $BUCK yet');
    let bought;
    if (dry) { bought = BigInt(quote.outAmount); note('buy', true, { sol: out.spendSol, quoted: Number(bought) / Number(unit), route: (quote.routePlan || []).map(r => r.swapInfo?.label).filter(Boolean).join(' → ') }); }
    else {
      const before = await tokBal();
      const sw = await get('https://lite-api.jup.ag/swap/v1/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: quote, userPublicKey: out.engine, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 300_000, priorityLevel: 'high' } } }) }, 15000);
      const sig = await confirm(await sendTx(VersionedTransaction.deserialize(Buffer.from(sw.swapTransaction, 'base64'))));
      out.sigs.push(sig);
      bought = (await tokBal()) - before;
      note('buy', true, { sol: out.spendSol, bought: Number(bought) / Number(unit), sig });
    }
    out.bought = Number(bought) / Number(unit);
    if (bought <= 0n) throw new Error('the buy returned no $BUCK');

    // 3. who holds the coin: wallets only (curves, pools and vaults are program accounts), never the engine itself
    const owners = await holders(c.ca, c.rpc), min = BigInt(Math.floor(c.minHold)) * unit, rows = [];
    for (const [owner, v] of owners) {
      if (owner === out.engine || c.exclude.has(owner)) continue;
      let wallet = false; try { wallet = PublicKey.isOnCurve(new PublicKey(owner).toBytes()); } catch {}
      if (wallet && v.amount >= min) rows.push({ owner, account: v.account, amount: v.amount });
    }
    rows.sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
    const pool = rows.slice(0, c.maxRecipients), weight = pool.reduce((s, r) => s + r.amount, 0n);
    out.holders = owners.size; out.eligible = rows.length;
    const pays = weight > 0n ? pool.map(r => ({ ...r, pay: bought * r.amount / weight })).filter(p => p.pay > 0n) : [];
    note('split', true, { holders: owners.size, eligible: rows.length, paying: pays.length, batches: Math.ceil(pays.length / c.batch) });
    if (!pays.length) return { ...out, status: 'no eligible holders this hour; the $BUCK stays for next hour', ms: Date.now() - t0 };

    // 4. pay: fifteen transfers per transaction, each tagged with a memo the board reads back; all sent, then confirmed together
    const batches = []; for (let i = 0; i < pays.length; i += c.batch) batches.push(pays.slice(i, i + c.batch));
    const enc = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
    const transfer = p => new TransactionInstruction({ programId: tokenProgram, keys: [
      { pubkey: myAta, isSigner: false, isWritable: true }, { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(p.account), isSigner: false, isWritable: true }, { pubkey: me, isSigner: true, isWritable: false },
    ], data: Buffer.concat([Buffer.from([12]), enc(p.pay), Buffer.from([decimals])]) });
    const fmt = n => (Number(n) / Number(unit)).toFixed(Math.min(decimals, 2));
    const { blockhash } = await conn.getLatestBlockhash('confirmed');
    const txs = [];
    for (let k = 0; k < batches.length; k++) {
      const part = batches[k], sum = part.reduce((s, p) => s + p.pay, 0n);
      const memo = `buck:pay:${out.hour}:${k + 1}/${batches.length}:${part.length}:${fmt(sum)}` + (k === 0 ? `:sol=${out.spendSol}` : '');
      const tx = await build([new TransactionInstruction({ programId: new PublicKey(MEMO), keys: [{ pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from(memo) }), ...part.map(transfer)], 40_000 + part.length * 12_000, blockhash);
      txs.push({ tx, part, sum });
    }
    if (dry) return { ...out, status: 'dry run', wouldPay: pays.length, transactions: txs.length, biggestTx: Math.max(...txs.map(b => b.tx.serialize().length)), example: { to: pays[0].owner, buck: fmt(pays[0].pay) }, ms: Date.now() - t0 };
    for (const b of txs) { b.tx.sign([kp]); try { b.sig = await conn.sendRawTransaction(b.tx.serialize(), { maxRetries: 5 }); } catch (e) { b.err = clean(e); } }
    const until = Date.now() + 80_000;
    while (Date.now() < until) {
      const pend = txs.filter(b => b.sig && !b.done && !b.err); if (!pend.length) break;
      await new Promise(r => setTimeout(r, 2000));
      for (let i = 0; i < pend.length; i += 200) {
        const st = (await conn.getSignatureStatuses(pend.slice(i, i + 200).map(b => b.sig))).value;
        st.forEach((x, j) => { const b = pend[i + j]; if (x?.err) b.err = 'failed on-chain'; else if (x && (x.confirmationStatus === 'confirmed' || x.confirmationStatus === 'finalized')) b.done = true; });
      }
    }
    out.recipients = 0; out.paid = 0;
    for (const b of txs) if (b.done) { out.sigs.push(b.sig); out.recipients += b.part.length; out.paid += Number(b.sum) / Number(unit); }
    const failed = txs.filter(b => !b.done).map(b => b.err || 'not confirmed in time');
    note('pay', !failed.length, { recipients: out.recipients, buck: out.paid, transactions: txs.length, ...(failed.length ? { failed: failed.length, why: failed.slice(0, 3) } : {}) });
    return { ...out, status: failed.length ? 'partial' : 'done', ms: Date.now() - t0 };
  } catch (e) {
    out.error = clean(e); note('error', false, { error: out.error });
    return { ...out, status: 'error', ms: Date.now() - t0 };
  }
}
