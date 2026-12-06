// ---------- Вспомогательные функции ----------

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

async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(String(a ?? ""));
  const y = enc.encode(String(b ?? ""));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function parseIds(value) {
  return new Set(
    String(value || "")
      .split(/[\s,;]+/)
      .map(s => s.trim())
      .filter(Boolean)
  );
}

const TZ = "Asia/Yekaterinburg"; // УФА_РФЦ

function fmtTime(ms) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(ms));
}

function cutoffKey(v) {
  if (v == null || v === "") return Number.POSITIVE_INFINITY;
  if (typeof v === "number") return v;
  if (/^\d{12,13}$/.test(String(v))) return Number(v);
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

function fmtCutoff(v) {
  if (v == null || v === "") return "без Cutoff";
  const k = cutoffKey(v);
  if (Number.isFinite(k)) return fmtTime(k);
  return String(v);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function taras(n) {
  n = Math.round(num(n));
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} тара`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} тары`;
  return `${n} тар`;
}

function groupBy(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

function ageText(ms) {
  if (!ms) return "время загрузки неизвестно";
  const mins = Math.max(0, Math.round((Date.now() - ms) / 60000));
  const stale = mins > 30 ? " ⚠ данные устарели" : "";
  return `данные на ${fmtTime(ms)} (${mins} мин назад)${stale}`;
}

// ---------- Формирование ответов ----------

function pickingText(block) {
  const rows = block?.rows;
  if (!Array.isArray(rows) || !rows.length) {
    return "Данных по подбору пока нет. Обновите данные в расширении DokPilot.";
  }

  const lines = [`Подбор, УФА_РФЦ — ${ageText(block.loaded_at)}`, ""];

  let q = 0, w = 0, d = 0;
  for (const r of rows) {
    q += num(r["В очереди, шт"]);
    w += num(r["В работе, шт"]);
    d += num(r["Выполнено, шт"]);
  }
  lines.push(`Итого: в работе ${w} шт, в очереди ${q} шт, выполнено ${d} шт`, "");

  const byCutoff = groupBy(rows, r => String(r["CutOff"] ?? ""));
  const keys = [...byCutoff.keys()].sort(
    (a, b) => cutoffKey(a) - cutoffKey(b)
  );

  for (const key of keys) {
    lines.push(`Cutoff ${fmtCutoff(key === "" ? null : key)}`);
    for (const r of byCutoff.get(key)) {
      let line =
        `• ${r["Метод сортировки"] ?? "Метод не указан"}: ` +
        `в работе ${num(r["В работе, задач"])} зад. / ${num(r["В работе, шт"])} шт, ` +
        `очередь ${num(r["В очереди, задач"])} зад. / ${num(r["В очереди, шт"])} шт`;
      const done = num(r["Выполнено, шт"]);
      if (done) line += `, выполнено ${done} шт`;
      const backlog = num(r["Бэклог, шт"]);
      if (backlog) line += `, бэклог ${backlog} шт`;
      lines.push(line);
    }
    lines.push("");
  }

  return lines.join("\n").trim();
}

function taresText(block) {
  const rows = block?.rows;
  if (!Array.isArray(rows) || !rows.length) {
    return "Данных по зависшим таре пока нет. Обновите данные в расширении DokPilot.";
  }

  const lines = [`Зависшие тары, УФА_РФЦ — ${ageText(block.loaded_at)}`, ""];

  const byGroup = groupBy(rows, r => String(r["Группа"] ?? "Без группы"));

  for (const [group, items] of byGroup) {
    let boxes = 0, pieces = 0;
    for (const r of items) {
      boxes += num(r["Кол-во тар"]);
      pieces += num(r["Кол-во штук"]);
    }
    lines.push(`${group}: ${taras(boxes)}, ${pieces} шт`);

    const byCutoff = groupBy(items, r => String(r["CutOff"] ?? ""));
    const keys = [...byCutoff.keys()].sort(
      (a, b) => cutoffKey(a) - cutoffKey(b)
    );

    for (const key of keys) {
      lines.push(`  Cutoff ${fmtCutoff(key === "" ? null : key)}`);
      for (const r of byCutoff.get(key)) {
        lines.push(
          `  • ${r["Метод сортировки"] ?? "Метод не указан"}: ` +
          `${taras(r["Кол-во тар"])}, ${num(r["Кол-во штук"])} шт`
        );
      }
    }
    lines.push("");
  }

  return lines.join("\n").trim();
}

const WELCOME =
  "Добро пожаловать в DokPilot!\n\n" +
  "Система оперативного контроля участка сортировки.\n\n" +
  "Команды:\n" +
  "/status — состояние системы\n" +
  "/picking — подбор по методам и Cutoff\n" +
  "/tares — зависшие тары\n" +
  "/id — ваш идентификатор в MAX";

// ---------- Отправка сообщений ----------

function chunkText(text, limit = 3500) {
  const parts = [];
  let current = "";
  for (const line of text.split("\n")) {
    if ((current + "\n" + line).length > limit && current) {
      parts.push(current);
      current = line;
    } else {
      current = current ? current + "\n" + line : line;
    }
  }
  if (current) parts.push(current);
  return parts;
}

async function sendMessage(env, api, recipientType, recipientId, text) {
  let ok = true;
  for (const part of chunkText(text)) {
    const apiUrl = new URL(`${api}/messages`);
    apiUrl.searchParams.set(recipientType, String(recipientId));

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Authorization": env.MAX_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ text: part })
      });

      if (!response.ok) {
        console.log(
          "MAX API error:",
          response.status,
          await response.text()
        );
        return false;
      }
    } catch (error) {
      console.log("MAX send error:", String(error));
      return false;
    }
  }
  return ok;
}

// ---------- Оповещения по зависшим таре ----------

const ALERT_REPEAT_MS = 30 * 60 * 1000;

function alertLine(a) {
  const where = `${a.group || "Тары"}, Cutoff ${fmtCutoff(a.cutoff)}`;
  const what = `${a.method || "Метод не указан"} — ${taras(a.count)}`;
  const mins = Math.round(num(a.minutes));
  if (a.kind === "close") {
    const left = mins >= 0
      ? `до закрытия ${mins} мин`
      : `закрытие просрочено на ${-mins} мин`;
    return `• ${where}: ${what}, ${left}`;
  }
  return `• ${where}: ${what}, висят ${mins} мин с момента сброса`;
}

async function processAlerts(env, api, alerts) {
  const recipients = [...parseIds(env.ALLOWED_USER_IDS)];
  const previous = (await env.DOKPILOT_KV.get("alerts_state", "json")) || {};
  const now = Date.now();
  const nextState = {};
  const toSend = [];

  for (const a of alerts.slice(0, 200)) {
    if (!a || (a.kind !== "close" && a.kind !== "hang")) continue;

    const key = [a.kind, a.group, a.cutoff, a.method]
      .map(x => String(x ?? ""))
      .join("|");
    const count = num(a.count);
    const prev = previous[key];

    const resend =
      !prev ||
      now - prev.sent_at >= ALERT_REPEAT_MS ||
      count > prev.count;

    if (resend) {
      toSend.push({ key, count, alert: a });
    } else {
      nextState[key] = prev;
    }
  }

  let sentOk = false;

  if (toSend.length && recipients.length) {
    const close = toSend
      .filter(x => x.alert.kind === "close")
      .sort((x, y) => num(x.alert.minutes) - num(y.alert.minutes));
    const hang = toSend
      .filter(x => x.alert.kind === "hang")
      .sort((x, y) => num(y.alert.minutes) - num(x.alert.minutes));

    const text =
      "⚠ Зависшие тары: превышен порог\n\n" +
      [...close, ...hang].map(x => alertLine(x.alert)).join("\n");

    for (const id of recipients) {
      if (await sendMessage(env, api, "user_id", id, text)) {
        sentOk = true;
      }
    }
  }

  // Если отправить не удалось, не помечаем как отправленное — повторим в следующий раз
  if (sentOk) {
    for (const x of toSend) {
      nextState[x.key] = { sent_at: now, count: x.count };
    }
  }

  await env.DOKPILOT_KV.put("alerts_state", JSON.stringify(nextState), {
    expirationTtl: 86400
  });

  return {
    active: alerts.length,
    sent: sentOk ? toSend.length : 0,
    recipients: recipients.length
  };
}

// ---------- Worker ----------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Базовый адрес MAX API (по умолчанию — прежний).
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

    // Приём сводки от расширения DokPilot
    if (url.pathname === "/ingest" && request.method === "POST") {
      if (!env.DOKPILOT_INGEST_SECRET || !env.DOKPILOT_KV) {
        return json({ error: "Ingest is not configured" }, 500);
      }

      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";

      if (!(await safeEqual(token, env.DOKPILOT_INGEST_SECRET))) {
        return new Response("Forbidden", { status: 403 });
      }

      const length = Number(request.headers.get("Content-Length") || 0);
      if (length > 1_000_000) {
        return json({ error: "Payload too large" }, 413);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }

      const cleanRows = value =>
        Array.isArray(value) ? value.slice(0, 2000) : null;

      const record = {
        received_at: Date.now(),
        picking: null,
        tares: null
      };

      const pickingRows = cleanRows(body?.picking?.rows);
      if (pickingRows) {
        record.picking = {
          loaded_at: Number(body.picking.loadedAt) || Date.now(),
          rows: pickingRows
        };
      }

      const taresRows = cleanRows(body?.tares?.rows);
      if (taresRows) {
        record.tares = {
          loaded_at: Number(body.tares.loadedAt) || Date.now(),
          rows: taresRows
        };
      }

      if (!record.picking && !record.tares) {
        return json({ error: "No picking or tares rows" }, 400);
      }

      // Не затираем блок, который в этой отправке не пришёл
      const previous = await env.DOKPILOT_KV.get("latest", "json");
      if (previous) {
        record.picking = record.picking || previous.picking || null;
        record.tares = record.tares || previous.tares || null;
      }

      await env.DOKPILOT_KV.put("latest", JSON.stringify(record));

      // Оповещения считаем только если в этой отправке были свежие данные по таре
      let alertsResult = null;
      if (taresRows && Array.isArray(body.alerts)) {
        alertsResult = await processAlerts(env, API, body.alerts);
      }

      return json({
        ok: true,
        picking_rows: record.picking?.rows.length ?? 0,
        tares_rows: record.tares?.rows.length ?? 0,
        alerts: alertsResult
      });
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
        !(await safeEqual(setupSecret, env.DOKPILOT_SETUP_SECRET))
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

    if (
      !env.MAX_WEBHOOK_SECRET ||
      !(await safeEqual(secret, env.MAX_WEBHOOK_SECRET))
    ) {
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
      reply = WELCOME;
    }

    if (update.update_type === "message_created") {
      const message = update.message;

      if (message?.sender?.is_bot) {
        return json({ ok: true });
      }

      const recipient = message?.recipient;

      // В диалоге с ботом отвечаем в чат (chat_id);
      // если его нет — пишем отправителю по user_id.
      if (recipient?.chat_id) {
        recipientId = recipient.chat_id;
        recipientType = "chat_id";
      } else if (message?.sender?.user_id) {
        recipientId = message.sender.user_id;
        recipientType = "user_id";
      }

      const senderId = message?.sender?.user_id;
      const allowed = parseIds(env.ALLOWED_USER_IDS);
      const isAllowed = senderId != null && allowed.has(String(senderId));

      const incoming = message?.body?.text?.trim()?.toLowerCase();

      if (!incoming) {
        return json({ ok: true });
      }

      const command = incoming.replace(/^\//, "").split(/[\s@]/)[0];

      if (command === "start") {
        reply = WELCOME;
      } else if (command === "id") {
        reply = `Ваш идентификатор в MAX: ${senderId ?? "не определён"}`;
      } else if (command === "status") {
        reply =
          "DokPilot: Worker работает.\n" +
          "Связь с MAX API активна.";

        if (isAllowed && env.DOKPILOT_KV) {
          const data = await env.DOKPILOT_KV.get("latest", "json");
          reply += data
            ? `\nПодбор: ${data.picking ? ageText(data.picking.loaded_at) : "нет данных"}` +
              `\nТары: ${data.tares ? ageText(data.tares.loaded_at) : "нет данных"}`
            : "\nДанные от расширения ещё не поступали.";
        }
      } else if (command === "picking" || command === "tares") {
        if (!isAllowed) {
          reply =
            "Нет доступа. Отправьте команду /id и передайте " +
            "полученный номер администратору бота.";
        } else if (!env.DOKPILOT_KV) {
          reply = "Хранилище данных не подключено.";
        } else {
          const data = await env.DOKPILOT_KV.get("latest", "json");
          reply = command === "picking"
            ? pickingText(data?.picking)
            : taresText(data?.tares);
        }
      } else {
        reply =
          "Команда пока не распознана.\n" +
          "Доступно: /status, /picking, /tares, /id.";
      }
    }

    if (!recipientId || !reply) {
      return json({ ok: true });
    }

    await sendMessage(env, API, recipientType, recipientId, reply);

    return json({ ok: true });
  }
};
