// 02/12: troca a criptografia de um arquivo .enc: abre com a senha antiga (SENHA_ANTIGA) e cifra de novo com a chave nova (SENHA).
// Se já está com a chave nova, deixa como está. Uso: SENHA=... SENHA_ANTIGA=... node painel/recifrar.mjs arquivo.enc
import fs from "node:fs"; import zlib from "node:zlib"; import crypto from "node:crypto";
const arq = process.argv[2], { SENHA, SENHA_ANTIGA } = process.env;
if (!SENHA || !SENHA_ANTIGA) throw new Error("Faltam SENHA/SENHA_ANTIGA");
const e = JSON.parse(fs.readFileSync(arq, "utf8")), b = Buffer.from(e.dados, "base64");
const abre = (senha) => { const k = crypto.pbkdf2Sync(senha, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256"); const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(0, -16)), d.final()]); };
try { abre(SENHA); console.log(`${arq}: já está com a chave nova`); process.exit(0); } catch {}
const gz = abre(SENHA_ANTIGA); zlib.gunzipSync(gz); // confere que abriu de verdade
const iter = e.iter, salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const c = crypto.createCipheriv("aes-256-gcm", crypto.pbkdf2Sync(SENHA, salt, iter, 32, "sha256"), iv);
const d = Buffer.concat([c.update(gz), c.final(), c.getAuthTag()]);
fs.writeFileSync(arq, JSON.stringify({ iter, salt: salt.toString("base64"), iv: iv.toString("base64"), dados: d.toString("base64") }));
console.log(`✅ ${arq}: re-criptografado com a chave nova`);
