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
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), d90 = new Date(Date.now() - 93 * 864e5).toISOString().slice(0, 10);
  const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  let pc = await g(`/pedidos-compra-fornecedor?inicio=${d30}&fim=${hoje}`); out.pcErro30 = pc.ERRO;
  if (pc.ERRO) { pc = await g(`/pedidos-compra-fornecedor?inicio=${new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)}&fim=${hoje}`); out.pcErro7 = pc.ERRO; }
  out.pcCampos = campos(pc); out.pcStatusDisp = pc.statusDisponiveis;
  out.pcPedidosPorStatus = cont(pc.pedidos, (x) => x.status); out.pcItens = (pc.detalhes || []).length;
  out.pcItensPorStatus = cont(pc.detalhes, (x) => x.campos?.STATUS);
  out.pcItensPorNaturezaInicio = cont(pc.detalhes, (x) => String(x.campos?.NATUREZA || "").slice(0, 3));
  out.pcItensComProduto6dig = (pc.detalhes || []).filter((x) => /^\d{6}$/.test(String(x.campos?.COD_PRODUTO || "").trim())).length;
  out.pcItensSemNota = (pc.detalhes || []).filter((x) => !String(x.campos?.NOTA || "").trim()).length;
  out.pcFilialItens = cont(pc.detalhes, (x) => x.campos?.FILIAL);
  const sg = await g("/sugestao-compras/resumo");
  out.sgMeses = sg.meses; out.sgComPedidoPendente = (sg.produtos || []).filter((p) => Number(p.pedidoPendente) > 0).length;
  for (const u of ["/notas-fiscais/recebidas?desde=" + new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10) + "&ate=" + hoje + "&pagina=1&porPagina=50",
                   "/notas-fiscais/entrada?desde=" + new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10) + "&ate=" + hoje + "&pagina=1&porPagina=50",
                   "/notas-fiscais/emitidas?desde=" + new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10) + "&ate=" + hoje + "&especie=SPED&pagina=1&porPagina=50"]) {
    const x = await g(u); out[u.split("?")[0]] = { campos: campos(x).slice(0, 1500), total: x.total, porSituacao: x.porSituacao, semEntradaNoDestino: x.semEntradaNoDestino, statusEntrada: cont(x.notas, (n) => n.statusEntrada ?? n.situacao) };
  }
  out.tp = campos(await g(`/transferencias-pendentes?dataInicio=${d90}&dataFim=${hoje}`)).slice(0, 800);
  return out;
});
for (const [k, v] of Object.entries(r)) console.log("✅", k, String(JSON.stringify(v)).slice(0, 1600));
// rotas de API que a tela de notas usa (pra achar a de "recebidas")
const vistas = new Set(); const h = (resp) => { const u = resp.url(); if (/\/api\/v1\/notas/.test(u)) vistas.add(resp.request().method() + " " + u.replace(/^.*\/api\/v1/, "").replace(/=[^&]*/g, "=…") + " " + resp.status()); };
page.on("response", h);
await page.goto(`${BASE}/portal/colaborador/processos/fiscal/notas-fiscais`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(8000);
const abas = await page.evaluate(() => [...document.querySelectorAll("button,[role=tab]")].map((b) => b.innerText.trim()).filter((t) => t && t.length < 40 && !/\d{3}/.test(t)));
console.log("✅ botões/abas da tela de notas:", JSON.stringify(abas));
for (const t of abas.filter((t) => /receb|entrada|fornec/i.test(t)).slice(0, 3)) { await page.getByText(t, { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(6000); }
console.log("✅ API das notas:"); for (const v of vistas) console.log("   ", v);
await browser.close();
