/* ==========================================================================
   New Year 2027 Greeting — Samma
   Interactive 3D Parallax, Exact Video Cropping & Fireworks Particle Engine
   ========================================================================== */

(() => {
  'use strict';

  // --- DOM References ---
  const root = document.documentElement;
  const stage = document.getElementById('stage');
  const bgVideo = document.getElementById('bgVideo');
  const cropViewport = document.getElementById('videoCropViewport');
  const sceneCanvas = document.getElementById('sceneCanvas');
  const fxCanvas = document.getElementById('fxCanvas');
  const greetingStack = document.getElementById('greetingStack');
  const nameWrap = document.getElementById('nameWrap');
  const yearBadge = document.getElementById('yearBadge');
  const foregroundStars = document.getElementById('foregroundStars');
  const interactionHint = document.getElementById('interactionHint');
  const replayBtn = document.getElementById('replayBtn');
  const muteBtn = document.getElementById('muteBtn');
  const muteLabel = document.getElementById('muteLabel');
  const finaleBtn = document.getElementById('finaleBtn');

  const sceneCtx = sceneCanvas.getContext('2d');
  const fxCtx = fxCanvas.getContext('2d');

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- Cropping Configuration (mirrors CSS custom properties) ---
  function readCssFloat(name, fallback) {
    const raw = getComputedStyle(root).getPropertyValue(name).trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  // --- Application State ---
  const state = {
    vw: window.innerWidth,
    vh: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    hasVideo: false,
    isUnmuted: false,
    videoHasAudio: null, // null = unknown, true/false after detection
    hintDismissed: false,
    // 3D Parallax targets & current smoothed values
    targetRX: 0,
    targetRY: 0,
    targetPX: 0,
    targetPY: 0,
    curRX: 0,
    curRY: 0,
    curPX: 0,
    curPY: 0,
    targetSpecX: 50,
    targetSpecY: 50,
    curSpecX: 50,
    curSpecY: 50,
    // Light flash feedback synced to firework explosions (0..1)
    burstFlash: 0,
    lastTime: performance.now(),
    nextAmbientBurst: 1.6,
    nextFallbackBurst: 0.7
  };

  // --- Web Audio Gentle Sparkle Fallback (only used if video has no audio track) ---
  let audioCtx = null;
  function ensureAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playSoftFireworkSound(intensity = 0.65) {
    if (!state.isUnmuted || state.videoHasAudio === true) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Warm distant thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118 + Math.random() * 24, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.34);
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.08 * intensity, now + 0.015);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);

    // Delicate crystalline crackle burst
    const duration = 0.45;
    const bufSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      const env = Math.pow(1 - i / bufSize, 2.8);
      data[i] = (Math.random() * 2 - 1) * env * (Math.random() > 0.72 ? 1 : 0.28);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200 + Math.random() * 1400, now);
    filter.Q.setValueAtTime(1.1, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.075 * intensity, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter).connect(noiseGain).connect(ctx.destination);
    noise.start(now);

    // Subtle harmonic shimmer note
    const notes = [587.33, 659.25, 783.99, 880, 1046.5];
    const chime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(notes[Math.floor(Math.random() * notes.length)], now + 0.03);
    chimeGain.gain.setValueAtTime(0.0001, now + 0.03);
    chimeGain.gain.linearRampToValueAtTime(0.018 * intensity, now + 0.07);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
    chime.connect(chimeGain).connect(ctx.destination);
    chime.start(now + 0.03);
    chime.stop(now + 0.85);
  }

  // ==========================================================================
  // Exact Aspect-Ratio-Aware Video Cropping
  // Guarantees the bottom ~46% ("hanabi.py" editor) & top ~3% edge are NEVER visible
  // on any screen ratio (portrait mobile, square, laptop, ultrawide desktop).
  // ==========================================================================
  function layoutVideoCrop() {
    if (!bgVideo || !bgVideo.videoWidth || !bgVideo.videoHeight) return;

    const boxW = cropViewport.offsetWidth || state.vw;
    const boxH = cropViewport.offsetHeight || state.vh;

    const natW = bgVideo.videoWidth;
    const natH = bgVideo.videoHeight;

    const cropTop = Math.min(Math.max(readCssFloat('--crop-top', 0.03), 0), 0.2);
    const cropBottom = Math.min(Math.max(readCssFloat('--crop-bottom', 0.46), 0.2), 0.65);
    const focusY = Math.min(Math.max(readCssFloat('--focus-y', 0.58), 0), 1);
    const overscan = Math.max(readCssFloat('--overscan', 1.07), 1);

    const safeFrac = 1 - cropTop - cropBottom;
    const safeH = natH * safeFrac;

    // Cover only the safe top band (fireworks + mountains + water) across the viewport
    const scale = Math.max((boxW * overscan) / natW, (boxH * overscan) / safeH);
    const renderedW = natW * scale;
    const renderedH = natH * scale;
    const renderedSafeH = safeH * scale;

    // Keep the viewport vertically inside [cropTop, 1 - cropBottom]
    const slackY = Math.max(0, renderedSafeH - boxH);
    const topPx = -(cropTop * renderedH + slackY * focusY);

    // Override baseline CSS with exact pixel geometry + keep hard clip-path safety net
    bgVideo.style.width = `${renderedW}px`;
    bgVideo.style.height = `${renderedH}px`;
    bgVideo.style.top = `${topPx}px`;
    bgVideo.style.left = '50%';
    bgVideo.style.transform = 'translate3d(-50%, 0, 0)';
    bgVideo.style.objectFit = 'fill';
  }

  function detectVideoAudio() {
    if (!bgVideo) return false;
    if (typeof bgVideo.mozHasAudio === 'boolean') {
      return bgVideo.mozHasAudio;
    }
    if (bgVideo.audioTracks && bgVideo.audioTracks.length > 0) {
      return true;
    }
    if (typeof bgVideo.webkitAudioDecodedByteCount === 'number') {
      return bgVideo.webkitAudioDecodedByteCount > 0;
    }
    return null;
  }

  function markVideoReady() {
    if (state.hasVideo) return;
    state.hasVideo = true;
    stage.classList.add('has-video');
    stage.classList.remove('no-video');
    layoutVideoCrop();
    bgVideo.play().catch(() => {});
  }

  function markVideoUnavailable() {
    state.hasVideo = false;
    stage.classList.remove('has-video');
    stage.classList.add('no-video');
  }

  function initVideo() {
    if (!bgVideo) {
      markVideoUnavailable();
      return;
    }

    bgVideo.muted = true;
    bgVideo.playsInline = true;
    bgVideo.loop = true;

    bgVideo.addEventListener('loadedmetadata', () => {
      layoutVideoCrop();
    });

    bgVideo.addEventListener('canplay', () => {
      markVideoReady();
      setTimeout(() => {
        const detected = detectVideoAudio();
        if (detected !== null) state.videoHasAudio = detected;
      }, 650);
    });

    bgVideo.addEventListener('playing', markVideoReady);
    bgVideo.addEventListener('error', markVideoUnavailable);

    // Handle cached/already-ready video element
    if (bgVideo.readyState >= 2) {
      markVideoReady();
    } else if (bgVideo.error) {
      markVideoUnavailable();
    }

    // Attempt immediate muted autoplay (fallback gracefully if blocked or missing)
    const playAttempt = bgVideo.play();
    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch(() => {
        // Keep trying subtly on first user interaction if autoplay was policy-paused
      });
    }
  }

  // ==========================================================================
  // Canvas Sizing & Foreground 3D Stars
  // ==========================================================================
  function resizeCanvases() {
    state.vw = window.innerWidth;
    state.vh = window.innerHeight;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Use unscaled layout dimensions (offsetWidth/offsetHeight) so bleed stays razor-sharp
    const sxW = Math.max(state.vw, sceneCanvas.parentElement.offsetWidth);
    const sxH = Math.max(state.vh, sceneCanvas.parentElement.offsetHeight);
    const fxW = Math.max(state.vw, fxCanvas.parentElement.offsetWidth);
    const fxH = Math.max(state.vh, fxCanvas.parentElement.offsetHeight);

    sceneCanvas.width = Math.round(sxW * state.dpr);
    sceneCanvas.height = Math.round(sxH * state.dpr);
    sceneCanvas.style.width = '100%';
    sceneCanvas.style.height = '100%';
    sceneCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

    fxCanvas.width = Math.round(fxW * state.dpr);
    fxCanvas.height = Math.round(fxH * state.dpr);
    fxCanvas.style.width = '100%';
    fxCanvas.style.height = '100%';
    fxCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

    state.sceneW = sxW;
    state.sceneH = sxH;
    state.fxOffX = (fxW - state.vw) * 0.5;
    state.fxOffY = (fxH - state.vh) * 0.5;

    layoutVideoCrop();
    buildMountainRanges();
  }

  function buildForegroundStars() {
    const frag = document.createDocumentFragment();
    const count = state.vw < 640 ? 16 : 28;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'fg-star';
      const size = (1.5 + Math.random() * 2.8).toFixed(2);
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.left = `${(Math.random() * 100).toFixed(2)}%`;
      el.style.top = `${(Math.random() * 92).toFixed(2)}%`;
      el.style.setProperty('--dur', `${(4.5 + Math.random() * 6.5).toFixed(2)}s`);
      el.style.setProperty('--delay', `${(-Math.random() * 8).toFixed(2)}s`);
      el.style.setProperty('--drift-x', `${(-20 + Math.random() * 40).toFixed(1)}px`);
      el.style.setProperty('--drift-y', `${(-36 - Math.random() * 22).toFixed(1)}px`);
      el.style.setProperty('--max-op', (0.35 + Math.random() * 0.5).toFixed(2));
      frag.appendChild(el);
    }
    foregroundStars.innerHTML = '';
    foregroundStars.appendChild(frag);
  }

  // ==========================================================================
  // Fallback Night Sky, Distant Mountains & Water Reflection Renderer
  // (Rendered seamlessly ONLY until video_1.mp4 loads and begins playing)
  // ==========================================================================
  const bgStars = [];
  let farRidge = [];
  let midRidge = [];
  let nearRidge = [];

  function initBgStars() {
    bgStars.length = 0;
    const count = 135;
    for (let i = 0; i < count; i++) {
      bgStars.push({
        x: Math.random(),
        y: Math.random() * 0.68,
        r: 0.5 + Math.random() * 1.45,
        phase: Math.random() * Math.PI * 2,
        speed: 0.6 + Math.random() * 1.8,
        tint: Math.random() > 0.72 ? '#ffecc0' : '#f2f5ff'
      });
    }
  }

  function generateRidge(segments, baseY, amp, seed) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const centerDip = Math.exp(-Math.pow((t - 0.5) / 0.28, 2)) * amp * 0.42;
      const h =
        Math.sin(t * 7.5 + seed) * amp * 0.42 +
        Math.sin(t * 17.2 + seed * 2.1) * amp * 0.26 +
        Math.cos(t * 31.7 + seed * 0.7) * amp * 0.14;
      pts.push({ x: t, y: baseY - Math.abs(h) + centerDip });
    }
    return pts;
  }

  function buildMountainRanges() {
    farRidge = generateRidge(36, 0.72, 0.14, 1.4);
    midRidge = generateRidge(42, 0.745, 0.115, 3.8);
    nearRidge = generateRidge(48, 0.768, 0.085, 6.2);
  }

  function drawRidge(ctx, pts, w, h, fill) {
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < pts.length; i++) {
      ctx.lineTo(pts[i].x * w, pts[i].y * h);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function renderFallbackScene(timeSec) {
    const w = state.sceneW || state.vw;
    const h = state.sceneH || state.vh;
    const horizonY = h * 0.76;

    // Deep atmospheric midnight gradient
    const sky = ctxGradientSky(sceneCtx, w, h, horizonY);
    sceneCtx.fillStyle = sky;
    sceneCtx.fillRect(0, 0, w, h);

    // Subtle warm horizon aurora glow boosted by live bursts
    const hGlow = sceneCtx.createRadialGradient(
      w * 0.5, horizonY * 0.92, h * 0.04,
      w * 0.5, horizonY * 0.92, Math.max(w, h) * 0.58
    );
    const glowBoost = 0.09 + state.burstFlash * 0.16;
    hGlow.addColorStop(0, `rgba(240, 190, 108, ${glowBoost.toFixed(3)})`);
    hGlow.addColorStop(0.45, `rgba(116, 128, 196, ${(0.07 + state.burstFlash * 0.06).toFixed(3)})`);
    hGlow.addColorStop(1, 'rgba(6, 10, 22, 0)');
    sceneCtx.fillStyle = hGlow;
    sceneCtx.fillRect(0, 0, w, horizonY + 20);

    // Twinkling stars
    for (let i = 0; i < bgStars.length; i++) {
      const s = bgStars[i];
      const twinkle = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * s.speed + s.phase));
      sceneCtx.globalAlpha = twinkle * 0.85;
      sceneCtx.fillStyle = s.tint;
      sceneCtx.beginPath();
      sceneCtx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      sceneCtx.fill();
    }
    sceneCtx.globalAlpha = 1;

    // Layered mountains
    drawRidge(sceneCtx, farRidge, w, horizonY + 6, 'rgba(18, 25, 48, 0.82)');
    drawRidge(sceneCtx, midRidge, w, horizonY + 6, 'rgba(11, 16, 32, 0.92)');
    drawRidge(sceneCtx, nearRidge, w, horizonY + 6, 'rgba(6, 8, 18, 0.98)');

    // Lake water plane
    const water = sceneCtx.createLinearGradient(0, horizonY, 0, h);
    water.addColorStop(0, '#0b1224');
    water.addColorStop(0.35, '#070b17');
    water.addColorStop(1, '#03050a');
    sceneCtx.fillStyle = water;
    sceneCtx.fillRect(0, horizonY, w, h - horizonY);

    // Subtle shimmering moonlit water ripples
    sceneCtx.save();
    for (let i = 0; i < 24; i++) {
      const ratio = i / 24;
      const y = horizonY + 4 + ratio * ratio * (h - horizonY - 6);
      const waveW = w * (0.14 + 0.36 * ratio) * (0.7 + 0.3 * Math.sin(timeSec * 0.9 + i * 1.4));
      const driftX = Math.sin(timeSec * 0.65 + i * 2.1) * (20 + 28 * ratio);
      const alpha = (0.045 + state.burstFlash * 0.08) * (1 - ratio * 0.62);
      sceneCtx.fillStyle = `rgba(247, 223, 156, ${alpha.toFixed(3)})`;
      sceneCtx.fillRect(w * 0.5 - waveW * 0.5 + driftX, y, waveW, 1 + ratio * 1.4);
    }
    sceneCtx.restore();
  }

  function ctxGradientSky(ctx, w, h, horizonY) {
    const g = ctx.createLinearGradient(0, 0, 0, horizonY);
    g.addColorStop(0, '#03040a');
    g.addColorStop(0.38, '#080e21');
    g.addColorStop(0.78, '#101933');
    g.addColorStop(1, '#192341');
    return g;
  }

  // ==========================================================================
  // Interactive 3D Sparkles & Fireworks Particle Engine
  // ==========================================================================
  const GOLD_PALETTES = [
    ['#fffdf6', '#fff0c4', '#f4c96b', '#d9962f'],
    ['#fff9ef', '#ffdcc4', '#f3b18a', '#d87f5a'],
    ['#f7fbff', '#fff0bd', '#e7c16c', '#a9c7ff'],
    ['#fff8e6', '#ffe49e', '#f5c056', '#ff9f6d']
  ];

  const sparkles = [];
  const rockets = [];
  const particles = [];
  const rings = [];

  function initSparkles() {
    sparkles.length = 0;
    const count = state.vw < 640 ? 44 : 78;
    for (let i = 0; i < count; i++) {
      sparkles.push(createSparkle(true));
    }
  }

  function createSparkle(randomY = false) {
    const z = 0.25 + Math.random() * 0.95; // 3D depth factor
    return {
      x: Math.random() * state.vw,
      y: randomY ? Math.random() * state.vh : state.vh + 16,
      z,
      vx: (-12 + Math.random() * 24) * z,
      vy: -(10 + Math.random() * 24) * z,
      r: (0.7 + Math.random() * 1.9) * z,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 1.4 + Math.random() * 2.8,
      baseAlpha: 0.2 + Math.random() * 0.55,
      color: Math.random() > 0.28 ? '#f9e4a6' : '#fffdf7'
    };
  }

  function launchRocket(targetX, targetY, opts = {}) {
    const startX = targetX + (Math.random() - 0.5) * 90;
    const startY = state.vh * 0.78 + Math.random() * 30;
    const speed = opts.speed || (state.hasVideo ? 1.15 : 1.0);
    const flightTime = Math.max(0.42, Math.min(0.86, Math.hypot(targetX - startX, startY - targetY) / (760 * speed)));
    const palette = opts.palette || GOLD_PALETTES[Math.floor(Math.random() * GOLD_PALETTES.length)];

    rockets.push({
      x: startX,
      y: startY,
      startX,
      startY,
      targetX,
      targetY,
      elapsed: 0,
      flightTime,
      palette,
      scale: opts.scale || 1,
      silent: Boolean(opts.silent),
      trail: []
    });
  }

  function spawnBurst3D(cx, cy, palette, scale = 1, silent = false) {
    // True 3D spherical shell projection so particles fly toward and away from viewer
    const count = Math.round((state.vw < 640 ? 48 : 78) * scale);
    const baseRadius = (142 + Math.random() * 72) * scale * (state.vw < 640 ? 0.74 : 1);
    const focal = 460;

    for (let i = 0; i < count; i++) {
      // Fibonacci-biased spherical distribution with natural jitter
      const phi = Math.acos(1 - 2 * ((i + Math.random() * 0.65) / count));
      const theta = Math.PI * (1 + Math.sqrt(5)) * i + (Math.random() - 0.5) * 0.25;
      const spd = baseRadius * (0.58 + Math.random() * 0.58);

      const vx = Math.sin(phi) * Math.cos(theta) * spd;
      const vy = Math.sin(phi) * Math.sin(theta) * spd * 0.92;
      const vz = Math.cos(phi) * spd;

      const color = palette[Math.floor(Math.random() * palette.length)];
      particles.push({
        x: cx,
        y: cy,
        z: 0,
        vx,
        vy,
        vz,
        focal,
        life: 0,
        maxLife: 1.15 + Math.random() * 0.9,
        size: (1.7 + Math.random() * 2.3) * scale,
        color,
        twinkle: Math.random() > 0.32,
        phase: Math.random() * Math.PI * 2,
        drag: 0.968 + Math.random() * 0.014,
        trail: []
      });
    }

    // Subtle expanding light ring
    rings.push({
      x: cx,
      y: cy,
      r: 8,
      maxR: 95 * scale * (state.vw < 640 ? 0.76 : 1),
      life: 0,
      maxLife: 0.65,
      color: palette[1] || '#fff0c4'
    });

    // Pulse ambient gold lighting across typography & horizon
    state.burstFlash = Math.min(1, state.burstFlash + 0.55 * scale);
    if (!silent) {
      playSoftFireworkSound(Math.min(1, 0.55 * scale));
    }
  }

  function igniteFinaleFan() {
    const w = state.vw;
    const h = state.vh;
    const targets = [
      { x: w * 0.24, y: h * 0.28, delay: 0, scale: 0.95 },
      { x: w * 0.76, y: h * 0.26, delay: 140, scale: 0.95 },
      { x: w * 0.5, y: h * 0.21, delay: 300, scale: 1.18 }
    ];
    targets.forEach((t, idx) => {
      setTimeout(() => {
        launchRocket(t.x, t.y, {
          palette: GOLD_PALETTES[idx % GOLD_PALETTES.length],
          scale: t.scale
        });
      }, t.delay);
    });
  }

  function updateAndDrawFX(dt, timeSec) {
    const w = state.vw;
    const h = state.vh;
    const horizonY = h * 0.76;

    fxCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    fxCtx.clearRect(0, 0, w + (state.fxOffX || 0) * 2, h + (state.fxOffY || 0) * 2);
    fxCtx.translate(state.fxOffX || 0, state.fxOffY || 0);

    // 1. Floating 3D golden sparkle embers (always active, subtle over real video)
    const sparkleOpacityScale = state.hasVideo ? 0.68 : 0.92;
    fxCtx.save();
    fxCtx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < sparkles.length; i++) {
      const sp = sparkles[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;

      if (sp.y < -20 || sp.x < -20 || sp.x > w + 20) {
        sparkles[i] = createSparkle(false);
        continue;
      }

      const twinkle = 0.45 + 0.55 * Math.sin(timeSec * sp.twinkleSpeed + sp.phase);
      const alpha = sp.baseAlpha * twinkle * sparkleOpacityScale;

      const grad = fxCtx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, sp.r * 3.8);
      grad.addColorStop(0, `rgba(255, 250, 234, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.35, `rgba(247, 219, 146, ${(alpha * 0.5).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(247, 219, 146, 0)');

      fxCtx.fillStyle = grad;
      fxCtx.beginPath();
      fxCtx.arc(sp.x, sp.y, sp.r * 3.8, 0, Math.PI * 2);
      fxCtx.fill();
    }

    // 2. Ambient choreographed firework schedule
    if (!prefersReducedMotion) {
      if (!state.hasVideo) {
        // Richer celebratory sky when procedural mountains/water backdrop is active
        state.nextFallbackBurst -= dt;
        if (state.nextFallbackBurst <= 0) {
          const rx = w * (0.14 + Math.random() * 0.72);
          const ry = h * (0.14 + Math.random() * 0.34);
          launchRocket(rx, ry, { scale: 0.78 + Math.random() * 0.42, silent: true });
          state.nextFallbackBurst = 1.45 + Math.random() * 1.9;
        }
      } else {
        // Occasional delicate perimeter sparkles that complement the video fireworks without covering them
        state.nextAmbientBurst -= dt;
        if (state.nextAmbientBurst <= 0) {
          const side = Math.random() > 0.5 ? 0.12 + Math.random() * 0.18 : 0.7 + Math.random() * 0.18;
          spawnBurst3D(w * side, h * (0.18 + Math.random() * 0.25), GOLD_PALETTES[0], 0.56, true);
          state.nextAmbientBurst = 4.6 + Math.random() * 3.8;
        }
      }
    }

    // 3. Rising comet rockets
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.elapsed += dt;
      const p = Math.min(1, r.elapsed / r.flightTime);
      const easeOut = 1 - Math.pow(1 - p, 2.35);

      r.x = r.startX + (r.targetX - r.startX) * easeOut;
      r.y = r.startY + (r.targetY - r.startY) * easeOut;
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 12) r.trail.shift();

      if (r.trail.length > 1) {
        fxCtx.beginPath();
        fxCtx.moveTo(r.trail[0].x, r.trail[0].y);
        for (let k = 1; k < r.trail.length; k++) {
          fxCtx.lineTo(r.trail[k].x, r.trail[k].y);
        }
        fxCtx.strokeStyle = 'rgba(255, 238, 186, 0.58)';
        fxCtx.lineWidth = 1.8;
        fxCtx.lineCap = 'round';
        fxCtx.stroke();
      }

      const head = fxCtx.createRadialGradient(r.x, r.y, 0, r.x, r.y, 10);
      head.addColorStop(0, 'rgba(255, 255, 245, 0.95)');
      head.addColorStop(0.5, 'rgba(247, 214, 130, 0.45)');
      head.addColorStop(1, 'rgba(247, 214, 130, 0)');
      fxCtx.fillStyle = head;
      fxCtx.beginPath();
      fxCtx.arc(r.x, r.y, 10, 0, Math.PI * 2);
      fxCtx.fill();

      if (p >= 1) {
        spawnBurst3D(r.targetX, r.targetY, r.palette, r.scale, r.silent);
        rockets.splice(i, 1);
      }
    }

    // 4. Expanding shockwave light rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i];
      rg.life += dt;
      if (rg.life >= rg.maxLife) {
        rings.splice(i, 1);
        continue;
      }
      const prog = rg.life / rg.maxLife;
      const eased = 1 - Math.pow(1 - prog, 3);
      rg.r = 8 + rg.maxR * eased;
      const alpha = (1 - prog) * 0.28;
      fxCtx.strokeStyle = rg.color;
      fxCtx.globalAlpha = alpha;
      fxCtx.lineWidth = 1.6 * (1 - prog);
      fxCtx.beginPath();
      fxCtx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      fxCtx.stroke();
    }
    fxCtx.globalAlpha = 1;

    // 5. 3D Projected Firework Burst Particles + Shimmering Water Reflections
    const dragPow = dt * 60;
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        particles.splice(i, 1);
        continue;
      }

      const dragFactor = Math.pow(pt.drag, dragPow);
      pt.vx *= dragFactor;
      pt.vy = pt.vy * dragFactor + 128 * dt;
      pt.vz *= dragFactor;

      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;

      // Perspective depth scale
      const depth = Math.max(0.28, pt.focal / (pt.focal + pt.z));
      const lifeRatio = pt.life / pt.maxLife;
      let alpha = Math.pow(1 - lifeRatio, 1.35) * Math.min(1.15, depth);
      if (pt.twinkle && lifeRatio > 0.35) {
        alpha *= 0.45 + 0.55 * Math.sin(timeSec * 22 + pt.phase);
      }

      const drawX = pt.x;
      const drawY = pt.y;
      const drawR = Math.max(0.75, pt.size * depth * (1 - lifeRatio * 0.45));

      pt.trail.push({ x: drawX, y: drawY });
      if (pt.trail.length > 6) pt.trail.shift();

      if (pt.trail.length > 1) {
        fxCtx.globalAlpha = alpha * 0.48;
        fxCtx.strokeStyle = pt.color;
        fxCtx.lineWidth = drawR * 0.9;
        fxCtx.lineCap = 'round';
        fxCtx.beginPath();
        fxCtx.moveTo(pt.trail[0].x, pt.trail[0].y);
        for (let k = 1; k < pt.trail.length; k++) {
          fxCtx.lineTo(pt.trail[k].x, pt.trail[k].y);
        }
        fxCtx.stroke();
      }

      fxCtx.globalAlpha = alpha;
      fxCtx.fillStyle = pt.color;
      fxCtx.beginPath();
      fxCtx.arc(drawX, drawY, drawR, 0, Math.PI * 2);
      fxCtx.fill();

      // Mirrored water-surface glint when burst is above horizon
      if (drawY < horizonY && !state.hasVideo && i % 3 === 0) {
        const refY = horizonY + (horizonY - drawY) * 0.34;
        if (refY < h) {
          const rippleX = drawX + Math.sin(timeSec * 4 + refY * 0.08 + pt.phase) * 6;
          fxCtx.globalAlpha = alpha * 0.22;
          fxCtx.fillRect(rippleX - drawR * 2.2, refY, drawR * 4.4, 1.3);
        }
      }
    }

    fxCtx.restore();
  }

  // ==========================================================================
  // 3D Mouse / Touch / Device Orientation Parallax
  // ==========================================================================
  function setPointerTarget(clientX, clientY) {
    if (prefersReducedMotion) return;
    const nx = (clientX / state.vw - 0.5) * 2; // -1..1
    const ny = (clientY / state.vh - 0.5) * 2; // -1..1
    state.targetRY = nx * 10.5;
    state.targetRX = -ny * 7.8;
    state.targetPX = nx * 18;
    state.targetPY = ny * 14;
    state.targetSpecX = (clientX / state.vw) * 100;
    state.targetSpecY = (clientY / state.vh) * 100;
  }

  function dismissHint() {
    if (state.hintDismissed) return;
    state.hintDismissed = true;
    interactionHint.classList.remove('is-visible');
  }

  function bindInteractions() {
    // Desktop mouse movement
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' || e.buttons > 0) {
        setPointerTarget(e.clientX, e.clientY);
      }
    }, { passive: true });

    window.addEventListener('pointerleave', () => {
      state.targetRX = 0;
      state.targetRY = 0;
      state.targetPX = 0;
      state.targetPY = 0;
    });

    // Mobile gyroscope tilt (when granted/supported without nagging)
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission !== 'function') {
      window.addEventListener('deviceorientation', (e) => {
        if (prefersReducedMotion || e.gamma === null || e.beta === null) return;
        const gx = Math.max(-1, Math.min(1, e.gamma / 28));
        const gy = Math.max(-1, Math.min(1, (e.beta - 42) / 28));
        state.targetRY = gx * 8;
        state.targetRX = -gy * 6;
        state.targetPX = gx * 18;
        state.targetPY = gy * 14;
      }, { passive: true });
    }

    // Tap/click anywhere on the sky to ignite a 3D firework burst
    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.controls-dock')) return;
      dismissHint();

      // Resume paused video autoplay if browser required a gesture
      if (state.hasVideo && bgVideo.paused) {
        bgVideo.play().catch(() => {});
      }

      const x = e.clientX;
      const y = e.clientY;
      setPointerTarget(x, y);

      // Direct golden burst at click point (fast, gratifying 3D response)
      const palette = GOLD_PALETTES[Math.floor(Math.random() * GOLD_PALETTES.length)];
      spawnBurst3D(x, y, palette, 1.02);
    });

    // Extra flourish when clicking directly on "Samma"
    nameWrap.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dismissHint();
      const rect = nameWrap.getBoundingClientRect();
      spawnBurst3D(rect.left + rect.width * 0.25, rect.top + rect.height * 0.3, GOLD_PALETTES[0], 0.95);
      setTimeout(() => {
        spawnBurst3D(rect.left + rect.width * 0.78, rect.top + rect.height * 0.32, GOLD_PALETTES[1], 0.95);
      }, 130);
    });

    // Clicking the 2027 badge fires a crisp golden crown fan
    if (yearBadge) {
      yearBadge.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        dismissHint();
        igniteFinaleFan();
      });
    }

    // Controls Dock
    finaleBtn.addEventListener('click', () => {
      dismissHint();
      igniteFinaleFan();
    });

    replayBtn.addEventListener('click', () => {
      dismissHint();
      triggerReplay();
    });

    muteBtn.addEventListener('click', () => {
      dismissHint();
      toggleSound();
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        dismissHint();
        igniteFinaleFan();
      } else if (e.key === 'r' || e.key === 'R') {
        dismissHint();
        triggerReplay();
      } else if (e.key === 'm' || e.key === 'M') {
        dismissHint();
        toggleSound();
      } else if (e.code === 'Escape') {
        state.targetRX = 0;
        state.targetRY = 0;
        state.targetPX = 0;
        state.targetPY = 0;
      }
    });

    window.addEventListener('resize', () => {
      resizeCanvases();
      initSparkles();
    }, { passive: true });
  }

  function triggerReplay() {
    replayBtn.classList.remove('is-replaying');
    void replayBtn.offsetWidth;
    replayBtn.classList.add('is-replaying');

    // Restart video from frame 0
    if (state.hasVideo && bgVideo) {
      bgVideo.currentTime = 0;
      bgVideo.play().catch(() => {});
    }

    // Re-run cinematic typography reveal
    greetingStack.classList.remove('is-entering');
    void greetingStack.offsetWidth;
    greetingStack.classList.add('is-entering');

    // Celebrate replay with a golden burst behind the greeting
    spawnBurst3D(state.vw * 0.5, state.vh * 0.36, GOLD_PALETTES[0], 1.15);
  }

  function toggleSound() {
    state.isUnmuted = !state.isUnmuted;

    if (bgVideo) {
      bgVideo.muted = !state.isUnmuted;
      if (state.isUnmuted && state.hasVideo && bgVideo.paused) {
        bgVideo.play().catch(() => {});
      }
      const detected = detectVideoAudio();
      if (detected !== null) state.videoHasAudio = detected;
    }

    if (state.isUnmuted) {
      ensureAudioCtx();
      // If video has no audio track, confirm sound is alive with a soft sparkle
      if (state.videoHasAudio !== true) {
        playSoftFireworkSound(0.6);
      }
    }

    muteBtn.classList.toggle('is-unmuted', state.isUnmuted);
    muteBtn.setAttribute('aria-pressed', String(state.isUnmuted));
    muteBtn.setAttribute('aria-label', state.isUnmuted ? 'Mute sound' : 'Unmute sound');
    muteLabel.textContent = state.isUnmuted ? 'Mute' : 'Unmute';
  }

  // ==========================================================================
  // Main Render Loop (60fps smoothed 3D interpolation + canvas particles)
  // ==========================================================================
  function tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - state.lastTime) / 1000));
    state.lastTime = now;
    const timeSec = now * 0.001;

    // Gentle idle breathing drift when pointer is still (desktop & mobile)
    if (!prefersReducedMotion) {
      const idleRX = Math.sin(timeSec * 0.42) * 1.6;
      const idleRY = Math.cos(timeSec * 0.31) * 2.2;
      const ease = 1 - Math.pow(0.0018, dt);

      state.curRX += (state.targetRX + idleRX - state.curRX) * ease;
      state.curRY += (state.targetRY + idleRY - state.curRY) * ease;
      state.curPX += (state.targetPX - state.curPX) * ease;
      state.curPY += (state.targetPY - state.curPY) * ease;
      state.curSpecX += (state.targetSpecX - state.curSpecX) * (ease * 0.85);
      state.curSpecY += (state.targetSpecY - state.curSpecY) * (ease * 0.85);

      root.style.setProperty('--rx', `${state.curRX.toFixed(3)}deg`);
      root.style.setProperty('--ry', `${state.curRY.toFixed(3)}deg`);
      root.style.setProperty('--px', `${state.curPX.toFixed(2)}px`);
      root.style.setProperty('--py', `${state.curPY.toFixed(2)}px`);
      root.style.setProperty('--spec-x', `${state.curSpecX.toFixed(1)}%`);
      root.style.setProperty('--spec-y', `${state.curSpecY.toFixed(1)}%`);
    }

    // Decay firework ambient flash
    state.burstFlash = Math.max(0, state.burstFlash - dt * 1.35);
    root.style.setProperty('--burst-flash', state.burstFlash.toFixed(3));

    if (!state.hasVideo) {
      renderFallbackScene(timeSec);
    }

    updateAndDrawFX(dt, timeSec);
    requestAnimationFrame(tick);
  }

  // --- Boot ---
  function init() {
    initBgStars();
    resizeCanvases();
    initSparkles();
    buildForegroundStars();
    initVideo();
    bindInteractions();

    // Gentle welcome sparkle hint (auto-hides after 7 seconds)
    setTimeout(() => {
      if (!state.hintDismissed) {
        interactionHint.classList.add('is-visible');
      }
    }, 1500);
    setTimeout(() => {
      dismissHint();
    }, 8500);

    // Subtle welcome burst syncing with the entrance of "Samma"
    if (!prefersReducedMotion) {
      setTimeout(() => {
        spawnBurst3D(state.vw * 0.28, state.vh * 0.27, GOLD_PALETTES[0], 0.86, true);
      }, 680);
      setTimeout(() => {
        spawnBurst3D(state.vw * 0.72, state.vh * 0.29, GOLD_PALETTES[1], 0.82, true);
      }, 940);
    }

    requestAnimationFrame((t) => {
      state.lastTime = t;
      tick(t);
    });
  }

  init();
})();
