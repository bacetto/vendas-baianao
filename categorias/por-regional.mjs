// 02/12 (Gabriel): um acesso por regional na página Vendas por Categoria — cada líder só vê o próprio regional.
// Gera, para R1..R4, uma cópia dos dados SÓ com as lojas daquele regional e cifra com a senha do regional.
// A senha de cada regional é derivada da chave forte (DADOS_CHAVE): "r1-xxxxxxxx" (o prefixo diz qual arquivo abrir).
// Quem tem a senha do R1 baixa e decifra só o arquivo do R1 — os números dos outros regionais nem chegam no aparelho.
// Uso: RAW_SENHA=... node categorias/por-regional.mjs saida/categorias.json saida/produtos.json pub
import fs from "node:fs"; import crypto from "node:crypto"; import zlib from "node:zlib"; import { pathToFileURL } from "node:url";
export const REGS = ["R1", "R2", "R3", "R4"];
// 09/12 (Gabriel): R4 passou pro Rogério -> senha nova só pro R4 (a do Michel deixa de abrir). Pra trocar a de outro regional, ponha aqui.
export const TROCA = { R4: "rogerio" };
export const LOGIN = { R1: "uara", R2: "diego", R3: "alexandre", R4: "rogerio" };
export function senhaRegional(chave, r) {
  const h = crypto.createHmac("sha256", chave).update(`categorias-regional-${r}${TROCA[r] ? "-" + TROCA[r] : ""}`).digest();
  const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = "";
  for (let i = 0; i < 8; i++) s += a[h[i] % a.length];
  return `${r.toLowerCase()}-${s}`;
}
export function cifra(obj, senha, sai) {
  const iter = 600000, salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const k = crypto.pbkdf2Sync(senha, salt, iter, 32, "sha256"), c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const d = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final(), c.getAuthTag()]);
  fs.writeFileSync(sai, JSON.stringify({ iter, salt: salt.toString("base64"), iv: iv.toString("base64"), dados: d.toString("base64") }));
}
const filtra = (o, ok) => Object.fromEntries(Object.entries(o || {}).filter(([lj]) => ok(lj)));
// Totais da REDE TODA (lojas em funcionamento) por mês: só somas por produto/categoria, sem nenhuma loja.
// A aba Metas usa isso pra escolher os 10 mais vendidos da rede e calcular a fatia de cada loja na venda da rede.
// Mesma regra da página: loja em funcionamento = vendeu no último mês fechado.
function resumoRede(prod) {
  const ms = Object.keys(prod.meses || {}).sort(), fim = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
  const fech = ms.filter((m) => (prod.meses[m].ate || "") >= fim(m)), ref = fech.at(-1) || ms.at(-1), ativas = new Set();
  for (const o of Object.values(prod.meses[ref]?.gl || {})) for (const [lj, v] of Object.entries(o)) if (v > 0) ativas.add(lj);
  const meses = {};
  for (const m of ms) {
    const M = prod.meses[m], cat = {}; let venda = 0;
    for (const [g, o] of Object.entries(M.gl || {})) for (const [lj, v] of Object.entries(o)) if (ativas.has(lj)) { venda += v; cat[g] = (cat[g] || 0) + v; }
    const prods = [];
    for (const [g, c, n, mc, l] of M.prods || []) { let q = 0, v = 0; for (const [lj, [vv, qq]] of Object.entries(l)) if (ativas.has(lj)) { v += vv; q += qq; } if (v > 0 || q > 0) prods.push([g, c, n, mc, Math.round(q * 100) / 100, Math.round(v * 100) / 100]); }
    meses[m] = { venda: Math.round(venda * 100) / 100, cat, prods };
  }
  return { meses };
}
export function soRegional(cat, prod, r) {
  const c = { ...cat, soReg: r, partes: (cat.partes || []).map((p) => ({ ...p, reg: p.reg?.[r] ? { [r]: p.reg[r] } : {} })) };
  if (!prod) return { c, p: null };
  const ok = (lj) => prod.lojas?.[lj]?.regional === r;
  const meses = {};
  for (const [m, M] of Object.entries(prod.meses || {})) {
    meses[m] = { ...M, prods: (M.prods || []).map(([g, cod, n, mc, l]) => [g, cod, n, mc, filtra(l, ok)]).filter((x) => Object.keys(x[4]).length),
      gl: Object.fromEntries(Object.entries(M.gl || {}).map(([g, o]) => [g, filtra(o, ok)])) };
  }
  let dias = prod.dias;
  if (dias?.d) {
    const d = {}, usados = new Set();
    for (const [dia, D] of Object.entries(dias.d)) {
      const p = {}; for (const [k, l] of Object.entries(D.p || {})) { const f = filtra(l, ok); if (Object.keys(f).length) { p[k] = f; usados.add(k); } }
      d[dia] = { ...D, p, gl: Object.fromEntries(Object.entries(D.gl || {}).map(([g, o]) => [g, filtra(o, ok)])) };
    }
    dias = { ...dias, d, cat: filtra(dias.cat, (k) => usados.has(k)) };
  }
  // estoque: só as lojas do regional e o CD (97); chaves do estoque são o número da loja ("01")
  let estoque = prod.estoque;
  if (estoque) { const nums = new Set(Object.values(prod.lojas).filter((l) => l.regional === r).map((l) => String(l.num).padStart(2, "0")).concat("97"));
    const f = (o) => Object.fromEntries(Object.entries(o || {}).map(([c, x]) => [c, Object.fromEntries(Object.entries(x).filter(([lj]) => nums.has(lj)))]).filter(([, x]) => Object.keys(x).length));
    const t = {}; for (const [c, x] of Object.entries(prod.estoque.d || {})) t[c] = Object.values(x).reduce((a, b) => a + b, 0);   // total da rede (lojas + CD)
    estoque = { em: estoque.em, d: f(estoque.d), m: f(estoque.m), t }; }
  return { c, p: { ...prod, soReg: r, lojas: filtra(prod.lojas, ok), meses, dias, rede: resumoRede(prod), estoque } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , fc, fp, dir] = process.argv, chave = process.env.RAW_SENHA;
  if (!chave) throw new Error("Falta RAW_SENHA");
  const cat = JSON.parse(fs.readFileSync(fc, "utf8")), prod = fp && fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, "utf8")) : null;
  for (const r of REGS) {
    const { c, p } = soRegional(cat, prod, r), senha = senhaRegional(chave, r);
    // conferência: nenhuma loja de outro regional pode sair no arquivo do regional
    if (p) { const fora = Object.values(p.lojas).filter((l) => l.regional !== r).length; if (fora || !Object.keys(p.lojas).length) throw new Error(`${r}: arquivo com loja de outro regional ou vazio`); }
    cifra(c, senha, `${dir}/categorias-${r}.enc`);
    if (p) cifra(p, senha, `${dir}/produtos-${r}.enc`);
    console.log(`✅ ${r}: ${p ? Object.keys(p.lojas).length + " lojas" : "só categorias"}`);
  }
}
