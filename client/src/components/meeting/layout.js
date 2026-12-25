export const layouts = ["Automatic", "Grid", "Speaker", "Presentation", "Side-by-side", "Focus only"];
export const defaults = {
  layout: "Automatic", position: "Auto", hideStrip: false, hideSelf: false,
  sidebarWidth: 270, fill: false,
};
export const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const gap = 10, pager = 48;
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
    const tile = fit(Math.min(width, 1080), Math.min(height, 720), ratios[0]);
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
      const ratio = clamp(w / y, small ? 1 : 4/3, 16/9);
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

export function geometry(width, height, ratios, options, focused, pip, primaryRatio = 16/9) {
  if (width < 1 || height < 1 || (!focused && !ratios.length)) return { slots: [] };
  if (!focused) return gallery(width, height, ratios, options.layout === "Side-by-side");
  const main = rect(0,0,width,height);
  const count = ratios.length;
  if (pip) return { main, slots: [] };
  if (!count || options.hideStrip || options.layout === "Focus only" || height < 160)
    return { main, slots: [] };
  const landscape = height < 420 && width > height * 1.45;
  const side = (options.position !== "Bottom" || height < 278) &&
    (width >= 1000 || (width >= 500 && (landscape || options.position === "Right" || width >= height * 1.62)));
  if (side) {
    const min = landscape ? 146 : 160;
    const max = Math.max(min, Math.min(420, Math.floor(width * (landscape ? .24 : .32))));
    const rail = clamp(landscape && options.sidebarWidth === defaults.sidebarWidth ? 170 : options.sidebarWidth, min, max);
    const x = width - rail;
    const natural = rail / (landscape ? 16/9 : 1.5);
    let n = Math.max(1, Math.min(count, Math.floor((height + gap) / (natural + gap))));
    if (n < count) n = Math.max(1, Math.floor((height - pager + gap) / (natural + gap)));
    const h = Math.min(natural, (height - (n < count ? pager : 0) + gap) / n - gap);
    main.width = x - 18;
    return {
      main, divider: { min, max, rail },
      slots: Array.from({length:n}, (_, i) => rect(x,i*(h+gap),rail,h)),
      nav: n < count && rect(x,height-pager,rail,pager),
    };
  }
  const cols = Math.min(count, Math.max(1, Math.floor((width+gap)/(width < 600 ? 146 : 170))));
  const w = Math.min(224, (width+gap)/cols-gap);
  // Preserve room for the actual source plus the presentation controls.
  const budget = Math.min(height*.55, Math.max(height*.28, height-width/primaryRatio-52));
  const rows = count > cols && width < 600 && budget >= 2*w/1.5 + gap + (count > cols*2 ? pager : 0) ? 2 : 1;
  const n = Math.min(count, rows*cols);
  const controls = n < count ? pager : 0;
  const h = Math.min(w/1.5, (Math.max(90+controls,budget)-controls-gap*(rows-1))/rows);
  const strip = rows*h+(rows-1)*gap;
  if (height-strip-controls-gap < 130) return {main,slots:[],collapsed:true};
  main.height -= strip+controls+gap;
  return {
    main,
    slots: cells(n,cols,Math.min(w,h*16/9),h,rect(0,main.height+gap,width,strip),rows),
    nav: controls && rect(0,height-pager,width,pager),
  };
}
