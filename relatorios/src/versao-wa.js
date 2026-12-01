// 30/11: o WhatsApp passou a recusar (erro 405) a versão que vem do Baileys. Pega a versão ATUAL do WhatsApp Web
// direto do web.whatsapp.com; se não der, usa a do Baileys.
import { fetchLatestBaileysVersion, fetchLatestWaWebVersion } from "@whiskeysockets/baileys";
export async function versaoWA() {
  try {
    const w = await fetchLatestWaWebVersion();
    if (w?.version && !w.error) { console.log(`▶ WhatsApp Web versão ${w.version.join(".")}`); return w.version; }
  } catch {}
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  console.log(`⚠️ versão do WhatsApp Web não lida; usando a do Baileys ${version?.join(".") || "padrão"}`);
  return version;
}
