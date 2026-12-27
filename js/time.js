// Time zone math using the browser's IANA database (handles daylight saving time)
const fmtCache = new Map();
function fmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
    fmtCache.set(tz, f);
  }
  return f;
}

// Local wall-clock parts of instant ms in tz
export function parts(ms, tz) {
  const o = {};
  for (const p of fmt(tz).formatToParts(ms)) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: o.weekday };
}

// UTC offset of tz at instant ms, in minutes
export function offset(ms, tz) {
  const p = parts(ms, tz);
  const asUTC = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  return Math.round((asUTC - Math.floor(ms / 60000) * 60000) / 60000);
}

// Instant (ms) of local wall time y-mo-d h:mi in tz
export function zonedToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ms = guess - offset(guess, tz) * 60000;
  ms = guess - offset(ms, tz) * 60000; // second pass settles DST edges
  return ms;
}

export function offsetLabel(min) {
  const s = min < 0 ? '−' : '+', a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return 'UTC' + s + h + (m ? ':' + String(m).padStart(2, '0') : '');
}

export const pad = n => String(n).padStart(2, '0');
