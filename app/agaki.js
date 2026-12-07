// 最後の悪あがき（要点復習）: 本番直前の残り時間で、よく出るテーマ・自分の怪しいところの要点を1問1枚で流し読みする（2026-12-07）
//  - 1枚 = 過去問1問。表は「正解の文」で、答えの語を赤シートのように隠す（めくると出る）。誤りを選ぶ問題は「誤りの文」を出し、めくると直した文。
//    裏には、ほかの選択肢がなぜ違うか（誤り理由 explanations.json、無ければ 1文の○× の直した文）も出す
//  - データ: content/exam/maru.json（選択肢を1文にした○×と直した文・要点の語）、explanations.json、qtags.json（主題語）
//  - 出す順: 前回「怪しい」→ 頻出度（主題語が第50〜61回の何回分に出たか）＋過去問の成績（最後に間違えた問題を上に、2回続けて正解した問題を下に）
//    → 前に「知ってた」にした問題（古い順）。同じテーマが続かないように、直前6枚と同じ主題語の問題は少し後ろへ回す
//  - 時間を決めて回す（3〜30分、決めないも可）。時間が来たら、その1枚で終わり。「怪しい」は5枚後にもう一度出す（1回の中で2回まで）
//  - 記録: S.drill["aga:<問題id>"] = [{t, ok}]（ok は 0 怪しい・1 知ってた）。起始・停止カードと同じ欄なので同期される
"use strict";
window.AGAKI = (() => {
  const KEY = id => "aga:" + id;
  const DEF = {min: "10", range: "all", hide: "1"};
  const MINS = [["3", "3分"], ["5", "5分"], ["10", "10分"], ["15", "15分"], ["30", "30分"], ["0", "時間を決めない"]];
  const SECS = [["sec:1-20", "実地問題（各回の問1〜20）"], ["sec:21-50", "OT一般（問21〜50）"],
                ["sec:51-74", "基礎三科目（問51〜74）"], ["sec:75-100", "臨床医学など（問75〜100）"]];
  const AGAIN_GAP = 5, AGAIN_MAX = 2, RECENT = 6;
  let st = null;      // {queue:[id], back, n:{ok, ng}, seen:{id:回数}, ngIds:[], t0, end, timer, over, min, range}
  let TAGS = null, tagsP = null, themes = null;   // themes: {id: [[語, 出た回の数], ...]（多い順）}

  const pref = () => Object.assign({}, DEF, (S.pref && S.pref.agaki) || {});
  const hist = id => (S.drill || {})[KEY(id)] || [];
  const last = id => { const h = hist(id); return h.length ? h[h.length - 1] : null; };

  function loadTags(){
    if(!tagsP) tagsP = cfetch("exam/qtags.json").then(j => (TAGS = j)).catch(e => { console.warn("主題語なし", e); return (TAGS = {}); });
    return tagsP;
  }
  // 主題語ごとに、第何回で出たか（回の数）を数える
  function buildThemes(){
    if(themes || !TAGS) return;
    const kai = {};
    for(const [id, t] of Object.entries(TAGS)){ const q = byId[id]; if(!q) continue;
      for(const w of t.主題語 || []) (kai[w] = kai[w] || new Set()).add(q.回); }
    themes = {};
    for(const [id, t] of Object.entries(TAGS))
      themes[id] = (t.主題語 || []).map(w => [w, kai[w] ? kai[w].size : 0]).sort((a, b) => b[1] - a[1]);
  }
  let kaiN = 0;
  const KAI_N = () => kaiN || (kaiN = new Set(Q.map(q => q.回)).size || 12);
  const topTheme = id => (themes && themes[id] && themes[id][0]) || null;
  const freq = id => { const t = (themes && themes[id]) || []; return (t[0] ? t[0][1] : 0) + (t[1] ? t[1][1] * 0.5 : 0); };

  /* ---------- 1枚に出す中身 ---------- */
  const norm = s => String(s || "").replace(/[\s　]/g, "");
  // 文の中で隠す範囲: 選択肢の語（空白・読点・中黒で区切る）を文から探す。そのまま無ければ、語の中の2文字以上の最長の部分を探す
  // 組合せの問題（選択肢が「A B」）は最初の語を手がかりに残し、残りを隠す
  function hideRanges(sentence, choice, combo){
    const map = [], plain = [];
    [...sentence].forEach((ch, i) => { if(!/[\s　]/.test(ch)){ map.push(i); plain.push(ch); } });
    const P = plain.join(""), used = new Array(P.length).fill(false), out = [];
    const mark = (s, len) => { for(let i = s; i < s + len; i++) used[i] = true; out.push([s, s + len]); };
    const findFree = sub => { let i = P.indexOf(sub); while(i >= 0){ if(!used.slice(i, i + sub.length).some(Boolean)) return i; i = P.indexOf(sub, i + 1); } return -1; };
    const meaningful = s => /[一-龥々ァ-ヶーA-Za-z0-9０-９Ⅰ-Ⅻ℃％%]/.test(s);
    const toks = String(choice || "").replace(/[。．]$/, "").split(/[\s　、，,・／/]+/).map(norm).filter(Boolean);
    const whole = toks.length === 1;
    for(const tk of (combo && toks.length >= 2 ? toks.slice(1) : toks)){
      if(tk.length < 2 && !(whole && meaningful(tk))) continue;
      let i = findFree(tk);
      if(i >= 0){ mark(i, tk.length); continue; }
      // 部分一致: 長い順に1つ（例「血管の増殖」→「増殖」と「血管」）
      let rest = [tk], tries = 0;
      while(rest.length && tries++ < 3){
        const s = rest.shift(); let best = null;
        for(let len = s.length; len >= 2 && !best; len--)
          for(let a = 0; a + len <= s.length; a++){ const sub = s.slice(a, a + len); if(!meaningful(sub)) continue;
            const j = findFree(sub); if(j >= 0){ best = [a, len, j]; break; } }
        if(!best) continue;
        mark(best[2], best[1]);
        rest.push(s.slice(0, best[0]), s.slice(best[0] + best[1]));
        rest = rest.filter(x => x.length >= 2);
      }
    }
    // 元の文の位置へ戻す（隠す語の途中の空白も含める）
    return out.map(([s, e]) => [map[s], map[e - 1] + 1]).sort((a, b) => a[0] - b[0]);
  }
  function withHides(text, ranges, cls){
    let h = "", p = 0;
    for(const [s, e] of ranges){ if(s < p) continue; h += esc(text.slice(p, s)) + `<span class="${cls}">${esc(text.slice(s, e))}</span>`; p = e; }
    return h + esc(text.slice(p));
  }
  // 直した文の中の要点の語を太字に
  function boldKeys(text, keys){
    const ws = (keys || []).map(k => k.語).filter(w => w && text.includes(w));
    if(!ws.length) return esc(text);
    const ranges = [];
    ws.forEach(w => { const i = text.indexOf(w); ranges.push([i, i + w.length]); });
    ranges.sort((a, b) => a[0] - b[0]);
    return withHides(text, ranges, "aga-key");
  }
  const stemText = q => q.問題文.length > 140 ? q.問題文.slice(0, 140) + "…" : q.問題文;
  // 問題1つの表（core）と裏（others）
  function card(id){
    const q = byId[id], m = MARU[id] || {}, ex = (EXPL[id] && EXPL[id].c) || {};
    const core = [], others = [], combo = /組合せ|組み合わせ/.test(q.問題文);
    const neg = q.正答.some(a => (m[String(a)] || {}).正誤 === "×");   // 誤っているものを選ぶ問題
    q.正答.forEach(a => {
      const v = m[String(a)], ch = q.選択肢[a - 1] || "";
      const r = v && v.正誤 === "○" && v.文 ? hideRanges(v.文, ch, combo) : null;
      const hid = r ? r.reduce((t, [a, b]) => t + norm(v.文.slice(a, b)).length, 0) / Math.max(1, norm(v.文).length) : 0;
      if(r && hid <= 0.6){
        core.push({kind: "ok", front: withHides(v.文, r, "aga-hide"), back: withHides(v.文, r, "aga-show"), plain: v.文, hidden: r.length > 0});
      }else if(r){   // 選択肢が文そのもの（「〜で正しいのはどれか」）: 文を全部隠すと手がかりが無いので、問題文を手がかりにして正しい文を隠す
        core.push({kind: "stem", stem: stemText(q), ans: v.文, plain: v.文, hidden: true});
      }else if(v && v.正誤 === "×" && v.直した文){
        core.push({kind: "trap", trap: v.文, fixed: boldKeys(v.直した文, v.要点), why: ex[String(a)] || "", plain: v.直した文, hidden: true});
      }else{
        core.push({kind: "stem", stem: stemText(q), ans: ch, plain: `${q.問題文.slice(0, 60)}… → ${ch}`, hidden: true});
      }
    });
    q.選択肢.forEach((ch, i) => {
      const n = i + 1; if(q.正答.includes(n)) return;
      const v = m[String(n)];
      if(v && v.正誤 === "○" && v.文) others.push({ok: true, html: esc(v.文)});
      else if(!v && neg) others.push({ok: true, html: esc(ch)});
      else{
        const why = ex[String(n)] || (v && v.直した文) || "";
        others.push({ok: false, html: `<b>${esc(ch)}</b>${why ? ` <span class="aga-why">— ${esc(why)}</span>` : ""}`});
      }
    });
    let st0 = false;   // 正解が2つで、どちらも問題文を手がかりにするときは、問題文を1回だけ出す
    core.forEach(c => { if(c.kind === "stem"){ if(st0) c.stem = ""; st0 = true; } });
    return {core, others, neg};
  }
  const usable = q => q && !q.採点除外 && MARU[q.id] && q.正答 && q.正答.length;

  /* ---------- 出す順 ---------- */
  function inRange(q, r){
    if(!r || r === "all") return true;
    const p = qPos(q);
    if(r.startsWith("sec:")){ const [a, b] = r.slice(4).split("-").map(Number); return p >= a && p <= b; }
    if(r.startsWith("f:")){ const [g, f] = r.slice(2).split("|"); return QFIELD[q.id] === f && ((p <= 50) === (g === "専門")); }
    return true;
  }
  function pool(range){ return Q.filter(q => usable(q) && inRange(q, range)); }
  function rank(id){
    const l = last(id), A = (S.attempts || {})[id] || [], la = A[A.length - 1];
    if(l && l.ok === 0) return [0, -freq(id)];                                       // 前回「怪しい」
    if(l && l.ok === 1 && !(la && la.t > l.t && la.ok === 0)) return [2, l.t];        // 「知ってた」（その後に過去問で間違えていなければ）
    let b = 0;
    if(la && la.ok === 0) b = 4;                                                      // 過去問で最後に間違えた
    else if(!A.length) b = 1;                                                         // まだ解いていない
    else if(A.length >= 2 && A[A.length - 1].ok && A[A.length - 2].ok) b = -4;       // 2回続けて正解
    return [1, -(freq(id) + b)];
  }
  function deck(range, onlyNg){
    let ids = pool(range).map(q => q.id);
    if(onlyNg) ids = ids.filter(id => { const l = last(id); return l && l.ok === 0; });
    const r = {}; ids.forEach(id => r[id] = rank(id));
    ids = shuffle(ids).sort((a, b) => r[a][0] - r[b][0] || r[a][1] - r[b][1]);
    // 同じテーマが続かないように（先頭300枚だけ並べ替える）
    const head = ids.slice(0, 300), out = [], recent = [];
    while(head.length){
      let k = head.findIndex((id, i) => i < 40 && !recent.includes((topTheme(id) || [""])[0]));
      if(k < 0) k = 0;
      const id = head.splice(k, 1)[0]; out.push(id);
      const t = topTheme(id); if(t){ recent.push(t[0]); if(recent.length > RECENT) recent.shift(); }
    }
    return out.concat(ids.slice(300));
  }
  function counts(range){
    const c = {all: 0, ok: 0, ng: 0};
    pool(range).forEach(q => { c.all++; const l = last(q.id); if(l) c[l.ok ? "ok" : "ng"]++; });
    return c;
  }
  const ngAll = () => Q.filter(q => usable(q) && (last(q.id) || {}).ok === 0).map(q => q.id);

  /* ---------- ホームのカード ---------- */
  function rangeSelect(cur){
    const o = (v, l) => `<option value="${v}" ${cur === v ? "selected" : ""}>${esc(l)}</option>`;
    const fg = typeof FIELD_AXES !== "undefined" && QFIELD && Object.keys(QFIELD).length
      ? Object.entries(FIELD_AXES).map(([g, fs]) => `<optgroup label="${g}分野（${g === "専門" ? "1〜50" : "51〜100"}番）">${fs.map(f => o(`f:${g}|${f}`, f)).join("")}</optgroup>`).join("") : "";
    return `<select id="agaRange" aria-label="範囲" onchange="AGAKI.changed()">${o("all", "全範囲")}<optgroup label="番号の区分">${SECS.map(([v, l]) => o(v, l)).join("")}</optgroup>${fg}</select>`;
  }
  function tile(){
    if(!Object.keys(MARU || {}).length) return "";
    loadTags();
    const p = pref(), c = counts(p.range), ng = ngAll().length;
    return `<div class="tile c2 wide" id="agaTile"><div class="top"><span class="ic">⚡</span><h3>最後の悪あがき（要点復習）</h3>
        ${ng ? `<span style="margin-left:auto"><button class="btn small" onclick="AGAKI.list()">△ 怪しい要点 ${ng}個を一覧で見る</button></span>` : ""}</div>
      <p>本番直前の残り時間で、過去問1問を1枚の要点にして流し読み。表は正解の文（答えの語を隠す）、めくると正解とほかの選択肢がなぜ違うか。よく出るテーマ・前に間違えた問題・「怪しい」にした要点から出ます。1枚 15〜30秒が目安。</p>
      <div class="acts aga-opts">
        <select id="agaMin" aria-label="時間" onchange="AGAKI.changed()">${MINS.map(([v, l]) => `<option value="${v}" ${p.min === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${rangeSelect(p.range)}
        <select id="agaHide" aria-label="答えを隠すか" onchange="AGAKI.changed()"><option value="1" ${p.hide === "1" ? "selected" : ""}>答えを隠す（思い出す）</option><option value="0" ${p.hide === "0" ? "selected" : ""}>隠さない（読むだけ）</option></select>
      </div>
      <div class="acts"><button class="btn primary" onclick="AGAKI.start()">はじめる</button>
        <button class="btn" ${ng ? "" : "disabled"} onclick="AGAKI.start(true)">△ だけ（${ng}）</button>
        <span class="pill" id="agaCount">${c.all}枚（知ってた ${c.ok}・怪しい ${c.ng}）</span></div></div>`;
  }
  function changed(){
    const v = id => (document.getElementById(id) || {}).value;
    S.pref.agaki = {min: v("agaMin") || DEF.min, range: v("agaRange") || DEF.range, hide: v("agaHide") || DEF.hide};
    save(S);
    const c = counts(S.pref.agaki.range), el = document.getElementById("agaCount");
    if(el) el.textContent = `${c.all}枚（知ってた ${c.ok}・怪しい ${c.ng}）`;
  }

  /* ---------- 回す ---------- */
  async function start(onlyNg, minOverride){
    await loadTags(); buildThemes();
    const p = pref(), min = minOverride !== undefined ? +minOverride : +p.min;
    const queue = onlyNg ? deck("all", true) : deck(p.range);
    if(!queue.length){ alert(onlyNg ? "「怪しい」にした要点はありません。" : "この範囲には要点がありません。"); return; }
    if(typeof session !== "undefined") session = null;
    if(typeof wsess !== "undefined") wsess = null;
    stopTimer();
    st = {queue, back: p.hide === "0", hide: p.hide === "1", n: {ok: 0, ng: 0}, seen: {}, ngIds: [], t0: Date.now(),
          end: min ? Date.now() + min * 60000 : 0, min, onlyNg: !!onlyNg, over: false, timer: null};
    if(st.end) st.timer = setInterval(tick, 1000);
    render();
  }
  function stopTimer(){ if(st && st.timer){ clearInterval(st.timer); st.timer = null; } }
  function left(){ return st && st.end ? Math.max(0, st.end - Date.now()) : null; }
  function fmt(ms){ const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
  function tick(){
    if(!st) return;
    const el = document.getElementById("agaTimer"), l = left();
    if(l === 0 && !st.over){ st.over = true; stopTimer(); }
    if(el){ el.textContent = st.over ? "⏰ 時間！この1枚で終わり" : `残り ${fmt(l)}`; el.classList.toggle("over", st.over); el.classList.toggle("soon", !st.over && l < 60000); }
  }
  function srcLine(id){
    const q = byId[id], l = last(id), A = (S.attempts || {})[id] || [], la = A[A.length - 1];
    const ts = ((themes && themes[id]) || []).filter(t => t[1] >= 3).slice(0, 2);
    const badge = ts.length ? `<span class="aga-hot" title="この問題の主題語が、第50〜61回の${KAI_N()}回のうち何回の試験に出たか">🔥 ${ts.map(t => `${esc(t[0])} ${t[1]}回`).join("・")}</span>` : "";
    const mine = l && l.ok === 0 ? `<span class="aga-me ng">前回 △</span>` : la && la.ok === 0 ? `<span class="aga-me ng">過去問で×</span>` : "";
    return `<span>第${q.回}回 ${q.区分} 問${qPos(q)}</span><span class="tag">${esc(q.科目)}</span>${badge}${mine}`;
  }
  function coreHtml(c, back){
    if(c.kind === "ok") return `<div class="aga-fact">${back ? c.back : c.front}</div>`;
    if(c.kind === "trap") return `<div class="aga-trap"><span class="aga-lab ng">✗ 誤りの文（これが正答）</span>${esc(c.trap)}</div>
      ${back ? `<div class="aga-fact aga-fixed"><span class="aga-lab ok">○ 正しくは</span>${c.fixed}</div>${c.why ? `<div class="aga-why">誤り理由: ${esc(c.why)}</div>` : ""}`
             : `<div class="aga-ask">どこが誤り？ 正しくは？</div>`}`;
    return `${c.stem ? `<div class="aga-stem">${esc(c.stem)}</div>` : ""}<div class="aga-fact"><span class="aga-lab ok">答え</span>${back ? `<span class="aga-show">${esc(c.ans)}</span>` : `<span class="aga-hide">${esc(c.ans)}</span>`}</div>`;
  }
  function render(){
    const id = st.queue[0], c = card(id), tot = st.n.ok + st.n.ng;
    const back = st.back || !c.core.some(x => x.hidden);   // 隠す語が見つからなかった文は、そのまま読む
    const l = left();
    app.innerHTML = `<div class="card flash-card aga">
      <div class="qmeta"><span class="count">⚡ 悪あがき ${tot + 1}枚目</span>
        ${st.end ? `<span id="agaTimer" class="aga-timer${st.over ? " over" : l < 60000 ? " soon" : ""}">${st.over ? "⏰ 時間！この1枚で終わり" : "残り " + fmt(l)}</span>` : ""}
        <span class="muted" style="margin:0">✓ ${st.n.ok}・△ ${st.n.ng}</span></div>
      <div class="qmeta aga-src">${srcLine(id)}</div>
      <div class="flash aga-card" ${back ? "" : `onclick="AGAKI.flip()" style="cursor:pointer"`}>
        ${c.core.length > 1 ? `<div class="aga-n">正解 ${c.core.length}つ</div>` : ""}
        ${c.core.map(x => coreHtml(x, back)).join("")}
        ${back ? (c.others.length ? `<div class="aga-others"><div class="aga-h">${c.neg ? "ほかの選択肢（正しい文）" : "ほかの選択肢（なぜ違う）"}</div>
            ${c.others.map(o => `<div class="aga-o ${o.ok ? "ok" : "ng"}"><span class="aga-mk">${o.ok ? "○" : "✗"}</span><div>${o.html}</div></div>`).join("")}</div>` : "")
          : `<div class="fs">隠れたところを思い出してから、タップ（またはスペース）でめくる</div>`}
      </div>
      <div class="flash-controls">${back ? `<div class="grade aga-grade">
          <button class="btn ngb" onclick="AGAKI.grade(0)">△ 怪しい [1]</button>
          <button class="btn okb" onclick="AGAKI.grade(1)">✓ 知ってた [2]</button></div>`
        : `<button class="btn primary" onclick="AGAKI.flip()">めくる</button>`}
        <div style="margin-top:10px;display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap">${markBtn(id)}<button class="btn small" onclick="AGAKI.end()">ここでやめる</button></div></div>
    </div>`;
    window.scrollTo(0, 0);
  }
  function flip(){ if(!st || st.back) return; st.back = true; render(); }
  function grade(k){
    if(!st) return;
    const id = st.queue.shift();
    (S.drill[KEY(id)] = S.drill[KEY(id)] || []).push({t: Date.now(), ok: k});
    save(S);
    st.n[k ? "ok" : "ng"]++;
    st.seen[id] = (st.seen[id] || 0) + 1;
    if(!k){
      if(!st.ngIds.includes(id)) st.ngIds.push(id);
      if(st.seen[id] < AGAIN_MAX) st.queue.splice(Math.min(AGAIN_GAP, st.queue.length), 0, id);   // 5枚後にもう一度
    }else st.ngIds = st.ngIds.filter(x => x !== id);
    if(left() === 0) st.over = true;
    if(st.over || !st.queue.length){ end(); return; }
    st.back = !st.hide;
    render();
  }
  function factList(ids){
    return ids.map(id => { const c = card(id);
      return `<div class="aga-li"><div class="qmeta aga-src">${srcLine(id)}</div>
        ${c.core.map(x => x.kind === "ok" ? `<div class="aga-fact">${x.back}</div>`
          : x.kind === "trap" ? `<div class="aga-fact"><span class="aga-lab ok">○</span>${x.fixed}</div>`
          : `<div class="aga-fact">${x.stem ? `<span class="aga-stem">${esc(x.stem)}</span> → ` : ""}<span class="aga-show">${esc(x.ans)}</span></div>`).join("")}
        ${c.others.length ? `<details class="opts"><summary>ほかの選択肢</summary>${c.others.map(o => `<div class="aga-o ${o.ok ? "ok" : "ng"}"><span class="aga-mk">${o.ok ? "○" : "✗"}</span><div>${o.html}</div></div>`).join("")}</details>` : ""}
      </div>`; }).join("");
  }
  function end(){
    if(!st){ home(); return; }
    stopTimer();
    const n = st.n, tot = n.ok + n.ng, mins = Math.max(1, Math.round((Date.now() - st.t0) / 60000)), ng = st.ngIds.slice(), min = st.min;
    st = null;
    app.innerHTML = `<div class="card"><h2>⚡ 悪あがき おつかれさまでした</h2>
      <div class="grid">
        <div class="stat">見た <b>${tot}</b>枚</div>
        <div class="stat"><span class="ok">知ってた</span> <b>${n.ok}</b></div>
        <div class="stat"><span class="ng">怪しい</span> <b>${ng.length}</b></div>
        <div class="stat">かかった <b>${mins}</b>分</div></div>
      <p class="muted">「怪しい」は次の悪あがきで最初に出ます。ホームの「△ 怪しい要点を一覧で見る」で、試験会場の待ち時間にまとめて読み返せます。</p>
      <div class="actions" style="flex-wrap:wrap">${ng.length ? `<button class="btn primary" onclick="AGAKI.start(true, ${min})">△ だけもう一度</button>` : ""}
        <button class="btn ${ng.length ? "" : "primary"}" onclick="AGAKI.start(false, ${min})">続ける${min ? `（もう${min}分）` : ""}</button>
        <button class="btn" onclick="home()">ホームへ</button></div>
      ${ng.length ? `<h3>今回の「怪しい」要点（${ng.length}）</h3>${factList(ng)}` : ""}</div>`;
    window.scrollTo(0, 0);
  }
  async function list(){
    await loadTags(); buildThemes();
    if(typeof session !== "undefined") session = null;
    const ids = deck("all", true);
    app.innerHTML = `<div class="card"><h2>△ 怪しい要点（${ids.length}）</h2>
      <p class="muted">悪あがきで「怪しい」にした要点を、答えを出したまま並べています（よく出るテーマ順）。もう一度「知ってた」にすると、ここから外れます。</p>
      <div class="actions"><button class="btn primary" ${ids.length ? "" : "disabled"} onclick="AGAKI.start(true)">△ だけ回す</button><button class="btn" onclick="home()">ホームへ</button></div>
      ${factList(ids) || `<p>まだありません。</p>`}</div>`;
    window.scrollTo(0, 0);
  }
  function reset(){ stopTimer(); st = null; }
  document.addEventListener("keydown", e => {   // カード中: スペース/Enter=めくる、1=怪しい、2=知ってた
    if(!st || (e.target.closest && e.target.closest("input,textarea,select,button,[contenteditable]"))) return;
    if(!st.back && (e.key === " " || e.key === "Enter")){ e.preventDefault(); flip(); }
    else if(document.querySelector(".aga-grade") && (e.key === "1" || e.key === "2")) grade(+e.key - 1);
  });
  return {tile, changed, start, flip, grade, end, list, reset, active: () => !!st, _card: card, _hideRanges: hideRanges, _deck: deck};
})();
