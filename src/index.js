export default {

  async fetch(request, env) {

    const url = new URL(request.url);

    // Проверка работы Worker

    if (request.method === "GET" && url.pathname === "/") {

      return Response.json({

        status: "ok",

        service: "DokPilot",

        webhook: "ready"

      });

    }

    // Регистрация Webhook в MAX

    if (url.pathname === "/setup") {

      if (request.method !== "POST") {

        return new Response("Method Not Allowed", {

          status: 405

        });

      }

      const setupSecret = request.headers.get(

        "X-DokPilot-Setup-Secret"

      );

      if (!env.DOKPILOT_SETUP_SECRET) {

        return Response.json({

          error: "DOKPILOT_SETUP_SECRET is missing"

        }, { status: 500 });

      }

      if (!setupSecret) {

        return Response.json({

          error: "Setup header is missing"

        }, { status: 403 });

      }

      if (setupSecret !== env.DOKPILOT_SETUP_SECRET) {

        return Response.json({

          error: "Setup secret mismatch"

        }, { status: 403 });

      }

      if (!env.MAX_BOT_TOKEN || !env.MAX_WEBHOOK_SECRET) {

        return Response.json({

          error: "MAX secrets are missing"

        }, { status: 500 });

      }

      const result = await fetch(

        "https://platform-api2.max.ru/subscriptions",

        {

          method: "POST",

          headers: {

            "Authorization": env.MAX_BOT_TOKEN,

            "Content-Type": "application/json"

          },

          body: JSON.stringify({

            url: "https://dokpilot-bot.denchik1515.workers.dev/",

            update_types: [

              "message_created",

              "bot_started"

            ],

            secret: env.MAX_WEBHOOK_SECRET

          })

        }

      );

      const responseText = await result.text();

      let data;

      try {

        data = JSON.parse(responseText);

      } catch {

        data = {

          response: responseText

        };

      }

      return Response.json({

        http_status: result.status,

        result: data

      });

    }

    // Приём событий MAX

    if (request.method !== "POST") {

      return new Response("Method Not Allowed", {

        status: 405

      });

    }

    const secret = request.headers.get(

      "X-Max-Bot-Api-Secret"

    );

    if (

      !env.MAX_WEBHOOK_SECRET ||

      secret !== env.MAX_WEBHOOK_SECRET

    ) {

      return new Response("Forbidden", {

        status: 403

      });

    }

    if (!env.MAX_BOT_TOKEN) {

      return Response.json({

        error: "MAX_BOT_TOKEN is missing"

      }, { status: 500 });

    }

    let update;

    try {

      update = await request.json();

    } catch {

      return new Response("Bad Request", {

        status: 400

      });

    }

    const updateType = update.update_type;

    let chatId;

    let text = "";

    if (updateType === "bot_started") {

      chatId = update.chat_id;

      text =

        "Добро пожаловать в DokPilot!\n\n" +

        "Система оперативного контроля участка сортировки.\n\n" +

        "Команды:\n" +

        "/status — состояние системы";

    }

    if (updateType === "message_created") {

      const message = update.message;

      chatId = message?.recipient?.chat_id;

      text = message?.body?.text

        ?.trim()

        ?.toLowerCase();

      if (!text) {

        return Response.json({ ok: true });

      }

      if (text === "/start" || text === "start") {

        text =

          "Добро пожаловать в DokPilot!\n\n" +

          "Система оперативного контроля участка сортировки.\n\n" +

          "Команды:\n" +

          "/status — состояние системы";

      } else if (

        text === "/status" ||

        text === "status"

      ) {

        text =

          "DokPilot: Worker работает.\n" +

          "Связь с MAX API активна.\n" +

          "Подключение данных WMS ещё не настроено.";

      } else {

        text =

          "Команда пока не распознана.\n" +

          "Используйте /start или /status.";

      }

    }

    if (!chatId || !text) {

      return Response.json({ ok: true });

    }

    // Отправка ответа в MAX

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

          text: text

        })

      }

    );

    if (!response.ok) {

      console.log(

        "MAX API error:",

        response.status,

        await response.text()

      );

    }

    return Response.json({ ok: true });

  }

};
