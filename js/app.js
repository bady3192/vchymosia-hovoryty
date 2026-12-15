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
    renderSoundCards();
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
  document.querySelectorAll('.screen').forEach(screen => {
    screen.classList.remove('active');
  });
  const target = document.getElementById('screen-' + name);
  if (target) {
    target.classList.add('active');
  }
}

// ---------- Звук ----------
// Один спільний програвач: так звук працює й на iPhone.
const player = new Audio();
let playToken = 0; // номер поточного «озвучення», щоб нові дотики перебивали старі

function stopAllSounds() {
  playToken++;
  player.pause();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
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

// Озвучити слово: «корова — му-у», а потім справжній звук тварини
async function sayWord(word) {
  stopAllSounds();
  const myToken = playToken;
  const lang = getLang();
  const wordFile = 'audio/' + (word.audio && word.audio[lang]);
  const soundFile = 'sounds/' + word.sound;

  // 1) Слово: запис, якщо він є, або голос телефону
  if (existingFiles.has(wordFile)) {
    await playFile(wordFile);
  } else {
    const ono = word.onomatopoeia ? word.onomatopoeia[lang] : '';
    await speak(word.word[lang] + '. ' + ono, lang);
  }
  if (myToken !== playToken) return; // дитина вже натиснула іншу картку

  // 2) Справжній звук тварини, якщо файл є
  if (word.sound && existingFiles.has(soundFile)) {
    await playFile(soundFile);
  }
}

// Короткий приємний «поп» на дотик до кнопок меню (без файлу, через Web Audio)
let audioCtx = null;

function playPop() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.25);
  } catch (e) {
    // Якщо звук недоступний — нічого страшного
  }
}

// Перезапуск анімації на елементі
function animate(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

// ---------- Режим 1: Звуки навколо ----------
function renderSoundCards() {
  const grid = document.getElementById('sound-cards');
  const theme = getTheme();
  if (!grid || !theme) return;

  grid.innerHTML = '';
  theme.words.forEach(word => {
    const card = document.createElement('button');
    card.className = 'card';
    card.setAttribute('aria-label', word.word[getLang()] || word.id);

    // Якщо є картинка в img/ — показуємо її, а якщо ні — емодзі
    const img = document.createElement('img');
    img.src = 'img/' + word.image;
    img.alt = '';
    img.onerror = () => {
      const emoji = document.createElement('span');
      emoji.className = 'card-emoji';
      emoji.textContent = word.emoji;
      img.replaceWith(emoji);
    };
    card.appendChild(img);

    card.addEventListener('click', () => {
      animate(card, 'wiggle');
      sayWord(word);
    });
    grid.appendChild(card);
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
