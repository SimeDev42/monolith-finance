import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { loadDotEnv, resolvePort } from "./load-env.mjs";

loadDotEnv();

const PORT = resolvePort(process.env.PORT, 3000);
const HOST = process.env.HOST || "127.0.0.1";
const INTERNAL_PORT = resolvePort(
  process.env.INTERNAL_PORT,
  PORT === 65535 ? 65534 : PORT + 1
);

const certDir = path.join(process.cwd(), "data", ".certs");
const certPath = path.join(certDir, "localhost.pem");
const keyPath = path.join(certDir, "localhost-key.pem");

function collectSanHosts() {
  const hosts = new Set(["localhost", "127.0.0.1", "::1"]);
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (!net.internal && net.family === "IPv4") {
        hosts.add(net.address);
      }
    }
  }
  return Array.from(hosts);
}

function hasBinary(cmd) {
  try {
    execFileSync("which", [cmd], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function ensureCertificates() {
  if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    try {
      fs.chmodSync(certDir, 0o700);
      fs.chmodSync(keyPath, 0o600);
    } catch {
      // Ignore on filesystems without POSIX permissions
    }
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  }

  fs.mkdirSync(certDir, { recursive: true, mode: 0o700 });
  const hosts = collectSanHosts();

  if (hasBinary("mkcert")) {
    console.log(`[https] Generating mkcert certificates for ${hosts.join(", ")}...`);
    execFileSync("mkcert", ["-key-file", keyPath, "-cert-file", certPath, ...hosts], {
      stdio: "inherit",
    });
  } else {
    console.log(`[https] mkcert not found; generating self-signed OpenSSL certificate for ${hosts.join(", ")}...`);
    console.log(
      `[https] Tip: For browser-trusted certs with no warning, run: brew install mkcert && mkcert -install && rm -rf data/.certs`
    );

    const sanEntries = hosts.map((h) => {
      if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) {
        return `IP:${h}`;
      }
      return `DNS:${h}`;
    });

    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-sha256",
        "-days",
        "825",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-subj",
        "/CN=localhost",
        "-addext",
        `subjectAltName=${sanEntries.join(",")}`,
      ],
      { stdio: "inherit" }
    );
  }

  try {
    fs.chmodSync(keyPath, 0o600);
  } catch {
    // Ignore on filesystems without POSIX permissions
  }

  return {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
}

function start() {
  const { key, cert } = ensureCertificates();
  const nextBin = path.join(process.cwd(), "node_modules", ".bin", "next");
  const child = spawn(nextBin, ["start", "-H", "127.0.0.1", "-p", String(INTERNAL_PORT)], {
    stdio: "inherit",
    env: {
      ...process.env,
      PORT: String(INTERNAL_PORT),
      TRUST_PROXY: "1",
    },
  });

  const server = https.createServer({ key, cert }, (req, res) => {
    const headers = { ...req.headers };
    const incomingHost = req.headers.host || `${HOST}:${PORT}`;
    headers["x-forwarded-proto"] = "https";
    headers["x-forwarded-host"] = incomingHost;
    headers["x-forwarded-for"] = req.socket.remoteAddress || "127.0.0.1";

    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port: INTERNAL_PORT,
        path: req.url || "/",
        method: req.method || "GET",
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    );

    proxyReq.setTimeout(120_000, () => {
      proxyReq.destroy(new Error("Upstream timeout"));
    });

    req.on("aborted", () => {
      proxyReq.destroy();
    });

    proxyReq.on("error", (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "text/plain" });
      }
      res.end(`Proxy error waiting for Next.js server: ${err.message}`);
    });

    req.pipe(proxyReq, { end: true });
  });

  server.on("upgrade", (req, clientSocket, head) => {
    const upstream = net.connect(INTERNAL_PORT, "127.0.0.1", () => {
      const incomingHost = req.headers.host || `${HOST}:${PORT}`;
      const headerLines = [];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        const value = req.rawHeaders[i + 1];
        const lower = name.toLowerCase();
        if (
          lower === "x-forwarded-proto" ||
          lower === "x-forwarded-host" ||
          lower === "x-forwarded-for"
        ) {
          continue;
        }
        headerLines.push(`${name}: ${value}`);
      }
      headerLines.push("X-Forwarded-Proto: https");
      headerLines.push(`X-Forwarded-Host: ${incomingHost}`);
      headerLines.push(`X-Forwarded-For: ${req.socket.remoteAddress || "127.0.0.1"}`);

      upstream.write(
        `${req.method || "GET"} ${req.url || "/"} HTTP/${req.httpVersion || "1.1"}\r\n` +
          `${headerLines.join("\r\n")}\r\n\r\n`
      );
      if (head && head.length > 0) {
        upstream.write(head);
      }
      clientSocket.pipe(upstream);
      upstream.pipe(clientSocket);
    });

    clientSocket.on("error", () => upstream.destroy());
    upstream.on("error", () => clientSocket.destroy());
  });

  server.listen(PORT, HOST, () => {
    const displayHost = HOST === "0.0.0.0" ? "localhost" : HOST;
    console.log(`[https] Listening on https://${displayHost}:${PORT} -> http://127.0.0.1:${INTERNAL_PORT}`);
    if (HOST === "0.0.0.0") {
      console.log(`[https] Enable Banking callback URL: https://localhost:${PORT}/api/enable-banking/callback (or your LAN IP)`);
    } else {
      console.log(`[https] Enable Banking callback URL: https://${displayHost}:${PORT}/api/enable-banking/callback`);
    }
  });

  const shutdown = (signal) => {
    server.close(() => {
      child.kill(signal);
      process.exit(0);
    });
    setTimeout(() => {
      child.kill("SIGKILL");
      process.exit(1);
    }, 5000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  child.on("exit", (code) => {
    server.close();
    process.exit(code ?? 0);
  });
}

start();
