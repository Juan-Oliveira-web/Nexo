"""
Servidor HTTP do Nexo.

Faz duas coisas:
1. Entrega os arquivos da interface (pasta static/): HTML, CSS e JavaScript.
2. Responde à API em /api/..., sempre em JSON.

Usamos o http.server da biblioteca padrão para não depender de instalações.
Ele é adequado para uso local e aprendizado; para publicar na internet, o
caminho natural é migrar as mesmas rotas para um framework (ver README).
"""
import json
import mimetypes
import traceback
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import api  # noqa: F401  (importar registra as rotas)
from .database import get_conn, init_db
from .router import Context, Response, match
from .security import COOKIE_NAME, SESSION_DAYS, user_from_token
from .validation import ApiError

STATIC_DIR = (Path(__file__).resolve().parent.parent / "static").resolve()
MAX_BODY = 5 * 1024 * 1024  # 5 MB (suficiente para restaurar backups)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; connect-src 'self'; frame-ancestors 'none'"
    ),
}


class NexoHandler(BaseHTTPRequestHandler):
    server_version = "Nexo/0.1"

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PUT(self):
        self._dispatch("PUT")

    def do_DELETE(self):
        self._dispatch("DELETE")

    def log_message(self, fmt, *args):  # log mais enxuto no terminal
        print(f"[{self.log_date_time_string()}] {fmt % args}")

    # ------------------------------------------------------------------ envio
    def _send(self, status, body: bytes, content_type, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for k, v in SECURITY_HEADERS.items():
            self.send_header(k, v)
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_json(self, status, data, extra_headers=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        headers = {"Cache-Control": "no-store", **(extra_headers or {})}
        self._send(status, body, "application/json; charset=utf-8", headers)

    # ---------------------------------------------------------------- roteamento
    def _dispatch(self, method):
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/"):
            self._handle_api(method, parsed)
        elif method == "GET":
            self._serve_static(parsed.path)
        else:
            self._send_json(405, {"error": "Método não permitido."})

    def _read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length == 0:
            return {}
        if length > MAX_BODY:
            raise ApiError(413, "Conteúdo muito grande.")
        # Exigir JSON também ajuda contra envios forjados por outros sites (CSRF)
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            raise ApiError(415, "Envie os dados em JSON.")
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise ApiError(400, "JSON inválido.")
        if not isinstance(data, dict):
            raise ApiError(400, "Formato de dados inválido.")
        return data

    def _handle_api(self, method, parsed):
        route, args = match(method, parsed.path)
        if route is None:
            status = 405 if args == "method" else 404
            return self._send_json(status, {"error": "Rota não encontrada." if status == 404 else "Método não permitido."})

        cookie = SimpleCookie(self.headers.get("Cookie") or "")
        token = cookie[COOKIE_NAME].value if COOKIE_NAME in cookie else None

        try:
            body = self._read_body() if method in ("POST", "PUT") else {}
            with get_conn() as conn:
                user = user_from_token(conn, token)
                if route.auth and user is None:
                    raise ApiError(401, "Sua sessão expirou. Entre novamente.")
                if route.owner_only and user["role"] != "owner":
                    raise ApiError(403, "Somente o proprietário pode acessar este recurso.")
                ctx = Context(conn=conn, user=user, body=body, query=parse_qs(parsed.query), token=token)
                result = route.handler(ctx, *args)
        except ApiError as err:
            return self._send_json(err.status, {"error": err.message, "fields": err.fields})
        except Exception:
            traceback.print_exc()
            return self._send_json(500, {"error": "Erro interno. Veja o terminal do servidor."})

        headers = {}
        if ctx.set_cookie:
            headers["Set-Cookie"] = (
                f"{COOKIE_NAME}={ctx.set_cookie}; HttpOnly; SameSite=Strict; Path=/; "
                f"Max-Age={SESSION_DAYS * 86400}"
            )
        elif ctx.clear_cookie:
            headers["Set-Cookie"] = f"{COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"

        if isinstance(result, Response):
            self._send(result.status, result.body, result.content_type, {**headers, **result.headers})
        else:
            self._send_json(200, result if result is not None else {"ok": True}, headers)

    # -------------------------------------------------------------- estáticos
    def _serve_static(self, path):
        relative = path.lstrip("/") or "index.html"
        target = (STATIC_DIR / relative).resolve()
        # Impede "../" para ler arquivos fora da pasta static (path traversal)
        if not str(target).startswith(str(STATIC_DIR)) or not target.is_file():
            target = STATIC_DIR / "index.html"
        content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type.endswith("javascript"):
            content_type += "; charset=utf-8"
        self._send(200, target.read_bytes(), content_type, {"Cache-Control": "no-cache"})


def run(host="127.0.0.1", port=8000):
    mimetypes.add_type("text/javascript", ".js")
    init_db()
    httpd = ThreadingHTTPServer((host, port), NexoHandler)
    shown = "localhost" if host in ("127.0.0.1", "0.0.0.0") else host
    print(f"Nexo rodando em http://{shown}:{port}  (Ctrl+C para encerrar)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor encerrado.")
    finally:
        httpd.server_close()
