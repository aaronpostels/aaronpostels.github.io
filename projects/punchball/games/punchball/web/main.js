import { COUNTDOWN_BEAT_TICKS, SHIELD_BASE_Y, SHIELD_CENTER_X, SHIELD_STEP_Y, TICK_RATE, createInitialState, resetMatch, stepSim, toFloat } from '../src/sim.js';
import { createAiState, updateAi } from '../src/ai.js';
import { THEME } from '../src/theme.js';
import { ArenaEffects } from './effects.js';
import { InputCollector } from './input.js';
import { PunchballOnlineSession, getInviteRoomCodeFromSearch, sanitizeRoomCode } from './net.js';
import { isMobileTouchPrimary } from '../../../packages/runtime/VirtualPad.js';
import { createSplashScreen } from '../../../packages/ui/SplashScreen.js';
import { PunchballRenderer } from './renderer.js';
const FIXED_DT = 1 / TICK_RATE;
const CAM_HALF_W = 11.2;
const CAM_HALF_H = 6.3;
async function main() {
    const uiStage = document.getElementById('ui-stage');
    const applyStageLayout = ()=>{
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
    const fsBtn = document.getElementById('btn-fullscreen');
    const canFullscreen = typeof document.documentElement.requestFullscreen === 'function';
    let touchDetectedForFs = isMobileTouchPrimary(window);
    const updateFsBtn = ()=>{
        if (!fsBtn) return;
        const isFs = Boolean(document.fullscreenElement);
        fsBtn.classList.toggle('visible', touchDetectedForFs && !isFs);
    };
    if (fsBtn && canFullscreen) {
        window.addEventListener('pointerdown', (e)=>{
            if (e.pointerType === 'touch') {
                touchDetectedForFs = true;
                updateFsBtn();
            }
        }, {
            passive: true
        });
        fsBtn.addEventListener('click', ()=>{
            void document.documentElement.requestFullscreen().then(()=>{
                const orient = window.screen.orientation;
                return orient?.lock?.('landscape');
            }).catch(()=>{});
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
        allowSkip: true
    });
    document.getElementById('boot-curtain')?.remove();
    const canvas = document.getElementById('c');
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
    const input = new InputCollector(window);
    const sim = createInitialState();
    sim.countdownTicks = 0;
    let renderSim = sim;
    const fx = new ArenaEffects();
    const leftAi = createAiState('Easy');
    const rightAi = createAiState('Easy');
    const attractLeftAi = createAiState('Hard');
    const attractRightAi = createAiState('Hard');
    let screen = 'menu';
    let leftChoice = {
        kind: 'keyboard',
        controllerIndex: -1,
        difficulty: 'Easy'
    };
    let rightChoice = {
        kind: 'ai',
        controllerIndex: -1,
        difficulty: 'Easy'
    };
    let leftAiDiff = 'Easy';
    let rightAiDiff = 'Easy';
    let openDiffSlot = -1;
    let lobbyNotice = '';
    let pausedByRemote = false;
    let copiedNoticeUntil = 0;
    const menuOverlay = document.getElementById('menu-overlay');
    const lobbyOverlay = document.getElementById('lobby-overlay');
    const pauseOverlay = document.getElementById('pause-overlay');
    const pauseTitleEl = document.getElementById('pause-title');
    const btnMenuEl = document.getElementById('btn-menu');
    const hudLayer = document.getElementById('hud-layer');
    const scoreLeftEl = document.getElementById('score-left');
    const scoreRightEl = document.getElementById('score-right');
    const countdownEl = document.getElementById('countdown-text');
    const logoStack = document.getElementById('logo-stack');
    const lobbyLogoStack = document.getElementById('lobby-logo-stack');
    const lobbyConnectEl = document.getElementById('lobby-connect');
    const lobbyRoomEl = document.getElementById('lobby-room');
    const lobbyNoticeEl = document.getElementById('lobby-notice');
    const lobbyCodeEl = document.getElementById('lobby-code');
    const lobbyStatusEl = document.getElementById('lobby-status');
    const joinCodeInput = document.getElementById('join-code-input');
    const copyInviteBtn = document.getElementById('btn-copy-invite');
    const onlineStartBtn = document.getElementById('btn-online-start');
    const leaveRoomBtn = document.getElementById('btn-leave-room');
    const buildLogoLayers = (container)=>{
        container.innerHTML = '';
        const depthLayers = 10;
        for(let layer = depthLayers; layer >= 1; layer--){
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
    let pointerLockHandler = null;
    let wasPointerLocked = false;
    const setPointerLockEnabled = (enabled)=>{
        if (pointerLockHandler) {
            canvas.removeEventListener('mousedown', pointerLockHandler);
            pointerLockHandler = null;
        }
        if (enabled && !input.isTouchModality) {
            pointerLockHandler = ()=>{
                if (document.pointerLockElement === canvas) return;
                try {
                    const req = canvas.requestPointerLock?.();
                    if (req && typeof req.catch === 'function') {
                        req.catch(()=>{});
                    }
                } catch  {}
            };
            canvas.addEventListener('mousedown', pointerLockHandler);
            wasPointerLocked = document.pointerLockElement === canvas;
        } else {
            wasPointerLocked = false;
            if (document.pointerLockElement && document.exitPointerLock) {
                try {
                    document.exitPointerLock();
                } catch  {}
            }
        }
    };
    document.addEventListener('pointerlockchange', ()=>{
        if (document.pointerLockElement === canvas) {
            wasPointerLocked = true;
        } else if (wasPointerLocked && !document.pointerLockElement && screen === 'match') {
            wasPointerLocked = false;
            pauseMatch();
        }
    });
    const choiceLabel = (c)=>{
        if (c.kind === 'keyboard') return 'KEYBOARD';
        if (c.kind === 'controller') return `CONTROLLER ${c.controllerIndex + 1}`;
        return 'AI';
    };
    const buildChoices = ()=>{
        const list = [
            {
                kind: 'keyboard',
                controllerIndex: -1,
                difficulty: 'Normal'
            }
        ];
        const pads = input.getConnectedGamepads();
        for(let i = 0; i < pads.length; i++){
            list.push({
                kind: 'controller',
                controllerIndex: i,
                difficulty: 'Normal'
            });
        }
        list.push({
            kind: 'ai',
            controllerIndex: -1,
            difficulty: 'Normal'
        });
        return list;
    };
    const sameDevice = (a, b)=>a.kind === 'keyboard' && b.kind === 'keyboard' || a.kind === 'controller' && b.kind === 'controller' && a.controllerIndex === b.controllerIndex;
    const cycleChoice = (slot, dir)=>{
        openDiffSlot = -1;
        const choices = buildChoices();
        const cur = slot === 0 ? leftChoice : rightChoice;
        let idx = choices.findIndex((c)=>c.kind === cur.kind && (c.kind === 'ai' || c.controllerIndex === cur.controllerIndex));
        if (idx < 0) idx = 0;
        let next = choices[(idx + dir + choices.length) % choices.length];
        if (next.kind === 'ai') {
            next = {
                kind: 'ai',
                controllerIndex: -1,
                difficulty: slot === 0 ? leftAiDiff : rightAiDiff
            };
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
    const setDifficulty = (slot, diff)=>{
        if (slot === 0) {
            leftAiDiff = diff;
            leftChoice = {
                kind: 'ai',
                controllerIndex: -1,
                difficulty: diff
            };
        } else {
            rightAiDiff = diff;
            rightChoice = {
                kind: 'ai',
                controllerIndex: -1,
                difficulty: diff
            };
        }
        openDiffSlot = -1;
        syncMenuDom();
    };
    const syncLobbyDom = ()=>{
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
                statusLine = netSession.isHost ? `PLAYER 2 JOINED  [${netSession.transportMode}]` : `CONNECTED  [${netSession.transportMode}]  •  WAITING FOR HOST`;
            }
            lobbyStatusEl.textContent = statusLine;
            const canStart = netSession.isHost && st === 'ready';
            onlineStartBtn.style.display = canStart ? 'inline-block' : 'none';
            leaveRoomBtn.textContent = canStart ? 'LEAVE' : 'LEAVE ROOM';
        }
    };
    const syncMenuDom = ()=>{
        menuOverlay.style.display = screen === 'menu' ? 'flex' : 'none';
        lobbyOverlay.style.display = screen === 'lobby' ? 'flex' : 'none';
        pauseOverlay.style.display = screen === 'paused' ? 'flex' : 'none';
        hudLayer.style.display = screen === 'match' || screen === 'paused' ? 'block' : 'none';
        pauseTitleEl.textContent = pausedByRemote ? 'PAUSED BY OPPONENT' : 'PAUSED';
        btnMenuEl.textContent = netSession.inOnlineMatch ? 'RETURN TO LOBBY' : 'RETURN TO MENU';
        const updatePanel = (slot, c)=>{
            const prefix = slot === 0 ? 'p1' : 'p2';
            document.getElementById(`${prefix}-choice`).textContent = choiceLabel(c);
            const diffWrap = document.getElementById(`${prefix}-diff-wrap`);
            diffWrap.style.display = c.kind === 'ai' ? 'flex' : 'none';
            document.getElementById(`${prefix}-diff-btn`).textContent = `${c.difficulty.toUpperCase()}  ▾`;
            const popup = document.getElementById(`${prefix}-diff-popup`);
            popup.style.display = openDiffSlot === slot ? 'flex' : 'none';
        };
        updatePanel(0, leftChoice);
        updatePanel(1, rightChoice);
    };
    const setScreen = (next)=>{
        screen = next;
        input.setMatchActive(screen === 'match');
        syncMenuDom();
        syncLobbyDom();
    };
    const openLobby = ()=>{
        setPointerLockEnabled(false);
        setScreen('lobby');
    };
    const netSession = new PunchballOnlineSession({
        onStateChange: ()=>{
            syncLobbyDom();
        },
        onRemoteMatchStarted: ()=>{
            lobbyNotice = '';
            pausedByRemote = false;
            fx.resetForServe();
            setScreen('match');
            setPointerLockEnabled(true);
        },
        onRemotePaused: ()=>{
            if (screen !== 'match') return;
            pausedByRemote = true;
            setPointerLockEnabled(false);
            setScreen('paused');
        },
        onRemoteResumed: ()=>{
            if (screen !== 'paused') return;
            pausedByRemote = false;
            setScreen('match');
            setPointerLockEnabled(true);
        },
        onRemoteLeftMatch: ()=>{
            pausedByRemote = false;
            lobbyNotice = 'OPPONENT LEFT THE MATCH';
            openLobby();
        },
        onPeerDisconnectedDuringMatch: ()=>{
            pausedByRemote = false;
            lobbyNotice = 'OPPONENT DISCONNECTED';
            openLobby();
        }
    });
    window.addEventListener('pagehide', ()=>{
        netSession.dispose();
    });
    const startMatch = ()=>{
        if (netSession.inOnlineMatch) netSession.stopOnlineMatch();
        pausedByRemote = false;
        leftAi.difficulty = leftChoice.difficulty;
        rightAi.difficulty = rightChoice.difficulty;
        resetMatch(sim);
        renderSim = sim;
        fx.resetForServe();
        setScreen('match');
        setPointerLockEnabled(true);
    };
    const startOnlineHostMatch = ()=>{
        if (!netSession.isHost || !netSession.isConnected) return;
        lobbyNotice = '';
        pausedByRemote = false;
        fx.resetForServe();
        if (netSession.startHostMatch()) {
            setScreen('match');
            setPointerLockEnabled(true);
        }
    };
    const pauseMatch = ()=>{
        if (screen !== 'match') return;
        pausedByRemote = false;
        setPointerLockEnabled(false);
        setScreen('paused');
        if (netSession.inOnlineMatch) netSession.setPaused(true, true);
    };
    const resumeMatch = ()=>{
        if (screen !== 'paused') return;
        pausedByRemote = false;
        setScreen('match');
        setPointerLockEnabled(true);
        if (netSession.inOnlineMatch) netSession.setPaused(false, true);
    };
    const returnFromPause = ()=>{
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
    document.getElementById('p1-prev').addEventListener('click', ()=>cycleChoice(0, -1));
    document.getElementById('p1-next').addEventListener('click', ()=>cycleChoice(0, 1));
    document.getElementById('p2-prev').addEventListener('click', ()=>cycleChoice(1, -1));
    document.getElementById('p2-next').addEventListener('click', ()=>cycleChoice(1, 1));
    document.getElementById('p1-diff-btn').addEventListener('click', ()=>{
        openDiffSlot = openDiffSlot === 0 ? -1 : 0;
        syncMenuDom();
    });
    document.getElementById('p2-diff-btn').addEventListener('click', ()=>{
        openDiffSlot = openDiffSlot === 1 ? -1 : 1;
        syncMenuDom();
    });
    for (const diff of [
        'Easy',
        'Normal',
        'Hard'
    ]){
        document.getElementById(`p1-diff-${diff.toLowerCase()}`).addEventListener('click', ()=>setDifficulty(0, diff));
        document.getElementById(`p2-diff-${diff.toLowerCase()}`).addEventListener('click', ()=>setDifficulty(1, diff));
    }
    document.getElementById('btn-start').addEventListener('click', startMatch);
    document.getElementById('btn-online').addEventListener('click', ()=>{
        lobbyNotice = '';
        openLobby();
    });
    document.getElementById('btn-resume').addEventListener('click', resumeMatch);
    btnMenuEl.addEventListener('click', returnFromPause);
    document.getElementById('btn-host').addEventListener('click', ()=>{
        lobbyNotice = '';
        netSession.hostRoom();
        syncLobbyDom();
    });
    joinCodeInput.addEventListener('input', ()=>{
        joinCodeInput.value = sanitizeRoomCode(joinCodeInput.value);
    });
    const submitJoin = ()=>{
        lobbyNotice = '';
        const code = sanitizeRoomCode(joinCodeInput.value);
        joinCodeInput.value = code;
        netSession.joinRoom(code);
        syncLobbyDom();
    };
    joinCodeInput.addEventListener('keydown', (e)=>{
        if (e.key === 'Enter') submitJoin();
    });
    document.getElementById('btn-join').addEventListener('click', submitJoin);
    copyInviteBtn.addEventListener('click', ()=>{
        void netSession.copyInviteLink().then((ok)=>{
            if (!ok) return;
            copiedNoticeUntil = performance.now() + 2000;
            syncLobbyDom();
            window.setTimeout(()=>syncLobbyDom(), 2050);
        });
    });
    onlineStartBtn.addEventListener('click', startOnlineHostMatch);
    leaveRoomBtn.addEventListener('click', ()=>{
        netSession.disconnect();
        lobbyNotice = '';
        syncLobbyDom();
    });
    document.getElementById('btn-lobby-back').addEventListener('click', ()=>{
        netSession.disconnect();
        lobbyNotice = '';
        setScreen('menu');
    });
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
    const updateHudOverlay = (lb, dpr)=>{
        const cssX = lb.x / dpr, cssY = lb.y / dpr, cssW = lb.w / dpr, cssH = lb.h / dpr;
        hudLayer.style.left = `${cssX}px`;
        hudLayer.style.top = `${cssY}px`;
        hudLayer.style.width = `${cssW}px`;
        hudLayer.style.height = `${cssH}px`;
        const uiScale = cssW / 1920;
        uiStage.style.transform = `translate(${cssX}px, ${cssY}px) scale(${uiScale})`;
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
        if (renderSim.countdownTicks > 0 && screen === 'match') {
            let label;
            let progress;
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
    let lastMs = performance.now();
    let unscaledTime = 0;
    let gameTime = 0;
    let accumulator = 0;
    let latchedLeftAttack = false;
    let latchedRightAttack = false;
    let latchedOnlineAttack = false;
    const readPlayerInput = (slot, choice, nowSec)=>{
        if (choice.kind === 'ai') {
            return updateAi(slot === 0 ? leftAi : rightAi, sim, slot, nowSec);
        }
        const base = choice.kind === 'controller' ? input.readGamepad(choice.controllerIndex) : input.readKeyboard(0, screen === 'match');
        const latched = slot === 0 ? latchedLeftAttack : latchedRightAttack;
        if (slot === 0) latchedLeftAttack = false;
        else latchedRightAttack = false;
        return {
            moveDir: base.moveDir,
            jumpHeld: base.jumpHeld,
            attackPressed: base.attackPressed || latched
        };
    };
    const readLocalOnlineInput = ()=>{
        const kb = input.readKeyboard(0, screen === 'match');
        const latched = latchedOnlineAttack;
        latchedOnlineAttack = false;
        if (input.getConnectedGamepads().length > 0) {
            const gp = input.readGamepad(0);
            return {
                moveDir: kb.moveDir !== 0 ? kb.moveDir : gp.moveDir,
                jumpHeld: kb.jumpHeld || gp.jumpHeld,
                attackPressed: kb.attackPressed || gp.attackPressed || latched
            };
        }
        return {
            moveDir: kb.moveDir,
            jumpHeld: kb.jumpHeld,
            attackPressed: kb.attackPressed || latched
        };
    };
    const routeSimEvents = (state, ev)=>{
        if (ev.leftAttackStarted) {
            fx.leftVisual.attackTargetAngle = fx.leftVisual.attackAngle - state.left.facing * 180;
        }
        if (ev.rightAttackStarted) {
            fx.rightVisual.attackTargetAngle = fx.rightVisual.attackAngle - state.right.facing * 180;
        }
        if (ev.leftJumped) fx.leftVisual.jumpPulse = 0.18;
        if (ev.rightJumped) fx.rightVisual.jumpPulse = 0.18;
        if (ev.ballHit) {
            const col = ev.ballHitOwner === 0 ? THEME.cyanAccent : THEME.pinkAccent;
            fx.notifyBallHit(toFloat(ev.ballHitX), toFloat(ev.ballHitY), col, toFloat(ev.ballHitSpeed), ev.ballHitDirX, ev.ballHitDirY);
            if (netSession.inOnlineMatch) fx.hitStopRemaining = 0;
        }
        if (ev.arenaImpact) {
            const col = state.ball.owner === 0 ? THEME.cyanAccent : state.ball.owner === 1 ? THEME.pinkAccent : THEME.neutralAccent;
            fx.notifyArenaImpact(toFloat(ev.arenaImpactX), toFloat(ev.arenaImpactY), col, toFloat(ev.arenaImpactSpeed), ev.arenaImpactNx, ev.arenaImpactNy);
        }
        if (ev.shieldImpact) {
            const col = ev.shieldImpactSide === 0 ? THEME.cyanAccent : THEME.pinkAccent;
            fx.notifyShieldImpact(toFloat(ev.shieldImpactX), toFloat(ev.shieldImpactY), col, toFloat(ev.shieldImpactSpeed), ev.shieldImpactNx, ev.shieldImpactNy);
        }
        if (ev.brokenBlocksMask !== 0) {
            for(let i = 0; i < 10; i++){
                if ((ev.brokenBlocksMask & 1 << i) === 0) continue;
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
    const frame = (nowMs)=>{
        const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
        lastMs = nowMs;
        unscaledTime += rawDt;
        const pausePressed = input.wasKeyPressed('Escape') || input.anyGamepadButtonPressed(9);
        if (screen === 'menu') {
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
                if (input.wasKeyPressed('Digit1')) {
                    leftAi.difficulty = rightAi.difficulty = 'Easy';
                }
                if (input.wasKeyPressed('Digit2')) {
                    leftAi.difficulty = rightAi.difficulty = 'Normal';
                }
                if (input.wasKeyPressed('Digit3')) {
                    leftAi.difficulty = rightAi.difficulty = 'Hard';
                }
            }
        } else if (screen === 'paused') {
            if (pausePressed) resumeMatch();
        }
        let dtGame = 0;
        if (screen === 'menu' || screen === 'lobby' && netSession.state !== 'negotiating') {
            fx.hitStopRemaining = 0;
            dtGame = rawDt;
            gameTime += rawDt;
            accumulator += rawDt;
            renderSim = sim;
            let steps = 0;
            while(accumulator >= FIXED_DT && steps < 4){
                accumulator -= FIXED_DT;
                steps++;
                if (sim.countdownTicks > 0) sim.countdownTicks = 0;
                const lIn = updateAi(attractLeftAi, sim, 0, unscaledTime);
                const rIn = updateAi(attractRightAi, sim, 1, unscaledTime);
                const ev = stepSim(sim, lIn, rIn);
                routeSimEvents(sim, ev);
                fx.hitStopRemaining = 0;
                fx.flashAlpha *= 0.25;
                fx.trauma *= 0.35;
                fx.glitchTimer = 0;
            }
        } else if (screen === 'match') {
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
                const onlineState = netSession.stepOnlineFrame(rawDt, readLocalOnlineInput, (ev)=>routeSimEvents(renderSim, ev));
                if (onlineState) renderSim = onlineState;
            } else if (fx.hitStopRemaining > 0) {
                fx.hitStopRemaining = Math.max(0, fx.hitStopRemaining - rawDt);
            } else {
                dtGame = rawDt;
                gameTime += rawDt;
                accumulator += rawDt;
                renderSim = sim;
                let steps = 0;
                while(accumulator >= FIXED_DT && steps < 4){
                    accumulator -= FIXED_DT;
                    steps++;
                    const lIn = readPlayerInput(0, leftChoice, unscaledTime);
                    const rIn = readPlayerInput(1, rightChoice, unscaledTime);
                    const ev = stepSim(sim, lIn, rIn);
                    routeSimEvents(sim, ev);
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
main().catch((err)=>{
    const el = document.getElementById('boot-status');
    if (el) {
        el.style.display = 'block';
        el.className = 'err';
        el.textContent = `Punchball failed to start: ${err instanceof Error ? err.message : String(err)}`;
    }
    console.error(err);
});
