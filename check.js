require("dotenv").config();
const E = process.env;
const token = (E.DISCORD_BOT_TOKEN || "").trim();
const api = (p) => fetch("https://discord.com/api/v10" + p, { headers: { Authorization: "Bot " + token } });
const line = (ok, msg) => console.log((ok ? "[ تمام ] " : "[ خطأ  ] ") + msg);

(async () => {
  if (!token) return line(false, "DISCORD_BOT_TOKEN فاضي. تأكد إن ملف .env في نفس مجلد check.js واسمه .env بالضبط");
  const me = await api("/users/@me");
  if (me.status === 401) {
    line(false, "ديسكورد رفض التوكن (401). التوكن ملغي أو قديم أو من تطبيق ثاني.");
    console.log("الحل: Developer Portal > تطبيقك > Bot > Reset Token > Copy، والصقه في .env ثم شغّل check.js مرة ثانية.");
    return;
  }
  if (!me.ok) return line(false, "رد غير متوقع من ديسكورد: " + me.status);
  const bot = await me.json();
  line(true, `التوكن شغال. اسم البوت: ${bot.username}`);
  line(bot.id === E.DISCORD_CLIENT_ID, bot.id === E.DISCORD_CLIENT_ID
    ? "DISCORD_CLIENT_ID يطابق البوت"
    : `DISCORD_CLIENT_ID غلط. لازم يكون: ${bot.id}`);

  const g = await api("/guilds/" + E.DISCORD_GUILD_ID);
  line(g.ok, g.ok ? "البوت داخل السيرفر" : "البوت مو داخل السيرفر أو DISCORD_GUILD_ID غلط");

  const c = await api("/channels/" + E.DISCORD_APPLICATION_CHANNEL_ID);
  line(c.ok, c.ok ? "البوت يشوف روم التقديمات" : "ما يقدر يوصل للروم. تأكد من الـ ID وصلاحية View Channel");

  for (const k of ["DISCORD_CLIENT_SECRET", "DISCORD_REVIEWER_ROLE_ID", "DISCORD_MEMBER_ROLE_ID", "DISCORD_INVITE_URL", "BASE_URL", "SESSION_SECRET"])
    line(!!(E[k] || "").trim(), E[k] ? k + " موجود" : k + " فاضي");
})().catch((e) => line(false, "تعذر الاتصال بديسكورد: " + e.message));
