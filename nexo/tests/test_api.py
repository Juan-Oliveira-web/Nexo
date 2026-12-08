"""
Testes automatizados da API.

Executar (na pasta do projeto):
    python -m unittest discover -s tests -v

Cada execução usa um banco temporário: seus dados reais não são tocados.
"""
import http.cookiejar
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

TMP = tempfile.mkdtemp()
os.environ["NEXO_DB"] = os.path.join(TMP, "test.db")

from http.server import ThreadingHTTPServer  # noqa: E402

from app.database import init_db  # noqa: E402
from app.server import NexoHandler  # noqa: E402


class Client:
    """Pequeno cliente HTTP que guarda o cookie de sessão, como um navegador."""

    def __init__(self, base):
        self.base = base
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                     headers={"Content-Type": "application/json"} if data else {})
        try:
            with self.opener.open(req) as res:
                raw = res.read()
                return res.status, (json.loads(raw) if "json" in res.headers.get("Content-Type", "") else raw)
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read() or b"{}")


class NexoApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        init_db()
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), NexoHandler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def owner(self, email):
        c = Client(self.base)
        status, _ = c.call("POST", "/api/auth/register",
                           {"company_name": "Loja " + email, "name": "Dona Teste", "email": email, "password": "senha-forte-1"})
        self.assertEqual(status, 200)
        return c

    # ------------------------------------------------------------------
    def test_requires_login(self):
        status, body = Client(self.base).call("GET", "/api/clients")
        self.assertEqual(status, 401)

    def test_validation_messages(self):
        c = self.owner("valida@teste.com")
        status, body = c.call("POST", "/api/clients", {"name": ""})
        self.assertEqual(status, 400)
        self.assertIn("name", body["fields"])

    def test_main_flow_and_cash_rules(self):
        c = self.owner("fluxo@teste.com")
        _, client = c.call("POST", "/api/clients", {"name": "Maria", "phone": "83 9999"})
        _, order = c.call("POST", "/api/orders", {"client_id": client["id"], "description": "Bolo", "total_cents": 20000,
                                                  "created_on": "2026-12-01", "due_on": "2026-12-10"})
        self.assertEqual(order["status"], "Aguardando")

        # Pedido sem pagamento não entra no caixa
        _, dash = c.call("GET", "/api/dashboard?month=2026-12&today=2026-12-05")
        self.assertEqual(dash["finance"]["in_cents"], 0)
        self.assertEqual(dash["orders_in_progress"], 1)

        # Pagamento parcial
        status, detail = c.call("POST", f"/api/orders/{order['id']}/payments",
                                {"amount_cents": 5000, "date": "2026-12-03", "method": "PIX"})
        self.assertEqual(status, 200)
        self.assertEqual(detail["paid_cents"], 5000)

        # Não pode receber mais que o saldo
        status, body = c.call("POST", f"/api/orders/{order['id']}/payments",
                              {"amount_cents": 16000, "date": "2026-12-04", "method": "PIX"})
        self.assertEqual(status, 400)
        self.assertIn("amount_cents", body["fields"])

        # Gasto maior que a entrada => prejuízo
        _, gasto = c.call("POST", "/api/transactions", {"type": "gasto", "date": "2026-12-04", "description": "Farinha",
                                                        "category": "Material", "amount_cents": 8000, "method": "Dinheiro"})
        _, dash = c.call("GET", "/api/dashboard?month=2026-12&today=2026-12-05")
        self.assertEqual(dash["finance"]["result_cents"], 5000 - 8000)

        # Corrigir e excluir mantém os totais atualizados
        gasto.update(amount_cents=3000)
        c.call("PUT", f"/api/transactions/{gasto['id']}", gasto)
        _, dash = c.call("GET", "/api/dashboard?month=2026-12&today=2026-12-05")
        self.assertEqual(dash["finance"]["result_cents"], 2000)
        c.call("DELETE", f"/api/transactions/{gasto['id']}")
        _, dash = c.call("GET", "/api/dashboard?month=2026-12&today=2026-12-05")
        self.assertEqual(dash["finance"]["out_cents"], 0)

        # Mudança de status gera histórico
        order.update(status="Em produção")
        c.call("PUT", f"/api/orders/{order['id']}", order)
        _, detail = c.call("GET", f"/api/orders/{order['id']}")
        self.assertTrue(any("Em produção" in h["message"] for h in detail["history"]))

        # Agenda vinculada ao pedido herda o cliente
        _, appt = c.call("POST", "/api/appointments", {"title": "Entregar bolo", "date": "2026-12-05", "kind": "prazo",
                                                       "order_id": order["id"]})
        self.assertEqual(appt["client_id"], client["id"])
        _, dash = c.call("GET", "/api/dashboard?month=2026-12&today=2026-12-05")
        self.assertEqual(len(dash["agenda_today"]), 1)

        # Ficha do cliente traz o histórico
        _, ficha = c.call("GET", f"/api/clients/{client['id']}")
        self.assertEqual(len(ficha["orders"]), 1)
        self.assertEqual(len(ficha["appointments"]), 1)

        # Relatório anual
        _, rep = c.call("GET", "/api/reports?year=2026")
        self.assertEqual(rep["months"][11]["in_cents"], 5000)

    def test_companies_are_isolated(self):
        a = self.owner("a@teste.com")
        b = self.owner("b@teste.com")
        _, client = a.call("POST", "/api/clients", {"name": "Segredo da A"})
        status, _ = b.call("GET", f"/api/clients/{client['id']}")
        self.assertEqual(status, 404)
        _, listing = b.call("GET", "/api/clients")
        self.assertEqual(listing["items"], [])
        status, _ = b.call("POST", "/api/orders", {"client_id": client["id"], "description": "x", "total_cents": 1})
        self.assertEqual(status, 400)

    def test_employee_permissions(self):
        boss = self.owner("chefe@teste.com")
        status, _ = boss.call("POST", "/api/team", {"name": "Func", "email": "func@teste.com", "password": "12345678"})
        self.assertEqual(status, 200)
        emp = Client(self.base)
        status, _ = emp.call("POST", "/api/auth/login", {"email": "func@teste.com", "password": "12345678"})
        self.assertEqual(status, 200)
        self.assertEqual(emp.call("GET", "/api/transactions")[0], 403)
        _, dash = emp.call("GET", "/api/dashboard")
        self.assertIsNone(dash["finance"])
        self.assertEqual(emp.call("POST", "/api/clients", {"name": "Cliente do func"})[0], 200)

    def test_csv_backup_and_restore(self):
        c = self.owner("backup@teste.com")
        c.call("POST", "/api/clients", {"name": "=CMD()"})
        status, csv_bytes = c.call("GET", "/api/export/clients.csv")
        self.assertEqual(status, 200)
        self.assertIn("'=CMD()", csv_bytes.decode("utf-8-sig"))  # proteção contra fórmula no Excel
        _, backup = c.call("GET", "/api/backup")
        c.call("POST", "/api/clients", {"name": "Depois do backup"})
        status, res = c.call("POST", "/api/restore", backup)
        self.assertEqual(status, 200)
        _, listing = c.call("GET", "/api/clients")
        self.assertEqual([x["name"] for x in listing["items"]], ["=CMD()"])

    def test_demo_account(self):
        c = Client(self.base)
        status, res = c.call("POST", "/api/auth/demo?today=2026-12-07", {})
        self.assertEqual(status, 200)
        _, dash = c.call("GET", "/api/dashboard?month=2026-12&today=2026-12-07")
        self.assertGreater(dash["finance"]["in_cents"], 0)
        self.assertEqual(len(dash["agenda_today"]), 3)
        self.assertEqual(len(dash["overdue"]), 1)


if __name__ == "__main__":
    unittest.main()
