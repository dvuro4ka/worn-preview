/* Журнал WORN: выпуски для сайта. В соцсети они уходят по одному, подпись копируется из карточки. */
(() => {
  const $ = id => document.getElementById(id);
  const { esc } = window.WornUI;
  let stories = [];
  let topic = "all";
  let opened = null;
  let slide = 0;
  let previousFocus = null;

  // Названия уже есть на обложках. Для чтения с экрана сохраняем их в alt.
  // Текст и пути из stories.json экранируются перед вставкой в разметку.
  function card(story, eager) {
    return `<a class="story-card" href="stories.html#s-${esc(story.id)}" data-story="${esc(story.id)}">
      <img src="${esc(story.thumb)}" alt="${esc(story.category)}. ${esc(story.title)}" width="540" height="675" loading="${eager ? "eager" : "lazy"}" decoding="async"${eager ? ' fetchpriority="high"' : ""}>
    </a>`;
  }

  function topics() {
    const names = [];
    stories.forEach(story => { if (!names.includes(story.category)) names.push(story.category); });
    return names;
  }

  function visible() {
    return topic === "all" ? stories : stories.filter(story => story.category === topic);
  }

  function renderFilters() {
    const box = $("storyFilters");
    if (!box) return;
    const items = [["all", "Все"], ...topics().map(name => [name, name])];
    box.innerHTML = items.map(([value, label]) =>
      `<button class="chip${value === topic ? " active" : ""}" type="button" data-topic="${esc(value)}">${esc(label)}</button>`
    ).join("");
  }

  function renderGrid() {
    const grid = $("storyGrid");
    if (!grid) return;
    renderFilters();
    grid.innerHTML = visible().map((story, index) => card(story, index < 8)).join("");
  }

  function renderHome() {
    const track = $("storyTrack");
    if (!track) return;
    const n = stories.length;
    const n10 = n % 10;
    const n100 = n % 100;
    const word = n10 === 1 && n100 !== 11 ? "выпуск" : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? "выпуска" : "выпусков";
    track.innerHTML = stories.slice(0, 6).map(story => card(story, false)).join("") +
      `<a class="story-card story-card-more" href="stories.html"><strong>${n}</strong><span>${word}</span></a>`;
  }

  function paintDots() {
    const box = $("storyDots");
    if (!box || !opened) return;
    if (box.dataset.story !== opened.id) {
      box.dataset.story = opened.id;
      box.innerHTML = opened.slides.map((_, i) =>
        `<button type="button" data-dot="${i}" aria-label="Слайд ${i + 1}"></button>`
      ).join("");
    }
    [...box.children].forEach((button, i) => button.classList.toggle("is-on", i === slide));
  }

  function hideCaption() {
    $("storyModal")?.classList.remove("is-caption");
    $("storyDrawer").inert = true;
    $("toggleCaption")?.classList.remove("active");
    $("toggleCaption")?.setAttribute("aria-expanded", "false");
  }

  function show(story, index) {
    const changed = !opened || opened.id !== story.id;
    opened = story;
    slide = index;
    const modal = $("storyModal");
    if (!modal) {
      location.href = `stories.html#s-${story.id}`;
      return;
    }
    if (changed) {
      previousFocus = document.activeElement;
      hideCaption();
    }
    $("storyCat").textContent = story.category;
    $("storyTitle").textContent = story.title;
    $("storyCaption").textContent = story.caption;
    $("storyImg").src = story.slides[index];
    $("storyImg").alt = `${story.title}, слайд ${index + 1}`;
    $("storyCount").textContent = `${index + 1} / ${story.slides.length}`;
    $("storyPrev").disabled = index === 0;
    $("storyNext").disabled = index === story.slides.length - 1;
    paintDots();
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    if (changed) $("closeStory").focus({ preventScroll: true });
  }

  function close(fromHistory = false) {
    const modal = $("storyModal");
    if (!modal || modal.classList.contains("hidden")) return;
    modal.classList.add("hidden");
    document.body.style.overflow = "";
    opened = null;
    previousFocus?.focus({ preventScroll: true });
    previousFocus = null;
    if (fromHistory) return;
    if (history.state?.wornStory) history.back();
    else history.replaceState(null, "", location.pathname + location.search);
  }

  function move(dir) {
    if (!opened) return;
    const next = slide + dir;
    if (next < 0 || next >= opened.slides.length) return;
    show(opened, next);
  }

  function openFromHash() {
    const match = /^#s-(\d{2})$/.exec(location.hash);
    if (!match || !$("storyModal")) return close(true);
    const story = stories.find(item => item.id === match[1]);
    if (story && opened?.id !== story.id) show(story, 0);
  }
  window.addEventListener("hashchange", openFromHash);

  document.addEventListener("click", e => {
    const topicBtn = e.target.closest("[data-topic]");
    if (topicBtn && $("storyFilters")?.contains(topicBtn)) {
      topic = topicBtn.dataset.topic;
      renderGrid();
      return;
    }
    const dot = e.target.closest("[data-dot]");
    if (dot && opened && $("storyDots")?.contains(dot)) {
      show(opened, Number(dot.dataset.dot));
      return;
    }
    const storyLink = e.target.closest("[data-story]");
    if (storyLink && $("storyModal")) {
      e.preventDefault();
      const story = stories.find(item => item.id === storyLink.dataset.story);
      if (story) {
        history.pushState({ wornStory: true }, "", `#s-${story.id}`);
        show(story, 0);
      }
    }
  });

  if ($("closeStory")) $("closeStory").onclick = () => close();
  if ($("storyModal")) $("storyModal").addEventListener("click", e => { if (e.target === $("storyModal")) close(); });
  if ($("storyPrev")) $("storyPrev").onclick = () => move(-1);
  if ($("storyNext")) $("storyNext").onclick = () => move(1);
  if ($("toggleCaption")) {
    $("toggleCaption").onclick = () => {
      const open = !$("storyModal").classList.contains("is-caption");
      $("storyModal").classList.toggle("is-caption", open);
      $("storyDrawer").inert = !open;
      $("toggleCaption").classList.toggle("active", open);
      $("toggleCaption").setAttribute("aria-expanded", String(open));
    };
  }
  if ($("storyStage")) {
    let touchX = null;
    $("storyStage").addEventListener("touchstart", e => { touchX = e.changedTouches[0].clientX; }, { passive: true });
    $("storyStage").addEventListener("touchend", e => {
      if (touchX == null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 40) move(dx < 0 ? 1 : -1);
      touchX = null;
    });
  }
  if ($("storyModal")) {
    let wheelLock = 0;
    $("storyModal").addEventListener("wheel", e => {
      if ($("storyModal").classList.contains("hidden")) return;
      if (e.target.closest(".story-side")) return;
      e.preventDefault();
      const now = performance.now();
      if (now - wheelLock < 280) return;
      wheelLock = now;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta) move(delta > 0 ? 1 : -1);
    }, { passive: false });
  }
  if ($("copyStory")) {
    $("copyStory").onclick = async () => {
      if (!opened) return;
      try {
        await navigator.clipboard.writeText(opened.caption);
        $("copyStory").textContent = "Скопировано";
        setTimeout(() => { $("copyStory").textContent = "Скопировать подпись"; }, 1400);
      } catch { $("copyStory").textContent = "Не удалось скопировать"; }
    };
  }
  document.addEventListener("keydown", e => {
    if (!$("storyModal") || $("storyModal").classList.contains("hidden")) return;
    if (e.key === "Tab") {
      const first = $("closeStory"), last = $("toggleCaption");
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    if (e.key === "Escape") close();
    if (e.key === "ArrowRight") move(1);
    if (e.key === "ArrowLeft") move(-1);
  });

  fetch("stories.json")
    .then(response => response.json())
    .then(data => {
      stories = data;
      renderHome();
      renderGrid();
      openFromHash();
    })
    .catch(() => {
      const grid = $("storyGrid");
      if (grid) grid.innerHTML = '<p class="muted">Журнал сейчас не открывается. Обновите страницу.</p>';
    });
})();
