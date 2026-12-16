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
const CSS = `*{box-sizing:border-box;margin:0}body{font-family:"Segoe UI",Roboto,Arial,sans-serif;background:#eef2f8;color:#1c2333;width:1360px;padding:22px}
.hd{background:#00338d;color:#fff;border-radius:16px 16px 0 0;padding:18px 24px;border-bottom:5px solid #e30613;display:flex;justify-content:space-between;align-items:flex-end;gap:20px}
.hd h1{font-size:30px;font-weight:800}.hd .s{font-size:17px;opacity:.92;margin-top:4px}.hd .tag{background:#fff;color:#00338d;border-radius:10px;padding:6px 12px;font-weight:800;font-size:15px;white-space:nowrap}
.box{background:#fff;padding:16px 24px}.ks{display:grid;grid-template-columns:repeat(6,1fr);gap:12px}
.k{border:1px solid #e3e8f2;border-radius:12px;padding:10px 14px}.kr{font-size:12.5px;font-weight:700;color:#5b6577;text-transform:uppercase;letter-spacing:.04em}.kv{font-size:22px;font-weight:800;margin:4px 0 2px}.ks2{font-size:13px;color:#5b6577}
table{width:100%;border-collapse:collapse;background:#fff;font-size:16.5px}
th{background:#f3f6fb;color:#3b4558;font-size:12.5px;text-transform:uppercase;letter-spacing:.03em;padding:9px 8px;text-align:right;border-bottom:2px solid #d9e0ec}
th.g{text-align:center;border-left:2px solid #d9e0ec;font-size:13.5px;color:#00338d}th.l,td.l{text-align:left}
td{padding:9px 8px;text-align:right;border-bottom:1px solid #edf1f7;white-space:nowrap}.c1{border-left:2px solid #d9e0ec}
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
  const linhas = [], totais = {};
  const nums = [...new Set([...Object.keys(B.lojas), ...Object.keys(A.lojas)].map(Number))].filter((n) => REGS.includes(regDe(n)) || REGS.includes(A.lojas[n]?.reg));
  const porReg = {};
  for (const n of nums) {
    const b = B.lojas[n] || { venda: 0, meta: 0, pct: null }, a = A.lojas[n] || { venda: 0, meta: 0, pct: null };
    if (!a.venda && !b.venda && !a.meta && !b.meta) continue;
    const reg = b.reg && REGS.includes(b.reg) ? b.reg : a.reg;
    (porReg[reg] ||= []).push({ n, nome: b.nome || a.nome, a, b, var: a.venda > 0 ? b.venda / a.venda - 1 : null, dAt: a.pct != null && b.pct != null && a.meta && b.meta ? b.pct - a.pct : null });
  }
  let html = `<table><tr><th class="l" rowspan="2">Loja</th><th class="g" colspan="3">${esc(nomeA)}</th><th class="g" colspan="3">${esc(dm(B.ini))} a ${esc(dmy(B.fim))}</th><th class="g" colspan="4">Comparação</th></tr>
  <tr><th class="c1">Meta</th><th>Venda</th><th>% meta</th><th class="c1">Meta</th><th>Venda</th><th>% meta</th><th class="c1">Diferença</th><th>Variação</th><th>% meta</th><th>Situação</th></tr>`;
  const soma = { av: 0, am: 0, bv: 0, bm: 0 };
  for (const r of REGS) {
    const ls = (porReg[r] || []).sort((x, y) => (y.var ?? -9) - (x.var ?? -9));
    if (!ls.length) continue;
    const t = ls.reduce((s, x) => ({ av: s.av + x.a.venda, am: s.am + x.a.meta, bv: s.bv + x.b.venda, bm: s.bm + x.b.meta }), { av: 0, am: 0, bv: 0, bm: 0 });
    for (const k in soma) soma[k] += t[k];
    const tv = t.av ? t.bv / t.av - 1 : null, td = t.am && t.bm ? t.bv / t.bm - t.av / t.am : null;
    html += `<tr class="rg"><td class="l">${r} · ${LIDER[r]}</td><td class="c1">${brl(t.am)}</td><td>${brl(t.av)}</td><td>${pc(t.am ? t.av / t.am : null)}</td><td class="c1">${brl(t.bm)}</td><td>${brl(t.bv)}</td><td>${pc(t.bm ? t.bv / t.bm : null)}</td>
      <td class="c1 ${corVar(tv)}">${t.bv - t.av >= 0 ? "+" : "−"}${brl(Math.abs(t.bv - t.av)).replace("R$ ", "R$ ")}</td><td class="${corVar(tv)}">${sinal(tv)}</td><td>${pp(td)}</td><td>${situ(tv)}</td></tr>`;
    for (const x of ls) html += `<tr><td class="l nm">Loja ${String(x.n).padStart(2, "0")}<small>${esc(x.nome)}</small></td>
      <td class="c1">${x.a.meta ? brl(x.a.meta) : "—"}</td><td>${brl(x.a.venda)}</td><td>${pc(x.a.pct)}</td><td class="c1">${x.b.meta ? brl(x.b.meta) : "—"}</td><td>${brl(x.b.venda)}</td><td>${pc(x.b.pct)}</td>
      <td class="c1 ${corVar(x.var)}">${x.var == null ? (x.b.venda ? "loja nova" : "—") : (x.b.venda - x.a.venda >= 0 ? "+" : "−") + brl(Math.abs(x.b.venda - x.a.venda))}</td><td class="${corVar(x.var)}"><b>${sinal(x.var)}</b></td><td>${pp(x.dAt)}</td><td>${x.var == null && x.b.venda ? `<span class="chip up">★ Nova</span>` : situ(x.var)}</td></tr>`;
  }
  const tv = soma.av ? soma.bv / soma.av - 1 : null;
  html += `<tr class="tot"><td class="l">REDE</td><td class="c1">${brl(soma.am)}</td><td>${brl(soma.av)}</td><td>${pc(soma.am ? soma.av / soma.am : null)}</td><td class="c1">${brl(soma.bm)}</td><td>${brl(soma.bv)}</td><td>${pc(soma.bm ? soma.bv / soma.bm : null)}</td>
    <td class="c1">${soma.bv - soma.av >= 0 ? "+" : "−"}${brl(Math.abs(soma.bv - soma.av))}</td><td>${sinal(tv)}</td><td>${pp(soma.am && soma.bm ? soma.bv / soma.bm - soma.av / soma.am : null)}</td><td></td></tr></table>`;
  const res = `<div class="box"><div class="ks" style="grid-template-columns:repeat(4,1fr)">
    <div class="k"><div class="kr">Venda ${esc(nomeA)}</div><div class="kv">${mil(soma.av)}</div></div>
    <div class="k"><div class="kr">Venda agora</div><div class="kv">${mil(soma.bv)}</div></div>
    <div class="k"><div class="kr">Variação</div><div class="kv ${corVar(tv)}">${sinal(tv)}</div><div class="ks2">${soma.bv - soma.av >= 0 ? "+" : "−"}${mil(Math.abs(soma.bv - soma.av))}</div></div>
    <div class="k"><div class="kr">Lojas que cresceram</div><div class="kv">${Object.values(porReg).flat().filter((x) => x.var >= 0.05).length} <small style="font-size:15px;color:#5b6577">de ${Object.values(porReg).flat().filter((x) => x.var != null).length}</small></div></div></div></div>`;
  return pagina(titulo, `${esc(nomeA)} × ${dm(B.ini)} a ${dmy(B.fim)} · mesmos dias da semana · dados do Universo (Vendas Lojas)`, "", res + html,
    `Lojas em ordem da que mais cresceu pra que mais caiu, dentro de cada regional. <b>Cresceu</b> = +5% ou mais · <b>Estável</b> = entre −5% e +5% · <b>Caiu</b> = −5% ou menos. "% meta" compara o atingimento da meta de cada período (p.p. = pontos percentuais).`);
}

// ---- 3 e 5: regional ----
function regional(X, titulo, sub) {
  const g = X.geral, ord = REGS.filter((r) => X.regs[r]).sort((a, b) => (X.regs[b].pct ?? 0) - (X.regs[a].pct ?? 0));
  const kp = (rot, v, s, cls = "") => `<div class="k"><div class="kr">${rot}</div><div class="kv ${cls}">${v}</div><div class="ks2">${s}</div></div>`;
  let h = `<div class="box"><div class="ks">${kp("Venda", mil(g.venda), "meta " + mil(g.meta))}${kp("% da meta", pc(g.pct), g.pct >= 1 ? "bateu a meta" : "faltam " + mil(g.meta - g.venda), corPct(g.pct, 1))}${kp("Margem", pc(g.margem), "lucro ÷ custo")}${kp("Sorte Dobrada", g.sorteQ.toLocaleString("pt-BR") + " un", pc(g.sorteP) + " da venda")}${kp("Garantia", mil(g.gar), pc(g.garP) + " da venda")}${kp("Pacote de serviços", mil(g.pac), pc(g.pacP) + " da venda")}</div></div>`;
  h += `<table><tr><th class="l">Regional</th><th class="c1">Meta</th><th>Venda</th><th>% da meta</th><th>Falta</th><th class="c1">Margem</th><th class="c1">Sorte (qtd)</th><th>Sorte %</th><th class="c1">Garantia</th><th>Garantia %</th><th class="c1">Pacote</th><th>Pacote %</th></tr>`;
  ord.forEach((r, i) => { const x = X.regs[r]; h += `<tr><td class="l nm">${i + 1}º · ${r}<small>${LIDER[r]}</small></td><td class="c1">${brl(x.meta)}</td><td><b>${brl(x.venda)}</b></td><td>${barra(x.pct, g.pct)}</td><td>${x.meta > x.venda ? brl(x.meta - x.venda) : "✓ bateu"}</td>
    <td class="c1">${pc(x.margem)}</td><td class="c1">${x.sorteQ.toLocaleString("pt-BR")}</td><td>${pc(x.sorteP)}</td><td class="c1">${brl(x.gar)}</td><td>${pc(x.garP)}</td><td class="c1">${brl(x.pac)}</td><td>${pc(x.pacP)}</td></tr>`; });
  h += `<tr class="tot"><td class="l">REDE</td><td class="c1">${brl(g.meta)}</td><td>${brl(g.venda)}</td><td>${pc(g.pct)}</td><td>${g.meta > g.venda ? brl(g.meta - g.venda) : "✓"}</td><td class="c1">${pc(g.margem)}</td><td class="c1">${g.sorteQ.toLocaleString("pt-BR")}</td><td>${pc(g.sorteP)}</td><td class="c1">${brl(g.gar)}</td><td>${pc(g.garP)}</td><td class="c1">${brl(g.pac)}</td><td>${pc(g.pacP)}</td></tr></table>`;
  return pagina(titulo, sub, "", h, `Regionais em ordem de % da meta. Cores da % da meta: <b class="ok">verde</b> bateu · <b class="bom">azul</b> acima da média da rede · <b class="med">amarelo</b> um pouco abaixo · <b class="mal">vermelho</b> bem abaixo. Margem pela régua do Universo (lucro ÷ custo); Sorte, Garantia e Pacote em % da venda.`);
}

// ---- 4 e 6: por loja ----
function porLoja(X, titulo, sub, comProj) {
  const g = X.geral, todas = Object.values(X.lojas).filter((l) => REGS.includes(l.reg) && (l.meta > 0 || l.venda > 0));
  [...todas].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)).forEach((l, i) => { l.rk = i + 1; });
  let h = `<table><tr><th class="l">Loja</th><th class="c1">Meta</th><th>Venda</th><th>% da meta</th>${comProj ? `<th>Meta do mês</th><th>Projeção do mês</th>` : `<th>Falta</th>`}<th class="c1">Margem</th><th class="c1">Sorte (qtd)</th><th>Sorte %</th><th class="c1">Garantia %</th><th class="c1">Pacote %</th><th class="c1">Ranking</th></tr>`;
  for (const r of REGS) {
    const ls = todas.filter((l) => l.reg === r).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)), x = X.regs[r];
    if (!ls.length) continue;
    const projR = comProj ? ls.reduce((s, l) => s + (l.proj || 0), 0) : 0, metaCR = comProj ? ls.reduce((s, l) => s + (l.metaCheia || 0), 0) : 0;
    h += `<tr class="rg"><td class="l">${r} · ${LIDER[r]}</td><td class="c1">${brl(x.meta)}</td><td>${brl(x.venda)}</td><td>${pc(x.pct)}</td>${comProj ? `<td>${brl(metaCR)}</td><td>${brl(projR)}</td>` : `<td>${x.meta > x.venda ? brl(x.meta - x.venda) : "✓"}</td>`}<td class="c1">${pc(x.margem)}</td><td class="c1">${x.sorteQ}</td><td>${pc(x.sorteP)}</td><td class="c1">${pc(x.garP)}</td><td class="c1">${pc(x.pacP)}</td><td class="c1"></td></tr>`;
    for (const l of ls) h += `<tr><td class="l nm">Loja ${String(l.num).padStart(2, "0")}<small>${esc(l.nome)}</small></td><td class="c1">${brl(l.meta)}</td><td><b>${brl(l.venda)}</b></td><td>${barra(l.pct, g.pct)}</td>
      ${comProj ? `<td>${l.metaCheia ? brl(l.metaCheia) : "—"}</td><td>${l.proj ? brl(l.proj) : "—"}</td>` : `<td>${l.meta > l.venda ? brl(l.meta - l.venda) : "✓ bateu"}</td>`}
      <td class="c1">${pc(l.margem)}</td><td class="c1">${l.sorteQ}</td><td>${pc(l.sorteP)}</td><td class="c1">${pc(l.garP)}</td><td class="c1">${pc(l.pacP)}</td><td class="c1"><span class="rk">${l.rk}º</span></td></tr>`;
  }
  h += `<tr class="tot"><td class="l">REDE</td><td class="c1">${brl(g.meta)}</td><td>${brl(g.venda)}</td><td>${pc(g.pct)}</td>${comProj ? `<td>${brl(todas.reduce((s, l) => s + (l.metaCheia || 0), 0))}</td>` : ""}<td>${comProj ? brl(todas.reduce((s, l) => s + (l.proj || 0), 0)) : g.meta > g.venda ? brl(g.meta - g.venda) : "✓"}</td><td class="c1">${pc(g.margem)}</td><td class="c1">${g.sorteQ}</td><td>${pc(g.sorteP)}</td><td class="c1">${pc(g.garP)}</td><td class="c1">${pc(g.pacP)}</td><td class="c1"></td></tr></table>`;
  return pagina(titulo, sub, "", h, `Dentro de cada regional, lojas em ordem de % da meta; <b>Ranking</b> = lugar da loja na rede toda. ${comProj ? "<b>Projeção do mês</b> = se a loja continuar no mesmo ritmo em relação à meta, quanto fecha o mês. " : ""}Cores da % da meta: verde bateu · azul acima da média da rede · amarelo um pouco abaixo · vermelho bem abaixo.`);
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
const page = await browser.newPage({ viewport: { width: 1360, height: 200 }, deviceScaleFactor: 2 });
const legendas = [];
for (const [i, [html, leg]] of paginas.entries()) {
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({ path: `${SAI}/manha-${i + 1}.png`, fullPage: true });
  legendas.push(leg); console.log(`✅ manha-${i + 1}.png`);
}
await browser.close();
fs.writeFileSync(`${SAI}/manha.json`, JSON.stringify({ legendas }));
