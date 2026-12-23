// Robô de descontos do Michel — roda o dia todo no GitHub Actions (07h–23h de Salvador).
// Fluxo (igual ao de hoje, só que automático):
//   1. lê direto os "Orçamentos para aprovação" pendentes do Michel no portal, a cada ~15 s (não espera o grupo);
//   3. aplica a regra de margem do regional que vocês mandaram no WhatsApp;
//   4. aprova/reprova no portal e manda o detalhe no grupo DETALHAMENTO APROVAÇÕES BAIANAO (Gabriel + Ednilson).
//   O robô NUNCA escreve no grupo LIBERAÇÃO DESCONTO: só lê.
// O que não cumpre as 3 regras fica pro Michel (o regional pede no LIBERAÇÃO DESCONTO como antes). Registro público: só contagens.
import { abrirPortal } from "./portal.js";
import { carregar, salvar } from "./estado.js";
import { zap } from "./zap.js";
import { comando, decidir, regionalDe, textoAviso, textoRegras, lerPedidos, bate, soEdnilson, REGIONAIS } from "./regras.js";
import { textoBoletim, BOLETIM_HORAS, textoJanela, textoDia, JANELA_HORAS, FOTO_HORAS, textoLeads, LEADS_HORAS } from "./boletim.js";
import { detalheLojas, leadsLojas } from "./painel-snap.js";
import { execFile } from "node:child_process";
import fsG from "node:fs";

const CICLO = 15000;
const SIMULAR = process.env.SIMULAR === "1"; // teste: lê e avisa o que faria, sem mexer no portal nem no grupo
const GRUPO = process.env.GRUPO_LIBERACAO || "LIBERAÇÃO DESCONTO";
const GRUPO_AVISOS = process.env.GRUPO_AVISOS || "DETALHAMENTO APROVAÇÕES BAIANAO"; // grupo Gabriel + Ednilson: detalhes e comandos
const ESPERA_PORTAL = 3 * 60e3;   // pedido do grupo que não aparece nos pendentes do Michel em 3 min: avisa (com o histórico)
const VALIDADE = 4 * 3600e3;      // pedido do grupo vale 4h
const DURACAO = Number(process.env.DURACAO_MIN || 340) * 60e3;
const INICIO = Date.now();
const bahia = () => new Date(Date.now() - 3 * 3600e3);
const hoje = () => bahia().toISOString().slice(0, 10);
const hora = () => bahia().getUTCHours();
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const DEST = ["eu", ...(process.env.AVISAR_ED === "1" && process.env.EDNILSON_NUM ? [process.env.EDNILSON_NUM] : [])];
const ED = (process.env.EDNILSON_NUM || "").replace(/\D/g, "").replace(/^(?!55)/, "55");

if (hora() < 7) { console.log("Fora do horário (07h–23h)"); process.exit(0); }

const est = await carregar();
// 30/11: depois das 23h só roda se o resumo do dia ainda não saiu (ex.: turno caiu antes das 23h) — manda o resumo e sai
const SO_RESUMO = hora() >= 23;
if (SO_RESUMO && (SIMULAR || est.resumo === hoje())) { console.log("Fora do horário (07h–23h)"); process.exit(0); }
if (SO_RESUMO) console.log("▶ Resumo do dia pendente: só vou mandar o resumo");
est.solicitados ||= {};
// 27/11: contagem do dia pro resumo — pedidos "só do Michel" (só Michel aprova ou desconto > 20%) que passaram no Universo e os aprovados pelo robô, por regional
function diaPedidos() {
  if (est.diaPedidos?.dia === hoje()) return est.diaPedidos;
  // 16/12: guarda o resumo do dia que acabou (chegaram/aprovados por regional) pra Gestão mostrar qualquer data
  if (est.diaPedidos?.dia) { const conta = (o) => { const c = {}; for (const r of Object.values(o || {})) c[r] = (c[r] || 0) + 1; return c; };
    est.diasPedidos ||= {}; est.diasPedidos[est.diaPedidos.dia] = { e: conta(est.diaPedidos.ids), a: conta(est.diaPedidos.aprov) };
    for (const d of Object.keys(est.diasPedidos).sort().slice(0, -120)) delete est.diasPedidos[d]; }
  const ini = Date.parse(`${hoje()}T03:00:00Z`); // 00h de Salvador
  est.diaPedidos = { dia: hoje(), ids: {}, aprov: {} };
  // começo da contagem no meio do dia: aproveita o que o robô já tinha registrado hoje
  for (const [id, t] of Object.entries(est.avisados || {})) if (t >= ini) est.diaPedidos.ids[id] = "?";
  for (const h of est.historico || []) if (h.tipo === "APROVADO" && h.t >= ini) est.diaPedidos.aprov[`p${h.pedido}`] = h.reg || "?";
  return est.diaPedidos;
}
// Ajustes de regra pedidos fora do grupo (aplicados uma vez só; o id fica salvo no estado)
est.ajustes ||= [];
const AJUSTES = [
  // 25/11: Gabriel pediu desconto máximo de 27% quando o pedido tiver serviço vendido junto (sem serviço continua o D atual)
  { id: "2026-11-25-dserv27", aplicar: (e) => { let n = 0; for (const r of Object.keys(e.regras)) if (typeof e.regras[r]?.max === "number") { e.regras[r].maxServ = 27; n++; } return n; } },
  // 24/11: Gabriel pediu desconto máximo de 20% -> 25% (sem mexer pelo grupo)
  { id: "2026-11-24-d20-d25", aplicar: (e) => { let n = 0; for (const r of Object.keys(e.regras)) if (e.regras[r]?.max === 20) { e.regras[r].max = 25; e.regras[r].em = new Date().toISOString(); n++; } return n; } },
  // (aplicado por último) 29/11: Gabriel pediu a exceção de serviço permanente em 30% (era 27%): com serviço na venda, desconto até 30% (M e S iguais)
  { id: "2026-11-29-dserv30", aplicar: (e) => { let n = 0; for (const r of Object.keys(e.regras)) if (typeof e.regras[r]?.maxServ === "number") { e.regras[r].maxServ = 30; e.regras[r].em = new Date().toISOString(); n++; } return n; } },
];
let ajustouAgora = false;
for (const a of AJUSTES) if (!est.ajustes.includes(a.id)) { const n = a.aplicar(est); est.ajustes.push(a.id); ajustouAgora = true; console.log(`✅ Ajuste ${a.id}: ${n} regional(is)`); }
console.log(`▶ Regras carregadas (${Object.keys(est.regras).length} regionais com regra${est.pausado ? ", pausado" : ""})`);
let sujo = ajustouAgora, acordar = null, grupoId = null, avisosId = null, avisosEm = 0;
let wa = null; const antes = [];
const avisar = (t0, ok) => { const t = SIMULAR ? `🧪 *SIMULAÇÃO* (nada foi feito no portal)\n${t0}` : t0; (avisosId ? [avisosId] : DEST).forEach((d, i) => (wa ? wa.enviar(d, t, undefined, i === 0 ? ok : undefined) : antes.push([d, t]))); };

function mensagem(txt, info) {
  // pedido novo no grupo LIBERAÇÃO DESCONTO
  if (grupoId && info.jid === grupoId) return; // grupo LIBERAÇÃO: o robô não usa mais (lê direto do portal)
  if (false) {
    const ps = lerPedidos(txt);
    for (const p of ps) {
      est.solicitados[p.pedido] = { ...p, t: Date.now(), msg: { key: info.msg.key, message: { conversation: txt.slice(0, 600) } } };
      console.log("▶ Pedido recebido no grupo");
    }
    if (ps.length) { sujo = true; acordar?.(); }
    return;
  }
  // comandos: no grupo de avisos (Gabriel + Michel), na conversa "você mesmo", ou vindos do Michel
  const doEd = ED && !info.fromMe && info.de.includes(ED);
  const doGrupoAvisos = avisosId && info.jid === avisosId;
  if (!info.conversaComigo && !doEd && !doGrupoAvisos) return;
  // uma regra por linha (pode mandar as 4 numa mensagem só)
  const linhas = String(txt).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const rs = linhas.map((l) => [l, comando(l, est)]).filter(([, r]) => r);
  if (!rs.length) return;
  console.log(`▶ Comando recebido (${rs.length})`);
  let mudou = false;
  for (const [l, r] of rs) if (r.mudou) { mudou = true; est.historico.push({ t: Date.now(), tipo: "comando", txt: l.slice(0, 40), quem: doEd ? "ed" : "eu" }); }
  if (mudou) { sujo = true; acordar?.(); }
  // várias regras: responde com o quadro completo (fica claro o que ficou valendo)
  avisar(rs.length > 1 && mudou ? textoRegras(est) : rs.map(([, r]) => r.resposta).join("\n"));
}
const cedo = [];
wa = await zap({ onTexto: (txt, info) => (grupoId === null ? cedo.push([txt, info]) : mensagem(txt, info)) });
grupoId = await wa.grupo(GRUPO).catch(() => null);
async function acharAvisos() {
  avisosEm = Date.now();
  const id = await wa.grupo(GRUPO_AVISOS).catch(() => null);
  if (id && id !== avisosId) { avisosId = id; console.log("✅ Grupo de avisos encontrado"); return true; }
  return false;
}
await acharAvisos();
if (!avisosId) avisar(`⚠️ *Robô de descontos*: ainda não achei o grupo "${GRUPO_AVISOS}". Enquanto isso, os avisos vêm aqui.`);
if (!grupoId) grupoId = undefined; // o grupo LIBERAÇÃO não é mais necessário: o robô lê direto do portal
else console.log("✅ Grupo de liberação encontrado");
for (const [t, i] of cedo.splice(0)) mensagem(t, i);
for (const [d, t] of antes.splice(0)) wa.enviar(d, t);
// 02/12: mensagens que não chegaram no grupo no turno anterior (WhatsApp com criptografia quebrada) → reenviadas agora
const REENVIO = "🔁 _reenvio (não tinha chegado)_";
if (!SIMULAR && est.reenviar?.length) {
  // 10/12: tira o cabeçalho de reenvio que já tiver (empilhava "reenvio" a cada turno), não repete texto e reenvia uma vez só
  const vistos = new Set(), rs = est.reenviar.splice(0).map((r) => ({ ...r, texto: String(r.texto).split("\n").filter((l) => !l.includes("reenvio (não tinha chegado)")).join("\n") }))
    .filter((r) => r.texto.trim() && !vistos.has(r.texto) && vistos.add(r.texto)).slice(-5); sujo = true;
  console.log(`🔁 reenviando ${rs.length} mensagem(ns) que não chegaram no grupo`);
  for (const r of rs) wa.enviar(avisosId || r.para, `${REENVIO}\n${r.texto}`);
}

if (!SIMULAR && est.dia !== hoje()) {
  est.dia = hoje(); sujo = true;
  avisar(`🤖 *Robô de descontos ligado* (${hoje().split("-").reverse().join("/")})\nLeio direto os pendentes do Michel no portal.\n\n${textoRegras(est)}\n\nMande *ajuda* pra ver os comandos.`);
}

const visto = new Set(), primeiraVez = {};
let falhasSenha = 0;
let portal = null, filial = {}, filiaisEm = 0, falhas = 0, avisoFalhaEm = 0;
const tentativas = {}, cont = { aprov: 0, reprov: 0, manual: 0 };
// números do DIA por regional (margem e serviços): atualiza a cada 3 min em paralelo (não segura a decisão)
const serv = { regs: {}, em: 0, carregando: false, tentou: 0, semVenda: [], semVendaDia: null, semVendaEm: 0 };
function atualizarServicos() {
  if (serv.carregando || !portal || Date.now() - serv.tentou < 3 * 60e3) return; // números do dia: relê a cada 3 min
  serv.carregando = true; serv.tentou = Date.now();
  portal.numerosDia().then(({ regs: r, semVenda, dia, lido }) => {
    if (lido) { serv.semVenda = semVenda; serv.semVendaDia = dia; serv.semVendaEm = Date.now(); }
    if (Object.keys(r).length) { serv.regs = r; serv.em = Date.now(); console.log("✅ Números do dia dos regionais atualizados"); }
  })
    .catch((e) => { serv.tentou = Date.now() - 2 * 60e3; console.log("⚠️ números do dia não lidos:", String(e.message).slice(0, 80)); })
    .finally(() => { serv.carregando = false; });
}
// só vale número do DIA de hoje e lido há menos de 15 min
// 30/11: regional ainda sem venda no dia (leitura recente) -> base zerada SÓ pro aviso (a decisão continua usando servDe)
const baseAviso = (reg) => servDe(reg) || (serv.semVenda?.includes(reg) && Date.now() - serv.semVendaEm < 15 * 60e3 && serv.semVendaDia === hoje() ? { dia: hoje(), venda: 0, pacote: 0, semVenda: true } : null);
const servDe = (reg) => { const b = serv.regs[reg]; return b && Date.now() - serv.em < 15 * 60e3 && b.dia === new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) ? b : null; };

// Lojas abaixo de R$ 5 mil nas últimas 2h (pro Michel, 11h–21h): fotografa a venda do dia de cada loja às 9, 11 ... 21h
// e compara com a foto de 2h antes. Fotos ficam no estado criptografado (sobrevivem à troca de turno).
const jan = { carregando: false, tentou: 0, avisou: null };
let nomeLoja = {};
function janela() {
  const h = hora(), min = bahia().getUTCMinutes();
  if (SIMULAR || !portal || !FOTO_HORAS.includes(h)) return;
  if (est.fotos?.dia !== hoje()) { est.fotos = { dia: hoje() }; }
  const chave = `${hoje()}-${h}`;
  if (est.fotos[h]) {
    if (!JANELA_HORAS.includes(h) || est.janela === chave) return;
    if (jan.enviando) return;
    jan.enviando = true;
    // leitura sem o detalhe (vendido/devolução/pedidos): completa com a publicação do painel daquele horário
    const completa = async (hh) => {
      const f = est.fotos[hh]; if (!f || Object.values(f).every((x) => typeof x === "object")) return;
      const alvo = est.fotos.t?.[hh] || Date.parse(`${hoje()}T${String(hh).padStart(2, "0")}:01:00-03:00`);
      const s = await detalheLojas(alvo, hoje());
      for (const n of Object.keys(f)) if (typeof f[n] === "number") f[n] = { v: f[n], ...(s.lojas[n] || { b: 0, d: 0, p: 0 }) }; // loja fora do painel = nenhuma venda até ali
      sujo = true;
    };
    Promise.allSettled([completa(h)]).then((r) => {
      for (const x of r) if (x.status === "rejected") console.log("⚠️ detalhe das lojas não completado:", String(x.reason?.message || x.reason).slice(0, 80));
      const info = {};
      for (const n of Object.keys(est.fotos[h])) info[n] = { reg: est.fotos.reg?.[n], nome: nomeLoja[n] || `Loja ${n}` };
      wa.enviar(ED || "eu", textoDia(est.fotos[h], info, h)); // 24/11: venda do DIA (não das últimas 2h), de 2 em 2h
      est.janela = chave; sujo = true;
      console.log(`✅ Lojas abaixo de 5 mil (${h}h) enviado`);
    }).finally(() => { jan.enviando = false; });
    return;
  }
  if (min >= 50) { if (jan.avisou !== chave) { jan.avisou = chave; console.log(`⚠️ leitura das ${h}h não feita`); } return; }
  if (jan.carregando || Date.now() - jan.tentou < 60e3) return;
  jan.carregando = true; jan.tentou = Date.now();
  portal.lojasHoje().then((ls) => {
    if (!ls.length) throw new Error("portal não trouxe as lojas");
    est.fotos.reg ||= {};
    const foto = {};
    for (const l of ls) { foto[l.num] = l.venda; const r = regionalDe(l.regional); if (/^R[1-4]$/.test(r || "")) est.fotos.reg[l.num] = r; }
    est.fotos[h] = foto; (est.fotos.t ||= {})[h] = Date.now(); sujo = true;
    console.log(`✅ Leitura das lojas (${h}h)`);
  }).catch((e) => console.log("⚠️ leitura das lojas falhou:", String(e.message).slice(0, 80)))
    .finally(() => { jan.carregando = false; });
}

// Boletim pro Michel de 2 em 2 horas (parcial do DIA: margem / serviços por regional). Roda em paralelo, sem segurar as aprovações;
// tenta de novo a cada 2 min até :50 da hora; "est.boletim" evita mandar 2x (inclusive na troca de turno).
const bol = { carregando: false, tentou: 0, avisou: null };
// Lojas com menos de 3 contatos com leads NO DIA (pro Michel, 11h/14h/17h/20h). Contatos vêm do painel de vendas
// (Painel Vendas Leads do Universo, lido a cada ~1 min): usa o acumulado do dia publicado na hora cheia.
// Não usa o portal do Michel. "est.leads" evita mandar 2x (inclusive na troca de turno). 1ª vez: cópia pro Gabriel conferir.
const ld = { carregando: false, tentou: 0, avisou: null };
function leadsJanela() {
  const h = hora(), min = bahia().getUTCMinutes(), chave = `${hoje()}-${h}`;
  if (SIMULAR || !LEADS_HORAS.includes(h) || est.leads === chave || ld.carregando || Date.now() - ld.tentou < 60e3) return;
  if (min >= 50) { if (ld.avisou !== chave) { ld.avisou = chave; wa.enviar("eu", `⚠️ *Lojas com menos de 3 contatos de leads (${h}h)* não saiu pro Michel: o painel não respondeu.`); } return; }
  ld.carregando = true; ld.tentou = Date.now();
  const alvo = (hh) => Date.parse(`${hoje()}T${String(hh).padStart(2, "0")}:00:30-03:00`);
  leadsLojas(alvo(h), hoje()).then((g) => {
    const t = textoLeads(g.contatos, g.abertas, h);
    wa.enviar(ED || "eu", t);
    if (!est.leadsTeste) { wa.enviar("eu", `🧪 *Cópia pra você conferir — o Michel recebeu agora:*\n\n${t}`); est.leadsTeste = Date.now(); }
    est.leads = chave; sujo = true;
    console.log(`✅ Lojas com menos de 3 contatos de leads (${h}h) enviado`);
  }).catch((e) => console.log("⚠️ leads das lojas falhou:", String(e.message).slice(0, 80)))
    .finally(() => { ld.carregando = false; });
}

function boletim() {
  const h = hora(), min = bahia().getUTCMinutes(), chave = `${hoje()}-${h}`;
  // 27/11 ~10:22: Gabriel pediu a parcial de AGORA com o GERAL real, só pra ele (uma vez só; o Michel não recebe)
  if (!SIMULAR && portal && hoje() === "2026-11-27" && !est.ajustes.includes("parcial-agora-2026-11-27") && !bol.carregando && Date.now() - bol.tentou > 60e3) {
    bol.carregando = true; bol.tentou = Date.now();
    portal.resumoDia().then((r) => {
      const t = textoBoletim(r, h);
      if (!t) throw new Error("números dos regionais incompletos");
      const hm = bahia().toISOString().slice(11, 16).replace(":", "h");
      wa.enviar("eu", t.replace(/Parcial do dia — \d+h/, `Parcial do dia — ${hm}`));
      est.ajustes.push("parcial-agora-2026-11-27"); sujo = true;
      console.log("✅ Parcial de agora enviada pro Gabriel");
    }).catch((e) => console.log("⚠️ parcial de agora não saiu:", String(e.message).slice(0, 80))).finally(() => { bol.carregando = false; });
    return;
  }
  // 1ª vez: manda uma prévia só pro Gabriel ("você mesmo") pra ele conferir antes do Michel receber
  if (!SIMULAR && portal && !est.boletimTeste && !bol.carregando && Date.now() - bol.tentou > 2 * 60e3 && h >= 10 && h < 23) {
    bol.carregando = true; bol.tentou = Date.now();
    portal.resumoDia().then((r) => {
      const t = textoBoletim(r, h);
      if (!t) throw new Error("números dos regionais incompletos");
      wa.enviar("eu", `🧪 *Prévia do boletim que o Michel vai receber de 2 em 2h (10h às 22h)*\n\n${t}`);
      est.boletimTeste = Date.now(); sujo = true;
      console.log("✅ Prévia do boletim enviada pro Gabriel");
    }).catch((e) => console.log("⚠️ prévia não saiu:", String(e.message).slice(0, 80))).finally(() => { bol.carregando = false; });
    return;
  }
  if (SIMULAR || !portal || !BOLETIM_HORAS.includes(h) || est.boletim === chave) return;
  if (min >= 50) {
    if (bol.avisou !== chave) { bol.avisou = chave; wa.enviar("eu", `⚠️ *Boletim margem/serviços das ${h}h* não saiu pro Michel (portal não respondeu). Sigo tentando na próxima.`); }
    return;
  }
  if (bol.carregando || Date.now() - bol.tentou < 2 * 60e3) return;
  bol.carregando = true; bol.tentou = Date.now();
  portal.resumoDia().then((r) => {
    const t = textoBoletim(r, h);
    if (!t) throw new Error("números dos regionais incompletos");
    wa.enviar(ED || "eu", t);
    est.boletim = chave; sujo = true;
    console.log(`✅ Boletim das ${h}h enviado${ED ? "" : " (sem EDNILSON_NUM: foi pra você)"}`);
  }).catch((e) => console.log("⚠️ boletim não saiu:", String(e.message).slice(0, 80)))
    .finally(() => { bol.carregando = false; });
}

// 12/12: "Vendas de hoje por regional" pro grupo Gestores de loja Baianão — sai pelo WhatsApp do robô (já conectado),
// às 9, 11, 13, 15, 17, 19h e 20:12. Imagens montadas por src/gestores.js com a coleta do painel (ramo dados-raw).
// Tenta de novo a cada 2 min até :45 da hora; "est.gestores" evita mandar 2x (inclusive na troca de turno).
const GESTORES = "Gestores de loja Baianão", GEST_HORAS = [[9, 0], [11, 0], [13, 0], [15, 0], [17, 0], [19, 0], [20, 12]];
const ge = { carregando: false, tentou: 0, avisou: null, id: null };
const roda = (cmd, args, opt = {}) => new Promise((ok, erro) => execFile(cmd, args, { timeout: 240e3, ...opt }, (e, so, se) => (e ? erro(new Error(`[${e.code}] ` + String(se || so || e.message).slice(-200))) : ok(so))));
function gestores() {
  const b = bahia(), h = b.getUTCHours(), min = b.getUTCMinutes();
  let slot = GEST_HORAS.find(([hh, mm]) => hh === h && min >= mm && min < mm + 45);
  // 1ª vez: um teste só pro Gabriel (no WhatsApp dele mesmo), pra conferir antes do primeiro envio de verdade
  const teste = !est.gestoresTeste && !est.gestores && h >= 8 && h < 23 && !slot;
  if (teste) slot = [h, min];
  if (SIMULAR || !slot || ge.carregando || Date.now() - ge.tentou < 2 * 60e3) return;
  const chave = teste ? "teste" : `${hoje()}-${slot[0]}:${slot[1]}`;
  if (!teste && est.gestores === chave) return;
  ge.carregando = true; ge.tentou = Date.now();
  (async () => {
    ge.id ||= await wa.grupo(GESTORES);
    if (!ge.id && !teste) throw new Error(`o número do robô não está no grupo "${GESTORES}"`);
    // 12/12: usa o dados.enc do painel (ramo dados, ~1 min) e só manda com números do próprio horário (19h → venda até 19h)
    await roda("git", ["fetch", "-q", "--depth", "1", "origin", "dados"], { cwd: ".." });
    fsG.writeFileSync("/tmp/dados.enc", await roda("git", ["show", "FETCH_HEAD:dados.enc"], { cwd: "..", maxBuffer: 200e6 }));
    await roda("node", ["src/ler-raw.js", "/tmp/dados.enc", "/tmp/dados.json"], { env: { ...process.env, SENHA: process.env.DADOS_CHAVE || process.env.SENHA } });
    await roda("git", ["fetch", "-q", "--depth", "1", "origin", "dados-raw"], { cwd: ".." });
    fsG.writeFileSync("/tmp/raw.enc", await roda("git", ["show", "FETCH_HEAD:raw.enc"], { cwd: "..", maxBuffer: 200e6 }));
    await roda("node", ["src/ler-raw.js", "/tmp/raw.enc", "/tmp/raw.json"], { env: { ...process.env, SENHA: process.env.DADOS_CHAVE || process.env.SENHA } });
    fsG.rmSync("/tmp/gestores", { recursive: true, force: true });
    const minAgora = teste ? "" : `${hoje()}T${String(slot[0]).padStart(2, "0")}:${String(slot[1]).padStart(2, "0")}:00-03:00`;
    try { await roda("node", ["src/gestores.js", "/tmp/dados.json", "/tmp/gestores", "/tmp/raw.json"], { env: { ...process.env, MIN_AGORA: minAgora } }); }
    catch (e) { if (/^\[3\]/.test(e.message)) { ge.tentou = Date.now() - 2 * 60e3 + 20e3; throw new Error("números do painel ainda de antes do horário (tento em 20 s)"); } throw e; }
    const info = JSON.parse(fsG.readFileSync("/tmp/gestores/gestores.json", "utf8"));
    const LID = { R1: "UARA", R2: "DIEGO", R3: "ALEXANDRE", R4: "ROGÉRIO" };
    for (const r of ["R1", "R2", "R3", "R4"]) if (fsG.existsSync(`/tmp/gestores/gestores-${r}.png`))
      wa.enviar(teste ? "eu" : ge.id, { image: fsG.readFileSync(`/tmp/gestores/gestores-${r}.png`), caption: `${teste ? "🧪 *TESTE (só você recebeu)* · " : ""}📊 *${r} · ${LID[r]}* — vendas de hoje, ${info.data} às ${info.hhmm}` });
    if (teste) { est.gestoresTeste = Date.now(); wa.enviar("eu", ge.id ? `🧪 Teste dos gestores ok. O grupo "${GESTORES}" foi achado: o 1º envio de verdade sai no próximo horário.` : `⚠️ Teste dos gestores ok, mas o número do robô NÃO está no grupo "${GESTORES}".`); }
    else est.gestores = chave;
    sujo = true;
    console.log(`✅ Gestores (${chave}) enviado`);
  })().catch((e) => {
    console.log("⚠️ gestores falhou:", String(e.message).slice(0, 160));
    if (min >= slot[1] + 40 && ge.avisou !== chave) { ge.avisou = chave; wa.enviar("eu", `⚠️ *Vendas de hoje por regional (${slot[0]}h)* não saiu pros gestores: ${String(e.message).slice(0, 120)}`); }
  }).finally(() => { ge.carregando = false; });
}

// 14/12 (Gabriel): "Vendas do dia até o momento" — print da tela Vendas Lojas do Universo (cartões + Resultado por
// Regional, dia de hoje) pro grupo LÍDERES REGIONAL às 10, 12, 14, 16, 18, 20 e 22h, pelo WhatsApp do robô.
// O print é tirado NA HORA do envio (não usa dado guardado); tenta de novo a cada 2 min até :30 e avisa o Gabriel se falhar.
const LIDERES = "LÍDERES REGIONAL", LID_HORAS = [8, 10, 12, 14, 16, 18, 20, 22];   // 8h = "META DO DIA" (14/12, Gabriel)
const lp = { rodando: false, tentou: 0, avisou: null, id: null };
function lideresPrint() {
  const b = bahia(), h = b.getUTCHours(), min = b.getUTCMinutes();
  const slot = LID_HORAS.includes(h) && (min < 30 || h === 8), teste = !slot && !est.lideresTeste && h >= 8 && h < 23;   // 1ª vez: teste só pro Gabriel
  if (SIMULAR || !portal || !(slot || teste) || lp.rodando || Date.now() - lp.tentou < 2 * 60e3) return;
  const chave = teste ? "teste" : `${hoje()}-${h}`;
  if (!teste && est.lideresPrint === chave) return;
  lp.rodando = true; lp.tentou = Date.now();
  (async () => {
    lp.id ||= await wa.grupo(LIDERES);
    if (!lp.id && !teste) throw new Error(`o número do robô não está no grupo "${LIDERES}"`);
    const png = await portal.printRegional(hoje());
    const agora = bahia(), hh = `${String(agora.getUTCHours()).padStart(2, "0")}:${String(agora.getUTCMinutes()).padStart(2, "0")}`;
    wa.enviar(teste ? "eu" : lp.id, { image: png, caption: `${teste ? "🧪 *TESTE (só você recebeu)* · " : ""}${h === 8 && !teste ? `🎯 *META DO DIA* — ${hoje().split("-").reverse().slice(0, 2).join("/")}` : `📊 *Vendas de hoje até agora* — ${hoje().split("-").reverse().slice(0, 2).join("/")} às ${hh}`}\n_Universo Baianão · Vendas Lojas_` });
    if (teste) { est.lideresTeste = Date.now(); wa.enviar("eu", lp.id ? `🧪 Teste do print dos líderes ok. Grupo "${LIDERES}" achado: o 1º envio de verdade sai às ${LID_HORAS.find((x) => x > h) ?? 10}h.` : `⚠️ Print ok, mas o número do robô NÃO está no grupo "${LIDERES}".`); }
    else est.lideresPrint = chave;
    sujo = true;
    console.log(`✅ Líderes (${chave}) enviado`);
  })().catch((e) => {
    console.log("⚠️ print dos líderes falhou:", String(e.message).slice(0, 160));
    if (!teste && min >= 20 && lp.avisou !== chave) { lp.avisou = chave; wa.enviar("eu", `⚠️ *Vendas de hoje (${h}h)* não saiu pros líderes: ${String(e.message).slice(0, 120)}`); }
  }).finally(() => { lp.rodando = false; });
}

// 16/12: "Produto do dia" (Quarta Dobrada) pelo WhatsApp do robô. Config em relatorios/produto-dia.json (lida a cada vez);
// o texto é montado por src/produto-dia.js (SO_TEXTO=1) com o dados.enc do painel. Uma vez por hora, até :40.
const pd = { rodando: false, tentou: 0, avisou: null };
// 23/12 (Gabriel): "toda quarta o produto correto entra em baianao.com.br/pages/quarta-dobrada" — o robô lê o 1º produto
// da página, pega o nome/modelo/kit e acha os códigos do Universo pelo nome (linhas de venda da coleta). Se não achar, usa o
// produto-dia.json e avisa no grupo.
const norm = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
async function quartaDoSite() {
  const pg = await (await fetch("https://baianao.com.br/pages/quarta-dobrada", { headers: { "user-agent": "Mozilla/5.0" } })).text();
  const h = (pg.match(/\/products\/([a-z0-9-]+)\?variant=/) || pg.match(/\/products\/([a-z0-9-]+)/) || [])[1];
  if (!h) throw new Error("não achei produto na página da Quarta Dobrada");
  const pr = await (await fetch(`https://baianao.com.br/products/${h}.js`, { headers: { "user-agent": "Mozilla/5.0" } })).json();
  const titulo = String(pr.title || h), skus = (pr.variants || []).map((v) => v.sku).filter(Boolean);
  const desc = String(pr.description || "").replace(/<[^>]+>/g, " ");
  const modelo = norm((desc.match(/Modelo:\s*([A-Za-zÀ-ú0-9 ]{3,30}?)(?:\s{2,}|\s*(?:Cor|Marca|Dimens|Material|Medida|Linha)\b|$)/i) || [])[1] || "").trim();
  const porKit = Number((titulo.match(/^\s*kit\s*(?:com\s*)?(\d+)/i) || [])[1]) || 1;
  const fora = new Set(["KIT", "COM", "PARA", "PORTA", "PORTAS", "MOVEIS", "MOVEL", "UNIDADES", "UNIDADE", "GAVETA", "GAVETAS", ...norm(pr.vendor).split(/\W+/)]);
  const toks = norm(titulo).split(/[^A-Z0-9]+/).filter((w) => w.length >= 4 && !fora.has(w) && w !== modelo && !/^\d+$/.test(w)).map((w) => w.replace(/S$/, ""));
  await roda("git", ["fetch", "-q", "--depth", "1", "origin", "dados-raw"], { cwd: ".." });
  fsG.writeFileSync("/tmp/raw.enc", await roda("git", ["show", "FETCH_HEAD:raw.enc"], { cwd: "..", maxBuffer: 200e6 }));
  await roda("node", ["src/ler-raw.js", "/tmp/raw.enc", "/tmp/raw.json"], { env: { ...process.env, SENHA: process.env.DADOS_CHAVE || process.env.SENHA } });
  const raw = JSON.parse(fsG.readFileSync("/tmp/raw.json", "utf8")), nomes = new Map();
  for (const k of Object.keys(raw.dados || {})) for (const l of raw.dados[k] || []) { const [c, ...n] = String(l.produto).split(" - "); if (/^\d{6}$/.test(c.trim())) nomes.set(c.trim(), norm(n.join(" - "))); }
  // pontua cada produto pelas palavras do título/modelo, valendo mais as palavras raras (o modelo: "CALIFORNIA")
  const pals = [...new Set([...toks, ...modelo.split(/[^A-Z0-9]+/).filter((w) => w.length >= 3)])], N = nomes.size || 1;
  const peso = Object.fromEntries(pals.map((w) => { let f = 0; for (const n of nomes.values()) if (n.includes(w)) f++; return [w, f ? Math.log(N / f) : 0]; }));
  const nota = (n) => pals.reduce((a, w) => a + (n.includes(w) ? peso[w] : 0), 0);
  const notas = [...nomes].map(([c, n]) => [c, nota(n)]).filter(([, v]) => v > 0), max = Math.max(0, ...notas.map(([, v]) => v));
  let cods = notas.filter(([, v]) => v >= max * 0.85).map(([c]) => c);
  if (!max || cods.length > 6) cods = []; // ambíguo demais: melhor avisar que chutar
  return { titulo: `QUARTA DOBRADA — ${titulo}${skus.length ? ` (${skus.join("/")})` : ""}${porKit > 1 ? ` · pague 1 leve ${porKit}` : ""}`, codigos: cods, porKit, handle: h, modelo };
}
const qa = { em: 0 };
async function quartaAtual(d) {
  if (Date.now() - qa.em < 50 * 60e3 && qa.d === d) return est.quartaAuto?.data === d ? est.quartaAuto : null;
  qa.em = Date.now(); qa.d = d;
  try {
    const q = await quartaDoSite();
    if (!q.codigos.length) { if (est.quartaAvisou !== d) { est.quartaAvisou = d; wa.enviar("eu", `⚠️ *Quarta Dobrada:* li no site "${q.titulo}", mas não achei os códigos no Universo. Vou usar o produto-dia.json — confere.`); } return null; }
    const mudou = est.quartaAuto?.data !== d || est.quartaAuto.codigos.join() !== q.codigos.join();
    est.quartaAuto = { data: d, ...q }; sujo = true;
    if (mudou) console.log(`✅ Quarta Dobrada do site: ${q.titulo} → ${q.codigos.join(", ")}`);
    return est.quartaAuto;
  } catch (e) { console.log("⚠️ site da Quarta Dobrada:", String(e.message).slice(0, 120)); return est.quartaAuto?.data === d ? est.quartaAuto : null; }
}

function produtoDia() {
  if (!SIMULAR && wa && !est.grupoAutoAvisado) { est.grupoAutoAvisado = Date.now(); sujo = true;
    wa.enviar("eu", "✅ *Automações Baianão* — daqui pra frente os avisos, relatórios e a Quarta Dobrada que iam pro WhatsApp do Michel chegam aqui neste grupo."); }
  if (SIMULAR || pd.rodando || Date.now() - pd.tentou < 2 * 60e3) return;
  let cfg; try { cfg = JSON.parse(fsG.readFileSync("produto-dia.json", "utf8")); } catch { return; }
  const b = bahia(), h = b.getUTCHours(), min = b.getUTCMinutes(), d = hoje();
  const diaOk = cfg.data === d || (cfg.diaSemana != null && new Date(d + "T12:00:00Z").getUTCDay() === Number(cfg.diaSemana));
  if (!diaOk || !(cfg.horas || []).includes(h) || min > 40) return;
  const chave = `${d}-${h}`;
  if (est.produtoDia === chave) return;
  pd.rodando = true; pd.tentou = Date.now();
  (async () => {
    const para = /^ed(nilson)?$/i.test(cfg.destino || "ED") ? (ED || "eu") : await wa.grupo(cfg.destino);
    if (!para) throw new Error(`não achei o destino "${cfg.destino}"`);
    const auto = new Date(d + "T12:00:00Z").getUTCDay() === 3 ? await quartaAtual(d) : null;
    await roda("node", ["src/produto-dia.js"], { env: { ...process.env, ...(auto ? { PRODUTO_AUTO: JSON.stringify({ titulo: auto.titulo, codigos: auto.codigos, porKit: auto.porKit, nomeContem: [] }) } : {}), SO_TEXTO: "1", LOG_TEXTO: "/tmp/produto-dia.txt", SENHA: process.env.DADOS_CHAVE || process.env.SENHA, REPO: process.env.GITHUB_REPOSITORY || "bacetto/vendas-baianao", EDNILSON_NUM: ED || "x" } });
    const t = fsG.readFileSync("/tmp/produto-dia.txt", "utf8");
    if (!t.trim()) throw new Error("texto vazio");
    wa.enviar(para, t);
    est.produtoDia = chave; sujo = true;
    console.log(`✅ Produto do dia (${chave}) enviado`);
  })().catch((e) => {
    console.log("⚠️ produto do dia falhou:", String(e.message).slice(0, 160));
    if (min >= 25 && pd.avisou !== chave) { pd.avisou = chave; wa.enviar("eu", `⚠️ *Produto do dia (${h}h)* não saiu: ${String(e.message).slice(0, 120)}`); }
  }).finally(() => { pd.rodando = false; });
}

// 16/12 (Gabriel): relatório da manhã — 6 imagens (src/manha.js) com os resumos do Universo (Vendas Lojas) de:
// ontem, mês até ontem, mês cheio (metas), mesmos dias da semana do ano passado (−364 d) e do mês passado (−28 d).
// Config: relatorios/manha.json (destino, hora, teste). Uma vez por dia; tenta a cada 3 min por 1h; avisa se falhar.
const mh = { rodando: false, tentou: 0, avisou: null, id: {} };
const somaDias = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
// período longo às vezes estoura o tempo do portal ("Não foi possível conectar ao servidor"): tenta inteiro 2x;
// se não der, busca em pedaços de até 5 dias e soma (percentuais recalculados do jeito do Universo).
async function resumoSeguro(ini, fim, pedacos = false) {
  if (!portal) throw new Error("portal reconectando (tento de novo em 3 min)");
  if (!pedacos) for (let t = 0; t < 2; t++) { try { return await portal.resumo(ini, fim); } catch (e) { await new Promise((r) => setTimeout(r, 4000)); } }
  const partes = [];
  for (let a = ini; a <= fim; a = somaDias(a, 5)) { const b = somaDias(a, 4) < fim ? somaDias(a, 4) : fim; let r = null;
    for (let t = 0; t < 3 && !r; t++) { try { r = await portal.resumo(a, b); } catch (e) { if (t === 2) throw new Error(`portal não respondeu ${a} a ${b}: ${e.message}`); await new Promise((x) => setTimeout(x, 5000)); } }
    partes.push(r); }
  const soma = (xs) => { const o = { mercantil: { meta: 0, venda: 0 }, margem: { lucro: 0, custoVenda: 0 }, sorte: { qtde: 0, valor: 0, metaQtde: 0 }, garantia: { valor: 0, meta: 0 }, pacoteServicos: { valor: 0 } };
    for (const x of xs) for (const [g, cs] of Object.entries(o)) for (const c in cs) cs[c] += Number(x?.[g]?.[c]) || 0;
    const v = o.mercantil.venda; o.mercantil.percentualAtingimento = o.mercantil.meta ? v / o.mercantil.meta : 0; o.margem.percentual = o.margem.custoVenda ? o.margem.lucro / o.margem.custoVenda : 0;
    o.sorte.percentual = v ? o.sorte.valor / v : 0; o.garantia.percentual = v ? o.garantia.valor / v : 0; o.pacoteServicos.percentual = v ? o.pacoteServicos.valor / v : 0; return o; };
  const junta = (lista, chave) => { const m = new Map(); for (const p of partes) for (const x of p?.[lista] || []) { const k = String(x[chave]).trim(); (m.get(k) || m.set(k, { base: x, xs: [] }).get(k)).xs.push(x); }
    return [...m.values()].map(({ base, xs }) => ({ ...base, ...soma(xs) })); };
  return { geral: soma(partes.map((p) => p?.geral)), porRegional: junta("porRegional", "regional"), porLoja: junta("porLoja", "filial") };
}
function manha() {
  if (SIMULAR || !portal || mh.rodando || Date.now() - mh.tentou < 3 * 60e3) return;
  let cfg; try { cfg = JSON.parse(fsG.readFileSync("manha.json", "utf8")); } catch { return; }
  const b = bahia(), d = hoje(), agoraMin = b.getUTCHours() * 60 + b.getUTCMinutes();
  const [hh, mm] = String(cfg.hora || "07:40").split(":").map(Number), ini = hh * 60 + mm;
  const teste = cfg.teste?.data === d && cfg.teste?.para && est.manhaTeste !== `${d}|${cfg.teste.para}`;
  const diario = cfg.destino && agoraMin >= ini && agoraMin < ini + 60 && est.manha !== d;
  if (!teste && !diario) return;
  est.manhaTentou = new Date().toISOString(); sujo = true;
  const para = teste ? String(cfg.teste.para) : String(cfg.destino);
  mh.rodando = true; mh.tentou = Date.now();
  (async () => {
    const dest = /^\d{10,13}$/.test(para) ? para : (mh.id[para] ||= await wa.grupo(para));
    if (!dest) throw new Error(`não achei o destino "${para}"`);
    const ontem = somaDias(d, -1), bIni = ontem.slice(0, 8) + "01";
    const ult = new Date(Date.UTC(+ontem.slice(0, 4), +ontem.slice(5, 7), 0)).toISOString().slice(0, 10);
    const per = { ontem: [ontem, ontem], mes: [bIni, ontem], cheio: [bIni, ult], anoA: [somaDias(bIni, -364), somaDias(ontem, -364)], mesA: [somaDias(bIni, -28), somaDias(ontem, -28)] };
    const P = {};
    // ano/mês passados vão direto em pedaços de 5 dias: consulta inteira pesa no portal e pode derrubar a sessão do robô
    for (const [k, [i, f]] of Object.entries(per)) P[k] = { ini: i, fim: f, r: await resumoSeguro(i, f, k === "anoA" || k === "mesA") };
    if (!P.mes.r?.porLoja?.length || !P.ontem.r?.porLoja?.length) throw new Error("o portal não trouxe as lojas");
    fsG.writeFileSync("/tmp/manha-in.json", JSON.stringify({ P }));
    fsG.rmSync("/tmp/manha", { recursive: true, force: true });
    await roda("node", ["src/manha.js", "/tmp/manha-in.json", "/tmp/manha"]);
    const { legendas } = JSON.parse(fsG.readFileSync("/tmp/manha/manha.json", "utf8"));
    if (teste) wa.enviar(dest, "🧪 *TESTE — relatório da manhã* (novo formato, 6 imagens)");
    legendas.forEach((leg, i) => wa.enviar(dest, { image: fsG.readFileSync(`/tmp/manha/manha-${i + 1}.png`), caption: leg }));
    if (teste) est.manhaTeste = `${d}|${cfg.teste.para}`; else est.manha = d;
    sujo = true;
    console.log(`✅ Relatório da manhã enviado (${teste ? "teste" : "diário"})`);
  })().catch((e) => {
    console.log("⚠️ relatório da manhã falhou:", String(e.message).slice(0, 160));
    est.manhaErro = `${new Date().toISOString()} ${String(e.message).slice(0, 300)}`; sujo = true;
    const ch = `${d}-${teste ? "t" : "d"}`;
    if ((teste || agoraMin >= ini + 45) && mh.avisou !== ch) { mh.avisou = ch; wa.enviar("eu", `⚠️ *Relatório da manhã* não saiu: ${String(e.message).slice(0, 140)}`); }
  }).finally(() => { mh.rodando = false; });
}

async function ciclo() {
  // grupo de avisos criado depois: procura de novo a cada 10 min
  if (!avisosId && Date.now() - avisosEm > 10 * 60e3 && (await acharAvisos())) avisar(`✅ Grupo de avisos conectado.\n\n${textoRegras(est)}\n\nMande *ajuda* pra ver os comandos.`);

  if (!portal) portal = await abrirPortal();
  if (Date.now() - filiaisEm > 3600e3) {
    const fs = await portal.filiais();
    filial = Object.fromEntries(fs.filter((f) => f.codigoProtheus).map((f) => [String(f.codigoProtheus).trim(), f.regional]));
    for (const f of fs) { const n = Number(String(f.codigoProtheus || "").replace(/\D/g, "").slice(-4)); const nm = String(f.tradeName || f.name || "").replace(/^BAIANAO\s*\/\s*/i, "").trim(); if (n && nm) nomeLoja[n] = nm; }
    filiaisEm = Date.now();
  }
  atualizarServicos();
  boletim();
  janela();
  leadsJanela();
  gestores();
  lideresPrint();
  produtoDia();
  manha();
  // 24/11 ~17:40: Gabriel pediu pra mandar ao Michel agora a venda do DIA até o momento (uma vez só)
  if (!SIMULAR && !est.ajustes.includes("agora-2026-11-24-dia") && hoje() === "2026-11-24" && est.fotos?.[17] && Object.keys(nomeLoja).length && !jan.agora) {
    jan.agora = true;
    detalheLojas(Date.now(), hoje()).then((sn) => {
      const foto = {}, info = {};
      for (const n of Object.keys(est.fotos[17])) { foto[n] = { v: 0, b: sn.lojas[n]?.b || 0 }; info[n] = { reg: est.fotos.reg?.[n], nome: nomeLoja[n] || `Loja ${n}` }; }
      const hm = new Date(sn.em - 3 * 3600e3).toISOString().slice(11, 16);
      wa.enviar(ED || "eu", textoDia(foto, info, hm));
      est.ajustes.push("agora-2026-11-24-dia"); sujo = true;
      console.log("✅ Venda do dia até agora enviada pro Michel");
    }).catch((e) => { jan.agora = false; console.log("⚠️ venda do dia agora falhou:", String(e.message).slice(0, 80)); });
  }
  // 24/11: Gabriel pediu pra reenviar ao Michel a lista das 15h–17h no formato novo (uma vez só)
  if (!SIMULAR && !est.ajustes.includes("reenvio-2026-11-24-17") && est.fotos?.dia === "2026-11-24" && est.fotos[15] && est.fotos[17] && Object.keys(nomeLoja).length) {
    const info = {};
    for (const n of Object.keys(est.fotos[17])) info[n] = { reg: est.fotos.reg?.[n], nome: nomeLoja[n] || `Loja ${n}` };
    wa.enviar(ED || "eu", textoJanela(est.fotos[15], est.fotos[17], info, 17));
    est.ajustes.push("reenvio-2026-11-24-17"); sujo = true;
    console.log("✅ Reenvio das 15h–17h pro Michel");
  }
  // 07/12 (Gabriel): Michel saiu; o aviso das 13h foi pro número antigo. Reenvia uma vez pro novo destino (Michel).
  if (!SIMULAR && ED && !est.ajustes.includes("reenvio-2026-12-07-13") && est.fotos?.dia === "2026-12-07" && est.fotos[13] && Object.keys(nomeLoja).length) {
    const info = {};
    for (const n of Object.keys(est.fotos[13])) info[n] = { reg: est.fotos.reg?.[n], nome: nomeLoja[n] || `Loja ${n}` };
    wa.enviar(ED, textoDia(est.fotos[13], info, 13));
    est.ajustes.push("reenvio-2026-12-07-13"); sujo = true;
    console.log("✅ Reenvio das 13h (lojas abaixo de 5 mil) pro novo destino");
  }
  // lê DIRETO os pendentes do Michel no portal (não espera o grupo): decide assim que o pedido cai lá
  const itens = await portal.pendentes();
  for (const it of itens) {
    if (!it?.id) continue;
    if (it?.decision?.finalStatus && it.decision.finalStatus !== "PENDENTE") continue; // já decidido
    if (!soEdnilson(it)) continue; // outra pessoa também pode aprovar: fora da automação (nem aprova, nem avisa)
    primeiraVez[it.id] ||= Date.now();
    const reg = regionalDe(filial[String(it.branchCode).trim()] ?? it.regional);
    { const dp = diaPedidos(); const rg = reg || "?"; if (dp.ids[it.id] !== rg && (dp.ids[it.id] === undefined || dp.ids[it.id] === "?")) { dp.ids[it.id] = rg; sujo = true; } }
    let d = decidir(it, reg, est, servDe(reg));
    // 01/12: portal ainda não deixa o Michel decidir esse pedido -> não tenta aprovar, mas avisa no grupo (fica pro Michel)
    if (it?.decision?.canDecide === false && d.acao === "APROVAR") d = { acao: "MANUAL", motivo: "o portal ainda não liberou a decisão desse pedido pro Michel" };
    if (d.acao === "ESPERAR") {
      if (Date.now() - primeiraVez[it.id] < 10 * 60e3) continue; // números do dia chegando
      d = { acao: "MANUAL", motivo: "não consegui ler (ou conferir) os números do dia do regional no portal" };
    }
    if (d.acao !== "APROVAR") {
      if (!est.avisados[it.id] && !visto.has(it.id)) { visto.add(it.id); cont.manual++; const id = it.id; avisar(textoAviso(it, reg, d, est, undefined, baseAviso(reg)), () => { if (!SIMULAR) { est.avisados[id] = Date.now(); sujo = true; } }); }
      continue; // o robô SÓ aprova; nunca reprova
    }
    if (SIMULAR) { if (!visto.has(it.id)) { visto.add(it.id); console.log(`🧪 faria: APROVAR (${reg})`); avisar(textoAviso(it, reg, d, est, "ok", baseAviso(reg))); } continue; }
    if ((tentativas[it.id] || 0) >= 2) continue; // já falhou 2x e já avisou: fica pro Michel
    const nota = process.env.NOTA_APROVACAO || "vendaa"; // descrição no portal quando o ROBÔ aprova ("vendaa" com 2 "a" = foi o robô)
    // 27/11: foto dos números do regional ANTES de somar o pedido — o aviso tem que mostrar os mesmos números da decisão
    const baseDecisao = baseAviso(reg) ? { ...baseAviso(reg) } : null;
    try {
      await portal.decidir(it, "APROVADO", nota);
      cont.aprov++;
      // aprovado: já soma o pedido no regional até a próxima leitura do portal (o próximo pedido é avaliado em cima disso)
      const b = serv.regs[reg];
      if (b) {
        const ps = it.products || [];
        b.venda += Number(it.finalValue) || 0;
        b.pacote += (it.services || []).reduce((a, x) => a + (Number(x.finalValue) || 0), 0);
        // margem: não soma o pedido (custo do pedido é outra base); fica a margem real do Universo até a próxima leitura
      }
      est.avisados[it.id] = Date.now();
      est.historico.push({ t: Date.now(), tipo: "APROVADO", pedido: it.orderNumber, reg, desc: it.discountPercentage });
      diaPedidos().aprov[`p${it.orderNumber}`] = reg || "?";
      sujo = true;
      console.log(`✅ aprovado 1 pedido (${reg})`);
      avisar(textoAviso(it, reg, d, est, "ok", baseDecisao));
    } catch (e) {
      tentativas[it.id] = (tentativas[it.id] || 0) + 1;
      console.log(`⚠️ aprovação não registrada (tentativa ${tentativas[it.id]}): ${String(e.message).slice(0, 100)}`);
      if (tentativas[it.id] >= 2) avisar(textoAviso(it, reg, { ...d, motivo: `${d.motivo}. Portal recusou: ${String(e.message).slice(0, 120)}` }, est, "erro"));
    }
  }
}

// atualização automática: se subir código novo no GitHub, este turno encerra e o próximo já sobe com o código novo
const MEU_SHA = process.env.GITHUB_SHA || "";
let shaEm = 0;
async function temCodigoNovo() {
  if (!MEU_SHA || !process.env.GITHUB_REPOSITORY || Date.now() - shaEm < 2 * 60e3) return false;
  shaEm = Date.now();
  try {
    const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/commits/main`, { headers: { Accept: "application/vnd.github.sha", ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) } });
    const sha = r.ok ? (await r.text()).trim() : "";
    if (!/^[0-9a-f]{40}$/.test(sha) || sha === MEU_SHA) return false;
    // só reinicia se mudou o código do robô (mudança na Central, no painel etc. não derruba o turno)
    const c = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/compare/${MEU_SHA}...${sha}`, { headers: { Accept: "application/vnd.github+json", ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) } });
    if (!c.ok) return true;
    const fs = ((await c.json()).files || []).map((f) => f.filename);
    return fs.some((f) => f.startsWith("relatorios/") || f === ".github/workflows/robo-descontos.yml");
  } catch { return false; }
}

while (!SO_RESUMO) {
  if (await temCodigoNovo()) { console.log("▶ Código novo no GitHub: encerrando este turno pra subir a versão nova"); break; }
  if (wa.desconectado()) { avisar("❌ O WhatsApp do robô foi desconectado. Precisa conectar de novo."); break; }
  // 02/12: WhatsApp "conectado" mas sem entregar no grupo (criptografia fora de sincronia) → encerra o turno e o próximo repara sozinho
  {
    const sd = wa.saude();
    // 10/12: "Bad MAC" sozinho (erro ao LER mensagem de outro no grupo) não impede o robô de entregar — reiniciar por isso
    // virou um ciclo (apagar as sessões gera mais Bad MAC → novo reparo a cada 3 min). Só repara se tiver mensagem SEM ENTREGA.
    // 10/12 14h: o recibo de entrega às vezes não vem mesmo com a mensagem chegando (Gabriel viu tudo no grupo, repetido).
    // Só repara se NENHUMA mensagem teve entrega confirmada nos últimos 15 min (aí sim o grupo parou de receber).
    if (sd.semEntrega >= 2 && sd.bad10 >= 10 && Date.now() - (sd.entregaEm || 0) > 15 * 60e3) {
      console.log(`❌ REPARAR_WHATSAPP: ${sd.bad10} erros de criptografia em 10 min, ${sd.semEntrega} mensagem(ns) sem entrega — encerrando o turno pra reparar`);
      if (!SIMULAR) { est.reenviar = [...(est.reenviar || []), ...sd.naoEntregues.filter((r) => !String(r.texto).startsWith(REENVIO))].slice(-10); sujo = true; }   // 10/12: reenvio só uma vez
      break;
    }
    if (sd.semEntrega >= 3 && Date.now() - (est.zapAlertaEm || 0) > 3600e3) {
      est.zapAlertaEm = Date.now(); sujo = true;
      console.log(`❌ SEM_ENTREGA: ${sd.semEntrega} mensagens sem recibo de entrega no grupo há mais de 6 min`);
    }
    if (Date.now() - (est.zap?.em || 0) > 5 * 60e3) { est.zap = { em: Date.now(), bad10: sd.bad10, semEntrega: sd.semEntrega, entregaEm: sd.entregaEm }; sujo = true; }
  }
  try {
    await ciclo();
    if (falhas >= 3) avisar("✅ *Robô de descontos voltou* a ler o portal.");
    falhas = 0;
  } catch (e) {
    falhas++;
    const msg = String(e.message || e);
    console.log(`⚠️ ciclo falhou (${falhas}): ${msg.slice(0, 120)}`);
    const senha = /^SENHA/.test(msg);
    falhasSenha = senha ? falhasSenha + 1 : 0;
    // senha: só alarma se o portal recusar 2x seguidas; resto (portal instável): só depois de 3 falhas seguidas
    if ((falhasSenha >= 2 || falhas >= 3) && Date.now() - avisoFalhaEm > 3600e3) {
      avisoFalhaEm = Date.now();
      avisar(falhasSenha >= 2
        ? "❌ *Robô de descontos*: o portal recusou o login do Michel 2 vezes seguidas (senha trocada?). Os pedidos ficam pro Michel até atualizar a senha no GitHub."
        : `⚠️ *Robô de descontos* não está conseguindo ler o portal (${msg.replace(/^\w+: /, "").slice(0, 80)}). Os pedidos ficam pro Michel; sigo tentando.`);
    }
    await portal?.fechar(); portal = null;
    if (senha) await dorme(3 * 60e3);
  }
  if (sujo && !SIMULAR) { sujo = false; await salvar(est).catch((e) => console.log("⚠️ estado:", e.message)); }
  if (Date.now() - INICIO > DURACAO || hora() >= 23) break;
  await new Promise((r) => { acordar = r; setTimeout(r, falhas ? 30000 : CICLO); });
  acordar = null;
}

if (!SIMULAR && hora() >= 23 && est.resumo !== hoje()) {
  const dp = diaPedidos();
  const ap = Object.values(dp.aprov), a = ap.length, total = Object.keys(dp.ids).length;
  const porReg = REGIONAIS.map((r) => `${r} - ${ap.filter((x) => x === r).length} APROVADOS`);
  const semReg = ap.filter((x) => !REGIONAIS.includes(x)).length;
  if (semReg) porReg.push(`Sem regional - ${semReg} APROVADOS`);
  est.resumo = hoje();
  avisar(`🌙 *Resumo do robô de descontos — hoje*\n✅ Aprovados: *${a}*\n${porReg.join("\n")}\n\n📥 Pedidos só do Michel no Universo hoje: *${total}*\n_(só o Michel libera ou desconto acima de 20%)_\n\n${textoRegras(est)}`);
  await salvar(est).catch(() => {});
}
if (sujo && !SIMULAR) await salvar(est).catch(() => {}); // garante que o próximo turno saiba o que já foi enviado
console.log(`▶ Fim do turno: ${cont.aprov} aprovados, ${cont.reprov} reprovados, ${cont.manual} pro Michel`);
await portal?.fechar();
await wa.fechar();
process.exit(0);
