"""
Roteador mínimo: associa "método + caminho" a uma função.

Exemplo:
    @route("GET", r"/api/clients/(\d+)")
    def get_client(ctx, client_id): ...

O trecho entre parênteses na expressão regular vira argumento da função.
"""
import re
from dataclasses import dataclass, field
from typing import Callable


@dataclass
class Route:
    method: str
    pattern: re.Pattern
    handler: Callable
    auth: bool = True        # exige usuário logado
    owner_only: bool = False  # exige perfil de proprietário


ROUTES: list[Route] = []


def route(method: str, path: str, auth: bool = True, owner_only: bool = False):
    def decorator(func):
        ROUTES.append(Route(method, re.compile(f"^{path}$"), func, auth, owner_only))
        return func
    return decorator


def match(method: str, path: str):
    """Retorna (rota, argumentos) ou (None, motivo)."""
    path_exists = False
    for r in ROUTES:
        m = r.pattern.match(path)
        if m:
            path_exists = True
            if r.method == method:
                return r, [int(g) if g.isdigit() else g for g in m.groups()]
    return None, ("method" if path_exists else "path")


@dataclass
class Response:
    """Usada quando a resposta não é JSON (por exemplo, um arquivo CSV)."""
    status: int
    body: bytes
    content_type: str
    headers: dict = field(default_factory=dict)


@dataclass
class Context:
    """Tudo o que uma rota precisa saber sobre a requisição atual."""
    conn: object
    user: dict | None
    body: dict
    query: dict
    token: str | None = None
    set_cookie: str | None = None    # novo token de sessão a enviar
    clear_cookie: bool = False

    def qs(self, name: str, default=None):
        values = self.query.get(name)
        return values[0] if values else default

    @property
    def company_id(self) -> int:
        return self.user["company_id"]

    @property
    def is_owner(self) -> bool:
        return bool(self.user) and self.user["role"] == "owner"
