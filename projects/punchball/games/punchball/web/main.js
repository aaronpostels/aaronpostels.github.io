// Punchball Artisan Port — main entry point
// Combines Q12 deterministic 60Hz sim, AI, WebGPU renderer, controls, and Title/Pause/Score/Countdown UI.

import {
  COUNTDOWN_BEAT_TICKS,
  SHIELD_BASE_Y,
  SHIELD_CENTER_X,
  SHIELD_STEP_Y,
  TICK_RATE,
  cloneRules,
  createDefaultRules,
  createInitialState,
  isMatchPoint,
  resetMatch,
  stepSim,
  toFloat,
                  
                   
                         
                      
} from '../src/sim.js?v=d52a89891c';
import { createAiState, updateAi,                   } from '../src/ai.js?v=d52a89891c';
import { THEME } from '../src/theme.js?v=d52a89891c';
import { ArenaEffects } from './effects.js?v=d52a89891c';
import { InputCollector } from './input.js?v=d52a89891c';
import {
  PunchballOnlineSession,
  getInviteRoomCodeFromSearch,
  sanitizeRoomCode,
} from './net.js?v=d52a89891c';
import { isMobileTouchPrimary } from '../../../packages/runtime/VirtualPad.js?v=d52a89891c';
import { createSplashScreen } from '../../../packages/ui/SplashScreen.js?v=d52a89891c';
import { PunchballRenderer,                    } from './renderer.js?v=d52a89891c';

                                                                 
                                                  

                        
                  
                          
                           
 

const FIXED_DT = 1 / TICK_RATE;
const CAM_HALF_W = 11.2;
const CAM_HALF_H = 6.3;

async function main()                {
  const uiStage = document.getElementById('ui-stage') ;
  const applyStageLayout = ()       => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const scale = Math.min(w / 1920, h / 1080);
    const cssX = (w - 1920 * scale) * 0.5;
    const cssY = (h - 1080 * scale) * 0.5;
    uiStage.style.transform = `translate(${cssX}px, ${cssY}px) scale(${scale})`;
    uiStage.style.visibility = 'visible';
  };
  applyStageLayout();
  window.addEventListener('resize', applyStageLayout);
  window.visualViewport?.addEventListener('resize', applyStageLayout);
  document.addEventListener('fullscreenchange', applyStageLayout);

  // Mobile fullscreen + landscape lock button (hides once in fullscreen — no useless exit button)
  const fsBtn = document.getElementById('btn-fullscreen')                            ;
  const canFullscreen = typeof document.documentElement.requestFullscreen === 'function';
  let touchDetectedForFs = isMobileTouchPrimary(window);
  const updateFsBtn = ()       => {
    if (!fsBtn) return;
    const isFs = Boolean(document.fullscreenElement);
    fsBtn.classList.toggle('visible', touchDetectedForFs && !isFs);
  };
  if (fsBtn && canFullscreen) {
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') {
          touchDetectedForFs = true;
          updateFsBtn();
        }
      },
      { passive: true },
    );
    fsBtn.addEventListener('click', () => {
      void document.documentElement
        .requestFullscreen()
        .then(() => {
          const orient = window.screen.orientation                                                               ;
          return orient?.lock?.('landscape');
        })
        .catch(() => {});
    });
    document.addEventListener('fullscreenchange', updateFsBtn);
    updateFsBtn();
  }

  const autostart = new URLSearchParams(location.search).get('autostart') === '1';
  const splash = createSplashScreen({
    logoUrl: new URL("../../../assets/StartupLogo.png", import.meta.url).href,
    logoAlt: 'Ducklin',
    logoMaxWidthPx: 320,
    background: '#000',
    barColor: '#fff',
    barBorderColor: '#fff',
    barBackground: '#111',
    barDelayMs: 2000,
    fadeInMs: autostart ? 0 : 850,
    holdMs: autostart ? 0 : 900,
    fadeOutMs: autostart ? 0 : 650,
    revealGameMs: autostart ? 0 : 650,
    showStatus: false,
    allowSkip: true,
  });
  document.getElementById('boot-curtain')?.remove();

  const canvas = document.getElementById('c')                     ;
  const renderer = new PunchballRenderer(canvas);

  try {
    splash.setProgress(0.25);
    const svgRes = await fetch(new URL("../../../assets/ArenaHudFrame.svg", import.meta.url).href);
    if (!svgRes.ok) throw new Error(`Failed to fetch ArenaHudFrame.svg: ${svgRes.status}`);
    const svgText = await svgRes.text();

    splash.setProgress(0.65);
    await renderer.init(svgText);
    splash.setProgress(1.0);
    void splash.finish();
  } catch (err) {
    const msg = `Punchball failed to start: ${err instanceof Error ? err.message : String(err)}`;
    splash.setError(msg);
    throw err;
  }

  const controlsHintEl = document.getElementById('controls-hint');
  const syncTouchUiState = (isTouch         )       => {
    document.body.classList.toggle('touch-ui', isTouch);
    if (controlsHintEl) {
      controlsHintEl.textContent = isTouch
        ? 'LEFT SIDE: DRAG TO MOVE & SLIDE UP TO JUMP  •  RIGHT SIDE: TAP / SWIPE JUMP ↔ PUNCH'
        : 'MOVE: A/D or ARROWS  •  JUMP: SPACE/W/UP  •  PUNCH: F / CLICK / ENTER  •  ESC: PAUSE';
    }
  };
  const input = new InputCollector(window, syncTouchUiState);
  syncTouchUiState(input.isTouchModality);
  const sim = createInitialState();
  sim.countdownTicks = 0; // Start attract demo immediately behind menus
  let renderSim                    = sim;
  const fx = new ArenaEffects();
  const leftAi = createAiState('Easy');
  const rightAi = createAiState('Easy');
  const attractLeftAi = createAiState('Hard');
  const attractRightAi = createAiState('Hard');

  let screen              = 'menu';
  let leftChoice               = { kind: 'keyboard', controllerIndex: -1, difficulty: 'Easy' };
  let rightChoice               = { kind: 'ai', controllerIndex: -1, difficulty: 'Easy' };
  let leftAiDiff               = 'Easy';
  let rightAiDiff               = 'Easy';
  let openDiffSlot = -1;
  let lobbyNotice = '';
  let pausedByRemote = false;
  let copiedNoticeUntil = 0;
  let matchRules             = createDefaultRules();
  let remoteDisplayRules             = createDefaultRules();
  let rulesModalOpen = false;
  let lastLeftSpinTick = -100;
  let lastRightSpinTick = -100;
  let prevLeftAtkCd = 0;
  let prevRightAtkCd = 0;
  let winEnteredAtMs = 0;

  // UI DOM elements
  const menuOverlay = document.getElementById('menu-overlay') ;
  const lobbyOverlay = document.getElementById('lobby-overlay') ;
  const pauseOverlay = document.getElementById('pause-overlay') ;
  const winOverlay = document.getElementById('win-overlay') ;
  const rulesOverlay = document.getElementById('rules-overlay') ;
  const pauseTitleEl = document.getElementById('pause-title') ;
  const btnMenuEl = document.getElementById('btn-menu') ;
  const hudLayer = document.getElementById('hud-layer') ;
  const scoreLeftEl = document.getElementById('score-left') ;
  const scoreRightEl = document.getElementById('score-right') ;
  const mpLeftEl = document.getElementById('match-point-left') ;
  const mpRightEl = document.getElementById('match-point-right') ;
  const deuceBannerEl = document.getElementById('deuce-banner') ;
  const youIndicatorEl = document.getElementById('you-indicator') ;
  const countdownEl = document.getElementById('countdown-text') ;
  const logoStack = document.getElementById('logo-stack') ;
  const lobbyLogoStack = document.getElementById('lobby-logo-stack') ;
  const lobbyConnectEl = document.getElementById('lobby-connect') ;
  const lobbyRoomEl = document.getElementById('lobby-room') ;
  const lobbyNoticeEl = document.getElementById('lobby-notice') ;
  const lobbyCodeEl = document.getElementById('lobby-code') ;
  const lobbyStatusEl = document.getElementById('lobby-status') ;
  const lobbyRulesTextEl = document.getElementById('lobby-rules-text') ;
  const lobbyRulesBtn = document.getElementById('btn-lobby-rules') ;
  const joinCodeInput = document.getElementById('join-code-input')                    ;
  const copyInviteBtn = document.getElementById('btn-copy-invite') ;
  const onlineStartBtn = document.getElementById('btn-online-start') ;
  const leaveRoomBtn = document.getElementById('btn-leave-room') ;
  const rulesSummaryBadgeEl = document.getElementById('rules-summary-badge') ;
  const winKickerEl = document.getElementById('win-kicker') ;
  const winTitleEl = document.getElementById('win-title') ;
  const winScoreLeftEl = document.getElementById('win-score-left') ;
  const winScoreRightEl = document.getElementById('win-score-right') ;
  const winWaitNoteEl = document.getElementById('win-wait-note') ;
  const btnRematchEl = document.getElementById('btn-rematch') ;
  const btnWinMenuEl = document.getElementById('btn-win-menu') ;

  const ruleTargetSlider = document.getElementById('rule-target-score')                    ;
  const ruleSpeedSlider = document.getElementById('rule-ball-speed')                    ;
  const ruleDamageSlider = document.getElementById('rule-ball-damage')                    ;
  const ruleRegenSlider = document.getElementById('rule-wall-regen')                    ;
  const ruleGravitySlider = document.getElementById('rule-ball-gravity')                    ;
  const valTargetEl = document.getElementById('val-target-score') ;
  const valWin2El = document.getElementById('val-win-by-two') ;
  const valSpeedEl = document.getElementById('val-ball-speed') ;
  const valDamageEl = document.getElementById('val-ball-damage') ;
  const valRegenEl = document.getElementById('val-wall-regen') ;
  const valGravityEl = document.getElementById('val-ball-gravity') ;
  const btnWin2On = document.getElementById('rule-win2-on') ;
  const btnWin2Off = document.getElementById('rule-win2-off') ;

  // Build 10-layer 3D perspective extruded Punchball logo matching TitleScreen2D.DrawPunchballLogo
  const buildLogoLayers = (container             )       => {
    container.innerHTML = '';
    const depthLayers = 10;
    for (let layer = depthLayers; layer >= 1; layer--) {
      const progress = layer / depthLayers;
      const scale = 1 - progress * depthLayers * 0.0017;
      const dy = (1 - scale) * 260;
      const dx = (1 - scale) * -35;
      const wrap = document.createElement('div');
      wrap.className = 'logo-layer';
      wrap.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${scale.toFixed(4)})`;
      wrap.style.filter = `brightness(${(0.28 - progress * 0.2).toFixed(3)})`;
      wrap.innerHTML = `<img src="${new URL("../../../assets/PunchballLogoPunch.png", import.meta.url).href}" alt="" /><img class="ball-part" src="${new URL("../../../assets/PunchballLogoBall.png", import.meta.url).href}" alt="" />`;
      container.appendChild(wrap);
    }
    const face = document.createElement('div');
    face.className = 'logo-layer logo-face';
    face.innerHTML = `<img src="${new URL("../../../assets/PunchballLogoPunch.png", import.meta.url).href}" alt="PUNCHBALL" /><img class="ball-part" src="${new URL("../../../assets/PunchballLogoBall.png", import.meta.url).href}" alt="" />`;
    container.appendChild(face);
  };
  buildLogoLayers(logoStack);
  buildLogoLayers(lobbyLogoStack);

  // Desktop Pointer Lock (safe gesture-triggered lock; Escape unlock pauses match)
  let pointerLockHandler                      = null;
  let wasPointerLocked = false;

  const setPointerLockEnabled = (enabled         )       => {
    if (pointerLockHandler) {
      canvas.removeEventListener('mousedown', pointerLockHandler);
      pointerLockHandler = null;
    }
    if (enabled && !input.isTouchModality) {
      pointerLockHandler = () => {
        if (document.pointerLockElement === canvas) return;
        try {
          const req = (canvas.requestPointerLock                                            )?.();
          if (req && typeof (req                 ).catch === 'function') {
            (req                 ).catch(() => {});
          }
        } catch {
          // Ignore browsers rejecting pointer lock outside gesture
        }
      };
      canvas.addEventListener('mousedown', pointerLockHandler);
      wasPointerLocked = document.pointerLockElement === canvas;
    } else {
      wasPointerLocked = false;
      if (document.pointerLockElement && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch { /* ignore */ }
      }
    }
  };

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      wasPointerLocked = true;
    } else if (wasPointerLocked && !document.pointerLockElement && screen === 'match') {
      wasPointerLocked = false;
      pauseMatch();
    }
  });

  const choiceLabel = (c              )         => {
    if (c.kind === 'keyboard') return 'KEYBOARD';
    if (c.kind === 'controller') return `CONTROLLER ${c.controllerIndex + 1}`;
    return 'AI';
  };

  const buildChoices = ()                 => {
    const list                 = [{ kind: 'keyboard', controllerIndex: -1, difficulty: 'Normal' }];
    const pads = input.getConnectedGamepads();
    for (let i = 0; i < pads.length; i++) {
      list.push({ kind: 'controller', controllerIndex: i, difficulty: 'Normal' });
    }
    list.push({ kind: 'ai', controllerIndex: -1, difficulty: 'Normal' });
    return list;
  };

  const sameDevice = (a              , b              )          =>
    (a.kind === 'keyboard' && b.kind === 'keyboard') ||
    (a.kind === 'controller' && b.kind === 'controller' && a.controllerIndex === b.controllerIndex);

  const cycleChoice = (slot       , dir        )       => {
    openDiffSlot = -1;
    const choices = buildChoices();
    const cur = slot === 0 ? leftChoice : rightChoice;
    let idx = choices.findIndex(
      (c) => c.kind === cur.kind && (c.kind === 'ai' || c.controllerIndex === cur.controllerIndex),
    );
    if (idx < 0) idx = 0;
    let next = choices[(idx + dir + choices.length) % choices.length] ;
    if (next.kind === 'ai') {
      next = { kind: 'ai', controllerIndex: -1, difficulty: slot === 0 ? leftAiDiff : rightAiDiff };
    }
    const other = slot === 0 ? rightChoice : leftChoice;
    if (sameDevice(next, other)) {
      if (slot === 0) rightChoice = cur;
      else leftChoice = cur;
    }
    if (slot === 0) leftChoice = next;
    else rightChoice = next;
    syncMenuDom();
  };

  const setDifficulty = (slot       , diff              )       => {
    if (slot === 0) {
      leftAiDiff = diff;
      leftChoice = { kind: 'ai', controllerIndex: -1, difficulty: diff };
    } else {
      rightAiDiff = diff;
      rightChoice = { kind: 'ai', controllerIndex: -1, difficulty: diff };
    }
    openDiffSlot = -1;
    syncMenuDom();
  };

  const SCORE_STEPS = [0, 3, 5, 7, 11, 15, 21]         ;

  const formatRulesSummary = (r            )         => {
    const scoreTag = r.targetScore === 0 ? 'ENDLESS' : `${r.targetScore}${r.winByTwo ? ' +2' : ''}`;
    const mods           = [];
    if (r.ballSpeedLevel !== 5) mods.push(`SPD ${r.ballSpeedLevel}`);
    if (r.ballDamageLevel !== 5) mods.push(`DMG ${r.ballDamageLevel}`);
    if (r.wallRegenLevel === 0) mods.push('NO REGEN');
    else if (r.wallRegenLevel !== 5) mods.push(`REGEN ${r.wallRegenLevel}`);
    if (r.ballGravityLevel === 0) mods.push('ZERO-G');
    else if (r.ballGravityLevel !== 5) mods.push(`GRAV ${r.ballGravityLevel}`);
    return mods.length ? `${scoreTag} • ${mods.slice(0, 2).join(' • ')}` : scoreTag;
  };

  const setSliderPct = (inputEl                  )       => {
    const min = Number(inputEl.min || 0);
    const max = Number(inputEl.max || 10);
    const val = Number(inputEl.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    inputEl.style.setProperty('--pct', `${pct.toFixed(1)}%`);
  };

  const syncRulesDom = ()       => {
    rulesOverlay.style.display = rulesModalOpen ? 'flex' : 'none';
    const scoreIdx = Math.max(0, SCORE_STEPS.indexOf(matchRules.targetScore                                ));
    ruleTargetSlider.value = String(scoreIdx);
    setSliderPct(ruleTargetSlider);
    valTargetEl.textContent = matchRules.targetScore === 0 ? '∞' : String(matchRules.targetScore);

    valWin2El.textContent = matchRules.targetScore === 0 ? 'N/A' : matchRules.winByTwo ? 'ON' : 'OFF';
    valWin2El.classList.toggle('off', matchRules.targetScore === 0 || !matchRules.winByTwo);
    btnWin2On.classList.toggle('active', matchRules.winByTwo && matchRules.targetScore > 0);
    btnWin2Off.classList.toggle('active', !matchRules.winByTwo && matchRules.targetScore > 0);

    ruleSpeedSlider.value = String(matchRules.ballSpeedLevel);
    setSliderPct(ruleSpeedSlider);
    valSpeedEl.textContent = String(matchRules.ballSpeedLevel);

    ruleDamageSlider.value = String(matchRules.ballDamageLevel);
    setSliderPct(ruleDamageSlider);
    valDamageEl.textContent = String(matchRules.ballDamageLevel);

    ruleRegenSlider.value = String(matchRules.wallRegenLevel);
    setSliderPct(ruleRegenSlider);
    valRegenEl.textContent = matchRules.wallRegenLevel === 0 ? 'OFF' : String(matchRules.wallRegenLevel);
    valRegenEl.classList.toggle('off', matchRules.wallRegenLevel === 0);

    ruleGravitySlider.value = String(matchRules.ballGravityLevel);
    setSliderPct(ruleGravitySlider);
    valGravityEl.textContent = matchRules.ballGravityLevel === 0 ? 'ZERO-G' : String(matchRules.ballGravityLevel);
    valGravityEl.classList.toggle('off', matchRules.ballGravityLevel === 0);

    rulesSummaryBadgeEl.textContent = formatRulesSummary(matchRules);
    const lobbyRules = netSession.state !== 'disconnected' && !netSession.isHost ? remoteDisplayRules : matchRules;
    lobbyRulesTextEl.textContent = `RULES: ${formatRulesSummary(lobbyRules)}`;
  };

  const syncLobbyDom = ()       => {
    const st = netSession.state;
    const showConnect = st === 'disconnected' || st === 'error';
    lobbyConnectEl.style.display = showConnect ? 'flex' : 'none';
    lobbyRoomEl.style.display = showConnect ? 'none' : 'flex';

    if (showConnect) {
      const msg = st === 'error' ? netSession.lastError : lobbyNotice;
      lobbyNoticeEl.textContent = msg ? msg.toUpperCase() : '';
    } else {
      lobbyCodeEl.textContent = `CODE:  ${netSession.roomCode}`;
      copyInviteBtn.textContent = performance.now() < copiedNoticeUntil ? 'LINK COPIED!' : 'COPY INVITE LINK';
      let statusLine = '';
      if (st === 'connecting') statusLine = 'CONNECTING...';
      else if (st === 'waiting') statusLine = 'WAITING FOR PLAYER 2...';
      else if (st === 'negotiating') statusLine = 'CONNECTING P2P...';
      else if (st === 'ready') {
        statusLine = netSession.isHost
          ? `PLAYER 2 JOINED  [${netSession.transportMode}]`
          : `CONNECTED  [${netSession.transportMode}]  •  WAITING FOR HOST`;
      }
      lobbyStatusEl.textContent = statusLine;
      const canStart = netSession.isHost && st === 'ready';
      onlineStartBtn.style.display = canStart ? 'inline-block' : 'none';
      lobbyRulesBtn.style.display = netSession.isHost ? 'inline-block' : 'none';
      leaveRoomBtn.textContent = canStart ? 'LEAVE' : 'LEAVE ROOM';
      syncRulesDom();
    }
  };

  const syncWinDom = ()       => {
    const w = renderSim.winner;
    if (screen !== 'win' || w < 0) return;
    const rules = renderSim.rules;
    winKickerEl.textContent =
      rules.targetScore > 0
        ? `FIRST TO ${rules.targetScore}${rules.winByTwo ? ' (+2)' : ''}`
        : 'MATCH COMPLETE';
    let label        ;
    if (netSession.inOnlineMatch) {
      const iWon = (netSession.isHost && w === 0) || (!netSession.isHost && w === 1);
      label = iWon ? 'YOU WIN!' : 'OPPONENT WINS';
    } else {
      const winnerChoice = w === 0 ? leftChoice : rightChoice;
      label =
        winnerChoice.kind === 'ai'
          ? `PLAYER ${w + 1} (AI) WINS`
          : `PLAYER ${w + 1} WINS`;
    }
    winTitleEl.textContent = label;
    winTitleEl.className = w === 0 ? 'cyan' : 'pink';
    winScoreLeftEl.textContent = String(renderSim.leftScore);
    winScoreRightEl.textContent = String(renderSim.rightScore);
    const isGuestOnline = netSession.inOnlineMatch && !netSession.isHost;
    btnRematchEl.style.display = isGuestOnline ? 'none' : 'block';
    winWaitNoteEl.style.display = isGuestOnline ? 'block' : 'none';
    btnWinMenuEl.textContent = netSession.inOnlineMatch ? 'RETURN TO LOBBY' : 'RETURN TO MENU';
  };

  const syncMenuDom = ()       => {
    menuOverlay.style.display = screen === 'menu' ? 'flex' : 'none';
    lobbyOverlay.style.display = screen === 'lobby' ? 'flex' : 'none';
    pauseOverlay.style.display = screen === 'paused' ? 'flex' : 'none';
    winOverlay.style.display = screen === 'win' ? 'flex' : 'none';
    hudLayer.style.display = screen === 'match' || screen === 'paused' || screen === 'win' ? 'block' : 'none';

    pauseTitleEl.textContent = pausedByRemote ? 'PAUSED BY OPPONENT' : 'PAUSED';
    btnMenuEl.textContent = netSession.inOnlineMatch ? 'RETURN TO LOBBY' : 'RETURN TO MENU';

    const updatePanel = (slot       , c              )       => {
      const prefix = slot === 0 ? 'p1' : 'p2';
      document.getElementById(`${prefix}-choice`) .textContent = choiceLabel(c);
      const diffWrap = document.getElementById(`${prefix}-diff-wrap`) ;
      diffWrap.style.display = c.kind === 'ai' ? 'flex' : 'none';
      document.getElementById(`${prefix}-diff-btn`) .textContent = `${c.difficulty.toUpperCase()}  ▾`;
      const popup = document.getElementById(`${prefix}-diff-popup`) ;
      popup.style.display = openDiffSlot === slot ? 'flex' : 'none';
    };
    updatePanel(0, leftChoice);
    updatePanel(1, rightChoice);
    syncWinDom();
    syncRulesDom();
  };

  const setScreen = (next             )       => {
    if (next === 'win' && screen !== 'win') winEnteredAtMs = performance.now();
    screen = next;
    input.setMatchActive(screen === 'match');
    syncMenuDom();
    syncLobbyDom();
  };

  const openLobby = ()       => {
    setPointerLockEnabled(false);
    setScreen('lobby');
  };

  const netSession = new PunchballOnlineSession({
    onStateChange: () => {
      if (netSession.isHost && netSession.isConnected) {
        netSession.sendRules(matchRules);
      }
      syncLobbyDom();
    },
    onRemoteRulesChanged: (rules) => {
      remoteDisplayRules = cloneRules(rules);
      syncLobbyDom();
    },
    onRemoteMatchStarted: (rules) => {
      remoteDisplayRules = cloneRules(rules);
      lobbyNotice = '';
      pausedByRemote = false;
      rulesModalOpen = false;
      lastLeftSpinTick = -100;
      lastRightSpinTick = -100;
      prevLeftAtkCd = 0;
      prevRightAtkCd = 0;
      fx.resetForServe();
      if (netSession.rollback) renderSim = netSession.rollback.currentState;
      setScreen('match');
      setPointerLockEnabled(true);
    },
    onRemotePaused: () => {
      if (screen !== 'match') return;
      pausedByRemote = true;
      setPointerLockEnabled(false);
      setScreen('paused');
    },
    onRemoteResumed: () => {
      if (screen !== 'paused') return;
      pausedByRemote = false;
      setScreen('match');
      setPointerLockEnabled(true);
    },
    onRemoteLeftMatch: () => {
      pausedByRemote = false;
      lobbyNotice = 'OPPONENT LEFT THE MATCH';
      openLobby();
    },
    onPeerDisconnectedDuringMatch: () => {
      pausedByRemote = false;
      lobbyNotice = 'OPPONENT DISCONNECTED';
      openLobby();
    },
    onDesync: () => {
      pausedByRemote = false;
      netSession.leaveOnlineMatch(true);
      lobbyNotice = 'VERSION MISMATCH OR DESYNC — REFRESH BOTH DEVICES';
      openLobby();
    },
  });

  window.addEventListener('pagehide', () => {
    netSession.dispose();
  });

  const startMatch = ()       => {
    if (netSession.inOnlineMatch) netSession.stopOnlineMatch();
    pausedByRemote = false;
    rulesModalOpen = false;
    leftAi.difficulty = leftChoice.difficulty;
    rightAi.difficulty = rightChoice.difficulty;
    resetMatch(sim, matchRules);
    renderSim = sim;
    lastLeftSpinTick = -100;
    lastRightSpinTick = -100;
    prevLeftAtkCd = 0;
    prevRightAtkCd = 0;
    fx.resetForServe();
    setScreen('match');
    setPointerLockEnabled(true);
  };

  const startOnlineHostMatch = ()       => {
    if (!netSession.isHost || !netSession.isConnected) return;
    lobbyNotice = '';
    pausedByRemote = false;
    rulesModalOpen = false;
    lastLeftSpinTick = -100;
    lastRightSpinTick = -100;
    prevLeftAtkCd = 0;
    prevRightAtkCd = 0;
    fx.resetForServe();
    if (netSession.startHostMatch(matchRules)) {
      if (netSession.rollback) renderSim = netSession.rollback.currentState;
      setScreen('match');
      setPointerLockEnabled(true);
    }
  };

  const pauseMatch = ()       => {
    if (screen !== 'match') return;
    pausedByRemote = false;
    setPointerLockEnabled(false);
    setScreen('paused');
    if (netSession.inOnlineMatch) netSession.setPaused(true, true);
  };

  const resumeMatch = ()       => {
    if (screen !== 'paused') return;
    pausedByRemote = false;
    setScreen('match');
    setPointerLockEnabled(true);
    if (netSession.inOnlineMatch) netSession.setPaused(false, true);
  };

  const returnFromPause = ()       => {
    pausedByRemote = false;
    setPointerLockEnabled(false);
    if (netSession.inOnlineMatch) {
      netSession.leaveOnlineMatch(true);
      lobbyNotice = '';
      openLobby();
    } else {
      setScreen('menu');
    }
  };

  // Wire menu & pause buttons
  document.getElementById('p1-prev') .addEventListener('click', () => cycleChoice(0, -1));
  document.getElementById('p1-next') .addEventListener('click', () => cycleChoice(0, 1));
  document.getElementById('p2-prev') .addEventListener('click', () => cycleChoice(1, -1));
  document.getElementById('p2-next') .addEventListener('click', () => cycleChoice(1, 1));
  document.getElementById('p1-diff-btn') .addEventListener('click', () => { openDiffSlot = openDiffSlot === 0 ? -1 : 0; syncMenuDom(); });
  document.getElementById('p2-diff-btn') .addEventListener('click', () => { openDiffSlot = openDiffSlot === 1 ? -1 : 1; syncMenuDom(); });
  for (const diff of ['Easy', 'Normal', 'Hard']         ) {
    document.getElementById(`p1-diff-${diff.toLowerCase()}`) .addEventListener('click', () => setDifficulty(0, diff));
    document.getElementById(`p2-diff-${diff.toLowerCase()}`) .addEventListener('click', () => setDifficulty(1, diff));
  }
  document.getElementById('btn-start') .addEventListener('click', startMatch);
  document.getElementById('btn-online') .addEventListener('click', () => {
    lobbyNotice = '';
    openLobby();
  });
  document.getElementById('btn-resume') .addEventListener('click', resumeMatch);
  btnMenuEl.addEventListener('click', returnFromPause);
  btnRematchEl.addEventListener('click', () => {
    if (netSession.inOnlineMatch) startOnlineHostMatch();
    else startMatch();
  });
  btnWinMenuEl.addEventListener('click', returnFromPause);

  // Wire rules modal & sliders
  const applyRulesUpdate = ()       => {
    syncRulesDom();
    if (netSession.isHost && netSession.isConnected) {
      netSession.sendRules(matchRules);
    }
  };
  const openRulesModal = ()       => {
    rulesModalOpen = true;
    openDiffSlot = -1;
    syncMenuDom();
  };
  document.getElementById('btn-rules') .addEventListener('click', openRulesModal);
  lobbyRulesBtn.addEventListener('click', openRulesModal);
  document.getElementById('btn-rules-done') .addEventListener('click', () => {
    rulesModalOpen = false;
    applyRulesUpdate();
  });
  document.getElementById('btn-rules-reset') .addEventListener('click', () => {
    matchRules = createDefaultRules();
    applyRulesUpdate();
  });
  ruleTargetSlider.addEventListener('input', () => {
    const idx = Number(ruleTargetSlider.value);
    matchRules.targetScore = SCORE_STEPS[idx] ?? 11;
    applyRulesUpdate();
  });
  btnWin2On.addEventListener('click', () => {
    matchRules.winByTwo = true;
    applyRulesUpdate();
  });
  btnWin2Off.addEventListener('click', () => {
    matchRules.winByTwo = false;
    applyRulesUpdate();
  });
  ruleSpeedSlider.addEventListener('input', () => {
    matchRules.ballSpeedLevel = Number(ruleSpeedSlider.value);
    applyRulesUpdate();
  });
  ruleDamageSlider.addEventListener('input', () => {
    matchRules.ballDamageLevel = Number(ruleDamageSlider.value);
    applyRulesUpdate();
  });
  ruleRegenSlider.addEventListener('input', () => {
    matchRules.wallRegenLevel = Number(ruleRegenSlider.value);
    applyRulesUpdate();
  });
  ruleGravitySlider.addEventListener('input', () => {
    matchRules.ballGravityLevel = Number(ruleGravitySlider.value);
    applyRulesUpdate();
  });
  for (const btn of document.querySelectorAll                   ('.preset-btn')) {
    btn.addEventListener('click', () => {
      const key = btn.dataset.preset;
      const def = createDefaultRules();
      if (key === 'standard') matchRules = def;
      else if (key === 'turbo') matchRules = { ...def, ballSpeedLevel: 8, ballDamageLevel: 6, wallRegenLevel: 7 };
      else if (key === 'instagib') matchRules = { ...def, targetScore: 7, winByTwo: false, ballSpeedLevel: 7, ballDamageLevel: 10, wallRegenLevel: 2 };
      else if (key === 'zerog') matchRules = { ...def, ballGravityLevel: 0, ballSpeedLevel: 6 };
      else if (key === 'endless') matchRules = { ...def, targetScore: 0 };
      applyRulesUpdate();
    });
  }

  // Wire lobby controls
  document.getElementById('btn-host') .addEventListener('click', () => {
    lobbyNotice = '';
    netSession.hostRoom();
    syncLobbyDom();
  });
  joinCodeInput.addEventListener('input', () => {
    joinCodeInput.value = sanitizeRoomCode(joinCodeInput.value);
  });
  const submitJoin = ()       => {
    lobbyNotice = '';
    const code = sanitizeRoomCode(joinCodeInput.value);
    joinCodeInput.value = code;
    netSession.joinRoom(code);
    syncLobbyDom();
  };
  joinCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitJoin();
  });
  document.getElementById('btn-join') .addEventListener('click', submitJoin);
  copyInviteBtn.addEventListener('click', () => {
    void netSession.copyInviteLink().then((ok) => {
      if (!ok) return;
      copiedNoticeUntil = performance.now() + 2000;
      syncLobbyDom();
      window.setTimeout(() => syncLobbyDom(), 2050);
    });
  });
  onlineStartBtn.addEventListener('click', startOnlineHostMatch);
  leaveRoomBtn.addEventListener('click', () => {
    netSession.disconnect();
    lobbyNotice = '';
    syncLobbyDom();
  });
  document.getElementById('btn-lobby-back') .addEventListener('click', () => {
    netSession.disconnect();
    lobbyNotice = '';
    setScreen('menu');
  });

  // Initial screen: auto-join ?room=XXXX, or ?autostart=1, or main menu
  const inviteCode = getInviteRoomCodeFromSearch(location.search);
  if (inviteCode) {
    joinCodeInput.value = inviteCode;
    openLobby();
    netSession.joinRoom(inviteCode);
  } else if (new URLSearchParams(location.search).get('autostart') === '1') {
    startMatch();
  } else {
    setScreen('menu');
  }

  // Position world-space HUD scores & countdown + scale 1920x1080 UI stage inside the 16:9 letterbox rect
  const updateHudOverlay = (lb               , dpr        )       => {
    const cssX = lb.x / dpr, cssY = lb.y / dpr, cssW = lb.w / dpr, cssH = lb.h / dpr;
    hudLayer.style.left = `${cssX}px`;
    hudLayer.style.top = `${cssY}px`;
    hudLayer.style.width = `${cssW}px`;
    hudLayer.style.height = `${cssH}px`;

    const uiScale = cssW / 1920;
    uiStage.style.transform = `translate(${cssX}px, ${cssY}px) scale(${uiScale})`;

    // World score positions: x = ±0.95, y = 5.8
    const scoreYNorm = 0.5 - 5.8 / (CAM_HALF_H * 2);
    const leftXNorm = 0.5 + -0.95 / (CAM_HALF_W * 2);
    const rightXNorm = 0.5 + 0.95 / (CAM_HALF_W * 2);
    const scoreFontPx = Math.round(cssH * 0.062);

    scoreLeftEl.textContent = String(renderSim.leftScore);
    scoreLeftEl.style.left = `${leftXNorm * 100}%`;
    scoreLeftEl.style.top = `${scoreYNorm * 100}%`;
    scoreLeftEl.style.fontSize = `${scoreFontPx}px`;

    scoreRightEl.textContent = String(renderSim.rightScore);
    scoreRightEl.style.left = `${rightXNorm * 100}%`;
    scoreRightEl.style.top = `${scoreYNorm * 100}%`;
    scoreRightEl.style.fontSize = `${scoreFontPx}px`;

    // Match Point & Deuce signifiers under the top HUD scoreboard
    const showHudBadges = screen === 'match' && renderSim.winner < 0;
    const mpL = showHudBadges && isMatchPoint(renderSim.leftScore, renderSim.rightScore, 0, renderSim.rules);
    const mpR = showHudBadges && isMatchPoint(renderSim.leftScore, renderSim.rightScore, 1, renderSim.rules);
    const isDeuce =
      showHudBadges &&
      renderSim.rules.targetScore > 0 &&
      renderSim.rules.winByTwo &&
      renderSim.leftScore >= renderSim.rules.targetScore - 1 &&
      renderSim.leftScore === renderSim.rightScore;

    scoreLeftEl.classList.toggle('match-point', mpL);
    scoreRightEl.classList.toggle('match-point', mpR);

    const pillTop = `${(scoreYNorm + 0.056) * 100}%`;
    const pillFontPx = Math.max(10, Math.round(cssH * 0.017));

    mpLeftEl.style.display = mpL ? 'block' : 'none';
    if (mpL) {
      mpLeftEl.textContent = renderSim.leftScore > renderSim.rules.targetScore - 1 ? 'ADV • MATCH PT' : 'MATCH POINT';
      mpLeftEl.style.left = `${(leftXNorm - 0.03) * 100}%`;
      mpLeftEl.style.top = pillTop;
      mpLeftEl.style.fontSize = `${pillFontPx}px`;
    }

    mpRightEl.style.display = mpR ? 'block' : 'none';
    if (mpR) {
      mpRightEl.textContent = renderSim.rightScore > renderSim.rules.targetScore - 1 ? 'ADV • MATCH PT' : 'MATCH POINT';
      mpRightEl.style.left = `${(rightXNorm + 0.03) * 100}%`;
      mpRightEl.style.top = pillTop;
      mpRightEl.style.fontSize = `${pillFontPx}px`;
    }

    deuceBannerEl.style.display = isDeuce ? 'block' : 'none';
    if (isDeuce) {
      deuceBannerEl.style.left = '50%';
      deuceBannerEl.style.top = pillTop;
      deuceBannerEl.style.fontSize = `${pillFontPx}px`;
    }

    // "YOU" + pulsing arrow over local player ONLY at match kickoff (first ~4s, fades smoothly)
    let localSide             = -1;
    if (showHudBadges && renderSim.tick < 240) {
      if (netSession.inOnlineMatch) {
        localSide = netSession.isHost ? 0 : 1;
      } else if (leftChoice.kind !== 'ai' && rightChoice.kind === 'ai') {
        localSide = 0;
      } else if (rightChoice.kind !== 'ai' && leftChoice.kind === 'ai') {
        localSide = 1;
      }
    }
    const youAlpha = localSide >= 0 ? Math.min(1, (240 - renderSim.tick) / 40) : 0;
    if (youAlpha > 0.01 && localSide >= 0) {
      const pState = localSide === 0 ? renderSim.left : renderSim.right;
      const px = toFloat(pState.posX);
      const py = toFloat(pState.posY);
      const linX = px / (CAM_HALF_W * 2);
      const linY = -(py + 1.25) / (CAM_HALF_H * 2);
      const linPlayerY = -py / (CAM_HALF_H * 2);
      // Match screen_effect.wgsl CRT barrel warp using player's X/Y so arrow aligns dead-center above player
      let wx = linX;
      let wyP = linPlayerY;
      let wy = linY;
      for (let i = 0; i < 2; i++) {
        wx = linX / (1 + 0.07 * (wx * wx + wyP * wyP));
        wyP = linPlayerY / (1 + 0.07 * (wx * wx + wyP * wyP));
        wy = linY / (1 + 0.07 * (wx * wx + wy * wy));
      }
      youIndicatorEl.style.display = 'flex';
      youIndicatorEl.className = localSide === 0 ? 'cyan' : 'pink';
      youIndicatorEl.style.left = `${(0.5 + wx) * 100}%`;
      youIndicatorEl.style.top = `${(0.5 + wy) * 100}%`;
      youIndicatorEl.style.opacity = youAlpha.toFixed(2);
      youIndicatorEl.style.fontSize = `${Math.max(12, Math.round(cssH * 0.024))}px`;
    } else {
      youIndicatorEl.style.display = 'none';
    }

    if (renderSim.countdownTicks > 0 && screen === 'match') {
      let label        ;
      let progress        ;
      if (renderSim.countdownTicks > COUNTDOWN_BEAT_TICKS * 2) {
        label = '3';
        progress = (renderSim.countdownTicks - COUNTDOWN_BEAT_TICKS * 2) / COUNTDOWN_BEAT_TICKS;
      } else if (renderSim.countdownTicks > COUNTDOWN_BEAT_TICKS) {
        label = '2';
        progress = (renderSim.countdownTicks - COUNTDOWN_BEAT_TICKS) / COUNTDOWN_BEAT_TICKS;
      } else {
        label = '1';
        progress = renderSim.countdownTicks / COUNTDOWN_BEAT_TICKS;
      }
      const anim = 1 - progress;
      const smooth = anim * anim * (3 - 2 * anim);
      const punchScale = 1.24 + (1.0 - 1.24) * smooth;
      const alpha = Math.max(0, Math.min(1, progress * 1.8));
      countdownEl.style.display = 'block';
      countdownEl.textContent = label;
      countdownEl.style.color = renderSim.servingSide === 0 ? '#00e5ff' : '#ff2a85';
      countdownEl.style.opacity = String(alpha * 0.98);
      countdownEl.style.fontSize = `${Math.round(cssH * 0.078 * punchScale)}px`;
    } else {
      countdownEl.style.display = 'none';
    }
  };

  // --- Main loop ---
  let lastMs = performance.now();
  let unscaledTime = 0;
  let gameTime = 0;
  let accumulator = 0;

  // Latch edge-triggered punch presses across 120Hz/144Hz render frames and rollback stalls
  // so input.endFrame() never wipes an attack before a 60Hz sim tick consumes it.
  let latchedLeftAttack = false;
  let latchedRightAttack = false;
  let latchedOnlineAttack = false;

  const readPlayerInput = (slot       , choice              , nowSec        )              => {
    if (choice.kind === 'ai') {
      return updateAi(slot === 0 ? leftAi : rightAi, sim, slot, nowSec);
    }
    const base =
      choice.kind === 'controller'
        ? input.readGamepad(choice.controllerIndex)
        : input.readKeyboard(0, screen === 'match');
    const latched = slot === 0 ? latchedLeftAttack : latchedRightAttack;
    if (slot === 0) latchedLeftAttack = false;
    else latchedRightAttack = false;
    return {
      moveDir: base.moveDir,
      jumpHeld: base.jumpHeld,
      attackPressed: base.attackPressed || latched,
      ...(base.downHeld ? { downHeld: true } : {}),
    };
  };

  const readLocalOnlineInput = ()              => {
    const kb = input.readKeyboard(0, screen === 'match');
    const latched = latchedOnlineAttack;
    latchedOnlineAttack = false;
    if (input.getConnectedGamepads().length > 0) {
      const gp = input.readGamepad(0);
      return {
        moveDir: kb.moveDir !== 0 ? kb.moveDir : gp.moveDir,
        jumpHeld: kb.jumpHeld || gp.jumpHeld,
        attackPressed: kb.attackPressed || gp.attackPressed || latched,
        ...(kb.downHeld || gp.downHeld ? { downHeld: true } : {}),
      };
    }
    return {
      moveDir: kb.moveDir,
      jumpHeld: kb.jumpHeld,
      attackPressed: kb.attackPressed || latched,
      ...(kb.downHeld ? { downHeld: true } : {}),
    };
  };

  const triggerAttackSpin = (isLeft         , facing        , tick        )       => {
    if (isLeft) {
      lastLeftSpinTick = tick;
      fx.leftVisual.attackTargetAngle = fx.leftVisual.attackAngle - facing * 180;
      fx.leftVisual.attackPulse = 0.24;
    } else {
      lastRightSpinTick = tick;
      fx.rightVisual.attackTargetAngle = fx.rightVisual.attackAngle - facing * 180;
      fx.rightVisual.attackPulse = 0.24;
    }
  };

  const routeSimEvents = (state                   , ev                )       => {
    if (ev.leftAttackStarted) {
      triggerAttackSpin(true, state.left.facing, state.tick);
    }
    if (ev.rightAttackStarted) {
      triggerAttackSpin(false, state.right.facing, state.tick);
    }
    if (ev.leftJumped) fx.leftVisual.jumpPulse = 0.18;
    if (ev.rightJumped) fx.rightVisual.jumpPulse = 0.18;

    if (ev.ballHit) {
      const col = ev.ballHitOwner === 0 ? THEME.cyanAccent : THEME.pinkAccent;
      fx.notifyBallHit(
        toFloat(ev.ballHitX), toFloat(ev.ballHitY), col,
        toFloat(ev.ballHitSpeed), ev.ballHitDirX, ev.ballHitDirY,
      );
      if (netSession.inOnlineMatch) fx.hitStopRemaining = 0;
    }
    if (ev.arenaImpact) {
      const col = state.ball.owner === 0 ? THEME.cyanAccent : state.ball.owner === 1 ? THEME.pinkAccent : THEME.neutralAccent;
      fx.notifyArenaImpact(
        toFloat(ev.arenaImpactX), toFloat(ev.arenaImpactY), col,
        toFloat(ev.arenaImpactSpeed), ev.arenaImpactNx, ev.arenaImpactNy,
      );
    }
    if (ev.shieldImpact) {
      const col = ev.shieldImpactSide === 0 ? THEME.cyanAccent : THEME.pinkAccent;
      fx.notifyShieldImpact(
        toFloat(ev.shieldImpactX), toFloat(ev.shieldImpactY), col,
        toFloat(ev.shieldImpactSpeed), ev.shieldImpactNx, ev.shieldImpactNy,
      );
    }
    if (ev.brokenBlocksMask !== 0) {
      for (let i = 0; i < 10; i++) {
        if ((ev.brokenBlocksMask & (1 << i)) === 0) continue;
        const isLeft = i < 5;
        const idx = isLeft ? i : i - 5;
        const bx = (isLeft ? -1 : 1) * toFloat(SHIELD_CENTER_X);
        const by = toFloat(SHIELD_BASE_Y + idx * SHIELD_STEP_Y);
        fx.notifyWallBroken(bx, by, isLeft ? THEME.cyanAccent : THEME.pinkAccent, isLeft ? 1 : -1, 0);
      }
    }
    if (ev.goalScored) {
      const col = ev.goalSideHit === 0 ? THEME.pinkAccent : THEME.cyanAccent;
      fx.notifyGoal(toFloat(ev.goalX), toFloat(ev.goalY), col);
    }
    if (ev.positionsReset) {
      fx.resetForServe();
    }
  };

  const frame = (nowMs        )       => {
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    unscaledTime += rawDt;

    const pausePressed = input.wasKeyPressed('Escape') || input.anyGamepadButtonPressed(9);
    if (rulesModalOpen) {
      if (input.wasKeyPressed('Escape')) {
        rulesModalOpen = false;
        applyRulesUpdate();
      }
    } else if (screen === 'menu') {
      if (input.wasKeyPressed('KeyQ')) cycleChoice(0, -1);
      if (input.wasKeyPressed('KeyE')) cycleChoice(0, 1);
      if (input.wasKeyPressed('ArrowLeft')) cycleChoice(1, -1);
      if (input.wasKeyPressed('ArrowRight')) cycleChoice(1, 1);
      if (input.wasKeyPressed('Enter') || input.wasKeyPressed('Space') || input.anyGamepadButtonPressed(0)) {
        startMatch();
      }
    } else if (screen === 'lobby') {
      if (input.wasKeyPressed('Escape')) {
        netSession.disconnect();
        lobbyNotice = '';
        setScreen('menu');
      }
    } else if (screen === 'match') {
      if (pausePressed) pauseMatch();
      if (!netSession.inOnlineMatch) {
        if (input.wasKeyPressed('Digit1')) { leftAi.difficulty = rightAi.difficulty = 'Easy'; }
        if (input.wasKeyPressed('Digit2')) { leftAi.difficulty = rightAi.difficulty = 'Normal'; }
        if (input.wasKeyPressed('Digit3')) { leftAi.difficulty = rightAi.difficulty = 'Hard'; }
      }
    } else if (screen === 'paused') {
      if (pausePressed) resumeMatch();
    } else if (screen === 'win') {
      // Never restart on Space (Jump) and guard Enter/Escape briefly against end-of-match key presses
      if (performance.now() - winEnteredAtMs > 800) {
        if (input.wasKeyPressed('Escape')) returnFromPause();
        if (input.wasKeyPressed('Enter') && (!netSession.inOnlineMatch || netSession.isHost)) {
          if (netSession.inOnlineMatch) startOnlineHostMatch();
          else startMatch();
        }
      }
    }

    let dtGame = 0;
    if (screen === 'menu' || (screen === 'lobby' && netSession.state !== 'negotiating')) {
      // Live Hard vs Hard AI attract demo in the blurred menu background
      fx.hitStopRemaining = 0;
      dtGame = rawDt;
      gameTime += rawDt;
      accumulator += rawDt;
      renderSim = sim;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < 4) {
        accumulator -= FIXED_DT;
        steps++;
        if (sim.winner >= 0) {
          resetMatch(sim);
          sim.countdownTicks = 0;
        }
        if (sim.countdownTicks > 0) sim.countdownTicks = 0;
        const lIn = updateAi(attractLeftAi, sim, 0, unscaledTime);
        const rIn = updateAi(attractRightAi, sim, 1, unscaledTime);
        const ev = stepSim(sim, lIn, rIn);
        routeSimEvents(sim, ev);
        // Keep background attract calm behind menu UI
        fx.hitStopRemaining = 0;
        fx.flashAlpha *= 0.25;
        fx.trauma *= 0.35;
        fx.glitchTimer = 0;
      }
    } else if (screen === 'match') {
      // Sample attack edges every render frame before input.endFrame() clears them
      if (netSession.inOnlineMatch) {
        const kb = input.readKeyboard(0, true);
        const gpAtk = input.getConnectedGamepads().length > 0 && input.readGamepad(0).attackPressed;
        if (kb.attackPressed || gpAtk) latchedOnlineAttack = true;
      } else {
        if (leftChoice.kind === 'keyboard' && input.readKeyboard(0, true).attackPressed) latchedLeftAttack = true;
        else if (leftChoice.kind === 'controller' && input.readGamepad(leftChoice.controllerIndex).attackPressed) latchedLeftAttack = true;
        if (rightChoice.kind === 'keyboard' && input.readKeyboard(0, true).attackPressed) latchedRightAttack = true;
        else if (rightChoice.kind === 'controller' && input.readGamepad(rightChoice.controllerIndex).attackPressed) latchedRightAttack = true;
      }

      if (netSession.inOnlineMatch) {
        fx.hitStopRemaining = 0;
        dtGame = rawDt;
        gameTime += rawDt;
        const onlineState = netSession.stepOnlineFrame(
          rawDt,
          readLocalOnlineInput,
          (ev) => routeSimEvents(renderSim, ev),
        );
        if (onlineState) renderSim = onlineState;
        // Cooldown rising-edge fallback ensures remote attack animation is always visible after rollbacks
        if (renderSim.left.attackCooldownTicks > prevLeftAtkCd && renderSim.tick - lastLeftSpinTick > 6) {
          triggerAttackSpin(true, renderSim.left.facing, renderSim.tick);
        }
        if (renderSim.right.attackCooldownTicks > prevRightAtkCd && renderSim.tick - lastRightSpinTick > 6) {
          triggerAttackSpin(false, renderSim.right.facing, renderSim.tick);
        }
        prevLeftAtkCd = renderSim.left.attackCooldownTicks;
        prevRightAtkCd = renderSim.right.attackCooldownTicks;
      } else if (fx.hitStopRemaining > 0) {
        fx.hitStopRemaining = Math.max(0, fx.hitStopRemaining - rawDt);
      } else {
        dtGame = rawDt;
        gameTime += rawDt;
        accumulator += rawDt;
        renderSim = sim;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < 4) {
          accumulator -= FIXED_DT;
          steps++;
          const lIn = readPlayerInput(0, leftChoice, unscaledTime);
          const rIn = readPlayerInput(1, rightChoice, unscaledTime);
          const ev = stepSim(sim, lIn, rIn);
          routeSimEvents(sim, ev);
        }
      }

      if (renderSim.winner >= 0) {
        setPointerLockEnabled(false);
        setScreen('win');
      }
    } else if (screen === 'win' && netSession.inOnlineMatch && netSession.rollback) {
      // Keep advancing / checking online rollback in case final frame needed rollback correction
      const onlineState = netSession.stepOnlineFrame(
        rawDt,
        () => ({ moveDir: 0, jumpHeld: false, attackPressed: false }),
        () => {},
      );
      if (onlineState) {
        renderSim = onlineState;
        if (renderSim.winner < 0) {
          setScreen('match');
          setPointerLockEnabled(true);
        }
      }
    }

    const { camX, camY, camRotRad, glitchIntensity } = fx.update(rawDt, unscaledTime);
    const menuFx = screen === 'menu' || screen === 'lobby' ? 1 : 0;
    const lb = renderer.render(renderSim, fx, unscaledTime, gameTime, dtGame, camX, camY, camRotRad, glitchIntensity, menuFx);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    updateHudOverlay(lb, dpr);

    input.endFrame();
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

main().catch((err) => {
  const el = document.getElementById('boot-status');
  if (el) {
    el.style.display = 'block';
    el.className = 'err';
    el.textContent = `Punchball failed to start: ${err instanceof Error ? err.message : String(err)}`;
  }
  console.error(err);
});
