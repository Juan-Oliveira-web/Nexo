// Ponto de partida da interface: login, estrutura da página (layout) e navegação.
//
// Navegação por "hash": o endereço muda para /#/pedidos, /#/clientes/3 etc.
// O navegador não recarrega a página; apenas trocamos o conteúdo da área principal.
import { api, setUnauthorizedHandler } from "./api.js";
import { openNewRecord } from "./forms.js";
import { startReminders, stopReminders } from "./reminders.js";
import { isOwner, state } from "./state.js";
import { esc, showErrors, toast, todayISO } from "./ui.js";
import * as dashboard from "./views/dashboard.js";
import * as agenda from "./views/agenda.js";
import * as orders from "./views/orders.js";
import * as clients from "./views/clients.js";
import * as finance from "./views/finance.js";
import * as reports from "./views/reports.js";
import * as settings from "./views/settings.js";

const root = document.getElementById("app");

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.7-3.5 3.3-5.5 6.5-5.5s5.8 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .8 3.2 2.6 3.5 5.2"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
};
const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// Rotas: padrão do endereço -> módulo da tela. "owner" esconde a tela de funcionários.
const NAV = [
  { path: "", label: "Visão geral", icon: "home", view: dashboard },
  { path: "agenda", label: "Agenda", icon: "calendar", view: agenda },
  { path: "pedidos", label: "Pedidos", icon: "box", view: orders },
  { path: "clientes", label: "Clientes", icon: "users", view: clients },
  { path: "financeiro", label: "Financeiro", icon: "wallet", view: finance, owner: true },
  { path: "relatorios", label: "Relatórios", icon: "chart", view: reports, owner: true },
];
const EXTRA = [{ path: "configuracoes", label: "Equipe e dados", icon: "gear", view: settings }];

export const logo = (light = true) => `
  <span class="logo ${light ? "logo--light" : ""}">
    <svg viewBox="0 0 32 32" class="logo__mark" aria-hidden="true"><rect width="32" height="32" rx="8"/>
      <path d="M9 24V12.5h3.6v1.7c.9-1.3 2.3-2 4-2 2.9 0 4.4 1.8 4.4 5V24h-3.7v-6.3c0-1.6-.7-2.4-2-2.4-1.5 0-2.6 1-2.6 2.9V24z"/></svg>
    <span class="logo__text">Nexo</span>
  </span>`;

// ---------------------------------------------------------------- inicialização
async function boot() {
  setUnauthorizedHandler(() => { stopReminders(); state.user = null; renderAuth("Sua sessão expirou. Entre novamente."); });
  try {
    const me = await api("/api/me");
    Object.assign(state, me);
    renderShell();
  } catch (err) {
    if (err.status === 401) renderAuth();
    else root.innerHTML = `<div class="boot"><p>${esc(err.message)}</p></div>`;
  }
}

// ---------------------------------------------------------------- tela de acesso
function renderAuth(notice = "") {
  window.location.hash = "";
  root.innerHTML = `
  <main class="auth">
    <section class="auth__brand">
      ${logo(true)}
      <h1>Agenda, clientes, pedidos e finanças em um só lugar.</h1>
      <p>Registre em segundos o que hoje fica espalhado em cadernos e planilhas, e saiba quanto entrou, quanto saiu e o que precisa ser feito.</p>
    </section>
    <section class="auth__panel">
      ${notice ? `<p class="notice">${esc(notice)}</p>` : ""}
      <div class="tabs" role="tablist">
        <button class="tab is-active" data-tab="login" role="tab">Entrar</button>
        <button class="tab" data-tab="register" role="tab">Criar conta</button>
      </div>
      <form id="login-form" class="auth__form" novalidate>
        <label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="username" required></label>
        <label class="field"><span>Senha</span><input name="password" type="password" autocomplete="current-password" required></label>
        <p class="form-error" hidden></p>
        <button class="btn btn--primary btn--block" type="submit">Entrar</button>
      </form>
      <form id="register-form" class="auth__form" hidden novalidate>
        <label class="field"><span>Nome da empresa</span><input name="company_name" required maxlength="80"></label>
        <label class="field"><span>Seu nome</span><input name="name" required maxlength="80" autocomplete="name"></label>
        <label class="field"><span>E-mail</span><input name="email" type="email" required autocomplete="email"></label>
        <label class="field"><span>Senha (mínimo 8 caracteres)</span><input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
        <p class="form-error" hidden></p>
        <button class="btn btn--primary btn--block" type="submit">Criar conta</button>
      </form>
      <div class="auth__demo">
        <span>ou</span>
        <button class="btn btn--accent btn--block" id="demo-btn" type="button">Experimentar com dados demonstrativos</button>
        <small>Cria uma empresa fictícia já preenchida. Os números são apenas exemplos.</small>
      </div>
    </section>
  </main>`;

  root.querySelectorAll("[data-tab]").forEach((tab) => tab.addEventListener("click", () => {
    root.querySelectorAll("[data-tab]").forEach((t) => t.classList.toggle("is-active", t === tab));
    root.querySelector("#login-form").hidden = tab.dataset.tab !== "login";
    root.querySelector("#register-form").hidden = tab.dataset.tab !== "register";
  }));

  const submit = (formId, path) => root.querySelector(formId).addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    form.querySelector(".form-error").hidden = true;
    form.querySelectorAll(".field-error").forEach((el) => el.remove());
    try {
      await api(path, { method: "POST", body: Object.fromEntries(new FormData(form)) });
      boot();
    } catch (err) { showErrors(form, err); }
  });
  submit("#login-form", "/api/auth/login");
  submit("#register-form", "/api/auth/register");

  root.querySelector("#demo-btn").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      const res = await api(`/api/auth/demo?today=${todayISO()}`, { method: "POST", body: {} });
      sessionStorage.setItem("nexo-demo-credentials", `${res.email} / ${res.password}`);
      boot();
    } catch (err) { toast(err.message, "error"); e.currentTarget.disabled = false; }
  });
}

// ---------------------------------------------------------------- estrutura principal
function renderShell() {
  const items = NAV.filter((n) => !n.owner || isOwner());
  const link = (n) => `<a href="#/${n.path}" class="nav__link" data-path="${n.path}">${icon(n.icon)}<span>${n.label}</span></a>`;
  const initials = state.user.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const demoCreds = sessionStorage.getItem("nexo-demo-credentials");

  root.innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar__top">${logo(true)}
        <button class="icon-btn icon-btn--light sidebar__close" id="nav-close" aria-label="Fechar menu">✕</button></div>
      <nav class="nav" aria-label="Principal">${items.map(link).join("")}</nav>
      <div class="sidebar__bottom">
        <nav class="nav">${EXTRA.map(link).join("")}</nav>
        <div class="user-chip">
          <span class="avatar">${esc(initials)}</span>
          <span class="user-chip__text"><strong>${esc(state.user.name)}</strong><small>${esc(state.company.name)} · ${isOwner() ? "Proprietário" : "Funcionário"}</small></span>
        </div>
        <button class="btn btn--ghost-light btn--block" id="logout">Sair</button>
      </div>
    </aside>
    <div class="backdrop" id="backdrop"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn" id="nav-open" aria-label="Abrir menu"><svg class="ico" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
        ${logo(false)}
        <button class="btn btn--accent btn--sm" id="topbar-new">+ Novo</button>
      </header>
      ${state.company.is_demo ? `<div class="demo-banner">
        <strong>Modo demonstração.</strong> Todos os números e nomes são fictícios.
        ${demoCreds ? `Para voltar depois, use <code>${esc(demoCreds)}</code>.` : ""}</div>` : ""}
      <main class="content" id="view"></main>
    </div>
  </div>`;

  const sidebar = root.querySelector("#sidebar");
  const toggleNav = (open) => { sidebar.classList.toggle("is-open", open); root.querySelector("#backdrop").classList.toggle("is-open", open); };
  root.querySelector("#nav-open").addEventListener("click", () => toggleNav(true));
  root.querySelector("#nav-close").addEventListener("click", () => toggleNav(false));
  root.querySelector("#backdrop").addEventListener("click", () => toggleNav(false));
  sidebar.addEventListener("click", (e) => { if (e.target.closest(".nav__link")) toggleNav(false); });
  root.querySelector("#topbar-new").addEventListener("click", () => openNewRecord(refreshAfterSave));
  root.querySelector("#logout").addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST", body: {} }).catch(() => {});
    stopReminders();
    sessionStorage.removeItem("nexo-demo-credentials");
    state.user = null;
    renderAuth();
  });

  window.onhashchange = route;
  route();
  startReminders();
}

// ---------------------------------------------------------------- roteamento
let current = null;
async function route() {
  if (!state.user) return;
  const [section = "", param] = window.location.hash.replace(/^#\/?/, "").split("/");
  const entry = [...NAV, ...EXTRA].find((n) => n.path === section && (!n.owner || isOwner())) || NAV[0];
  root.querySelectorAll(".nav__link").forEach((a) => a.classList.toggle("is-active", a.dataset.path === entry.path));
  const view = root.querySelector("#view");
  current = { entry, param };
  view.innerHTML = `<div class="loading">Carregando…</div>`;
  try {
    await entry.view.render(view, { param, refresh: route, newRecord: () => openNewRecord(refreshAfterSave) });
    document.title = `${entry.label} · Nexo`;
  } catch (err) {
    if (err.status !== 401) view.innerHTML = `<div class="empty"><p>${esc(err.message)}</p></div>`;
  }
  view.focus?.();
}

// Depois de salvar algo pelo botão "Novo", redesenha a tela atual para os totais ficarem atualizados.
async function refreshAfterSave() {
  toast("Registro salvo.");
  // As categorias usadas podem ter mudado
  const me = await api("/api/me").catch(() => null);
  if (me) state.options = me.options;
  if (current) route();
}

boot();
