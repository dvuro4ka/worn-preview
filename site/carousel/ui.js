/* Навигация, условия заказа и скидки общие для всех трёх страниц.
   Они работают независимо от подключения каталога и аналитики. */
(() => {
  "use strict";

  const cfg = window.WORN_CONFIG || {};
  const TG = cfg.TELEGRAM_USERNAME || "worn_shop";
  const $ = id => document.getElementById(id);

  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ESC[c]);

  const tgUrl = text => `https://t.me/${encodeURIComponent(TG)}${text ? "?text=" + encodeURIComponent(text) : ""}`;

  function flashText(el, text, ms = 1800) {
    const original = el.textContent;
    el.textContent = text;
    setTimeout(() => { el.textContent = original; }, ms);
  }

  const INFO = {
    delivery: {
      title: "Доставка",
      body: "Отправляем из Саратова по всей России: СДЭК, Boxberry или Почта России. Обычно 2–7 дней.\n\nСтоимость доставки всегда индивидуальная. Она зависит от города, службы и способа получения: пункт выдачи или курьер. Общей цены нет. Точную сумму называем в Telegram до оплаты.\n\nКак проходит заказ:\n1. В Telegram называете город и удобный способ получения.\n2. До оплаты пишем стоимость доставки именно для вашего города.\n3. Оплата переводом по СБП или на карту. Реквизиты присылаем в переписке.\n4. После поступления денег отправляем посылку и пишем трек-номер."
    },
    return: {
      title: "Возврат",
      body: "Возврат возможен в течение 3 дней после получения, если:\n\n• вещь не носили\n• сохранены бирки и товарный вид\n• есть фото/видео распаковки\n\nДля оформления возврата напишите в Telegram.\nПересылка — за счёт покупателя (если причина не в нашем браке)."
    }
  };

  /* ============ Скидки ============
     Оплаты на сайте нет, заказ уходит в Telegram. Скидку подтверждает продавец по тексту сообщения.
     −5% на первый заказ и −5% за переход по ссылке друга. На один заказ не больше 10%.
     Скидка пригласившему начисляется вручную: в сообщении друга есть его код. */

  const DISCOUNT_KEY = "worn-preview-carousel-discount-v1";
  const CODE_RE = /^W-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/;
  const SITE = "https://wornitem.ru";
  let discountMem = null;

  function makeCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let bytes = [];
    if (window.crypto?.getRandomValues) {
      const raw = new Uint8Array(5);
      crypto.getRandomValues(raw);
      bytes = [...raw];
    } else {
      bytes = Array.from({ length: 5 }, () => Math.floor(Math.random() * alphabet.length));
    }
    return "W-" + bytes.map(n => alphabet[n % alphabet.length]).join("");
  }

  function loadDiscount() {
    if (discountMem) return discountMem;
    try {
      const raw = JSON.parse(localStorage.getItem(DISCOUNT_KEY) || "null");
      if (raw && CODE_RE.test(raw.code)) {
        discountMem = {
          code: raw.code,
          ref: CODE_RE.test(raw.ref || "") ? raw.ref : null,
          firstUsed: !!raw.firstUsed,
          refUsed: !!raw.refUsed
        };
        return discountMem;
      }
    } catch { /* приватный режим или битая запись */ }
    discountMem = { code: makeCode(), ref: null, firstUsed: false, refUsed: false };
    saveDiscount(discountMem);
    return discountMem;
  }

  function saveDiscount(data) {
    discountMem = data;
    try { localStorage.setItem(DISCOUNT_KEY, JSON.stringify(data)); } catch { /* остаётся в памяти вкладки */ }
  }

  function inviteLink() {
    return `${SITE}/?ref=${loadDiscount().code}`;
  }

  /* Процент и цена к оплате для конкретного товара. */
  function currentOffer(price) {
    const data = loadDiscount();
    const reasons = [];
    let percent = 0;
    if (!data.firstUsed) { percent += 5; reasons.push("первый заказ"); }
    if (data.ref && !data.refUsed) { percent += 5; reasons.push("приглашение " + data.ref); }
    if (percent > 10) percent = 10;
    const pay = Math.max(0, Math.round(Number(price) * (100 - percent) / 100));
    return {
      percent,
      reasons,
      pay,
      ref: data.ref && !data.refUsed ? data.ref : null,
      code: data.code
    };
  }

  function markOfferUsed() {
    const data = loadDiscount();
    const offer = currentOffer(0);
    if (!offer.percent) return;
    data.firstUsed = true;
    if (data.ref) data.refUsed = true;
    saveDiscount(data);
    syncDiscountMenu();
    document.dispatchEvent(new Event("worn:discount"));
  }

  function captureRef() {
    const params = new URLSearchParams(location.search);
    const ref = (params.get("ref") || "").toUpperCase();
    if (!CODE_RE.test(ref)) return;
    const data = loadDiscount();
    if (ref !== data.code && !data.ref) {
      data.ref = ref;
      saveDiscount(data);
    }
    params.delete("ref");
    const query = params.toString();
    history.replaceState(null, "", location.pathname + (query ? "?" + query : "") + location.hash);
  }

  function syncDiscountMenu() {
    const percent = currentOffer(0).percent;
    $("menuOffer").textContent = percent ? "−" + percent + "%" : "";
  }

  function openDiscount() {
    const data = loadDiscount();
    const offer = currentOffer(0);
    const lines = [
      "Две скидки складываются, но на один заказ не больше 10%. Оплаты на сайте нет: продавец видит цену со скидкой в Telegram и подтверждает её.",
      "",
      "−5% на первый заказ",
      data.firstUsed
        ? "На этом устройстве скидка первого заказа уже использована."
        : "Действует, пока вы не откроете Telegram из карточки товара. В сообщении уже будет цена со скидкой.",
      "",
      "−5% за друга",
      "Отправьте свою ссылку. Друг получит −5% к заказу: вместе с первым заказом это −10%. В его сообщении будет ваш код. Когда заказ состоится, напишите нам этот код — дадим −5% на ваш следующий заказ."
    ];
    if (data.ref && !data.refUsed) lines.push("", `Вы перешли по приглашению ${data.ref}. Эти −5% уже добавлены к заказу.`);
    else if (data.ref && data.refUsed) lines.push("", `Приглашение ${data.ref} на этом устройстве уже использовано.`);
    $("infoTitle").textContent = "Скидки";
    $("infoBody").textContent = lines.join("\n");
    const extra = $("infoExtra");
    const used = data.firstUsed || data.refUsed;
    extra.classList.remove("hidden");
    // Ссылка содержит проверенный код и экранируется, проценты вычисляются локально.
    extra.innerHTML =
      `<p class="filter-label">Ваша ссылка</p>` +
      `<div class="discount-link">${esc(inviteLink())}</div>` +
      `<div class="discount-actions">` +
        `<button type="button" class="outline" id="copyDiscount">Скопировать ссылку</button>` +
        (navigator.share ? `<button type="button" class="outline" id="shareDiscount">Поделиться</button>` : "") +
        (used ? `<button type="button" class="outline" id="restoreDiscount">Вернуть скидку</button>` : "") +
      `</div>` +
      `<p class="discount-note">${offer.percent ? `Сейчас на заказ: −${offer.percent}%.` : "Сейчас скидка на заказ не активна."}</p>`;
    const copy = $("copyDiscount");
    copy.onclick = async () => {
      const link = inviteLink();
      try {
        await navigator.clipboard.writeText(link);
        flashText(copy, "Скопировано");
      } catch {
        flashText(copy, "Не удалось скопировать");
      }
    };
    if ($("shareDiscount")) {
      $("shareDiscount").onclick = async () => {
        try { await navigator.share({ title: "WORN", text: "−5% на первый заказ в WORN", url: inviteLink() }); } catch { /* окно закрыли */ }
      };
    }
    if ($("restoreDiscount")) {
      $("restoreDiscount").onclick = () => {
        const stored = loadDiscount();
        stored.firstUsed = false;
        stored.refUsed = false;
        saveDiscount(stored);
        syncDiscountMenu();
        document.dispatchEvent(new Event("worn:discount"));
        openDiscount();
      };
    }
    showInfo();
  }

  const toggle = $("menuBtn");
  const menu = $("menuDropdown");
  const info = $("infoModal");

  function setMenu(open, restoreFocus = false) {
    menu.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
    document.documentElement.classList.toggle("menu-open", open);
    if (open) menu.scrollTop = 0;
    if (restoreFocus) toggle.focus({ preventScroll: true });
  }

  toggle.addEventListener("click", () => setMenu(menu.hidden));
  function outside(event) {
    if (!menu.hidden && !toggle.contains(event.target) && !menu.contains(event.target)) setMenu(false);
  }
  // На сенсорном WebKit касание пустого затемнения не всегда всплывает до document.
  document.querySelector(".menu-shade").addEventListener("click", () => setMenu(false, true));
  document.addEventListener("click", outside);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !menu.hidden) {
      event.preventDefault();
      setMenu(false, true);
    }
  });
  menu.addEventListener("click", event => {
    if (event.target.closest("a")) setMenu(false);
  });
  window.addEventListener("pagehide", () => setMenu(false));

  let infoTrigger = toggle;
  function showInfo(trigger = toggle) {
    if (!info.open) {
      infoTrigger = trigger;
      setMenu(false);
      info.showModal();
    }
    info.scrollTop = 0;
  }
  function openInfo(key, trigger) {
    $("infoExtra").classList.add("hidden");
    $("infoExtra").replaceChildren();
    $("infoTitle").textContent = INFO[key].title;
    $("infoBody").textContent = INFO[key].body;
    showInfo(trigger);
  }
  document.querySelectorAll("[data-info]").forEach(button => {
    button.addEventListener("click", () => openInfo(button.dataset.info, button));
  });
  $("menuDiscount").addEventListener("click", openDiscount);
  $("menuDelivery").addEventListener("click", () => openInfo("delivery"));
  $("menuReturn").addEventListener("click", () => openInfo("return"));
  $("closeInfo").addEventListener("click", () => info.close());
  info.addEventListener("click", event => {
    if (event.target !== info) return;
    const rect = info.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) info.close();
  });
  info.addEventListener("close", () => infoTrigger.focus({ preventScroll: true }));

  document.querySelectorAll("[data-telegram]").forEach(link => { link.href = tgUrl(); });
  if ($("sellerInfo") && cfg.SELLER_INFO) {
    $("sellerInfo").textContent = cfg.SELLER_INFO;
    $("sellerInfo").classList.remove("hidden");
  }

  window.WornUI = Object.freeze({ currentOffer, markOfferUsed, esc, tgUrl, flashText });
  captureRef();
  syncDiscountMenu();
  function reloadDiscount() {
    const oldPercent = currentOffer(0).percent;
    discountMem = null;
    syncDiscountMenu();
    if (oldPercent !== currentOffer(0).percent) document.dispatchEvent(new Event("worn:discount"));
  }
  window.addEventListener("storage", event => {
    if (event.key === DISCOUNT_KEY) reloadDiscount();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) reloadDiscount();
  });
})();

/* Один курсор на страницу. Точка движется точно за мышью без задержки. */
(() => {
  if (!matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
  const cursor = document.getElementById("wornCursor");
  const root = document.documentElement;
  const interactive = "a, button, [role='button'], .existing-photos .thumb img, select";
  function hide() {
    root.classList.remove("has-worn-cursor");
    cursor.classList.remove("is-on", "is-down");
  }
  window.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse" || e.target.closest("dialog, input, textarea, [contenteditable]")) return hide();
    cursor.style.transform = "translate3d(" + e.clientX + "px," + e.clientY + "px,0)";
    root.classList.add("has-worn-cursor");
    cursor.classList.add("is-on");
    cursor.classList.toggle("is-hover", !!e.target.closest(interactive));
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", hide);
  window.addEventListener("blur", hide);
  window.addEventListener("pointerdown", () => cursor.classList.add("is-down"));
  window.addEventListener("pointerup", () => cursor.classList.remove("is-down"));
  window.addEventListener("pointercancel", hide);
})();
