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

function fmtDur(m) {
  m = Math.round(m);
  if (m < 60) return `${m} мин`;
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}

function leftText(cutoff) {
  const k = cutoffKey(cutoff);
  if (!Number.isFinite(k)) return "";
  const m = Math.round((k - Date.now()) / 60000);
  return m >= 0 ? `через ${fmtDur(m)}` : `просрочен на ${fmtDur(-m)}`;
}

// ---------- Настройки зависших тар ----------

const GROUP_NAME = {
  conveyor: "На конвейере",
  consolidation: "На консолидации"
};
const GROUP_CODE = { c: "conveyor", k: "consolidation" };
const CODE_OF = { conveyor: "c", consolidation: "k" };

function normText(s) {
  return String(s ?? "").toLowerCase().replace(/ё/g, "е").trim();
}

// Уведомляем только по этим методам сортировки (env.ALERT_METHODS, через запятую)
function isAlertMethod(env, method) {
  const wanted = String(env.ALERT_METHODS || "МУС,ТВТ")
    .split(/[,;]+/)
    .map(normText)
    .filter(Boolean);
  const full = normText(method);
  const tokens = full.split(/[^a-zа-я0-9]+/).filter(Boolean);
  return wanted.some(w => full === w || tokens.includes(w));
}

// Разрешённое время зависания, минут (env.HANG_LIMIT_MIN, по умолчанию 90)
function hangLimit(env) {
  const n = Number(env.HANG_LIMIT_MIN);
  return Number.isFinite(n) && n > 0 ? n : 90;
}

// Сколько минут тара висит прямо сейчас (с учётом возраста загрузки данных)
function curMinutes(item, loadedAt) {
  const extra = loadedAt ? Math.max(0, (Date.now() - loadedAt) / 60000) : 0;
  return num(item.minutes) + extra;
}

function cleanStr(v, n) {
  return v == null ? "" : String(v).slice(0, n);
}

function cleanItems(value) {
  if (!Array.isArray(value)) return null;
  return value
    .slice(0, 3000)
    .filter(x => x && (x.group === "conveyor" || x.group === "consolidation") && x.barcode)
    .map(x => ({
      group: x.group,
      barcode: cleanStr(x.barcode, 64),
      qty: num(x.qty),
      method: cleanStr(x.method, 80),
      cutoff: typeof x.cutoff === "string" ? x.cutoff.slice(0, 40) : (x.cutoff ?? null),
      minutes: num(x.minutes),
      sector: cleanStr(x.sector, 80),
      point: cleanStr(x.point, 80),
      batch: cleanStr(x.batch, 32),
      wh: cleanStr(x.wh, 32),
      link: cleanStr(x.link, 128),
      auto: !!x.auto
    }));
}

// ---------- Клавиатуры MAX ----------

function cb(text, payload) {
  return {
    type: "callback",
    text: String(text).slice(0, 64),
    payload: String(payload).slice(0, 1000)
  };
}

function kb(rows) {
  return rows && rows.length
    ? [{ type: "inline_keyboard", payload: { buttons: rows } }]
    : [];
}

function pairs(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

function fit(lines) {
  let text = lines.join("\n");
  if (text.length > 3800) text = text.slice(0, 3790) + "\n…";
  return text;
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

// Старый формат (агрегаты без списка тар) — на случай старой версии расширения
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

// --- Зависшие тары: экраны с кнопками ---

function minCutoff(items) {
  let m = Number.POSITIVE_INFINITY;
  for (const x of items) m = Math.min(m, cutoffKey(x.cutoff));
  return m;
}

function sortedMethods(items) {
  const byMethod = groupBy(items, x => x.method || "");
  return [...byMethod.entries()].sort((a, b) => minCutoff(a[1]) - minCutoff(b[1]));
}

function noTaresView(block) {
  return { text: taresText(block), buttons: null };
}

function taresHome(data, env) {
  const block = data?.tares;
  if (!block || !Array.isArray(block.items)) return noTaresView(block);

  const limit = hangLimit(env);
  const lines = [`Зависшие тары, УФА_РФЦ — ${ageText(block.loaded_at)}`, ""];
  const buttons = [];

  for (const g of ["conveyor", "consolidation"]) {
    const list = block.items.filter(x => x.group === g);
    const pcs = list.reduce((s, x) => s + num(x.qty), 0);
    const over = list.filter(
      x => isAlertMethod(env, x.method) && curMinutes(x, block.loaded_at) > limit
    ).length;
    lines.push(`${GROUP_NAME[g]}: ${taras(list.length)}, ${pcs} шт`);
    if (over) lines.push(`  ⚠ МУС/ТВТ дольше ${limit} мин: ${over}`);
    lines.push("");
    buttons.push(cb(`${GROUP_NAME[g]} (${list.length})`, `g:${CODE_OF[g]}`));
  }

  return { text: fit(lines).trim(), buttons: kb([buttons]) };
}

function groupView(data, env, g) {
  const block = data?.tares;
  if (!block || !Array.isArray(block.items)) return noTaresView(block);

  const limit = hangLimit(env);
  const list = block.items.filter(x => x.group === g);
  const lines = [`${GROUP_NAME[g]} — ${taras(list.length)}`, ageText(block.loaded_at), ""];

  if (!list.length) {
    lines.push("Зависших тар нет.");
    return { text: lines.join("\n"), buttons: kb([[cb("‹ Назад", "home")]]) };
  }

  const buttons = [];
  for (const [method, items] of sortedMethods(list).slice(0, 20)) {
    const name = method || "Метод не указан";
    const pcs = items.reduce((s, x) => s + num(x.qty), 0);
    const over = items.filter(x => curMinutes(x, block.loaded_at) > limit).length;
    const flag = isAlertMethod(env, method) && over ? ` ⚠ дольше ${limit} мин: ${over}` : "";
    lines.push(`${name} — ${taras(items.length)}, ${pcs} шт${flag}`);

    const byCutoff = groupBy(items, x => String(x.cutoff ?? ""));
    const keys = [...byCutoff.keys()].sort((a, b) => cutoffKey(a) - cutoffKey(b));
    for (const key of keys.slice(0, 6)) {
      const arr = byCutoff.get(key);
      const maxMin = Math.max(...arr.map(x => curMinutes(x, block.loaded_at)));
      const k = key === "" ? null : key;
      const left = leftText(k);
      lines.push(
        `  ${fmtCutoff(k)}${left ? ` (${left})` : ""}: ${taras(arr.length)}, ` +
        `макс. ${fmtDur(maxMin)}`
      );
    }
    if (keys.length > 6) lines.push(`  …ещё Cutoff: ${keys.length - 6}`);
    lines.push("");

    buttons.push(cb(`${name} (${items.length})`, `m:${CODE_OF[g]}:${method || "-"}`));
  }

  const rows = pairs(buttons);
  rows.push([cb("‹ Назад", "home")]);
  return { text: fit(lines).trim(), buttons: kb(rows) };
}

function methodView(data, env, g, methodRaw) {
  const block = data?.tares;
  if (!block || !Array.isArray(block.items)) return noTaresView(block);

  const limit = hangLimit(env);
  const method = methodRaw === "-" ? "" : methodRaw;
  const list = block.items
    .filter(x => x.group === g && (x.method || "").slice(0, 60) === method.slice(0, 60))
    .sort((a, b) =>
      cutoffKey(a.cutoff) - cutoffKey(b.cutoff) ||
      curMinutes(b, block.loaded_at) - curMinutes(a, block.loaded_at)
    );

  const name = method || "Метод не указан";
  const lines = [
    `${GROUP_NAME[g]} · ${name} — ${taras(list.length)}`,
    ageText(block.loaded_at),
    ""
  ];

  if (!list.length) {
    lines.push("Таких тар сейчас нет.");
    return { text: lines.join("\n"), buttons: kb([[cb("‹ Назад", `g:${CODE_OF[g]}`)]]) };
  }

  const shown = list.slice(0, 15);
  shown.forEach((x, i) => {
    const m = curMinutes(x, block.loaded_at);
    const left = leftText(x.cutoff);
    const flag = isAlertMethod(env, x.method) && m > limit ? " ⚠" : "";
    lines.push(
      `${i + 1}. ${x.barcode} — ${x.qty} шт, Cutoff ${fmtCutoff(x.cutoff)}` +
      `${left ? ` (${left})` : ""}, висит ${fmtDur(m)}${flag}`
    );
  });
  if (list.length > shown.length) lines.push(`…и ещё ${list.length - shown.length}`);

  const buttons = shown
    .slice(0, 10)
    .map((x, i) => cb(`${i + 1}. ${x.barcode.slice(-8)}`, `t:${x.barcode}`));
  const rows = pairs(buttons);
  rows.push([cb("‹ Назад", `g:${CODE_OF[g]}`)]);
  return { text: fit(lines), buttons: kb(rows) };
}

function toteLink(x) {
  if (!x.wh) return null;
  const raw = x.link || x.barcode;
  const q = /%/.test(raw) ? raw : encodeURIComponent(raw);
  return (
    `https://wms-frontend-reporting.wms.o3.ru/${encodeURIComponent(x.wh)}` +
    `/barcode-info/boxing?barcode=${q}`
  );
}

function toteView(data, env, barcode) {
  const block = data?.tares;
  if (!block || !Array.isArray(block.items)) return noTaresView(block);

  const x = block.items.find(i => normText(i.barcode) === normText(barcode));
  if (!x) {
    return {
      text: "Тара не найдена: возможно, она уже не числится зависшей.",
      buttons: kb([[cb("‹ К списку", "home")]])
    };
  }

  const limit = hangLimit(env);
  const m = curMinutes(x, block.loaded_at);
  const left = leftText(x.cutoff);
  const lines = [
    `Тара ${x.barcode}`,
    `Группа: ${GROUP_NAME[x.group]}`,
    `Метод сортировки: ${x.method || "не указан"}`,
    x.sector ? `Сектор: ${x.sector}` : null,
    x.point ? `Точка сброса: ${x.point}` : null,
    x.batch ? `Батч: ${x.batch}` : null,
    `Штук: ${x.qty}`,
    `Cutoff: ${fmtCutoff(x.cutoff)}${left ? ` (${left})` : ""}`,
    `Висит: ${fmtDur(m)}${isAlertMethod(env, x.method) && m > limit ? ` ⚠ лимит ${limit} мин` : ""}`,
    x.auto ? "Автосброшена: да" : null,
    "",
    ageText(block.loaded_at)
  ].filter(l => l !== null);

  const rows = [];
  const link = toteLink(x);
  if (link) rows.push([{ type: "link", text: "Состав тары (WMS)", url: link }]);
  rows.push([
    cb("‹ К методу", `m:${CODE_OF[x.group]}:${x.method || "-"}`),
    cb("К группам", "home")
  ]);
  return { text: lines.join("\n"), buttons: kb(rows) };
}

async function renderCallback(env, payload) {
  const data = env.DOKPILOT_KV ? await env.DOKPILOT_KV.get("latest", "json") : null;
  const p = String(payload || "");

  if (p === "home") return taresHome(data, env);

  if (p.startsWith("g:")) {
    const g = GROUP_CODE[p.slice(2)];
    if (g) return groupView(data, env, g);
  }
  if (p.startsWith("m:")) {
    const [, code, ...rest] = p.split(":");
    const g = GROUP_CODE[code];
    if (g) return methodView(data, env, g, rest.join(":"));
  }
  if (p.startsWith("t:")) return toteView(data, env, p.slice(2));

  return taresHome(data, env);
}

const WELCOME =
  "Добро пожаловать в DokPilot!\n\n" +
  "Система оперативного контроля участка сортировки.\n\n" +
  "Команды:\n" +
  "/status — состояние системы\n" +
  "/picking — подбор по методам и Cutoff\n" +
  "/tares — зависшие тары (конвейер и консолидация)\n" +
  "/tare ШК — карточка тары\n" +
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

// attachments (клавиатура) прикрепляются к последней части сообщения
async function sendMessage(env, api, recipientType, recipientId, text, attachments) {
  const parts = chunkText(text);
  let ok = true;

  for (let i = 0; i < parts.length; i++) {
    const apiUrl = new URL(`${api}/messages`);
    apiUrl.searchParams.set(recipientType, String(recipientId));

    const body = { text: parts[i] };
    if (attachments && attachments.length && i === parts.length - 1) {
      body.attachments = attachments;
    }

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Authorization": env.MAX_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        console.log("MAX API error:", response.status, await response.text());
        return false;
      }
    } catch (error) {
      console.log("MAX send error:", String(error));
      return false;
    }
  }
  return ok;
}

// Ответ на нажатие кнопки: заменяем текущее сообщение
async function answerCallback(env, api, callbackId, view) {
  try {
    const response = await fetch(
      `${api}/answers?callback_id=${encodeURIComponent(callbackId)}`,
      {
        method: "POST",
        headers: {
          "Authorization": env.MAX_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: { text: view.text, attachments: view.buttons || [] }
        })
      }
    );
    if (!response.ok) {
      console.log("MAX answer error:", response.status, await response.text());
      return false;
    }
    return true;
  } catch (error) {
    console.log("MAX answer error:", String(error));
    return false;
  }
}

// ---------- Оповещения: старый формат (агрегаты от прежней версии расширения) ----------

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

// ---------- Оповещения: тары дольше лимита, только МУС и ТВТ ----------

async function processStuckAlerts(env, api, items) {
  const recipients = [...parseIds(env.ALLOWED_USER_IDS)];
  const previous = (await env.DOKPILOT_KV.get("stuck_state", "json")) || {};
  const now = Date.now();
  const limit = hangLimit(env);
  const repeatMs = (Number(env.ALERT_REPEAT_MIN) > 0 ? Number(env.ALERT_REPEAT_MIN) : 60) * 60000;

  const stuck = items.filter(
    x => isAlertMethod(env, x.method) && num(x.minutes) > limit
  );

  const nextState = {};
  const toSend = [];

  for (const x of stuck) {
    const key = `${x.group}|${x.barcode}`;
    const prev = previous[key];
    if (!prev || now - prev.sent_at >= repeatMs) {
      toSend.push(x);
    } else {
      nextState[key] = prev;
    }
  }

  let sentOk = false;

  if (toSend.length && recipients.length) {
    const lines = [`⚠ Тары висят дольше ${limit} мин (${String(env.ALERT_METHODS || "МУС,ТВТ")})`, ""];

    for (const g of ["conveyor", "consolidation"]) {
      const list = toSend.filter(x => x.group === g);
      if (!list.length) continue;

      lines.push(`${GROUP_NAME[g]}: ${taras(list.length)}`);
      for (const [method, arr] of sortedMethods(list)) {
        const maxMin = Math.max(...arr.map(x => num(x.minutes)));
        const nearest = minCutoff(arr);
        const cut = Number.isFinite(nearest) ? `, ближайший Cutoff ${fmtCutoff(nearest)}` : "";
        lines.push(`• ${method || "Метод не указан"}: ${taras(arr.length)}, макс. ${fmtDur(maxMin)}${cut}`);
      }
      lines.push("");
    }

    const worst = [...toSend].sort((a, b) => num(b.minutes) - num(a.minutes)).slice(0, 10);
    lines.push("Дольше всех:");
    for (const x of worst) {
      lines.push(`  ${x.barcode} — ${fmtDur(num(x.minutes))}, ${x.method || "метод не указан"}`);
    }
    if (toSend.length > worst.length) lines.push(`  …и ещё ${toSend.length - worst.length}`);

    const buttons = kb([[cb("Открыть зависшие тары", "home")]]);

    for (const id of recipients) {
      if (await sendMessage(env, api, "user_id", id, fit(lines), buttons)) {
        sentOk = true;
      }
    }
  }

  // Не удалось отправить — не помечаем, повторим при следующей загрузке
  if (sentOk) {
    for (const x of toSend) {
      nextState[`${x.group}|${x.barcode}`] = { sent_at: now };
    }
  }

  await env.DOKPILOT_KV.put("stuck_state", JSON.stringify(nextState), {
    expirationTtl: 86400
  });

  return {
    stuck: stuck.length,
    sent: sentOk ? toSend.length : 0,
    recipients: recipients.length,
    limit_min: limit
  };
}

// ---------- Worker ----------

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400"
};

export default {
  // Для /ingest добавляем CORS: запрос идёт из браузера (расширение), доступ защищён секретом
  async fetch(request, env) {
    const isIngest = new URL(request.url).pathname === "/ingest";
    if (isIngest && request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    const res = await this.handle(request, env);
    if (isIngest) {
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
      return out;
    }
    return res;
  },

  async handle(request, env) {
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
      const taresItems = cleanItems(body?.tares?.items);
      const taresFresh = !!(taresRows || taresItems);
      if (taresFresh) {
        record.tares = {
          loaded_at: Number(body.tares.loadedAt) || Date.now(),
          rows: taresRows || [],
          items: taresItems
        };
      }

      if (!record.picking && !record.tares) {
        return json({ error: "No picking or tares data" }, 400);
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
      if (taresFresh) {
        if (taresItems) {
          alertsResult = await processStuckAlerts(env, API, taresItems);
        } else if (Array.isArray(body.alerts)) {
          alertsResult = await processAlerts(env, API, body.alerts);
        }
      }

      return json({
        ok: true,
        picking_rows: record.picking?.rows.length ?? 0,
        tares_rows: record.tares?.rows.length ?? 0,
        tares_items: record.tares?.items?.length ?? 0,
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
            update_types: ["message_created", "bot_started", "message_callback"],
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

    // Нажатие кнопки под сообщением
    if (update.update_type === "message_callback") {
      const callback = update.callback;
      const callbackId = callback?.callback_id;
      const userId = callback?.user?.user_id;
      const chatId = update.message?.recipient?.chat_id;

      if (!callbackId) return json({ ok: true });

      const allowed = parseIds(env.ALLOWED_USER_IDS);
      const isAllowed = userId != null && allowed.has(String(userId));

      const view = isAllowed && env.DOKPILOT_KV
        ? await renderCallback(env, callback.payload)
        : { text: "Нет доступа. Отправьте /id и передайте номер администратору бота.", buttons: null };

      const answered = await answerCallback(env, API, callbackId, view);
      if (!answered && chatId) {
        await sendMessage(env, API, "chat_id", chatId, view.text, view.buttons);
      }
      return json({ ok: true });
    }

    let recipientId;
    let recipientType = "chat_id";
    let reply = "";
    let replyButtons = null;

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

      const parts = incoming.replace(/^\//, "").split(/\s+/);
      const command = parts[0].split("@")[0];
      const arg = parts[1] || "";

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
      } else if (command === "picking" || command === "tares" || command === "tare") {
        if (!isAllowed) {
          reply =
            "Нет доступа. Отправьте команду /id и передайте " +
            "полученный номер администратору бота.";
        } else if (!env.DOKPILOT_KV) {
          reply = "Хранилище данных не подключено.";
        } else {
          const data = await env.DOKPILOT_KV.get("latest", "json");
          if (command === "picking") {
            reply = pickingText(data?.picking);
          } else if (command === "tares") {
            const view = taresHome(data, env);
            reply = view.text;
            replyButtons = view.buttons;
          } else if (!arg) {
            reply = "Укажите ШК тары: /tare ШК";
          } else {
            const view = toteView(data, env, arg);
            reply = view.text;
            replyButtons = view.buttons;
          }
        }
      } else {
        reply =
          "Команда пока не распознана.\n" +
          "Доступно: /status, /picking, /tares, /tare, /id.";
      }
    }

    if (!recipientId || !reply) {
      return json({ ok: true });
    }

    await sendMessage(env, API, recipientType, recipientId, reply, replyButtons);

    return json({ ok: true });
  }
};
