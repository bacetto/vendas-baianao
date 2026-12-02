// 02/12 (Gabriel): um acesso por regional nos Portes das Lojas — cada líder só vê as lojas do próprio regional.
// Mesma senha do regional nas Vendas por Categoria ("r1-…"). Uso: RAW_SENHA=... node portes/por-regional.mjs saida/portes.json pub
import fs from "node:fs";
import { REGS, senhaRegional, cifra } from "../categorias/por-regional.mjs";
const [, , ent, dir] = process.argv, chave = process.env.RAW_SENHA;
if (!chave) throw new Error("Falta RAW_SENHA");
const j = JSON.parse(fs.readFileSync(ent, "utf8"));
for (const r of REGS) {
  const o = { ...j, soReg: r, partes: j.partes.map((p) => ({ ...p, lojas: (p.lojas || []).filter((l) => l[2] === r) })) };
  const n = new Set(o.partes.flatMap((p) => p.lojas.map((l) => l[0]))).size;
  if (!n || o.partes.some((p) => p.lojas.some((l) => l[2] !== r))) throw new Error(`${r}: vazio ou com loja de outro regional`);
  cifra(o, senhaRegional(chave, r), `${dir}/portes-${r}.enc`);
  console.log(`✅ ${r}: ${n} lojas`);
}
