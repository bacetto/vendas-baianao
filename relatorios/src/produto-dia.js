// Produto do dia (ex.: Quarta Dobrada): de hora em hora, quais lojas venderam o produto, quantas unidades,
// e quais ainda não venderam — por regional. Lê o dados.enc que a Coleta publica a cada minuto (ramo "dados"),
// então NÃO consulta o portal (não pesa no "disjuntor" do portal nem atrapalha as outras automações).
// Config: relatorios/produto-dia.json. Etapas: PASSO=ver (decide se manda) | PASSO=enviar
import fs from "node:fs"; import zlib from "node:zlib"; import crypto from "node:crypto";

// 23/12: o robô descobre o produto da quarta no site (baianao.com.br/pages/quarta-dobrada) e passa em PRODUTO_AUTO
const CFG = { ...JSON.parse(fs.readFileSync(new URL("../produto-dia.json", import.meta.url), "utf8")), ...(process.env.PRODUTO_AUTO ? JSON.parse(process.env.PRODUTO_AUTO) : {}) };
const MARCAS = "sessao/enviados.txt";
const out = (k, v) => fs.appendFileSync(process.env.GITHUB_OUTPUT || "/dev/null", `${k}=${v}\n`);
const agora = new Date(Date.now() - 3 * 3600e3);
const hoje = agora.toISOString().slice(0, 10);
const H = agora.getUTCHours(), M = agora.getUTCMinutes();
const destBruto = (process.env.DESTINO_MANUAL || "").trim() || CFG.destino;
const DESTINO = /^ed(nilson)?$/i.test(destBruto) ? (process.env.EDNILSON_NUM || "") : destBruto; // "ED" = número do Ednilson (secret)
if (!DESTINO) throw new Error("Falta o secret EDNILSON_NUM");
const manual = !!(process.env.DESTINO_MANUAL || "").trim() || process.env.FORCAR === "1";
const chave = `${hoje} produto ${String(H).padStart(2, "0")}h`;
const enviados = () => { try { return fs.readFileSync(MARCAS, "utf8").split("\n").map((l) => l.trim()); } catch { return []; } };

if (process.env.PASSO === "ver") {
  if (!manual) {
    // 04/12: toda quarta (diaSemana: 3) ou numa data avulsa
    const diaOk = CFG.data === hoje || (CFG.diaSemana != null && new Date(hoje + "T12:00:00Z").getUTCDay() === Number(CFG.diaSemana));
    if (!diaOk) { console.log("Fora de dia: o produto do dia sai toda quarta (ou na data configurada)."); out("pular", "true"); process.exit(0); }
    if (!CFG.horas.includes(H) || M > 40) { console.log(`Fora de horário (${H}:${String(M).padStart(2, "0")}).`); out("pular", "true"); process.exit(0); }
    if (enviados().includes(chave)) { console.log(`Já enviado: ${chave}.`); out("pular", "true"); process.exit(0); }
  }
  console.log(`▶ ${chave} → ${destBruto}${manual ? " (avulso)" : ""}`);
  out("pular", "false"); out("chave", manual ? "" : chave);
  process.exit(0);
}

// ---------- dados ----------
async function abrirDados() {
  const r = await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/dados/dados.enc?t=${Date.now()}`);
  if (!r.ok) throw new Error(`dados.enc HTTP ${r.status}`);
  const e = await r.json(), b = Buffer.from(e.dados, "base64");
  for (const senha of [process.env.SENHA, process.env.SENHA_ANTIGA].filter(Boolean)) {
    try {
      const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
      const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16));
      return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()])));
    } catch (x) {}
  }
  throw new Error("dados.enc não abriu com a chave");
}
let D;
for (let t = 1; ; t++) {
  try { D = await abrirDados(); if (D?.periodos?.hoje?.inicio === hoje) break; throw new Error("dados ainda não são de hoje"); }
  catch (e) { if (t >= 6) throw e; console.log(`⚠️ ${e.message} — tentando de novo`); await new Promise((r) => setTimeout(r, 30000)); }
}
const h = D.periodos.hoje;

const so = (s) => String(s ?? "").replace(/^0+/, "");
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const ehProduto = (p) => CFG.codigos.some((c) => so(p.cod) === so(c)) || (CFG.nomeContem || []).some((n) => norm(p.nome).includes(norm(n)));
const itens = (h.produtos || []).filter(ehProduto);
const achados = [...new Set(itens.map((p) => `${p.cod} - ${p.nome}`))];
console.log(`Produtos encontrados: ${achados.join(" | ") || "nenhum ainda"}`);

// lojas que contam: com meta hoje e regional R1–R4 (fechadas e R0 ficam de fora)
const APELIDO = { "VALE DAS PEDRINHAS": "VALE PEDRINHAS" };
const nomeLoja = (cod) => { let n = String(D.lojas[cod]?.nome || cod).toUpperCase().replace(/^LOJA\s*\d+\s*[-–]?\s*/, "").trim(); for (const [a, b] of Object.entries(APELIDO)) n = n.replace(a, b); return n; };
const REGS = { R1: "UARA", R2: "DIEGO", R3: "ALEXANDRE", R4: "ROGERIO" };
const lojas = (h.resumo?.lojas || []).filter((l) => l.meta > 0 && REGS[D.lojas[l.cod]?.regional]).map((l) => l.cod);
const qtd = {}; for (const p of itens) qtd[p.loja] = (qtd[p.loja] || 0) + (Number(p.qtd) || 0);
for (const cod of Object.keys(qtd)) if (!lojas.includes(cod) && REGS[D.lojas[cod]?.regional]) lojas.push(cod); // vendeu sem meta: entra também

const regs = Object.keys(REGS).map((r) => {
  const ls = lojas.filter((c) => D.lojas[c]?.regional === r).map((c) => ({ nome: nomeLoja(c), q: Math.max(0, Math.round(qtd[c] || 0)) }));
  const vend = ls.filter((l) => l.q > 0).sort((a, b) => b.q - a.q || a.nome.localeCompare(b.nome));
  const nao = ls.filter((l) => l.q <= 0).sort((a, b) => a.nome.localeCompare(b.nome));
  return { r, lider: REGS[r], vend, nao, un: vend.reduce((s, l) => s + l.q, 0), total: ls.length };
});
const tot = { un: regs.reduce((s, x) => s + x.un, 0), vend: regs.reduce((s, x) => s + x.vend.length, 0), nao: regs.reduce((s, x) => s + x.nao.length, 0) };
const ordem = [...regs].sort((a, b) => (b.total ? b.vend.length / b.total : 0) - (a.total ? a.vend.length / a.total : 0) || b.un - a.un);
const MED = ["🥇", "🥈", "🥉", "4️⃣"];
const data = hoje.split("-").reverse().join("/");
const atualizado = String(D.geradoEm || "").match(/T(\d\d:\d\d)/)?.[1];
const LINHA = "━━━━━━━━━━━━━━━━━━━━";
// 09/12 (Gabriel): produto vendido em kit (ex.: kit de 2 camas = 2 unidades no sistema) conta como 1 kit. "porKit" no produto-dia.json.
const KIT = Number(CFG.porKit) > 1 ? Number(CFG.porKit) : 1;
const un = (q) => { if (KIT === 1) return `${q} un`; const k = Math.floor(q / KIT), a = q % KIT; return `${k} kit${k === 1 ? "" : "s"}${a ? ` + ${a} avulsa${a > 1 ? "s" : ""}` : ""}`; };
const pc = (a, b) => (b ? Math.round((a / b) * 100) : 0) + "%";

const t = [];
t.push(`🔥 *${CFG.titulo}*`);
t.push(`📅 ${data} às ${String(H).padStart(2, "0")}h`);
t.push("");
t.push(`📦 *Total da rede: ${un(tot.un)}*`);
t.push(`✅ Venderam: *${tot.vend}* lojas  ·  ❌ Não venderam: *${tot.nao}*`);
t.push(LINHA);
t.push("*POR REGIONAL*");
ordem.forEach((x, i) => t.push(`${MED[i]} *${x.r} - ${x.lider}* — ${un(x.un)} · ${x.vend.length}/${x.total} lojas (${pc(x.vend.length, x.total)})`));
t.push(LINHA);
t.push("✅ *VENDERAM*");
for (const x of ordem) {
  t.push(""); t.push(`*${x.r} - ${x.lider}*`);
  if (!x.vend.length) t.push("_nenhuma loja ainda_");
  for (const l of x.vend) t.push(`• ${l.nome} — *${un(l.q)}*`);
}
t.push(LINHA);
t.push("❌ *NÃO VENDERAM*");
for (const x of ordem) {
  t.push(""); t.push(`*${x.r} - ${x.lider}*`);
  if (!x.nao.length) t.push("_todas venderam_ 👏");
  for (const l of x.nao) t.push(`• ${l.nome}`);
}
if (manual && process.env.MOSTRAR_PRODUTOS === "1") { t.push(LINHA); t.push(`_Conferência — produtos contados: ${achados.join(" | ") || "nenhum ainda"}${atualizado ? ` · dados de ${atualizado}` : ""}_`); }
const texto = t.join("\n");
fs.writeFileSync(process.env.LOG_TEXTO || "/dev/null", texto);
if (process.env.SO_TEXTO === "1") { console.log("✅ texto pronto"); process.exit(0); }   // 16/12: quem manda é o robô

// Trava contra envio duplo: outra execução já mandou esta hora enquanto esta esperava na fila do WhatsApp
if (process.env.CHAVE && enviados().includes(process.env.CHAVE)) { console.log(`Já enviado: ${process.env.CHAVE} (outra execução mandou).`); process.exit(0); }

// ---------- WhatsApp ----------
const { conectar, acharDestino } = await import("./whats.js");
const sock = await conectar();
await new Promise((r) => setTimeout(r, 10000));
const jid = await acharDestino(sock, DESTINO);
for (let i = 1; ; i++) {
  try { await sock.sendMessage(jid, { text: texto }); console.log("✅ Enviado: produto do dia"); break; }
  catch (e) { if (i >= 3) throw e; console.log("Falhou, tentando de novo:", e.message); await new Promise((r) => setTimeout(r, 5000)); }
}
await new Promise((r) => setTimeout(r, 8000));
if (process.env.CHAVE) {
  const antigas = enviados().filter(Boolean);
  fs.writeFileSync(MARCAS, [...antigas, process.env.CHAVE].slice(-300).join("\n") + "\n");
  console.log("Marcado como enviado:", process.env.CHAVE);
}
await sock.end?.();
process.exit(0);
