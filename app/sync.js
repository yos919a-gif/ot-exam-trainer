// 学習記録を Google Drive で端末間同期する
//  - ログイン: Google Identity Services のアクセストークン（scope は drive.appdata だけ）。クライアントIDは config.js
//  - 置き場所: Drive のアプリ専用領域（appDataFolder）の ot-exam-progress.json。Drive の一覧には出ず、このアプリしか読めない
//  - 合わせ方: 両方の記録をマージする。回答履歴は和集合、しおり・メモ・復習予定は新しい方、消したものは墓標（del）で消したまま、
//    「リセット」はそれより前の記録をすべて捨てる
//  - いつ: 起動時、保存の5秒後、画面に戻ったとき、オンラインに復帰したとき
//  - 見えるフォルダ（12/30）: drive.file の許可があれば、同期のたびに模試の結果と学習記録の写しを
//    マイドライブの「OT国試トレーナー_記録」フォルダにも置く（ot_kaibetsu_results.json・ot_progress_latest.json）。
//    本人のドライブの中だけで、このアプリが作ったファイルしか触らない。Claude（本人のドライブを読むコネクタ）が読むため
"use strict";
window.SYNC = (() => {   // window に置く（index.html は window.SYNC の有無で同期の有無を見分ける）
  const SCOPE_APPDATA = "https://www.googleapis.com/auth/drive.appdata", SCOPE_FILE = "https://www.googleapis.com/auth/drive.file";
  const SCOPE = SCOPE_APPDATA + " " + SCOPE_FILE;
  const VFOLDER = "OT国試トレーナー_記録";
  const FILE = "ot-exam-progress.json";
  const KEY = "ot-sync-v1";
  const API = "https://www.googleapis.com";
  let st = {};
  try{ st = JSON.parse(localStorage.getItem(KEY)) || {}; }catch(e){}
  let io = null, timer = null, busy = false, applying = false, lastErr = "", needLogin = false;
  const persist = () => { try{ localStorage.setItem(KEY, JSON.stringify(st)); }catch(e){} };
  const clientId = () => (window.OT_CONFIG || {}).googleClientId || "";
  const available = () => !!clientId() && (location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname));
  const signedIn = () => !!st.on;
  const hasToken = () => !!(st.token && st.exp && Date.now() < st.exp - 60000);
  const hasFileScope = () => String(st.scope || "").includes(SCOPE_FILE);

  /* ---------- Google ログイン ---------- */
  function loadGis(){
    if(window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise((ok, ng) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = () => ok(); s.onerror = () => ng(new Error("Google のログイン部品を読み込めません（オフライン？）"));
      document.head.appendChild(s);
    });
  }
  // ログインの窓は、ボタンを押したとき（signIn・resume）だけ開く。裏で開くとブラウザに止められる
  async function getToken(firstTime){
    if(hasToken() && !firstTime) return st.token;
    await loadGis();
    return new Promise((ok, ng) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: clientId(), scope: SCOPE,
        callback: r => {
          if(r && r.access_token){ st.token = r.access_token; st.exp = Date.now() + (+r.expires_in || 3600) * 1000; st.scope = r.scope || ""; persist(); ok(st.token); }
          else ng(new Error((r && r.error) || "token"));
        },
        error_callback: e => ng(new Error((e && e.type) || "popup")),
      });
      tc.requestAccessToken({prompt: firstTime ? "consent" : ""});
    });
  }
  async function call(url, opts = {}){
    if(!hasToken()){ needLogin = true; throw new Error("ログインの期限が切れました（約1時間）"); }
    const token = st.token;
    const r = await fetch(url, Object.assign({}, opts, {headers: Object.assign({Authorization: "Bearer " + token}, opts.headers || {})}));
    if(r.status === 401 || r.status === 403){ st.token = null; st.exp = 0; persist(); needLogin = true; throw new Error("ログインし直してください（" + r.status + "）"); }
    if(!r.ok) throw new Error("Drive " + r.status);
    return r;
  }

  /* ---------- Drive のファイル（appDataFolder。学習記録と教科書データ） ---------- */
  async function findFile(name = FILE){
    st.ids = st.ids || {};
    if(st.ids[name]) return st.ids[name];
    const q = encodeURIComponent(`name='${name}' and trashed=false`);
    const j = await (await call(`${API}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`)).json();
    st.ids[name] = (j.files && j.files[0]) ? j.files[0].id : null; persist();
    return st.ids[name];
  }
  async function download(name = FILE){
    const id = await findFile(name);
    if(!id) return null;
    try{ return await (await call(`${API}/drive/v3/files/${id}?alt=media`)).json(); }
    catch(e){ if(/404/.test(String(e.message))){ st.ids[name] = null; persist(); return null; } throw e; }
  }
  async function upload(data, name = FILE){
    const body = typeof data === "string" ? data : JSON.stringify(data);
    const id = await findFile(name);
    if(id){
      await call(`${API}/upload/drive/v3/files/${id}?uploadType=media`, {method: "PATCH", headers: {"Content-Type": "application/json"}, body});
      return;
    }
    const b = "otx" + Date.now();
    const meta = JSON.stringify({name, parents: ["appDataFolder"], mimeType: "application/json"});
    const mp = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
    const j = await (await call(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id`,
      {method: "POST", headers: {"Content-Type": `multipart/related; boundary=${b}`}, body: mp})).json();
    st.ids[name] = j.id; persist();
  }
  async function listFiles(prefix){
    const q = encodeURIComponent(`name contains '${prefix}' and trashed=false`);
    const j = await (await call(`${API}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name)&pageSize=1000`)).json();
    st.ids = st.ids || {};
    (j.files || []).forEach(f => { st.ids[f.name] = f.id; }); persist();
    return (j.files || []).map(f => f.name).filter(n => n.startsWith(prefix));
  }
  async function removeFile(name){
    const id = await findFile(name);
    if(id){ await call(`${API}/drive/v3/files/${id}`, {method: "DELETE"}).catch(()=>{}); st.ids[name] = null; persist(); }
  }

  /* ---------- 見えるフォルダ（マイドライブ「OT国試トレーナー_記録」） ---------- */
  async function vFolder(){
    st.vids = st.vids || {};
    if(st.vids._folder) return st.vids._folder;
    const q = encodeURIComponent(`name='${VFOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const j = await (await call(`${API}/drive/v3/files?spaces=drive&q=${q}&fields=files(id)`)).json();
    let id = j.files && j.files[0] && j.files[0].id;
    if(!id){
      const r = await (await call(`${API}/drive/v3/files?fields=id`, {method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({name: VFOLDER, mimeType: "application/vnd.google-apps.folder"})})).json();
      id = r.id;
    }
    st.vids._folder = id; persist();
    return id;
  }
  async function vPut(name, data){
    const folder = await vFolder(), body = typeof data === "string" ? data : JSON.stringify(data, null, 1);
    st.vids = st.vids || {};
    let id = st.vids[name];
    if(!id){
      const q = encodeURIComponent(`name='${name}' and '${folder}' in parents and trashed=false`);
      const j = await (await call(`${API}/drive/v3/files?spaces=drive&q=${q}&fields=files(id)`)).json();
      id = j.files && j.files[0] && j.files[0].id;
    }
    if(id){
      try{ await call(`${API}/upload/drive/v3/files/${id}?uploadType=media`, {method: "PATCH", headers: {"Content-Type": "application/json"}, body}); return; }
      catch(e){ if(!/404/.test(String(e.message))) throw e; st.vids[name] = null; st.vids._folder = null; persist(); return vPut(name, data); }
    }
    const b = "otv" + Date.now();
    const meta = JSON.stringify({name, parents: [folder], mimeType: "application/json"});
    const mp = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
    const j = await (await call(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id`,
      {method: "POST", headers: {"Content-Type": `multipart/related; boundary=${b}`}, body: mp})).json();
    st.vids[name] = j.id; persist();
  }
  // 模試の結果が変わったとき（または前回から30分たったとき）だけ書く
  async function exportVisible(data, force){
    if(!hasFileScope() || !hasToken()) return false;
    const kb = (data.sessions || []).filter(x => x.m === "kaibetsu");
    const mark = canon((data.sessions || []).map(x => [x.t, x.m, x.inf ? x.inf.t : 0]));
    if(!force && st.vmark === mark && Date.now() - (st.vat || 0) < 30 * 60000) return false;
    const text = r => (window.KAIBETSU && KAIBETSU.recText) ? KAIBETSU.recText(r) : "";
    await vPut("ot_kaibetsu_results.json", {format: "ot-kaibetsu-results-1", updated: new Date().toISOString(),
      note: "回別模試の結果（新しい順）。text はチャットに貼るのと同じ要約", records: kb.slice().reverse().map(r => Object.assign({text: text(r)}, r))});
    await vPut("ot_progress_latest.json", Object.assign({format: "ot-progress-1", updated: new Date().toISOString()}, data));
    st.vmark = mark; st.vat = Date.now(); st.vErr = ""; persist();
    return true;
  }

  /* ---------- マージ ---------- */
  const keys = (x, y) => new Set([...Object.keys(x || {}), ...Object.keys(y || {})]);
  const newer = (x, y, k = "t") => (!x ? y : !y ? x : ((y[k] || 0) > (x[k] || 0) ? y : x));
  function merge(a, b){
    a = a || {}; b = b || {};
    const reset = Math.max(a.resetAt || 0, b.resetAt || 0);
    const del = {};
    for(const kind of ["marks", "notes", "srs", "wsrs"]){
      const da = (a.del || {})[kind] || {}, db = (b.del || {})[kind] || {};
      del[kind] = {};
      for(const k of keys(da, db)) del[kind][k] = Math.max(da[k] || 0, db[k] || 0);
    }
    const out = {attempts: {}, explain: {}, marks: {}, notes: {}, srs: {}, wsrs: {}, sessions: [], pref: {}, drill: {},
                 srsInit: Math.max(a.srsInit || 0, b.srsInit || 0), del, resetAt: reset,
                 _updated: Math.max(a._updated || 0, b._updated || 0)};
    for(const id of keys(a.attempts, b.attempts)){
      const m = new Map();
      [...((a.attempts || {})[id] || []), ...((b.attempts || {})[id] || [])].forEach(x => { if(x.t >= reset) m.set(`${x.t}|${x.m || ""}`, x); });
      const arr = [...m.values()].sort((x, y) => x.t - y.t);
      if(arr.length) out.attempts[id] = arr;
    }
    for(const k of keys(a.drill, b.drill)){   // ROM・MMT ドリルの記録も回答履歴と同じく和集合
      const m = new Map();
      [...((a.drill || {})[k] || []), ...((b.drill || {})[k] || [])].forEach(x => { if(x.t >= reset) m.set(x.t, x); });
      const arr = [...m.values()].sort((x, y) => x.t - y.t);
      if(arr.length) out.drill[k] = arr;
    }
    for(const id of keys(a.explain, b.explain)){ const v = newer((a.explain || {})[id], (b.explain || {})[id]); if(v && (v.t || 0) >= reset) out.explain[id] = v; }
    for(const id of keys(a.notes, b.notes)){ const v = newer((a.notes || {})[id], (b.notes || {})[id]); if(v && (v.t || 0) >= reset && (v.t || 0) > (del.notes[id] || 0)) out.notes[id] = v; }
    for(const id of keys(a.marks, b.marks)){ const t = Math.max((a.marks || {})[id] || 0, (b.marks || {})[id] || 0); if(t >= reset && t > (del.marks[id] || 0)) out.marks[id] = t; }
    for(const kind of ["srs", "wsrs"]){
      for(const id of keys(a[kind], b[kind])){
        const x = (a[kind] || {})[id], y = (b[kind] || {})[id];
        const v = !x ? y : !y ? x : ((y.u || y.due || 0) > (x.u || x.due || 0) ? y : x);   // 古い記録に u が無ければ due で比べる
        const stamp = v.u || 0;
        if(reset && stamp < reset) continue;
        if(del[kind][id] && stamp <= del[kind][id]) continue;
        out[kind][id] = v;
      }
    }
    const sm = new Map();
    [...(a.sessions || []), ...(b.sessions || [])].forEach(s => { if(s.t >= reset) sm.set(`${s.t}|${s.m}`, s); });
    out.sessions = [...sm.values()].sort((x, y) => x.t - y.t);
    out.pref = ((b._updated || 0) > (a._updated || 0) ? b.pref : a.pref) || {};
    return out;
  }
  // 比べるときはキーの順番をそろえる
  const canon = v => Array.isArray(v) ? "[" + v.map(canon).join(",") + "]"
    : (v && typeof v === "object") ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}"
    : JSON.stringify(v);
  const strip = s => { const c = Object.assign({}, s); delete c._updated; return c; };   // _updated の違いだけなら「同じ」

  /* ---------- 同期 ---------- */
  async function syncNow(reason){
    if(!io || !signedIn() || busy || !navigator.onLine) return false;
    busy = true; lastErr = "";
    try{
      const local = io.get();
      const remote = await download();
      const merged = merge(local, remote);
      const changedLocal = canon(strip(merged)) !== canon(strip(local));
      if(changedLocal){ applying = true; try{ io.put(merged); } finally{ applying = false; } }
      if(!remote || canon(merged) !== canon(remote)) await upload(merged);
      st.lastSync = Date.now(); persist();
      try{ await exportVisible(merged); }catch(e){ st.vErr = String(e.message || e); persist(); console.warn("ドライブの記録フォルダに書けません", e); }
      if(changedLocal && io.onMerged) io.onMerged();
      return true;
    }catch(e){ lastErr = String(e.message || e); console.warn("同期失敗", reason, e); return false; }
    finally{ busy = false; }
  }
  function schedule(){
    if(applying || !signedIn()) return;
    clearTimeout(timer);
    timer = setTimeout(() => syncNow("save"), 5000);
  }
  function init(adapter){   // adapter: {get(), put(s), onMerged()}
    io = adapter;
    if(!available()) return;
    document.addEventListener("visibilitychange", () => { if(document.visibilityState === "visible") syncNow("visible"); });
    window.addEventListener("online", () => syncNow("online"));
    window.addEventListener("pagehide", () => { if(timer){ clearTimeout(timer); timer = null; syncNow("pagehide"); } });
    if(signedIn()) syncNow("start");
  }
  async function signIn(){
    if(!available()) throw new Error("同期の設定（config.js の googleClientId）がありません");
    await getToken(!st.on);
    st.on = true; needLogin = false; persist();
    const ok = await syncNow("login");
    if(!ok && lastErr) throw new Error(lastErr);
    return ok;
  }
  // 見えるフォルダへの保存の許可を足す（ボタンから。ログインの窓が開く）
  async function grantFile(){
    if(!available()) throw new Error("同期の設定がありません");
    await getToken(true);
    if(!hasFileScope()) throw new Error("ドライブへの保存が許可されませんでした（許可の画面でチェックを入れてください）");
    st.on = true; needLogin = false; st.vmark = ""; persist();
    await syncNow("grant");
    if(st.vErr) throw new Error(st.vErr);
    return true;
  }
  // 今すぐ見えるフォルダに書く（結果画面のボタンから。期限切れならログインの窓を開く）
  async function saveVisibleNow(){
    if(!available()) throw new Error("同期の設定がありません");
    if(!st.on || !hasFileScope()) return grantFile();
    if(!hasToken()) await getToken(false);
    needLogin = false;
    await syncNow("visible-save");
    await exportVisible(io.get(), true);
    return true;
  }
  async function signOut(){
    try{ if(st.token && window.google) google.accounts.oauth2.revoke(st.token, () => {}); }catch(e){}
    st = {}; persist();
  }
  const lastSyncText = () => st.lastSync ? new Date(st.lastSync).toLocaleString("ja-JP", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}) : "まだ";
  const status = () => ({busy, lastErr, lastSync: st.lastSync || 0, on: signedIn(), needLogin: needLogin || (signedIn() && !hasToken()),
    fileScope: hasFileScope(), vAt: st.vat || 0, vErr: st.vErr || "", folder: VFOLDER});
  // 教科書データなど、学習記録以外のファイルを Drive のアプリ専用領域に置く・読む（ログインしていなければ何もしない）
  const files = {
    get: name => signedIn() && navigator.onLine ? download(name) : Promise.resolve(null),
    put: (name, data) => signedIn() && navigator.onLine ? upload(data, name) : Promise.resolve(),
    remove: name => signedIn() && navigator.onLine ? removeFile(name) : Promise.resolve(),
    list: prefix => signedIn() && navigator.onLine ? listFiles(prefix) : Promise.resolve([]),
  };
  return {available, signedIn, signIn, signOut, syncNow, schedule, init, lastSyncText, status, merge, files, grantFile, saveVisibleNow};
})();
