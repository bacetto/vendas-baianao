// 10/12 (Gabriel): Vendas por Categoria "o mais perto do ao vivo possível".
// Roda dentro da coleta do painel (a cada ~2 min), SEM consulta extra ao portal além da quinzena: usa o saida/raw.json.
//   categorias: a quinzena atual até agora (mesma conta do categorias/coletar.mjs, tela Vendas Lojas do Universo)
//   produtos:   o mês atual até agora e o dia de hoje (mesma conta do categorias/produtos.mjs, Análise Dinâmica de Produto)
// Grava em <dir>: vivo.enc (completo, chave dos dados) e vivo-R#.enc (só o regional, senha do regional).
import fs from "fs";
import { REGS, senhaRegional, cifra } from "./por-regional.mjs";
const [, , fr, dir] = process.argv, chave = process.env.SENHA, cache = "saida/vivo-pub", marca = `${cache}/.em`;
if (!chave) throw new Error("Falta SENHA");
const novo = !(fs.existsSync(marca) && Date.now() - Number(fs.readFileSync(marca, "utf8")) < 110e3);
if (novo) try { gerar(); } catch (e) { console.log("⚠️ vendas ao vivo:", String(e.message).slice(0, 100)); }
// 22/12: crediário ao vivo num arquivo pequeno (a página abre rápido, até no celular)
if (fs.existsSync("saida/crediario.json")) try { cifra(JSON.parse(fs.readFileSync("saida/crediario.json", "utf8")), chave, `${dir}/crediario.enc`); } catch (e) { console.log("⚠️ crediário não publicado:", String(e.message).slice(0, 80)); }
if (fs.existsSync("saida/crediario-dias.json")) try {   // só recifra quando entrou dia novo
  const j = "saida/crediario-dias.json", e = "saida/crediario-dias.enc";
  if (!fs.existsSync(e) || fs.statSync(e).mtimeMs < fs.statSync(j).mtimeMs) cifra(JSON.parse(fs.readFileSync(j, "utf8")), chave, e);
  fs.copyFileSync(e, `${dir}/crediario-dias.enc`);
} catch (e) { console.log("⚠️ crediário por dia não publicado:", String(e.message).slice(0, 80)); }
if (fs.existsSync(cache)) for (const a of fs.readdirSync(cache)) if (a.endsWith(".enc")) fs.copyFileSync(`${cache}/${a}`, `${dir}/${a}`);

function gerar() {
  const raw = JSON.parse(fs.readFileSync(fr, "utf8"));
  const hoje = raw.periodos?.hoje?.inicio || new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), mesAt = hoje.slice(0, 7);
  const limpa = (x) => String(x ?? "").replace(/\s+/g, " ").trim(), r2 = (x) => Math.round(x * 100) / 100;
  const numDaLoja = (t0) => { const t = limpa(t0); if (/^001\d{4}$/.test(t)) return t; const m = t.match(/(\d+)/); return m ? `001${m[1].padStart(4, "0")}` : t; };
  const lojas = {};
  for (const f of raw.filiais || []) { const c = limpa(f.codigoProtheus); if (/^001\d{4}$/.test(c)) lojas[c] = { num: Number(c.slice(3)), nome: limpa(f.tradeName) || limpa(f.name), regional: limpa(f.regional) || "Sem regional" }; }

  // ---- categorias: quinzena atual até agora ----
  const q = Number(hoje.slice(8, 10)) >= 16 ? (raw.resumo?.quinz?.fim === hoje ? raw.resumo.quinz : null) : { ini: `${mesAt}-01`, fim: hoje, r: raw.resumo?.mes };
  let parte = null, nomes = {};
  if (q?.r?.porLoja?.length) {
    const reg = {};
    for (const l of q.r.porLoja) {
      const k = /^R[1-4]$/.test(l.regional) ? l.regional : "outros", o = (reg[k] ||= { total: 0, cat: {} });
      o.total += l.mercantil?.venda || 0;
      for (const c of l.porCategoria || []) if (/^\d+$/.test(c.codigo)) o.cat[c.codigo] = (o.cat[c.codigo] || 0) + (c.venda || 0);
    }
    for (const c of q.r.categorias || []) if (/^\d+$/.test(c.codigo)) nomes[c.codigo] = c.descricao;
    parte = { ini: q.ini, fim: q.fim, mes: mesAt, total: q.r.geral?.mercantil?.venda || 0, reg, lojas: q.r.porLoja.length, lido: raw.agora || new Date().toISOString() };
  }

  // ---- produtos: mês atual até agora + dia de hoje ----
  const linhas = (raw.dados?.atual || []).filter((l) => String(l.data).slice(0, 7) === mesAt && String(l.data).slice(0, 10) <= hoje);
  const grupos = {}, subs = {}, prod = {}, gl = {}, dCat = {}, dP = {}, dGl = {};
  for (const l of linhas) {
    const gr = limpa(l.grupo), gc = (gr.match(/^(\d+)\s*-/) || [])[1] || gr || "??"; grupos[gc] = gr.replace(/^\d+\s*-\s*/, "");
    const lj = numDaLoja(l.loja), v = Number(l.valorTotal) || 0, qq = l.tipo === "DEVOLUCAO" ? -Math.abs(Number(l.quantidade) || 0) : Number(l.quantidade) || 0;
    const [pc, ...pn] = limpa(l.produto).split(" - "), k = `${gc}|${pc}`; if (limpa(l.subgrupo)) subs[pc] = limpa(l.subgrupo);
    const p = (prod[k] ||= { g: gc, c: pc, n: pn.join(" - ") || pc, m: limpa(l.marca), l: {} }), x = (p.l[lj] ||= [0, 0]); x[0] += v; x[1] += qq;
    (gl[gc] ||= {})[lj] = (gl[gc][lj] || 0) + v;
    if (String(l.data).slice(0, 10) === hoje) {
      dCat[k] ||= [gc, pc, pn.join(" - ") || pc, limpa(l.marca)];
      const y = ((dP[k] ||= {})[lj] ||= [0, 0]); y[0] += v; y[1] += qq;
      (dGl[gc] ||= {})[lj] = (dGl[gc][lj] || 0) + v;
    }
  }
  const montar = (ok) => {
    const prods = Object.values(prod).map((p) => [p.g, p.c, p.n, p.m, Object.fromEntries(Object.entries(p.l).filter(([lj, [v, qq]]) => ok(lj) && (Math.abs(v) >= 0.01 || qq)).map(([lj, [v, qq]]) => [lj, [r2(v), qq]]))])
      .filter((p) => Object.values(p[4]).reduce((s, [v]) => s + v, 0) > 0);
    const glO = Object.fromEntries(Object.entries(gl).map(([g, o]) => [g, Object.fromEntries(Object.entries(o).filter(([lj]) => ok(lj)).map(([lj, v]) => [lj, r2(v)]))]));
    const p = Object.fromEntries(Object.entries(dP).map(([k, ls]) => [k, Object.fromEntries(Object.entries(ls).filter(([lj]) => ok(lj)).map(([lj, [v, qq]]) => [lj, [r2(v), qq]]))]).filter(([, ls]) => Object.values(ls).reduce((a, [v]) => a + v, 0) > 0));
    const dg = Object.fromEntries(Object.entries(dGl).map(([g, o]) => [g, Object.fromEntries(Object.entries(o).filter(([lj]) => ok(lj)).map(([lj, v]) => [lj, r2(v)]))]));
    return { mes: mesAt, M: { lido: raw.agora, ate: hoje, prods, gl: glO, fonte: "vivo" }, dia: { d: hoje, p, gl: dg }, cat: Object.fromEntries(Object.keys(p).map((k) => [k, dCat[k]])) };
  };
  const temProd = linhas.length > 0;
  const em = raw.agora || new Date().toISOString();
  fs.rmSync(cache, { recursive: true, force: true }); fs.mkdirSync(cache, { recursive: true });
  cifra({ em, ate: hoje, parte, nomes, prod: temProd ? montar(() => true) : null, grupos, subs }, chave, `${cache}/vivo.enc`);

  // regionais: só as lojas do regional; "rede" = totais da rede (lojas em funcionamento = venderam no mês anterior), sem loja nenhuma
  const ativas = new Set();
  for (const l of raw.dados?.anterior || []) if ((Number(l.valorTotal) || 0) > 0) ativas.add(numDaLoja(l.loja));
  const ativasOk = ativas.size ? (lj) => ativas.has(lj) : () => true;
  const rede = (() => {
    const cat = {}; let venda = 0; const prods = [];
    for (const [g, o] of Object.entries(gl)) for (const [lj, v] of Object.entries(o)) if (ativasOk(lj)) { venda += v; cat[g] = (cat[g] || 0) + v; }
    for (const p of Object.values(prod)) { let qq = 0, v = 0; for (const [lj, [vv, q2]] of Object.entries(p.l)) if (ativasOk(lj)) { v += vv; qq += q2; } if (v > 0 || qq > 0) prods.push([p.g, p.c, p.n, p.m, r2(qq), r2(v)]); }
    return { venda: r2(venda), cat, prods };
  })();
  for (const r of REGS) {
    const ok = (lj) => lojas[lj]?.regional === r;
    if (!Object.keys(lojas).some(ok)) { console.log(`⚠️ ${r}: sem lojas na base, vendas ao vivo do regional não publicadas`); continue; }
    const pr = parte ? { ...parte, reg: parte.reg[r] ? { [r]: parte.reg[r] } : {} } : null;
    const pp = temProd ? montar(ok) : null; if (pp) pp.rede = rede;
    cifra({ em, ate: hoje, parte: pr, nomes, prod: pp, grupos, subs }, senhaRegional(chave, r), `${cache}/vivo-${r}.enc`);
  }
  fs.writeFileSync(marca, String(Date.now()));
  console.log(`✅ vendas ao vivo: ${parte ? "categorias " + parte.ini + "→" + parte.fim : "categorias sem quinzena"} · ${linhas.length} linhas do mês`);
}
