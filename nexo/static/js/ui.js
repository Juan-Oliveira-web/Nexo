// Utilitários de interface: formatação, datas, janelas (modais), avisos e gráfico.

// ---------------------------------------------------------------- segurança
// Sempre que um texto digitado pelo usuário for inserido no HTML, passe por esc().
// Sem isso, alguém poderia cadastrar um cliente chamado "<script>..." e executar código (XSS).
export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------------------------------------------------------- dinheiro
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const money = (cents) => BRL.format((cents || 0) / 100);

// "1.234,56" ou "1234.56" ou "1234" -> 123456 (centavos). Retorna NaN se inválido.
export function parseMoney(text) {
  let s = String(text ?? "").trim().replace(/[R$\s]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(parseFloat(s) * 100);
}
export const centsToInput = (cents) => (cents ? (cents / 100).toFixed(2).replace(".", ",") : "");

// ---------------------------------------------------------------- datas
// Trabalhamos com texto ISO "AAAA-MM-DD" em horário local, evitando surpresas de fuso.
const pad = (n) => String(n).padStart(2, "0");
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
export const todayISO = () => toISO(new Date());
export const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
export const monthOf = (iso) => iso.slice(0, 7);
export function addMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export const fmtDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
export const fmtDateShort = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—");
export const monthLabel = (ym, style = "long") => {
  const [y, m] = ym.split("-").map(Number);
  const text = new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: style, year: "numeric" });
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export const monthShort = (ym) =>
  new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)
    .toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
export const weekdayLabel = (iso, style = "long") => fromISO(iso).toLocaleDateString("pt-BR", { weekday: style });
export const longDate = (iso) =>
  fromISO(iso).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

// Classifica um item da agenda: atrasado, hoje, próximo (até 2 dias) ou nada.
export function urgency(item, today = todayISO()) {
  if (item.status !== "pendente") return null;
  if (item.date < today) return "late";
  if (item.date === today) return "today";
  if (item.date <= addDays(today, 2)) return "soon";
  return null;
}
export const urgencyTag = (u) =>
  ({ late: `<span class="tag tag--danger">Atrasado</span>`, today: `<span class="tag tag--info">Hoje</span>`,
     soon: `<span class="tag tag--warn">Em breve</span>` }[u] || "");

// ---------------------------------------------------------------- rótulos
export const kindLabel = (k) => ({ compromisso: "Compromisso", tarefa: "Tarefa", prazo: "Prazo" }[k] || k);
export const statusClass = (s) => ({
  Aguardando: "s-wait", Aprovado: "s-ok", "Em produção": "s-prod", Pronto: "s-ready", Entregue: "s-done", Cancelado: "s-cancel",
}[s] || "");
export const statusBadge = (s) => `<span class="badge ${statusClass(s)}">${esc(s)}</span>`;
export const resultClass = (cents) => (cents < 0 ? "is-negative" : cents > 0 ? "is-positive" : "");

export const emptyState = (text, action = "") =>
  `<div class="empty"><p>${esc(text)}</p>${action}</div>`;

export function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export const options = (list, selected, { empty } = {}) =>
  (empty !== undefined ? `<option value="">${esc(empty)}</option>` : "") +
  list.map((o) => {
    const [value, label] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(value)}" ${String(value) === String(selected ?? "") ? "selected" : ""}>${esc(label)}</option>`;
  }).join("");

// ---------------------------------------------------------------- avisos (toast)
export function toast(message, type = "ok") {
  const box = document.getElementById("toasts");
  const el = document.createElement("div");
  el.className = `toast toast--${type}`;
  el.textContent = message;
  box.append(el);
  setTimeout(() => el.classList.add("is-hiding"), 3200);
  setTimeout(() => el.remove(), 3600);
}

// ---------------------------------------------------------------- janelas (modais)
// Usa o elemento nativo <dialog>, que já cuida de foco, tecla Esc e acessibilidade.
// onSubmit(form) deve retornar o valor salvo; se lançar erro, ele aparece no formulário.
export function openModal({ title, body, submitLabel = "Salvar", onSubmit, onOpen, danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "modal";
    dialog.innerHTML = `
      <form class="modal__form" novalidate>
        <header class="modal__header">
          <h2>${esc(title)}</h2>
          <button type="button" class="icon-btn" data-close aria-label="Fechar">✕</button>
        </header>
        <div class="modal__body">${body}</div>
        <p class="form-error" hidden></p>
        ${onSubmit ? `<footer class="modal__footer">
          <button type="button" class="btn btn--ghost" data-close>Cancelar</button>
          <button type="submit" class="btn ${danger ? "btn--danger" : "btn--primary"}">${esc(submitLabel)}</button>
        </footer>` : ""}
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector("form");
    let result = null;
    const close = (value = null) => { result = value; dialog.close(); };
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); });
    dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => close(null)));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!onSubmit) return;
      clearErrors(form);
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      try {
        const value = await onSubmit(form);
        if (value !== false) close(value ?? true);
      } catch (err) {
        showErrors(form, err);
      } finally {
        button.disabled = false;
      }
    });
    dialog.showModal();
    onOpen?.(dialog, close);
    dialog.querySelector("input:not([type=hidden]), select, textarea")?.focus();
  });
}

export function confirmDialog(message, { confirmLabel = "Excluir", danger = true } = {}) {
  return openModal({
    title: "Confirmar", body: `<p>${esc(message)}</p>`, submitLabel: confirmLabel, danger,
    onSubmit: async () => true,
  }).then(Boolean);
}

function clearErrors(form) {
  form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  form.querySelectorAll(".field-error").forEach((el) => el.remove());
  const general = form.querySelector(".form-error");
  general.hidden = true;
}

export function showErrors(form, err) {
  const fields = err.fields || {};
  let firstInvalid = null;
  Object.entries(fields).forEach(([name, message]) => {
    const input = form.querySelector(`[name="${name}"]`);
    if (!input) return;
    input.classList.add("is-invalid");
    const msg = document.createElement("small");
    msg.className = "field-error";
    msg.textContent = message;
    input.closest(".field")?.append(msg);
    firstInvalid ??= input;
  });
  const general = form.querySelector(".form-error");
  general.textContent = err.message || "Não foi possível salvar.";
  general.hidden = false;
  firstInvalid?.focus();
}

// Atalho para montar um campo de formulário com rótulo
export const field = (label, control, { hint = "", wide = false } = {}) =>
  `<label class="field ${wide ? "field--wide" : ""}"><span>${esc(label)}</span>${control}${hint ? `<small class="hint">${esc(hint)}</small>` : ""}</label>`;

// ---------------------------------------------------------------- gráfico de barras (SVG)
// Desenhado à mão para não depender de bibliotecas externas.
// data: [{ label, a, b }] — a = entradas, b = gastos (em centavos)
export function barChart(data, { height = 240, labels = ["Entradas", "Gastos"] } = {}) {
  const W = 640, H = height, padL = 56, padB = 28, padT = 12;
  const max = Math.max(1, ...data.flatMap((d) => [d.a, d.b]));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const plotH = H - padB - padT, plotW = W - padL - 8;
  const groupW = plotW / data.length, barW = Math.min(26, groupW / 3);
  const y = (v) => padT + plotH - (v / top) * plotH;
  let grid = "";
  for (let v = 0; v <= top; v += step) {
    grid += `<line x1="${padL}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" class="chart-grid"/>
             <text x="${padL - 8}" y="${y(v) + 4}" class="chart-axis" text-anchor="end">${compact(v)}</text>`;
  }
  const bars = data.map((d, i) => {
    const cx = padL + groupW * i + groupW / 2;
    return `<g>
      <title>${esc(d.label)}: ${labels[0]} ${money(d.a)} · ${labels[1]} ${money(d.b)}</title>
      <rect x="${cx - barW - 2}" y="${y(d.a)}" width="${barW}" height="${Math.max(0, plotH + padT - y(d.a))}" rx="4" class="bar-in"/>
      <rect x="${cx + 2}" y="${y(d.b)}" width="${barW}" height="${Math.max(0, plotH + padT - y(d.b))}" rx="4" class="bar-out"/>
      <text x="${cx}" y="${H - 8}" class="chart-axis" text-anchor="middle">${esc(d.label)}</text>
    </g>`;
  }).join("");
  return `<div class="chart">
    <div class="chart-legend"><span class="dot dot--in"></span>${labels[0]}<span class="dot dot--out"></span>${labels[1]}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de ${labels[0].toLowerCase()} e ${labels[1].toLowerCase()} por mês">${grid}${bars}</svg>
  </div>`;
}

function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || pow * 10;
}
function compact(cents) {
  const v = cents / 100;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace(".", ",")} mi`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(".", ",")} mil`;
  return String(Math.round(v));
}

// Baixa um arquivo vindo da API (CSV ou JSON)
export function download(url) {
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  document.body.append(a);
  a.click();
  a.remove();
}
