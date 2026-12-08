"""Funções e constantes compartilhadas pelas rotas."""
from datetime import date

from ..validation import ApiError, parse_iso_date

ORDER_STATUSES = ["Aguardando", "Aprovado", "Em produção", "Pronto", "Entregue", "Cancelado"]
OPEN_STATUSES = ["Aguardando", "Aprovado", "Em produção", "Pronto"]  # "em andamento"

APPOINTMENT_KINDS = ["compromisso", "tarefa", "prazo"]
APPOINTMENT_STATUSES = ["pendente", "concluido", "cancelado"]
REMINDER_OPTIONS = [0, 15, 30, 60, 1440]  # minutos antes

TRANSACTION_TYPES = ["entrada", "gasto"]
PAYMENT_METHODS = ["PIX", "Dinheiro", "Cartão de débito", "Cartão de crédito", "Boleto", "Transferência", "Outro"]
DEFAULT_CATEGORIES = {
    "entrada": ["Vendas", "Serviços", "Outras entradas"],
    "gasto": ["Material", "Aluguel", "Energia e água", "Internet e telefone", "Transporte",
              "Marketing", "Salários", "Impostos e taxas", "Equipamentos", "Outros gastos"],
}

# Tabelas que podem ser consultadas por owned(); a lista fixa evita SQL montado com texto do usuário.
_TABLES = {"clients": "Cliente", "orders": "Pedido", "appointments": "Compromisso",
           "transactions": "Registro financeiro", "users": "Usuário"}

# Subconsulta reutilizada: quanto já foi pago em um pedido.
PAID_SQL = ("(SELECT COALESCE(SUM(t.amount_cents), 0) FROM transactions t "
            "WHERE t.order_id = o.id AND t.type = 'entrada')")


def rows(cursor) -> list[dict]:
    return [dict(r) for r in cursor.fetchall()]


def owned(conn, table: str, record_id, company_id: int) -> dict:
    """Busca um registro garantindo que ele pertence à empresa do usuário."""
    label = _TABLES[table]
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ? AND company_id = ?",
                       (record_id, company_id)).fetchone()
    if row is None:
        raise ApiError(404, f"{label} não encontrado.")
    return dict(row)


def check_links(conn, ctx, client_id, order_id, fields_prefix=""):
    """Confere se cliente/pedido relacionados existem e são da mesma empresa."""
    if client_id is not None:
        try:
            owned(conn, "clients", client_id, ctx.company_id)
        except ApiError:
            raise ApiError(400, "Cliente inválido.", {"client_id": "Cliente não encontrado."})
    if order_id is not None:
        try:
            return owned(conn, "orders", order_id, ctx.company_id)
        except ApiError:
            raise ApiError(400, "Pedido inválido.", {"order_id": "Pedido não encontrado."})
    return None


def today_from(ctx) -> date:
    """Usa a data do navegador (fuso do usuário) quando enviada; senão, a do servidor."""
    return parse_iso_date(ctx.qs("today")) or date.today()


def month_bounds(year: int, month: int) -> tuple[str, str]:
    """Primeiro dia do mês e primeiro dia do mês seguinte (intervalo semiaberto)."""
    start = date(year, month, 1)
    end = date(year + (month == 12), month % 12 + 1, 1)
    return start.isoformat(), end.isoformat()


def shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def brl(cents: int) -> str:
    """1234567 -> 'R$ 12.345,67'"""
    text = f"{abs(cents) / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{'-' if cents < 0 else ''}R$ {text}"


def log_order(conn, ctx, order_id: int, message: str) -> None:
    conn.execute(
        "INSERT INTO order_history (company_id, order_id, user_id, message) VALUES (?, ?, ?, ?)",
        (ctx.company_id, order_id, ctx.user["id"], message),
    )


def order_paid(conn, order_id: int, exclude_tx: int | None = None) -> int:
    sql = "SELECT COALESCE(SUM(amount_cents), 0) FROM transactions WHERE order_id = ? AND type = 'entrada'"
    params = [order_id]
    if exclude_tx:
        sql += " AND id != ?"
        params.append(exclude_tx)
    return conn.execute(sql, params).fetchone()[0]


def ensure_within_balance(conn, order: dict, amount: int, exclude_tx: int | None = None):
    """Impede receber mais do que o valor total do pedido."""
    paid = order_paid(conn, order["id"], exclude_tx)
    remaining = order["total_cents"] - paid
    if amount > remaining:
        raise ApiError(400, "O valor ultrapassa o saldo do pedido.",
                       {"amount_cents": f"Saldo em aberto deste pedido: {brl(max(remaining, 0))}."})
