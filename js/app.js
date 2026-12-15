// ===================================================
//  Вчимося говорити — головний файл додатку
// ===================================================

// ---------- Мова ----------
// Мова за замовчуванням — українська. Вибір зберігається на пристрої.
const DEFAULT_LANG = 'uk';

// Як називається кожна мова для голосу телефону
const VOICE_LANG = { uk: 'uk-UA', pl: 'pl-PL' };

function getLang() {
  return localStorage.getItem('lang') || DEFAULT_LANG;
}

function setLang(lang) {
  localStorage.setItem('lang', lang);
  document.documentElement.lang = lang;
  updateUiTexts();
}

// ---------- Налаштування батьків (зберігаються на пристрої) ----------
function getSetting(key, defaultValue) {
  const value = localStorage.getItem('opt-' + key);
  return value === null ? defaultValue : value === 'true';
}

function setSetting(key, value) {
  localStorage.setItem('opt-' + key, String(value));
}

// Підписи в батьківській зоні беремо з content.json → "ui"
function uiText(key) {
  if (!content || !content.ui || !content.ui[key]) return '';
  const lang = getLang();
  return content.ui[key][lang] || content.ui[key][DEFAULT_LANG] || '';
}

function updateUiTexts() {
  document.querySelectorAll('[data-ui]').forEach(el => {
    el.textContent = uiText(el.dataset.ui);
  });
}

// ---------- Контент (слова, теми, казки) ----------
// Усе лежить у data/content.json. Тут ми лише завантажуємо його.
let content = null;
let currentThemeId = localStorage.getItem('theme') || 'animals';

// Сюди запишемо, які аудіофайли справді є (щоб не грати те, чого ще немає)
const existingFiles = new Set();

async function loadContent() {
  try {
    const response = await fetch('data/content.json');
    content = await response.json();
    updateUiTexts();
    renderSoundCards();
    showRepeatWord();
    checkAudioFiles();
  } catch (error) {
    // Меню працює й без контенту, тому просто пишемо попередження
    console.warn('Не вдалося завантажити content.json:', error);
  }
}

function getTheme() {
  if (!content) return null;
  return content.themes.find(t => t.id === currentThemeId) || content.themes[0];
}

// Перевіряємо, які аудіофайли вже лежать у папках audio/ і sounds/
async function checkAudioFiles() {
  const paths = [];
  content.themes.forEach(theme => {
    theme.words.forEach(word => {
      if (word.sound) paths.push('sounds/' + word.sound);
      Object.values(word.audio || {}).forEach(p => paths.push('audio/' + p));
    });
  });
  content.themes.forEach(theme => {
    (theme.stories || []).forEach(story => {
      story.pages.forEach(page => {
        Object.values(page.audio || {}).forEach(p => paths.push('audio/' + p));
      });
    });
  });
  Object.values(content.phrases || {}).forEach(phrase => {
    Object.values(phrase.audio || {}).forEach(p => paths.push('audio/' + p));
  });
  await Promise.all(paths.map(async path => {
    try {
      const r = await fetch(path, { method: 'HEAD' });
      if (r.ok) existingFiles.add(path);
    } catch (e) { /* файлу немає — це нормально */ }
  }));
}

// ---------- Перемикання екранів ----------
function showScreen(name) {
  stopAllSounds();
  cancelRecording();
  document.getElementById('stars').innerHTML = ''; // зірочки не «перелітають» на інший екран
  document.querySelectorAll('.screen').forEach(screen => {
    screen.classList.remove('active');
  });
  const target = document.getElementById('screen-' + name);
  if (target) {
    target.classList.add('active');
  }
  // Коли заходимо в «Повтори за мною», персонаж одразу каже слово
  if (name === 'repeat') {
    setTimeout(promptRepeat, 400);
  }
  // Казка щоразу починається з першої сторінки
  if (name === 'story') {
    startStory();
  }
}

// ---------- Звук ----------
// Один спільний програвач: так звук працює й на iPhone.
const player = new Audio();
let playToken = 0;          // номер поточного «озвучення», щоб нові дотики перебивали старі
let effectSource = null;    // запис дитини, який зараз грає з ефектом

let audioCtx = null;
function getAudioCtx() {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function stopAllSounds() {
  playToken++;
  player.pause();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (effectSource) {
    try { effectSource.stop(); } catch (e) {}
    effectSource = null;
  }
}

// Програти файл. Повертає Promise, який завершується, коли звук скінчився.
function playFile(src) {
  return new Promise(resolve => {
    player.onended = () => resolve();
    player.onerror = () => resolve();
    player.src = src;
    player.play().catch(() => resolve());
  });
}

// Сказати текст голосом телефону (запасний варіант, поки немає записів)
function speak(text, lang) {
  return new Promise(resolve => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = VOICE_LANG[lang] || lang;
    const voice = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-').startsWith(lang));
    if (voice) u.voice = voice;
    u.rate = 0.8;   // трохи повільніше — дитині легше
    u.pitch = 1.2;  // трохи вище — звучить веселіше
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
    setTimeout(resolve, 6000); // запобіжник, якщо телефон «забуде» сказати, що закінчив
  });
}

// Програти запис, якщо файл є, а якщо ні — сказати текст голосом телефону
async function fileOrSpeak(file, text, lang) {
  if (file && existingFiles.has(file)) {
    await playFile(file);
  } else if (text) {
    await speak(text, lang);
  }
}

// Озвучити слово з картки: «корова — му-у», а потім справжній звук тварини
async function sayWord(word) {
  stopAllSounds();
  const myToken = playToken;
  const lang = getLang();
  const ono = word.onomatopoeia ? word.onomatopoeia[lang] : '';

  await fileOrSpeak('audio/' + word.audio[lang], ono ? word.word[lang] + '. ' + ono : word.word[lang], lang);
  if (myToken !== playToken) return; // дитина вже натиснула іншу картку

  if (word.sound && existingFiles.has('sounds/' + word.sound)) {
    await playFile('sounds/' + word.sound);
  }
}

// Сказати фразу персонажа з content.json (наприклад, «Молодець!»)
async function sayPhrase(key) {
  if (!content || !content.phrases || !content.phrases[key]) return;
  const lang = getLang();
  const phrase = content.phrases[key];
  await fileOrSpeak('audio/' + phrase.audio[lang], phrase.text[lang], lang);
}

// Короткий приємний «поп» на дотик до кнопок (без файлу, через Web Audio)
function playPop() {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (e) {
    // Якщо звук недоступний — нічого страшного
  }
}

// ---------- Дрібниці для анімації ----------
// Перезапуск анімації на елементі
function animate(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

// Картинка слова: файл з img/, а якщо його немає — емодзі
function makePicture(word) {
  const img = document.createElement('img');
  img.src = 'img/' + word.image;
  img.alt = '';
  img.onerror = () => {
    const emoji = document.createElement('span');
    emoji.className = 'card-emoji';
    emoji.textContent = word.emoji;
    img.replaceWith(emoji);
  };
  return img;
}

// Зірочки, що злітають угору, — похвала без слів
function burstStars() {
  const layer = document.getElementById('stars');
  const icons = ['⭐', '🌟', '💛', '✨', '🎈'];
  for (let i = 0; i < 12; i++) {
    const star = document.createElement('span');
    star.className = 'star';
    star.textContent = icons[Math.floor(Math.random() * icons.length)];
    star.style.left = (10 + Math.random() * 80) + 'vw';
    star.style.animationDelay = (Math.random() * 0.3) + 's';
    star.style.fontSize = (36 + Math.random() * 30) + 'px';
    layer.appendChild(star);
    setTimeout(() => star.remove(), 1800);
  }
}

// ---------- Режим 1: Звуки навколо ----------
function renderSoundCards() {
  const grid = document.getElementById('sound-cards');
  const theme = getTheme();
  if (!grid || !theme) return;

  // Перша кнопка меню показує картинку обраної теми (🐮, 🚗, 🍎…)
  document.querySelector('.btn-sounds .icon').textContent = theme.emoji;

  grid.innerHTML = '';
  theme.words.forEach(word => {
    const card = document.createElement('button');
    card.className = 'card';
    card.setAttribute('aria-label', word.word[getLang()] || word.id);
    card.appendChild(makePicture(word));

    card.addEventListener('click', () => {
      animate(card, 'wiggle');
      sayWord(word);
    });
    grid.appendChild(card);
  });
}

// ---------- Режим 2: Повтори за мною ----------
const MAX_RECORD_MS = 4000;  // запис сам зупиняється через 4 секунди
let repeatIndex = 0;
let recState = 'idle';       // idle — чекаємо, recording — пишемо, playing — граємо запис
let mediaRecorder = null;
let recTimer = null;
let discardRecording = false;

const heroBtn = document.getElementById('repeat-hero');
const wordBtn = document.getElementById('repeat-word');
const micBtn = document.getElementById('mic-btn');
const nextBtn = document.getElementById('next-btn');

function currentRepeatWord() {
  const theme = getTheme();
  if (!theme) return null;
  return theme.words[repeatIndex % theme.words.length];
}

function showRepeatWord() {
  const word = currentRepeatWord();
  if (!word) return;
  wordBtn.innerHTML = '';
  wordBtn.appendChild(makePicture(word));
}

// Персонаж каже слово й запрошує повторити
async function promptRepeat() {
  const word = currentRepeatWord();
  if (!word || recState !== 'idle') return;
  stopAllSounds();
  const myToken = playToken;
  const lang = getLang();
  animate(heroBtn, 'wiggle');
  animate(wordBtn, 'wiggle');
  await fileOrSpeak('audio/' + word.audio[lang], word.word[lang], lang);
  if (myToken !== playToken) return;
  micBtn.classList.add('invite'); // мікрофон м'яко «дихає», запрошуючи натиснути
}

heroBtn.addEventListener('click', promptRepeat);
wordBtn.addEventListener('click', promptRepeat);

nextBtn.addEventListener('click', () => {
  if (recState === 'recording') return;
  playPop();
  animate(nextBtn, 'bounce');
  repeatIndex++;
  showRepeatWord();
  setTimeout(promptRepeat, 300);
});

micBtn.addEventListener('click', () => {
  if (recState === 'recording') {
    stopRecording();
  } else if (recState === 'idle') {
    startRecording();
  }
});

async function startRecording() {
  stopAllSounds();
  getAudioCtx(); // «будимо» звук, поки триває дотик (потрібно для iPhone)
  micBtn.classList.remove('invite');

  // Якщо телефон не вміє записувати — просто хвалимо дитину
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    celebrate();
    return;
  }

  recState = 'recording';
  micBtn.classList.add('recording');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true }
    });
  } catch (e) {
    // Доступ до мікрофона не дали — дитина все одно отримує похвалу
    micBtn.classList.remove('recording');
    recState = 'idle';
    celebrate();
    return;
  }
  // Поки чекали дозволу, дитина могла піти з екрана
  if (recState !== 'recording') {
    stream.getTracks().forEach(t => t.stop());
    return;
  }

  const chunks = [];
  discardRecording = false;
  mediaRecorder = new MediaRecorder(stream);
  mediaRecorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  mediaRecorder.onstop = () => {
    stream.getTracks().forEach(t => t.stop()); // вимикаємо мікрофон
    micBtn.classList.remove('recording');
    if (discardRecording) {
      recState = 'idle';
      return;
    }
    const blob = new Blob(chunks, { type: mediaRecorder.mimeType });
    playRecording(blob);
  };
  mediaRecorder.start();
  recTimer = setTimeout(stopRecording, MAX_RECORD_MS);
}

function stopRecording() {
  clearTimeout(recTimer);
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    recState = 'playing';
    mediaRecorder.stop();
  } else if (recState === 'recording') {
    // Ще чекали дозволу на мікрофон
    recState = 'idle';
    micBtn.classList.remove('recording');
  }
}

// Вийшли з екрана посеред запису — запис просто викидаємо
function cancelRecording() {
  if (recState === 'recording') {
    discardRecording = true;
    stopRecording();
  }
}

// Програти голос дитини з веселим ефектом
async function playRecording(blob) {
  recState = 'playing';
  heroBtn.classList.add('listening');
  try {
    const ctx = getAudioCtx();
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    await playWithEffect(buffer);
  } catch (e) {
    // Не вдалося програти — не страшно, похвала все одно буде
  }
  heroBtn.classList.remove('listening');
  // Якщо за цей час пішли з екрана — без похвали в меню
  if (!document.getElementById('screen-repeat').classList.contains('active')) {
    recState = 'idle';
    return;
  }
  celebrate();
}

// Ефекти: «білочка» (вищий тон), «луна» або обидва разом — щоразу випадково
function playWithEffect(buffer) {
  return new Promise(resolve => {
    const ctx = getAudioCtx();
    const effects = ['high', 'echo', 'both'];
    const effect = effects[Math.floor(Math.random() * effects.length)];
    const useHigh = effect === 'high' || effect === 'both';
    const useEcho = effect === 'echo' || effect === 'both';

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (useHigh) source.playbackRate.value = 1.5; // вищий і швидший голос

    // Дитячий голос тихий — підсилюємо, а компресор не дає «хрипіти»
    const volume = ctx.createGain();
    volume.gain.value = 2.5;
    const compressor = ctx.createDynamicsCompressor();
    volume.connect(compressor).connect(ctx.destination);
    source.connect(volume);

    if (useEcho) {
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.28;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.45;
      source.connect(delay);
      delay.connect(feedback).connect(delay); // луна повторюється й затихає
      delay.connect(volume);
    }

    effectSource = source;
    const rate = useHigh ? 1.5 : 1;
    const totalMs = (buffer.duration / rate) * 1000 + (useEcho ? 1500 : 200);
    source.start();
    setTimeout(() => {
      volume.disconnect();
      resolve();
    }, totalMs);
  });
}

// Похвала: зірочки, персонаж підстрибує й каже «Молодець!»
async function celebrate() {
  recState = 'idle';
  burstStars();
  animate(heroBtn, 'bounce');
  await sayPhrase('great');
}

// ---------- Режим 3: Казка з паузами ----------
// Кожна сторінка: велика сцена + текст, який читає голос.
// Якщо на сторінці є пауза — з'являється тінь тварини. Дитина називає її,
// а дорослий торкається тіні: тварина «оживає» й називається вголос.
let storyPage = 0;
let storyFinished = false;

const sceneBtn = document.getElementById('story-scene');
const pauseBtn = document.getElementById('story-pause');
const storyNextBtn = document.getElementById('story-next');

// Казка поточної теми, а якщо в теми ще немає казки — перша наявна
function getStory() {
  const theme = getTheme();
  if (!theme) return null;
  if (theme.stories && theme.stories.length) return theme.stories[0];
  const withStory = content.themes.find(t => t.stories && t.stories.length);
  return withStory ? withStory.stories[0] : null;
}

// Шукаємо слово в усіх темах (казка може брати слова з будь-якої)
function findWord(id) {
  for (const theme of content.themes) {
    const word = theme.words.find(w => w.id === id);
    if (word) return word;
  }
  return null;
}

function startStory() {
  storyPage = 0;
  storyFinished = false;
  renderStoryPage();
}

function renderStoryPage() {
  const story = getStory();
  if (!story) return;
  const page = story.pages[storyPage];

  sceneBtn.textContent = page.scene;
  animate(sceneBtn, 'fade-in');
  updateStoryText();
  storyNextBtn.textContent = '➡️';
  storyNextBtn.classList.add('hide');
  pauseBtn.classList.add('hide');
  pauseBtn.classList.remove('revealed', 'invite');
  pauseBtn.innerHTML = '';

  if (page.pause) {
    const word = findWord(page.pause.word);
    pauseBtn.appendChild(makePicture(word));
    // «Хто це?» — показуємо тінь. «Як каже?» — тварину видно одразу.
    if (page.pause.say === 'onomatopoeia') pauseBtn.classList.add('revealed');
    pauseBtn.classList.remove('hide');
  }
  setTimeout(readStoryPage, 500);
}

// Текст сторінки для батьків — лише якщо його ввімкнули в батьківській зоні
function updateStoryText() {
  const story = getStory();
  const textEl = document.getElementById('story-text');
  if (!story) return;
  textEl.textContent = story.pages[storyPage].text[getLang()];
  textEl.hidden = !getSetting('storyText', false);
}

// Прочитати текст сторінки
async function readStoryPage() {
  const story = getStory();
  if (!story || storyFinished) return;
  const page = story.pages[storyPage];
  stopAllSounds();
  const myToken = playToken;
  const lang = getLang();
  await fileOrSpeak('audio/' + page.audio[lang], page.text[lang], lang);
  if (myToken !== playToken) return;

  if (page.pause) {
    pauseBtn.classList.add('invite');  // тінь «дихає» — чекаємо відповіді дитини
  } else {
    showStoryNext();
  }
}

function showStoryNext() {
  storyNextBtn.classList.remove('hide');
  animate(storyNextBtn, 'bounce');
}

sceneBtn.addEventListener('click', () => {
  animate(sceneBtn, 'wiggle');
  readStoryPage();
});

// Дотик до паузи: тварина з'являється й каже слово або звук
pauseBtn.addEventListener('click', async () => {
  const page = getStory().pages[storyPage];
  const word = findWord(page.pause.word);
  const lang = getLang();
  stopAllSounds();
  const myToken = playToken;

  pauseBtn.classList.remove('invite');
  pauseBtn.classList.add('revealed');
  animate(pauseBtn, 'wiggle');
  burstStars();

  if (page.pause.say === 'onomatopoeia') {
    await speak(word.onomatopoeia[lang], lang);
  } else {
    await fileOrSpeak('audio/' + word.audio[lang], word.word[lang], lang);
  }
  if (myToken !== playToken) return;
  if (word.sound && existingFiles.has('sounds/' + word.sound)) {
    await playFile('sounds/' + word.sound);
  }
  showStoryNext();
});

storyNextBtn.addEventListener('click', async () => {
  playPop();
  if (storyFinished) {        // кнопка «ще раз»
    startStory();
    return;
  }
  const story = getStory();
  if (storyPage < story.pages.length - 1) {
    storyPage++;
    renderStoryPage();
    return;
  }
  // Кінець казки: похвала й кнопка «ще раз»
  storyFinished = true;
  storyNextBtn.textContent = '🔁';
  animate(storyNextBtn, 'bounce');
  burstStars();
  setTimeout(burstStars, 600);
  stopAllSounds();
  await sayPhrase('great');
});

// ---------- Замок батьківської зони: утримувати 3 секунди ----------
const HOLD_MS = 3000;
const lockBtn = document.getElementById('parent-lock');
let holdTimer = null;

function startHold(event) {
  event.preventDefault();
  lockBtn.classList.add('holding');      // кнопка поволі заповнюється кольором
  holdTimer = setTimeout(() => {
    lockBtn.classList.remove('holding');
    openParentZone();
  }, HOLD_MS);
}

function cancelHold() {
  clearTimeout(holdTimer);
  lockBtn.classList.remove('holding');
}

lockBtn.addEventListener('pointerdown', startHold);
lockBtn.addEventListener('pointerup', cancelHold);
lockBtn.addEventListener('pointerleave', cancelHold);
lockBtn.addEventListener('pointercancel', cancelHold);
lockBtn.addEventListener('contextmenu', e => e.preventDefault()); // без меню при довгому дотику

// ---------- Батьківська зона ----------
function openParentZone() {
  renderParentZone();
  showScreen('parent');
}

function renderParentZone() {
  if (!content) return;
  updateUiTexts();

  // Мови — з content.json → "languages"
  const langList = document.getElementById('lang-list');
  langList.innerHTML = '';
  content.languages.forEach(language => {
    const btn = document.createElement('button');
    btn.className = 'choice' + (language.code === getLang() ? ' selected' : '');
    btn.textContent = language.flag + ' ' + language.name;
    btn.addEventListener('click', () => {
      setLang(language.code);
      renderSoundCards();
      showRepeatWord();
      renderParentZone();
    });
    langList.appendChild(btn);
  });

  // Теми — з content.json → "themes"
  const themeList = document.getElementById('theme-list');
  themeList.innerHTML = '';
  content.themes.forEach(theme => {
    const btn = document.createElement('button');
    btn.className = 'choice' + (theme.id === getTheme().id ? ' selected' : '');
    btn.textContent = theme.emoji + ' ' + (theme.title[getLang()] || theme.id);
    btn.addEventListener('click', () => {
      currentThemeId = theme.id;
      localStorage.setItem('theme', theme.id);
      repeatIndex = 0;
      renderSoundCards();
      showRepeatWord();
      renderParentZone();
    });
    themeList.appendChild(btn);
  });

  // Перемикачі
  const storyTextBox = document.getElementById('opt-story-text');
  storyTextBox.checked = getSetting('storyText', false);
  storyTextBox.onchange = () => setSetting('storyText', storyTextBox.checked);

  const reminderBox = document.getElementById('opt-reminder');
  reminderBox.checked = getSetting('reminder', true);
  reminderBox.onchange = () => {
    setSetting('reminder', reminderBox.checked);
    playedMs = 0;
  };

  updateInstallInfo();
}

// ---------- Встановлення на телефон ----------
let installPrompt = null;   // Android/Chrome дає «запрошення» встановити

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  updateInstallInfo();
});

window.addEventListener('appinstalled', () => {
  installPrompt = null;
  updateInstallInfo();
});

function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function updateInstallInfo() {
  const installBtn = document.getElementById('install-btn');
  document.getElementById('install-done').hidden = !isInstalled();
  installBtn.hidden = isInstalled() || !installPrompt;
  document.getElementById('install-ios').hidden = isInstalled() || !isIos();
  document.getElementById('offline-ready').hidden =
    !('serviceWorker' in navigator && navigator.serviceWorker.controller);
}

document.getElementById('install-btn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  updateInstallInfo();
});

// ---------- М'яке нагадування про перерву ----------
// Рахуємо лише час, коли додаток відкритий на екрані.
// Якщо додаток був закритий понад 5 хвилин — починаємо рахунок заново.
const REMINDER_MS = 10 * 60 * 1000;
const EXTRA_MS = 5 * 60 * 1000;
const RESET_AFTER_MS = 5 * 60 * 1000;
let playedMs = 0;
let reminderAt = REMINDER_MS;
let lastTick = Date.now();
let hiddenSince = null;

setInterval(() => {
  const now = Date.now();
  const delta = now - lastTick;
  lastTick = now;
  if (document.hidden) return;
  if (!getSetting('reminder', true)) return;
  if (document.getElementById('screen-parent').classList.contains('active')) return;

  playedMs += Math.min(delta, 15000);
  if (playedMs >= reminderAt) {
    showBreakReminder();
  }
}, 5000);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenSince = Date.now();
  } else {
    if (hiddenSince && Date.now() - hiddenSince > RESET_AFTER_MS) {
      playedMs = 0;
      reminderAt = REMINDER_MS;
    }
    hiddenSince = null;
    lastTick = Date.now();
  }
});

function showBreakReminder() {
  const overlay = document.getElementById('break-overlay');
  if (!overlay.hidden) return;
  stopAllSounds();
  cancelRecording();
  updateUiTexts();
  overlay.hidden = false;
}

// «Перерва»: повертаємось у меню, рахунок починається заново
document.getElementById('break-ok').addEventListener('click', () => {
  document.getElementById('break-overlay').hidden = true;
  playedMs = 0;
  reminderAt = REMINDER_MS;
  showScreen('menu');
});

// «Ще 5 хвилин»: наступне нагадування через 5 хвилин
document.getElementById('break-more').addEventListener('click', () => {
  document.getElementById('break-overlay').hidden = true;
  reminderAt = playedMs + EXTRA_MS;
});

// ---------- Робота без інтернету ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(error => {
      console.warn('Service worker не зареєструвався:', error);
    });
  });
}

// ---------- Обробка натискань на кнопки меню й «Додому» ----------
document.addEventListener('click', event => {
  const button = event.target.closest('[data-go]');
  if (!button) return;

  playPop();
  animate(button, 'bounce');

  // Невелика пауза, щоб дитина встигла побачити «підстрибування»
  setTimeout(() => showScreen(button.dataset.go), 250);
});

// Деякі телефони завантажують голоси не одразу — просимо їх заздалегідь
if ('speechSynthesis' in window) {
  speechSynthesis.getVoices();
  speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
}

// ---------- Старт ----------
setLang(getLang());
loadContent();
showScreen('menu');
