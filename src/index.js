export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return Response.json({
        status: "ok",
        service: "DokPilot",
        webhook: "ready"
      });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const secret = request.headers.get("X-Max-Bot-Api-Secret");

    if (!env.MAX_WEBHOOK_SECRET || secret !== env.MAX_WEBHOOK_SECRET) {
      return new Response("Forbidden", { status: 403 });
    }

    let update;

    try {
      update = await request.json();
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    console.log("MAX update received");

    return Response.json({ ok: true });
  }
};
