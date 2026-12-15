"""オリジナル模試（組み替え模試）用のデータ content/exam/genmock.json を作る。

過去問の選択肢を1文にした○×（content/exam/maru.json）から、単独で読んでも正誤が変わらない文だけを選び、
×の文には「誤答の型」を付ける。アプリ（app/genmock.html）は、この文を組み替えて新しい5択問題を作る。
誤答の型（2026-12-16 ユーザー決定。①〜③はユーザーの分析、④⑤は追加をユーザーが了承）:
  ① 同じ仲間の別物（BADS と CAT）  ② 向きが反対（外旋筋を問われて大胸筋。文そのものの逆も含む）
  ③ 音が似ているが無関係（BADS と BACS-J）  ④ 数値・段階のずれ（C6B3 と C6B1）  ⑤ 時期の取り違え（前駆期と急性期）
型はルールでの推定で、未確認のものを含む（0=どれにも当てはまらない）。
使い方: python tools/build_genmock.py  （そのあと python tools/update_manifest.py）
"""
import json, difflib, re, collections
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
R = str(ROOT / 'content') + '/'
m=json.load(open(R+'exam/maru.json', encoding='utf-8'))
rd=json.load(open(R+'analysis/word_readings.json', encoding='utf-8'))
ANT=[('屈曲','伸展'),('外旋','内旋'),('外転','内転'),('回外','回内'),('背屈','底屈'),('掌屈','背屈'),('橈屈','尺屈'),('橈側','尺側'),('掌側','背側'),('近位','遠位'),('内側','外側'),('上昇','低下'),('増加','減少'),('増加','低下'),('増大','減少'),('増大','低下'),('亢進','低下'),('亢進','減弱'),('亢進','抑制'),('促進','抑制'),('興奮','抑制'),('交感','副交感'),('求心','遠心'),('収縮','弛緩'),('収縮','拡張'),('陽性','陰性'),('拡大','縮小'),('短縮','延長'),('高','低'),('多','少'),('右','左'),('前','後'),('上','下'),('浅','深'),('急性','慢性'),('過剰','不足'),('開放','閉鎖'),('散大','縮小'),('肥大','萎縮'),('能動','受動'),('自動','他動'),('吸気','呼気'),('動脈','静脈'),('感覚','運動'),('長','短'),('速','遅'),('強','弱'),('大','小'),('早','遅'),('有効','無効'),('適応','禁忌'),('可能','不可能'),('優位','劣位'),('陽','陰'),('遠','近'),('外','内'),('増','減'),('伸','屈'),('緊張','弛緩'),('上位','下位'),('顕在','潜在'),('随意','不随意'),('する','しない'),('ある','ない'),('いる','いない'),('できる','できない'),('られる','られない'),('良好','不良'),('良','悪'),('利','不利'),('増え','減')]
PH=['前駆期','急性期','亜急性期','回復期','維持期','生活期','慢性期','寛解期','終末期','初期','早期','晩期','末期','急性','慢性','発症直後','導入期','前期','後期','中期','安定期','乳児期','幼児期','学童期','思春期','青年期','成人期','老年期','新生児','増悪期','臨死期','急変']
def script(ch):
    if re.match(r'[一-龥々〆ヵヶ]',ch): return 'k'
    if re.match(r'[ァ-ヶー]',ch): return 'K'
    if re.match(r'[A-Za-zＡ-Ｚａ-ｚ0-9０-９Ⅰ-Ⅻ\-]',ch): return 'L'
    return None
def expand(s,i1,i2):
    if i1<i2: sc={script(c) for c in s[i1:i2]}
    else: sc={script(s[i1-1]) if i1>0 else None, script(s[i2]) if i2<len(s) else None}
    sc.discard(None)
    while i1>0 and script(s[i1-1]) in sc: i1-=1
    while i2<len(s) and script(s[i2]) in sc: i2+=1
    return i1,i2
def frag(a,b):
    sm=difflib.SequenceMatcher(None,a,b,autojunk=False)
    ops=[o for o in sm.get_opcodes() if o[0]!='equal']
    if not ops: return None
    i1=min(o[1] for o in ops); i2=max(o[2] for o in ops); j1=min(o[3] for o in ops); j2=max(o[4] for o in ops)
    i1,i2=expand(a,i1,i2); j1,j2=expand(b,j1,j2)
    return a[i1:i2],b[j1:j2]
def sound(x,y):
    if not x or not y or x in y or y in x: return 0
    r=difflib.SequenceMatcher(None,x,y).ratio()
    kx,ky=rd.get(x),rd.get(y)
    rr=difflib.SequenceMatcher(None,kx,ky).ratio() if kx and ky else 0
    if re.fullmatch(r'[A-Za-z0-9\-]+',x) and re.fullmatch(r'[A-Za-z0-9\-]+',y) and len(x)>=3 and len(y)>=3 and x[0]==y[0] and r>=0.5: return 1
    if re.fullmatch(r'[ァ-ヶー]+',x) and re.fullmatch(r'[ァ-ヶー]+',y) and r>=0.6: return 1
    if len(x)>=2 and len(y)>=2 and len(x)==len(y) and sum(p==q for p,q in zip(x,y))>=len(x)-1 and len(x)>=3: return 1  # 1字違い(心房/心室細動など)
    if rr>=0.8: return 1
    return 0
DIG=re.compile(r'[0-9０-９Ⅰ-Ⅻ一二三四五六七八九十]')
STAGE=re.compile(r'(ステージ|Stage|stage|段階|度|群|期|レベル|型|[CTLS][0-9]|第.?[0-9０-９一二三四五六七八九十]|[0-9０-９]+[%％歳か月日回秒分時間年cmkgmL°度])')
def stype(a,b):
    f=frag(a,b)
    if not f: return 'その他',('','')
    w,r=f
    if len(w)>14 or len(r)>14: return 'その他',f
    for x,y in ANT:
        for p,q in ((x,y),(y,x)):
            if p in w and q in r and (w.replace(p,'')==r.replace(q,'') or (len(w)<=4 and len(r)<=4)): return '②向きが反対',f
    pw=[p for p in PH if p in w]; pr=[p for p in PH if p in r]
    if pw and pr and set(pw)!=set(pr): return '⑤時期の取り違え',f
    if DIG.search(w) and DIG.search(r): return '④数値・段階のずれ',f
    if sound(w,r): return '③音が似ている',f
    if w and r: return '①同じ仲間の別物',f
    return 'その他',f

# ---- ここから: 問題ごとの情報と、使える文の選別 ----
Q = {q['id']: q for q in json.load(open(R+'exam/questions.json', encoding='utf-8'))}
EXP = json.load(open(R+'exam/explanations.json', encoding='utf-8'))
FIELD = json.load(open(R+'exam/fields.json', encoding='utf-8'))
TAGS = json.load(open(R+'exam/qtags.json', encoding='utf-8'))
DIS = json.load(open(R+'exam/diseases.json', encoding='utf-8'))['groups']
QGROUP = collections.defaultdict(list)
for gi, g in enumerate(DIS):
    for i in g['ids']:
        QGROUP[i].append(gi)

def norm(s): return re.sub(r'[\s　・（）()。]', '', s)
PRI = ['②向きが反対', '⑤時期の取り違え', '④数値・段階のずれ', '③音が似ている', '①同じ仲間の別物']
CODE = {'①同じ仲間の別物': 1, '②向きが反対': 2, '③音が似ている': 3, '④数値・段階のずれ': 4, '⑤時期の取り違え': 5, 'その他': 0}

def classify(qid, c, it):
    """×の文の誤答の型。文と直した文の違い、元の選択肢と正答・要点の語の組み合わせから、いちばん具体的な型を選ぶ"""
    cands = [stype(it['文'], it['直した文'])[0]]
    q = Q[qid]
    opt = norm(q['選択肢'][int(c)-1])
    rs = [norm(k['語']) for k in it.get('要点', []) if k.get('語') and len(k['語']) <= 18]
    rs += [norm(q['選択肢'][int(x)-1]) for x in q['正答'] if len(norm(q['選択肢'][int(x)-1])) <= 18]
    if 0 < len(opt) <= 18:
        cands += [stype(opt, r)[0] for r in rs if r and r != opt]
    return min(cands, key=lambda t: PRI.index(t) if t in PRI else 9)

# 単独で読むと意味が変わる文（指示語・図・元の選択肢との比較）は使わない
DEICTIC = re.compile(r'(この|その患者|本例|本児|図|写真|別冊|下記|上記|次の|表[0-9１-９]?に|以下の|最も|より適切|ほうが)')
ROM = re.compile(r'(関節可動域|基本軸|移動軸|参考可動域)')
STAT = re.compile(r'(我が国|わが国|日本の|年次|統計|割合|〜年|[0-9]{4}年)')

def usable(qid, it):
    q = Q[qid]
    if q['採点方式'] != '通常' or q.get('採点除外'): return False
    if (EXP.get(qid) or {}).get('flag'): return False
    s = it.get('文', '')
    if not s or DEICTIC.search(s): return False
    if q['回'] < 58 and ROM.search(s): return False       # 関節可動域表示ならびに測定法は2022年改訂（第58回から）
    if q['回'] < 58 and STAT.search(s): return False      # 統計・制度の数字は年で変わる
    if len(s) > 90: return False
    return True

out = {}
cnt = collections.Counter()
for qid, v in m.items():
    if qid not in Q: continue
    x = {}
    for c, it in v.items():
        if c == '問い' or not usable(qid, it): continue
        if it.get('正誤') == '○':
            x[c] = 'o'
        elif it.get('正誤') == '×' and it.get('直した文'):
            x[c] = CODE[classify(qid, c, it)]
        else:
            continue
        cnt[x[c]] += 1
    if x:
        t = TAGS.get(qid, {})
        out[qid] = {'f': FIELD.get(qid, ''), 'g': QGROUP.get(qid, []), 'w': (t.get('主題語') or [])[:4] + (t.get('疾患') or [])[:2], 'x': x}

doc = {'説明': '組み替え模試用。x: 選択肢番号→ "o"=正しい文 / 数字=誤答の型(1同じ仲間の別物 2向きが反対 3音が似ている 4数値・段階のずれ 5時期の取り違え 0その他)。文は exam/maru.json。g=疾患群(diseases.json の groups の順), f=学習分野, w=主題語',
       '型': ['その他', '同じ仲間の別物', '向きが反対', '音が似ている', '数値・段階のずれ', '時期の取り違え'],
       '疾患群': [g['name'] for g in DIS],
       'q': out}
(ROOT / 'content' / 'exam' / 'genmock.json').write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='\n')
print('問題', len(out), '文', sum(cnt.values()), dict(sorted(cnt.items(), key=str)))
