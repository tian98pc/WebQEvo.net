/**
 * Quantum Evolution SpA — Panel Privado de Reservas y Horarios (admin.html)
 * Se conecta a /api/admin/bookings y /api/admin/schedule usando ADMIN_TOKEN.
 * En vista previa local (sin runtime Cloudflare Workers) usa modo demo con localStorage.
 */

const SESSION_TOKEN_KEY = "qe_admin_token_session";
const LOCAL_DEMO_STORAGE_KEY = "qe_demo_bookings_v1";
const LOCAL_DEMO_RECORDS_KEY = "qe_demo_booking_records_v1";
const LOCAL_DEMO_SCHEDULE_KEY = "qe_demo_schedule_v1";

const ALL_HOURS = [
  "08:00", "09:00", "10:00", "11:00", "12:00", "13:00",
  "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"
];

const DAY_META = [
  { key: "1", name: "Lunes", short: "Lun" },
  { key: "2", name: "Martes", short: "Mar" },
  { key: "3", name: "Miércoles", short: "Mié" },
  { key: "4", name: "Jueves", short: "Jue" },
  { key: "5", name: "Viernes", short: "Vie" },
  { key: "6", name: "Sábado", short: "Sáb" },
  { key: "0", name: "Domingo", short: "Dom" }
];

const DEFAULT_SCHEDULE = {
  "0": [],
  "1": [],
  "2": [],
  "3": [],
  "4": [],
  "5": ["15:00", "16:00", "17:00", "18:00"],
  "6": ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"]
};

const state = {
  token: "",
  demoMode: false,
  today: getSantiagoToday(),
  bookings: [],
  filter: "upcoming",
  schedule: cloneSchedule(DEFAULT_SCHEDULE),
  blockedDates: []
};

function cloneSchedule(src) {
  const out = {};
  for (const k of ["0", "1", "2", "3", "4", "5", "6"]) {
    out[k] = Array.isArray(src[k]) ? [...src[k]].sort() : [];
  }
  return out;
}

function getSantiagoToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function formatLongDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const formatted = new Intl.DateTimeFormat("es-CL", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatSlotRange(timeStr) {
  const start = Number(timeStr.slice(0, 2));
  return `${timeStr} – ${String(start + 1).padStart(2, "0")}:00`;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanPhoneForWhatsApp(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("56")) return digits;
  if (digits.length === 9 && digits.startsWith("9")) return `56${digits}`;
  return digits;
}

function showStatus(el, type, html) {
  if (!el) return;
  el.className = `form-status is-visible form-status--${type}`;
  el.innerHTML = html;
}

function clearStatus(el) {
  if (!el) return;
  el.className = "form-status";
  el.innerHTML = "";
}

/* ==========================================================================
   Capa API (Cloudflare Pages Functions + fallback demo en localhost)
   ========================================================================== */
async function apiFetch(path, options = {}) {
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
    ...(options.headers || {})
  };

  const response = await fetch(path, { ...options, headers });
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    const err = new Error("API_UNAVAILABLE");
    err.code = "API_UNAVAILABLE";
    throw err;
  }
  const data = await response.json();
  if (!response.ok || !data.ok) {
    const err = new Error(data.message || "Error en el servidor");
    err.code = data.code || "HTTP_ERROR";
    err.status = response.status;
    throw err;
  }
  return data;
}

function loadDemoData() {
  state.demoMode = true;
  state.today = getSantiagoToday();
  try {
    const records = JSON.parse(localStorage.getItem(LOCAL_DEMO_RECORDS_KEY) || "[]");
    state.bookings = Array.isArray(records)
      ? records.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      : [];
  } catch {
    state.bookings = [];
  }

  try {
    const savedSchedule = JSON.parse(localStorage.getItem(LOCAL_DEMO_SCHEDULE_KEY) || "null");
    if (savedSchedule && savedSchedule.days) {
      state.schedule = cloneSchedule(savedSchedule.days);
      state.blockedDates = Array.isArray(savedSchedule.blockedDates) ? [...savedSchedule.blockedDates].sort() : [];
    } else {
      state.schedule = cloneSchedule(DEFAULT_SCHEDULE);
      state.blockedDates = [];
    }
  } catch {
    state.schedule = cloneSchedule(DEFAULT_SCHEDULE);
    state.blockedDates = [];
  }
}

function deleteDemoBooking(booking) {
  state.bookings = state.bookings.filter((b) => !(b.date === booking.date && b.time === booking.time));
  try {
    localStorage.setItem(LOCAL_DEMO_RECORDS_KEY, JSON.stringify(state.bookings));
    const map = JSON.parse(localStorage.getItem(LOCAL_DEMO_STORAGE_KEY) || "{}");
    if (Array.isArray(map[booking.date])) {
      map[booking.date] = map[booking.date].filter((t) => t !== booking.time);
      if (map[booking.date].length === 0) delete map[booking.date];
      localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage error
  }
}

function saveDemoSchedule() {
  try {
    localStorage.setItem(
      LOCAL_DEMO_SCHEDULE_KEY,
      JSON.stringify({
        days: state.schedule,
        blockedDates: state.blockedDates,
        updatedAt: new Date().toISOString()
      })
    );
  } catch {
    // Ignore storage error
  }
}

/* ==========================================================================
   Inicialización y Autenticación
   ========================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  const loginSection = document.getElementById("admin-login-section");
  const dashboardSection = document.getElementById("admin-dashboard-section");
  const loginForm = document.getElementById("admin-login-form");
  const tokenInput = document.getElementById("admin-token-input");
  const toggleTokenBtn = document.getElementById("toggle-token-visibility");
  const loginSubmitBtn = document.getElementById("admin-login-submit");
  const loginStatus = document.getElementById("admin-login-status");
  const logoutBtn = document.getElementById("admin-logout-btn");
  const refreshBtn = document.getElementById("admin-refresh-btn");

  toggleTokenBtn.addEventListener("click", () => {
    const isPass = tokenInput.type === "password";
    tokenInput.type = isPass ? "text" : "password";
    const icon = toggleTokenBtn.querySelector("i");
    if (icon) {
      icon.classList.toggle("fa-eye", !isPass);
      icon.classList.toggle("fa-eye-slash", isPass);
    }
  });

  const showDashboard = () => {
    loginSection.hidden = true;
    dashboardSection.hidden = false;
    logoutBtn.hidden = false;
    const badge = document.getElementById("admin-mode-badge");
    if (badge) {
      badge.textContent = state.demoMode
        ? "Modo vista previa local (localStorage)"
        : "Conectado a Cloudflare KV · Tiempo real";
    }
  };

  const showLogin = () => {
    state.token = "";
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    dashboardSection.hidden = true;
    logoutBtn.hidden = true;
    loginSection.hidden = false;
    tokenInput.value = "";
  };

  logoutBtn.addEventListener("click", showLogin);

  const loadAllDashboardData = async () => {
    try {
      const [bookingsRes, scheduleRes] = await Promise.all([
        apiFetch("/api/admin/bookings"),
        apiFetch("/api/admin/schedule")
      ]);
      state.demoMode = false;
      state.today = bookingsRes.today || getSantiagoToday();
      state.bookings = bookingsRes.bookings || [];
      state.schedule = cloneSchedule(scheduleRes.days || DEFAULT_SCHEDULE);
      state.blockedDates = Array.isArray(scheduleRes.blockedDates) ? [...scheduleRes.blockedDates].sort() : [];
    } catch (err) {
      if (err.code === "API_UNAVAILABLE") {
        loadDemoData();
      } else {
        throw err;
      }
    }

    renderStats();
    renderBookings();
    renderScheduleEditor();
    renderBlockedDates();
  };

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearStatus(loginStatus);

    const token = tokenInput.value.trim();
    if (!token) {
      showStatus(loginStatus, "warn", "Ingresa tu clave de administrador.");
      return;
    }

    const originalLabel = loginSubmitBtn.innerHTML;
    loginSubmitBtn.disabled = true;
    loginSubmitBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Verificando...';

    try {
      state.token = token;
      await loadAllDashboardData();
      sessionStorage.setItem(SESSION_TOKEN_KEY, token);
      showDashboard();
    } catch (err) {
      state.token = "";
      showStatus(loginStatus, "warn", `<strong>No se pudo ingresar:</strong> ${escapeHtml(err.message)}`);
    } finally {
      loginSubmitBtn.disabled = false;
      loginSubmitBtn.innerHTML = originalLabel;
    }
  });

  refreshBtn.addEventListener("click", async () => {
    const icon = refreshBtn.querySelector("i");
    if (icon) icon.classList.add("fa-spin");
    try {
      await loadAllDashboardData();
    } catch (err) {
      if (err.code === "UNAUTHORIZED") showLogin();
    } finally {
      if (icon) icon.classList.remove("fa-spin");
    }
  });

  initTabs();
  initFilters();
  initScheduleActions();

  // Restaurar sesión si ya ingresó en esta pestaña
  const savedToken = sessionStorage.getItem(SESSION_TOKEN_KEY);
  if (savedToken) {
    state.token = savedToken;
    loadAllDashboardData()
      .then(showDashboard)
      .catch(() => showLogin());
  }
});

/* ==========================================================================
   Tabs y Filtros
   ========================================================================== */
function initTabs() {
  const tabs = document.querySelectorAll(".admin-tab");
  const panelBookings = document.getElementById("panel-bookings");
  const panelSchedule = document.getElementById("panel-schedule");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      tabs.forEach((t) => {
        const active = t.dataset.tab === target;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", String(active));
      });
      panelBookings.hidden = target !== "bookings";
      panelSchedule.hidden = target !== "schedule";
    });
  });
}

function initFilters() {
  const pills = document.querySelectorAll(".filter-pill");
  pills.forEach((pill) => {
    pill.addEventListener("click", () => {
      state.filter = pill.dataset.filter;
      pills.forEach((p) => p.classList.toggle("is-active", p.dataset.filter === state.filter));
      renderBookings();
    });
  });
}

/* ==========================================================================
   Render: Estadísticas y Reservas
   ========================================================================== */
function renderStats() {
  const upcoming = state.bookings.filter((b) => b.date >= state.today).length;
  const todayCount = state.bookings.filter((b) => b.date === state.today).length;
  const activeDayNames = DAY_META.filter((d) => (state.schedule[d.key] || []).length > 0).map((d) => d.short);
  const futureBlocked = state.blockedDates.filter((d) => d >= state.today).length;

  document.getElementById("stat-upcoming").textContent = String(upcoming);
  document.getElementById("stat-today").textContent = String(todayCount);
  document.getElementById("stat-days").textContent = activeDayNames.length > 0 ? activeDayNames.join(", ") : "Ninguno";
  document.getElementById("stat-blocked").textContent = String(futureBlocked);
}

function renderBookings() {
  const listEl = document.getElementById("bookings-list");
  const countEl = document.getElementById("bookings-count-label");
  const statusEl = document.getElementById("admin-bookings-status");

  const filtered = state.bookings.filter((b) => {
    if (state.filter === "upcoming") return b.date >= state.today;
    if (state.filter === "past") return b.date < state.today;
    return true;
  });

  countEl.textContent = filtered.length === 1 ? "1 reserva" : `${filtered.length} reservas`;

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="admin-empty-card">
        <i class="fas fa-calendar-day" aria-hidden="true"></i>
        <h3>No hay reservas en esta vista</h3>
        <p>Cuando un cliente agende una visita técnica desde la web, aparecerá automáticamente aquí con todos sus datos.</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = "";
  filtered.forEach((booking) => {
    const isToday = booking.date === state.today;
    const isPast = booking.date < state.today;
    const statusLabel = isToday ? "Hoy" : isPast ? "Pasada" : "Próxima";
    const statusClass = isToday ? "is-today" : isPast ? "is-past" : "is-upcoming";

    const waPhone = cleanPhoneForWhatsApp(booking.telefono);
    const waText = encodeURIComponent(
      `Hola ${booking.nombre}, te escribimos de Quantum Evolution SpA por tu visita técnica del ${formatLongDate(booking.date)} a las ${booking.time} hrs (código ${booking.id}).`
    );

    const card = document.createElement("article");
    card.className = "admin-booking-card";
    card.innerHTML = `
      <div class="admin-booking-head">
        <div class="admin-booking-when">
          <span class="admin-status-pill ${statusClass}">${statusLabel}</span>
          <strong>${escapeHtml(formatLongDate(booking.date))}</strong>
          <span class="admin-time-chip"><i class="fas fa-clock" aria-hidden="true"></i> ${escapeHtml(formatSlotRange(booking.time))} hrs</span>
        </div>
        <span class="admin-code-chip">${escapeHtml(booking.id)}</span>
      </div>

      <div class="admin-booking-body">
        <div>
          <span class="admin-field-label">Cliente</span>
          <strong>${escapeHtml(booking.nombre)}</strong>
        </div>
        <div>
          <span class="admin-field-label">WhatsApp / Teléfono</span>
          <span>${escapeHtml(booking.telefono)}</span>
        </div>
        <div>
          <span class="admin-field-label">Correo</span>
          <a href="mailto:${escapeHtml(booking.email)}">${escapeHtml(booking.email)}</a>
        </div>
        <div>
          <span class="admin-field-label">Modalidad y Servicio</span>
          <span>${escapeHtml(booking.modalidad)} · ${escapeHtml(booking.servicio)}</span>
        </div>
        ${
          booking.notas
            ? `<div class="admin-booking-notes"><span class="admin-field-label">Dirección / Detalle</span><p>${escapeHtml(booking.notas)}</p></div>`
            : ""
        }
      </div>

      <div class="admin-booking-actions">
        ${
          waPhone
            ? `<a href="https://wa.me/${waPhone}?text=${waText}" target="_blank" rel="noopener noreferrer" class="btn btn--whatsapp btn--sm"><i class="fab fa-whatsapp" aria-hidden="true"></i> WhatsApp al cliente</a>`
            : ""
        }
        <button type="button" class="btn btn--danger-outline btn--sm js-release-btn">
          <i class="fas fa-trash-can" aria-hidden="true"></i> Liberar hora
        </button>
      </div>
    `;

    const releaseBtn = card.querySelector(".js-release-btn");
    releaseBtn.addEventListener("click", async () => {
      const confirmed = window.confirm(
        `¿Seguro que quieres liberar la hora del ${formatLongDate(booking.date)} a las ${booking.time} hrs (${booking.nombre})?\n\nEse bloque volverá a quedar disponible en la agenda pública.`
      );
      if (!confirmed) return;

      clearStatus(statusEl);
      releaseBtn.disabled = true;
      releaseBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Liberando...';

      try {
        if (state.demoMode) {
          deleteDemoBooking(booking);
        } else {
          await apiFetch("/api/admin/bookings", {
            method: "DELETE",
            body: JSON.stringify({ date: booking.date, time: booking.time, id: booking.id })
          });
          state.bookings = state.bookings.filter((b) => !(b.date === booking.date && b.time === booking.time));
        }

        renderStats();
        renderBookings();
        showStatus(
          statusEl,
          "success",
          `<strong>Hora liberada:</strong> ${escapeHtml(formatLongDate(booking.date))} a las ${escapeHtml(booking.time)} hrs ya está disponible nuevamente.`
        );
      } catch (err) {
        releaseBtn.disabled = false;
        releaseBtn.innerHTML = '<i class="fas fa-trash-can" aria-hidden="true"></i> Liberar hora';
        showStatus(statusEl, "warn", `<strong>Error al liberar:</strong> ${escapeHtml(err.message)}`);
      }
    });

    listEl.appendChild(card);
  });
}

/* ==========================================================================
   Render: Editor de Horarios Semanales y Fechas Bloqueadas
   ========================================================================== */
function renderScheduleEditor() {
  const container = document.getElementById("schedule-days-editor");
  container.innerHTML = "";

  DAY_META.forEach(({ key, name }) => {
    const activeHours = state.schedule[key] || [];
    const isEnabled = activeHours.length > 0;

    const row = document.createElement("div");
    row.className = `schedule-day-row ${isEnabled ? "is-enabled" : "is-closed"}`;

    const summaryText = isEnabled
      ? `${activeHours.length} ${activeHours.length === 1 ? "bloque" : "bloques"} (${activeHours[0]} – ${String(Number(activeHours[activeHours.length - 1].slice(0, 2)) + 1).padStart(2, "0")}:00)`
      : "Cerrado";

    row.innerHTML = `
      <div class="schedule-day-top">
        <label class="schedule-day-toggle">
          <input type="checkbox" ${isEnabled ? "checked" : ""}>
          <span>${name}</span>
        </label>
        <div class="schedule-day-right">
          <span class="schedule-day-summary">${summaryText}</span>
          ${
            isEnabled
              ? `<div class="schedule-presets">
                  <button type="button" class="preset-chip" data-preset="morning">9–13</button>
                  <button type="button" class="preset-chip" data-preset="afternoon">15–19</button>
                  <button type="button" class="preset-chip" data-preset="full">9–19</button>
                </div>`
              : ""
          }
        </div>
      </div>
      ${isEnabled ? '<div class="schedule-hours-grid"></div>' : ""}
    `;

    const checkbox = row.querySelector('input[type="checkbox"]');
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        state.schedule[key] = key === "5" ? ["15:00", "16:00", "17:00", "18:00"] : ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00", "17:00", "18:00"];
      } else {
        state.schedule[key] = [];
      }
      renderScheduleEditor();
      renderStats();
    });

    if (isEnabled) {
      row.querySelectorAll(".preset-chip").forEach((presetBtn) => {
        presetBtn.addEventListener("click", () => {
          const preset = presetBtn.dataset.preset;
          if (preset === "morning") state.schedule[key] = ["09:00", "10:00", "11:00", "12:00"];
          if (preset === "afternoon") state.schedule[key] = ["15:00", "16:00", "17:00", "18:00"];
          if (preset === "full") state.schedule[key] = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];
          renderScheduleEditor();
          renderStats();
        });
      });

      const hoursGrid = row.querySelector(".schedule-hours-grid");
      ALL_HOURS.forEach((hour) => {
        const selected = activeHours.includes(hour);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `hour-chip ${selected ? "is-on" : ""}`;
        btn.textContent = hour;
        btn.setAttribute("aria-pressed", String(selected));
        btn.addEventListener("click", () => {
          if (selected) {
            state.schedule[key] = activeHours.filter((h) => h !== hour);
          } else {
            state.schedule[key] = [...activeHours, hour].sort();
          }
          renderScheduleEditor();
          renderStats();
        });
        hoursGrid.appendChild(btn);
      });
    }

    container.appendChild(row);
  });
}

function renderBlockedDates() {
  const listEl = document.getElementById("blocked-dates-list");
  if (state.blockedDates.length === 0) {
    listEl.innerHTML = '<p class="blocked-empty">No hay fechas bloqueadas manualmente.</p>';
    return;
  }

  listEl.innerHTML = "";
  state.blockedDates.forEach((dateStr) => {
    const chip = document.createElement("span");
    chip.className = "blocked-date-chip";
    chip.innerHTML = `
      <span>${escapeHtml(formatLongDate(dateStr))}</span>
      <button type="button" aria-label="Quitar bloqueo del ${escapeHtml(dateStr)}">&times;</button>
    `;
    chip.querySelector("button").addEventListener("click", () => {
      state.blockedDates = state.blockedDates.filter((d) => d !== dateStr);
      renderBlockedDates();
      renderStats();
    });
    listEl.appendChild(chip);
  });
}

function initScheduleActions() {
  const dateInput = document.getElementById("blocked-date-input");
  const addBlockedBtn = document.getElementById("add-blocked-date-btn");
  const saveBtn = document.getElementById("save-schedule-btn");
  const resetBtn = document.getElementById("reset-schedule-btn");
  const statusEl = document.getElementById("admin-schedule-status");

  if (dateInput) {
    dateInput.min = getSantiagoToday();
  }

  addBlockedBtn.addEventListener("click", () => {
    const val = dateInput.value;
    if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
    if (!state.blockedDates.includes(val)) {
      state.blockedDates = [...state.blockedDates, val].sort();
      renderBlockedDates();
      renderStats();
    }
    dateInput.value = "";
  });

  resetBtn.addEventListener("click", () => {
    state.schedule = cloneSchedule(DEFAULT_SCHEDULE);
    state.blockedDates = [];
    renderScheduleEditor();
    renderBlockedDates();
    renderStats();
    showStatus(statusEl, "warn", 'Valores restaurados en pantalla. Haz clic en <strong>"Guardar horarios y bloqueos"</strong> para aplicarlos.');
  });

  saveBtn.addEventListener("click", async () => {
    clearStatus(statusEl);
    const original = saveBtn.innerHTML;
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Guardando...';

    try {
      if (state.demoMode) {
        saveDemoSchedule();
      } else {
        await apiFetch("/api/admin/schedule", {
          method: "PUT",
          body: JSON.stringify({
            days: state.schedule,
            blockedDates: state.blockedDates
          })
        });
      }
      showStatus(
        statusEl,
        "success",
        "<strong>¡Horarios guardados!</strong> Tu agenda pública en <code>contacto.html#reservar</code> ya refleja estos cambios."
      );
    } catch (err) {
      showStatus(statusEl, "warn", `<strong>No se pudieron guardar los horarios:</strong> ${escapeHtml(err.message)}`);
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = original;
    }
  });
}
