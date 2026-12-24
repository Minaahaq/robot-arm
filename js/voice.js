/* =========================================================
   التحكم الصوتي — التعرف على الكلام العربي (ar-EG)
   Web Speech API · يحتاج إنترنت · أي فشل هنا لا يوقف باقي التحكم
   ========================================================= */
(function (global) {
  'use strict';

  function normalize(s) {
    if (!s) return '';
    return String(s).toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // الأمر · الكلمات · الوصف اللي يظهر على الشاشة
  var RULES = [
    // ملاحظة: القواعد مكتوبة على الشكل بعد التطبيع (ئ→ي، ة→ه، أإآ→ا)
    { cmd: 'auto', re: /(الوضع التلقايي|وضع تلقايي|تلقايي|اوتوماتيك|وضع العرض)/, label: 'Auto mode' },
    { cmd: 'hand', re: /(وضع اليد|باليد|اليد)/, label: 'Hand control' },
    { cmd: 'mouse', re: /(وضع الماوس|بالماوس|الماوس)/, label: 'Mouse control' },
    // الإغلاق قبل التوقّف: «اقفل» جواها «قف»
    { cmd: 'close', re: /(اقفل|قفل|اغلق|اقبض|اقفل ايدك|اقفل القابض)/, label: 'Close gripper' },
    { cmd: 'stop', re: /(توقف|استوب|ستوب|كفايه|بس خلاص|وقف|قف بس)/, label: 'Stop' },
    { cmd: 'pick', re: /(التقط|التقطها|التقط الكوره|امسك|خد الكوره|هات)/, label: 'Pick' },
    { cmd: 'open', re: /(افتح|فتح|افتح ايدك|افتح القابض)/, label: 'Open gripper' },
    { cmd: 'right', re: /(يمين|لليمين|يمينك|روح يمين)/, label: 'Right' },
    { cmd: 'left', re: /(شمال|للشمال|يسار|شمالك)/, label: 'Left' },
    { cmd: 'up', re: /(فوق|لاعلي|للاعلي|ارفع|اطلع)/, label: 'Up' },
    { cmd: 'down', re: /(تحت|لتحت|انزل|نزل)/, label: 'Down' },
    { cmd: 'forward', re: /(قدم|لقدام|اتقدم|تقدم)/, label: 'Forward' },
    { cmd: 'back', re: /(رجع|لورا|ارجع|اتاخر|تاخر)/, label: 'Back' }
  ];

  function parse(text) {
    var t = normalize(text);
    if (!t) return null;
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i].re.test(t)) return { cmd: RULES[i].cmd, label: RULES[i].label, text: text };
    }
    return null;
  }

  function Voice(opts) {
    this.onStatus = opts.onStatus || function () { };
    this.onPartial = opts.onPartial || function () { };
    this.onFinal = opts.onFinal || function () { };
    this.onError = opts.onError || function () { };
    this.SR = global.SpeechRecognition || global.webkitSpeechRecognition || null;
    this.supported = !!this.SR;
    this.listening = false;
    this.state = this.supported ? 'idle' : 'unsupported';
    this._manualStop = false;
    this._restarts = 0;
    this._lastStart = 0;
  }

  Voice.prototype.status = function (s, msg) {
    this.state = s;
    this.onStatus(s, msg || '');
  };

  Voice.prototype.start = function () {
    var self = this;
    if (!this.supported) { this.status('unsupported', 'Speech recognition is not supported in this browser'); return false; }
    if (this.listening) return true;

    try {
      var rec = new this.SR();
      rec.lang = 'ar-EG';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = function () {
        self.listening = true;
        self._manualStop = false;
        self._lastStart = Date.now();
        self.status('listening', 'Listening');
      };

      rec.onresult = function (ev) {
        var interim = '';
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var res = ev.results[i];
          var txt = res[0] ? res[0].transcript : '';
          if (res.isFinal) {
            if (txt) self.onFinal(txt);
          } else {
            interim += txt + ' ';
          }
        }
        if (interim) self.onPartial(interim.trim());
      };

      rec.onerror = function (ev) {
        var err = (ev && ev.error) || 'error';
        if (err === 'no-speech' || err === 'aborted') return;
        self.listening = false;
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          self._manualStop = true;
          self.status('denied', 'Microphone blocked — allow it in the browser settings');
        } else if (err === 'network') {
          self._manualStop = true;
          self.status('offline', 'Voice needs internet — hand and mouse still work');
        } else if (err === 'audio-capture') {
          self._manualStop = true;
          self.status('nocapture', 'No microphone available');
        } else {
          self.status('error', 'Voice error: ' + err);
        }
        self.onError(err);
      };

      rec.onend = function () {
        self.listening = false;
        if (self._manualStop) { self.status('idle', 'Stopped'); return; }
        // إعادة تشغيل تلقائية (كروم بيقطع الجلسة لوحده)
        var quick = Date.now() - self._lastStart < 900;
        self._restarts = quick ? self._restarts + 1 : 0;
        if (self._restarts > 4) { self.status('error', 'Could not start the mic — press “Start mic”'); return; }
        setTimeout(function () { if (!self._manualStop && !self.listening) { try { rec.start(); } catch (e) { } } }, 350);
      };

      this._rec = rec;
      rec.start();
      return true;
    } catch (e) {
      this.status('error', 'Could not start the mic');
      return false;
    }
  };

  Voice.prototype.stop = function () {
    this._manualStop = true;
    this.listening = false;
    if (this._rec) { try { this._rec.stop(); } catch (e) { } }
    this.status('idle', 'Stopped');
  };

  Voice.prototype.toggle = function () {
    if (this.listening) { this.stop(); return false; }
    this.start();
    return true;
  };

  global.VoiceControl = Voice;
  global.VoiceControl.parse = parse;
  global.VoiceControl.normalize = normalize;
})(window);
