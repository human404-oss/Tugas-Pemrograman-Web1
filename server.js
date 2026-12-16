const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const DB_PATH = path.join(__dirname, "tugas.db");
const MAX_BODY_BYTES = 64 * 1024;

// Inisialisasi database SQLite
const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    link TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    deadline TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// Prepared statements
const stmtGetAll = db.prepare(`
  SELECT id, title, link, category, deadline, notes, completed, created_at, updated_at
  FROM tasks
  ORDER BY id DESC
`);

const stmtGetById = db.prepare(`
  SELECT id, title, link, category, deadline, notes, completed, created_at, updated_at
  FROM tasks
  WHERE id = ?
`);

const stmtInsert = db.prepare(`
  INSERT INTO tasks (title, link, category, deadline, notes, completed)
  VALUES (?, ?, ?, ?, ?, 0)
`);

const stmtUpdate = db.prepare(`
  UPDATE tasks
  SET title = ?, link = ?, category = ?, deadline = ?, notes = ?, updated_at = datetime('now')
  WHERE id = ?
`);

const stmtToggle = db.prepare(`
  UPDATE tasks
  SET completed = CASE WHEN completed = 1 THEN 0 ELSE 1 END,
      updated_at = datetime('now')
  WHERE id = ?
`);

const stmtDelete = db.prepare(`DELETE FROM tasks WHERE id = ?`);

// File statis yang diizinkan untuk disajikan
const STATIC_FILES = {
  "/": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/style.css": { file: "style.css", contentType: "text/css; charset=utf-8" },
  "/script.js": { file: "script.js", contentType: "application/javascript; charset=utf-8" },
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;
    const method = req.method.toUpperCase();

    // API routes
    if (pathname.startsWith("/api/")) {
      await handleApi(method, pathname, req, res);
      return;
    }

    // Static files
    if (method === "GET" && STATIC_FILES[pathname]) {
      const { file, contentType } = STATIC_FILES[pathname];
      const filePath = path.join(__dirname, file);
      const content = fs.readFileSync(filePath);
      res.writeHead(200, { "Content-Type": contentType });
      res.end(content);
      return;
    }

    sendJson(res, 404, { error: "Halaman tidak ditemukan." });
  } catch (error) {
    console.error("Server error:", error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Terjadi kesalahan pada server." });
    }
  }
});

async function handleApi(method, pathname, req, res) {
  // GET /api/tasks
  if (method === "GET" && pathname === "/api/tasks") {
    const rows = stmtGetAll.all().map(mapRow);
    sendJson(res, 200, rows);
    return;
  }

  // POST /api/tasks
  if (method === "POST" && pathname === "/api/tasks") {
    const body = await parseJsonBody(req, res);
    if (!body) return;

    const validated = validateTaskInput(body);
    if (validated.error) {
      sendJson(res, 400, { error: validated.error });
      return;
    }

    const result = stmtInsert.run(
      validated.data.title,
      validated.data.link,
      validated.data.category,
      validated.data.deadline,
      validated.data.notes
    );
    const created = stmtGetById.get(Number(result.lastInsertRowid));
    sendJson(res, 201, mapRow(created));
    return;
  }

  // PATCH /api/tasks/:id/toggle
  const toggleMatch = pathname.match(/^\/api\/tasks\/(\d+)\/toggle$/);
  if (method === "PATCH" && toggleMatch) {
    const id = Number(toggleMatch[1]);
    const info = stmtToggle.run(id);
    if (info.changes === 0) {
      sendJson(res, 404, { error: "Tugas tidak ditemukan." });
      return;
    }
    const updated = stmtGetById.get(id);
    sendJson(res, 200, mapRow(updated));
    return;
  }

  // /api/tasks/:id
  const idMatch = pathname.match(/^\/api\/tasks\/(\d+)$/);
  if (idMatch) {
    const id = Number(idMatch[1]);

    // GET /api/tasks/:id
    if (method === "GET") {
      const row = stmtGetById.get(id);
      if (!row) {
        sendJson(res, 404, { error: "Tugas tidak ditemukan." });
        return;
      }
      sendJson(res, 200, mapRow(row));
      return;
    }

    // PUT /api/tasks/:id
    if (method === "PUT") {
      const body = await parseJsonBody(req, res);
      if (!body) return;

      const validated = validateTaskInput(body);
      if (validated.error) {
        sendJson(res, 400, { error: validated.error });
        return;
      }

      const info = stmtUpdate.run(
        validated.data.title,
        validated.data.link,
        validated.data.category,
        validated.data.deadline,
        validated.data.notes,
        id
      );

      if (info.changes === 0) {
        sendJson(res, 404, { error: "Tugas tidak ditemukan." });
        return;
      }

      const updated = stmtGetById.get(id);
      sendJson(res, 200, mapRow(updated));
      return;
    }

    // DELETE /api/tasks/:id
    if (method === "DELETE") {
      const info = stmtDelete.run(id);
      if (info.changes === 0) {
        sendJson(res, 404, { error: "Tugas tidak ditemukan." });
        return;
      }
      sendJson(res, 200, { deleted: true, id });
      return;
    }
  }

  sendJson(res, 404, { error: "Endpoint API tidak ditemukan." });
}

function mapRow(row) {
  return {
    id: row.id,
    title: row.title,
    link: row.link,
    category: row.category,
    deadline: row.deadline,
    notes: row.notes,
    completed: Boolean(row.completed),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateTaskInput(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const rawLink = typeof body.link === "string" ? body.link.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim().slice(0, 50) : "";
  const deadline = typeof body.deadline === "string" ? body.deadline.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 300) : "";

  if (!title) {
    return { error: "Nama tugas wajib diisi." };
  }
  if (title.length > 120) {
    return { error: "Nama tugas maksimal 120 karakter." };
  }

  const normalizedLink = normalizeAndValidateUrl(rawLink);
  if (!normalizedLink) {
    return { error: "Link tugas tidak valid. Gunakan URL http:// atau https://." };
  }

  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    return { error: "Format tanggal tenggat tidak valid (YYYY-MM-DD)." };
  }

  return {
    data: {
      title,
      link: normalizedLink,
      category,
      deadline,
      notes,
    },
  };
}

function normalizeAndValidateUrl(value) {
  if (!value) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)
    ? value
    : `https://${value}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname.includes(".") && parsed.hostname !== "localhost") {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function parseJsonBody(req, res) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    let aborted = false;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        aborted = true;
        sendJson(res, 413, { error: "Ukuran data terlalu besar." });
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (aborted) return;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        const parsed = raw ? JSON.parse(raw) : {};
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          sendJson(res, 400, { error: "Body JSON harus berupa objek." });
          resolve(null);
          return;
        }
        resolve(parsed);
      } catch {
        sendJson(res, 400, { error: "Format JSON tidak valid." });
        resolve(null);
      }
    });

    req.on("error", () => {
      if (!aborted) {
        sendJson(res, 400, { error: "Gagal membaca data permintaan." });
        resolve(null);
      }
    });
  });
}

function sendJson(res, statusCode, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(data);
}

server.listen(PORT, HOST, () => {
  console.log(`Server berjalan di http://${HOST}:${PORT}`);
  console.log(`Database SQLite tersimpan di: ${DB_PATH}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
