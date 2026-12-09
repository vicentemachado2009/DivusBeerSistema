// Banco de dados SQLite: um arquivo só, sem precisar instalar servidor de banco.
const path = require('path');
const fs = require('fs');
// SQLite que já vem no Node.js (versão 22.13 ou mais nova) — não precisa instalar nada
const { DatabaseSync } = require('node:sqlite');

const arquivo = path.resolve(process.env.DB_ARQUIVO || './dados/divus.db');
fs.mkdirSync(path.dirname(arquivo), { recursive: true });
const db = new DatabaseSync(arquivo);
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS cardapio (
  id        TEXT PRIMARY KEY,
  nome      TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  litros    INTEGER NOT NULL DEFAULT 0,
  preco     REAL NOT NULL DEFAULT 0,
  ativo     INTEGER NOT NULL DEFAULT 1,
  img       TEXT NOT NULL DEFAULT '',
  ordem     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pedidos (
  id         TEXT PRIMARY KEY,
  num        TEXT NOT NULL,
  token      TEXT NOT NULL,
  criado     INTEGER NOT NULL,
  atualizado INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'novo',
  cliente    TEXT NOT NULL,
  itens      TEXT NOT NULL,
  evento     TEXT,
  total      REAL NOT NULL,
  litros     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pedidos_criado ON pedidos(criado DESC);
`);

// Cardápio inicial (só entra se a tabela estiver vazia)
if (db.prepare('SELECT COUNT(*) n FROM cardapio').get().n === 0) {
  const ins = db.prepare('INSERT INTO cardapio (id,nome,descricao,litros,preco,ativo,img,ordem) VALUES (?,?,?,?,?,?,?,?)');
  ins.run('c50', 'Chope 50L', 'Chope Pilsen Divüs Puro Malte', 50, 550, 1, 'img/chope50.jpg', 1);
  ins.run('c30', 'Chope 30L', 'Chope Pilsen Divüs Puro Malte', 30, 380, 1, 'img/chope30.jpg', 2);
}

const linhaCardapio = r => ({ id: r.id, nome: r.nome, desc: r.descricao, litros: r.litros, preco: r.preco, ativo: !!r.ativo, img: r.img });
const linhaPedido = r => ({
  id: r.id, num: r.num, criado: r.criado, atualizado: r.atualizado, status: r.status,
  cliente: JSON.parse(r.cliente), itens: JSON.parse(r.itens), evento: r.evento ? JSON.parse(r.evento) : null,
  total: r.total, litros: r.litros
});

module.exports = {
  cardapio(soAtivos) {
    const sql = 'SELECT * FROM cardapio' + (soAtivos ? ' WHERE ativo = 1' : '') + ' ORDER BY ordem, nome';
    return db.prepare(sql).all().map(linhaCardapio);
  },
  salvarCardapio(itens) {
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM cardapio').run();
      const ins = db.prepare('INSERT INTO cardapio (id,nome,descricao,litros,preco,ativo,img,ordem) VALUES (?,?,?,?,?,?,?,?)');
      itens.forEach((m, i) => ins.run(m.id, m.nome, m.desc, m.litros, m.preco, m.ativo ? 1 : 0, m.img, i));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
  criarPedido(p) {
    db.prepare(`INSERT INTO pedidos (id,num,token,criado,atualizado,status,cliente,itens,evento,total,litros)
      VALUES (?,?,?,?,?,'novo',?,?,?,?,?)`).run(
      p.id, p.num, p.token, p.criado, p.criado, JSON.stringify(p.cliente), JSON.stringify(p.itens),
      p.evento ? JSON.stringify(p.evento) : null, p.total, p.litros);
  },
  pedidos(limite = 300) {
    return db.prepare('SELECT * FROM pedidos ORDER BY criado DESC LIMIT ?').all(limite).map(linhaPedido);
  },
  pedido(id) {
    const r = db.prepare('SELECT * FROM pedidos WHERE id = ?').get(id);
    return r ? { ...linhaPedido(r), token: r.token } : null;
  },
  mudarStatus(id, status) {
    return db.prepare('UPDATE pedidos SET status = ?, atualizado = ? WHERE id = ?').run(status, Date.now(), id).changes > 0;
  }
};
