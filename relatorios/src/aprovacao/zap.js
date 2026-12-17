// WhatsApp do robô de descontos: aparelho conectado PRÓPRIO (pasta sessao-aprov), separado do dos relatórios,
// pra os dois poderem rodar ao mesmo tempo. Conexão de longa duração: reconecta sozinho e reenvia o que ficou na fila.
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, Browsers, DisconnectReason, jidNormalizedUser } from "@whiskeysockets/baileys";
import { versaoWA } from "../versao-wa.js";
import pino from "pino";

// 02/12: "Bad MAC" = chaves de criptografia fora de sincronia → as mensagens saem mas NÃO chegam no grupo.
// Conta (sem poluir o registro) pra o robô perceber e se reparar sozinho.
const badMac = [];
for (const k of ["log", "info", "warn", "error"]) {
  const orig = console[k].bind(console);
  console[k] = (...a) => {
    const t = a.map((x) => (x instanceof Error ? x.message : String(x))).join(" ");
    if (/Bad MAC|No matching sessions|No session record|MessageCounterError/i.test(t)) { badMac.push(Date.now()); if (badMac.length > 5000) badMac.splice(0, 1000); return; }
    if (typeof a[0] === "string" && /session|SessionEntry|prekey|ratchet/i.test(a[0])) return;
    orig(...a);
  };
}

const so = (j) => String(j || "").split("@")[0].split(":")[0];

export async function zap({ pasta = "sessao-aprov", onTexto } = {}) {
  const { state, saveCreds } = await useMultiFileAuthState(pasta);
  if (!state.creds.registered) throw new Error("WhatsApp do robô ainda não foi conectado (ação conectar-whatsapp-robo)");
  const version = await versaoWA();
  const fila = [], meus = new Set(), enviados = new Map(); // enviados: id → {t, para, texto, entregue}
  let entregaEm = 0, avisouEntrega = false;
  let sock = null, aberto = false, fim = false, primeiro;
  const pronto = new Promise((r) => (primeiro = r));

  const abrir = () => {
    sock = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), browser: Browsers.windows("Edge"), markOnlineOnConnect: false, syncFullHistory: false });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (u) => {
      if (u.connection === "open") { aberto = true; console.log("✅ WhatsApp do robô conectado"); primeiro(); esvaziar(); }
      if (u.connection === "close") {
        aberto = false;
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (!aberto) console.log(`⚠️ WhatsApp do robô fechou ao conectar (código ${code ?? "?"}: ${String(u.lastDisconnect?.error?.message || "").slice(0, 60)})`);
        if (code === DisconnectReason.loggedOut) { console.log("❌ WhatsApp do robô foi desconectado do celular"); fim = true; return; }
        if (!fim) setTimeout(abrir, 3000);
      }
    });
    // confirmação de entrega: recibo de algum participante (grupo) ou status ≥ 3 (entregue)
    const entregou = (id) => { const e = enviados.get(id); if (!e || e.entregue) return; e.entregue = true; entregaEm = Date.now();
      if (!avisouEntrega) { avisouEntrega = true; console.log("✅ entrega no grupo confirmada"); } };
    sock.ev.on("message-receipt.update", (us) => { for (const u of us || []) if (u?.key?.fromMe) entregou(u.key.id); });
    sock.ev.on("messages.update", (us) => { for (const u of us || []) if (u?.key?.fromMe && (u.update?.status ?? 0) >= 3) entregou(u.key.id); });
    sock.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify") return;
      for (const m of messages) {
        if (!m?.message || meus.has(m.key.id)) continue;
        const txt = m.message.conversation || m.message.extendedTextMessage?.text || "";
        if (!txt) continue;
        const eu = [so(sock.user?.id), so(sock.user?.lid)];
        const de = [so(m.key.remoteJid), so(m.key.remoteJidAlt), so(m.key.senderPn)];
        const conversaComigo = m.key.fromMe && de.some((x) => x && eu.includes(x));
        onTexto?.(txt, { conversaComigo, de: de.filter(Boolean), fromMe: !!m.key.fromMe, jid: m.key.remoteJid, msg: { key: m.key, message: m.message } });
      }
    });
  };

  let enviando = false;
  // 16/12: número → o jid de verdade no WhatsApp (em Salvador muita conta é sem o 9: 5571981053362 → 557181053362).
  // Sem isso a mensagem "vai" pra um jid que não existe e some sem erro.
  const jids = new Map();
  const GRUPO_AUTO = process.env.GRUPO_AUTOMACOES || "AUTOMAÇÕES BAIANÃO";
  const numED = (process.env.EDNILSON_NUM || "").replace(/\D/g, "").replace(/^(?!55)/, "55");
  let grupoAuto = undefined;
  async function paraGrupo(para) {
    const d = String(para).replace(/\D/g, "").replace(/^(?!55)/, "55");
    if (!(para === "eu" || (numED.length > 4 && !String(para).includes("@") && d === numED))) return null;
    if (grupoAuto === undefined) { try { const n = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
      const gs = Object.values(await sock.groupFetchAllParticipating()); grupoAuto = gs.find((g) => n(g.subject) === n(GRUPO_AUTO))?.id || null; } catch { return null; }
      console.log(grupoAuto ? `✅ grupo ${GRUPO_AUTO} achado` : `⚠️ grupo ${GRUPO_AUTO} não achado — mando como antes`); }
    return grupoAuto;
  }
  async function jidDoNumero(para) {
    const n = para.replace(/\D/g, "").replace(/^(?!55)/, "55");
    if (jids.has(n)) return jids.get(n);
    const vars = [n]; if (/^55\d{2}9\d{8}$/.test(n)) vars.push(n.slice(0, 4) + n.slice(5)); else if (/^55\d{2}\d{8}$/.test(n)) vars.push(n.slice(0, 4) + "9" + n.slice(4));
    for (const v of vars) { const [r] = (await sock.onWhatsApp(v).catch(() => [])) || []; if (r?.exists && r.jid) { jids.set(n, r.jid); return r.jid; } }
    console.log(`⚠️ número ${n} não achado no WhatsApp`); return `${n}@s.whatsapp.net`;
  }
  async function esvaziar() {
    if (enviando) return;
    enviando = true;
    try { while (aberto && fila.length) {
      const { para, texto, citar, ok } = fila[0];
      try {
        // 17/12 (Gabriel): o que ia pro próprio WhatsApp do robô ("eu") ou pro Michel (EDNILSON_NUM) vai pro grupo AUTOMAÇÕES BAIANÃO
        const pg = await paraGrupo(para);
        const jid = pg || (para === "eu" ? jidNormalizedUser(sock.user.id) : para.includes("@") ? para : await jidDoNumero(para));
        // 12/12: texto OU mensagem pronta (ex.: { image, caption }) — imagens não entram no reenvio automático
        const r = await sock.sendMessage(jid, typeof texto === "string" ? { text: texto } : texto, citar ? { quoted: citar } : undefined);
        if (r?.key?.id) { meus.add(r.key.id); if (para !== "eu" && typeof texto === "string") enviados.set(r.key.id, { t: Date.now(), para, texto, entregue: false }); }
        for (const [id, e] of enviados) if (Date.now() - e.t > 3 * 3600e3) enviados.delete(id);
        fila.shift();
        try { ok?.(); } catch {}
      } catch (e) { console.log("⚠️ envio falhou, tento de novo:", String(e.message).slice(0, 80)); await new Promise((r) => setTimeout(r, 5000)); }
    } } finally { enviando = false; }
  }

  abrir();
  await Promise.race([pronto, new Promise((_, rej) => setTimeout(() => rej(new Error("Tempo esgotado conectando no WhatsApp")), 120000))]);
  return {
    // ok: chamado só depois que o WhatsApp confirmou o envio (pra não marcar como avisado o que ficou na fila)
    enviar: (para, texto, citar, ok) => { fila.push({ para, texto, citar, ok }); esvaziar(); },
    // id do grupo pelo nome (sem acento/maiúscula)
    grupo: async (nome) => {
      const n = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
      const gs = Object.values(await sock.groupFetchAllParticipating());
      return (gs.find((g) => n(g.subject) === n(nome)) || gs.find((g) => n(g.subject).includes(n(nome))))?.id || null;
    },
    pendentes: () => fila.length,
    // saúde do WhatsApp: erros de criptografia nos últimos 10 min e mensagens sem recibo de entrega há mais de 6 min (última meia hora)
    saude: () => {
      const ag = Date.now(), velhas = [...enviados.values()].filter((e) => !e.entregue && ag - e.t > 6 * 60e3 && ag - e.t < 40 * 60e3);
      return { bad10: badMac.filter((t) => ag - t < 10 * 60e3).length, semEntrega: velhas.length, naoEntregues: velhas.map(({ para, texto }) => ({ para, texto })), entregaEm };
    },
    desconectado: () => fim,
    fechar: async () => { for (let i = 0; i < 20 && fila.length && aberto; i++) await new Promise((r) => setTimeout(r, 1000)); fim = true; await new Promise((r) => setTimeout(r, 3000)); try { sock.end?.(); } catch {} },
  };
}
