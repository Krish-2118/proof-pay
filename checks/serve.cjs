"use strict";
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2" };

/** Serves files from one folder, and nothing outside it, not even through a link. */
function serve(root) {
  const base = fs.realpathSync(root);
  const server = http.createServer((req, res) => {
    const end = (code, body, type = "text/plain") => res.writeHead(code, { "Content-Type": `${type}; charset=utf-8` }).end(body);
    try {
      let file = path.join(base, decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
      if (!fs.existsSync(file)) return end(404, "Not found");
      file = fs.realpathSync(file);
      if (!file.startsWith(base + path.sep)) return end(403, "Outside the project");
      end(200, fs.readFileSync(file), TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
    } catch {
      end(400, "Bad request");
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

module.exports = { serve };
