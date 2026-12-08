"""Pedidos: cadastro, status, histórico de alterações e pagamentos parciais."""
from datetime import date

from ..router import route
from ..validation import ApiError, Validator
from .common import (OPEN_STATUSES, ORDER_STATUSES, PAID_SQL, PAYMENT_METHODS, brl, check_links, ensure_within_balance,
                     log_order, owned, rows)

BASE_SELECT = f"""
    SELECT o.*, c.name AS client_name, {PAID_SQL} AS paid_cents
    FROM orders o LEFT JOIN clients c ON c.id = o.client_id
"""


def _validate(ctx):
    v = Validator(ctx.body)
    data = {
        "client_id": v.optional_id("client_id"),
        "description": v.text("description", "Descrição", required=True, min_len=2, max_len=300),
        "total_cents": v.money("total_cents", "Valor total", required=True),
        "created_on": v.date("created_on", "Data do pedido") or date.today().isoformat(),
        "due_on": v.date("due_on", "Prazo"),
        "status": v.choice("status", "Status", ORDER_STATUSES, default="Aguardando"),
    }
    v.done()
    check_links(ctx.conn, ctx, data["client_id"], None)
    return data


def _load(ctx, order_id):
    row = ctx.conn.execute(BASE_SELECT + " WHERE o.id = ? AND o.company_id = ?",
                           (order_id, ctx.company_id)).fetchone()
    if row is None:
        raise ApiError(404, "Pedido não encontrado.")
    return dict(row)


@route("GET", "/api/orders")
def list_orders(ctx):
    sql = BASE_SELECT + " WHERE o.company_id = ?"
    params = [ctx.company_id]
    status = ctx.qs("status")
    if status == "andamento":
        sql += f" AND o.status IN ({','.join('?' * len(OPEN_STATUSES))})"
        params += OPEN_STATUSES
    elif status in ORDER_STATUSES:
        sql += " AND o.status = ?"
        params.append(status)
    q = (ctx.qs("q") or "").strip()
    if q:
        sql += " AND (o.description LIKE ? OR c.name LIKE ? OR CAST(o.id AS TEXT) = ?)"
        params += [f"%{q}%", f"%{q}%", q.lstrip("#")]
    sql += " ORDER BY o.created_on DESC, o.id DESC"
    return {"items": rows(ctx.conn.execute(sql, params))}


@route("POST", "/api/orders")
def create_order(ctx):
    d = _validate(ctx)
    new_id = ctx.conn.execute(
        """INSERT INTO orders (company_id, client_id, description, total_cents, created_on, due_on, status)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (ctx.company_id, d["client_id"], d["description"], d["total_cents"], d["created_on"], d["due_on"], d["status"]),
    ).lastrowid
    log_order(ctx.conn, ctx, new_id, f"Pedido criado com status {d['status']} e valor {brl(d['total_cents'])}.")
    return _load(ctx, new_id)


@route("GET", r"/api/orders/(\d+)")
def get_order(ctx, order_id):
    order = _load(ctx, order_id)
    order["history"] = rows(ctx.conn.execute(
        """SELECT h.message, h.created_at, u.name AS user_name FROM order_history h
           LEFT JOIN users u ON u.id = h.user_id WHERE h.order_id = ? ORDER BY h.id DESC""", (order_id,)))
    order["payments"] = rows(ctx.conn.execute(
        "SELECT * FROM transactions WHERE order_id = ? AND type = 'entrada' ORDER BY date, id", (order_id,))
    ) if ctx.is_owner else None
    order["appointments"] = rows(ctx.conn.execute(
        "SELECT * FROM appointments WHERE order_id = ? ORDER BY date, time", (order_id,)))
    return order


@route("PUT", r"/api/orders/(\d+)")
def update_order(ctx, order_id):
    old = _load(ctx, order_id)
    d = _validate(ctx)
    if d["total_cents"] < old["paid_cents"]:
        raise ApiError(400, "O valor total não pode ser menor que o já recebido.",
                       {"total_cents": f"Já foram recebidos {brl(old['paid_cents'])} neste pedido."})

    # Registra no histórico apenas as mudanças relevantes
    changes = []
    if d["status"] != old["status"]:
        changes.append(f"Status alterado de {old['status']} para {d['status']}.")
    if d["total_cents"] != old["total_cents"]:
        changes.append(f"Valor alterado de {brl(old['total_cents'])} para {brl(d['total_cents'])}.")
    if d["due_on"] != old["due_on"]:
        fmt = lambda s: date.fromisoformat(s).strftime("%d/%m/%Y") if s else "sem prazo"  # noqa: E731
        changes.append(f"Prazo alterado de {fmt(old['due_on'])} para {fmt(d['due_on'])}.")
    if d["client_id"] != old["client_id"]:
        changes.append("Cliente do pedido alterado.")
    if d["description"] != old["description"]:
        changes.append("Descrição atualizada.")

    ctx.conn.execute(
        """UPDATE orders SET client_id = ?, description = ?, total_cents = ?, created_on = ?, due_on = ?,
           status = ?, updated_at = datetime('now', 'localtime') WHERE id = ? AND company_id = ?""",
        (d["client_id"], d["description"], d["total_cents"], d["created_on"], d["due_on"], d["status"],
         order_id, ctx.company_id))
    for message in changes:
        log_order(ctx.conn, ctx, order_id, message)
    return _load(ctx, order_id)


@route("DELETE", r"/api/orders/(\d+)", owner_only=True)
def delete_order(ctx, order_id):
    owned(ctx.conn, "orders", order_id, ctx.company_id)
    # Pagamentos já recebidos continuam no financeiro (o dinheiro entrou), só perdem o vínculo.
    ctx.conn.execute("DELETE FROM orders WHERE id = ? AND company_id = ?", (order_id, ctx.company_id))
    return {"ok": True}


@route("POST", r"/api/orders/(\d+)/payments", owner_only=True)
def add_payment(ctx, order_id):
    order = _load(ctx, order_id)
    if order["status"] == "Cancelado":
        raise ApiError(400, "Não é possível registrar pagamento em pedido cancelado.")
    v = Validator(ctx.body)
    amount = v.money("amount_cents", "Valor", required=True, positive=True)
    pay_date = v.date("date", "Data", required=True)
    method = v.choice("method", "Forma de pagamento", PAYMENT_METHODS, required=True)
    v.done()
    ensure_within_balance(ctx.conn, order, amount)
    ctx.conn.execute(
        """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method,
                                     client_id, order_id, created_by)
           VALUES (?, 'entrada', ?, ?, 'Vendas', ?, ?, ?, ?, ?)""",
        (ctx.company_id, pay_date, f"Pagamento do pedido #{order_id}: {order['description']}"[:200],
         amount, method, order["client_id"], order_id, ctx.user["id"]))
    remaining = order["total_cents"] - order["paid_cents"] - amount
    tail = "Pedido quitado." if remaining == 0 else f"Saldo em aberto: {brl(remaining)}."
    log_order(ctx.conn, ctx, order_id, f"Pagamento de {brl(amount)} recebido via {method}. {tail}")
    return get_order(ctx, order_id)
