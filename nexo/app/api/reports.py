"""Relatórios mensais/anuais e exportação em CSV (abre no Excel)."""
import csv
import io
from datetime import date

from ..router import Response, route
from ..validation import ApiError
from .common import PAID_SQL, rows, today_from
from .finance import query_transactions


@route("GET", "/api/reports", owner_only=True)
def report(ctx):
    try:
        year = int(ctx.qs("year") or today_from(ctx).year)
    except ValueError:
        raise ApiError(400, "Ano inválido.")
    if not 2000 <= year <= 2100:
        raise ApiError(400, "Ano inválido.")
    cid = ctx.company_id

    by_month = {m: {"in_cents": 0, "out_cents": 0} for m in range(1, 13)}
    for r in ctx.conn.execute(
        """SELECT CAST(substr(date, 6, 2) AS INTEGER) AS m, type, SUM(amount_cents) AS total
           FROM transactions WHERE company_id = ? AND substr(date, 1, 4) = ? GROUP BY m, type""",
        (cid, str(year))):
        by_month[r["m"]]["in_cents" if r["type"] == "entrada" else "out_cents"] = r["total"]
    months = [{"month": f"{year}-{m:02d}", **v, "result_cents": v["in_cents"] - v["out_cents"]}
              for m, v in by_month.items()]

    total_in = sum(m["in_cents"] for m in months)
    total_out = sum(m["out_cents"] for m in months)

    month_filter = ctx.qs("month")  # distribuição por categoria de um mês específico (opcional)
    cat_sql = "SELECT category, SUM(amount_cents) AS total FROM transactions WHERE company_id = ? AND type = 'gasto'"
    cat_params = [cid]
    if month_filter and len(month_filter) == 7 and month_filter.startswith(str(year)):
        cat_sql += " AND substr(date, 1, 7) = ?"
        cat_params.append(month_filter)
    else:
        cat_sql += " AND substr(date, 1, 4) = ?"
        cat_params.append(str(year))
    categories = rows(ctx.conn.execute(cat_sql + " GROUP BY category ORDER BY total DESC", cat_params))

    years = sorted({int(r[0]) for r in ctx.conn.execute(
        "SELECT DISTINCT substr(date, 1, 4) FROM transactions WHERE company_id = ?", (cid,))} | {year, date.today().year})

    return {"year": year, "years": years, "months": months,
            "totals": {"in_cents": total_in, "out_cents": total_out, "result_cents": total_in - total_out},
            "expense_categories": categories}


# ---------------------------------------------------------------- exportação
def _safe(value):
    """Evita "injeção de fórmula": o Excel executaria um texto que começa com = + - @."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@") else text


def _money(cents):
    return f"{cents / 100:.2f}".replace(".", ",")


def _br_date(iso):
    return f"{iso[8:10]}/{iso[5:7]}/{iso[0:4]}" if iso else ""


@route("GET", r"/api/export/(transactions|clients|orders)\.csv", owner_only=True)
def export_csv(ctx, kind):
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";")  # ponto e vírgula: padrão do Excel em português
    if kind == "transactions":
        writer.writerow(["Data", "Tipo", "Descrição", "Categoria", "Valor (R$)", "Forma de pagamento", "Cliente", "Pedido"])
        for t in query_transactions(ctx):
            writer.writerow([_br_date(t["date"]), t["type"], _safe(t["description"]), _safe(t["category"]),
                             _money(t["amount_cents"]), t["method"], _safe(t["client_name"]),
                             f"#{t['order_id']}" if t["order_id"] else ""])
    elif kind == "clients":
        writer.writerow(["Nome", "Telefone", "E-mail", "Observações", "Cadastrado em"])
        for c in ctx.conn.execute("SELECT * FROM clients WHERE company_id = ? ORDER BY name", (ctx.company_id,)):
            writer.writerow([_safe(c["name"]), _safe(c["phone"]), _safe(c["email"]), _safe(c["notes"]), c["created_at"]])
    else:
        writer.writerow(["Pedido", "Data", "Cliente", "Descrição", "Status", "Prazo", "Valor total (R$)", "Recebido (R$)"])
        for o in ctx.conn.execute(
            f"""SELECT o.*, c.name AS client_name, {PAID_SQL} AS paid_cents FROM orders o
                LEFT JOIN clients c ON c.id = o.client_id WHERE o.company_id = ? ORDER BY o.id""", (ctx.company_id,)):
            writer.writerow([f"#{o['id']}", _br_date(o["created_on"]), _safe(o["client_name"]), _safe(o["description"]),
                             o["status"], _br_date(o["due_on"]), _money(o["total_cents"]), _money(o["paid_cents"])])

    body = ("﻿" + buffer.getvalue()).encode("utf-8")  # BOM: faz o Excel reconhecer acentos
    filename = f"nexo-{kind}-{date.today().isoformat()}.csv"
    return Response(200, body, "text/csv; charset=utf-8",
                    {"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"})
