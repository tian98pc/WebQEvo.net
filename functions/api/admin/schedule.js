/**
 * Cloudflare Pages Function — GET & PUT /api/admin/schedule
 * Lee y actualiza el horario semanal y fechas bloqueadas en BOOKINGS_KV (config:schedule).
 * Protegido por variable secreta ADMIN_TOKEN (Authorization: Bearer <token>).
 */

const VALID_HOURS = [
  "07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00",
  "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"
];

const DEFAULT_SCHEDULE = {
  "0": [],
  "1": [],
  "2": [],
  "3": [],
  "4": [],
  "5": ["15:00", "16:00", "17:00", "18:00"], // Viernes 15:00 a 19:00
  "6": ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"] // Sábado 09:00 a 19:00
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0"
    }
  });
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

function checkAuth(request, env) {
  if (!env || !env.BOOKINGS_KV) {
    return jsonResponse(
      { ok: false, code: "KV_NOT_CONFIGURED", message: "BOOKINGS_KV no está vinculado en Cloudflare Pages." },
      503
    );
  }
  if (!env.ADMIN_TOKEN) {
    return jsonResponse(
      {
        ok: false,
        code: "ADMIN_NOT_CONFIGURED",
        message: "Falta configurar la variable secreta ADMIN_TOKEN en Cloudflare Pages → Configuración → Variables y secretos."
      },
      403
    );
  }
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || !constantTimeEquals(token, env.ADMIN_TOKEN)) {
    return jsonResponse({ ok: false, code: "UNAUTHORIZED", message: "Clave de administrador incorrecta." }, 401);
  }
  return null;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const authError = checkAuth(request, env);
  if (authError) return authError;

  const raw = await env.BOOKINGS_KV.get("config:schedule");
  if (!raw) {
    return jsonResponse({
      ok: true,
      isDefault: true,
      days: DEFAULT_SCHEDULE,
      blockedDates: []
    });
  }

  try {
    const parsed = JSON.parse(raw);
    const days = { ...DEFAULT_SCHEDULE };
    if (parsed && parsed.days && typeof parsed.days === "object") {
      for (const k of ["0", "1", "2", "3", "4", "5", "6"]) {
        if (Array.isArray(parsed.days[k])) {
          days[k] = parsed.days[k].filter((h) => VALID_HOURS.includes(h)).sort();
        }
      }
    }
    const blockedDates = Array.isArray(parsed?.blockedDates)
      ? Array.from(new Set(parsed.blockedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort()
      : [];
    return jsonResponse({
      ok: true,
      isDefault: false,
      days,
      blockedDates,
      updatedAt: parsed.updatedAt || null
    });
  } catch {
    return jsonResponse({
      ok: true,
      isDefault: true,
      days: DEFAULT_SCHEDULE,
      blockedDates: []
    });
  }
}

export async function onRequestPut(context) {
  const { request, env } = context;
  const authError = checkAuth(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, message: "JSON inválido." }, 400);
  }

  if (!body || typeof body.days !== "object" || body.days === null) {
    return jsonResponse({ ok: false, message: "Debes enviar un objeto 'days' con los horarios semanales." }, 400);
  }

  const sanitizedDays = {};
  for (const k of ["0", "1", "2", "3", "4", "5", "6"]) {
    const rawList = Array.isArray(body.days[k]) ? body.days[k] : [];
    sanitizedDays[k] = Array.from(new Set(rawList.filter((h) => VALID_HOURS.includes(h)))).sort();
  }

  const rawBlocked = Array.isArray(body.blockedDates) ? body.blockedDates : [];
  const blockedDates = Array.from(
    new Set(rawBlocked.map((d) => String(d).trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
  ).sort();

  const record = {
    days: sanitizedDays,
    blockedDates,
    updatedAt: new Date().toISOString()
  };

  await env.BOOKINGS_KV.put("config:schedule", JSON.stringify(record));

  return jsonResponse({
    ok: true,
    days: sanitizedDays,
    blockedDates,
    updatedAt: record.updatedAt
  });
}
