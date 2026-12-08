// Tela "Visão geral": cartões de resumo, gráfico, agenda do dia e pedidos recentes.
import { api } from "../api.js";
import { openAppointmentForm } from "../forms.js";
import { isOwner, state } from "../state.js";
import {
  addMonths, barChart, emptyState, esc, fmtDate, fmtDateShort, greeting, kindLabel, longDate, money, monthLabel,
  monthOf, monthShort, resultClass, statusBadge, todayISO, urgency, urgencyTag,
} from "../ui.js";

let period = monthOf(todayISO()); // mês exibido; começa no mês atual

export async function render(el, ctx) {
  const today = todayISO();
  const data = await api(`/api/dashboard?month=${period}&today=${today}`);
  const f = data.finance;
  const firstName = state.user.name.split(" ")[0];
  const isCurrent = period === monthOf(today);

  const card = (label, value, extra = "", cls = "") =>
    `<article class="stat ${cls}"><span class="stat__label">${label}</span><strong class="stat__value">${value}</strong>${extra}</article>`;

  const cards = f ? [
    card(`Entradas ${isCurrent ? "no mês" : "em " + monthShort(period)}`, money(f.in_cents), `<small>Dinheiro efetivamente recebido</small>`),
    card(`Gastos ${isCurrent ? "no mês" : "em " + monthShort(period)}`, money(f.out_cents), `<small>Despesas registradas</small>`),
    card(f.result_cents < 0 ? "Prejuízo no mês" : "Lucro no mês", money(f.result_cents),
      `<small>${f.result_cents < 0 ? "Gastos maiores que as entradas" : "Entradas menos gastos"}</small>`,
      `stat--result ${resultClass(f.result_cents)}`),
  ].join("") : "";

  el.innerHTML = `
  <div class="page-head">
    <div>
      <h1>${greeting()}, ${esc(firstName)}</h1>
      <p class="muted">${esc(longDate(today))} · ${esc(state.company.name)}</p>
    </div>
    <div class="page-actions">
      <div class="period" role="group" aria-label="Período">
        <button class="icon-btn" data-shift="-1" aria-label="Mês anterior">‹</button>
        <input type="month" value="${period}" id="period" aria-label="Mês de referência">
        <button class="icon-btn" data-shift="1" aria-label="Próximo mês">›</button>
      </div>
      <button class="btn btn--accent" id="new-record">+ Novo registro</button>
    </div>
  </div>

  <section class="stats ${f ? "" : "stats--single"}">
    ${cards}
    ${card("Pedidos em andamento", data.orders_in_progress,
      `<small><a href="#/pedidos">Ver pedidos →</a></small>`)}
  </section>

  <section class="grid-2">
    ${f ? `<article class="panel">
      <header class="panel__head"><h2>Entradas x gastos</h2><span class="muted">últimos 6 meses até ${esc(monthLabel(period, "short"))}</span></header>
      ${f.chart.some((m) => m.in_cents || m.out_cents)
        ? barChart(f.chart.map((m) => ({ label: monthShort(m.month), a: m.in_cents, b: m.out_cents })))
        : emptyState("Ainda não há entradas ou gastos registrados neste período.")}
    </article>` : ""}

    <article class="panel">
      <header class="panel__head"><h2>Agenda de hoje</h2><a href="#/agenda" class="link">Abrir agenda</a></header>
      ${agendaList(data.agenda_today, today)}
      <button class="btn btn--ghost btn--sm" id="new-appt">+ Adicionar à agenda</button>
      ${data.overdue.length ? `<h3 class="subhead subhead--danger">Atrasados (${data.overdue.length})</h3>${agendaList(data.overdue, today, true)}` : ""}
      ${data.orders_due_soon.length ? `<h3 class="subhead">Prazos de pedidos próximos</h3>
        <ul class="list">${data.orders_due_soon.map((o) => `<li class="list__item">
          <a href="#/pedidos/${o.id}" class="list__main"><strong>#${o.id} · ${esc(o.description)}</strong>
          <small>${esc(o.client_name || "Sem cliente")} · ${o.due_on < today ? '<span class="text-danger">venceu em ' : "prazo "}${fmtDate(o.due_on)}${o.due_on < today ? "</span>" : ""}</small></a>
          ${statusBadge(o.status)}</li>`).join("")}</ul>` : ""}
    </article>
  </section>

  <article class="panel">
    <header class="panel__head"><h2>Pedidos recentes</h2><a href="#/pedidos" class="link">Ver todos</a></header>
    ${data.recent_orders.length ? `<table class="table table--cards">
      <thead><tr><th>Pedido</th><th>Cliente</th><th>Prazo</th><th>Status</th><th class="num">Valor</th></tr></thead>
      <tbody>${data.recent_orders.map((o) => `<tr data-href="#/pedidos/${o.id}">
        <td data-label="Pedido"><strong>#${o.id}</strong> ${esc(o.description)}</td>
        <td data-label="Cliente">${esc(o.client_name || "—")}</td>
        <td data-label="Prazo" class="${o.due_on && o.due_on < today && !["Entregue", "Cancelado"].includes(o.status) ? "text-danger" : ""}">${fmtDateShort(o.due_on)}</td>
        <td data-label="Status">${statusBadge(o.status)}</td>
        <td data-label="Valor" class="num">${money(o.total_cents)}${isOwner() && o.paid_cents ? `<small class="muted d-block">pago ${money(o.paid_cents)}</small>` : ""}</td>
      </tr>`).join("")}</tbody></table>`
      : emptyState("Nenhum pedido cadastrado ainda.", `<button class="btn btn--primary btn--sm" data-new>Cadastrar primeiro registro</button>`)}
  </article>`;

  // Interações
  const setPeriod = (value) => { if (value) { period = value; ctx.refresh(); } };
  el.querySelector("#period").addEventListener("change", (e) => setPeriod(e.target.value));
  el.querySelectorAll("[data-shift]").forEach((b) => b.addEventListener("click", () => setPeriod(addMonths(period, Number(b.dataset.shift)))));
  el.querySelector("#new-record").addEventListener("click", ctx.newRecord);
  el.querySelector("[data-new]")?.addEventListener("click", ctx.newRecord);
  el.querySelector("#new-appt").addEventListener("click", async () => { if (await openAppointmentForm()) ctx.refresh(); });
  el.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", () => { location.hash = tr.dataset.href; }));
}

function agendaList(items, today, showDate = false) {
  if (!items.length) return emptyState(showDate ? "" : "Nada marcado para hoje.");
  return `<ul class="list">${items.map((a) => `<li class="list__item list__item--${a.kind} ${a.status !== "pendente" ? "is-done" : ""}">
    <span class="time">${showDate ? fmtDateShort(a.date) : esc(a.time || "Dia todo")}</span>
    <a href="#/agenda" class="list__main"><strong>${esc(a.title)}</strong>
      <small>${kindLabel(a.kind)}${a.client_name ? ` · ${esc(a.client_name)}` : ""}${a.status === "concluido" ? " · concluído" : ""}</small></a>
    ${urgencyTag(urgency(a, today))}
  </li>`).join("")}</ul>`;
}
