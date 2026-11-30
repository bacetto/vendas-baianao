// Portes das Lojas — lê o portal Universo Baianão (API do próprio portal) e grava saida/portes.json.
// Só números agregados POR LOJA, em quinzenas de 01/01 até ONTEM (o dia de hoje não entra).
// Reaproveita as quinzenas já lidas (BASE=arquivo decifrado): relê sempre o mês atual e o anterior (cancelamentos e
// ajustes) e no máx. 4 quinzenas antigas por noite (as lidas há mais de 7 dias, as mais velhas primeiro), para não pesar.
// Para de ler no PRAZO (hora de Salvador) para nunca encostar na carga da madrugada do painel (03h); o que não deu
// tempo fica para a noite seguinte (o progresso é guardado mesmo se a leitura não terminar).
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA } = process.env;
if (!PORTAL_CPF || !PORTAL_SENHA) throw new Error("Faltam os secrets PORTAL_CPF e PORTAL_SENHA");
const PRAZO = process.env.PRAZO || "02:40";
const TESTE = process.env.TESTE === "1";
const ARQ_BASE = process.env.BASE || "saida/base.json";
fs.mkdirSync("saida", { recursive: true });

const agoraBA = () => new Date(Date.now() - 3 * 3600e3);
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const ontem = (() => { const d = agoraBA(); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
const ANO = Number(ontem.slice(0, 4));
const passouPrazo = () => { const d = agoraBA(), [h, m] = PRAZO.split(":").map(Number); return d.getUTCHours() * 60 + d.getUTCMinutes() >= h * 60 + m && d.getUTCHours() < 12; };

const partes = [];
for (let m = 1; m <= Number(ontem.slice(5, 7)); m++) {
  const fimMes = new Date(Date.UTC(ANO, m, 0)).getUTCDate();
  for (const [a, b] of [[1, 15], [16, fimMes]]) {
    const ini = iso(ANO, m, a); if (ini > ontem) continue;
    let fim = iso(ANO, m, b); if (fim > ontem) fim = ontem;
    partes.push({ ini, fim, mes: ini.slice(0, 7) });
  }
}

let anterior = {};
try { const b = JSON.parse(fs.readFileSync(ARQ_BASE, "utf8")); if (b.ano === ANO) for (const p of b.partes || []) anterior[`${p.ini}_${p.fim}`] = p; } catch (e) {}
const mesAtual = ontem.slice(0, 7), mesAnt = (() => { const [y, m] = mesAtual.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
const chave = (p) => `${p.ini}_${p.fim}`;
const faltando = partes.filter((p) => !anterior[chave(p)]);
const recentes = partes.filter((p) => anterior[chave(p)] && (p.mes === mesAtual || p.mes === mesAnt));
const velhas = partes.filter((p) => anterior[chave(p)] && p.mes !== mesAtual && p.mes !== mesAnt && Date.now() - new Date(anterior[chave(p)].lido) > 7 * 864e5)
  .sort((a, b) => new Date(anterior[chave(a)].lido) - new Date(anterior[chave(b)].lido)).slice(0, 4);
// ordem: o mês atual/anterior primeiro (o que mais muda), depois o que nunca foi lido (mais recente primeiro), depois as velhas
const fila = TESTE ? [{ ini: ontem, fim: ontem, mes: mesAtual }] : [...recentes.reverse(), ...faltando.reverse(), ...velhas];

const browser = await chromium.launch(process.env.CHROME_EXE ? { executablePath: process.env.CHROME_EXE } : { channel: process.env.CHROME_CANAL || "chrome" });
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

// roda DENTRO da página logada: usa o cliente de API do próprio portal; devolve só os totais por loja
async function lerParte(p) {
  let req;
  self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null;
  try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  let r;
  for (let t = 0; ; t++) {
    try { r = await api.get(`/vendas-lojas/resumo?dataInicio=${p.ini}&dataFim=${p.fim}`); break; }
    catch (e) { if (t >= 4) throw e; await espera(8000 * (t + 1)); }
  }
  const nomes = Object.fromEntries((r.categorias || []).map((c) => [c.codigo, c.descricao]));
  const R = (v) => Math.round((v || 0) * 100) / 100;
  // [loja, nome, regional, venda, lucro, custo, sorteValor, sorteQtde, garantia, pacote, cat01..cat05]
  const lojas = (r.porLoja || []).map((l) => {
    const c = Object.fromEntries((l.porCategoria || []).map((x) => [x.codigo, x.venda || 0]));
    return [String(l.loja || l.filial || "").trim(), String(l.tradeName || "").trim(), String(l.regional || "").trim(),
      R(l.mercantil?.venda), R(l.margem?.lucro), R(l.margem?.custoVenda), R(l.sorte?.valor), l.sorte?.qtde || 0, R(l.garantia?.valor), R(l.pacoteServicos?.valor),
      R(c["01"]), R(c["02"]), R(c["03"]), R(c["04"]), R(c["05"])];
  });
  return { total: r.geral?.mercantil?.venda || 0, nomes, lojas };
}

const lidas = {};
let falhas = 0;
try {
  await login();
  await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!self.webpackChunk_N_E, null, { timeout: 90000 });
  console.log(`✅ ${fila.length} quinzena(s) para ler (de ${partes.length}; ${faltando.length} nunca lidas) · até ${ontem}`);
  for (const p of fila) {
    if (passouPrazo()) { console.log(`⚠️ prazo das ${PRAZO}: parando a leitura, o resto fica para a próxima`); break; }
    const t0 = Date.now();
    try {
      const x = await page.evaluate(lerParte, p);
      if (!x.lojas.length) throw new Error("resposta sem lojas");
      const soma = x.lojas.reduce((s, l) => s + l[3], 0);
      if (Math.abs(soma - x.total) > Math.max(1000, Math.abs(x.total) * 0.005)) throw new Error("lojas não batem com o total");
      lidas[chave(p)] = { ...p, ...x, lido: new Date().toISOString() };
      console.log(`✅ ${p.ini}..${p.fim} lida (${x.lojas.length} lojas, ${Math.round((Date.now() - t0) / 1000)}s)`);   // registro público: sem valores
    } catch (e) {
      falhas++;
      console.log(`⚠️ ${p.ini}..${p.fim} não lida: ${String(e.message).slice(0, 100)}`);
      if (/login|Token|401/i.test(String(e.message))) { await login().catch(() => {}); await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }).catch(() => {}); }
    }
    await page.waitForTimeout(3000);
  }
} finally {
  await browser.close();
}

if (TESTE) { console.log(`✅ TESTE ok: ${Object.keys(lidas).length} consulta(s) lida(s)`); process.exit(Object.keys(lidas).length ? 0 : 1); }

// guarda o progresso (publicado mesmo se esta noite não terminar: a próxima continua de onde parou)
const baseNova = { ano: ANO, partes: Object.values({ ...anterior, ...lidas }).filter((p) => partes.some((q) => chave(q) === chave(p))) };
fs.writeFileSync(ARQ_BASE, JSON.stringify(baseNova));

const finais = partes.map((p) => lidas[chave(p)] || anterior[chave(p)]).filter(Boolean);
const faltam = partes.length - finais.length;
if (!Object.keys(lidas).length) throw new Error("nenhuma quinzena lida do portal");
if (faltam) throw new Error(`${faltam} quinzena(s) ainda sem dados — o progresso foi guardado, termina na próxima leitura`);
const nomes = { "01": "Colchões e Box", "02": "Eletro", "03": "Eletroportáteis", "04": "Estofado", "05": "Móveis" };
for (const p of finais) Object.assign(nomes, p.nomes || {});
for (const k of Object.keys(nomes)) if (!/^\d+$/.test(k)) delete nomes[k];
const out = { geradoEm: new Date().toISOString(), ano: ANO, ate: ontem, nomes, partes: finais.map(({ nomes: _n, ...p }) => p), relidas: Object.keys(lidas).length, falhas };
fs.writeFileSync("saida/portes.json", JSON.stringify(out));
console.log(`✅ portes.json: ${finais.length} quinzenas (${out.relidas} lidas agora, ${falhas} falha(s))`);
