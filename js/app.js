/* =========================================================
   ربط كل حاجة: الكاميرا + الذراع + الواجهة
   ========================================================= */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function map(v, a, b, c, d) { return c + (d - c) * clamp((v - a) / (b - a), 0, 1); }

  var state = {
    mode: 'hand',
    sens: 1.0,
    smooth: 0.52,
    invX: false,
    invY: false,
    reachNear: false,
    bg: false,
    design: 2,
    grip: 0.45,
    gripLatch: 0,
    autoT: 0,
    mouse: { yaw: 0, height: 1.6, reach: 1.15, dragging: false, lx: 0, ly: 0 },
    fps: 0,
    frames: 0,
    fpsT: 0,
    lastLog: 0,
    frozen: false,
    voiceTarget: null,
    voiceHold: 0
  };

  var arm, tracker, bg;
  var el = {};

  /* ---------------- سجل النظام ---------------- */
  var logLines = [];
  function esc(x) {
    return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function nowStr() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
  }
  function push(L) {
    logLines.push(L);
    if (logLines.length > 6) logLines.shift();
    renderLog();
  }
  function log(msg, cls) {
    push({ t: nowStr(), m: msg, c: cls || '' });
  }
  function logCmd(said, res, ok) {
    push({ t: nowStr(), said: said, res: res, c: ok ? '' : 'fail' });
  }
  function renderLog() {
    if (!el.cmdlogBody) return;
    var html = '';
    for (var i = logLines.length - 1; i >= 0; i--) {
      var L = logLines[i];
      if (L.said !== undefined) {
        html += '<div class="cl-row ' + L.c + '"><span class="cl-t">' + L.t + '</span><b class="cl-said" dir="rtl" lang="ar">' + esc(L.said) + '</b><span class="cl-r">' + esc(L.res) + '</span></div>';
      } else {
        html += '<div class="cl-row ' + L.c + '"><span class="cl-t">' + L.t + '</span><span class="cl-r">' + esc(L.m) + '</span></div>';
      }
    }
    el.cmdlogBody.innerHTML = html;
  }

  /* ---------------- مفاصل ---------------- */
  var JOINT_DEFS = [
    { key: 'yaw', label: 'Base', min: -95, max: 95 },
    { key: 'shoulder', label: 'Shoulder', min: 0, max: 180 },
    { key: 'elbow', label: 'Elbow', min: 0, max: 165 },
    { key: 'wrist', label: 'Wrist', min: -90, max: 90 },
    { key: 'roll', label: 'Roll', min: -70, max: 70 },
    { key: 'grip', label: 'Gripper', min: 0, max: 1 }
  ];

  function buildJoints() {
    var html = '';
    for (var i = 0; i < JOINT_DEFS.length; i++) {
      html += '<div class="jrow" data-k="' + JOINT_DEFS[i].key + '">' +
        '<span>' + JOINT_DEFS[i].label + '</span>' +
        '<div class="jbar"><i style="left:50%;width:0"></i></div>' +
        '<b class="mono">0</b></div>';
    }
    el.joints.innerHTML = html;
    el.jointRows = {};
    var rows = el.joints.querySelectorAll('.jrow');
    for (var j = 0; j < rows.length; j++) {
      el.jointRows[rows[j].getAttribute('data-k')] = {
        bar: rows[j].querySelector('.jbar i'),
        val: rows[j].querySelector('b')
      };
    }
  }

  function updateJoints(d) {
    for (var i = 0; i < JOINT_DEFS.length; i++) {
      var def = JOINT_DEFS[i];
      var row = el.jointRows[def.key];
      if (!row) continue;
      var v = d[def.key];
      var norm = def.key === 'grip' ? v : (v - def.min) / (def.max - def.min);
      norm = clamp(norm, 0, 1);
      row.bar.style.left = Math.round(norm * 100) + '%';
      row.bar.style.width = Math.max(2, Math.round((1 - norm) * 0) + 4) + '%';
      row.val.textContent = def.key === 'grip' ? Math.round(v * 100) + '%' : Math.round(v) + '°';
    }
  }

  /* ---------------- الكاميرا ---------------- */
  function initCamera() {
    tracker = new HandTracker({
      video: el.cam,
      overlay: el.camOverlay,
      onStatus: function (s, msg, name) {
        if (s === 'ok') {
          el.chipCam.className = 'chip ok';
          el.chipCamText.textContent = 'Camera connected';
          el.camTag.className = 'tag ok';
          el.camTag.textContent = 'LIVE';
          el.camEmpty.className = 'cam-empty';
          el.sbLed.className = 'led on';
        } else {
          el.chipCam.className = 'chip bad';
          el.chipCamText.textContent = msg || 'Camera unavailable';
          el.camTag.className = 'tag bad';
          el.camTag.textContent = 'OFF';
          el.camEmpty.className = 'cam-empty show';
          el.sbLed.className = 'led off';
          if (state.mode === 'hand') {
            setMode('auto');
            log('AUTO · switched to demo mode', 'fail');
            el.stageHint.textContent = 'Camera unavailable — running the auto demo. Press “Hand” to retry.';
            el.stageHint.className = 'stage-hint';
          }
        }
      },
      onLog: log
    });
    tracker.start();
  }

  /* ---------------- الوضع ---------------- */
  function setMode(m) {
    state.mode = m;
    var btns = el.modeSeg.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].className = btns[i].getAttribute('data-mode') === m ? 'on' : '';
    }
    var names = { hand: 'HAND CONTROL', mouse: 'MOUSE CONTROL', auto: 'AUTO DEMO' };
    el.badgeMode.textContent = names[m] || '';
    log('MODE ' + (m === 'hand' ? 'HAND' : m === 'mouse' ? 'MOUSE' : 'AUTO'));
  }


  /* ---------------- الصوت ---------------- */
  var voice = null;

  function initVoice() {
    if (!window.VoiceControl) return;
    voice = new VoiceControl({
      onStatus: function (st, msg) {
        var map = {
          listening: ['ok', 'LISTENING'],
          idle: ['', 'OFF'],
          unsupported: ['warn', 'UNSUPPORTED'],
          denied: ['bad', 'MIC BLOCKED'],
          offline: ['warn', 'NEEDS INTERNET'],
          nocapture: ['bad', 'NO MIC'],
          error: ['bad', 'ERROR']
        };
        var m = map[st] || ['', '—'];
        el.voiceTag.className = 'tag ' + m[0];
        el.voiceTag.textContent = m[1];
        el.btnMic.className = 'btn primary mic' + (st === 'listening' ? ' on' : '');
        el.btnMic.textContent = st === 'listening' ? 'Stop mic' : 'Start mic';
        if (st === 'listening') { el.voiceHeard.textContent = 'Listening…'; log('VOICE · mic on'); }
        else if (msg) { el.voiceHeard.textContent = msg; log('VOICE · ' + msg, 'fail'); }
      },
      onPartial: function (t) { el.voiceHeard.textContent = t; },
      onFinal: function (t) { handleVoiceText(t); },
      onError: function () { }
    });

    if (!voice.supported) {
      el.voiceTag.className = 'tag warn';
      el.voiceTag.textContent = 'UNSUPPORTED';
      el.voiceHeard.textContent = 'This browser does not support speech recognition — open it in Chrome';
      el.btnMic.disabled = true;
      el.btnMic.style.opacity = '0.45';
      el.btnMic.textContent = 'Voice unavailable';
      log('VOICE · not supported in this browser', 'fail');
    }
    el.btnMic.addEventListener('click', function () {
      if (!voice.supported) return;
      voice.toggle();
    });
  }

  var lastCmd = { cmd: '', t: 0 };

  function handleVoiceText(text) {
    el.voiceHeard.textContent = text;
    var c = window.VoiceControl.parse(text);
    if (!c) {
      el.voiceCmd.className = 'voice-cmd bad';
      el.voiceCmd.textContent = 'Not understood';
      logCmd(text, 'not understood · no movement', false);
      return;
    }
    // نفس الأمر خلال 800ms = تكرار من محرك التعرف، مش أمر جديد
    var t = Date.now();
    if (c.cmd === lastCmd.cmd && t - lastCmd.t < 800) {
      el.voiceCmd.className = 'voice-cmd ok';
      el.voiceCmd.textContent = c.label;
      logCmd(text, 'duplicate ignored', true);
      return;
    }
    lastCmd.cmd = c.cmd;
    lastCmd.t = t;
    var res = applyCommand(c);
    el.voiceCmd.className = 'voice-cmd ok';
    el.voiceCmd.textContent = c.label;
    logCmd(text, res, true);
  }

  function applyCommand(c) {
    if (!arm) return 'no scene';
    var g = {
      yaw: arm.goal.yaw,
      height: arm.ikTarget.y,
      reach: arm.ikTarget.z,
      grip: state.grip,
      roll: arm.goal.roll
    };
    var res = '';
    state.frozen = false;
    switch (c.cmd) {
      case 'right': g.yaw = clamp(g.yaw - 0.36, -1.5, 1.5); res = 'Turn right'; break;
      case 'left': g.yaw = clamp(g.yaw + 0.36, -1.5, 1.5); res = 'Turn left'; break;
      case 'up': g.height = clamp(g.height + 0.26, 0.30, 2.20); res = 'Raise'; break;
      case 'down': g.height = clamp(g.height - 0.26, 0.30, 2.20); res = 'Lower'; break;
      case 'forward': g.reach = clamp(g.reach + 0.26, 0.55, 2.05); res = 'Extend forward'; break;
      case 'back': g.reach = clamp(g.reach - 0.26, 0.55, 2.05); res = 'Retract'; break;
      case 'open': g.grip = 0; state.gripLatch = 0; res = 'Gripper open'; break;
      case 'close': g.grip = 1; state.gripLatch = 1; res = 'Gripper closed'; break;
      case 'pick': g.grip = 1; state.gripLatch = 1; res = 'Pick'; break;
      case 'stop': state.frozen = true; res = 'Stop'; break;
      case 'auto': setMode('auto'); res = 'Auto mode'; break;
      case 'hand': setMode('hand'); res = 'Hand control'; break;
      case 'mouse': setMode('mouse'); res = 'Mouse control'; break;
      default: res = '—';
    }
    var isMode = (c.cmd === 'auto' || c.cmd === 'hand' || c.cmd === 'mouse');
    if (!state.frozen && !isMode) {
      state.voiceTarget = g;
      state.voiceHold = performance.now() + 3200;
    }
    return res;
  }

  /* ---------------- الحلقة ---------------- */
  var last = 0;

  function tick(now) {
    var dt = last ? Math.min((now - last) / 1000, 0.06) : 0.016;
    last = now;

    state.frames++;
    if (now - state.fpsT > 500) {
      state.fps = Math.round(state.frames * 1000 / (now - state.fpsT));
      state.frames = 0;
      state.fpsT = now;
      el.fpsVal.textContent = state.fps;
    }

    var yaw = 0, height = 1.6, reach = 1.15, grip = state.grip, roll = 0;
    var h = tracker ? tracker.state : null;
    var voiceActive = state.voiceTarget && now < state.voiceHold;

    if (state.frozen) {
      // «توقّف»: الذراع تثبت مكانها
      yaw = arm ? arm.goal.yaw : 0;
      height = arm ? arm.ikTarget.y : 1.6;
      reach = arm ? arm.ikTarget.z : 1.15;
      roll = arm ? arm.goal.roll : 0;
      grip = state.grip;
    } else if (voiceActive) {
      // أمر صوتي: له الأولوية على اليد والماوس لمدة ٣ ثواني
      var vt = state.voiceTarget;
      yaw = vt.yaw; height = vt.height; reach = vt.reach; roll = vt.roll; grip = vt.grip;
      state.grip = vt.grip;
    } else if (state.mode === 'hand' && h && h.present) {
      var sx = ((h.aimX !== undefined ? h.aimX : h.x) - 0.5) * 2;
      if (state.invX) sx = -sx;
      yaw = clamp(sx * 1.45 * state.sens, -1.5, 1.5);
      var hy = clamp((h.y - 0.10) / 0.74, 0, 1);
      if (state.invY) hy = 1 - hy;
      height = lerp(0.30, 2.20, hy);
      reach = (state.reachNear ? lerp(0.72, 1.95, h.size) : lerp(1.95, 0.72, h.size)) * clamp(0.55 + 0.45 * state.sens, 0.55, 1.25);
      roll = clamp(sx * 0.55, -0.9, 0.9);

      // القابض: تباطؤ بسيط (hysteresis)
      if (h.open < 0.36) state.gripLatch = 1;
      else if (h.open > 0.56) state.gripLatch = 0;
      state.grip += (state.gripLatch - state.grip) * Math.min(1, dt * 14);
      grip = state.grip;

      el.stageHint.className = 'stage-hint hide';
    } else if (state.mode === 'hand' && h && !h.present) {
      // نثبت آخر وضع بدل ما الذراع تنط
      yaw = arm ? arm.goal.yaw : 0;
      height = arm ? arm.ikTarget.y : 1.6;
      reach = arm ? arm.ikTarget.z : 1.15;
      grip = state.grip;
    } else if (state.mode === 'auto') {
      state.autoT += dt;
      var t = state.autoT;
      yaw = Math.sin(t * 0.42) * 1.15;
      height = 1.35 + Math.sin(t * 0.72) * 0.55;
      reach = 1.20 + Math.sin(t * 0.33 + 1.2) * 0.42;
      roll = Math.sin(t * 0.27) * 0.55;
      state.grip += (((Math.sin(t * 0.6) > 0.45) ? 1 : 0) - state.grip) * Math.min(1, dt * 6);
      grip = state.grip;
    } else if (state.mode === 'mouse') {
      yaw = state.mouse.yaw;
      height = state.mouse.height;
      reach = state.mouse.reach;
      roll = yaw * 0.35;
    }

    if (bg && tracker && tracker.bg) tracker.bg.tick(now);

    if (arm) {
      arm.setGoal(yaw, height, reach, grip, roll);
      arm.update(dt, 1 - state.smooth * 0.94);
      arm.render();
    }

    if (h && h.present) el.stageHint.className = 'stage-hint hide';
    updateHud(h, dt);
    requestAnimationFrame(tick);
  }

  var hudT = 0;
  function updateHud(h, dt) {
    hudT += dt;
    if (hudT < 0.08) return;
    hudT = 0;
    if (!arm) return;
    var d = arm.degrees();
    updateJoints(d);
    el.vBase.textContent = Math.round(d.yaw) + '°';
    el.vShoulder.textContent = Math.round(d.shoulder) + '°';
    el.vElbow.textContent = Math.round(d.elbow) + '°';
    el.vGrip.textContent = d.grip > 0.5 ? 'Closed' : 'Open';

    if (h) {
      el.mConf.style.width = Math.round((h.present ? h.quality : 0) * 100) + '%';
      el.camHud.textContent = h.present ? ('HAND ' + Math.round(h.quality * 100) + '%') : 'NO HAND';
      el.camHint.className = h.present ? 'cam-hint hide' : 'cam-hint';
      el.mOpen.style.width = Math.round((h.present ? h.open : 0) * 100) + '%';
      if (state.mode === 'hand') {
        el.sbHand.textContent = h.present
          ? 'Hand tracked · ' + Math.round(h.quality * 100) + '% confidence'
          : 'No hand in view';
        el.sbLed.className = 'led ' + (h.present ? 'on' : 'off');
      }
    }
    el.sbRight.textContent = 'IK OK · ' + (arm ? arm.balls.filter(function (b) { return b.held; }).length : 0) + ' ball held · ' + state.fps + ' fps';
  }

  /* ---------------- تفاعل ---------------- */
  function bindUI() {
    el.modeSeg.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      setMode(b.getAttribute('data-mode'));
      if (state.mode === 'hand' && tracker && tracker.status === 'fail') {
        tracker.start();
      }
    });

    el.sens.addEventListener('input', function () {
      state.sens = this.value / 100;
      el.sensVal.textContent = this.value + '%';
    });
    el.smooth.addEventListener('input', function () {
      state.smooth = this.value / 100;
      el.smoothVal.textContent = this.value;
    });

    el.btnReset.addEventListener('click', function () {
      state.grip = 0; state.gripLatch = 0;
      state.mouse = { yaw: 0, height: 1.6, reach: 1.15, dragging: false, lx: 0, ly: 0 };
      if (arm) { arm.orbitGoal.theta = 0.42; arm.orbitGoal.phi = 1.14; arm.resize(); }
      log('RESET · arm reset');
    });

    el.btnGrip.addEventListener('click', function () {
      state.gripLatch = state.gripLatch > 0.5 ? 0 : 1;
      if (state.mode === 'mouse' || state.mode === 'auto') state.grip = state.gripLatch;
      log('GRIP ' + (state.gripLatch ? 'CLOSE' : 'OPEN'));
    });

    el.btnShow.addEventListener('click', function () {
      document.body.classList.toggle('show-mode');
      if (arm) { arm.showMode = document.body.classList.contains('show-mode'); arm.resize(); }
      if (document.body.classList.contains('show-mode')) {
        var d = document.documentElement;
        if (d.requestFullscreen) d.requestFullscreen();
        el.btnShow.textContent = 'Exit presentation';
      } else {
        if (document.exitFullscreen && document.fullscreenElement) document.exitFullscreen();
        el.btnShow.textContent = 'Presentation mode';
      }
      setTimeout(function () { if (arm) arm.resize(); }, 120);
    });

    el.btnDesign.addEventListener('click', function () {
      var next = state.design % 3 + 1;
      applyDesign(next);
    });

    document.addEventListener('fullscreenchange', function () {
      if (!document.fullscreenElement) {
        document.body.classList.remove('show-mode');
        el.btnShow.textContent = 'Presentation mode';
      }
      setTimeout(function () { if (arm) arm.resize(); }, 120);
    });

    // ماوس على المشهد
    var stage = $('stageWrap');
    stage.addEventListener('mousedown', function (e) {
      state.mouse.dragging = true;
      state.mouse.lx = e.clientX; state.mouse.ly = e.clientY;
    });
    window.addEventListener('mouseup', function () { state.mouse.dragging = false; });
    window.addEventListener('mousemove', function (e) {
      if (!state.mouse.dragging || !arm) return;
      var dx = (e.clientX - state.mouse.lx) / 220;
      var dy = (e.clientY - state.mouse.ly) / 260;
      state.mouse.lx = e.clientX; state.mouse.ly = e.clientY;
      if (state.mode === 'mouse') {
        state.mouse.yaw = clamp(state.mouse.yaw - dx * 2.2, -1.5, 1.5);
        state.mouse.height = clamp(state.mouse.height + dy * 2.2, 0.3, 2.2);
      } else {
        arm.setOrbit(-dx, dy);
      }
    });
    stage.addEventListener('wheel', function (e) {
      if (!arm) return;
      e.preventDefault();
      if (state.mode === 'mouse') state.mouse.reach = clamp(state.mouse.reach + e.deltaY * 0.0015, 0.5, 2.1);
      else arm.zoom(e.deltaY * 0.004);
    }, { passive: false });

    stage.addEventListener('click', function () {
      if (state.mode === 'mouse') {
        state.gripLatch = state.gripLatch > 0.5 ? 0 : 1;
        state.grip = state.gripLatch;
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === ' ') { e.preventDefault(); state.gripLatch = state.gripLatch > 0.5 ? 0 : 1; state.grip = state.gripLatch; }
      if (e.key === 'f' || e.key === 'F') el.btnShow.click();
      if (e.key === '1') applyDesign(1);
      if (e.key === '2') applyDesign(2);
      if (e.key === '3') applyDesign(3);
      if (e.key === 'a' || e.key === 'A') setMode('auto');
      if (e.key === 'h' || e.key === 'H') setMode('hand');
      if (e.key === 'v' || e.key === 'V') { if (voice && voice.supported) voice.toggle(); }
    });

    var rz;
    window.addEventListener('resize', function () {
      clearTimeout(rz);
      rz = setTimeout(function () { if (arm) arm.resize(); }, 120);
    });
  }

  function bindExtras() {
    // فصل الخلفية
    if (window.BackgroundSeg && tracker) {
      bg = new BackgroundSeg({
        video: el.cam,
        onStatus: function (st) {
          if (st === 'unavailable') {
            el.btnBg.textContent = 'Background: n/a';
            el.btnBg.classList.remove('on');
            el.btnBg.setAttribute('aria-pressed', 'false');
            state.bg = false;
            log('BG · model unavailable', 'fail');
          }
        }
      });
      tracker.bg = bg;
    }
    if (el.btnBg) {
      el.btnBg.addEventListener('click', function () {
        if (!bg) { log('BG · not available', 'fail'); return; }
        state.bg = !state.bg;
        var ok = bg.setEnabled(state.bg);
        el.btnBg.classList.toggle('on', state.bg && ok);
        el.btnBg.setAttribute('aria-pressed', state.bg && ok ? 'true' : 'false');
        el.btnBg.textContent = (state.bg && ok) ? 'Background: on' : (state.bg ? 'Background: n/a' : 'Background: off');
        log('BG · ' + (state.bg && ok ? 'background removed' : 'background off'));
      });
    }

    function bindToggle(node, key, label) {
      if (!node) return;
      node.addEventListener('click', function () {
        state[key] = !state[key];
        node.classList.toggle('on', state[key]);
        node.setAttribute('aria-pressed', state[key] ? 'true' : 'false');
        log('CTRL · ' + label + ' ' + (state[key] ? 'on' : 'off'));
      });
    }
    bindToggle(el.btnInvX, 'invX', 'invert X');
    bindToggle(el.btnInvY, 'invY', 'invert Y');
    bindToggle(el.btnReach, 'reachNear', 'closer = extend');

    // سكرين شوت
    if (el.btnShot) {
      el.btnShot.addEventListener('click', function () {
        if (!arm || !arm.renderer) return;
        arm.render();
        var url;
        try { url = arm.renderer.domElement.toDataURL('image/png'); } catch (e) { log('SHOT · failed', 'fail'); return; }
        var a = document.createElement('a');
        var d = new Date();
        var stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-' +
          ('0' + d.getHours()).slice(-2) + ('0' + d.getMinutes()).slice(-2) + ('0' + d.getSeconds()).slice(-2);
        a.href = url;
        a.download = 'robot-arm-' + stamp + '.png';
        a.click();
        log('SHOT · saved robot-arm-' + stamp + '.png');
      });
    }

    // دليل أول مرة
    try {
      if (el.guide && !localStorage.getItem('ra_guide_seen')) {
        el.guide.hidden = false;
        el.btnGuideOk.addEventListener('click', function () {
          el.guide.hidden = true;
          try { localStorage.setItem('ra_guide_seen', '1'); } catch (e) { }
        });
      }
    } catch (e) { }
  }

  function applyDesign(n) {
    state.design = n;
    document.body.setAttribute('data-design', String(n));
    el.btnDesign.textContent = 'Design ' + n;
    if (!state._designLogged || state._designLogged !== n) {
      state._designLogged = n;
      log('UI · design ' + n);
    }
    setTimeout(function () { if (arm) arm.resize(); }, 60);
  }

  /* ---------------- تشغيل ---------------- */
  function boot() {
    el = {
      cam: $('cam'), camOverlay: $('camOverlay'), camEmpty: $('camEmpty'), camTag: $('camTag'),
      camHud: $('camHud'), camHint: $('camHint'),
      voiceTag: $('voiceTag'), voiceCmd: $('voiceCmd'), voiceHeard: $('voiceHeard'),
      btnMic: $('btnMic'), cmdlogBody: $('cmdlogBody'),
      chipCam: $('chipCam'), chipCamText: $('chipCamText'), fpsVal: $('fpsVal'),
      joints: $('joints'),
      vBase: $('vBase'), vShoulder: $('vShoulder'), vElbow: $('vElbow'), vGrip: $('vGrip'),
      mConf: $('mConf'), mOpen: $('mOpen'),
      stageHint: $('stageHint'), sbHand: $('sbHand'), sbRight: $('sbRight'), sbLed: $('sbLed'),
      modeSeg: $('modeSeg'), sens: $('sens'), sensVal: $('sensVal'),
      smooth: $('smooth'), smoothVal: $('smoothVal'),
      btnReset: $('btnReset'), btnGrip: $('btnGrip'), btnShow: $('btnShow'), btnDesign: $('btnDesign'),
      btnBg: $('btnBg'), btnInvX: $('btnInvX'), btnInvY: $('btnInvY'), btnReach: $('btnReach'),
      btnShot: $('btnShot'), guide: $('guide'), btnGuideOk: $('btnGuideOk'),
      badgeMode: $('badgeMode')
    };

    buildJoints();

    var canvas = $('stageCanvas');
    arm = new ArmScene(canvas);
    if (!arm.ready) {
      log('WEBGL · unavailable', 'fail');
      el.stageHint.textContent = 'This browser has no WebGL — try Chrome';
      return;
    }

    // شكل مبدئي حلو قبل ما الحركة تبدأ
    arm.setGoal(0, 1.75, 1.05, 0.2, 0);
    arm.joints.shoulder = arm.goal.shoulder;
    arm.joints.elbow = arm.goal.elbow;
    arm.joints.wrist = arm.goal.wrist;

    bindUI();

    // معاملات الرابط (للعرض والتصوير): ?design=2&mode=auto
    var qs = {};
    (location.search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      qs[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
    });
    applyDesign(parseInt(qs.design, 10) || 2);

    log('BOOT · scene ready');
    log('IK · arm reach 2.42 m');
    setMode(qs.mode === 'auto' || qs.mode === 'mouse' ? qs.mode : 'hand');
    initCamera();
    initVoice();
    bindExtras();

    window.__dbg = {
      get arm() { return arm; },
      get tracker() { return tracker; },
      state: state,
      setMode: setMode,
      voice: function () { return voice; },
      say: handleVoiceText
    };
    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
