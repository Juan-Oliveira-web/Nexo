"""Equipe (funcionários) e backup/restauração dos dados da empresa."""
from datetime import datetime

from .. import security
from ..router import route
from ..validation import ApiError, Validator
from .common import rows

BACKUP_VERSION = 1
BACKUP_TABLES = ["clients", "orders", "order_history", "appointments", "transactions"]


# ------------------------------------------------------------------- equipe
@route("GET", "/api/team", owner_only=True)
def list_team(ctx):
    return {"items": rows(ctx.conn.execute(
        "SELECT id, name, email, role, active, created_at FROM users WHERE company_id = ? ORDER BY role DESC, name",
        (ctx.company_id,)))}


@route("POST", "/api/team", owner_only=True)
def add_member(ctx):
    v = Validator(ctx.body)
    name = v.text("name", "Nome", required=True, min_len=2, max_len=80)
    email = v.email("email", required=True)
    password = v.password("password", "Senha inicial")
    v.done()
    if ctx.conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        raise ApiError(409, "Este e-mail já está em uso.", {"email": "E-mail já cadastrado."})
    ctx.conn.execute(
        "INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, 'employee')",
        (ctx.company_id, name, email, security.hash_password(password)))
    return list_team(ctx)


@route("PUT", r"/api/team/(\d+)", owner_only=True)
def toggle_member(ctx, user_id):
    member = ctx.conn.execute("SELECT * FROM users WHERE id = ? AND company_id = ?",
                              (user_id, ctx.company_id)).fetchone()
    if member is None:
        raise ApiError(404, "Usuário não encontrado.")
    if member["role"] == "owner":
        raise ApiError(400, "O acesso do proprietário não pode ser desativado.")
    active = 1 if ctx.body.get("active") else 0
    ctx.conn.execute("UPDATE users SET active = ? WHERE id = ?", (active, user_id))
    if not active:
        security.delete_user_sessions(ctx.conn, user_id)  # derruba as sessões abertas
    return list_team(ctx)


# ------------------------------------------------------------------- backup
@route("GET", "/api/backup", owner_only=True)
def backup(ctx):
    data = {"app": "nexo", "version": BACKUP_VERSION,
            "exported_at": datetime.now().isoformat(timespec="seconds")}
    for table in BACKUP_TABLES:
        data[table] = rows(ctx.conn.execute(f"SELECT * FROM {table} WHERE company_id = ? ORDER BY id",
                                            (ctx.company_id,)))
    return data


@route("POST", "/api/restore", owner_only=True)
def restore(ctx):
    """
    Substitui TODOS os dados da empresa pelos do arquivo de backup.
    Os IDs são renumerados (mapeados) para não colidir com outras empresas.
    Tudo acontece em uma única transação: se algo falhar, nada é alterado.
    """
    data = ctx.body
    if data.get("app") != "nexo" or data.get("version") != BACKUP_VERSION:
        raise ApiError(400, "Arquivo de backup inválido ou de versão incompatível.")
    if not all(isinstance(data.get(t), list) for t in BACKUP_TABLES):
        raise ApiError(400, "Arquivo de backup incompleto.")

    conn, cid, uid = ctx.conn, ctx.company_id, ctx.user["id"]
    for table in reversed(BACKUP_TABLES):
        conn.execute(f"DELETE FROM {table} WHERE company_id = ?", (cid,))

    def get(record, key, default=None):
        return record.get(key, default) if isinstance(record, dict) else default

    try:
        client_map, order_map = {}, {}
        for c in data["clients"]:
            client_map[get(c, "id")] = conn.execute(
                "INSERT INTO clients (company_id, name, phone, email, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (cid, str(get(c, "name", ""))[:120], str(get(c, "phone", ""))[:30], str(get(c, "email", ""))[:120],
                 str(get(c, "notes", ""))[:2000], get(c, "created_at"))).lastrowid
        for o in data["orders"]:
            order_map[get(o, "id")] = conn.execute(
                """INSERT INTO orders (company_id, client_id, description, total_cents, created_on, due_on, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (cid, client_map.get(get(o, "client_id")), str(get(o, "description", ""))[:300],
                 int(get(o, "total_cents", 0)), get(o, "created_on"), get(o, "due_on"), get(o, "status"))).lastrowid
        for h in data["order_history"]:
            if get(h, "order_id") in order_map:
                conn.execute(
                    "INSERT INTO order_history (company_id, order_id, user_id, message, created_at) VALUES (?, ?, ?, ?, ?)",
                    (cid, order_map[get(h, "order_id")], uid, str(get(h, "message", "")), get(h, "created_at")))
        for a in data["appointments"]:
            conn.execute(
                """INSERT INTO appointments (company_id, kind, title, date, time, notes, status, client_id, order_id,
                                             remind_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (cid, get(a, "kind"), str(get(a, "title", ""))[:150], get(a, "date"), get(a, "time"),
                 str(get(a, "notes", "")), get(a, "status", "pendente"), client_map.get(get(a, "client_id")),
                 order_map.get(get(a, "order_id")), get(a, "remind_minutes")))
        for t in data["transactions"]:
            conn.execute(
                """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method,
                                             client_id, order_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (cid, get(t, "type"), get(t, "date"), str(get(t, "description", ""))[:200],
                 str(get(t, "category", ""))[:60], int(get(t, "amount_cents", 0)), get(t, "method"),
                 client_map.get(get(t, "client_id")), order_map.get(get(t, "order_id")), uid))
    except Exception as exc:  # qualquer dado inconsistente cancela a restauração inteira
        raise ApiError(400, f"Não foi possível restaurar: dados inconsistentes no arquivo ({type(exc).__name__}).")

    return {"ok": True, "counts": {t: len(data[t]) for t in BACKUP_TABLES}}
