"""
Rotas da API. Cada módulo cuida de um assunto; importá-los registra as rotas.
"""
from . import auth, dashboard, clients, orders, agenda, finance, reports, admin  # noqa: F401
