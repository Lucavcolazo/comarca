// games/tictactoe/scene.js — el tablero 3D del ta-te-ti sobre una mesa. El shell (core/app.js) le da el contenedor y la sesión.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** ctx: { el, session, mySeat(), act(action) } → devuelve { update(state), dispose() } */
export function mount({ el, session, mySeat, act }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.shadowMap.enabled = true;
  el.appendChild(renderer.domElement); renderer.domElement.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#1a1410');
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100); camera.position.set(0, 7, 6.5);
  const controls = new OrbitControls(camera, renderer.domElement); controls.enablePan = false; controls.maxPolarAngle = 1.3;
  scene.add(new THREE.HemisphereLight(0xffe0bc, 0x2a1a0a, 1.1));
  const sun = new THREE.DirectionalLight(0xffcf98, 2.2); sun.position.set(3, 8, 4); sun.castShadow = true; scene.add(sun);
  const wood = new THREE.MeshStandardMaterial({ color: '#7a4a26', roughness: 0.8 }), cell = new THREE.MeshStandardMaterial({ color: '#d8c79b', roughness: 0.9 });
  const table = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 0.4, 48), wood); table.position.y = -0.2; table.receiveShadow = true; scene.add(table);
  const spots = [], marks = new THREE.Group(); scene.add(marks);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 1.6), cell); m.position.set((i % 3 - 1) * 1.8, 0.06, (Math.floor(i / 3) - 1) * 1.8); m.receiveShadow = true; m.userData.cell = i; scene.add(m); spots.push(m);
  }
  const colors = ['#c8372d', '#2f63c4'];
  const piece = (pl, i) => {
    const mat = new THREE.MeshStandardMaterial({ color: colors[pl] || '#fff', roughness: 0.4 });
    const g = pl === 0 ? new THREE.TorusGeometry(0.5, 0.15, 12, 32) : new THREE.BoxGeometry(0.28, 0.4, 1.3);
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.position.copy(spots[i].position).setY(0.4);
    if (pl === 0) m.rotation.x = Math.PI / 2; else { m.rotation.y = Math.PI / 4; const b = new THREE.Mesh(g, mat); b.rotation.y = Math.PI / 2; b.castShadow = true; m.add(b); }
    return m;
  };
  function update(st) {
    marks.clear(); st.board.forEach((c, i) => { if (c !== null) marks.add(piece(c, i)); });
    spots.forEach((s, i) => { s.material = st.line?.includes(i) ? new THREE.MeshStandardMaterial({ color: '#7fd08a' }) : cell; });
  }
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  const onClick = e => {
    const r = renderer.domElement.getBoundingClientRect(); ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(spots)[0]; if (hit) act({ type: 'mark', cell: hit.object.userData.cell });
  };
  renderer.domElement.addEventListener('click', onClick);
  const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }; resize(); addEventListener('resize', resize);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
  update(session.state);
  return { update, dispose() { renderer.setAnimationLoop(null); removeEventListener('resize', resize); renderer.domElement.remove(); renderer.dispose(); } };
}
