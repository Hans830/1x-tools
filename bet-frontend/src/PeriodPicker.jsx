import React, { useState, useEffect } from "react";
const day = () => new Date().toISOString().slice(0,10);
const stamp = (s) => Date.parse(s + "T00:00:00Z");
const iso = (n) => new Date(n).toISOString().slice(0, 10);
const shift = (s, n) => iso(stamp(s) + 86400000 * n);
const month = (s, n) => {
  let d = new Date(stamp(s));
  return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
};
function width(range) {
  const a = new Date(stamp(range.from)),
    b = new Date(stamp(range.to));
  if (a.getUTCDate() === 1 && shift(range.to, 1).endsWith("-01")) {
    const m =
      (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
      b.getUTCMonth() -
      a.getUTCMonth() +
      1;
    return a.getUTCMonth() === 0 && m % 12 === 0
      ? { units: m / 12, type: "year", months: m }
      : { units: m, type: "month", months: m };
  }
  return {
    units: (stamp(range.to) - stamp(range.from)) / 86400000 + 1,
    type: "day",
    months: 0,
  };
}
function period(unit, n) {
  const now = day(),
    d = new Date(stamp(now));
  if (unit === "day") return { from: shift(now, 1 - n), to: now };
  if (unit === "week") {
    const monday = shift(now, -((d.getUTCDay() + 6) % 7));
    return { from: shift(monday, -7 * (n - 1)), to: shift(monday, 6) };
  }
  const end = month(now, unit === "year" ? 12 - d.getUTCMonth() : 1);
  return {
    from: month(end, -n * (unit === "year" ? 12 : 1)),
    to: shift(end, -1),
  };
}
export default function DateRangeControls({ range, onChange }) {
  const [unit, U] = useState(() =>
      range.from === period("month", 1).from &&
      range.to === period("month", 1).to
        ? "month"
        : "custom",
    ),
    [span, N] = useState("1"),
    [draft, D] = useState(range),
    [err, E] = useState(""),
    [base, B] = useState(range),
    [offset, O] = useState(0),
    [extended, X] = useState(0);
  const w = width(base);
  const size = unit === "custom" ? w.units : Number(span);
  const type = unit === "custom" ? w.type : unit;
  const delta = (s, k) =>
    w.months ? month(s, k * w.months) : shift(s, k * w.units);
  function apply(r, mode = unit, n = span) {
    if (
      !r.from ||
      !r.to ||
      r.from > r.to ||
      r.from < "1900-01-01" ||
      r.to > "9998-12-31"
    )
      return E("Choose a valid date range.");
    U(mode);
    N(n);
    E("");
    D(r);
    B(r);
    O(0);
    X(0);
    onChange(r);
  }
  function choose(t, n) {
    if (t === "custom") {
      U(t);
      D(range);
      B(range);
      X(0);
      O(0);
      return;
    }
    U(t);
    N(n);
    if (!Number.isInteger(+n) || +n < 1 || +n > 999)
      return E("Enter a whole span from 1 to 999.");
    apply(period(t, +n), t, n);
  }
  const [hint, h] = useState("");
  useEffect(() => {
    const key = (e) => h(e.ctrlKey ? (e.shiftKey ? "−" : "+") : "");
    const clear = () => h("");
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", clear);
    };
  }, []);
  function step5(e, d) {
    if (!e.ctrlKey) return move(offset + d);
    let a = extended + (e.shiftKey ? -1 : 1);
    if (a < 0) return E("Cannot shrink past the original period.");
    move(offset + (d > 0 ? (e.shiftKey ? -1 : 1) : 0), a);
  }
  useEffect(() => {
    function arrows(e) {
      if (
        !e.ctrlKey ||
        e.defaultPrevented ||
        !["ArrowLeft", "ArrowRight"].includes(e.key) ||
        e.target.closest?.("input,textarea,select,[contenteditable]") ||
        document.querySelector("[aria-modal=true]")
      )
        return;
      e.preventDefault();
      step5(e, e.key === "ArrowRight" ? 1 : -1);
    }
    window.addEventListener("keydown", arrows);
    return () => window.removeEventListener("keydown", arrows);
  });
  function move(o, x = extended) {
    const r = {
      from: delta(base.from, o - x),
      to: shift(delta(shift(base.to, 1), o), -1),
    };
    if (r.from < "1900-01-01" || r.to > "9998-12-31" || r.from > r.to)
      return E("Outside the supported dates.");
    E("");
    O(o);
    X(x);
    D(r);
    onChange(r);
  }
  useEffect(() => {
    if (
      range.from !== delta(base.from, offset - extended) ||
      range.to !== shift(delta(shift(base.to, 1), offset), -1)
    ) {
      B(range);
      D(range);
      O(0);
      X(0);
      U(
        range.from === period("month", 1).from &&
          range.to === period("month", 1).to
          ? "month"
          : "custom",
      );
      N("1");
    }
  }, [range.from, range.to]);
  return (
    <div className="period-picker">
      <div className="pick-period">
        {["day", "week", "month", "year"].map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={unit === k}
            onClick={() => choose(k, unit === "custom" ? "1" : span)}
          >
            {k}
          </button>
        ))}
      </div>
      <label title="Number of periods">
        <input
          type="number"
          aria-label="Period span"
          min="1"
          max="999"
          value={unit === "custom" ? size : span}
          onChange={(e) => choose(type, e.target.value)}
        />
      </label>
      <div
        className="period-track"
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
          e.preventDefault();
          const step = e.key === "ArrowRight" ? 1 : -1;
          step5(e, step);
        }}
      >
        <button
          type="button"
          title="Previous span · Ctrl to expand this edge · Ctrl+Shift to shrink"
          onClick={(e) => step5(e, -1)}
        >
          {hint}
          <svg width="16" height="16" viewBox="0 0 24 24">
            <path
              d="M15 5L8 12 15 19"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
        </button>
        {["from", "to"].map((k) => (
          <label key={k} className="date4">
            {range[k].slice(8)}.{range[k].slice(5, 7)}.{range[k].slice(2, 4)}
            <input
              aria-label={k === "from" ? "Start date" : "End date"}
              type="date"
              value={range[k]}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker();
                } catch {}
              }}
              onChange={(e) => {
                let v = e.target.value;
                if (v)
                  apply(
                    {
                      ...range,
                      [k]: v,
                      ...(k === "from" && v > range.to
                        ? { to: v }
                        : k === "to" && v < range.from
                          ? { from: v }
                          : {}),
                    },
                    "custom",
                  );
              }}
            />
          </label>
        ))}
        <button
          type="button"
          title="Next span · Ctrl to expand this edge · Ctrl+Shift to shrink"
          onClick={(e) => step5(e, 1)}
        >
          {hint}
          <svg width="16" height="16" viewBox="0 0 24 24">
            <path
              d="M9 5L16 12 9 19"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
        </button>
      </div>
      <small>{err}</small>
    </div>
  );
}
