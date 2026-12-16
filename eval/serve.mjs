/* Serve a folder of benchmark files to the app's page, on 127.0.0.1 only.
 *
 * The evaluations used to hand each Parquet file to the page through Playwright's route.fulfill,
 * which carries the bytes over the DevTools pipe as base64 and fails above about 75 MB. A plain local server has no such limit. The page is
 * cross-origin isolated (COOP and COEP: credentialless), so the files are sent with CORS and
 * Cross-Origin-Resource-Policy headers. Only files under `folder` are served. */

import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { resolve, sep } from "node:path";

export function serveFolder(folder) {
  const root = resolve(folder);
  const server = createServer((request, response) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    };
    let path;
    try {
      path = resolve(root, `.${decodeURIComponent(new URL(request.url, "http://localhost").pathname)}`);
    } catch {
      response.writeHead(400, headers).end();
      return;
    }
    let size = -1;
    try {
      size = path.startsWith(root + sep) ? statSync(path).size : -1;
    } catch {
      size = -1;
    }
    if (size < 0 || request.method !== "GET") {
      response.writeHead(404, headers).end();
      return;
    }
    response.writeHead(200, { ...headers, "Content-Type": "application/octet-stream", "Content-Length": size });
    createReadStream(path).pipe(response);
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => {
      done({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((closed) => server.close(closed)) });
    });
  });
}
