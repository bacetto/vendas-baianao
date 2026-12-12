// 12/12: abre o raw.enc da coleta do painel (ramo dados-raw) com a chave dos dados (SENHA) → raw.json
// Uso: node src/ler-raw.js <raw.enc> <raw.json>
import fs from "node:fs";
import crypto from "node:crypto";
import zlib from "node:zlib";
const [, , ENT, SAI] = process.argv, chave = process.env.SENHA;
if (!chave) throw new Error("Falta SENHA");
const e = JSON.parse(fs.readFileSync(ENT, "utf8")), b = Buffer.from(e.dados, "base64");
const k = crypto.pbkdf2Sync(chave, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16));
let x = Buffer.concat([d.update(b.subarray(0, -16)), d.final()]); try { x = zlib.gunzipSync(x); } catch {}
fs.writeFileSync(SAI, x); console.log("✅ dados da coleta abertos");
