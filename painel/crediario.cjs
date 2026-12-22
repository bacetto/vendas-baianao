// 22/12: crediário ao vivo — BI › Vendas › Modalidade de Recebimento do Universo (só totais; nada de cliente).
// Siglas e grupo "Crediário" seguem o cadastro de formas de pagamento do PDV do portal.
const FORMAS = {
  BRC: ["BrasilCard", "Crediário"], DM1: ["DMCard com juros 12 a 18x", "Crediário"], DM2: ["DMCard sem juros até 6x", "Crediário"], DM3: ["DMCard com juros 7 a 18x", "Crediário"], DM4: ["DMCard Pix parcelado", "Crediário"],
  UME: ["UME Financeira", "Crediário"], UMC: ["CDC UME Financeira", "Crediário"], CRF: ["CDC Crefaz", "Crediário"], AZC: ["Afinz com juros", "Crediário"], AZS: ["Afinz sem juros", "Crediário"],
  CC: ["Cartão de crédito", "Cartão de crédito"], CD: ["Cartão de débito", "Cartão de débito"], PX: ["Pix QR Code", "Pix"], PE: ["Pix POS", "Pix"], R$: ["Dinheiro", "Dinheiro"],
  ECC: ["Cartão no site", "Site"], EPE: ["Pix no site", "Site"], EPP: ["Pix parcelado no site", "Site"],
};
const NAO_E_VENDA = new Set(["Não informado", "NCC", "CR"]);
const MIN = 60e3;
const VALIDADE = { hoje: 0, mes: 5 * MIN, mesAteOntem: 180 * MIN, mesAntParcial: 720 * MIN, ontem: 180 * MIN, mesAnt: 720 * MIN };

// hoje em toda leitura + o período vencido que está há mais tempo sem tentativa (2 enquanto faltar algum), pra não pesar o portal
function pendentes(P, atual, agora = Date.now()) {
  const lido = (k) => { const a = atual?.periodos?.[k]; return a && a.inicio === P[k].inicio && a.fim === P[k].fim ? a : null; };
  const ks = Object.keys(VALIDADE).filter((k) => k !== "hoje" && P[k]), faltam = ks.some((k) => !lido(k));
  const venc = ks.filter((k) => !lido(k) || agora - Date.parse(lido(k).lidoEm) >= VALIDADE[k]).sort((a, b) => (atual?.tentou?.[a] || 0) - (atual?.tentou?.[b] || 0));
  return ["hoje", ...venc.slice(0, faltam ? 2 : 1)].map((k) => ({ k, inicio: P[k].inicio, fim: P[k].fim })).concat(diasQueFaltam(P, atual));
}
// dia a dia (escolher o período na página): de anteontem até 1º de janeiro, 4 por leitura; ontem vem do período "ontem", que é relido
function diasQueFaltam(P, atual) {
  const f = [];
  for (let t = Date.parse(P.ontem.inicio + "T12:00:00Z") - 864e5; ; t -= 864e5) { const d = new Date(t).toISOString().slice(0, 10); if (d < P.hoje.inicio.slice(0, 4) + "-01-01") break; if (!atual?.dias?.[d]) f.push(d); }
  return f.sort((a, b) => (atual?.tentou?.[a] || 0) - (atual?.tentou?.[b] || 0) || (a < b ? 1 : -1)).slice(0, 4).map((d) => ({ k: d, inicio: d, fim: d }));
}

// roda DENTRO da página do portal (logada), igual às funções de coleta-pagina.cjs. Nunca passa de ~50 s
async function coletarCrediario(lista) {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  const out = (self.__crediario = []), t0 = Date.now();   // o que já chegou fica visível pro coletor, se ele não puder esperar o resto
  for (const p of lista) {
    if (Date.now() - t0 > 25e3) break;
    let relogio;
    try { out.push({ ...p, r: await Promise.race([api.get(`/modalidade-recebimento/resumo?dataInicio=${p.inicio}&dataFim=${p.fim}`), new Promise((_, no) => { relogio = setTimeout(() => no(new Error("demorou mais de 25 s")), 25e3); })]) }); }
    catch (e) { out.push({ ...p, erro: String(e.message || e) }); }
    clearTimeout(relogio);
  }
  return out;
}

const r2 = (x) => Math.round((x || 0) * 100) / 100;
const vendas = (o) => Object.entries(o || {}).filter(([s]) => !NAO_E_VENDA.has(s));
const grupo = (s) => FORMAS[s]?.[1] || "Outros";
function resumir({ inicio, fim, r }, agora) {
  const soma = (o, so) => r2(vendas(o).reduce((t, [s, v]) => t + (!so || grupo(s) === so ? v : 0), 0));
  return {
    inicio, fim, lidoEm: agora,
    metodos: Object.fromEntries(r.porMetodo.filter((m) => !NAO_E_VENDA.has(m.chave)).map((m) => [m.chave, [m.qtd, r2(m.valorBruto)]])),
    lojas: Object.fromEntries(r.porLoja.map((l) => [Number(l.loja), Object.fromEntries(vendas(l.porMetodo).map(([s, v]) => [s, r2(v)]))])),
    dias: r.porDia.map((d) => [d.data, soma(d.porMetodo, "Crediário"), soma(d.porMetodo), Object.fromEntries(vendas(d.porMetodo).filter(([s]) => grupo(s) === "Crediário").map(([s, v]) => [s, r2(v)]))]),
  };
}

// junta o que acabou de ser lido com o que já estava guardado; período que falhou mantém a última leitura boa
function juntar(atual, lidos, filiais, agora = new Date().toISOString()) {
  const periodos = Object.fromEntries(Object.entries(atual?.periodos || {}).filter(([k]) => k in VALIDADE)), tentou = { ...atual?.tentou };
  const dias = { ...atual?.dias }, velho = new Date(Date.parse(agora) - 400 * 864e5).toISOString().slice(0, 10);
  for (const l of lidos) tentou[l.k] = Date.parse(agora);
  for (const l of lidos) if (Array.isArray(l.r?.porMetodo) && Array.isArray(l.r?.porLoja) && Array.isArray(l.r?.porDia)) {
    const x = resumir(l, agora);
    if (l.k in VALIDADE) periodos[l.k] = x; else delete tentou[l.k];
    if (l.k === "ontem" || !(l.k in VALIDADE)) dias[l.inicio] = { m: x.metodos, j: x.lojas };
  }
  for (const d of Object.keys(dias)) if (d < velho) delete dias[d];
  const lojas = {};
  for (const f of filiais || []) { const c = String(f.codigoProtheus || "").trim(); if (/^001\d{4}$/.test(c)) lojas[Number(c.slice(3))] = { nome: String(f.tradeName || f.name || "").trim(), regional: String(f.regional || "").trim() }; }
  return { formas: FORMAS, lojas: Object.keys(lojas).length ? lojas : atual?.lojas || {}, periodos, tentou, dias };
}
module.exports = { FORMAS, pendentes, coletarCrediario, juntar };
