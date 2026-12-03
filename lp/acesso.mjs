// Cria (ou troca) o acesso de uma pessoa à página: embrulha a chave privada com a senha dela e grava em lp/acessos.json.
// A senha não fica guardada em lugar nenhum; sem ela, o arquivo não abre a chave.
// Pra dar acesso a mais alguém é preciso a chave privada: ela sai de um acesso que já existe (senha de quem já tem).
// Uso:
//   node lp/acesso.mjs nova <nome> <senha> <arquivo-chave-privada.pem>       (primeira vez)
//   node lp/acesso.mjs add  <nome> <senha-nova> <senha-de-quem-ja-tem>       (mais uma pessoa)
//   node lp/acesso.mjs tirar <nome>                                         (tira o acesso de alguém)
import fs from "node:fs"; import crypto from "node:crypto";
const ARQ = new URL("./acessos.json", import.meta.url);
const ler = () => { try { return JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch (e) { return { v: 1, acessos: [] }; } };
function embrulha(nome, senha, pkcs8) {
  const iter = 600000, salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const k = crypto.pbkdf2Sync(senha, salt, iter, 32, "sha256"), c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const d = Buffer.concat([c.update(pkcs8), c.final(), c.getAuthTag()]);
  return { id: crypto.createHash("sha256").update("lp:" + nome).digest("hex").slice(0, 10), iter, salt: salt.toString("base64"), iv: iv.toString("base64"), dados: d.toString("base64") };
}
function desembrulha(a, senha) {
  const k = crypto.pbkdf2Sync(senha, Buffer.from(a.salt, "base64"), a.iter, 32, "sha256"), b = Buffer.from(a.dados, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(a.iv, "base64")); d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(0, -16)), d.final()]);
}
export function chavePrivada(senha) {
  for (const a of ler().acessos) { try { return desembrulha(a, senha); } catch (e) {} }
  throw new Error("senha não abre nenhum acesso");
}
const [, , cmd, nome, senha, extra] = process.argv;
if (cmd) {
  const j = ler();
  const id = nome && crypto.createHash("sha256").update("lp:" + nome).digest("hex").slice(0, 10);
  if (cmd === "tirar") { j.acessos = j.acessos.filter((a) => a.id !== id); }
  else {
    if (!nome || !senha || !extra || senha.length < 12) throw new Error("uso: veja o topo do arquivo (senha com 12+ caracteres)");
    const pkcs8 = cmd === "nova" ? crypto.createPrivateKey(fs.readFileSync(extra)).export({ type: "pkcs8", format: "der" }) : chavePrivada(extra);
    j.acessos = j.acessos.filter((a) => a.id !== id).concat(embrulha(nome, senha, pkcs8));
  }
  fs.writeFileSync(ARQ, JSON.stringify(j, null, 1));
  console.log(`✅ acessos: ${j.acessos.length}`);
}
