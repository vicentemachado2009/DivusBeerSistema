// Servidor da Divus Beer: site, pedidos, painel da equipe.
require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const SENHA = process.env.ADMIN_SENHA || '';
if (!SENHA || SENHA === 'troque-esta-senha') {
  console.warn('\n⚠  Defina ADMIN_SENHA no arquivo .env antes de colocar o site no ar.\n');
}

const app = express();
app.set('trust proxy', 1); // necessário em hospedagens (Render, Railway...) para HTTPS e IP certos
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/painel', (req, res) => res.sendFile(path.join(__dirname, 'public', 'painel.html')));

/* ---------- utilidades ---------- */
const txt = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
const CANAIS = ['WhatsApp', 'Telefone', 'Balcão', 'Instagram'];
const STATUS = ['novo', 'preparo', 'pronto', 'entregue', 'cancelado'];
const PAGAMENTOS = ['Pix', 'Cartão na entrega', 'Dinheiro'];

/* ---------- login da equipe ---------- */
const sessoes = new Map(); // token -> expira em (ms)
const tentativas = new Map(); // ip -> { n, ate }
const DURACAO = 12 * 60 * 60 * 1000; // 12 horas

function lerCookie(req, nome) {
  const c = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(nome + '='));
  return c ? decodeURIComponent(c.slice(nome.length + 1)) : '';
}
function logado(req) {
  const t = lerCookie(req, 'divus_sessao');
  const exp = t && sessoes.get(t);
  if (!exp || exp < Date.now()) { if (t) sessoes.delete(t); return false; }
  return true;
}
function exigeLogin(req, res, next) {
  if (logado(req)) return next();
  res.status(401).json({ erro: 'Faça login no painel.' });
}
function senhaConfere(s) {
  const a = Buffer.from(String(s)), b = Buffer.from(SENHA);
  return SENHA && a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.post('/api/login', (req, res) => {
  const ip = req.ip, t = tentativas.get(ip);
  if (t && t.n >= 5 && t.ate > Date.now()) return res.status(429).json({ erro: 'Muitas tentativas. Espere 10 minutos.' });
  if (!senhaConfere(req.body?.senha || '')) {
    const n = t && t.ate > Date.now() ? t.n + 1 : 1;
    tentativas.set(ip, { n, ate: Date.now() + 10 * 60 * 1000 });
    return res.status(401).json({ erro: 'Senha incorreta.' });
  }
  tentativas.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  sessoes.set(token, Date.now() + DURACAO);
  const seguro = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `divus_sessao=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DURACAO / 1000}${seguro}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  sessoes.delete(lerCookie(req, 'divus_sessao'));
  res.setHeader('Set-Cookie', 'divus_sessao=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/admin/eu', (req, res) => res.json({ logado: logado(req) }));

/* ---------- avisos em tempo real para o painel (Server-Sent Events) ---------- */
const paineis = new Set();
function avisar(tipo, dados) {
  const msg = `event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`;
  paineis.forEach(r => r.write(msg));
}
app.get('/api/admin/eventos', exigeLogin, (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('event: ola\ndata: {}\n\n');
  paineis.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); paineis.delete(res); });
});

/* ---------- cardápio ---------- */
app.get('/api/cardapio', (req, res) => res.json(db.cardapio(true)));
app.get('/api/admin/cardapio', exigeLogin, (req, res) => res.json(db.cardapio(false)));
app.put('/api/admin/cardapio', exigeLogin, (req, res) => {
  const itens = Array.isArray(req.body?.itens) ? req.body.itens.slice(0, 100) : null;
  if (!itens) return res.status(400).json({ erro: 'Lista de itens inválida.' });
  const limpos = itens.map((m, i) => ({
    id: txt(m.id, 40).replace(/[^\w-]/g, '') || 'i' + Date.now().toString(36) + i,
    nome: txt(m.nome, 80) || 'Item',
    desc: txt(m.desc, 300),
    litros: int(m.litros, 0, 1000),
    preco: Math.max(0, Math.round(Number(m.preco) * 100) / 100 || 0),
    ativo: !!m.ativo,
    img: /^img\/[\w.-]+$/.test(m.img || '') ? m.img : ''
  }));
  if (new Set(limpos.map(m => m.id)).size !== limpos.length) return res.status(400).json({ erro: 'Há itens com o mesmo id.' });
  db.salvarCardapio(limpos);
  res.json(db.cardapio(false));
});

/* ---------- pedidos (cliente) ---------- */
// Monta e confere um pedido. manual = lançado pela equipe no painel.
function montarPedido(b, manual) {
  const c = b.cliente || {};
  const cliente = {
    nome: txt(c.nome, 100), tel: txt(c.tel, 30), modo: c.modo === 'Retirada' ? 'Retirada' : 'Entrega',
    end: txt(c.end, 300), data: txt(c.data, 10), hora: txt(c.hora, 5),
    pag: PAGAMENTOS.includes(c.pag) ? c.pag : 'Pix', obs: txt(c.obs, 500),
    // origem: 'site' (enviado pelo site), 'whatsapp' (site que abriu o WhatsApp) ou 'manual' (equipe)
    origem: manual ? 'manual' : b.canal === 'whatsapp' ? 'whatsapp' : 'site',
    canal: manual ? (CANAIS.includes(c.canal) ? c.canal : CANAIS[0]) : ''
  };
  const erros = [];
  if (!cliente.nome) erros.push('nome');
  if (!manual && cliente.tel.replace(/\D/g, '').length < 10) erros.push('WhatsApp com DDD');
  if (!manual && cliente.modo === 'Entrega' && !cliente.end) erros.push('endereço');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cliente.data)) erros.push('data');
  if (!/^\d{2}:\d{2}$/.test(cliente.hora)) erros.push('horário');

  // Preços sempre vêm do banco, nunca do navegador do cliente
  const menu = new Map(db.cardapio(!manual).map(m => [m.id, m])); // a equipe pode lançar item esgotado
  const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 30).map(i => {
    const m = menu.get(String(i.id)); const qtd = int(i.qtd, 0, 50);
    return m && qtd ? { id: m.id, nome: m.nome, qtd, preco: m.preco, litros: m.litros } : null;
  }).filter(Boolean);
  if (!itens.length) erros.push('itens do pedido');
  if (erros.length) return { erro: 'Confira: ' + erros.join(', ') + '.' };

  const e = b.evento;
  const evento = e && typeof e === 'object' ? {
    tipo: txt(e.tipo, 40), convidados: int(e.convidados, 0, 5000), horas: int(e.horas, 0, 48),
    pctBebem: int(e.pctBebem, 0, 100), perfil: txt(e.perfil, 20),
    extras: (Array.isArray(e.extras) ? e.extras : []).slice(0, 5).map(x => txt(x, 20)),
    litrosNecessarios: int(e.litrosNecessarios, 0, 100000), litrosSugeridos: int(e.litrosSugeridos, 0, 100000),
    chopeiras: int(e.chopeiras, 0, 100), copos: int(e.copos, 0, 100000)
  } : null;

  const pedido = {
    id: crypto.randomUUID(), num: '#' + crypto.randomInt(1000, 10000), token: crypto.randomBytes(16).toString('hex'),
    criado: Date.now(), cliente, itens, evento,
    total: Math.round(itens.reduce((s, i) => s + i.qtd * i.preco, 0) * 100) / 100,
    litros: itens.reduce((s, i) => s + i.qtd * i.litros, 0)
  };
  return { pedido };
}
function registrar(pedido, status) {
  db.criarPedido(pedido);
  if (status !== 'novo') db.mudarStatus(pedido.id, status);
  const { token, ...semToken } = pedido;
  avisar('novo', { ...semToken, status, atualizado: Date.now() });
  console.log(`Novo pedido ${pedido.num} (${pedido.cliente.origem}) de ${pedido.cliente.nome} — R$ ${pedido.total}`);
}

// Pedido feito pelo cliente no site (canal: 'whatsapp' quando ele escolheu mandar pelo WhatsApp)
app.post('/api/pedidos', (req, res) => {
  const r = montarPedido(req.body || {}, false);
  if (r.erro) return res.status(400).json(r);
  registrar(r.pedido, 'novo');
  res.status(201).json({ id: r.pedido.id, num: r.pedido.num, token: r.pedido.token, total: r.pedido.total });
});

// Pedido lançado pela equipe no painel (ex.: chegou direto no WhatsApp)
app.post('/api/admin/pedidos', exigeLogin, (req, res) => {
  const r = montarPedido(req.body || {}, true);
  if (r.erro) return res.status(400).json(r);
  const status = ['novo', 'preparo', 'pronto', 'entregue'].includes(req.body?.status) ? req.body.status : 'preparo';
  registrar(r.pedido, status);
  res.status(201).json({ id: r.pedido.id, num: r.pedido.num, total: r.pedido.total });
});

// O cliente consulta o status só com o token que recebeu ao pedir
app.get('/api/pedidos/:id/status', (req, res) => {
  const p = db.pedido(req.params.id);
  if (!p || !req.query.token || req.query.token !== p.token) return res.status(404).json({ erro: 'Pedido não encontrado.' });
  res.json({ num: p.num, status: p.status, atualizado: p.atualizado });
});

/* ---------- pedidos (equipe) ---------- */
app.get('/api/admin/pedidos', exigeLogin, (req, res) => res.json(db.pedidos(int(req.query.limite || 300, 1, 1000))));
app.patch('/api/admin/pedidos/:id', exigeLogin, (req, res) => {
  const status = req.body?.status;
  if (!STATUS.includes(status)) return res.status(400).json({ erro: 'Status inválido.' });
  if (!db.mudarStatus(req.params.id, status)) return res.status(404).json({ erro: 'Pedido não encontrado.' });
  avisar('status', { id: req.params.id, status, atualizado: Date.now() });
  res.json({ ok: true });
});

app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
app.listen(PORT, () => {
  console.log(`\n🍺 Divus Beer rodando em http://localhost:${PORT}`);
  console.log(`   Painel da equipe:     http://localhost:${PORT}/painel\n`);
});
