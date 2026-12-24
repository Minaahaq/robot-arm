/* =========================================================
   تتبع اليد من كاميرا اللابتوب — بدون أي مكتبات خارجية
   يعمل داخل المتصفح: تحليل بكسل بلون البشرة + أكبر كتلة
   ========================================================= */
(function (global) {
  'use strict';

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function HandTracker(opts) {
    this.video = opts.video;
    this.overlay = opts.overlay;
    this.octx = this.overlay.getContext('2d');
    this.onStatus = opts.onStatus || function () {};
    this.onLog = opts.onLog || function () {};

    this.procW = 160;
    this.procH = 120;

    this.buf = document.createElement('canvas');
    this.buf.width = this.procW;
    this.buf.height = this.procH;
    this.bctx = this.buf.getContext('2d');

    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = this.procW;
    this.maskCanvas.height = this.procH;
    this.mctx = this.maskCanvas.getContext('2d');
    this.maskImage = this.mctx.createImageData(this.procW, this.procH);

    this.mask = new Uint8Array(this.procW * this.procH);
    this.prevMask = new Uint8Array(this.procW * this.procH);
    this._prevC = null;
    this.stack = new Int32Array(this.procW * this.procH);
    this.visited = new Uint8Array(this.procW * this.procH);

    this.status = 'init';
    this.running = false;
    this.frames = 0;
    this.fps = 0;
    this._fpsT = 0;
    this._lastSeen = 0;
    this._t0 = 0;

    this.raw = { present: false, x: 0.5, y: 0.5, size: 0.2, open: 0.5, quality: 0 };
    this.state = { present: false, x: 0.5, y: 0.5, size: 0.2, open: 0.5, quality: 0, fps: 0, status: 'init' };
    this.sm = { x: 0.5, y: 0.5, size: 0.2, open: 0.5, quality: 0 };
  }

  HandTracker.prototype.start = function () {
    var self = this;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this._fail('unsupported', 'This browser does not support the camera');
      return;
    }
    var constraints = {
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user', frameRate: { ideal: 30 } }
    };
    navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
      self.stream = stream;
      self.video.srcObject = stream;
      var p = self.video.play();
      if (p && p.catch) p.catch(function () { });
      self.status = 'ok';
      self.onStatus('ok');
      self.onLog('CAM 640×480 · connected');
      self.running = true;
      self._t0 = performance.now();
      self._loop();
    }).catch(function (err) {
      var name = (err && err.name) || 'error';
      var msg = 'Camera unavailable';
      if (name === 'NotAllowedError' || name === 'SecurityError') msg = 'Camera permission denied';
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') msg = 'No camera connected';
      self._fail(name, msg);
    });
  };

  HandTracker.prototype._fail = function (name, msg) {
    this.status = 'fail';
    this.running = false;
    this.onStatus('fail', msg, name);
    this.onLog('CAM · ' + msg);
  };

  HandTracker.prototype.stop = function () {
    this.running = false;
    if (this.stream) {
      var tracks = this.stream.getTracks();
      for (var i = 0; i < tracks.length; i++) tracks[i].stop();
      this.stream = null;
    }
  };

  HandTracker.prototype._loop = function () {
    var self = this;
    if (this._timer) clearInterval(this._timer);
    // مؤقت مستقل عن رسم المشهد: التتبع يفضل شغال حتى لو الرسم بطيء
    this._timer = setInterval(function () {
      if (!self.running) return;
      try { self._frame(); } catch (e) {
        if (!self._errOnce) { self._errOnce = 1; self.onLog('ERR · ' + (e && e.message)); }
      }
    }, 33);
  };

  HandTracker.prototype._frame = function () {
    var now = performance.now();
    var v = this.video;
    if (!v.videoWidth || v.readyState < 2) return;

    // نحلل ونرسم نفس الإطار في نفس اللحظة: القناع والصورة مستحيل يتأخروا عن بعض
    this._lastSeen = now;

    this.frames++;
    if (now - this._fpsT > 500) {
      this.fps = Math.round(this.frames * 1000 / (now - this._fpsT));
      this.frames = 0;
      this._fpsT = now;
    }

    this._analyze(now);
    this.prevMask.set(this.mask);
    this._draw();
  };

  HandTracker.prototype._analyze = function (now) {
    var w = this.procW, h = this.procH, b = this.bctx;
    b.drawImage(this.video, 0, 0, w, h);

    var data = b.getImageData(0, 0, w, h).data;
    var mask = this.mask;
    var prev = this.prevMask;
    var self = this;
    var n = w * h;
    var count = 0;
    var md = this.maskImage.data;

    for (var i = 0; i < n; i++) {
      var o = i * 4;
      var r = data[o], g = data[o + 1], bl = data[o + 2];
      var y = 0.299 * r + 0.587 * g + 0.114 * bl;
      var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * bl;
      var cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * bl;
      var skin = (cr > 132 && cr < 181 && cb > 74 && cb < 132 && y > 45 && r > 88 && r > g + 12 && r > bl + 4) ? 1 : 0;
      mask[i] = skin;
      if (skin) {
        count++;
        md[o] = 34; md[o + 1] = 211; md[o + 2] = 238; md[o + 3] = 190;
      } else {
        md[o + 3] = 0;
      }
    }
    this.mctx.putImageData(this.maskImage, 0, 0);

    if (count < 90) {
      this.raw.present = false;
      this.raw.quality = 0;
      this._decay(now);
      return;
    }

    // أكبر كتلة متصلة (BFS بالمكدس)
    var visited = this.visited;
    visited.fill(0);
    var stack = this.stack;
    var cands = [];
    for (var s = 0; s < n; s++) {
      if (!mask[s] || visited[s]) continue;
      var sp = 0;
      stack[sp++] = s;
      visited[s] = 1;
      var area = 0, sx = 0, sy = 0, minX = w, maxX = 0, minY = h, maxY = 0, perim = 0, chg = 0;
      while (sp > 0) {
        var p = stack[--sp];
        var px = p % w, py = (p - px) / w;
        area++; sx += px; sy += py;
        if (!prev[p]) chg++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        var edge = false;
        if (px > 0) { var q = p - 1; if (mask[q]) { if (!visited[q]) { visited[q] = 1; stack[sp++] = q; } } else edge = true; }
        else edge = true;
        if (px < w - 1) { var q2 = p + 1; if (mask[q2]) { if (!visited[q2]) { visited[q2] = 1; stack[sp++] = q2; } } else edge = true; }
        else edge = true;
        if (py > 0) { var q3 = p - w; if (mask[q3]) { if (!visited[q3]) { visited[q3] = 1; stack[sp++] = q3; } } else edge = true; }
        else edge = true;
        if (py < h - 1) { var q4 = p + w; if (mask[q4]) { if (!visited[q4]) { visited[q4] = 1; stack[sp++] = q4; } } else edge = true; }
        else edge = true;
        if (edge) perim++;
      }
      if (area >= 90 && cands.length < 12) {
        cands.push({ area: area, cx: sx / area, cy: sy / area, minX: minX, maxX: maxX, minY: minY, maxY: maxY, perim: perim, chg: chg });
      }
    }

    // اختيار الكتلة: الوش لون بشرة برضه وبيبقى شبه ثابت.
    // بنحسب لكل كتلة نسبة البكسلات الجديدة اللي ظهرت من الفريم اللي فات (الحركة)،
    // فالإيد اللي بتتحرك بتغلب الوش الثابت — حتى لو الوش أكبر أو الإيد مرفوعة.
    // لو مفيش أي حركة: نرجع للأكبر مع خفض وزن منطقة الوش.
    var best = null;
    this.debugCands = [];
    for (var ci = 0; ci < cands.length; ci++) {
      var cd = cands[ci];
      var cxN = cd.cx / w, cyN = cd.cy / h;
      var inFace = (cyN < 0.42) && (Math.abs(cxN - 0.5) < 0.17);
      var ratio = cd.chg / Math.max(1, cd.area);
      var motion = clamp((ratio - 0.02) / 0.15, 0, 1);
      var prox = 0;
      if (self._prevC) {
        var dxc = cxN - self._prevC.x, dyc = cyN - self._prevC.y;
        prox = clamp(1 - Math.sqrt(dxc * dxc + dyc * dyc) / 0.30, 0, 1);
      }
      cd.motion = motion;
      cd.score = cd.area * (0.10 + 1.00 * motion) * (1 + 0.25 * prox) * (inFace ? 0.06 : 1);
      this.debugCands.push({ a: cd.area, chg: cd.chg, m: +motion.toFixed(2), p: +prox.toFixed(2), sc: Math.round(cd.score), cx: +cxN.toFixed(2), cy: +cyN.toFixed(2), f: inFace });
      if (!best || cd.score > best.score) best = cd;
    }

    if (!best || best.area < 110) {
      this.raw.present = false;
      this.raw.quality = 0;
      this._decay(now);
      return;
    }

    var bw = best.maxX - best.minX + 1;
    var bh = best.maxY - best.minY + 1;
    var fill = best.area / (bw * bh);
    var compact = (4 * Math.PI * best.area) / Math.max(1, best.perim * best.perim);

    // اليد المفتوحة: مساحة أقل كثافة داخل المستطيل + محيط متعرج
    var openByFill = clamp((0.80 - fill) / 0.30, 0, 1);
    var openByCompact = clamp((0.42 - compact) / 0.22, 0, 1);
    var open = clamp(openByFill * 0.55 + openByCompact * 0.45, 0, 1);

    var sizeN = clamp((bw / w - 0.10) / 0.42, 0, 1);
    var quality = clamp(best.area / 1100, 0, 1) * (0.55 + 0.45 * clamp(bw / (bh + 1) / 0.9, 0, 1));

    this.raw.present = true;
    this.raw.x = clamp(best.cx / w, 0, 1);          // إحداثيات الإطار نفسه
    this.raw.y = clamp(1 - best.cy / h, 0, 1);
    this.raw.size = sizeN;
    this.raw.open = open;
    this.raw.quality = clamp(quality, 0, 1);
    this.raw.box = { x: best.minX / w, y: best.minY / h, w: bw / w, h: bh / h };
    this._lastGood = now;
    this._prevC = { x: best.cx / w, y: best.cy / h };

    // تنعيم
    var a = 0.38;
    var sm = this.sm;
    sm.x += (this.raw.x - sm.x) * a;
    sm.y += (this.raw.y - sm.y) * a;
    sm.size += (this.raw.size - sm.size) * 0.16;
    sm.open += (this.raw.open - sm.open) * 0.24;
    sm.quality += (this.raw.quality - sm.quality) * 0.3;

    this.state.present = true;
    this.state.x = sm.x;
    this.state.aimX = 1 - sm.x;      // للتحكم: الحركة تتبع المرآة
    this.state.y = sm.y;
    this.state.size = sm.size;
    this.state.open = sm.open;
    this.state.quality = sm.quality;
    this.state.hud = Math.round(sm.quality * 100);
    this.state.box = this.raw.box;
    this.state.fps = this.fps;
    this.state.status = 'ok';
  };

  HandTracker.prototype._decay = function (now) {
    if (this.state.present && now - (this._lastGood || 0) > 420) {
      this.state.present = false;
      this.state.quality *= 0.9;
    }
    this.state.fps = this.fps;
    this.state.status = this.status;
  };

  HandTracker.prototype._draw = function () {
    var c = this.overlay;
    var rect = c.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.round(rect.width * dpr), H = Math.round(rect.height * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    var g = this.octx;
    g.clearRect(0, 0, W, H);

    // نرسم الفيديو بنفسنا على نفس الكانفس: الصورة والقناع مستحيل يتزحزحوا عن بعض
    var v = this.video;
    var vw = v.videoWidth || 640, vh = v.videoHeight || 480;
    var scale = Math.max(W / vw, H / vh);
    var dw = vw * scale, dh = vh * scale;
    var dx = (W - dw) / 2, dy = (H - dh) / 2;

    // خلفية الاستوديو + الشخص مقصوص (لو الفصل شغال)
    var bgOn = this.bg && this.bg.enabled && this.bg.ready && this.bg.mask && !this.bg.failed;
    if (bgOn) {
      var lg = g.createLinearGradient(0, 0, 0, H);
      lg.addColorStop(0, '#0a1526');
      lg.addColorStop(0.55, '#0d2033');
      lg.addColorStop(1, '#060d16');
      g.fillStyle = lg;
      g.fillRect(0, 0, W, H);
      var rg = g.createRadialGradient(W * 0.5, H * 0.40, 0, W * 0.5, H * 0.40, H * 0.85);
      rg.addColorStop(0, 'rgba(34,211,238,.18)');
      rg.addColorStop(1, 'rgba(34,211,238,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, W, H);
    }

    g.save();
    g.translate(W, 0);
    g.scale(-1, 1);                      // مرآة
    if (bgOn) {
      if (!this.comp || this.comp.width !== vw || this.comp.height !== vh) {
        this.comp = document.createElement('canvas');
        this.comp.width = vw; this.comp.height = vh;
        this.cctx = this.comp.getContext('2d');
      }
      var cg = this.cctx;
      cg.globalCompositeOperation = 'source-over';
      cg.clearRect(0, 0, vw, vh);
      cg.drawImage(v, 0, 0, vw, vh);
      cg.globalCompositeOperation = 'destination-in';
      // نكبّر الماسك 1.5% عشان الحافة الناعمة ما تسحبش لون الخلفية الغامق (هالة)
      var ex = vw * 0.015, ey = vh * 0.015;
      cg.drawImage(this.bg.mask, -ex, -ey, vw + ex * 2, vh + ey * 2);
      cg.globalCompositeOperation = 'source-over';
      g.drawImage(this.comp, dx, dy, dw, dh);
    } else {
      g.drawImage(v, dx, dy, dw, dh);
    }
    var st = this.state;
    if (st.present && !bgOn) {
      g.globalAlpha = 0.55;
      g.imageSmoothingEnabled = true;
      g.drawImage(this.maskCanvas, dx, dy, dw, dh);
      g.globalAlpha = 1;
    }
    g.restore();

    if (!st.present) {
      g.strokeStyle = 'rgba(140,170,210,.32)';
      g.setLineDash([6, 8]);
      g.lineWidth = 2 * dpr;
      var m = 26 * dpr;
      g.strokeRect(m, m, W - m * 2, H - m * 2);
      g.setLineDash([]);
      return;
    }

    // تحويل إحداثيات الإطار إلى بكسل الكانفس (مع المرآة)
    var fx = function (x) { return W - (dx + x * dw); };
    var fy = function (y) { return dy + (1 - y) * dh; };

    var bx = st.box;
    if (bx) {
      var x0 = fx(bx.x), x1 = fx(bx.x + bx.w);
      var x = Math.min(x0, x1), bw = Math.abs(x1 - x0);
      var y = fy(bx.y + bx.h), bh = Math.abs(fy(bx.y) - fy(bx.y + bx.h));
      g.strokeStyle = 'rgba(34,211,238,.85)';
      g.lineWidth = 1.5 * dpr;
      var seg = Math.min(bw, bh) * 0.22;
      g.beginPath();
      g.moveTo(x, y + seg); g.lineTo(x, y); g.lineTo(x + seg, y);
      g.moveTo(x + bw - seg, y); g.lineTo(x + bw, y); g.lineTo(x + bw, y + seg);
      g.moveTo(x + bw, y + bh - seg); g.lineTo(x + bw, y + bh); g.lineTo(x + bw - seg, y + bh);
      g.moveTo(x + seg, y + bh); g.lineTo(x, y + bh); g.lineTo(x, y + bh - seg);
      g.stroke();
    }

    var px = fx(st.x), py = fy(st.y);
    g.strokeStyle = 'rgba(52,211,153,.95)';
    g.lineWidth = 1.6 * dpr;
    g.beginPath(); g.arc(px, py, 12 * dpr, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(px - 18 * dpr, py); g.lineTo(px - 6 * dpr, py);
    g.moveTo(px + 6 * dpr, py); g.lineTo(px + 18 * dpr, py);
    g.moveTo(px, py - 18 * dpr); g.lineTo(px, py - 6 * dpr);
    g.moveTo(px, py + 6 * dpr); g.lineTo(px, py + 18 * dpr);
    g.stroke();
  };

  global.HandTracker = HandTracker;
})(window);
