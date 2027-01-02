// 模試の分析と弱点テスト（2027-01-02）
//  解いた模試（回別模試・予想模試・オリジナル模試・三科目模試・組み替え模試）の記録をまとめて、
//  どこで点を落としているか（分野・疾患・問題番号のブロック・誤答の型・時期による変化・繰り返す間違い）を出し、
//  その傾向から練習用の「弱点テスト」を1タップで作る。
//  - 重みは「本番で落としそうな点」＝ 1回の試験でその分野が取る点（実地3点・一般1点、第50〜61回の平均）× 模試での誤答率
//    （解いた数が少ないうちは50%に寄せる）。出題の少ない分野に時間をかけないため、点の大きさで並べる
//  - 弱点テスト: 模試で間違えて、まだ直っていない問題（約4割）＋ 同じ類問・同じ疾患・同じ分野の過去問（約6割）。
//    落としそうな点の大きい分野ほど多く、まだ解いていない問題と最後に間違えた問題を優先する。既定20問（10・50も選べる）
//  - 記録は端末の学習記録（S.attempts・S.sessions）と組み替え模試の記録（localStorage "ot-genmock-v1"）を読むだけで、外へは送らない
//  - 誤答の型は、選んでしまった選択肢の型（content/exam/genmock.json の x）から数える。予想模試などは 1/2 以降の解答から選んだ番号を残す
"use strict";
window.BUNSEKI = (() => {
  const MOCK_M = {kaibetsu: "回別模試", kaibetsu2: "回別模試の2周目〜", yosou: "予想模試", mock: "オリジナル模試", sanka: "三科目模試"};
  const SESS_M = {kaibetsu: "回別模試", yosou: "予想模試", mock: "オリジナル模試", sanka: "三科目模試"};
  const GEN_LS = "ot-genmock-v1";
  const TYPES = ["その他", "同じ仲間の別物", "向きが反対", "音が似ている", "数値・段階のずれ", "時期の取り違え"];
  // [名前, 最初, 最後, 本番1日での満点（午前・午後の合計）]
  const BLOCKS = [["実地 問1〜20（3点）", 1, 20, 120], ["問21〜50（作業療法）", 21, 50, 60], ["問51〜74（解剖・生理・運動）", 51, 74, 48], ["問75〜100（臨床医学など）", 75, 100, 52]];
  const SIZES = [10, 20, 50];
  const SCOPES = [["all", "全部から"], ["jitsu", "実地（問1〜20）だけ"], ["kiso", "解剖・生理・運動だけ"]];
  let GEN = null, genP = null;

  const loadGen = () => genP || (genP = cfetch("exam/genmock.json").then(g => (GEN = g || {q: {}})).catch(() => (GEN = {q: {}})));
  const genHist = () => { try{ return JSON.parse(localStorage.getItem(GEN_LS) || "[]"); }catch(e){ return []; } };
  const pos = q => (q.問題番号 > 100 ? q.問題番号 - 100 : q.問題番号);
  const blockOf = q => { const p = pos(q); return BLOCKS.findIndex(b => p >= b[1] && p <= b[2]); };
  const err = (miss, n) => (miss + 1) / (n + 2);   // 誤答率の見込み（少ないうちは50%に寄せる）
  const pct = (a, b) => (b ? Math.round(100 * a / b) : 0);
  const day = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const pref = () => Object.assign({n: 20, scope: "all"}, (S.pref && S.pref.jakuten) || {});
  const code = q => `第${q.回}回${q.区分}${pos(q)}`;
  let dzOf = null;   // id -> [疾患グループ名]
  function dzMap(){
    if(dzOf) return dzOf;
    dzOf = {};
    for(const g of (DISEASES || [])) for(const id of (g.ids || [])) (dzOf[id] = dzOf[id] || []).push(g.name);
    return dzOf;
  }

  /* ---------- 集計 ---------- */
  function analyze(){
    const A = S.attempts || {}, st = routineStats().st, dz = dzMap();
    const per = {}, rows = [];   // per: 問題ごと {n, miss, picks, last}、rows: 模試の解答1件ずつ（時刻順に並べて前半・後半を比べる）
    for(const [id, arr] of Object.entries(A)){
      const q = byId[id]; if(!q) continue;
      for(const a of arr){
        if(!MOCK_M[a.m]) continue;
        const x = per[id] = per[id] || {n: 0, miss: 0, picks: [], last: 0};
        x.n++; if(!a.ok){ x.miss++; x.last = Math.max(x.last, a.t); if(a.p && a.p.length) x.picks.push(a.p); }
        rows.push({t: a.t, q, ok: a.ok, m: a.m});
      }
    }
    for(const s of (S.sessions || [])) if(s.m === "kaibetsu" && s.pk)   // 回別模試は選んだ番号を結果の記録に残している
      for(const [id, p] of Object.entries(s.pk)) if(per[id] && p && p.length) per[id].picks.push(p);
    rows.sort((a, b) => a.t - b.t);
    const half = rows.length >= 20 ? rows[Math.floor(rows.length / 2)].t : Infinity;

    // 組み替え模試: 1問ごとの元の過去問から分野を取り、引っかかった型を数える
    const gh = genHist(), typeN = [0, 0, 0, 0, 0, 0];
    let genN = 0, genMiss = 0;
    const genRows = [];
    for(const h of gh){
      (h.miss || []).forEach((v, i) => { typeN[i] += v || 0; });
      for(const it of (h.items || [])){
        const qid = ((it.s || [])[0] || "").split("#")[0], q = byId[qid];
        genN++; if(!it.o) genMiss++;
        if(q) genRows.push({t: h.t, q, ok: it.o ? 1 : 0, m: "genmock"});
      }
    }

    // 分野・疾患・ブロック
    const F = {}, D = {}, B = BLOCKS.map(() => ({n: 0, miss: 0}));
    const add = (o, k, r) => { const x = o[k] = o[k] || {n: 0, miss: 0, a: [0, 0], b: [0, 0]};
      x.n++; if(!r.ok) x.miss++; const h = r.t < half ? x.a : x.b; h[0]++; if(!r.ok) h[1]++; };
    for(const r of rows){
      add(F, routineKey(r.q), r);
      for(const g of (dz[r.q.id] || [])) add(D, g, r);
      const bi = blockOf(r.q); if(bi >= 0){ B[bi].n++; if(!r.ok) B[bi].miss++; }
    }
    for(const r of genRows) add(F, routineKey(r.q), r);
    for(const k in F){ const x = F[k]; x.ppe = (st[k] || {ppe: 0}).ppe; x.err = err(x.miss, x.n); x.w = x.ppe * x.err; }
    const kai = new Set(Q.map(q => q.回)).size || 1;
    for(const g of (DISEASES || [])) if(D[g.name]){ const x = D[g.name];
      x.ppe = (g.ids || []).reduce((t, id) => t + (byId[id] ? qPts(byId[id]) : 0), 0) / kai; x.err = err(x.miss, x.n); x.w = x.ppe * x.err; }
    B.forEach((x, i) => { x.err = err(x.miss, x.n); x.w = BLOCKS[i][3] * x.err; });

    // 誤答の型（選んでしまった誤りの選択肢）
    if(GEN && GEN.q) for(const [id, x] of Object.entries(per)){
      const g = GEN.q[id], q = byId[id]; if(!g || !g.x) continue;
      for(const p of x.picks) for(const c of p){ if(q.正答.includes(c)) continue; const t = g.x[String(c)]; if(typeof t === "number" && t >= 1 && t <= 5) typeN[t]++; }
    }

    // 繰り返し間違える問題・まだ直っていない問題
    const lastOk = id => { const a = A[id]; return a && a.length ? a[a.length - 1].ok : null; };
    const missed = Object.entries(per).filter(([, x]) => x.miss).map(([id, x]) => ({id, q: byId[id], miss: x.miss, n: x.n, open: lastOk(id) === 0}));
    const repeat = missed.filter(m => m.miss >= 2).sort((a, b) => b.miss - a.miss || qPts(b.q) - qPts(a.q));

    // 模試ごとの得点率
    const sess = (S.sessions || []).filter(s => SESS_M[s.m] && s.ptMax).map(s => ({t: s.t, m: s.m, y: 100 * s.pt / s.ptMax,
      label: SESS_M[s.m] + (s.kai ? ` 第${s.kai}回` : "") + ` ${s.n}問`, pt: s.pt, ptMax: s.ptMax, pass: s.pass}));
    const gsess = gh.filter(h => h.n).map(h => ({t: h.t, m: "genmock", y: 100 * h.ok / h.n, label: `組み替え模試 ${h.n}問`, pt: h.ok, ptMax: h.n}));

    const nAll = rows.length + genN, missAll = rows.filter(r => !r.ok).length + genMiss;
    return {per, rows, F, D, B, typeN, missed, repeat, sess, gsess, nAll, missAll, half, st, genN};
  }

  /* ---------- 弱点テストを作る ---------- */
  function inScope(q, scope){
    if(scope === "jitsu") return isJitsuchi(q);
    if(scope === "kiso"){ const p = pos(q); return p >= 51 && p <= 74; }
    return true;
  }
  function wpickTop(items, n, scoreOf){   // 重みつきの抽選（重みの大きいものほど先に出やすい）
    return items.map(x => [x, Math.pow(Math.random(), 1 / Math.max(1e-6, scoreOf(x)))]).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
  }
  function build(n, scope, only){
    const an = analyze(), A = S.attempts || {}, dz = dzMap();
    const fw = k => (an.F[k] ? an.F[k].w : ((an.st[k] || {w: 0}).w * 0.5)) || 0.01;   // 模試の記録がない分野は控えめに
    const bAvg = an.B.reduce((t, x) => t + x.err, 0) / an.B.length || 0.5;
    const bBoost = q => { const i = blockOf(q); return i < 0 ? 1 : Math.min(1.5, Math.max(0.7, an.B[i].err / bAvg)); };
    const ok = q => inScope(q, scope) && (!only || routineKey(q) === only);
    const lastOk = id => { const a = A[id]; return a && a.length ? a[a.length - 1].ok : null; };

    // ① 模試で間違えて、まだ直っていない問題（最後に解いたときも間違い、または模試で2回以上間違えた）
    const M = an.missed.filter(m => ok(m.q) && (m.open || m.miss >= 2));
    const mSet = new Set(M.map(m => m.id));
    const simMiss = new Set(), dzMiss = {};
    for(const m of an.missed){ const g = similarKey[m.id]; if(g) simMiss.add(g); for(const d of (dz[m.id] || [])) dzMiss[d] = (dzMiss[d] || 0) + 1; }
    const mScore = m => fw(routineKey(m.q)) * Math.sqrt(qPts(m.q)) * (1 + 0.5 * (m.miss - 1)) * bBoost(m.q);   // 実地は3点だが時間もかかるので √3 倍にとどめる

    // ② 似た問題: 同じ類問 ＞ 同じ疾患 ＞ 同じ分野。まだ解いていない問題と最後に間違えた問題を優先
    const R = [];
    for(const q of Q){
      if(mSet.has(q.id) || !ok(q) || q.採点方式 === "採点除外") continue;
      const k = routineKey(q);
      const sim = similarKey[q.id] && simMiss.has(similarKey[q.id]);
      const dzHit = (dz[q.id] || []).reduce((t, d) => t + (dzMiss[d] || 0), 0);
      if(!an.F[k] && !sim && !dzHit) continue;
      const rel = sim ? 3 : dzHit ? 1 + Math.min(1, dzHit / 5) : 1;
      const lo = lastOk(q.id), status = lo === null ? 1 : lo === 0 ? 1.3 : 0.3;
      R.push({q, sim, s: fw(k) * rel * status * bBoost(q) * (isJitsuchi(q) ? 1.25 : 1)});
    }

    const list = [], used = new Set(), usedSim = new Set(), perField = {}, cap = Math.max(3, Math.ceil(n * 0.35));
    const why = {};
    const take = (q, reason, strict) => {
      if(used.has(q.id)) return false;
      const g = similarKey[q.id], k = routineKey(q);
      if(strict && ((g && usedSim.has(g)) || (perField[k] || 0) >= cap)) return false;
      used.add(q.id); if(g) usedSim.add(g); perField[k] = (perField[k] || 0) + 1; list.push(q); why[q.id] = reason; return true;
    };
    const mWant = Math.min(M.length, Math.round(n * 0.4));
    for(const m of wpickTop(M, M.length, mScore)){ if(list.length >= mWant) break; take(m.q, `模試で${m.miss}回間違い`, true); }
    for(const x of wpickTop(R, R.length, x => x.s)){ if(list.length >= n) break; take(x.q, x.sim ? "間違えた問題の類問" : "同じ分野・疾患", true); }
    // 足りなければ制約をゆるめて補う
    for(const m of wpickTop(M, M.length, mScore)){ if(list.length >= n) break; take(m.q, `模試で${m.miss}回間違い`, false); }
    for(const x of wpickTop(R, R.length, x => x.s)){ if(list.length >= n) break; take(x.q, x.sim ? "間違えた問題の類問" : "同じ分野・疾患", false); }
    const nMiss = list.filter(q => mSet.has(q.id)).length;
    return {list: shuffle(list), nMiss, why, an};
  }

  /* ---------- 画面 ---------- */
  let cssDone = false;
  function css(){
    if(cssDone) return; cssDone = true;
    const s = document.createElement("style");
    s.textContent = `
    .bk-rows{display:flex;flex-direction:column;gap:9px}
    .bk-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:baseline}
    .bk-row .nm{font-size:14px;overflow-wrap:anywhere}
    .bk-row .nb{font-size:12.5px;color:var(--sub);text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
    .bk-row .nb b{color:var(--ink);font-size:14px}
    .bk-row .br{grid-column:1/-1;height:6px;background:var(--line);border-radius:99px;overflow:hidden}
    .bk-row .br i{display:block;height:100%;background:var(--accent);border-radius:99px}
    .bk-row .br i.hot{background:var(--ng)}
    .bk-row .sub{grid-column:1/-1;font-size:12px;color:var(--sub);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
    .bk-up{color:var(--ok)} .bk-down{color:var(--ng)}
    .bk-nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin:8px 0}
    .bk-q{display:flex;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--line);font-size:13.5px}
    .bk-q span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--sub)}
    .bk-make{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    `;
    document.head.appendChild(s);
  }
  function bars(items, maxW, fmt){
    return `<div class="bk-rows">${items.map((x, i) => `<div class="bk-row">${fmt(x, i)}
      <div class="br"><i class="${i < 3 ? "hot" : ""}" style="width:${maxW ? Math.max(2, Math.round(100 * x.w / maxW)) : 0}%"></i></div></div>`).join("")}</div>`;
  }
  function trendMark(x){   // 前半と後半の誤答率（どちらも5問以上あるとき）
    if(x.a[0] < 5 || x.b[0] < 5) return "";
    const ea = x.a[1] / x.a[0], eb = x.b[1] / x.b[0], d = Math.round(100 * (ea - eb));
    if(Math.abs(d) < 8) return `<span>前半→後半 ほぼ同じ</span>`;
    return d > 0 ? `<span class="bk-up">前半→後半 誤答率 ${Math.round(100 * ea)}%→${Math.round(100 * eb)}%（よくなった）</span>`
                 : `<span class="bk-down">前半→後半 誤答率 ${Math.round(100 * ea)}%→${Math.round(100 * eb)}%（落ちた）</span>`;
  }
  function makeControls(p, id){
    const opt = (v, l, cur) => `<option value="${v}" ${String(v) === String(cur) ? "selected" : ""}>${l}</option>`;
    return `<div class="bk-make">
      <button class="btn primary" onclick="BUNSEKI.start()">🎯 弱点テスト ${p.n}問をはじめる</button>
      <select id="${id}N" aria-label="問題数" onchange="BUNSEKI.setPref()">${SIZES.map(n => opt(n, `${n}問`, p.n)).join("")}</select>
      <select id="${id}S" aria-label="出す範囲" onchange="BUNSEKI.setPref()">${SCOPES.map(([v, l]) => opt(v, l, p.scope)).join("")}</select></div>`;
  }
  let ctlId = "bk";
  function setPref(){
    const n = document.getElementById(ctlId + "N"), s = document.getElementById(ctlId + "S");
    const p = pref(); if(n) p.n = +n.value; if(s) p.scope = s.value;
    S.pref.jakuten = p; save(S);
    const b = document.querySelector(".bk-make .btn.primary"); if(b) b.textContent = `🎯 弱点テスト ${p.n}問をはじめる`;
  }

  function tile(){
    ctlId = "bkT";
    const an = analyze(), p = pref();
    const top = Object.entries(an.F).sort((a, b) => b[1].w - a[1].w).slice(0, 3).map(([k]) => routineFieldName(k));
    const nS = an.sess.length + an.gsess.length;
    return `<div class="tile c2 wide"><div class="top"><span class="ic">📈</span><h3>模試の分析と弱点テスト</h3></div>
      <p>解いた模試（回別・予想・オリジナル・三科目・組み替え）をまとめて、落としている点の大きい分野・疾患・問題番号・誤答の型・変化を出し、その傾向から練習用のテストを作ります。</p>
      ${an.nAll ? `<p class="muted" style="margin:0">模試 ${nS}回・${an.nAll}問ぶんの記録${top.length ? `／落としそうな点の上位: <b style="color:var(--ink)">${top.map(esc).join("・")}</b>` : ""}</p>` : `<p class="muted" style="margin:0">まだ模試の記録がありません。模試を1回解くと、ここに傾向が出ます。</p>`}
      <div class="acts"><button class="btn" onclick="BUNSEKI.render()">📊 傾向を見る</button></div>
      ${an.nAll ? makeControls(p, ctlId) : ""}
    </div>`;
  }

  async function render(){
    css();
    session = null;
    app.innerHTML = `<div class="card">集計しています…</div>`;
    await loadGen();
    ctlId = "bkR";
    const an = analyze(), p = pref();
    if(!an.nAll){
      app.innerHTML = `<div class="card"><h2>模試の分析</h2><p>まだ模試の記録がありません。「問題から選ぶ」の回別模試・予想模試・組み替え模試などを1回解くと、ここに傾向が出ます。</p>
        <button class="btn primary" onclick="home()">ホームへ</button></div>`;
      return;
    }
    const F = Object.entries(an.F).map(([k, x]) => Object.assign({k}, x)).sort((a, b) => b.w - a.w);
    const D = Object.entries(an.D).map(([k, x]) => Object.assign({k}, x)).filter(x => x.n >= 3).sort((a, b) => b.w - a.w);
    const B = an.B.map((x, i) => Object.assign({k: BLOCKS[i][0], max: BLOCKS[i][3]}, x));
    const Bs = B.slice().sort((a, b) => b.w - a.w);
    const lossTot = B.reduce((t, x) => t + (x.n ? x.w : 0), 0);
    const typeTot = an.typeN.slice(1).reduce((a, b) => a + b, 0);
    const T = an.typeN.map((v, i) => ({k: TYPES[i], v, w: v})).slice(1).filter(x => x.v).sort((a, b) => b.v - a.v);
    const allS = an.sess.concat(an.gsess).sort((a, b) => a.t - b.t);
    const realS = an.sess;
    const chart = realS.length >= 2 && typeof lineChart === "function"
      ? lineChart(realS.map(s => ({x: day(s.t), y: s.y, tip: `<b>${day(s.t)} ${esc(s.label)}</b><br>${s.pt}/${s.ptMax}点（${Math.round(s.y)}%）`})), {v: 60, label: "合格 60%"}) : "";
    const first = realS[0], last = realS[realS.length - 1];
    const trendLine = realS.length >= 2 ? `得点率 ${Math.round(first.y)}%（${day(first.t)}）→ ${Math.round(last.y)}%（${day(last.t)}）` : "";
    const fmax = F.length ? F[0].w : 0, dmax = D.length ? D[0].w : 0, bmax = Bs.length ? Bs[0].w : 0;
    const tmax = T.length ? T[0].v : 0;
    const open = an.missed.filter(m => m.open).length;
    const hook = ["", "名前や分類が近い別のものと取り違えていないか", "内・外、屈曲・伸展、健側・患側などの向き", "音や字面が似た語", "数値・段階（Ⅱ/Ⅲ など）の1つずれ", "急性期・回復期など時期"];

    app.innerHTML = `
    <div class="card">
      <h2 style="margin-top:0">📈 模試の分析</h2>
      <p class="muted">解いた模試 ${allS.length}回・${an.nAll}問の記録から。落としそうな点 ＝ 1回の試験でその範囲が取る点 × 模試での誤答率（解いた数が少ないうちは50%に寄せる）。点の大きい順に並べています。</p>
      <div class="bk-nums">
        <div class="stat">模試の正答率<b>${pct(an.nAll - an.missAll, an.nAll)}%</b>${an.nAll - an.missAll}/${an.nAll}問</div>
        <div class="stat">間違えた問題<b>${an.missed.length}</b>まだ直っていない ${open}</div>
        <div class="stat">2回以上間違えた<b>${an.repeat.length}</b>問</div>
        ${lossTot ? `<div class="stat">本番1日なら落としそう<b>約${Math.round(lossTot)}点</b>280点満点のうち</div>` : ""}
      </div>
      ${makeControls(p, ctlId)}
      <p class="muted" style="margin:8px 0 0">弱点テストは、模試で間違えてまだ直っていない問題（約4割）と、その類問・同じ疾患・同じ分野の過去問（約6割）を、落としそうな点の大きい分野ほど多く入れて作ります。押すたびに組み直します。</p>
    </div>

    <div class="sec">落としそうな点が大きい分野</div>
    <div class="card">${bars(F.slice(0, 10), fmax, (x, i) => `<span class="nm">${i + 1}. ${esc(routineFieldName(x.k))}</span>
      <span class="nb"><b>${x.w.toFixed(1)}点</b>／1回${Math.round(x.ppe)}点</span>
      <span class="sub"><span>模試で ${x.n - x.miss}/${x.n}問 正解（${pct(x.n - x.miss, x.n)}%）</span>${trendMark(x)}
        <button class="btn small" onclick="BUNSEKI.start(null, null, '${esc(x.k)}')">この分野で弱点テスト</button></span>`)}
      ${F.length > 10 ? `<details class="opts"><summary>残りの${F.length - 10}分野</summary>${bars(F.slice(10), fmax, x => `<span class="nm">${esc(routineFieldName(x.k))}</span><span class="nb"><b>${x.w.toFixed(1)}点</b>／${x.n - x.miss}/${x.n}問</span>`)}</details>` : ""}
    </div>

    <div class="sec">問題番号のブロック</div>
    <div class="card">${bars(Bs, bmax, x => `<span class="nm">${esc(x.k)}</span>
      <span class="nb">${x.n ? `<b>約${x.w.toFixed(0)}点</b>／${x.max}点` : "まだ"}</span>
      <span class="sub">${x.n ? `模試で ${x.n - x.miss}/${x.n}問 正解（${pct(x.n - x.miss, x.n)}%）` : ""}</span>`)}
      <p class="muted" style="margin:8px 0 0">数字は本番1日（午前・午後）でそのブロックを落としそうな点です。実地は1問3点なので、正答率が同じでも失点は大きくなります。</p>
    </div>

    ${D.length ? `<div class="sec">疾患・障害別</div>
    <div class="card">${bars(D.slice(0, 8), dmax, x => `<span class="nm">${esc(x.k)}</span>
      <span class="nb"><b>${x.w.toFixed(1)}点</b>／1回${Math.round(x.ppe)}点</span>
      <span class="sub"><span>模試で ${x.n - x.miss}/${x.n}問 正解</span>${trendMark(x)}</span>`)}</div>` : ""}

    <div class="sec">誤答の型</div>
    <div class="card">${T.length ? bars(T.map(x => Object.assign({}, x, {w: x.v})), tmax, x => `<span class="nm">${esc(x.k)}</span>
      <span class="nb"><b>${x.v}回</b>（${pct(x.v, typeTot)}%）</span>
      <span class="sub">${esc(hook[TYPES.indexOf(x.k)] || "")}</span>`)
      : `<p class="muted" style="margin:0">まだ数えられる記録がありません。回別模試と組み替え模試、今日以降に解いた予想模試などで、選んでしまった誤りの選択肢の型を数えます。</p>`}</div>

    ${an.repeat.length ? `<div class="sec">繰り返し間違える問題（${an.repeat.length}問）</div>
    <div class="card">
      ${an.repeat.slice(0, 15).map(m => `<div class="bk-q"><b>${esc(code(m.q))}</b><span>${esc(m.q.問題文.slice(0, 40))}</span><small>${m.miss}回</small>
        <button class="btn small" onclick="openIds(['${m.id}'],'weak')">解く</button></div>`).join("")}
      <div class="acts" style="margin-top:8px"><button class="btn" onclick="openIds(${esc(JSON.stringify(an.repeat.slice(0, 50).map(m => m.id)))},'weak')">まとめて解く（${Math.min(50, an.repeat.length)}問）</button></div>
    </div>` : ""}

    <div class="sec">模試の得点の推移</div>
    <div class="card">
      ${trendLine ? `<p style="margin:0 0 8px">${trendLine}</p>` : ""}
      ${chart}
      <div class="table-scroll" tabindex="0" role="region" aria-label="模試の一覧（横スクロール）"><table>
        <tr><th>日付</th><th>模試</th><th>得点</th></tr>
        ${allS.slice().reverse().slice(0, 12).map(s => `<tr><td>${day(s.t)}</td><td>${esc(s.label)}</td><td>${s.pt}/${s.ptMax}（${Math.round(s.y)}%）</td></tr>`).join("")}
      </table></div>
    </div>
    <div class="actions" style="margin-top:14px"><button class="btn primary" onclick="home()">ホームへ</button></div>`;
    if(chart && typeof bindTips === "function") bindTips();
  }

  function start(n, scope, only){
    const p = pref();
    n = n || p.n; scope = scope || p.scope;
    const {list, nMiss} = build(n, scope, only);
    if(!list.length){ alert(only ? "この分野で出せる問題がありませんでした。" : "出せる問題がありませんでした。模試を1回解いてから試してください。"); return; }
    const sc = (SCOPES.find(x => x[0] === scope) || SCOPES[0])[1];
    session = {list, idx: 0, mode: "jakuten", results: [], t0: Date.now(),
      label: `${only ? routineFieldName(only) + "・" : scope !== "all" ? sc + "・" : ""}模試の間違い ${nMiss}問＋似た問題 ${list.length - nMiss}問`, jk: {n, scope, only: only || ""}};
    renderQuestion();
    window.scrollTo(0, 0);
  }
  function again(){ const j = (session && session.jk) || {}; start(j.n, j.scope, j.only || null); }

  return {tile, render, start, again, setPref, analyze, build, loadGen};
})();
