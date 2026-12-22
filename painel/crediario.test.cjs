// node painel/crediario.test.cjs
const a = require("node:assert"), { pendentes, juntar } = require("./crediario.cjs");
const P = { hoje: { inicio: "2026-12-22", fim: "2026-12-22" }, ontem: { inicio: "2026-12-21", fim: "2026-12-21" }, mes: { inicio: "2026-12-01", fim: "2026-12-22" }, mesAnt: { inicio: "2026-11-01", fim: "2026-11-30" }, mesAntAteHoje: { inicio: "2026-11-01", fim: "2026-11-22" } };
const r = { porMetodo: [{ chave: "BRC", qtd: 2, valorBruto: 100, valorLiquido: 99 }, { chave: "CC", qtd: 3, valorBruto: 300, valorLiquido: 290 }, { chave: "NCC", qtd: 1, valorBruto: 50 }, { chave: "CR", qtd: 1, valorBruto: 50 }, { chave: "Não informado", qtd: 9, valorBruto: 0, valorLiquido: 9999 }],
  porLoja: [{ loja: "09", porMetodo: { BRC: 99, CC: 290, NCC: 50 } }], porDia: [{ data: "2026-12-22", porMetodo: { BRC: 99, CC: 290, XYZ: 10, CR: 50, "Não informado": 9999 } }] };
const t0 = Date.parse("2026-12-22T12:00:00Z"), iso = (m) => new Date(t0 + m * 6e4).toISOString();
a.deepEqual(pendentes(P, null, t0).map((x) => x.k), ["hoje", "mes"]);
let d = null;
for (let i = 0; i < 4; i++) d = juntar(d, pendentes(P, d, t0).map((x) => ({ ...x, r })), [{ codigoProtheus: "0010009 ", tradeName: "PARIPE", regional: "R3" }], iso(0));
a.deepEqual(Object.keys(d.periodos).sort(), ["hoje", "mes", "mesAnt", "mesAntAteHoje", "ontem"]);
a.deepEqual(d.periodos.hoje.metodos, { BRC: [2, 100], CC: [3, 300] });          // só venda
a.deepEqual(d.periodos.hoje.lojas, { 9: { BRC: 99, CC: 290 } });
a.deepEqual(d.periodos.hoje.dias, [["2026-12-22", 99, 399]]);                   // sigla nova conta como venda, não como crediário
a.deepEqual(d.lojas[9], { nome: "PARIPE", regional: "R3" });
a.deepEqual(pendentes(P, d, t0 + 6e4).map((x) => x.k), ["hoje"]);               // 1 min depois: só hoje
a.deepEqual(pendentes(P, d, t0 + 6 * 6e4).map((x) => x.k), ["hoje", "mes"]);    // 6 min depois: mês também
const f = juntar(d, [{ k: "hoje", ...P.hoje, erro: "fora do ar" }], [], iso(5));
a.equal(f.periodos.hoje.lidoEm, iso(0)); a.equal(f.lojas[9].nome, "PARIPE");    // falha mantém a última leitura boa
console.log("ok");
