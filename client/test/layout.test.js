import assert from "node:assert/strict";
import test from "node:test";
import { defaults, geometry, selectView, fit } from "../src/components/meeting/layout.js";

const sizes = [[320,568],[360,800],[390,844],[430,932],[768,1024],[1024,768],[1280,720],
  [1366,768],[1440,900],[1920,1080],[2560,1440],[844,390],[568,320]];
const counts = [1,2,3,4,5,6,8,9,12,16,25,49,100];
const ratios = [16/9,4/3,1,9/16,16/10,21/9];

function validate(plan,w,h) {
  const boxes = [plan.main,...plan.slots,plan.nav].filter(Boolean);
  for (const [i,a] of boxes.entries()) {
    assert.ok(a.width>0 && a.height>0 && a.left>=-0.01 && a.top>=-0.01);
    assert.ok(a.left+a.width<=w+.01 && a.top+a.height<=h+.01);
    for (const b of boxes.slice(i+1)) {
      assert.ok(a.left+a.width<=b.left+.01 || b.left+b.width<=a.left+.01 ||
        a.top+a.height<=b.top+.01 || b.top+b.height<=a.top+.01);
    }
  }
}

test("gallery, share and pin geometry with panel, phone, desktop and fullscreen bounds", () => {
  for (const [vw,vh] of sizes) {
    const mobile = vw <= 900;
    const width = vw-(mobile ? 20 : 32), height = vh-(vh<510 ? 128 : mobile ? 164 : 158);
    for (const [w,h] of [[width,height],[vw,vh],...(!mobile ? [[width-347,height]] : [])]) {
      for (const count of counts) for (const ratio of ratios) {
        const sources = Array(count).fill(ratio);
        const grid = geometry(w,h,sources,defaults,false);
        assert.ok(grid.slots.length >= Math.min(count,2));
        validate(grid,w,h);
        for (const position of ["Auto","Right","Bottom"]) {
          const plan = geometry(w,h,sources,{...defaults,position},true,false,ratio);
          validate(plan,w,h);
          const source = fit(plan.main.width,plan.main.height,ratio);
          assert.ok(Math.abs(source.width/source.height-ratio)<1e-6);
          assert.ok(source.left>=-.01 && source.top>=-.01);
        }
      }
    }
  }
});

test("balanced galleries and page capacity", () => {
  const gallery = (w,h,n) => geometry(w,h,Array(n).fill(16/9),defaults,false);
  for (const [w,h] of [[370,680],[1408,742],[300,404]]) {
    const grid = gallery(w,h,4);
    assert.equal(grid.slots.length,4);
    assert.equal(grid.slots[0].top,grid.slots[1].top);
    assert.equal(grid.slots[0].left,grid.slots[2].left);
  }
  assert.equal(gallery(370,680,9).slots.length,6);
  assert.equal(gallery(1408,742,9).slots.length,9);
  assert.ok(gallery(1408,742,100).nav);
  assert.equal(geometry(1408,742,[1,1,1],defaults,true).divider.rail,270);
  assert.equal(geometry(370,680,Array(8).fill(1),defaults,true).slots.length,4);
});

test("explicit pin, share visit, return, disconnect, self-view and gallery override", () => {
  const self = {key:"local",local:true}, remote = {key:"a"}, other={key:"b"};
  const share = {key:"screen-a",screen:true};
  const tiles = [share,self,remote,other];
  assert.equal(selectView([self,remote],defaults).pip,true);
  assert.equal(selectView([self,remote],{...defaults,hideSelf:true}).pip,false);
  assert.equal(selectView(tiles,defaults,"b",null,"a").focus,other);
  assert.equal(selectView(tiles,defaults,"b",share.key,"a").focus,share);
  assert.equal(selectView(tiles.slice(1),defaults,"b",share.key,"a").focus,other);
  assert.equal(selectView(tiles,defaults,"gone").focus,share);
  assert.equal(selectView(tiles,{...defaults,layout:"Grid"}).rest.length,4);
  const speaker = selectView(tiles,{...defaults,layout:"Speaker"},null,null,"a");
  assert.equal(speaker.focus,share);
  assert.ok(!speaker.rest.includes(share));
});

test("track dimensions change without a second attachment and listeners are released", async () => {
  const {attachTrack} = await import("../src/components/meeting/attachTrack.js");
  const video = new EventTarget(), audio = new EventTarget();
  const seen = [], attached = new Set();
  const track = {
    attach(node) { assert.ok(!attached.has(node)); attached.add(node); },
    detach(node) { assert.ok(attached.delete(node)); },
    stop() { assert.fail("the view must never stop a track"); },
  };
  const unmountAudio = attachTrack(track,audio);
  const unmountVideo = attachTrack(track,video,ratio => seen.push(ratio));
  for (const [w,h] of [[1920,1080],[1080,1920],[1200,750]]) {
    Object.assign(video,{videoWidth:w,videoHeight:h});
    video.dispatchEvent(new Event(seen.length ? "resize" : "loadedmetadata"));
  }
  unmountVideo();
  video.dispatchEvent(new Event("resize"));
  assert.deepEqual(seen,[16/9,9/16,16/10]);
  assert.deepEqual([...attached],[audio]);
  unmountAudio();
  assert.equal(attached.size,0);
});

test("split, focus, collapsed and speaker modes respect explicit choices", () => {
  const people = [{key:"local",local:true},{key:"a"},{key:"b"}];
  const split = geometry(1408,742,[1,1,1],{...defaults,layout:"Side-by-side"},false);
  assert.equal(split.slots.length,2);
  assert.equal(split.slots[0].top,split.slots[1].top);
  assert.ok(split.nav);
  assert.equal(geometry(1408,742,[1,1],{...defaults,hideStrip:true},true).slots.length,0);
  assert.equal(geometry(1408,742,[1,1],{...defaults,layout:"Focus only"},true).slots.length,0);
  assert.equal(selectView(people,{...defaults,layout:"Speaker"},null,null,"b").focus.key,"b");
  const share = {key:"screen-b",screen:true};
  assert.equal(selectView([...people,share],defaults,null,"b").focus.key,"b");
  assert.equal(selectView(people,defaults,null,"b").focus,undefined);
  assert.equal(selectView(people,{...defaults,hideSelf:true}).pip,false);
});

test("a shared screen and the people beside it share top and bottom edges", () => {
  const near = (a,b) => assert.ok(Math.abs(a-b)<.01, a+" is not "+b);
  for (const [w,h] of [[1416,876],[1256,696],[1896,1056]]) {
    for (const [ratio,count] of [[16/9,3],[16/9,4],[16/9,5],[16/10,3],[16/10,5],[4/3,3],[4/3,5]]) {
      const plan = geometry(w,h,Array(count).fill(16/9),defaults,true,false,ratio);
      const last = plan.slots.at(-1);
      assert.equal(plan.slots.length,count);
      assert.ok(plan.divider);
      near(plan.main.width/plan.main.height,ratio);
      near(plan.slots[0].top,plan.main.top);
      if (last.height < last.width/1.2-.01) near(last.top+last.height,plan.main.top+plan.main.height);
      // The whole group is centred.
      near(plan.main.left,w-last.left-last.width);
      near(plan.slots[0].left-plan.main.left-plan.main.width,12);
    }
  }
});

test("a crowd and its pager stay level with the shared screen", () => {
  const plan = geometry(1416,876,Array(20).fill(16/9),defaults,true);
  assert.ok(Math.abs(plan.slots[0].top-plan.main.top)<.01);
  assert.ok(Math.abs(plan.nav.top+plan.nav.height-plan.main.top-plan.main.height)<.01);
  assert.ok(plan.slots.length>=3);
});

test("a strip sits directly under the shared screen and spans it", () => {
  const plan = geometry(744,860,Array(4).fill(16/9),defaults,true);
  assert.ok(Math.abs(plan.slots[0].top-plan.main.top-plan.main.height-12)<.01);
  const last = plan.slots.at(-1);
  assert.ok(Math.abs(plan.slots[0].left-plan.main.left)<.01);
  assert.ok(Math.abs(last.left+last.width-plan.main.left-plan.main.width)<.01);
});

test("opening a panel moves people under the shared screen instead of shrinking it", () => {
  const sources = Array(3).fill(16/9);
  const plan = geometry(1044,876,sources,defaults,true);
  assert.ok(!plan.divider && plan.slots.length===3);
  assert.ok(plan.main.width>1000);
  assert.ok(geometry(1044,876,sources,{...defaults,position:"Right"},true).divider);
});
