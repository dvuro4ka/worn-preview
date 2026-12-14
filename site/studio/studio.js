/* WORN Studio. Избранное принадлежит браузеру, цены и наличие приходят из общего каталога. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const { currentOffer, esc } = window.WornUI;
  const heart = $("savedNav").querySelector("svg").outerHTML;
  const storageName = "worn-favorites-v1";
  let storage = null;
  let noticeTimer;

  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      const area = window[name];
      area.setItem(storageName + "-test", "1");
      area.removeItem(storageName + "-test");
      storage = area;
      break;
    } catch { /* Хранилище отключено в браузере. */ }
  }

  function readFavorites() {
    try {
      const data = JSON.parse(storage?.getItem(storageName) || "[]");
      if (Array.isArray(data)) return new Set(data.filter(id => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id)));
    } catch { /* Например, пользователь вручную очистил значение. */ }
    return new Set();
  }
  let favorites = readFavorites();
  const isSaved = id => favorites.has(id);
  const actionLabel = (id, name) => (isSaved(id) ? "Убрать из избранного" : "В избранное") + (name ? " — " + name : "");

  function setSaveItem(button, product) {
    button.dataset.favorite = product.id;
    button.dataset.name = product.name || "";
    updateButton(button);
  }

  function updateButton(button) {
    const id = button.dataset.favorite;
    button.setAttribute("aria-pressed", String(isSaved(id)));
    button.setAttribute("aria-label", actionLabel(id, button.dataset.name));
    button.title = actionLabel(id);
  }

  // Кнопка вставляется рядом со ссылкой, не внутрь неё. Строки каталога проходят esc().
  function saveButton(product) {
    const name = product.name || "";
    return '<button type="button" class="save-btn" data-favorite="' + esc(product.id) +
      '" data-name="' + esc(name) + '" aria-pressed="' + isSaved(product.id) +
      '" aria-label="' + esc(actionLabel(product.id, name)) + '" title="' + actionLabel(product.id) + '">' + heart + '</button>';
  }

  function updateFavorites(notify = true) {
    const count = favorites.size;
    $("savedCount").hidden = !count;
    $("savedCount").textContent = String(count);
    $("savedNav").setAttribute("aria-label", count ? "Избранное, " + count : "Избранное");
    document.querySelectorAll("[data-favorite]").forEach(updateButton);
    if (notify) document.dispatchEvent(new Event("worn:favorites"));
  }

  function storeFavorites() {
    try { storage?.setItem(storageName, JSON.stringify([...favorites])); }
    catch { storage = null; }
  }

  function trimFavorites(products) {
    // Только после успешного чтения всего каталога. Проданные вещи остаются в подборке.
    const valid = new Set(products.map(product => product.id));
    const previous = favorites.size;
    favorites.forEach(id => { if (!valid.has(id)) favorites.delete(id); });
    if (favorites.size !== previous) {
      storeFavorites();
      updateFavorites(false);
    }
  }

  function reloadFavorites() {
    if (!storage) return;
    favorites = readFavorites();
    updateFavorites();
  }
  window.addEventListener("storage", event => {
    if (event.key === storageName || event.key === null) reloadFavorites();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) reloadFavorites(); });
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-favorite]");
    if (!button) return;
    const id = button.dataset.favorite;
    if (storage) favorites = readFavorites();
    if (isSaved(id)) favorites.delete(id);
    else favorites.add(id);
    storeFavorites();
    updateFavorites();
    const notice = $("saveNotice");
    notice.textContent = !storage && isSaved(id) ? "Сохранено до перезагрузки страницы" :
      isSaved(id) ? "Добавлено в избранное" : "Удалено из избранного";
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.textContent = ""; }, 1900);
  });
  updateFavorites(false);

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  const cover = $("showcase");
  let selection = [];
  let slide = 0;
  let priceText, normalizeSize;
  const ordinal = n => String(n).padStart(2, "0");

  function setCover(items, { money, normSize, sizeRank }) {
    if (!cover) return;
    priceText = money;
    normalizeSize = normSize;
    const available = items.filter(p => !p.reserved && !p.sold);
    const sizes = [...new Set(available.map(p => normSize(p.size)).filter(Boolean))];
    sizes.sort((a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b, "ru"));
    $("sizeJump").hidden = !sizes.length;
    $("sizeLinks").replaceChildren(...sizes.map(s => {
      const link = node("a", "", s);
      link.href = "catalog.html?size=" + encodeURIComponent(s) + "&avail=1";
      link.setAttribute("aria-label", "Показать размер " + s + " в наличии");
      return link;
    }));
    const currentId = selection[slide]?.id;
    selection = available.filter(p => p.images?.[0] || p.thumbs?.[0]).slice(0, 6);
    slide = Math.max(0, selection.findIndex(p => p.id === currentId));
    if (selection.length) paintCover();
    else fallbackCover();
  }

  function fallbackCover() {
    if (!cover) return;
    $("coverCount").hidden = $("coverSave").hidden = $("coverNav").hidden = true;
    const pics = $("coverPics"), meta = $("coverLink");
    pics.href = meta.href = "stories.html#s-01";
    pics.setAttribute("aria-label", "Открыть выпуск о выборе размера");
    const page = node("img", "cover-guide");
    page.src = "stories/media/01/01.jpg";
    page.alt = "Журнал WORN. Размер без примерки";
    pics.replaceChildren(page);
    meta.replaceChildren(node("span", "cover-name", "Как выбрать размер без примерки ↗"));
    cover.classList.add("is-guide");
  }

  function coverImage(p, n, main) {
    const image = node("img", main ? "cover-main" : "cover-detail");
    const url = p.images?.[n] || p.thumbs?.[n];
    const small = p.thumbs?.[n];
    image.alt = main ? p.name : "";
    image.width = 900;
    image.height = 1200;
    image.draggable = false;
    image.decoding = "async";
    image.fetchPriority = main ? "high" : "auto";
    if (small && small !== url) {
      image.sizes = main ? "(min-width: 900px) min(37vw, 58vh), min(64vw, 400px)" :
        "(min-width: 900px) min(19vw, 29vh), min(32vw, 200px)";
      image.srcset = small + " 390w, " + url + " 900w";
    }
    image.addEventListener("error", () => {
      if (image.srcset) {
        const original = image.currentSrc === url;
        image.removeAttribute("srcset");
        image.src = original ? small : url;
      } else if (main) {
        if (image.isConnected) fallbackCover();
      } else image.remove();
    });
    image.src = url;
    return image;
  }

  function paintCover() {
    const p = selection[slide];
    const pics = $("coverPics"), meta = $("coverLink");
    cover.classList.remove("is-guide");
    pics.href = meta.href = "catalog.html#item-" + encodeURIComponent(p.id);
    pics.setAttribute("aria-label", "Открыть " + p.name);
    const n = Math.max(p.images?.length || 0, p.thumbs?.length || 0);
    const indices = [0];
    if (n > 1) indices.push(n - 1);
    if (n > 2) indices.push(n >= 5 ? 2 : 1);
    pics.replaceChildren(...indices.map(i => coverImage(p, i, i === 0)));
    $("coverCount").textContent = ordinal(slide + 1) + " / " + ordinal(selection.length);
    $("coverCount").hidden = $("coverNav").hidden = selection.length < 2;
    $("coverSave").hidden = false;
    setSaveItem($("coverSave"), p);
    const info = node("span", "cover-product");
    info.append(node("strong", "cover-name", p.name));
    const sub = [normalizeSize(p.size), p.color, p.condition ? p.condition + "/10" : ""].filter(Boolean).join(" · ");
    info.append(node("span", "cover-sub", sub));
    const price = node("span", "cover-price");
    const offer = currentOffer(p.price);
    price.append(node("strong", "", priceText(offer.pay)));
    if (offer.percent) price.append(node("s", "price-old", priceText(p.price)));
    meta.replaceChildren(info, price);
  }

  function shift(step) {
    if (selection.length < 2) return;
    slide = (slide + step + selection.length) % selection.length;
    paintCover();
  }

  if (cover) {
    $("coverNext").onclick = () => shift(1);
    $("coverPrev").onclick = () => shift(-1);
    cover.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      shift(event.key === "ArrowRight" ? 1 : -1);
    });
    let origin = null;
    const photos = $("coverPics");
    photos.addEventListener("touchstart", event => {
      origin = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    photos.addEventListener("touchend", event => {
      if (!origin || !event.changedTouches.length) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - origin.clientX, dy = end.clientY - origin.clientY;
      origin = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (event.cancelable) event.preventDefault();
        shift(dx < 0 ? 1 : -1);
      }
    }, { passive: false });
    photos.addEventListener("touchcancel", () => { origin = null; }, { passive: true });
  }

  /* Основная фотография, миниатюры и кнопки используют одну позицию прокрутки. */
  function productGallery(product) {
    const gallery = $("productGallery"), dots = $("galleryDots");
    const imgs = product.images?.length ? product.images : product.thumbs || [];
    const back = $("photoPrev"), next = $("photoNext"), count = $("photoNumber");
    const scrollTo = index => {
      gallery.scrollTo({
        left: gallery.clientWidth * index,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
      });
    };
    const position = () => Math.min(imgs.length - 1, Math.max(0, Math.round(gallery.scrollLeft / (gallery.clientWidth || 1))));
    let last = -1;
    const sync = () => {
      const current = position();
      if (current === last) return;
      last = current;
      [...dots.children].forEach((el, i) => el.setAttribute("aria-current", String(i === current)));
      count.textContent = current + 1 + " / " + imgs.length;
      back.disabled = current === 0;
      next.disabled = current === imgs.length - 1;
    };
    back.onclick = () => scrollTo(position() - 1);
    next.onclick = () => scrollTo(position() + 1);
    gallery.onscroll = sync;
    gallery.scrollLeft = 0;
    gallery.replaceChildren();
    dots.replaceChildren();
    count.hidden = dots.hidden = next.hidden = back.hidden = imgs.length < 2;
    if (!imgs.length) {
      gallery.append(node("div", "gallery-empty", "Фото пока нет"));
      return;
    }
    imgs.forEach((url, i) => {
      const photo = node("img");
      photo.loading = i === 0 ? "eager" : "lazy";
      photo.decoding = "async";
      photo.src = url;
      photo.alt = product.name + ", фото " + (i + 1);
      const thumb = product.thumbs?.[i];
      if (thumb && thumb !== url) photo.dataset.thumb = thumb;
      gallery.append(photo);
      if (imgs.length > 1) {
        const button = node("button");
        button.type = "button";
        button.setAttribute("aria-label", "Показать фото " + (i + 1));
        const preview = node("img");
        preview.src = thumb || url;
        preview.alt = "";
        button.append(preview);
        button.onclick = () => scrollTo(i);
        dots.append(button);
      }
    });
    sync();
  }

  /* Сохраняем исходные замеры продавца и все оговорки к ним. */
  function measurements(product) {
    const block = $("pmMeasure");
    block.hidden = !product.measurements;
    if (block.hidden) return;
    const sizeGuide = node("a", "", "Как мерить");
    sizeGuide.href = "stories.html#s-01";
    sizeGuide.target = "_blank";
    sizeGuide.rel = "noopener";
    const raw = String(product.measurements).replace(/(ДС|ДР)\s*(\d+)/gi, "$1 $2").replace(/(\d)\(/g, "$1 (").replace(/(\d),?\s+(ДР)\s/gi, "$1 · $2 ");
    block.replaceChildren(node("span", "", "Замеры"), sizeGuide, node("strong", "", raw));
  }

  function enableFilters() {
    const narrow = matchMedia("(max-width: 899px)");
    const toggle = $("filterToggle");
    if (!toggle) return;
    const panel = $("filters");
    const show = open => {
      toggle.setAttribute("aria-expanded", String(open));
      panel.hidden = !open;
    };
    function resize() {
      show(!narrow.matches || location.hash === "#filters");
      toggle.hidden = !narrow.matches;
    }
    toggle.onclick = () => show(panel.hidden);
    narrow.addEventListener("change", resize);
    resize();
  }
  enableFilters();

  window.WornStudio = Object.freeze({
    isSaved, saveButton, setSaveItem, trimFavorites, setCover, fallbackCover, productGallery, measurements
  });
})();
