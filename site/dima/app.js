/* WORN · Витрина GitHub Pages */
(() => {
  "use strict";

  /* ============ Настройки и состояние ============ */

  const cfg = window.WORN_CONFIG || {};
  const { currentOffer, markOfferUsed, esc, tgUrl, flashText } = window.WornUI;
  const NEW_DAYS = 7; // сколько дней вещь помечается как NEW
  const BASE_TITLE = document.title;
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SKELETONS = '<div class="skeleton"></div>'.repeat(4);

  const configured =
    !!cfg.SUPABASE_URL?.startsWith("https://") &&
    !!cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_ANON_KEY.startsWith("ВСТАВЬ");
  const state = {
    products: [],
    loaded: false,
    category: "all",
    onlyAvailable: false,
    sizes: new Set(),
    colors: new Set(),
    brands: new Set(),
    conditions: new Set(),
    query: "",
    // карточка товара
    openId: null,
    pushed: false
  };

  /* ============ Утилиты ============ */

  const $ = id => document.getElementById(id);

  // В HTML карточек и фильтров все строки из базы подставляются через esc().
  const money = n => {
    const value = Number(n);
    return new Intl.NumberFormat("ru-RU").format(Number.isFinite(value) ? value : 0) + " ₽";
  };

  const fold = s => String(s || "").toLocaleLowerCase("ru").replace(/ё/g, "е");

  function itemMeta(p) {
    const cond = Number(p.condition);
    return [p.size, p.color, Number.isFinite(cond) && cond > 0 ? `${cond}/10` : ""].filter(Boolean).join(" · ") || "—";
  }

  function plural(n, one, few, many) {
    const m = n % 100, d = n % 10;
    if (m > 10 && m < 20) return many;
    if (d === 1) return one;
    if (d > 1 && d < 5) return few;
    return many;
  }

  const isNew = p => p.created_at && Date.now() - new Date(p.created_at).getTime() < NEW_DAYS * 864e5;

  function catalogHref() {
    const path = location.pathname;
    if (/catalog\.html$/i.test(path)) return path;
    return (path.endsWith("/") ? path : path.replace(/[^/]*$/, "")) + "catalog.html";
  }

  function productUrl(id) {
    if (!location.protocol.startsWith("http")) return `catalog.html#item-${id}`;
    return `${location.origin}${catalogHref()}#item-${id}`;
  }

  function buyText(p) {
    const link = "https://wornitem.ru/catalog.html#item-" + encodeURIComponent(p.id);
    const offer = currentOffer(p.price);
    if (!offer.percent) return `Здравствуйте! Интересует товар: ${p.name} — ${money(p.price)}\n${link}`;
    return [
      `Здравствуйте! Хочу «${p.name}».`,
      `Цена на сайте: ${money(p.price)}`,
      `Скидка ${offer.percent}%: ${offer.reasons.join(", ")}.`,
      offer.ref ? `Код пригласившего: ${offer.ref}` : "",
      `К оплате: ${money(offer.pay)}`,
      link
    ].filter(Boolean).join("\n");
  }

  /* ============ Модальные окна ============ */

  const focusBack = new Map();

  function syncScroll() {
    document.body.style.overflow = document.querySelector(".modal:not(.hidden)") ? "hidden" : "";
  }

  function openModal(el, focusEl) {
    focusBack.set(el, document.activeElement);
    el.classList.remove("hidden");
    syncScroll();
    (focusEl || el.querySelector("button, input, a"))?.focus();
  }

  function closeModal(el) {
    el.classList.add("hidden");
    syncScroll();
    const back = focusBack.get(el);
    focusBack.delete(el);
    if (back && back.offsetParent !== null) back.focus();
  }

  const topModal = () => [...document.querySelectorAll(".modal:not(.hidden)")].pop();

  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select, textarea, [tabindex="0"]';

  /* Esc закрывает верхнее окно, Tab не уходит за его пределы. */
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      const m = topModal();
      if (!m) return;
      if (m.id === "productModal") requestCloseProduct();
      return;
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && $("productModal") && !$("productModal").classList.contains("hidden")) {
      const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      const gallery = $("productGallery");
      if (!typing && gallery && gallery.scrollWidth > gallery.clientWidth + 2) {
        e.preventDefault();
        gallery.scrollBy({ left: (e.key === "ArrowRight" ? 1 : -1) * gallery.clientWidth, behavior: REDUCED_MOTION ? "auto" : "smooth" });
      }
    }
    if (e.key === "Tab") {
      const m = topModal();
      if (!m) return;
      const items = [...m.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!m.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  document.addEventListener("error", e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.failed) return;
    if (!img.closest(".photo-wrap, .reel-photo, .product-gallery")) return;
    if (img.hasAttribute("srcset") && img.currentSrc !== img.src) {
      img.removeAttribute("srcset");
      return;
    }
    img.dataset.failed = "1";
    img.classList.add("is-broken");
    img.alt = img.alt || "Фото не загрузилось";
  }, true);

  document.addEventListener("worn:discount", () => {
    if (state.loaded) renderProducts();
    if ($("reel")) renderFeature();
  });

  /* Радар: миниатюрные вещи движутся к центру по радиальным траекториям и затухают. */
  (() => {
    const box = $("radarBlips");
    if (!box || REDUCED_MOTION) return;
    const button = $("radarMotion");
    const circle = box.closest(".circle-wrap");
    button.hidden = false;
    button.addEventListener("click", () => {
      const paused = circle.classList.toggle("is-paused");
      button.setAttribute("aria-label", paused ? "Включить анимацию радара" : "Приостановить анимацию радара");
    });
    const icons = [
      /* худи */
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3.5c0 1.2.9 2.2 2.1 2.4h1.8C14.1 5.7 15 4.7 15 3.5V3h-1.2c-.3.6-.9 1-1.8 1s-1.5-.4-1.8-1H9v.5zM7.2 6.2l-3.4 2.1 1.5 2.4 1.9-1.2V20h9.6V9.5l1.9 1.2 1.5-2.4-3.4-2.1c-.4.7-1.5 1.2-2.8 1.2h-3C8.7 7.4 7.6 6.9 7.2 6.2z"/></svg>',
      /* футболка */
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 4.5 4 7.2l1.6 2.6 2.2-1.3V19.5h8.4V8.5l2.2 1.3L20 7.2l-4.2-2.7h-1.1c-.4.8-1.3 1.3-2.7 1.3S9.7 5.3 9.3 4.5H8.2z"/></svg>',
      /* куртка / зип */
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 3.8h5.6l.6 2.2h1.9L21 8.5l-1.5 2.3-2.2-1.1V20H6.7V9.7L4.5 10.8 3 8.5l3.7-2.5h1.9l.6-2.2zm1.3 4.4V20h.8V9.5h.8V20h.8V9.5h.8V20h.8V8.2h-4z"/></svg>',
      /* штаны */
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3.5h8l-.4 8.2L16.2 20.5h-3.1l-.9-7.6h-.4l-.9 7.6H7.8l.6-8.8L8 3.5z"/></svg>',
      /* кроссовок */
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 14.2c2.2-1.1 4.1-3.4 6.3-3.4h2.4c1.2 0 2.3.4 3.3 1.1l5 3.4v2.2H3.5v-3.3zm8.2-1.8.9-2.1h2.2l1.1 2.1h-4.2z"/></svg>'
    ];
    function spawn() {
      if (document.hidden || circle.classList.contains("is-paused") || !box.clientWidth || box.getBoundingClientRect().bottom < 0) return;
      const el = document.createElement("span");
      el.className = "blip";
      // Только статичные SVG из массива выше.
      el.innerHTML = icons[Math.floor(Math.random() * icons.length)];
      const angle = Math.random() * Math.PI * 2;
      const startRadius = 36 + Math.random() * 8;
      const endRadius = 3 + Math.random() * 6;
      const sx = Math.cos(angle) * startRadius;
      const sy = Math.sin(angle) * startRadius;
      const ex = Math.cos(angle) * endRadius;
      const ey = Math.sin(angle) * endRadius;
      el.style.left = (50 + sx) + "%";
      el.style.top = (50 + sy) + "%";
      el.style.setProperty("--dx", (ex - sx) * box.clientWidth / 100 + "px");
      el.style.setProperty("--dy", (ey - sy) * box.clientHeight / 100 + "px");
      box.appendChild(el);
      el.addEventListener("animationend", () => el.remove(), { once: true });
    }
    function loop() {
      if (document.hidden) { setTimeout(loop, 1200); return; }
      spawn();
      if (Math.random() > 0.58) setTimeout(spawn, 520);
      setTimeout(loop, 1500 + Math.random() * 1100);
    }
    setTimeout(loop, 700);
  })();

  /* ============ Каталог ============ */

  const CATS = ["Худи", "Свитшоты", "Футболки", "Верхняя одежда", "Другое"];
  const CAT_LABEL = { "Верхняя одежда": "Верхняя" };
  const SIZE_RANK = ["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL"];
  let filterSig = "";

  const tidy = value => String(value || "").trim().replace(/\s+/g, " ");

  function normSize(value) {
    let text = tidy(value).replace(/\.$/, "");
    if (!text) return "";
    const cyr = { "А": "A", "В": "B", "С": "C", "Е": "E", "Н": "H", "К": "K", "М": "M", "О": "O", "Р": "P", "Т": "T", "Х": "X", "У": "Y" };
    text = [...text.toUpperCase()].map(ch => cyr[ch] || ch).join("");
    if (text === "2XL") return "XXL";
    if (text === "3XL") return "XXXL";
    if (text === "2XS") return "XXS";
    if (["OS", "ONESIZE", "ONE SIZE", "ONE-SIZE"].includes(text)) return "ONE SIZE";
    if (SIZE_RANK.includes(text)) return text;
    return text;
  }

  function sizeRank(value) {
    const index = SIZE_RANK.indexOf(value.toUpperCase());
    if (index >= 0) return index;
    const num = parseFloat(String(value).replace(",", "."));
    return Number.isNaN(num) ? 1000 : 100 + num;
  }

  const colorKey = value => fold(tidy(value)).replace(/grey/g, "gray");

  /* «Puma x Bournemouth» и «Reebok Vintage» относятся к Puma и Reebok.
     Если полное имя кончается на другой бренд из каталога, оно тоже к нему относится. */
  let brandParents = new Map();

  function brandHead(value) {
    let text = tidy(value);
    if (!text) return "";
    text = text.split(/\s+[xх×]\s+/i)[0];
    text = text.replace(/\s+(vintage|originals|sportswear)$/i, "").trim();
    return text;
  }

  function rebuildBrandParents() {
    const heads = new Set();
    state.products.forEach(p => {
      const head = brandHead(p.brand);
      if (head) heads.add(fold(head));
    });
    const keys = [...heads].sort((a, b) => a.length - b.length);
    const parent = new Map();
    keys.forEach(long => {
      keys.some(short => {
        if (long === short || short.length < 4 || !long.endsWith(" " + short)) return false;
        parent.set(long, short);
        return true;
      });
    });
    brandParents = parent;
  }

  function brandKey(value) {
    const head = brandHead(value);
    if (!head) return "";
    let key = fold(head);
    const seen = new Set();
    while (brandParents.has(key) && !seen.has(key)) {
      seen.add(key);
      key = brandParents.get(key);
    }
    return key;
  }

  function brandLabel(key) {
    let best = "";
    state.products.forEach(p => {
      const head = brandHead(p.brand);
      if (!head || brandKey(p.brand) !== key) return;
      if (fold(head) === key && (!best || head.length < best.length)) best = head;
    });
    return best || key;
  }

  function conditionKey(value) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? String(num) : "";
  }

  function colorLabel(key) {
    let best = "";
    state.products.forEach(p => {
      if (colorKey(p.color) !== key) return;
      const text = tidy(p.color).replace(/\b[Gg]rey\b/g, "Gray");
      if (!best || text.length < best.length) best = text;
    });
    return best || key;
  }

  function matchesQuery(p) {
    if (!state.query) return true;
    const q = fold(state.query);
    return [p.name, p.brand, p.color, p.category, p.size, p.measurements, p.description]
      .some(v => fold(v).includes(q));
  }

  /* skip — грань, которую не учитываем, чтобы посчитать число товаров на самой кнопке. */
  function passes(p, skip) {
    if (skip !== "cat" && state.category !== "all" && p.category !== state.category) return false;
    if (skip !== "size" && state.sizes.size && !state.sizes.has(normSize(p.size))) return false;
    if (skip !== "color" && state.colors.size && !state.colors.has(colorKey(p.color))) return false;
    if (skip !== "brand" && state.brands.size && !state.brands.has(brandKey(p.brand))) return false;
    if (skip !== "cond" && state.conditions.size && !state.conditions.has(conditionKey(p.condition))) return false;
    if (skip !== "avail" && state.onlyAvailable && (p.sold || p.reserved)) return false;
    return matchesQuery(p);
  }

  function filtersActive() {
    return state.category !== "all" || state.onlyAvailable || !!state.query ||
      state.sizes.size || state.colors.size || state.brands.size || state.conditions.size;
  }

  function syncReset() {
    const btn = $("resetFilters");
    if (!btn) return;
    btn.hidden = !filtersActive();
  }

  function writeFilterUrl() {
    const params = new URLSearchParams();
    if (state.category !== "all") params.set("cat", state.category);
    if (state.sizes.size) params.set("size", [...state.sizes].join("|"));
    if (state.colors.size) params.set("color", [...state.colors].join("|"));
    if (state.brands.size) params.set("brand", [...state.brands].join("|"));
    if (state.conditions.size) params.set("cond", [...state.conditions].join("|"));
    if (state.onlyAvailable) params.set("avail", "1");
    if (state.query) params.set("q", state.query);
    const query = params.toString();
    history.replaceState(null, "", location.pathname + (query ? "?" + query : "") + location.hash);
  }

  function fillSet(set, raw, normalize) {
    set.clear();
    if (!raw) return;
    raw.split("|").forEach(part => {
      const value = normalize(part);
      if (value) set.add(value);
    });
  }

  function readFilterUrl() {
    const params = new URLSearchParams(location.search);
    const cat = params.get("cat");
    state.category = cat && CATS.includes(cat) ? cat : "all";
    state.onlyAvailable = params.get("avail") === "1";
    const query = params.get("q") || "";
    state.query = query.trim();
    if ($("search")) $("search").value = query;
    fillSet(state.sizes, params.get("size"), normSize);
    fillSet(state.colors, params.get("color"), colorKey);
    fillSet(state.brands, params.get("brand"), brandKey);
    fillSet(state.conditions, params.get("cond"), conditionKey);
  }

  function resetFilters() {
    state.category = "all";
    state.onlyAvailable = false;
    state.query = "";
    state.sizes.clear();
    state.colors.clear();
    state.brands.clear();
    state.conditions.clear();
    if ($("search")) $("search").value = "";
    writeFilterUrl();
    renderProducts();
  }

  function applyEntryFilters() {
    renderProducts();
    if (location.hash === "#filters" && $("filters")) {
      $("filters").scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "center" });
    }
  }

  function chipButton(attrs, labelHtml, count, active) {
    const disabled = state.loaded && !active && count === 0;
    const countHtml = state.loaded ? `<span class="filter-count">${count}</span>` : "";
    return `<button class="chip${active ? " active" : ""}" type="button" ${attrs} aria-pressed="${active ? "true" : "false"}"${disabled ? " disabled" : ""}>${labelHtml}${countHtml}</button>`;
  }

  function facetCounts(skip, keyOf) {
    const map = new Map();
    state.products.forEach(p => {
      if (!passes(p, skip)) return;
      const key = keyOf(p);
      if (!key) return;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return map;
  }

  function fillFacetSelect(selectId, fieldId, counts, selected, labelOf, sortFn) {
    const select = $(selectId);
    const field = $(fieldId);
    if (!select || !field) return "";
    const current = selected.size ? [...selected][0] : "";
    const keys = new Set(counts.keys());
    if (current) keys.add(current);
    const entries = [...keys].sort(sortFn);
    const html = `<option value="">Все</option>` + entries.map(key => {
      const count = counts.get(key) || 0;
      const disabled = state.loaded && !selected.has(key) && count === 0 ? " disabled" : "";
      const countText = state.loaded ? ` (${count})` : "";
      return `<option value="${esc(key)}"${disabled}>${esc(labelOf(key))}${countText}</option>`;
    }).join("");
    const sig = html + "\u0001" + current;
    if (select.dataset.sig !== sig) {
      select.innerHTML = html;
      select.value = [...select.options].some(option => option.value === current) ? current : "";
      select.dataset.sig = html + "\u0001" + select.value;
    }
    field.hidden = entries.length < 2 && !current;
    return sig;
  }

  function renderFilters() {
    if (!$("catFilters")) return;
    rebuildBrandParents();
    const catHtml = [["all", "Все"], ...CATS.map(cat => [cat, CAT_LABEL[cat] || cat])].map(([value, label]) => {
      const count = state.products.filter(p => passes(p, "cat") && (value === "all" || p.category === value)).length;
      return chipButton(`data-cat="${esc(value)}"`, esc(label), count, state.category === value);
    }).join("");
    const sizeSig = fillFacetSelect("sizeSelect", "sizeField", facetCounts("size", p => normSize(p.size)), state.sizes, key => key, (a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b, "ru"));
    const colorSig = fillFacetSelect("colorSelect", "colorField", facetCounts("color", p => colorKey(p.color)), state.colors, colorLabel, (a, b) => colorLabel(a).localeCompare(colorLabel(b), "ru"));
    const brandSig = fillFacetSelect("brandSelect", "brandField", facetCounts("brand", p => brandKey(p.brand)), state.brands, brandLabel, (a, b) => brandLabel(a).localeCompare(brandLabel(b), "ru"));
    const condSig = fillFacetSelect("condSelect", "condField", facetCounts("cond", p => conditionKey(p.condition)), state.conditions, key => `${key}/10`, (a, b) => Number(b) - Number(a));
    const sig = [catHtml, sizeSig, colorSig, brandSig, condSig, state.onlyAvailable].join("\u0001");

    if ($("availChip")) {
      $("availChip").classList.toggle("active", state.onlyAvailable);
      $("availChip").setAttribute("aria-pressed", String(state.onlyAvailable));
    }
    syncReset();
    if (sig === filterSig) return;
    filterSig = sig;
    $("catFilters").innerHTML = catHtml;
  }

  if ($("filters")) {
    readFilterUrl();
    $("filters").addEventListener("click", e => {
      const chip = e.target.closest("button");
      if (!chip || chip.disabled || !$("filters").contains(chip)) return;
      if (chip.id === "resetFilters") return resetFilters();
      if (chip.id === "availChip") state.onlyAvailable = !state.onlyAvailable;
      else if (chip.dataset.cat) state.category = chip.dataset.cat;
      else return;
      writeFilterUrl();
      renderProducts();
    });
    const choose = (selectId, set) => {
      const select = $(selectId);
      if (!select) return;
      select.addEventListener("change", () => {
        set.clear();
        if (select.value) set.add(select.value);
        writeFilterUrl();
        renderProducts();
      });
    };
    choose("sizeSelect", state.sizes);
    choose("colorSelect", state.colors);
    choose("brandSelect", state.brands);
    choose("condSelect", state.conditions);
    renderFilters();
  }

  if ($("search")) {
    let searchTimer = null;
    $("search").oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = $("search").value.trim();
        writeFilterUrl();
        renderProducts();
      }, 220);
    };
    $("sort").onchange = renderProducts;
  }

  function catalogMessage(text, withRetry) {
    const box = $("products");
    if (!box) return;
    box.innerHTML =
      `<div class="catalog-msg"><p class="muted">${esc(text)}</p>` +
      (withRetry ? '<button class="outline" data-retry="1">ПОВТОРИТЬ</button>' : "") +
      "</div>";
  }

  async function fetchProducts() {
    const url = new URL("/rest/v1/products", cfg.SUPABASE_URL);
    url.searchParams.set("select", "id,name,brand,size,color,condition,price,category,description,images,sold,created_at,reserved,thumbs,measurements");
    url.searchParams.set("order", "created_at.desc");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let data;
    try {
      const response = await fetch(url, {
        headers: { apikey: cfg.SUPABASE_ANON_KEY },
        signal: controller.signal,
        credentials: "omit"
      });
      if (!response.ok) throw new Error("Каталог недоступен");
      data = await response.json();
      if (!Array.isArray(data)) throw new Error("Проверьте каталог");
    } finally { clearTimeout(timeout); }
    state.products = data || [];
    updateStats();
    return state.products;
  }

  async function loadProducts() {
    if (!configured) return catalogMessage("Каталог временно недоступен.", true);
    if (!state.loaded) $("products").innerHTML = SKELETONS;
    try {
      await fetchProducts();
    } catch {
      return catalogMessage("Не удалось загрузить каталог.", true);
    }
    state.loaded = true;
    applyEntryFilters();
    syncFromLocation();
  }

  function updateStats() {
    const n = state.products.filter(p => !p.sold && !p.reserved).length;
    const text = !state.products.length
      ? ""
      : n
        ? `${n} ${plural(n, "вещь", "вещи", "вещей")} в наличии`
        : "всё продано или в брони";
    ["heroStats", "catalogCount"].forEach(id => {
      const el = $(id);
      if (el) el.textContent = text;
    });
    renderFeature();
  }

  /* Лента «Сейчас в отборе». Сама не движется: листается свайпом, перетаскиванием мышью,
     стрелками и с клавиатуры. Порядок не случайный: сначала то, что можно купить сейчас,
     от новых к старым, забронированное в конце. Проданное не показывается.
     Лента заканчивается карточкой «Весь каталог». */
  const REEL_MAX = 10;
  let reelSig = "";
  let reelBound = false;

  function reelPicks() {
    const rank = p => (p.reserved ? 1 : 0);
    return state.products
      .filter(p => !p.sold)
      .sort((a, b) => rank(a) - rank(b) || new Date(b.created_at) - new Date(a.created_at));
  }

  // Для плотных экранов и больших карточек берём исходник вместо миниатюры.
  function cover(p, isReel) {
    const full = p.images?.[0];
    const thumb = p.thumbs?.[0] || full;
    if (!thumb) return isReel ? '<div class="reel-ph"></div>' : '<div class="photo"></div>';
    const attrs = isReel ? 'alt="" draggable="false"' : `class="photo" alt="${esc(p.name)}"`;
    const sizes = isReel
      ? "(min-width: 2000px) 20vw, (min-width: 1440px) 25vw, (min-width: 960px) 33vw, (min-width: 700px) 50vw, min(78vw, 330px)"
      : "(min-width: 1600px) 20vw, (min-width: 1024px) 25vw, (min-width: 700px) 33vw, 50vw";
    const sources = full && full !== thumb
      ? ` srcset="${esc(thumb)} 390w, ${esc(full)} 900w" sizes="${sizes}"` : "";
    return `<img ${attrs} src="${esc(thumb)}"${sources} loading="lazy" decoding="async">`;
  }

  function reelCard(p) {
    const photo = cover(p, true);
    const meta = itemMeta(p);
    const tag = isNew(p) ? '<span class="tag-new">NEW</span>' : "";
    const status = p.reserved ? '<div class="reserved">RESERVED</div>' : "";
    const offer = currentOffer(p.price);
    const price = offer.percent
      ? `<div class="reel-price"><span>${esc(money(offer.pay))}</span><s class="price-old">${esc(money(p.price))}</s><span class="card-offer">−${offer.percent}%</span></div>`
      : `<div class="reel-price">${money(p.price)}</div>`;
    return `<a class="reel-card" href="catalog.html#item-${esc(p.id)}" draggable="false">
      <div class="reel-photo">${photo}${tag}</div>
      <div class="reel-info">
        <div class="brand">${esc(p.brand || "WORN SELECT")}</div>
        <div class="reel-name">${esc(p.name || "")}</div>
        <div class="reel-meta">${esc(meta)}</div>
        ${price}
        ${status}
      </div>
    </a>`;
  }

  function reelMore(total) {
    return `<a class="reel-card reel-more" href="catalog.html" draggable="false">
      <span class="reel-more-arrow" aria-hidden="true">→</span>
      <span class="reel-more-title">Весь каталог</span>
      <span class="reel-more-sub">${total} ${plural(total, "вещь", "вещи", "вещей")} в наличии</span>
    </a>`;
  }

  /* Ширина одного «листка»: столько карточек, сколько помещается на экране целиком. */
  function reelStep() {
    const track = $("reelTrack");
    const card = track.querySelector(".reel-card");
    if (!card) return 0;
    const gap = parseFloat(getComputedStyle(card).marginRight) || 0;
    const cs = getComputedStyle(track);
    const inner = track.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const step = card.getBoundingClientRect().width + gap;
    return step * Math.max(1, Math.floor((inner + gap + 1) / step));
  }

  function reelPage(dir) {
    $("reelTrack").scrollBy({ left: dir * reelStep(), behavior: REDUCED_MOTION ? "auto" : "smooth" });
  }

  /* Стрелки, полоска прогресса: показываются, только если есть что листать. */
  function syncReelNav() {
    const track = $("reelTrack");
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    const scrollable = max > 2;
    $("reelNav").hidden = !scrollable;
    $("reelBar").hidden = !scrollable;
    if (!scrollable) return;
    $("reelPrev").disabled = track.scrollLeft <= 1;
    $("reelNext").disabled = track.scrollLeft >= max - 1;
    const thumb = $("reelBarThumb");
    thumb.style.width = (track.clientWidth / track.scrollWidth * 100) + "%";
    thumb.style.left = (track.scrollLeft / track.scrollWidth * 100) + "%";
  }

  function bindReel() {
    if (reelBound || !$("reelTrack")) return;
    reelBound = true;
    const track = $("reelTrack");
    $("reelPrev").onclick = () => { aim = null; reelPage(-1); };
    $("reelNext").onclick = () => { aim = null; reelPage(1); };
    track.addEventListener("scroll", syncReelNav, { passive: true });
    window.addEventListener("resize", syncReelNav);
    if ("ResizeObserver" in window) new ResizeObserver(syncReelNav).observe(track);

    /* Колесо: один щелчок — одна вещь. Тачпад двигает ленту за пальцем.
       Мышь: карточки едут за курсором и останавливаются на ближайшей вещи.
       У края жест отдаётся странице, чтобы можно было листать дальше вниз. */
    let drag = null;
    let suppressClick = false;
    let wheelLock = 0;
    let wheelIdle = 0;
    let aim = null;
    const maxScroll = () => Math.max(0, track.scrollWidth - track.clientWidth);
    const position = () => aim == null ? track.scrollLeft : aim;

    function cardStops() {
      const pad = parseFloat(getComputedStyle(track).paddingLeft) || 0;
      const edge = track.getBoundingClientRect().left;
      const max = maxScroll();
      const list = [...track.querySelectorAll(".reel-card")].map(card => {
        const left = card.getBoundingClientRect().left - edge + track.scrollLeft - pad;
        return Math.max(0, Math.min(max, Math.round(left)));
      });
      return [...new Set(list)];
    }

    function nearestStop(pos) {
      const list = cardStops();
      if (!list.length) return 0;
      return list.reduce((best, stop) => Math.abs(stop - pos) < Math.abs(best - pos) ? stop : best, list[0]);
    }

    function stepStop(dir) {
      const list = cardStops();
      const pos = position();
      if (dir > 0) {
        const next = list.find(stop => stop > pos + 6);
        return next == null ? maxScroll() : next;
      }
      const prev = [...list].reverse().find(stop => stop < pos - 6);
      return prev == null ? 0 : prev;
    }

    track.addEventListener("pointerdown", e => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (e.target.closest("button")) return;
      clearTimeout(wheelIdle);
      track.classList.remove("is-wheeling");
      drag = {
        id: e.pointerId,
        x: e.clientX,
        scroll: track.scrollLeft,
        lastX: e.clientX,
        lastT: performance.now(),
        vx: 0,
        moved: false
      };
    });
    track.addEventListener("pointermove", e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) <= 5) return;
        drag.moved = true;
        track.scrollTo({ left: track.scrollLeft, behavior: "auto" });
        aim = track.scrollLeft;
        drag.scroll = track.scrollLeft;
        track.classList.add("is-dragging");
        try { track.setPointerCapture(e.pointerId); } catch (_) {}
      }
      const now = performance.now();
      drag.vx = (drag.lastX - e.clientX) / Math.max(8, now - drag.lastT);
      drag.lastX = e.clientX;
      drag.lastT = now;
      track.scrollLeft = drag.scroll - dx;
    });
    const endDrag = e => {
      if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
      const moved = drag.moved;
      const vx = drag.vx;
      drag = null;
      track.classList.remove("is-dragging");
      if (!moved) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 400);
      const projected = track.scrollLeft + vx * 180;
      aim = nearestStop(Math.max(0, Math.min(maxScroll(), projected)));
      track.scrollTo({ left: aim, behavior: REDUCED_MOTION ? "auto" : "smooth" });
    };
    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    track.addEventListener("wheel", e => {
      if (e.ctrlKey) return;
      const max = maxScroll();
      if (max <= 2) return;
      const horizontal = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!horizontal) return;
      const delta = e.shiftKey ? e.deltaY : e.deltaX;
      if (!delta) return;
      const dir = delta > 0 ? 1 : -1;
      if ((dir < 0 && track.scrollLeft <= 1) || (dir > 0 && track.scrollLeft >= max - 1)) return;
      e.preventDefault();
      const notch = e.deltaMode !== 0 || Math.abs(delta) >= 48;
      if (notch) {
        const now = performance.now();
        if (now - wheelLock < 80) return;
        wheelLock = now;
        clearTimeout(wheelIdle);
        track.classList.remove("is-wheeling");
        aim = stepStop(dir);
        track.scrollTo({ left: aim, behavior: "auto" });
        return;
      }
      aim = null;
      track.classList.add("is-wheeling");
      track.scrollLeft = Math.max(0, Math.min(max, track.scrollLeft + delta));
      clearTimeout(wheelIdle);
      wheelIdle = setTimeout(() => {
        track.classList.remove("is-wheeling");
        const target = nearestStop(track.scrollLeft);
        if (Math.abs(target - track.scrollLeft) > 2) {
          track.scrollTo({ left: target, behavior: REDUCED_MOTION ? "auto" : "smooth" });
        }
      }, 140);
    }, { passive: false });

    track.addEventListener("click", e => {
      if (!suppressClick) return;
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }, true);
    track.addEventListener("dragstart", e => e.preventDefault());
    track.addEventListener("keydown", e => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const dir = e.key === "ArrowRight" ? 1 : -1;
      aim = stepStop(dir);
      track.scrollTo({ left: aim, behavior: REDUCED_MOTION ? "auto" : "smooth" });
    });
  }

  function renderFeature() {
    const box = $("reel");
    const track = $("reelTrack");
    if (!box || !track) return;
    const picks = reelPicks();
    if (!picks.length) {
      box.hidden = true;
      return;
    }
    const availableCount = picks.filter(p => !p.reserved).length;
    const shown = picks.slice(0, REEL_MAX);
    const sig = currentOffer(0).percent + ":" + shown.map(p => [p.id, p.price, p.name, p.size, p.color, p.reserved, (p.images || [])[0] || "", (p.thumbs || [])[0] || ""].join(":")).join("|") + "#" + picks.length + "#" + availableCount;
    if (sig !== reelSig) {
      reelSig = sig;
      track.innerHTML = `<div class="reel-run">${shown.map(reelCard).join("")}${reelMore(availableCount)}</div>`;
      track.scrollLeft = 0;
    }
    box.hidden = false;
    bindReel();
    syncReelNav();
  }

  function visibleProducts() {
    const list = state.products.filter(p => passes(p));
    const sort = $("sort").value;
    const byOrder =
      sort === "low" ? (a, b) => a.price - b.price :
      sort === "high" ? (a, b) => b.price - a.price :
      (a, b) => new Date(b.created_at) - new Date(a.created_at);
    // проданное всегда в конце
    return list.sort((a, b) => (Number(!!a.sold) - Number(!!b.sold)) || byOrder(a, b));
  }

  function cardHtml(p) {
    const photo = cover(p, false);
    const tag = !p.sold && isNew(p) ? '<span class="tag-new">NEW</span>' : "";
    const status = p.sold ? '<div class="sold">SOLD OUT</div>' : p.reserved ? '<div class="reserved">RESERVED</div>' : "";
    const offer = p.sold ? null : currentOffer(p.price);
    const price = offer?.percent
      ? `<div class="price"><span>${esc(money(offer.pay))}</span><s class="price-old">${esc(money(p.price))}</s><span class="card-offer">−${offer.percent}%</span></div>`
      : `<div class="price">${money(p.price)}</div>`;
    return `<article class="card${p.sold ? " is-sold" : ""}" data-id="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.name)}, ${esc(money(offer?.pay ?? p.price))}">
      <div class="photo-wrap">${photo}${tag}</div>
      <div class="details">
        <div class="brand">${esc(p.brand || "WORN SELECT")}</div>
        <div class="title">${esc(p.name)}</div>
        <div class="meta">${esc(itemMeta(p))}</div>
        ${price}
        ${status}
      </div>
    </article>`;
  }

  function renderProducts() {
    renderFilters();
    if (!$("products") || !state.loaded) return;
    syncReset();
    const list = visibleProducts();
    const countEl = $("catalogCount");
    if (countEl) {
      const n = list.length;
      countEl.textContent = n
        ? `${n} ${plural(n, "вещь", "вещи", "вещей")}${filtersActive() ? " по фильтру" : ""}`
        : "ничего не найдено";
    }
    if (!list.length) {
      return catalogMessage(filtersActive()
        ? "Под эти условия ничего не подошло. Сбросьте фильтр или измените запрос."
        : "В каталоге пока пусто.");
    }
    $("products").innerHTML = list.map(cardHtml).join("");
  }

  if ($("products")) {
    $("products").addEventListener("click", e => {
      if (e.target.closest("[data-retry]")) return loadProducts();
      const card = e.target.closest(".card");
      if (card) openProductFromClick(card.dataset.id);
    });
    $("products").addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const card = e.target.closest(".card");
      if (!card) return;
      e.preventDefault();
      openProductFromClick(card.dataset.id);
    });
  }

  /* ============ Карточка товара ============ */

  const findProduct = id => state.products.find(p => p.id === id);

  function productIdFromHash() {
    const m = location.hash.match(/^#item-([0-9a-f-]{36})$/i);
    return m ? m[1] : null;
  }

  function showProduct(p) {
    state.openId = p.id;
    const imgs = p.images || [];
    const gallery = $("productGallery");
    const dots = $("galleryDots");

    gallery.innerHTML = imgs.length
      ? imgs.map((src, i) => `<img src="${esc(src)}" alt="${esc(p.name)}, фото ${i + 1}" loading="${i ? "lazy" : "eager"}" decoding="async">`).join("")
      : '<div class="gallery-empty"></div>';
    gallery.scrollLeft = 0;
    gallery.onscroll = null;
    if (imgs.length > 1) {
      dots.innerHTML = imgs.map((_, i) => `<span class="${i === 0 ? "active" : ""}"></span>`).join("");
      gallery.onscroll = () => {
        const idx = Math.round(gallery.scrollLeft / gallery.clientWidth);
        dots.querySelectorAll("span").forEach((s, i) => s.classList.toggle("active", i === idx));
      };
    } else {
      dots.innerHTML = "";
    }

    $("pmBrand").textContent = p.brand || "WORN SELECT";
    $("pmTitle").textContent = p.name || "";
    $("pmMeta").textContent = itemMeta(p);
    const offer = p.sold ? null : currentOffer(p.price);
    if (offer?.percent && $("pmOffer")) {
      $("pmPrice").innerHTML = `<span>${esc(money(offer.pay))}</span><s class="price-old">${esc(money(p.price))}</s>`;
      $("pmOffer").textContent = `−${offer.percent}%: ${offer.reasons.join(" и ")}`;
      $("pmOffer").classList.remove("hidden");
    } else {
      $("pmPrice").textContent = money(p.price);
      if ($("pmOffer")) $("pmOffer").classList.add("hidden");
    }
    $("pmMeasure").textContent = p.measurements ? `Замеры: ${p.measurements}` : "";
    $("pmMeasure").classList.toggle("hidden", !p.measurements);
    $("pmDesc").textContent = p.description || "";
    $("pmDesc").style.display = p.description ? "" : "none";

    $("pmSold").classList.toggle("hidden", !p.sold);
    $("pmReserved").classList.toggle("hidden", !(p.reserved && !p.sold));
    $("pmBuy").classList.toggle("hidden", !!p.sold);
    $("pmBuy").textContent = p.reserved ? "СПРОСИТЬ В TELEGRAM" : "КУПИТЬ / СПРОСИТЬ";
    $("pmBuy").href = tgUrl(buyText(p));

    document.title = `${p.name} — WORN`;
    $("productModal").scrollTop = 0;
    if ($("productModal").classList.contains("hidden")) openModal($("productModal"), $("closeProduct"));
  }

  function hideProduct() {
    state.openId = null;
    document.title = BASE_TITLE;
    const modal = $("productModal");
    if (modal && !modal.classList.contains("hidden")) closeModal(modal);
  }

  /* Открытие по клику добавляет запись в историю, поэтому кнопка «Назад» закрывает карточку. */
  function openProductFromClick(id) {
    const p = findProduct(id);
    if (!p) return;
    history.pushState(null, "", location.pathname + location.search + `#item-${id}`);
    state.pushed = true;
    showProduct(p);
  }

  function requestCloseProduct() {
    if (state.pushed) {
      state.pushed = false;
      history.back(); // popstate вызовет syncFromLocation, и окно закроется
      return;
    }
    hideProduct();
    if (productIdFromHash()) history.replaceState(null, "", location.pathname + location.search);
  }

  if ($("productModal")) {
    $("closeProduct").onclick = requestCloseProduct;
    $("productModal").addEventListener("click", e => { if (e.target === $("productModal")) requestCloseProduct(); });
    $("pmBuy").addEventListener("click", () => {
      const p = findProduct(state.openId);
      if (p && !p.sold && !p.reserved) markOfferUsed();
    });
  }

  /* Приводит экран в соответствие с адресом: #item-… открывает товар. */
  function syncFromLocation() {
    const id = productIdFromHash();
    if (id) {
      if (state.openId !== id) {
        const p = findProduct(id);
        if (p) { state.pushed = false; showProduct(p); }
      }
    } else if (state.openId) {
      state.pushed = false;
      hideProduct();
    }
  }
  window.addEventListener("popstate", syncFromLocation);
  window.addEventListener("hashchange", syncFromLocation);

  if ($("pmShare")) $("pmShare").onclick = async () => {
    const p = findProduct(state.openId);
    if (!p) return;
    const url = productUrl(p.id);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${p.name} — WORN`, url });
      } else {
        await navigator.clipboard.writeText(url);
        flashText($("pmShare"), "ССЫЛКА СКОПИРОВАНА");
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      window.prompt("Скопируй ссылку", url);
    }
  };

  if ($("products")) loadProducts();
  else if (configured) fetchProducts().catch(() => {
    const el = $("heroStats");
    if (el) el.textContent = "каталог временно недоступен";
  });
})();
