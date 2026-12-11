// Webbproxy med DuckDuckGo-sök inbyggd. Inga beroenden, kräver Node 18+.
// Valfritt lösenord: sätt miljövariabeln PASSWORD (användarnamn: valfritt).
const http = require("http");
const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.PASSWORD || "";

const HOME = `<!doctype html><html lang="sv"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sök</title>
<style>
body{font-family:system-ui,sans-serif;background:#161614;color:#eee;display:flex;min-height:100vh;margin:0;align-items:center;justify-content:center}
form{width:min(560px,92vw);text-align:center}
h1{font-weight:600;margin-bottom:18px}
input{width:100%;box-sizing:border-box;padding:14px 16px;font-size:17px;border-radius:12px;border:1px solid #444;background:#222;color:#eee}
button{margin-top:12px;padding:12px 22px;font-size:16px;border:0;border-radius:10px;background:#6b9bff;color:#111;cursor:pointer}
p{color:#999;font-size:14px}
</style>
<form action="/" method="get">
<h1>Sök eller skriv en adress</h1>
<input name="q" placeholder="Sök på DuckDuckGo eller skriv t.ex. cork7.com" autofocus autocomplete="off" autocapitalize="off">
<button>Gå</button>
<p>Sökningar går via DuckDuckGo, adresser öppnas via proxyn.</p>
</form></html>`;

function isUrlLike(s) {
  if (/\s/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(s);
}

function resolveTarget(u) {
  const q = (u.searchParams.get("q") || "").trim();
  const direct = (u.searchParams.get("url") || "").trim();
  try {
    if (direct) return new URL(/^https?:\/\//i.test(direct) ? direct : "https://" + direct);
    if (q) {
      if (isUrlLike(q)) return new URL(/^https?:\/\//i.test(q) ? q : "https://" + q);
      return new URL("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(q));
    }
  } catch {}
  return null;
}

function authed(req) {
  if (!PASSWORD) return true;
  const h = req.headers.authorization || "";
  if (!h.startsWith("Basic ")) return false;
  const pass = Buffer.from(h.slice(6), "base64").toString().split(":").slice(1).join(":");
  return pass === PASSWORD;
}

// Sökruta överst på varje proxad sida
const BAR = `<form action="/" method="get" style="position:fixed;top:0;left:0;right:0;z-index:2147483647;margin:0;padding:6px;background:#222;display:flex;gap:6px;font-family:system-ui"><input name="q" placeholder="Sök eller adress" style="flex:1;min-width:0;padding:8px;font-size:16px;border-radius:8px;border:1px solid #555;background:#111;color:#eee"><button style="padding:8px 14px;border:0;border-radius:8px;background:#6b9bff">Gå</button></form><div style="height:52px"></div>`;

http.createServer(async (req, res) => {
  if (!authed(req)) {
    res.writeHead(401, { "www-authenticate": 'Basic realm="proxy"' });
    return res.end("Lösenord krävs");
  }
  const u = new URL(req.url, "http://localhost");
  const target = u.pathname === "/" ? resolveTarget(u) : null;

  if (!target) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(HOME);
  }

  try {
    const upstream = await fetch(target, {
      redirect: "follow",
      headers: {
        "user-agent": req.headers["user-agent"] || "Mozilla/5.0",
        "accept": req.headers["accept"] || "*/*",
        "accept-language": req.headers["accept-language"] || "en",
      },
    });
    const type = upstream.headers.get("content-type") || "application/octet-stream";
    const headers = { "content-type": type };

    if (type.includes("text/html")) {
      let html = await upstream.text();
      const base = upstream.url;
      html = html.replace(/(<a\b[^>]*?\shref=)(["'])(.*?)\2/gi, (m, pre, q, href) => {
        if (/^(#|javascript:|mailto:|tel:)/i.test(href)) return m;
        try {
          const abs = new URL(href.replace(/&amp;/g, "&"), base).href;
          return `${pre}${q}/?url=${encodeURIComponent(abs)}${q}`;
        } catch { return m; }
      });
      html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${base}">`);
      html = html.replace(/<body([^>]*)>/i, `<body$1>${BAR}`);
      res.writeHead(upstream.status, headers);
      return res.end(html);
    }
    res.writeHead(upstream.status, headers);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("Kunde inte hämta sidan: " + err.message);
  }
}).listen(PORT, () => console.log("Proxy kör på port " + PORT));
