"""
Segurança: senhas e sessões.

- Senhas NUNCA são guardadas como texto. Usamos PBKDF2 (hash lento, com "sal"
  aleatório), que dificulta ataques de força bruta caso o banco vaze.
- Ao fazer login, o servidor cria um token aleatório e o envia em um cookie
  HttpOnly (o JavaScript da página não consegue lê-lo, o que reduz o risco de
  roubo por scripts maliciosos). No banco guardamos só o hash desse token.
"""
import hashlib
import hmac
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

PBKDF2_ITERATIONS = 240_000
SESSION_DAYS = 7
COOKIE_NAME = "nexo_session"

# Limite simples de tentativas de login (em memória): 5 erros em 15 minutos bloqueiam o e-mail.
_MAX_FAILS = 5
_WINDOW_SECONDS = 15 * 60
_failed_logins: dict[str, list[float]] = {}
_lock = threading.Lock()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _algo, iterations, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iterations)
        )
    except (ValueError, TypeError):
        return False
    # compare_digest leva o mesmo tempo independentemente de onde os textos diferem
    return hmac.compare_digest(digest.hex(), digest_hex)


def _now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session(conn, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)).strftime("%Y-%m-%dT%H:%M:%S")
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (_now_utc(),))
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        (_hash_token(token), user_id, expires),
    )
    return token


def user_from_token(conn, token: str | None):
    if not token:
        return None
    row = conn.execute(
        """
        SELECT u.id, u.company_id, u.name, u.email, u.role
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1
        """,
        (_hash_token(token), _now_utc()),
    ).fetchone()
    return dict(row) if row else None


def delete_session(conn, token: str | None) -> None:
    if token:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))


def delete_user_sessions(conn, user_id: int) -> None:
    conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))


def login_blocked(email: str) -> bool:
    now = time.time()
    with _lock:
        attempts = [t for t in _failed_logins.get(email, []) if now - t < _WINDOW_SECONDS]
        _failed_logins[email] = attempts
        return len(attempts) >= _MAX_FAILS


def register_failed_login(email: str) -> None:
    with _lock:
        _failed_logins.setdefault(email, []).append(time.time())


def clear_failed_logins(email: str) -> None:
    with _lock:
        _failed_logins.pop(email, None)
