// Transforma as respostas cruas da API do Universo Baianão no JSON do painel.
// Só sai número agregado: nada de CPF, nome de cliente ou pedido individual.
function agregarPainel(raw) {
  const LIDER = { R1: "UARA", R2: "DIEGO", R3: "ALEXANDRE", R4: "ROGERIO" };
  const r2 = (x) => Math.round((x || 0) * 100) / 100;
  const limpa = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const dia = (iso) => Number(iso.slice(8, 10));

  // ---- lojas (filiais) ----
  const lojas = {};
  for (const f of raw.filiais || []) {
    const cod = limpa(f.codigoProtheus);
    if (!/^001\d{4}$/.test(cod)) continue;
    const num = Number(cod.slice(3));
    lojas[cod] = { num, nome: limpa(f.tradeName) || limpa(f.name), regional: limpa(f.regional) || "Sem regional" };
  }
  const garanteLoja = (cod, reg) => {
    cod = limpa(cod);
    if (!lojas[cod]) lojas[cod] = { num: Number(cod.slice(3)) || 0, nome: "", regional: reg || "Sem regional" };
    if (reg && reg !== "Sem regional" && lojas[cod].regional === "Sem regional") lojas[cod].regional = reg;
    return cod;
  };
  const numDaLoja = (txt) => { const t = limpa(txt); if (/^001\d{4}$/.test(t)) return t; const m = t.match(/(\d+)/); return m ? `001${m[1].padStart(4, "0")}` : t; };

  // ---- resumo (meta, venda, margem) ----
  const ind = (o) => ({
    venda: r2(o.mercantil?.venda), meta: r2(o.mercantil?.meta), pct: o.mercantil?.percentualAtingimento || 0,
    lucro: r2(o.margem?.lucro), margem: o.margem?.percentual || 0,
    sorteQtd: o.sorte?.qtde || 0, sorteValor: r2(o.sorte?.valor),
    garantia: r2(o.garantia?.valor), pacote: r2(o.pacoteServicos?.valor),
    metaGarantia: r2(o.garantia?.meta), metaSorte: o.sorte?.metaQtde || 0,   // 12/12: relatório dos gestores
  });
  const resumo = (res) => {
    if (!res?.geral) return null;
    const cats = Object.fromEntries((res.categorias || []).map((c) => [c.codigo, limpa(c.descricao)]));
    const porCat = {};
    for (const l of res.porLoja || []) for (const c of l.porCategoria || []) {
      const k = cats[c.codigo] || c.codigo;
      porCat[k] ??= { nome: k, venda: 0, meta: 0 };
      porCat[k].venda += c.venda || 0; porCat[k].meta += c.meta || 0;
    }
    return {
      geral: ind(res.geral),
      regionais: (res.porRegional || []).filter((r) => /^R[1-9]$/.test(r.regional))
        .map((r) => ({ reg: r.regional, lider: LIDER[r.regional] || "", ...ind(r) })),
      // 10/12: venda e meta de cada categoria por loja (página "Lojas com menores vendas": categoria mais fraca/forte)
      lojas: (res.porLoja || []).map((l) => ({ cod: garanteLoja(l.filial || l.loja, limpa(l.regional)), ...ind(l),
        cat: Object.fromEntries((l.porCategoria || []).filter((c) => c.venda || c.meta).map((c) => [cats[c.codigo] || c.codigo, [r2(c.venda), r2(c.meta)]])) })),
      categorias: Object.values(porCat).map((c) => ({ ...c, venda: r2(c.venda), meta: r2(c.meta) })).filter((c) => c.venda || c.meta).sort((a, b) => b.venda - a.venda),
    };
  };

  // ---- itens (loja x vendedor x produto) ----
  function itens(linhas, ini, fim) {
    const sel = (linhas || []).filter((l) => l.data >= ini && l.data <= fim);
    const vend = {}, prod = {}, grupos = {}, marcas = {}, pedidos = new Set(), pedLoja = {};
    let bruto = 0, devol = 0;
    for (const l of sel) {
      const cod = garanteLoja(numDaLoja(l.loja));
      const v = l.valorTotal || 0, q = l.quantidade || 0;
      if (l.tipo === "DEVOLUCAO") devol += v; else bruto += v;
      if (l.tipo !== "DEVOLUCAO") { const p = `${cod}|${l.pedido}`; if (!pedidos.has(p)) { pedidos.add(p); pedLoja[cod] = (pedLoja[cod] || 0) + 1; } }
      const [vc, ...vn] = limpa(l.vendedor).split(" - ");
      const kv = `${vc}|${cod}`;
      vend[kv] ??= { cod: vc, nome: vn.join(" - ") || vc, loja: cod, venda: 0, pedidos: new Set(), itens: 0, devol: 0 };
      vend[kv].venda += v; if (l.tipo === "DEVOLUCAO") vend[kv].devol += v; else { vend[kv].pedidos.add(l.pedido); vend[kv].itens += q; }
      const [pc, ...pn] = limpa(l.produto).split(" - ");
      const kp = `${pc}|${cod}`;
      prod[kp] ??= { cod: pc, nome: pn.join(" - ") || pc, grupo: limpa(l.grupo).replace(/^\d+ - /, ""), marca: limpa(l.marca), loja: cod, qtd: 0, valor: 0 };
      prod[kp].qtd += q; prod[kp].valor += v;
      const g = limpa(l.grupo).replace(/^\d+ - /, "") || "Outros";
      grupos[g] = (grupos[g] || 0) + v;
      const m = limpa(l.marca) || "Sem marca";
      marcas[m] = (marcas[m] || 0) + v;
    }
    return {
      bruto: r2(bruto), devolucoes: r2(devol), liquido: r2(bruto + devol), pedidos: pedidos.size, pedidosPorLoja: pedLoja,
      vendedores: Object.values(vend).map((x) => ({ ...x, venda: r2(x.venda), devol: r2(x.devol), pedidos: x.pedidos.size })).filter((x) => x.venda || x.devol).sort((a, b) => b.venda - a.venda),
      produtos: Object.values(prod).map((x) => ({ ...x, valor: r2(x.valor) })).filter((x) => x.valor || x.qtd).sort((a, b) => b.valor - a.valor),
      grupos: Object.entries(grupos).map(([nome, valor]) => ({ nome, valor: r2(valor) })).sort((a, b) => b.valor - a.valor),
      marcas: Object.entries(marcas).map(([nome, valor]) => ({ nome, valor: r2(valor) })).sort((a, b) => b.valor - a.valor),
    };
  }

  // venda líquida por dia (para o gráfico acumulado)
  const porDia = (linhas, nDias) => {
    const a = Array(nDias).fill(0);
    for (const l of linhas || []) { const d = dia(l.data); if (d >= 1 && d <= nDias) a[d - 1] += l.valorTotal || 0; }
    return a.map(r2);
  };

  const p = raw.periodos;
  const periodo = (k, linhas) => ({ ...p[k], resumo: resumo(raw.resumo[k]), ...itens(linhas, p[k].inicio, p[k].fim) });
  const out = {
    geradoEm: raw.agora,
    lojas,
    periodos: {
      hoje: periodo("hoje", raw.dados.atual),
      ontem: periodo("ontem", p.ontem.inicio.slice(0, 7) === p.hoje.inicio.slice(0, 7) ? raw.dados.atual : raw.dados.anterior),
      mes: periodo("mes", raw.dados.atual),
      mesAnt: periodo("mesAnt", raw.dados.anterior),
      // mês até ontem (dias fechados): as análises do mês não contam o dia em andamento
      ...(p.mesAteOntem ? { mesAteOntem: { label: p.mes.label, ...p.mesAteOntem, resumo: resumo(raw.resumo.mesAteOntem), ...itens(raw.dados.atual, p.mesAteOntem.inicio, p.mesAteOntem.fim) } } : {}),
    },
    comparativos: p.mesAntParcial ? (() => {
      const a = itens(raw.dados.atual, p.mesAteOntem.inicio, p.mesAteOntem.fim);
      const b = itens(raw.dados.anterior, p.mesAntParcial.inicio, p.mesAntParcial.fim);
      const ra = resumo(raw.resumo.mesAteOntem), rb = resumo(raw.resumo.mesAntParcial);
      const lojasDe = (r) => Object.fromEntries((r?.lojas || []).map((l) => [l.cod, l.venda]));
      return {
        ateDia: Number(p.mesAntParcial.fim.slice(8)),
        atual: { ...(ra?.geral || {}), pedidos: a.pedidos },
        anterior: { ...(rb?.geral || {}), pedidos: b.pedidos },
        lojasAtual: lojasDe(ra), lojasAnterior: lojasDe(rb),
        // 09/12 (Gabriel): tudo em tempo real -> mês passado do dia 1 até o MESMO DIA DE HOJE, pra comparar com o mês até agora
        ...(raw.resumo.mesAntAteHoje ? (() => { const rh = resumo(raw.resumo.mesAntAteHoje); return { ateDiaHoje: Number(p.mesAntAteHoje.fim.slice(8)), anteriorAteHoje: { ...(rh?.geral || {}) }, lojasAnteriorAteHoje: lojasDe(rh) }; })() : {}),
      };
    })() : null,
    diario: { atual: porDia(raw.dados.atual, raw.diasMesAtual), anterior: porDia(raw.dados.anterior, raw.diasMesAnterior) },
    // 03/12: leads de hoje, ontem, mês (até hoje), mês até ontem e mês passado
    leads: Object.fromEntries(["hoje", "ontem", "mes", "mesAteOntem", "mesAnt"].map((k) => [k, raw.leads?.[k] ? { ...raw.leads[k].cards, porLoja: (raw.leads[k].resumoPorLoja || []).map((l) => ({ nome: limpa(l.nome), num: Number(l.extra) || 0, regional: l.regional, contatos: l.contatos, convertidos: l.convertidos, valor: l.valor, taxa: l.taxaConversao })) } : null])),
  };
  // meta acumulada dia a dia (linha da meta no gráfico)
  const metaG = (m) => (typeof m === "number" ? m : m?.g || 0);
  if (Array.isArray(raw.metasDia)) { let acc = 0; out.diario.metaAtual = raw.metasDia.map((m) => r2(acc += metaG(m))); }
  // dia a dia por regional (venda deste mês, do mês passado e meta acumulada)
  {
    const pr = {};
    const soma = (linhas, n, campo) => { for (const l of linhas || []) { const cod = garanteLoja(numDaLoja(l.loja)); const reg = lojas[cod]?.regional; const d = dia(l.data); if (!/^R[1-9]$/.test(reg || "") || d < 1 || d > n) continue;
      pr[reg] ??= { lider: LIDER[reg] || "", atual: Array(raw.diasMesAtual).fill(0), anterior: Array(raw.diasMesAnterior).fill(0) }; pr[reg][campo][d - 1] += l.valorTotal || 0; } };
    soma(raw.dados.atual, raw.diasMesAtual, "atual"); soma(raw.dados.anterior, raw.diasMesAnterior, "anterior");
    for (const reg in pr) {
      pr[reg].atual = pr[reg].atual.map(r2); pr[reg].anterior = pr[reg].anterior.map(r2);
      if (Array.isArray(raw.metasDia) && raw.metasDia.some((m) => m && typeof m === "object")) { let acc = 0; pr[reg].meta = raw.metasDia.map((m) => r2(acc += (m?.r?.[reg] || 0))); }
    }
    out.diario.porRegional = pr;
  }
  // aba Regionais: mês até agora x mês passado até o mesmo dia x meta
  {
    const rm = resumo(raw.resumo.mes), rah = resumo(raw.resumo.mesAntAteHoje), ra = resumo(raw.resumo.mesAnt), rc = resumo(raw.resumo.mesCheio);
    const de = (r, reg) => (reg ? r?.regionais.find((x) => x.reg === reg) : r?.geral) || {};
    const linha = (reg) => ({
      reg: reg || "Rede", lider: reg ? LIDER[reg] || "" : "",
      venda: de(rm, reg).venda || 0, metaAteHoje: de(rm, reg).meta || 0,
      anteriorMesmoPeriodo: de(rah, reg).venda || 0, anteriorFechado: de(ra, reg).venda || 0,
      metaMes: de(rc, reg).meta || 0,
    });
    out.regionaisComparativo = {
      ateDia: Number(p.hoje.fim.slice(8)), diaAnterior: Number(p.mesAntAteHoje.fim.slice(8)),
      rede: linha(null), regionais: (rm?.regionais || []).map((r) => linha(r.reg)),
    };
  }
  // 03/12 (Gabriel): aba Devoluções — cada devolução dos 2 meses lidos (sem cliente), com a venda de origem e uma
  // classificação de "quando/como" ela aconteceu, + a venda bruta de cada dia (por loja/vendedor/produto/categoria) pra calcular o %.
  {
    const todas = [...(raw.dados.anterior || []), ...(raw.dados.atual || [])];
    const dt = (x) => String(x || "").slice(0, 10), ms = (d) => Date.parse(d + "T12:00:00Z"), difDias = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
    const dic = { v: [], p: [], g: [], sg: [], mc: [], ls: [] }, ix = {};
    const id = (k, s) => { s = limpa(s) || "—"; const m = (ix[k] ||= new Map()); if (!m.has(s)) { m.set(s, dic[k].length); dic[k].push(s); } return m.get(s); };
    const vendaPed = {}, cliVendas = {}, devPed = {};
    for (const l of todas) {
      const cod = garanteLoja(numDaLoja(l.loja)), k = `${cod}|${l.pedido}`, d = dt(l.data), v = l.valorTotal || 0;
      if (l.tipo === "DEVOLUCAO") { devPed[k] = (devPed[k] || 0) - v; continue; }
      const x = (vendaPed[k] ||= { ini: d, bruto: 0 }); if (d < x.ini) x.ini = d; x.bruto += v;
      if (l.cli) (cliVendas[l.cli] ||= []).push([d, k]);
    }
    const L = [], usaV = new Set(), usaP = new Set();
    // 09/12 (Gabriel): trocas confirmadas pela loja (painel/trocas-manuais.json, "loja|pedido") contam como troca
    let manuais = {}; try { manuais = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "trocas-manuais.json"), "utf8")); } catch (e) {}
    for (const l of todas) {
      if (l.tipo !== "DEVOLUCAO") continue;
      const cod = garanteLoja(numDaLoja(l.loja)), k = `${cod}|${l.pedido}`, d = dt(l.data), vp = vendaPed[k];
      const dias = vp ? Math.max(0, difDias(vp.ini, d)) : -1;
      // 09/12 (Gabriel): troca = o mesmo cliente abriu pedido novo NO MESMO DIA da devolução (ou a loja confirmou a troca).
      // Não fez pedido no mesmo dia: é venda perdida.
      const refeito = !!(manuais[k] || (l.cli && vp && (cliVendas[l.cli] || []).some(([dv, k2]) => k2 !== k && vendaPed[k2].ini > vp.ini && dv === d)));
      const classe = refeito ? "R" : dias < 0 ? "N" : dias === 0 ? "0" : dias <= 7 ? "7" : dias <= 30 ? "30" : "M";
      const parcial = vp && devPed[k] < vp.bruto * 0.9 ? 1 : 0;
      const vi = id("v", l.vendedor), pi = id("p", l.produto); usaV.add(vi); usaP.add(pi);
      L.push([d, cod, vi, pi, id("g", String(l.grupo || "").replace(/^\d+ - /, "")), id("sg", l.subgrupo), id("mc", l.marca), id("ls", l.localSaida),
        Math.abs(l.quantidade || 0), r2(-(l.valorTotal || 0)), String(l.pedido ?? ""), dias, classe, parcial, vp ? vp.ini : ""]);
    }
    // venda bruta por dia: loja, categoria por loja, subcategoria (rede), vendedor e produto (rede; só quem teve devolução)
    const B = {};
    for (const l of todas) {
      if (l.tipo === "DEVOLUCAO") continue;
      const d = dt(l.data), cod = garanteLoja(numDaLoja(l.loja)), v = l.valorTotal || 0, b = (B[d] ||= { l: {}, g: {}, sg: {}, v: {}, p: {} });
      b.l[cod] = r2((b.l[cod] || 0) + v);
      const gi = id("g", String(l.grupo || "").replace(/^\d+ - /, "")), si = id("sg", l.subgrupo);
      const gl = (b.g[cod] ||= {}); gl[gi] = r2((gl[gi] || 0) + v); b.sg[si] = r2((b.sg[si] || 0) + v);
      const vi = ix.v?.get(limpa(l.vendedor) || "—"); if (vi != null && usaV.has(vi)) b.v[vi] = r2((b.v[vi] || 0) + v);
      const pi = ix.p?.get(limpa(l.produto) || "—"); if (pi != null && usaP.has(pi)) { const y = (b.p[pi] ||= [0, 0]); y[0] += Math.abs(l.quantidade || 0); y[1] = r2(y[1] + v); }
    }
    out.devol = { completo: todas.some((l) => "cli" in l), dic, L: L.sort((a, b) => (a[0] < b[0] ? 1 : -1)), B };
  }
  // 03/12 (Gabriel): período personalizado — por dia: vendedor×loja e produto×loja (das linhas) + resumo do portal (meta, lucro…)
  {
    const V = new Map(), PR = new Map(), id = (m, k, info) => { if (!m.has(k)) m.set(k, [m.size, info]); return m.get(k)[0]; };
    const d = {};
    for (const l of [...(raw.dados.anterior || []), ...(raw.dados.atual || [])]) {
      const dia = String(l.data).slice(0, 10), cod = garanteLoja(numDaLoja(l.loja)), v = l.valorTotal || 0, q = l.quantidade || 0, dev = l.tipo === "DEVOLUCAO";
      const o = (d[dia] ||= { v: {}, p: {}, ped: {} });
      const vi = id(V, limpa(l.vendedor), limpa(l.vendedor)), kv = vi + "|" + cod, y = (o.v[kv] ||= [0, 0, new Set(), 0]);
      y[0] += v; if (dev) y[1] += v; else { y[2].add(l.pedido); y[3] += q; (o.ped[cod] ||= new Set()).add(l.pedido); }
      const pi = id(PR, limpa(l.produto), [limpa(l.produto), limpa(l.grupo).replace(/^\d+ - /, ""), limpa(l.marca)]), kp = pi + "|" + cod, z = (o.p[kp] ||= [0, 0]);
      z[0] += q; z[1] += v;
    }
    const dd = {};
    for (const [dia, o] of Object.entries(d)) dd[dia] = {
      v: Object.entries(o.v).map(([k, y]) => { const [vi, c] = k.split("|"); return [+vi, c, r2(y[0]), r2(y[1]), y[2].size, y[3]]; }),
      p: Object.entries(o.p).map(([k, z]) => { const [pi, c] = k.split("|"); return [+pi, c, z[0], r2(z[1])]; }),
      ped: Object.fromEntries(Object.entries(o.ped).map(([c, s]) => [c, s.size])),
    };
    // meses antigos (histórico): linhas já resumidas por dia
    const H = raw.__hist || {};
    for (const [dia, o] of Object.entries(H.linhas || {})) {
      if (dd[dia] || dia >= p.mesAnt.inicio) continue;
      dd[dia] = { v: o.v.map(([vs, c, v, dv, ped, it]) => [id(V, vs, vs), c, v, dv, ped, it]), p: o.p.map(([ps, g, m, c, q, v]) => [id(PR, ps, [ps, g, m]), c, q, v]), ped: o.ped };
    }
    const rd = {};
    for (const [dia, r] of Object.entries(H.resumo || {})) if (r && dia < p.mesAnt.inicio) rd[dia] = r;
    for (const [dia, r] of Object.entries(raw.resumoDias || {})) { const x = resumo(r); if (x) rd[dia] = x; }
    if (raw.resumo?.hoje) { const x = resumo(raw.resumo.hoje); if (x) rd[p.hoje.inicio] = x; }
    // leads por dia (o de hoje vem da leitura ao vivo)
    const ld = { ...(H.leads || {}), ...(raw.leadsDias || {}) };
    if (raw.leads?.hoje) ld[p.hoje.inicio] = { c: raw.leads.hoje.cards || {}, l: (raw.leads.hoje.resumoPorLoja || []).map((x) => ({ num: Number(x.extra) || 0, regional: x.regional, contatos: x.contatos || 0, convertidos: x.convertidos || 0, valor: x.valor || 0 })) };
    const todos = [...Object.keys(dd), ...Object.keys(rd)].sort();
    out.diasDet = { v: [...V.values()].map((x) => x[1]), p: [...PR.values()].map((x) => x[1]), d: dd, r: rd, l: ld, ini: todos[0] || p.mesAnt.inicio, fim: p.hoje.inicio };
  }
  // só as lojas que aparecem em algum período
  const usadas = new Set();
  for (const x of Object.values(out.periodos)) { for (const l of x.resumo?.lojas || []) if (l.venda || l.meta) usadas.add(l.cod); for (const v of x.vendedores) usadas.add(v.loja); }
  for (const l of out.devol?.L || []) usadas.add(l[1]);
  for (const c of Object.keys(lojas)) if (!usadas.has(c)) delete lojas[c];
  // pedidos/ticket por período
  for (const k in out.periodos) {
    const x = out.periodos[k];
    x.ticket = x.pedidos ? r2(x.bruto / x.pedidos) : 0;
  }
  return out;
}

// ---- 03/12: período personalizado — formatos guardados no histórico (meses antes do mês passado) ----
const _limpa = (s) => String(s ?? "").replace(/\s+/g, " ").trim(), _r2 = (x) => Math.round((x || 0) * 100) / 100;
const _numLoja = (txt) => { const t = _limpa(txt); if (/^001\d{4}$/.test(t)) return t; const m = t.match(/(\d+)/); return m ? `001${m[1].padStart(4, "0")}` : t; };
const _LIDER = { R1: "UARA", R2: "DIEGO", R3: "ALEXANDRE", R4: "ROGERIO" };
function resumoSlim(res) {
  if (!res?.geral) return null;
  const ind = (o) => ({ venda: _r2(o.mercantil?.venda), meta: _r2(o.mercantil?.meta), pct: o.mercantil?.percentualAtingimento || 0, lucro: _r2(o.margem?.lucro), margem: o.margem?.percentual || 0,
    sorteQtd: o.sorte?.qtde || 0, sorteValor: _r2(o.sorte?.valor), garantia: _r2(o.garantia?.valor), pacote: _r2(o.pacoteServicos?.valor), metaGarantia: _r2(o.garantia?.meta), metaSorte: o.sorte?.metaQtde || 0 });
  const cats = Object.fromEntries((res.categorias || []).map((c) => [c.codigo, _limpa(c.descricao)])), porCat = {};
  for (const l of res.porLoja || []) for (const c of l.porCategoria || []) { const k = cats[c.codigo] || c.codigo; porCat[k] ??= { nome: k, venda: 0, meta: 0 }; porCat[k].venda += c.venda || 0; porCat[k].meta += c.meta || 0; }
  return { geral: ind(res.geral), regionais: (res.porRegional || []).filter((r) => /^R[1-9]$/.test(r.regional)).map((r) => ({ reg: r.regional, lider: _LIDER[r.regional] || "", ...ind(r) })),
    lojas: (res.porLoja || []).map((l) => ({ cod: _limpa(l.filial || l.loja), ...ind(l) })), categorias: Object.values(porCat).map((c) => ({ ...c, venda: _r2(c.venda), meta: _r2(c.meta) })).filter((c) => c.venda || c.meta) };
}
function linhasPorDia(linhas) {
  const d = {};
  for (const l of linhas || []) {
    const dia = String(l.data).slice(0, 10), cod = _numLoja(l.loja), v = l.valorTotal || 0, q = l.quantidade || 0, dev = l.tipo === "DEVOLUCAO", o = (d[dia] ||= { v: {}, p: {}, ped: {} });
    const kv = _limpa(l.vendedor) + "\u0001" + cod, y = (o.v[kv] ||= [0, 0, new Set(), 0]); y[0] += v; if (dev) y[1] += v; else { y[2].add(l.pedido); y[3] += q; (o.ped[cod] ||= new Set()).add(l.pedido); }
    const kp = _limpa(l.produto) + "\u0001" + _limpa(l.grupo).replace(/^\d+ - /, "") + "\u0001" + _limpa(l.marca) + "\u0001" + cod, z = (o.p[kp] ||= [0, 0]); z[0] += q; z[1] += v;
  }
  const out = {};
  for (const [dia, o] of Object.entries(d)) out[dia] = {
    v: Object.entries(o.v).map(([k, y]) => [...k.split("\u0001"), _r2(y[0]), _r2(y[1]), y[2].size, y[3]]),
    p: Object.entries(o.p).map(([k, z]) => [...k.split("\u0001"), z[0], _r2(z[1])]),
    ped: Object.fromEntries(Object.entries(o.ped).map(([c, s]) => [c, s.size])) };
  return out;
}

// períodos em horário de Salvador
function periodosPainel(agoraMs = Date.now()) {
  const hoje = new Date(agoraMs - 3 * 3600e3).toISOString().slice(0, 10);
  const [Y, M, D] = hoje.split("-").map(Number);
  const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  const diasNo = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ontem = iso(Y, M, D - 1);
  const [aY, aM] = M === 1 ? [Y - 1, 12] : [Y, M - 1];
  const nomes = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  return {
    hoje: { label: "Hoje", inicio: hoje, fim: hoje },
    ontem: { label: "Ontem", inicio: ontem, fim: ontem },
    mes: { label: nomes[M - 1], inicio: iso(Y, M, 1), fim: hoje },
    mesAnt: { label: nomes[aM - 1], inicio: iso(aY, aM, 1), fim: iso(aY, aM, diasNo(aY, aM)) },
    // comparação justa: dias fechados (dia 1 até ontem) x mesmos dias do mês anterior
    mesAteOntem: D > 1 ? { inicio: iso(Y, M, 1), fim: ontem } : null,
    mesCheio: { inicio: iso(Y, M, 1), fim: iso(Y, M, diasNo(Y, M)) },
    mesAntAteHoje: { inicio: iso(aY, aM, 1), fim: iso(aY, aM, Math.min(D, diasNo(aY, aM))) },
    mesAntParcial: D > 1 ? { inicio: iso(aY, aM, 1), fim: iso(aY, aM, Math.min(D - 1, diasNo(aY, aM))) } : null,
    diasMesAtual: diasNo(Y, M), diasMesAnterior: diasNo(aY, aM),
  };
}

if (typeof module !== "undefined") module.exports = { agregarPainel, periodosPainel, resumoSlim, linhasPorDia };
if (typeof window !== "undefined") Object.assign(window, { agregarPainel, periodosPainel });
