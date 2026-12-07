import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.argv[2] || 8080);
const types = new Map([
  ["html", "text/html; charset=utf-8"],
  ["css", "text/css; charset=utf-8"],
  ["js", "text/javascript; charset=utf-8"],
  ["json", "application/json; charset=utf-8"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["svg", "image/svg+xml"],
  ["mp3", "audio/mpeg"],
]);

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const name = decodeURIComponent(url.pathname).slice(1) || "index.html";
    const file = resolve(root, name);
    const child = relative(root, file);
    const type = types.get(file.split(".").at(-1));
    if (child.startsWith("..") || isAbsolute(child) || !type) throw new Error("Missing file");
    const info = await stat(file);
    if (!info.isFile()) throw new Error("Missing file");
    response.writeHead(200, { "Content-Type": type, "Content-Length": info.size });
    if (request.method === "HEAD") response.end();
    else createReadStream(file).on("error", () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Coloring Book is ready at http://127.0.0.1:${port}/`);
});
