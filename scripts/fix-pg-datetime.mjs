import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "backend", "src");

function walk(dir, files = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, files);
    else if (ent.name.endsWith(".rs")) files.push(p);
  }
  return files;
}

function convertSql(sql) {
  sql = sql.replace(/\?(\d+)/g, "$$$1");
  let out = "";
  let i = 0;
  let next = 1;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "?") {
      out += "$" + next++;
      i++;
      continue;
    }
    if (ch === "$" && i + 1 < sql.length && /\d/.test(sql[i + 1])) {
      let j = i + 1;
      while (j < sql.length && /\d/.test(sql[j])) j++;
      const num = parseInt(sql.slice(i + 1, j), 10);
      out += "$" + num;
      next = Math.max(next, num + 1);
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

for (const file of walk(root)) {
  let t = fs.readFileSync(file, "utf8");
  const orig = t;
  // Remaining ?N anywhere in SQL-ish contexts: brute on whole file for ?digit
  if (/\?\d/.test(t) || (t.includes("?") && /\bSELECT\b/i.test(t))) {
    // Convert leftover ?N globally in file (safe: Rust rarely uses ?1 outside SQL)
    t = t.replace(/\?(\d+)/g, "$$$1");
  }
  t = t.replace(/datetime\('now',\s*\$(\d+)\)/g, "(NOW() - ($$$1)::interval)");
  t = t.replace(/datetime\('now'\)/g, "NOW()");
  t = t.replace(
    /(\b(?:created_at|started_at|closed_at|performed_at|updated_at|received_at)\b) >= \(NOW\(\)/g,
    "$1::timestamptz >= (NOW()"
  );
  t = t.replace(
    /(\b(?:sla_due_at|scheduled_at)\b) < NOW\(\)/g,
    "$1::timestamptz < NOW()"
  );
  if (t !== orig) {
    fs.writeFileSync(file, t);
    console.log("fixed", path.relative(root, file));
  }
}
console.log("done");
