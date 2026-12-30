import "@fontsource-variable/manrope";
import "./style.css";
import type { TireViewer } from "./tireViewer";
import type { Kind } from "./land";

const get = <T extends HTMLElement=HTMLButtonElement>(q:string)=>document.querySelector<T>(q)!;
const app=get<HTMLElement>("main");
const canvas=get<HTMLCanvasElement>("canvas");
const ring=document.querySelector<SVGSVGElement>("#ring")!;
const poster=get<HTMLImageElement>(".cover");
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const dialog=get<HTMLDialogElement>("dialog");
const retry=get("#retry");
const statusText=get<HTMLElement>("#status");
const tools=get<HTMLDivElement>(".tools");
const controls=[...document.querySelectorAll<HTMLButtonElement>("button[data-kind]")];
const auto=get("#auto");
let viewer:TireViewer|undefined;
let loader:AbortController|undefined;
let selection=0;
let visible=true;
let macro=false;
let rotating=false;
let hint=0;

function press(button:HTMLElement,value:boolean) {
  button.setAttribute("aria-pressed",String(value));
}
function active() {
  viewer?.setActive(visible && !document.hidden && !dialog.open);
}
function toggleAuto(value:boolean) {
  rotating=value;
  viewer?.setAuto(value);
  press(auto,value);
}
function mode(value:boolean) {
  macro=value;
  toggleAuto(false);
  viewer?.setMacro(value);
  press(get("#overall"),!value);
  press(get("#macro"),value);
  ring.tabIndex=value?-1:0;
  ring.setAttribute("aria-hidden",String(value));
  app.dataset.macro=String(value);
}
function notify(text:string, keep=false) {
  clearTimeout(hint);
  statusText.textContent=text;
  statusText.parentElement!.hidden=!text;
  if(text && !keep) hint=window.setTimeout(()=>notify(""),3200);
}
function release() {
  selection++;
  loader?.abort();
  viewer?.dispose();
  loader=viewer=undefined;
  for(const c of controls)c.removeAttribute("aria-busy");
  canvas.tabIndex=ring.tabIndex=-1;
  poster.removeAttribute("aria-hidden");
  for (const el of [tools,auto,...controls]) el.inert=true;
}
function fallback(quiet=false) {
  release();
  app.dataset.state="poster";
  retry.hidden=false;
  retry.textContent=quiet?"Запустить 3D":"Повторить";
  notify(quiet?"Анимация отключена":"Не удалось открыть 3D. Проверьте подключение и WebGL 2.",true);
}
async function start() {
  release();
  const job=new AbortController();
  loader=job;
  retry.hidden=true;
  app.dataset.state="loading";
  notify("Загрузка 3D",true);
  try {
    if(!canvas.getContext("webgl2",{alpha:true,antialias:true})) return fallback();
    const {createTireViewer}=await import("./tireViewer");
    if(job.signal.aborted) return;
    const next=await createTireViewer(canvas,ring,job.signal,()=>fallback());
    if(job.signal.aborted) return next.dispose();
    viewer=next;
    mode(false);
    for(const b of controls)press(b,b.dataset.kind==="snow");
    active();
    // Keep the poster up through initial WebGL shader compilation.
    requestAnimationFrame(()=>{
      if(job.signal.aborted)return;
      app.dataset.state="ready";
      poster.setAttribute("aria-hidden","true");
      canvas.tabIndex=0;
      for (const el of [tools,auto,...controls]) el.inert=false;
      notify("");
    });
  } catch(error) {
    if(!job.signal.aborted){console.warn(error);fallback();}
  }
}
for(const b of controls) {
  b.addEventListener("click",async()=>{
    if(!viewer)return;
    const turn=++selection;
    const kind=b.dataset.kind as Kind;
    for(const choice of controls)choice.removeAttribute("aria-busy");
    b.setAttribute("aria-busy","true");
    try {
      await viewer.setWorld(kind);
      if(selection!==turn)return;
      for(const choice of controls)press(choice,choice===b);
      notify("");
    }catch {
      if(selection===turn) notify("Не удалось загрузить ландшафт. Попробуйте ещё раз.");
    } finally {
      if(selection===turn)b.removeAttribute("aria-busy");
    }
  });
}
get("#macro").onclick=()=>mode(true);
get("#overall").onclick=()=>mode(false);
get("#plus").onclick=()=>viewer?.zoomOverall(1);
get("#minus").onclick=()=>viewer?.zoomOverall(-1);
get("#reset").onclick=()=>{mode(false);viewer?.reset();};
auto.onclick=()=>toggleAuto(!rotating);
for (const event of ["pointerdown","keydown","wheel"]) {
  get<HTMLElement>(".stage").addEventListener(event,()=>toggleAuto(false),{passive:true,capture:true});
}
get("#specs").onclick=()=>{dialog.showModal();active();};
get("#close").onclick=()=>dialog.close();
dialog.onclose=active;
dialog.onclick=e=>{
  const r=dialog.getBoundingClientRect();
  if(e.target===dialog && (e.clientX<r.left || e.clientY<r.top || e.clientX>r.right || e.clientY>r.bottom))dialog.close();
};
const fullscreen=get("#fullscreen");
fullscreen.hidden=!document.fullscreenEnabled;
fullscreen.onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{ if(app.dataset.state==="ready")notify("Браузер ограничил полноэкранный режим."); }
};
document.onfullscreenchange=()=>{
  const expanded=!!document.fullscreenElement;
  fullscreen.setAttribute("aria-label",expanded?"Выйти из полноэкранного режима":"На весь экран");
  fullscreen.querySelector("path")!.setAttribute("d",expanded?"M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5":"M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5");
};
document.addEventListener("visibilitychange",active);
new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;active();}).observe(app);
canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();fallback();});
window.addEventListener("pagehide",release);
function boot(){ if(reduced.matches)fallback(true);else void start(); }
window.addEventListener("pageshow",e=>{if(e.persisted)boot();});
reduced.addEventListener("change",boot);
retry.onclick=()=>void start();
boot();
