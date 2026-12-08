// Financeiro: lista filtrável de entradas e gastos, com totais do período filtrado.
import { api, qs } from "../api.js";
import { openTransactionForm } from "../forms.js";
import { state } from "../state.js";
import {
  addMonths, confirmDialog, debounce, download, emptyState, esc, fmtDateShort, money, monthOf, options,
  resultClass, toast, todayISO,
} from "../ui.js";

const lastDay = (ym) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`; };
const thisMonth = () => { const ym = monthOf(todayISO()); return { from: `${ym}-01`, to: lastDay(ym) }; };

const filters = { ...thisMonth(), type: "", category: "", q: "" };

export async function render(el, ctx) {
  const allCategories = [...new Set([...state.options.categories.entrada, ...state.options.categories.gasto])];
  el.innerHTML = `
  <div class="page-head">
    <div><h1>Financeiro</h1><p class="muted">Resultado = entradas recebidas − gastos registrados</p></div>
    <div class="page-actions">
      <button class="btn btn--primary" data-new="entrada">+ Entrada</button>
      <button class="btn btn--ghost" data-new="gasto">+ Gasto</button>
    </div>
  </div>

  <article class="panel">
    <div class="quick" role="group" aria-label="Atalhos de período">
      <button class="btn btn--ghost btn--sm" data-quick="month">Este mês</button>
      <button class="btn btn--ghost btn--sm" data-quick="last">Mês passado</button>
      <button class="btn btn--ghost btn--sm" data-quick="year">Este ano</button>
    </div>
    <div class="filters">
      <label class="field"><span>De</span><input type="date" id="from" value="${filters.from}"></label>
      <label class="field"><span>Até</span><input type="date" id="to" value="${filters.to}"></label>
      <label class="field"><span>Tipo</span><select id="type">${options([["", "Todos"], ["entrada", "Entradas"], ["gasto", "Gastos"]], filters.type)}</select></label>
      <label class="field"><span>Categoria</span><select id="category">${options(allCategories, filters.category, { empty: "Todas" })}</select></label>
      <label class="field field--grow"><span>Buscar</span><input type="search" id="q" value="${esc(filters.q)}" placeholder="Descrição ou cliente"></label>
    </div>
  </article>

  <section class="stats stats--3" id="summary"></section>

  <article class="panel">
    <header class="panel__head"><h2>Registros</h2><button class="btn btn--ghost btn--sm" id="export">Exportar CSV</button></header>
    <div id="results"><div class="loading">Carregando…</div></div>
  </article>`;

  const load = async () => {
    const data = await api(`/api/transactions${qs(filters)}`);
    const s = data.summary;
    el.querySelector("#summary").innerHTML = `
      <article class="stat"><span class="stat__label">Total recebido</span><strong class="stat__value">${money(s.in_cents)}</strong></article>
      <article class="stat"><span class="stat__label">Total gasto</span><strong class="stat__value">${money(s.out_cents)}</strong></article>
      <article class="stat stat--result ${resultClass(s.result_cents)}"><span class="stat__label">${s.result_cents < 0 ? "Prejuízo no período" : "Lucro no período"}</span>
        <strong class="stat__value">${money(s.result_cents)}</strong></article>`;
    const results = el.querySelector("#results");
    results.innerHTML = data.items.length ? `<table class="table table--cards">
      <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Forma</th><th class="num">Valor</th><th></th></tr></thead>
      <tbody>${data.items.map((t) => `<tr>
        <td data-label="Data">${fmtDateShort(t.date)}</td>
        <td data-label="Descrição"><strong>${esc(t.description)}</strong>
          ${t.client_name || t.order_id ? `<small class="muted d-block">${t.client_name ? esc(t.client_name) : ""}${t.order_id ? ` · <a href="#/pedidos/${t.order_id}">pedido #${t.order_id}</a>` : ""}</small>` : ""}</td>
        <td data-label="Categoria">${esc(t.category)}</td>
        <td data-label="Forma">${esc(t.method)}</td>
        <td data-label="Valor" class="num ${t.type === "gasto" ? "text-danger" : "text-ok"}"><strong>${t.type === "gasto" ? "−" : "+"} ${money(t.amount_cents)}</strong></td>
        <td class="row-actions"><button class="icon-btn" data-edit="${t.id}" aria-label="Editar">✎</button>
          <button class="icon-btn" data-delete="${t.id}" aria-label="Excluir">🗑</button></td>
      </tr>`).join("")}</tbody></table>` : emptyState("Nenhum registro neste período.");

    const find = (id) => data.items.find((t) => t.id === Number(id));
    results.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", async () => {
      if (await openTransactionForm(find(b.dataset.edit))) { toast("Registro atualizado."); await refreshOptions(); load(); }
    }));
    results.querySelectorAll("[data-delete]").forEach((b) => b.addEventListener("click", async () => {
      const t = find(b.dataset.delete);
      if (await confirmDialog(`Excluir "${t.description}" (${money(t.amount_cents)})? Os totais serão recalculados.`)) {
        await api(`/api/transactions/${t.id}`, { method: "DELETE" });
        toast("Registro excluído."); load();
      }
    }));
  };

  const bind = (id, key, event = "change") => el.querySelector(id).addEventListener(event, (e) => { filters[key] = e.target.value; load(); });
  bind("#from", "from"); bind("#to", "to"); bind("#type", "type"); bind("#category", "category");
  el.querySelector("#q").addEventListener("input", debounce((e) => { filters.q = e.target.value; load(); }));
  el.querySelectorAll("[data-quick]").forEach((b) => b.addEventListener("click", () => {
    const ym = monthOf(todayISO());
    if (b.dataset.quick === "month") Object.assign(filters, thisMonth());
    if (b.dataset.quick === "last") { const p = addMonths(ym, -1); Object.assign(filters, { from: `${p}-01`, to: lastDay(p) }); }
    if (b.dataset.quick === "year") Object.assign(filters, { from: `${ym.slice(0, 4)}-01-01`, to: `${ym.slice(0, 4)}-12-31` });
    render(el, ctx);
  }));
  el.querySelectorAll("[data-new]").forEach((b) => b.addEventListener("click", async () => {
    if (await openTransactionForm(null, { type: b.dataset.new })) { toast("Registro salvo."); await refreshOptions(); render(el, ctx); }
  }));
  el.querySelector("#export").addEventListener("click", () => download(`/api/export/transactions.csv${qs(filters)}`));
  await load();
}

async function refreshOptions() {
  const me = await api("/api/me").catch(() => null);
  if (me) state.options = me.options;
}
