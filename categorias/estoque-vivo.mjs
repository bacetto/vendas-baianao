// 10/12 (Gabriel): estoque quase ao vivo pra página de categorias (Ruptura, Metas).
// Lê saida/estoque.json (coleta, a cada ~5 min) e as lojas do saida/dados.json, e grava em <dir>:
//   estoque.enc        rede toda (chave dos dados, gerência pelo Porteiro)
//   estoque-R#.enc     só as lojas do regional + CD (97), com o total da rede por produto — senha do regional
// Só recifra quando o estoque.json mudou (a cifra é pesada); senão reaproveita o cache em saida/est-pub.
import fs from "fs";
import { REGS, senhaRegional, cifra } from "./por-regional.mjs";
const [, , fe, fd, dir] = process.argv, chave = process.env.SENHA, cache = "saida/est-pub";
if (!chave) throw new Error("Falta SENHA");
const marca = `${cache}/.mtime`, mt = String(fs.statSync(fe).mtimeMs);
if (!(fs.existsSync(marca) && fs.readFileSync(marca, "utf8") === mt)) {
  const est = JSON.parse(fs.readFileSync(fe, "utf8")), D = JSON.parse(fs.readFileSync(fd, "utf8"));
  fs.rmSync(cache, { recursive: true, force: true }); fs.mkdirSync(cache, { recursive: true });
  cifra(est, chave, `${cache}/estoque.enc`);
  const t = {}; for (const [c, x] of Object.entries(est.d || {})) t[c] = Object.values(x).reduce((a, b) => a + b, 0);
  for (const r of REGS) {
    const nums = new Set(Object.values(D.lojas || {}).filter((l) => l.regional === r).map((l) => String(l.num).padStart(2, "0")));
    if (!nums.size) { console.log(`⚠️ ${r}: sem lojas no dados.json, estoque do regional não publicado`); continue; }
    nums.add("97");
    const f = (o) => Object.fromEntries(Object.entries(o || {}).map(([c, x]) => [c, Object.fromEntries(Object.entries(x).filter(([lj]) => nums.has(lj)))]).filter(([, x]) => Object.keys(x).length));
    cifra({ em: est.em, d: f(est.d), m: f(est.m), t }, senhaRegional(chave, r), `${cache}/estoque-${r}.enc`);
  }
  fs.writeFileSync(marca, mt);
  console.log(`✅ estoque recifrado (${Object.keys(est.d).length} produtos)`);
}
for (const a of fs.readdirSync(cache)) if (a.endsWith(".enc")) fs.copyFileSync(`${cache}/${a}`, `${dir}/${a}`);
