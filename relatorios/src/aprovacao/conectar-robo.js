// Conecta o WhatsApp do robô de descontos como aparelho, com um CÓDIGO FIXO (CODIGO_PAREAR, 8 letras/números).
// O WhatsApp derruba o pedido de pareamento a cada ~2,5 min; aqui ele é refeito sozinho com o MESMO código,
// então a pessoa pode digitar a qualquer momento dentro da janela (padrão 10 min).
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, Browsers, DisconnectReason } from "@whiskeysockets/baileys";
import { versaoWA } from "../versao-wa.js";
import pino from "pino";
import fs from "node:fs";

const PASTA = process.env.SESSAO_DIR || "sessao-aprov";
const NUMERO = (process.env.WHATS_NUMERO || "5571981053362").replace(/\D/g, "");
const CODIGO = (process.env.CODIGO_PAREAR || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const JANELA = Number(process.env.CONECTAR_MS || 600000);
// 11/12: sem CODIGO_PAREAR, usa o código que o próprio WhatsApp gera (sempre aceito) e publica no ramo "wa-codigo"
// (arquivo codigo.txt) pra quem está ajudando ler na hora. O código só serve pra ESTE aparelho entrar no WhatsApp do
// número dono, digitado no celular dele — não dá acesso a nada pra quem o vê.
import { execSync } from "node:child_process";
if (CODIGO && CODIGO.length !== 8) { console.log("❌ CODIGO_PAREAR precisa ter 8 letras/números"); process.exit(1); }
function publica(txt) {
  try {
    const R = process.env.REPO || process.env.GITHUB_REPOSITORY;
    try { execSync(`gh api repos/${R}/git/refs/heads/wa-codigo`, { stdio: "ignore" }); }
    catch { const sha = execSync(`gh api repos/${R}/git/refs/heads/main -q .object.sha`).toString().trim(); execSync(`gh api -X POST repos/${R}/git/refs -f ref=refs/heads/wa-codigo -f sha=${sha}`, { stdio: "ignore" }); }
    let fsha = ""; try { fsha = execSync(`gh api "repos/${R}/contents/codigo.txt?ref=wa-codigo" -q .sha`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {}
    execSync(`gh api -X PUT repos/${R}/contents/codigo.txt -f message=codigo -f branch=wa-codigo -f content=${Buffer.from(txt).toString("base64")}${fsha ? " -f sha=" + fsha : ""}`, { stdio: "ignore" });
  } catch (e) { console.log("⚠️ não publiquei o código:", String(e.message).slice(0, 80)); }
}

const fim = Date.now() + JANELA;
const version = await versaoWA();

async function tentar() {
  fs.rmSync(PASTA, { recursive: true, force: true });
  const { state, saveCreds } = await useMultiFileAuthState(PASTA);
  return new Promise((resolve) => {
    let pedido = false, pareado = false;
    const abrir = () => {
      const sock = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), browser: Browsers.windows("Edge"), markOnlineOnConnect: false, syncFullHistory: false });
      sock.ev.on("creds.update", saveCreds);
      sock.ev.on("connection.update", async (u) => {
        if (!state.creds.registered && !pedido && u.qr) {
          pedido = true;
          await new Promise((r) => setTimeout(r, 2000));
          try { const c = CODIGO ? await sock.requestPairingCode(NUMERO, CODIGO) : await sock.requestPairingCode(NUMERO); const cc = String(c || CODIGO); console.log(`▶ Código ${CODIGO ? cc.slice(0, 4) + "-" + cc.slice(4) : "novo"} ativo`); publica(`${cc.slice(0, 4)}-${cc.slice(4)} ${new Date().toISOString()}`); }
          catch (e) { console.log("⚠️ pedido de código falhou:", String(e.message).slice(0, 80)); }
        }
        if (u.connection === "open") { pareado = true; console.log(`✅ WhatsApp ${PASTA === "sessao" ? "dos relatórios" : "do robô"} conectado`); publica(`CONECTADO ${new Date().toISOString()}`); setTimeout(() => { sock.end?.(); resolve(true); }, 15000); }
        if (u.connection === "close" && !pareado) {
          const code = u.lastDisconnect?.error?.output?.statusCode;
          if (code === DisconnectReason.restartRequired || state.creds.registered) abrir(); // código aceito: reconecta pra concluir
          else resolve(false); // pedido venceu: começa outro
        }
      });
    };
    abrir();
  });
}

while (Date.now() < fim) {
  if (await tentar()) process.exit(0);
  console.log("▶ Renovando o pedido (mesmo código)");
  await new Promise((r) => setTimeout(r, 2000));
}
console.log("❌ Ninguém digitou o código a tempo");
process.exit(1);
