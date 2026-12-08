"""
Validação dos dados que chegam do navegador.

Regra de ouro: nunca confie no que vem do cliente. Mesmo que o formulário
já valide, alguém pode enviar requisições diretamente à API. Por isso o
servidor confere tipo, tamanho e formato de cada campo.
"""
import re
from datetime import date, datetime

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class ApiError(Exception):
    """Erro que vira uma resposta JSON com status HTTP e mensagens por campo."""

    def __init__(self, status: int, message: str, fields: dict | None = None):
        super().__init__(message)
        self.status = status
        self.message = message
        self.fields = fields or {}


def parse_iso_date(value) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        return None


def parse_month(value) -> tuple[int, int] | None:
    """'2026-12' -> (2026, 12)"""
    if not isinstance(value, str):
        return None
    try:
        d = datetime.strptime(value, "%Y-%m")
    except ValueError:
        return None
    return d.year, d.month


class Validator:
    """Acumula os erros de todos os campos para mostrá-los de uma vez no formulário."""

    def __init__(self, data):
        self.data = data if isinstance(data, dict) else {}
        self.errors: dict[str, str] = {}

    def _raw(self, key):
        value = self.data.get(key)
        if isinstance(value, str):
            value = value.strip()
        return value

    def text(self, key, label, required=False, min_len=0, max_len=200) -> str:
        value = self._raw(key)
        if value is None or value == "":
            if required:
                self.errors[key] = f"Informe {label.lower()}."
            return ""
        if not isinstance(value, str):
            self.errors[key] = f"{label} inválido."
            return ""
        if len(value) < min_len:
            self.errors[key] = f"{label} deve ter pelo menos {min_len} caracteres."
        elif len(value) > max_len:
            self.errors[key] = f"{label} deve ter no máximo {max_len} caracteres."
        return value

    def email(self, key, label="E-mail", required=False) -> str:
        value = self.text(key, label, required=required, max_len=120).lower()
        if value and not EMAIL_RE.match(value):
            self.errors[key] = "E-mail inválido."
        return value

    def password(self, key, label="Senha") -> str:
        value = self.data.get(key)
        if not isinstance(value, str) or len(value) < 8:
            self.errors[key] = f"{label} deve ter pelo menos 8 caracteres."
            return ""
        if len(value) > 200:
            self.errors[key] = f"{label} muito longa."
        return value

    def date(self, key, label, required=False) -> str | None:
        value = self._raw(key)
        if value in (None, ""):
            if required:
                self.errors[key] = f"Informe {label.lower()}."
            return None
        if parse_iso_date(value) is None:
            self.errors[key] = f"{label} inválida."
            return None
        return value

    def time(self, key, label="Horário") -> str | None:
        value = self._raw(key)
        if value in (None, ""):
            return None
        if not isinstance(value, str) or not TIME_RE.match(value):
            self.errors[key] = f"{label} inválido (use HH:MM)."
            return None
        return value

    def money(self, key, label, required=False, positive=False) -> int:
        """Valores chegam em centavos (inteiro)."""
        value = self.data.get(key)
        if value in (None, ""):
            if required:
                self.errors[key] = f"Informe {label.lower()}."
            return 0
        if isinstance(value, bool) or not isinstance(value, int):
            self.errors[key] = f"{label} inválido."
            return 0
        if value < 0 or (positive and value == 0):
            self.errors[key] = f"{label} deve ser maior que zero."
        elif value > 100_000_000_00:  # R$ 100 milhões: limite de sanidade
            self.errors[key] = f"{label} muito alto."
        return value

    def choice(self, key, label, options, required=False, default=None):
        value = self._raw(key)
        if value in (None, ""):
            if required and default is None:
                self.errors[key] = f"Escolha {label.lower()}."
            return default
        if value not in options:
            self.errors[key] = f"{label} inválido."
            return default
        return value

    def optional_id(self, key) -> int | None:
        value = self.data.get(key)
        if value in (None, "", 0, "0"):
            return None
        try:
            value = int(value)
        except (TypeError, ValueError):
            self.errors[key] = "Seleção inválida."
            return None
        if value <= 0:
            self.errors[key] = "Seleção inválida."
            return None
        return value

    def done(self):
        if self.errors:
            raise ApiError(400, "Verifique os campos destacados.", self.errors)
