// Relatórios: resumo anual, comparação entre meses e gastos por categoria.
import { api, qs } from "../api.js";
import {
  barChart, download, emptyState, esc, money, monthLabel, monthOf, monthShort, options, resultClass, todayISO,
} from "../ui.js";

let year = Number(todayISO().slice(0, 4));
let categoryMonth = ""; // vazio = ano inteiro

export async function render(el, ctx) {
  const data = await api(`/api/reports${qs({ year, month: categoryMonth, today: todayISO() })}`);
  const t = data.totals;
  const lastMonth = year === Number(todayISO().slice(0, 4)) ? monthOf(todayISO()) : `${year}-12`;
  const months = data.months.filter((m) => m.month <= lastMonth);
  const catTotal = data.expense_categories.reduce((s, c) => s + c.total, 0);

  // Variação do resultado em relação ao mês anterior
  const variation = (m, i) => {
    if (i === 0) return '<span class="muted">—</span>';
    const prev = months[i - 1].result_cents;
    const diff = m.result_cents - prev;
    if (!prev) return diff ? `<span class="${diff < 0 ? "text-danger" : "text-ok"}">${diff < 0 ? "−" : "+"} ${money(Math.abs(diff))}</span>` : '<span class="muted">—</span>';
    const pct = Math.round((diff / Math.abs(prev)) * 100);
    return `<span class="${diff < 0 ? "text-danger" : "text-ok"}">${diff >= 0 ? "▲" : "▼"} ${Math.abs(pct)}%</span>`;
  };

  el.innerHTML = `
  <div class="page-head">
    <div><h1>Relatórios</h1><p class="muted">Resumo mensal e anual do caixa</p></div>
    <div class="page-actions">
      <label class="inline-field">Ano <select id="year">${options(data.years.map(String), String(year))}</select></label>
      <div class="dropdown">
        <button class="btn btn--ghost" data-export="transactions">Exportar movimentações</button>
        <button class="btn btn--ghost" data-export="orders">Exportar pedidos</button>
        <button class="btn btn--ghost" data-export="clients">Exportar clientes</button>
      </div>
    </div>
  </div>

  <section class="stats stats--3">
    <article class="stat"><span class="stat__label">Recebido em ${year}</span><strong class="stat__value">${money(t.in_cents)}</strong></article>
    <article class="stat"><span class="stat__label">Gasto em ${year}</span><strong class="stat__value">${money(t.out_cents)}</strong></article>
    <article class="stat stat--result ${resultClass(t.result_cents)}"><span class="stat__label">${t.result_cents < 0 ? "Prejuízo" : "Lucro"} em ${year}</span>
      <strong class="stat__value">${money(t.result_cents)}</strong></article>
  </section>

  <article class="panel">
    <header class="panel__head"><h2>Entradas x gastos por mês</h2></header>
    ${t.in_cents || t.out_cents ? barChart(data.months.map((m) => ({ label: monthShort(m.month), a: m.in_cents, b: m.out_cents })))
      : emptyState(`Nenhuma movimentação registrada em ${year}.`)}
  </article>

  <section class="grid-2 grid-2--wide-left">
    <article class="panel">
      <header class="panel__head"><h2>Comparação entre meses</h2></header>
      <table class="table table--cards table--compact">
        <thead><tr><th>Mês</th><th class="num">Entradas</th><th class="num">Gastos</th><th class="num">Resultado</th><th class="num">vs. mês anterior</th></tr></thead>
        <tbody>${months.map((m, i) => `<tr>
          <td data-label="Mês"><strong>${esc(monthLabel(m.month, "long").replace(` de ${year}`, ""))}</strong></td>
          <td data-label="Entradas" class="num">${money(m.in_cents)}</td>
          <td data-label="Gastos" class="num">${money(m.out_cents)}</td>
          <td data-label="Resultado" class="num result ${resultClass(m.result_cents)}"><strong>${money(m.result_cents)}</strong>${m.result_cents < 0 ? ' <span class="tag tag--danger">prejuízo</span>' : ""}</td>
          <td data-label="vs. mês anterior" class="num">${variation(m, i)}</td>
        </tr>`).join("")}</tbody>
      </table>
    </article>

    <article class="panel">
      <header class="panel__head"><h2>Gastos por categoria</h2>
        <select id="cat-month" aria-label="Mês">${options(months.map((m) => [m.month, monthLabel(m.month, "short")]), categoryMonth, { empty: "Ano inteiro" })}</select></header>
      ${data.expense_categories.length ? `<ul class="bars">${data.expense_categories.map((c) => {
        const pct = catTotal ? (c.total / catTotal) * 100 : 0;
        return `<li><div class="bars__label"><span>${esc(c.category)}</span><strong>${money(c.total)} <small class="muted">${pct.toFixed(0)}%</small></strong></div>
          <div class="bars__track"><div class="bars__fill" style="width:${pct.toFixed(1)}%"></div></div></li>`;
      }).join("")}</ul>` : emptyState("Nenhum gasto neste período.")}
    </article>
  </section>`;

  el.querySelector("#year").addEventListener("change", (e) => { year = Number(e.target.value); categoryMonth = ""; ctx.refresh(); });
  el.querySelector("#cat-month").addEventListener("change", (e) => { categoryMonth = e.target.value; ctx.refresh(); });
  el.querySelectorAll("[data-export]").forEach((b) => b.addEventListener("click", () => {
    const kind = b.dataset.export;
    download(`/api/export/${kind}.csv${kind === "transactions" ? qs({ from: `${year}-01-01`, to: `${year}-12-31` }) : ""}`);
  }));
}
