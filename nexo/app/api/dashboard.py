"""Painel inicial: tudo calculado a partir dos registros da própria empresa."""
from datetime import timedelta

from ..router import route
from ..validation import ApiError, parse_month
from .common import OPEN_STATUSES, PAID_SQL, month_bounds, rows, shift_month, today_from


def month_totals(conn, company_id, start, end):
    """Entradas recebidas e gastos registrados no intervalo [start, end)."""
    row = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN type = 'entrada' THEN amount_cents END), 0) AS in_cents,
            COALESCE(SUM(CASE WHEN type = 'gasto'   THEN amount_cents END), 0) AS out_cents
        FROM transactions WHERE company_id = ? AND date >= ? AND date < ?
        """,
        (company_id, start, end),
    ).fetchone()
    return {"in_cents": row["in_cents"], "out_cents": row["out_cents"],
            "result_cents": row["in_cents"] - row["out_cents"]}


@route("GET", "/api/dashboard")
def dashboard(ctx):
    today = today_from(ctx)
    ym = parse_month(ctx.qs("month") or today.strftime("%Y-%m"))
    if ym is None:
        raise ApiError(400, "Período inválido.")
    year, month = ym
    cid = ctx.company_id
    conn = ctx.conn

    finance = None
    if ctx.is_owner:  # funcionários não veem números financeiros
        start, end = month_bounds(year, month)
        finance = month_totals(conn, cid, start, end)
        chart = []
        for delta in range(-5, 1):  # 6 meses terminando no mês escolhido
            y, m = shift_month(year, month, delta)
            s, e = month_bounds(y, m)
            totals = month_totals(conn, cid, s, e)
            chart.append({"month": f"{y:04d}-{m:02d}", **totals})
        finance["chart"] = chart

    placeholders = ",".join("?" * len(OPEN_STATUSES))
    in_progress = conn.execute(
        f"SELECT COUNT(*) FROM orders WHERE company_id = ? AND status IN ({placeholders})",
        (cid, *OPEN_STATUSES)).fetchone()[0]

    appt_sql = """
        SELECT a.*, c.name AS client_name, o.description AS order_description
        FROM appointments a
        LEFT JOIN clients c ON c.id = a.client_id
        LEFT JOIN orders o ON o.id = a.order_id
        WHERE a.company_id = ? {where}
        ORDER BY a.date, a.time IS NULL, a.time, a.id
    """
    today_iso = today.isoformat()
    agenda_today = rows(conn.execute(appt_sql.format(where="AND a.date = ? AND a.status != 'cancelado'"),
                                     (cid, today_iso)))
    overdue = rows(conn.execute(appt_sql.format(where="AND a.date < ? AND a.status = 'pendente'") + " LIMIT 10",
                                (cid, today_iso)))

    soon = (today + timedelta(days=3)).isoformat()
    due_soon = rows(conn.execute(
        f"""SELECT o.id, o.description, o.due_on, o.status, c.name AS client_name
            FROM orders o LEFT JOIN clients c ON c.id = o.client_id
            WHERE o.company_id = ? AND o.status IN ({placeholders}) AND o.due_on IS NOT NULL AND o.due_on <= ?
            ORDER BY o.due_on LIMIT 10""",
        (cid, *OPEN_STATUSES, soon)))

    recent_orders = rows(conn.execute(
        f"""SELECT o.id, o.description, o.total_cents, o.due_on, o.status, o.created_on,
                   c.name AS client_name, {PAID_SQL} AS paid_cents
            FROM orders o LEFT JOIN clients c ON c.id = o.client_id
            WHERE o.company_id = ?
            ORDER BY o.created_on DESC, o.id DESC LIMIT 8""",
        (cid,)))

    return {
        "month": f"{year:04d}-{month:02d}",
        "today": today_iso,
        "finance": finance,
        "orders_in_progress": in_progress,
        "agenda_today": agenda_today,
        "overdue": overdue,
        "orders_due_soon": due_soon,
        "recent_orders": recent_orders,
    }
