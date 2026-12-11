// 11/12 (Gabriel): procurar no portal onde ficam os produtos PRA CHEGAR (nota futura, entrada futura, agendamento,
// pedido de compra, trânsito). SÓ LEITURA: lista as telas do menu e os endereços de API do próprio portal, e testa
// os candidatos com GET. O registro mostra só nomes de telas, endereços, status e NOMES de campos — nenhum valor.
import { chromium } from "playwright";
const BASE = "https://universobaianao.com.br";
const { PORTAL_CPF, PORTAL_SENHA } = process.env;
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
const chamadas = new Set(), menus = [];
page.on("response", async (r) => { const u = r.url(); if (!/universobaianao|api/i.test(u) || /_next|\.(js|css|png|svg|woff2?|ico)/.test(u)) return; chamadas.add(r.request().method() + " " + u.replace(/\?.*/, ""));
  if (/menu|modulo|permiss|rotina|funcional/i.test(u)) { try { menus.push([u, await r.json()]); } catch {} } });
await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(6000);
// 2ª rodada: SÓ contagens, nomes de status e nomes de campos (nada de nomes de pessoas, fornecedores ou valores)
const r = await page.evaluate(async () => {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const g = async (u) => { try { const j = await api.get(u); return j?.data ?? j; } catch (e) { return { ERRO: e?.response?.status || String(e.message).slice(0, 60) }; } };
  const campos = (o, d = 0) => { if (!o || typeof o !== "object" || d > 3) return ""; const a = Array.isArray(o) ? o[0] : o; if (!a || typeof a !== "object") return Array.isArray(o) ? `[${o.length}]` : "";
    return (Array.isArray(o) ? `[${o.length}]` : "") + "{" + Object.keys(a).slice(0, 60).map((k) => k + (a[k] && typeof a[k] === "object" ? campos(a[k], d + 1) : "")).join(",") + "}"; };
  const cont = (arr, f) => { const o = {}; for (const x of arr || []) { const k = String(f(x) ?? "∅").slice(0, 40); o[k] = (o[k] || 0) + 1; } return o; };
  const out = {};
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), dd = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const gE = async (u) => { try { const j = await api.get(u); return j?.data ?? j; } catch (e) { return { ERRO: (e?.response?.status || "") + " " + String(e?.response?.data?.error?.message || e.message).slice(0, 120) }; } };
  const x = await gE(`/notas-fiscais/recebidas?desde=${dd(30)}&ate=${hoje}&pagina=1&porPagina=200`);
  const n0 = (x.notas || []).find((n) => n.situacao && /sem/i.test(n.situacao) && !n.transferencia) || (x.notas || [])[0] || {};
  out.rec = { erro: x.ERRO, total: x.total, porSituacao: x.porSituacao, porOrigem: x.porOrigem, situacoes: cont(x.notas, (n) => n.situacao), camposNota: Object.keys(n0), entradaStatus: cont(x.notas, (n) => n.entrada?.status),
    tipoNota: cont(x.notas, (n) => n.tipoNota), filiais: cont(x.notas, (n) => n.filial), diasSemEntradaMax: Math.max(0, ...(x.notas || []).map((n) => n.diasSemEntrada || 0)) };
  const ch = n0.chave;
  for (const u of [`/notas-fiscais/recebidas/${ch}`, `/notas-fiscais/recebidas/${ch}/itens`, `/notas-fiscais/${ch}`, `/notas-fiscais/${ch}/itens`, `/notas-fiscais/xml/${ch}`, `/notas-fiscais/recebidas/${ch}/xml`, `/notas-fiscais/danfe/${ch}`, `/notas-fiscais/itens?chave=${ch}`]) {
    const y = await gE(u); out["GET " + u.replace(ch, "{chave}")] = y.ERRO ? y.ERRO : (typeof y === "string" ? "texto " + y.length + (/<det |<prod>/.test(y) ? " (XML com itens)" : "") : campos(y).slice(0, 700)); }
  return out;
});
for (const [k, v] of Object.entries(r)) console.log("✅", k, String(JSON.stringify(v)).slice(0, 1600));
// rotas de API que a tela de notas usa (pra achar a de "recebidas")
const vistas = new Set(); const h = (resp) => { const u = resp.url(); if (/\/api\/v1\/notas/.test(u)) vistas.add(resp.request().method() + " " + u.replace(/^.*\/api\/v1/, "").replace(/=[^&]*/g, "=…") + " " + resp.status()); };
page.on("response", h);
await page.goto(`${BASE}/portal/colaborador/processos/fiscal/notas-fiscais`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(8000);
const abas = await page.evaluate(() => [...document.querySelectorAll("button,[role=tab]")].map((b) => b.innerText.trim()).filter((t) => t && t.length < 40 && !/\d{3}/.test(t)));
console.log("✅ botões/abas da tela de notas:", JSON.stringify(abas));
await page.getByText("Entrada", { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(8000);
const linhas = page.locator("table tbody tr"); if (await linhas.count()) { await linhas.first().click().catch(() => {}); await page.waitForTimeout(5000); }
const bts = await page.evaluate(() => [...document.querySelectorAll("button,a")].map((b) => (b.innerText || b.title || b.getAttribute("aria-label") || "").trim()).filter((t) => /xml|item|detal|danfe|ver|produto/i.test(t)).slice(0, 15));
console.log("✅ botões de detalhe:", JSON.stringify(bts));
for (const t of bts.filter((t) => /item|detal|produto|xml/i.test(t)).slice(0, 2)) { await page.getByText(t).first().click().catch(() => {}); await page.waitForTimeout(5000); }
console.log("✅ API das notas:"); for (const v of vistas) console.log("   ", v);
await browser.close();
