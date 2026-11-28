import * as THREE from './assets/three.module.js';

const AU = 149597870.7;
const LIGHT_SPEED = 299792.458;
const bodies = [
  ['Sun', 'Star', 695700, 0, 0, 0, 'sun', '#ffbe67'],
  ['Mercury', 'Rocky planet', 2439.7, .3871, 252, .034, 'mercury', '#a8a098'],
  ['Venus', 'Rocky planet', 6051.8, .7233, 182, 177.4, 'venus_surface', '#d3af77'],
  ['Earth', 'Rocky planet', 6378.137, 1, 100, 23.44, 'earth_daymap', '#729dee'],
  ['Mars', 'Rocky planet', 3396.2, 1.5237, 355, 25.19, 'mars', '#bf7659'],
  ['Jupiter', 'Gas giant', 71492, 5.2029, 34, 3.13, 'jupiter', '#d1a486'],
  ['Saturn', 'Gas giant', 60268, 9.5367, 50, 26.73, 'saturn', '#e1c39c'],
  ['Uranus', 'Ice giant', 25559, 19.1892, 314, 97.77, 'uranus', '#93d6dd'],
  ['Neptune', 'Ice giant', 24764, 30.0699, 304, 28.32, 'neptune', '#6f95db'],
  ['Moon', 'Natural satellite', 1738.1, 0, 0, 6.68, 'moon', '#b6b6bc'],
].map(([name, type, radius, orbit, longitude, tilt, texture, color], index) => {
  const angle = THREE.MathUtils.degToRad(longitude);
  const position = new THREE.Vector3(Math.cos(angle) * orbit * AU, 0, Math.sin(angle) * orbit * AU);
  const flattening = ({5: .935, 6: .902, 7: .977, 8: .983})[index] ?? 1;
  return {name, type, radius, position, tilt: THREE.MathUtils.degToRad(tilt), flattening, texture, color, index};
});
const moon = bodies.at(-1);
moon.position.copy(bodies[3].position).add(new THREE.Vector3(321245, 0, 211074).setLength(384400));

const el = id => document.getElementById(id);
const viewport = el('viewport');
const controls = el('controls');
const speedInput = el('speed');
const throttle = el('throttle');
const status = el('flight-status');
const directions = new Set();
let renderer;

try {
  renderer = new THREE.WebGLRenderer({antialias: true, logarithmicDepthBuffer: true});
} catch {
  status.textContent = 'WEBGL UNAVAILABLE';
  viewport.textContent = 'This simulator needs WebGL to display the solar system.';
  viewport.classList.add('unavailable');
}
el('help').addEventListener('click', () => controls.showModal());
el('fullscreen').hidden = !document.fullscreenEnabled;
el('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await el('simulator').requestFullscreen();
  } catch {
    status.textContent = 'FULLSCREEN UNAVAILABLE';
  }
});


function startFlight() {
  const camera = new THREE.PerspectiveCamera(45, 1, .001, 1e12);
  const heading = new THREE.Quaternion();
  const steering = new THREE.Euler(0, 0, 0, 'YXZ');
  const chaseRotation = new THREE.Quaternion();
  const chaseAim = new THREE.Vector3();
  const flightAhead = new THREE.Vector3(0, 0, -1);
  const scene = new THREE.Scene();
  const loader = new THREE.TextureLoader();
  const sphere = new THREE.SphereGeometry(1, 96, 64);
  const ship = new THREE.Vector3();
  const fleet = makeFleet();
  const chaseOffset = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const motion = new THREE.Vector3();
  const course = new THREE.Vector3();
  const relativePosition = new THREE.Vector3();
  const localCourse = new THREE.Vector3();
  const tiltAxis = new THREE.Vector3(0, 0, 1);
  const cameraOffset = new THREE.Vector3();
  const pointingCamera = new THREE.PerspectiveCamera();
  pointingCamera.rotation.order = 'YXZ';
  const properUp = new THREE.Vector3(0, 1, 0);
  let target = bodies[6];
  let speed = 0;
  let warpTimer;
  let tracking = true;
  let pointer;

  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  viewport.append(renderer.domElement);
  scene.background = makeStarfield();
  scene.add(fleet);

  for (const body of bodies) {
    body.sunward = body.position.clone().negate().normalize();
    body.group = new THREE.Group();
    body.group.rotation.z = body.tilt;
    const map = loader.load(new URL(`assets/${body.texture}.jpg`, import.meta.url).href);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const material = body.index === 0
      ? new THREE.MeshBasicMaterial({map})
      : litMaterial(map, body.sunward);
    const globe = new THREE.Mesh(sphere, material);
    globe.scale.y = body.flattening;
    body.group.add(globe);
    if (body.name === 'Saturn') body.group.add(makeRings(body.sunward, body.tilt));
    scene.add(body.group);

    const button = document.createElement('button');
    button.className = 'destination';
    const icon = document.createElement('span');
    icon.className = body.name === 'Saturn' ? 'planet-icon ring' : 'planet-icon';
    icon.style.setProperty('--orb', body.color);
    const label = document.createElement('small');
    label.textContent = body.index === 9 ? '03a' : String(body.index).padStart(2, '0');
    button.append(icon, body.name, label);
    button.addEventListener('click', () => select(body));
    el('destinations').append(button);
    body.button = button;
  }

  function resize() {
    const {clientWidth: width, clientHeight: height} = viewport;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const chaseDistance = Math.max(1.48, 1.47 / camera.aspect);
    chaseOffset.set(-2.24, .47, .42).multiplyScalar(chaseDistance);
    chaseAim.set(camera.aspect > 1.1 ? -.09 : 0, .18, camera.aspect > 1.1 ? -.24 : 0);
    pointingCamera.position.copy(chaseOffset);
    pointingCamera.lookAt(chaseAim);
    chaseRotation.copy(pointingCamera.quaternion);
    if (tracking) pointAtTarget(true);
  }
  new ResizeObserver(resize).observe(viewport);
  resize();

  function pointAtTarget(framed) {
    pointingCamera.position.set(0, 0, 0);
    const relative = target.position.clone().sub(ship);
    if (!relative.lengthSq()) return;
    pointingCamera.lookAt(relative);
    if (framed) {
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(pointingCamera.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(pointingCamera.quaternion);
      relative.addScaledVector(right, -relative.length() * (camera.aspect > 1.1 ? .19 : 0));
      relative.addScaledVector(up, -relative.length() * .10);
      pointingCamera.lookAt(relative);
    }
    heading.copy(pointingCamera.quaternion).multiply(chaseRotation.clone().invert());
  }

  function select(body, frame = false) {
    target = body;
    for (const entry of bodies) entry.button.setAttribute('aria-pressed', String(entry === body));
    const code = body.index === 9 ? '03A' : String(body.index).padStart(2, '0');
    el('classification').textContent = `TARGET ${code} / ${body.type.toUpperCase()}`;
    el('target-name').textContent = body.name;
    el('diameter').textContent = `${format(body.radius * 2)} km`;
    tracking = frame;
    pointAtTarget(frame);
    updateReadouts();
  }

  function arrive(showStatus) {
    setSpeed(0);
    const sunward = target.index === 0 ? new THREE.Vector3(0, 0, 1) : target.sunward;
    const tangent = new THREE.Vector3().crossVectors(properUp, sunward).normalize();
    cameraOffset.copy(sunward).multiplyScalar(.79).addScaledVector(tangent, .63);
    cameraOffset.y = target.name === 'Saturn' ? -.14 : .35;
    const standOff = target.name === 'Saturn' ? 5.7 : 4.3;
    ship.copy(target.position).addScaledVector(cameraOffset.normalize(), target.radius * standOff);
    select(target, true);
    if (showStatus) {
      clearTimeout(warpTimer);
      status.textContent = `ARRIVED AT ${target.name.toUpperCase()}`;
      warpTimer = setTimeout(updateStatus, 1800);
    }
  }

  function updateStatus() {
    status.textContent = speed > LIGHT_SPEED ? 'SUPERLUMINAL CRUISE' : speed > 0 ? 'CRUISE ENGAGED' : 'SYSTEMS ONLINE';
  }

  function setSpeed(value, updateInput = true) {
    speed = value;
    if (updateInput || Number(speedInput.value) !== speed) speedInput.value = String(speed);
    speedInput.removeAttribute('aria-invalid');
    el('speed-error').textContent = '';
    throttle.value = value === 0 ? -2 : Math.max(-1.99, Math.log10(value));
    el('speed-ratio').textContent = value === 0 ? '0.0000 c' : `${format(value / LIGHT_SPEED, 4)} c`;
    updateStatus();
  }

  function adjustSpeed(increase) {
    const next = increase ? (speed ? speed * 1.6 : 1) : speed / 1.6;
    if (Number.isFinite(next)) setSpeed(next < .001 ? 0 : next);
  }

  function advanceShip() {
    const step = Math.hypot(motion.x, motion.y, motion.z);
    if (!step) return;
    course.set(motion.x / step, motion.y / step, motion.z / step);
    let travel = step;
    let obstruction;

    for (const body of bodies) {
      // Transform the ray to the body's local frame, where its oblate
      // surface becomes a sphere when the polar axis is stretched.
      relativePosition.copy(ship).sub(body.position).applyAxisAngle(tiltAxis, -body.tilt);
      relativePosition.y /= body.flattening;
      localCourse.copy(course).applyAxisAngle(tiltAxis, -body.tilt);
      localCourse.y /= body.flattening;
      const localScale = localCourse.length();
      localCourse.divideScalar(localScale);
      const closest = -relativePosition.dot(localCourse);
      if (closest <= 0) continue;
      relativePosition.addScaledVector(localCourse, closest);
      const clearanceRadius = body.radius + .01;
      const halfChordSquared = clearanceRadius ** 2 - relativePosition.lengthSq();
      if (halfChordSquared < 0) continue;
      const entry = Math.max(0, closest - Math.sqrt(halfChordSquared)) / localScale;
      if (entry > travel) continue;
      travel = entry;
      obstruction = body;
    }

    motion.copy(ship).addScaledVector(course, travel);
    if (Number.isFinite(Math.hypot(motion.x, motion.y, motion.z))) ship.copy(motion);
    else setSpeed(0);

    if (obstruction) {
      directions.clear();
      clearTimeout(warpTimer);
      setSpeed(0);
      status.textContent = `SURFACE PROXIMITY / ${obstruction.name.toUpperCase()}`;
    }
  }

  function updateReadouts() {
    const distance = Math.hypot(target.position.x - ship.x, target.position.y - ship.y, target.position.z - ship.z);
    el('distance').textContent = distance < AU ? `${format(distance)} km` : `${format(distance / AU, 3)} AU`;
    const seconds = distance / LIGHT_SPEED;
    el('light-time').textContent = seconds < 60 ? `${format(seconds, 2)} s` : seconds < 3600
      ? `${format(seconds / 60, 2)} min` : `${format(seconds / 3600, 2)} h`;
  }

  speedInput.addEventListener('change', () => {
    const raw = speedInput.value.trim();
    const value = Number(raw);
    if (!/^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(value) || value < 0) {
      speedInput.setAttribute('aria-invalid', 'true');
      el('speed-error').textContent = 'Enter a finite speed of 0 km/s or higher.';
      return;
    }
    setSpeed(value, false);
  });
  speedInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') speedInput.blur();
  });
  throttle.addEventListener('input', () => {
    const exponent = Number(throttle.value);
    setSpeed(exponent === -2 ? 0 : Number((10 ** exponent).toPrecision(5)));
  });
  el('brake').addEventListener('click', () => {
    directions.clear();
    setSpeed(0);
  });
  el('warp').addEventListener('click', () => {
    directions.clear();
    arrive(true);
  });

  const movementKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
  window.addEventListener('keydown', event => {
    if (event.target.closest('input') || controls.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (movementKeys.includes(event.code)) {
      directions.add(event.code);
      event.preventDefault();
    } else if (event.code === 'Space' && !event.target.closest('button, a')) {
      el('brake').click();
      event.preventDefault();
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      adjustSpeed(event.key !== '-');
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', event => directions.delete(event.code));
  window.addEventListener('blur', () => directions.clear());
  el('help').addEventListener('click', () => directions.clear());

  viewport.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    pointer = {x: event.clientX, y: event.clientY, id: event.pointerId};
    viewport.setPointerCapture(event.pointerId);
  });
  viewport.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId) return;
    tracking = false;
    steering.setFromQuaternion(heading);
    steering.y -= (event.clientX - pointer.x) * .003;
    steering.x = THREE.MathUtils.clamp(steering.x - (event.clientY - pointer.y) * .003, -1.56, 1.56);
    heading.setFromEuler(steering);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  });
  viewport.addEventListener('lostpointercapture', () => { pointer = undefined; });
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    if (event.deltaY) adjustSpeed(event.deltaY < 0);
  }, {passive: false});

  arrive(false);
  target.button.scrollIntoView({block: 'nearest', inline: 'center'});
  let previousTime = performance.now();
  let nextReadout = 0;
  renderer.setAnimationLoop(time => {
    const dt = Math.min(.1, Math.max(0, (time - previousTime) / 1000));
    previousTime = time;
    if (speed || directions.size) {
      tracking = false;
      forward.copy(flightAhead).applyQuaternion(heading);
      const distance = Math.hypot(ship.x - target.position.x, ship.y - target.position.y, ship.z - target.position.z);
      const maneuverSpeed = Math.max(1, Math.min(distance * .16, 1e7));
      motion.set(
        Number(directions.has('KeyD')) - Number(directions.has('KeyA')),
        Number(directions.has('KeyE')) - Number(directions.has('KeyQ')),
        Number(directions.has('KeyS')) - Number(directions.has('KeyW')),
      ).normalize().applyQuaternion(heading).multiplyScalar(maneuverSpeed * dt);
      motion.addScaledVector(forward, speed * dt);
      advanceShip();
    }
    // Rebase the world around the ship. Uniform rescaling at extreme ranges
    // keeps translations finite on the GPU without altering apparent angles.
    const renderScale = Math.min(1, 1e10 / Math.max(Math.abs(ship.x), Math.abs(ship.y), Math.abs(ship.z), 1));
    camera.position.copy(chaseOffset).applyQuaternion(heading).multiplyScalar(renderScale);
    camera.quaternion.copy(heading).multiply(chaseRotation);
    if (camera.near !== .001 * renderScale) {
      camera.near = .001 * renderScale;
      camera.updateProjectionMatrix();
    }
    fleet.quaternion.copy(heading);
    fleet.scale.setScalar(renderScale);
    for (const body of bodies) {
      body.group.position.copy(body.position).sub(ship).multiplyScalar(renderScale);
      body.group.scale.setScalar(body.radius * renderScale);
    }
    renderer.render(scene, camera);
    if (time >= nextReadout) {
      updateReadouts();
      nextReadout = time + 100;
    }
  });
}

function makeFleet() {
  const fleet = new THREE.Group();
  const carriers = [];
  const plating = makeHullTextures();
  const steel = new THREE.MeshStandardMaterial({color: 0xaebccc, roughness: .62, flatShading: true, ...plating});
  const armor = new THREE.MeshStandardMaterial({color: 0x63748c, roughness: .74, flatShading: true, ...plating});
  const recess = new THREE.MeshStandardMaterial({color: 0x263447, roughness: .8, ...plating});
  const stripe = new THREE.MeshStandardMaterial({color: 0xa15445, roughness: .75, ...plating});
  const lamps = new THREE.MeshBasicMaterial({color: 0xffbc68});
  const glass = new THREE.MeshBasicMaterial({color: 0x8bd8ff});
  const box = new THREE.BoxGeometry();
  const cylinder = new THREE.CylinderGeometry(.5, .5, 1, 8);
  cylinder.rotateX(Math.PI / 2);

  function detail(vessel, material, width, height, length, x, y, z, geometry = box) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(width, height, length);
    mesh.position.set(x, y, z);
    vessel.add(mesh);
    return mesh;
  }

  // Build in normalized coordinates, then size each model in scene kilometers.
  const formation = [
    {name: 'Flagship', size: [ .667, .400, 2 ], position: [0, 0, 0], carrier: true},
    {name: 'Battleship', size: [ .245, .150, .8 ], position: [-.30, -.24, -.40], carrier: true},
    {name: 'Cruiser', size: [ .130, .078, .4 ], position: [-.33, -.25, .55], carrier: true},
    {name: 'Destroyer', size: [ .060, .037, .2 ], position: [-.43, -.26, .84]},
    {name: 'Corvette', size: [ .028, .017, .08 ], position: [-.42, -.26, 1.05]},
    {name: 'Fighter', size: [ .014, .005, .02 ], position: [-.40, -.25, 1.19]},
    {name: 'Fighter', size: [ .014, .005, .02 ], position: [-.45, -.27, 1.25]},
    {name: 'Fighter', size: [ .014, .005, .02 ], position: [-.40, -.25, 1.30]},
  ];
  const prow = new THREE.Shape();
  prow.moveTo(0, .5);
  prow.lineTo(-.20, .43);
  prow.lineTo(-.36, .20);
  prow.lineTo(-.40, -.33);
  prow.lineTo(-.29, -.47);
  prow.lineTo(.29, -.47);
  prow.lineTo(.40, -.33);
  prow.lineTo(.36, .20);
  prow.lineTo(.20, .43);
  prow.closePath();
  const hull = new THREE.ExtrudeGeometry(prow, {depth: .36, bevelEnabled: false});
  hull.rotateX(-Math.PI / 2);

  const fighterProfile = new THREE.Shape();
  fighterProfile.moveTo(0, .5);
  fighterProfile.lineTo(-.5, -.42);
  fighterProfile.lineTo(-.20, -.33);
  fighterProfile.lineTo(0, -.50);
  fighterProfile.lineTo(.20, -.33);
  fighterProfile.lineTo(.5, -.42);
  fighterProfile.closePath();
  const fighterHull = new THREE.ExtrudeGeometry(fighterProfile, {depth: .50, bevelEnabled: false});
  fighterHull.rotateX(-Math.PI / 2);

  for (const {name, size, position, carrier} of formation) {
    const vessel = new THREE.Group();
    vessel.name = name;
    vessel.scale.set(...size);
    vessel.position.set(...position);
    fleet.add(vessel);

    if (name === 'Fighter') {
      detail(vessel, steel, 1, 1, 1, 0, -.50, 0, fighterHull);
      detail(vessel, glass, .17, .50, .22, 0, .25, -.12);
      detail(vessel, glass, .19, .20, .014, 0, -.25, .482);
      continue;
    }

    detail(vessel, armor, 1, 1, 1, 0, -.24, 0, hull);
    detail(vessel, steel, .50, .11, .69, 0, .16, .02);
    detail(vessel, recess, .36, .10, .30, 0, .25, .16);
    detail(vessel, steel, .29, .13, .19, 0, .34, .19);
    detail(vessel, glass, .25, .045, .195, 0, .38, .19);
    detail(vessel, armor, .025, .10, .018, 0, .45, .19);
    detail(vessel, armor, .34, .26, .26, 0, -.37, .04);

    for (const side of [-1, 1]) {
      detail(vessel, steel, .20, .31, .40, side * .40, -.04, .24);
      detail(vessel, stripe, .203, .055, .29, side * .398, .015, .24);
      detail(vessel, armor, .18, .25, .21, side * .35, -.065, .39, cylinder);
      detail(vessel, glass, .126, .18, .004, side * .35, -.065, .498, cylinder);
      detail(vessel, steel, .16, .14, .30, side * .24, .15, -.22);
    }
    if (carrier) carriers.push(vessel);
  }

  loadCarrierModels(carriers, plating);
  const fill = new THREE.HemisphereLight(0xc9dbff, 0x434c62, 1.45);
  const key = new THREE.DirectionalLight(0xffeedb, 2.8);
  key.position.set(-2, 3, -1);
  fleet.add(fill, key);
  return fleet;
}

function makeHullTextures() {
  const size = 512;
  function surface() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return canvas.getContext('2d');
  }
  const paint = surface();
  const relief = surface();
  let seed = 413;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  paint.fillStyle = '#7b838c';
  paint.fillRect(0, 0, size, size);
  relief.fillStyle = '#303030';
  relief.fillRect(0, 0, size, size);

  const rowHeights = [76, 102, 69, 104, 82, 79];
  const panelWidths = [89, 133, 77, 118, 95];
  let y = 0;
  for (const height of rowHeights) {
    let x = Math.floor(random() * 100) - 100;
    for (const width of panelWidths) {
      const shade = 208 + Math.floor(random() * 43);
      const inset = random() < .52;
      const vent = random() < .28;
      for (const offset of [0, size]) {
        const left = x + offset;
        paint.fillStyle = `rgb(${shade - 6}, ${shade}, ${shade + 4})`;
        paint.fillRect(left + 2, y + 2, width - 4, height - 4);
        paint.fillStyle = 'rgba(255,255,255,.55)';
        paint.fillRect(left + 2, y + 2, width - 4, 2);
        paint.fillRect(left + 2, y + 4, 2, height - 6);
        paint.fillStyle = 'rgba(20,28,37,.23)';
        paint.fillRect(left + 4, y + height - 5, width - 7, 3);
        relief.fillStyle = '#c4c4c4';
        relief.fillRect(left + 2, y + 2, width - 4, height - 4);
        if (inset) {
          paint.fillStyle = 'rgba(48,61,75,.26)';
          paint.fillRect(left + 12, y + height - 23, width - 32, 13);
          paint.fillStyle = 'rgba(254,253,241,.53)';
          paint.fillRect(left + 15, y + height - 17, 15, 3);
          relief.fillStyle = '#757575';
          relief.fillRect(left + 12, y + height - 23, width - 32, 13);
        }
        if (vent) {
          for (let slat = 0; slat < 5; slat++) {
            paint.fillStyle = '#8d98a4';
            paint.fillRect(left + 14 + slat * 5, y + 12, 3, 15);
            relief.fillStyle = '#626262';
            relief.fillRect(left + 14 + slat * 5, y + 12, 3, 15);
          }
        }
        paint.fillStyle = 'rgba(41,51,62,.55)';
        for (const boltX of [left + 7, left + width - 11]) {
          paint.fillRect(boltX, y + 7, 3, 3);
          paint.fillRect(boltX, y + height - 11, 3, 3);
        }
      }
      x += width;
    }
    y += height;
  }

  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(random() * size);
    const y = Math.floor(random() * size);
    paint.fillStyle = random() < .5 ? 'rgba(25,31,40,.12)' : 'rgba(255,255,255,.24)';
    paint.fillRect(x, y, 1 + Math.floor(random() * 6), 1);
  }

  function texture(context, colorSpace) {
    const map = new THREE.CanvasTexture(context.canvas);
    map.colorSpace = colorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return map;
  }
  return {
    map: texture(paint, THREE.SRGBColorSpace),
    bumpMap: texture(relief, THREE.NoColorSpace),
    bumpScale: .003,
  };
}

function projectHullUVs(positions, normals) {
  const uv = new Float32Array(positions.length / 3 * 2);
  const repeatsPerKm = 4;
  for (let triangle = 0; triangle < positions.length; triangle += 9) {
    const nx = Math.abs(normals[triangle]);
    const ny = Math.abs(normals[triangle + 1]);
    const nz = Math.abs(normals[triangle + 2]);
    const side = nx >= ny && nx >= nz;
    const deck = !side && ny >= nz;
    const uAxis = side ? 2 : 0;
    const vAxis = deck ? 2 : 1;
    for (let index = triangle; index < triangle + 9; index += 3) {
      const vertex = index / 3 * 2;
      uv[vertex] = positions[index + uAxis] * repeatsPerKm;
      uv[vertex + 1] = positions[index + vAxis] * repeatsPerKm;
    }
  }
  return uv;
}

async function loadCarrierModels(vessels, plating) {
  try {
    const response = await fetch(new URL('./assets/flagship-mesh.bin', import.meta.url));
    if (!response.ok) throw new Error(`Flagship mesh returned ${response.status}`);
    const buffer = await response.arrayBuffer();
    const header = new DataView(buffer);
    const metal = (color, metalness = .26, roughness = .51) =>
      new THREE.MeshStandardMaterial({color, metalness, roughness, ...plating});
    const light = color => new THREE.MeshBasicMaterial({color});
    const materials = [
      metal(0x222b3c), metal(0x738092), metal(0x9aa5b2, .4),
      metal(0xc1c7d4, .39), metal(0x455065), metal(0x9b2826),
      metal(0xb66733, .36), light(0xffba56), light(0x5acbff),
      light(0xd9faff), new THREE.MeshStandardMaterial({
        color: 0x703716, emissive: 0xb94613, emissiveIntensity: .38, roughness: .68, ...plating,
      }),
    ];
    const model = new THREE.Group();
    let offset = 0;
    for (const material of materials) {
      const vertexCount = header.getUint32(offset, true);
      offset += 4;
      const components = vertexCount * 3;
      const packedPositions = new Int16Array(buffer, offset, components);
      offset += components * 2;
      const normals = new Int16Array(buffer, offset, components);
      offset += components * 2;
      const geometry = new THREE.BufferGeometry();
      const positions = Float32Array.from(packedPositions, value => value / 10000);
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
      geometry.setAttribute('uv', new THREE.BufferAttribute(projectHullUVs(positions, normals), 2));
      model.add(new THREE.Mesh(geometry, material));
    }
    addEnginePlumes(model);
    for (const vessel of vessels) {
      vessel.clear();
      vessel.scale.divide(new THREE.Vector3(.667, .4, 2));
      vessel.add(model.clone());
    }
  } catch (error) {
    console.warn('Could not load detailed carrier models', error);
  }
}

function addEnginePlumes(model) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(canvas.width, canvas.height);
  for (let x = 0; x < canvas.width; x++) {
    const along = x / (canvas.width - 1);
    for (let y = 0; y < canvas.height; y++) {
      const across = (y + .5 - canvas.height / 2) / (canvas.height / 2);
      const width = .55 * (1 - .80 * along);
      const intensity = Math.exp(-3.5 * (across / width) ** 2) * (1 - along) ** 1.8;
      const core = Math.exp(-17 * (across / width) ** 2) * (1 - along) ** 3;
      const i = (y * canvas.width + x) * 4;
      pixels.data.set([50 + 185 * core, 128 + 127 * core, 255, 255 * intensity], i);
    }
  }
  context.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const geometry = new THREE.PlaneGeometry(.24, .14);
  geometry.rotateY(-Math.PI / 2);
  for (const side of [-1, 1]) {
    for (const height of [-.093, -.005]) {
      for (const angle of [0, Math.PI / 2]) {
        const plume = new THREE.Mesh(geometry, material);
        plume.position.set(side * .233, height, 1.08);
        plume.rotation.z = angle;
        model.add(plume);
      }
    }
  }
}

function format(value, decimals = 0) {
  if (value >= 1e10 || (value > 0 && value < 10 ** -decimals && decimals > 0)) return value.toExponential(2);
  return value.toLocaleString('en-US', {maximumFractionDigits: decimals});
}

const vertexShader = `
  varying vec3 localPosition;
  varying vec3 viewNormal;
  varying vec2 surfaceUV;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    localPosition = position;
    viewNormal = normalize(normalMatrix * normal);
    surfaceUV = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

function litMaterial(map, sunward) {
  return new THREE.ShaderMaterial({
    uniforms: { surfaceMap: {value: map}, sunward: {value: sunward} },
    vertexShader,
    fragmentShader: `
      uniform sampler2D surfaceMap;
      uniform vec3 sunward;
      varying vec3 viewNormal;
      varying vec2 surfaceUV;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec3 light = normalize((viewMatrix * vec4(sunward, 0.0)).xyz);
        vec3 normal = normalize(viewNormal);
        float daylight = smoothstep(-0.12, 0.85, dot(normal, light));
        vec3 surface = texture2D(surfaceMap, surfaceUV).rgb;
        float haze = pow(1.0 - max(normal.z, 0.0), 4.0) * daylight;
        gl_FragColor = vec4(surface * (0.065 + 1.06 * daylight) + vec3(.12,.15,.2) * haze, 1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

function makeRings(sunward, tilt) {
  const inner = 74658 / 60268;
  const outer = 140270 / 60268;
  const geometry = new THREE.RingGeometry(inner, outer, 256);
  geometry.rotateX(-Math.PI / 2);
  const localLight = sunward.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), -tilt);
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { localLight: {value: localLight}, inner: {value: inner}, outer: {value: outer} },
    vertexShader,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    fragmentShader: `
      uniform vec3 localLight;
      uniform float inner;
      uniform float outer;
      varying vec3 localPosition;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      float wave(float radius, float frequency) {
        float antialias = 1.0 - smoothstep(.45, 2.5, fwidth(radius) * frequency);
        return sin(radius * frequency) * antialias;
      }
      void main() {
        #include <logdepthbuf_fragment>
        float radius = length(localPosition.xz);
        float r = (radius - inner) / (outer - inner);
        float ringB = smoothstep(.23,.29,r) * (1.0 - smoothstep(.671,.682,r));
        float ringA = smoothstep(.743,.753,r) * (1.0 - smoothstep(.969,.98,r));
        float ringC = smoothstep(.008,.029,r) * (1.0 - smoothstep(.27,.31,r));
        float ringF = exp(-pow((r-.998)*510.,2.));
        float bands = .84 + .08*wave(r,67.) + .06*wave(r,181.) + .07*wave(r,550.) + .04*wave(r,1300.);
        float alpha = (ringB*.87 + ringA*.69 + ringC*.32 + ringF*.42) * bands;
        float alignment = dot(localPosition, localLight);
        float impact = length(localPosition - alignment * localLight);
        float shadow = alignment < 0.0 ? smoothstep(.91,1.01,impact) : 1.0;
        vec3 color = mix(vec3(.42,.32,.25), vec3(.89,.76,.59), clamp(ringB*.85+ringA*.57 + bands*.17,0.,1.));
        gl_FragColor = vec4(color * (.13 + .87*shadow), alpha);
        #include <colorspace_fragment>
      }
    `,
  }));
}

function makeStarfield() {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let seed = 47;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let index = 0; index < 390; index++) {
    const x = random() * canvas.width;
    const y = 1100 + 240 * Math.sin(x / canvas.width * Math.PI * 2) + (random() - .5) * 460;
    const radius = 45 + 130 * random();
    const cloud = ctx.createRadialGradient(x, y, 0, x, y, radius);
    cloud.addColorStop(0, index % 3 ? '#607ba30a' : '#ad86681a');
    cloud.addColorStop(1, '#18243b00');
    ctx.fillStyle = cloud;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  for (let index = 0; index < 19000; index++) {
    const x = random() * canvas.width;
    const y = index % 3 ? random() * canvas.height
      : 1100 + 240 * Math.sin(x / canvas.width * Math.PI * 2) + (random() + random() + random() - 1.5) * 290;
    const brightness = random() ** 7;
    const radius = .36 + brightness * 1.55;
    ctx.fillStyle = `rgba(${index % 5 ? '201,222,255' : '255,215,173'},${.15 + brightness * .8})`;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    if (brightness > .96) {
      ctx.fillStyle = '#bbd9ff50';
      ctx.fillRect(x - 4, y - .3, 8, .6);
      ctx.fillRect(x - .3, y - 4, .6, 8);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

if (renderer) startFlight();
