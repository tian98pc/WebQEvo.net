/**
 * Cloudflare Pages Function — POST /api/book & DELETE /api/book
 * Valida contra el horario dinámico (config:schedule en KV o por defecto)
 * y reserva/bloquea un bloque horario en Cloudflare KV (BOOKINGS_KV).
 */

const TIMEZONE = "America/Santiago";
const SUMUP_URL = "https://pay.sumup.com/b2c/QP0XE4X3";
const MAX_DAYS_AHEAD = 60;
const TTL_SECONDS = 60 * 60 * 24 * 180; // 180 días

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

function diffDays(fromDateStr, toDateStr) {
  const [y1, m1, d1] = fromDateStr.split("-").map(Number);
  const [y2, m2, d2] = toDateStr.split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

function sanitizeText(value, maxLen = 200) {
  return String(value || "").trim().slice(0, maxLen);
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

function generateBookingId(dateStr, timeStr) {
  const compactDate = dateStr.replace(/-/g, "").slice(2);
  const compactTime = timeStr.replace(":", "");
  const rand = crypto.randomUUID().slice(0, 4).toUpperCase();
  return `QE-${compactDate}-${compactTime}-${rand}`;
}

function constantTimeEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

async function loadScheduleConfig(kv) {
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
      ? parsed.blockedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      : [];
    return { days, blockedDates };
  } catch {
    return { days: DEFAULT_SCHEDULE, blockedDates: [] };
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env || !env.BOOKINGS_KV) {
    return jsonResponse(
      {
        ok: false,
        code: "KV_NOT_CONFIGURED",
        message: "El almacenamiento de reservas (BOOKINGS_KV) aún no está vinculado en Cloudflare Pages."
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, message: "Solicitud JSON inválida." }, 400);
  }

  if (body.botcheck) {
    return jsonResponse({ ok: false, message: "Solicitud rechazada." }, 400);
  }

  const date = sanitizeText(body.date, 10);
  const time = sanitizeText(body.time, 5);
  const nombre = sanitizeText(body.nombre, 120);
  const email = sanitizeText(body.email, 160);
  const telefono = sanitizeText(body.telefono, 40);
  const modalidad = sanitizeText(body.modalidad, 40) || "A domicilio";
  const servicio = sanitizeText(body.servicio, 120) || "Visita técnica / diagnóstico";
  const direccion = sanitizeText(body.direccion, 220);
  const notas = sanitizeText(body.notas, 800);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:00$/.test(time)) {
    return jsonResponse({ ok: false, message: "Fecha u hora con formato inválido." }, 400);
  }

  if (!nombre || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !telefono) {
    return jsonResponse(
      { ok: false, message: "Completa nombre, correo válido y teléfono/WhatsApp para reservar." },
      400
    );
  }

  const { days: scheduleDays, blockedDates } = await loadScheduleConfig(env.BOOKINGS_KV);
  if (blockedDates.includes(date)) {
    return jsonResponse(
      { ok: false, message: "Esa fecha no se encuentra disponible para visitas técnicas." },
      400
    );
  }

  const dow = String(getDayOfWeek(date));
  const allowedSlots = scheduleDays[dow];
  if (!Array.isArray(allowedSlots) || !allowedSlots.includes(time)) {
    return jsonResponse(
      { ok: false, message: "Horario fuera de atención disponible. Elige un bloque habilitado en el calendario." },
      400
    );
  }

  const now = getSantiagoNow();
  const deltaDays = diffDays(now.date, date);
  if (deltaDays < 0 || deltaDays > MAX_DAYS_AHEAD) {
    return jsonResponse(
      { ok: false, message: "Selecciona una fecha entre hoy y los próximos 60 días." },
      400
    );
  }

  const slotHour = Number(time.slice(0, 2));
  if (deltaDays === 0 && slotHour <= now.hour) {
    return jsonResponse(
      { ok: false, message: "Ese bloque horario ya pasó. Elige una hora posterior." },
      400
    );
  }

  const dayKey = `day:${date}`;
  const rawDay = await env.BOOKINGS_KV.get(dayKey);
  const dayData = rawDay ? JSON.parse(rawDay) : {};

  if (dayData[time]) {
    return jsonResponse(
      {
        ok: false,
        code: "SLOT_TAKEN",
        message: "Esa hora ya fue reservada por otro cliente. Por favor elige otro bloque disponible."
      },
      409
    );
  }

  const bookingId = generateBookingId(date, time);
  const createdAt = new Date().toISOString();

  dayData[time] = {
    id: bookingId,
    createdAt
  };

  const bookingRecord = {
    id: bookingId,
    date,
    time,
    nombre,
    email,
    telefono,
    modalidad,
    servicio,
    direccion,
    notas,
    createdAt
  };

  await Promise.all([
    env.BOOKINGS_KV.put(dayKey, JSON.stringify(dayData), { expirationTtl: TTL_SECONDS }),
    env.BOOKINGS_KV.put(`booking:${bookingId}`, JSON.stringify(bookingRecord), {
      expirationTtl: TTL_SECONDS
    })
  ]);

  return jsonResponse(
    {
      ok: true,
      bookingId,
      date,
      time,
      sumupUrl: SUMUP_URL
    },
    201
  );
}

/**
 * Permite liberar una hora si un cliente cancela.
 * Requiere configurar variable secreta ADMIN_TOKEN en Cloudflare Pages.
 */
export async function onRequestDelete(context) {
  const { request, env } = context;

  if (!env || !env.BOOKINGS_KV || !env.ADMIN_TOKEN) {
    return jsonResponse({ ok: false, message: "Operación no habilitada (falta ADMIN_TOKEN)." }, 403);
  }

  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!constantTimeEquals(token, env.ADMIN_TOKEN)) {
    return jsonResponse({ ok: false, message: "No autorizado." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, message: "JSON inválido." }, 400);
  }

  const date = sanitizeText(body.date, 10);
  const time = sanitizeText(body.time, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:00$/.test(time)) {
    return jsonResponse({ ok: false, message: "Indica date (YYYY-MM-DD) y time (HH:00)." }, 400);
  }

  const dayKey = `day:${date}`;
  const rawDay = await env.BOOKINGS_KV.get(dayKey);
  if (!rawDay) {
    return jsonResponse({ ok: true, released: false, message: "No había reservas en esa fecha." });
  }

  const dayData = JSON.parse(rawDay);
  const existing = dayData[time];
  if (!existing) {
    return jsonResponse({ ok: true, released: false, message: "Ese bloque ya estaba libre." });
  }

  delete dayData[time];
  if (Object.keys(dayData).length === 0) {
    await env.BOOKINGS_KV.delete(dayKey);
  } else {
    await env.BOOKINGS_KV.put(dayKey, JSON.stringify(dayData), { expirationTtl: TTL_SECONDS });
  }

  if (existing.id) {
    await env.BOOKINGS_KV.delete(`booking:${existing.id}`);
  }

  return jsonResponse({ ok: true, released: true, date, time });
}
