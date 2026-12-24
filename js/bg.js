/* =========================================================
   فصل الشخص عن الخلفية — MediaPipe Selfie Segmentation
   الموديل والـwasm جوّه vendor/selfie (بدون إنترنت).
   لو التحميل فشل: نرجع للصورة العادية من غير ما نقع.
   ========================================================= */
(function (global) {
  'use strict';

  function Background(opts) {
    this.video = opts.video;
    this.onStatus = opts.onStatus || function () {};
    this.seg = null;
    this.mask = null;
    this.enabled = false;
    this.ready = false;
    this.failed = false;
    this._busy = false;
    this._lastTick = 0;
  }

  Background.prototype.init = function () {
    if (typeof global.SelfieSegmentation === 'undefined') {
      this.failed = true;
      this.onStatus('unavailable');
      return;
    }
    var self = this;
    try {
      this.seg = new global.SelfieSegmentation({
        locateFile: function (f) { return 'vendor/selfie/' + f; }
      });
      this.seg.setOptions({ modelSelection: 1 });   // 1 = landscape: أسرع ومناسب لشخص واحد
      this.seg.onResults(function (r) {
        self.mask = r.segmentationMask;
        self.ready = true;
        self._busy = false;
      });
    } catch (e) {
      this.failed = true;
      this.onStatus('unavailable');
    }
  };

  Background.prototype.tick = function (now) {
    var self = this;
    if (!this.enabled || !this.seg || this.failed || this._busy) return;
    if (!this.video.videoWidth) return;
    if (now - this._lastTick < 55) return;          // ~18 مرة/ثانية كفاية
    this._lastTick = now;
    this._busy = true;
    try {
      var p = this.seg.send({ image: this.video });
      if (p && p.catch) p.catch(function () { self._busy = false; });
    } catch (e) {
      this._busy = false;
      this.failed = true;
      this.onStatus('unavailable');
    }
  };

  Background.prototype.setEnabled = function (on) {
    this.enabled = !!on;
    if (this.enabled && !this.seg && !this.failed) this.init();
    this.onStatus(this.enabled ? (this.failed ? 'unavailable' : 'on') : 'off');
    return this.enabled && !this.failed;
  };

  global.BackgroundSeg = Background;
})(window);
