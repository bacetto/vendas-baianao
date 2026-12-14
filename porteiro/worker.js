// Porteiro dos painéis do Baianão: senha + código do Google Authenticator (TOTP), um acesso por pessoa.
// Entrega a chave dos dados só pra quem passou pelos dois. Sessão assinada (HMAC), por aparelho, com validade.
// Secrets do worker: PORTEIRO = {"seg": "<hex>", "usuarios": {"gabriel": {nome, s(salt b64), h(pbkdf2 b64), t(base32), v}}}
//                    CHAVE_DADOS = chave forte (hex) que cifra os dados dos painéis
const ORIGENS = ["https://bacetto.github.io"];
const DIAS_SESSAO = 30, MAX_ERROS = 5, JANELA_ERROS = 15 * 60;

const enc = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (s) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64url = (s) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
const igual = (a, b) => { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };

function base32(s) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, val = 0; const out = [];
  for (const c of s.replace(/=+$/, "").toUpperCase()) { val = (val << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
async function totp(segredo, passo) {
  const k = await crypto.subtle.importKey("raw", base32(segredo), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const m = new ArrayBuffer(8); new DataView(m).setUint32(4, passo);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, m)); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}
async function codigoOk(segredo, codigo) {
  if (!/^\d{6}$/.test(codigo || "")) return false;
  const p = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) if (igual(await totp(segredo, p + d), codigo)) return true;
  return false;
}
async function senhaOk(u, senha) {
  if (!senha || senha.length > 200) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
  const h = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: ub64(u.s), iterations: 100000, hash: "SHA-256" }, k, 256);
  return igual(b64(h), u.h);
}
async function hmac(seg, txt) {
  const k = await crypto.subtle.importKey("raw", enc.encode(seg), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(txt)))));
}
async function criaToken(cfg, usuario, v) {
  const corpo = b64url(JSON.stringify({ u: usuario, v, exp: Math.floor(Date.now() / 1000) + DIAS_SESSAO * 86400 }));
  return `${corpo}.${await hmac(cfg.seg, corpo)}`;
}
async function leToken(cfg, token) {
  const [corpo, ass] = String(token || "").split(".");
  if (!corpo || !ass || !igual(await hmac(cfg.seg, corpo), ass)) return null;
  const t = JSON.parse(ub64url(corpo)); const u = cfg.usuarios[t.u]; if (bloqueado(t.u, u)) return null;
  if (!u || u.v !== t.v || t.exp < Date.now() / 1000) return null;
  return { usuario: t.u, nome: u.nome, exp: t.exp };
}
// trava de tentativas erradas por IP+usuário (cache da borda; sem custo)
const chaveErro = (ip, u) => new Request(`https://porteiro.erros/${encodeURIComponent(ip)}/${encodeURIComponent(u)}`);
async function erros(ip, u) { const r = await caches.default.match(chaveErro(ip, u)); return r ? Number(await r.text()) || 0 : 0; }
async function marcaErro(ip, u) { const n = (await erros(ip, u)) + 1; await caches.default.put(chaveErro(ip, u), new Response(String(n), { headers: { "Cache-Control": `max-age=${JANELA_ERROS}` } })); return n; }

// 07/12 (Gabriel): Ednilson desligado. Usuário bloqueado: não entra e as sessões abertas caem.
const BLOQUEADOS = ["ednilson", "ed"];
const bloqueado = (id, u) => BLOQUEADOS.includes(String(id)) || /ednilson/i.test(String(u?.nome || ""));

function resp(obj, status, origem) {
  return new Response(status === 204 ? null : JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": origem, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Vary": "Origin" } });
}
export default {
  async fetch(req, env) {
    const origem = req.headers.get("Origin") || "";
    const okOrigem = ORIGENS.includes(origem) ? origem : ORIGENS[0];
    if (req.method === "OPTIONS") return resp({}, 204, okOrigem);
    // 09/12 (Gabriel): dados "ao vivo" sem o cache de 5 min do GitHub e sem o limite de 60 consultas/hora da API.
    // Pega o commit atual do ramo pelo git (info/refs, guardado 15 s) e devolve o arquivo daquele commit. Os arquivos já são cifrados.
    if (req.method === "GET" && new URL(req.url).pathname === "/ultimo") {
      const u = new URL(req.url), arq = u.searchParams.get("arq") || "dados.enc", ramo = u.searchParams.get("ramo") || "dados";
      const PODE = { dados: ["dados.enc", "dias.enc", "estoque.enc", "estoque-R1.enc", "estoque-R2.enc", "estoque-R3.enc", "estoque-R4.enc", "vivo.enc", "vivo-R1.enc", "vivo-R2.enc", "vivo-R3.enc", "vivo-R4.enc"], status: ["status.json"], aprovacao: ["estado.enc"], "wa-codigo": ["codigo.txt"], "lp-base": ["custos.enc"] };
      if (!(PODE[ramo] || []).includes(arq)) return new Response("nao", { status: 404, headers: { "Access-Control-Allow-Origin": okOrigem } });
      try {
        // 13/12 (limite de CPU do plano grátis): o commit de cada ramo fica guardado 15 s na borda — a maioria das
        // consultas vira só uma leitura de cache, sem baixar nem procurar nada.
        const ck = new Request(`https://porteiro.cache/sha/${ramo}`);
        let sha = await caches.default.match(ck).then((r) => (r ? r.text() : "")).catch(() => "");
        if (!sha) {
          const refs = await (await fetch("https://github.com/bacetto/vendas-baianao.git/info/refs?service=git-upload-pack", { cf: { cacheTtl: 15, cacheEverything: true } })).text();
          const i = refs.indexOf(" refs/heads/" + ramo + "\n");
          sha = i >= 40 ? refs.slice(i - 40, i) : "";
          if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("sem sha");
          await caches.default.put(ck, new Response(sha, { headers: { "Cache-Control": "max-age=15" } })).catch(() => {});
        }
        if (u.searchParams.get("sha") === "1") return new Response(JSON.stringify({ sha }), { status: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": okOrigem, "Cache-Control": "no-store", "Vary": "Origin" } });
        const r = await fetch(`https://raw.githubusercontent.com/bacetto/vendas-baianao/${sha}/${arq}`, { cf: { cacheTtl: 86400, cacheEverything: true } });
        if (!r.ok) throw new Error("raw " + r.status);
        return new Response(r.body, { status: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": okOrigem, "Access-Control-Expose-Headers": "X-Sha", "X-Sha": sha, "Cache-Control": "no-store", "Vary": "Origin" } });
      } catch (e) { return new Response(JSON.stringify({ erro: String(e.message || e) }), { status: 502, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": okOrigem } }); }
    }
    if (req.method !== "POST") return resp({ ok: true, servico: "porteiro" }, 200, okOrigem);
    if (!ORIGENS.includes(origem)) return resp({ erro: "origem" }, 403, okOrigem);
    let cfg; try { cfg = JSON.parse(env.PORTEIRO); } catch { return resp({ erro: "config" }, 500, okOrigem); }
    const rota = new URL(req.url).pathname;
    const corpo = await req.json().catch(() => ({}));
    const ip = req.headers.get("CF-Connecting-IP") || "?";
    if (rota === "/entrar") {
      const usuario = String(corpo.usuario || "").trim().toLowerCase();
      if ((await erros(ip, usuario)) >= MAX_ERROS) return resp({ erro: "bloqueado", msg: "Muitas tentativas erradas. Espere 15 minutos." }, 429, okOrigem);
      const u = bloqueado(usuario, cfg.usuarios[usuario]) ? null : cfg.usuarios[usuario];
      const ok = u && (await senhaOk(u, String(corpo.senha || ""))) && (await codigoOk(u.t, String(corpo.codigo || "").replace(/\s/g, "")));
      if (!ok) { const n = await marcaErro(ip, usuario); await new Promise((r) => setTimeout(r, 600)); return resp({ erro: "invalido", msg: n >= MAX_ERROS ? "Muitas tentativas erradas. Espere 15 minutos." : "Usuário, senha ou código incorreto." }, 401, okOrigem); }
      return resp({ token: await criaToken(cfg, usuario, u.v), chave: env.CHAVE_DADOS, nome: u.nome, dias: DIAS_SESSAO }, 200, okOrigem);
    }
    if (rota === "/chave") {
      const s = await leToken(cfg, corpo.token);
      if (!s) return resp({ erro: "sessao" }, 401, okOrigem);
      return resp({ chave: env.CHAVE_DADOS, nome: s.nome, exp: s.exp }, 200, okOrigem);
    }
    return resp({ erro: "rota" }, 404, okOrigem);
  },
};
