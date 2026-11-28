/**
 * Quantum Evolution SpA — Interacciones principales (2026)
 * - Menú responsive
 * - Calendario de visitas técnicas (Viernes 15:00–19:00 / Sábados 09:00–19:00)
 *   conectado a Cloudflare Pages Functions + KV (/api/availability y /api/book)
 *   con paso posterior de pago en SumUp
 * - Formulario de cotización vía Web3Forms + WhatsApp
 */
const WEB3FORMS_ACCESS_KEY = "5832e4d3-074f-4f58-aea2-1ae0ddf36629";
const WHATSAPP_NUMBER = "56228121175";
const CONTACT_EMAIL = "info@quantumevo.net";
const SUMUP_PAYMENT_URL = "https://pay.sumup.com/b2c/QP0XE4X3";

const BOOKING_TIMEZONE = "America/Santiago";
const BOOKING_MAX_DAYS = 60;
const DEFAULT_BOOKING_SCHEDULE = {
  "0": [],
  "1": [],
  "2": [],
  "3": [],
  "4": [],
  "5": ["15:00", "16:00", "17:00", "18:00"], // Viernes 15:00 a 19:00
  "6": ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"] // Sábado 09:00 a 19:00
};

const LOCAL_DEMO_STORAGE_KEY = "qe_demo_bookings_v1";
const LOCAL_DEMO_RECORDS_KEY = "qe_demo_booking_records_v1";
const LOCAL_DEMO_SCHEDULE_KEY = "qe_demo_schedule_v1";

document.addEventListener("DOMContentLoaded", () => {
  initMobileMenu();
  initServicePreselect();
  initQuoteForm();
  initBookingCalendar();
});

function initMobileMenu() {
  const menuToggle = document.querySelector(".menu-toggle");
  const mainNav = document.querySelector(".main-nav");
  if (!menuToggle || !mainNav) return;

  const setOpen = (isOpen) => {
    mainNav.classList.toggle("open", isOpen);
    menuToggle.setAttribute("aria-expanded", String(isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Cerrar menú" : "Abrir menú");
    const icon = menuToggle.querySelector("i");
    if (icon) {
      icon.classList.toggle("fa-bars", !isOpen);
      icon.classList.toggle("fa-xmark", isOpen);
    }
  };

  menuToggle.addEventListener("click", () => {
    setOpen(!mainNav.classList.contains("open"));
  });

  mainNav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setOpen(false));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && mainNav.classList.contains("open")) {
      setOpen(false);
      menuToggle.focus();
    }
  });
}

function initServicePreselect() {
  const serviceSelect = document.getElementById("servicio");
  if (!serviceSelect) return;

  const params = new URLSearchParams(window.location.search);
  const requested = params.get("servicio");
  if (!requested) return;

  const matchingOption = Array.from(serviceSelect.options).find(
    (opt) => opt.value.toLowerCase() === requested.toLowerCase()
  );
  if (matchingOption) {
    serviceSelect.value = matchingOption.value;
  }
}

/* ==========================================================================
   Utilidades de fechas (Hora de Santiago)
   ========================================================================== */
function getSantiagoNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BOOKING_TIMEZONE,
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
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute)
  };
}

function toDateStr(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getDayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function diffDays(fromDateStr, toDateStrVal) {
  const [y1, m1, d1] = fromDateStr.split("-").map(Number);
  const [y2, m2, d2] = toDateStrVal.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function formatLongSpanishDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const formatted = new Intl.DateTimeFormat("es-CL", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatMonthTitle(year, month) {
  const dt = new Date(Date.UTC(year, month - 1, 15, 12, 0, 0));
  const formatted = new Intl.DateTimeFormat("es-CL", {
    timeZone: "UTC",
    month: "long",
    year: "numeric"
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatSlotRange(timeStr) {
  const startHour = Number(timeStr.slice(0, 2));
  const endHour = String(startHour + 1).padStart(2, "0") + ":00";
  return `${timeStr} – ${endHour}`;
}

function readLocalDemoBookings() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_DEMO_STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeLocalDemoBooking(dateStr, timeStr, record) {
  const current = readLocalDemoBookings();
  const list = Array.isArray(current[dateStr]) ? current[dateStr] : [];
  if (!list.includes(timeStr)) {
    list.push(timeStr);
    current[dateStr] = list.sort();
    try {
      localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Ignore storage errors in private browsing
    }
  }
  if (record) {
    try {
      const records = JSON.parse(localStorage.getItem(LOCAL_DEMO_RECORDS_KEY) || "[]");
      records.push(record);
      localStorage.setItem(LOCAL_DEMO_RECORDS_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage errors
    }
  }
}

function readLocalDemoSchedule() {
  try {
    const raw = localStorage.getItem(LOCAL_DEMO_SCHEDULE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatScheduleSummaryHtml(scheduleDays) {
  const dayNames = {
    "1": "lunes",
    "2": "martes",
    "3": "miércoles",
    "4": "jueves",
    "5": "viernes",
    "6": "sábados",
    "0": "domingos"
  };
  const order = ["1", "2", "3", "4", "5", "6", "0"];
  const parts = [];
  for (const key of order) {
    const slots = Array.isArray(scheduleDays[key]) ? [...scheduleDays[key]].sort() : [];
    if (slots.length === 0) continue;
    const first = slots[0];
    const lastHour = Number(slots[slots.length - 1].slice(0, 2)) + 1;
    const end = `${String(lastHour).padStart(2, "0")}:00`;
    parts.push(`<strong>${dayNames[key]} de ${first} a ${end}</strong>`);
  }
  if (parts.length === 0) {
    return "Por el momento no hay horarios habilitados en la agenda. Escríbenos por WhatsApp o solicita una cotización.";
  }
  return `Atención en bloques de 1 hora: ${parts.join(" · ")}.`;
}

/* ==========================================================================
   Calendario de Visitas Técnicas + Bloqueo Cloudflare KV + Pago SumUp
   ========================================================================== */
function initBookingCalendar() {
  const calDaysEl = document.getElementById("cal-days");
  const monthLabelEl = document.getElementById("cal-month-label");
  const prevBtn = document.getElementById("cal-prev");
  const nextBtn = document.getElementById("cal-next");
  const slotsDateTitleEl = document.getElementById("slots-date-title");
  const slotsCountBadgeEl = document.getElementById("slots-count-badge");
  const slotsGridEl = document.getElementById("slots-grid");
  const slotsSyncNoteEl = document.getElementById("slots-sync-note");

  const bookingFormView = document.getElementById("booking-form-view");
  const bookingPaymentView = document.getElementById("booking-payment-view");
  const bookingForm = document.getElementById("booking-form");
  const bookingDateInput = document.getElementById("booking-date");
  const bookingTimeInput = document.getElementById("booking-time");
  const selectedSlotBanner = document.getElementById("selected-slot-banner");
  const selectedSlotText = document.getElementById("selected-slot-text");
  const bookingSubmitBtn = document.getElementById("booking-submit-btn");
  const bookingStatusEl = document.getElementById("booking-status");
  const bookingResetBtn = document.getElementById("booking-reset-btn");

  if (!calDaysEl || !bookingForm) return;

  const santiagoNow = getSantiagoNow();
  const maxDateObj = new Date(Date.UTC(santiagoNow.year, santiagoNow.month - 1, santiagoNow.day + BOOKING_MAX_DAYS, 12, 0, 0));
  const maxYear = maxDateObj.getUTCFullYear();
  const maxMonth = maxDateObj.getUTCMonth() + 1;

  const state = {
    viewYear: santiagoNow.year,
    viewMonth: santiagoNow.month,
    selectedDate: null,
    selectedTime: null,
    bookedByDate: {},
    schedule: { ...DEFAULT_BOOKING_SCHEDULE },
    blockedDates: [],
    backendMode: "loading" // 'kv' | 'kv-unconfigured' | 'local-demo'
  };

  const scheduleSummaryEl = document.getElementById("booking-schedule-summary");

  const getSlotsForDow = (dow) => {
    const list = state.schedule[String(dow)] ?? state.schedule[dow];
    return Array.isArray(list) ? list : [];
  };

  const updateScheduleSummary = () => {
    if (scheduleSummaryEl) {
      scheduleSummaryEl.innerHTML = formatScheduleSummaryHtml(state.schedule);
    }
  };

  const setActiveStep = (stepNumber) => {
    document.querySelectorAll(".booking-step").forEach((el) => {
      const num = Number(el.dataset.step);
      el.classList.toggle("is-active", num === stepNumber);
      el.classList.toggle("is-done", num < stepNumber);
    });
  };

  const showBookingStatus = (type, html) => {
    if (!bookingStatusEl) return;
    bookingStatusEl.className = `form-status is-visible form-status--${type}`;
    bookingStatusEl.innerHTML = html;
  };

  const clearBookingStatus = () => {
    if (!bookingStatusEl) return;
    bookingStatusEl.className = "form-status";
    bookingStatusEl.innerHTML = "";
  };

  const getAvailableSlotsForDate = (dateStr) => {
    if (state.blockedDates.includes(dateStr)) return [];
    const dow = getDayOfWeek(dateStr);
    const baseSlots = getSlotsForDow(dow);
    if (!baseSlots || baseSlots.length === 0) return [];

    const delta = diffDays(santiagoNow.date, dateStr);
    if (delta < 0 || delta > BOOKING_MAX_DAYS) return [];

    const booked = state.bookedByDate[dateStr] || [];
    return baseSlots.map((time) => {
      const slotHour = Number(time.slice(0, 2));
      const isPastToday = delta === 0 && slotHour <= santiagoNow.hour;
      const isBooked = booked.includes(time);
      return {
        time,
        disabled: isPastToday || isBooked,
        reason: isBooked ? "Ocupado" : isPastToday ? "Pasado" : null
      };
    });
  };

  const countOpenSlots = (dateStr) =>
    getAvailableSlotsForDate(dateStr).filter((slot) => !slot.disabled).length;

  const fetchMonthAvailability = async (year, month) => {
    const monthStr = `${year}-${String(month).padStart(2, "0")}`;
    try {
      const response = await fetch(`/api/availability?month=${encodeURIComponent(monthStr)}`, {
        headers: { Accept: "application/json" }
      });

      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("application/json")) {
        throw new Error("API unavailable");
      }

      const data = await response.json();
      if (data && data.ok) {
        state.backendMode = data.mode === "kv" ? "kv" : "kv-unconfigured";
        if (data.schedule && typeof data.schedule === "object") {
          state.schedule = data.schedule;
        }
        if (Array.isArray(data.blockedDates)) {
          state.blockedDates = data.blockedDates;
        }
        Object.assign(state.bookedByDate, data.booked || {});
      }
    } catch {
      state.backendMode = "local-demo";
      const localSchedule = readLocalDemoSchedule();
      if (localSchedule && localSchedule.days) {
        state.schedule = localSchedule.days;
        state.blockedDates = Array.isArray(localSchedule.blockedDates) ? localSchedule.blockedDates : [];
      }
      const localDemo = readLocalDemoBookings();
      Object.assign(state.bookedByDate, localDemo);
    }

    updateScheduleSummary();
    updateSyncNote();
  };

  const updateSyncNote = () => {
    if (!slotsSyncNoteEl) return;
    if (state.backendMode === "kv") {
      slotsSyncNoteEl.innerHTML =
        '<i class="fas fa-circle-check" aria-hidden="true"></i> Disponibilidad sincronizada en tiempo real. Las horas reservadas se bloquean automáticamente.';
    } else if (state.backendMode === "kv-unconfigured") {
      slotsSyncNoteEl.innerHTML =
        '<i class="fas fa-circle-info" aria-hidden="true"></i> Pendiente vincular <code>BOOKINGS_KV</code> en Cloudflare Pages para activar el bloqueo automático.';
    } else {
      slotsSyncNoteEl.innerHTML =
        '<i class="fas fa-flask" aria-hidden="true"></i> Vista previa local: el bloqueo automático en tiempo real funciona al publicar en Cloudflare Pages + KV.';
    }
  };

  const updateSelectedBanner = () => {
    if (state.selectedDate && state.selectedTime) {
      bookingDateInput.value = state.selectedDate;
      bookingTimeInput.value = state.selectedTime;
      selectedSlotBanner.classList.add("is-ready");
      selectedSlotText.innerHTML = `<strong>${formatLongSpanishDate(state.selectedDate)}</strong> · ${formatSlotRange(state.selectedTime)} hrs`;
      bookingSubmitBtn.disabled = false;
      setActiveStep(2);
    } else if (state.selectedDate) {
      bookingDateInput.value = state.selectedDate;
      bookingTimeInput.value = "";
      selectedSlotBanner.classList.remove("is-ready");
      selectedSlotText.textContent = `${formatLongSpanishDate(state.selectedDate)} — ahora elige una hora disponible.`;
      bookingSubmitBtn.disabled = true;
      setActiveStep(1);
    } else {
      bookingDateInput.value = "";
      bookingTimeInput.value = "";
      selectedSlotBanner.classList.remove("is-ready");
      selectedSlotText.textContent = "Selecciona un día y horario en el calendario para continuar.";
      bookingSubmitBtn.disabled = true;
      setActiveStep(1);
    }
  };

  const renderSlots = () => {
    if (!state.selectedDate) {
      slotsDateTitleEl.textContent = "Selecciona un viernes o sábado";
      slotsCountBadgeEl.textContent = "";
      slotsGridEl.innerHTML = '<p class="slots-empty">Haz clic en un día habilitado del calendario para ver sus bloques disponibles.</p>';
      updateSelectedBanner();
      return;
    }

    const slots = getAvailableSlotsForDate(state.selectedDate);
    const openCount = slots.filter((s) => !s.disabled).length;
    slotsDateTitleEl.textContent = formatLongSpanishDate(state.selectedDate);
    slotsCountBadgeEl.textContent = openCount === 1 ? "1 hora libre" : `${openCount} horas libres`;

    if (slots.length === 0) {
      slotsGridEl.innerHTML = '<p class="slots-empty">No hay atención este día. Atendemos viernes (15:00–19:00) y sábados (09:00–19:00).</p>';
      state.selectedTime = null;
      updateSelectedBanner();
      return;
    }

    // Si la hora seleccionada dejó de estar libre, limpiarla
    if (state.selectedTime) {
      const stillOpen = slots.some((s) => s.time === state.selectedTime && !s.disabled);
      if (!stillOpen) state.selectedTime = null;
    }

    slotsGridEl.innerHTML = "";
    slots.forEach((slot) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "slot-btn";
      if (slot.disabled) {
        btn.disabled = true;
        btn.classList.add("is-taken");
        btn.innerHTML = `<span class="slot-time">${slot.time}</span><span class="slot-tag">${slot.reason}</span>`;
      } else {
        if (state.selectedTime === slot.time) {
          btn.classList.add("is-selected");
        }
        btn.innerHTML = `<span class="slot-time">${slot.time}</span><span class="slot-tag">Disponible</span>`;
        btn.addEventListener("click", () => {
          state.selectedTime = slot.time;
          clearBookingStatus();
          renderSlots();
        });
      }
      slotsGridEl.appendChild(btn);
    });

    updateSelectedBanner();
  };

  const renderCalendar = () => {
    monthLabelEl.textContent = formatMonthTitle(state.viewYear, state.viewMonth);

    const isMinMonth =
      state.viewYear < santiagoNow.year ||
      (state.viewYear === santiagoNow.year && state.viewMonth <= santiagoNow.month);
    const isMaxMonth =
      state.viewYear > maxYear ||
      (state.viewYear === maxYear && state.viewMonth >= maxMonth);
    prevBtn.disabled = isMinMonth;
    nextBtn.disabled = isMaxMonth;

    const firstDayDow = new Date(Date.UTC(state.viewYear, state.viewMonth - 1, 1, 12, 0, 0)).getUTCDay();
    const mondayOffset = (firstDayDow + 6) % 7; // 0 = lunes .. 6 = domingo
    const daysInMonth = new Date(Date.UTC(state.viewYear, state.viewMonth, 0, 12, 0, 0)).getUTCDate();

    calDaysEl.innerHTML = "";

    for (let i = 0; i < mondayOffset; i++) {
      const empty = document.createElement("span");
      empty.className = "cal-day cal-day--empty";
      empty.setAttribute("aria-hidden", "true");
      calDaysEl.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = toDateStr(state.viewYear, state.viewMonth, day);
      const dow = getDayOfWeek(dateStr);
      const isBlockedDate = state.blockedDates.includes(dateStr);
      const isScheduleDay = !isBlockedDate && getSlotsForDow(dow).length > 0;
      const delta = diffDays(santiagoNow.date, dateStr);
      const inRange = delta >= 0 && delta <= BOOKING_MAX_DAYS;
      const openSlots = isScheduleDay && inRange ? countOpenSlots(dateStr) : 0;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-day";
      btn.textContent = String(day);

      if (dateStr === santiagoNow.date) {
        btn.classList.add("is-today");
      }

      if (isScheduleDay && inRange) {
        if (openSlots > 0) {
          btn.classList.add("is-available");
          btn.setAttribute("aria-label", `${formatLongSpanishDate(dateStr)} — ${openSlots} horas disponibles`);
        } else {
          btn.classList.add("is-full");
          btn.disabled = true;
          btn.setAttribute("aria-label", `${formatLongSpanishDate(dateStr)} — sin cupos disponibles`);
        }
      } else {
        btn.disabled = true;
      }

      if (state.selectedDate === dateStr) {
        btn.classList.add("is-selected");
        btn.setAttribute("aria-pressed", "true");
      }

      if (!btn.disabled) {
        btn.addEventListener("click", () => {
          state.selectedDate = dateStr;
          state.selectedTime = null;
          clearBookingStatus();
          renderCalendar();
          renderSlots();
        });
      }

      calDaysEl.appendChild(btn);
    }
  };

  const selectFirstAvailableDate = () => {
    const daysInMonth = new Date(Date.UTC(state.viewYear, state.viewMonth, 0, 12, 0, 0)).getUTCDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = toDateStr(state.viewYear, state.viewMonth, day);
      if (countOpenSlots(dateStr) > 0) {
        state.selectedDate = dateStr;
        return true;
      }
    }
    return false;
  };

  prevBtn.addEventListener("click", async () => {
    if (prevBtn.disabled) return;
    state.viewMonth -= 1;
    if (state.viewMonth < 1) {
      state.viewMonth = 12;
      state.viewYear -= 1;
    }
    await fetchMonthAvailability(state.viewYear, state.viewMonth);
    renderCalendar();
  });

  nextBtn.addEventListener("click", async () => {
    if (nextBtn.disabled) return;
    state.viewMonth += 1;
    if (state.viewMonth > 12) {
      state.viewMonth = 1;
      state.viewYear += 1;
    }
    await fetchMonthAvailability(state.viewYear, state.viewMonth);
    renderCalendar();
  });

  const showPaymentStep = (booking) => {
    document.getElementById("summary-code").textContent = booking.bookingId;
    document.getElementById("summary-date").textContent = formatLongSpanishDate(booking.date);
    document.getElementById("summary-time").textContent = `${formatSlotRange(booking.time)} hrs`;
    document.getElementById("summary-modalidad").textContent = booking.modalidad;
    document.getElementById("summary-servicio").textContent = booking.servicio;

    const sumupLink = document.getElementById("sumup-pay-link");
    sumupLink.href = booking.sumupUrl || SUMUP_PAYMENT_URL;

    bookingFormView.hidden = true;
    bookingPaymentView.hidden = false;
    setActiveStep(3);
  };

  if (bookingResetBtn) {
    bookingResetBtn.addEventListener("click", () => {
      bookingForm.reset();
      state.selectedTime = null;
      bookingPaymentView.hidden = true;
      bookingFormView.hidden = false;
      clearBookingStatus();
      renderCalendar();
      renderSlots();
    });
  }

  bookingForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearBookingStatus();

    if (!state.selectedDate || !state.selectedTime) {
      showBookingStatus("warn", "Primero selecciona un día y un horario disponible en el calendario.");
      return;
    }

    if (!bookingForm.reportValidity()) return;

    const payload = {
      date: state.selectedDate,
      time: state.selectedTime,
      nombre: bookingForm.nombre.value.trim(),
      telefono: bookingForm.telefono.value.trim(),
      email: bookingForm.email.value.trim(),
      modalidad: bookingForm.modalidad.value,
      servicio: bookingForm.servicio.value,
      notas: bookingForm.notas.value.trim(),
      botcheck: bookingForm.botcheck.checked ? "1" : ""
    };

    const originalLabel = bookingSubmitBtn.innerHTML;
    bookingSubmitBtn.disabled = true;
    bookingSubmitBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Reservando hora...';

    try {
      let bookingResult = null;

      if (state.backendMode === "local-demo") {
        // Simulación local (sin runtime Cloudflare Workers)
        const existing = state.bookedByDate[payload.date] || [];
        if (existing.includes(payload.time)) {
          throw { code: "SLOT_TAKEN", message: "Esa hora ya fue reservada. Por favor elige otro bloque disponible." };
        }
        const demoId = `QE-${payload.date.replace(/-/g, "").slice(2)}-${payload.time.replace(":", "")}-DEMO`;
        writeLocalDemoBooking(payload.date, payload.time, {
          ...payload,
          id: demoId,
          createdAt: new Date().toISOString()
        });
        state.bookedByDate[payload.date] = [...existing, payload.time].sort();
        bookingResult = {
          ok: true,
          bookingId: demoId,
          date: payload.date,
          time: payload.time,
          sumupUrl: SUMUP_PAYMENT_URL
        };
      } else {
        const res = await fetch("/api/book", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw data;
        }
        const existing = state.bookedByDate[payload.date] || [];
        state.bookedByDate[payload.date] = Array.from(new Set([...existing, payload.time])).sort();
        bookingResult = data;
      }

      // Notificación automática por correo vía Web3Forms (en segundo plano, sin bloquear el paso al pago)
      if (state.backendMode !== "local-demo" && WEB3FORMS_ACCESS_KEY && !WEB3FORMS_ACCESS_KEY.startsWith("PEGAR_AQUI")) {
        const notifyData = new FormData();
        notifyData.set("access_key", WEB3FORMS_ACCESS_KEY);
        notifyData.set("subject", `Nueva visita técnica reservada — ${payload.date} ${payload.time} (${payload.nombre})`);
        notifyData.set("from_name", "Agenda Quantum Evolution SpA");
        notifyData.set("codigo_reserva", bookingResult.bookingId);
        notifyData.set("fecha", formatLongSpanishDate(payload.date));
        notifyData.set("horario", `${formatSlotRange(payload.time)} hrs`);
        notifyData.set("nombre", payload.nombre);
        notifyData.set("email", payload.email);
        notifyData.set("telefono", payload.telefono);
        notifyData.set("modalidad", payload.modalidad);
        notifyData.set("servicio", payload.servicio);
        notifyData.set("notas", payload.notas || "(Sin detalle adicional)");

        fetch("https://api.web3forms.com/submit", { method: "POST", body: notifyData }).catch(() => {});
      }

      renderCalendar();
      renderSlots();
      showPaymentStep({ ...payload, ...bookingResult });
    } catch (err) {
      if (err && err.code === "SLOT_TAKEN") {
        await fetchMonthAvailability(state.viewYear, state.viewMonth);
        state.selectedTime = null;
        renderCalendar();
        renderSlots();
        showBookingStatus("warn", `<strong>Hora no disponible:</strong> ${err.message}`);
      } else if (err && err.code === "KV_NOT_CONFIGURED") {
        showBookingStatus(
          "warn",
          "<strong>Falta activar BOOKINGS_KV en Cloudflare Pages.</strong> Vincula el KV Namespace en Settings → Functions → KV namespace bindings para activar el bloqueo automático."
        );
      } else {
        showBookingStatus(
          "warn",
          `<strong>No pudimos confirmar tu hora:</strong> ${(err && err.message) || "inténtalo nuevamente o escríbenos por WhatsApp."}`
        );
      }
    } finally {
      bookingSubmitBtn.innerHTML = originalLabel;
      bookingSubmitBtn.disabled = !(state.selectedDate && state.selectedTime);
    }
  });

  // Inicialización: cargar mes actual (y si no quedan viernes/sábados en el mes, avanzar al siguiente)
  (async () => {
    await fetchMonthAvailability(state.viewYear, state.viewMonth);
    if (!selectFirstAvailableDate() && !nextBtn.disabled) {
      state.viewMonth += 1;
      if (state.viewMonth > 12) {
        state.viewMonth = 1;
        state.viewYear += 1;
      }
      await fetchMonthAvailability(state.viewYear, state.viewMonth);
      selectFirstAvailableDate();
    }
    renderCalendar();
    renderSlots();
  })();
}

/* ==========================================================================
   Formulario de Cotización (Web3Forms + WhatsApp)
   ========================================================================== */
function buildQuoteSummary(form) {
  const nombre = form.nombre.value.trim();
  const email = form.email.value.trim();
  const telefono = form.telefono.value.trim();
  const servicio = form.servicio.value;
  const modalidad = form.modalidad.value;
  const mensaje = form.mensaje.value.trim();

  const lines = [
    "Hola Quantum Evolution SpA, quisiera solicitar una cotización:",
    "",
    `• Nombre: ${nombre || "(No indicado)"}`,
    `• Correo: ${email || "(No indicado)"}`,
    telefono ? `• Teléfono: ${telefono}` : null,
    `• Servicio: ${servicio}`,
    `• Modalidad: ${modalidad}`,
    `• Detalle: ${mensaje || "(Sin detalle adicional)"}`
  ].filter(Boolean);

  return lines.join("\n");
}

function initQuoteForm() {
  const form = document.getElementById("quote-form");
  if (!form) return;

  const statusBox = document.getElementById("form-status");
  const submitBtn = form.querySelector('button[type="submit"]');
  const whatsappBtn = document.getElementById("btn-quote-whatsapp");

  const showStatus = (type, html) => {
    if (!statusBox) return;
    statusBox.className = `form-status is-visible form-status--${type}`;
    statusBox.innerHTML = html;
  };

  if (whatsappBtn) {
    whatsappBtn.addEventListener("click", () => {
      if (!form.reportValidity()) return;
      const text = encodeURIComponent(buildQuoteSummary(form));
      window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${text}`, "_blank", "noopener,noreferrer");
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const isKeyConfigured =
      WEB3FORMS_ACCESS_KEY &&
      !WEB3FORMS_ACCESS_KEY.startsWith("PEGAR_AQUI");

    if (!isKeyConfigured) {
      const summary = buildQuoteSummary(form);
      const waUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(summary)}`;
      const mailtoUrl = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
        `Cotización web: ${form.servicio.value}`
      )}&body=${encodeURIComponent(summary)}`;

      showStatus(
        "warn",
        `<strong>Envío por correo pendiente de activar:</strong> falta configurar tu clave gratuita de Web3Forms en <code>script.js</code>. Mientras tanto, puedes enviar esta misma solicitud al instante por <a href="${waUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;font-weight:700;">WhatsApp</a> o <a href="${mailtoUrl}" style="text-decoration:underline;font-weight:700;">tu cliente de correo</a>.`
      );
      return;
    }

    const originalLabel = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Enviando...';

    try {
      const formData = new FormData(form);
      formData.set("access_key", WEB3FORMS_ACCESS_KEY);
      formData.set("subject", `Nueva cotización — ${form.servicio.value} (${form.nombre.value.trim()})`);
      formData.set("from_name", "Web Quantum Evolution SpA");

      const response = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        body: formData
      });
      const result = await response.json();

      if (response.ok && result.success) {
        showStatus(
          "success",
          "<strong>¡Cotización enviada con éxito!</strong> Recibimos tu solicitud y te responderemos a la brevedad a tu correo o WhatsApp."
        );
        form.reset();
      } else {
        throw new Error(result.message || "No se pudo completar el envío");
      }
    } catch (error) {
      const waUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(buildQuoteSummary(form))}`;
      showStatus(
        "warn",
        `<strong>No pudimos enviar el formulario en este momento.</strong> Por favor inténtalo de nuevo o envíanos tu solicitud directo por <a href="${waUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;font-weight:700;">WhatsApp</a>.`
      );
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalLabel;
    }
  });
}
