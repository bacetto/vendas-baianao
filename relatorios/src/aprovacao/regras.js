// Regras do Michel para os "Orçamentos para aprovação" — lógica pura (sem portal, sem WhatsApp), testável.
//
// Regra por regional: margem mínima do regional (a "Reg." que o portal mostra no pedido, já com o desconto).
//   margem Reg. >= mínimo  -> APROVA
//   fora da regra -> NÃO FAZ NADA no portal (nunca reprova); só avisa no grupo de detalhamento
//   regional sem regra / robô pausado / dado faltando -> fica pro Michel decidir no portal (e avisa)
//
// Comandos (mensagem no WhatsApp, sozinha na mensagem):
//   R1 42        mínimo do R1 = 42%        (aceita 42,5 / 42.5 / 42%)
//   R1 manual    R1 sem robô (tudo do R1 fica pro Michel)
//   todas 41     mesmo mínimo pra R1–R4
//   teto 40      não decide sozinho pedido com desconto acima de 40% (teto off = sem teto)
//   pausar | ligar | regras | ajuda

export const REGIONAIS = ["R1", "R2", "R3", "R4"];


export function estadoInicial() {
  return { regras: {}, pausado: false, abaixo: "reprovar", teto: null, avisados: {}, solicitados: {}, historico: [], dia: null };
}

export function regionalDe(valor) {
  const s = String(valor || "").toUpperCase();
  const m = s.match(/\bR\s*-?\s*(\d)\b/) || s.match(/REGIONAL\s*-?\s*(\d)/);
  return m ? `R${m[1]}` : s.trim() || null;
}

const num = (s) => {
  const n = Number(String(s).replace("%", "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
};
export const pct = (n) => (n == null ? "—" : `${Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);

export function textoRegra(r, e) {
  const g = regraHoje(e.regras[r] || {});
  if (g.min == null && g.max == null && g.serv == null) return `*${r}* · manual (fica pro Michel)`;
  const t = `*${r}* · ${g.min != null ? `M${num2(g.min)}` : "M ?"} · ${g.max != null ? `D${num2(g.max)}${typeof g.maxServ === "number" ? ` (D${num2(g.maxServ)} com serviço)` : ""}` : "D ?"} · ${g.serv != null ? `S${num2(g.serv)}${typeof g.servServ === "number" ? ` (S${num2(g.servServ)} com serviço)` : ""}` : "S ?"}`;
  return g.min != null && g.max != null && g.serv != null ? t : `${t} — ⚠️ incompleta: fica pro Michel`;
}
const num2 = (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
export function textoRegras(e) {
  const linhas = REGIONAIS.map((r) => `• ${textoRegra(r, e)}`);
  return [
    `📋 *Regras*${e.pausado ? " — ⏸️ *PAUSADO*" : ""}`,
    ...linhas,
    "_M = margem mínima do regional · D = desconto máximo do pedido · S = serviços mínimos do regional (% das vendas do dia)_",
  ].join("\n");
}

export const AJUDA = [
  "🤖 *Como mandar as regras*",
  "*R1 - M40 - D30 - S7*",
  "M40 = margem do regional no dia fica no mínimo 40%",
  "D30 = desconto do pedido no máximo 30%",
  "S7 = serviços no mínimo 7% das vendas do regional no dia",
  "Pode mudar só um: *R1 - D25*",
  "*R1 manual* = R1 fica pro Michel decidir",
  "*regras* · *pausar* · *ligar*",
].join("\n");

// Interpreta uma mensagem. Retorna null se não for comando; senão { resposta, mudou }.
export function comando(texto, e) {
  const t = String(texto || "").trim().replace(/\s+/g, " ");
  if (!t || t.length > 40) return null;
  const low = t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let m;
  // R1 - M40 - D30 - S7  (qualquer ordem; pode mandar só uma parte; separador livre)
  if ((m = low.match(/^r\s*([1-4])\b(.*)$/)) && /\b[mds]\s*\d/.test(m[2]) && /^[\s\-–—:;,|/mds\d.,%]*$/.test(m[2])) {
    const r = `R${m[1]}`, g = { ...(e.regras[r] || {}) };
    const partes = [...m[2].matchAll(/([mds])\s*(\d+(?:[.,]\d+)?)\s*%?/g)];
    for (const [, k, v] of partes) { const n = num(v); if (n == null || n > 100) return { resposta: "⚠️ Não entendi. Ex.: *R1 - M40 - D30 - S7*", mudou: false }; g[{ m: "min", d: "max", s: "serv" }[k]] = n; }
    g.em = new Date().toISOString();
    e.regras[r] = g;
    return { resposta: `✅ ${textoRegra(r, e)}${e.pausado ? "\n⏸️ Robô pausado — mande *ligar*." : ""}`, mudou: true };
  }
  if ((m = low.match(/^r\s*([1-4])\s*(?:(\d{1,2}(?:[.,]\d{1,2})?)\s*%?\s*)?(?:max|maximo|desc|desconto)\s*[:=-]?\s*(\d{1,2}(?:[.,]\d{1,2})?|off|sem)\s*%?$/))) {
    const r = `R${m[1]}`;
    e.regras[r] ||= {};
    if (m[2]) e.regras[r].min = num(m[2]);
    e.regras[r].max = /off|sem/.test(m[3]) ? null : num(m[3]);
    e.regras[r].em = new Date().toISOString();
    return { resposta: `✅ ${textoRegra(r, e)}${e.regras[r].min == null ? `\n⚠️ Falta a margem mínima do ${r} (ex.: *${r} 42*) — sem ela o ${r} fica pro Michel.` : ""}`, mudou: true };
  }
  if ((m = low.match(/^r\s*([1-4])\s*[:=-]?\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%?$/))) {
    const r = `R${m[1]}`, v = num(m[2]);
    if (v == null || v < 0 || v > 100) return { resposta: "⚠️ Valor inválido. Ex.: *R1 42*", mudou: false };
    e.regras[r] = { ...e.regras[r], min: v, em: new Date().toISOString() };
    return { resposta: `✅ ${textoRegra(r, e)}${e.pausado ? "\n⏸️ Robô está pausado — mande *ligar*." : ""}`, mudou: true };
  }
  if ((m = low.match(/^r\s*([1-4])\s*(manual|off|desligar|nao)$/))) {
    const r = `R${m[1]}`;
    delete e.regras[r];
    return { resposta: `✅ *${r}* · manual (fica pro Michel)`, mudou: true };
  }
  if ((m = low.match(/^(todas|todos|tudo|geral)\s*[:=-]?\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%?$/))) {
    const v = num(m[2]);
    for (const r of REGIONAIS) e.regras[r] = { ...e.regras[r], min: v, em: new Date().toISOString() };
    return { resposta: `✅ R1 a R4: aprova com margem do regional ≥ *${pct(v)}*.`, mudou: true };
  }
  if ((m = low.match(/^teto\s*[:=-]?\s*(\d{1,2}(?:[.,]\d{1,2})?|off|sem)\s*%?$/))) {
    e.teto = /off|sem/.test(m[1]) ? null : num(m[1]);
    return { resposta: e.teto == null ? "✅ Sem teto de desconto." : `✅ Desconto acima de *${pct(e.teto)}* sempre fica pro Michel.`, mudou: true };
  }
  if (/^(pausar|pausa|parar|para)$/.test(low)) { e.pausado = true; return { resposta: "⏸️ Robô *pausado*. Tudo fica pro Michel até mandar *ligar*.", mudou: true }; }
  if (/^(ligar|liga|retomar|voltar)$/.test(low)) { e.pausado = false; return { resposta: `▶️ Robô *ligado*.\n\n${textoRegras(e)}`, mudou: true }; }
  if (/^(regras|regra|status)$/.test(low)) return { resposta: textoRegras(e), mudou: false };
  if (/^(ajuda|comandos|help|\?)$/.test(low)) return { resposta: AJUDA, mudou: false };
  return null;
}

// Como fica o regional NO DIA se o pedido for aprovado (base = resumo do dia do regional: venda, lucro, custo, pacote de serviços).
export function projetar(item, base) {
  // base = números do DIA do regional (venda, lucro, custo, pacote de serviços). Margem do portal = lucro / custo.
  // 30/11: regional SEM venda no dia ainda (só usado no aviso; a decisão nunca recebe essa base):
  // margem/serviços atuais não existem; serviços com o pedido = serviços do pedido / valor do pedido (conta exata).
  if (base?.semVenda) {
    const fv0 = Number(item.finalValue) > 0 ? Number(item.finalValue) : (item.products || []).reduce((a, p) => a + (Number(p.finalValue) || 0), 0);
    const sv0 = (item.services || []).reduce((a, s) => a + (Number(s.finalValue) || 0), 0);
    return { semVenda: true, margemAtual: null, margemCom: null, servAtual: null, servCom: fv0 > 0 ? (100 * sv0) / fv0 : null };
  }
  if (!base || !(base.venda > 0) || !(base.custo > 0) || typeof base.lucro !== "number") return null;
  const prods = item.products || [];
  // lucro do item: o do portal; se não vier, valor final − custo
  const lucroItem = (p) => { const v = p.profit; if (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) return Number(v); return (Number(p.finalValue) || 0) - (Number(p.unitCost) || 0) * (Number(p.quantity) || 0); };
  const pl = prods.reduce((a, p) => a + lucroItem(p), 0);
  const pc = prods.reduce((a, p) => a + (Number(p.unitCost) || 0) * (Number(p.quantity) || 0), 0);
  const fv = Number(item.finalValue) > 0 ? Number(item.finalValue) : prods.reduce((a, p) => a + (Number(p.finalValue) || 0), 0);
  const sv = (item.services || []).reduce((a, s) => a + (Number(s.finalValue) || 0), 0);
  return {
    margemAtual: (100 * base.lucro) / base.custo,
    // NÃO dá pra somar o pedido na margem do regional: o custo dos produtos do pedido (unitCost, só o custo do produto)
    // não é a mesma base do custo do resumo de vendas (custoVenda = venda − lucro, com impostos/despesas).
    // Ex. #019966: produtos a 187% sobre o custo unitário vs. 37–42% do regional no resumo. Sem a base certa: null.
    margemCom: null,
    servAtual: (100 * base.pacote) / base.venda,
    servCom: (100 * (base.pacote + sv)) / (base.venda + fv),
  };
}

// Só entra na automação o pedido que APENAS o Ednilson pode liberar (grupo aprovador "... (Apenas Ednilson)").
// Se mais alguém puder aprovar (Gerentes, Regionais, Compras...) ou o portal não disser quem aprova: fica fora (nem avisa).
export function soEdnilson(item) {
  // 01/12 (Gabriel): ACIMA de 20% TUDO passa pelo robô (mesmo sem lista de aprovadores ou se o portal ainda não liberou a decisão)
  // 01/12: o portal às vezes manda o pedido SEM a lista de aprovadores (ex.: "nível 1: margem ainda não disponível pra avaliar")
  // e o robô ignorava (ex.: #036296, 24%). Acima de 20% só o Michel aprova de qualquer jeito -> entra mesmo sem a lista.
  // 28/11 (Gabriel, trocado em 07/12 — ver abaixo): desconto ATÉ 20% era sempre do regional/gerente -> não entrava no robô,
  // mesmo que o portal mande só pro Michel. Só entra desconto ACIMA de 20% (com 2 casas, igual ao aviso).
  // 25/11: acima de 20% passa do limite de gerente (10%) e regional (20%) -> só o Michel pode aprovar (entra), mesmo com eles na lista.
  // 07/12 (Gabriel): ATÉ 20% também entra quando o pedido é EXCLUSIVO do Michel (todos os grupos aprovadores são "(Apenas Ednilson)").
  // Se gerente/regional/compras também puder aprovar, continua fora.
  const desc = Number(item?.discountPercentage);
  if (Number.isFinite(desc) && Math.round(desc * 100) / 100 > 20) return true;
  const gs = item?.evaluation?.approverGroups;
  return Array.isArray(gs) && gs.length > 0 && gs.every((g) => /apenas\s+ednilson/i.test(String(g?.name ?? g?.nome ?? g)));
}

// 25/11 (Gabriel): pedido COM serviço vendido junto pode ter desconto até o "D com serviço" (maxServ, ex.: 27%);
// sem serviço vale o D normal. Margem (M) e serviços (S) não mudam.
export function temServicoVenda(item) { return (item?.services || []).some((x) => (Number(x.finalValue) || 0) > 0); }
// 27/11 (Gabriel): SÓ HOJE (Black Friday) as regras de todos os regionais mudam pra M38 · S8 · D30 com serviço
// (sem serviço continua o D normal, 25%). A partir de 28/11 (data de Salvador) volta sozinho pras regras salvas.
// Só vale pra regional que já tem as 3 regras cadastradas (regional "manual" continua manual).
// servOu (27/11 09:00): serviço passa se o regional JÁ está no S OU se fica no S contando o pedido.
// servServ (27/11 09:51): pedido COM serviço vendido -> serviço mínimo do regional cai de 8% pra 7% (atual OU com o pedido).
const R_BLACK = { min: 38, serv: 8, maxServ: 30, servOu: true, servServ: 7 };
// 28/11: Gabriel pediu repetir as regras da Black (só hoje); 09:35: com serviço na venda, serviço mínimo 6% (era 7%)
const REGRAS_DIA = { "2026-11-27": R_BLACK, "2026-11-28": { ...R_BLACK, servServ: 6 } };
// 27/11 10:32 (Gabriel): SÓ HOJE, todo pedido da automação com desconto até 25% é aprovado direto, mesmo fora de M/S,
// O aviso no grupo sai IGUAL a qualquer aprovado (selos de M/D/S como estão), sem citar essa regra. Acima de 25% segue as regras do dia.
const LIVRE_DIA = { "2026-11-27": 25, "2026-11-28": 25, "2026-12-08": 35 };   // 08/12 (Gabriel): só hoje, até 35% aprova direto (só pedidos do Michel)
// 27/11: desconto, margem e serviços comparados com 2 casas (o que aparece no aviso): 30,004% conta como 30%, 37,996% conta como 38%
const r2 = (n) => Math.round(Number(n) * 100) / 100;
// 29/11 (Gabriel): virou regra fixa — desconto até 25% aprova mesmo sem cumprir M/S (aviso normal no grupo, sem citar a regra).
// Como até 20% nunca entra no robô, na prática vale pros pedidos entre 20,01% e 25%.
// 10/12 10:30 (Gabriel): ATÉ ELE AVISAR, aprova direto até 30% (11:33: subiu pra 35%), sem olhar margem nem serviço (mesmos pedidos de sempre). Pra voltar: 25.
const LIVRE_PADRAO = 35;
const LOJA_LIVRE = { 30: 50, 55: 50 };   // loja → % de desconto que aprova direto (16/12: Bonocô 50% · 18/12: Boca do Rio 50%)
export function livreHoje() { const d = LIVRE_DIA[new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10)]; return typeof d === "number" ? d : LIVRE_PADRAO; }
export function regraHoje(regra) {
  const dia = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), x = REGRAS_DIA[dia];
  if (!x || !regra || ![regra.min, regra.max, regra.serv].every((n) => typeof n === "number")) return regra;
  return { ...regra, ...x };
}
// regra que vale pra ESTE pedido: com serviço vendido junto, o S vira o "S com serviço" (servServ), se houver
export function regraPedido(regra, item) { return temServicoVenda(item) && typeof regra?.servServ === "number" && typeof regra?.serv === "number" ? { ...regra, serv: regra.servServ, servComServ: true } : regra; }
export function descMax(regra, item) { return temServicoVenda(item) && typeof regra?.maxServ === "number" ? Math.max(regra.max, regra.maxServ) : regra?.max; }

// Decide um pedido pendente. item = objeto do portal; regional = "R1".."R4".
export function decidir(item, regional, e, base) {
  // REGRA DE OURO: só APROVA se M, D e S estiverem cadastrados E os 3 forem cumpridos com números confiáveis.
  // Qualquer dado faltando, estranho ou dúvida -> MANUAL (não faz nada no portal; o Michel decide).
  const ok = (n) => typeof n === "number" && Number.isFinite(n);
  const regra = regraPedido(regraHoje(e.regras[regional] || {}), item);
  const desc = item?.discountPercentage;
  if (e.pausado) return { acao: "MANUAL", motivo: "robô pausado" };
  // 16/12 09:50 (Gabriel): lojas do LOJA_LIVRE (30 Bonocô, 55 Boca do Rio) aprovam direto até 50%, sem olhar margem nem serviço — até ele avisar
  { const lj = Number(String(item?.branchCode || "").trim().slice(-3)), lim = LOJA_LIVRE[lj];
    if (typeof lim === "number" && ok(desc) && desc >= 0 && r2(desc) <= lim) return { acao: "APROVAR", livre: true, motivo: `desconto ${pct(desc)} (loja ${lj}: até ${lim}% liberado)` }; }
  { const lv = livreHoje(); if (typeof lv === "number" && ok(desc) && desc >= 0 && r2(desc) <= lv) return { acao: "APROVAR", livre: true, motivo: `desconto ${pct(desc)}` }; }
  if (!REGIONAIS.includes(regional)) return { acao: "MANUAL", motivo: `loja sem regional (${regional || "?"})` };
  if (!ok(regra.min) || !ok(regra.max) || !ok(regra.serv)) return { acao: "MANUAL", motivo: `${regional} sem as 3 regras (M, D e S) cadastradas` };
  if (!ok(desc) || desc < 0 || desc > 100) return { acao: "MANUAL", motivo: "portal não trouxe o % de desconto" };
  // pedido sem custo/lucro dos produtos não dá pra projetar margem
  // só precisa do que entra na conta das 3 regras (custo e lucro dos produtos, valor da venda); item sem custo (brinde) entra normal
  const prods = item.products || [];
  if (!prods.length) return { acao: "MANUAL", motivo: "portal não trouxe os produtos do pedido" };
  const proj = projetar(item, base);
  if (!proj || proj.semVenda) return { acao: "ESPERAR", motivo: "sem os números do dia do regional" };
  // M = margem real do regional no dia (resumo do Universo), sem o pedido: o Universo não dá o custo do pedido
  // na mesma base. S continua contando o pedido (conta exata).
  const margem = proj.margemAtual, serv = proj.servCom;
  // fora da regra: NUNCA reprova — não faz nada no portal e avisa (o Michel decide)
  const fora = (motivo) => ({ acao: "MANUAL", motivo: `fora da regra: ${motivo}` });
  const falhas = [];
  const dmax = descMax(regra, item), dTxt = dmax !== regra.max ? `D${num2(dmax)} (com serviço)` : `D${num2(regra.max)}`;
  if (r2(desc) > dmax) falhas.push(`desconto ${pct(desc)} acima do ${dTxt}`);
  const servAt = proj.servAtual, servPassa = regra.servOu && ok(servAt) && servAt >= 0 && servAt <= 100 && r2(servAt) >= regra.serv;
  if (ok(serv) && r2(serv) < regra.serv && !servPassa) falhas.push(`serviços com o pedido ${pct(serv)} abaixo do S${num2(regra.serv)}`);
  if (ok(margem) && r2(margem) < regra.min) falhas.push(`margem do regional ${pct(margem)} abaixo do M${num2(regra.min)}`);
  if (falhas.length) return fora(falhas.join(" · "));
  if (!ok(margem) || margem <= 0 || margem > 100) return { acao: "MANUAL", motivo: "não deu pra ler com segurança a margem do regional" };
  if (!servPassa && (!ok(serv) || serv < 0 || serv > 100)) return { acao: "MANUAL", motivo: "não deu pra calcular com segurança os serviços do regional com o pedido" };
  return { acao: "APROVAR", motivo: `margem do regional ${pct(margem)} ≥ M${num2(regra.min)} · desconto ${pct(desc)} ≤ ${dTxt} · serviços ${pct(servPassa && !(r2(serv) >= regra.serv) ? servAt : serv)} ≥ S${num2(regra.serv)}` };
}

const brl = (n) => (typeof n === "number" ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—");

// serviços que vieram no próprio pedido (Sorte Dobrada, Garantia...)
export function textoServicosVenda(item) {
  const sv = (item.services || []).filter((x) => (Number(x.finalValue) || 0) > 0 || (Number(x.quantity) || 0) > 0);
  if (!sv.length) return "🛠️ *Sem serviço na venda*";
  const nome = (x) => String(x.description || x.code || "serviço").trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  const total = sv.reduce((a, x) => a + (Number(x.finalValue) || 0), 0);
  const grupo = {};
  for (const x of sv) { const k = nome(x); grupo[k] = (grupo[k] || 0) + (Number(x.quantity) || 1); }
  return `🛠️ *Com serviço:* ${Object.entries(grupo).map(([k, q]) => `${k}${q > 1 ? ` (${q}x)` : ""}`).join(", ")} · ${brl(total)}`;
}

export function textoAviso(item, regional, d, e, resultado, base) {
  const proj = projetar(item, base);
  const ev = item.evaluation || {};
  const g = regraPedido(regraHoje(e.regras[regional] || {}), item);
  const prod = (item.products || []).map((p) => p.description || p.name || p.productName).filter(Boolean)[0];
  const foraRegra = d.acao === "MANUAL" && /^fora da regra/.test(d.motivo);
  const cab = d.acao === "APROVAR"
    ? (resultado === "ok" ? "✅ *APROVADO*" : "❌ *NÃO CONSEGUI APROVAR* — aprove no portal")
    : foraRegra ? "⛔ *NÃO LIBERADO* — fica pro Michel" : "⏳ *FICA PRO MICHEL*";
  const L = "━━━━━━━━━━━━━━";
  const out = [
    cab,
    "",
    `*#${item.orderNumber}* · *${regional || "?"}*`,
    `🏬 ${String(item.branchName || item.branchCode).replace(/^BAIANAO\s*\/\s*/i, "")}`,
    prod ? `📦 ${String(prod).slice(0, 45)}` : null,
    `💸 ${brl(item.discountValue)} de desconto`,
    textoServicosVenda(item),
  ];
  const temRegras = [g.min, g.max, g.serv].every((n) => typeof n === "number");
  const mc = proj?.margemAtual, sc = proj?.servCom, dc = item.discountPercentage;
  const ok2 = (n) => typeof n === "number" && Number.isFinite(n);
  if (temRegras && typeof mc === "number" && typeof sc === "number") {
    const linha = (ok, nome, valor, lim) => `${ok ? "✅" : "❌"} ${nome}: *${pct(valor)}*  _(${lim})_`;
    out.push("", L, `*REGRAS DO ${regional}*`,
      linha(r2(dc) <= descMax(g, item), "Desconto", dc, `máx. ${num2(descMax(g, item))}%${descMax(g, item) !== g.max ? " com serviço" : ""}`),
      linha(r2(mc) >= g.min, "Margem", mc, `mín. ${num2(g.min)}%`),
      linha(r2(sc) >= g.serv || (g.servOu && r2(proj.servAtual) >= g.serv), "Serviços", proj.servAtual, `mín. ${num2(g.serv)}%${g.servComServ ? " com serviço" : ""}`),
      L,
      `_Serviços do ${regional} no dia se este pedido for aprovado: ${pct(sc)}_`);
  } else if (temRegras && ok2(dc)) {
    // 30/11: sem margem/serviços do regional (sem venda no dia ainda, ou portal não deu os números): mostra o que tem
    const dmx = descMax(g, item);
    const falta = proj?.semVenda ? "sem venda no dia ainda" : "portal não trouxe";
    out.push("", L, `*REGRAS DO ${regional}*`,
      `${r2(dc) <= dmx ? "✅" : "❌"} Desconto: *${pct(dc)}*  _(máx. ${num2(dmx)}%${dmx !== g.max ? " com serviço" : ""})_`,
      `⚪ Margem: *${falta}*  _(mín. ${num2(g.min)}%)_`,
      `⚪ Serviços: *${falta}*  _(mín. ${num2(g.serv)}%${g.servComServ ? " com serviço" : ""})_`,
      L);
    if (typeof sc === "number") out.push(`_Serviços do ${regional} no dia se este pedido for aprovado: ${pct(sc)}_`);
    if (!d.livre && d.acao !== "APROVAR") out.push("", `📝 ${d.motivo}`);
  } else {
    if (!d.livre) out.push("", `📝 ${d.motivo}`);
    if (regional && REGIONAIS.includes(regional) && !temRegras) out.push("", `👉 Pra o robô decidir o ${regional}, mande: *${regional} - M40 - D20 - S7*`);
  }
  if (d.acao === "APROVAR" && resultado !== "ok") out.push("", `📝 ${d.motivo}`);
  // não aprovado por motivo que NÃO é regra (dado faltando etc.): mostra o motivo
  else if (d.acao !== "APROVAR" && !foraRegra && temRegras && typeof mc === "number" && typeof sc === "number") out.push("", `⚠️ *Por que não aprovei:* ${d.motivo}`);
  return out.filter((x) => x !== null).join("\n");
}

// Lê os pedidos de uma mensagem do grupo LIBERAÇÃO DESCONTO ("Filial: 33 / Pedido: 036403 / ...").
// Uma mensagem pode ter mais de um pedido. Retorna [{ pedido: "36403", filial: "33" | null }] (sem zeros à esquerda).
export const semZero = (s) => String(s ?? "").trim().replace(/^0+(?=\d)/, "");
export function lerPedidos(texto) {
  const t = String(texto || "").replace(/\*/g, "");
  const filiais = [...t.matchAll(/filial\s*[:\-]?\s*(\d{1,7})/gi)].map((m) => semZero(m[1]));
  const peds = [...t.matchAll(/pedido\s*[:\-#nº°.]*\s*(\d{4,7})/gi)].map((m) => semZero(m[1]));
  return peds.map((pedido, i) => ({ pedido, filial: filiais[i] ?? filiais[0] ?? null }));
}
// o pedido do grupo bate com o item do portal? (número do pedido; e a filial, se informada)
export function bate(sol, item) {
  if (semZero(item.orderNumber) !== sol.pedido) return false;
  if (!sol.filial) return true;
  const b = semZero(String(item.branchCode || "").trim().slice(-3));
  return b === sol.filial || semZero(String(item.branchCode || "").trim()).endsWith(sol.filial);
}
