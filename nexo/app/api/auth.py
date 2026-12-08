"""Cadastro, login, logout, conta demonstrativa e dados do usuário logado."""
import secrets

from .. import demo, security
from ..router import route
from ..validation import ApiError, Validator
from .common import (APPOINTMENT_KINDS, APPOINTMENT_STATUSES, DEFAULT_CATEGORIES, OPEN_STATUSES,
                     ORDER_STATUSES, PAYMENT_METHODS, REMINDER_OPTIONS, today_from)


def _start_session(ctx, user_id):
    ctx.set_cookie = security.create_session(ctx.conn, user_id)


@route("POST", "/api/auth/register", auth=False)
def register(ctx):
    v = Validator(ctx.body)
    company = v.text("company_name", "Nome da empresa", required=True, min_len=2, max_len=80)
    name = v.text("name", "Seu nome", required=True, min_len=2, max_len=80)
    email = v.email("email", required=True)
    password = v.password("password")
    v.done()
    if ctx.conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        raise ApiError(409, "Já existe uma conta com este e-mail.", {"email": "E-mail já cadastrado."})
    company_id = ctx.conn.execute("INSERT INTO companies (name) VALUES (?)", (company,)).lastrowid
    user_id = ctx.conn.execute(
        "INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, 'owner')",
        (company_id, name, email, security.hash_password(password)),
    ).lastrowid
    _start_session(ctx, user_id)
    return {"ok": True}


@route("POST", "/api/auth/login", auth=False)
def login(ctx):
    email = str(ctx.body.get("email") or "").strip().lower()
    password = str(ctx.body.get("password") or "")
    if security.login_blocked(email):
        raise ApiError(429, "Muitas tentativas. Aguarde 15 minutos e tente novamente.")
    row = ctx.conn.execute("SELECT id, password_hash, active FROM users WHERE email = ?", (email,)).fetchone()
    # A mesma mensagem para e-mail inexistente e senha errada não revela quais e-mails existem.
    if not row or not security.verify_password(password, row["password_hash"]):
        security.register_failed_login(email)
        raise ApiError(401, "E-mail ou senha incorretos.")
    if not row["active"]:
        raise ApiError(403, "Este acesso foi desativado pelo proprietário.")
    security.clear_failed_logins(email)
    _start_session(ctx, row["id"])
    return {"ok": True}


@route("POST", "/api/auth/demo", auth=False)
def demo_account(ctx):
    """Cria uma empresa fictícia já preenchida, para avaliar o app sem digitar nada."""
    email = f"demo-{secrets.token_hex(3)}@nexo.demo"
    password = "demo1234"
    company_id = ctx.conn.execute(
        "INSERT INTO companies (name, is_demo) VALUES ('Ateliê Demonstração', 1)").lastrowid
    user_id = ctx.conn.execute(
        "INSERT INTO users (company_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, 'owner')",
        (company_id, "Visitante", email, security.hash_password(password)),
    ).lastrowid
    demo.seed(ctx.conn, company_id, user_id, today_from(ctx))
    _start_session(ctx, user_id)
    return {"ok": True, "email": email, "password": password}


@route("POST", "/api/auth/logout", auth=False)
def logout(ctx):
    security.delete_session(ctx.conn, ctx.token)
    ctx.clear_cookie = True
    return {"ok": True}


@route("GET", "/api/me")
def me(ctx):
    company = ctx.conn.execute("SELECT id, name, is_demo FROM companies WHERE id = ?",
                               (ctx.company_id,)).fetchone()
    categories = {}
    for kind, defaults in DEFAULT_CATEGORIES.items():
        used = [r[0] for r in ctx.conn.execute(
            "SELECT DISTINCT category FROM transactions WHERE company_id = ? AND type = ? ORDER BY category",
            (ctx.company_id, kind))]
        categories[kind] = defaults + [c for c in used if c not in defaults]
    return {
        "user": ctx.user,
        "company": {"id": company["id"], "name": company["name"], "is_demo": bool(company["is_demo"])},
        # As listas de opções vêm do servidor: uma única fonte de verdade para backend e frontend.
        "options": {
            "order_statuses": ORDER_STATUSES,
            "open_statuses": OPEN_STATUSES,
            "appointment_kinds": APPOINTMENT_KINDS,
            "appointment_statuses": APPOINTMENT_STATUSES,
            "reminder_options": REMINDER_OPTIONS,
            "payment_methods": PAYMENT_METHODS,
            "categories": categories,
        },
    }
