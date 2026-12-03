// Confere os dados e se a página abre com eles (desktop e celular, rede e cada regional), sem erro de JavaScript.
// Uso: node categorias/verificar.mjs saida/categorias.json [print.png] [saida/produtos.json]
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [, , ARQ, PRINT0, ARQP] = process.argv;
const PRINT = PRINT0 && PRINT0 !== "-" ? PRINT0 : "";
const dados = fs.readFileSync(ARQ, "utf8"), j = JSON.parse(dados), erros = [];
// dados: quinzenas contínuas de 01/01 até ontem, totais positivos e categorias somando o total
const ontem = new Date(Date.now() - 27 * 3600e3).toISOString().slice(0, 10);
if (!process.env.SEM_DATA && j.ate !== ontem) erros.push(`dados até ${j.ate}, esperado ${ontem}`);
const ps = [...j.partes].sort((a, b) => (a.ini < b.ini ? -1 : 1));
if (!ps.length || ps[0].ini !== `${j.ano}-01-01` || ps.at(-1).fim !== j.ate) erros.push("período incompleto");
for (let i = 1; i < ps.length; i++) { const d = new Date(ps[i - 1].fim); d.setUTCDate(d.getUTCDate() + 1); if (d.toISOString().slice(0, 10) !== ps[i].ini) erros.push(`buraco antes de ${ps[i].ini}`); }
for (const p of ps) {
  const soma = Object.values(p.reg).reduce((s, o) => s + o.total, 0);
  if (!(p.total > 0)) erros.push(`${p.ini}: total zerado`);
  if (Math.abs(soma - p.total) > Math.max(1000, p.total * 0.005)) erros.push(`${p.ini}: regionais não batem com o total`);
}
// produtos: todos os meses do ano até ontem, com produtos e totais por loja
let prodTxt = "", q = null;
if (ARQP) {
  prodTxt = fs.readFileSync(ARQP, "utf8"); q = JSON.parse(prodTxt);
  if (q.ate !== j.ate) erros.push(`produtos até ${q.ate}, categorias até ${j.ate}`);
  const esperados = [...new Set(ps.map((p) => p.mes))];
  for (const m of esperados) { if ((q.faltam || []).includes(m)) continue; const x = q.meses[m]; if (!x || !x.prods?.length) erros.push(`produtos de ${m} vazios`); }
  if (!Object.keys(q.meses || {}).length) erros.push("produtos sem nenhum mês");
}
const html = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "index.html"), "utf8")
  .replace("<script>", `<script>window.__CAT__=${dados.replace(/</g, "\\u003c")};${prodTxt ? `window.__PROD__=${prodTxt.replace(/</g, "\\u003c")};` : ""}</script><script>`);
const browser = await chromium.launch({ channel: process.env.CHROME_CANAL || "chrome" });
try {
  for (const vp of [{ width: 1366, height: 900 }, { width: 390, height: 840 }]) {
    const page = await browser.newPage({ viewport: vp });
    page.on("pageerror", (e) => erros.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) erros.push(m.text()); });
    await page.setContent(html, { waitUntil: "load" });
    for (const r of ["", "R1", "R2", "R3", "R4"]) {
      await page.click(`.filtros button[data-r="${r}"]`);
      const n = await page.$$eval("main#m *", (x) => x.length), barras = await page.$$eval(".chart rect", (x) => x.length);
      if (n < 80 || barras < 5) erros.push(`visão ${r || "rede"} incompleta (${n} elementos, ${barras} barras)`);
      if (/NaN|undefined|Infinity/.test(await page.$eval("main#m", (x) => x.innerText))) erros.push(`visão ${r || "rede"} com número inválido`);
      if (PRINT && vp.width > 1000 && r === "") await page.screenshot({ path: PRINT, fullPage: true });
    }
    await page.click(".leg button:last-child");
    if (prodTxt) {
      await page.click('.filtros button[data-r=""]');
      await page.click('.tabs button[data-a="prod"]');
      const linhas = async () => page.$$eval("main#m tbody tr", (x) => x.length);
      const ruim = async (o) => { const t = await page.$eval("main#m", (x) => x.innerText); if (/NaN|undefined|Infinity/.test(t)) erros.push(`produtos (${o}) com número inválido`); };
      if ((await linhas()) < 10) erros.push("aba produtos sem ranking");
      await ruim("ano");
      await page.click("tr.cl"); if (!(await page.$("tr.det"))) erros.push("detalhe por loja não abriu"); await ruim("detalhe");
      if (PRINT && vp.width > 1000) await page.screenshot({ path: PRINT.replace(".png", "-prod.png"), fullPage: true });
      const ms = await page.$$eval("#sMes option", (x) => x.map((o) => o.value).filter(Boolean));
      await page.selectOption("#sMes", ms.at(-1)); if ((await linhas()) < 5) erros.push("produtos do mês vazios"); await ruim("mês");
      const nc = (await page.$$(".cats button")).length; for (let i = 1; i <= nc; i++) { await page.click(`.cats button:nth-child(${i})`); await ruim("categoria"); }
      const ds = await page.$$eval("#sDia option", (x) => x.map((o) => o.value).filter(Boolean));
      if (q.dias?.d && Object.keys(q.dias.d).length && !ds.length) erros.push("seletor de dia vazio");
      if (ds.length) {
        if (await page.$('.cats button[data-g="05"]')) await page.click('.cats button[data-g="05"]');
        // o dia mais vendido da lista (domingo/feriado pode ter pouca venda)
        let ok = false;
        for (const d of ds.slice(0, 5)) { await page.selectOption("#sDia", d); await ruim("dia"); if ((await linhas()) >= 3) { ok = true; if (await page.$("tr.cl")) { await page.click("tr.cl"); await ruim("dia detalhe"); } break; } }
        if (!ok) erros.push("produtos do dia vazios");
        await page.selectOption("#sDia", "");
      }
      const ls = await page.$$eval("#sLoja option", (x) => x.map((o) => o.value).filter(Boolean));
      if (ls.length) { await page.selectOption("#sLoja", ls[0]); await ruim("loja"); }
      await page.click('.filtros button[data-r="R2"]'); await ruim("regional");
      // aba Metas por produto
      await page.click('.filtros button[data-r=""]');
      await page.click('.tabs button[data-a="meta"]');
      if ((await linhas()) < 10) erros.push("aba metas sem tabela");
      await ruim("metas");
      for (const v of await page.$$eval("#mPer option", (x) => x.map((o) => o.value))) { await page.selectOption("#mPer", v); await ruim(`metas ${v}`); }
      const nm = (await page.$$(".cats button")).length; for (let i = 1; i <= nm; i++) { await page.click(`.cats button:nth-child(${i})`); await ruim("metas categoria"); }
      const lm = await page.$$eval("#mLoja option", (x) => x.map((o) => o.value).filter(Boolean));
      if (lm.length) { await page.selectOption("#mLoja", lm[0]); await ruim("metas loja"); await page.selectOption("#mLoja", ""); }
      await page.click('.cats button[data-g="05"]').catch(() => {});
      const cel = async () => page.$$eval("table.mini tbody td.n b", (x) => x.map((b) => parseFloat(b.innerText.replace(/\./g, "").replace(",", "."))));
      const cm = await cel(); if (!cm.length) erros.push("metas sem matriz por loja");
      console.log(`metas/mês: ${cm.length} células, ${cm.filter((v) => v > 1).length} acima de 1`);
      const tot = await page.$$eval("table.mini tr.tot", (x) => x.length);
      console.log(`metas: ${tot} linhas de total`); const vfn = await page.$$eval("table.mini .vf", (x) => x.length); console.log(`metas: ${vfn} células com vendeu/falta`); if (!vfn) erros.push("meta sem vendeu/falta"); if (tot < 5) erros.push("metas sem total por regional");
      for (const mc of ["ont", "meta"]) { await page.click(`[data-mc="${mc}"]`); await ruim(`metas ${mc}`); const v = await cel(); console.log(`metas ${mc}: ${v.length} células, soma ${Math.round(v.reduce((a, b) => a + (b || 0), 0) > 0 ? 1 : 0)}`); }
      await page.click("#vSem"); await ruim("metas semana"); const cs = await cel();
      console.log(`metas/semana: ${cs.length} células, ${cs.filter((v) => v >= 1).length} com 1 ou mais`);
      await page.click("#vMes");
      await page.click('.filtros button[data-r="R3"]'); await ruim("metas regional");
      if (PRINT && vp.width > 1000) { await page.click('.filtros button[data-r=""]'); await page.screenshot({ path: PRINT.replace(".png", "-metas.png"), fullPage: true }); }
      await page.click('.tabs button[data-a="cat"]');
    }
    if (PRINT && vp.width < 1000) await page.screenshot({ path: PRINT.replace(".png", "-cel.png"), fullPage: true });
    await page.close();
  }
  // 03/12: Metas por subcategoria + estoque e mostruário
  if (q) { const pg = await browser.newPage({ viewport: { width: 1366, height: 900 } }); pg.on("pageerror", (e) => erros.push(`msub: ${e.message}`));
    await pg.setContent(html, { waitUntil: "load" }); await pg.click('.tabs button[data-a="msub"]'); await pg.waitForSelector("table.mini", { timeout: 20000 }).catch(() => erros.push("metas por subcategoria não abriu"));
    const subs = await pg.$$eval(".cats button[data-sub]", (x) => x.length).catch(() => 0), cols = await pg.$$eval("table.mini thead th.pc", (x) => x.length).catch(() => 0);
    let est = 0; if (q.estoque) { await pg.click('[data-mc="est"]'); await pg.waitForTimeout(300); est = await pg.$$eval("table.mini tbody td.n b", (x) => x.length); await pg.click('[data-mc="most"]'); await pg.waitForTimeout(300); }
    console.log(`metas por subcategoria: ${subs} subcategorias, ${cols} produtos · estoque ${q.estoque ? "ok (" + est + " células)" : "AUSENTE"}`);
    if (!subs || !cols) erros.push("metas por subcategoria vazia"); await pg.close(); }
  // 03/12: aba Top 5 por subcategoria
  if (q) { const pg = await browser.newPage({ viewport: { width: 1366, height: 900 } }); pg.on("pageerror", (e) => erros.push(`sub: ${e.message}`));
    await pg.setContent(html, { waitUntil: "load" }); await pg.click('.tabs button[data-a="sub"]'); await pg.waitForSelector(".subg", { timeout: 20000 }).catch(() => erros.push("aba sub não abriu"));
    const n = await pg.$$eval(".subg .sc", (x) => x.length).catch(() => 0); console.log(`top 5 por subcategoria: ${n} subcategorias em Móveis`); if (!n) erros.push("aba sub vazia"); await pg.close(); }
  // 02/12: acesso do regional — a meta tem que sair IGUAL à que o Gabriel vê filtrando o mesmo regional (10 da rede, fatia na rede)
  if (q) {
    const { soRegional } = await import("./por-regional.mjs");
    const celulas = async (pg) => { await pg.click('.tabs button[data-a="meta"]'); await pg.waitForSelector("table.mini"); return pg.$$eval("table.mini tbody tr", (x) => x.map((t) => t.innerText.replace(/\s+/g, " ")).join("|")); };
    for (const r of ["R1", "R2", "R3", "R4"]) {
      const { c, p } = soRegional(j, q, r);
      const pr = await browser.newPage({ viewport: { width: 1366, height: 900 } }); pr.on("pageerror", (e) => erros.push(`${r}: ${e.message}`));
      await pr.setContent(html.replace(/window\.__CAT__=[\s\S]*?<\/script>/, `window.__CAT__=${JSON.stringify(c).replace(/</g, "\\u003c")};window.__PROD__=${JSON.stringify(p).replace(/</g, "\\u003c")};</script>`), { waitUntil: "load" });
      const pg = await browser.newPage({ viewport: { width: 1366, height: 900 } });
      await pg.setContent(html, { waitUntil: "load" }); await pg.click(`.filtros button[data-r="${r}"]`);
      const a1 = await celulas(pr), a2 = await celulas(pg);
      const outros = await pr.$$eval(".filtros button", (x) => x.length);
      console.log(`acesso ${r}: metas ${a1 === a2 ? "iguais" : "DIFERENTES"} às do filtro ${r} · ${outros} botão de regional`);
      if (a1 !== a2) erros.push(`acesso ${r}: metas diferentes do filtro ${r}`); if (outros !== 1) erros.push(`acesso ${r}: aparece outro regional`);
      await pr.close(); await pg.close();
    }
  }
} finally { await browser.close(); }
if (erros.length) { console.log("❌ problema: " + erros.slice(0, 6).join(" | ").slice(0, 500)); process.exit(1); }
console.log(`✅ dados conferidos (${ps.length} quinzenas até ${j.ate}) e página renderizou rede + 4 regionais, desktop e celular, sem erros`);
