#!/usr/bin/env python3
"""
Ponto de entrada do Nexo.

Uso:
    python server.py                 # inicia em http://127.0.0.1:8000
    python server.py --port 9000     # muda a porta
    python server.py --host 0.0.0.0  # aceita acessos de outros aparelhos da rede (ex.: celular)

Não há dependências externas: tudo usa a biblioteca padrão do Python 3.10+.
"""
import argparse

from app.server import run


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Servidor do Nexo")
    parser.add_argument("--host", default="127.0.0.1", help="Endereço (padrão: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Porta (padrão: 8000)")
    args = parser.parse_args()
    run(args.host, args.port)
