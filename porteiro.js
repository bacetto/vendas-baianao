// Porteiro dos painéis do Baianão — login com senha + código do Google Authenticator (um acesso por pessoa).
// Uso na página: const chave = await Porteiro.chave();  (a chave abre os dados criptografados)
(() => {
  const URL_P = "https://porteiro-baianao.gabriel-bacetto.workers.dev";
  const TK = "porteiro-token";
  let chaveMem = null, pend = null;
  const pega = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
  const poe = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} };
  async function post(rota, corpo) {
    const r = await fetch(URL_P + rota, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j };
  }
  function css() {
    if (document.getElementById("porteiro-css")) return;
    const s = document.createElement("style"); s.id = "porteiro-css";
    s.textContent = `#porteiro{position:fixed;inset:0;z-index:99999;visibility:visible;background:#f3f5f9;display:flex;align-items:center;justify-content:center;font-family:Poppins,system-ui,sans-serif;padding:16px}
#porteiro .c{background:#fff;border-radius:16px;box-shadow:0 8px 30px rgba(10,30,70,.12);padding:26px 22px;width:100%;max-width:360px;text-align:center}
#porteiro img{height:50px;margin:0 auto 12px;display:block}#porteiro b{font-size:17px;color:#0b2a5b}#porteiro p{color:#5b6475;font-size:13px;margin:6px 0 16px}
#porteiro input{width:100%;box-sizing:border-box;margin-bottom:10px;padding:11px 12px;border:1px solid #d5dbe5;border-radius:9px;font:inherit;font-size:15px}
#porteiro input.cod{letter-spacing:6px;text-align:center;font-size:20px;font-weight:700}
#porteiro button{width:100%;padding:11px;border:0;border-radius:9px;background:#0b2a5b;color:#fff;font:inherit;font-weight:700;font-size:15px;cursor:pointer}
#porteiro button:disabled{opacity:.6}#porteiro .e{color:#c62828;min-height:18px;font-size:13px;margin-top:10px}#porteiro small{display:block;color:#8a93a3;font-size:11px;margin-top:12px}`;
    document.head.appendChild(s);
  }
  function tela(msgErro) {
    return new Promise((ok) => {
      css(); document.getElementById("porteiro")?.remove();
      const d = document.createElement("div"); d.id = "porteiro";
      d.innerHTML = `<form class="c" autocomplete="on"><img src="https://baianao.com.br/cdn/shop/files/logo_d4a14027-c809-4795-88f1-a011c0050bb3.png?v=1746454030" alt="Baianão"><b>Acesso restrito</b><p>Entre com seu usuário, sua senha e o código de 6 dígitos do Google Authenticator.</p>
<input name="u" placeholder="Usuário" autocomplete="username" autocapitalize="none" required value="${pega("porteiro-usuario").replace(/"/g, "")}">
<input name="s" type="password" placeholder="Senha" autocomplete="current-password" required>
<input name="c" class="cod" placeholder="000000" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required>
<button>Entrar</button><div class="e">${msgErro || ""}</div><small>Este aparelho fica conectado por 30 dias.</small></form>`;
      document.body.appendChild(d);
      const f = d.querySelector("form"), e = d.querySelector(".e"), bt = d.querySelector("button");
      (f.u.value ? f.s : f.u).focus();
      f.onsubmit = async (ev) => {
        ev.preventDefault(); bt.disabled = true; e.textContent = "";
        try {
          const r = await post("/entrar", { usuario: f.u.value, senha: f.s.value, codigo: f.c.value });
          if (!r.ok) { e.textContent = r.j.msg || "Usuário, senha ou código incorreto."; f.c.value = ""; f.c.focus(); bt.disabled = false; return; }
          poe(TK, r.j.token); poe("porteiro-usuario", f.u.value.trim().toLowerCase()); d.remove(); ok(r.j.chave);
        } catch { e.textContent = "Sem conexão com o servidor de acesso. Tente de novo."; bt.disabled = false; }
      };
    });
  }
  async function chave() {
    if (window.__PORTEIRO_CHAVE) return window.__PORTEIRO_CHAVE; // prints automáticos (já têm a chave dos dados)
    if (chaveMem) return chaveMem;
    if (pend) return pend;
    pend = (async () => {
      const t = pega(TK);
      if (t) {
        try { const r = await post("/chave", { token: t }); if (r.ok && r.j.chave) return (chaveMem = r.j.chave); if (r.status === 401) poe(TK, ""); }
        catch { /* sem rede: pede login (que também avisa se não conectar) */ }
      }
      return (chaveMem = await tela());
    })();
    try { return await pend; } finally { pend = null; }
  }
  function sair() { poe(TK, ""); chaveMem = null; location.reload(); }
  window.Porteiro = { chave, sair };
})();
