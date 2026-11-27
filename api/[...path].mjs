import worker from "../api-worker.mjs";

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
    const protocol = req.headers["x-forwarded-proto"] || "https";
    let requestPath = req.url || "/";
    requestPath = requestPath.replace(/^\/api(?=\/|$)/, "");
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : String(value));
    }
    const init = { method: req.method || "GET", headers };
    if (init.method !== "GET" && init.method !== "HEAD") {
      const chunks = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      init.body = Buffer.concat(chunks);
    }
    const request = new Request(protocol + "://" + host + requestPath, init);
    const response = await worker.fetch(request);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (init.method === "HEAD" || response.status === 204) return res.end();
    const bytes = Buffer.from(await response.arrayBuffer());
    return res.end(bytes);
  } catch (error) {
    return res.status(500).json({ ok: false, error: error.message || "Internal server error" });
  }
}
