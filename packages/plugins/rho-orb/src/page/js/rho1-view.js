import * as THREE from '/vendor/three.module.js';
import {Rho} from '../rho1/rho.js';
import {buildLab} from '../rho1/lab.js';
import {frameDelay} from './orb-policy.js';
export function createOrb(canvas){
 const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.setClearColor(0,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(34,1,.1,30);camera.position.set(0,.05,4.6);camera.lookAt(0,0,0);
 // Bake the approved room once; retain crisp ceiling highlights without drawing the room every frame.
 const room=new THREE.Scene();room.background=new THREE.Color('#e5e9ef');room.add(buildLab());
 const target=new THREE.WebGLCubeRenderTarget(256,{generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
 const cubeCamera=new THREE.CubeCamera(.05,60,target);cubeCamera.position.set(0,2,0);cubeCamera.update(renderer,room);
 room.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material?.dispose();});
 const rho=new Rho(target.texture,{quality:'high'});scene.add(rho.root);
 let timer=null,visible=!document.hidden,phase='idle',clock=0,disposed=false,frames=0,last=performance.now();
 function tick(now){timer=null;if(disposed||!visible)return;const dt=Math.min(Math.max((now-last)/1000,0),.04);last=now;clock+=dt;rho.update(clock,dt,camera);renderer.render(scene,camera);frames++;if(frameDelay({visible})!==null)timer=requestAnimationFrame(tick);}
 function wake(){if(visible&&timer===null){last=performance.now();timer=requestAnimationFrame(tick);}}
 function resize(){const r=canvas.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);camera.aspect=Math.max(1,r.width)/Math.max(1,r.height);camera.updateProjectionMatrix();rho.lights.uniforms.uScale.value=Math.max(1,r.height)*renderer.getPixelRatio()/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));wake();}
 const observer=new ResizeObserver(resize);observer.observe(canvas);
 // Draw only when both the page is showing and the owner wants this orb on screen (a hidden stage, a closed dialog).
 let wanted=true;
 function apply(){visible=wanted&&!document.hidden;if(!visible){cancelAnimationFrame(timer);timer=null;}else wake();}
 function visibility(on){wanted=on;apply();}
 document.addEventListener('visibilitychange',apply);
 const view={
  state(value){phase={active:'listening'}[value]||value;rho.setVoicePhase(['listening','thinking','speaking'].includes(phase)?phase:'idle');wake();},
  mood(value){rho.setMood(value);wake(1600);},
  intent(name,angle=0){rho.setIntent(name,{angle});wake();},
  tint(hex){rho.setLightTint(hex);wake();},
  level(value){rho.setSpeechEnergy(value);if(value>.06)wake(350);},
  visible:visibility,
  stats:()=>({frames,scheduled:timer!==null,visible,phase,pixelRatio:renderer.getPixelRatio(),quality:rho.quality}),
  dispose(){disposed=true;cancelAnimationFrame(timer);observer.disconnect();scene.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material?.dispose();});target.dispose();renderer.dispose();}
 };resize();return view;
}
