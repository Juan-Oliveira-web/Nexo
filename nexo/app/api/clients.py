"""Clientes: cadastro, busca e histórico."""
from ..router import route
from ..validation import Validator
from .common import OPEN_STATUSES, PAID_SQL, owned, rows


def _validate(body):
    v = Validator(body)
    data = {
        "name": v.text("name", "Nome", required=True, min_len=2, max_len=120),
        "phone": v.text("phone", "Telefone", max_len=30),
        "email": v.email("email"),
        "notes": v.text("notes", "Observações", max_len=2000),
    }
    v.done()
    return data


@route("GET", "/api/clients")
def list_clients(ctx):
    q = (ctx.qs("q") or "").strip()
    placeholders = ",".join("?" * len(OPEN_STATUSES))
    sql = f"""
        SELECT c.*,
               (SELECT COUNT(*) FROM orders o WHERE o.client_id = c.id) AS orders_count,
               (SELECT COUNT(*) FROM orders o WHERE o.client_id = c.id AND o.status IN ({placeholders})) AS open_orders
        FROM clients c WHERE c.company_id = ?
    """
    params = [*OPEN_STATUSES, ctx.company_id]
    if q:
        sql += " AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)"
        like = f"%{q}%"
        params += [like, like, like]
    sql += " ORDER BY c.name COLLATE NOCASE"
    return {"items": rows(ctx.conn.execute(sql, params))}


@route("POST", "/api/clients")
def create_client(ctx):
    d = _validate(ctx.body)
    new_id = ctx.conn.execute(
        "INSERT INTO clients (company_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)",
        (ctx.company_id, d["name"], d["phone"], d["email"], d["notes"]),
    ).lastrowid
    return owned(ctx.conn, "clients", new_id, ctx.company_id)


@route("GET", r"/api/clients/(\d+)")
def get_client(ctx, client_id):
    client = owned(ctx.conn, "clients", client_id, ctx.company_id)
    client["orders"] = rows(ctx.conn.execute(
        f"SELECT o.*, {PAID_SQL} AS paid_cents FROM orders o WHERE o.client_id = ? ORDER BY o.created_on DESC, o.id DESC",
        (client_id,)))
    client["appointments"] = rows(ctx.conn.execute(
        "SELECT * FROM appointments WHERE client_id = ? ORDER BY date DESC, time DESC LIMIT 50", (client_id,)))
    client["transactions"] = rows(ctx.conn.execute(
        "SELECT * FROM transactions WHERE client_id = ? ORDER BY date DESC, id DESC LIMIT 50", (client_id,))
    ) if ctx.is_owner else None
    return client


@route("PUT", r"/api/clients/(\d+)")
def update_client(ctx, client_id):
    owned(ctx.conn, "clients", client_id, ctx.company_id)
    d = _validate(ctx.body)
    ctx.conn.execute(
        """UPDATE clients SET name = ?, phone = ?, email = ?, notes = ?, updated_at = datetime('now', 'localtime')
           WHERE id = ? AND company_id = ?""",
        (d["name"], d["phone"], d["email"], d["notes"], client_id, ctx.company_id))
    return owned(ctx.conn, "clients", client_id, ctx.company_id)


@route("DELETE", r"/api/clients/(\d+)", owner_only=True)
def delete_client(ctx, client_id):
    owned(ctx.conn, "clients", client_id, ctx.company_id)
    # Pedidos, compromissos e pagamentos continuam existindo, apenas sem cliente vinculado.
    ctx.conn.execute("DELETE FROM clients WHERE id = ? AND company_id = ?", (client_id, ctx.company_id))
    return {"ok": True}
