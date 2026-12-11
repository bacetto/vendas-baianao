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
// abre todos os grupos do menu e lista os links
for (let i = 0; i < 4; i++) await page.evaluate(() => document.querySelectorAll("nav button, aside button, [aria-expanded='false']").forEach((b) => { try { b.click(); } catch {} }));
await page.waitForTimeout(1500);
const menu = await page.evaluate(() => { const ls = [...new Set([...document.querySelectorAll("a[href]")].map((a) => `${a.innerText.replace(/\s+/g, " ").trim().slice(0, 50)} → ${a.getAttribute("href")}`).filter((x) => x.includes("/portal/")))];
  const lado = [...document.querySelectorAll("aside, nav")].map((e) => e.innerText.replace(/\n+/g, " | ")).join(" || ").slice(0, 3000); return [...ls, "TEXTO DO MENU: " + lado]; });
await page.getByText(/^Menu$/).first().click().catch(() => {}); await page.waitForTimeout(4000);
for (let i = 0; i < 3; i++) await page.evaluate(() => document.querySelectorAll("[aria-expanded='false']").forEach((b) => { try { b.click(); } catch {} }));
await page.waitForTimeout(1500);
console.log("✅ TEXTO DO MENU ABERTO:", (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, " | ").slice(0, 6000));
console.log("✅ CHAMADAS À API:"); for (const c of chamadas) console.log("   ", c);
// árvore do menu vinda da API: só nomes e rotas
const nomes = []; const anda = (o, d = 0) => { if (Array.isArray(o)) return o.forEach((x) => anda(x, d)); if (!o || typeof o !== "object") return;
  const n = o.nome || o.titulo || o.label || o.descricao || o.name || o.title, rt = Object.values(o).find((v) => typeof v === "string" && v.startsWith("/"));
  if (n || rt) nomes.push("  ".repeat(d) + `${n || ""} → ${rt || ""}`); for (const v of Object.values(o)) if (v && typeof v === "object") anda(v, d + (n ? 1 : 0)); };
for (const [u, j] of menus) { console.log("✅ MENU DA API", u.replace(/\?.*/, "")); anda(j); }
for (const n of nomes) console.log("   ", n);
// visita as telas que podem ter "pra chegar" e mostra as chamadas à API e os NOMES dos campos (sem valores)
const ALVO = /pedido de compra|compra - integrado|sugest[aã]o de compras|transfer[eê]ncias pendentes|notas fiscais|entrega cd|movimenta[cç][aã]o de produto|an[aá]lise de reserva|acompanhamento de encomendas/i;
const alvos = nomes.map((x) => x.trim()).filter((x) => ALVO.test(x) && / → \//.test(x)).map((x) => x.split(" → ")[1]);
const campos = (o, d = 0) => { if (!o || typeof o !== "object" || d > 3) return ""; const a = Array.isArray(o) ? o[0] : o; if (!a || typeof a !== "object") return Array.isArray(o) ? `[${o.length}]` : "";
  return (Array.isArray(o) ? `[${o.length}]` : "") + "{" + Object.keys(a).slice(0, 40).map((k) => k + (a[k] && typeof a[k] === "object" ? campos(a[k], d + 1) : "")).join(",") + "}"; };
for (const rota of [...new Set(alvos)]) {
  const vistas = [];
  const h = async (r) => { const u = r.url(); if (!/\/api\/v1\//.test(u) || /socket|menus|notifica|avisos|deploy|pessoas|mencoes|chat|tema|seguranca|pendencia|refresh/.test(u)) return;
    let c = ""; try { c = campos(await r.json()); } catch {} vistas.push(`${r.request().method()} ${u.replace(/^.*\/api\/v1/, "").replace(/(data\w*)=[^&]*/gi, "$1=…")} ${r.status()} ${c}`.slice(0, 700)); };
  page.on("response", h);
  await page.goto(BASE + rota, { waitUntil: "domcontentloaded" }).catch(() => {}); await page.waitForTimeout(9000);
  const txt = (await page.evaluate(() => (document.querySelector("main") || document.body).innerText)).replace(/\d[\d.,]*/g, "#").replace(/\n+/g, " | ").slice(0, 700);
  page.off("response", h);
  console.log(`✅ TELA ${rota}`); console.log("    texto:", txt); for (const v of vistas) console.log("    api:", v);
}
console.log(`✅ MENU (${menu.length} links)`); for (const m of menu) console.log("   ", m);
// endereços de API nos arquivos JS do portal
const r = await page.evaluate(async () => {
  const vis = new Set(), api = new Set(), rotas = new Set();
  async function varre(u) { if (vis.has(u) || vis.size > 3000) return; vis.add(u); let t = ""; try { t = await fetch(u).then((r) => r.text()); } catch { return; }
    for (const m of t.matchAll(/["'`](\/[a-z][a-z0-9\-]+(?:\/[a-z0-9\-]+){0,3})["'`]/g)) api.add(m[1]);
    for (const m of t.matchAll(/\/portal\/colaborador\/[a-z0-9\-\/]+/g)) rotas.add(m[0]);
    for (const m of t.matchAll(/static\/chunks\/[^"'`\s\\]+?\.js/g)) await varre(location.origin + "/_next/" + m[0]); }
  for (const s of [...document.scripts].map((s) => s.src).filter(Boolean)) await varre(s);
  // todos os pedaços do app: ids do runtime do webpack → endereço pelo próprio req.u
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  const rt = [...document.scripts].map((s) => s.src).find((s) => /webpack-/.test(s));
  if (rt && req?.u) { const t = await fetch(rt).then((r) => r.text()); const ids = new Set([...t.matchAll(/(\d{2,6}):"[0-9a-f]{16}"/g)].map((m) => m[1]));
    for (const id of ids) { try { await varre(location.origin + "/_next/" + req.u(id)); } catch {} } }
  // manifesto das rotas do app (lista todas as páginas)
  return { arquivos: vis.size, api: [...api], rotas: [...rotas] };
});
const K = /compr|pedido|receb|entrad|cheg|transit|previs|futur|agend|nota|nfe|abastec|transfer|suprim|fornec|estoque|ruptur|reposi/i;
console.log(`✅ ${r.arquivos} arquivos JS lidos`);
console.log("✅ ROTAS de telas:"); for (const x of [...new Set(r.rotas)].sort()) console.log("   ", x);
const cand = r.api.filter((x) => K.test(x) && !/^\/(_next|static|portal)/.test(x)).sort();
console.log(`✅ API candidatas (${cand.length}):`); for (const x of cand) console.log("   ", x);
// testa GET nos candidatos pela própria API do portal (com o token da sessão): só status e nomes dos campos
const res = await page.evaluate(async (cand) => {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const out = [];
  const chaves = (o, d = 0) => { if (!o || typeof o !== "object" || d > 2) return ""; const a = Array.isArray(o) ? o[0] : o; if (!a || typeof a !== "object") return Array.isArray(o) ? `[${o.length}]` : ""; return (Array.isArray(o) ? `[${o.length}]` : "") + "{" + Object.keys(a).slice(0, 25).map((k) => k + (a[k] && typeof a[k] === "object" ? chaves(a[k], d + 1) : "")).join(",") + "}"; };
  for (const c of cand) { if (/atualizar|salvar|criar|excluir|deletar|aprovar|reprovar|decid|enviar|upload|import|cancel/i.test(c)) { out.push(`${c} — pulado (escrita)`); continue; }
    try { const j = await api.get(c); const d = j?.data ?? j; out.push(`${c} — ok ${chaves(d)}`); } catch (e) { out.push(`${c} — ${e?.response?.status || String(e.message).slice(0, 40)}`); } }
  return out;
}, cand);
console.log("✅ TESTE GET:"); for (const x of res) console.log("   ", x.slice(0, 400));
await browser.close();
