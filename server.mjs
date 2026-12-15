import http from "node:http";
import qwikRouterMiddleware from "./server/entry.preview.js";

const port = Number(process.env.PORT ?? 4173);
const { router, notFound, staticFile } = qwikRouterMiddleware;

const server = http.createServer((req, res) => {
  staticFile(req, res, () => {
    router(req, res, () => {
      notFound(req, res, () => {
        res.statusCode = 404;
        res.end("Not Found");
      });
    });
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`[qwik2-ssr] Listening on http://0.0.0.0:${port}`);
});
