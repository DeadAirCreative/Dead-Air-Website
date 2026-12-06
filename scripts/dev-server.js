#!/usr/bin/env node
// Local-only dev server with a live text-edit feature. Serves the site exactly
// like `python3 -m http.server`, but injects a small edit-mode script into
// every HTML response (never written to the committed files) and exposes a
// /__save-edit endpoint that writes approved text changes straight back to
// the real HTML source file on disk.
//
// This never runs on the live site — Netlify serves the committed files
// directly and knows nothing about this server or its endpoint.
//
// Usage: node scripts/dev-server.js [port]   (defaults to 8090)
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.argv[2]) || 8090;
const EDIT_CLIENT_PATH = path.join(__dirname, "dev-edit-client.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
  ".txt": "text/plain",
};

// Resolves a URL path to a file inside ROOT, refusing anything that would
// escape it (no editing/serving outside the project directory).
function safeResolve(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const resolved = path.normalize(path.join(ROOT, decoded));
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function handleSaveEdit(req, res) {
  let body = "";
  req.on("data", (chunk) => { body += chunk; if (body.length > 1e6) req.destroy(); });
  req.on("end", () => {
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return sendJson(res, 400, { error: "Malformed request body." });
    }
    const { file, oldText, newText } = payload || {};
    if (typeof file !== "string" || typeof oldText !== "string" || typeof newText !== "string") {
      return sendJson(res, 400, { error: "Request must include file, oldText and newText." });
    }
    if (oldText === newText) {
      return sendJson(res, 200, { ok: true, note: "No change." });
    }
    const filePath = safeResolve(file);
    if (!filePath || path.extname(filePath) !== ".html" || !fs.existsSync(filePath)) {
      return sendJson(res, 400, { error: "That file can't be edited through this tool." });
    }
    let content;
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      return sendJson(res, 500, { error: "Could not read the file." });
    }
    const occurrences = content.split(oldText).length - 1;
    if (occurrences !== 1) {
      return sendJson(res, 409, {
        error: occurrences === 0
          ? "Couldn't find that exact text in the file (it may contain formatting the editor can't match). No changes made."
          : `That text appears ${occurrences} times in the file, so I can't tell which one to change. No changes made.`,
      });
    }
    const updated = content.replace(oldText, newText);
    try {
      fs.writeFileSync(filePath, updated, "utf8");
    } catch {
      return sendJson(res, 500, { error: "Could not write the file." });
    }
    return sendJson(res, 200, { ok: true });
  });
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/__save-edit") {
    return handleSaveEdit(req, res);
  }

  if (req.method === "GET" && req.url === "/__dev-edit.js") {
    fs.readFile(EDIT_CLIENT_PATH, "utf8", (err, data) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": "application/javascript" });
      res.end(data);
    });
    return;
  }

  let urlPath = req.url.split("?")[0];
  if (urlPath === "/") urlPath = "/index.html";
  let filePath = safeResolve(urlPath);
  if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    return res.end("Not found");
  }

  const ext = path.extname(filePath);
  if (ext === ".html") {
    fs.readFile(filePath, "utf8", (err, html) => {
      if (err) { res.writeHead(500); return res.end("Server error"); }
      const injected = html.includes("</body>")
        ? html.replace("</body>", '<script src="/__dev-edit.js"></script></body>')
        : html + '<script src="/__dev-edit.js"></script>';
      res.writeHead(200, { "Content-Type": MIME[ext] });
      res.end(injected);
    });
    return;
  }

  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

// Bind to loopback only — this must never be reachable from other devices
// on the network, since /__save-edit writes to files with no auth check.
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Live-edit dev server running at http://localhost:${PORT} (loopback only)`);
  console.log("Click the Edit button in the corner of any page to edit text in place.");
});
