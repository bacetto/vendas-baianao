// Selo da Central de Automações (02/12): o conteúdo da Central fica CRIPTOGRAFADO no repositório público.
// - Publicar (qualquer um, sem segredo):  node automacoes/selo.mjs selar central.html automacoes/central.enc
//     sela com a chave pública (automacoes/central-pub.json) — só quem passa pelo Porteiro consegue abrir.
// - Ler o conteúdo atual pra editar: rode o workflow "Ler Central" passando a SUA chave pública temporária
//     (node automacoes/selo.mjs par  -> gera par.json; manda o "pub" no workflow; depois
//      node automacoes/selo.mjs abrir <arquivo do ramo central-leitura> par.json central.html)
// - (só workflow, com DADOS_CHAVE) node automacoes/selo.mjs entregar <pub base64>  -> sela a Central pra essa chave pública
// Cripto: ECDH P-256 + HKDF-SHA256 -> AES-256-GCM (WebCrypto; igual no navegador).
import fs from "node:fs"; import zlib from "node:zlib"; import nodeCrypto from "node:crypto";
const S = globalThis.crypto.subtle;
const b64 = (u) => Buffer.from(u).toString("base64"), ub = (s) => new Uint8Array(Buffer.from(s, "base64"));
const AQUI = new URL(".", import.meta.url).pathname;
async function chaveAes(priv, pub, sal) {
  const bits = await S.deriveBits({ name: "ECDH", public: pub }, priv, 256);
  const hk = await S.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return S.deriveKey({ name: "HKDF", hash: "SHA-256", salt: sal, info: new TextEncoder().encode("central-baianao") }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function selar(bytes, pubJwk) {
  const dest = await S.importKey("jwk", pubJwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const sal = nodeCrypto.randomBytes(16), iv = nodeCrypto.randomBytes(12);
  const k = await chaveAes(eph.privateKey, dest, sal);
  const ct = await S.encrypt({ name: "AES-GCM", iv }, k, zlib.gzipSync(bytes));
  return { v: 1, epk: await S.exportKey("jwk", eph.publicKey), sal: b64(sal), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
export async function abrir(selado, privJwk) {
  const priv = await S.importKey("jwk", privJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const epk = await S.importKey("jwk", selado.epk, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const k = await chaveAes(priv, epk, ub(selado.sal));
  return zlib.gunzipSync(Buffer.from(await S.decrypt({ name: "AES-GCM", iv: ub(selado.iv) }, k, ub(selado.ct))));
}
// chave privada da Central (guardada criptografada com DADOS_CHAVE, igual aos dados dos painéis)
function privDaCentral(dadosChave) {
  const e = JSON.parse(fs.readFileSync(AQUI + "central-priv.enc", "utf8")), b = Buffer.from(e.dados, "base64");
  const k = nodeCrypto.pbkdf2Sync(dadosChave, Buffer.from(e.salt, "base64"), e.iter, 32, "sha256");
  const d = nodeCrypto.createDecipheriv("aes-256-gcm", k, Buffer.from(e.iv, "base64")); d.setAuthTag(b.subarray(-16));
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()])));
}
const [cmd, a1, a2, a3] = process.argv.slice(2);
if (cmd === "selar") {
  const pub = JSON.parse(fs.readFileSync(AQUI + "central-pub.json", "utf8"));
  fs.writeFileSync(a2, JSON.stringify(await selar(fs.readFileSync(a1), pub)));
  console.log(`✅ ${a1} selado em ${a2}`);
} else if (cmd === "par") {
  const p = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const par = { pub: await S.exportKey("jwk", p.publicKey), priv: await S.exportKey("jwk", p.privateKey) };
  fs.writeFileSync(a1 || "par.json", JSON.stringify(par));
  console.log(Buffer.from(JSON.stringify(par.pub)).toString("base64"));
} else if (cmd === "abrir") {
  const par = JSON.parse(fs.readFileSync(a2, "utf8"));
  fs.writeFileSync(a3, await abrir(JSON.parse(fs.readFileSync(a1, "utf8")), par.priv));
  console.log(`✅ aberto em ${a3}`);
} else if (cmd === "entregar") {
  if (!process.env.SENHA) throw new Error("Falta SENHA (DADOS_CHAVE)");
  const html = await abrir(JSON.parse(fs.readFileSync(AQUI + "central.enc", "utf8")), privDaCentral(process.env.SENHA));
  const pub = JSON.parse(Buffer.from(a1, "base64").toString());
  if (pub.d) throw new Error("mande só a chave PÚBLICA");
  fs.writeFileSync(a2 || "leitura.enc", JSON.stringify(await selar(html, pub)));
  console.log("✅ Central selada pra chave pedida");
} else if (cmd) { console.log("uso: selar | par | abrir | entregar"); process.exit(1); }
