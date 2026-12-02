// Baixa e decifra o progresso guardado (ramo portes-base) para reaproveitar as quinzenas já lidas.
// Uso: SENHA=... REPO=dono/repo node portes/abrir.mjs saida/base.json   (sem progresso anterior: começa do zero)
import fs from "node:fs"; import crypto from "node:crypto"; import zlib from "node:zlib";
fs.mkdirSync("saida", { recursive: true });
async function le(ramo, arq) {
  const r = await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/${ramo}/${arq}?t=${Date.now()}`);
  if (!r.ok) throw new Error(`sem ${arq} (${r.status})`);
  const e = await r.json(), b = Buffer.from(e.dados, "base64");
  // 02/12: chave nova (Porteiro); o que foi guardado antes da troca abre com a antiga
  let ult;
  for (const senha of [process.env.SENHA, process.env.SENHA_ANTIGA].filter(Boolean)) {
    try { const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
      const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16));
      return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()]))); } catch (x) { ult = x; }
  }
  throw ult;
}
let j = null;
for (const [ramo, arq] of [["portes-base", "base.enc"], ["portes", "portes.enc"]]) {
  try { j = await le(ramo, arq); break; } catch (e) { console.log("⚠️ " + String(e.message).slice(0, 120)); }
}
if (j) { fs.writeFileSync(process.argv[2], JSON.stringify({ ano: j.ano, partes: j.partes })); console.log(`✅ leitura anterior: ${j.partes.length} quinzenas`); }
else console.log("⚠️ sem leitura anterior — vai ler tudo do portal");
