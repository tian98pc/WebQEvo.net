/**
 * Cloudflare Pages Function — GET & DELETE /api/admin/bookings
 * Lista todas las reservas activas en BOOKINGS_KV y permite liberar horas.
 * Protegido por variable secreta ADMIN_TOKEN (Authorization: Bearer <token>).
 */

const TIMEZONE = "America/Santiago";
const TTL_SECONDS = 60 * 60 * 24 * 180;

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

function getSantiagoToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

async function listAllKeys(kv, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor, limit: 1000 });
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const authError = checkAuth(request, env);
  if (authError) return authError;

  const kv = env.BOOKINGS_KV;
  const bookingKeys = await listAllKeys(kv, "booking:");

  const rawRecords = await Promise.all(
    bookingKeys.map(async (k) => {
      const val = await kv.get(k.name);
      if (!val) return null;
      try {
        return JSON.parse(val);
      } catch {
        return null;
      }
    })
  );

  const bookings = rawRecords
    .filter((rec) => rec && rec.date && rec.time)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

  return jsonResponse({
    ok: true,
    today: getSantiagoToday(),
    timezone: TIMEZONE,
    bookings
  });
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  const authError = checkAuth(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, message: "JSON inválido." }, 400);
  }

  const date = String(body.date || "").trim();
  const time = String(body.time || "").trim();
  const id = String(body.id || "").trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:00$/.test(time)) {
    return jsonResponse({ ok: false, message: "Indica date (YYYY-MM-DD) y time (HH:00)." }, 400);
  }

  const kv = env.BOOKINGS_KV;
  const dayKey = `day:${date}`;
  const rawDay = await kv.get(dayKey);
  let bookingIdToDelete = id;

  if (rawDay) {
    try {
      const dayData = JSON.parse(rawDay);
      if (dayData && dayData[time]) {
        if (!bookingIdToDelete && dayData[time].id) {
          bookingIdToDelete = dayData[time].id;
        }
        delete dayData[time];
        if (Object.keys(dayData).length === 0) {
          await kv.delete(dayKey);
        } else {
          await kv.put(dayKey, JSON.stringify(dayData), { expirationTtl: TTL_SECONDS });
        }
      }
    } catch {
      // If corrupted, clean up key
      await kv.delete(dayKey);
    }
  }

  if (bookingIdToDelete) {
    await kv.delete(`booking:${bookingIdToDelete}`);
  }

  return jsonResponse({
    ok: true,
    released: true,
    date,
    time,
    id: bookingIdToDelete || null
  });
}
