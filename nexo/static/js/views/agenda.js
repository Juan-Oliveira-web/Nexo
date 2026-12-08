// Agenda com visualizações por dia, semana e mês.
import { api } from "../api.js";
import { openAppointmentForm } from "../forms.js";
import { enableNotifications, notificationsEnabled, notificationsSupported } from "../reminders.js";
import {
  addDays, addMonths, confirmDialog, emptyState, esc, fmtDate, fmtDateShort, fromISO, kindLabel, longDate,
  monthLabel, monthOf, toast, todayISO, urgency, urgencyTag, weekdayLabel,
} from "../ui.js";

// Estado da tela (mantido enquanto a página estiver aberta)
let mode = window.matchMedia("(max-width: 720px)").matches ? "day" : "week";
let cursor = todayISO();

const startOfWeek = (iso) => addDays(iso, -((fromISO(iso).getDay() + 6) % 7)); // semana começa na segunda

function range() {
  if (mode === "day") return [cursor, cursor];
  if (mode === "week") { const s = startOfWeek(cursor); return [s, addDays(s, 6)]; }
  const first = `${monthOf(cursor)}-01`;
  const gridStart = startOfWeek(first);
  return [gridStart, addDays(gridStart, 41)]; // 6 semanas
}

function title() {
  if (mode === "day") { const t = longDate(cursor); return t.charAt(0).toUpperCase() + t.slice(1); }
  if (mode === "week") { const [s, e] = range(); return `${fmtDateShort(s)} a ${fmtDate(e)}`; }
  return monthLabel(monthOf(cursor));
}

export async function render(el, ctx) {
  const today = todayISO();
  const [from, to] = range();
  const [{ items }, overdue] = await Promise.all([
    api(`/api/appointments?from=${from}&to=${to}&today=${today}`),
    api(`/api/appointments/overdue?today=${today}`),
  ]);
  const byDate = {};
  items.forEach((a) => (byDate[a.date] ??= []).push(a));

  el.innerHTML = `
  <div class="page-head">
    <div><h1>Agenda</h1><p class="muted">Compromissos, tarefas e prazos</p></div>
    <div class="page-actions">
      ${notificationsSupported() && !notificationsEnabled() ? `<button class="btn btn--ghost" id="notify">Ativar lembretes</button>` : ""}
      <button class="btn btn--accent" id="new">+ Novo</button>
    </div>
  </div>

  ${overdue.items.length ? `<article class="panel panel--danger">
    <header class="panel__head"><h2>Atrasados (${overdue.items.length})</h2><span class="muted">pendentes com data passada</span></header>
    ${list(overdue.items, today, true)}
  </article>` : ""}

  <article class="panel">
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Visualização">
        ${[["day", "Dia"], ["week", "Semana"], ["month", "Mês"]].map(([k, l]) =>
          `<button class="${mode === k ? "is-active" : ""}" data-mode="${k}">${l}</button>`).join("")}
      </div>
      <div class="period">
        <button class="icon-btn" data-move="-1" aria-label="Anterior">‹</button>
        <button class="btn btn--ghost btn--sm" data-today>Hoje</button>
        <button class="icon-btn" data-move="1" aria-label="Próximo">›</button>
      </div>
      <strong class="toolbar__title">${esc(title())}</strong>
    </div>
    <div id="agenda-body">${mode === "day" ? list(byDate[cursor] || [], today)
      : mode === "week" ? week(byDate, today) : month(byDate, today)}</div>
  </article>`;

  // Navegação
  el.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; ctx.refresh(); }));
  el.querySelectorAll("[data-move]").forEach((b) => b.addEventListener("click", () => {
    const n = Number(b.dataset.move);
    cursor = mode === "day" ? addDays(cursor, n) : mode === "week" ? addDays(cursor, 7 * n) : `${addMonths(monthOf(cursor), n)}-01`;
    ctx.refresh();
  }));
  el.querySelector("[data-today]").addEventListener("click", () => { cursor = todayISO(); ctx.refresh(); });
  el.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", (e) => {
    if (e.target.closest("[data-id]")) return;
    cursor = b.dataset.day; mode = "day"; ctx.refresh();
  }));
  el.querySelector("#new").addEventListener("click", async () => {
    if (await openAppointmentForm(null, { date: mode === "day" ? cursor : undefined })) { toast("Item adicionado à agenda."); ctx.refresh(); }
  });
  el.querySelector("#notify")?.addEventListener("click", async () => {
    toast((await enableNotifications()) ? "Lembretes ativados neste navegador." : "O navegador não permitiu notificações.",
      notificationsEnabled() ? "ok" : "error");
    ctx.refresh();
  });

  // Itens: concluir, editar e excluir
  const all = [...items, ...overdue.items];
  const find = (id) => all.find((a) => a.id === Number(id));
  el.querySelectorAll("[data-toggle]").forEach((cb) => cb.addEventListener("change", async () => {
    const a = find(cb.dataset.toggle);
    await api(`/api/appointments/${a.id}`, { method: "PUT", body: { ...a, status: cb.checked ? "concluido" : "pendente" } });
    ctx.refresh();
  }));
  el.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", async () => {
    if (await openAppointmentForm(find(b.dataset.edit))) { toast("Alterações salvas."); ctx.refresh(); }
  }));
  el.querySelectorAll("[data-delete]").forEach((b) => b.addEventListener("click", async () => {
    const a = find(b.dataset.delete);
    if (await confirmDialog(`Excluir "${a.title}" da agenda?`)) {
      await api(`/api/appointments/${a.id}`, { method: "DELETE" });
      toast("Item excluído."); ctx.refresh();
    }
  }));
}

// Lista detalhada (visão do dia e atrasados)
function list(items, today, showDate = false) {
  if (!items.length) return emptyState("Nada marcado para este dia.");
  return `<ul class="list list--agenda">${items.map((a) => {
    const links = [
      a.client_id ? `<a href="#/clientes/${a.client_id}">${esc(a.client_name)}</a>` : "",
      a.order_id ? `<a href="#/pedidos/${a.order_id}">Pedido #${a.order_id}</a>` : "",
    ].filter(Boolean).join(" · ");
    return `<li class="list__item list__item--${a.kind} ${a.status !== "pendente" ? "is-done" : ""}" data-id="${a.id}">
      <input type="checkbox" class="check" data-toggle="${a.id}" ${a.status === "concluido" ? "checked" : ""}
        ${a.status === "cancelado" ? "disabled" : ""} aria-label="Marcar como concluído">
      <span class="time">${showDate ? fmtDateShort(a.date) + "<br>" : ""}${esc(a.time || "Dia todo")}</span>
      <div class="list__main">
        <strong>${esc(a.title)}</strong>
        <small>${kindLabel(a.kind)}${a.status === "cancelado" ? " · cancelado" : ""}${a.remind_minutes !== null ? " · 🔔" : ""}${links ? " · " + links : ""}</small>
        ${a.notes ? `<small class="muted">${esc(a.notes)}</small>` : ""}
      </div>
      ${urgencyTag(urgency(a, today))}
      <div class="row-actions">
        <button class="icon-btn" data-edit="${a.id}" aria-label="Editar">✎</button>
        <button class="icon-btn" data-delete="${a.id}" aria-label="Excluir">🗑</button>
      </div>
    </li>`;
  }).join("")}</ul>`;
}

const chip = (a, today) => {
  const u = urgency(a, today);
  return `<button class="chip chip--${a.kind} ${a.status !== "pendente" ? "is-done" : ""} ${u === "late" ? "is-late" : ""}" data-edit="${a.id}" data-id="${a.id}" title="${esc(a.title)}">
    ${a.time ? `<b>${a.time}</b> ` : ""}${esc(a.title)}</button>`;
};

function week(byDate, today) {
  const start = range()[0];
  return `<div class="week">${Array.from({ length: 7 }, (_, i) => {
    const day = addDays(start, i);
    const items = byDate[day] || [];
    return `<div class="week__day ${day === today ? "is-today" : ""}" data-day="${day}">
      <div class="week__head"><span>${weekdayLabel(day, "short").replace(".", "")}</span><strong>${fmtDateShort(day)}</strong></div>
      <div class="week__items">${items.map((a) => chip(a, today)).join("") || '<span class="muted small">—</span>'}</div>
    </div>`;
  }).join("")}</div>`;
}

function month(byDate, today) {
  const [start] = range();
  const currentMonth = monthOf(cursor);
  const names = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
  return `<div class="month">
    ${names.map((n) => `<div class="month__name">${n}</div>`).join("")}
    ${Array.from({ length: 42 }, (_, i) => {
      const day = addDays(start, i);
      const items = byDate[day] || [];
      return `<div class="month__cell ${monthOf(day) !== currentMonth ? "is-other" : ""} ${day === today ? "is-today" : ""}" data-day="${day}">
        <span class="month__num">${Number(day.slice(8))}</span>
        ${items.slice(0, 3).map((a) => chip(a, today)).join("")}
        ${items.length > 3 ? `<span class="more">+${items.length - 3}</span>` : ""}
        ${items.length ? `<span class="month__dots">${items.slice(0, 4).map((a) => `<i class="dot dot--${a.kind}"></i>`).join("")}</span>` : ""}
      </div>`;
    }).join("")}
  </div>`;
}
