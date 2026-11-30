// Confere os dados e se a página abre com eles (desktop e celular, rede e cada regional), sem erro de JavaScript.
// Uso: node portes/verificar.mjs saida/portes.json [print.png]
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [, , ARQ, PRINT] = process.argv;
const dados = fs.readFileSync(ARQ, "utf8"), j = JSON.parse(dados), erros = [];
const ontem = new Date(Date.now() - 27 * 3600e3).toISOString().slice(0, 10);
if (!process.env.SEM_DATA && j.ate !== ontem) erros.push(`dados até ${j.ate}, esperado ${ontem}`);
const ps = [...j.partes].sort((a, b) => (a.ini < b.ini ? -1 : 1));
if (!ps.length || ps[0].ini !== `${j.ano}-01-01` || ps.at(-1).fim !== j.ate) erros.push("período incompleto");
for (let i = 1; i < ps.length; i++) { const d = new Date(ps[i - 1].fim); d.setUTCDate(d.getUTCDate() + 1); if (d.toISOString().slice(0, 10) !== ps[i].ini) erros.push(`buraco antes de ${ps[i].ini}`); }
for (const p of ps) {
  const soma = p.lojas.reduce((s, l) => s + l[3], 0);
  if (!(p.total > 0)) erros.push(`${p.ini}: total zerado`);
  if (Math.abs(soma - p.total) > Math.max(1000, p.total * 0.005)) erros.push(`${p.ini}: lojas não batem com o total`);
  if (p.lojas.filter((l) => /^R[1-4]$/.test(l[2])).length < 20) erros.push(`${p.ini}: poucas lojas com regional`);
}
const html = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "index.html"), "utf8")
  .replace("<script>", `<script>window.__PORTES__=${dados.replace(/</g, "\\u003c")};</script><script>`);
const browser = await chromium.launch(process.env.CHROME_EXE ? { executablePath: process.env.CHROME_EXE } : { channel: process.env.CHROME_CANAL || "chrome" });
try {
  for (const vp of [{ width: 1366, height: 900 }, { width: 390, height: 840 }]) {
    const page = await browser.newPage({ viewport: vp });
    page.on("pageerror", (e) => erros.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) erros.push(m.text()); });
    await page.setContent(html, { waitUntil: "load" });
    for (const r of ["", "R1", "R2", "R3", "R4"]) {
      await page.click(`.filtros button[data-r="${r}"]`);
      const linhas = await page.$$eval("main#m table tbody tr", (x) => x.length), barras = await page.$$eval(".chart rect", (x) => x.length);
      if (linhas < 15 || barras < 10) erros.push(`visão ${r || "rede"} incompleta (${linhas} linhas, ${barras} barras)`);
      if (/NaN|undefined|Infinity/.test(await page.$eval("main#m", (x) => x.innerText))) erros.push(`visão ${r || "rede"} com número inválido`);
      if (PRINT && r === "") await page.screenshot({ path: vp.width > 1000 ? PRINT : PRINT.replace(".png", "-cel.png"), fullPage: true });
    }
    // cada mês (aba Período), na rede toda
    await page.click(`.filtros button[data-r=""]`);
    for (const m of await page.$$eval(".filtros button[data-p]", (x) => x.map((b) => b.dataset.p))) {
      await page.click(`.filtros button[data-p="${m}"]`);
      const linhas = await page.$$eval("main#m table tbody tr", (x) => x.length);
      if (linhas < 15) erros.push(`mês ${m || "ano"} incompleto (${linhas} linhas)`);
      if (/NaN|undefined|Infinity/.test(await page.$eval("main#m", (x) => x.innerText))) erros.push(`mês ${m || "ano"} com número inválido`);
      if (PRINT && m === "2026-03" && vp.width > 1000) await page.screenshot({ path: PRINT.replace(".png", "-mes.png"), fullPage: true });
    }
    await page.click(`.filtros button[data-p=""]`);
    await page.close();
  }
} finally { await browser.close(); }
if (erros.length) { console.log("❌ problema: " + erros.slice(0, 6).join(" | ").slice(0, 500)); process.exit(1); }
console.log(`✅ dados conferidos (${ps.length} quinzenas até ${j.ate}) e página renderizou rede + 4 regionais + cada mês, desktop e celular, sem erros`);
