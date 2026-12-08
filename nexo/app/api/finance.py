"""
Financeiro: entradas e gastos.

Regra central do caixa: resultado = entradas RECEBIDAS - gastos REGISTRADOS.
Pedidos não pagos não aparecem aqui; só os pagamentos efetivamente recebidos.
"""
from ..router import route
from ..validation import ApiError, Validator, parse_iso_date
from .common import (PAYMENT_METHODS, TRANSACTION_TYPES, brl, check_links, ensure_within_balance, log_order,
                     owned, rows)

BASE_SELECT = """
    SELECT t.*, c.name AS client_name, o.description AS order_description
    FROM transactions t
    LEFT JOIN clients c ON c.id = t.client_id
    LEFT JOIN orders o ON o.id = t.order_id
"""


def _validate(ctx, exclude_tx=None):
    v = Validator(ctx.body)
    data = {
        "type": v.choice("type", "Tipo", TRANSACTION_TYPES, required=True),
        "date": v.date("date", "Data", required=True),
        "description": v.text("description", "Descrição", required=True, min_len=2, max_len=200),
        "category": v.text("category", "Categoria", required=True, max_len=60),
        "amount_cents": v.money("amount_cents", "Valor", required=True, positive=True),
        "method": v.choice("method", "Forma de pagamento", PAYMENT_METHODS, required=True),
        "client_id": v.optional_id("client_id"),
        "order_id": v.optional_id("order_id"),
    }
    v.done()
    order = check_links(ctx.conn, ctx, data["client_id"], data["order_id"])
    if order:
        if data["client_id"] is None:
            data["client_id"] = order["client_id"]
        if data["type"] == "entrada":
            ensure_within_balance(ctx.conn, order, data["amount_cents"], exclude_tx)
    return data


def _filters(ctx):
    sql, params = " WHERE t.company_id = ?", [ctx.company_id]
    start, end = parse_iso_date(ctx.qs("from")), parse_iso_date(ctx.qs("to"))
    if start:
        sql += " AND t.date >= ?"
        params.append(start.isoformat())
    if end:
        sql += " AND t.date <= ?"
        params.append(end.isoformat())
    if ctx.qs("type") in TRANSACTION_TYPES:
        sql += " AND t.type = ?"
        params.append(ctx.qs("type"))
    if ctx.qs("category"):
        sql += " AND t.category = ?"
        params.append(ctx.qs("category"))
    q = (ctx.qs("q") or "").strip()
    if q:
        sql += " AND (t.description LIKE ? OR c.name LIKE ?)"
        params += [f"%{q}%", f"%{q}%"]
    return sql, params


def query_transactions(ctx):
    where, params = _filters(ctx)
    return rows(ctx.conn.execute(BASE_SELECT + where + " ORDER BY t.date DESC, t.id DESC", params))


def _load(ctx, tx_id):
    row = ctx.conn.execute(BASE_SELECT + " WHERE t.id = ? AND t.company_id = ?",
                           (tx_id, ctx.company_id)).fetchone()
    if row is None:
        raise ApiError(404, "Registro financeiro não encontrado.")
    return dict(row)


@route("GET", "/api/transactions", owner_only=True)
def list_transactions(ctx):
    items = query_transactions(ctx)
    total_in = sum(i["amount_cents"] for i in items if i["type"] == "entrada")
    total_out = sum(i["amount_cents"] for i in items if i["type"] == "gasto")
    return {"items": items,
            "summary": {"in_cents": total_in, "out_cents": total_out, "result_cents": total_in - total_out}}


@route("POST", "/api/transactions", owner_only=True)
def create_transaction(ctx):
    d = _validate(ctx)
    new_id = ctx.conn.execute(
        """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method,
                                     client_id, order_id, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (ctx.company_id, d["type"], d["date"], d["description"], d["category"], d["amount_cents"], d["method"],
         d["client_id"], d["order_id"], ctx.user["id"])).lastrowid
    if d["order_id"] and d["type"] == "entrada":
        log_order(ctx.conn, ctx, d["order_id"], f"Pagamento de {brl(d['amount_cents'])} registrado no financeiro.")
    return _load(ctx, new_id)


@route("PUT", r"/api/transactions/(\d+)", owner_only=True)
def update_transaction(ctx, tx_id):
    old = owned(ctx.conn, "transactions", tx_id, ctx.company_id)
    d = _validate(ctx, exclude_tx=tx_id)
    ctx.conn.execute(
        """UPDATE transactions SET type = ?, date = ?, description = ?, category = ?, amount_cents = ?, method = ?,
           client_id = ?, order_id = ?, updated_at = datetime('now', 'localtime') WHERE id = ? AND company_id = ?""",
        (d["type"], d["date"], d["description"], d["category"], d["amount_cents"], d["method"], d["client_id"],
         d["order_id"], tx_id, ctx.company_id))
    if old["order_id"] and old["type"] == "entrada" and old["amount_cents"] != d["amount_cents"]:
        log_order(ctx.conn, ctx, old["order_id"],
                  f"Pagamento corrigido de {brl(old['amount_cents'])} para {brl(d['amount_cents'])}.")
    return _load(ctx, tx_id)


@route("DELETE", r"/api/transactions/(\d+)", owner_only=True)
def delete_transaction(ctx, tx_id):
    old = owned(ctx.conn, "transactions", tx_id, ctx.company_id)
    ctx.conn.execute("DELETE FROM transactions WHERE id = ? AND company_id = ?", (tx_id, ctx.company_id))
    if old["order_id"] and old["type"] == "entrada":
        log_order(ctx.conn, ctx, old["order_id"], f"Pagamento de {brl(old['amount_cents'])} excluído.")
    return {"ok": True}
