(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MOBILE = matchMedia('(max-width: 640px)').matches;
  const NS = 'http://www.w3.org/2000/svg';
  const CFG = window.BUCK || {};

  /* ---------- guilloche rosettes ---------- */
  function rosette(R, r, d, turns, scale, n = 2400) {
    let p = '';
    for (let i = 0; i <= n; i++) {
      const t = 2 * Math.PI * turns * i / n;
      const x = ((R - r) * Math.cos(t) + d * Math.cos((R - r) / r * t)) * scale;
      const y = ((R - r) * Math.sin(t) - d * Math.sin((R - r) / r * t)) * scale;
      p += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return p;
  }
  const ROS = [[230, 37, 118, 37, 1.5], [230, 41, 96, 41, 1.2], [230, 29, 150, 29, 1.34]];
  function fillRosette(svg, grouped) {
    if (!svg) return;
    ROS.forEach((a, k) => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', rosette(...a));
      if (grouped) { const g = document.createElementNS(NS, 'g'); g.appendChild(path); svg.appendChild(g); }
      else svg.appendChild(path);
    });
  }
  fillRosette($('.i-rosette'), false);
  fillRosette($('.h-rosette'), true);
  $$('.i-rosette path').forEach(p => { const L = p.getTotalLength(); p.style.setProperty('--len', L); });

  /* ---------- wordmark letters ---------- */
  $$('.wordmark span').forEach((s, k) => s.style.setProperty('--k', k));

  /* ---------- 3D coins ---------- */
  function buildCoin(el) {
    const size = Math.min(+el.dataset.size, el.parentElement.clientWidth * 0.86 || +el.dataset.size);
    const t = Math.round(size * 0.075), R = size * 0.47, N = 56;
    el.style.setProperty('--s', size + 'px'); el.style.setProperty('--t', t + 'px');
    const w = 2 * Math.PI * R / N + 0.9;
    let edge = '';
    for (let i = 0; i < N; i++) {
      edge += `<i style="width:${w.toFixed(2)}px;left:${(-w / 2).toFixed(2)}px;top:${-t / 2}px;transform:rotateZ(${(i * 360 / N).toFixed(3)}deg) translateY(${-R.toFixed(2)}px) rotateX(90deg)"></i>`;
    }
    el.innerHTML = `<div class="glow"></div><div class="tilt"><div class="spin">
      <div class="face front"><img src="/assets/img/coin.svg" alt="" draggable="false"></div>
      <div class="face back"><img src="/assets/img/coin-back.svg" alt="" draggable="false"></div>
      <div class="edge">${edge}</div></div></div>`;
  }
  $$('.coin3d').forEach(buildCoin);

  /* ---------- intro ---------- */
  const intro = $('#intro');
  let introDone = false;
  function endIntro() {
    if (introDone) return; introDone = true;
    intro.classList.add('out');
    document.body.classList.remove('intro-on');
    document.body.classList.add('ready');
    revealHero();
    setTimeout(() => intro.classList.add('gone'), 1150);
  }
  if (RM || !intro) { if (intro) intro.classList.add('gone'); document.body.classList.remove('intro-on'); document.body.classList.add('ready'); requestAnimationFrame(revealHero); }
  else {
    setTimeout(endIntro, 2750);
    setTimeout(endIntro, 5000); // backstop
    const skip = () => { if (performance.now() > 500) endIntro(); };
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(e => addEventListener(e, skip, { once: true, passive: true }));
  }
  function revealHero() { $$('.hero .rv').forEach((el, i) => { el.style.setProperty('--i', i); requestAnimationFrame(() => el.classList.add('vis')); }); }

  /* ---------- nav ---------- */
  const nav = $('#nav');
  const links = $$('#nav a');
  const secs = links.map(a => $(a.getAttribute('href')));
  function onScroll() {
    nav.classList.toggle('solid', scrollY > 40);
    let cur = -1;
    secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * 0.4) cur = i; });
    links.forEach((a, i) => a.classList.toggle('on', i === cur));
    timelineProgress();
  }
  addEventListener('scroll', onScroll, { passive: true });

  /* ---------- reveals + count-ups ---------- */
  $$('section').forEach(sec => { if (sec.classList.contains('hero')) return; $$('.rv', sec).forEach((el, i) => el.style.setProperty('--i', Math.min(i % 6, 5))); });
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('vis');
    $$('[data-count]', e.target).forEach(countUp);
    io.unobserve(e.target);
  }), { threshold: 0.14, rootMargin: '0px 0px -6% 0px' });
  $$('.rv').forEach(el => { if (!el.closest('.hero')) io.observe(el); });
  function countUp(el) {
    if (el.dataset.done) return; el.dataset.done = 1;
    const to = +el.dataset.count, fmt = v => to >= 10000 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v));
    if (RM) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), dur = 1600;
    (function step(t) { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(step); })(t0);
  }

  /* ---------- timeline progress ---------- */
  const tl = $('#timeline');
  function timelineProgress() {
    if (!tl) return;
    const r = tl.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight * 0.62 - r.top) / r.height));
    tl.style.setProperty('--p', p.toFixed(4));
  }
  onScroll();

  /* ---------- coin rain (canvas) ---------- */
  const coinImg = new Image(); coinImg.src = '/assets/img/coin.svg';
  const sprite = document.createElement('canvas');
  coinImg.onload = () => { sprite.width = sprite.height = 128; sprite.getContext('2d').drawImage(coinImg, 0, 0, 128, 128); };
  function rain(canvas, count) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = Math.min(devicePixelRatio || 1, MOBILE ? 1.5 : 2), parts = [], dust = [], run = false, last = 0;
    function size() { const r = canvas.getBoundingClientRect(); W = r.width; H = r.height; canvas.width = W * dpr; canvas.height = H * dpr; }
    function spawn(p, initial) {
      const z = Math.random();
      p.s = 12 + z * z * 46; p.x = Math.random() * W; p.y = initial ? Math.random() * H : -p.s - Math.random() * H * 0.4;
      p.vy = 18 + z * 46; p.vx = (Math.random() - .5) * 10; p.ph = Math.random() * 6.28; p.vs = (.6 + Math.random() * 1.6) * (Math.random() < .5 ? -1 : 1); p.a = .25 + z * .6; return p;
    }
    function init() { size(); parts = Array.from({ length: count }, () => spawn({}, true)); dust = Array.from({ length: MOBILE ? 30 : 60 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.6 + .3, t: Math.random() * 6 })); }
    function frame(t) {
      if (!run) return;
      const dt = Math.min(.05, (t - (last || t)) / 1000); last = t;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      for (const d of dust) { d.t += dt; const a = .25 + .25 * Math.sin(d.t * 1.7); ctx.fillStyle = `rgba(134,255,214,${a})`; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill(); }
      if (sprite.width) for (const p of parts) {
        p.y += p.vy * dt; p.x += p.vx * dt; p.ph += p.vs * dt;
        if (p.y - p.s > H) spawn(p, false);
        const sx = Math.cos(p.ph);
        ctx.globalAlpha = p.a;
        ctx.setTransform(dpr * sx * p.s / 128, 0, 0, dpr * p.s / 128, dpr * p.x, dpr * p.y);
        ctx.drawImage(sprite, -64, -64);
        ctx.globalAlpha = 1;
      }
      requestAnimationFrame(frame);
    }
    init(); addEventListener('resize', () => { size(); });
    const vio = new IntersectionObserver(es => { const v = es[0].isIntersecting && !document.hidden; if (v && !run) { run = true; last = 0; requestAnimationFrame(frame); } else if (!v) run = false; });
    vio.observe(canvas);
    document.addEventListener('visibilitychange', () => { if (document.hidden) run = false; else if (canvas.getBoundingClientRect().bottom > 0) { run = true; last = 0; requestAnimationFrame(frame); } });
    if (RM) { run = false; }
  }
  rain($('#rain'), MOBILE ? 12 : 22);
  rain($('#rain2'), MOBILE ? 10 : 18);

  /* ---------- hero tilt ---------- */
  const hero = $('.hero'), heroTilt = $('#heroCoin .tilt');
  if (hero && heroTilt && !RM && matchMedia('(pointer:fine)').matches) {
    hero.addEventListener('pointermove', e => {
      const r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      heroTilt.style.transform = `rotateX(${(-y * 18).toFixed(2)}deg) rotateY(${(x * 22).toFixed(2)}deg)`;
      $('.h-rosette').style.transform = `translate(${(x * -18).toFixed(1)}px, calc(-50% + ${(y * -14).toFixed(1)}px))`;
    });
    hero.addEventListener('pointerleave', () => { heroTilt.style.transform = ''; });
  }

  /* ---------- proof lens ---------- */
  const doc = $('.doc-paper'), lens = $('#lens'), scan = $('#scan');
  if (doc && lens && matchMedia('(pointer:fine)').matches) {
    const Z = 2.4;
    doc.addEventListener('pointermove', e => {
      const r = doc.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      lens.style.left = x + 'px'; lens.style.top = y + 'px';
      lens.style.backgroundImage = `url(${scan.currentSrc || scan.src})`;
      lens.style.backgroundSize = `${r.width * Z}px ${r.height * Z}px`;
      lens.style.backgroundPosition = `${-(x * Z - 95)}px ${-(y * Z - 95)}px`;
    });
    doc.addEventListener('click', () => window.open('https://archive.org/details/earlywesterntrav01thwauoft/page/41/mode/1up?q=%225+Bucks%22', '_blank', 'noopener'));
  }

  /* ---------- pelts ---------- */
  const PELT = { muskrat: ['#6B4A33', '#4A3122'], raccoon: ['#8C877C', '#5C584F'], doe: ['#B98A55', '#8A6239'], buck: ['#C99B62', '#8F6537'] };
  const hide = (c) => `<svg viewBox="0 0 36 30"><path d="M10 4 C14 2 22 2 26 4 L30 1.5 L31 8 C33.5 12 33.5 17 31 21 L33.5 27 L27 25.5 C23 28.5 13 28.5 9 25.5 L2.5 27 L5 21 C2.5 17 2.5 12 5 8 L6 1.5 Z" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.6" stroke-linejoin="round"/><path d="M13 9 C16 8 20 8 23 9 M12 15 C16 14 20 14 24 15 M13 21 C16 20 20 20 23 21" fill="none" stroke="${c[1]}" stroke-width="1" opacity=".55"/></svg>`;
  $$('.lg-ico').forEach(el => el.innerHTML = hide(PELT[el.dataset.pelt]));

  /* ---------- converter ---------- */
  const usd = $('#usd'), pile = $('#pile');
  const outs = { b: $('#cBucks'), l: $('#cLbs'), d: $('#cDoe'), m: $('#cRat') };
  const nf = (v, dp = 0) => v.toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: 0 });
  function convert() {
    const v = Math.max(0, Math.min(1e9, parseFloat(usd.value) || 0));
    outs.b.textContent = nf(v, 2); outs.l.textContent = nf(v * 2.5, 1); outs.d.textContent = nf(v * 2, 2); outs.m.textContent = nf(v * 4, 2);
    const n = Math.min(60, Math.floor(v)); let h = '';
    for (let j = 0; j < n; j++) h += `<span style="--j:${j}">${hide(PELT.buck)}</span>`;
    pile.innerHTML = h.replace(/<span style="--j:(\d+)"><svg/g, '<svg style="--j:$1"').replace(/<\/svg><\/span>/g, '</svg>') + (v > 60 ? `<span class="more">+ ${nf(Math.floor(v) - 60)} more</span>` : '');
    $$('.presets button').forEach(b => b.classList.toggle('on', +b.dataset.v === v));
  }
  if (usd) {
    usd.addEventListener('input', convert);
    $$('.presets button').forEach(b => b.addEventListener('click', () => { usd.value = b.dataset.v; convert(); }));
  }

  /* ---------- print your buck ---------- */
  const note = $('#note'), bearer = $('#bearer');
  const backImg = new Image(); backImg.src = '/assets/img/coin-back.svg';
  let serial = mkSerial();
  function mkSerial() { const n = Math.floor(Math.random() * 1e6).toString().padStart(6, '0'); return `BK 1748 ${n}`; }
  async function drawNote() {
    if (!note) return;
    try { await Promise.all([document.fonts.load('400 80px "Serif"'), document.fonts.load('italic 400 40px "Serif"'), document.fonts.load('600 20px "Inter"'), document.fonts.load('500 20px "Mono"')]); } catch (e) {}
    const c = note.getContext('2d'), W = 1200, H = 560, INK = '#0D5A40';
    c.setTransform(1, 0, 0, 1, 0, 0);
    const g = c.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 700); g.addColorStop(0, '#F5ECD5'); g.addColorStop(1, '#E3D5B2');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // fibre noise
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(92,79,54,${rnd() * .08})`; c.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1); }
    // borders
    c.strokeStyle = INK; c.lineWidth = 3; c.strokeRect(22, 22, W - 44, H - 44); c.lineWidth = 1.2; c.strokeRect(34, 34, W - 68, H - 68);
    // guilloche bands
    c.save(); c.beginPath(); c.rect(36, 36, W - 72, H - 72); c.clip();
    c.strokeStyle = 'rgba(13,90,64,.35)'; c.lineWidth = .8;
    for (let k = 0; k < 10; k++) for (const base of [62, H - 62]) {
      c.beginPath();
      for (let x = 30; x <= W - 30; x += 4) { const y = base + 13 * Math.sin(x / 19 + k * .55) * Math.cos(x / 63); x === 30 ? c.moveTo(x, y) : c.lineTo(x, y); }
      c.stroke();
    }
    // corner rosettes
    for (const [cx, cy] of [[96, 96], [W - 96, 96], [96, H - 96], [W - 96, H - 96]]) {
      c.save(); c.translate(cx, cy); c.strokeStyle = 'rgba(13,90,64,.5)'; c.lineWidth = .7; c.beginPath();
      for (let i = 0; i <= 900; i++) { const t = 2 * Math.PI * 13 * i / 900, R = 46, r = 11, d = 22; const x = ((R - r) * Math.cos(t) + d * Math.cos((R - r) / r * t)) * .9, y = ((R - r) * Math.sin(t) - d * Math.sin((R - r) / r * t)) * .9; i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke(); c.fillStyle = '#F3EAD2'; c.beginPath(); c.arc(0, 0, 25, 0, 6.283); c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
      c.fillStyle = INK; c.font = '400 34px "Serif"'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('1', 0, 2); c.restore();
    }
    c.restore();
    // seals
    if (sprite.width) c.drawImage(sprite, 150, 180, 200, 200);
    if (backImg.complete && backImg.naturalWidth) c.drawImage(backImg, W - 350, 180, 200, 200);
    // type
    c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.font = '500 17px "Mono"'; c.fillText('THE ORIGINAL MONEY OF AMERICA', W / 2, 124);
    c.font = '400 118px "Serif"'; c.fillText('One Buck', W / 2, 262);
    c.font = '500 15px "Mono"'; c.fillText('PAY TO THE BEARER', W / 2, 318);
    const name = (bearer && bearer.value.trim()) || 'Anon';
    c.font = 'italic 400 54px "Serif"'; c.fillText(name, W / 2, 372);
    c.fillRect(W / 2 - 220, 386, 440, 1.5);
    c.font = '500 15px "Mono"'; c.fillText('IN BUCK WE TRUST  ·  EST. 1748  ·  ONE DRESSED BUCKSKIN', W / 2, 438);
    c.fillStyle = '#A23B2A'; c.font = '500 19px "Mono"'; c.textAlign = 'left'; c.fillText(serial, 156, 104); c.textAlign = 'right'; c.fillText(serial, W - 156, H - 90);
    c.fillStyle = INK; c.textAlign = 'center'; c.font = '600 16px "Inter"'; c.fillText('$BUCK', W / 2, H - 92);
  }
  if (note) {
    const redraw = () => drawNote();
    if (bearer) bearer.addEventListener('input', redraw);
    $('#reroll').addEventListener('click', () => { serial = mkSerial(); redraw(); });
    $('#dl').addEventListener('click', () => note.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'my-buck.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, 'image/png'));
    const post = $('#post');
    const setPost = () => { const n = (bearer.value.trim() || 'Anon'); post.href = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(`I just printed my buck. Bearer: ${n}.\n\nBefore the dollar, there was the buck.\n$BUCK\n${location.origin}`); };
    bearer.addEventListener('input', setPost); setPost();
    coinImg.addEventListener('load', () => setTimeout(redraw, 60)); backImg.addEventListener('load', redraw);
    const nio = new IntersectionObserver(es => { if (es[0].isIntersecting) { redraw(); nio.disconnect(); } }); nio.observe(note);
    redraw();
  }

  /* ---------- contract address (config.js, or the server's BUCK_CA once set) ---------- */
  let caShown = false;
  function showCA(raw) {
    const ca = String(raw || '').trim(); if (caShown || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ca)) return; caShown = true;
    const buy = CFG.buy || `https://pump.fun/coin/${ca}`, chart = CFG.chart || `https://dexscreener.com/solana/${ca}`;
    const pill = `<div class="ca"><code>${ca}</code><button type="button" class="cp">Copy</button></div>
      <div class="ca-links"><a class="btn primary" href="${buy}" target="_blank" rel="noopener">Buy</a><a class="btn ghost" href="${chart}" target="_blank" rel="noopener">Chart</a>${CFG.x ? `<a class="btn ghost" href="${CFG.x}" target="_blank" rel="noopener">X</a>` : ''}</div>`;
    ['#caHero', '#caMain'].forEach(s => { const el = $(s); if (el) el.innerHTML = pill; });
    $$('.cp').forEach(b => b.addEventListener('click', () => { navigator.clipboard.writeText(ca).then(() => { b.textContent = 'Copied'; $('#live').textContent = 'Contract address copied'; setTimeout(() => b.textContent = 'Copy', 1600); }); }));
  }
  if (CFG.ca) showCA(CFG.ca);
  else { const el = $('#caMain'); if (el) el.innerHTML = '<p class="ca-wait">The contract address is posted here and on X at launch. Anything else is fake.</p>'; }

  /* ---------- hero rosette draws itself ---------- */
  $$('.h-rosette path').forEach(p => p.style.setProperty('--len', Math.ceil(p.getTotalLength())));

  /* ---------- 06 holders get paid: live board + wallet check ---------- */
  const fmtK = n => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n % 1e3 ? 1 : 0) + 'K' : String(n);
  const fmtN = (n, dp = 0) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: dp });
  const pbRows = $('#pbRows'), pbState = $('#pbState');
  let ST = null;
  async function payStatus() {
    try {
      const r = await fetch('/api/engine', { cache: 'no-store' }); if (!r.ok) throw 0;
      const j = await r.json(); if (!j.ok) throw 0; ST = j;
      if (j.ca) showCA(j.ca);
      if (j.minHold) { $('#minHold').textContent = fmtK(j.minHold); $$('.fl-node p').forEach(p => p.textContent = p.textContent.replace(/[\d,.]+K? \$BUCK or more/, fmtN(j.minHold) + ' $BUCK or more')); }
      const on = !!(j.live && j.ca);
      pbState.classList.toggle('on', on); pbState.lastChild.textContent = on ? 'Live · every hour' : j.ca ? 'Starting soon' : 'Starts at launch';
      if (j.runs && j.runs.length) {
        pbRows.innerHTML = j.runs.slice(0, 12).map(x => {
          const sig = (x.sigs || []).find(Boolean);
          return `<div class="pb-row"><span>${x.hour.replace('T', ' ').slice(5, 16)}</span><span>${fmtN(x.bought)} <span class="dim">$BUCK</span></span><span>${fmtN(x.holders)}</span><span>${sig ? `<a href="https://solscan.io/tx/${sig}" target="_blank" rel="noopener">Solscan ↗</a>` : '<span class="dim">—</span>'}</span></div>`;
        }).join('');
      }
    } catch (e) { /* static preview: the board keeps its starting state */ }
  }
  payStatus(); setInterval(() => { if (!document.hidden) payStatus(); }, 60000);
  const ck = $('#check');
  if (ck) ck.addEventListener('submit', async ev => {
    ev.preventDefault();
    const a = $('#addr').value.trim(), out = $('#ckOut');
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) { out.innerHTML = 'That is not a Solana address.'; return; }
    out.textContent = 'Checking…';
    try {
      const r = await fetch('/api/engine?op=wallet&addr=' + encodeURIComponent(a), { cache: 'no-store' }), j = await r.json();
      if (!j.ok) { out.textContent = j.error || 'Could not read that wallet right now.'; return; }
      if (!j.ca) { out.innerHTML = 'Payouts start at launch. Come back once <b>$BUCK</b> is live.'; return; }
      const min = j.minHold || 0;
      out.innerHTML = `<span class="big">${fmtN(j.balance, 2)} $BUCK</span>` + (j.balance > 0 ? `${fmtN(j.pct, 4)}% of the supply. ` : '') +
        (j.engine ? 'This is the payout wallet, so it is left out.' : j.eligible ? `<span class="yes">Eligible.</span> Paid every hour by how much you hold.` : `Hold at least <b>${fmtN(min)}</b> $BUCK to get paid.`);
    } catch (e) { out.textContent = 'Could not read that wallet right now. Try again in a minute.'; }
  });

  /* ---------- marquee: seamless loop ---------- */
  const mq = $('.mq-track');
  if (mq) mq.insertAdjacentHTML('beforeend', mq.innerHTML.replace(/<span>/g, '<span aria-hidden="true">'));

  /* ---------- scroll progress on the nav hairline ---------- */
  const prog = document.createElement('span'); prog.className = 'prog'; nav.appendChild(prog);
  const setProg = () => { const max = document.documentElement.scrollHeight - innerHeight; prog.style.setProperty('--sp', max > 0 ? Math.min(1, scrollY / max).toFixed(4) : 0); };
  addEventListener('scroll', setProg, { passive: true }); addEventListener('resize', setProg); setProg();

  /* ---------- headlines rise word by word ---------- */
  if (!RM) $$('h2.rv').forEach(h => {
    let wi = 0;
    const walk = node => [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(p => {
          if (!p) return;
          if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
          const w = document.createElement('span'), i = document.createElement('span');
          w.className = 'w'; i.textContent = p; i.style.setProperty('--wi', wi++); w.appendChild(i); frag.appendChild(w);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) walk(n);
    });
    walk(h); h.classList.add('split');
  });

  /* ---------- 04 price list + tab ---------- */
  $$('.eq-hide').forEach(el => el.innerHTML = hide(PELT[el.dataset.pelt]));
  const tab = new Map(), tabB = $('#tabB'), tabD = $('#tabD'), stack = $('#tabStack'), list = $('#tabList'), clear = $('#tabClear');
  let shown = 0;
  const half = d => { const w = Math.floor(d / 2), h = d % 2; return (w || !h ? String(w) : '') + (h ? '½' : ''); };
  function renderTab(bump) {
    let does = 0; tab.forEach(v => does += v.d * v.n);
    const whole = Math.floor(does / 2), cap = Math.min(whole, 48);
    tabB.textContent = half(does);
    tabD.textContent = `= ${does.toLocaleString('en-US')} ${does === 1 ? 'doe' : 'does'}`;
    let h = '';
    for (let j = 0; j < cap; j++) h += hide(PELT.buck).replace('<svg', `<svg class="${j < shown ? 'old' : ''}" style="--j:${Math.max(0, j - shown)}"`);
    if (does % 2) h += hide(PELT.doe).replace('<svg', '<svg class="half"');
    if (whole > cap) h += `<span class="more">+${(whole - cap).toLocaleString('en-US')}</span>`;
    stack.innerHTML = h; shown = cap;
    list.innerHTML = [...tab].map(([name, v]) => `<li><span><b>${v.n}×</b> ${name}</span><span>${half(v.d * v.n)} ${v.d * v.n <= 2 ? 'buck' : 'bucks'}</span></li>`).join('');
    clear.disabled = !tab.size;
    if (bump) { tabB.classList.remove('bump'); void tabB.offsetWidth; tabB.classList.add('bump'); }
    $('#live').textContent = `Your tab: ${half(does)} bucks`;
  }
  $$('.bs-row').forEach((r, k) => {
    r.style.setProperty('--k', k);
    r.addEventListener('click', () => {
      const name = r.dataset.name, d = +r.dataset.does, cur = tab.get(name) || { d, n: 0 };
      cur.n++; tab.set(name, cur);
      r.classList.remove('hit'); void r.offsetWidth; r.classList.add('hit');
      renderTab(true);
    });
  });
  if (clear) clear.addEventListener('click', () => { tab.clear(); shown = 0; renderTab(false); });
})();
