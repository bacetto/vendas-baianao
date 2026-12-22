// Entra no Universo Baianão, lê as vendas pela API do próprio portal e grava saida/dados.json (só números agregados)
import { chromium } from "playwright";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { agregarPainel, periodosPainel, resumoSlim, linhasPorDia } = require("./agregar.cjs");
const { coletarRawPainel, coletarRawLeve, coletarRawOntem, coletarDias, coletarEstoque } = require("./coleta-pagina.cjs");
const { pendentes, coletarCrediario, juntar } = require("./crediario.cjs");
import { coletarZep } from "./zep.mjs";
import { ultimaAnalise } from "./ia.mjs";

const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA } = process.env;
if (!PORTAL_CPF || !PORTAL_SENHA) throw new Error("Faltam os secrets PORTAL_CPF e PORTAL_SENHA");
fs.mkdirSync("saida", { recursive: true });

const browser = await chromium.launch({ channel: process.env.CHROME_CANAL || "chrome" });
// reaproveita a sessão do portal entre as leituras (não precisa logar a cada 2 min)
const ESTADO = "saida/sessao-portal.json";
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "pt-BR", timezoneId: "America/Bahia",
  ...(fs.existsSync(ESTADO) ? { storageState: ESTADO } : {}) });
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

// Venda do dia hora a hora: o portal não dá a hora da venda, então a cada leitura guardamos
// quanto o dia já vendeu (rede e cada regional). Fica guardado junto com os dados (cifrado), 62 dias.
async function historicoHoras(dados) {
  const ARQ = "saida/historico-horas.json";
  let hist = null;
  try { hist = JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch (e) {}
  if (!hist && process.env.REPO && process.env.SENHA) {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/dados/dados.enc?t=${Date.now()}`);
      if (r.ok) {
        const crypto = await import("node:crypto"), zlib = await import("node:zlib");
        const e = await r.json(), b = Buffer.from(e.dados, "base64");
        for (const senha of [process.env.SENHA, process.env.SENHA_ANTIGA].filter(Boolean)) {   // 02/12: chave nova; antiga só pra transição
          try {
            const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
            const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64"));
            d.setAuthTag(b.subarray(-16));
            hist = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()]))).historicoHoras || null; break;
          } catch (x) {}
        }
      }
    } catch (e) { console.log("Histórico anterior não lido:", e.message); }
  }
  hist = hist && typeof hist === "object" ? hist : {};
  const h = dados.periodos.hoje, g = h.resumo?.geral;
  if (g) {
    const loc = new Date(Date.now() - 3 * 3600e3), min = loc.getUTCHours() * 60 + loc.getUTCMinutes();
    const ponto = [min, g.venda, ...["R1", "R2", "R3", "R4"].map((r) => h.resumo.regionais.find((x) => x.reg === r)?.venda || 0)];
    const lista = (hist[h.inicio] ||= []);
    if (!lista.length || min - lista[lista.length - 1][0] >= 4 || min < lista[lista.length - 1][0]) lista.push(ponto); // um ponto a cada ~5 min basta pro gráfico
  }
  const corte = new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10);
  for (const dia of Object.keys(hist)) if (dia < corte) delete hist[dia];
  fs.writeFileSync(ARQ, JSON.stringify(hist));
  return hist;
}

try {
  // tenta com a sessão guardada; se o portal pedir login, entra de novo
  let logado = false;
  if (fs.existsSync(ESTADO)) {
    await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }).catch(() => {});
    await page.waitForTimeout(2500);
    logado = !/\/login/.test(page.url());
  }
  if (!logado) { await login(); await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }); }
  // só espera o portal carregar o cliente de API; a tela pode demorar e não é usada
  await page.waitForFunction(() => !!self.webpackChunk_N_E, null, { timeout: 90000 });
  await page.getByText(/^Total Geral$/i).first().waitFor({ timeout: 30000 }).catch(() => {});
  const P = periodosPainel();
  // 03/12: chave secreta pra embaralhar o cliente (aba Devoluções: "pedido refeito pelo mesmo cliente")
  P.sal = (await import("node:crypto")).createHash("sha256").update("cliente|" + (process.env.SENHA || "")).digest("hex").slice(0, 16);
  // meta de cada dia: lê do portal uma vez por dia e guarda
  const CACHE = "saida/metas-dia-v2.json";
  try { const c = JSON.parse(fs.readFileSync(CACHE, "utf8")); if (c.dia === P.hoje.inicio && !c.metas.includes(null)) P.metasDia = c.metas; } catch (e) {}
  // 10/12: estoque por loja (Ruptura / Metas da página de categorias) relido a cada ~5 min
  try {
    const EF = "saida/estoque.json", idade = fs.existsSync(EF) ? Date.now() - fs.statSync(EF).mtimeMs : 1e12;
    if (idade > 4.5 * 60e3) { const est = await page.evaluate(coletarEstoque); if (est && Object.keys(est.d || {}).length > 100) { fs.writeFileSync(EF, JSON.stringify(est)); console.log(`✅ estoque: ${Object.keys(est.d).length} produtos`); } }
  } catch (e) { console.log("⚠️ estoque não lido:", String(e.message).slice(0, 80)); }
  // leitura completa a cada ~10 min (ou se a base for de outro dia); no meio, só o que muda durante o dia
  const RAW = "saida/raw.json";
  let base = null;
  try { base = JSON.parse(fs.readFileSync(RAW, "utf8")); } catch (e) {}
  // LEVE=1: só hoje · LEVE=2: só hoje + reconferência de ONTEM · LEVE=0 (ou sem base de hoje): leitura completa
  // 03/12: base sem o campo novo (cliente embaralhado / local de saída) → uma leitura completa pra montar a aba Devoluções
  const leve = (process.env.LEVE === "1" || process.env.LEVE === "2") && base && base.periodos?.hoje?.inicio === P.hoje.inicio && base.versao === 3;
  // 22/12: crediário ao vivo (página crediario/), lido junto com o resto pra não atrasar o ciclo. Se falhar, o painel segue normal
  const credLido = page.evaluate(coletarCrediario, pendentes(P, base?.crediario)).catch((e) => { console.log("⚠️ crediário não lido:", String(e.message).slice(0, 80)); return []; });
  let raw;
  if (leve) {
    const l = await page.evaluate(coletarRawLeve, P);
    raw = base;
    raw.agora = l.agora;
    raw.resumo.hoje = l.resumoHoje; raw.resumo.mes = l.resumoMes;
    if (l.resumoQuinz) raw.resumo.quinz = l.resumoQuinz;
    raw.dados.atual = raw.dados.atual.filter((x) => !String(x.data).startsWith(P.hoje.inicio)).concat(l.linhasHoje);
    if (l.leadsHoje) raw.leads.hoje = l.leadsHoje;
    if (l.leadsMes) raw.leads.mes = l.leadsMes;
    if (process.env.LEVE === "2") {
      const o = await page.evaluate(coletarRawOntem, P);
      if (o.resumoOntem) raw.resumo.ontem = o.resumoOntem;
      if (o.resumoMesAteOntem) raw.resumo.mesAteOntem = o.resumoMesAteOntem;
      if (o.leadsOntem) raw.leads.ontem = o.leadsOntem;
      if (o.leadsMesAteOntem) raw.leads.mesAteOntem = o.leadsMesAteOntem;
      const arr = P.ontem.inicio.slice(0, 7) === P.hoje.inicio.slice(0, 7) ? "atual" : "anterior";
      raw.dados[arr] = raw.dados[arr].filter((x) => !String(x.data).startsWith(P.ontem.inicio)).concat(o.linhasOntem);
      console.log(`✅ ontem reconferido (${o.linhasOntem.length} linhas)`);
    }
  } else {
    raw = await page.evaluate(coletarRawPainel, P);
    raw.versao = 3;
    if (base?.resumo?.quinz && base.resumo.quinz.fim === P.hoje.inicio) raw.resumo.quinz = base.resumo.quinz;   // 10/12: guarda a quinzena entre leituras completas
    if (Array.isArray(raw.metasDia) && !raw.metasDia.includes(null)) fs.writeFileSync(CACHE, JSON.stringify({ dia: P.hoje.inicio, metas: raw.metasDia }));
  }
  // 03/12: período personalizado — resumo e leads do portal dia a dia (do 1º de janeiro até ontem) e, pros meses antes do mês
  // passado, as linhas de venda resumidas por dia. Tudo incremental (poucos dias por ciclo) e guardado: mês passado + este mês
  // na base (raw), meses antigos no histórico (saida/hist.json, guardado criptografado junto da base).
  {
    const HIST = "saida/hist.json"; let hist = { resumo: {}, leads: {}, linhas: {}, meses: {} };
    try { hist = { ...hist, ...JSON.parse(fs.readFileSync(HIST, "utf8")) }; } catch (e) {}
    raw.resumoDias = { ...(base?.resumoDias || {}), ...(raw.resumoDias || {}) };
    raw.leadsDias = { ...(base?.leadsDias || {}), ...(raw.leadsDias || {}) };
    if (!leve || process.env.LEVE === "2") { delete raw.resumoDias[P.ontem.inicio]; delete raw.leadsDias[P.ontem.inicio]; }
    const ano = P.hoje.inicio.slice(0, 4), dias = [];
    for (let t = Date.parse(`${ano}-01-01T12:00:00Z`); t <= Date.parse(P.ontem.inicio + "T12:00:00Z"); t += 864e5) dias.push(new Date(t).toISOString().slice(0, 10));
    const recente = (d) => d >= P.mesAnt.inicio;
    for (const d of Object.keys(raw.resumoDias)) if (!recente(d) || d > P.ontem.inicio) delete raw.resumoDias[d];
    for (const d of Object.keys(raw.leadsDias)) if (!recente(d) || d > P.ontem.inicio) delete raw.leadsDias[d];
    // dias que viraram "antigos" (virada do mês): passam da base pro histórico
    for (const [d, r] of Object.entries(base?.resumoDias || {})) if (!recente(d) && !hist.resumo[d]) hist.resumo[d] = resumoSlim(r);
    for (const [d, l] of Object.entries(base?.leadsDias || {})) if (!recente(d) && !hist.leads[d]) hist.leads[d] = l;
    const temR = (d) => (recente(d) ? raw.resumoDias[d] : hist.resumo[d]), temL = (d) => (recente(d) ? raw.leadsDias[d] : hist.leads[d]);
    const qR = dias.filter((d) => !temR(d)).reverse().slice(0, 8), qL = dias.filter((d) => !temL(d)).reverse().slice(0, 8);
    // um mês antigo de linhas a cada 3 min (é a consulta mais pesada)
    const meses = [...new Set(dias.filter((d) => !recente(d)).map((d) => d.slice(0, 7)))].filter((m) => !hist.meses[m]);
    const mes = meses.length && Date.now() - (hist.ultMes || 0) > 3 * 60e3 ? meses[meses.length - 1] : null;
    const Q = { resumo: qR, leads: qL, mes: mes ? { inicio: `${mes}-01`, fim: new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5), 0)).toISOString().slice(0, 10) } : null };
    if (qR.length || qL.length || mes) {
      try {
        const o = await page.evaluate(coletarDias, Q);
        for (const [d, r] of Object.entries(o.resumo)) { if (recente(d)) raw.resumoDias[d] = r; else hist.resumo[d] = resumoSlim(r); }
        for (const [d, l] of Object.entries(o.leads)) { if (recente(d)) raw.leadsDias[d] = l; else hist.leads[d] = l; }
        if (mes) { hist.ultMes = Date.now(); if (o.linhas?.length) { Object.assign(hist.linhas, linhasPorDia(o.linhas)); hist.meses[mes] = new Date().toISOString(); console.log(`✅ histórico: ${mes} (${o.linhas.length} linhas)`); } }
        fs.writeFileSync(HIST, JSON.stringify(hist));
      } catch (e) { console.log("⚠️ dia a dia:", String(e.message).slice(0, 80)); }
    }
    raw.__hist = hist;
  }
  // fica na base (raw), que é guardada: se a coleta reiniciar, os períodos já lidos continuam
  try {
    // o painel não espera pelo crediário: depois da leitura principal, no máximo 8 s; aí segue com o que já chegou
    let relogio;
    const lidos = await Promise.race([credLido, new Promise((ok) => { relogio = setTimeout(() => ok(page.evaluate(() => self.__crediario || [])), 8e3); })]);
    clearTimeout(relogio);
    for (const l of lidos) if (l.erro) console.log(`⚠️ crediário (${l.k}):`, l.erro.slice(0, 80));
    raw.crediario = juntar(base?.crediario, lidos, raw.filiais);
    if (raw.crediario.periodos.hoje) { 
      const { dias, ...c } = raw.crediario, DF = "saida/crediario-dias.json";   // o dia a dia vai num arquivo à parte, que a página só baixa quando alguém escolhe as datas
      fs.writeFileSync("saida/crediario.json", JSON.stringify(c));
      if (!fs.existsSync(DF) || lidos.some((l) => l.r && (l.k === "ontem" || l.k === l.inicio))) fs.writeFileSync(DF, JSON.stringify(dias));
      console.log(`✅ crediário: ${lidos.filter((l) => l.r).map((l) => l.k).join(", ") || "nada novo"} | ${Object.keys(dias).length} dias guardados`);
    }
  } catch (e) { console.log("⚠️ crediário:", String(e.message).slice(0, 80)); }
  { const h = raw.__hist; delete raw.__hist; fs.writeFileSync(RAW, JSON.stringify(raw)); raw.__hist = h; }
  await ctx.storageState({ path: ESTADO }).catch(() => {});
  const dados = agregarPainel(raw);
  dados.historicoHoras = await historicoHoras(dados);
  // ZepSystem (outra plataforma de vendas): se falhar, o painel do Universo segue normal
  // ZepSystem: nas leituras completas; nas leves, reaproveita a última
  const ZULT = "saida/zep-ult.json";
  // 03/12: durante o dia só há leitura leve; o ZepSystem (outra plataforma, não pesa no portal) é relido quando a última leitura
  // dele tem mais de 10 min ou é de outro dia (antes ficava parado desde a madrugada ou sumia quando o coletor reiniciava)
  let zepVelho = true; try { const st = fs.statSync(ZULT), z0 = JSON.parse(fs.readFileSync(ZULT, "utf8")); zepVelho = Date.now() - st.mtimeMs > 10 * 60e3 || z0?.periodos?.hoje?.inicio !== P.hoje.inicio; } catch (e) {}
  if (!leve || zepVelho) { try { const z = await coletarZep(browser, dados); if (z) { dados.zep = z; fs.writeFileSync(ZULT, JSON.stringify(z)); } } catch (e) { console.log("⚠️ ZepSystem não lido:", String(e.message).slice(0, 120)); } }
  if (!dados.zep) { try { const z = JSON.parse(fs.readFileSync(ZULT, "utf8")); if (z?.periodos?.hoje?.inicio === P.hoje.inicio) dados.zep = z; } catch (e) {} }
  // analista de IA (GitHub Models, grátis): a cada 30 min; se falhar, o painel usa o resumo automático
  { const ia = ultimaAnalise(dados.periodos.hoje.inicio); if (ia) dados.ia = ia; } // a IA roda em paralelo (painel/ia-run.mjs)
  // 03/12: detalhe dia a dia (período personalizado) vai num arquivo à parte, que o painel só baixa quando alguém escolhe as datas
  if (dados.diasDet) { fs.writeFileSync("saida/dias.json", JSON.stringify(dados.diasDet)); delete dados.diasDet; }
  fs.writeFileSync("saida/dados.json", JSON.stringify(dados));
  const m = dados.periodos.mes, h = dados.periodos.hoje;
  // registro público: sem valores de venda
  console.log(`✅ dados.json (${leve ? (process.env.LEVE === "2" ? "leve+ontem" : "leve") : "completa"}): ${(fs.statSync("saida/dados.json").size / 1024).toFixed(0)} KB | ${m.vendedores.length} vendedores | ${m.produtos.length} produtos${dados.zep ? " | ZepSystem ok" : ""}`);
} catch (e) {
  await page.screenshot({ path: "saida/erro-painel.png", fullPage: true }).catch(() => {});
  // 27/11: sessão guardada quebrada ("Token de acesso ausente") fazia TODAS as tentativas falharem.
  // Qualquer erro: joga a sessão fora -> a próxima tentativa entra com login novo.
  try { fs.rmSync(ESTADO, { force: true }); } catch {}
  throw e;
} finally {
  await browser.close();
}
