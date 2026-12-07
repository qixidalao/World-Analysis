#!/usr/bin/env python3
"""按语义近似检索 THINKING_LESSONS.jsonl。

不依赖 embedding 或网络：中文按字符 bigram、英文按单词，结合 signals、
retrieval_phrases、tags、title 的字段权重做模糊评分。用于“换个说法也能找到”
近似模式，不替代真正的向量检索。

用法：
  python scripts/recall-lessons.py "键盘自己弹出来"
  python scripts/recall-lessons.py "解析成功但是播放失败"
"""
import difflib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "THINKING_LESSONS.jsonl"
FIELDS = {
    "signals": 3.0,
    "retrieval_phrases": 3.0,
    "tags": 2.0,
    "title": 2.0,
    "situation": 1.0,
    "wrong_thinking": 1.0,
    "anti_pattern": 1.2,
    "correct_thinking": 0.6,
}


def tokens(text):
    text = str(text or "").lower()
    words = set(re.findall(r"[a-z0-9_+.-]{2,}", text))
    cjk = re.findall(r"[\u4e00-\u9fff]", text)
    grams = set(cjk)
    grams.update("".join(cjk[i:i + 2]) for i in range(max(0, len(cjk) - 1)))
    return words | grams


def score(query, record):
    q = tokens(query)
    total = 0.0
    reasons = []
    for field, weight in FIELDS.items():
        val = record.get(field, "")
        if isinstance(val, list):
            val = " ".join(str(x) for x in val)
        if not val:
            continue
        t = tokens(val)
        if not t:
            continue
        overlap = len(q & t)
        if overlap:
            total += overlap * weight
            reasons.append(f"{field}:{overlap}")
        # 对短语做字符相似度，处理“顺序不同/少一个字”的说法
        ratio = difflib.SequenceMatcher(None, query.lower(), str(val).lower()).ratio()
        total += ratio * weight * 0.8
    return total, reasons


def main():
    if not DATA.exists():
        print(f"缺少 {DATA}", file=sys.stderr)
        return 2
    query = " ".join(sys.argv[1:]).strip()
    if not query:
        print(__doc__)
        return 2
    rows = []
    with DATA.open(encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    ranked = []
    for r in rows:
        s, why = score(query, r)
        if s > 0:
            ranked.append((s, r, why))
    ranked.sort(key=lambda x: x[0], reverse=True)
    if not ranked:
        print(f"没有近似记录：{query}")
        return 0
    print(f"查询：{query}\n")
    # 只是“相似度排序置信”，不是贝叶斯真值；用 softmax 给出相对概率分布。
    import math
    top = ranked[:3]
    temp = max(8.0, top[0][0] / 3.0)
    weights = [math.exp(s / temp) for s, _, _ in top]
    total = sum(weights) or 1.0
    for i, (s, r, why) in enumerate(top, 1):
        prob = weights[i - 1] / total
        print(f"{i}. [{r['id']}] {r['title']}  score={s:.2f}  p≈{prob:.0%}")
        print(f"   症状：{' / '.join(r.get('signals', [])[:4])}")
        print(f"   错误推理：{r.get('wrong_thinking', '')}")
        print(f"   正确做法：{'；'.join(r.get('correct_thinking', [])[:3])}")
        print(f"   匹配字段：{', '.join(why) or '-'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
