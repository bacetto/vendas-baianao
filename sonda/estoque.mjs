// Sonda (só rotas e nomes de campos, sem valores): onde o portal mostra estoque e mostruário
import { chromium } from "playwright";
const BASE = "https://universobaianao.com.br", { PORTAL_CPF, PORTAL_SENHA } = process.env;
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: "pt-BR", timezoneId: "America/Bahia" })).newPage(); page.setDefaultTimeout(60000);
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
const cpf = page.getByPlaceholder(/CPF/i); await cpf.click(); await cpf.pressSequentially(PORTAL_CPF.replace(/\D/g, ""), { delay: 60 });
const s = page.locator('input[type="password"]'); await s.click(); await s.pressSequentially(PORTAL_SENHA, { delay: 40 });
await page.getByRole("button", { name: /^Entrar$/i }).click();
const colab = page.getByText(/^Portal do Colaborador$/i);
await Promise.race([colab.waitFor({ timeout: 30000 }).then(() => colab.click()), page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 })]).catch(() => {});
await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(4000);
const xhr = new Map();
page.on("response", async (r) => { const u = new URL(r.url()); if (!/api|\/v1\/|universobaianao/.test(u.host + u.pathname) || !/json/.test(r.headers()["content-type"] || "")) return;
  try { const j = await r.json(); const a = Array.isArray(j) ? j[0] : j; const ks = a && typeof a === "object" ? Object.keys(a).slice(0, 40) : [];
    const sub = {}; for (const k of ks) { const v = a[k]; if (Array.isArray(v) && v[0] && typeof v[0] === "object") sub[k] = Object.keys(v[0]).slice(0, 40); }
    xhr.set(u.pathname, { q: [...u.searchParams.keys()], ks, sub, arr: Array.isArray(j) }); } catch (e) {} });
await page.goto(`${BASE}/portal/colaborador/bi/estoque/estoque-lojas`, { waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(3000);
const r = await page.evaluate(async () => {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const t0 = Date.now(), j = await api.get("/estoque-lojas/resumo"), ms = Date.now() - t0;
  const P = j.produtos || [], p0 = P[0] || {}, pl = p0.porLoja;
  const plTipo = Array.isArray(pl) ? "array" : typeof pl, plEx = Array.isArray(pl) ? pl[0] : pl && Object.entries(pl)[0];
  const cls = {}; for (const x of P) cls[x.classificacao] = (cls[x.classificacao] || 0) + 1;
  const tot = P.reduce((s, x) => s + (Number(x.total) || 0), 0);
  return { ms, n: P.length, tamanho: JSON.stringify(j).length, chavesProduto: Object.keys(p0), plTipo, plExemploChaves: plEx && (typeof plEx === "object" ? (Array.isArray(plEx) ? [typeof plEx[0], plEx[1] && typeof plEx[1] === "object" ? Object.keys(plEx[1]) : typeof plEx[1]] : Object.keys(plEx)) : typeof plEx),
    lojas: (j.lojas || []).map((l) => [l.codigo, l.nome, l.regional]), classificacoes: j.classificacoes, grupos: (j.grupos || []).slice(0, 15), cls, somaTotalPositiva: tot > 0 };
});
console.log("ESTOQUE:", JSON.stringify(r));
// 1) menu: todos os links do portal
const links = new Set();
for (const url of [`${BASE}/portal/colaborador`, `${BASE}/portal/colaborador/bi/vendas/vendas-lojas`]) {
  await page.goto(url, { waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(2500);
  for (const b of await page.$$('nav button, aside button, [role="button"]')) { try { await b.click({ timeout: 800 }); } catch (e) {} }
  await page.waitForTimeout(800);
  for (const h of await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")))) if (h?.startsWith("/portal")) links.add(h);
}
console.log("LINKS:", JSON.stringify([...links].sort()));
await page.goto(`${BASE}/portal/colaborador/aplicativos`, { waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(4000);
console.log("APPS:", JSON.stringify(await page.$$eval("a[href]", (as) => as.map((a) => [a.getAttribute("href"), a.textContent.trim().slice(0, 50)]).filter(([h]) => h && !h.startsWith("#")))));
console.log("APPSTXT:", (await page.innerText("main").catch(() => "")).replace(/\s+/g, " ").slice(0, 1500));
// rotas do Next (todas as páginas do portal) + rotas de API citadas no código
const info = await page.evaluate(async () => {
  const bm = self.__BUILD_MANIFEST || {}, rotas = Object.keys(bm).filter((k) => k.startsWith("/"));
  const srcs = new Set(performance.getEntriesByType("resource").map((e) => e.name).filter((u) => /\/_next\/static\/.*\.js/.test(u)));
  for (const k of rotas) for (const f of bm[k] || []) srcs.add(location.origin + "/_next/" + f);
  const api = new Set();
  for (const u of srcs) { try { const t = await (await fetch(u)).text(); for (const m of t.matchAll(/["'`](\/[a-z][a-z0-9\-_/]{2,70})["'`?]/gi)) if (/estoq|mostru|saldo|vitrin|exposi|deposit|produto/i.test(m[1])) api.add(m[1]); } catch (e) {} }
  return { rotas: rotas.filter((r) => /estoq|mostru|produt|saldo|vitrin|exposi|bi\//i.test(r)), nRotas: rotas.length, api: [...api].sort() };
});
console.log("ROTAS:", JSON.stringify(info));
for (const r of info.rotas) links.add(r);
// 2) visita as páginas que podem ter estoque/mostruário/produto
for (const h of []) {
  xhr.clear(); await page.goto(BASE + h, { waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(4000);
  const tit = await page.$$eval("h1,h2,h3", (x) => x.map((e) => e.textContent.trim()).slice(0, 6)).catch(() => []);
  const txt = (await page.innerText("main").catch(() => "")).replace(/\d[\d.,]*/g, "#").replace(/\s+/g, " ").slice(0, 900);
  const ths = await page.$$eval("th, label", (x) => [...new Set(x.map((e) => e.textContent.trim()))].slice(0, 30)).catch(() => []);
  console.log("PAGINA", h, JSON.stringify({ tit, ths, txt, xhr: Object.fromEntries(xhr) }));
}
await browser.close();
