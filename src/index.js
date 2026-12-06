function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function html(content) {
  return new Response(content, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Базовый адрес MAX API. Можно переопределить переменной MAX_API_BASE
    // (например, адрес прокси), по умолчанию — прежний адрес.
    const API = (env.MAX_API_BASE || "https://platform-api2.max.ru")
      .replace(/\/+$/, "");

    // Проверка Worker
    if (request.method === "GET" && url.pathname === "/") {
      return json({
        status: "ok",
        service: "DokPilot",
        webhook: "ready"
      });
    }

    // Диагностика TLS: без токена, ничего секретного не раскрывает
    if (request.method === "GET" && url.pathname === "/diag") {
      const out = {};
      for (const target of [
        "https://platform-api2.max.ru/",
        "https://platform-api.max.ru/"
      ]) {
        try {
          const r = await fetch(target);
          out[target] = {
            status: r.status,
            body: (await r.text()).slice(0, 200)
          };
        } catch (e) {
          out[target] = { error: String(e) };
        }
      }
      return json(out);
    }

    // Страница регистрации
    if (url.pathname === "/register" && request.method === "GET") {
      return html(`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DokPilot — регистрация</title>
<style>
body{font-family:Arial,sans-serif;background:#101827;color:white;
padding:25px;max-width:480px;margin:40px auto}
input,button{box-sizing:border-box;width:100%;padding:15px;
margin-top:15px;border-radius:9px;font-size:16px}
input{background:#202d40;color:white;border:1px solid #53647c}
button{background:#2878ed;color:white;border:0;font-weight:bold}
p{color:#b9c6d8;line-height:1.5}
</style>
</head>
<body>
<h2>DokPilot</h2>
<p>Регистрация подключения MAX Webhook.</p>
<form method="POST" action="/register">
<input type="password" name="secret"
placeholder="Setup Secret" required autocomplete="off">
<button type="submit">Зарегистрировать Webhook</button>
</form>
<p>Секрет MAX и токен остаются в Cloudflare.</p>
</body>
</html>`);
    }

    // Регистрация Webhook
    if (url.pathname === "/register" && request.method === "POST") {
      let form;

      try {
        form = await request.formData();
      } catch {
        return json({ error: "Invalid form" }, 400);
      }

      const setupSecret = form.get("secret");

      if (!env.DOKPILOT_SETUP_SECRET) {
        return json({ error: "DOKPILOT_SETUP_SECRET is missing" }, 500);
      }

      if (
        typeof setupSecret !== "string" ||
        setupSecret !== env.DOKPILOT_SETUP_SECRET
      ) {
        return json({ error: "Setup secret mismatch" }, 403);
      }

      if (!env.MAX_BOT_TOKEN || !env.MAX_WEBHOOK_SECRET) {
        return json({ error: "MAX secrets are missing" }, 500);
      }

      let result;
      let data;

      try {
        result = await fetch(`${API}/subscriptions`, {
          method: "POST",
          headers: {
            "Authorization": env.MAX_BOT_TOKEN,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            url: "https://dokpilot-bot.denchik1515.workers.dev/",
            update_types: ["message_created", "bot_started"],
            secret: env.MAX_WEBHOOK_SECRET
          })
        });

        const responseText = await result.text();

        try {
          data = JSON.parse(responseText);
        } catch {
          data = { response: responseText };
        }
      } catch (error) {
        return json({
          error: "MAX API connection failed",
          details: String(error)
        }, 502);
      }

      let verification = null;

      if (result.ok && data.success === true) {
        try {
          const check = await fetch(`${API}/subscriptions`, {
            headers: { "Authorization": env.MAX_BOT_TOKEN }
          });

          verification = {
            http_status: check.status,
            result: await check.json()
          };
        } catch {
          verification = { error: "Could not verify subscription" };
        }
      }

      return json({
        registration_http_status: result.status,
        registration: data,
        verification: verification
      });
    }

    // Приём событий MAX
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

    if (!env.MAX_BOT_TOKEN) {
      return json({ error: "MAX_BOT_TOKEN is missing" }, 500);
    }

    let recipientId;
    let recipientType = "chat_id";
    let reply = "";

    if (update.update_type === "bot_started") {
      recipientId = update.chat_id;

      reply =
        "Добро пожаловать в DokPilot!\n\n" +
        "Система оперативного контроля участка сортировки.\n\n" +
        "Команды:\n" +
        "/status — состояние системы";
    }

    if (update.update_type === "message_created") {
      const message = update.message;

      if (message?.sender?.is_bot) {
        return json({ ok: true });
      }

      const recipient = message?.recipient;

      // В диалоге с ботом надёжнее отвечать в чат (chat_id);
      // если его нет — пишем отправителю по user_id.
      if (recipient?.chat_id) {
        recipientId = recipient.chat_id;
        recipientType = "chat_id";
      } else if (message?.sender?.user_id) {
        recipientId = message.sender.user_id;
        recipientType = "user_id";
      }

      console.log(
        "message_created:",
        JSON.stringify({
          chat_type: recipient?.chat_type,
          has_chat_id: Boolean(recipient?.chat_id),
          has_recipient_user_id: Boolean(recipient?.user_id),
          has_sender_user_id: Boolean(message?.sender?.user_id)
        })
      );

      const incoming = message?.body?.text?.trim()?.toLowerCase();

      if (!incoming) {
        return json({ ok: true });
      }

      if (incoming === "/start" || incoming === "start") {
        reply =
          "Добро пожаловать в DokPilot!\n\n" +
          "Система оперативного контроля участка сортировки.\n\n" +
          "Команды:\n" +
          "/status — состояние системы";
      } else if (incoming === "/status" || incoming === "status") {
        reply =
          "DokPilot: Worker работает.\n" +
          "Связь с MAX API активна.\n" +
          "Подключение данных WMS ещё не настроено.";
      } else {
        reply =
          "Команда пока не распознана.\n" +
          "Используйте /start или /status.";
      }
    }

    if (!recipientId || !reply) {
      return json({ ok: true });
    }

    const apiUrl = new URL(`${API}/messages`);
    apiUrl.searchParams.set(recipientType, String(recipientId));

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Authorization": env.MAX_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ text: reply })
      });

      if (!response.ok) {
        console.log(
          "MAX API error:",
          response.status,
          await response.text()
        );
      }
    } catch (error) {
      console.log("MAX send error:", String(error));
    }

    return json({ ok: true });
  }
};
