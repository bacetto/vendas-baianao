// Baixa e decifra a última publicação (categorias.enc) para reaproveitar as quinzenas já lidas.
// Uso: SENHA=... REPO=dono/repo node categorias/abrir.mjs saida/base.json [produtos]   (sem publicação anterior: começa do zero)
import fs from "node:fs"; import crypto from "node:crypto"; import zlib from "node:zlib";
fs.mkdirSync("saida", { recursive: true });
try {
  const QUAL = process.argv[3] === "produtos" ? "produtos" : "categorias";
  // produtos: o progresso guardado (ramo categorias-base) é sempre o mais novo; sem ele, usa o publicado
  let r = QUAL === "produtos" ? await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/categorias-base/base-produtos.enc?t=${Date.now()}`) : { ok: false };
  if (!r.ok) r = await fetch(`https://raw.githubusercontent.com/${process.env.REPO}/categorias/${QUAL}.enc?t=${Date.now()}`);
  if (!r.ok) throw new Error("sem publicação anterior (" + r.status + ")");
  const e = await r.json(), b = Buffer.from(e.dados, "base64");
  const k = crypto.pbkdf2Sync(process.env.SENHA, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
  const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64"));
  d.setAuthTag(b.subarray(-16));
  const j = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()])));
  if (QUAL === "produtos") { fs.writeFileSync(process.argv[2], JSON.stringify({ ano: j.ano, lojas: j.lojas, grupos: j.grupos, meses: j.meses, dias: j.dias || null })); console.log(`✅ produtos anteriores: ${Object.keys(j.meses).length} meses`); }
  else if (process.argv[4] === "completo") { fs.writeFileSync(process.argv[2], JSON.stringify(j)); console.log(`✅ categorias publicadas: até ${j.ate}`); }
  else { fs.writeFileSync(process.argv[2], JSON.stringify({ ano: j.ano, partes: j.partes })); console.log(`✅ leitura anterior: ${j.partes.length} quinzenas (até ${j.ate})`); }
} catch (e) { console.log("⚠️ " + String(e.message).slice(0, 120) + " — vai ler tudo do portal"); }
