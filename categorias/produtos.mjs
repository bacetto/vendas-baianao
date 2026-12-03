// Produtos mais vendidos por categoria e por loja, mês a mês (01/01 até ONTEM) — aba "Produtos" da página Vendas por Categoria.
// Lê o portal Universo Baianão pela API do próprio portal (Análise Dinâmica de Produto) e grava saida/produtos.json
// só com totais agregados por mês × categoria × produto × loja (nada de cliente, CPF, pedido ou vendedor).
// Reaproveita os meses da última publicação (BASE_PROD): relê sempre o mês atual e o anterior (cancelamentos e ajustes)
// e os meses lidos há mais de 7 dias. Para de ler no PRAZO (hora de Salvador); o que faltar fica com a leitura anterior.
import { chromium } from "playwright";
import fs from "node:fs"; import zlib from "node:zlib"; import crypto from "node:crypto";

const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA } = process.env;
if (!PORTAL_CPF || !PORTAL_SENHA) throw new Error("Faltam os secrets PORTAL_CPF e PORTAL_SENHA");
const PRAZO = process.env.PRAZO || "02:40";
const TESTE = process.env.TESTE === "1";
const SO_RAW = process.env.SO_RAW === "1";   // NÃO consulta o portal: usa só as linhas que a coleta do painel já guardou (mês atual e anterior)
const ARQ_BASE = process.env.BASE_PROD || "saida/base-produtos.json";
fs.mkdirSync("saida", { recursive: true });

const agoraBA = () => new Date(Date.now() - 3 * 3600e3);
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const ontem = (() => { const d = agoraBA(); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
const ANO = Number(ontem.slice(0, 4));
const FIM_ISO = process.env.FIM_ISO ? new Date(process.env.FIM_ISO).getTime() : 0;   // hora-limite absoluta (rodada da noite)
const passouPrazo = () => { if (FIM_ISO && Date.now() >= FIM_ISO) return true; const d = agoraBA(), [h, m] = PRAZO.split(":").map(Number); return d.getUTCHours() * 60 + d.getUTCMinutes() >= h * 60 + m && d.getUTCHours() < 12; };
const PAUSA = Number(process.env.PAUSA_MS || 30000);   // folga entre consultas: o portal tem um "disjuntor" que suspende a fonte se apertar demais

// meses do ano até ontem, cada um em semanas (01–07, 08–14, 15–21, 22–fim): consultas pequenas = leves pro portal
const meses = [];
for (let m = 1; m <= Number(ontem.slice(5, 7)); m++) {
  const fimMes = new Date(Date.UTC(ANO, m, 0)).getUTCDate(), mes = iso(ANO, m, 1).slice(0, 7);
  const partes = [];
  for (const [a, b] of [[1, 7], [8, 14], [15, 21], [22, fimMes]]) { const ini = iso(ANO, m, a); if (ini > ontem) continue; let fim = iso(ANO, m, b); if (fim > ontem) fim = ontem; partes.push({ ini, fim }); }
  meses.push({ mes, partes, ate: partes.at(-1).fim });
}

let anterior = { meses: {} };
try { const b = JSON.parse(fs.readFileSync(ARQ_BASE, "utf8")); if (b.ano === ANO) anterior = b; } catch (e) {}
const subs = anterior.subs || {};   // 03/12: código do produto → subcategoria (aba Top 5 por subcategoria)
const mesAtual = ontem.slice(0, 7), mesAnt = (() => { const [y, m] = mesAtual.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
// O portal suspende a fonte de vendas quando a consulta de produtos pesa (e isso derruba as outras automações).
// Por isso: mês atual e anterior vêm SEMPRE da base da coleta do painel (sem consultar o portal); o portal só é usado
// para completar meses antigos que ainda faltam, no máximo MAX_MESES por noite, e um mês antigo lido não é relido.
const MAX_MESES = Number(process.env.MAX_MESES || 2);
const precisa = (m) => { const a = anterior.meses?.[m.mes]; return m.mes !== mesAtual && m.mes !== mesAnt && (!a || a.ate !== m.ate); };
const fila = TESTE ? [{ mes: mesAtual, partes: [{ ini: ontem, fim: ontem }], ate: ontem }] : meses.filter(precisa).reverse().slice(0, MAX_MESES);

const browser = await chromium.launch({ channel: process.env.CHROME_CANAL || "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: "pt-BR", timezoneId: "America/Bahia" });
const page = await ctx.newPage();
page.setDefaultTimeout(60000);

async function login() {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  const cpf = page.getByPlaceholder(/CPF/i);
  await cpf.click();
  await cpf.pressSequentially(PORTAL_CPF.replace(/\D/g, ""), { delay: 60 });
  const senha = page.locator('input[type="password"]');
  await senha.click();
  await senha.pressSequentially(PORTAL_SENHA, { delay: 40 });
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /^Entrar$/i }).click();
  const colab = page.getByText(/^Portal do Colaborador$/i);
  await Promise.race([
    colab.waitFor({ timeout: 30000 }).then(() => colab.click()),
    page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 }),
  ]).catch(() => {});
  await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(3000);
  if (/\/login/.test(page.url())) throw new Error("Login no portal não passou");
  console.log("✅ Login no portal ok");
}

// roda DENTRO da página logada; devolve só os totais (produto × loja) do período e, no teste, só nomes de grupo
async function lerPeriodo({ ini, fim, teste }) {
  let req;
  self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null;
  try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  // fonte suspensa pelo portal ("indisponível"/"suspensas"): NÃO insiste — para tudo e deixa o portal respirar
  const get = async (u) => { for (let t = 0; ; t++) { try { return await api.get(u); } catch (e) { if (/indispon|suspens/i.test(String(e?.message || e))) throw new Error("FONTE_SUSPENSA: " + String(e?.message || e).slice(0, 80)); if (t >= 2) throw e; await espera(20000 * (t + 1)); } } };
  const limpa = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const numDaLoja = (txt) => { const t = limpa(txt); if (/^001\d{4}$/.test(t)) return t; const m = t.match(/(\d+)/); return m ? `001${m[1].padStart(4, "0")}` : t; };
  const r = await get(`/analise-dinamica-produto/dados?dataInicio=${ini}&dataFim=${fim}`);
  const linhas = r.linhas || [];
  if (teste) {
    const g = {}; for (const l of linhas) g[limpa(l.grupo)] = (g[limpa(l.grupo)] || 0) + 1;
    const l0 = linhas[0] || {};
    return { n: linhas.length, grupos: g, exProduto: limpa(l0.produto), exLoja: limpa(l0.loja), tipos: [...new Set(linhas.map((l) => l.tipo))], campos: Object.keys(l0), exData: String(l0.data), datasComHora: linhas.filter((l) => /T\d\d:\d\d|\d\d:\d\d/.test(String(l.data)) && !/T00:00(:00)?/.test(String(l.data))).length, camposHora: Object.keys(l0).filter((k) => /hora|time|emissao|criad|created|dt/i.test(k)).map((k) => k + "=" + String(l0[k]).slice(0, 25)) };
  }
  const prod = {}, gl = {}, gnome = {}, sub = {};
  for (const l of linhas) {
    const gr = limpa(l.grupo), gc = (gr.match(/^(\d+)\s*-/) || [])[1] || gr || "??";
    gnome[gc] = gr.replace(/^\d+\s*-\s*/, "");
    const loja = numDaLoja(l.loja), v = Number(l.valorTotal) || 0, q = l.tipo === "DEVOLUCAO" ? -Math.abs(Number(l.quantidade) || 0) : Number(l.quantidade) || 0;
    const [pc, ...pn] = limpa(l.produto).split(" - ");
    const k = `${gc}|${pc}`; if (limpa(l.subgrupo)) sub[pc] = limpa(l.subgrupo);
    const p = (prod[k] ||= { g: gc, c: pc, n: pn.join(" - ") || pc, m: limpa(l.marca), l: {} });
    const x = (p.l[loja] ||= [0, 0]); x[0] += v; x[1] += q;
    (gl[gc] ||= {})[loja] = ((gl[gc] ||= {})[loja] || 0) + v;
  }
  return { prod, gl, gnome, sub, n: linhas.length };
}
async function filiais() {
  return page.evaluate(async () => {
    let req; self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
    let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
    if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
    const out = []; for (let pg = 1; pg < 20; pg++) { const r = await api.get(`/filiais?page=${pg}`); out.push(...r.items); if (pg >= r.pagination.totalPages) break; }
    const limpa = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
    return Object.fromEntries(out.filter((f) => /^001\d{4}$/.test(limpa(f.codigoProtheus))).map((f) => [limpa(f.codigoProtheus), { num: Number(limpa(f.codigoProtheus).slice(3)), nome: limpa(f.tradeName) || limpa(f.name), regional: limpa(f.regional) || "Sem regional" }]));
  });
}

const r2 = (x) => Math.round(x * 100) / 100;
const lidos = {};
let diasOut = anterior.dias || null;
// Semente sem custo pro portal: a coleta do painel guarda (criptografado, ramo dados-raw) as linhas de venda do mês atual e do anterior
async function sementeRaw() {
  const r = await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/dados-raw/raw.enc?t=${Date.now()}`);
  if (!r.ok) throw new Error(`raw.enc HTTP ${r.status}`);
  const e = await r.json(), b = Buffer.from(e.dados, "base64");
  // 02/12: a base da coleta passou pra chave nova dos dados (RAW_SENHA); a senha das Categorias continua a mesma (SENHA)
  let raw;
  for (const senha of [process.env.RAW_SENHA, process.env.SENHA, process.env.SENHA_ANTIGA].filter(Boolean)) {
    try {
      const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
      const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16));
      raw = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()]))); break;
    } catch (x) {}
  }
  if (!raw) throw new Error("raw.enc não abriu");
  const limpa = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
  const numDaLoja = (t0) => { const t = limpa(t0); if (/^001\d{4}$/.test(t)) return t; const m = t.match(/(\d+)/); return m ? `001${m[1].padStart(4, "0")}` : t; };
  for (const f of raw.filiais || []) { const c = limpa(f.codigoProtheus); if (/^001\d{4}$/.test(c)) lojas[c] = { num: Number(c.slice(3)), nome: limpa(f.tradeName) || limpa(f.name), regional: limpa(f.regional) || "Sem regional" }; }
  const linhas = [...(raw.dados?.atual || []), ...(raw.dados?.anterior || [])].filter((l) => String(l.data).slice(0, 10) <= ontem);
  const porMes = {};
  for (const l of linhas) { const m = String(l.data).slice(0, 7); (porMes[m] ||= []).push(l); }
  // dia a dia (aba Produtos › Dia): catálogo único + por dia {produto: {loja: [valor, qtd]}} e total da categoria por loja
  {
    const cat = {}, d = {};
    for (const l of linhas) {
      const dia = String(l.data).slice(0, 10), gr = limpa(l.grupo), gc = (gr.match(/^(\d+)\s*-/) || [])[1] || gr || "??";
      const lj = numDaLoja(l.loja), v = Number(l.valorTotal) || 0, q = l.tipo === "DEVOLUCAO" ? -Math.abs(Number(l.quantidade) || 0) : Number(l.quantidade) || 0;
      const [pc, ...pn] = limpa(l.produto).split(" - "), k = `${gc}|${pc}`; if (limpa(l.subgrupo)) subs[pc] = limpa(l.subgrupo);
      cat[k] ||= [gc, pc, pn.join(" - ") || pc, limpa(l.marca)];
      const o = (d[dia] ||= { p: {}, gl: {} }), x = ((o.p[k] ||= {})[lj] ||= [0, 0]); x[0] += v; x[1] += q;
      (o.gl[gc] ||= {})[lj] = (o.gl[gc][lj] || 0) + v;
    }
    for (const o of Object.values(d)) {
      o.p = Object.fromEntries(Object.entries(o.p).map(([k, ls]) => [k, Object.fromEntries(Object.entries(ls).map(([lj, [v, q]]) => [lj, [r2(v), q]]))]).filter(([, ls]) => Object.values(ls).reduce((a, [v]) => a + v, 0) > 0));
      o.gl = Object.fromEntries(Object.entries(o.gl).map(([g, x]) => [g, Object.fromEntries(Object.entries(x).map(([lj, v]) => [lj, r2(v)]))]));
    }
    diasOut = { cat, d };
    console.log(`✅ dia a dia: ${Object.keys(d).length} dias (base da coleta, sem consulta ao portal)`);
  }
  for (const mm of meses) {
    const ls = porMes[mm.mes]; if (!ls?.length) continue;
    // o mês tem que estar completo na base da coleta (do dia 1 até o último dia do mês, ou até ontem)
    const dias = new Set(ls.map((l) => String(l.data).slice(0, 10)));
    if (!dias.has(`${mm.mes}-01`) || ![...dias].some((x) => x >= mm.ate.slice(0, 10) || x >= mm.ate)) continue;
    const prod = {}, gl = {};
    for (const l of ls) {
      const gr = limpa(l.grupo), gc = (gr.match(/^(\d+)\s*-/) || [])[1] || gr || "??"; gnomes[gc] = gr.replace(/^\d+\s*-\s*/, "");
      const lj = numDaLoja(l.loja), v = Number(l.valorTotal) || 0, q = l.tipo === "DEVOLUCAO" ? -Math.abs(Number(l.quantidade) || 0) : Number(l.quantidade) || 0;
      const [pc, ...pn] = limpa(l.produto).split(" - "), kk = `${gc}|${pc}`; if (limpa(l.subgrupo)) subs[pc] = limpa(l.subgrupo);
      const p = (prod[kk] ||= { g: gc, c: pc, n: pn.join(" - ") || pc, m: limpa(l.marca), l: {} });
      const x = (p.l[lj] ||= [0, 0]); x[0] += v; x[1] += q;
      (gl[gc] ||= {})[lj] = (gl[gc][lj] || 0) + v;
    }
    const lista = Object.values(prod).map((p) => [p.g, p.c, p.n, p.m, Object.fromEntries(Object.entries(p.l).filter(([, [v, q]]) => Math.abs(v) >= 0.01 || q).map(([lj, [v, q]]) => [lj, [r2(v), q]]))])
      .filter((p) => Object.values(p[4]).reduce((s, [v]) => s + v, 0) > 0);
    lidos[mm.mes] = { lido: new Date().toISOString(), ate: mm.ate, prods: lista, gl: Object.fromEntries(Object.entries(gl).map(([g, o]) => [g, Object.fromEntries(Object.entries(o).map(([lj, v]) => [lj, r2(v)]))])), fonte: "coleta" };
    console.log(`✅ ${mm.mes} montado da base da coleta (${ls.length} linhas, ${lista.length} produtos) — sem consulta ao portal`);
  }
}
let lojas = anterior.lojas || {}, gnomes = anterior.grupos || {}, falhas = 0, estoque = null;
const salvar = () => fs.writeFileSync(ARQ_BASE, JSON.stringify({ ano: ANO, lojas, grupos: gnomes, subs, estoque: estoque || anterior.estoque, meses: { ...anterior.meses, ...lidos }, dias: diasOut }));
if (!TESTE) { try { await sementeRaw(); salvar(); } catch (e) { console.log("⚠️ base da coleta não usada: " + String(e.message).slice(0, 80)); } }
// o que já veio da base da coleta não precisa ir ao portal
for (let i = fila.length - 1; i >= 0; i--) if (lidos[fila[i].mes]) fila.splice(i, 1);
// 03/12 (Gabriel): estoque por loja (BI > Estoque por Loja): disponível (01 ARMAZEM GERAL) e mostruário (03 MOSTRUARIO); loja 97 = CD
async function lerEstoque() {
  try {
    estoque = await page.evaluate(async () => {
      let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
      let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
      if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
      const j = await api.get("/estoque-lojas/resumo"), d = {}, m = {};
      for (const p of j.produtos || []) {
        const alvo = /MOSTRU/i.test(p.classificacao) ? m : d, o = {};
        for (const [lj, q] of Object.entries(p.porLoja || {})) if (Number(q)) o[lj] = Number(q);
        if (Object.keys(o).length) alvo[String(p.codigo).trim()] = Object.assign(alvo[String(p.codigo).trim()] || {}, o);
      }
      return { em: new Date().toISOString(), d, m };
    });
    console.log(`✅ estoque: ${Object.keys(estoque.d).length} produtos com estoque, ${Object.keys(estoque.m).length} em mostruário`);
  } catch (e) { console.log("⚠️ estoque não lido:", String(e.message).slice(0, 80)); }
}
// no modo só-base (sem ler meses do portal) entra no portal só pra ler o estoque (é rápido)
if (SO_RAW) try { await login(); await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!self.webpackChunk_N_E, null, { timeout: 90000 }); await lerEstoque(); } catch (e) { console.log("⚠️ estoque não lido:", String(e.message).slice(0, 80)); }
if (!SO_RAW) try {
  await login();
  await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!self.webpackChunk_N_E, null, { timeout: 90000 });
  await lerEstoque();
  if (TESTE) {
    const x = await page.evaluate(lerPeriodo, { ...fila[0].partes[0], teste: true });
    console.log(`✅ TESTE: ${x.n} linhas · tipos ${JSON.stringify(x.tipos)} · loja ex. "${x.exLoja}" · produto ex. "${x.exProduto}"`);
    console.log(`✅ grupos: ${JSON.stringify(Object.keys(x.grupos))}`);
    console.log(`✅ campos: ${JSON.stringify(x.campos)} · data ex.: ${x.exData} · linhas com hora: ${x.datasComHora} · campos de hora: ${JSON.stringify(x.camposHora)}`);
    const f = await filiais(); console.log(`✅ filiais: ${Object.keys(f).length}`);
    process.exit(0);
  }
  try { lojas = { ...lojas, ...(await filiais()) }; } catch (e) { console.log("⚠️ filiais não lidas: usa as da leitura anterior"); }
  console.log(`✅ ${fila.length} mês(es) para ler (de ${meses.length}) · até ${ontem}`);
  let suspensoes = 0;
  for (let i = 0; i < fila.length; i++) {
    const m = fila[i];
    if (passouPrazo()) { console.log(`⚠️ prazo das ${PRAZO}: parando, o resto fica com a leitura anterior`); break; }
    const t0 = Date.now();
    try {
      const prod = {}, gl = {}; let n = 0;
      for (const p of m.partes) {
        const x = await page.evaluate(lerPeriodo, { ...p, teste: false });
        n += x.n; Object.assign(gnomes, x.gnome); Object.assign(subs, x.sub || {});
        for (const [k, a] of Object.entries(x.prod)) { const b = (prod[k] ||= { g: a.g, c: a.c, n: a.n, m: a.m, l: {} }); for (const [lj, [v, q]] of Object.entries(a.l)) { const y = (b.l[lj] ||= [0, 0]); y[0] += v; y[1] += q; } }
        for (const [g, o] of Object.entries(x.gl)) for (const [lj, v] of Object.entries(o)) (gl[g] ||= {})[lj] = (gl[g][lj] || 0) + v;
        await page.waitForTimeout(PAUSA);
      }
      if (!n) throw new Error("mês sem linhas");
      // produto: [grupo, código, nome, marca, {loja: [valor, qtd]}] — só lojas com movimento; produto sem venda líquida sai da lista
      const lista = Object.values(prod).map((p) => [p.g, p.c, p.n, p.m, Object.fromEntries(Object.entries(p.l).filter(([, [v, q]]) => Math.abs(v) >= 0.01 || q).map(([lj, [v, q]]) => [lj, [r2(v), q]]))])
        .filter((p) => Object.values(p[4]).reduce((s, [v]) => s + v, 0) > 0);
      lidos[m.mes] = { lido: new Date().toISOString(), ate: m.ate, prods: lista, gl: Object.fromEntries(Object.entries(gl).map(([g, o]) => [g, Object.fromEntries(Object.entries(o).map(([lj, v]) => [lj, r2(v)]))])) };
      salvar();
      console.log(`✅ ${m.mes} lido (${n} linhas, ${lista.length} produtos, ${Math.round((Date.now() - t0) / 1000)}s)`);   // registro público: sem valores
    } catch (e) {
      falhas++;
      console.log(`⚠️ ${m.mes} não lido: ${String(e.message).slice(0, 100)}`);
      // portal suspendeu a fonte: de madrugada ninguém mais usa o portal, então espera ela voltar (sem consultar nada) e continua
      if (/FONTE_SUSPENSA/.test(String(e.message))) {
        if (++suspensoes > 4) { console.log("⚠️ o portal suspendeu a consulta de novo: parando (o resto fica para a próxima rodada)"); break; }
        console.log(`⚠️ o portal suspendeu a consulta: esperando 8 min para ele voltar (${suspensoes}/4)`);
        const t1 = Date.now(); while (Date.now() - t1 < 8 * 60e3 && !passouPrazo()) await new Promise((r) => setTimeout(r, 15000));
        falhas--; i--; continue;
      }
      if (/login|Token|401/i.test(String(e.message))) { await login().catch(() => {}); await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }).catch(() => {}); }
    }
  }
} finally {
  await browser.close();
}
else await browser.close();

const todos = { ...anterior.meses, ...lidos };
const faltam = meses.filter((m) => !todos[m.mes]).map((m) => m.mes);
if (!Object.keys(lidos).length && faltam.length) throw new Error("nenhum mês lido do portal");
// parcial também publica: a aba mostra o que já entrou e avisa os meses que faltam (a próxima rodada completa)
if (faltam.length) console.log(`⚠️ ainda faltam: ${faltam.join(", ")} — publica o que já entrou`);
const out = { geradoEm: new Date().toISOString(), ano: ANO, ate: ontem, lojas, grupos: gnomes, subs, estoque: estoque || anterior.estoque || null, faltam, dias: diasOut, meses: Object.fromEntries(meses.filter((m) => todos[m.mes]).map((m) => [m.mes, todos[m.mes]])) };
fs.writeFileSync("saida/produtos.json", JSON.stringify(out));
console.log(`✅ produtos.json: ${meses.length} meses (${Object.keys(lidos).length} lidos agora, ${falhas} falha(s)) · ${(fs.statSync("saida/produtos.json").size / 1048576).toFixed(1)} MB`);
