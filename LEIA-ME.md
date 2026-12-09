# Divus Beer: site de pedidos + painel da equipe

## O que tem aqui

```
divus-beer/
├── server.js          ← o backend (recebe pedidos, login, painel ao vivo)
├── db.js              ← banco de dados SQLite (um arquivo só)
├── package.json       ← lista de bibliotecas
├── .env.example       ← modelo de configuração (senha, porta)
└── public/
    ├── index.html     ← o site do cliente (cardápio, calculadora, pedido)
    ├── painel.html    ← o painel da equipe (/painel)
    └── img/           ← logo e fotos
```

## Rodar no seu computador

1. **Instale o Node.js** (versão 22.13 ou mais nova; a "LTS" atual serve) pelo site nodejs.org. Para conferir, abra o terminal (no Windows: tecla Windows, digite `cmd`, Enter) e rode `node -v`.
2. **Descompacte** o arquivo `divus-beer.zip`, por exemplo em `C:\divus-beer`.
3. **Entre na pasta** pelo terminal: `cd C:\divus-beer`
4. **Instale as bibliotecas** (só na primeira vez): `npm install`
5. **Crie a configuração.** Copie o arquivo `.env.example` e renomeie a cópia para `.env`. No Windows: `copy .env.example .env`. Abra o `.env` no Bloco de Notas e troque `troque-esta-senha` pela senha que a equipe vai usar no painel.
6. **Ligue o servidor:** `npm start`. Vai aparecer "Divus Beer rodando em http://localhost:3000".
7. **Abra no navegador:**
   - Site do cliente: http://localhost:3000
   - Painel da equipe: http://localhost:3000/painel (entre com a senha do `.env`)
8. **Teste:** faça um pedido no site. Ele aparece no painel na hora. Clique em "Ativar alerta sonoro" para o painel apitar a cada pedido novo.

Para desligar o servidor, aperte `Ctrl + C` no terminal. Os pedidos ficam guardados em `dados/divus.db` e continuam lá quando você ligar de novo.

## Colocar na internet (para os clientes acessarem)

Do seu computador, só você acessa o site. Para os clientes, ele precisa rodar numa hospedagem. Um jeito simples é o **Railway** (railway.com):

1. Crie uma conta no **GitHub** e envie a pasta `divus-beer` para um repositório novo. Não envie as pastas `node_modules` e `dados` nem o arquivo `.env`: o `.gitignore` já cuida disso.
2. No Railway: **New Project → Deploy from GitHub repo** → escolha o repositório.
3. Em **Variables**, crie `ADMIN_SENHA` com a senha do painel e `DB_ARQUIVO` com o valor `/data/divus.db`.
4. Em **Settings → Volumes**, crie um volume montado em `/data`. **Sem o volume, os pedidos são apagados a cada atualização.**
5. Em **Settings → Networking**, clique em **Generate Domain** para ganhar um endereço, ou ligue o seu domínio próprio (ex.: divusbeer.com.br).

Outras hospedagens que rodam Node.js e têm disco permanente também servem, como Render (com disco pago) ou uma VPS. O comando de início é sempre `npm start`.

## Como funciona

| O que | Onde |
|---|---|
| Cliente vê o cardápio | `GET /api/cardapio` |
| Cliente envia pedido | `POST /api/pedidos`: o servidor confere os dados e recalcula o total com os preços do banco |
| Cliente acompanha o status | `GET /api/pedidos/:id/status?token=…`: só quem fez o pedido tem o token |
| Equipe entra | `POST /api/login` (senha do `.env`, bloqueia após 5 tentativas erradas) |
| Painel ao vivo | `GET /api/admin/eventos`: avisa na hora quando chega pedido novo |
| Mudar status | `PATCH /api/admin/pedidos/:id` (novo → preparo → pronto → entregue, ou cancelado) |
| Editar cardápio | aba **Cardápio** do painel (`PUT /api/admin/cardapio`) |

## Dicas

- **Fotos novas no cardápio:** coloque o arquivo em `public/img/` (ex.: `chope70.jpg`) e, na aba Cardápio do painel, preencha o campo Imagem com `img/chope70.jpg`.
- **Backup:** copie o arquivo `dados/divus.db` de vez em quando.
- **Trocar a senha:** edite o `.env` (ou a variável no Railway) e reinicie o servidor.
