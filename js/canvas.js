import { computeBlastRadius, computeVisualDiff, runSchemaXRay } from './analyzer.js';
import { CARD_WIDTH, HEADER_H, ROW_H, getCardHeight } from './exporter.js';
import { hashColor } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function createCanvasEngine({
  viewportEl,
  stageEl,
  domainsLayerEl,
  edgesLayerEl,
  tablesLayerEl,
  minimapCanvasEl,
  zoomLabelEl,
  relPillEl,
  store
}) {
  const view = { x: 40, y: 40, scale: 0.9 };
  const activePointers = new Map();
  let lastDiff = null;
  let lastXrayByTable = new Map();

  function applyTransform() {
    stageEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    zoomLabelEl.textContent = `${Math.round(view.scale * 100)}%`;
    renderMinimap();
  }

  function zoomAt(scale, clientX, clientY) {
    const clamped = Math.max(0.25, Math.min(2.0, scale));
    const rect = viewportEl.getBoundingClientRect();
    const cx = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const cy = (clientY ?? rect.top + rect.height / 2) - rect.top;
    const ratio = clamped / view.scale;
    view.x = cx - (cx - view.x) * ratio;
    view.y = cy - (cy - view.y) * ratio;
    view.scale = clamped;
    applyTransform();
  }

  function getActiveSchemaForDisplay() {
    if (store.state.diffMode.active && store.state.diffMode.baseSchema && store.state.diffMode.targetSchema) {
      lastDiff = computeVisualDiff(store.state.diffMode.baseSchema, store.state.diffMode.targetSchema);
      return lastDiff.unionSchema;
    }
    lastDiff = null;
    return store.state.schema;
  }

  function fitView() {
    const schema = getActiveSchemaForDisplay();
    if (!schema || schema.tables.length === 0) {
      view.x = 60;
      view.y = 60;
      view.scale = 1;
      applyTransform();
      return;
    }
    const keysOnly = store.state.options.keysOnly;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const t of schema.tables) {
      minX = Math.min(minX, t.x);
      minY = Math.min(minY, t.y);
      maxX = Math.max(maxX, t.x + CARD_WIDTH);
      maxY = Math.max(maxY, t.y + getCardHeight(t, keysOnly));
    }
    if (schema.views.length > 0) {
      for (const v of schema.views) {
        if (Number.isFinite(v.x)) {
          minX = Math.min(minX, v.x);
          minY = Math.min(minY, v.y);
          maxX = Math.max(maxX, v.x + CARD_WIDTH);
          maxY = Math.max(maxY, v.y + 64);
        }
      }
    }
    const rect = viewportEl.getBoundingClientRect();
    const cw = Math.max(200, maxX - minX + 120);
    const ch = Math.max(200, maxY - minY + 140);
    view.scale = Math.max(0.32, Math.min(1.05, Math.min(rect.width / cw, rect.height / ch)));
    view.x = (rect.width - (maxX + minX) * view.scale) / 2;
    view.y = Math.max(58, (rect.height - (maxY + minY) * view.scale) / 2);
    applyTransform();
  }

  function centerOnTable(tableId) {
    const schema = getActiveSchemaForDisplay();
    const tbl = schema?.tables.find((t) => t.id === tableId);
    if (!tbl) return;
    const rect = viewportEl.getBoundingClientRect();
    const h = getCardHeight(tbl, store.state.options.keysOnly);
    view.x = rect.width / 2 - (tbl.x + CARD_WIDTH / 2) * view.scale;
    view.y = rect.height / 2 - (tbl.y + h / 2) * view.scale;
    applyTransform();
    const el = tablesLayerEl.querySelector(`[data-table-id="${tableId}"]`);
    if (el) {
      el.classList.remove('is-pulse');
      void el.offsetWidth;
      el.classList.add('is-pulse');
    }
  }

  function runLayout(mode = store.state.options.layout, shouldFit = true) {
    const schema = getActiveSchemaForDisplay();
    if (!schema || schema.tables.length === 0) return;

    const keysOnly = store.state.options.keysOnly;

    if (mode === 'grid') {
      const cols = Math.max(2, Math.ceil(Math.sqrt(schema.tables.length)));
      const sorted = [...schema.tables].sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name));
      let x = 80, y = 80, maxRowH = 0;
      sorted.forEach((t, idx) => {
        if (idx > 0 && idx % cols === 0) {
          x = 80;
          y += maxRowH + 56;
          maxRowH = 0;
        }
        t.x = x;
        t.y = y;
        x += CARD_WIDTH + 60;
        maxRowH = Math.max(maxRowH, getCardHeight(t, keysOnly));
      });
    } else {
      // Topological layered layout with barycenter sorting
      const tblMap = new Map(schema.tables.map((t) => [t.id, t]));
      const parents = new Map(schema.tables.map((t) => [t.id, []]));
      for (const r of schema.relationships) {
        if (r.fromTable === r.toTable) continue;
        if (tblMap.has(r.fromTable) && tblMap.has(r.toTable)) {
          parents.get(r.fromTable).push(r.toTable);
        }
      }

      const memo = new Map();
      const visiting = new Set();
      const getLayer = (id) => {
        if (memo.has(id)) return memo.get(id);
        if (visiting.has(id)) return 0;
        visiting.add(id);
        const ps = parents.get(id) || [];
        const l = ps.length === 0 ? 0 : Math.max(...ps.map(getLayer)) + 1;
        visiting.delete(id);
        memo.set(id, l);
        return l;
      };

      const layers = new Map();
      for (const t of schema.tables) {
        const l = getLayer(t.id);
        if (!layers.has(l)) layers.set(l, []);
        layers.get(l).push(t);
      }

      const keys = [...layers.keys()].sort((a, b) => a - b);
      const posY = new Map();
      let x = 90;
      for (const k of keys) {
        const list = layers.get(k);
        if (k > 0) {
          list.sort((a, b) => {
            const avg = (tbl) => {
              const ys = (parents.get(tbl.id) || []).map((pid) => posY.get(pid)).filter((v) => v !== undefined);
              return ys.length ? ys.reduce((s, v) => s + v, 0) / ys.length : 0;
            };
            return avg(a) - avg(b) || a.domain.localeCompare(b.domain);
          });
        } else {
          list.sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name));
        }
        let y = 90;
        for (const t of list) {
          t.x = x;
          t.y = y;
          posY.set(t.id, y);
          y += getCardHeight(t, keysOnly) + 54;
        }
        x += CARD_WIDTH + 96;
      }

      // Place VIEW nodes neatly in a column on the far right
      let vy = 90;
      for (const v of schema.views) {
        v.x = x;
        v.y = vy;
        vy += 94;
      }
    }

    renderAll();
    if (shouldFit) fitView();
  }

  function renderDomains(schema) {
    domainsLayerEl.textContent = '';
    if (!store.state.options.showDomains || !schema) return;
    const keysOnly = store.state.options.keysOnly;

    const groups = new Map();
    for (const t of schema.tables) {
      if (!groups.has(t.domain)) groups.set(t.domain, []);
      groups.get(t.domain).push(t);
    }

    for (const [domain, tbls] of groups.entries()) {
      if (tbls.length < 2) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const t of tbls) {
        minX = Math.min(minX, t.x);
        minY = Math.min(minY, t.y);
        maxX = Math.max(maxX, t.x + CARD_WIDTH);
        maxY = Math.max(maxY, t.y + getCardHeight(t, keysOnly));
      }
      const color = hashColor(domain);
      const box = document.createElement('div');
      box.className = 'domain-zone';
      box.style.left = `${minX - 24}px`;
      box.style.top = `${minY - 34}px`;
      box.style.width = `${maxX - minX + 48}px`;
      box.style.height = `${maxY - minY + 58}px`;
      box.style.borderColor = `${color}55`;
      box.style.backgroundColor = `${color}10`;

      const lbl = document.createElement('span');
      lbl.className = 'domain-label';
      lbl.style.color = color;
      lbl.textContent = `${domain.toUpperCase()} (${tbls.length})`;
      box.appendChild(lbl);
      domainsLayerEl.appendChild(box);
    }
  }

  function ensureMarkers() {
    if (edgesLayerEl.querySelector('defs')) return;
    const defs = svgEl('defs');
    const mk = (id, pathD, refX) => {
      const m = svgEl('marker', { id, markerWidth: 14, markerHeight: 14, refX, refY: 7, orient: 'auto' });
      m.appendChild(svgEl('path', { d: pathD, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }));
      return m;
    };
    defs.append(
      mk('cf-many-end', 'M 0 7 L 12 1 M 0 7 L 12 7 M 0 7 L 12 13', 12),
      mk('cf-many-start', 'M 14 7 L 2 1 M 14 7 L 2 7 M 14 7 L 2 13', 2),
      mk('cf-one-end', 'M 6 1 L 6 13 M 10 1 L 10 13', 10),
      mk('cf-one-start', 'M 2 1 L 2 13 M 6 1 L 6 13', 2)
    );
    edgesLayerEl.appendChild(defs);
  }

  function buildPath(x1, y1, x2, y2, selfLoop) {
    if (selfLoop) return `M ${x1} ${y1} C ${x1 + 68} ${y1 - 32}, ${x2 + 68} ${y2 + 32}, ${x2} ${y2}`;
    if (store.state.options.routing === 'orthogonal') {
      const midX = (x1 + x2) / 2;
      return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
    }
    const dx = Math.max(44, Math.abs(x2 - x1) * 0.45);
    const dir = x2 >= x1 ? 1 : -1;
    return `M ${x1} ${y1} C ${x1 + dir * dx} ${y1}, ${x2 - dir * dx} ${y2}, ${x2} ${y2}`;
  }

  function renderEdges(schema, blast = null) {
    const defs = edgesLayerEl.querySelector('defs');
    edgesLayerEl.textContent = '';
    if (defs) edgesLayerEl.appendChild(defs);
    ensureMarkers();
    if (!schema) return;

    const tblMap = new Map(schema.tables.map((t) => [t.id, t]));
    const keysOnly = store.state.options.keysOnly;

    for (const rel of schema.relationships) {
      if (rel.inferred && !store.state.options.showInferred) continue;
      const ft = tblMap.get(rel.fromTable);
      const tt = tblMap.get(rel.toTable);
      if (!ft || !tt) continue;

      const fCols = keysOnly ? ft.columns.filter((c) => c.pk || c.fk || c.unique) : ft.columns;
      const tCols = keysOnly ? tt.columns.filter((c) => c.pk || c.fk || c.unique) : tt.columns;
      const fi = Math.max(0, fCols.findIndex((c) => c.name === rel.fromColumn));
      const ti = Math.max(0, tCols.findIndex((c) => c.name === rel.toColumn));

      const y1 = ft.y + (ft.collapsed ? HEADER_H / 2 : HEADER_H + fi * ROW_H + ROW_H / 2);
      const y2 = tt.y + (tt.collapsed ? HEADER_H / 2 : HEADER_H + ti * ROW_H + ROW_H / 2);
      const selfLoop = ft.id === tt.id;
      const ltr = selfLoop || ft.x + CARD_WIDTH / 2 < tt.x + CARD_WIDTH / 2;
      const x1 = ltr ? ft.x + CARD_WIDTH : ft.x;
      const x2 = selfLoop ? tt.x + CARD_WIDTH : ltr ? tt.x : tt.x + CARD_WIDTH;

      const d = buildPath(x1, y1, x2, y2, selfLoop);
      let cls = 'edge-group';
      if (rel.inferred) cls += ' is-inferred';
      if (store.state.selectedRelId === rel.id) cls += ' is-selected';

      if (lastDiff) {
        const dst = lastDiff.relStatus.get(rel.id);
        if (dst === 'added') cls += ' diff-added';
        else if (dst === 'removed') cls += ' diff-removed';
      } else if (blast) {
        if (blast.cascadeRelIds.has(rel.id)) cls += ' is-cascade';
        else if (blast.highlightedRelIds.has(rel.id)) cls += ' is-lineage';
        else cls += ' is-dimmed';
      }

      const g = svgEl('g', { class: cls });
      const path = svgEl('path', {
        d,
        class: 'edge-path',
        'marker-start': rel.cardinality === '1:1' || rel.cardinality === '1:N' ? 'url(#cf-one-start)' : 'url(#cf-many-start)',
        'marker-end': rel.cardinality === '1:1' || rel.cardinality === 'N:1' ? 'url(#cf-one-end)' : 'url(#cf-many-end)'
      });
      const hit = svgEl('path', { d, class: 'edge-hit' });

      hit.addEventListener('pointerenter', (e) => {
        g.classList.add('is-hovered');
        relPillEl.textContent = `${rel.fromTable}.${rel.fromColumn} → ${rel.toTable}.${rel.toColumn} · ${rel.onDelete}${rel.inferred ? ' (inferred)' : ''}`;
        relPillEl.hidden = false;
        const vr = viewportEl.getBoundingClientRect();
        relPillEl.style.left = `${e.clientX - vr.left + 12}px`;
        relPillEl.style.top = `${e.clientY - vr.top - 26}px`;
      });
      hit.addEventListener('pointerleave', () => {
        g.classList.remove('is-hovered');
        relPillEl.hidden = true;
      });
      hit.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        store.selectRel(rel.id);
      });

      g.append(path, hit);
      edgesLayerEl.appendChild(g);
    }

    // Dotted VIEW dependency lines
    for (const v of schema.views) {
      if (!Number.isFinite(v.x)) continue;
      for (const refId of v.referencedTables || []) {
        const t = tblMap.get(refId);
        if (!t) continue;
        const d = buildPath(t.x + CARD_WIDTH, t.y + 20, v.x, v.y + 26, false);
        const path = svgEl('path', { d, class: `edge-view${blast ? ' is-dimmed' : ''}` });
        edgesLayerEl.appendChild(path);
      }
    }
  }

  function renderTables(schema, blast = null) {
    tablesLayerEl.textContent = '';
    if (!schema) return;
    const keysOnly = store.state.options.keysOnly;

    for (const tbl of schema.tables) {
      const card = document.createElement('div');
      let cls = 'table-card';
      if (store.state.selectedTableId === tbl.id) cls += ' is-selected';
      if (tbl.collapsed) cls += ' is-collapsed';

      if (lastDiff) {
        const dst = lastDiff.tableStatus.get(tbl.id);
        if (dst && dst !== 'unchanged') cls += ` diff-${dst}`;
        if (store.state.diffMode.filter !== 'all' && dst !== store.state.diffMode.filter) {
          cls += ' is-dimmed';
        }
      } else if (blast) {
        if (blast.rootTableId === tbl.id) cls += ' blast-root';
        else if (blast.cascadeDownstream.has(tbl.id)) cls += ' blast-cascade';
        else if (blast.downstream.has(tbl.id)) cls += ' blast-downstream';
        else if (blast.upstream.has(tbl.id)) cls += ' blast-upstream';
        else cls += ' is-dimmed';
      }

      card.className = cls;
      card.style.left = `${tbl.x}px`;
      card.style.top = `${tbl.y}px`;
      card.style.width = `${CARD_WIDTH}px`;
      card.dataset.tableId = tbl.id;

      const header = document.createElement('div');
      header.className = 'table-header';
      header.style.backgroundColor = hashColor(tbl.domain);

      const left = document.createElement('div');
      left.className = 'tbl-head-left';
      const name = document.createElement('span');
      name.className = 'tbl-name';
      name.textContent = tbl.name;
      left.appendChild(name);

      if (lastDiff && lastDiff.tableStatus.get(tbl.id) !== 'unchanged') {
        const tag = document.createElement('span');
        tag.className = 'diff-tag';
        tag.textContent = lastDiff.tableStatus.get(tbl.id).toUpperCase();
        left.appendChild(tag);
      } else if (lastXrayByTable.has(tbl.id)) {
        const warnDot = document.createElement('span');
        warnDot.className = `tbl-warn-dot sev-${lastXrayByTable.get(tbl.id)}`;
        warnDot.title = 'Schema X-Ray finding';
        left.appendChild(warnDot);
      }

      const right = document.createElement('div');
      right.className = 'tbl-head-right';
      if (tbl.sampleRows.length > 0) {
        const rb = document.createElement('span');
        rb.className = 'tbl-row-badge';
        rb.textContent = `${tbl.sampleRows.length}r`;
        rb.title = `${tbl.sampleRows.length} sample rows available`;
        right.appendChild(rb);
      }
      const colBtn = document.createElement('button');
      colBtn.type = 'button';
      colBtn.className = 'tbl-mini-btn';
      colBtn.textContent = tbl.collapsed ? '▸' : '▾';
      colBtn.ariaLabel = tbl.collapsed ? `Expand ${tbl.name}` : `Collapse ${tbl.name}`;
      colBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
      colBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        tbl.collapsed = !tbl.collapsed;
        renderAll();
      });
      right.appendChild(colBtn);
      header.append(left, right);

      // Drag table header
      header.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const sx = e.clientX;
        const sy = e.clientY;
        const ox = tbl.x;
        const oy = tbl.y;
        let moved = false;
        header.setPointerCapture(e.pointerId);

        const onMove = (ev) => {
          const dx = (ev.clientX - sx) / view.scale;
          const dy = (ev.clientY - sy) / view.scale;
          if (Math.hypot(dx, dy) > 4) moved = true;
          if (moved) {
            tbl.x = Math.round(ox + dx);
            tbl.y = Math.round(oy + dy);
            card.style.left = `${tbl.x}px`;
            card.style.top = `${tbl.y}px`;
            renderEdges(schema, blast);
            renderMinimap();
          }
        };
        const onUp = () => {
          header.removeEventListener('pointermove', onMove);
          header.removeEventListener('pointerup', onUp);
          if (!moved) {
            store.selectTable(tbl.id);
          } else {
            renderDomains(schema);
          }
        };
        header.addEventListener('pointermove', onMove);
        header.addEventListener('pointerup', onUp);
      });

      card.appendChild(header);

      if (!tbl.collapsed) {
        const body = document.createElement('div');
        body.className = 'table-body';
        const colsToShow = keysOnly ? tbl.columns.filter((c) => c.pk || c.fk || c.unique) : tbl.columns;
        const colDiffMap = lastDiff?.columnDiffs.get(tbl.id);

        for (const c of colsToShow) {
          const row = document.createElement('div');
          let rcls = 'col-row';
          const cd = colDiffMap?.get(c.name);
          if (cd && cd.status !== 'unchanged') rcls += ` col-diff-${cd.status}`;
          row.className = rcls;

          const badges = document.createElement('span');
          badges.className = 'col-badges';
          if (c.pk) {
            const b = document.createElement('span'); b.className = 'col-badge badge-pk'; b.textContent = 'PK'; badges.appendChild(b);
          } else if (c.fk) {
            const b = document.createElement('span'); b.className = 'col-badge badge-fk'; b.textContent = 'FK'; badges.appendChild(b);
          } else if (c.unique) {
            const b = document.createElement('span'); b.className = 'col-badge badge-uq'; b.textContent = 'UQ'; badges.appendChild(b);
          } else if (!c.nullable) {
            const b = document.createElement('span'); b.className = 'col-badge badge-nn'; b.textContent = '•'; badges.appendChild(b);
          }

          const nm = document.createElement('span');
          nm.className = 'col-name';
          nm.textContent = c.name;

          const tp = document.createElement('span');
          tp.className = 'col-type';
          tp.textContent = cd?.status === 'modified' ? `${cd.oldType}→${cd.newType}` : c.type;
          tp.title = c.type;

          row.append(badges, nm, tp);
          row.addEventListener('click', (e) => {
            e.stopPropagation();
            store.selectTable(tbl.id);
          });
          body.appendChild(row);
        }
        card.appendChild(body);
      }

      tablesLayerEl.appendChild(card);
    }

    // View nodes
    for (const v of schema.views) {
      if (!Number.isFinite(v.x)) continue;
      const card = document.createElement('div');
      card.className = `view-card${store.state.selectedViewName === v.name ? ' is-selected' : ''}${blast ? ' is-dimmed' : ''}`;
      card.style.left = `${v.x}px`;
      card.style.top = `${v.y}px`;
      card.style.width = `${CARD_WIDTH}px`;

      const lbl = document.createElement('div');
      lbl.className = 'view-title';
      lbl.textContent = `👁 VIEW · ${v.name}`;
      const sub = document.createElement('div');
      sub.className = 'view-sub';
      sub.textContent = `Refs: ${v.referencedTables.join(', ') || 'none'}`;
      card.append(lbl, sub);
      card.addEventListener('click', (e) => {
        e.stopPropagation();
        store.selectView(v.name);
      });
      tablesLayerEl.appendChild(card);
    }
  }

  function renderMinimap() {
    const schema = getActiveSchemaForDisplay();
    if (!schema || !minimapCanvasEl) return;
    const ctx = minimapCanvasEl.getContext('2d');
    const mw = minimapCanvasEl.width;
    const mh = minimapCanvasEl.height;
    ctx.clearRect(0, 0, mw, mh);

    let maxX = 2000, maxY = 1400;
    for (const t of schema.tables) {
      maxX = Math.max(maxX, t.x + CARD_WIDTH + 120);
      maxY = Math.max(maxY, t.y + 300);
    }
    const sx = mw / maxX;
    const sy = mh / maxY;

    for (const t of schema.tables) {
      ctx.fillStyle = hashColor(t.domain);
      ctx.fillRect(t.x * sx, t.y * sy, CARD_WIDTH * sx, getCardHeight(t, store.state.options.keysOnly) * sy);
    }

    const vr = viewportEl.getBoundingClientRect();
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect((-view.x / view.scale) * sx, (-view.y / view.scale) * sy, (vr.width / view.scale) * sx, (vr.height / view.scale) * sy);
  }

  function renderAll() {
    const schema = getActiveSchemaForDisplay();
    if (!schema) {
      domainsLayerEl.textContent = '';
      edgesLayerEl.textContent = '';
      tablesLayerEl.textContent = '';
      return;
    }

    // Update table warning dots
    lastXrayByTable = new Map();
    const xray = runSchemaXRay(schema);
    for (const issue of xray.issues) {
      if (!issue.tableId) continue;
      const prev = lastXrayByTable.get(issue.tableId);
      if (issue.severity === 'error' || (issue.severity === 'warning' && prev !== 'error')) {
        lastXrayByTable.set(issue.tableId, issue.severity);
      }
    }

    const blast =
      !lastDiff && store.state.blastRadius.active && store.state.selectedTableId
        ? computeBlastRadius(schema, store.state.selectedTableId, store.state.blastRadius.hops)
        : null;

    renderDomains(schema);
    renderEdges(schema, blast);
    renderTables(schema, blast);
    applyTransform();
  }

  // Pan & Pinch-Zoom
  let pan = null;
  let prevDist = null;

  viewportEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.table-card, .view-card, .edge-group')) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewportEl.setPointerCapture(e.pointerId);
    if (activePointers.size === 2) {
      pan = null;
      const pts = [...activePointers.values()];
      prevDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      return;
    }
    pan = { x0: e.clientX, y0: e.clientY, vx: view.x, vy: view.y, moved: false };
    viewportEl.classList.add('is-panning');
  });

  viewportEl.addEventListener('pointermove', (e) => {
    if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (prevDist && prevDist > 8) {
        zoomAt(view.scale * (dist / prevDist), (pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
      }
      prevDist = dist;
      return;
    }
    if (pan) {
      const dx = e.clientX - pan.x0;
      const dy = e.clientY - pan.y0;
      if (Math.hypot(dx, dy) > 3) pan.moved = true;
      view.x = pan.vx + dx;
      view.y = pan.vy + dy;
      applyTransform();
    }
  });

  const endPtr = (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) prevDist = null;
    if (pan) {
      if (!pan.moved) store.clearSelection();
      pan = null;
      viewportEl.classList.remove('is-panning');
    }
  };
  viewportEl.addEventListener('pointerup', endPtr);
  viewportEl.addEventListener('pointercancel', endPtr);

  viewportEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomAt(view.scale + (e.deltaY < 0 ? 0.08 : -0.08), e.clientX, e.clientY);
    },
    { passive: false }
  );

  return {
    get view() {
      return view;
    },
    get lastDiff() {
      return lastDiff;
    },
    zoomAt,
    fitView,
    centerOnTable,
    runLayout,
    renderAll
  };
}
