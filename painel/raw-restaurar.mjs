// 27/11: ao (re)ligar a coleta, recupera a última base completa (raw.json) guardada criptografada no ramo "dados-raw".
// Assim a coleta volta direto na leitura LEVE (rápida), sem depender da leitura pesada do mês — que falha quando o portal está lento.
import fs from "node:fs"; import zlib from "node:zlib"; import crypto from "node:crypto";
const { REPO, SENHA, SENHA_ANTIGA } = process.env; // 02/12: chave nova; antiga só pra transição
// 03/12: também o histórico do período personalizado (hist.enc → saida/hist.json)
for (const [arq, sai] of [["raw.enc", "raw.json"], ["hist.enc", "hist.json"]]) try {
  const r = await fetch(`https://raw.githubusercontent.com/${REPO}/dados-raw/${arq}?t=${Date.now()}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const e = await r.json(), b = Buffer.from(e.dados, "base64");
  let txt;
  for (const senha of [SENHA, SENHA_ANTIGA].filter(Boolean)) {
    try {
      const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
      const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64"));
      d.setAuthTag(b.subarray(-16));
      txt = zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()])); break;
    } catch (x) {}
  }
  if (!txt) throw new Error("não abriu com nenhuma chave");
  JSON.parse(txt);
  fs.mkdirSync("saida", { recursive: true });
  fs.writeFileSync(`saida/${sai}`, txt);
  console.log(`✅ ${sai} recuperado`);
} catch (e) { console.log(`${sai} não recuperado:`, String(e.message).slice(0, 80)); }
