// Reusable studio-intro splash & delayed loading bar overlay for @artisan/ui.
// Starts pure black (zero flash), uses Web Animations API (compositor-thread opacity)
// for guaranteed silky logo fade-in -> hold -> logo fade-out -> game fade-in,
// and only reveals a loading bar if boot exceeds barDelayMs (default 2000ms).

                                      
                   
                   
                          
                      
                    
                          
                         
                    
                                                                                   
                      
                                                                               
                  
                                                 
                    
                                                  
                     
                                                                                       
                        
                                                                                       
                       
                      
                  
                          
 

                                     
                                                                      
                                                       
                                                                                  
                                  
                                                                                                      
                          
                                                                    
                  
 

/**
 * Computes visual bar progress in [0, 1] combining real load progress and minimum display time.
 */
export function computeSplashProgress(
  loadProgress        ,
  elapsedMs        ,
  minDurationMs        ,
)         {
  const clampedLoad = Math.max(0, Math.min(1, Number.isFinite(loadProgress) ? loadProgress : 0));
  if (minDurationMs <= 0) return clampedLoad;
  const timeT = Math.max(0, Math.min(1, elapsedMs / minDurationMs));
  return Math.min(clampedLoad, timeT);
}

/**
 * Returns true only when loading has not finished yet and elapsedMs >= barDelayMs.
 */
export function shouldRevealSplashBar(
  elapsedMs        ,
  barDelayMs        ,
  finished         ,
)          {
  return !finished && barDelayMs >= 0 && elapsedMs >= barDelayMs;
}

function easeCubic(t        , mode                        )         {
  const c = Math.max(0, Math.min(1, t));
  return mode === 'ease-out' ? 1 - Math.pow(1 - c, 3) : c * c * c;
}

function animateOpacity(
  el             ,
  from        ,
  to        ,
  duration        ,
  easing                        ,
  isCancelled               ,
)                {
  if (duration <= 0 || isCancelled() || typeof requestAnimationFrame !== 'function') {
    el.style.opacity = String(to);
    return Promise.resolve();
  }
  el.style.opacity = String(from);
  return new Promise((resolve) => {
    let elapsed = 0;
    let last = -1;
    const step = (now        )       => {
      if (isCancelled()) {
        el.style.opacity = String(to);
        resolve();
        return;
      }
      if (last < 0) {
        // First rAF paints `from` cleanly before advancing time
        last = now;
        el.style.opacity = String(from);
        requestAnimationFrame(step);
        return;
      }
      // Clamp dt to 50ms so a first-frame GPU compile hitch can never skip the fade
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;
      elapsed += dt;
      const t = Math.min(1, elapsed / duration);
      const val = from + (to - from) * easeCubic(t, easing);
      el.style.opacity = val.toFixed(4);
      if (t >= 1) {
        el.style.opacity = String(to);
        resolve();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(() => requestAnimationFrame(step));
  });
}

function waitMs(ms        , isCancelled               )                {
  if (ms <= 0 || isCancelled()) return Promise.resolve();
  return new Promise((resolve) => {
    const end = performance.now() + ms;
    const tick = ()       => {
      if (isCancelled() || performance.now() >= end) {
        resolve();
        return;
      }
      setTimeout(tick, 16);
    };
    setTimeout(tick, Math.min(16, ms));
  });
}

/**
 * Mounts a customizable full-container startup intro splash overlay.
 * Safe to call before WebGPU or WASM initialization begins.
 */
export function createSplashScreen(options                      = {})                     {
  const {
    logoUrl,
    logoAlt = 'Logo',
    logoMaxWidthPx = 320,
    background = '#000',
    barColor = '#fff',
    barBorderColor = '#fff',
    barBackground = '#111',
    showBar = true,
    barDelayMs = 2000,
    holdMs = 900,
    fadeInMs = 500,
    fadeOutMs = 450,
    revealGameMs = 550,
    showStatus = false,
    allowSkip = true,
    zIndex = 9998,
    container = typeof document !== 'undefined' ? document.body : undefined,
  } = options;

  const startMs = performance.now();
  let targetProgress = 0;
  let loadComplete = false;
  let logoVisible = false;
  let failed = false;
  let skipped = false;
  let disposed = false;
  let rafId = 0;
  let barDelayTimer = 0;

  if (!container || typeof document === 'undefined') {
    return {
      setProgress()       {},
      setError()       { failed = true; },
      async finish()                { loadComplete = true; },
      dispose()       { disposed = true; },
    };
  }

  const root = document.createElement('div');
  root.className = 'artisan-splash';
  root.style.cssText =
    `position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;` +
    `background:${background};z-index:${zIndex};opacity:1;will-change:opacity;` +
    `user-select:none;touch-action:none;font-family:system-ui,sans-serif;`;

  let logoImg                          = null;
  let logoDecodePromise                = Promise.resolve();
  if (logoUrl) {
    logoImg = document.createElement('img');
    logoImg.src = logoUrl;
    logoImg.alt = logoAlt;
    logoImg.style.cssText =
      `width:min(36vw, 42dvh, ${logoMaxWidthPx}px);max-height:42dvh;height:auto;object-fit:contain;` +
      `opacity:0;will-change:opacity;pointer-events:none;user-select:none;`;
    root.appendChild(logoImg);
    logoDecodePromise =
      typeof logoImg.decode === 'function'
        ? logoImg.decode().catch(() => {})
        : new Promise      ((resolve) => {
            if (logoImg .complete) resolve();
            else {
              logoImg .onload = () => resolve();
              logoImg .onerror = () => resolve();
            }
          });
  }

  let barOuter                        = null;
  let barFill                        = null;
  if (showBar) {
    barOuter = document.createElement('div');
    barOuter.style.cssText =
      `width:min(40vw, 300px);height:14px;margin-top:24px;border:2px solid ${barBorderColor};` +
      `background:${barBackground};box-sizing:border-box;opacity:0;will-change:opacity;`;
    barFill = document.createElement('div');
    barFill.style.cssText =
      `width:0%;height:100%;background:${barColor};transition:width 100ms linear;`;
    barOuter.appendChild(barFill);
    root.appendChild(barOuter);
  }

  const statusEl = document.createElement('div');
  statusEl.style.cssText =
    `margin-top:14px;font-size:13px;letter-spacing:0.08em;color:rgba(255,255,255,0.68);` +
    `min-height:18px;text-align:center;max-width:80vw;display:${showStatus ? 'block' : 'none'};`;
  root.appendChild(statusEl);

  container.appendChild(root);

  const cancelled = ()          => disposed || failed || skipped;

  const fadeInLogo = async ()                => {
    if (logoVisible || disposed || !logoImg) return;
    logoVisible = true;
    await logoDecodePromise;
    if (cancelled()) return;
    await animateOpacity(logoImg, 0, 1, fadeInMs, 'ease-out', cancelled);
  };

  const renderBar = ()       => {
    if (disposed || !barFill) return;
    const vis = Math.max(0, Math.min(1, targetProgress));
    barFill.style.width = `${(vis * 100).toFixed(1)}%`;
    if (!loadComplete && !failed) {
      rafId = requestAnimationFrame(renderBar);
    }
  };

  // Only reveal logo + loading bar during boot if boot takes longer than barDelayMs
  if (showBar && barOuter) {
    const outerRef = barOuter;
    const revealIfSlow = ()       => {
      if (disposed || failed) return;
      if (shouldRevealSplashBar(performance.now() - startMs, barDelayMs, loadComplete)) {
        void fadeInLogo();
        void animateOpacity(outerRef, 0, 1, 300, 'ease-out', () => disposed || failed);
        rafId = requestAnimationFrame(renderBar);
      }
    };
    if (barDelayMs === 0) revealIfSlow();
    else barDelayTimer = window.setTimeout(revealIfSlow, barDelayMs);
  }

  const onSkip = ()       => {
    if (allowSkip && !failed) skipped = true;
  };
  const onKeySkip = (e               )       => {
    if (allowSkip && !failed && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
      skipped = true;
    }
  };
  if (allowSkip) {
    root.addEventListener('pointerdown', onSkip);
    window.addEventListener('keydown', onKeySkip);
  }

  const cleanup = ()       => {
    if (disposed) return;
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (barDelayTimer) window.clearTimeout(barDelayTimer);
    if (allowSkip) {
      root.removeEventListener('pointerdown', onSkip);
      window.removeEventListener('keydown', onKeySkip);
    }
    root.remove();
  };

  return {
    setProgress(progress        , status         )       {
      if (disposed || failed) return;
      targetProgress = Math.max(targetProgress, Math.max(0, Math.min(1, progress)));
      if (showStatus && status !== undefined) statusEl.textContent = status;
    },

    setError(message        )       {
      if (disposed) return;
      failed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (barDelayTimer) window.clearTimeout(barDelayTimer);
      statusEl.style.display = 'block';
      statusEl.textContent = message;
      statusEl.style.color = '#ff2a85';
    },

    async finish()                {
      if (disposed || failed) return;
      loadComplete = true;
      targetProgress = 1;
      if (barDelayTimer) {
        window.clearTimeout(barDelayTimer);
        barDelayTimer = 0;
      }
      if (barFill) barFill.style.width = '100%';

      if (holdMs <= 0 && fadeInMs <= 0) {
        cleanup();
        return;
      }

      // 1. Guaranteed silky logo fade-in (Web Animations API)
      if (!cancelled() && logoImg) {
        await fadeInLogo();
        await waitMs(holdMs, cancelled);
      }
      if (disposed || failed) return;

      // 2. Fade logo & bar completely to black
      const outMs = skipped ? 180 : fadeOutMs;
      const outTasks                       = [];
      if (logoImg && Number(getComputedStyle(logoImg).opacity) > 0.01) {
        outTasks.push(
          animateOpacity(
            logoImg,
            Number(getComputedStyle(logoImg).opacity),
            0,
            outMs,
            'ease-in',
            () => disposed || failed,
          ),
        );
      }
      if (barOuter && Number(getComputedStyle(barOuter).opacity) > 0.01) {
        outTasks.push(
          animateOpacity(
            barOuter,
            Number(getComputedStyle(barOuter).opacity),
            0,
            outMs,
            'ease-in',
            () => disposed || failed,
          ),
        );
      }
      if (outTasks.length > 0) await Promise.all(outTasks);
      if (disposed || failed) return;

      if (!skipped) await waitMs(80, () => disposed || failed);
      if (disposed || failed) return;

      // 3. Smoothly fade out black curtain so game/menu fades in
      root.style.pointerEvents = 'none';
      await animateOpacity(root, 1, 0, skipped ? 220 : revealGameMs, 'ease-out', () => disposed || failed);
      cleanup();
    },

    dispose: cleanup,
  };
}
