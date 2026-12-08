# Nexo · MVP

Gestão para pequenos negócios: agenda, clientes, pedidos e finanças em um só lugar,
no computador e no celular.

## Como executar

Requisito: **Python 3.10 ou mais novo** (confira com `python --version` ou `python3 --version`).
Não há nada para instalar: o projeto usa só a biblioteca padrão do Python.

```bash
cd nexo
python server.py          # no macOS/Linux pode ser python3 server.py
```

Abra **http://localhost:8000** no navegador. Na tela de entrada você pode:

- **Criar conta**: cria a sua empresa vazia, com você como proprietário.
- **Experimentar com dados demonstrativos**: cria uma empresa fictícia já preenchida
  (6 meses de movimento, pedidos e agenda). O e-mail e a senha aparecem no topo da tela.

### Usar pelo celular na mesma rede Wi-Fi

```bash
python server.py --host 0.0.0.0
```

Descubra o IP do computador (`ipconfig` no Windows, `ip a` ou `ifconfig` no Linux/macOS)
e abra `http://SEU-IP:8000` no celular. O firewall pode pedir permissão.
Atenção: isso deixa o app acessível a qualquer aparelho da rede, e sem HTTPS.
Use apenas em rede confiável.

### Rodar os testes

```bash
python -m unittest discover -s tests -t . -v
```

## Estrutura

```
nexo/
├── server.py              # ponto de entrada
├── app/                   # backend (Python)
│   ├── server.py          # servidor HTTP: arquivos da interface + API
│   ├── router.py          # liga "método + caminho" às funções
│   ├── database.py        # tabelas do SQLite
│   ├── security.py        # senhas (PBKDF2) e sessões
│   ├── validation.py      # validação dos dados recebidos
│   ├── demo.py            # dados demonstrativos
│   └── api/               # rotas por assunto (clientes, pedidos, agenda…)
├── static/                # frontend (HTML, CSS, JavaScript)
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── app.js         # login, layout e navegação
│       ├── api.js         # chamadas ao servidor
│       ├── ui.js          # formatação, modais, gráfico
│       ├── forms.js       # formulários de cadastro
│       ├── reminders.js   # lembretes da agenda
│       └── views/         # uma tela por arquivo
├── tests/test_api.py
└── data/nexo.db           # criado ao iniciar (seus dados ficam aqui)
```

## Regras importantes

- **Resultado = entradas recebidas − gastos registrados.** Pedido não pago não conta
  como dinheiro. Pagamentos de pedidos (totais ou parciais) viram entradas no dia em
  que são recebidos.
- Valores são guardados em **centavos** (inteiros), para não haver erros de arredondamento.
- Cada empresa só enxerga os próprios dados (toda consulta filtra por `company_id`).

## Perfis de acesso

| | Proprietário | Funcionário |
|---|---|---|
| Clientes, pedidos e agenda | cadastra, edita e exclui | cadastra e edita (não exclui clientes/pedidos) |
| Financeiro, relatórios, exportação | sim | não |
| Valores recebidos nos pedidos | sim | não |
| Equipe e backup | sim | não |

## Backup

- **Equipe e dados → Baixar backup** gera um JSON com todos os dados da empresa.
  **Restaurar** substitui os dados atuais pelos do arquivo.
- Também é possível copiar o arquivo `data/nexo.db` com o servidor desligado
  (ele contém todas as empresas).
- O backup contém dados pessoais de clientes (nomes, telefones, e-mails): guarde com cuidado.

## Limitações desta versão

- **Lembretes** só disparam com o Nexo aberto no navegador (precisa clicar em
  "Ativar lembretes" na Agenda). Avisos com o app fechado exigem Web Push.
- **Execução local.** O `http.server` do Python é ótimo para aprender e usar em casa,
  mas não para publicar na internet: falta HTTPS e robustez para muitos acessos.
- Sem recuperação de senha por e-mail (exige um serviço de envio de e-mails).
- Sem sincronização offline: o celular precisa alcançar o servidor.
- Sem emissão fiscal e sem papel de contabilidade, como previsto no escopo.

## Próximas etapas sugeridas

1. Publicar online: migrar as rotas para Flask ou FastAPI e o banco para PostgreSQL,
   com HTTPS, em um serviço como Railway, Render ou Fly.io.
2. Recuperação de senha e convite de funcionário por e-mail.
3. Instalar como app (PWA) e lembretes por notificação push.
4. Exportação direta em `.xlsx` e relatórios em PDF.
5. Permissões mais finas (ex.: funcionário que pode registrar pagamento).
6. Log de auditoria geral (quem alterou o quê, em todas as telas).
