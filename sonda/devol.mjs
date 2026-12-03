// Sonda (só nomes de campos e rotas, nada de cliente): o que o portal tem sobre devoluções/cancelamentos
import { chromium } from "playwright";
const BASE = "https://universobaianao.com.br", { PORTAL_CPF, PORTAL_SENHA } = process.env;
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ locale: "pt-BR", timezoneId: "America/Bahia" })).newPage(); page.setDefaultTimeout(60000);
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
const cpf = page.getByPlaceholder(/CPF/i); await cpf.click(); await cpf.pressSequentially(PORTAL_CPF.replace(/\D/g, ""), { delay: 60 });
const s = page.locator('input[type="password"]'); await s.click(); await s.pressSequentially(PORTAL_SENHA, { delay: 40 });
await page.getByRole("button", { name: /^Entrar$/i }).click();
const colab = page.getByText(/^Portal do Colaborador$/i);
await Promise.race([colab.waitFor({ timeout: 30000 }).then(() => colab.click()), page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 })]).catch(() => {});
await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(3000);
await page.goto(`${BASE}/portal/colaborador/bi/vendas/vendas-lojas`, { waitUntil: "networkidle" }).catch(() => {});
const r = await page.evaluate(async () => {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const out = { rotas: [], paginas: [], campos: {}, valores: {} };
  // 1) rotas da API e páginas citadas no código do portal
  const srcs = new Set([...document.scripts].map((s) => s.src).filter(Boolean));
  try { const bm = [...document.scripts].map((s) => s.src).find((u) => /_buildManifest/.test(u)); if (bm) { const t = await (await fetch(bm)).text(); for (const m of t.matchAll(/"(static\/chunks\/[^"]+\.js)"/g)) srcs.add("/_next/" + m[1]); } } catch (e) {}
  const rotas = new Set(), pags = new Set();
  for (const u of srcs) { try { const t = await (await fetch(u)).text();
    for (const m of t.matchAll(/["'`](\/[a-z0-9\-_/{}$.]{3,80})["'`?]/gi)) { const p = m[1]; if (/devol|cancel|troca|estorn|motivo|assist|sac\b|ocorr/i.test(p)) rotas.add(p); }
    for (const m of t.matchAll(/["'`](\/portal\/[a-z0-9\-_/]{3,100})["'`]/gi)) pags.add(m[1]); } catch (e) {} }
  out.rotas = [...rotas].sort(); out.paginas = [...pags].filter((p) => /devol|cancel|troca|estorn|venda|bi\//i.test(p)).sort();
  // 2) campos das linhas de DEVOLUCAO da análise dinâmica (ontem)
  const d = new Date(Date.now() - 864e5 - 3 * 3600e3).toISOString().slice(0, 10);
  const L = (await api.get(`/analise-dinamica-produto/dados?dataInicio=${d}&dataFim=${d}`)).linhas || [];
  const dv = L.filter((l) => /DEVOL/i.test(l.tipo)); out.total = L.length; out.devol = dv.length;
  out.tipos = [...new Set(L.map((l) => l.tipo))];
  const priv = /cli|cpf|cnpj|nome|fone|tel|mail|end|doc|rg\b|cep|bairro|rua|vend|pedido|nota|produto|valor|quant|data|num|cod|id$/i;
  for (const l of dv) for (const [k, v] of Object.entries(l)) { (out.campos[k] ||= new Set()).add(typeof v === "object" ? JSON.stringify(v)?.slice(0, 40) : String(v)); }
  for (const k of Object.keys(out.campos)) { const vs = [...out.campos[k]]; out.campos[k] = vs.length; if (!priv.test(k) && vs.length <= 25) out.valores[k] = vs; }
  out.chavesVenda = Object.keys(L.find((l) => !/DEVOL/i.test(l.tipo)) || {});
  return out;
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
