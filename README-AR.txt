1) افتح .env وبدّل PASTE_NEW_BOT_TOKEN_HERE بالتوكن الجديد (Developer Portal > Bot > Reset Token)
2) شغّل start.bat  (او: npm install  ثم  node check.js  ثم  node server.js)
3) افتح http://localhost:3000

Developer Portal > OAuth2 > Redirects لازم فيه:
  http://localhost:3000/auth/callback
  https://al-braq-ak0j.onrender.com/auth/callback

Render: Environment > Add from .env والصق محتوى render.env (بعد ما تحط التوكن)، ثم Save, rebuild, and deploy
GitHub: ارفع server.js و package.json و public/ فقط. لا ترفع .env ولا render.env
