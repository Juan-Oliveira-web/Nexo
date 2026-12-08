// Pedidos: lista com filtros e tela de detalhes (status, pagamentos e histórico).
import { api, qs } from "../api.js";
import { openAppointmentForm, openOrderForm, openPaymentForm, openTransactionForm } from "../forms.js";
import { isOwner, state } from "../state.js";
import {
  confirmDialog, debounce, emptyState, esc, fmtDate, fmtDateShort, kindLabel, money, options, statusBadge, toast,
  todayISO,
} from "../ui.js";

const filters = { q: "", status: "andamento" };

export async function render(el, ctx) {
  if (ctx.param) return renderDetail(el, ctx, Number(ctx.param));

  el.innerHTML = `
  <div class="page-head">
    <div><h1>Pedidos</h1><p class="muted">Acompanhe status, prazos e pagamentos</p></div>
    <div class="page-actions"><button class="btn btn--accent" id="new">+ Novo pedido</button></div>
  </div>
  <article class="panel">
    <div class="toolbar">
      <input type="search" id="q" placeholder="Buscar por descrição, cliente ou nº" value="${esc(filters.q)}" class="grow">
      <select id="status" aria-label="Filtrar por status">
        ${options([["andamento", "Em andamento"], ["", "Todos"], ...state.options.order_statuses.map((s) => [s, s])], filters.status)}
      </select>
    </div>
    <div id="results"><div class="loading">Carregando…</div></div>
  </article>`;

  const results = el.querySelector("#results");
  const load = async () => {
    const { items } = await api(`/api/orders${qs(filters)}`);
    const today = todayISO();
    results.innerHTML = items.length ? `<table class="table table--cards">
      <thead><tr><th>Pedido</th><th>Cliente</th><th>Prazo</th><th>Status</th><th class="num">Valor</th>${isOwner() ? '<th class="num">Recebido</th>' : ""}</tr></thead>
      <tbody>${items.map((o) => {
        const late = o.due_on && o.due_on < today && !["Entregue", "Cancelado"].includes(o.status);
        return `<tr data-href="#/pedidos/${o.id}">
        <td data-label="Pedido"><strong>#${o.id}</strong> ${esc(o.description)}</td>
        <td data-label="Cliente">${esc(o.client_name || "—")}</td>
        <td data-label="Prazo" class="${late ? "text-danger" : ""}">${fmtDateShort(o.due_on)}${late ? " · atrasado" : ""}</td>
        <td data-label="Status">${statusBadge(o.status)}</td>
        <td data-label="Valor" class="num">${money(o.total_cents)}</td>
        ${isOwner() ? `<td data-label="Recebido" class="num">${paidLabel(o)}</td>` : ""}
      </tr>`; }).join("")}</tbody></table>`
      : emptyState(filters.q || filters.status ? "Nenhum pedido encontrado com esses filtros." : "Nenhum pedido cadastrado ainda.");
    results.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", () => { location.hash = tr.dataset.href; }));
  };

  el.querySelector("#q").addEventListener("input", debounce((e) => { filters.q = e.target.value; load(); }));
  el.querySelector("#status").addEventListener("change", (e) => { filters.status = e.target.value; load(); });
  el.querySelector("#new").addEventListener("click", async () => {
    const saved = await openOrderForm();
    if (saved) { toast("Pedido criado."); location.hash = `#/pedidos/${saved.id}`; }
  });
  await load();
}

function paidLabel(o) {
  if (o.status === "Cancelado") return '<span class="muted">—</span>';
  if (o.paid_cents >= o.total_cents && o.total_cents > 0) return '<span class="tag tag--ok">Quitado</span>';
  return o.paid_cents ? money(o.paid_cents) : '<span class="muted">Nada recebido</span>';
}

async function renderDetail(el, ctx, id) {
  const o = await api(`/api/orders/${id}`);
  const remaining = o.total_cents - o.paid_cents;
  el.innerHTML = `
  <a href="#/pedidos" class="back">← Pedidos</a>
  <div class="page-head">
    <div><h1>Pedido #${o.id}</h1><p class="muted">${esc(o.description)}</p></div>
    <div class="page-actions">
      <label class="inline-field">Status
        <select id="status">${options(state.options.order_statuses, o.status)}</select></label>
      <button class="btn btn--ghost" id="edit">Editar</button>
      ${isOwner() ? `<button class="btn btn--ghost btn--danger-text" id="delete">Excluir</button>` : ""}
    </div>
  </div>

  <section class="stats">
    <article class="stat"><span class="stat__label">Valor total</span><strong class="stat__value">${money(o.total_cents)}</strong></article>
    ${isOwner() ? `
    <article class="stat stat--result is-positive"><span class="stat__label">Recebido</span><strong class="stat__value">${money(o.paid_cents)}</strong></article>
    <article class="stat ${remaining > 0 && o.status !== "Cancelado" ? "stat--warn" : ""}"><span class="stat__label">Saldo em aberto</span>
      <strong class="stat__value">${o.status === "Cancelado" ? "—" : money(remaining)}</strong></article>` : ""}
    <article class="stat"><span class="stat__label">Prazo</span><strong class="stat__value stat__value--sm">${fmtDate(o.due_on)}</strong>
      <small>Pedido de ${fmtDate(o.created_on)}</small></article>
  </section>

  <section class="grid-2">
    <article class="panel">
      <header class="panel__head"><h2>Dados do pedido</h2></header>
      <dl class="details">
        <dt>Cliente</dt><dd>${o.client_id ? `<a href="#/clientes/${o.client_id}">${esc(o.client_name)}</a>` : "Sem cliente"}</dd>
        <dt>Status</dt><dd>${statusBadge(o.status)}</dd>
        <dt>Descrição</dt><dd>${esc(o.description)}</dd>
      </dl>
      <header class="panel__head panel__head--sub"><h2>Agenda deste pedido</h2>
        <button class="btn btn--ghost btn--sm" id="new-appt">+ Adicionar</button></header>
      ${o.appointments.length ? `<ul class="list">${o.appointments.map((a) => `<li class="list__item list__item--${a.kind}">
        <span class="time">${fmtDateShort(a.date)}<br>${esc(a.time || "")}</span>
        <div class="list__main"><strong>${esc(a.title)}</strong><small>${kindLabel(a.kind)} · ${esc(a.status)}</small></div></li>`).join("")}</ul>`
        : emptyState("Nenhum compromisso ou prazo vinculado.")}
    </article>

    ${isOwner() ? `<article class="panel">
      <header class="panel__head"><h2>Pagamentos</h2>
        ${remaining > 0 && o.status !== "Cancelado" ? `<button class="btn btn--primary btn--sm" id="pay">Registrar pagamento</button>` : ""}</header>
      ${o.payments.length ? `<ul class="list">${o.payments.map((p) => `<li class="list__item">
        <span class="time">${fmtDateShort(p.date)}</span>
        <div class="list__main"><strong>${money(p.amount_cents)}</strong><small>${esc(p.method)}</small></div>
        <button class="icon-btn" data-edit-tx="${p.id}" aria-label="Corrigir pagamento">✎</button></li>`).join("")}</ul>`
        : emptyState("Nenhum pagamento recebido. Pedidos não pagos não entram no caixa.")}
    </article>` : ""}
  </section>

  <article class="panel">
    <header class="panel__head"><h2>Histórico de alterações</h2></header>
    <ol class="timeline">${o.history.map((h) => `<li><span class="muted small">${esc(fmtDate(h.created_at.slice(0, 10)))} ${esc(h.created_at.slice(11, 16))}${h.user_name ? " · " + esc(h.user_name) : ""}</span>
      <p>${esc(h.message)}</p></li>`).join("")}</ol>
  </article>`;

  el.querySelector("#status").addEventListener("change", async (e) => {
    try {
      await api(`/api/orders/${o.id}`, { method: "PUT", body: { ...o, status: e.target.value } });
      toast(`Status alterado para ${e.target.value}.`);
    } catch (err) { toast(err.message, "error"); }
    ctx.refresh();
  });
  el.querySelector("#edit").addEventListener("click", async () => { if (await openOrderForm(o)) { toast("Pedido atualizado."); ctx.refresh(); } });
  el.querySelector("#delete")?.addEventListener("click", async () => {
    if (await confirmDialog(`Excluir o pedido #${o.id}? Pagamentos já recebidos continuam no financeiro.`)) {
      await api(`/api/orders/${o.id}`, { method: "DELETE" });
      toast("Pedido excluído."); location.hash = "#/pedidos";
    }
  });
  el.querySelector("#pay")?.addEventListener("click", async () => { if (await openPaymentForm(o)) { toast("Pagamento registrado."); ctx.refresh(); } });
  el.querySelector("#new-appt").addEventListener("click", async () => {
    if (await openAppointmentForm(null, { orderId: o.id, clientId: o.client_id, kind: "prazo", date: o.due_on || undefined })) ctx.refresh();
  });
  el.querySelectorAll("[data-edit-tx]").forEach((b) => b.addEventListener("click", async () => {
    const tx = o.payments.find((p) => p.id === Number(b.dataset.editTx));
    if (await openTransactionForm(tx)) { toast("Pagamento corrigido."); ctx.refresh(); }
  }));
}
