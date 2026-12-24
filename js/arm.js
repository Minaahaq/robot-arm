/* =========================================================
   مشهد الذراع الروبوتية ثلاثي الأبعاد + الحركية العكسية
   ========================================================= */
(function (global) {
  'use strict';

  var L1 = 1.30, L2 = 1.12;
  var DEG = Math.PI / 180;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }


  function makeGlow(color, size, opacity) {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.28, 'rgba(255,255,255,0.45)');
    grd.addColorStop(0.65, 'rgba(255,255,255,0.10)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    var tex = new THREE.CanvasTexture(c);
    var spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: color, blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false, opacity: opacity === undefined ? 0.75 : opacity
    }));
    spr.scale.set(size, size, 1);
    return spr;
  }

  function ArmScene(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this.time = 0;

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      return;
    }
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x04070f, 0.048);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);
    this.camTarget = new THREE.Vector3(0, 1.62, 0);
    this.orbit = { theta: 0.40, phi: 1.34, radius: 6.4 };
    this.orbitGoal = { theta: 0.40, phi: 1.34, radius: 6.4 };

    this._buildLights();
    this._buildStage();
    this._buildArm();
    this._buildBalls();
    this._buildParticles();

    this.joints = { yaw: 0, shoulder: 0.35, elbow: 0.5, wrist: 0, roll: 0, grip: 0.45 };
    this.goal = { yaw: 0, shoulder: 0.35, elbow: 0.5, wrist: 0, roll: 0, grip: 0.45 };
    this.ikTarget = { y: 1.75, z: 1.05 };

    this.resize();
    this.ready = true;
  }

  ArmScene.prototype._buildLights = function () {
    var s = this.scene;

    s.add(new THREE.HemisphereLight(0x1b3050, 0x02040a, 0.42));

    var key = new THREE.DirectionalLight(0xffffff, 2.15);
    key.position.set(6.5, 11, 5.5);
    key.castShadow = true;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 30;
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    key.shadow.bias = -0.0012;
    key.shadow.radius = 2;
    s.add(key);
    this.keyLight = key;

    var fill = new THREE.DirectionalLight(0x22d3ee, 0.55);
    fill.position.set(-7, 4.5, -4);
    s.add(fill);

    var rim = new THREE.PointLight(0x34d399, 2.0, 20, 2);
    rim.position.set(2.6, 1.6, -4.2);
    s.add(rim);
    this.rimLight = rim;

    var warm = new THREE.PointLight(0x7c5cff, 0.9, 16, 2);
    warm.position.set(-3.4, 2.2, 3.2);
    s.add(warm);
  };

  ArmScene.prototype._buildStage = function () {
    var s = this.scene;

    var floorMat = new THREE.MeshStandardMaterial({ color: 0x03060d, metalness: 0.4, roughness: 0.82 });
    var floor = new THREE.Mesh(new THREE.CircleGeometry(10, 72), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);

    var grid = new THREE.GridHelper(20, 40, 0x17395c, 0x0b1626);
    grid.position.y = 0.004;
    grid.material.transparent = true;
    grid.material.opacity = 0.22;
    s.add(grid);

    var platMat = new THREE.MeshStandardMaterial({ color: 0x101c33, metalness: 0.9, roughness: 0.32 });
    var plat = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.12, 0.16, 64), platMat);
    plat.position.y = 0.08;
    plat.receiveShadow = true;
    plat.castShadow = true;
    s.add(plat);

    var ringMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 });
    var ring = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.016, 8, 96), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.165;
    s.add(ring);
    this.platRing = ring;

    // بركة ضوء ناعمة على الأرض
    var gc = document.createElement('canvas');
    gc.width = gc.height = 256;
    var gx = gc.getContext('2d');
    var grad = gx.createRadialGradient(128, 128, 6, 128, 128, 126);
    grad.addColorStop(0, 'rgba(48,150,220,0.20)');
    grad.addColorStop(0.45, 'rgba(24,84,150,0.07)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    gx.fillStyle = grad;
    gx.fillRect(0, 0, 256, 256);
    var glowTex = new THREE.CanvasTexture(gc);
    var pool = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 7.5),
      new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.008;
    s.add(pool);

    var ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.34, 0.007, 6, 96),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.35 }));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.006;
    s.add(ring2);
  };

  ArmScene.prototype._buildArm = function () {
    var s = this.scene;

    var matBody = new THREE.MeshStandardMaterial({ color: 0x16203a, metalness: 0.95, roughness: 0.30 });
    var matLight = new THREE.MeshStandardMaterial({ color: 0x2b3d5e, metalness: 0.9, roughness: 0.22 });
    var matDark = new THREE.MeshStandardMaterial({ color: 0x0c1322, metalness: 0.85, roughness: 0.4 });
    var matNeon = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    var matNeonGreen = new THREE.MeshBasicMaterial({ color: 0x34d399 });

    this.mats = { matNeon: matNeon };

    var root = new THREE.Group();
    root.position.y = 0.20;
    s.add(root);
    this.root = root;

    var yaw = new THREE.Group();
    root.add(yaw);
    this.yawGroup = yaw;

    // قاعدة ثابتة
    var baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.66, 0.13, 48), matDark);
    baseRing.position.y = 0.07;
    baseRing.castShadow = true;
    baseRing.receiveShadow = true;
    yaw.add(baseRing);

    var baseNeon = new THREE.Mesh(new THREE.TorusGeometry(0.545, 0.013, 8, 64), matNeon);
    baseNeon.rotation.x = Math.PI / 2;
    baseNeon.position.y = 0.145;
    yaw.add(baseNeon);

    var column = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.44, 0.50, 40), matBody);
    column.position.y = 0.40;
    column.castShadow = true;
    column.receiveShadow = true;
    yaw.add(column);

    // الكتف
    var shoulder = new THREE.Group();
    shoulder.position.y = 0.70;
    yaw.add(shoulder);
    this.shoulderPivot = shoulder;

    var sJoint = new THREE.Mesh(new THREE.SphereGeometry(0.255, 32, 24), matLight);
    sJoint.castShadow = true;
    shoulder.add(sJoint);
    var sRing = new THREE.Mesh(new THREE.TorusGeometry(0.256, 0.022, 8, 40), matNeon);
    sRing.rotation.y = Math.PI / 2;
    shoulder.add(sRing);
    shoulder.add(makeGlow(0x22d3ee, 0.46, 0.22));

    // الذراع الأول
    var link1 = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.135, L1, 28), matBody);
    link1.position.y = L1 / 2;
    link1.castShadow = true;
    link1.receiveShadow = true;
    shoulder.add(link1);

    var strip1 = new THREE.Mesh(new THREE.BoxGeometry(0.035, L1 * 0.78, 0.02), matNeonGreen);
    strip1.position.set(0, L1 * 0.5, 0.163);
    shoulder.add(strip1);

    var cuff1 = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.10, 28), matDark);
    cuff1.position.y = L1 * 0.30;
    cuff1.castShadow = true;
    shoulder.add(cuff1);

    // الكوع
    var elbow = new THREE.Group();
    elbow.position.y = L1;
    shoulder.add(elbow);
    this.elbowPivot = elbow;

    var eJoint = new THREE.Mesh(new THREE.SphereGeometry(0.195, 28, 20), matLight);
    eJoint.castShadow = true;
    elbow.add(eJoint);
    var eRing = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.019, 8, 36), matNeon);
    eRing.rotation.y = Math.PI / 2;
    elbow.add(eRing);
    elbow.add(makeGlow(0x34d399, 0.38, 0.20));

    var link2 = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.108, L2, 26), matBody);
    link2.position.y = L2 / 2;
    link2.castShadow = true;
    link2.receiveShadow = true;
    elbow.add(link2);

    var strip2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, L2 * 0.7, 0.018), matNeon);
    strip2.position.set(0, L2 * 0.5, 0.133);
    elbow.add(strip2);

    // الرسغ
    var wrist = new THREE.Group();
    wrist.position.y = L2;
    elbow.add(wrist);
    this.wristPivot = wrist;

    var wJoint = new THREE.Mesh(new THREE.SphereGeometry(0.145, 24, 18), matLight);
    wJoint.castShadow = true;
    wrist.add(wJoint);

    var roll = new THREE.Group();
    wrist.add(roll);
    this.rollGroup = roll;

    // ---------- معصم ----------
    var wristNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.100, 0.100, 0.14, 24), matDark);
    wristNeck.position.y = 0.12;
    wristNeck.castShadow = true;
    roll.add(wristNeck);

    var wristRing = new THREE.Mesh(new THREE.TorusGeometry(0.103, 0.011, 8, 32), matNeon);
    wristRing.rotation.x = Math.PI / 2;
    wristRing.position.y = 0.185;
    roll.add(wristRing);

    // ---------- اليد الروبوتية ----------
    var hand = new THREE.Group();
    hand.position.y = 0.185;
    hand.scale.setScalar(1.62);
    hand.rotation.x = 0.30;
    hand.rotation.y = 0.24;
    roll.add(hand);
    this.hand = hand;

    // كف مسطح واضح
    var palm = new THREE.Mesh(new THREE.BoxGeometry(0.300, 0.140, 0.072), matLight);
    palm.position.y = 0.070;
    palm.castShadow = true;
    palm.receiveShadow = true;
    hand.add(palm);

    var palmBack = new THREE.Mesh(new THREE.BoxGeometry(0.250, 0.108, 0.026), matBody);
    palmBack.position.set(0, 0.072, -0.046);
    palmBack.castShadow = true;
    hand.add(palmBack);

    var palmPlate = new THREE.Mesh(new THREE.BoxGeometry(0.150, 0.009, 0.008), matNeon);
    palmPlate.position.set(0, 0.078, 0.038);
    hand.add(palmPlate);

    var palmRidge = new THREE.Mesh(new THREE.BoxGeometry(0.060, 0.090, 0.014), matLight);
    palmRidge.position.set(0, 0.068, 0.034);
    hand.add(palmRidge);

    // شريط المفاصل اللي الصوابع بتطلع منه
    var knuckleBar = new THREE.Mesh(new THREE.BoxGeometry(0.298, 0.030, 0.062), matDark);
    knuckleBar.position.y = 0.148;
    knuckleBar.castShadow = true;
    hand.add(knuckleBar);

    var fingerMat = new THREE.MeshStandardMaterial({ color: 0x5b7699, metalness: 0.45, roughness: 0.48 });
    var jointMat = new THREE.MeshStandardMaterial({ color: 0x101a2c, metalness: 0.85, roughness: 0.38 });
    var padMat = new THREE.MeshStandardMaterial({ color: 0x0d1523, metalness: 0.2, roughness: 0.95 });

    var self = this;
    this.fingers = [];

    function buildFinger(x, fan, isThumb, scale) {
      var sc = scale || 1;
      var L = [0.100 * sc, 0.072 * sc, 0.054 * sc];
      var W = 0.044 * sc;
      var D = W * 0.80;

      var root = new THREE.Group();
      root.position.set(x, isThumb ? 0.062 : 0.158, isThumb ? 0.014 : 0);
      if (isThumb) {
        root.rotation.z = -0.92;
        root.rotation.y = 0.62;
      } else {
        root.rotation.y = fan || 0;
      }

      var base = new THREE.Mesh(new THREE.SphereGeometry(W * (isThumb ? 0.78 : 0.56), 14, 12), jointMat);
      base.scale.set(1.05, 0.9, 1.0);
      root.add(base);

      var p1 = new THREE.Group();
      root.add(p1);
      var m1 = new THREE.Mesh(new THREE.BoxGeometry(W, L[0], D), fingerMat);
      m1.position.y = L[0] / 2;
      m1.castShadow = true;
      p1.add(m1);
      var c1 = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.42, W * 0.42, D * 1.12, 14), jointMat);
      c1.rotation.x = Math.PI / 2;
      c1.position.y = L[0];
      p1.add(c1);

      var p2 = new THREE.Group();
      p2.position.y = L[0];
      p1.add(p2);
      var m2 = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, L[1], D * 0.92), fingerMat);
      m2.position.y = L[1] / 2;
      m2.castShadow = true;
      p2.add(m2);
      var c2 = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.38, W * 0.38, D * 1.04, 14), jointMat);
      c2.rotation.x = Math.PI / 2;
      c2.position.y = L[1];
      p2.add(c2);

      var p3 = new THREE.Group();
      p3.position.y = L[1];
      p2.add(p3);
      var m3 = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, L[2], D * 0.84), fingerMat);
      m3.position.y = L[2] / 2;
      m3.castShadow = true;
      p3.add(m3);
      var tipCap = new THREE.Mesh(new THREE.SphereGeometry(W * 0.42, 12, 10), fingerMat);
      tipCap.scale.set(1, 0.75, 0.85);
      tipCap.position.y = L[2];
      p3.add(tipCap);
      var pad = new THREE.Mesh(new THREE.BoxGeometry(W * 0.66, L[2] * 0.66, 0.006), padMat);
      pad.position.set(0, L[2] * 0.55, -D * 0.44);
      p3.add(pad);

      hand.add(root);
      var f = { root: root, p1: p1, p2: p2, p3: p3, thumb: !!isThumb };
      self.fingers.push(f);
      return f;
    }

    buildFinger(-0.108, 0.14, false, 0.92);
    buildFinger(-0.036, 0.045, false, 1.00);
    buildFinger(0.036, -0.045, false, 0.97);
    buildFinger(0.108, -0.14, false, 0.86);
    buildFinger(0.132, 0.34, true, 0.95);

    var tipGlow = makeGlow(0x9ff6ff, 0.30, 0.10);
    tipGlow.position.set(0, 0.30, 0.02);
    hand.add(tipGlow);

    var tipLight = new THREE.PointLight(0x22d3ee, 0.28, 2.0, 2);
    tipLight.position.set(0, 0.29, 0.03);
    hand.add(tipLight);

    // إضاءة ناعمة على كف اليد عشان يبان مش أسود
    var handFill = new THREE.PointLight(0xcfe6ff, 0.55, 1.4, 2);
    handFill.position.set(0.05, 0.18, 0.42);
    hand.add(handFill);
    var handFill2 = new THREE.PointLight(0x9ff6ff, 0.28, 1.1, 2);
    handFill2.position.set(-0.22, 0.05, 0.20);
    hand.add(handFill2);

    var tip = new THREE.Object3D();
    tip.position.set(0, 0.30, 0.02);
    hand.add(tip);
    this.tip = tip;

    // مسار الظل الناعم
    this.shadowCatcher = null;
  };

  ArmScene.prototype._buildBalls = function () {
    var s = this.scene;
    this.balls = [];
    var defs = [
      { x: 1.95, z: 1.55, c: 0x34d399 },
      { x: -2.15, z: 1.05, c: 0x22d3ee },
      { x: 0.55, z: -2.35, c: 0x7c5cff }
    ];
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      var m = new THREE.Mesh(
        new THREE.SphereGeometry(0.17, 24, 18),
        new THREE.MeshStandardMaterial({ color: d.c, emissive: d.c, emissiveIntensity: 0.30, metalness: 0.25, roughness: 0.45 })
      );
      m.position.set(d.x, 0.17, d.z);
      m.castShadow = true;
      m.receiveShadow = true;
      s.add(m);
      var halo = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.26, 32),
        new THREE.MeshBasicMaterial({ color: d.c, transparent: true, opacity: 0.20, side: THREE.DoubleSide }));
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(d.x, 0.008, d.z);
      s.add(halo);
      this.balls.push({ mesh: m, halo: halo, home: new THREE.Vector3(d.x, 0.17, d.z), held: false, vy: 0, falling: false });
    }
  };

  ArmScene.prototype._buildParticles = function () {
    var g = new THREE.BufferGeometry();
    var n = 240;
    var pos = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 22;
      pos[i * 3 + 1] = Math.random() * 7 + 0.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var dotC = document.createElement('canvas');
    dotC.width = dotC.height = 32;
    var dg = dotC.getContext('2d');
    var dr = dg.createRadialGradient(16, 16, 0, 16, 16, 16);
    dr.addColorStop(0, 'rgba(255,255,255,1)');
    dr.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    dr.addColorStop(1, 'rgba(255,255,255,0)');
    dg.fillStyle = dr;
    dg.fillRect(0, 0, 32, 32);
    var dotTex = new THREE.CanvasTexture(dotC);
    var m = new THREE.PointsMaterial({ color: 0x39d7f0, size: 0.045, map: dotTex, transparent: true, opacity: 0.55, sizeAttenuation: true, depthWrite: false });
    this.particles = new THREE.Points(g, m);
    this.scene.add(this.particles);
  };

  ArmScene.prototype.applyGrip = function (g) {
    var f = this.fingers;
    if (!f) return;
    var a = clamp(g, 0, 1);
    for (var i = 0; i < f.length; i++) {
      var k = f[i].thumb ? 1.10 : 1.0;
      f[i].p1.rotation.x = a * 1.15 * k;
      f[i].p2.rotation.x = a * 1.50 * k;
      f[i].p3.rotation.x = a * 0.95 * k;
    }
  };

  // حركية عكسية ثنائية الوصلة
  ArmScene.prototype.solveIK = function (height, reach) {
    var y = clamp(height, -0.2, L1 + L2 - 0.06);
    var z = clamp(reach, -0.35, L1 + L2 - 0.06);
    var d = Math.sqrt(y * y + z * z);
    d = clamp(d, 0.45, L1 + L2 - 0.02);
    var cosE = clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
    var a2 = Math.acos(cosE);            // زاوية الكوع
    var a1 = Math.atan2(z, y) - Math.atan2(L2 * Math.sin(a2), L1 + L2 * Math.cos(a2));
    return { a1: a1, a2: a2 };
  };

  ArmScene.prototype.setGoal = function (yaw, height, reach, grip, roll) {
    var ik = this.solveIK(height, reach);
    this.goal.yaw = yaw;
    this.goal.shoulder = ik.a1;
    this.goal.elbow = ik.a2;
    this.goal.wrist = -(ik.a1 + ik.a2) * 0.42;
    this.goal.grip = clamp(grip, 0, 1);
    this.goal.roll = roll || 0;
    this.ikTarget.y = height;
    this.ikTarget.z = reach;
  };

  ArmScene.prototype.update = function (dt, smooth) {
    this.time += dt;
    var k = 1 - Math.pow(1 - clamp(smooth, 0.02, 0.999), dt * 60);
    var j = this.joints, g = this.goal;
    var names = ['yaw', 'shoulder', 'elbow', 'wrist', 'roll', 'grip'];
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      j[n] += (g[n] - j[n]) * k;
    }

    this.yawGroup.rotation.y = j.yaw;
    this.shoulderPivot.rotation.x = j.shoulder;
    this.elbowPivot.rotation.x = j.elbow;
    this.wristPivot.rotation.x = j.wrist;
    this.rollGroup.rotation.y = j.roll;

    this.applyGrip(j.grip);

    // كرات: التقاط وإفلات
    var tipWorld = new THREE.Vector3();
    this.tip.getWorldPosition(tipWorld);
    for (var b = 0; b < this.balls.length; b++) {
      var ball = this.balls[b];
      if (ball.held) {
        if (j.grip < 0.35) {
          ball.held = false;
          ball.falling = true;
          ball.vy = 0;
        } else {
          ball.mesh.position.copy(tipWorld).add(new THREE.Vector3(0, 0.05, 0));
          ball.halo.position.set(ball.mesh.position.x, 0.008, ball.mesh.position.z);
        }
      } else if (ball.falling) {
        ball.vy -= 9.8 * dt;
        ball.mesh.position.y += ball.vy * dt;
        if (ball.mesh.position.y <= 0.17) {
          ball.mesh.position.y = 0.17;
          ball.falling = false;
        }
      } else if (j.grip > 0.72 && ball.mesh.position.distanceTo(tipWorld) < 0.42) {
        ball.held = true;
      }
      if (!ball.held) {
        ball.mesh.position.x += (ball.halo.position.x - ball.mesh.position.x) * 0;
      }
      var near = ball.mesh.position.distanceTo(tipWorld) < 0.55 && !ball.held;
      ball.mesh.material.emissiveIntensity = near ? 1.1 : 0.30;
    }

    // كاميرا
    this.orbit.theta += (this.orbitGoal.theta - this.orbit.theta) * 0.08;
    this.orbit.phi += (this.orbitGoal.phi - this.orbit.phi) * 0.08;
    this.orbit.radius += (this.orbitGoal.radius - this.orbit.radius) * 0.08;
    var o = this.orbit;
    this.camera.position.set(
      this.camTarget.x + o.radius * Math.sin(o.phi) * Math.sin(o.theta),
      this.camTarget.y + o.radius * Math.cos(o.phi),
      this.camTarget.z + o.radius * Math.sin(o.phi) * Math.cos(o.theta)
    );
    this.camera.lookAt(this.camTarget);

    if (this.platRing) {
      this.platRing.material.opacity = 0.6 + Math.sin(this.time * 2.2) * 0.22;
    }
    if (this.particles) {
      this.particles.rotation.y += dt * 0.012;
    }
  };

  ArmScene.prototype.render = function () {
    if (!this.renderer) return;
    this.renderer.render(this.scene, this.camera);
  };

  ArmScene.prototype.resize = function () {
    if (!this.renderer) return;
    var el = this.canvas.parentNode;
    var w = el.clientWidth || 800;
    var h = el.clientHeight || 600;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // على الشاشات الضيقة نبعّد الكاميرا شوية
    var base = this.showMode ? (w / h < 1.1 ? 8.2 : 5.2) : (w / h < 1.1 ? 9.6 : 6.4);
    this.orbitGoal.radius = base;
    this.orbitGoal.phi = this.showMode ? 1.38 : 1.34;
    this.camTarget.y = this.showMode ? 1.72 : 1.62;
    this.camera.updateProjectionMatrix();
  };

  ArmScene.prototype.setOrbit = function (dTheta, dPhi) {
    this.orbitGoal.theta += dTheta;
    this.orbitGoal.phi = clamp(this.orbitGoal.phi + dPhi, 0.45, 1.48);
  };
  ArmScene.prototype.zoom = function (d) {
    this.orbitGoal.radius = clamp(this.orbitGoal.radius + d, 5.2, 15);
  };

  ArmScene.prototype.degrees = function () {
    var j = this.joints;
    return {
      yaw: j.yaw / DEG,
      shoulder: j.shoulder / DEG,
      elbow: j.elbow / DEG,
      wrist: j.wrist / DEG,
      roll: j.roll / DEG,
      grip: j.grip
    };
  };

  global.ArmScene = ArmScene;
})(window);
