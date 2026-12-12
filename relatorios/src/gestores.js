// 12/12 (Michel/Gabriel): "Vendas de hoje por regional" pro grupo dos gestores — uma imagem por regional,
// com cada loja: posição na rede, Mercantil (vendido/meta/%/falta), Garantia (vendido/meta/%) e Sorte Dobrada (qtd/meta/%).
// Fonte: a coleta do painel (tela Vendas Lojas do Universo, período = hoje), lida do ramo dados-raw — sem abrir o portal.
// Uso: node src/gestores.js <raw.json> [pasta-saida]   → grava gestores-R1.png .. gestores-R4.png
import fs from "node:fs";
import { chromium } from "playwright";

const [, , ARQ = "saida/raw.json", SAI = "saida", ARQ_METAS] = process.argv;   // ARQ_METAS: raw.json só pras metas de garantia/sorte (não mudam no dia)
const raw = JSON.parse(fs.readFileSync(ARQ, "utf8"));
// 12/12 19h: aceita o dados.json do painel (publicado a cada ~1 min, ramo dados) — o raw.json (dados-raw) só sai a cada ~10 min
let R = raw.resumo?.hoje;
if (!R && raw.periodos?.hoje?.resumo?.lojas) {
  const D = raw; raw.agora = D.geradoEm;
  let mt = {};
  try { const rw = JSON.parse(fs.readFileSync(ARQ_METAS, "utf8")); if (rw.periodos?.hoje?.inicio === D.periodos.hoje.inicio)
    for (const l of rw.resumo?.hoje?.porLoja || []) mt[Number(String(l.loja).replace(/\D/g, ""))] = { g: l.garantia?.meta, s: l.sorte?.metaQtde }; } catch {}
  R = { porLoja: D.periodos.hoje.resumo.lojas.map((l) => { const i = D.lojas?.[l.cod] || {}, m = mt[Number(i.num)] || {}; return { loja: String(i.num ?? l.cod), tradeName: i.nome || "", regional: i.regional,
    mercantil: { venda: l.venda, meta: l.meta }, garantia: { valor: l.garantia, meta: l.metaGarantia ?? m.g }, sorte: { qtde: l.sorteQtd, metaQtde: l.metaSorte ?? m.s } }; }) };
  if (R.porLoja.some((l) => l.mercantil.meta > 0 && l.garantia.meta == null)) { console.log("❌ faltam as metas de garantia/sorte"); process.exit(1); }
}
if (!R?.porLoja?.length) { console.log("❌ sem dados de hoje na coleta"); process.exit(1); }
// MIN_AGORA: só monta se os números forem de depois desse horário (o das 19h tem que mostrar a venda das 19h)
if (process.env.MIN_AGORA && Date.parse(raw.agora) < Date.parse(process.env.MIN_AGORA)) { console.log("⏳ números ainda de antes do horário"); process.exit(3); }
const LIDER = { R1: "UARA", R2: "DIEGO", R3: "ALEXANDRE", R4: "ROGÉRIO" };
const agora = new Date(raw.agora || Date.now()), bahia = new Date(agora.getTime() - 3 * 3600e3);
const hhmm = `${String(bahia.getUTCHours()).padStart(2, "0")}:${String(bahia.getUTCMinutes()).padStart(2, "0")}`;
const data = `${String(bahia.getUTCDate()).padStart(2, "0")}/${String(bahia.getUTCMonth() + 1).padStart(2, "0")}`;
const idade = (Date.now() - agora.getTime()) / 60e3;
if (idade > 30) { console.log(`❌ coleta parada há ${Math.round(idade)} min — não mando número velho`); process.exit(1); }

const brl = (v) => "R$ " + Math.round(v || 0).toLocaleString("pt-BR");
const pc = (v) => ((v || 0) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const tit = (s) => String(s || "").trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(/\bD\b/g, "d'").replace(/d' /g, "d'");
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

const ind = (l) => ({
  num: Number(String(l.loja).replace(/\D/g, "")), nome: tit(l.tradeName), reg: l.regional,
  mv: l.mercantil?.venda || 0, mm: l.mercantil?.meta || 0,
  gv: l.garantia?.valor || 0, gm: l.garantia?.meta || 0,
  sq: l.sorte?.qtde || 0, sm: l.sorte?.metaQtde || 0,
});
const lojas = R.porLoja.map(ind).filter((l) => l.mm > 0);
for (const l of lojas) { l.mp = l.mm ? l.mv / l.mm : 0; l.gp = l.gm ? l.gv / l.gm : 0; l.sp = l.sm ? l.sq / l.sm : 0; }
// posição na rede: % da meta mercantil (igual a planilha de Michel)
[...lojas].sort((a, b) => b.mp - a.mp).forEach((l, i) => { l.pos = i + 1; });
const nRede = lojas.length;
const soma = (ls) => { const t = ls.reduce((s, l) => ({ mv: s.mv + l.mv, mm: s.mm + l.mm, gv: s.gv + l.gv, gm: s.gm + l.gm, sq: s.sq + l.sq, sm: s.sm + l.sm }), { mv: 0, mm: 0, gv: 0, gm: 0, sq: 0, sm: 0 });
  return { ...t, mp: t.mm ? t.mv / t.mm : 0, gp: t.gm ? t.gv / t.gm : 0, sp: t.sm ? t.sq / t.sm : 0 }; };
const rede = soma(lojas);
const regs = ["R1", "R2", "R3", "R4"].map((r) => ({ r, ls: lojas.filter((l) => l.reg === r) })).filter((x) => x.ls.length);
for (const x of regs) x.t = soma(x.ls);
[...regs].sort((a, b) => b.t.mp - a.t.mp).forEach((x, i) => { x.pos = i + 1; });

// cor: comparado com a média da rede no mesmo momento (de manhã todo mundo está baixo; o que importa é quem está atrás)
const cor = (p, ref) => (p >= 1 ? "ok" : p >= ref ? "bom" : p >= ref * 0.6 ? "med" : "mal");
const barra = (p, ref) => `<div class="pb"><div class="bar"><i class="${cor(p, ref)}" style="width:${Math.min(100, p * 100).toFixed(1)}%"></i><b style="left:${Math.min(100, ref * 100).toFixed(1)}%"></b></div><span class="${cor(p, ref)}t">${pc(p)}</span></div>`;

function html(x) {
  const ls = [...x.ls].sort((a, b) => b.mp - a.mp), t = x.t;
  const kpi = (rot, v, m, p, ref, q) => `<div class="k"><div class="kr">${rot}</div><div class="kv">${q ? `${Math.round(v)} <small>de ${Math.round(m)}</small>` : `${brl(v)} <small>de ${brl(m)}</small>`}</div>${barra(p, ref)}<div class="kref">rede: ${pc(ref)}</div></div>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0}body{font-family:"Segoe UI",Roboto,Arial,sans-serif;background:#eef2f8;color:#1c2333;width:1360px;padding:22px}
  .hd{background:#00338d;color:#fff;border-radius:16px 16px 0 0;padding:18px 24px;display:flex;justify-content:space-between;align-items:center;border-bottom:5px solid #e30613}
  .hd h1{font-size:30px;font-weight:800}.hd .s{font-size:17px;opacity:.9;margin-top:4px}.pos{background:#fff;color:#00338d;border-radius:12px;padding:8px 16px;text-align:center;font-weight:800;font-size:15px}.pos b{display:block;font-size:30px}
  .ks{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;background:#fff;padding:18px 24px}
  .k{border:1px solid #e3e8f2;border-radius:12px;padding:12px 16px}.kr{font-size:14px;font-weight:700;color:#5b6577;text-transform:uppercase;letter-spacing:.04em}.kv{font-size:23px;font-weight:800;margin:4px 0 8px}.kv small{font-size:15px;color:#5b6577;font-weight:600}.kref{font-size:13px;color:#5b6577;margin-top:4px}
  table{width:100%;border-collapse:collapse;background:#fff;font-size:17px}
  th{background:#f3f6fb;color:#3b4558;font-size:13px;text-transform:uppercase;letter-spacing:.03em;padding:10px 8px;text-align:right;border-bottom:2px solid #d9e0ec}
  th.g{text-align:center;border-left:2px solid #d9e0ec;font-size:14px;color:#00338d}th.l{text-align:left}
  td{padding:10px 7px;text-align:right;border-bottom:1px solid #edf1f7;white-space:nowrap}td.l{text-align:left}td.c1{border-left:2px solid #d9e0ec}
  tr:nth-child(even) td{background:#fafbfe}.nm{font-weight:700}.nm small{display:block;font-size:13px;color:#6b7486;font-weight:600}
  .ps{display:inline-block;min-width:44px;text-align:center;border-radius:8px;padding:3px 6px;font-weight:800;background:#eef2f8;color:#00338d}
  .pb{display:flex;align-items:center;gap:8px;justify-content:flex-end}.bar{position:relative;width:64px;height:9px;background:#e7ecf4;border-radius:5px}.bar i{position:absolute;left:0;top:0;bottom:0;border-radius:5px}.bar b{position:absolute;top:-4px;bottom:-4px;width:2px;background:#1c2333;opacity:.55}
  .k .pb{justify-content:flex-start}.k .bar{width:100%;max-width:230px}
  i.ok{background:#1e9e57}i.bom{background:#2f80ed}i.med{background:#f2a516}i.mal{background:#e03131}
  .okt{color:#1e9e57;font-weight:800}.bomt{color:#2563c9;font-weight:800}.medt{color:#c47f00;font-weight:800}.malt{color:#d32020;font-weight:800}
  .pb span{min-width:62px;text-align:right}
  .fal{color:#5b6577}tr.tot td{background:#00338d!important;color:#fff;font-weight:800;border:0}tr.tot td span{color:#fff!important}
  .rod{background:#fff;border-radius:0 0 16px 16px;padding:12px 24px;font-size:14px;color:#5b6577;display:flex;gap:18px;flex-wrap:wrap}
  .lg i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
  </style></head><body>
  <div class="hd"><div><h1>${x.r} · ${LIDER[x.r] || ""} — vendas de hoje</h1><div class="s">${data} às ${hhmm} · dados do Universo (Vendas Lojas)</div></div>
   <div class="pos">Regional<b>${x.pos}º</b>de ${regs.length}</div></div>
  <div class="ks">${kpi("Mercantil", t.mv, t.mm, t.mp, rede.mp)}${kpi("Garantia", t.gv, t.gm, t.gp, rede.gp)}${kpi("Sorte Dobrada (qtd)", t.sq, t.sm, t.sp, rede.sp, 1)}</div>
  <table><tr><th class="l" rowspan="2">Posição<br>na rede</th><th class="l" rowspan="2">Loja</th><th class="g" colspan="4">Mercantil</th><th class="g" colspan="3">Garantia</th><th class="g" colspan="3">Sorte Dobrada</th></tr>
  <tr><th class="c1">Vendido</th><th>Meta</th><th>%</th><th>Falta</th><th class="c1">Vendido</th><th>Meta</th><th>%</th><th class="c1">Qtd</th><th>Meta</th><th>%</th></tr>
  ${ls.map((l) => `<tr><td class="l"><span class="ps">${l.pos}º</span></td><td class="l nm">Loja ${String(l.num).padStart(2, "0")}<small>${esc(l.nome)}</small></td>
   <td class="c1">${brl(l.mv)}</td><td>${brl(l.mm)}</td><td>${barra(l.mp, rede.mp)}</td><td class="fal">${l.mm > l.mv ? brl(l.mm - l.mv) : "✓ bateu"}</td>
   <td class="c1">${brl(l.gv)}</td><td>${brl(l.gm)}</td><td>${barra(l.gp, rede.gp)}</td>
   <td class="c1">${l.sq}</td><td>${Math.round(l.sm)}</td><td>${barra(l.sp, rede.sp)}</td></tr>`).join("")}
  <tr class="tot"><td class="l" colspan="2">TOTAL ${x.r}</td><td class="c1">${brl(t.mv)}</td><td>${brl(t.mm)}</td><td><span>${pc(t.mp)}</span></td><td>${t.mm > t.mv ? brl(t.mm - t.mv) : "✓"}</td>
   <td class="c1">${brl(t.gv)}</td><td>${brl(t.gm)}</td><td><span>${pc(t.gp)}</span></td><td class="c1">${t.sq}</td><td>${Math.round(t.sm)}</td><td><span>${pc(t.sp)}</span></td></tr></table>
  <div class="rod"><span>Posição = lugar da loja entre as ${nRede} lojas da rede pela % da meta mercantil de hoje.</span>
   <span class="lg"><i style="background:#1e9e57"></i>bateu a meta</span><span class="lg"><i style="background:#2f80ed"></i>acima da média da rede</span><span class="lg"><i style="background:#f2a516"></i>um pouco abaixo</span><span class="lg"><i style="background:#e03131"></i>bem abaixo</span><span>· risquinho na barra = média da rede agora</span></div>
  </body></html>`;
}

fs.mkdirSync(SAI, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHROME_CANAL || "chrome" });
const page = await browser.newPage({ viewport: { width: 1360, height: 800 }, deviceScaleFactor: 2 });
for (const x of regs) {
  await page.setContent(html(x), { waitUntil: "load" });
  await page.screenshot({ path: `${SAI}/gestores-${x.r}.png`, fullPage: true });
  console.log(`✅ gestores-${x.r}.png (${x.ls.length} lojas)`);
}
await browser.close();
fs.writeFileSync(`${SAI}/gestores.json`, JSON.stringify({ data, hhmm, regs: regs.map((x) => ({ r: x.r, pos: x.pos, mp: x.t.mp })) }));
