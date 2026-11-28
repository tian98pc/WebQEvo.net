/**
 * Cloudflare Pages Function — GET /api/availability
 * Devuelve horarios activos (desde config:schedule en KV o por defecto),
 * días bloqueados y horas ya reservadas para un mes (YYYY-MM) o fecha (YYYY-MM-DD).
 * Requiere KV Namespace vinculado como: BOOKINGS_KV
 */

const TIMEZONE = "America/Santiago";
const DEFAULT_SCHEDULE = {
  "0": [],
  "1": [],
  "2": [],
  "3": [],
  "4": [],
  "5": ["15:00", "16:00", "17:00", "18:00"], // Viernes 15:00 a 19:00
  "6": ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"] // Sábado 09:00 a 19:00
};

function getDayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function getSantiagoNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour),
    minute: Number(map.minute)
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0"
    }
  });
}

async function loadScheduleConfig(kv) {
  if (!kv) {
    return { days: DEFAULT_SCHEDULE, blockedDates: [] };
  }
  try {
    const raw = await kv.get("config:schedule");
    if (!raw) return { days: DEFAULT_SCHEDULE, blockedDates: [] };
    const parsed = JSON.parse(raw);
    const days = { ...DEFAULT_SCHEDULE };
    if (parsed && parsed.days && typeof parsed.days === "object") {
      for (const k of ["0", "1", "2", "3", "4", "5", "6"]) {
        if (Array.isArray(parsed.days[k])) {
          days[k] = parsed.days[k];
        }
      }
    }
    const blockedDates = Array.isArray(parsed?.blockedDates)
      ? parsed.blockedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
      : [];
    return { days, blockedDates };
  } catch {
    return { days: DEFAULT_SCHEDULE, blockedDates: [] };
  }
}

function getTargetDatesForMonth(monthStr, scheduleDays) {
  const [y, m] = monthStr.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dow = String(getDayOfWeek(dateStr));
    if (Array.isArray(scheduleDays[dow]) && scheduleDays[dow].length > 0) {
      dates.push(dateStr);
    }
  }
  return dates;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const now = getSantiagoNow();
  const dateParam = url.searchParams.get("date");
  const monthParam = url.searchParams.get("month") || now.date.slice(0, 7);

  if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    return jsonResponse({ ok: false, message: "Formato de fecha inválido (use YYYY-MM-DD)." }, 400);
  }
  if (!dateParam && !/^\d{4}-\d{2}$/.test(monthParam)) {
    return jsonResponse({ ok: false, message: "Formato de mes inválido (use YYYY-MM)." }, 400);
  }

  const kv = env && env.BOOKINGS_KV ? env.BOOKINGS_KV : null;
  const { days: scheduleDays, blockedDates } = await loadScheduleConfig(kv);

  if (!kv) {
    return jsonResponse({
      ok: true,
      mode: "kv-unconfigured",
      timezone: TIMEZONE,
      now,
      schedule: scheduleDays,
      blockedDates,
      booked: {}
    });
  }

  const targetDates = dateParam ? [dateParam] : getTargetDatesForMonth(monthParam, scheduleDays);

  const booked = {};
  const entries = await Promise.all(
    targetDates.map(async (dateStr) => {
      const raw = await kv.get(`day:${dateStr}`);
      return [dateStr, raw ? JSON.parse(raw) : null];
    })
  );

  for (const [dateStr, dayMap] of entries) {
    if (dayMap && typeof dayMap === "object") {
      const slots = Object.keys(dayMap).sort();
      if (slots.length > 0) {
        booked[dateStr] = slots;
      }
    }
  }

  return jsonResponse({
    ok: true,
    mode: "kv",
    timezone: TIMEZONE,
    now,
    schedule: scheduleDays,
    blockedDates,
    booked
  });
}
