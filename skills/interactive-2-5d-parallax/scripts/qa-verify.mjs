#!/usr/bin/env node

/**
 * Optional Zero-Key Playwright Viewport & WebGL QA Verifier
 * Runs strictly if `playwright` is installed in the project; skips cleanly otherwise
 * so core installation remains 100% dependency-free.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] || 'http://localhost:5173';
const outDir = path.resolve(process.argv[3] || '.parallax/qa');

async function runQa() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.log('[2.5D Parallax QA] Optional `playwright` package not installed; skipping headless browser verification cleanly.');
    process.exit(0);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const browser = await playwright.chromium.launch({ headless: true, timeout: 15000 });
  const viewports = [
    { name: 'desktop-16x9', width: 1440, height: 810 },
    { name: 'desktop-16x10', width: 1440, height: 900 },
    { name: 'mobile-portrait', width: 390, height: 844 },
  ];

  const errors = [];
  try {
    for (const vp of viewports) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      page.on('pageerror', (err) => errors.push(`${vp.name} pageerror: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`${vp.name} console.error: ${msg.text()}`);
      });

      await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.mouse.move(vp.width * 0.8, vp.height * 0.25);
    await page.waitForTimeout(500);

    const canvasCount = await page.locator('canvas').count();
    if (canvasCount === 0) errors.push(`${vp.name}: No <canvas> found`);

    const shot = path.join(outDir, `${vp.name}.png`);
    const shotBuf = await page.screenshot({ path: shot });
    const shotDataUrl = `data:image/png;base64,${shotBuf.toString('base64')}`;

    const contrastReport = await page.evaluate(async (imgSrc) => {
      const img = new Image();
      img.src = imgSrc;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      const off = document.createElement('canvas');
      off.width = img.width;
      off.height = img.height;
      const ctx = off.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const scaleX = img.width / Math.max(1, window.innerWidth);
      const scaleY = img.height / Math.max(1, window.innerHeight);

      const parseRgba = (css) => {
        const m = css && css.match(/rgba?\(([^)]+)\)/i);
        if (!m) return null;
        const p = m[1].split(',').map((s) => Number.parseFloat(s.trim()));
        return { r: p[0] || 0, g: p[1] || 0, b: p[2] || 0, a: p.length > 3 && !Number.isNaN(p[3]) ? p[3] : 1 };
      };

      const blendOver = (fg, bg) => ({
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
        a: 1,
      });

      const toLinear = (c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const lum = ({ r, g, b }) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
      const contrastRatio = (c1, c2) => {
        const l1 = lum(c1);
        const l2 = lum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };

      const samplePerimeterBg = (rect) => {
        const x0 = Math.max(0, Math.floor((rect.left - 3) * scaleX));
        const x1 = Math.min(off.width - 1, Math.ceil((rect.right + 3) * scaleX));
        const y0 = Math.max(0, Math.floor((rect.top - 3) * scaleY));
        const y1 = Math.min(off.height - 1, Math.ceil((rect.bottom + 3) * scaleY));
        const pts = [
          [x0, y0], [Math.floor((x0 + x1) / 2), y0], [x1, y0],
          [x0, Math.floor((y0 + y1) / 2)], [x1, Math.floor((y0 + y1) / 2)],
          [x0, y1], [Math.floor((x0 + x1) / 2), y1], [x1, y1],
        ];
        let r = 0; let g = 0; let b = 0;
        for (const [px, py] of pts) {
          const d = ctx.getImageData(px, py, 1, 1).data;
          r += d[0]; g += d[1]; b += d[2];
        }
        return { r: r / pts.length, g: g / pts.length, b: b / pts.length, a: 1 };
      };

      const checked = [];
      const failures = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const seenEls = new Set();
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const el = node.parentElement;
        if (!el || seenEls.has(el) || el.closest('[data-qa-ignore]')) continue;
        seenEls.add(el);

        const st = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (st.display === 'none' || st.visibility === 'hidden' || Number.parseFloat(st.opacity) < 0.05) continue;
        if (rect.width <= 2 || rect.height <= 2 || rect.bottom <= 0 || rect.right <= 0) continue;
        if (rect.top >= window.innerHeight || rect.left >= window.innerWidth) continue;

        const fgRaw = parseRgba(st.color);
        if (!fgRaw || fgRaw.a < 0.05) continue;

        const layers = [];
        for (let cur = el; cur; cur = cur.parentElement) {
          const bg = parseRgba(getComputedStyle(cur).backgroundColor);
          if (!bg || bg.a <= 0) continue;
          layers.push({ el: cur, bg });
          if (bg.a >= 0.99) break;
        }
        let bg;
        if (layers.length > 0 && layers[layers.length - 1].bg.a >= 0.99) {
          bg = { ...layers[layers.length - 1].bg, a: 1 };
          for (let i = layers.length - 2; i >= 0; i--) {
            bg = blendOver(layers[i].bg, bg);
          }
        } else {
          let nonFullIdx = layers.length - 1;
          while (nonFullIdx >= 0) {
            const cr = layers[nonFullIdx].el.getBoundingClientRect();
            if (cr.width >= window.innerWidth * 0.9 && cr.height >= window.innerHeight * 0.9) {
              nonFullIdx--;
            } else {
              break;
            }
          }
          const sampleBox = nonFullIdx >= 0 ? layers[nonFullIdx].el.getBoundingClientRect() : rect;
          bg = samplePerimeterBg(sampleBox);
          for (let i = nonFullIdx; i >= 0; i--) {
            bg = blendOver(layers[i].bg, bg);
          }
        }
        const fg = blendOver(fgRaw, bg);
        const ratio = contrastRatio(fg, bg);
        const fontSize = Number.parseFloat(st.fontSize) || 16;
        const fontWeight = Number.parseInt(st.fontWeight, 10) || 400;
        const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
        const minRequired = isLarge ? 3.0 : 4.5;

        const snippet = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
        checked.push({ text: snippet, ratio: Number(ratio.toFixed(2)), minRequired });
        if (ratio < minRequired) {
          failures.push(`"${snippet}" contrast ${ratio.toFixed(2)}:1 < ${minRequired}:1 (${Math.round(fontSize)}px)`);
        }
      }
      return { checkedCount: checked.length, failures };
    }, shotDataUrl);

    for (const fail of contrastReport.failures) {
      errors.push(`${vp.name} WCAG contrast fail: ${fail}`);
    }
      console.log(`✓ Captured ${vp.name} -> ${shot} (canvas=${canvasCount}, wcagChecked=${contrastReport.checkedCount}, wcagFails=${contrastReport.failures.length})`);
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
  }
  if (errors.length > 0) {
    console.error('QA Failures:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('✓ All viewport QA checks passed with 0 errors.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runQa();
}
