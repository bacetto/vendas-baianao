// Analista de IA do painel: a cada ~30 min manda os números AGREGADOS (sem dado de cliente) pro Cloudflare Workers AI
// (plano grátis; a Cloudflare não usa os dados pra treinar) e guarda a análise em dados.ia.
// Precisa dos secrets CF_ACCOUNT_ID e CF_AI_TOKEN; sem eles, o painel usa o resumo automático.
import fs from "node:fs";
import { verificar, indice, textoErros, limpar } from "./verificador.js";

const CACHE = "saida/ia.json";
// provedores grátis em ordem: Cloudflare Workers AI e, de reserva, Groq (nenhum dos dois treina com os dados)
const PROVEDORES = () => [
  ...(process.env.CF_ACCOUNT_ID && process.env.CF_AI_TOKEN ? ["@cf/openai/gpt-oss-120b", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"].map((m) => ({ nome: "cloudflare", modelo: m,
    url: `https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT_ID}/ai/v1/chat/completions`, token: process.env.CF_AI_TOKEN })) : []),
  ...(process.env.GROQ_API_KEY ? ["openai/gpt-oss-120b", "openai/gpt-oss-20b"].map((m) => ({ nome: "groq", modelo: m,
    url: "https://api.groq.com/openai/v1/chat/completions", token: process.env.GROQ_API_KEY })) : []),
];
// valores já formatados em texto: o modelo só copia, não converte (evita "R$ 586 mil" virar "R$ 5,9 mi")
const r0 = (x) => { const v = Math.round(x || 0), a = Math.abs(v), f = (n, d) => n.toLocaleString("pt-BR", { maximumFractionDigits: d });
  return (v < 0 ? "-" : "") + (a >= 1e6 ? `R$ ${f(a / 1e6, 2)} mi` : a >= 1e3 ? `R$ ${f(a / 1e3, 1)} mil` : `R$ ${f(a, 0)}`); };
const p1 = (x) => `${(Math.round((x || 0) * 1000) / 10).toLocaleString("pt-BR")}%`;

function projecao(D, reg) {
  const d = Number(D.periodos.hoje.fim.slice(8)), c = D.comparativos, rc = D.regionaisComparativo;
  const serie = reg ? D.diario.porRegional?.[reg] : { atual: D.diario.atual, meta: D.diario.metaAtual };
  if (!rc || !serie?.meta?.length) return null;
  const soma = (a) => (a || []).reduce((s, x) => s + (x || 0), 0);
  const md = serie.meta.map((v, i) => (i ? v - serie.meta[i - 1] : v));
  const base = soma(D.diario.atual.slice(0, d - 1));
  const k = c && d > 1 && base ? c.atual.venda / base : 1;
  const ini = Math.max(0, d - 8), m7 = soma(md.slice(ini, d - 1));
  const efic = m7 ? (soma(serie.atual.slice(ini, d - 1)) * k) / m7 : null;
  const linha = reg ? rc.regionais.find((x) => x.reg === reg) : rc.rede;
  if (!linha || efic == null) return null;
  const hj = D.periodos.hoje.resumo, vh = (reg ? hj?.regionais?.find((x) => x.reg === reg)?.venda : hj?.geral?.venda) || 0;
  const ateOntem = d > 1 ? soma(serie.atual.slice(0, d - 1)) * k : 0;
  const metaMes = linha.metaMes || serie.meta.at(-1);
  const proj = ateOntem + Math.max(vh, (md[d - 1] || 0) * efic) + (metaMes - serie.meta[Math.min(d, serie.meta.length) - 1]) * efic;
  return { projecao: r0(proj), pctProjecao: p1(proj / metaMes), metaMes: r0(metaMes), eficiencia7dias: p1(efic), precisaPorDia: r0(Math.max(0, metaMes - linha.venda) / Math.max(1, serie.meta.length - d + 1)) };
}

// resumo compacto e só agregado pro modelo
// mês ATÉ ONTEM (só dias fechados): mês − hoje. O dia de hoje ainda está acontecendo, então não entra no mês.
function mesAteOntem(D) {
  const P = D.periodos, d = Number(P.hoje.fim.slice(8));
  if (d <= 1) return { resumo: P.mes.resumo, vendedores: P.mes.vendedores || [], ateDia: d, antGeral: 0, antReg: {}, antLojas: {} };
  const sub = (a, b) => { const v = (a?.venda || 0) - (b?.venda || 0), m = (a?.meta || 0) - (b?.meta || 0), lu = (a?.lucro || 0) - (b?.lucro || 0); return { ...a, venda: v, meta: m, lucro: lu, pct: m ? v / m : 0, margem: (v - lu) > 0 ? lu / (v - lu) : 0 }; };
  const h = P.hoje.resumo || {}, by = (arr, k) => Object.fromEntries((arr || []).map((x) => [x[k], x]));
  const hR = by(h.regionais, "reg"), hL = by(h.lojas, "cod"), hC = by(h.categorias, "nome"), hV = Object.fromEntries((P.hoje.vendedores || []).map((v) => [v.cod + "|" + v.loja, v]));
  const antLojas = D.comparativos?.lojasAnterior || {}, antReg = {};
  for (const [c, v] of Object.entries(antLojas)) { const g = D.lojas[c]?.regional; if (g) antReg[g] = (antReg[g] || 0) + v; }
  return {
    ateDia: d - 1, antGeral: D.comparativos?.anterior?.venda || 0, antReg, antLojas,
    resumo: { geral: sub(P.mes.resumo?.geral, h.geral), regionais: (P.mes.resumo?.regionais || []).map((r) => ({ ...sub(r, hR[r.reg]), reg: r.reg, lider: r.lider })),
      lojas: (P.mes.resumo?.lojas || []).map((l) => ({ ...sub(l, hL[l.cod]), cod: l.cod })),
      categorias: (P.mes.resumo?.categorias || []).map((c) => { const v = c.venda - (hC[c.nome]?.venda || 0), m = (c.meta || 0) - (hC[c.nome]?.meta || 0); return { ...c, venda: v, meta: m, pct: m ? v / m : 0 }; }) },
    vendedores: (P.mes.vendedores || []).map((v) => { const x = hV[v.cod + "|" + v.loja]; return x ? { ...v, venda: v.venda - x.venda } : v; }).sort((a, b) => b.venda - a.venda),
  };
}

function contexto(D) {
  const F = mesAteOntem(D), cr = (a, b) => (b ? p1(a / b - 1) : null);
  const P = D.periodos, nome = (c) => { const l = D.lojas[c]; return l ? `${String(l.num).padStart(2, "0")} ${l.nome}` : c; };
  const g = (r) => r ? { venda: r0(r.venda), meta: r0(r.meta), pctMeta: p1(r.pct), margem: p1(r.margem) } : null;
  const lojas = (r) => (r?.lojas || []).filter((l) => l.meta > 0).map((l) => ({ loja: nome(l.cod), reg: D.lojas[l.cod]?.regional, venda: r0(l.venda), pctMeta: p1(l.pct), margem: p1(l.margem), _p: l.pct })).sort((a, b) => b._p - a._p).map(({ _p, ...x }) => x);
  const lm = lojas(F.resumo), lh = lojas(P.hoje.resumo);
  const g7 = new Date(new Date(D.geradoEm).getTime() - 3 * 3600e3);
  const z = D.zep?.periodos;
  const zp = (x) => x ? { vendido: r0(x.vendido), pedidos: x.pedidos, ticket: r0(x.ticket), aguardando: r0(x.aguardando), cancelado: r0(x.cancelado), taxaCancelamento: p1(x.taxaCancelamento), topVendedores: x.vendedores.slice(0, 5).map((v) => ({ nome: v.nome, venda: r0(v.venda) })), pagamentos: x.pagamentos.map((p) => ({ nome: p.nome, valor: r0(p.valor) })) } : null;
  return {
    agora: `${String(g7.getUTCHours()).padStart(2, "0")}:${String(g7.getUTCMinutes()).padStart(2, "0")} de ${P.hoje.inicio.split("-").reverse().join("/")}`,
    universo: {
      hoje: g(P.hoje.resumo?.geral), ontem: g(P.ontem.resumo?.geral), mesAteOntem: { periodo: `dia 1 até dia ${F.ateDia} (só dias fechados)`, ...g(F.resumo.geral), mesPassadoMesmoPeriodo: r0(F.antGeral), crescimento: cr(F.resumo.geral.venda, F.antGeral) },
      mesPassadoFechado: D.regionaisComparativo ? r0(D.regionaisComparativo.rede.anteriorFechado) : null,
      projecaoMes: projecao(D),
      regionais: (F.resumo.regionais || []).map((r) => ({ reg: r.reg, lider: r.lider, mesAteOntem: { ...g(r), crescimento: cr(r.venda, F.antReg[r.reg]) }, hoje: g(P.hoje.resumo?.regionais?.find((x) => x.reg === r.reg)), projecao: projecao(D, r.reg) })),
      categoriasMesAteOntem: (F.resumo.categorias || []).map((c) => ({ nome: c.nome, venda: r0(c.venda), pctMeta: c.meta ? p1(c.venda / c.meta) : "sem meta" })),
      lojasMesAteOntem: { melhores: lm.slice(0, 6), piores: lm.slice(-8).reverse() },
      lojasHoje: { melhores: lh.slice(0, 5), piores: lh.slice(-5).reverse() },
      topVendedoresHoje: (P.hoje.vendedores || []).slice(0, 5).map((v) => ({ nome: v.nome, loja: nome(v.loja), venda: r0(v.venda) })),
      topVendedoresMesAteOntem: (F.vendedores || []).slice(0, 8).map((v) => ({ nome: v.nome, loja: nome(v.loja), venda: r0(v.venda) })),
      pedidosHoje: P.hoje.pedidos, ticketHoje: r0(P.hoje.ticket), ticketMes: r0(P.mes.ticket), devolucoesMes: r0(P.mes.devolucoes),
      leadsHoje: D.leads?.hoje ? { contatos: D.leads.hoje.contatos, convertidos: D.leads.hoje.leadsConvertidos, conversao: p1((D.leads.hoje.taxaConversao || 0) / 100) } : null,
      servicosMes: P.mes.resumo?.geral ? { garantia: r0(P.mes.resumo.geral.garantia), pacote: r0(P.mes.resumo.geral.pacote), sorteDobradaQtd: P.mes.resumo.geral.sorteQtd } : null,
    },
    zepSystem: z ? { hoje: zp(z.hoje), mes: zp(z.mes) } : null,
  };
}

const INSTRUCOES = `Você é o analista de vendas sênior da rede Baianão Móveis e Eletro (cerca de 40 lojas na Bahia, divididas nas regionais R1 a R4, cada uma com um líder).
As vendas acontecem em duas plataformas: Universo Baianão (principal, com metas) e ZepSystem (outra plataforma, mesmas lojas e vendedores, sem meta própria).
Você recebe os números do momento em JSON. Os valores JÁ VÊM FORMATADOS (ex.: "R$ 586,2 mil", "R$ 6,7 mi", "65,4%"): copie exatamente como estão, NUNCA converta, some ou recalcule valores. Escreva para o dono da rede e os gestores: português do Brasil, direto, profissional, sem enrolação.
Os blocos hoje, ontem, mesAteOntem e mesPassado são períodos diferentes: nunca misture números de um com outro e sempre diga o período. "hoje" é o dia em andamento (parcial até o horário em "agora", NÃO julgue a meta do mês por ele); "mesAteOntem" é o acumulado do mês SÓ COM DIAS FECHADOS (do dia 1 até ontem), com meta até ontem e crescimento vs o mesmo período do mês passado: ao falar do mês diga "até ontem"; "projecaoMes" é a estimativa de fechamento.
"categoriasMesAteOntem" e "servicosMes" são da REDE inteira (não de uma loja); cada número pertence só ao item onde aparece no JSON: nunca atribua um número da rede a uma loja ou regional.
Regras: use SOMENTE os números do JSON, não invente nada; cite lojas, regionais e vendedores pelo nome quando ajudar; não repita o mesmo número em vários lugares; se algo for incerto, diga.
Responda APENAS um JSON válido neste formato:
{"manchete": "uma frase curta com a situação mais importante agora",
 "resumo": "3 a 5 frases: como está hoje, como está o mês, a projeção e o que mais pesa",
 "destaques": ["até 4 pontos positivos, cada um com número"],
 "atencao": ["até 4 riscos ou problemas, cada um com número"],
 "acoes": ["até 4 ações práticas para hoje/amanhã, cada uma dizendo QUEM (líder da regional, gerente da loja X) faz O QUÊ, baseada num número do JSON. Proibido conselho genérico como 'treinar vendedores' ou 'revisar estratégia'"]}`;

export async function analiseIA(D) {
  const provs = PROVEDORES();
  if (!provs.length) return null;
  let cache = null;
  try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch (e) {}
  // a cada 30 min (o limite grátis é por dia); reaproveita a última análise no meio-tempo
  // de hora em hora (a cota grátis diária da Cloudflare não comporta de 30 em 30 + o chat)
  if (cache?.geradoEm && Date.now() - new Date(cache.geradoEm).getTime() < 59 * 60e3 && cache.dia === D.periodos.hoje.inicio) return cache;
  let pausas = {}; try { pausas = JSON.parse(fs.readFileSync("saida/ia-pausa.json", "utf8")) || {}; } catch (e) {}
  const ativos = provs.filter((p) => !(Date.now() < (pausas[p.nome] || 0)));
  if (!ativos.length) return cache && cache.dia === D.periodos.hoje.inicio ? cache : null;
  const obj = contexto(D), ctx = JSON.stringify(obj), idx = indice(obj);
  const chamar = async (prov, mensagens) => {
    const r = await fetch(prov.url, {
      method: "POST", headers: { Authorization: `Bearer ${prov.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: prov.modelo, temperature: 0.2, max_tokens: 3000, ...(/gpt-oss/.test(prov.modelo) ? { reasoning_effort: "low" } : {}), messages: mensagens }),
      signal: AbortSignal.timeout(120000),
    });
    if (r.status === 429) { pausas[prov.nome] = Date.now() + (prov.nome === "groq" ? 3 : 60) * 60e3; fs.writeFileSync("saida/ia-pausa.json", JSON.stringify(pausas)); throw new Error(`cota grátis do ${prov.nome} esgotada (429): pausa 1 h`); }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json(), msg = j.choices?.[0]?.message || {};
    const txt = String(msg.content || msg.reasoning_content || "");
    if (!txt.includes("{")) throw new Error(`sem JSON na resposta (${j.choices?.[0]?.finish_reason || "?"})`);
    return { txt, out: JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)) };
  };
  const textoDe = (o) => [o.manchete, o.resumo, ...(o.destaques || []), ...(o.atencao || []), ...(o.acoes || [])].filter(Boolean).join("\n");
  for (const prov of ativos) {
    if (Date.now() < (pausas[prov.nome] || 0)) continue;
    const modelo = prov.modelo;
    try {
      const msgs = [{ role: "system", content: INSTRUCOES }, { role: "user", content: ctx }];
      let { txt, out } = await chamar(prov, msgs);
      if (!out.resumo) throw new Error("resposta sem resumo");
      // conferência: cada número tem que bater com os dados e com a loja/regional/vendedor citado
      let erros = verificar(textoDe(out), obj, idx);
      if (erros.length) {
        try {
          const c = await chamar(prov, [...msgs, { role: "assistant", content: txt }, { role: "user", content: `Estes números NÃO batem com os dados:\n${textoErros(erros)}\nDevolva o JSON inteiro corrigido, só com números do JSON, cada um ligado ao item certo.` }]);
          if (c.out.resumo) { out = c.out; erros = verificar(textoDe(out), obj, idx); }
        } catch (e) {}
      }
      if (erros.length) {
        // última defesa: tira os trechos que ainda não batem
        const ok = (t) => !verificar(t, obj, idx).length;
        out.manchete = ok(out.manchete || "") ? out.manchete : "";
        out.resumo = limpar(out.resumo, verificar(out.resumo, obj, idx));
        for (const k of ["destaques", "atencao", "acoes"]) out[k] = (out[k] || []).filter(ok);
      }
      const res = { geradoEm: new Date().toISOString(), dia: D.periodos.hoje.inicio, modelo: modelo.split("/").pop(), conferido: true, removidos: erros.length, ...out };
      fs.writeFileSync(CACHE, JSON.stringify(res));
      console.log(`✅ Análise da IA atualizada (${res.modelo}${erros.length ? `, ${erros.length} trecho(s) removido(s)` : ", números conferidos"})`);
      return res;
    } catch (e) { console.log(`⚠️ IA ${prov.nome} ${modelo}: ${String(e.message).slice(0, 100)}`); }
  }
  return cache && cache.dia === D.periodos.hoje.inicio ? cache : null;
}
export { contexto as contextoIA };
// leitura rápida da última análise (usada pela coleta, que não espera a IA)
export function ultimaAnalise(dia) {
  try { const c = JSON.parse(fs.readFileSync(CACHE, "utf8")); return c?.dia === dia ? c : null; } catch (e) { return null; }
}
