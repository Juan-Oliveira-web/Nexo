// Formulários de cadastro e edição, reaproveitados por todas as telas.
// Cada função abre um modal e devolve o registro salvo (ou null se cancelado).
import { api } from "./api.js";
import { isOwner, state } from "./state.js";
import {
  centsToInput, esc, field, kindLabel, money, openModal, options, parseMoney, todayISO,
} from "./ui.js";
import { ApiError } from "./api.js";

const formValues = (form) => Object.fromEntries(new FormData(form));

// Converte o texto "R$ 1.234,56" em centavos e acusa erro no campo se for inválido
function readMoney(values, name, label) {
  const cents = parseMoney(values[name]);
  if (cents === null || Number.isNaN(cents)) {
    throw new ApiError(400, "Verifique os campos destacados.", { [name]: `${label} inválido. Ex.: 150,00` });
  }
  return cents;
}

async function clientOptions(selected) {
  const { items } = await api("/api/clients");
  return options(items.map((c) => [c.id, c.name]), selected, { empty: "Sem cliente" });
}
async function orderOptions(selected, { onlyOpen = false } = {}) {
  const { items } = await api(`/api/orders${onlyOpen ? "?status=andamento" : ""}`);
  return options(items.map((o) => [o.id, `#${o.id} · ${o.description}${o.client_name ? ` (${o.client_name})` : ""}`]),
    selected, { empty: "Sem pedido" });
}

// ---------------------------------------------------------------- cliente
export function openClientForm(client = null) {
  const c = client || {};
  return openModal({
    title: client ? "Editar cliente" : "Novo cliente",
    body: `<div class="form-grid">
      ${field("Nome *", `<input name="name" required maxlength="120" value="${esc(c.name)}" autocomplete="off">`, { wide: true })}
      ${field("Telefone", `<input name="phone" type="tel" maxlength="30" value="${esc(c.phone)}" placeholder="(00) 00000-0000">`)}
      ${field("E-mail", `<input name="email" type="email" maxlength="120" value="${esc(c.email)}">`)}
      ${field("Observações", `<textarea name="notes" rows="3" maxlength="2000">${esc(c.notes)}</textarea>`, { wide: true })}
    </div>`,
    onSubmit: (form) => api(client ? `/api/clients/${client.id}` : "/api/clients",
      { method: client ? "PUT" : "POST", body: formValues(form) }),
  });
}

// ---------------------------------------------------------------- pedido
export async function openOrderForm(order = null, { clientId } = {}) {
  const o = order || { status: "Aguardando", created_on: todayISO(), client_id: clientId };
  const clients = await clientOptions(o.client_id);
  return openModal({
    title: order ? `Editar pedido #${order.id}` : "Novo pedido",
    body: `<div class="form-grid">
      ${field("Cliente", `<select name="client_id">${clients}</select>`, { wide: true })}
      ${field("Descrição *", `<input name="description" required maxlength="300" value="${esc(o.description)}" placeholder="Ex.: 50 camisetas personalizadas">`, { wide: true })}
      ${field("Valor total (R$) *", `<input name="total_cents" inputmode="decimal" value="${esc(centsToInput(o.total_cents))}" placeholder="0,00">`)}
      ${field("Status", `<select name="status">${options(state.options.order_statuses, o.status)}</select>`)}
      ${field("Data do pedido", `<input name="created_on" type="date" value="${esc(o.created_on)}">`)}
      ${field("Prazo de entrega", `<input name="due_on" type="date" value="${esc(o.due_on || "")}">`)}
    </div>`,
    onSubmit: (form) => {
      const v = formValues(form);
      v.total_cents = readMoney(v, "total_cents", "Valor");
      return api(order ? `/api/orders/${order.id}` : "/api/orders", { method: order ? "PUT" : "POST", body: v });
    },
  });
}

export function openPaymentForm(order) {
  const remaining = order.total_cents - order.paid_cents;
  return openModal({
    title: `Registrar pagamento · pedido #${order.id}`,
    body: `<p class="muted">Saldo em aberto: <strong>${money(remaining)}</strong>.
      Pagamentos parciais entram no caixa na data em que forem recebidos.</p>
      <div class="form-grid">
      ${field("Valor recebido (R$) *", `<input name="amount_cents" inputmode="decimal" value="${esc(centsToInput(remaining))}">`)}
      ${field("Data do recebimento *", `<input name="date" type="date" value="${todayISO()}">`)}
      ${field("Forma de pagamento *", `<select name="method">${options(state.options.payment_methods, "PIX")}</select>`, { wide: true })}
    </div>`,
    submitLabel: "Registrar",
    onSubmit: (form) => {
      const v = formValues(form);
      v.amount_cents = readMoney(v, "amount_cents", "Valor");
      return api(`/api/orders/${order.id}/payments`, { method: "POST", body: v });
    },
  });
}

// ---------------------------------------------------------------- agenda
export async function openAppointmentForm(item = null, { date, clientId, orderId, kind } = {}) {
  const a = item || { kind: kind || "compromisso", date: date || todayISO(), status: "pendente", client_id: clientId, order_id: orderId };
  const [clients, orders] = await Promise.all([clientOptions(a.client_id), orderOptions(a.order_id)]);
  const reminders = state.options.reminder_options.map((m) =>
    [m, m === 0 ? "Na hora" : m < 60 ? `${m} min antes` : m === 60 ? "1 hora antes" : "1 dia antes"]);
  return openModal({
    title: item ? "Editar item da agenda" : "Novo item na agenda",
    body: `<div class="form-grid">
      ${field("Tipo", `<select name="kind">${options(state.options.appointment_kinds.map((k) => [k, kindLabel(k)]), a.kind)}</select>`)}
      ${field("Status", `<select name="status">${options([["pendente", "Pendente"], ["concluido", "Concluído"], ["cancelado", "Cancelado"]], a.status)}</select>`)}
      ${field("Título *", `<input name="title" required maxlength="150" value="${esc(a.title)}" placeholder="Ex.: Entregar pedido da Mariana">`, { wide: true })}
      ${field("Data *", `<input name="date" type="date" value="${esc(a.date)}">`)}
      ${field("Horário", `<input name="time" type="time" value="${esc(a.time || "")}">`, { hint: "Deixe vazio para o dia todo." })}
      ${field("Cliente", `<select name="client_id">${clients}</select>`)}
      ${field("Pedido", `<select name="order_id">${orders}</select>`)}
      ${field("Lembrete", `<select name="remind_minutes">${options(reminders, a.remind_minutes ?? "", { empty: "Sem lembrete" })}</select>`,
        { hint: "Funciona com o Nexo aberto no navegador.", wide: true })}
      ${field("Observações", `<textarea name="notes" rows="3" maxlength="2000">${esc(a.notes)}</textarea>`, { wide: true })}
    </div>`,
    onSubmit: (form) => api(item ? `/api/appointments/${item.id}` : "/api/appointments",
      { method: item ? "PUT" : "POST", body: formValues(form) }),
  });
}

// ---------------------------------------------------------------- financeiro
export async function openTransactionForm(tx = null, { type = "entrada", orderId, clientId } = {}) {
  const t = tx || { type, date: todayISO(), method: "PIX", order_id: orderId, client_id: clientId };
  const [clients, orders] = await Promise.all([clientOptions(t.client_id), orderOptions(t.order_id)]);
  const cats = (k) => state.options.categories[k];
  const catOptions = (k, sel) => options(cats(k), sel ?? cats(k)[0]);
  return openModal({
    title: tx ? "Editar registro" : t.type === "entrada" ? "Nova entrada" : "Novo gasto",
    body: `<div class="form-grid">
      ${field("Tipo", `<select name="type">${options([["entrada", "Entrada (dinheiro recebido)"], ["gasto", "Gasto"]], t.type)}</select>`, { wide: true })}
      ${field("Descrição *", `<input name="description" required maxlength="200" value="${esc(t.description)}">`, { wide: true })}
      ${field("Valor (R$) *", `<input name="amount_cents" inputmode="decimal" value="${esc(centsToInput(t.amount_cents))}" placeholder="0,00">`)}
      ${field("Data *", `<input name="date" type="date" value="${esc(t.date)}">`)}
      ${field("Categoria *", `<input name="category" list="category-list" maxlength="60" value="${esc(t.category ?? cats(t.type)[0])}">
        <datalist id="category-list">${catOptions(t.type, t.category)}</datalist>`, { hint: "Escolha da lista ou digite uma nova." })}
      ${field("Forma de pagamento", `<select name="method">${options(state.options.payment_methods, t.method)}</select>`)}
      ${field("Cliente", `<select name="client_id">${clients}</select>`)}
      ${field("Pedido", `<select name="order_id">${orders}</select>`, { hint: "Entradas vinculadas contam como pagamento do pedido." })}
    </div>`,
    onOpen: (dialog) => {
      // Ao trocar entre entrada e gasto, a lista de categorias acompanha
      const typeSelect = dialog.querySelector('[name="type"]');
      const category = dialog.querySelector('[name="category"]');
      typeSelect.addEventListener("change", () => {
        dialog.querySelector("#category-list").innerHTML = catOptions(typeSelect.value);
        if (!cats(typeSelect.value).includes(category.value)) category.value = cats(typeSelect.value)[0];
      });
    },
    onSubmit: (form) => {
      const v = formValues(form);
      v.amount_cents = readMoney(v, "amount_cents", "Valor");
      return api(tx ? `/api/transactions/${tx.id}` : "/api/transactions", { method: tx ? "PUT" : "POST", body: v });
    },
  });
}

// ---------------------------------------------------------------- botão "Novo registro"
export function openNewRecord(onSaved) {
  const choices = [
    ["client", "Cliente", "Nome, telefone e observações"],
    ["order", "Pedido", "Descrição, valor, prazo e status"],
    ["appointment", "Compromisso ou tarefa", "Algo para fazer em uma data"],
    ...(isOwner() ? [["entrada", "Entrada", "Dinheiro recebido"], ["gasto", "Gasto", "Despesa paga"]] : []),
  ];
  return openModal({
    title: "Novo registro",
    body: `<div class="choice-grid">${choices.map(([key, label, hint]) =>
      `<button type="button" class="choice" data-choice="${key}"><strong>${label}</strong><span>${hint}</span></button>`).join("")}</div>`,
    onOpen: (dialog, close) => {
      dialog.querySelectorAll("[data-choice]").forEach((btn) => btn.addEventListener("click", async () => {
        close(null);
        const key = btn.dataset.choice;
        const saved = key === "client" ? await openClientForm()
          : key === "order" ? await openOrderForm()
          : key === "appointment" ? await openAppointmentForm()
          : await openTransactionForm(null, { type: key });
        if (saved) onSaved?.(key);
      }));
    },
  });
}
