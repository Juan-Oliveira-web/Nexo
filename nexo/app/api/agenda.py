"""Agenda: compromissos, tarefas e prazos."""
from datetime import timedelta

from ..router import route
from ..validation import ApiError, Validator, parse_iso_date
from .common import (APPOINTMENT_KINDS, APPOINTMENT_STATUSES, REMINDER_OPTIONS, check_links, owned, rows,
                     today_from)

BASE_SELECT = """
    SELECT a.*, c.name AS client_name, o.description AS order_description
    FROM appointments a
    LEFT JOIN clients c ON c.id = a.client_id
    LEFT JOIN orders o ON o.id = a.order_id
"""
ORDER_BY = " ORDER BY a.date, a.time IS NULL, a.time, a.id"


def _validate(ctx):
    v = Validator(ctx.body)
    data = {
        "kind": v.choice("kind", "Tipo", APPOINTMENT_KINDS, default="compromisso"),
        "title": v.text("title", "Título", required=True, min_len=2, max_len=150),
        "date": v.date("date", "Data", required=True),
        "time": v.time("time"),
        "notes": v.text("notes", "Observações", max_len=2000),
        "status": v.choice("status", "Status", APPOINTMENT_STATUSES, default="pendente"),
        "client_id": v.optional_id("client_id"),
        "order_id": v.optional_id("order_id"),
        "remind_minutes": None,
    }
    remind = ctx.body.get("remind_minutes")
    if remind not in (None, ""):
        try:
            remind = int(remind)
        except (TypeError, ValueError):
            remind = -1
        if remind not in REMINDER_OPTIONS:
            v.errors["remind_minutes"] = "Lembrete inválido."
        data["remind_minutes"] = remind
    v.done()
    order = check_links(ctx.conn, ctx, data["client_id"], data["order_id"])
    if order and data["client_id"] is None:
        data["client_id"] = order["client_id"]  # herda o cliente do pedido
    return data


def _load(ctx, appt_id):
    row = ctx.conn.execute(BASE_SELECT + " WHERE a.id = ? AND a.company_id = ?",
                           (appt_id, ctx.company_id)).fetchone()
    if row is None:
        raise ApiError(404, "Compromisso não encontrado.")
    return dict(row)


@route("GET", "/api/appointments")
def list_appointments(ctx):
    """Lista por intervalo de datas (from e to, inclusive)."""
    today = today_from(ctx)
    start = parse_iso_date(ctx.qs("from")) or today.replace(day=1)
    end = parse_iso_date(ctx.qs("to")) or (start + timedelta(days=31))
    if end < start or (end - start).days > 400:
        raise ApiError(400, "Intervalo de datas inválido.")
    items = rows(ctx.conn.execute(
        BASE_SELECT + " WHERE a.company_id = ? AND a.date BETWEEN ? AND ?" + ORDER_BY,
        (ctx.company_id, start.isoformat(), end.isoformat())))
    return {"items": items}


@route("GET", "/api/appointments/overdue")
def overdue(ctx):
    today = today_from(ctx).isoformat()
    return {"items": rows(ctx.conn.execute(
        BASE_SELECT + " WHERE a.company_id = ? AND a.date < ? AND a.status = 'pendente'" + ORDER_BY,
        (ctx.company_id, today)))}


@route("POST", "/api/appointments")
def create_appointment(ctx):
    d = _validate(ctx)
    new_id = ctx.conn.execute(
        """INSERT INTO appointments (company_id, kind, title, date, time, notes, status, client_id, order_id, remind_minutes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (ctx.company_id, d["kind"], d["title"], d["date"], d["time"], d["notes"], d["status"],
         d["client_id"], d["order_id"], d["remind_minutes"])).lastrowid
    return _load(ctx, new_id)


@route("PUT", r"/api/appointments/(\d+)")
def update_appointment(ctx, appt_id):
    owned(ctx.conn, "appointments", appt_id, ctx.company_id)
    d = _validate(ctx)
    ctx.conn.execute(
        """UPDATE appointments SET kind = ?, title = ?, date = ?, time = ?, notes = ?, status = ?, client_id = ?,
           order_id = ?, remind_minutes = ?, updated_at = datetime('now', 'localtime')
           WHERE id = ? AND company_id = ?""",
        (d["kind"], d["title"], d["date"], d["time"], d["notes"], d["status"], d["client_id"], d["order_id"],
         d["remind_minutes"], appt_id, ctx.company_id))
    return _load(ctx, appt_id)


@route("DELETE", r"/api/appointments/(\d+)")
def delete_appointment(ctx, appt_id):
    owned(ctx.conn, "appointments", appt_id, ctx.company_id)
    ctx.conn.execute("DELETE FROM appointments WHERE id = ? AND company_id = ?", (appt_id, ctx.company_id))
    return {"ok": True}
