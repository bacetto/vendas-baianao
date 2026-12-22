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
const VALIDADE = { hoje: 0, mes: 5 * MIN, mesAntAteHoje: 720 * MIN, ontem: 180 * MIN, mesAnt: 720 * MIN };

// hoje em toda leitura + só mais um período vencido, pra não pesar o portal
function pendentes(P, atual, agora = Date.now()) {
  const venceu = (k) => { const a = atual?.periodos?.[k]; return !a || a.inicio !== P[k].inicio || a.fim !== P[k].fim || agora - Date.parse(a.lidoEm) >= VALIDADE[k]; };
  return ["hoje", ...Object.keys(VALIDADE).filter((k) => k !== "hoje" && venceu(k)).slice(0, 1)].map((k) => ({ k, inicio: P[k].inicio, fim: P[k].fim }));
}

// roda DENTRO da página do portal (logada), igual às funções de coleta-pagina.cjs
async function coletarCrediario(lista) {
  let req; self.webpackChunk_N_E.push([[Symbol()], {}, (r) => { req = r; }]);
  let api = null; try { if (req(64665)?.x1?.get) api = req(64665).x1; } catch (e) {}
  if (!api) for (const m of Object.values(req.c || {})) { const x = m?.exports?.x1; if (x?.get && x?.post) { api = x; break; } }
  if (!api) throw new Error("cliente de API do portal não encontrado");
  const out = [];
  for (const p of lista) {
    try { out.push({ ...p, r: await api.get(`/modalidade-recebimento/resumo?dataInicio=${p.inicio}&dataFim=${p.fim}`) }); }
    catch (e) { out.push({ ...p, erro: String(e.message || e) }); }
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
    dias: r.porDia.map((d) => [d.data, soma(d.porMetodo, "Crediário"), soma(d.porMetodo)]),
  };
}

// junta o que acabou de ser lido com o que já estava guardado; período que falhou mantém a última leitura boa
function juntar(atual, lidos, filiais, agora = new Date().toISOString()) {
  const periodos = { ...(atual?.periodos || {}) };
  for (const l of lidos) if (Array.isArray(l.r?.porMetodo) && Array.isArray(l.r?.porLoja) && Array.isArray(l.r?.porDia)) periodos[l.k] = resumir(l, agora);
  const lojas = {};
  for (const f of filiais || []) { const c = String(f.codigoProtheus || "").trim(); if (/^001\d{4}$/.test(c)) lojas[Number(c.slice(3))] = { nome: String(f.tradeName || f.name || "").trim(), regional: String(f.regional || "").trim() }; }
  return { formas: FORMAS, lojas: Object.keys(lojas).length ? lojas : atual?.lojas || {}, periodos };
}
module.exports = { FORMAS, pendentes, coletarCrediario, juntar };
