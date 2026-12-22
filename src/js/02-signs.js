// One set of shared sign textures, including when the player switches tracks.
const raceSigns = {};
const lofiFace = new Image();
lofiFace.src = 'driver-faces.png';
function signMaterial(kind) {
  if (raceSigns[kind]) return raceSigns[kind];
  const canvas = document.createElement('canvas');
  const [w,h] = { gate:[2048,256], water:[1024,448], waterLeft:[1024,448], rail:[512,160] }[kind];
  canvas.width = w; canvas.height = h;
  const map = new THREE.CanvasTexture(canvas);
  map.encoding = THREE.sRGBEncoding; map.anisotropy = MAX_ANISO;
  const c = canvas.getContext('2d');
  // Fit the same lettering on devices that have to use the offline font.
  function label(text,x,y,width,height,ink) {
    c.save();
    c.font = '900 120px "Rubik", "Arial Black", Arial, sans-serif';
    const m = c.measureText(text);
    c.translate(x,y);
    c.transform(1,0,-.17,1,0,0);
    c.scale(width/m.width,height/(m.actualBoundingBoxAscent || 86));
    c.fillStyle = '#061c52'; c.fillText(text,0,6);
    c.fillStyle = ink; c.fillText(text,0,0);
    c.restore();
  }
  function face(x,y,size) {
    if (lofiFace.naturalWidth) c.drawImage(lofiFace,0,0,lofiFace.naturalWidth/5,lofiFace.naturalHeight,x,y,size,size);
  }
  function paint() {
    const blue = c.createLinearGradient(0,0,0,h);
    blue.addColorStop(0,'#117ef2'); blue.addColorStop(1,'#042589');
    c.fillStyle = blue; c.fillRect(0,0,w,h);
    if (kind === 'gate') {
      c.fillStyle = '#00efff'; c.fillRect(0,h-16,w,16);
      for (const x of [828,850]) {
        c.fillStyle = x === 828 ? '#00efff' : '#071c41';
        c.beginPath(); c.moveTo(x,0); c.lineTo(w,0); c.lineTo(w,h-16); c.lineTo(x-100,h-16); c.fill();
      }
      for (const edge of [0,w-180]) for (let i=0;i<3;i++) for(let j=0;j<4;j++) {
        c.fillStyle = (i+j)%2 ? '#fff' : '#091c39';
        c.fillRect(edge+i*60,j*60,60,60);
      }
      face(196,1,238);
      label('LOFI',441,174,262,106,'white');
      label('YETI',890,186,370,133,'white');
      label('SLIDE',1310,186,455,133,'#ffda17');
    } else if (kind === 'water' || kind === 'waterLeft') {
      for (const [y,ink] of [[387,'#02e4fc'],[412,'#017dec'],[435,'#013aab']]) {
        c.fillStyle = ink; c.beginPath(); c.moveTo(0,y);
        c.bezierCurveTo(170,y-92,275,y+90,485,y); c.bezierCurveTo(675,y-79,806,y+73,w,y-44);
        c.lineTo(w,h); c.lineTo(0,h); c.fill();
      }
      // Keep text on the edge nearest the road as the board leaves the view.
      const left = kind === 'waterLeft', offset = left ? 350 : 0;
      face(left ? -9 : 635,7,407);
      label('RACE FOR',offset+59,126,393,76,'white');
      label('CLEAN WATER',offset+33,237,594,94,'#ffe21b');
      label('LOFI FOUNDATION',offset+36,319,539,57,'white');
    } else {
      c.fillStyle = 'white'; c.beginPath(); c.moveTo(89,15);
      c.bezierCurveTo(67,51,34,78,40,106); c.bezierCurveTo(52,168,141,150,137,99);
      c.quadraticCurveTo(136,76,89,15); c.fill();
      c.fillStyle='#0646b6'; c.beginPath(); c.arc(73,101,14,0,TAU); c.fill();
      label('LOFI',164,127,286,92,'white');
    }
    if (kind !== 'rail') {
      // A little wind-blown snow over the upper lip, clear of the lettering.
      c.fillStyle = '#effaff'; c.beginPath(); c.moveTo(0,0);
      for(let x=0;x<=w;x+=8) c.lineTo(x,9+4*Math.sin(x*.026)+2*Math.cos(x*.061));
      c.lineTo(w,0); c.fill();
    }
    map.needsUpdate = true;
  }
  paint();
  if (!lofiFace.complete) lofiFace.addEventListener('load',paint,{once:true});
  document.fonts?.load('800 120px Rubik').then(paint).catch(()=>{});
  return raceSigns[kind] = new THREE.MeshBasicMaterial({map});
}

// Hand-picked centreline samples and side of the road, clear of trees,
// jumps, shortcuts, junctions and the two levels of the bridge.
const waterSites = {
  snow: [[148,-1],[713,1]],
  bridge: [[150,1],[453,1],[682,-1]],
  circuit: [[470,1],[1726,-1],[2728,1]]
};
function addRaceSigns(group,id) {
  const {quad,finish} = triangleBatch();
  function panel(kind,width,height,x,y,z,yaw) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width,height),signMaterial(kind));
    mesh.name = 'Lofi ' + kind;
    mesh.rotation.y = yaw; mesh.position.set(x,y,z); group.add(mesh);
  }
  // Start lights and the finish checker in the kit have different widths.
  // Face the incoming drivers, leaving posts and the full opening untouched.
  if (id === 'bridge') {
    for (const [x,z,width] of [[.17,4.29,14.7],[-.31,-26.73,14.65]]) {
      const y = H[0]+GATE_CLEARANCE;
      panel('gate',width,1.65,x,y+.825,z,0);
      const a=x-width/2, b=x+width/2;
      quad([a,y,z],[a,y,z-.7],[b,y,z-.7],[b,y,z],0x102443);
      quad([a,y,z-.7],[a,y+1.65,z-.7],[b,y+1.65,z-.7],[b,y,z-.7],0x102443);
      quad([a,y+1.65,z],[b,y+1.65,z],[b,y+1.65,z-.7],[a,y+1.65,z-.7],0xf1fbff);
    }
    // The fence on the start straight is slightly skewed after widening.
    for (const [x,z,side] of [[-7.14,-5,1],[-7.46,-17,1],[7.07,-11,-1],[6.83,-22,-1]]) {
      panel('rail',4.4,1.27,x,1.07,z,side*Math.PI/2-.024);
    }
  }
  const width = 11, height = 4.8;
  for (const [i,side] of waterSites[id]) {
    const p = P[i].clone().addScaledVector(NRM[i],side*(HW+8));
    const front = P[i-26].clone().sub(p).normalize();
    const right = new THREE.Vector3(front.z,0,-front.x);
    const at = (dx,y,dz) => [p.x+right.x*dx+front.x*dz,y,p.z+right.z*dx+front.z*dz];
    // Batch the frame, snow cap and uprights for all boards in one draw.
    function box(dx,w,bottom,top,depth,ink) {
      const a=dx-w/2, b=dx+w/2;
      const ring = y=>[at(a,y,depth),at(b,y,depth),at(b,y,-depth),at(a,y,-depth)];
      const lo=ring(bottom), hi=ring(top);
      for(let j=0;j<4;j++) quad(lo[j],lo[(j+1)%4],hi[(j+1)%4],hi[j],ink);
      quad(...hi,ink); quad(...lo,ink);
    }
    const ground = dx => terrainH(p.x+right.x*dx,p.z+right.z*dx);
    const y = Math.max(H[i],ground(-5.5),ground(5.5))+1.7;
    for(const dx of [-3.7,3.7]) box(dx,.42,ground(dx)-.5,y,.17,0x273c57);
    box(0,width+.26,y-.13,y+height+.08,.18,0x12284a);
    box(0,width+.44,y+height+.08,y+height+.31,.28,0xf1fbff);
    panel(side < 0 ? 'waterLeft' : 'water',width,height,...at(0,y+height/2,.19),Math.atan2(front.x,front.z));
    // An off-road player must not pass through the face or the supports.
    const [ax,,az]=at(-5.65,0,0), [bx,,bz]=at(5.65,0,0);
    addBarrier(ax,az,bx,bz,.25);
  }
  const frames = new THREE.Mesh(finish(),alpineMaterial);
  frames.name = 'Lofi frames'; frames.castShadow = true; group.add(frames);
}
