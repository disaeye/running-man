"""English-to-Chinese lexicon for exercises-dataset fields and exercise titles."""

from __future__ import annotations

import re

from domain.strength.exercise_zh_lexicon_data import (
    EXACT_EXERCISE_CN,
    PAREN_VARIANT_ZH,
    PHRASE_REPLACEMENTS,
)
from domain.strength.exercise_zh_tokens import TOKEN_ZH

EQUIPMENT_ZH: dict[str, str] = {
    "barbell": "杠铃",
    "dumbbell": "哑铃",
    "body weight": "自重",
    "cable": "绳索",
    "kettlebell": "壶铃",
    "resistance band": "弹力带",
    "band": "弹力带",
    "leverage machine": "器械",
    "smith machine": "器械",
    "sled machine": "器械",
    "machine": "器械",
    "stability ball": "瑞士球",
    "bosu ball": "平衡半球",
    "ez barbell": "曲杆",
    "olympic barbell": "杠铃",
    "trap bar": "六角杠",
    "medicine ball": "药球",
    "weighted": "负重",
    "assisted": "辅助器械",
    "foam roll": "泡沫轴",
    "roller": "健腹轮",
    "wheel roller": "健腹轮",
    "rope": "绳索",
    "tire": "轮胎",
    "hammer": "锤",
    "stationary bike": "固定单车",
    "elliptical machine": "椭圆机",
    "stepmill machine": "楼梯机",
    "upper body ergometer": "上肢测功仪",
    "skierg machine": "滑雪机",
}

BODY_PART_CATEGORY_ZH: dict[str, str] = {
    "upper legs": "腿",
    "lower legs": "腿",
    "waist": "核心",
    "back": "背",
    "chest": "胸",
    "shoulders": "肩",
    "upper arms": "臂",
    "lower arms": "臂",
    "neck": "肩",
    "cardio": "全身",
}

MUSCLE_ZH: dict[str, str] = {
    "abductors": "髋外展肌",
    "abs": "腹直肌",
    "adductors": "髋内收肌",
    "ankles": "踝关节",
    "biceps": "肱二头肌",
    "calves": "小腿三头肌",
    "cardiovascular system": "心肺",
    "core": "核心肌群",
    "delts": "三角肌",
    "feet": "足底肌群",
    "forearms": "前臂",
    "glutes": "臀大肌",
    "gluteus medius": "臀中肌",
    "groin": "腹股沟",
    "hamstrings": "腘绳肌",
    "hands": "手部",
    "hip flexors": "屈髋肌",
    "inner thighs": "大腿内侧",
    "lats": "背阔肌",
    "levator scapulae": "肩胛提肌",
    "lower back": "下背部",
    "obliques": "腹斜肌",
    "pectorals": "胸大肌",
    "quadriceps": "股四头肌",
    "quads": "股四头肌",
    "rhomboids": "菱形肌",
    "rotator cuff": "肩袖肌群",
    "serratus anterior": "前锯肌",
    "shins": "胫前肌",
    "shoulders": "肩部",
    "soleus": "比目鱼肌",
    "spine": "竖脊肌",
    "sternocleidomastoid": "胸锁乳突肌",
    "tibialis posterior": "胫后肌",
    "transverse abdominis": "腹横肌",
    "traps": "斜方肌",
    "triceps": "肱三头肌",
    "upper back": "上背部",
    "wrists": "腕部",
}

_PAREN_RE = re.compile(r"\s*\(([^)]*)\)")
_VERSION_RE = re.compile(r"\s+v\.\s*(\d+)\b", re.IGNORECASE)
_CLEAN_RE = re.compile(r"[^a-z0-9\u4e00-\u9fff\s'-]+")

__all__ = [
    "BODY_PART_CATEGORY_ZH",
    "EQUIPMENT_ZH",
    "EXACT_EXERCISE_CN",
    "MUSCLE_ZH",
    "TOKEN_ZH",
    "translate_body_part_category",
    "translate_equipment",
    "translate_exercise_name_cn",
    "translate_muscles",
]


def translate_equipment(raw: str | None) -> str | None:
    if not raw:
        return None
    key = raw.strip().lower()
    return EQUIPMENT_ZH.get(key, raw.strip())


def translate_body_part_category(raw: str | None) -> str:
    if not raw:
        return "全身"
    return BODY_PART_CATEGORY_ZH.get(raw.strip().lower(), "全身")


def translate_muscles(muscles: list[str] | tuple[str, ...]) -> list[str]:
    result: list[str] = []
    for item in muscles:
        key = item.strip().lower()
        if not key:
            continue
        translated = MUSCLE_ZH.get(key, item.strip())
        if translated not in result:
            result.append(translated)
    return result


def _extract_variants(normalized: str) -> tuple[str, list[str]]:
    notes: list[str] = []

    def _collect_paren(match: re.Match[str]) -> str:
        inner = " ".join(match.group(1).strip().lower().split())
        if inner in PAREN_VARIANT_ZH:
            mapped = PAREN_VARIANT_ZH[inner]
            if mapped and mapped not in notes:
                notes.append(mapped)
        elif inner:
            notes.append(inner)
        return ""

    def _collect_version(match: re.Match[str]) -> str:
        notes.append(f"变式{match.group(1)}")
        return ""

    stripped = _PAREN_RE.sub(_collect_paren, normalized).strip()
    stripped = _VERSION_RE.sub(_collect_version, stripped).strip()
    return stripped, notes


def _format_with_notes(base: str, notes: list[str]) -> str:
    if not notes:
        return base
    return f"{base}（{' · '.join(notes)}）"


def _translate_tokens(stripped: str) -> list[str]:
    text = stripped
    for phrase, zh in PHRASE_REPLACEMENTS:
        if phrase in text:
            text = re.sub(rf"\b{re.escape(phrase)}\b", f" {zh} ", text)

    tokens = [tok for tok in _CLEAN_RE.sub(" ", text).replace("-", " ").split() if tok]
    parts: list[str] = []
    for tok in tokens:
        mapped = tok if any("\u4e00" <= ch <= "\u9fff" for ch in tok) else TOKEN_ZH.get(tok)
        if mapped and (not parts or parts[-1] != mapped):
            parts.append(mapped)
    return parts


def translate_exercise_name_cn(name_en: str) -> str:
    normalized = " ".join(name_en.strip().lower().split())
    if normalized in EXACT_EXERCISE_CN:
        return EXACT_EXERCISE_CN[normalized]
    stripped, notes = _extract_variants(normalized)
    if stripped in EXACT_EXERCISE_CN:
        return _format_with_notes(EXACT_EXERCISE_CN[stripped], notes)

    parts = _translate_tokens(stripped)
    if len(parts) >= 2:
        return _format_with_notes("".join(parts[:6]), notes)
    if parts:
        base = "".join(parts)
        if notes:
            return _format_with_notes(f"{base}（{stripped}）", notes)
        return f"{base}（{name_en.strip()}）"
    return name_en.strip()
