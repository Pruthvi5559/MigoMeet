export const layouts = ["Automatic", "Grid", "Speaker", "Presentation", "Side-by-side", "Focus only"];
export const defaults = {
  layout: "Automatic", position: "Auto", hideStrip: false, hideSelf: false,
  sidebarWidth: 270, fill: true, autoHide: true,
};
export const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const gap = 12, pager = 48;
// Focused frames hug their video, so their edges are the edges people see and
// everything beside or below can line up with them.
const rect = (left, top, width, height) => ({ left, top, width, height });

export function fit(width, height, ratio) {
  const w = Math.min(width, height * ratio);
  return rect((width - w) / 2, (height - w / ratio) / 2, w, w / ratio);
}

// Manual focus survives a temporary visit to a presentation. Screen and camera
// IDs are distinct even when they belong to the same person.
export function selectView(tiles, options, pinned, visit, speaker) {
  const byKey = key => tiles.find(t => t.key === key);
  const manual = byKey(pinned);
  const share = tiles.find(t => t.screen);
  const available = tiles.filter(t => !options.hideSelf || !t.local || t.screen || t === manual || tiles.length === 1);
  const remote = available.find(t => !t.local && !t.screen);
  const active = available.find(t => t.key === speaker && !t.screen);
  const mode = options.layout;
  const pip = mode === "Automatic" && !manual && !share && available.length === 2 && remote && available.some(t => t.local);
  let focus = (share && byKey(visit)) || manual;
  if (!focus && !["Grid", "Side-by-side"].includes(mode)) {
    focus = share || (pip ? remote : undefined);
    if (!focus && ["Speaker", "Focus only"].includes(mode)) focus = active || remote || available[0];
  }
  return { focus, share, pip: !!pip, manual, rest: available.filter(t => t !== focus) };
}

function cells(count, cols, tileW, tileH, area, rows) {
  const y = area.top + (area.height - rows * (tileH + gap) + gap) / 2;
  return Array.from({length:count}, (_, i) => {
    const row = Math.floor(i / cols);
    const used = Math.min(cols, count - row * cols);
    const x = area.left + (area.width - used * (tileW + gap) + gap) / 2;
    return rect(x + (i % cols) * (tileW + gap), y + row * (tileH + gap), tileW, tileH);
  });
}

function gallery(width, height, ratios, split) {
  const count = ratios.length;
  if (count === 1 || height < pager + 48) {
    const tile = fit(Math.min(width, 1440), Math.min(height, 810), ratios[0]);
    // A sliver of spare height reads as a mistake, so the tile takes it.
    if (tile.width === width && height - tile.height < 48) tile.height = height;
    return { slots: [rect((width-tile.width)/2, (height-tile.height)/2, tile.width, tile.height)] };
  }
  const small = width < 600;
  const minW = small ? 136 : 160, minH = small ? Math.min(152,(width-gap)/2) : 90;
  const maxCols = Math.max(1, Math.floor((width + gap) / (minW + gap)));
  const maxRows = Math.max(1, Math.floor((height + gap) / (minH + gap)));
  let best;
  for (let c = 1; c <= Math.min(count, maxCols); c++) {
    for (let r = 1; r <= Math.min(Math.ceil(count / c), maxRows); r++) {
      const n = Math.min(count, c*r);
      if (best && n < best.n) continue;
      if (split && (n > 2 || (width >= 2*minW+gap && width > height && c === 1 && n > 1))) continue;
      const h = height - (n < count ? pager : 0);
      const w = (width + gap) / c - gap, y = (h + gap) / r - gap;
      if (y < minH && r > 1) continue;
      const ratio = clamp(w / y, small ? 1 : 5/4, 1.9);
      const tile = fit(w, y, ratio);
      const area = tile.width * tile.height;
      if ((tile.width < minW && c > 1) || (tile.height < minH && r > 1)) continue;
      // Fit fraction is also the fraction retained by cover. Score usable
      // video after label space, penalize cropping and unused grid cells.
      const visible = ratios.reduce((sum, v) => sum + Math.min(v/ratio, ratio/v), 0) / count;
      const usable = tile.width * Math.max(0, tile.height - 32);
      const balance = count === 4 && c === 2 && r === 2 ? 0.6 : 0;
      const score = balance + 0.5 * n * usable * visible / (width * height)
        + 0.35 * n / count + 0.15 * n * area / (width * height)
        - 0.12 * (1-visible) - 0.08 * (1-n/(c*r));
      if (!best || n > best.n || (n === best.n && score > best.score)) best = { score, n, c, r, tile, h };
    }
  }
  const { n, c, r, tile, h } = best;
  return {
    slots: cells(n, c, tile.width, tile.height, rect(0,0,width,h), r),
    nav: n < count && rect(0,h,width,pager),
  };
}

// People in a column to the right of the focused frame.
function beside(width, height, count, options, primaryRatio, landscape) {
  const min = landscape ? 146 : 160;
  const max = Math.max(min, Math.min(420, Math.floor(width * (landscape ? .24 : .32))));
  const untouched = options.sidebarWidth === defaults.sidebarWidth;
  let rail = clamp(landscape && untouched ? 156 : options.sidebarWidth, min, max);
  const room = (space, w) => Math.max(1, Math.floor((space + gap) / (w / 1.9 + gap)));
  const frame = w => fit(width-w-gap, height, primaryRatio);
  // The column ends where the frame ends. Until someone sets a width themselves,
  // it narrows a little if that lets everyone fit without pages.
  if (untouched && !landscape) {
    let narrow = rail;
    while (narrow > 190 && room(frame(narrow).height, narrow) < count) narrow -= 10;
    if (room(frame(narrow).height, narrow) >= count) rail = narrow;
  }
  const main = frame(rail);
  const high = rail / 1.2;
  // A very flat frame leaves no useful column beside it.
  const tall = main.height < height * .55 && room(main.height, rail) < count ? height : main.height;
  const n = room(tall, rail) >= count ? count : room(tall - pager, rail);
  const nav = n < count ? pager : 0;
  const h = Math.min(high, (tall - nav + gap) / n - gap);
  const x = (width - main.width - gap - rail) / 2;
  const top = (height - tall) / 2;
  main.left = x;
  return {
    main, divider: { min, max, rail, left: x + main.width, top, height: tall },
    slots: Array.from({length:n}, (_, i) => rect(x+main.width+gap,top+i*(h+gap),rail,h)),
    nav: nav && rect(x+main.width+gap,top+tall-pager,rail,pager),
  };
}

// People in a strip under the focused frame.
function beneath(width, height, count, primaryRatio) {
  const cols = Math.min(count, Math.max(1, Math.floor((width+gap)/(width < 600 ? 146 : 170))));
  const w = Math.min(240, (width+gap)/cols-gap);
  // Preserve room for the actual source.
  const budget = Math.min(height*.55, Math.max(height*.28, height-width/primaryRatio-gap));
  const rows = count > cols && width < 600 && budget >= 2*w/1.5 + gap + (count > cols*2 ? pager : 0) ? 2 : 1;
  const n = Math.min(count, rows*cols);
  const nav = n < count ? pager : 0;
  const h = Math.min(w/1.5, (Math.max(90+nav,budget)-nav-gap*(rows-1))/rows);
  const strip = rows*h+(rows-1)*gap;
  if (height-strip-nav-gap < 130) return { main: fit(width,height,primaryRatio), slots: [], collapsed: true };
  const main = fit(width, height-strip-nav-gap, primaryRatio);
  // Frame, strip and pager stay together in the middle of the stage.
  main.top = (height-main.height-gap-strip-nav)/2;
  const below = main.top+main.height+gap;
  // One full row spans the frame, edge to edge, when that suits the pictures.
  const even = (main.width+gap)/n-gap;
  const tileW = rows === 1 && even/h > 1.15 && even/h < 2 ? even : Math.min(w,h*16/9);
  return {
    main,
    slots: cells(n,cols,tileW,h,rect(0,below,width,strip),rows),
    nav: nav && rect(0,below+strip,width,pager),
  };
}

const area = plan => plan.main.width * plan.main.height;

export function geometry(width, height, ratios, options, focused, pip, primaryRatio = 16/9) {
  if (width < 1 || height < 1 || (!focused && !ratios.length)) return { slots: [] };
  if (!focused) return gallery(width, height, ratios, options.layout === "Side-by-side");
  if (pip) return { main: rect(0,0,width,height), slots: [] };
  const count = ratios.length;
  if (!count || options.hideStrip || options.layout === "Focus only" || height < 160)
    return { main: fit(width,height,primaryRatio), slots: [] };
  const landscape = height < 420 && width > height * 1.45;
  const wide = width >= 1000 || (width >= 500 && (landscape || options.position === "Right" || width >= height * 1.62));
  if (!wide || (options.position === "Bottom" && height >= 278)) return beneath(width, height, count, primaryRatio);
  const right = beside(width, height, count, options, primaryRatio, landscape);
  if (options.position === "Right" || landscape) return right;
  // Automatic keeps the column unless it would shrink the shared screen badly.
  // Judge it at the default width, so dragging the divider never flips the layout.
  const under = beneath(width, height, count, primaryRatio);
  const usual = beside(width, height, count, defaults, primaryRatio, landscape);
  return !under.collapsed && area(usual) < area(under) * .7 ? under : right;
}
