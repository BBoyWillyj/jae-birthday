'use strict';

/* ==========================================================
   State and helpers
   ========================================================== */
const state = {
  slide: 1,
  transitioning: false,
  envelopeOpened: false,
  lightsOff: false,
  videoFinished: false,
  cakeCut: false,
  wishMade: false,
  musicPlaying: false,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const slides = $$('.slide');
const video = $('#video');
const music = $('#music');

/* ==========================================================
   Missing-asset handling
   ========================================================== */
function watchImage(img, onLoad, onFail) {
  const done = () => {
    if (img.naturalWidth) { img.classList.add('loaded'); onLoad?.(img); }
    else { img.classList.add('missing'); onFail?.(img); }
  };
  if (img.complete) done();
  else {
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
  }
}

function setUpImages() {
  $$('.hero img').forEach((img) => watchImage(img, null, () => img.parentElement.classList.add('no-art')));
  watchImage($('.env-art'), () => $('#envelope').classList.add('has-art'));
  watchImage($('#cakeCutArt'), () => $('#cutZone').classList.add('has-cut-art'));
}

/* Fill every cake slot with cake.png, or the built-in SVG cake if it is missing */
function setUpCakes() {
  const template = $('#cakeTemplate');
  $$('.cake-half, .cake-whole').forEach((slot) => {
    const svg = template.content.firstElementChild.cloneNode(true);
    slot.append(svg);
    const img = new Image();
    img.alt = '';
    img.className = 'asset';
    img.src = 'assets/images/cake.png';
    slot.append(img);
    watchImage(img, () => svg.remove());
  });
}

/* ==========================================================
   Audio
   ========================================================== */
const MUSIC_VOLUME = 0.45;
const DUCKED_VOLUME = 0.08;
music.volume = MUSIC_VOLUME;
// iPhone and iPad ignore volume changes made by a web page
const volumeIsAdjustable = Math.abs(music.volume - MUSIC_VOLUME) < 0.01;
let musicWanted = false; // the recipient's own choice
let musicDucked = false;

function playSafely(media) {
  const attempt = media.play();
  return attempt ? attempt.then(() => true, () => false) : Promise.resolve(true);
}

function playSound(id, volume = 0.6) {
  const sound = $(id);
  if (sound.error) return;
  sound.muted = false;
  sound.volume = volume;
  sound.currentTime = 0;
  playSafely(sound);
}

/* Unlock a sound during a tap so it can be played later (mobile Safari) */
function primeSound(id) {
  const sound = $(id);
  sound.muted = true;
  playSafely(sound).then((ok) => {
    if (ok && sound.muted) { sound.pause(); sound.currentTime = 0; }
  });
}

function renderMusicButton() {
  const button = $('#musicToggle');
  button.setAttribute('aria-pressed', String(state.musicPlaying));
  button.setAttribute('aria-label', state.musicPlaying ? 'Pause music' : 'Play music');
}

function startMusic() {
  musicWanted = true;
  playSafely(music);
}

function toggleMusic() {
  musicWanted = music.paused;
  if (musicWanted) playSafely(music);
  else music.pause();
}

/* Keep the music under the video's soundtrack */
function duckMusic(duck) {
  if (duck === musicDucked) return;
  musicDucked = duck;
  if (volumeIsAdjustable) music.volume = duck ? DUCKED_VOLUME : MUSIC_VOLUME;
  else if (duck) music.pause();
  else if (musicWanted) playSafely(music);
}

music.addEventListener('play', () => { state.musicPlaying = true; renderMusicButton(); });
music.addEventListener('pause', () => { state.musicPlaying = false; renderMusicButton(); });
music.addEventListener('error', () => { $('#musicToggle').hidden = true; });

/* ==========================================================
   Slide manager: only ever moves one step forward
   ========================================================== */
function goToSlide(number) {
  if (state.transitioning || number !== state.slide + 1) return false;
  state.transitioning = true;
  const current = slides[state.slide - 1];
  const next = slides[number - 1];
  current.classList.remove('is-active');
  current.inert = true;
  next.classList.add('is-active');
  next.inert = false;
  state.slide = number;
  setTimeout(() => { state.transitioning = false; }, 850);
  return true;
}

/* ==========================================================
   Slide 1: envelope
   ========================================================== */
async function openEnvelope() {
  if (state.envelopeOpened) return;
  state.envelopeOpened = true;

  // Must happen directly inside the tap to satisfy autoplay rules
  startMusic();
  if (!music.error) $('#musicToggle').hidden = false;
  playSound('#sfxEnvelope');

  const envelope = $('#envelope');
  $('.s1').classList.add('opened');
  envelope.classList.add('is-open');
  await wait(650);
  envelope.classList.add('flap-back');
  await wait(150);
  envelope.classList.add('letter-up');
  await wait(1200);
  envelope.classList.add('letter-out');
  burst(innerWidth / 2, innerHeight * 0.4, 45);
  await wait(1100);
  $('#btnOpen').hidden = false;
}

/* ==========================================================
   Slide 2: lights off
   ========================================================== */
async function turnOffLights() {
  if (state.lightsOff || state.transitioning) return;
  state.lightsOff = true;
  $('#btnLights').disabled = true;
  playSound('#sfxLights');
  unlockVideo();

  const blackout = $('#blackout');
  blackout.classList.add('dark');
  await wait(1600);
  blackout.classList.add('neon');
  setSparkleMood('neon');
  await wait(1300);
  goToSlide(3);
  await wait(500);
  blackout.classList.remove('dark', 'neon');
  await wait(700);
  startVideo();
}

/* ==========================================================
   Slide 3: video
   ========================================================== */
let videoStarted = false;
let videoWatchdog;

/* Mobile browsers only allow sound if play() was first called during a tap */
function unlockVideo() {
  if (video.error) return;
  video.muted = true;
  playSafely(video).then(() => {
    if (!videoStarted) { video.pause(); video.currentTime = 0; }
  });
}

async function startVideo() {
  videoStarted = true;
  if (video.error) return showVideoFallback();
  video.muted = false;
  video.currentTime = 0;
  armVideoWatchdog();
  const ok = await playSafely(video);
  if (!ok && !video.error) $('#btnPlay').hidden = false;
}

/* If nothing has loaded after 15 seconds, offer the fallback */
function armVideoWatchdog() {
  clearTimeout(videoWatchdog);
  videoWatchdog = setTimeout(() => {
    if (video.readyState < 2) showVideoFallback();
  }, 15000);
}

function showVideoFallback() {
  clearTimeout(videoWatchdog);
  duckMusic(false);
  $('#btnPlay').hidden = true;
  $('#videoFallback').hidden = false;
  $('#btnCelebrate').hidden = false; // never leave the recipient stuck
}

function retryVideo() {
  $('#videoFallback').hidden = true;
  video.load();
  startVideo();
}

function finishVideo() {
  if (!videoStarted || state.videoFinished) return;
  state.videoFinished = true;
  duckMusic(false);
  burst(innerWidth / 2, innerHeight * 0.35, 90);
  $('#btnCelebrate').hidden = false;
}

function setUpVideo() {
  const fitFrame = () => {
    if (video.videoWidth) $('.screen').style.setProperty('--ratio', video.videoWidth / video.videoHeight);
  };
  video.addEventListener('loadedmetadata', fitFrame);
  fitFrame(); // the details may already have loaded
  video.addEventListener('playing', () => {
    if (!videoStarted || video.muted) return;
    clearTimeout(videoWatchdog);
    $('#btnPlay').hidden = true;
    $('#videoFallback').hidden = true;
    duckMusic(true);
  });
  video.addEventListener('ended', finishVideo);
  video.addEventListener('error', () => { if (videoStarted) showVideoFallback(); });

  // Tap to pause or resume; there is no scrubber, so it cannot be skipped
  video.addEventListener('click', () => {
    if (state.videoFinished) return;
    if (video.paused) playSafely(video);
    else { video.pause(); duckMusic(false); $('#btnPlay').hidden = false; }
  });
  $('#btnPlay').addEventListener('click', () => {
    $('#btnPlay').hidden = true;
    video.muted = false;
    playSafely(video);
  });
  $('#btnRetry').addEventListener('click', retryVideo);
}

function leaveVideo() {
  if (!goToSlide(4)) return;
  videoStarted = false;
  clearTimeout(videoWatchdog);
  video.pause();
  duckMusic(false);
  primeSound('#sfxCake');
  setSparkleMood('soft');
}

/* ==========================================================
   Slide 4: cut the cake
   ========================================================== */
const cut = { progress: 0, startY: 0, startProgress: 0, pointer: null };

/* The knife travels from the cake's top (24%) to near its base (86%) */
const cutDistance = () => $('#cutZone').offsetHeight * 0.62;

function renderCut() {
  const travel = cut.progress * cutDistance();
  $('#knife').style.setProperty('--drag', `${travel}px`);
  $('#cutLine').style.height = `${travel}px`;
}

function startCut(event) {
  if (state.cakeCut || cut.pointer !== null || !event.isPrimary) return;
  event.preventDefault();
  cut.pointer = event.pointerId;
  cut.startY = event.clientY;
  cut.startProgress = cut.progress;
  $('#cutZone').setPointerCapture(event.pointerId);
  $('#knife').classList.add('is-dragging');
}

function moveCut(event) {
  if (state.cakeCut || event.pointerId !== cut.pointer) return;
  const moved = (event.clientY - cut.startY) / cutDistance();
  // Only downward movement counts, so a tap can never complete the cut
  cut.progress = Math.max(cut.progress, Math.min(1, cut.startProgress + moved));
  renderCut();
  if (cut.progress >= 0.9) finishCut();
}

function endCut(event) {
  if (event.pointerId !== cut.pointer) return;
  cut.pointer = null;
  $('#knife').classList.remove('is-dragging');
}

async function finishCut() {
  if (state.cakeCut) return;
  state.cakeCut = true;
  cut.progress = 1;
  renderCut();
  playSound('#sfxCake');
  navigator.vibrate?.(60);
  $('#cutZone').classList.add('is-cut');
  const box = $('#cutZone').getBoundingClientRect();
  burst(box.left + box.width / 2, box.top + box.height / 2, 80);
  await wait(1300);
  $('#btnWishSlide').hidden = false;
}

function setUpCake() {
  const zone = $('#cutZone');
  zone.addEventListener('pointerdown', startCut);
  zone.addEventListener('pointermove', moveCut);
  zone.addEventListener('pointerup', endCut);
  zone.addEventListener('pointercancel', endCut);
  // Keyboard alternative
  $('#knife').addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' || state.cakeCut) return;
    event.preventDefault();
    cut.progress = Math.min(1, cut.progress + 0.12);
    renderCut();
    if (cut.progress >= 0.9) finishCut();
  });
  addEventListener('resize', renderCut);
}

/* ==========================================================
   Slide 5: the wish
   ========================================================== */
function showMessage(selector) {
  $$('.msg').forEach((msg) => msg.classList.toggle('is-shown', msg.matches(selector)));
}

async function makeWish() {
  if (state.wishMade || state.transitioning) return;
  state.wishMade = true;
  $('#btnWish').hidden = true;
  playSound('#sfxCandle', 0.8);

  for (const candle of $$('.candles i')) {
    candle.classList.add('lit');
    await wait(260);
  }
  $('.s5').classList.add('wished');
  await wait(500);
  showMessage('.msg-way');
  startCelebration();
  await wait(3600);
  showMessage('.msg-yes');
  grandFinale();
}

/* ==========================================================
   Particle effects
   ========================================================== */
const sparkleCanvas = $('#sparkles');
const fireCanvas = $('#fireworks');
const sparkleCtx = sparkleCanvas.getContext('2d');
const fireCtx = fireCanvas.getContext('2d');
const COLOURS = ['#ff3d9a', '#b277ff', '#ffd36e', '#ffffff', '#ff8cc6'];
const pick = () => COLOURS[Math.floor(Math.random() * COLOURS.length)];
let sparkles = [];
let particles = [];
let mood = 'soft';

function resizeCanvases() {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  for (const canvas of [sparkleCanvas, fireCanvas]) {
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  seedSparkles();
}

function seedSparkles() {
  const count = reducedMotion ? 12 : mood === 'neon' ? 60 : 30;
  sparkles = Array.from({ length: count }, () => ({
    x: Math.random() * innerWidth,
    y: Math.random() * innerHeight,
    r: 1 + Math.random() * (mood === 'neon' ? 3.5 : 2.5),
    speed: 0.08 + Math.random() * 0.3,
    phase: Math.random() * 6.3,
    colour: pick(),
  }));
}

function setSparkleMood(next) { mood = next; seedSparkles(); }

/* A burst of confetti or firework sparks */
function burst(x, y, count, type = 'confetti') {
  const total = reducedMotion ? Math.ceil(count / 5) : count;
  const colour = pick();
  for (let i = 0; i < total; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = type === 'spark' ? 2 + Math.random() * 3 : 1 + Math.random() * 6;
    particles.push({
      x, y, type,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (type === 'confetti' ? 2.5 : 0),
      life: 1,
      fade: type === 'spark' ? 0.016 : 0.008,
      gravity: type === 'spark' ? 0.035 : 0.11,
      spin: Math.random() * 6.3,
      colour: type === 'spark' && Math.random() > 0.3 ? colour : pick(),
    });
  }
}

function drawStar(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r * 2.4);
  ctx.quadraticCurveTo(x, y, x + r * 2.4, y);
  ctx.quadraticCurveTo(x, y, x, y + r * 2.4);
  ctx.quadraticCurveTo(x, y, x - r * 2.4, y);
  ctx.quadraticCurveTo(x, y, x, y - r * 2.4);
  ctx.fill();
}

let lastFrame = 0;
function animate(time) {
  const step = Math.min((time - lastFrame) / 16.7 || 1, 3); // same speed on any refresh rate
  lastFrame = time;

  sparkleCtx.clearRect(0, 0, innerWidth, innerHeight);
  for (const s of sparkles) {
    if (!reducedMotion) s.y -= s.speed * step;
    if (s.y < -10) s.y = innerHeight + 10;
    sparkleCtx.globalAlpha = reducedMotion ? 0.5 : 0.25 + 0.6 * Math.abs(Math.sin(time / 700 + s.phase));
    sparkleCtx.fillStyle = s.colour;
    drawStar(sparkleCtx, s.x, s.y, s.r);
  }

  fireCtx.clearRect(0, 0, innerWidth, innerHeight);
  particles = particles.filter((p) => p.life > 0 && p.y < innerHeight + 20);
  for (const p of particles) {
    p.vx *= 0.985;
    p.vy = p.vy * 0.985 + p.gravity * step;
    p.x += p.vx * step;
    p.y += p.vy * step;
    p.spin += 0.15 * step;
    p.life -= p.fade * step;
    fireCtx.globalAlpha = Math.max(p.life, 0);
    fireCtx.fillStyle = p.colour;
    if (p.type === 'spark') {
      fireCtx.beginPath();
      fireCtx.arc(p.x, p.y, 2.2, 0, 6.3);
      fireCtx.fill();
    } else {
      fireCtx.save();
      fireCtx.translate(p.x, p.y);
      fireCtx.rotate(p.spin);
      fireCtx.fillRect(-4, -2.5, 8, 5 * Math.abs(Math.cos(p.spin * 1.7)) + 1);
      fireCtx.restore();
    }
  }
  requestAnimationFrame(animate);
}

const randomFirework = () =>
  burst(innerWidth * (0.12 + Math.random() * 0.76), innerHeight * (0.1 + Math.random() * 0.35), 55, 'spark');

let celebrationTimer;
function startCelebration() {
  randomFirework();
  burst(innerWidth * 0.1, innerHeight * 0.7, 50);
  burst(innerWidth * 0.9, innerHeight * 0.7, 50);
  celebrationTimer = setInterval(() => { if (!document.hidden) randomFirework(); }, 900);
}

async function grandFinale() {
  for (let i = 0; i < 6; i++) { randomFirework(); await wait(220); }
  // Settle into a gentle loop
  clearInterval(celebrationTimer);
  celebrationTimer = setInterval(() => {
    if (document.hidden) return;
    randomFirework();
    burst(Math.random() * innerWidth, -10, 14);
  }, 2200);
}

/* ==========================================================
   Start
   ========================================================== */
function init() {
  setUpImages();
  setUpCakes();
  setUpVideo();
  setUpCake();

  $('#envelope').addEventListener('click', openEnvelope);
  $('#btnOpen').addEventListener('click', () => goToSlide(2));
  $('#btnLights').addEventListener('click', turnOffLights);
  $('#btnCelebrate').addEventListener('click', leaveVideo);
  $('#btnWishSlide').addEventListener('click', () => goToSlide(5));
  $('#btnWish').addEventListener('click', makeWish);
  $('#musicToggle').addEventListener('click', toggleMusic);

  addEventListener('resize', resizeCanvases);
  resizeCanvases();
  requestAnimationFrame(animate);
}

init();
