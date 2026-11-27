import worker from "../api-worker.mjs";

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const incoming = new URL(req.url || "/", protocol + "://" + host);
    const route = incoming.searchParams.get("route") || "/v1/health";
    const target = new URL(route, protocol + "://" + host);
    for (const [key, value] of incoming.searchParams) {
      if (key !== "route") target.searchParams.append(key, value);
    }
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
    const response = await worker.fetch(new Request(target, init));
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (init.method === "HEAD" || response.status === 204) return res.end();
    return res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    return res.status(500).json({ ok: false, error: error.message || "Internal server error" });
  }
}
