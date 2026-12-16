// 16/12 (Gabriel): relatório da manhã — os 6 prints que chegavam todo dia, refeitos pra ficarem fáceis de ler.
//   1 Evolução ANUAL   (mesmos dias da semana do ano passado × mês até ontem)
//   2 Evolução MENSAL  (mesmos dias da semana do mês passado × mês até ontem)
//   3 Acumulado do mês por regional   4 Acumulado do mês por loja
//   5 Fechamento de ontem por regional 6 Fechamento de ontem por loja
// Entrada: JSON com os resumos da tela Vendas Lojas do Universo (/vendas-lojas/resumo) de cada período.
// Uso: node src/manha.js <entrada.json> <pasta-saida>  → manha-1.png .. manha-6.png + manha.json (legendas)
import fs from "node:fs";
import { chromium } from "playwright";

const [, , ENT, SAI = "saida"] = process.argv;
const E = JSON.parse(fs.readFileSync(ENT, "utf8"));
const LIDER = { R1: "UARA", R2: "DIEGO", R3: "ALEXANDRE", R4: "ROGÉRIO" };
const REGS = ["R1", "R2", "R3", "R4"];
const brl = (v) => "R$ " + Math.round(v || 0).toLocaleString("pt-BR");
const mil = (v) => { const a = Math.abs(v || 0); return (v < 0 ? "−" : "") + (a >= 1e6 ? "R$ " + (a / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi" : "R$ " + Math.round(a / 1e3).toLocaleString("pt-BR") + " mil"); };
const pc = (v, d = 1) => (v == null || !isFinite(v) ? "—" : (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) + "%");
const sinal = (v, d = 1) => (v == null || !isFinite(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }) + "%");
const pp = (v) => (v == null || !isFinite(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " p.p.");
const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`, dmy = (d) => `${dm(d)}/${d.slice(0, 4)}`;
const tit = (s) => String(s || "").trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

// ---- números por loja / regional de um período ----
function ler(x) {
  const r = x?.r || {}, lojas = {};
  for (const l of r.porLoja || []) {
    const num = Number(String(l.loja || l.filial).replace(/\D/g, "").slice(-3));
    const venda = l.mercantil?.venda || 0, meta = l.mercantil?.meta || 0;
    lojas[num] = { num, nome: tit(l.tradeName), reg: l.regional, venda, meta, pct: meta ? venda / meta : null,
      margem: l.margem?.percentual ?? null, sorteQ: l.sorte?.qtde || 0, sorteMetaQ: l.sorte?.metaQtde || 0, sorteP: l.sorte?.percentual ?? null,
      gar: l.garantia?.valor || 0, garP: l.garantia?.percentual ?? null, garMeta: l.garantia?.meta || 0, pac: l.pacoteServicos?.valor || 0, pacP: l.pacoteServicos?.percentual ?? null };
  }
  const regs = {};
  for (const g of r.porRegional || []) if (REGS.includes(g.regional)) regs[g.regional] = {
    venda: g.mercantil?.venda || 0, meta: g.mercantil?.meta || 0, pct: g.mercantil?.meta ? g.mercantil.venda / g.mercantil.meta : null, margem: g.margem?.percentual ?? null,
    sorteQ: g.sorte?.qtde || 0, sorteP: g.sorte?.percentual ?? null, gar: g.garantia?.valor || 0, garP: g.garantia?.percentual ?? null, pac: g.pacoteServicos?.valor || 0, pacP: g.pacoteServicos?.percentual ?? null };
  const G = r.geral || {};
  const geral = { venda: G.mercantil?.venda || 0, meta: G.mercantil?.meta || 0, pct: G.mercantil?.meta ? G.mercantil.venda / G.mercantil.meta : null, margem: G.margem?.percentual ?? null,
    sorteQ: G.sorte?.qtde || 0, sorteP: G.sorte?.percentual ?? null, gar: G.garantia?.valor || 0, garP: G.garantia?.percentual ?? null, pac: G.pacoteServicos?.valor || 0, pacP: G.pacoteServicos?.percentual ?? null };
  return { ini: x?.ini, fim: x?.fim, lojas, regs, geral };
}
const P = Object.fromEntries(Object.entries(E.P).map(([k, v]) => [k, ler(v)]));
const B = P.mes, ON = P.ontem, CH = P.cheio;
const regDe = (num) => B.lojas[num]?.reg || ON.lojas[num]?.reg;
const ativa = (num) => REGS.includes(regDe(num)) && (B.lojas[num]?.meta > 0 || B.lojas[num]?.venda > 0);
const lojasAtivas = Object.keys(B.lojas).map(Number).filter(ativa);

// ---- estilo comum ----
const CSS = `*{box-sizing:border-box;margin:0}body{font-family:"Segoe UI",Roboto,Arial,sans-serif;background:#eef2f8;color:#1c2333;width:1100px;padding:20px}
.hd{background:#00338d;color:#fff;border-radius:16px 16px 0 0;padding:18px 24px;border-bottom:5px solid #e30613;display:flex;justify-content:space-between;align-items:flex-end;gap:20px}
.hd h1{font-size:30px;font-weight:800}.hd .s{font-size:17px;opacity:.92;margin-top:4px}.hd .tag{background:#fff;color:#00338d;border-radius:10px;padding:6px 12px;font-weight:800;font-size:15px;white-space:nowrap}
.box{background:#fff;padding:16px 24px}.ks{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.k{border:1px solid #e3e8f2;border-radius:12px;padding:10px 14px}.kr{font-size:12.5px;font-weight:700;color:#5b6577;text-transform:uppercase;letter-spacing:.04em}.kv{font-size:26px;font-weight:800;margin:4px 0 2px}.ks2{font-size:13px;color:#5b6577}
table{width:100%;border-collapse:collapse;background:#fff;font-size:19px}
th{background:#f3f6fb;border-top:14px solid #fff;color:#3b4558;font-size:12.5px;text-transform:uppercase;letter-spacing:.03em;padding:9px 8px;text-align:right;border-bottom:2px solid #d9e0ec}
th.g{text-align:center;border-left:2px solid #d9e0ec;font-size:13.5px;color:#00338d}th.l,td.l{text-align:left}
td{padding:11px 10px;text-align:right;border-bottom:1px solid #edf1f7;white-space:nowrap}.c1{border-left:2px solid #d9e0ec}
tr.rg td{background:#e8eefb!important;color:#00338d;font-weight:800;font-size:15.5px;border-top:2px solid #c9d5ee}
tr.tot td{background:#00338d!important;color:#fff;font-weight:800;border:0}tr.tot td *{color:#fff!important}
.nm{font-weight:700}.nm small{display:block;font-size:12.5px;color:#6b7486;font-weight:600}
.pb{display:flex;align-items:center;gap:8px;justify-content:flex-end}.bar{position:relative;width:70px;height:9px;background:#e7ecf4;border-radius:5px;overflow:hidden}.bar i{position:absolute;left:0;top:0;bottom:0;border-radius:5px}
.ok{color:#1e9e57}.bom{color:#2563c9}.med{color:#c47f00}.mal{color:#d32020}b.ok,b.bom,b.med,b.mal{font-weight:800}
i.ok{background:#1e9e57}i.bom{background:#2f80ed}i.med{background:#f2a516}i.mal{background:#e03131}
.chip{display:inline-block;border-radius:20px;padding:3px 12px;font-size:13.5px;font-weight:800}.chip.up{background:#e3f6ec;color:#137a43}.chip.eq{background:#eef1f6;color:#55607a}.chip.dn{background:#fde8e8;color:#b81c1c}
.rk{display:inline-block;min-width:40px;text-align:center;border-radius:8px;padding:2px 6px;font-weight:800;background:#eef2f8;color:#00338d}
.rod{background:#fff;border-radius:0 0 16px 16px;padding:12px 24px;font-size:13.5px;color:#5b6577;line-height:1.5}`;
const corPct = (p, ref) => (p == null ? "" : p >= 1 ? "ok" : p >= ref ? "bom" : p >= ref * 0.75 ? "med" : "mal");
const barra = (p, ref) => (p == null ? "—" : `<div class="pb"><div class="bar"><i class="${corPct(p, ref)}" style="width:${Math.min(100, p * 100).toFixed(1)}%"></i></div><b class="${corPct(p, ref)}">${pc(p)}</b></div>`);
const situ = (v) => (v == null ? `<span class="chip eq">—</span>` : v >= 0.05 ? `<span class="chip up">▲ Cresceu</span>` : v <= -0.05 ? `<span class="chip dn">▼ Caiu</span>` : `<span class="chip eq">● Estável</span>`);
const corVar = (v) => (v == null ? "" : v >= 0.05 ? "ok" : v <= -0.05 ? "mal" : "med");
const pagina = (titulo, sub, tag, corpo, rod) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>
<div class="hd"><div><h1>${titulo}</h1><div class="s">${sub}</div></div>${tag ? `<div class="tag">${tag}</div>` : ""}</div>${corpo}<div class="rod">${rod}</div></body></html>`;

// ---- 1 e 2: evolução (A × B) ----
function evolucao(A, nomeA, titulo) {
  // 16/12 (Gabriel: "fácil de entender"): só o que importa — venda antes, venda agora, quanto mudou e se cresceu ou caiu
  const nums = [...new Set([...Object.keys(B.lojas), ...Object.keys(A.lojas)].map(Number))];
  const porReg = {};
  for (const n of nums) {
    const b = B.lojas[n] || { venda: 0 }, a = A.lojas[n] || { venda: 0 };
    const reg = REGS.includes(b.reg) ? b.reg : REGS.includes(a.reg) ? a.reg : null;
    if (!reg || (!a.venda && !b.venda)) continue;
    (porReg[reg] ||= []).push({ n, nome: b.nome || a.nome, av: a.venda, bv: b.venda, v: a.venda > 0 ? b.venda / a.venda - 1 : null });
  }
  const cab = `<tr><th class="l">Loja</th><th class="c1">Vendeu antes<br><small>${esc(nomeA)}</small></th><th>Vendeu agora<br><small>${dm(B.ini)} a ${dm(B.fim)}</small></th><th class="c1">Mudou</th><th></th></tr>`;
  const linha = (rot, av, bv, cls = "") => { const v = av > 0 ? bv / av - 1 : null;
    return `<tr class="${cls}"><td class="l nm">${rot}</td><td class="c1">${brl(av)}</td><td><b>${brl(bv)}</b></td><td class="c1"><b class="${corVar(v)}" style="font-size:21px">${v == null ? (bv ? "nova" : "—") : sinal(v)}</b><br><small class="${corVar(v)}">${v == null ? "" : (bv - av >= 0 ? "+" : "−") + mil(Math.abs(bv - av)).replace("−", "")}</small></td><td>${cls === "tot" ? "" : v == null && bv ? `<span class="chip up">★ Nova</span>` : situ(v)}</td></tr>`; };
  let html = `<table>`, ta = 0, tb = 0, cresc = 0, comp = 0;
  for (const r of REGS) {
    const ls = (porReg[r] || []).sort((x, y) => (y.v ?? -9) - (x.v ?? -9)); if (!ls.length) continue;
    const ra = ls.reduce((s, x) => s + x.av, 0), rb = ls.reduce((s, x) => s + x.bv, 0); ta += ra; tb += rb;
    html += cab + linha(`${r} · ${LIDER[r]}`, ra, rb, "rg");
    for (const x of ls) { if (x.v != null) { comp++; if (x.v >= 0.05) cresc++; } html += linha(`Loja ${String(x.n).padStart(2, "0")}<small>${esc(x.nome)}</small>`, x.av, x.bv); }
  }
  html += linha("REDE", ta, tb, "tot") + `</table>`;
  const tv = ta > 0 ? tb / ta - 1 : null;
  const res = `<div class="box"><div class="ks"><div class="k"><div class="kr">Rede antes → agora</div><div class="kv" style="font-size:22px">${mil(ta)} → ${mil(tb)}</div></div>
    <div class="k"><div class="kr">Mudou</div><div class="kv ${corVar(tv)}">${sinal(tv)}</div><div class="ks2">${tb - ta >= 0 ? "+" : "−"}${mil(Math.abs(tb - ta)).replace("−", "")}</div></div>
    <div class="k"><div class="kr">Lojas que cresceram</div><div class="kv">${cresc} <small style="font-size:16px;color:#5b6577">de ${comp}</small></div></div></div></div>`;
  return pagina(titulo, `${esc(nomeA)} × ${dm(B.ini)} a ${dmy(B.fim)} · mesmos dias da semana · Universo`, "", res + html,
    `Dentro de cada regional, da loja que mais cresceu pra que mais caiu. <b class="ok">▲ Cresceu</b> = +5% ou mais · <b>● Estável</b> = entre −5% e +5% · <b class="mal">▼ Caiu</b> = −5% ou menos.`);
}

// ---- 3 e 5: regional ----
function regional(X, titulo, sub) {
  const g = X.geral, ord = REGS.filter((r) => X.regs[r]).sort((a, b) => (X.regs[b].pct ?? 0) - (X.regs[a].pct ?? 0));
  const kp = (rot, v, s2, cls = "") => `<div class="k"><div class="kr">${rot}</div><div class="kv ${cls}">${v}</div><div class="ks2">${s2}</div></div>`;
  let h = `<div class="box"><div class="ks">${kp("Rede vendeu", mil(g.venda), "meta " + mil(g.meta))}${kp("% da meta", pc(g.pct), g.pct >= 1 ? "bateu a meta ✓" : "faltam " + mil(g.meta - g.venda), corPct(g.pct, 1))}${kp("Margem · Serviços", `${pc(g.margem)} · ${pc(g.pacP)}`, "margem (lucro ÷ custo) · serviços (% da venda)")}</div></div>`;
  h += `<table><tr><th class="l">Regional</th><th class="c1">Meta</th><th>Vendeu</th><th>% da meta</th><th>Falta</th><th class="c1">Margem</th><th>Serviços</th></tr>`;
  ord.forEach((r, i) => { const x = X.regs[r]; h += `<tr><td class="l nm">${i + 1}º · ${r}<small>${LIDER[r]}</small></td><td class="c1">${brl(x.meta)}</td><td><b>${brl(x.venda)}</b></td><td>${barra(x.pct, g.pct)}</td><td>${x.meta > x.venda ? brl(x.meta - x.venda) : "✓ bateu"}</td><td class="c1">${pc(x.margem)}</td><td>${pc(x.pacP)}</td></tr>`; });
  h += `<tr class="tot"><td class="l">REDE</td><td class="c1">${brl(g.meta)}</td><td>${brl(g.venda)}</td><td>${pc(g.pct)}</td><td>${g.meta > g.venda ? brl(g.meta - g.venda) : "✓"}</td><td class="c1">${pc(g.margem)}</td><td>${pc(g.pacP)}</td></tr></table>`;
  return pagina(titulo, sub, "", h, `Regionais do melhor pro pior em % da meta. <b>Serviços</b> = Sorte Dobrada + Garantia, em % da venda. Cores: <b class="ok">verde</b> bateu · <b class="bom">azul</b> acima da média da rede · <b class="med">amarelo</b> um pouco abaixo · <b class="mal">vermelho</b> bem abaixo.`);
}

// ---- 4 e 6: por loja ----
function porLoja(X, titulo, sub, comProj) {
  const g = X.geral, todas = Object.values(X.lojas).filter((l) => REGS.includes(l.reg) && (l.meta > 0 || l.venda > 0));
  [...todas].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)).forEach((l, i) => { l.rk = i + 1; });
  const cab = `<tr><th class="l">Loja</th><th class="c1">Meta</th><th>Vendeu</th><th>% da meta</th><th>${comProj ? "Vai fechar o mês em" : "Faltou"}</th><th class="c1">Margem</th><th>Serviços</th><th class="c1">Lugar</th></tr>`;
  let h = `<table>`;
  for (const r of REGS) {
    const ls = todas.filter((l) => l.reg === r).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)), x = X.regs[r];
    if (!ls.length) continue;
    const projR = ls.reduce((s, l) => s + (l.proj || 0), 0);
    h += cab + `<tr class="rg"><td class="l">${r} · ${LIDER[r]}</td><td class="c1">${brl(x.meta)}</td><td>${brl(x.venda)}</td><td>${pc(x.pct)}</td><td>${comProj ? brl(projR) : x.meta > x.venda ? brl(x.meta - x.venda) : "✓"}</td><td class="c1">${pc(x.margem)}</td><td>${pc(x.pacP)}</td><td class="c1"></td></tr>`;
    for (const l of ls) h += `<tr><td class="l nm">Loja ${String(l.num).padStart(2, "0")}<small>${esc(l.nome)}</small></td><td class="c1">${brl(l.meta)}</td><td><b>${brl(l.venda)}</b></td><td>${barra(l.pct, g.pct)}</td>
      <td>${comProj ? (l.proj ? brl(l.proj) : "—") : l.meta > l.venda ? brl(l.meta - l.venda) : `<b class="ok">✓ bateu</b>`}</td><td class="c1">${pc(l.margem)}</td><td>${pc(l.pacP)}</td><td class="c1"><span class="rk">${l.rk}º</span></td></tr>`;
  }
  h += `<tr class="tot"><td class="l">REDE</td><td class="c1">${brl(g.meta)}</td><td>${brl(g.venda)}</td><td>${pc(g.pct)}</td><td>${comProj ? brl(todas.reduce((s, l) => s + (l.proj || 0), 0)) : g.meta > g.venda ? brl(g.meta - g.venda) : "✓"}</td><td class="c1">${pc(g.margem)}</td><td>${pc(g.pacP)}</td><td class="c1"></td></tr></table>`;
  return pagina(titulo, sub, "", h, `Dentro de cada regional, da melhor pra pior loja em % da meta. <b>Lugar</b> = posição da loja na rede toda. ${comProj ? "<b>Vai fechar o mês em</b> = quanto a loja vende no mês se continuar no mesmo ritmo. " : ""}<b>Serviços</b> = Sorte Dobrada + Garantia, em % da venda. Cores: <b class="ok">verde</b> bateu · <b class="bom">azul</b> acima da média da rede · <b class="med">amarelo</b> um pouco abaixo · <b class="mal">vermelho</b> bem abaixo.`);
}

// projeção: venda até ontem × (meta do mês cheio ÷ meta até ontem) — segue a curva da meta (fim de semana, datas fortes)
for (const l of Object.values(B.lojas)) { const c = CH.lojas[l.num]; l.metaCheia = c?.meta || 0; l.proj = l.meta > 0 && c?.meta ? l.venda * (c.meta / l.meta) : null; }

const fimB = B.fim, mesNome = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][Number(fimB.slice(5, 7)) - 1];
const paginas = [
  [evolucao(P.anoA, `${dm(P.anoA.ini)} a ${dmy(P.anoA.fim)}`, `Evolução anual — ${mesNome} até ontem × ano passado`), `📈 *Evolução anual* — ${dm(P.anoA.ini)} a ${dmy(P.anoA.fim)} × ${dm(B.ini)} a ${dmy(B.fim)}`],
  [evolucao(P.mesA, `${dm(P.mesA.ini)} a ${dmy(P.mesA.fim)}`, `Evolução mensal — ${mesNome} até ontem × mês passado`), `📊 *Evolução mensal* — ${dm(P.mesA.ini)} a ${dmy(P.mesA.fim)} × ${dm(B.ini)} a ${dmy(B.fim)}`],
  [regional(B, `Acumulado de ${mesNome} — por regional`, `${dm(B.ini)} a ${dmy(B.fim)} (até ontem) · dados do Universo (Vendas Lojas)`), `🗓️ *Acumulado de ${mesNome}* (${dm(B.ini)} a ${dm(B.fim)}) — por regional`],
  [porLoja(B, `Acumulado de ${mesNome} — por loja`, `${dm(B.ini)} a ${dmy(B.fim)} (até ontem) · dados do Universo (Vendas Lojas)`, true), `🏬 *Acumulado de ${mesNome}* (${dm(B.ini)} a ${dm(B.fim)}) — por loja`],
  [regional(ON, `Fechamento de ${dmy(ON.ini)} — por regional`, `Venda do dia ${dmy(ON.ini)} · dados do Universo (Vendas Lojas)`), `✅ *Fechamento de ${dmy(ON.ini)}* — por regional`],
  [porLoja(ON, `Fechamento de ${dmy(ON.ini)} — por loja`, `Venda do dia ${dmy(ON.ini)} · dados do Universo (Vendas Lojas)`, false), `✅ *Fechamento de ${dmy(ON.ini)}* — por loja`],
];
fs.mkdirSync(SAI, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHROME_CANAL || "chrome" });
const page = await browser.newPage({ viewport: { width: 1100, height: 200 }, deviceScaleFactor: 2 });
const legendas = [];
for (const [i, [html, leg]] of paginas.entries()) {
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({ path: `${SAI}/manha-${i + 1}.png`, fullPage: true });
  legendas.push(leg); console.log(`✅ manha-${i + 1}.png`);
}
await browser.close();
fs.writeFileSync(`${SAI}/manha.json`, JSON.stringify({ legendas }));
