import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "backend", "src");
const SQL_HINT = /\b(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP)\b/i;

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

function maybe(body) {
  if (!body.includes("?")) return body;
  if (!SQL_HINT.test(body)) return body;
  return convertSql(body);
}

function processText(text) {
  text = text.replace(/r#"(.*?)"#/gs, (_, body) => `r#"${maybe(body)}"#`);
  text = text.replace(/r"((?:[^"\\]|\\.)*)"/g, (_, body) => `r"${maybe(body)}"`);
  text = text.replace(/"((?:[^"\\]|\\.)*)"/g, (_, body) => `"${maybe(body)}"`);
  return text;
}

function walk(dir, files = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, files);
    else if (ent.name.endsWith(".rs")) files.push(p);
  }
  return files;
}

let changed = 0;
for (const file of walk(ROOT)) {
  const orig = fs.readFileSync(file, "utf8");
  const next = processText(orig);
  if (next !== orig) {
    fs.writeFileSync(file, next);
    console.log("updated", path.relative(path.join(__dirname, ".."), file));
    changed++;
  }
}
console.log(`done: ${changed} files`);
