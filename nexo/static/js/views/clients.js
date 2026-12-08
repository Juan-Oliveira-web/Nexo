// Clientes: busca, lista e ficha com histórico de pedidos, agenda e pagamentos.
import { api, qs } from "../api.js";
import { openAppointmentForm, openClientForm, openOrderForm } from "../forms.js";
import { isOwner } from "../state.js";
import {
  confirmDialog, debounce, emptyState, esc, fmtDate, fmtDateShort, kindLabel, money, statusBadge, toast,
} from "../ui.js";

let search = "";

export async function render(el, ctx) {
  if (ctx.param) return renderDetail(el, ctx, Number(ctx.param));

  el.innerHTML = `
  <div class="page-head">
    <div><h1>Clientes</h1><p class="muted">Cadastro e histórico de quem compra de você</p></div>
    <div class="page-actions"><button class="btn btn--accent" id="new">+ Novo cliente</button></div>
  </div>
  <article class="panel">
    <div class="toolbar"><input type="search" id="q" class="grow" placeholder="Buscar por nome, telefone ou e-mail" value="${esc(search)}"></div>
    <div id="results"><div class="loading">Carregando…</div></div>
  </article>`;

  const results = el.querySelector("#results");
  const load = async () => {
    const { items } = await api(`/api/clients${qs({ q: search })}`);
    results.innerHTML = items.length ? `<table class="table table--cards">
      <thead><tr><th>Nome</th><th>Telefone</th><th>E-mail</th><th class="num">Pedidos</th></tr></thead>
      <tbody>${items.map((c) => `<tr data-href="#/clientes/${c.id}">
        <td data-label="Nome"><strong>${esc(c.name)}</strong></td>
        <td data-label="Telefone">${esc(c.phone || "—")}</td>
        <td data-label="E-mail">${esc(c.email || "—")}</td>
        <td data-label="Pedidos" class="num">${c.orders_count}${c.open_orders ? ` <span class="tag tag--info">${c.open_orders} em andamento</span>` : ""}</td>
      </tr>`).join("")}</tbody></table>`
      : emptyState(search ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado ainda.");
    results.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", () => { location.hash = tr.dataset.href; }));
  };
  el.querySelector("#q").addEventListener("input", debounce((e) => { search = e.target.value; load(); }));
  el.querySelector("#new").addEventListener("click", async () => {
    const saved = await openClientForm();
    if (saved) { toast("Cliente cadastrado."); location.hash = `#/clientes/${saved.id}`; }
  });
  await load();
}

async function renderDetail(el, ctx, id) {
  const c = await api(`/api/clients/${id}`);
  const totalOrders = c.orders.filter((o) => o.status !== "Cancelado").reduce((s, o) => s + o.total_cents, 0);
  const totalPaid = c.orders.reduce((s, o) => s + o.paid_cents, 0);

  el.innerHTML = `
  <a href="#/clientes" class="back">← Clientes</a>
  <div class="page-head">
    <div><h1>${esc(c.name)}</h1><p class="muted">Cliente desde ${fmtDate(c.created_at.slice(0, 10))}</p></div>
    <div class="page-actions">
      <button class="btn btn--ghost" id="edit">Editar</button>
      ${isOwner() ? `<button class="btn btn--ghost btn--danger-text" id="delete">Excluir</button>` : ""}
      <button class="btn btn--accent" id="new-order">+ Pedido</button>
    </div>
  </div>

  <section class="grid-2">
    <article class="panel">
      <header class="panel__head"><h2>Contato</h2></header>
      <dl class="details">
        <dt>Telefone</dt><dd>${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a>` : "—"}</dd>
        <dt>E-mail</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "—"}</dd>
        <dt>Observações</dt><dd class="pre">${esc(c.notes || "—")}</dd>
      </dl>
      ${isOwner() ? `<dl class="details details--inline">
        <dt>Total em pedidos</dt><dd>${money(totalOrders)}</dd>
        <dt>Total recebido</dt><dd>${money(totalPaid)}</dd></dl>` : ""}
    </article>
    <article class="panel">
      <header class="panel__head"><h2>Agenda</h2><button class="btn btn--ghost btn--sm" id="new-appt">+ Adicionar</button></header>
      ${c.appointments.length ? `<ul class="list">${c.appointments.map((a) => `<li class="list__item list__item--${a.kind} ${a.status !== "pendente" ? "is-done" : ""}">
        <span class="time">${fmtDateShort(a.date)}<br>${esc(a.time || "")}</span>
        <div class="list__main"><strong>${esc(a.title)}</strong><small>${kindLabel(a.kind)} · ${esc(a.status)}</small></div></li>`).join("")}</ul>`
        : emptyState("Nenhum compromisso com este cliente.")}
    </article>
  </section>

  <article class="panel">
    <header class="panel__head"><h2>Pedidos (${c.orders.length})</h2></header>
    ${c.orders.length ? `<table class="table table--cards">
      <thead><tr><th>Pedido</th><th>Data</th><th>Status</th><th class="num">Valor</th>${isOwner() ? '<th class="num">Recebido</th>' : ""}</tr></thead>
      <tbody>${c.orders.map((o) => `<tr data-href="#/pedidos/${o.id}">
        <td data-label="Pedido"><strong>#${o.id}</strong> ${esc(o.description)}</td>
        <td data-label="Data">${fmtDate(o.created_on)}</td>
        <td data-label="Status">${statusBadge(o.status)}</td>
        <td data-label="Valor" class="num">${money(o.total_cents)}</td>
        ${isOwner() ? `<td data-label="Recebido" class="num">${money(o.paid_cents)}</td>` : ""}
      </tr>`).join("")}</tbody></table>` : emptyState("Nenhum pedido deste cliente.")}
  </article>

  ${c.transactions?.length ? `<article class="panel">
    <header class="panel__head"><h2>Movimentações financeiras</h2></header>
    <ul class="list">${c.transactions.map((t) => `<li class="list__item">
      <span class="time">${fmtDateShort(t.date)}</span>
      <div class="list__main"><strong>${esc(t.description)}</strong><small>${esc(t.category)} · ${esc(t.method)}</small></div>
      <strong class="${t.type === "gasto" ? "text-danger" : "text-ok"}">${t.type === "gasto" ? "−" : "+"} ${money(t.amount_cents)}</strong></li>`).join("")}</ul>
  </article>` : ""}`;

  el.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", () => { location.hash = tr.dataset.href; }));
  el.querySelector("#edit").addEventListener("click", async () => { if (await openClientForm(c)) { toast("Cliente atualizado."); ctx.refresh(); } });
  el.querySelector("#delete")?.addEventListener("click", async () => {
    if (await confirmDialog(`Excluir ${c.name}? Pedidos e pagamentos continuam registrados, sem o vínculo com o cliente.`)) {
      await api(`/api/clients/${c.id}`, { method: "DELETE" });
      toast("Cliente excluído."); location.hash = "#/clientes";
    }
  });
  el.querySelector("#new-order").addEventListener("click", async () => {
    const saved = await openOrderForm(null, { clientId: c.id });
    if (saved) { toast("Pedido criado."); location.hash = `#/pedidos/${saved.id}`; }
  });
  el.querySelector("#new-appt").addEventListener("click", async () => {
    if (await openAppointmentForm(null, { clientId: c.id })) ctx.refresh();
  });
}
