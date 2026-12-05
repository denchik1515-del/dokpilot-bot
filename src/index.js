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

    const message = update.message;
    const text = message?.body?.text?.trim()?.toLowerCase();
    const chatId = message?.recipient?.chat_id;

    if (!chatId || !text) {
      return Response.json({ ok: true });
    }

    let answer;

    if (text === "/start" || text === "start") {
      answer =
        "Добро пожаловать в DokPilot!\n\n" +
        "Система оперативного контроля участка сортировки.\n\n" +
        "Команды:\n" +
        "/status — состояние системы";
    } else if (text === "/status" || text === "status") {
      answer =
        "DokPilot: Worker работает.\n" +
        "Связь с MAX API проверяется.\n" +
        "Подключение данных WMS ещё не настроено.";
    } else {
      answer =
        "Команда пока не распознана.\n" +
        "Используйте /start или /status.";
    }

    const response = await fetch(
      "https://platform-api2.max.ru/messages?chat_id=" +
        encodeURIComponent(chatId),
      {
        method: "POST",
        headers: {
          "Authorization": env.MAX_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          text: answer
        })
      }
    );

    if (!response.ok) {
      console.log("MAX API error:", response.status);
    }

    return Response.json({ ok: true });
  }
};
