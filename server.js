require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events, PermissionsBitField } = require("discord.js");

const E = process.env;
const PORT = E.PORT || 3000;
const BASE = (E.BASE_URL || "").replace(/\/$/, "");
const REDIRECT = `${BASE}/auth/callback`;
const SECRET = E.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "applications.json");
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]", "utf8");
const readApps = () => { try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch { return []; } };
const writeApps = (a) => fs.writeFileSync(DATA_FILE, JSON.stringify(a, null, 2), "utf8");

// ---- signed cookies (no extra packages) ----
const sign = (o) => { const p = Buffer.from(JSON.stringify(o)).toString("base64url"); return p + "." + crypto.createHmac("sha256", SECRET).update(p).digest("base64url"); };
const verify = (s) => {
  if (!s) return null;
  const [p, m] = s.split(".");
  if (!p || !m) return null;
  const x = crypto.createHmac("sha256", SECRET).update(p).digest("base64url");
  if (m.length !== x.length || !crypto.timingSafeEqual(Buffer.from(m), Buffer.from(x))) return null;
  try { return JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
};
const getCookies = (req) => Object.fromEntries((req.headers.cookie || "").split(";").map(c => c.trim()).filter(Boolean).map(c => { const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)]; }));
const setCookie = (res, n, v, age) => res.append("Set-Cookie", `${n}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`);
const session = (req) => { const s = verify(getCookies(req).sess); return s && s.exp > Date.now() ? s : null; };

const app = express();
app.use(express.json({ limit: "30kb" }));
app.use(express.static(path.join(__dirname, "public")));
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// ---- Discord login ----
app.get("/auth/login", (req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  setCookie(res, "state", state, 600);
  const q = new URLSearchParams({ client_id: E.DISCORD_CLIENT_ID, response_type: "code", redirect_uri: REDIRECT, scope: "identify guilds.join", state, prompt: "none" });
  res.redirect(`https://discord.com/oauth2/authorize?${q}`);
});

app.get("/auth/callback", async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state || state !== getCookies(req).state) return res.redirect("/?error=login");
    const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: E.DISCORD_CLIENT_ID, client_secret: E.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: REDIRECT })
    });
    const tok = await tokenRes.json();
    if (!tok.access_token) throw new Error("no token: " + JSON.stringify(tok));
    const me = await (await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${tok.access_token}` } })).json();
    if (!me.id) throw new Error("no user");
    setCookie(res, "sess", sign({ id: me.id, name: me.global_name || me.username, tag: me.username, at: tok.access_token, exp: Date.now() + 3600e3 }), 3600);
    res.redirect("/#apply");
  } catch (e) { console.error("OAuth error:", e.message); res.redirect("/?error=login"); }
});

app.get("/auth/logout", (req, res) => { setCookie(res, "sess", "", 0); res.redirect("/"); });
app.get("/api/me", (req, res) => { const s = session(req); res.json(s ? { loggedIn: true, name: s.name, id: s.id } : { loggedIn: false }); });

// ---- Applications ----
app.post("/api/applications", async (req, res) => {
  try {
    const s = session(req);
    if (!s) return res.status(401).json({ error: "سجّل دخولك بديسكورد أولاً." });
    const { fullName, category, age, reason } = req.body || {};
    if (![fullName, category, age, reason].every(v => String(v || "").trim())) return res.status(400).json({ error: "فضلاً أكمل جميع الحقول." });
    if (String(reason).length > 1200 || String(fullName).length > 80) return res.status(400).json({ error: "تجاوز أحد الحقول الحد المسموح." });
    if (!client.isReady()) return res.status(503).json({ error: "البوت غير متصل حالياً، حاول لاحقاً." });
    const all = readApps();
    if (all.some(x => x.discordId === s.id && x.status === "قيد المراجعة")) return res.status(409).json({ error: "عندك طلب قيد المراجعة بالفعل." });

    const channel = await client.channels.fetch(E.DISCORD_APPLICATION_CHANNEL_ID);
    if (!channel || !channel.isTextBased()) return res.status(500).json({ error: "تعذر العثور على روم التقديم." });

    const id = `BRQ-${Date.now().toString(36).toUpperCase()}`;
    const item = { id, fullName: String(fullName).trim(), discordName: s.tag, discordId: s.id, category: String(category).trim(), age: String(age).trim(), reason: String(reason).trim(), status: "قيد المراجعة", createdAt: new Date().toISOString(), accessToken: s.at };

    const embed = new EmbedBuilder().setColor(0xFFD23F).setTitle("⚡ طلب تقديم جديد | البرق")
      .setDescription(`**رقم الطلب:** ${id}\n**القسم:** ${item.category}\n**الاسم:** ${item.fullName}\n**الديسكورد:** <@${s.id}> (${s.tag})\n**ID:** ${s.id}\n**العمر:** ${item.age}\n\n**سبب التقديم:**\n${item.reason}`)
      .setFooter({ text: "ينتظر قرار الإدارة" }).setTimestamp();
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`accept:${id}`).setLabel("قبول").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`reject:${id}`).setLabel("رفض").setStyle(ButtonStyle.Danger));
    const message = await channel.send({ embeds: [embed], components: [row], allowedMentions: { parse: [] } });
    item.messageId = message.id; item.channelId = channel.id;
    all.push(item); writeApps(all);
    res.json({ ok: true, id });
  } catch (err) { console.error("Application error:", err); res.status(500).json({ error: "صار خطأ أثناء إرسال الطلب." }); }
});

async function addToGuild(item) {
  const guild = await client.guilds.fetch(E.DISCORD_GUILD_ID);
  const roles = E.DISCORD_MEMBER_ROLE_ID ? [E.DISCORD_MEMBER_ROLE_ID] : [];
  try { const m = await guild.members.fetch(item.discordId); if (roles.length) await m.roles.add(roles); return "كان داخل السيرفر وتم إعطاؤه الرتبة."; } catch {}
  if (!item.accessToken) return null;
  await guild.members.add(item.discordId, { accessToken: item.accessToken, roles });
  return "تمت إضافته للسيرفر تلقائياً مع الرتبة.";
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton()) return;
  const [action, appId] = interaction.customId.split(":");
  if (!["accept", "reject"].includes(action)) return;
  const reviewer = E.DISCORD_REVIEWER_ROLE_ID;
  const ok = interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator) || (reviewer && interaction.member?.roles?.cache?.has(reviewer));
  if (!ok) return interaction.reply({ content: "هذا الزر مخصص لفريق المراجعة.", ephemeral: true });
  const items = readApps();
  const item = items.find(x => x.id === appId);
  if (!item) return interaction.reply({ content: "لم أجد الطلب (قد يكون ضاع بعد إعادة تشغيل السيرفر).", ephemeral: true });
  if (item.status !== "قيد المراجعة") return interaction.reply({ content: `تم البت في الطلب: ${item.status}`, ephemeral: true });

  await interaction.deferUpdate();
  item.status = action === "accept" ? "مقبول" : "مرفوض";
  item.reviewedBy = interaction.user.tag; item.reviewedAt = new Date().toISOString();

  let joinNote = "";
  if (action === "accept") {
    try { joinNote = (await addToGuild(item)) || ""; } catch (e) { console.error("Join error:", e.message); }
  }
  delete item.accessToken;
  writeApps(items);

  const invite = E.DISCORD_INVITE_URL;
  const dm = action === "accept"
    ? `مبروك! تم قبول طلبك في **البرق ⚡**.${joinNote ? "\nتم ضمك للسيرفر." : (invite ? `\nادخل من هنا: ${invite}` : "\nتواصل مع الإدارة.")}`
    : "نشكرك على تقديمك في **البرق ⚡**. نعتذر، لم يتم قبول طلبك هذه المرة.";
  let dmNote = "تعذر إرسال خاص للمتقدم.";
  try { await (await client.users.fetch(item.discordId)).send(dm); dmNote = "أُرسلت النتيجة بالخاص."; } catch {}

  const embed = EmbedBuilder.from(interaction.message.embeds[0]).setColor(action === "accept" ? 0x20B26B : 0xD94343)
    .addFields({ name: "القرار", value: item.status, inline: true }, { name: "بواسطة", value: interaction.user.tag, inline: true });
  const done = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`done:${appId}`).setLabel(item.status).setStyle(action === "accept" ? ButtonStyle.Success : ButtonStyle.Danger).setDisabled(true));
  await interaction.editReply({ embeds: [embed], components: [done] });
  await interaction.followUp({ content: `تم. ${joinNote || (action === "accept" ? "لم أقدر أضيفه تلقائياً، أرسلت له الرابط." : "")} ${dmNote}`.trim(), ephemeral: true });
});

client.once(Events.ClientReady, c => console.log(`Discord bot ready: ${c.user.tag}`));
const token = (E.DISCORD_BOT_TOKEN || "").trim();
console.log("token exists:", !!token, "| length:", token.length, "| dots:", token.split(".").length - 1);
client.login(token).catch(err => console.error("Discord login failed:", err.message));
app.listen(PORT, () => console.log(`Albarq website running on port ${PORT}`));
