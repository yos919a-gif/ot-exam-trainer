"""4段階の解説（content/exam/kaisetsu.json）を tools/kaisetsu/ の原稿から作る。

原稿（b*.txt）の書き方:
  @58pm32            問題（第58回午後32）。午後は 101〜200 ではなく 1〜100 で書く
  正: 正解の理由
  補3: 選択肢3の説明（explanations.json に誤り理由が無い選択肢だけ使われる）
  語: 用語 / 用語|意味     意味を書かない語は用語集（glossary.json）の意味を表示する
  反: 条件 → 答え         条件を変えたら正答がどう変わるか（何行でも）
defs.tsv: 用語集に無い語の意味（語<TAB>意味）、または用語集の別名（語<TAB>=用語集の語）。
使い方: python tools/build_kaisetsu.py  → content/exam/kaisetsu.json を書き、tools/update_manifest.py を実行する
"""
import glob
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "kaisetsu"
qs = json.loads((ROOT / "content/exam/questions.json").read_text(encoding="utf-8"))
byid = {q["id"]: q for q in qs}
g = json.loads((ROOT / "content/glossary/glossary.json").read_text(encoding="utf-8"))
ex = json.loads((ROOT / "content/exam/explanations.json").read_text(encoding="utf-8"))
norm = lambda s: re.sub(r"\s", "", s)
gn = {norm(k): k for k in g}
DEF = {}
for line in (SRC / "defs.tsv").read_text(encoding="utf-8").splitlines():
    if "\t" in line:
        a, b = line.split("\t", 1)
        DEF[a] = b


def qid(code):
    m = re.fullmatch(r"(\d+)(am|pm)(\d+)", code)
    return f"{m.group(1)}-{m.group(2)}-{int(m.group(3)):03d}"


out, own, errs = {}, {}, []
for f in sorted(glob.glob(str(SRC / "b*.txt"))):
    cur = None
    for line in Path(f).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        if line.startswith("@"):
            i = qid(line[1:].strip())
            if i not in byid:
                errs.append(("問題なし", line))
            cur = out.setdefault(i, {"正": "", "補": {}, "語": [], "反": []})
            continue
        m = re.match(r"^(正|語|反|補(\d))[:：]\s*(.*)$", line)
        if not m:
            errs.append(("書式", f, line))
            continue
        k, body = m.group(1), m.group(3)
        if k == "正":
            cur["正"] = body
        elif k.startswith("補"):
            cur["補"][m.group(2)] = body
        elif k == "反":
            a, _, b = body.partition("→")
            if not b:
                errs.append(("反に→が無い", body))
            cur["反"].append([a.strip(), b.strip()])
        else:
            for t in body.split(" / "):
                w, _, mean = t.strip().partition("|")
                w = w.strip()
                if mean:
                    own.setdefault(w, mean.strip())
                    cur["語"].append([w, mean.strip()])
                elif w in DEF:
                    d = DEF[w]
                    if d.startswith("=") and d[1:] not in g:
                        errs.append(("別名の先が用語集に無い", w, d))
                    cur["語"].append([w, "@" + d[1:]] if d.startswith("=") else [w, d])
                else:
                    key = w if w in g else gn.get(norm(w))
                    cur["語"].append([key] if key else [w])

res = {}
for i, c in out.items():
    q = byid[i]
    for t in c["語"]:
        if len(t) == 1 and t[0] not in g:
            if t[0] in own:
                t.append(own[t[0]])
            else:
                errs.append(("意味の無い語", i, t[0]))
    c_ex = (ex.get(i) or {}).get("c") or {}
    ho = {}
    for n, v in c["補"].items():
        if int(n) in q["正答"] or not 1 <= int(n) <= len(q["選択肢"]):
            errs.append(("補の番号", i, n))
        elif not c_ex.get(n):
            ho[n] = v
    e = {"正": c["正"], "語": c["語"], "反": c["反"]}
    if ho:
        e["補"] = ho
    res[i] = e

if errs:
    for e in errs:
        print("ERR", e)
    raise SystemExit(1)
res = dict(sorted(res.items()))
(ROOT / "content/exam/kaisetsu.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
print("件数", len(res))
