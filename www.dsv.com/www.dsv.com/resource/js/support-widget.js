(function () {
  "use strict";

  var dialog = document.getElementById("dialog-id-stage-chatbot");
  if (!dialog) return;

  // Skip chat widget entirely for crawlers / headless bots.
  var ua = String((navigator && navigator.userAgent) || "");
  if (
    !ua ||
    /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|embedly|pinterest|redditbot|slackbot|whatsapp|telegrambot|applebot|duckduckbot|baiduspider|yandex|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|chatgpt|claudebot|anthropic|ccbot|cohere|meta-externalagent|google-extended|amazonbot|headlesschrome|phantomjs|selenium|puppeteer|playwright/i.test(
      ua
    )
  ) {
    var fabHide = document.querySelector(".dsv-support-fab");
    if (fabHide) fabHide.style.display = "none";
    return;
  }

  var shell = dialog.querySelector(".dsv-support-chat");
  var messages = document.getElementById("dsv-chat-messages");
  var statusNote = document.getElementById("dsv-chat-status");
  var endedPanel = document.getElementById("dsv-chat-ended");
  var newChatBtn = document.getElementById("dsv-chat-new");
  var form = document.getElementById("dsv-chat-form");
  var input = document.getElementById("dsv-chat-input");
  var attachInput = document.getElementById("dsv-chat-attach");
  var attachPreview = document.getElementById("dsv-chat-attach-preview");
  var attachThumb = document.getElementById("dsv-chat-attach-thumb");
  var attachClear = document.getElementById("dsv-chat-attach-clear");
  var pendingImage = "";
  var nameInput = document.getElementById("dsv-chat-name");
  var chips = document.getElementById("dsv-chat-chips");
  var body = dialog.querySelector(".dsv-support-chat__body");
  var fab = document.querySelector(".dsv-support-fab");
  var unreadBadge = document.getElementById("dsv-chat-unread");
  var chatSubtitle = document.getElementById("dsv-chat-subtitle");

  var SESSION_KEY = "dsv-support-session-id";
  var activeThread = null;
  var renderedCount = -1;
  var lastSeenAgentCount = 0;
  var agentSoundReady = false;
  var notifyAudioCtx = null;
  var visitorGeo = null;
  var conversationEndedLocally = false;
  var endedSoundPlayed = false;
  var isBotTyping = false;
  var isAgentTyping = false;
  var agentTypingClearTimer = null;
  var replyTimer = null;
  var pollBusy = false;

  var LIVE_SUPPORT_REPLY =
    "Thanks — your message was sent to our live support desk. An agent will reply soon.";
  var AGENT_CONNECTED_REPLY = "An agent has been connected.";

  var answers = [
    { keys: ["track a shipment", "how do i track", "track"], text: "Enter your tracking, booking or consignment number in the Track form on this page, then tap Track. You’ll open a live status page with scans and ETA." },
    { keys: ["where do i enter", "enter my tracking", "tracking number"], text: "Use the “Track your shipment” box near the top of the homepage. Paste your ID and press Track." },
    { keys: ["what number", "which number", "booking", "consignment"], text: "You can use a tracking number, booking number or consignment number — whichever appears on your shipping documents or confirmation email." },
    { keys: ["delayed", "delay", "late"], text: "Delays often happen at hubs, customs or weather holds. Open your shipment details page to see the latest scan and any status notes. An agent can also follow up here." },
    { keys: ["delivery updates", "out for delivery", "updates"], text: "Status updates post when parcels are scanned at pickup, hubs and out-for-delivery. Refresh the details page anytime for the latest event." },
    { keys: ["proof of delivery", "pod", "delivered"], text: "When delivery completes, proof of delivery (POD) appears on the shipment details page so you can confirm arrival." },
    { keys: ["hello", "hi", "hey"], text: "Hi — ask about tracking, delays or delivery updates, or tap a suggested question above. A live agent can also reply here." }
  ];

  function apiUrl(id) {
    return "/api/support/" + encodeURIComponent(id);
  }

  async function apiGet(id) {
    var res = await fetch(apiUrl(id), { credentials: "same-origin", cache: "no-store" });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok) throw new Error((data && data.error) || "Support lookup failed");
    return data.chat || null;
  }

  async function apiPost(id, body) {
    var res = await fetch(apiUrl(id), {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok) throw new Error((data && data.error) || "Support update failed");
    return data.chat || null;
  }

  function sessionId(forceNew) {
    if (forceNew) {
      try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
    }
    var id = null;
    try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
    if (!id) {
      id = "web-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem(SESSION_KEY, id); } catch (e) {}
    }
    return id;
  }

  function visitorName() {
    var name = nameInput && nameInput.value.trim();
    return name || "Website Visitor";
  }

  function geoPayload() {
    if (!visitorGeo) return {};
    return {
      ip: visitorGeo.ip || "",
      city: visitorGeo.city || "",
      country: visitorGeo.country || "",
      countryCode: visitorGeo.countryCode || "",
      geoLabel: visitorGeo.label || ""
    };
  }

  function supportIsTyping() {
    return isBotTyping || isAgentTyping;
  }

  function appendTypingIndicator() {
    if (!messages) return;
    if (messages.querySelector(".dsv-support-chat__msg--typing")) return;
    var el = document.createElement("div");
    el.className = "dsv-support-chat__msg dsv-support-chat__msg--bot dsv-support-chat__msg--typing";
    el.setAttribute("aria-label", "Support is typing");
    el.innerHTML =
      '<span class="dsv-support-chat__typing-dot"></span>' +
      '<span class="dsv-support-chat__typing-dot"></span>' +
      '<span class="dsv-support-chat__typing-dot"></span>';
    messages.appendChild(el);
    if (body) body.scrollTop = body.scrollHeight;
  }

  function clearTypingIndicator() {
    if (!messages) return;
    var existing = messages.querySelector(".dsv-support-chat__msg--typing");
    if (existing) existing.remove();
  }

  function refreshTypingBubble() {
    if (supportIsTyping()) appendTypingIndicator();
    else clearTypingIndicator();
  }

  function setAgentTyping(on) {
    if (agentTypingClearTimer) {
      clearTimeout(agentTypingClearTimer);
      agentTypingClearTimer = null;
    }
    isAgentTyping = !!on;
    refreshTypingBubble();
    if (isAgentTyping) {
      agentTypingClearTimer = window.setTimeout(function () {
        isAgentTyping = false;
        refreshTypingBubble();
      }, 4000);
    }
  }

  function updateVisitorSubtitle(thread) {
    if (!chatSubtitle) return;
    if (conversationEndedLocally || (thread && thread.status === "ended")) {
      chatSubtitle.textContent = "Conversation ended · start a new chat anytime";
      return;
    }
    chatSubtitle.textContent = visitorGeo ? "Connected · live support" : "Instant answers, 24/7";
  }

  function countAgentMessages(list) {
    var n = 0;
    for (var i = 0; i < (list || []).length; i++) {
      if (list[i].from === "agent") n += 1;
    }
    return n;
  }

  function agentHasReplied(thread) {
    if (!thread) return false;
    return countAgentMessages(thread.messages || []) > 0;
  }

  function syncSuggestions(thread) {
    var live = agentHasReplied(thread);
    if (chips) chips.style.display = live ? "none" : "";
    var welcome = dialog.querySelector(".dsv-support-chat__welcome");
    if (welcome) welcome.style.display = live ? "none" : "";
  }

  function isLiveSupportAck(text) {
    return String(text || "").toLowerCase().indexOf("your message was sent to our live support desk") !== -1;
  }

  function updateUnreadBadge(count) {
    if (!unreadBadge) return;
    var n = Math.max(0, Number(count) || 0);
    if (n <= 0) {
      unreadBadge.textContent = "0";
      unreadBadge.classList.remove("is-on");
      unreadBadge.setAttribute("aria-hidden", "true");
      if (fab) fab.setAttribute("aria-label", "Open DSV Support chat");
      return;
    }
    unreadBadge.textContent = n > 9 ? "9+" : String(n);
    unreadBadge.classList.add("is-on");
    unreadBadge.setAttribute("aria-hidden", "false");
    if (fab) fab.setAttribute("aria-label", "Open DSV Support chat, " + n + " unread message" + (n === 1 ? "" : "s"));
  }

  function lockChatViewport(on) {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    if (!meta.getAttribute("data-base-viewport")) {
      meta.setAttribute(
        "data-base-viewport",
        meta.getAttribute("content") || "width=device-width, initial-scale=1, viewport-fit=cover"
      );
    }
    meta.setAttribute(
      "content",
      on
        ? "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"
        : meta.getAttribute("data-base-viewport")
    );
  }

  function bindNoZoom(el) {
    if (!el || el.getAttribute("data-nozoom") === "1") return;
    el.setAttribute("data-nozoom", "1");
    el.style.fontSize = "16px";
    el.addEventListener("touchstart", function () { lockChatViewport(true); }, { passive: true });
    el.addEventListener("focus", function () { lockChatViewport(true); });
    el.addEventListener("blur", function () {
      window.setTimeout(function () {
        var active = document.activeElement;
        if (active && (active.id === "dsv-chat-input" || active.id === "dsv-chat-name")) return;
        lockChatViewport(false);
      }, 80);
    });
  }

  function clearPendingImage() {
    pendingImage = "";
    if (attachPreview) attachPreview.hidden = true;
    if (attachThumb) attachThumb.removeAttribute("src");
    if (attachInput) attachInput.value = "";
  }

  function compressChatImage(file) {
    return new Promise(function (resolve, reject) {
      if (!file || String(file.type || "").indexOf("image/") !== 0) {
        reject(new Error("Choose an image file."));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("Could not read image.")); };
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var maxSide = 960;
          var scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx2d = canvas.getContext("2d");
          ctx2d.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL("image/jpeg", 0.72);
          if (dataUrl.length > 700000) dataUrl = canvas.toDataURL("image/jpeg", 0.58);
          if (dataUrl.length > 900000) {
            reject(new Error("Image is still too large."));
            return;
          }
          resolve(dataUrl);
        };
        img.onerror = function () { reject(new Error("Invalid image file.")); };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function unlockNotifyAudio() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!notifyAudioCtx) notifyAudioCtx = new Ctx();
      if (notifyAudioCtx.state === "suspended") notifyAudioCtx.resume();
    } catch (e) {}
  }

  function playNotifySound() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      unlockNotifyAudio();
      var ctx = notifyAudioCtx || new Ctx();
      notifyAudioCtx = ctx;
      if (ctx.state === "suspended") ctx.resume();
      function tone(freq, start, dur, vol) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.value = vol;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
        osc.stop(ctx.currentTime + start + dur + 0.02);
      }
      tone(880, 0, 0.12, 0.18);
      tone(1175, 0.14, 0.18, 0.16);
      tone(1480, 0.32, 0.22, 0.12);
    } catch (e) {}
  }

  function showChatStatus(text) {
    if (!statusNote) return;
    statusNote.hidden = false;
    statusNote.textContent = text || "";
    if (body) body.scrollTop = body.scrollHeight;
  }

  function hideLiveSupportStatus() {
    if (!statusNote) return;
    statusNote.hidden = true;
    statusNote.textContent = "";
  }

  function syncCenterStatus(thread) {
    if (!thread || thread.status === "ended") {
      hideLiveSupportStatus();
      return;
    }
    if (thread.agentConnected) {
      if (countAgentMessages(thread.messages || []) > 0) hideLiveSupportStatus();
      else showChatStatus(AGENT_CONNECTED_REPLY);
      return;
    }
    if (thread.awaitingAgent) {
      showChatStatus(LIVE_SUPPORT_REPLY);
      return;
    }
    hideLiveSupportStatus();
  }

  function setEndedUi(on) {
    conversationEndedLocally = !!on;
    if (shell) shell.classList.toggle("is-ended", !!on);
    if (endedPanel) {
      if (on) endedPanel.removeAttribute("hidden");
      else endedPanel.setAttribute("hidden", "");
    }
  }

  function safeChatImage(src) {
    src = String(src || "");
    return src.indexOf("data:image/") === 0 ? src : "";
  }

  function closeChatImageLightbox() {
    var existing = document.getElementById("dsv-chat-image-lightbox");
    if (!existing) {
      document.body.classList.remove("dsv-chat-lightbox-open");
      return;
    }
    try {
      if (typeof existing.close === "function" && existing.open) existing.close();
    } catch (e) {}
    existing.remove();
    document.body.classList.remove("dsv-chat-lightbox-open");
  }

  function openChatImageLightbox(src) {
    src = safeChatImage(src);
    if (!src) return;
    closeChatImageLightbox();
    // Use a native <dialog>.showModal() so it stacks above the open chat dialog
    // (body-level fixed overlays sit under the chat top-layer and look like a no-op).
    var modal = document.createElement("dialog");
    modal.id = "dsv-chat-image-lightbox";
    modal.className = "dsv-chat-image-lightbox";
    modal.setAttribute("aria-label", "Shared image");
    modal.innerHTML =
      '<div class="dsv-chat-image-lightbox__panel">' +
        '<button type="button" class="dsv-chat-image-lightbox__close" data-chat-image-close aria-label="Close">&times;</button>' +
        '<img src="' + src.replace(/"/g, "&quot;") + '" alt="Shared image">' +
      "</div>";
    document.body.appendChild(modal);
    document.body.classList.add("dsv-chat-lightbox-open");
    modal.addEventListener("click", function (event) {
      if (event.target === modal || event.target.closest("[data-chat-image-close]")) {
        closeChatImageLightbox();
      }
    });
    modal.addEventListener("cancel", function (event) {
      event.preventDefault();
      closeChatImageLightbox();
    });
    try {
      if (typeof modal.showModal === "function") modal.showModal();
      else modal.setAttribute("open", "");
    } catch (e) {
      modal.setAttribute("open", "");
    }
  }

  function renderMessageList(list) {
    if (!messages) return;
    messages.innerHTML = "";
    (list || []).forEach(function (m) {
      if (m.from === "bot" && isLiveSupportAck(m.text)) return;
      var el = document.createElement("div");
      var who = (m.from === "agent" || m.from === "bot" || m.from === "system") ? "bot" : "user";
      el.className = "dsv-support-chat__msg dsv-support-chat__msg--" + who;
      var imgSrc = safeChatImage(m && m.image);
      if (imgSrc) {
        var imgBtn = document.createElement("button");
        imgBtn.type = "button";
        imgBtn.className = "dsv-support-chat__msg-img-btn";
        imgBtn.setAttribute("aria-label", "Open shared image");
        imgBtn.addEventListener("click", function (event) {
          event.preventDefault();
          event.stopPropagation();
          openChatImageLightbox(imgSrc);
        });
        var img = document.createElement("img");
        img.className = "dsv-support-chat__msg-img";
        img.src = imgSrc;
        img.alt = "Shared image";
        imgBtn.appendChild(img);
        el.appendChild(imgBtn);
      }
      var text = String((m && m.text) || "");
      if (text && text !== "📷 Photo") {
        var label = document.createElement("div");
        label.className = "dsv-support-chat__msg-text";
        label.textContent = m.from === "agent" ? ("🕵️ Agent: " + text) : text;
        el.appendChild(label);
      } else if (!imgSrc) {
        el.textContent = m.from === "agent" ? ("🕵️ Agent: " + text) : text;
      } else if (m.from === "agent") {
        var agentTag = document.createElement("div");
        agentTag.className = "dsv-support-chat__msg-text";
        agentTag.textContent = "🕵️ Agent shared a photo";
        el.appendChild(agentTag);
      }
      messages.appendChild(el);
    });
    renderedCount = (list || []).length;
    if (body) body.scrollTop = body.scrollHeight;
  }

  function isChatOpen() {
    return !!(dialog.open || dialog.hasAttribute("open"));
  }

  function applyThread(thread, force) {
    activeThread = thread || null;
    if (!thread) {
      updateUnreadBadge(0);
      updateVisitorSubtitle(null);
      setEndedUi(false);
      return;
    }

    if (thread.status === "ended") {
      if (!endedSoundPlayed) {
        endedSoundPlayed = true;
        playNotifySound();
      }
      updateUnreadBadge(0);
      updateVisitorSubtitle(thread);
      hideLiveSupportStatus();
      setEndedUi(true);
      renderMessageList(thread.messages || []);
      setAgentTyping(false);
      return;
    }

    setEndedUi(false);
    updateVisitorSubtitle(thread);
    var list = thread.messages || [];
    var agentCount = countAgentMessages(list);
    if (!agentSoundReady) {
      lastSeenAgentCount = agentCount;
      agentSoundReady = true;
    } else if (agentCount > lastSeenAgentCount) {
      playNotifySound();
      hideLiveSupportStatus();
      setAgentTyping(false);
    }
    lastSeenAgentCount = agentCount;
    syncSuggestions(thread);

    if (thread.typing) setAgentTyping(true);
    else if (!isBotTyping) setAgentTyping(false);

    if (isChatOpen()) {
      if ((thread.unreadCustomer || thread.customerUnread || 0) > 0) {
        apiPost(thread.id, { action: "read" }).catch(function () {});
        thread.unreadCustomer = 0;
        thread.customerUnread = 0;
      }
      updateUnreadBadge(0);
    } else {
      updateUnreadBadge(thread.unreadCustomer || thread.customerUnread || 0);
    }

    syncCenterStatus(thread);
    // Typing-only polls must not wipe the transcript.
    if (!force && list.length === renderedCount) {
      refreshTypingBubble();
      return;
    }
    // Never replace a longer local transcript with a shorter poll (race protection).
    if (!force && list.length < renderedCount) {
      refreshTypingBubble();
      return;
    }
    renderMessageList(list);
    syncCenterStatus(thread);
    refreshTypingBubble();
  }

  async function refreshFromServer(force) {
    var id = null;
    try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
    if (!id) return;
    if (pollBusy) return;
    pollBusy = true;
    try {
      var chat = await apiGet(id);
      applyThread(chat, !!force);
    } catch (e) {
      /* keep last known */
    } finally {
      pollBusy = false;
    }
  }

  async function detectVisitorGeo() {
    try {
      var res = await fetch("/api/client-info", { credentials: "same-origin", cache: "no-store" });
      var data = await res.json();
      if (!data || !data.ok) return null;
      visitorGeo = {
        ip: data.ip || "",
        city: data.city || "",
        country: data.country || "",
        countryCode: data.countryCode || "",
        label: data.label || ""
      };
      updateVisitorSubtitle(activeThread);
      var id = null;
      try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
      if (id) {
        await apiPost(
          id,
          Object.assign(
            { action: "meta", name: visitorName(), lastSeenAt: Date.now(), browsing: true },
            geoPayload()
          )
        );
      }
      return visitorGeo;
    } catch (e) {
      return null;
    }
  }

  function faqReplyFor(text) {
    var q = (text || "").toLowerCase();
    for (var i = 0; i < answers.length; i++) {
      for (var k = 0; k < answers[i].keys.length; k++) {
        if (q.indexOf(answers[i].keys[k]) !== -1) return answers[i].text;
      }
    }
    return null;
  }

  async function startNewConversation() {
    sessionId(true);
    conversationEndedLocally = false;
    endedSoundPlayed = false;
    lastSeenAgentCount = 0;
    agentSoundReady = false;
    renderedCount = -1;
    activeThread = null;
    setEndedUi(false);
    hideLiveSupportStatus();
    syncSuggestions(null);
    if (messages) messages.innerHTML = "";
    updateUnreadBadge(0);
    updateVisitorSubtitle(null);
    await registerPresence(false);
    if (input) {
      try { input.focus(); } catch (e) {}
    }
  }

  function openChat() {
    unlockNotifyAudio();
    // Register only when the visitor opens chat — not on every page hit.
    registerPresence(false).then(function () {
      refreshFromServer(true);
    });
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeChat() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }

  async function ask(text, options) {
    options = options || {};
    if (options === false) options = { autoReply: false };
    else if (options === true) options = { faq: true };

    var cleaned = (text || "").trim();
    var image = options.image && String(options.image).indexOf("data:image/") === 0 ? options.image : "";
    if (!cleaned && !image) return;
    if (image) options.faq = false;
    if (activeThread && activeThread.status === "ended") {
      setEndedUi(true);
      return;
    }

    conversationEndedLocally = false;
    var id = sessionId();
    var payload = Object.assign(
      {
        action: "message",
        from: "customer",
        text: cleaned,
        image: image || undefined,
        name: visitorName(),
        awaitingAgent: !options.faq
      },
      geoPayload()
    );

    try {
      var chat = await apiPost(id, payload);
      applyThread(chat, true);
    } catch (e) {
      showChatStatus("Could not reach support. Check your connection and try again.");
      return;
    }

    if (options.autoReply === false) return;
    // Suggested answers are only for a new chat, before a live agent has replied.
    if (options.faq && agentHasReplied(activeThread)) return;

    if (!options.faq) {
      if (replyTimer) {
        clearTimeout(replyTimer);
        replyTimer = null;
      }
      isBotTyping = false;
      refreshTypingBubble();
      showChatStatus(LIVE_SUPPORT_REPLY);
      return;
    }

    var auto = faqReplyFor(cleaned);
    if (!auto) {
      try {
        var escalated = await apiPost(id, Object.assign({ action: "meta", awaitingAgent: true, name: visitorName() }, geoPayload()));
        applyThread(escalated, true);
      } catch (e) {}
      showChatStatus(LIVE_SUPPORT_REPLY);
      return;
    }

    hideLiveSupportStatus();
    if (replyTimer) clearTimeout(replyTimer);
    isBotTyping = true;
    appendTypingIndicator();
    var delay = 320 + Math.min(700, Math.round(auto.length * 10));
    replyTimer = window.setTimeout(async function () {
      isBotTyping = false;
      refreshTypingBubble();
      try {
        var withBot = await apiPost(id, {
          action: "message",
          from: "bot",
          text: auto,
          name: visitorName(),
          awaitingAgent: false
        });
        applyThread(withBot, true);
      } catch (e) {}
      replyTimer = null;
    }, delay);
  }

  document.querySelectorAll(".js-dsv-chat-open, .stage-chatbot__btn[data-dialog-id='dialog-id-stage-chatbot']").forEach(function (btn) {
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      unlockNotifyAudio();
      openChat();
    }, true);
  });

  document.querySelectorAll(".js-dsv-chat-close").forEach(function (btn) {
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      closeChat();
    });
  });

  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) closeChat();
  });

  if (chips) {
    chips.addEventListener("click", function (event) {
      var chip = event.target.closest("[data-q]");
      if (!chip) return;
      if (agentHasReplied(activeThread)) return;
      ask(chip.getAttribute("data-q"), { faq: true });
    });
  }

  if (attachInput) {
    attachInput.addEventListener("change", function () {
      var file = attachInput.files && attachInput.files[0];
      if (!file) return;
      compressChatImage(file).then(function (dataUrl) {
        pendingImage = dataUrl;
        if (attachThumb) attachThumb.src = dataUrl;
        if (attachPreview) attachPreview.hidden = false;
      }).catch(function (err) {
        clearPendingImage();
        showChatStatus((err && err.message) || "Could not attach that image.");
      });
    });
  }
  if (attachClear) {
    attachClear.addEventListener("click", function () {
      clearPendingImage();
    });
  }

  if (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var value = input ? input.value : "";
      var image = pendingImage || "";
      if (!String(value || "").trim() && !image) return;
      if (input) input.value = "";
      clearPendingImage();
      ask(value, { faq: false, autoReply: false, image: image });
    });
  }

  bindNoZoom(input);
  bindNoZoom(nameInput);

  if (nameInput) {
    nameInput.addEventListener("change", function () {
      var id = null;
      try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
      if (!id) return;
      apiPost(id, Object.assign({ action: "meta", name: visitorName() }, geoPayload())).then(function (chat) {
        applyThread(chat, false);
      }).catch(function () {});
    });
  }

  if (newChatBtn) {
    newChatBtn.addEventListener("click", function () {
      startNewConversation();
    });
  }

  async function registerPresence(forceNew) {
    if (forceNew) sessionId(true);
    else sessionId(false);
    var id = sessionId(false);
    if (!id) return null;
    try {
      if (!visitorGeo) await detectVisitorGeo();
      var chat = await apiPost(
        id,
        Object.assign(
          {
            action: "meta",
            name: visitorName(),
            lastSeenAt: Date.now(),
            browsing: true
          },
          geoPayload()
        )
      );
      applyThread(chat, false);
      return chat;
    } catch (e) {
      return null;
    }
  }

  function pulsePresence() {
    var id = null;
    try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
    if (!id || conversationEndedLocally) return;
    apiPost(
      id,
      Object.assign(
        {
          action: "meta",
          name: visitorName(),
          lastSeenAt: Date.now(),
          browsing: true
        },
        geoPayload()
      )
    ).catch(function () {});
  }

  (function restore() {
    updateUnreadBadge(0);
    updateVisitorSubtitle(null);
    setEndedUi(false);
    // Returning visitors only: restore an existing chat for unread badges.
    // Do NOT create a new "Website Visitor" row on every silent page view —
    // that flooded the admin inbox with empty waiting chats.
    var id = null;
    try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
    if (!id) return;
    apiGet(id)
      .then(function (chat) {
        if (!chat) {
          try { localStorage.removeItem(SESSION_KEY); } catch (e2) {}
          return;
        }
        applyThread(chat, false);
        pulsePresence();
      })
      .catch(function () {});
  })();

  window.setInterval(function () {
    var id = null;
    try { id = localStorage.getItem(SESSION_KEY); } catch (e) {}
    if (!id && !conversationEndedLocally) return;
    refreshFromServer(false);
  }, 2000);

  window.setInterval(pulsePresence, 15000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") pulsePresence();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeChatImageLightbox();
  });
})();
