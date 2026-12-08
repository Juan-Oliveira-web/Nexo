// Equipe e dados: funcionários (permissões básicas) e backup/restauração.
import { api } from "../api.js";
import { isOwner, state } from "../state.js";
import { confirmDialog, emptyState, esc, field, openModal, toast } from "../ui.js";

export async function render(el, ctx) {
  if (!isOwner()) {
    el.innerHTML = `<div class="page-head"><div><h1>Sua conta</h1></div></div>
      <article class="panel"><dl class="details">
        <dt>Nome</dt><dd>${esc(state.user.name)}</dd><dt>E-mail</dt><dd>${esc(state.user.email)}</dd>
        <dt>Empresa</dt><dd>${esc(state.company.name)}</dd><dt>Perfil</dt><dd>Funcionário</dd></dl>
        <p class="muted">Funcionários cadastram e consultam clientes, pedidos e agenda. Números financeiros, relatórios,
        exclusão de clientes e pedidos e o backup ficam restritos ao proprietário.</p></article>`;
    return;
  }

  const { items } = await api("/api/team");
  el.innerHTML = `
  <div class="page-head"><div><h1>Equipe e dados</h1><p class="muted">${esc(state.company.name)}</p></div></div>

  <section class="grid-2">
    <article class="panel">
      <header class="panel__head"><h2>Equipe</h2><button class="btn btn--primary btn--sm" id="add">+ Funcionário</button></header>
      <ul class="list">${items.map((u) => `<li class="list__item ${u.active ? "" : "is-done"}">
        <div class="list__main"><strong>${esc(u.name)}</strong><small>${esc(u.email)} · ${u.role === "owner" ? "Proprietário" : "Funcionário"}${u.active ? "" : " · desativado"}</small></div>
        ${u.role === "employee" ? `<button class="btn btn--ghost btn--sm" data-toggle="${u.id}" data-active="${u.active ? 0 : 1}">${u.active ? "Desativar" : "Reativar"}</button>` : ""}
      </li>`).join("")}</ul>
      <p class="muted small">Funcionários podem cadastrar clientes, pedidos e compromissos, mas não veem o financeiro,
      os relatórios nem excluem clientes ou pedidos.</p>
    </article>

    <article class="panel">
      <header class="panel__head"><h2>Backup e recuperação</h2></header>
      <p>Baixe uma cópia completa dos dados da empresa (clientes, pedidos, histórico, agenda e financeiro) em um arquivo JSON.
      Guarde-o em local seguro: ele contém dados pessoais dos seus clientes.</p>
      <div class="stack">
        <button class="btn btn--primary" id="backup">Baixar backup</button>
        <label class="btn btn--ghost file-btn">Restaurar a partir de arquivo…<input type="file" id="restore" accept="application/json,.json" hidden></label>
      </div>
      <p class="muted small">A restauração substitui todos os dados atuais da empresa pelos do arquivo. Contas de usuários não são alteradas.</p>
    </article>
  </section>`;

  el.querySelector("#add").addEventListener("click", async () => {
    const saved = await openModal({
      title: "Novo funcionário",
      body: `<div class="form-grid">
        ${field("Nome *", `<input name="name" required maxlength="80">`, { wide: true })}
        ${field("E-mail de acesso *", `<input name="email" type="email" required>`, { wide: true })}
        ${field("Senha inicial *", `<input name="password" type="text" minlength="8" autocomplete="off">`,
          { wide: true, hint: "Mínimo de 8 caracteres. Repasse ao funcionário de forma segura." })}
      </div>`,
      onSubmit: (form) => api("/api/team", { method: "POST", body: Object.fromEntries(new FormData(form)) }),
    });
    if (saved) { toast("Funcionário adicionado."); ctx.refresh(); }
  });
  el.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", async () => {
    await api(`/api/team/${b.dataset.toggle}`, { method: "PUT", body: { active: b.dataset.active === "1" } });
    toast("Acesso atualizado."); ctx.refresh();
  }));

  el.querySelector("#backup").addEventListener("click", async () => {
    const data = await api("/api/backup");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `nexo-backup-${data.exported_at.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Backup baixado.");
  });
  el.querySelector("#restore").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast("Arquivo inválido.", "error"); }
    if (!(await confirmDialog("Restaurar este backup? Todos os dados atuais da empresa serão substituídos.", { confirmLabel: "Restaurar" }))) return;
    try {
      const res = await api("/api/restore", { method: "POST", body: data });
      toast(`Backup restaurado: ${res.counts.clients} clientes, ${res.counts.orders} pedidos, ${res.counts.transactions} registros financeiros.`);
    } catch (err) { toast(err.message, "error"); }
  });
}
