(function () {
  let renderer, scene, camera, group, raf, canvas, resizeHandler, clickHandler;
  let meshes = [];
  let focusIndex = 0;
  let targetRotationY = 0;
  let onFocusChange = null;

  function stopIslandScene() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    if (canvas && clickHandler) canvas.removeEventListener('click', clickHandler);
    if (resizeHandler) window.removeEventListener('resize', resizeHandler);
    if (renderer) {
      renderer.dispose();
      const ctx = renderer.getContext && renderer.getContext();
      if (ctx && ctx.getExtension) { const ext = ctx.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    }
    renderer = scene = camera = group = canvas = resizeHandler = clickHandler = onFocusChange = null;
    meshes = [];
    focusIndex = 0;
    targetRotationY = 0;
  }

  function cssColor(varName, fallback) {
    const v = getComputedStyle(document.body).getPropertyValue(varName).trim();
    return v || fallback;
  }

  function jitterGeometry(geometry, amount, seed) {
    const pos = geometry.attributes.position;
    const v = new THREE.Vector3();
    let s = seed;
    const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = v.clone().normalize();
      v.addScaledVector(n, (rand() - 0.35) * amount);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    return geometry;
  }

  const textureLoader = new THREE.TextureLoader();
  textureLoader.crossOrigin = 'anonymous';

  function makeIsland(colorHex, seed, avatarUrl) {
    const g = new THREE.Group();

    const rockGeo = jitterGeometry(new THREE.IcosahedronGeometry(1.15, 1), 0.22, seed);
    rockGeo.scale(1, 0.6, 1);
    const rock = new THREE.Mesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0xa9927a, roughness: 1, flatShading: true }));
    rock.position.y = -0.28;
    g.add(rock);

    const topGeo = jitterGeometry(new THREE.IcosahedronGeometry(1.12, 1), 0.14, seed + 17);
    topGeo.scale(1, 0.34, 1);
    const top = new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.8, flatShading: true }));
    top.position.y = 0.24;
    g.add(top);

    const bannerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide });
    const banner = new THREE.Mesh(new THREE.CircleGeometry(0.34, 28), bannerMat);
    banner.position.y = 1.05;
    g.add(banner);
    g.userData.banner = banner;

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.035, 8, 28),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.3, flatShading: true })
    );
    ring.position.y = 1.05;
    g.add(ring);
    g.userData.ring = ring;

    if (avatarUrl) {
      textureLoader.load(
        avatarUrl,
        (tex) => { tex.colorSpace = THREE.SRGBColorSpace; bannerMat.map = tex; bannerMat.needsUpdate = true; },
        undefined,
        () => { }
      );
    }

    return g;
  }

  function angleFor(index, count) {
    return (index / count) * Math.PI * 2;
  }

  window.initIslandScene = function (games, opts) {
    stopIslandScene();
    canvas = document.getElementById('islandCanvas');
    if (!canvas || !window.THREE || !games || !games.length) return;
    const container = canvas.parentElement;
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;

    onFocusChange = (opts && opts.onFocusChange) || null;
    focusIndex = (opts && opts.initialIndex) || 0;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 100);
    camera.position.set(0, 2.1, 6.6);
    camera.lookAt(0, 0.1, 0);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(3, 6, 5);
    scene.add(dir);

    group = new THREE.Group();
    const radius = 3.1;
    const count = games.length;
    meshes = games.map((game, i) => {
      const color = cssColor(game.colorVar, game.fallback);
      const island = makeIsland(new THREE.Color(color), i * 137 + 41, game.avatar);
      const angle = angleFor(i, count);
      island.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
      island.userData.gameId = game.id;
      island.userData.index = i;
      island.userData.phase = i * 1.7;
      island.userData.baseScale = 1;
      group.add(island);
      return island;
    });
    scene.add(group);
    targetRotationY = -angleFor(focusIndex, count);
    group.rotation.y = targetRotationY;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    clickHandler = function (ev) {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(meshes, true);
      if (!hits.length) return;
      let obj = hits[0].object;
      while (obj && obj.userData.index === undefined) obj = obj.parent;
      if (!obj) return;
      if (obj.userData.index === focusIndex) {
        location.hash = '#/' + obj.userData.gameId;
      } else {
        window.islandSceneFocus(obj.userData.index);
      }
    };
    canvas.addEventListener('click', clickHandler);
    canvas.style.cursor = 'pointer';

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clock = new THREE.Clock();
    function animate() {
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      group.rotation.y += (targetRotationY - group.rotation.y) * 0.08;
      meshes.forEach((isl) => {
        const isFocused = isl.userData.index === focusIndex;
        const targetScale = isFocused ? 1.35 : 0.85;
        const s = isl.scale.x + (targetScale - isl.scale.x) * 0.1;
        isl.scale.setScalar(s);
        if (!reduceMotion) {
          isl.position.y = Math.sin(t * 1.2 + isl.userData.phase) * 0.1;
        }
        if (isl.userData.banner) isl.userData.banner.rotation.y = -group.rotation.y;
        if (isl.userData.ring) isl.userData.ring.rotation.y = -group.rotation.y;
      });
      renderer.render(scene, camera);
    }
    animate();

    resizeHandler = function () {
      const w2 = container.clientWidth, h2 = container.clientHeight;
      if (!w2 || !h2) return;
      camera.aspect = w2 / h2;
      camera.updateProjectionMatrix();
      renderer.setSize(w2, h2);
    };
    window.addEventListener('resize', resizeHandler);

    if (onFocusChange) onFocusChange(focusIndex);
  };

  window.islandSceneFocus = function (index) {
    if (!meshes.length) return;
    focusIndex = ((index % meshes.length) + meshes.length) % meshes.length;
    targetRotationY = -angleFor(focusIndex, meshes.length);
    if (onFocusChange) onFocusChange(focusIndex);
  };

  window.islandSceneGo = function (delta) {
    if (!meshes.length) return;
    window.islandSceneFocus(focusIndex + delta);
  };

  window.stopIslandScene = stopIslandScene;
})();
