// 回別模試（2026-12-28）: 第50〜61回のどれか1回を、本番と同じ問題・同じ順番で通して解き、最後にまとめて採点する
//  - 解いている間は正誤を出さない（本番と同じ）。前の問題に戻って答えを変えられる（午前から午後へ進んだら午前には戻れない）
//  - 制限時間（午前・午後それぞれ2時間40分）は選べる。時間が来たら午前は午後へ、午後は採点へ進む
//  - 途中で閉じても、答えと経過時間は端末に残り、ホームの「続きから」で再開できる
//  - 採点: 一般問題1点・実地問題（各区分の問1〜20）3点。採点除外の問題は出さず、満点からも除く（厚労省の発表と同じ扱い）
//    合格基準は各回の厚生労働省の発表（総得点・実地問題）。午前だけ・午後だけのときは満点に比例させた目安
//  - 記録: S.sessions に m:"kaibetsu" で1回分（午前・午後の内訳、分野別、間違えた問題の id 一覧 miss）を残す。
//    「書き出す（JSON）」に入るので、苦手分野の集計（mock_weak.py）でも読める
//  - 内訳（12/30）: 午前・午後それぞれ 問1〜20（実地3点）・21〜50・51〜74・75〜100 の点数を blocks に残す
//  - 無限モード（12/30）: 1周目で間違えた問題を順番を混ぜて出し直し、全問正解するまで周を重ねる（2周目〜）。
//    問題ごとに間違えた回数（1周目を含む）を rec.inf.miss に残し、解答は attempts に m:"kaibetsu2" で残す。
//    途中で閉じても localStorage "ot-kaibetsu-inf" から続きができる
//  - これまでの結果（12/30）: タイルの「これまでの結果」から過去の回を一覧で開き、1回分を書き出す（JSON）・文字でコピーできる。
//    コピーはチャットに貼る用の短い文。どちらも端末の中だけで作り、外へは送らない
"use strict";
window.KAIBETSU = (() => {
  const RUN_LS = "ot-kaibetsu-run", INF_LS = "ot-kaibetsu-inf";
  const BLOCKS = [["1-20", 1, 20], ["21-50", 21, 50], ["51-74", 51, 74], ["75-100", 75, 100]];
  const LIMIT_MS = 160 * 60000;   // 午前・午後とも 2時間40分
  // [総得点の基準, 満点, 実地問題の基準, 実地の満点]（厚生労働省の合格発表。満点は採点除外の分だけ280・120から減る）
  //  第53〜61回は発表の値を確認済み。第50〜52回は同じ決め方（満点の6割以上・実地は各回の発表と同じ割合）で計算した値
  const PASS = {
    50: [165, 275, 41, 117], 51: [167, 278, 43, 120], 52: [167, 277, 41, 117], 53: [167, 277, 41, 117],
    54: [165, 275, 43, 120], 55: [167, 277, 43, 120], 56: [165, 275, 41, 117], 57: [165, 275, 41, 117],
    58: [168, 279, 43, 120], 59: [167, 277, 41, 117], 60: [168, 279, 43, 120], 61: [167, 278, 43, 120],
  };
  const KAIS = [61, 60, 59, 58, 57, 56, 55, 54, 53, 52, 51, 50];
  const WHICH = [["both", "午前・午後 通し"], ["午前", "午前だけ"], ["午後", "午後だけ"]];
  let timer = null;

  const pos = q => (q.問題番号 > 100 ? q.問題番号 - 100 : q.問題番号);
  const pts = q => (isJitsuchi(q) ? 3 : 1);
  const pref = () => Object.assign({kai: "60", which: "both", timed: "1", inf: "1"}, (S.pref && S.pref.kaibetsu) || {});
  const loadRun = () => { try{ return JSON.parse(localStorage.getItem(RUN_LS) || "null"); }catch(e){ return null; } };
  const clearRun = () => { try{ localStorage.removeItem(RUN_LS); }catch(e){} };
  const active = () => !!(session && session.mode === "kaibetsu" && session.exam);
  const fmt = ms => { const m = Math.max(0, Math.ceil(ms / 60000)); return `${Math.floor(m / 60)}時間${String(m % 60).padStart(2, "0")}分`; };
  const listFor = (kai, which) => Q.filter(q => q.回 === +kai && (which === "both" || q.区分 === which)).sort((a, b) => a.問題番号 - b.問題番号);
  const whichLabel = w => (WHICH.find(x => x[0] === w) || WHICH[0])[1];

  function saveRun(){
    if(!active()) return;
    const e = session.exam;
    try{ localStorage.setItem(RUN_LS, JSON.stringify({kai: e.kai, which: e.which, timed: e.timed, inf: e.inf, ans: e.ans, used: e.used,
      idx: session.idx, gate: e.gate, t0: session.t0, saved: Date.now()})); }catch(err){}
  }
  // 今の区分で使った時間を足し込む（画面を開いている間だけ数える）
  function tick(fromTimer){   // fromTimer: 5秒ごとの呼び出し。時間切れの判定はここでだけ行う
    if(!active()){ stop(); return; }
    const e = session.exam, now = Date.now();
    if(!e.gate){
      const part = session.list[session.idx].区分;
      e.used[part] = (e.used[part] || 0) + (now - e.last);
    }
    e.last = now;
    const el = document.getElementById("kbClock");
    if(el && !e.gate) el.textContent = clockText();
    if(fromTimer && e.timed && !e.gate && left() <= 0){ timeUp(); return; }
    saveRun();
  }
  function stop(){ if(timer){ clearInterval(timer); timer = null; } }
  function startTimer(){ stop(); session.exam.last = Date.now(); timer = setInterval(() => tick(true), 5000); }
  function left(){ const e = session.exam, part = session.list[session.idx].区分; return LIMIT_MS - (e.used[part] || 0); }
  function clockText(){
    const e = session.exam, part = session.list[session.idx].区分;
    return e.timed ? `⏱ ${part} 残り ${fmt(left())}` : `⏱ ${part} ${Math.floor((e.used[part] || 0) / 60000)}分`;
  }

  function begin(kai, which, timed, saved){
    const list = listFor(kai, which);
    if(!list.length){ alert(`第${kai}回の問題が読み込めていません`); return; }
    session = {list, idx: saved ? Math.min(saved.idx || 0, list.length - 1) : 0, mode: "kaibetsu", results: [],
      t0: saved ? saved.t0 : Date.now(), label: `第${kai}回 ${whichLabel(which)}`,
      exam: {kai: +kai, which, timed: !!timed, inf: saved ? saved.inf !== false : pref().inf === "1", ans: saved ? saved.ans || {} : {}, used: saved ? saved.used || {} : {}, gate: saved ? saved.gate || null : null}};
    startTimer(); saveRun(); render();
  }
  function start(){
    const g = id => document.getElementById(id);
    const p = {kai: g("kbKai").value, which: g("kbWhich").value, timed: g("kbTimed").checked ? "1" : "0", inf: g("kbInf").checked ? "1" : "0"};
    S.pref = S.pref || {}; S.pref.kaibetsu = p; save(S);
    const run = loadRun();
    if(run && !confirm(`途中の回別模試（第${run.kai}回 ${whichLabel(run.which)}）があります。消して新しく始めますか？`)) return;
    clearRun();
    begin(p.kai, p.which, p.timed === "1", null);
  }
  function resume(){ const run = loadRun(); if(run) begin(run.kai, run.which, run.timed, run); }
  function discard(){ if(confirm("途中の回別模試を消します。よろしいですか？")){ clearRun(); home(); } }

  function tile(){
    const p = pref(), run = loadRun();
    const opt = (v, l, cur) => `<option value="${v}" ${String(v) === String(cur) ? "selected" : ""}>${l}</option>`;
    const last = (S.sessions || []).filter(s => s.m === "kaibetsu").slice(-1)[0];
    const runInfo = run ? (() => {
      const n = Object.values(run.ans || {}).filter(a => a && a.length).length, tot = listFor(run.kai, run.which).length;
      return `<div class="acts"><button class="btn primary" onclick="KAIBETSU.resume()">続きから（第${run.kai}回 ${whichLabel(run.which)}・回答 ${n}/${tot}問）</button>
        <button class="btn small" onclick="KAIBETSU.discard()">途中の記録を消す</button></div>`;
    })() : "";
    return `<div class="tile c1 wide"><div class="top"><span class="ic">📋</span><h3>回別模試（過去問をそのまま）</h3></div>
      <p>選んだ回の問題を、本番と同じ順番・図つきで通して解く。解いている間は正誤を出さず、最後にまとめて自動採点（総得点・実地・午前/午後・その回の合格基準との比較・分野別の誤答）。途中で閉じても続きから再開できます。</p>
      ${runInfo}${infInfo()}
      <div class="acts">
        <select id="kbKai" aria-label="回">${KAIS.map(k => opt(k, `第${k}回`, p.kai)).join("")}</select>
        <select id="kbWhich" aria-label="範囲">${WHICH.map(([v, l]) => opt(v, l, p.which)).join("")}</select>
        <label style="font-size:13px;display:inline-flex;align-items:center;gap:4px"><input type="checkbox" id="kbTimed" ${p.timed === "1" ? "checked" : ""}>本番の制限時間（各2時間40分）</label>
        <label style="font-size:13px;display:inline-flex;align-items:center;gap:4px"><input type="checkbox" id="kbInf" ${p.inf === "1" ? "checked" : ""}>終わったら無限モード（2周目〜）に入る</label>
        <button class="btn ${run ? "" : "primary"}" onclick="KAIBETSU.start()">はじめる</button></div>
      ${last ? `<div class="acts"><button class="btn" onclick="KAIBETSU.history()">📄 これまでの結果（${recs().length}回）・書き出し・コピー</button></div>` : ""}
      ${last ? `<p class="muted" style="margin:4px 0 0">前回: 第${last.kai}回 ${whichLabel(last.which)} ${last.pt}/${last.ptMax}点（実地 ${last.jp}/${last.jMax}）${last.pass ? "合格基準に到達" : "合格基準に未達"}</p>` : ""}
    </div>`;
  }

  /* ---------- 解く画面 ---------- */
  function partRange(){   // 今いる区分の [最初, 最後] の idx
    const part = session.list[session.idx].区分, L = session.list;
    let a = session.idx, b = session.idx;
    while(a > 0 && L[a - 1].区分 === part) a--;
    while(b < L.length - 1 && L[b + 1].区分 === part) b++;
    return [a, b];
  }
  function render(){
    const e = session.exam;
    if(e.gate) return renderGate();
    const q = session.list[session.idx], picked = e.ans[q.id] || [];
    const multi = q.選択数 >= 2, [a, b] = partRange();
    const answered = session.list.slice(a, b + 1).filter(x => (e.ans[x.id] || []).length).length;
    const choices = q.選択肢.map((c, i) => {
      const num = i + 1, on = picked.includes(num);
      return `<label class="choice${on ? " sel" : ""}" data-n="${num}"><input type="${multi ? "checkbox" : "radio"}" name="c" value="${num}" ${on ? "checked" : ""}>
        <span class="no">${num}</span><span class="tx">${esc(c)}</span></label>`;
    }).join("");
    const jump = session.list.slice(a, b + 1).map((x, k) => {
      const i = a + k, done = (e.ans[x.id] || []).length;
      return `<option value="${i}" ${i === session.idx ? "selected" : ""}>問${pos(x)}${done ? " ✓" : " 未"}</option>`;
    }).join("");
    const lastOfPart = session.idx === b, lastAll = session.idx === session.list.length - 1;
    app.innerHTML = `
    <div class="card question-card" data-subject="${q.科目}">
      <div class="qprog" title="${session.idx + 1} / ${session.list.length}"><i style="width:${Math.round(100 * (session.idx + 1) / session.list.length)}%"></i></div>
      <div class="qmeta">
        <span class="count">回別模試 第${e.kai}回 ${q.区分} 問${pos(q)}</span>
        ${isJitsuchi(q) ? '<span class="tag j">実地(3点)</span>' : ""}
        ${multi ? `<span class="pill">${q.選択数}つ選べ</span>` : ""}
        <span class="pill">回答 ${answered}/${b - a + 1}</span>
        <span style="margin-left:auto"><span class="pill" id="kbClock">${clockText()}</span></span>
      </div>
      <p class="qtext">${esc(q.問題文)}</p>
      ${imgHtml(q)}
      <div id="choices">${choices}</div>
      <div class="acts" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <select aria-label="問題へ移動" onchange="KAIBETSU.jump(+this.value)">${jump}</select>
        <button class="btn ghost small" onclick="KAIBETSU.later()">あとで続ける</button>
        <button class="btn ghost small" onclick="KAIBETSU.quit()">ここで採点</button>
      </div>
      <div class="actions sticky" style="display:flex;flex-wrap:nowrap;gap:8px">
        <button class="btn" style="flex:1" onclick="KAIBETSU.go(-1)" ${session.idx === a ? "disabled" : ""}>← 前へ</button>
        ${lastOfPart
          ? `<button class="btn primary" style="flex:2" onclick="KAIBETSU.endPart()">${lastAll ? "解答を終えて採点" : `${q.区分}を終える`}</button>`
          : `<button class="btn primary" style="flex:2" onclick="KAIBETSU.go(1)">次へ →</button>`}
      </div>
    </div>`;
    window.scrollTo(0, 0);
    document.querySelectorAll(".choice input").forEach(el => el.addEventListener("change", () => {
      if(multi){ const ch = [...document.querySelectorAll(".choice input:checked")]; if(ch.length > q.選択数) el.checked = false; }
      document.querySelectorAll(".choice").forEach(c => c.classList.toggle("sel", c.querySelector("input").checked));
      const now = [...document.querySelectorAll(".choice input:checked")].map(x => +x.value).sort((x, y) => x - y);
      if(now.length) e.ans[q.id] = now; else delete e.ans[q.id];
      saveRun();
    }));
  }
  // 区分ひとつ分の採点（午前が終わったところで出す）
  function partScore(part){
    const e = session.exam, L = session.list.filter(q => q.区分 === part);
    const resOf = Object.fromEntries(L.map(q => { const p = e.ans[q.id] || []; return [q.id, {ok: p.length ? judge(q, p) : false}]; }));
    const t = tally(L, resOf), bl = {}, fld = {};
    for(const [k, a, b] of BLOCKS){ const x = tally(L.filter(q => pos(q) >= a && pos(q) <= b), resOf); bl[k] = [x.pt, x.ptMax]; }
    L.forEach(q => { const f = (QFIELD[q.id] || "（分野なし）") + (pos(q) <= 50 ? "（専門）" : "（専門基礎）"); (fld[f] = fld[f] || [0, 0]); fld[f][1]++; if(resOf[q.id].ok) fld[f][0]++; });
    return Object.assign(t, {blocks: bl, field: fld});
  }
  function partScoreHtml(part, t){
    const f = Object.entries(t.field).map(([k, v]) => [k, v[1] - v[0], v[1]]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    return `<div class="grid" style="margin-top:10px">
        <div class="stat">${part}の得点 <b>${t.pt}</b> / ${t.ptMax}</div>
        <div class="stat">うち実地 <b>${t.jp}</b> / ${t.jMax}</div>
        <div class="stat">正答 <b>${t.ok}</b> / ${t.n}</div></div>
      <div class="table-scroll"><table><tr><th>問1〜20<br><small>実地3点</small></th><th>問21〜50</th><th>問51〜74</th><th>問75〜100</th></tr>
        <tr>${BLOCKS.map(([k]) => `<td>${t.blocks[k][0]}/${t.blocks[k][1]}</td>`).join("")}</tr></table></div>
      ${f.length ? `<p style="font-size:13px">分野別の誤答: ${f.map(([k, m, n]) => `${esc(k)} ${m}/${n}`).join("、")}</p>` : ""}`;
  }
  function renderGate(){
    const e = session.exam, done = session.list.filter(x => x.区分 === "午前" && (e.ans[x.id] || []).length).length;
    const am = session.list.filter(x => x.区分 === "午前").length;
    const t = partScore("午前");
    app.innerHTML = `<div class="card">
      <h2>午前の部が終わりました</h2>
      <h3>午前の採点</h3>
      ${partScoreHtml("午前", t)}
      <p>午前の回答 ${done}/${am}問。どの問題を間違えたかは、午後のあとにまとめて出ます。午後に進むと、午前の問題には戻れません。</p>
      ${e.timed ? `<p class="muted">午後の制限時間は2時間40分です。「午後をはじめる」を押した時から数えます。</p>` : ""}
      <div class="acts"><button class="btn primary big" onclick="KAIBETSU.openPm()">午後をはじめる</button>
        <button class="btn" onclick="KAIBETSU.later()">休憩してあとで続ける</button></div></div>`;
  }
  function go(d){ const [a, b] = partRange(), i = session.idx + d; if(i < a || i > b) return; tick(); session.idx = i; saveRun(); render(); }
  function jump(i){ const [a, b] = partRange(); if(i < a || i > b) return; tick(); session.idx = i; saveRun(); render(); }
  function unansweredIn(a, b){ return session.list.slice(a, b + 1).filter(x => !(session.exam.ans[x.id] || []).length).length; }
  function endPart(force){
    tick();
    const [a, b] = partRange(), n = unansweredIn(a, b), part = session.list[session.idx].区分;
    if(!force && n && !confirm(`${part}に未回答が${n}問あります。${part}を終えますか？（未回答は不正解になります）`)) return;
    if(b < session.list.length - 1){ session.idx = b + 1; session.exam.gate = "午後"; saveRun(); render(); }
    else finish();
  }
  function openPm(){ session.exam.gate = null; session.exam.last = Date.now(); saveRun(); render(); }
  function timeUp(){
    const part = session.list[session.idx].区分;
    alert(`${part}の制限時間になりました。${partRange()[1] < session.list.length - 1 ? "午後へ進みます。" : "採点します。"}`);
    endPart(true);
  }
  function later(){ tick(); saveRun(); stop(); home(); }
  function quit(){
    const n = unansweredIn(0, session.list.length - 1);
    if(!confirm(`ここで採点しますか？${n ? `未回答の${n}問は不正解になります。` : ""}`)) return;
    tick(); finish();
  }

  /* ---------- 採点 ---------- */
  function tally(list, resOf){
    let pt = 0, ptMax = 0, jp = 0, jMax = 0, ok = 0;
    for(const q of list){ const w = pts(q), r = resOf[q.id]; ptMax += w; if(isJitsuchi(q)) jMax += w;
      if(r && r.ok){ pt += w; ok++; if(isJitsuchi(q)) jp += w; } }
    return {pt, ptMax, jp, jMax, ok, n: list.length};
  }
  function finish(){
    stop();
    const e = session.exam, now = Date.now(), s = store();
    const results = session.list.map(q => { const picked = e.ans[q.id] || []; return {id: q.id, ok: picked.length ? judge(q, picked) : false, picked, skip: !picked.length}; });
    results.forEach(r => { (s.attempts[r.id] = s.attempts[r.id] || []).push({t: now, ok: r.ok ? 1 : 0, m: "kaibetsu"}); srsUpdate(r.id, r.ok); });
    const resOf = Object.fromEntries(results.map(r => [r.id, r]));
    const all = tally(session.list, resOf);
    const am = tally(session.list.filter(q => q.区分 === "午前"), resOf), pm = tally(session.list.filter(q => q.区分 === "午後"), resOf);
    const P = PASS[e.kai], official = e.which === "both" && P && P[1] === all.ptMax && P[3] === all.jMax;
    const ptNeed = official ? P[0] : Math.ceil(all.ptMax * 0.6);
    const jNeed = official ? P[2] : Math.ceil(all.jMax * (P ? P[2] / P[3] : 43 / 120));
    const pass = all.pt >= ptNeed && all.jp >= jNeed;
    const bySub = {};
    results.forEach(r => { const k = byId[r.id].科目; (bySub[k] = bySub[k] || [0, 0]); bySub[k][1]++; if(r.ok) bySub[k][0]++; });
    const byField = {};
    results.forEach(r => { const q = byId[r.id], f = (QFIELD[q.id] || "（分野なし）") + (pos(q) <= 50 ? "（専門）" : "（専門基礎）");
      (byField[f] = byField[f] || [0, 0]); byField[f][1]++; if(r.ok) byField[f][0]++; });
    const mins = Math.round(((e.used["午前"] || 0) + (e.used["午後"] || 0)) / 60000);
    const blocks = {};
    for(const part of ["午前", "午後"]){
      const L = session.list.filter(q => q.区分 === part); if(!L.length) continue;
      blocks[part] = {};
      for(const [k, a, b] of BLOCKS){ const t = tally(L.filter(q => pos(q) >= a && pos(q) <= b), resOf); blocks[part][k] = [t.pt, t.ptMax]; }
    }
    const rec = {t: now, m: "kaibetsu", kai: e.kai, which: e.which, timed: e.timed ? 1 : 0, n: all.n, ok: all.ok,
      pt: all.pt, ptMax: all.ptMax, jp: all.jp, jMax: all.jMax, ptNeed, jNeed, official: official ? 1 : 0, pass, mins,
      am: e.which !== "午後" ? am : null, pm: e.which !== "午前" ? pm : null, sub: bySub, field: byField,
      blocks, miss: results.filter(r => !r.ok).map(r => r.id), skip: results.filter(r => r.skip).length,
      pk: Object.fromEntries(results.filter(r => !r.ok && r.picked.length).map(r => [r.id, r.picked]))};
    (s.sessions = s.sessions || []).push(rec);
    save(s);
    clearRun();
    session = {list: session.list, idx: 0, mode: "kaibetsu", label: session.label, results, t0: session.t0, logged: true, rec};
    if(e.inf && rec.miss.length) infStart(rec);
    else renderResult();
  }
  function renderResult(){
    const r = session.rec, res = session.results;
    const okPct = r.n ? Math.round(100 * r.ok / r.n) : 0;
    const diff = (have, need) => have >= need ? `<span class="ok">基準まで余裕 ${have - need}点</span>` : `<span class="ng">あと${need - have}点</span>`;
    const partRow = (name, t) => t ? `<tr><td>${name}</td><td>${t.pt}/${t.ptMax}</td><td>${t.jp}/${t.jMax}</td><td>${t.ok}/${t.n}</td><td>${t.n ? Math.round(100 * t.ok / t.n) : 0}%</td></tr>` : "";
    const fieldRows = Object.entries(r.field).map(([k, v]) => [k, v[1] - v[0], v[1]]).filter(x => x[1] > 0)
      .sort((x, y) => y[1] - x[1] || x[1] / x[2] - y[1] / y[2])
      .map(([k, m, n]) => `<tr><td>${esc(k)}</td><td><b>${m}</b></td><td>${n}</td><td>${Math.round(100 * (n - m) / n)}%</td></tr>`).join("");
    const subRows = Object.entries(r.sub).sort((x, y) => x[1][0] / x[1][1] - y[1][0] / y[1][1])
      .map(([k, v]) => `<tr data-subject="${k}"><td>${k}</td><td>${v[0]}/${v[1]}</td><td>${Math.round(100 * v[0] / v[1])}%</td></tr>`).join("");
    const wrong = res.filter(x => !x.ok).map(x => { const q = byId[x.id];
      return `<tr><td><button class="btn small" onclick="KAIBETSU.review('${q.id}')">${q.区分}${pos(q)}</button></td><td>${esc(q.問題文.slice(0, 40))}…</td>
        <td>正答 ${q.正答.join("・")}</td><td>${x.picked.length ? "あなた " + x.picked.join("・") : "未回答"}</td></tr>`; }).join("");
    app.innerHTML = `
    <div class="card">
      <div class="score">
        <div class="ring">${ringSvg(okPct)}<div class="val"><div><b>${okPct}%</b><span>正答率</span></div></div></div>
        <div><h2>回別模試 第${r.kai}回（${whichLabel(r.which)}）の結果</h2>
          <div class="verdict ${r.pass ? "ok" : "ng"}" style="display:inline-flex">${r.pass ? "🎉 合格基準に到達" : "合格基準に未達"}<span>${r.n}問中 ${r.ok}問 正解・${r.mins}分</span></div></div>
      </div>
      <div class="grid" style="margin-top:14px">
        <div class="stat">総得点 <b>${r.pt}</b> / ${r.ptMax}<br><small>基準 ${r.ptNeed}点以上・${diff(r.pt, r.ptNeed)}</small></div>
        <div class="stat">実地問題 <b>${r.jp}</b> / ${r.jMax}<br><small>基準 ${r.jNeed}点以上・${diff(r.jp, r.jNeed)}</small></div>
        ${r.am ? `<div class="stat">午前 <b>${r.am.pt}</b> / ${r.am.ptMax}<br><small>実地 ${r.am.jp}/${r.am.jMax}・正答 ${r.am.ok}/${r.am.n}</small></div>` : ""}
        ${r.pm ? `<div class="stat">午後 <b>${r.pm.pt}</b> / ${r.pm.ptMax}<br><small>実地 ${r.pm.jp}/${r.pm.jMax}・正答 ${r.pm.ok}/${r.pm.n}</small></div>` : ""}
        <div class="stat">正答 <b>${r.ok}</b> / ${r.n}${r.skip ? `<br><small>うち未回答 ${r.skip}問</small>` : ""}</div>
        <div class="stat">所要 <b>${r.mins}</b>分</div>
      </div>
      <p style="color:var(--sub);font-size:12px">${r.official
        ? `※配点は一般問題1点・実地問題（問1〜20）3点。合格基準は第${r.kai}回の厚生労働省の発表（総得点${r.ptNeed}点以上／${r.ptMax}点、実地問題${r.jNeed}点以上／${r.jMax}点）。採点除外の問題は満点から除いています。`
        : `※午前だけ・午後だけのときは、その回の合格基準を満点に比例させた目安です。`}</p>
      <h3>午前・午後</h3>
      <table><tr><th></th><th>得点</th><th>実地</th><th>正答</th><th>正答率</th></tr>${partRow("午前", r.am)}${partRow("午後", r.pm)}</table>
      ${blocksHtml(r)}
      ${fieldRows ? `<h3>分野別の誤答（多い順）</h3><table><tr><th>分野</th><th>間違い</th><th>出題</th><th>正答率</th></tr>${fieldRows}</table>` : ""}
      <h3>科目別（弱い順）</h3><table>${subRows}</table>
      ${wrong ? `<h3>間違えた問題（番号を押すと解説）</h3><div class="table-scroll"><table>${wrong}</table></div>` : ""}
      <div style="margin-top:12px">
        <button class="btn primary" onclick="home()">ホームへ</button>
        ${wrong ? `<button class="btn primary" onclick="KAIBETSU.infFromResult()">無限モード（2周目）をはじめる</button>
        <button class="btn" onclick="KAIBETSU.review()">間違えた問題の解説を順に見る</button>
        <button class="btn" onclick="retryWrong()">間違いだけ再挑戦</button><button class="btn" onclick="printWrong()">🖨 間違えた問題を印刷</button>` : ""}
        ${window.BUNSEKI ? `<button class="btn primary" onclick="BUNSEKI.start()">🎯 この結果も入れて弱点テスト</button><button class="btn" onclick="BUNSEKI.render()">📈 模試の傾向を見る</button>` : ""}
        <button class="btn" onclick="KAIBETSU.copyRec(${r.t})">📋 結果をコピー</button>
        ${driveBtn(r.t)}
        <button class="btn" onclick="KAIBETSU.exportRec(${r.t})">この回の結果を書き出す（JSON）</button>
        <button class="btn" onclick="exportProgress()">学習記録をすべて書き出す</button>
      </div>
      <div id="kbOut"></div>
    </div>`;
    window.scrollTo(0, 0);
  }
  function review(id){
    const ids = session.results.filter(x => !x.ok).map(x => x.id);
    const start = id ? Math.max(0, ids.indexOf(id)) : 0;
    session = {list: ids.map(i => byId[i]), idx: start, mode: "peek", results: [], t0: Date.now()};
    renderQuestion(true, []);
    window.scrollTo(0, 0);
  }

  /* ---------- 内訳（問1〜20・21〜50・51〜74・75〜100） ---------- */
  function blocksHtml(r){
    if(!r.blocks) return "";
    const parts = Object.keys(r.blocks);
    const cell = v => v ? `${v[0]}/${v[1]}` : "-";
    const sum = k => parts.reduce((a, p) => [a[0] + r.blocks[p][k][0], a[1] + r.blocks[p][k][1]], [0, 0]);
    const row = (name, get) => `<tr><td>${name}</td>${BLOCKS.map(([k]) => `<td>${cell(get(k))}</td>`).join("")}</tr>`;
    return `<h3>問題番号ごとの点数</h3><div class="table-scroll"><table>
      <tr><th></th><th>問1〜20<br><small>実地3点</small></th><th>問21〜50</th><th>問51〜74</th><th>問75〜100</th></tr>
      ${parts.map(p => row(p, k => r.blocks[p][k])).join("")}
      ${parts.length > 1 ? row("計", sum) : ""}</table></div>
      <p class="muted" style="font-size:12px">1日の満点は280点（午前140・午後140）。採点除外の問題がある回は、その分を満点から除いています（この回は${r.ptMax}点満点）。</p>`;
  }

  /* ---------- 無限モード（2周目〜）: 間違えた問題を全問正解するまで ---------- */
  const loadInf = () => { try{ return JSON.parse(localStorage.getItem(INF_LS) || "null"); }catch(e){ return null; } };
  const saveInf = st => { try{ localStorage.setItem(INF_LS, JSON.stringify(st)); }catch(e){} };
  const recOf = t => (store().sessions || []).find(x => x.m === "kaibetsu" && x.t === t);
  function infInfo(){
    const st = loadInf(); if(!st) return "";
    return `<div class="acts"><button class="btn primary" onclick="KAIBETSU.infResume()">無限モードの続き（第${st.kai}回 ${st.lap}周目・残り ${st.queue.length - st.idx}問）</button>
      <button class="btn small" onclick="KAIBETSU.infDiscard()">無限モードをやめる</button></div>`;
  }
  function infStart(rec){
    const miss = {}; rec.miss.forEach(id => miss[id] = 1);   // 1周目の間違いを1回と数える
    const st = {t: rec.t, kai: rec.kai, lap: 2, queue: shuffle(rec.miss.slice()), idx: 0, wrong: [], miss};
    saveInf(st); infUpdateRec(st, false); infOpen(st);
  }
  function infFromResult(){ const r = session && session.rec; if(r) infStart(r); }
  function infResume(){ const st = loadInf(); if(st) infOpen(st); }
  function infDiscard(){ if(confirm("無限モードの途中経過を消します（間違えた回数の記録は残ります）。よろしいですか？")){ try{ localStorage.removeItem(INF_LS); }catch(e){} home(); } }
  function infOpen(st){
    stop();
    const list = st.queue.map(i => byId[i]).filter(Boolean);
    session = {list, idx: Math.min(st.idx, list.length - 1), mode: "kbinf", results: [], t0: Date.now(), inf: st};
    if(st.idx >= list.length){ infNext(); return; }   // 周の最後の問題に答えたところで閉じていた
    infLabel(); renderQuestion(); window.scrollTo(0, 0);
  }
  function infLabel(){ const st = session.inf; session.label = `第${st.kai}回 ${st.lap}周目（この周 ${st.queue.length}問）`; }
  function infUpdateRec(st, done){
    const r = recOf(st.t); if(!r) return;
    r.inf = {laps: st.lap, miss: st.miss, done: done ? 1 : 0, t: Date.now()};
    save(store());
  }
  // submitQ / skipQ から呼ぶ（index.html）
  function infAnswer(id, ok){
    const st = session.inf; if(!st) return;
    if(!ok){ st.miss[id] = (st.miss[id] || 1) + 1; if(!st.wrong.includes(id)) st.wrong.push(id); }
    st.idx = session.idx + 1; saveInf(st); infUpdateRec(st, false);
  }
  // nextQ で周の最後まで来たとき（index.html）
  function infNext(){
    const st = session.inf;
    if(session.idx + 1 < session.list.length){ session.idx++; st.idx = session.idx; saveInf(st); renderQuestion(); return; }
    if(!st.wrong.length){ infUpdateRec(st, true); try{ localStorage.removeItem(INF_LS); }catch(e){} infDone(st); return; }
    st.lap++; st.queue = shuffle(st.wrong.slice()); st.wrong = []; st.idx = 0;
    saveInf(st); infUpdateRec(st, false); infOpen(st);
  }
  function infQuit(){ const st = session.inf; if(st){ st.idx = session.idx + (session.view && session.view.showAnswer ? 1 : 0); saveInf(st); } home(); }
  function infDone(st){
    const r = recOf(st.t);
    const rows = Object.entries(st.miss).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id, n]) => { const q = byId[id];
      return `<tr><td><button class="btn small" onclick="openIds(['${id}'],'peek')">${q.区分}${pos(q)}</button></td><td>${esc(q.問題文.slice(0, 36))}…</td><td><b>${n}</b>回</td></tr>`; }).join("");
    app.innerHTML = `<div class="card">
      <h2>🎉 第${st.kai}回 無限モード完了</h2>
      <p>${st.lap}周目で、1周目に間違えた${Object.keys(st.miss).length}問をすべて正解しました。</p>
      ${r ? `<p>1周目の得点: <b>${r.pt}</b> / ${r.ptMax}（実地 ${r.jp} / ${r.jMax}）</p>${blocksHtml(r)}` : ""}
      <h3>間違えた回数（1周目を含む・多い順）</h3><div class="table-scroll"><table>${rows}</table></div>
      <div style="margin-top:12px"><button class="btn primary" onclick="home()">ホームへ</button>
        ${r ? `<button class="btn" onclick="KAIBETSU.showRec(${r.t})">1周目の結果を見る</button>` : ""}
        <button class="btn" onclick="KAIBETSU.copyRec(${st.t})">📋 結果をコピー</button>
        <button class="btn" onclick="KAIBETSU.exportRec(${st.t})">この回の結果を書き出す（JSON）</button></div>
      <div id="kbOut"></div></div>`;
    window.scrollTo(0, 0);
  }
  function showRec(t){
    const r = recOf(t); if(!r) return;
    const list = listFor(r.kai, r.which), miss = new Set(r.miss || []);
    const results = list.map(q => ({id: q.id, ok: !miss.has(q.id), picked: (r.pk || {})[q.id] || [], skip: miss.has(q.id) && !(r.pk || {})[q.id]}));
    session = {list, idx: 0, mode: "kaibetsu", label: `第${r.kai}回`, results, t0: r.t, logged: true, rec: r};
    renderResult();
  }

  /* ---------- これまでの結果・書き出し・コピー ---------- */
  const recs = () => (store().sessions || []).filter(x => x.m === "kaibetsu");
  const code = id => { const [k, sp, n] = id.split("-"); return `${k}${sp}${+n}`; };
  const dt = t => new Date(t).toLocaleString("ja-JP", {year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"});
  function history(){
    stop();
    const rows = recs().slice().reverse().map(r => {
      const inf = r.inf ? `・無限モード ${r.inf.done ? `${r.inf.laps}周目で完了` : `${r.inf.laps}周目まで`}` : "";
      return `<div class="card" style="padding:12px 14px;margin:10px 0">
        <div><b>第${r.kai}回 ${whichLabel(r.which)}</b> <span class="muted">${dt(r.t)}</span></div>
        <div>総得点 <b>${r.pt}</b>/${r.ptMax}（基準${r.ptNeed}）・実地 ${r.jp}/${r.jMax}（基準${r.jNeed}）・<span class="${r.pass ? "ok" : "ng"}">${r.pass ? "到達" : "未達"}</span>${inf}</div>
        <div class="acts" style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">
          <button class="btn primary small" onclick="KAIBETSU.copyRec(${r.t})">📋 結果をコピー</button>
          <button class="btn small" onclick="KAIBETSU.exportRec(${r.t})">書き出す（JSON）</button>
          ${window.SYNC && SYNC.available() ? `<button class="btn small" onclick="KAIBETSU.toDrive(${r.t})">☁ ドライブに保存</button>` : ""}
          <button class="btn small" onclick="KAIBETSU.showRec(${r.t})">結果を見る</button></div>
        <div id="kbOut${r.t}"></div></div>`;
    }).join("");
    app.innerHTML = `<div class="card"><h2>回別模試 これまでの結果</h2>
      <p class="muted">「結果をコピー」で、得点・内訳・分野別の誤答・間違えた問題・無限モードで間違えた回数が文字でコピーされます。Claude のチャットにそのまま貼れます。「書き出す」はファイル（JSON）で保存します。どちらも端末の中で作るだけで、どこにも送りません。</p>
      ${rows || "<p>まだ記録がありません。</p>"}
      <div style="margin-top:12px"><button class="btn primary" onclick="home()">ホームへ</button></div></div>`;
    window.scrollTo(0, 0);
  }
  function recText(r){
    const L = [];
    L.push(`回別模試 第${r.kai}回（${whichLabel(r.which)}） ${dt(r.t)}`);
    L.push(`総得点 ${r.pt}/${r.ptMax}（合格基準${r.ptNeed}）・実地 ${r.jp}/${r.jMax}（基準${r.jNeed}）・${r.pass ? "合格基準に到達" : "合格基準に未達"}`);
    L.push(`正答 ${r.ok}/${r.n}問${r.skip ? `（未回答${r.skip}）` : ""}・所要${r.mins}分`);
    const pt = (name, x) => x ? `${name}合計 ${x.pt}/${x.ptMax}（実地 ${x.jp}/${x.jMax}・正答 ${x.ok}/${x.n}）` : "";
    if(r.am || r.pm) L.push([pt("午前", r.am), pt("午後", r.pm)].filter(Boolean).join("・"));
    for(const [part, bl] of Object.entries(r.blocks || {}))
      L.push(`${part}: ` + BLOCKS.map(([k]) => `問${k.replace("-", "〜")} ${bl[k][0]}/${bl[k][1]}`).join("、"));
    if(!r.blocks){ if(r.am) L.push(`午前 ${r.am.pt}/${r.am.ptMax}`); if(r.pm) L.push(`午後 ${r.pm.pt}/${r.pm.ptMax}`); }
    const f = Object.entries(r.field || {}).map(([k, v]) => [k, v[1] - v[0], v[1]]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    if(f.length) L.push("分野別の誤答: " + f.map(([k, m, n]) => `${k} ${m}/${n}`).join("、"));
    if((r.miss || []).length) L.push(`間違えた問題（${r.miss.length}）: ` + r.miss.map(code).join(", "));
    if(r.inf){
      const rep = Object.entries(r.inf.miss || {}).sort((a, b) => b[1] - a[1]);
      L.push(`無限モード: ${r.inf.done ? `${r.inf.laps}周目で全問正解` : `${r.inf.laps}周目まで（途中）`}`);
      const many = rep.filter(x => x[1] >= 2);
      L.push("2回以上間違えた問題: " + (many.length ? many.map(([id, n]) => `${code(id)}×${n}`).join(", ") : "なし"));
    }
    return L.join("\n");
  }
  function outBox(t, html){
    const el = document.getElementById("kbOut" + t) || document.getElementById("kbOut");
    if(el) el.innerHTML = html;
  }
  // ドライブの「OT国試トレーナー_記録」へ保存（Claude が読む）。同期を使っていれば採点のあと自動で保存される
  function driveBtn(t){
    if(!window.SYNC || !SYNC.available()) return "";
    const st = SYNC.status();
    const label = st.on && st.fileScope && !st.needLogin ? "☁ ドライブに保存（自動保存ずみなら上書き）" : "☁ ドライブに保存して Claude と連動";
    return `<button class="btn" onclick="KAIBETSU.toDrive(${t})">${label}</button>`;
  }
  function toDrive(t){
    outBox(t, `<p class="muted" style="margin:8px 0 4px">ドライブに保存しています…</p>`);
    SYNC.saveVisibleNow().then(() => outBox(t, `<p class="ok" style="margin:8px 0 4px">✅ マイドライブの「${esc(SYNC.status().folder)}」に保存しました。Claude がこの結果を読めます。</p>`))
      .catch(e => outBox(t, `<p class="ng" style="margin:8px 0 4px">保存できませんでした: ${esc(e.message || e)}</p>`));
  }
  function copyRec(t){
    const r = recOf(t); if(!r) return;
    const txt = recText(r);
    const box = ok => outBox(t, `<p class="${ok ? "ok" : "muted"}" style="margin:8px 0 4px">${ok ? "✅ コピーしました。チャットに貼り付けて送ってください。" : "下の文字を長押しして、すべて選択→コピーしてください。"}</p>
      <textarea class="memo" readonly rows="8" style="width:100%" onfocus="this.select()">${esc(txt)}</textarea>`);
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => box(true), () => box(false));
    else box(false);
  }
  function exportRec(t){
    const r = recOf(t); if(!r) return;
    const ids = new Set(listFor(r.kai, r.which).map(q => q.id)), A = store().attempts || {}, att = {};
    for(const id of ids){ const a = (A[id] || []).filter(x => (x.m === "kaibetsu" || x.m === "kaibetsu2") && x.t > r.t - 8 * 3600 * 1000); if(a.length) att[id] = a; }
    const out = {format: "ot-kaibetsu-1", exported: Date.now(), sessions: [r], attempts: att, text: recText(r)};
    const blob = new Blob([JSON.stringify(out)], {type: "application/json"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ot_kaibetsu_${r.kai}_${new Date(r.t).toISOString().slice(0, 10)}.json`;
    a.click();
    outBox(t, `<p class="ok" style="margin:8px 0 4px">✅ ${esc(a.download)} を保存しました（ダウンロードの中）。</p>`);
  }

  return {history, copyRec, exportRec, recText, toDrive, tile, start, resume, discard, render, go, jump, endPart, openPm, later, quit, review, renderResult, stop, active, PASS,
          infAnswer, infNext, infQuit, infFromResult, infResume, infDiscard, showRec, active_inf: () => !!(session && session.mode === "kbinf")};
})();
