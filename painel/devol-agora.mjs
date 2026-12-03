// 03/12: leitura avulsa só pra aba Devoluções (sem mexer no coletor ao vivo). Grava saida/devol.json = { devol, lojas }.
import { chromium } from "playwright";
import fs from "node:fs"; import crypto from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { agregarPainel, periodosPainel } = require("./agregar.cjs");
const { coletarRawPainel } = require("./coleta-pagina.cjs");
const BASE = "https://universobaianao.com.br", { PORTAL_CPF, PORTAL_SENHA } = process.env;
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "pt-BR", timezoneId: "America/Bahia" })).newPage(); page.setDefaultTimeout(60000);
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
const cpf = page.getByPlaceholder(/CPF/i); await cpf.click(); await cpf.pressSequentially(PORTAL_CPF.replace(/\D/g, ""), { delay: 60 });
const s = page.locator('input[type="password"]'); await s.click(); await s.pressSequentially(PORTAL_SENHA, { delay: 40 });
await page.waitForTimeout(500); await page.getByRole("button", { name: /^Entrar$/i }).click();
const colab = page.getByText(/^Portal do Colaborador$/i);
await Promise.race([colab.waitFor({ timeout: 30000 }).then(() => colab.click()), page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 })]).catch(() => {});
await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(3000);
if (/\/login/.test(page.url())) throw new Error("Login no portal não passou");
await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(4000);
const P = periodosPainel();
P.sal = crypto.createHash("sha256").update("cliente|" + (process.env.SENHA || "")).digest("hex").slice(0, 16);
const raw = await page.evaluate(coletarRawPainel, P);
const o = agregarPainel(raw);
// conferência (só contagens, vai DENTRO do arquivo criptografado; nada no registro público)
const diag = (() => { const todas = [...raw.dados.anterior, ...raw.dados.atual], dv = todas.filter((l) => l.tipo === "DEVOLUCAO");
  const porCli = {}; for (const l of todas) if (l.cli) porCli[l.cli] = (porCli[l.cli] || 0) + 1;
  return { semCli: dv.filter((l) => !l.cli).length, linhasDev: dv.length, topRepeticoes: Object.values(porCli).sort((a, b) => b - a).slice(0, 8),
    vendasSemCli: todas.filter((l) => l.tipo !== "DEVOLUCAO" && !l.cli).length, vendas: todas.length - dv.length }; })();
fs.mkdirSync("saida", { recursive: true });
fs.writeFileSync("saida/devol.json", JSON.stringify({ geradoEm: o.geradoEm, devol: o.devol, lojas: o.lojas, diag }));
console.log(`✅ devoluções: ${o.devol.L.length} linhas · ${Object.keys(o.devol.B).length} dias`);
await browser.close();
