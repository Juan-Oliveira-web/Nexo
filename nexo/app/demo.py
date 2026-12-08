"""
Dados demonstrativos.

Cria uma empresa fictícia preenchida, com datas relativas ao dia de hoje,
para que o painel, a agenda e os relatórios tenham o que mostrar.
Todos os nomes são inventados.
"""
import calendar
import random
from datetime import date, timedelta

CLIENTS = [
    ("Mariana Lima", "(83) 99999-0001", "mariana@exemplo.com"),
    ("Padaria Bom Grão", "(83) 99999-0002", "contato@bomgrao.exemplo"),
    ("Escola Pequeno Saber", "(83) 99999-0003", "secretaria@pequenosaber.exemplo"),
    ("Carlos Pereira", "(83) 99999-0004", ""),
    ("Academia Movimento", "(83) 99999-0005", "adm@movimento.exemplo"),
]

# (cliente, descrição, valor em centavos, dias atrás da criação, prazo em dias a partir de hoje, status, % pago)
ORDERS = [
    (0, "Convites de casamento (150 un.)", 135000, 20, 4, "Em produção", 0.5),
    (1, "Cardápios plastificados (40 un.)", 48000, 12, 1, "Pronto", 0.0),
    (2, "Uniformes escolares (30 un.)", 210000, 9, 10, "Aprovado", 0.3),
    (3, "Placa de fachada em ACM", 98000, 5, 14, "Aguardando", 0.0),
    (4, "Camisetas personalizadas (60 un.)", 156000, 35, -6, "Entregue", 1.0),
    (1, "Adesivos para vitrine", 32000, 50, -30, "Entregue", 1.0),
    (0, "Lembrancinhas de aniversário", 27000, 3, 6, "Em produção", 0.0),
    (2, "Banner para feira de ciências", 18000, 40, -25, "Cancelado", 0.0),
]

EXPENSES = [("Material", 18000, 52000), ("Aluguel", 120000, 120000), ("Energia e água", 21000, 34000),
            ("Internet e telefone", 12990, 12990), ("Transporte", 6000, 18000), ("Marketing", 8000, 25000)]


def _day_in_month(rng, year, month, today):
    last = calendar.monthrange(year, month)[1]
    if (year, month) == (today.year, today.month):
        last = today.day
    return date(year, month, rng.randint(1, last)).isoformat()


def seed(conn, company_id: int, user_id: int, today: date) -> None:
    rng = random.Random(company_id)

    client_ids = [conn.execute(
        "INSERT INTO clients (company_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)",
        (company_id, name, phone, email, "Cliente fictício (dados demonstrativos)."),
    ).lastrowid for name, phone, email in CLIENTS]

    order_ids = []
    for ci, desc, total, created_ago, due_in, status, paid_ratio in ORDERS:
        created = (today - timedelta(days=created_ago)).isoformat()
        oid = conn.execute(
            """INSERT INTO orders (company_id, client_id, description, total_cents, created_on, due_on, status)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (company_id, client_ids[ci], desc, total, created, (today + timedelta(days=due_in)).isoformat(), status),
        ).lastrowid
        order_ids.append(oid)
        conn.execute("INSERT INTO order_history (company_id, order_id, user_id, message) VALUES (?, ?, ?, ?)",
                     (company_id, oid, user_id, f"Pedido criado com status {status} (dados demonstrativos)."))
        paid = int(total * paid_ratio)
        if paid:
            pay_date = min(today, today - timedelta(days=created_ago) + timedelta(days=2)).isoformat()
            conn.execute(
                """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method,
                                             client_id, order_id, created_by)
                   VALUES (?, 'entrada', ?, ?, 'Vendas', ?, 'PIX', ?, ?, ?)""",
                (company_id, pay_date, f"Pagamento do pedido #{oid}: {desc}", paid, client_ids[ci], oid, user_id))

    # Seis meses de movimento avulso. Um deles fica negativo (compra de equipamento)
    for back in range(5, -1, -1):
        idx = today.year * 12 + today.month - 1 - back
        y, m = idx // 12, idx % 12 + 1
        for _ in range(rng.randint(5, 8)):
            conn.execute(
                """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method, created_by)
                   VALUES (?, 'entrada', ?, ?, ?, ?, ?, ?)""",
                (company_id, _day_in_month(rng, y, m, today), rng.choice(["Venda no balcão", "Serviço de impressão", "Venda avulsa"]),
                 rng.choice(["Vendas", "Serviços"]), rng.randint(80, 900) * 100, rng.choice(["PIX", "Dinheiro", "Cartão de débito"]), user_id))
        for category, low, high in EXPENSES:
            conn.execute(
                """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method, created_by)
                   VALUES (?, 'gasto', ?, ?, ?, ?, ?, ?)""",
                (company_id, _day_in_month(rng, y, m, today), f"{category} (demonstração)", category,
                 rng.randint(low, high), rng.choice(["PIX", "Boleto"]), user_id))
        if back == 3:
            conn.execute(
                """INSERT INTO transactions (company_id, type, date, description, category, amount_cents, method, created_by)
                   VALUES (?, 'gasto', ?, 'Impressora de grande formato (demonstração)', 'Equipamentos', 650000, 'Boleto', ?)""",
                (company_id, _day_in_month(rng, y, m, today), user_id))

    d = lambda n: (today + timedelta(days=n)).isoformat()  # noqa: E731
    appointments = [
        ("compromisso", "Reunião com a Padaria Bom Grão", d(0), "09:00", client_ids[1], None, "pendente", 30),
        ("prazo", "Entrega dos cardápios", d(1), "10:00", client_ids[1], order_ids[1], "pendente", 60),
        ("tarefa", "Comprar papel e tinta", d(0), None, None, None, "pendente", None),
        ("compromisso", "Prova dos convites com Mariana", d(0), "15:30", client_ids[0], order_ids[0], "pendente", 15),
        ("tarefa", "Enviar orçamento para a escola", d(-2), None, client_ids[2], None, "pendente", None),
        ("tarefa", "Organizar estoque", d(-1), "17:00", None, None, "concluido", None),
        ("compromisso", "Visita técnica para a fachada", d(3), "14:00", client_ids[3], order_ids[3], "pendente", 60),
        ("prazo", "Entrega dos convites de casamento", d(4), None, client_ids[0], order_ids[0], "pendente", None),
        ("tarefa", "Pagar fornecedor de tecidos", d(6), None, None, None, "pendente", None),
    ]
    for kind, title, day, time, cid, oid, status, remind in appointments:
        conn.execute(
            """INSERT INTO appointments (company_id, kind, title, date, time, notes, status, client_id, order_id, remind_minutes)
               VALUES (?, ?, ?, ?, ?, 'Dados demonstrativos.', ?, ?, ?, ?)""",
            (company_id, kind, title, day, time, status, cid, oid, remind))
