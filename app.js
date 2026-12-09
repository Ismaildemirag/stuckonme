window.addEventListener("error", (ev) => {
  try {
    toast("Hata: " + (ev.message || "Beklenmeyen durum"));
  } catch (_) {}
});

// STUCK ON ME - P2P & Bot Web Party Game
const state = {
  peer: null,
  myId: null,
  isHost: false,
  isBotMode: false,
  roomCode: null,
  connections: {},
  hostConn: null,

  players: [],
  deck: [],
  knockedSet: new Set(),
  turnIndex: 0,
  livesMode: false,
  activeQuestion: null,
  roundFinished: false,
  unreadChat: 0,
  chatOpen: false
};

const $ = (id) => document.getElementById(id);

function showScreen(screenId) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  $(screenId).classList.add("active");
}

function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  $("toast-container").appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function addChatLog(sender, text, isSystem = false) {
  const box = $("chat-messages");
  const div = document.createElement("div");
  div.className = "chat-msg" + (isSystem ? " system" : "");
  div.innerHTML = isSystem ? text : `<strong>${escapeHtml(sender)}:</strong> ${escapeHtml(text)}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;

  if (!state.chatOpen) {
    state.unreadChat++;
    $("unread-badge").textContent = state.unreadChat;
    $("unread-badge").classList.remove("hidden");
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

function updateCustomPreview() {
  const raw = $("custom-deck-input").value;
  const words = raw.split(/[\n,]+/).map((w) => w.trim()).filter(Boolean).slice(0, 24);
  const bar = $("custom-preview-bar");
  bar.innerHTML = "";
  words.forEach((w) => {
    const matched = matchCardVisual(w);
    const chip = document.createElement("span");
    chip.className = "preview-chip";
    chip.textContent = `${matched.emoji} ${matched.name}`;
    bar.appendChild(chip);
  });
}

let selectedAvatar = AVATARS[0];

function initLobby() {
  const savedName = localStorage.getItem("som_name") || "";
  $("player-name").value = savedName;

  const picker = $("avatar-picker");
  picker.innerHTML = "";
  AVATARS.forEach((av, idx) => {
    const btn = document.createElement("div");
    btn.className = "avatar-option" + (idx === 0 ? " selected" : "");
    btn.textContent = av;
    btn.onclick = () => {
      document.querySelectorAll(".avatar-option").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      selectedAvatar = av;
    };
    picker.appendChild(btn);
  });

  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get("room");
  if (roomParam) {
    $("room-code-input").value = roomParam.toUpperCase();
  }
}

function getPlayerProfile() {
  let name = $("player-name").value.trim();
  if (!name) name = "Oyuncu-" + Math.floor(100 + Math.random() * 900);
  localStorage.setItem("som_name", name);
  return { name, avatar: selectedAvatar };
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function createRoom() {
  if (typeof Peer === "undefined") {
    toast("PeerJS yüklenemedi. Bot modunu kullanabilirsin veya bağlantını kontrol et.");
    return;
  }

  const profile = getPlayerProfile();
  const code = generateRoomCode();
  state.isHost = true;
  state.isBotMode = false;
  state.roomCode = code;

  $("btn-create-room").disabled = true;
  $("btn-create-room").textContent = "Oda Kuruluyor...";

  const peer = new Peer("SOM-" + code);
  state.peer = peer;

  peer.on("open", (id) => {
    state.myId = id;
    state.players = [{
      id,
      name: profile.name,
      avatar: profile.avatar,
      isBot: false,
      card: null,
      score: 0,
      lives: 1,
      burst: false
    }];
    enterWaitingRoom();
    $("btn-create-room").disabled = false;
    $("btn-create-room").textContent = "🏠 Yeni Oda Kur (2–8 Kişi)";
  });

  peer.on("connection", (conn) => {
    conn.on("open", () => {
      state.connections[conn.peer] = conn;
    });

    conn.on("data", (data) => handleHostReceive(conn.peer, data));

    conn.on("close", () => {
      delete state.connections[conn.peer];
      const leftPlayer = state.players.find((p) => p.id === conn.peer);
      state.players = state.players.filter((p) => p.id !== conn.peer);
      if (leftPlayer) toast(`${leftPlayer.name} masadan ayrıldı.`);
      broadcastState();
      renderWaitingPlayers();
      renderGameTable();
    });
  });

  peer.on("error", (err) => {
    toast("Bağlantı hatası: " + (err && err.type ? err.type : "Bilinmeyen hata"));
    $("btn-create-room").disabled = false;
    $("btn-create-room").textContent = "🏠 Yeni Oda Kur (2–8 Kişi)";
  });
}

function joinRoom() {
  if (typeof Peer === "undefined") {
    toast("PeerJS yüklenemedi. Bot modunu kullanabilirsin veya bağlantını kontrol et.");
    return;
  }

  const code = $("room-code-input").value.trim().toUpperCase();
  if (code.length < 4) {
    toast("Lütfen geçerli bir oda kodu gir!");
    return;
  }

  const profile = getPlayerProfile();
  state.isHost = false;
  state.isBotMode = false;
  state.roomCode = code;

  $("btn-join-room").disabled = true;
  $("btn-join-room").textContent = "...";

  const peer = new Peer();
  state.peer = peer;

  peer.on("open", (id) => {
    state.myId = id;
    const conn = peer.connect("SOM-" + code, { reliable: true });
    state.hostConn = conn;

    conn.on("open", () => {
      conn.send({
        type: "JOIN",
        player: { id, name: profile.name, avatar: profile.avatar }
      });
      enterWaitingRoom();
      $("btn-join-room").disabled = false;
      $("btn-join-room").textContent = "Katıl";
    });

    conn.on("data", (data) => handleClientReceive(data));

    conn.on("close", () => {
      toast("Oda kurucusu bağlantıyı kapattı!");
      resetToLobby();
    });
  });

  peer.on("error", () => {
    toast("Oda bulunamadı! Kodu kontrol et.");
    $("btn-join-room").disabled = false;
    $("btn-join-room").textContent = "Katıl";
  });
}

function startBotPractice() {
  const profile = getPlayerProfile();
  state.isHost = true;
  state.isBotMode = true;
  state.myId = "local-player";
  state.roomCode = "BOT";

  state.players = [
    { id: "local-player", name: profile.name, avatar: profile.avatar, isBot: false, card: null, score: 0, lives: 1, burst: false },
    { id: "bot-1", name: "Keçe Tilki (Bot)", avatar: "🦊", isBot: true, card: null, score: 0, lives: 1, burst: false },
    { id: "bot-2", name: "Kukla Panda (Bot)", avatar: "🐼", isBot: true, card: null, score: 0, lives: 1, burst: false },
    { id: "bot-3", name: "Baykuş Bot", avatar: "🦉", isBot: true, card: null, score: 0, lives: 1, burst: false }
  ];

  enterWaitingRoom();
}

function enterWaitingRoom() {
  showScreen("waiting-screen");
  $("display-room-code").textContent = state.roomCode;

  $("pack-select").disabled = !state.isHost;
  $("lives-mode-toggle").disabled = !state.isHost;
  $("btn-add-bot-lobby").style.display = state.isHost ? "inline-flex" : "none";
  $("btn-start-game").style.display = state.isHost ? "inline-flex" : "none";
  $("waiting-status-text").textContent = state.isHost
    ? "Hazır olduğunda oyunu başlat!"
    : "Oda kurucusunun oyunu başlatması bekleniyor...";

  renderWaitingPlayers();
}

function renderWaitingPlayers() {
  $("player-count").textContent = state.players.length;
  const list = $("waiting-players-list");
  list.innerHTML = "";
  state.players.forEach((p, i) => {
    const div = document.createElement("div");
    div.className = "player-chip";
    div.innerHTML = `<span>${p.avatar}</span><span>${escapeHtml(p.name)} ${i === 0 ? "👑" : ""}</span>`;
    list.appendChild(div);
  });
}

function addBotToLobby() {
  if (!state.isHost || state.players.length >= 8) {
    toast("Masa maksimum 8 kişilik!");
    return;
  }
  const botNames = ["Pamuk Ayı", "Tırtıl Bot", "Kuklacı", "Mochi Kedi", "Zıpır Kurbağa", "Kaptan Aslan"];
  const idx = state.players.length;
  const av = AVATARS[(idx + 2) % AVATARS.length];
  state.players.push({
    id: "bot-" + Date.now() + "-" + idx,
    name: botNames[idx % botNames.length] + " (Bot)",
    avatar: av,
    isBot: true,
    card: null,
    score: 0,
    lives: 1,
    burst: false
  });
  renderWaitingPlayers();
  broadcastState();
}

function broadcast(payload) {
  Object.values(state.connections).forEach((conn) => {
    if (conn.open) conn.send(payload);
  });
}

function sendToHost(payload) {
  if (state.isHost) {
    handleHostReceive(state.myId, payload);
  } else if (state.hostConn && state.hostConn.open) {
    state.hostConn.send(payload);
  }
}

function broadcastState(extra = {}) {
  if (!state.isHost) return;
  broadcast({
    type: "SYNC_STATE",
    players: state.players,
    deck: state.deck,
    turnIndex: state.turnIndex,
    livesMode: state.livesMode,
    activeQuestion: state.activeQuestion,
    roundFinished: state.roundFinished,
    ...extra
  });
}

function handleHostReceive(senderId, data) {
  if (data.type === "JOIN") {
    if (state.players.length >= 8) return;
    if (!state.players.some((p) => p.id === data.player.id)) {
      state.players.push({
        id: data.player.id,
        name: data.player.name,
        avatar: data.player.avatar,
        isBot: false,
        card: null,
        score: 0,
        lives: 1,
        burst: false
      });
      toast(`${data.player.name} masaya katıldı!`);
      renderWaitingPlayers();
      broadcastState();
    }
  } else if (data.type === "ASK_QUESTION") {
    const asker = state.players.find((p) => p.id === senderId);
    if (!asker) return;
    state.activeQuestion = {
      askerId: senderId,
      askerName: asker.name,
      text: data.text,
      votes: {}
    };
    addChatLog("Sistem", `❓ <b>${escapeHtml(asker.name)}</b> sordu: "${escapeHtml(data.text)}"`, true);
    broadcastState({ chatSystem: `❓ <b>${escapeHtml(asker.name)}</b> sordu: "${escapeHtml(data.text)}"` });
    renderVoteBanner();

    processBotVotes(asker.card, data.text);
  } else if (data.type === "VOTE") {
    if (!state.activeQuestion) return;
    state.activeQuestion.votes[senderId] = data.vote;
    broadcastState();
    renderVoteBanner();
  } else if (data.type === "PASS_TURN") {
    state.activeQuestion = null;
    advanceTurn();
  } else if (data.type === "MAKE_GUESS") {
    handlePlayerGuess(senderId, data.cardName);
  } else if (data.type === "REQUEST_NEW_ROUND") {
    const requester = state.players.find((p) => p.id === senderId);
    if (requester) {
      toast(`${requester.name} yeni tur başlattı!`);
    }
    startNewRound();
  } else if (data.type === "CHAT") {
    const p = state.players.find((pl) => pl.id === senderId);
    if (p) {
      addChatLog(p.name, data.text, false);
      broadcast({ type: "CHAT_MSG", sender: p.name, text: data.text });
    }
  } else if (data.type === "PROP") {
    const p = state.players.find((pl) => pl.id === senderId);
    if (p) {
      const msg = `${p.avatar} <b>${escapeHtml(p.name)}</b> ${escapeHtml(data.prop)}`;
      toast(`${p.name} ${data.prop}`);
      addChatLog("Masa", msg, true);
      broadcast({ type: "PROP_EVENT", toastText: `${p.name} ${data.prop}`, logHtml: msg });
    }
  }
}

function handleClientReceive(data) {
  if (data.type === "SYNC_STATE") {
    state.players = data.players;
    state.deck = data.deck;
    state.turnIndex = data.turnIndex;
    state.livesMode = data.livesMode;
    state.activeQuestion = data.activeQuestion;
    state.roundFinished = Boolean(data.roundFinished);

    if (data.startGame) {
      state.knockedSet.clear();
      $("round-end-modal").classList.add("hidden");
      showScreen("game-screen");
    }

    if ($("waiting-screen").classList.contains("active")) {
      renderWaitingPlayers();
    } else if ($("game-screen").classList.contains("active")) {
      renderGameTable();
      renderWalnutBoard();
      renderVoteBanner();
    }

    if (data.chatSystem) addChatLog("Sistem", data.chatSystem, true);
    if (data.toast) toast(data.toast);
    if (data.roundEnd) showRoundEndModal(data.roundEnd);
  } else if (data.type === "CHAT_MSG") {
    addChatLog(data.sender, data.text, false);
  } else if (data.type === "PROP_EVENT") {
    toast(data.toastText);
    addChatLog("Masa", data.logHtml, true);
  }
}

function buildActiveDeck() {
  const packKey = $("pack-select").value;
  if (packKey === "custom") {
    const tokens = $("custom-deck-input").value
      .split(/[\n,]+/)
      .map((l) => l.trim())
      .filter(Boolean);

    const uniqueCustom = [];
    for (const w of tokens) {
      const matched = matchCardVisual(w);
      if (!uniqueCustom.some((c) => c.name.toLocaleLowerCase("tr") === matched.name.toLocaleLowerCase("tr"))) {
        uniqueCustom.push(matched);
      }
      if (uniqueCustom.length >= 24) break;
    }

    const filler = [...CARD_PACKS.mixed].sort(() => Math.random() - 0.5);
    let i = 0;
    while (uniqueCustom.length < 24 && i < filler.length) {
      if (!uniqueCustom.some((c) => c.name.toLocaleLowerCase("tr") === filler[i].name.toLocaleLowerCase("tr"))) {
        uniqueCustom.push(filler[i]);
      }
      i++;
    }
    return uniqueCustom.slice(0, 24).sort(() => Math.random() - 0.5);
  }

  const pool = [...(CARD_PACKS[packKey] || CARD_PACKS.mixed)];
  return pool.sort(() => Math.random() - 0.5).slice(0, 24);
}

function startNewRound() {
  if (!state.isHost) {
    sendToHost({ type: "REQUEST_NEW_ROUND" });
    toast("Yeni tur başlatılıyor...");
    return;
  }
  if (!Array.isArray(state.players) || state.players.length < 2) {
    toast("En az 2 oyuncu gerekli! Bot ekleyebilirsin.");
    return;
  }

  state.livesMode = $("lives-mode-toggle").checked;
  state.deck = buildActiveDeck();
  state.knockedSet.clear();
  state.activeQuestion = null;
  state.roundFinished = false;
  state.turnIndex = Math.floor(Math.random() * state.players.length);

  const shuffled = [...state.deck].sort(() => Math.random() - 0.5);
  state.players.forEach((p, idx) => {
    p.card = shuffled[idx % shuffled.length];
    p.lives = state.livesMode ? 2 : 1;
    p.burst = false;
  });

  $("round-end-modal").classList.add("hidden");
  showScreen("game-screen");
  renderGameTable();
  renderWalnutBoard();
  renderVoteBanner();

  const starter = state.players[state.turnIndex];
  const msg = `🎲 Yeni tur başladı! Tahta yenilendi, ilk sıra <b>${escapeHtml(starter.name)}</b> oyuncusunda.`;
  addChatLog("Sistem", msg, true);
  broadcastState({ startGame: true, chatSystem: msg, toast: "Yeni Tur Başladı!" });

  if (starter.isBot) {
    setTimeout(runBotTurn, 1400);
  }
}

function advanceTurn() {
  const alivePlayers = state.players.filter((p) => !p.burst);
  if (alivePlayers.length === 0) {
    endRound(null, "Herkes patladı! Kimse kartını bilemedi.");
    return;
  }

  let nextIdx = (state.turnIndex + 1) % state.players.length;
  let guard = 0;
  while (state.players[nextIdx].burst && guard < state.players.length) {
    nextIdx = (nextIdx + 1) % state.players.length;
    guard++;
  }

  state.turnIndex = nextIdx;
  const current = state.players[state.turnIndex];
  renderGameTable();
  renderVoteBanner();
  broadcastState({ toast: `Sıra: ${current.name}` });

  if (current.isBot) {
    setTimeout(runBotTurn, 1400);
  }
}

function handlePlayerGuess(playerId, guessedName) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.burst) return;

  state.activeQuestion = null;

  if (player.card && player.card.name === guessedName) {
    player.score += 100;
    state.roundFinished = true;
    const summary = {
      winnerName: player.name,
      winnerAvatar: player.avatar,
      cardName: player.card.name,
      cardEmoji: player.card.emoji,
      reason: `${player.name}, alnındaki "${player.card.emoji} ${player.card.name}" kartını doğru tahmin ederek turu kazandı!`
    };
    renderGameTable();
    showRoundEndModal(summary);
    broadcastState({ roundEnd: summary });
  } else {
    player.lives -= 1;
    if (player.lives <= 0) {
      player.burst = true;
      const msg = `💥 <b>${escapeHtml(player.name)}</b> "${escapeHtml(guessedName)}" diyerek yanlış tahmin yaptı ve PAMUKLARI SAÇARAK PATLADI!`;
      toast(`💥 ${player.name} patladı!`);
      addChatLog("Sistem", msg, true);
      broadcastState({ chatSystem: msg, toast: `💥 ${player.name} patladı!` });
    } else {
      const msg = `⚠️ <b>${escapeHtml(player.name)}</b> "${escapeHtml(guessedName)}" dedi ama yanlış! (1 canı kaldı)`;
      toast(`⚠️ ${player.name} yanlış tahmin yaptı! (1 can kaldı)`);
      addChatLog("Sistem", msg, true);
      broadcastState({ chatSystem: msg, toast: `${player.name} 1 can kaybetti!` });
    }

    const alive = state.players.filter((p) => !p.burst);
    if (alive.length === 0) {
      state.roundFinished = true;
      const summary = {
        winnerName: "Kimse",
        winnerAvatar: "💥",
        reason: "Masadaki tüm kuklalar yanlış tahmin yapıp patladı!"
      };
      renderGameTable();
      showRoundEndModal(summary);
      broadcastState({ roundEnd: summary });
    } else {
      advanceTurn();
    }
  }
}

function endRound(winner, reason) {
  state.roundFinished = true;
  const summary = {
    winnerName: winner ? winner.name : "Kimse",
    winnerAvatar: winner ? winner.avatar : "💥",
    reason
  };
  renderGameTable();
  showRoundEndModal(summary);
  broadcastState({ roundEnd: summary });
}

function processBotVotes(targetCard, questionText) {
  if (!targetCard) return;
  const q = questionText.toLowerCase();
  const tags = targetCard.tags || [];

  let answer = "BELKİ";
  if (q.includes("canlı") || q.includes("hayvan")) answer = tags.includes("canlı") ? "EVET" : "HAYIR";
  else if (q.includes("yemek") || q.includes("yiyecek") || q.includes("içecek") || q.includes("yenir"))
    answer = (tags.includes("yemek") || tags.includes("içecek") || tags.includes("meyve")) ? "EVET" : "HAYIR";
  else if (q.includes("insan") || q.includes("meslek")) answer = (tags.includes("insan") || tags.includes("meslek")) ? "EVET" : "HAYIR";
  else if (q.includes("uçar") || q.includes("uçabilir")) answer = tags.includes("uçar") ? "EVET" : "HAYIR";
  else if (q.includes("deniz") || q.includes("yüzer") || q.includes("su")) answer = (tags.includes("deniz") || tags.includes("yüzer")) ? "EVET" : "HAYIR";
  else if (q.includes("elektrik")) answer = tags.includes("elektrik") ? "EVET" : "HAYIR";
  else if (q.includes("evde")) answer = tags.includes("evde") ? "EVET" : "HAYIR";
  else if (q.includes("büyük")) answer = tags.includes("büyük") ? "EVET" : "HAYIR";
  else if (q.includes("dört ayak")) answer = tags.includes("dört ayak") ? "EVET" : "HAYIR";
  else if (q.includes("sıcak")) answer = tags.includes("sıcak") ? "EVET" : "HAYIR";
  else if (q.includes("soğuk")) answer = tags.includes("soğuk") ? "EVET" : "HAYIR";
  else answer = Math.random() > 0.5 ? "EVET" : "HAYIR";

  state.players.filter((p) => p.isBot).forEach((bot, idx) => {
    setTimeout(() => {
      if (state.activeQuestion) {
        state.activeQuestion.votes[bot.id] = answer;
        broadcastState();
        renderVoteBanner();
      }
    }, 600 + idx * 450);
  });
}

function runBotTurn() {
  if (state.roundFinished) return;
  const bot = state.players[state.turnIndex];
  if (!bot || !bot.isBot || bot.burst) return;

  if (Math.random() < 0.14 && bot.card) {
    handlePlayerGuess(bot.id, bot.card.name);
    return;
  }

  const q = QUICK_QUESTIONS[Math.floor(Math.random() * QUICK_QUESTIONS.length)];
  addChatLog("Sistem", `🤖 <b>${escapeHtml(bot.name)}</b> sordu: "${escapeHtml(q)}"`, true);
  broadcastState({ chatSystem: `🤖 <b>${escapeHtml(bot.name)}</b> sordu: "${escapeHtml(q)}"` });

  setTimeout(() => {
    if (!state.roundFinished && state.players[state.turnIndex]?.id === bot.id) {
      advanceTurn();
    }
  }, 1800);
}

function renderGameTable() {
  const current = state.players[state.turnIndex];
  const isMyTurn = current && current.id === state.myId;

  if (state.roundFinished) {
    $("turn-indicator").textContent = "🏁 Tur Bitti — Yeni Tur Bekleniyor";
  } else {
    $("turn-indicator").textContent = current
      ? (isMyTurn ? "⭐ SENİN SIRAN!" : `Sıra: ${current.name}`)
      : "Bekleniyor";
  }

  const me = state.players.find((p) => p.id === state.myId);
  if (me) {
    $("my-avatar-display").textContent = me.burst ? "💥" : me.avatar;
    if (state.roundFinished && me.card) {
      $("my-forehead-mask").textContent = `🃏 KARTIN: ${me.card.emoji} ${me.card.name}`;
    } else if (me.burst) {
      $("my-forehead-mask").textContent = `💥 PATLADIN! (Kartın: ${me.card ? me.card.emoji + " " + me.card.name : "?"})`;
    } else {
      $("my-forehead-mask").textContent = "❓ ALNINDAKİ KART GİZLİ";
    }
    $("my-meta-info").textContent = `Puan: ${me.score} • Can: ${"❤️".repeat(Math.max(0, me.lives)) || "💀"}`;
  }

  const row = $("opponents-row");
  row.innerHTML = "";
  state.players.forEach((p, idx) => {
    if (p.id === state.myId) return;
    const seat = document.createElement("div");
    seat.className = "opponent-seat" + (!state.roundFinished && idx === state.turnIndex ? " active-turn" : "") + (p.burst ? " burst" : "");
    seat.innerHTML = `
      <div class="forehead-card">
        <div class="forehead-emoji">${p.card ? p.card.emoji : "🃏"}</div>
        <div class="forehead-label">${p.card ? escapeHtml(p.card.name) : "?"}</div>
      </div>
      <div class="puppet-info">
        <span>${p.burst ? "💥" : p.avatar}</span>
        <span>${escapeHtml(p.name)}</span>
      </div>
    `;
    row.appendChild(seat);
  });

  const disabled = state.roundFinished || !isMyTurn || (me && me.burst);
  $("btn-open-question").disabled = disabled;
  $("btn-pass-turn").disabled = disabled;
  $("btn-open-guess").disabled = disabled;
}

function renderWalnutBoard() {
  const grid = $("walnut-board");
  grid.innerHTML = "";

  state.deck.forEach((card) => {
    const isKnocked = state.knockedSet.has(card.name);
    const el = document.createElement("div");
    el.className = "board-card" + (isKnocked ? " knocked" : "");
    el.innerHTML = `
      <div class="c-emoji">${card.emoji}</div>
      <div class="c-name">${escapeHtml(card.name)}</div>
    `;
    el.onclick = () => {
      if (state.knockedSet.has(card.name)) {
        state.knockedSet.delete(card.name);
      } else {
        state.knockedSet.add(card.name);
      }
      renderWalnutBoard();
    };
    grid.appendChild(el);
  });

  $("remaining-count").textContent = state.deck.length - state.knockedSet.size;
}

function renderVoteBanner() {
  const banner = $("vote-banner");
  const q = state.activeQuestion;
  if (!q || state.roundFinished) {
    banner.classList.add("hidden");
    return;
  }

  banner.classList.remove("hidden");
  $("vote-asker").textContent = q.askerName;
  $("vote-question").textContent = `"${q.text}"`;

  $("vote-buttons").style.display = q.askerId === state.myId ? "none" : "flex";

  const entries = Object.entries(q.votes).map(([pid, v]) => {
    const p = state.players.find((pl) => pl.id === pid);
    return `${p ? p.name : "Oyuncu"}: ${v}`;
  });
  $("vote-results").textContent = entries.length ? entries.join(" • ") : "Oylar bekleniyor...";
}

function showRoundEndModal(summary) {
  $("round-end-modal").classList.remove("hidden");
  $("result-emoji").textContent = summary.winnerAvatar || "👑";
  $("result-title").textContent = summary.winnerName !== "Kimse" ? `Kazanan: ${summary.winnerName}!` : "Tur Bitti!";
  $("result-desc").textContent = summary.reason;

  const list = $("round-reveal-list");
  list.innerHTML = "";
  state.players.forEach((p) => {
    const row = document.createElement("div");
    row.className = "reveal-row";
    row.innerHTML = `
      <span>${p.avatar} ${escapeHtml(p.name)} (${p.score}p)</span>
      <span>${p.card ? p.card.emoji + " " + escapeHtml(p.card.name) : "-"}</span>
    `;
    list.appendChild(row);
  });

  // Artık tüm oyuncular yeni tur başlatabilir
  $("btn-next-round").style.display = "inline-flex";
}

function resetToLobby() {
  if (state.peer) {
    state.peer.destroy();
    state.peer = null;
  }
  state.connections = {};
  state.hostConn = null;
  state.players = [];
  state.roundFinished = false;
  $("round-end-modal").classList.add("hidden");
  $("vote-banner").classList.add("hidden");
  showScreen("lobby-screen");
}

window.addEventListener("DOMContentLoaded", () => {
  initLobby();

  $("btn-create-room").onclick = createRoom;
  $("btn-join-room").onclick = joinRoom;
  $("btn-bot-mode").onclick = startBotPractice;
  $("btn-leave-waiting").onclick = resetToLobby;
  $("btn-quit-game").onclick = resetToLobby;

  $("btn-copy-code").onclick = () => {
    navigator.clipboard?.writeText(state.roomCode);
    toast("Oda kodu kopyalandı: " + state.roomCode);
  };

  $("btn-share-link").onclick = () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`;
    navigator.clipboard?.writeText(url);
    toast("Davet linki panoya kopyalandı!");
  };

  $("pack-select").onchange = (e) => {
    const isCustom = e.target.value === "custom";
    $("custom-deck-box").classList.toggle("hidden", !isCustom);
    if (isCustom) updateCustomPreview();
  };

  $("custom-deck-input").addEventListener("input", updateCustomPreview);

  $("btn-add-bot-lobby").onclick = addBotToLobby;
  $("btn-start-game").onclick = startNewRound;
  $("btn-next-round").onclick = startNewRound;

  // Tur sonu modalını kapatma ve odadan çıkma butonları
  $("btn-close-round-end").onclick = () => $("round-end-modal").classList.add("hidden");
  $("btn-round-dismiss").onclick = () => $("round-end-modal").classList.add("hidden");
  $("btn-round-leave").onclick = resetToLobby;

  $("btn-auto-eliminate").onclick = () => {
    let count = 0;
    state.players.forEach((p) => {
      if (p.id !== state.myId && p.card && !state.knockedSet.has(p.card.name)) {
        state.knockedSet.add(p.card.name);
        count++;
      }
    });
    renderWalnutBoard();
    toast(count > 0 ? `Masada görünen ${count} kart elendi!` : "Eklenecek yeni görünen kart yok.");
  };

  $("btn-reset-board").onclick = () => {
    state.knockedSet.clear();
    renderWalnutBoard();
    toast("Tüm kartlar ayağa kaldırıldı.");
  };

  const qqBox = $("quick-questions");
  QUICK_QUESTIONS.forEach((q) => {
    const chip = document.createElement("button");
    chip.className = "q-chip";
    chip.textContent = q;
    chip.onclick = () => { $("question-input").value = q; };
    qqBox.appendChild(chip);
  });

  $("btn-open-question").onclick = () => {
    $("question-input").value = "";
    $("question-modal").classList.remove("hidden");
  };
  $("btn-cancel-question").onclick = () => $("question-modal").classList.add("hidden");
  $("btn-send-question").onclick = () => {
    const text = $("question-input").value.trim();
    if (!text) return;
    $("question-modal").classList.add("hidden");
    sendToHost({ type: "ASK_QUESTION", text });
  };

  document.querySelectorAll(".btn-vote").forEach((btn) => {
    btn.onclick = () => {
      sendToHost({ type: "VOTE", vote: btn.dataset.vote });
      toast("Oyun gönderildi: " + btn.dataset.vote);
    };
  });

  $("btn-pass-turn").onclick = () => {
    sendToHost({ type: "PASS_TURN" });
  };

  $("btn-open-guess").onclick = () => {
    const grid = $("guess-grid");
    grid.innerHTML = "";
    state.deck.forEach((card) => {
      const btn = document.createElement("div");
      const knocked = state.knockedSet.has(card.name);
      btn.className = "guess-item" + (knocked ? " eliminated-hint" : "");
      btn.innerHTML = `<div>${card.emoji}</div><div>${escapeHtml(card.name)}</div>`;
      btn.onclick = () => {
        $("guess-modal").classList.add("hidden");
        sendToHost({ type: "MAKE_GUESS", cardName: card.name });
      };
      grid.appendChild(btn);
    });
    $("guess-modal").classList.remove("hidden");
  };
  $("btn-cancel-guess").onclick = () => $("guess-modal").classList.add("hidden");

  $("btn-table-props").onclick = () => $("props-modal").classList.remove("hidden");
  $("btn-close-props").onclick = () => $("props-modal").classList.add("hidden");
  document.querySelectorAll(".prop-btn").forEach((btn) => {
    btn.onclick = () => {
      $("props-modal").classList.add("hidden");
      sendToHost({ type: "PROP", prop: btn.dataset.prop });
    };
  });

  $("btn-chat-toggle").onclick = () => {
    state.chatOpen = true;
    state.unreadChat = 0;
    $("unread-badge").classList.add("hidden");
    $("chat-drawer").classList.remove("hidden");
  };
  $("btn-close-chat").onclick = () => {
    state.chatOpen = false;
    $("chat-drawer").classList.add("hidden");
  };
  $("btn-send-chat").onclick = () => {
    const text = $("chat-input").value.trim();
    if (!text) return;
    $("chat-input").value = "";
    sendToHost({ type: "CHAT", text });
  };
  $("chat-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("btn-send-chat").click();
  });
});
