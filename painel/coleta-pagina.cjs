// Roda DENTRO da página do portal (logada): usa o cliente de API do próprio portal.
// Uso: page.evaluate(coletarRawPainel, periodos)
async function coletarRawPainel(P) {
  let req;
  self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null;
  try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  // se o portal for atualizado e o número do módulo mudar: procura entre os módulos já carregados
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  // o portal às vezes responde "Não foi possível conectar ao servidor": tenta de novo com espera crescente
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (u) => { for (let t = 0; ; t++) { try { return await api.get(u); } catch (e) { if (t >= 4) throw e; await espera(4000 * (t + 1)); } } };
  const q = (o) => new URLSearchParams(o).toString();
  const resumo = (x) => x ? get(`/vendas-lojas/resumo?${q({ dataInicio: x.inicio, dataFim: x.fim })}`) : null;
  const dados = (i, f) => get(`/analise-dinamica-produto/dados?${q({ dataInicio: i, dataFim: f })}`).then((r) => r.linhas || []);
  const leads = (i, f) => get(`/vendas-leads?${q({ dataInicio: i, dataFim: f, janelaDias: 15 })}`).catch(() => null);
  const filiais = async () => { const out = []; for (let pg = 1; pg < 20; pg++) { const r = await get(`/filiais?page=${pg}`); out.push(...r.items); if (pg >= r.pagination.totalPages) break; } return out; };
  // em lotes pequenos para não derrubar o servidor do portal
  const [fil, rH, rO, rM] = await Promise.all([filiais(), resumo(P.hoje), resumo(P.ontem), resumo(P.mes)]);
  const [rA, rAO, rAP] = await Promise.all([resumo(P.mesAnt), resumo(P.mesAteOntem), resumo(P.mesAntParcial)]);
  const dAt = await dados(P.mes.inicio, P.mes.fim);
  const dAn = await dados(P.mesAnt.inicio, P.mesAnt.fim);
  const [lH, lM] = await Promise.all([leads(P.hoje.inicio, P.hoje.fim), leads(P.mes.inicio, P.mes.fim)]);
  // 03/12: leads também de ontem, do mês até ontem e do mês passado (abas Ontem / Mês até ontem / mês passado)
  const mAO = P.mesAteOntem || P.mes;
  const [lO, lAO, lA] = await Promise.all([leads(P.ontem.inicio, P.ontem.fim), leads(mAO.inicio, mAO.fim), leads(P.mesAnt.inicio, P.mesAnt.fim)]);
  // mês cheio (meta do mês inteiro) e mês passado até o mesmo dia
  const [rC, rAH] = await Promise.all([resumo(P.mesCheio), resumo(P.mesAntAteHoje)]);
  // meta de cada dia do mês (pra linha da meta no gráfico) — vem em cache quando já foi lida hoje
  let metasDia = P.metasDia;
  if (!Array.isArray(metasDia) || metasDia.length !== P.diasMesAtual) {
    metasDia = [];
    for (let d0 = 1; d0 <= P.diasMesAtual; d0 += 5) {
      const lote = [];
      for (let d = d0; d < d0 + 5 && d <= P.diasMesAtual; d++) {
        const dia = `${P.mesCheio.inicio.slice(0, 8)}${String(d).padStart(2, "0")}`;
        lote.push(resumo({ inicio: dia, fim: dia }).then((r) => ({ g: r?.geral?.mercantil?.meta || 0, r: Object.fromEntries((r?.porRegional || []).map((x) => [x.regional, x.mercantil?.meta || 0])) })).catch(() => null));
      }
      metasDia.push(...(await Promise.all(lote)));
    }
  }
  // só o que o agregador usa (nada de cliente/CPF sai daqui)
  // 03/12: cliente vira um código embaralhado com chave secreta (só pra saber se o MESMO cliente refez o pedido; o CPF não sai daqui)
  const hc = (c) => { c = String(c || "").replace(/\D/g, ""); if (!c) return ""; const t = (P.sal || "") + c; let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < t.length; i++) { const x = t.charCodeAt(i); a = Math.imul(a ^ x, 16777619); b = Math.imul(b ^ x, 0x5bd1e995); b ^= b >>> 13; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const enxuga = (ls) => ls.map((l) => ({ grupo: l.grupo, subgrupo: l.subgrupo, produto: l.produto, loja: l.loja, data: l.data, vendedor: l.vendedor, pedido: l.pedido, tipo: l.tipo, marca: l.marca, quantidade: l.quantidade, valorTotal: l.valorTotal, localSaida: l.localSaida, cli: hc(l.cpfCliente) }));
  const filEnx = fil.map((f) => ({ codigoProtheus: f.codigoProtheus, name: f.name, tradeName: f.tradeName, regional: f.regional }));
  return {
    agora: new Date().toISOString(), periodos: P, diasMesAtual: P.diasMesAtual, diasMesAnterior: P.diasMesAnterior,
    filiais: filEnx,
    resumo: { hoje: rH, ontem: rO, mes: rM, mesAnt: rA, mesAteOntem: rAO, mesAntParcial: rAP, mesCheio: rC, mesAntAteHoje: rAH },
    metasDia,
    dados: { atual: enxuga(dAt), anterior: enxuga(dAn) },
    leads: { hoje: lH, mes: lM, ontem: lO, mesAteOntem: lAO, mesAnt: lA },
  };
}
// Leitura LEVE (a cada ~2 min): só o que muda durante o dia (resumo de hoje e do mês, linhas de hoje, leads de hoje)
async function coletarRawLeve(P) {
  let req;
  self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null;
  try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (u) => { for (let t = 0; ; t++) { try { return await api.get(u); } catch (e) { if (t >= 3) throw e; await espera(3000 * (t + 1)); } } };
  const q = (o) => new URLSearchParams(o).toString();
  const resumo = (x) => get(`/vendas-lojas/resumo?${q({ dataInicio: x.inicio, dataFim: x.fim })}`);
  const [rH, rM] = await Promise.all([resumo(P.hoje), resumo(P.mes)]);
  // 10/12 (Gabriel): Vendas por Categoria ao vivo — quinzena atual (16 até hoje) relida a cada 2 min; do 1 ao 15 é o próprio mês
  const qIni = P.hoje.inicio.slice(0, 8) + "16";
  const rQ = P.hoje.inicio >= qIni && new Date().getMinutes() % 2 === 0 ? await resumo({ inicio: qIni, fim: P.hoje.fim }).catch(() => null) : null;
  const linhas = await get(`/analise-dinamica-produto/dados?${q({ dataInicio: P.hoje.inicio, dataFim: P.hoje.fim })}`).then((r) => r.linhas || []);
  const lH = await get(`/vendas-leads?${q({ dataInicio: P.hoje.inicio, dataFim: P.hoje.fim, janelaDias: 15 })}`).catch(() => null);
  // 09/12 (Gabriel: tudo em tempo real): leads do mês (até agora) relidos a cada 5 min, sem pesar o portal a cada minuto
  const lM = new Date().getMinutes() % 5 === 0 ? await get(`/vendas-leads?${q({ dataInicio: P.mes.inicio, dataFim: P.mes.fim, janelaDias: 15 })}`).catch(() => null) : null;
  // 03/12: cliente vira um código embaralhado com chave secreta (só pra saber se o MESMO cliente refez o pedido; o CPF não sai daqui)
  const hc = (c) => { c = String(c || "").replace(/\D/g, ""); if (!c) return ""; const t = (P.sal || "") + c; let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < t.length; i++) { const x = t.charCodeAt(i); a = Math.imul(a ^ x, 16777619); b = Math.imul(b ^ x, 0x5bd1e995); b ^= b >>> 13; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const enxuga = (ls) => ls.map((l) => ({ grupo: l.grupo, subgrupo: l.subgrupo, produto: l.produto, loja: l.loja, data: l.data, vendedor: l.vendedor, pedido: l.pedido, tipo: l.tipo, marca: l.marca, quantidade: l.quantidade, valorTotal: l.valorTotal, localSaida: l.localSaida, cli: hc(l.cpfCliente) }));
  return { agora: new Date().toISOString(), resumoHoje: rH, resumoMes: rM, resumoQuinz: rQ ? { ini: qIni, fim: P.hoje.fim, r: rQ } : null, linhasHoje: enxuga(linhas), leadsHoje: lH, leadsMes: lM };
}
// 27/11: reconferência de ONTEM (3x ao dia): resumo de ontem, mês até ontem e as linhas de ontem (pega cancelamentos/ajustes)
async function coletarRawOntem(P) {
  let req;
  self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null;
  try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (u) => { for (let t = 0; ; t++) { try { return await api.get(u); } catch (e) { if (t >= 3) throw e; await espera(3000 * (t + 1)); } } };
  const q = (o) => new URLSearchParams(o).toString();
  const resumo = (x) => x ? get(`/vendas-lojas/resumo?${q({ dataInicio: x.inicio, dataFim: x.fim })}`) : null;
  const rO = await resumo(P.ontem);
  const rAO = await resumo(P.mesAteOntem);
  const linhas = await get(`/analise-dinamica-produto/dados?${q({ dataInicio: P.ontem.inicio, dataFim: P.ontem.fim })}`).then((r) => r.linhas || []);
  // 03/12: cliente vira um código embaralhado com chave secreta (só pra saber se o MESMO cliente refez o pedido; o CPF não sai daqui)
  const hc = (c) => { c = String(c || "").replace(/\D/g, ""); if (!c) return ""; const t = (P.sal || "") + c; let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < t.length; i++) { const x = t.charCodeAt(i); a = Math.imul(a ^ x, 16777619); b = Math.imul(b ^ x, 0x5bd1e995); b ^= b >>> 13; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const enxuga = (ls) => ls.map((l) => ({ grupo: l.grupo, subgrupo: l.subgrupo, produto: l.produto, loja: l.loja, data: l.data, vendedor: l.vendedor, pedido: l.pedido, tipo: l.tipo, marca: l.marca, quantidade: l.quantidade, valorTotal: l.valorTotal, localSaida: l.localSaida, cli: hc(l.cpfCliente) }));
  const lq = (x) => x ? get(`/vendas-leads?${q({ dataInicio: x.inicio, dataFim: x.fim, janelaDias: 15 })}`).catch(() => null) : null;
  const [leadsOntem, leadsMesAteOntem] = await Promise.all([lq(P.ontem), lq(P.mesAteOntem)]);
  return { resumoOntem: rO, resumoMesAteOntem: rAO, linhasOntem: enxuga(linhas), leadsOntem, leadsMesAteOntem };
}
// 03/12: período personalizado — resumo e leads do portal dia a dia + as linhas de UM mês antigo (poucos por vez)
async function coletarDias(Q) {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const out = { resumo: {}, leads: {}, linhas: null };
  const lote = async (dias, f) => { for (let i = 0; i < dias.length; i += 3) await Promise.all(dias.slice(i, i + 3).map(f)); };
  await lote(Q.resumo || [], (d) => api.get(`/vendas-lojas/resumo?dataInicio=${d}&dataFim=${d}`).then((r) => { out.resumo[d] = r; }).catch(() => {}));
  await lote(Q.leads || [], (d) => api.get(`/vendas-leads?dataInicio=${d}&dataFim=${d}&janelaDias=15`).then((r) => { if (r) out.leads[d] = { c: r.cards || {}, l: (r.resumoPorLoja || []).map((x) => ({ num: Number(x.extra) || 0, regional: x.regional, contatos: x.contatos || 0, convertidos: x.convertidos || 0, valor: x.valor || 0 })) }; }).catch(() => {}));
  if (Q.mes) {
    const r = await api.get(`/analise-dinamica-produto/dados?dataInicio=${Q.mes.inicio}&dataFim=${Q.mes.fim}`).catch(() => null);
    if (r) out.linhas = (r.linhas || []).map((l) => ({ grupo: l.grupo, produto: l.produto, loja: l.loja, data: l.data, vendedor: l.vendedor, pedido: l.pedido, tipo: l.tipo, marca: l.marca, quantidade: l.quantidade, valorTotal: l.valorTotal }));
  }
  return out;
}
// 10/12 (Gabriel): estoque quase ao vivo — a mesma tela do Universo (BI › Estoque por Loja), relida a cada ~5 min.
// d = disponível (01 ARMAZEM GERAL) por loja, m = mostruário; "97" = CD. Mesmo formato do categorias/produtos.mjs.
async function coletarEstoque() {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (x) => { req = x; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  const j = await api.get("/estoque-lojas/resumo"), r = j?.data ?? j, d = {}, m = {};
  for (const p of r.produtos || []) {
    const alvo = /MOSTRU/i.test(p.classificacao) ? m : d, o = {};
    for (const [lj, q] of Object.entries(p.porLoja || {})) if (Number(q)) o[lj] = Number(q);
    if (Object.keys(o).length) alvo[String(p.codigo).trim()] = Object.assign(alvo[String(p.codigo).trim()] || {}, o);
  }
  return { em: new Date().toISOString(), d, m };
}
if (typeof module !== "undefined") module.exports = { coletarRawPainel, coletarRawLeve, coletarRawOntem, coletarDias, coletarEstoque };
