from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal

from . import words
from .options import same

CENT = Decimal("0.01")
NO_PRICE = "The provider publishes no price for this model."
NOUNS = {"image": "image", "video": "video", "mesh": "mesh", "world": "world", "request": "request"}


class Unpriced(Exception):
    pass


@dataclass
class Quote:
    unit_usd: Decimal
    qty: Decimal
    adds: Decimal
    amount: Decimal
    floor: bool
    open_ended: bool = False
    source_sec: Decimal | None = None
    factor: Decimal = Decimal(1)
    with_input: bool = False


def dec(value) -> Decimal:
    return Decimal(str(value))


def ceil_cent(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_CEILING)


def money(value: Decimal) -> str:
    q = value.normalize()
    places = max(2, -q.as_tuple().exponent)
    return "$" + format(q, f".{places}f")


def plain(value: Decimal) -> str:
    return format(value.quantize(CENT).normalize(), "f")


def _count_test(cond, n: int) -> bool:
    if cond is True:
        return n >= 1
    if cond is False:
        return n == 0
    return isinstance(cond, dict) and n >= cond.get("min", 1)


def matches(when: dict, opts: dict, counts: dict) -> bool:
    for key, want in (when or {}).items():
        if key == "inputs":
            if not all(_count_test(cond, counts.get(name, 0)) for name, cond in want.items()):
                return False
            continue
        have = opts.get(key)
        if isinstance(want, bool) and not isinstance(have, bool):
            if want != (have is not None and have != ""):
                return False
            continue
        choices = want if isinstance(want, list) else [want]
        if have is None or not any(same(have, c) for c in choices):
            return False
    return True


def _megapixels(price: dict, opts: dict) -> Decimal | None:
    table = price.get("megapixels") or {}
    lowered = {str(k).strip().lower(): v for k, v in table.items()}
    keys = ["resolution"] + [k for k in opts if k != "resolution"]
    for key in keys:
        value = opts.get(key)
        if value is None:
            continue
        hit = lowered.get(str(value).strip().lower())
        if hit is not None:
            return dec(hit)
    return None


def _length_factor(price: dict, seconds: Decimal) -> Decimal:
    over = [t for t in price.get("lengthTiers") or [] if seconds > dec(t["overSec"])]
    return dec(max(over, key=lambda t: t["overSec"])["factor"]) if over else Decimal(1)


def quote(price: dict, opts: dict, counts: dict, per_job: int, chars: int | None, source_sec: float | None = None, input_sec: float | None = None) -> Quote:
    unit_usd = None
    matched = False
    for rule in price.get("by") or []:
        if matches(rule.get("when", {}), opts, counts):
            matched = True
            unit_usd = rule.get("usd")
            break
    if not matched:
        unit_usd = price.get("usd")
    if unit_usd is None:
        raise Unpriced(NO_PRICE)
    unit = price.get("unit")
    multiply = price.get("multiply") or []
    qty = Decimal(1)
    billed = price.get("inputSeconds") or {}
    with_input = bool(counts.get(billed.get("input")))
    unmeasured = with_input and not (input_sec and input_sec > 0)
    for key in multiply:
        if key == "count":
            qty *= per_job
            continue
        value = opts.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise Unpriced(f"The price depends on the {words.option_label(key)}, which is not set.")
        if key == "durationSec" and with_input:
            value = max(dec(value) + dec(input_sec or 0), dec(value) * dec(billed.get("minTimes", 1)))
        qty *= dec(value)
    open_ended = unit in ("second", "minute") and "durationSec" not in multiply
    if unit == "minute" and not open_ended:
        qty = qty / 60
    known = dec(source_sec) if source_sec and source_sec > 0 else None
    factor = Decimal(1)
    if unit == "video" and price.get("lengthTiers"):
        open_ended = known is None
    if known is not None and (open_ended or (unit == "video" and price.get("lengthTiers"))):
        factor = _length_factor(price, known)
        if unit == "second":
            qty *= known * factor
        elif unit == "minute":
            qty *= known * factor / 60
        open_ended = False
    else:
        known = None
    if unit == "megapixel":
        mp = _megapixels(price, opts)
        if mp is None:
            raise Unpriced("The price depends on the output size, which is not in the price table.")
        qty *= mp
    elif unit == "1k-characters":
        if chars is None:
            raise Unpriced("The price depends on the length of the text.")
        qty *= dec(chars) / 1000
    adds = Decimal(0)
    for rule in price.get("add") or []:
        if matches(rule.get("when", {}), opts, counts):
            adds += dec(rule["usd"]) * (qty if rule.get("per") == "unit" else 1)
    amount = dec(unit_usd) * qty + adds
    if unit == "video":
        amount *= factor
    floor = False
    if price.get("minimum") is not None and amount < dec(price["minimum"]):
        amount = dec(price["minimum"])
        floor = True
    return Quote(dec(unit_usd), qty, adds, amount, floor, open_ended or unmeasured, known, factor, with_input)


def describe(unit: str, q: Quote, jobs: int, chars: int | None) -> str:
    n = q.qty * jobs
    rate = money(q.unit_usd)
    if unit in NOUNS:
        noun = NOUNS[unit]
        word = noun if n == 1 else noun + ("es" if noun.endswith("h") else "s")
        text = f"{plain(n)} {word} at {rate} each"
    elif unit == "second":
        text = f"{plain(n)} s at {rate} per second"
    elif unit == "minute":
        text = f"{plain(n)} min at {rate} per minute"
    elif unit == "megapixel":
        text = f"{plain(n)} megapixels at {rate} per megapixel"
    else:
        total = (chars or 0) * jobs
        text = f"{total:,} character{'' if total == 1 else 's'} at {rate} per 1,000"
    if q.adds > 0:
        text += f", plus {money(q.adds * jobs)} extra"
    if q.with_input:
        text += " (the length of the reference videos is not known yet)" if q.open_ended else " (reference videos included)"
    elif q.open_ended:
        text += " (the length is not known yet)"
    if q.factor != 1:
        text += f" (a {plain(q.source_sec)} s source is billed at {plain(q.factor)} times)"
    if q.floor:
        text += " (minimum charge)"
    return text


def cost(model: dict, opts: dict, counts: dict, jobs: int, per_job: int, chars: int | None, source_sec: float | None = None, input_sec: float | None = None) -> dict:
    price = model.get("price") or {}
    try:
        q = quote(price, opts, counts, per_job, chars, source_sec, input_sec)
    except Unpriced as err:
        return {"usd": None, "exact": False, "basis": str(err), "perJob": None}
    out = {
        "usd": float(ceil_cent(q.amount * jobs)),
        "exact": False,
        "basis": describe(price.get("unit"), q, jobs, chars),
        "perJob": float(ceil_cent(q.amount)),
    }
    if q.open_ended:
        out["openEnded"] = True
    return out


def unknown(reason: str = NO_PRICE) -> dict:
    return {"usd": None, "exact": False, "basis": reason, "perJob": None}
