/* WORN Studio. Избранное принадлежит браузеру, цены и наличие приходят из общего каталога. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const { currentOffer, esc } = window.WornUI;
  const heart = $("savedNav").querySelector("svg").outerHTML;
  const storageName = "worn-preview-carousel-favorites-v1";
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

  /* Витрина состоит из общего вида и двух деталей. Для каждой фотографии
     сохраняем её настоящий номер в карточке, независимо от порядка коллажа. */
  const cover = $("showcase");
  const pics = $("coverPics");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const frames = new Map();
  let selection = [];
  let slide = 0;
  let priceText, normalizeSize;
  let drag = null;
  let suppressClick = false;
  const ordinal = n => String(n).padStart(2, "0");
  const wrapped = step => (slide + step + selection.length) % selection.length;
  const translate = dx => "translate3d(" + dx + "px,0,0)";

  // Размеры берём из всего доступного ассортимента до отбора фотографий для карусели.
  function showSizes(available, normSize, sizeRank) {
    const sizes = [...new Set(available.map(p => normSize(p.size)).filter(Boolean))];
    sizes.sort((a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b, "ru"));
    $("sizeLinks").replaceChildren(...sizes.map(size => {
      const link = node("a", "", size);
      link.href = "catalog.html?size=" + encodeURIComponent(size) + "&avail=1";
      link.setAttribute("aria-label", "Показать размер " + size + " в наличии");
      return link;
    }));
    $("sizeJump").hidden = !sizes.length;
  }

  function setCover(items, { money, normSize, sizeRank }) {
    if (!cover) return;
    priceText = money;
    normalizeSize = normSize;
    const available = items.filter(p => !p.reserved && !p.sold);
    showSizes(available, normSize, sizeRank);
    const currentId = selection[slide]?.id;
    selection = available.filter(p => p.images?.[0] || p.thumbs?.[0]).slice(0, 6);
    slide = Math.max(0, selection.findIndex(p => p.id === currentId));
    frames.clear();
    drag = null;
    if (selection.length) paintCover();
    else fallbackCover();
  }

  function fallbackCover() {
    if (!cover) return;
    $("coverCount").hidden = $("coverSave").hidden = $("coverNav").hidden = true;
    const link = node("a"), meta = $("coverLink");
    const page = node("img", "cover-guide");
    const frame = node("div", "cover-frame");
    link.href = meta.href = "stories.html#s-01";
    delete meta.dataset.product;
    meta.removeAttribute("aria-haspopup");
    page.src = "stories/media/01/01.jpg";
    page.alt = "Журнал WORN. Размер без примерки";
    link.append(page);
    frame.append(link);
    pics.replaceChildren(frame);
    meta.replaceChildren(node("span", "cover-name", "Как выбрать размер без примерки ↗"));
    $("coverStatus").textContent = "";
  }

  // Маленький снимок из кэша остаётся видимым, пока загружается оригинал.
  function previewWhileLoading(image, url) {
    if (!url) return;
    image.style.backgroundImage = "url(" + JSON.stringify(url) + ")";
    image.addEventListener("load", () => { image.style.backgroundImage = ""; }, { once: true });
  }

  function photoOrder(p) {
    const count = p.images?.length || p.thumbs?.length || 0;
    if (count < 3) return count === 2 ? [0, 1] : [0];
    return [0, count - 1, count >= 5 ? 2 : 1];
  }

  let preloadTimer;
  function warmNearby() {
    clearTimeout(preloadTimer);
    const network = navigator.connection;
    if (network?.saveData || /2g/.test(network?.effectiveType || "")) return;
    preloadTimer = setTimeout(() => {
      if (selection.length < 2 || document.hidden) return;
      for (const step of new Set([wrapped(1), wrapped(-1)])) {
        const p = selection[step];
        if (frames.has(p.id)) continue;
        for (const i of photoOrder(p)) {
          if (!p.thumbs?.[i]) continue;
          const img = new Image();
          img.fetchPriority = "low";
          img.src = p.thumbs[i];
        }
      }
    }, 420);
  }

  function coverPhoto(p, index) {
    const link = node("a");
    link.href = "catalog.html#item-" + encodeURIComponent(p.id);
    link.dataset.product = p.id;
    link.dataset.photo = String(index);
    link.draggable = false;
    link.setAttribute("aria-haspopup", "dialog");
    const image = node("img", index === 0 ? "cover-main" : "cover-detail");
    const url = p.images?.[index] || p.thumbs[index];
    const small = p.thumbs?.[index];
    image.alt = p.name + ", фото " + (index + 1);
    image.width = 900;
    image.height = 1200;
    image.draggable = false;
    image.decoding = "async";
    image.fetchPriority = index === 0 && p === selection[slide] ? "high" : "auto";
    if (small && small !== url) {
      if (slide !== 0 || frames.size) previewWhileLoading(image, small);
      image.sizes = index === 0 ? "(min-width: 960px) min(29vw, 524px), min(64vw, 331px)" :
        "(min-width: 960px) min(15vw, 262px), min(32vw, 166px)";
      image.srcset = small + " 390w, " + url + " 900w";
    }
    image.addEventListener("error", () => {
      if (image.srcset) {
        const original = image.currentSrc === url;
        image.removeAttribute("srcset");
        image.src = original ? small : url;
        return;
      }
      const frame = link.parentElement;
      link.remove();
      if (frame && !frame.childElementCount && frame === frames.get(selection[slide]?.id)) {
        selection.splice(slide, 1);
        slide = 0;
        if (selection.length) paintCover();
        else fallbackCover();
      }
    });
    image.src = url;
    link.append(image);
    return link;
  }

  function frameFor(p) {
    if (frames.has(p.id)) return frames.get(p.id);
    const frame = node("div", "cover-frame");
    frame.append(...photoOrder(p).map(i => coverPhoto(p, i)));
    frames.set(p.id, frame);
    return frame;
  }

  function caption(p) {
    warmNearby();
    const meta = $("coverLink");
    meta.href = "catalog.html#item-" + encodeURIComponent(p.id);
    meta.dataset.product = p.id;
    meta.setAttribute("aria-haspopup", "dialog");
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
    $("coverStatus").textContent = [slide + 1 + " из " + selection.length, p.name, sub, priceText(offer.pay)].join(", ");
  }

  function paintCover() {
    const p = selection[slide];
    const frame = frameFor(p);
    frame.inert = false;
    frame.style.transform = "";
    pics.replaceChildren(frame);
    caption(p);
  }

  // Движутся только текущий и соседний кадры. Стрелки работают и во время анимации.
  function move(step, dx = 0) {
    if (selection.length < 2) return;
    const before = frameFor(selection[slide]);
    const focusPhoto = before.contains(document.activeElement);
    const width = pics.clientWidth;
    const direction = step || (dx < 0 ? 1 : -1);
    const after = frameFor(selection[wrapped(direction)]);
    if (!after.childElementCount) {
      selection.splice(wrapped(direction), 1);
      slide = Math.max(0, selection.findIndex(p => frames.get(p.id) === before));
      paintCover();
      return;
    }
    if (step) {
      slide = wrapped(step);
      caption(selection[slide]);
    }
    const current = step ? after : before;
    const outgoing = step ? before : after;
    for (const child of [...pics.children]) if (child !== current && child !== outgoing) child.remove();
    if (!pics.contains(after)) pics.append(after);
    outgoing.inert = true;
    current.inert = false;
    const animate = (frame, from, to) => {
      frame.getAnimations().forEach(animation => animation.cancel());
      frame.style.transform = to ? translate(to) : "";
      if (reduce.matches || from === to) {
        if (frame === outgoing) frame.remove();
        return;
      }
      const anim = frame.animate([{ transform: translate(from) }, { transform: translate(to) }],
        { duration: 305, easing: "cubic-bezier(.2,.8,.2,1)" });
      anim.onfinish = () => { if (frame.inert) frame.remove(); };
    };
    animate(before, dx, -step * width);
    animate(after, dx + direction * width, step ? 0 : direction * width);
    if (focusPhoto) current.firstElementChild.focus({ preventScroll: true });
  }

  if (cover) {
    $("coverNext").onclick = () => move(1);
    $("coverPrev").onclick = () => move(-1);
    document.addEventListener("keydown", event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || drag) return;
      if (!["ArrowLeft", "ArrowRight"].includes(event.key) || selection.length < 2) return;
      if (!cover.contains(event.target) && event.target !== document.body) return;
      if (document.querySelector("dialog[open], .modal:not(.hidden), #menuBtn[aria-expanded=true]")) return;
      const rect = pics.getBoundingClientRect();
      if (rect.bottom < 100 || rect.top >= innerHeight) return;
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    });
    // Вертикальные движения и увеличение двумя пальцами остаются браузеру.
    pics.addEventListener("pointerdown", event => {
      suppressClick = false;
      if (!event.isPrimary || event.button !== 0 || selection.length < 2) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0 };
    });
    pics.addEventListener("pointermove", event => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.next) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.15) { drag = null; return; }
        suppressClick = true;
        pics.setPointerCapture(event.pointerId);
        pics.classList.add("is-dragging");
      }
      const width = pics.clientWidth;
      drag.dx = Math.max(-width, Math.min(dx, width));
      const direction = dx < 0 ? 1 : -1;
      const current = frameFor(selection[slide]);
      const next = frameFor(selection[wrapped(direction)]);
      if (drag.next !== next) {
        for (const frame of [...pics.children]) {
          frame.getAnimations().forEach(animation => animation.cancel());
          if (frame !== current) frame.remove();
        }
        next.inert = true;
        pics.append(next);
        drag.next = next;
      }
      current.style.transform = translate(drag.dx);
      next.style.transform = translate(drag.dx + direction * width);
    });
    // Останавливаем инерцию только при горизонтальном перетаскивании.
    // Тогда сразу после свайпа браузер не пропустит нажатие на стрелку.
    pics.addEventListener("touchmove", event => {
      if (drag?.next && event.touches.length === 1 && event.cancelable) event.preventDefault();
    }, { passive: false });

    function settle(event) {
      // При касании ссылка сначала сама захватывает указатель. Передача его
      // всей карусели вызывает lostpointercapture у ссылки в середине свайпа.
      if (event.type === "lostpointercapture" && event.target !== pics) return;
      if (!drag || drag.id !== event.pointerId) return;
      const { dx, next } = drag;
      drag = null;
      pics.classList.remove("is-dragging");
      if (!next) return;
      const change = event.type === "pointerup" && Math.abs(dx) >= Math.min(42, pics.clientWidth * .14);
      move(change ? (dx < 0 ? 1 : -1) : 0, dx);
    }
    pics.addEventListener("pointerleave", () => { if (!drag?.next) drag = null; });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) pics.addEventListener(event, settle);
    pics.addEventListener("click", event => {
      if (suppressClick && event.detail) {
        event.preventDefault();
        event.stopPropagation();
      }
      suppressClick = false;
    }, true);
  }

  /* Основная фотография, миниатюры и кнопки используют одну позицию прокрутки. */
  function productGallery(product, start) {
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
      photo.loading = i === start ? "eager" : "lazy";
      photo.decoding = "async";
      photo.src = url;
      photo.alt = product.name + ", фото " + (i + 1);
      const thumb = product.thumbs?.[i];
      if (thumb && thumb !== url) {
        photo.dataset.thumb = thumb;
        previewWhileLoading(photo, thumb);
      }
      if (i === start) photo.fetchPriority = "high";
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
    gallery.scrollLeft = gallery.clientWidth * Math.min(start, imgs.length - 1);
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
