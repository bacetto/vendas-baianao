// Página à parte (só os donos): lucro por produto = venda − custo unitário do produto no Universo × quantidade.
// Venda: a mesma base da página Vendas por Categoria (categorias/produtos.enc, mês × produto × loja, já sem devoluções).
// Custo: o custo unitário de cada produto nos orçamentos do Universo (/regras-desconto/historico-orcamentos).
//   O portal só guarda uns meses de orçamentos, então o histórico lido fica guardado (cifrado, ramo lp-base) e vai crescendo.
//   Custo do produto no mês = o custo mais frequente nos orçamentos do mês; sem orçamento no mês, o último antes; senão o primeiro depois.
// Saída: cifrada com a CHAVE PÚBLICA (lp/chave-publica.pem). Só quem tem a senha de um dono abre a chave privada (lp/acessos.json).
// O registro do GitHub é público: aqui só se imprimem contagens, nunca valores.
// Uso: SENHA=<DADOS_CHAVE> [SENHA_ANTIGA] REPO=dono/repo PORTAL_CPF PORTAL_SENHA node lp/gerar.mjs   (TESTE=1: só testa o acesso aos orçamentos)
import { chromium } from "playwright";
import fs from "node:fs"; import zlib from "node:zlib"; import crypto from "node:crypto";

const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA, REPO } = process.env;
const TESTE = process.env.TESTE === "1";
fs.mkdirSync("saida", { recursive: true });

function abreSimetrico(e) {
  const b = Buffer.from(e.dados, "base64"); let ult;
  for (const senha of [process.env.SENHA, process.env.SENHA_ANTIGA].filter(Boolean)) {
    try {
      const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
      const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16));
      return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()])));
    } catch (x) { ult = x; }
  }
  throw ult || new Error("sem senha");
}
async function baixa(ramo, arq) {
  const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${ramo}/${arq}?t=${Date.now()}`);
  if (!r.ok) throw new Error(`${ramo}/${arq}: HTTP ${r.status}`);
  return r.json();
}

// 1) venda por produto (publicada pela página Vendas por Categoria)
let prod = null;
if (!TESTE) { prod = abreSimetrico(await baixa("categorias", "produtos.enc")); console.log(`✅ venda: ${Object.keys(prod.meses || {}).length} meses (até ${prod.ate})`); }

// 1b) resumo de vendas do Universo por loja (publicado pela página Portes das Lojas): venda, lucro e custo da venda
//     (o custo da venda já tem impostos e despesas; é a base da margem dos regionais). Por mês × loja: [venda, custoVenda, lucro].
let resumo = {};
if (!TESTE) try {
  const po = abreSimetrico(await baixa("portes", "portes.enc"));
  // o resumo chama a loja de "LOJA 11"; a venda, de "0010011": casa pelo número da loja
  const porNum = {}; for (const [c, l] of Object.entries(prod.lojas || {})) if (l?.num != null) porNum[Number(l.num)] = c;
  const codLoja = (k) => { const m = String(k).match(/^LOJA\s*0*(\d+)/i); return m ? porNum[Number(m[1])] : prod.lojas?.[k] ? k : null; };
  let semCasar = 0;
  for (const pt of po.partes || []) { const M = (resumo[pt.mes] ||= {});
    for (const l of pt.lojas || []) { const cod = codLoja(l[0]); if (!cod) { semCasar++; continue; } const y = (M[cod] ||= [0, 0, 0]); y[0] += l[3] || 0; y[1] += l[5] || 0; y[2] += l[4] || 0; } }
  for (const M of Object.values(resumo)) for (const y of Object.values(M)) for (let i = 0; i < 3; i++) y[i] = Math.round(y[i] * 100) / 100;
  const lojasP = new Set(Object.values(prod.meses || {}).flatMap((M) => (M.prods || []).flatMap((p) => Object.keys(p[4] || {}))));
  const lojasR = new Set(Object.values(resumo).flatMap((M) => Object.keys(M)));
  console.log(`✅ resumo por loja (Portes): ${Object.keys(resumo).length} meses até ${po.ate} · lojas da venda achadas no resumo: ${[...lojasP].filter((l) => lojasR.has(l)).length} de ${lojasP.size} · linhas do resumo sem loja: ${semCasar}`);
} catch (e) { console.log("⚠️ resumo por loja não lido (" + String(e.message).slice(0, 60) + ") — aba após impostos fica sem dados"); }

// 2) histórico de custos já guardado: { id: [data, [[código, custoUnit], ...]] }
let hist = {};
if (!TESTE) try { hist = abreSimetrico(await baixa("lp-base", "custos.enc")).hist || {}; console.log(`✅ histórico de custos guardado: ${Object.keys(hist).length} orçamentos`); }
catch (e) { console.log("⚠️ sem histórico guardado ainda (" + String(e.message).slice(0, 60) + ") — começa do que o portal tem"); }

// 3) orçamentos do portal (só leitura, em páginas de 100, com pausa: leve pro portal)
const browser = await chromium.launch({ channel: process.env.CHROME_CANAL || "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: "pt-BR", timezoneId: "America/Bahia" })).newPage();
page.setDefaultTimeout(60000);
async function login() {
  if (!PORTAL_CPF || !PORTAL_SENHA) throw new Error("Faltam os secrets do login do portal");
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  const cpf = page.getByPlaceholder(/CPF/i); await cpf.click(); await cpf.pressSequentially(PORTAL_CPF.replace(/\D/g, ""), { delay: 60 });
  const senha = page.locator('input[type="password"]'); await senha.click(); await senha.pressSequentially(PORTAL_SENHA, { delay: 40 });
  await page.waitForTimeout(500); await page.getByRole("button", { name: /^Entrar$/i }).click();
  const colab = page.getByText(/^Portal do Colaborador$/i);
  await Promise.race([colab.waitFor({ timeout: 30000 }).then(() => colab.click()), page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 })]).catch(() => {});
  await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(3000);
  if (/\/login/.test(page.url())) throw new Error("Login no portal não passou");
  await page.goto(`${BASE}/portal/colaborador/processos/vendas/orcamentos-aprovacao`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!self.webpackChunk_N_E, null, { timeout: 90000 });
  console.log("✅ Login no portal ok");
}
async function lerPagina(p) {
  return page.evaluate(async (p) => {
    let req; self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
    let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
    if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
    const r = await api.get(`/regras-desconto/historico-orcamentos?page=${p}&pageSize=100`);
    return { tp: r.pagination?.totalPages || 0, total: r.pagination?.total || 0, scope: r.scope ?? null,
      itens: (r.items || []).map((it) => [String(it.id), String(it.requestedDate || it.requestedAt || "").slice(0, 10),
        (it.products || []).map((x) => [String(x.code || "").trim(), Math.round(Number(x.unitCost) * 100) / 100]).filter((x) => x[0] && x[1] > 0)]) };
  }, p);
}
let lidosAgora = 0, tp = 0;
try {
  await login();
  const p1 = await lerPagina(1); tp = p1.tp;
  if (TESTE) { console.log(`✅ TESTE: orçamentos acessíveis: ${p1.total} em ${p1.tp} páginas · escopo: ${JSON.stringify(p1.scope).slice(0, 80)} · 1º com custo: ${p1.itens.some((i) => i[2].length)}`); await browser.close(); process.exit(0); }
  const guarda = (r) => { for (const [id, d, ps] of r.itens) if (d && ps.length) { hist[id] = [d, ps]; lidosAgora++; } };
  guarda(p1);
  for (let p = 2; p <= tp; p++) {
    let r = null;
    for (let t = 0; t < 3 && !r; t++) { try { r = await lerPagina(p); } catch (e) { if (/Token|401|login/i.test(String(e.message))) await login().catch(() => {}); await page.waitForTimeout(5000 * (t + 1)); } }
    if (!r) { console.log(`⚠️ página ${p} de orçamentos não lida`); continue; }
    guarda(r); await page.waitForTimeout(300);
  }
  console.log(`✅ orçamentos lidos agora: ${lidosAgora} (${tp} páginas) · no histórico: ${Object.keys(hist).length}`);
} catch (e) {
  console.log("⚠️ orçamentos não lidos agora: " + String(e.message).slice(0, 100) + " — usa só o histórico guardado");
} finally { await browser.close().catch(() => {}); }
if (!Object.keys(hist).length) throw new Error("sem nenhum custo (nem do portal nem guardado)");
fs.writeFileSync("saida/custos.json", JSON.stringify({ hist }));

// 4) custo de cada produto em cada mês
const porCod = {};   // código → [[data, custo], ...]
for (const [d, ps] of Object.values(hist)) for (const [c, u] of ps) (porCod[c] ||= []).push([d, u]);
const datas = Object.values(hist).map((h) => h[0]).sort(), custoDesde = datas[0];
function custoMes(c, mes) {
  const rs = porCod[c]; if (!rs) return null;
  const no = rs.filter((r) => r[0].slice(0, 7) === mes);
  if (no.length) {   // mais frequente; empate → o mais recente
    const f = {}; for (const [d, u] of no) { const x = (f[u] ||= { n: 0, d: "" }); x.n++; if (d > x.d) x.d = d; }
    const [u] = Object.entries(f).sort((a, b) => b[1].n - a[1].n || (b[1].d > a[1].d ? 1 : -1))[0];
    const us = no.map((r) => r[1]);
    return { u: Number(u), f: "m", n: no.length, min: Math.min(...us), max: Math.max(...us) };
  }
  const antes = rs.filter((r) => r[0] < mes + "-01").sort((a, b) => (a[0] < b[0] ? 1 : -1));
  if (antes.length) return { u: antes[0][1], f: "a", d: antes[0][0] };
  const dep = rs.filter((r) => r[0].slice(0, 7) > mes).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return dep.length ? { u: dep[0][1], f: "d", d: dep[0][0] } : null;
}
const meses = {};
let comCusto = 0, semCusto = 0;
for (const [mes, M] of Object.entries(prod.meses || {})) {
  meses[mes] = { ate: M.ate, prods: (M.prods || []).map(([g, c, n, m, l]) => {
    const k = custoMes(c, mes); k ? comCusto++ : semCusto++;
    return [g, c, n, m, l, k ? k.u : null, k ? (k.f === "m" ? ["m", k.n, k.min, k.max] : [k.f, k.d]) : null];
  }) };
}
const out = { geradoEm: new Date().toISOString(), ano: prod.ano, ate: prod.ate, custoDesde, resumo, lojas: prod.lojas, grupos: prod.grupos, subs: prod.subs || {}, meses };
fs.writeFileSync("saida/lp.json", JSON.stringify(out));
console.log(`✅ lp.json: ${Object.keys(meses).length} meses · produto×mês com custo: ${comCusto}, sem custo: ${semCusto} · custos desde ${custoDesde}`);

// 5) cifra com a chave pública: chave AES nova a cada publicação, embrulhada com RSA-OAEP
const pub = crypto.createPublicKey(fs.readFileSync(new URL("./chave-publica.pem", import.meta.url)));
const k = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv("aes-256-gcm", k, iv);
const dados = Buffer.concat([ci.update(zlib.gzipSync(Buffer.from(JSON.stringify(out)))), ci.final(), ci.getAuthTag()]);
const kk = crypto.publicEncrypt({ key: pub, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, k);
fs.mkdirSync("pub", { recursive: true });
fs.writeFileSync("pub/lp.enc", JSON.stringify({ v: 1, k: kk.toString("base64"), iv: iv.toString("base64"), dados: dados.toString("base64") }));
console.log(`✅ pub/lp.enc cifrado (${(fs.statSync("pub/lp.enc").size / 1048576).toFixed(1)} MB)`);
