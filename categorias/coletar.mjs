// Vendas por Categoria — lê o portal Universo Baianão (API do próprio portal) e grava saida/categorias.json.
// Só números agregados: venda por categoria, por regional, em quinzenas de 01/01 até ONTEM (o dia de hoje não entra).
// Reaproveita as quinzenas da última publicação (BASE=arquivo decifrado): relê sempre o mês atual e o anterior
// (cancelamentos e ajustes) e as quinzenas lidas há mais de 7 dias. Para de ler no PRAZO (hora de Salvador) para nunca
// encostar na carga da madrugada do painel (03h); o que não deu tempo fica com a leitura anterior.
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA } = process.env;
if (!PORTAL_CPF || !PORTAL_SENHA) throw new Error("Faltam os secrets PORTAL_CPF e PORTAL_SENHA");
const PRAZO = process.env.PRAZO || "02:40";          // hora de Salvador em que para de ler o portal
const TESTE = process.env.TESTE === "1";               // teste leve: 1 consulta de 1 dia, não grava nada
fs.mkdirSync("saida", { recursive: true });

const agoraBA = () => new Date(Date.now() - 3 * 3600e3);
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const ontem = (() => { const d = agoraBA(); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
const ANO = Number(ontem.slice(0, 4));
const passouPrazo = () => { const d = agoraBA(), [h, m] = PRAZO.split(":").map(Number); return d.getUTCHours() * 60 + d.getUTCMinutes() >= h * 60 + m && d.getUTCHours() < 12; };

// quinzenas do ano até ontem: 01–15 e 16–fim de cada mês
const partes = [];
for (let m = 1; m <= Number(ontem.slice(5, 7)); m++) {
  const fimMes = new Date(Date.UTC(ANO, m, 0)).getUTCDate();
  for (const [a, b] of [[1, 15], [16, fimMes]]) {
    const ini = iso(ANO, m, a); if (ini > ontem) continue;
    let fim = iso(ANO, m, b); if (fim > ontem) fim = ontem;
    partes.push({ ini, fim, mes: ini.slice(0, 7) });
  }
}

// base anterior (quinzenas já lidas)
let anterior = {};
try { const b = JSON.parse(fs.readFileSync(process.env.BASE || "saida/base.json", "utf8")); if (b.ano === ANO) for (const p of b.partes || []) anterior[`${p.ini}_${p.fim}`] = p; } catch (e) {}
const mesAtual = ontem.slice(0, 7), mesAnt = (() => { const [y, m] = mesAtual.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
const precisa = (p) => { const a = anterior[`${p.ini}_${p.fim}`]; return !a || p.mes === mesAtual || p.mes === mesAnt || Date.now() - new Date(a.lido) > 7 * 864e5; };
// mais recentes primeiro (se o prazo apertar, o que fica para trás é o mais antigo, que quase não muda)
const fila = TESTE ? [{ ini: ontem, fim: ontem, mes: mesAtual }] : partes.filter(precisa).reverse();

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

// roda DENTRO da página logada: usa o cliente de API do próprio portal; devolve só os totais agregados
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
    catch (e) { if (/indispon|suspens/i.test(String(e?.message || e))) throw new Error("FONTE_SUSPENSA: " + String(e?.message || e).slice(0, 80)); if (t >= 3) throw e; await espera(15000 * (t + 1)); }
  }
  const nomes = Object.fromEntries((r.categorias || []).map((c) => [c.codigo, c.descricao]));
  const reg = {};   // regional -> { total, cat: {codigo: venda} }
  for (const l of r.porLoja || []) {
    const k = /^R[1-4]$/.test(l.regional) ? l.regional : "outros";
    const o = (reg[k] ||= { total: 0, cat: {} });
    o.total += l.mercantil?.venda || 0;
    for (const c of l.porCategoria || []) if (/^\d+$/.test(c.codigo)) o.cat[c.codigo] = (o.cat[c.codigo] || 0) + (c.venda || 0);
  }
  return { total: r.geral?.mercantil?.venda || 0, nomes, reg, lojas: (r.porLoja || []).length };
}

const lidas = {};
let falhas = 0;
try {
  await login();
  await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!self.webpackChunk_N_E, null, { timeout: 90000 });
  console.log(`✅ ${fila.length} quinzena(s) para ler (de ${partes.length}) · até ${ontem}`);
  let susp = 0;
  for (let i = 0; i < fila.length; i++) {
    const p = fila[i];
    if (passouPrazo()) { console.log(`⚠️ prazo das ${PRAZO}: parando a leitura, o resto fica com a leitura anterior`); break; }
    const t0 = Date.now();
    try {
      const x = await page.evaluate(lerParte, p);
      const somaCat = Object.values(x.reg).reduce((s, o) => s + Object.values(o.cat).reduce((a, b) => a + b, 0), 0);
      if (x.lojas === 0) throw new Error("resposta sem lojas");
      if (Math.abs(somaCat - x.total) > Math.max(1000, Math.abs(x.total) * 0.005)) throw new Error("categorias não batem com o total");
      lidas[`${p.ini}_${p.fim}`] = { ...p, ...x, lido: new Date().toISOString() };
      // guarda o progresso a cada quinzena: se a tentativa for cortada pelo tempo, a próxima continua daqui
      if (!TESTE) fs.writeFileSync(process.env.BASE || "saida/base.json", JSON.stringify({ ano: ANO, partes: Object.values({ ...anterior, ...lidas }) }));
      console.log(`✅ ${p.ini}..${p.fim} lida (${x.lojas} lojas, ${Math.round((Date.now() - t0) / 1000)}s)`);   // registro público: sem valores
    } catch (e) {
      falhas++;
      console.log(`⚠️ ${p.ini}..${p.fim} não lida: ${String(e.message).slice(0, 100)}`);
      if (/FONTE_SUSPENSA/.test(String(e.message))) {
        if (++susp > 3 || passouPrazo()) { console.log("⚠️ o portal suspendeu a consulta: parando"); break; }
        console.log(`⚠️ o portal suspendeu a consulta: esperando 8 min para ele voltar (${susp}/3)`);
        const t1 = Date.now(); while (Date.now() - t1 < 8 * 60e3 && !passouPrazo()) await new Promise((r) => setTimeout(r, 15000));
        falhas--; i--; continue;
      }
      if (/login|Token|401/i.test(String(e.message))) { await login().catch(() => {}); await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }).catch(() => {}); }
    }
    await page.waitForTimeout(3000);   // folga entre consultas: não pesa no portal
  }
} finally {
  await browser.close();
}

if (TESTE) { console.log(`✅ TESTE ok: ${Object.keys(lidas).length} consulta(s) lida(s)`); process.exit(Object.keys(lidas).length ? 0 : 1); }

// guarda o que já foi lido (se esta tentativa falhar, a próxima só lê o que faltou)
const baseNova = { ano: ANO, partes: Object.values({ ...anterior, ...lidas }) };
fs.writeFileSync(process.env.BASE || "saida/base.json", JSON.stringify(baseNova));

// junta: lida agora > leitura anterior
const finais = partes.map((p) => lidas[`${p.ini}_${p.fim}`] || anterior[`${p.ini}_${p.fim}`]).filter(Boolean);
const faltam = partes.length - finais.length;
if (!Object.keys(lidas).length) throw new Error("nenhuma quinzena lida do portal");
if (faltam) throw new Error(`${faltam} quinzena(s) sem dados (nem lida agora, nem na leitura anterior)`);
const nomes = { "01": "Colchões e Box", "02": "Eletro", "03": "Eletroportáteis", "04": "Estofado", "05": "Móveis" };
for (const p of finais) Object.assign(nomes, p.nomes || {});
for (const k of Object.keys(nomes)) if (!/^\d+$/.test(k)) delete nomes[k];
const out = { geradoEm: new Date().toISOString(), ano: ANO, ate: ontem, nomes, partes: finais.map(({ nomes: _n, ...p }) => p), relidas: Object.keys(lidas).length, falhas };
fs.writeFileSync("saida/categorias.json", JSON.stringify(out));
console.log(`✅ categorias.json: ${finais.length} quinzenas (${out.relidas} lidas agora, ${falhas} falha(s))`);
