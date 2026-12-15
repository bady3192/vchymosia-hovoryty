// ===================================================
//  Вчимося говорити — головний файл додатку
// ===================================================

// ---------- Мова ----------
// Мова за замовчуванням — українська. Вибір зберігається на пристрої.
const DEFAULT_LANG = 'uk';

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

async function loadContent() {
  try {
    const response = await fetch('data/content.json');
    content = await response.json();
    console.log('Контент завантажено:', content.themes.map(t => t.id));
  } catch (error) {
    // Меню працює й без контенту, тому просто пишемо попередження
    console.warn('Не вдалося завантажити content.json:', error);
  }
}

// ---------- Перемикання екранів ----------
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(screen => {
    screen.classList.remove('active');
  });
  const target = document.getElementById('screen-' + name);
  if (target) {
    target.classList.add('active');
  }
}

// ---------- Короткий приємний звук на кожен дотик ----------
// Робимо його самі через Web Audio, тож окремий файл не потрібен.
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

// ---------- Обробка натискань ----------
// Будь-яка кнопка з атрибутом data-go веде на потрібний екран.
document.addEventListener('click', event => {
  const button = event.target.closest('[data-go]');
  if (!button) return;

  playPop();
  button.classList.remove('bounce');
  void button.offsetWidth;            // перезапуск анімації
  button.classList.add('bounce');

  // Невелика пауза, щоб дитина встигла побачити «підстрибування»
  setTimeout(() => showScreen(button.dataset.go), 250);
});

// ---------- Старт ----------
setLang(getLang());
loadContent();
showScreen('menu');
