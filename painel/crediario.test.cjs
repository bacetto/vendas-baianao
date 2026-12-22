// node painel/crediario.test.cjs
const a = require("node:assert"), { pendentes, coletarCrediario, juntar } = require("./crediario.cjs"), { periodosPainel } = require("./agregar.cjs");
const t0 = Date.parse("2026-12-22T12:00:00Z"), P = periodosPainel(t0), iso = (m) => new Date(t0 + m * 6e4).toISOString(), todos = (d, m) => pendentes(P, d, t0 + m * 6e4).map((x) => x.k), ks = (d, m) => todos(d, m).filter((k) => !/^\d/.test(k));
const r = { porMetodo: [{ chave: "BRC", qtd: 2, valorBruto: 100, valorLiquido: 99 }, { chave: "CC", qtd: 3, valorBruto: 300, valorLiquido: 290 }, { chave: "NCC", qtd: 1, valorBruto: 50 }, { chave: "CR", qtd: 1, valorBruto: 50 }, { chave: "Não informado", qtd: 9, valorBruto: 0, valorLiquido: 9999 }],
  porLoja: [{ loja: "09", porMetodo: { BRC: 99, CC: 290, NCC: 50 } }], porDia: [{ data: "2026-12-22", porMetodo: { BRC: 99, CC: 290, XYZ: 10, CR: 50, "Não informado": 9999 } }] };
a.deepEqual(ks(null, 0), ["hoje", "mes", "mesAteOntem"]);
let d = null;
for (let i = 0; i < 3; i++) d = juntar(d, pendentes(P, d, t0 + i).map((x) => ({ ...x, r })), [{ codigoProtheus: "0010009 ", tradeName: "PARIPE", regional: "R3" }], iso(0));
a.deepEqual(Object.keys(d.periodos).sort(), ["hoje", "mes", "mesAnt", "mesAntParcial", "mesAteOntem", "ontem"]);
a.deepEqual(d.periodos.hoje.metodos, { BRC: [2, 100], CC: [3, 300] });                       // só venda
a.deepEqual(d.periodos.hoje.lojas, { 9: { BRC: 99, CC: 290 } });
a.deepEqual(d.periodos.hoje.dias, [["2026-12-22", 99, 399, { BRC: 99 }]]);                   // sigla nova conta como venda, não como crediário
a.deepEqual(d.lojas[9], { nome: "PARIPE", regional: "R3" });
a.deepEqual(ks(d, 1), ["hoje"]); a.deepEqual(ks(d, 6), ["hoje", "mes"]);                     // 1 min: só hoje; 6 min: mês também
a.deepEqual(todos(null, 0).slice(3), ["2026-12-20", "2026-12-19", "2026-12-18", "2026-12-17"]);
a.deepEqual(Object.keys(d.dias).sort().slice(-2), ["2026-12-20", "2026-12-21"]);              // ontem entra pelo período "ontem"
a.deepEqual(d.dias["2026-12-20"], { m: { BRC: [2, 100], CC: [3, 300] }, j: { 9: { BRC: 99, CC: 290 } } });
const h = juntar(d, [{ k: "2026-12-08", inicio: "2026-12-08", fim: "2026-12-08", erro: "x" }], [], iso(0));
a.ok(!todos(h, 1).includes("2026-12-08"));                                                   // dia que falha vai pro fim da fila
let c = d; for (let i = 0; i < 100; i++) c = juntar(c, pendentes(P, c, t0).map((x) => ({ ...x, r })), [], iso(0));
a.equal(Object.keys(c.dias).length, 355); a.deepEqual(todos(c, 1), ["hoje"]);                  // 1º/jan a 21/dez, e para
const f = juntar(d, [{ k: "hoje", ...P.hoje, erro: "fora do ar" }], [], iso(5));
a.equal(f.periodos.hoje.lidoEm, iso(0)); a.equal(f.lojas[9].nome, "PARIPE");                 // falha mantém a última leitura boa
const g = juntar(null, [{ k: "mes", ...P.mes, erro: "x" }, { k: "mesAteOntem", ...P.mesAteOntem, erro: "x" }], [], iso(0));
a.deepEqual(ks(g, 1).slice(1), ["mesAntParcial", "ontem"]);                                  // período que falha não trava os outros
a.ok(!pendentes(periodosPainel(Date.parse("2026-12-01T12:00:00Z")), null).some((x) => x.k === "mesAteOntem")); // dia 1: sem dia fechado
globalThis.self = { webpackChunk_N_E: { push: ([, , fn]) => fn(Object.assign(() => ({ x1: { get: async (u) => { if (/12-01/.test(u)) throw new Error("fora do ar"); return r; } } }), { c: {} })) } };
coletarCrediario(pendentes(P, null, t0).slice(0, 3)).then((l) => { a.equal(self.__crediario, l); a.deepEqual(l.map((x) => [x.k, !!x.r]), [["hoje", true], ["mes", false], ["mesAteOntem", false]]); console.log("ok"); });
