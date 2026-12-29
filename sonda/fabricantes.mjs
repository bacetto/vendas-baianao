// 29/12 (Gabriel): conferir a aba Fabricantes do painel contra o Universo, número a número. SÓ LEITURA.
// O registro público mostra só contagens e se bateu ou não; o relatório completo sai cifrado com a chave pública
// passada no disparo (só quem tem a chave privada abre).
import { chromium } from "playwright";
import crypto from "node:crypto"; import zlib from "node:zlib"; import fs from "node:fs";
const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA, SENHA, CHAVE_PUB, REPO } = process.env;
const limpa = (s) => String(s ?? "").replace(/\s+/g, " ").trim(), r2 = (x) => Math.round((x || 0) * 100) / 100;
const dia = (n) => new Date(Date.now() - 3 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
const HOJE = dia(0), ONTEM = dia(1), INI = HOJE.slice(0, 8) + "01";

// ---- painel (o mesmo dados.enc que a página abre)
const enc = await (await fetch(`https://raw.githubusercontent.com/${REPO}/dados/dados.enc?t=${Date.now()}`)).json();
const k = crypto.pbkdf2Sync(SENHA, Buffer.from(enc.salt, "base64"), enc.iter, 32, "sha256"), b = Buffer.from(enc.dados, "base64");
const dc = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(enc.iv, "base64")); dc.setAuthTag(b.subarray(-16));
const D = JSON.parse(zlib.gunzipSync(Buffer.concat([dc.update(b.subarray(0, -16)), dc.final()])));
// igual à página (29/12b): só as lojas do resumo oficial (Vendas Lojas)
const porMarcaPainel = (ps, per) => { const ofi = new Set((per?.resumo?.lojas || []).map((l) => l.cod)); const m = {}; for (const v of ps || []) { if (ofi.size && !ofi.has(v.loja)) continue; const x = (v.marca || "").trim() || "Sem fabricante"; m[x] = (m[x] || 0) + v.valor; } return m; };
const P = D.periodos, pOntem = porMarcaPainel(P.ontem.produtos, P.ontem), pMes = porMarcaPainel(P.mes.produtos, P.mes), pHoje = porMarcaPainel(P.hoje.produtos, P.hoje);
const pMesAteOntem = {}; for (const [x, v] of Object.entries(pMes)) pMesAteOntem[x] = v - (pHoje[x] || 0);
for (const x of Object.keys(pHoje)) if (!(x in pMesAteOntem)) pMesAteOntem[x] = -pHoje[x];

// ---- Universo
const browser = await chromium.launch({ channel: process.env.CHROME_CANAL || "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: "pt-BR", timezoneId: "America/Bahia" });
const page = await ctx.newPage(); page.setDefaultTimeout(60000);
for (let t = 0; t < 3 && /\/login|^about/.test(page.url() || "about"); t++) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  const cpf = page.getByPlaceholder(/CPF/i); await cpf.click(); await cpf.pressSequentially(PORTAL_CPF.replace(/\D/g, ""), { delay: 60 });
  const senha = page.locator('input[type="password"]'); await senha.click(); await senha.pressSequentially(PORTAL_SENHA, { delay: 40 });
  await page.waitForTimeout(500); await page.getByRole("button", { name: /^Entrar$/i }).click();
  const colab = page.getByText(/^Portal do Colaborador$/i);
  await Promise.race([colab.waitFor({ timeout: 30000 }).then(() => colab.click()), page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 })]).catch(() => {});
  await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(4000);
}
console.log("✅ login:", !/\/login/.test(page.url()));
await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(6000);
const telas = await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => [a.innerText.trim().slice(0, 50), a.getAttribute("href")]).filter(([, h]) => /\/portal\//.test(h)));
const U = await page.evaluate(async ({ INI, ONTEM, HOJE }) => {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const g = async (u) => { let e; for (let t = 0; t < 4; t++) { try { const j = await api.get(u); return j?.data ?? j; } catch (x) { e = x; await new Promise((ok) => setTimeout(ok, 8000)); } } throw e; };
  const addD = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const linhas = async (i, f) => { const ls = []; for (let a = i; a <= f; a = addD(a, 4)) { const b = addD(a, 3) > f ? f : addD(a, 3); const r = await g(`/analise-dinamica-produto/dados?dataInicio=${a}&dataFim=${b}`); out.chavesResposta = Object.keys(r || {}); ls.push(...(r.linhas || [])); } return ls; };
  const limpa = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const out = { campos: [], extras: {} };
  let OFI = null;
  const ag = (ls, chave, so) => { if (so) ls = ls.filter((l) => OFI.has(String(l.loja))); const m = {}; for (const l of ls) { const x = limpa(l[chave]) || "Sem fabricante"; m[x] = (m[x] || 0) + (l.valorTotal || 0); } return m; };
  for (const [nome, i, f] of [["ontem", ONTEM, ONTEM], ["mesAteOntem", INI, ONTEM]]) {
    if (f < i) continue;
    const res = await g(`/vendas-lojas/resumo?dataInicio=${i}&dataFim=${f}`).catch((e) => ({ ERRO: String(e.message) }));
    OFI = new Set((res?.porLoja || []).map((l) => String(l.filial || l.loja)));
    const ls = await linhas(i, f);
    out.campos = Object.keys(ls[0] || {});
    out[nome] = { n: ls.length, porMarca: ag(ls, "marca", true), porMarcaTodas: ag(ls, "marca"), tipos: {}, total: ls.reduce((a, l) => a + (l.valorTotal || 0), 0) };
    for (const l of ls) out[nome].tipos[l.tipo] = (out[nome].tipos[l.tipo] || 0) + (l.valorTotal || 0);
    for (const c of out.campos.filter((c) => /fornec|fabric|forn/i.test(c))) out[nome]["por_" + c] = ag(ls, c);
    out[nome].resumoGeral = res?.geral || res?.ERRO;
    out[nome].resumoLojas = Object.fromEntries((res?.porLoja || []).map((l) => [String(l.filial || l.loja), [l.mercantil?.venda, l.regional]]));
    out[nome].linhasLoja = ag(ls, "loja"); out[nome].linhasGrupo = ag(ls, "grupo"); out[nome].linhasLocal = ag(ls, "localSaida");
    out[nome].resumoChaves = Object.keys(res || {}); out[nome].geralChaves = Object.keys(res?.geral || {});
  }
  return out;
}, { INI, ONTEM, HOJE });
await browser.close();

// ---- comparar
const cmp = (a, b) => { const ks = new Set([...Object.keys(a), ...Object.keys(b)]), dif = [];
  for (const x of ks) { const d = r2((a[x] || 0) - (b[x] || 0)); if (Math.abs(d) >= 0.01) dif.push({ marca: x, universo: r2(a[x] || 0), painel: r2(b[x] || 0), dif: d }); }
  return { marcas: ks.size, comDiferenca: dif.length, dif: dif.sort((p, q) => Math.abs(q.dif) - Math.abs(p.dif)) }; };
const rel = { quando: new Date().toISOString(), painelGeradoEm: D.geradoEm, HOJE, ONTEM, INI, campos: U.campos, chavesResposta: U.chavesResposta,
  telasBI: telas.filter(([t, h]) => /bi|relat|forn|marca|fabric|produto/i.test(t + h)).slice(0, 80) };
for (const [nome, painel] of [["ontem", pOntem], ["mesAteOntem", pMesAteOntem]]) {
  const u = U[nome]; if (!u) continue;
  const c = cmp(u.porMarca, painel), tp = Object.values(painel).reduce((a, v) => a + v, 0);
  rel[nome] = { linhas: u.n, totalUniversoLinhas: r2(u.total), totalPainel: r2(tp), porTipo: u.tipos, resumoGeral: u.resumoGeral, ...c,
    resumoLojas: u.resumoLojas, linhasLoja: u.linhasLoja, linhasGrupo: u.linhasGrupo, linhasLocal: u.linhasLocal, resumoChaves: u.resumoChaves, geralChaves: u.geralChaves, universo: Object.fromEntries(Object.entries(u.porMarca).map(([x, v]) => [x, r2(v)])), outrasChaves: Object.fromEntries(Object.entries(u).filter(([x]) => x.startsWith("por_"))) };
  // registro público: só se bateu (nada de nomes nem valores)
  console.log(`✅ ${nome} (aba Fabricantes): soma dos fabricantes / Venda do Universo (Vendas Lojas) = ${(tp / (u.resumoGeral?.mercantil?.venda || 1) * 100).toFixed(4)}%`);
  console.log(`✅ ${nome}: ${c.marcas} fabricantes, ${c.comDiferenca} com diferença; total painel/linhas Universo = ${(tp / (u.total || 1) * 100).toFixed(3)}%; linhas/resumo = ${u.resumoGeral?.mercantil?.venda ? (u.total / u.resumoGeral.mercantil.venda * 100).toFixed(3) + "%" : "?"}`);
}
console.log("✅ campos das linhas:", JSON.stringify(U.campos));
// relatório completo cifrado (RSA-OAEP + AES-GCM)
const ak = crypto.randomBytes(32), iv = crypto.randomBytes(12), ci = crypto.createCipheriv("aes-256-gcm", ak, iv);
const corpo = Buffer.concat([ci.update(zlib.gzipSync(JSON.stringify(rel))), ci.final(), ci.getAuthTag()]);
const pub = Buffer.from(CHAVE_PUB, "base64").toString();
fs.writeFileSync("relatorio.enc", JSON.stringify({ k: crypto.publicEncrypt({ key: pub, oaepHash: "sha256" }, ak).toString("base64"), iv: iv.toString("base64"), d: corpo.toString("base64") }));
console.log("✅ relatório cifrado gravado");
