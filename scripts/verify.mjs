import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const remote = process.argv[2];
const local = remote ? null : await preview({base:"/bizon-world/",preview:{host:"127.0.0.1",port:4297}});
const url = remote || local.resolvedUrls.local[0];
const model = await readFile("public/models/truck-1200r20.glb");
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || "chrome"});
const artifacts = ".lab/"+(remote?"public":"built");
await mkdir(artifacts,{recursive:true});
const frames = page => page.evaluate(async()=>{
  for(let i=0; i<6; ++i)await new Promise(requestAnimationFrame);
});
const ready = page=>page.waitForSelector('main[data-state="ready"]',{timeout:60000});
const snap = (p,name) => p.screenshot({path:artifacts+"/"+name+".jpg",quality:89,scale:"css"});
const ellipse = page=>page.locator("ellipse").evaluate(el=>[el.cx.baseVal.value,el.cy.baseVal.value,el.rx.baseVal.value,el.ry.baseVal.value]);
async function check(page, width) {
  const result=await page.evaluate(()=>{
    const grid=document.querySelector(".landscapes");
    const button=grid.firstElementChild;
    const style=getComputedStyle(button);
    const canvas=document.querySelector("canvas");
    const gl=canvas.getContext("webgl2");
    const info={
      innerWidth,clientWidth:document.documentElement.clientWidth,
      mobile:matchMedia("(max-width:639px)").matches,tablet:matchMedia("(min-width:640px)").matches,
      display:getComputedStyle(grid).display,gridTemplateColumns:getComputedStyle(grid).gridTemplateColumns,
      gridWidth:getComputedStyle(grid).width,width:style.width,minWidth:style.minWidth,maxWidth:style.maxWidth,
      offsetWidth:button.offsetWidth,parentWidth:button.parentElement.offsetWidth,
      overflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
      fit:[...document.querySelectorAll('header button,.tools button,.landscapes button,#auto')].every(b=>{
        const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;
      }),
      webgl:!!gl&&!gl.isContextLost()&&canvas.width>0&&getComputedStyle(document.querySelector(".cover")).opacity==="0"
    };
    console.log(info);
    return info;
  });
  console.log(JSON.stringify(result));
  assert.equal(result.innerWidth,width);
  assert.equal(result.clientWidth,width);
  assert.equal(result.mobile,width<640);assert.equal(result.tablet,width>=640);
  assert.equal(result.display,"grid");assert.equal(result.gridTemplateColumns.split(" ").length,4);
  assert.ok(result.offsetWidth<=result.parentWidth && !result.overflow && result.fit && result.webgl);
}

try {
  for(const [width,height] of (remote?[[1440,1000],[390,844]]:[[1440,1000],[390,844],[768,1024],[1024,900],[844,390],[900,740]])){
    const touch=width<900;
    const page=await browser.newPage({viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:touch?2:1});
    const errors=[], models=[];
    page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",r=>{if(r.url().endsWith(".glb"))models.push(r);});
    await page.route("**/*",r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
    if(width===1440) await page.addInitScript(()=>{
      const getContext=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        const ctx=getContext.call(this,type,...args);
        if(type==="2d" && this.width===160 && this.height===640)window.printContext=ctx;
        return ctx;
      };
    });
    await page.goto(url,{waitUntil:"domcontentloaded",timeout:60000});
    await ready(page);
    await page.waitForFunction(()=>getComputedStyle(document.querySelector(".cover")).opacity==="0");
    await check(page,width);
    await snap(page,width+"-snow");
    assert.equal(models.length,1);assert.ok((await models[0].body()).equals(model));
    const initial=await ellipse(page);
    assert.ok(initial[2]>60);
    if(width===1440){
      const fill=await page.evaluate(()=>{
        const data=window.printContext.getImageData(0,0,160,640).data;
        let white=0;
        for(let i=0;i<data.length;i+=4) white+=data[i];
        return white/(160*640*255);
      });
      console.log("tread coverage",fill);
      assert.ok(fill>.53 && fill<.90,"Incomplete contact print");
      const [cx,cy,rx,ry]=initial;
      await page.mouse.move(cx+rx,cy);
      await page.mouse.down();
      assert.equal(await page.locator("#ring").getAttribute("data-dragging"),"true");
      await page.mouse.move(cx+rx*.866,cy+ry*.5,{steps:10});
      await page.mouse.up();await frames(page);
      assert.equal(await page.locator("#ring").getAttribute("data-dragging"),"false");
      await snap(page,"ring-drag");
      await page.locator("#reset").click();await frames(page);
      await page.mouse.move(width/2,height/2);
      await page.mouse.down();
      await page.mouse.move(width/2+240,height/2+50,{steps:8});
      await page.mouse.up();await frames(page);
      const orbit=await ellipse(page);
      assert.ok(Math.abs(orbit[2]-initial[2])>40);
      await snap(page,"angle");
      for(const name of ["mud","sand","road","snow"]) {
        await page.locator('[data-kind="'+name+'"]').click();
        await page.waitForSelector('canvas[data-world="'+name+'"]',{timeout:50000});
        await frames(page);
        assert.equal(await page.locator('[data-kind="'+name+'"]').getAttribute("aria-pressed"),"true");
        assert.equal(await page.locator("main").getAttribute("data-state"),"ready");
        assert.deepEqual(await ellipse(page),orbit);
        await snap(page,width+"-rotated-"+name);
        console.log(name, "rendered");
      }
      assert.equal(models.length,1);
      await page.locator("#reset").click();await frames(page);
      await page.locator("#plus").click();await frames(page);
      assert.ok((await ellipse(page))[3]>initial[3]+4);
      await page.locator("#reset").click();await page.waitForTimeout(1050);
      await page.mouse.move(width/2,height/2);
      await page.mouse.wheel(0,-175);await frames(page);
      assert.ok((await ellipse(page))[3]>initial[3]+10);
      await page.locator("#macro").click();
      await page.mouse.move(width/2,height/2);
      await page.waitForTimeout(1650);
      const before=await snap(page,"macro");
      await page.mouse.down();await page.mouse.move(width/2,height/2+120,{steps:10});await page.mouse.up();
      await frames(page);
      assert.ok(!(await snap(page,"macro-drag")).equals(before));
      await page.locator("#overall").click();
      await page.waitForTimeout(1600);
      await page.locator("#auto").click();
      await page.waitForTimeout(610);
      assert.ok(Math.abs((await ellipse(page))[2]-initial[2])>3);
      await page.locator("#reset").click();
      await page.locator("#specs").click();
      assert.ok(await page.getByRole("dialog").isVisible());
      await page.keyboard.press("Escape");
      assert.equal(await page.getByRole("dialog").count(),0);
      if(!remote) {
        await page.route("**/mud-base.webp",r=>r.abort());
        await page.locator('[data-kind="mud"]').click();
        await page.getByText(/Не удалось загрузить ландшафт/).waitFor();
        assert.equal(await page.locator("canvas").getAttribute("data-world"),"snow");
        await page.unroute("**/mud-base.webp");
        assert.ok(errors.every(e=>e.includes("ERR_FAILED")),JSON.stringify(errors));
        errors.length=0;
        await page.locator('[data-kind="sand"]').click();
        await page.locator('[data-kind="mud"]').click();
        await page.waitForSelector('canvas[data-world="mud"]');
        await frames(page);
        assert.equal(await page.locator('[data-kind="mud"]').getAttribute("aria-pressed"),"true");
      }
    }
    if(width===390) {
      const cdp=await page.context().newCDPSession(page);
      const touch=(type,touchPoints)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
      await touch("touchStart",[{x:176,y:418}]);
      await touch("touchMove",[{x:261,y:453}]);
      await touch("touchEnd",[]);await frames(page);
      assert.ok(Math.abs((await ellipse(page))[2]-initial[2])>12);
      await page.locator("#reset").tap();await frames(page);
      await touch("touchStart",[{x:166,y:419},{x:225,y:419}]);
      await touch("touchMove",[{x:145,y:419},{x:247,y:419}]);
      await touch("touchEnd",[]);await frames(page);
      assert.ok((await ellipse(page))[3]>initial[3]+10);
      await page.locator("#reset").tap();
      await page.locator('[data-kind="road"]').tap();
      await page.waitForSelector('canvas[data-world="road"]',{timeout:50000});await frames(page);
      await snap(page,"phone-road");
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
  if(!remote){
    for(const test of ["reduce","model","context"]) {
      const page=await browser.newPage({reducedMotion:test==="reduce"?"reduce":"no-preference"});
      if(test==="model")await page.route("**/*.glb",r=>r.abort());
      await page.goto(url);
      if(test==="context"){
        await ready(page);
        await page.evaluate(()=>document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
      }
      await page.waitForSelector('main[data-state="poster"]');
      assert.ok(await page.locator("#retry").isVisible());
      if(test==="model") {
        await page.unroute("**/*.glb");
        await page.locator("#retry").click();await ready(page);
      }
      await page.close();
      console.log(test,"fallback passed");
    }
  }
  console.log("PASS",url);
} finally {
  await browser.close();await local?.close();
}
