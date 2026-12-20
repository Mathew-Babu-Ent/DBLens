import { computeBlastRadius, profileTableData, runSchemaXRay } from './analyzer.js';
import { createCanvasEngine } from './canvas.js';
import { DEMOS } from './demos.js';
import {
  decodeSchemaFromUrl,
  encodeSchemaForUrl,
  exportMarkdownDictionary,
  exportPng,
  exportSvg,
  generateDDL,
  generateMermaidER,
  renderSafeSql,
  triggerDownload
} from './exporter.js';
import { LIVE_BRIDGE_QUERIES, parseFiles, parseTextInput } from './parsers/index.js';
import { THEME_KEY, createStore, hashColor } from './state.js';

const store = createStore();
const $ = (id) => document.getElementById(id);

const els = {
  globalDropOverlay: $('globalDropOverlay'),
  goHomeBtn: $('goHomeBtn'),
  loadedDbBadge: $('loadedDbBadge'),
  loadedDbName: $('loadedDbName'),
  loadedDbFmt: $('loadedDbFmt'),
  openXrayBtn: $('openXrayBtn'),
  xrayDot: $('xrayDot'),
  xrayScoreText: $('xrayScoreText'),
  openDiffBtn: $('openDiffBtn'),
  exitDiffBtn: $('exitDiffBtn'),
  openPaletteBtn: $('openPaletteBtn'),
  openImportBtn: $('openImportBtn'),
  openExportBtn: $('openExportBtn'),
  themeSelect: $('themeSelect'),
  openShortcutsBtn: $('openShortcutsBtn'),
  toggleExplorerBtn: $('toggleExplorerBtn'),
  toggleInspectorBtn: $('toggleInspectorBtn'),
  closeInspectorMobileBtn: $('closeInspectorMobileBtn'),

  landingView: $('landingView'),
  landingDropZone: $('landingDropZone'),
  fileInput: $('fileInput'),
  browseFilesBtn: $('browseFilesBtn'),
  landingPasteBtn: $('landingPasteBtn'),
  landingBridgeBtn: $('landingBridgeBtn'),
  demoCardsGrid: $('demoCardsGrid'),

  studioView: $('studioView'),
  explorerPanel: $('explorerPanel'),
  explorerStats: $('explorerStats'),
  explorerFilterInput: $('explorerFilterInput'),
  explorerList: $('explorerList'),

  layoutLayeredBtn: $('layoutLayeredBtn'),
  layoutGridBtn: $('layoutGridBtn'),
  toggleRoutingBtn: $('toggleRoutingBtn'),
  toggleDomainsBtn: $('toggleDomainsBtn'),
  toggleInferredBtn: $('toggleInferredBtn'),
  toggleKeysOnlyBtn: $('toggleKeysOnlyBtn'),
  zoomOutBtn: $('zoomOutBtn'),
  zoomInBtn: $('zoomInBtn'),
  zoomLabel: $('zoomLabel'),
  fitViewBtn: $('fitViewBtn'),

  diffBanner: $('diffBanner'),
  diffBannerText: $('diffBannerText'),
  openDiffSqlBtn: $('openDiffSqlBtn'),
  blastBar: $('blastBar'),
  blastSummaryText: $('blastSummaryText'),
  clearBlastBtn: $('clearBlastBtn'),
  minimapBox: $('minimapBox'),

  inspectorPanel: $('inspectorPanel'),
  inspectorTitle: $('inspectorTitle'),
  inspectorTabs: $('inspectorTabs'),
  inspectorBody: $('inspectorBody'),

  importDialog: $('importDialog'),
  impTabPaste: $('impTabPaste'),
  impTabBridge: $('impTabBridge'),
  impPanePaste: $('impPanePaste'),
  impPaneBridge: $('impPaneBridge'),
  modalFileInput: $('modalFileInput'),
  pasteInput: $('pasteInput'),
  parsePasteBtn: $('parsePasteBtn'),
  bridgeQueryCode: $('bridgeQueryCode'),
  copyBridgeQueryBtn: $('copyBridgeQueryBtn'),
  bridgeResultInput: $('bridgeResultInput'),
  parseBridgeBtn: $('parseBridgeBtn'),

  xrayDialog: $('xrayDialog'),
  xrayScoreBig: $('xrayScoreBig'),
  xrayGradeText: $('xrayGradeText'),
  xrayCountsText: $('xrayCountsText'),
  xrayList: $('xrayList'),

  diffDialog: $('diffDialog'),
  diffUploadSection: $('diffUploadSection'),
  diffFileInput: $('diffFileInput'),
  diffPasteInput: $('diffPasteInput'),
  runDiffBtn: $('runDiffBtn'),
  diffSqlSection: $('diffSqlSection'),
  diffSummaryItems: $('diffSummaryItems'),
  diffSqlOutput: $('diffSqlOutput'),
  diffCopySqlBtn: $('diffCopySqlBtn'),

  exportDialog: $('exportDialog'),
  shareHint: $('shareHint'),
  shareUrlInput: $('shareUrlInput'),
  copyShareBtn: $('copyShareBtn'),
  exportSvgBtn: $('exportSvgBtn'),
  exportPng2xBtn: $('exportPng2xBtn'),
  exportPng4xBtn: $('exportPng4xBtn'),
  exportMdBtn: $('exportMdBtn'),
  exportMermaidBtn: $('exportMermaidBtn'),
  exportDialectSelect: $('exportDialectSelect'),
  copyDdlBtn: $('copyDdlBtn'),
  downloadDdlBtn: $('downloadDdlBtn'),
  exportDdlOutput: $('exportDdlOutput'),

  paletteDialog: $('paletteDialog'),
  paletteInput: $('paletteInput'),
  paletteList: $('paletteList'),
  shortcutsDialog: $('shortcutsDialog'),
  toast: $('toast')
};

function toast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (els.toast.hidden = true), 2600);
}

const canvas = createCanvasEngine({
  viewportEl: $('canvasViewport'),
  stageEl: $('canvasStage'),
  domainsLayerEl: $('domainsLayer'),
  edgesLayerEl: $('edgesLayer'),
  tablesLayerEl: $('tablesLayer'),
  minimapCanvasEl: $('minimapCanvas'),
  zoomLabelEl: els.zoomLabel,
  relPillEl: $('relHoverPill'),
  store
});

// --- View Switching ---
function showStudio(schemaLoaded = false) {
  const hasSchema = Boolean(store.state.schema);
  els.landingView.hidden = hasSchema;
  els.studioView.hidden = !hasSchema;
  els.loadedDbBadge.hidden = !hasSchema;
  els.openXrayBtn.hidden = !hasSchema;
  els.openDiffBtn.hidden = !hasSchema || store.state.diffMode.active;
  els.exitDiffBtn.hidden = !store.state.diffMode.active;
  els.openExportBtn.hidden = !hasSchema;

  if (hasSchema) {
    const m = store.state.schema.meta;
    els.loadedDbName.textContent = m.name;
    els.loadedDbFmt.textContent = m.sourceType;
    if (schemaLoaded) {
      requestAnimationFrame(() => canvas.runLayout(store.state.options.layout, true));
    }
  }
}

function showLanding() {
  els.landingView.hidden = false;
  els.studioView.hidden = true;
}

// --- Renderers ---
function renderXrayBadge() {
  const schema = store.state.schema;
  if (!schema) return;
  const { score, issues } = runSchemaXRay(schema);
  const errs = issues.filter((i) => i.severity === 'error').length;
  els.xrayDot.className = `status-dot ${errs > 0 ? 'dot-err' : issues.length > 0 ? 'dot-warn' : 'dot-ok'}`;
  els.xrayScoreText.textContent = `${score}/100`;
}

function renderExplorer() {
  const schema = store.state.schema;
  if (!schema) return;
  const q = els.explorerFilterInput.value.trim().toLowerCase();
  els.explorerStats.textContent = `${schema.meta.stats.tables}T · ${schema.meta.stats.relationships}R`;
  els.explorerList.textContent = '';

  const addSec = (title, nodes) => {
    if (nodes.length === 0) return;
    const wrap = document.createElement('div');
    const h = document.createElement('div');
    h.className = 'exp-sec-title';
    h.textContent = `${title} (${nodes.length})`;
    wrap.appendChild(h);
    nodes.forEach((n) => wrap.appendChild(n));
    els.explorerList.appendChild(wrap);
  };

  addSec(
    'Tables',
    schema.tables
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.columns.some((c) => c.name.toLowerCase().includes(q)))
      .map((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `exp-item${store.state.selectedTableId === t.id ? ' is-active' : ''}`;
        const d = document.createElement('span');
        d.className = 'exp-dot';
        d.style.background = hashColor(t.domain);
        const l = document.createElement('span');
        l.className = 'exp-label';
        l.textContent = t.name;
        const c = document.createElement('span');
        c.className = 'muted-xs';
        c.textContent = String(t.columns.length);
        b.append(d, l, c);
        b.addEventListener('click', () => {
          store.selectTable(t.id);
          canvas.centerOnTable(t.id);
          els.explorerPanel.classList.remove('is-open');
        });
        return b;
      })
  );

  addSec(
    'Views',
    schema.views
      .filter((v) => !q || v.name.toLowerCase().includes(q))
      .map((v) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `exp-item${store.state.selectedViewName === v.name ? ' is-active' : ''}`;
        const l = document.createElement('span');
        l.className = 'exp-label';
        l.textContent = `👁 ${v.name}`;
        b.appendChild(l);
        b.addEventListener('click', () => store.selectView(v.name));
        return b;
      })
  );

  addSec(
    'Enums',
    schema.enums
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .map((e) => {
        const b = document.createElement('div');
        b.className = 'exp-item';
        const l = document.createElement('span');
        l.className = 'exp-label';
        l.textContent = `⬡ ${e.name}`;
        const c = document.createElement('span');
        c.className = 'muted-xs';
        c.textContent = String(e.values.length);
        b.append(l, c);
        return b;
      })
  );
}

function renderBlastBar() {
  const { active, hops } = store.state.blastRadius;
  const schema = store.state.schema;
  if (!active || !schema || !store.state.selectedTableId || store.state.diffMode.active) {
    els.blastBar.hidden = true;
    return;
  }
  const blast = computeBlastRadius(schema, store.state.selectedTableId, hops);
  const cascadeTxt = blast.cascadeDownstream.size > 0
    ? ` · ⚠ ${blast.cascadeDownstream.size} CASCADE DELETE`
    : '';
  els.blastSummaryText.textContent = `Blast Radius (${blast.rootTableId}): ↑${blast.upstream.size} parent · ↓${blast.downstream.size} dependent${cascadeTxt}`;
  els.blastBar.hidden = false;
  for (const btn of els.blastBar.querySelectorAll('.hop-btn')) {
    btn.classList.toggle('is-active', Number(btn.dataset.hops) === hops);
  }
}

function renderDiffBanner() {
  const active = store.state.diffMode.active && Boolean(canvas.lastDiff);
  els.diffBanner.hidden = !active;
  if (active) {
    const cnt = canvas.lastDiff.summary.length;
    els.diffBannerText.textContent = `Visual Diff: ${cnt} change${cnt === 1 ? '' : 's'}`;
  }
}

function renderInspector() {
  const schema = store.state.schema;
  const body = els.inspectorBody;
  body.textContent = '';

  if (!schema) return;

  if (store.state.selectedViewName) {
    const v = schema.views.find((x) => x.name === store.state.selectedViewName);
    els.inspectorTitle.textContent = `View: ${store.state.selectedViewName}`;
    els.inspectorTabs.hidden = true;
    const pre = document.createElement('pre');
    pre.className = 'code-pre';
    renderSafeSql(pre, v?.sql || '-- No SQL available');
    body.appendChild(pre);
    return;
  }

  if (store.state.selectedRelId) {
    const r = schema.relationships.find((x) => x.id === store.state.selectedRelId);
    els.inspectorTitle.textContent = 'Relationship';
    els.inspectorTabs.hidden = true;
    if (r) {
      const card = document.createElement('div');
      card.className = 'lineage-card';
      card.textContent = `${r.fromTable}.${r.fromColumn} → ${r.toTable}.${r.toColumn} (${r.cardinality}) · ON DELETE ${r.onDelete}${r.inferred ? ' · Inferred FK' : ''}`;
      body.appendChild(card);
    }
    return;
  }

  const tbl = schema.tables.find((t) => t.id === store.state.selectedTableId);
  if (!tbl) {
    els.inspectorTitle.textContent = 'Inspector';
    els.inspectorTabs.hidden = true;
    const empty = document.createElement('div');
    empty.className = 'insp-empty';
    empty.textContent = 'Select any table on the canvas to inspect its columns, lineage & Blast Radius, sample data profile, or raw DDL.';
    body.appendChild(empty);
    return;
  }

  els.inspectorTitle.textContent = tbl.name;
  els.inspectorTabs.hidden = false;
  for (const btn of els.inspectorTabs.querySelectorAll('.itab')) {
    btn.classList.toggle('is-active', btn.dataset.tab === store.state.inspectorTab);
  }

  const tab = store.state.inspectorTab;
  if (tab === 'schema') {
    const blastBtn = document.createElement('button');
    blastBtn.type = 'button';
    blastBtn.className = `btn btn-sm ${store.state.blastRadius.active ? 'btn-danger' : 'btn-primary'}`;
    blastBtn.textContent = store.state.blastRadius.active ? 'Exit Blast Radius' : '🔥 Trace Blast Radius';
    blastBtn.addEventListener('click', () => store.toggleBlastRadius());
    body.appendChild(blastBtn);

    const meta = document.createElement('div');
    meta.className = 'muted-text';
    meta.textContent = `Domain: ${tbl.domain} · ${tbl.columns.length} cols · ${tbl.indexes.length} indexes`;
    body.appendChild(meta);

    for (const c of tbl.columns) {
      const row = document.createElement('div');
      row.className = 'prof-card';
      const top = document.createElement('div');
      top.className = 'row-between';
      top.style.marginBottom = '0';
      const nm = document.createElement('strong');
      nm.style.fontFamily = 'ui-monospace, monospace';
      nm.textContent = c.name;
      const tp = document.createElement('span');
      tp.className = 'muted-xs';
      tp.textContent = c.type;
      top.append(nm, tp);
      const tags = document.createElement('div');
      tags.className = 'muted-xs';
      tags.textContent = [c.pk ? 'PK' : '', c.fk ? 'FK' : '', c.unique ? 'UNIQUE' : '', c.nullable ? 'NULL' : 'NOT NULL', c.defaultValue ? `DEFAULT ${c.defaultValue}` : ''].filter(Boolean).join(' · ');
      row.append(top, tags);
      body.appendChild(row);
    }
  } else if (tab === 'lineage') {
    const blast = computeBlastRadius(schema, tbl.id, store.state.blastRadius.hops);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = `btn btn-sm ${store.state.blastRadius.active ? 'btn-danger' : 'btn-primary'}`;
    toggle.textContent = store.state.blastRadius.active ? 'Hide Canvas Highlight' : 'Highlight Blast Radius on Canvas';
    toggle.addEventListener('click', () => store.toggleBlastRadius());
    body.appendChild(toggle);

    const makeCard = (title, ids, badge = '') => {
      const card = document.createElement('div');
      card.className = 'lineage-card';
      const h = document.createElement('strong');
      h.textContent = `${title} (${ids.size})${badge}`;
      card.appendChild(h);
      if (ids.size === 0) {
        const p = document.createElement('div');
        p.className = 'muted-xs';
        p.textContent = 'None';
        card.appendChild(p);
      } else {
        const ul = document.createElement('ul');
        ul.className = 'lineage-list';
        for (const id of ids) {
          const li = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'lineage-link';
          btn.textContent = `→ ${id}`;
          btn.addEventListener('click', () => {
            store.selectTable(id, 'lineage');
            canvas.centerOnTable(id);
          });
          li.appendChild(btn);
          ul.appendChild(li);
        }
        card.appendChild(ul);
      }
      return card;
    };

    body.append(
      makeCard('Upstream Parents', blast.upstream),
      makeCard('Downstream Dependents', blast.downstream),
      makeCard('⚠ CASCADE DELETE Blast', blast.cascadeDownstream)
    );
  } else if (tab === 'data') {
    const rows = tbl.sampleRows || [];
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'insp-empty';
      empty.textContent = 'No sample rows found for this table. Try uploading a .sqlite file, CSV, JSON, or SQL dump with INSERT statements (or open the ShopFlow E-Commerce demo!).';
      body.appendChild(empty);
      return;
    }

    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'input-field input-sm';
    search.placeholder = `Search ${rows.length} sample rows…`;
    const tableWrap = document.createElement('div');
    tableWrap.className = 'data-table-wrap';

    const drawRows = (filter) => {
      tableWrap.textContent = '';
      const tblEl = document.createElement('table');
      tblEl.className = 'data-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const c of tbl.columns) {
        const th = document.createElement('th');
        th.textContent = c.name;
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      tblEl.appendChild(thead);

      const tbody = document.createElement('tbody');
      const q = filter.trim().toLowerCase();
      for (const r of rows.filter((row) => !q || Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(q))).slice(0, 50)) {
        const tr = document.createElement('tr');
        for (const c of tbl.columns) {
          const td = document.createElement('td');
          const val = r[c.name];
          td.textContent = val === null || val === undefined ? 'NULL' : String(val);
          if (val === null || val === undefined) td.style.color = 'var(--text-muted)';
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      tblEl.appendChild(tbody);
      tableWrap.appendChild(tblEl);
    };

    drawRows('');
    search.addEventListener('input', () => drawRows(search.value));
    body.append(search, tableWrap);

    // Column Profiler cards
    const ph = document.createElement('div');
    ph.className = 'exp-sec-title';
    ph.textContent = 'Column Profile';
    body.appendChild(ph);

    for (const prof of profileTableData(tbl)) {
      const card = document.createElement('div');
      card.className = 'prof-card';
      const top = document.createElement('div');
      top.className = 'row-between';
      top.style.marginBottom = '0';
      const nm = document.createElement('strong');
      nm.textContent = prof.column;
      const meta = document.createElement('span');
      meta.className = 'muted-xs';
      meta.textContent = `${prof.fillPct}% non-null · ${prof.distinct} distinct`;
      top.append(nm, meta);

      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = `${prof.fillPct}%`;
      track.appendChild(fill);
      card.append(top, track);

      if (prof.minVal !== null && prof.maxVal !== null) {
        const mm = document.createElement('div');
        mm.className = 'muted-xs';
        mm.textContent = `Range: ${prof.minVal} → ${prof.maxVal}`;
        card.appendChild(mm);
      }
      body.appendChild(card);
    }
  } else if (tab === 'ddl') {
    const ddlText = tbl.rawSql || generateDDL({ ...store.state.schema, tables: [tbl], relationships: store.state.schema.relationships.filter((r) => r.fromTable === tbl.id) }, 'postgresql');
    const pre = document.createElement('pre');
    pre.className = 'code-pre';
    renderSafeSql(pre, ddlText);
    body.appendChild(pre);
  }
}

function renderToolbarStates() {
  const o = store.state.options;
  els.layoutLayeredBtn.classList.toggle('is-active', o.layout === 'layered');
  els.layoutGridBtn.classList.toggle('is-active', o.layout === 'grid');
  els.toggleRoutingBtn.textContent = o.routing === 'orthogonal' ? 'Ortho' : 'Bezier';
  els.toggleDomainsBtn.classList.toggle('is-active', o.showDomains);
  els.toggleInferredBtn.classList.toggle('is-active', o.showInferred);
  els.toggleKeysOnlyBtn.classList.toggle('is-active', o.keysOnly);
}

function renderAll(reason) {
  showStudio(reason === 'schema-loaded');
  renderToolbarStates();
  if (!store.state.schema) return;
  renderXrayBadge();
  renderExplorer();
  if (reason !== 'schema-loaded') canvas.renderAll();
  renderBlastBar();
  renderDiffBanner();
  renderInspector();
}

// --- Modal Populators ---
function openXrayModal() {
  const schema = store.state.schema;
  if (!schema) return;
  const { score, issues } = runSchemaXRay(schema);
  els.xrayScoreBig.textContent = String(score);
  els.xrayScoreBig.style.color = score >= 85 ? 'var(--success)' : score >= 60 ? 'var(--warning)' : 'var(--danger)';
  els.xrayGradeText.textContent = score >= 90 ? 'Excellent Schema Health' : score >= 75 ? 'Good — Minor Optimizations Available' : 'Needs Attention';
  els.xrayCountsText.textContent = `${issues.length} finding${issues.length === 1 ? '' : 's'} across ${schema.tables.length} tables`;

  els.xrayList.textContent = '';
  if (issues.length === 0) {
    const ok = document.createElement('div');
    ok.className = 'xray-item';
    ok.textContent = '✅ Zero schema issues detected!';
    els.xrayList.appendChild(ok);
  } else {
    for (const iss of issues) {
      const card = document.createElement('div');
      card.className = 'xray-item';
      const left = document.createElement('div');
      const pill = document.createElement('span');
      pill.className = `sev-pill sev-${iss.severity}`;
      pill.textContent = iss.severity;
      const t = document.createElement('div');
      t.style.fontWeight = '700';
      t.style.marginTop = '3px';
      t.textContent = iss.title;
      const d = document.createElement('div');
      d.className = 'muted-text';
      d.textContent = iss.detail;
      left.append(pill, t, d);
      card.appendChild(left);
      if (iss.tableId) {
        const loc = document.createElement('button');
        loc.type = 'button';
        loc.className = 'btn btn-secondary btn-xs';
        loc.textContent = 'Locate';
        loc.addEventListener('click', () => {
          els.xrayDialog.close();
          store.selectTable(iss.tableId);
          canvas.centerOnTable(iss.tableId);
        });
        card.appendChild(loc);
      }
      els.xrayList.appendChild(card);
    }
  }
  els.xrayDialog.showModal();
}

async function openExportModal() {
  const schema = store.state.schema;
  if (!schema) return;
  els.exportDialog.showModal();
  renderSafeSql(els.exportDdlOutput, generateDDL(schema, els.exportDialectSelect.value));
  els.shareUrlInput.value = 'Compressing metadata…';
  const enc = await encodeSchemaForUrl(schema);
  const base = window.location.origin + window.location.pathname;
  els.shareUrlInput.value = `${base}#db=${enc.hash}`;
  els.shareHint.textContent = enc.compressed
    ? `Sample rows stripped for privacy. Compressed deflate-raw: ${enc.rawLen} B → ${enc.compLen} B.`
    : 'Sample rows stripped for privacy. Full schema encoded in URL.';
}

function openPalette() {
  els.paletteInput.value = '';
  renderPalette('');
  els.paletteDialog.showModal();
  els.paletteInput.focus();
}

function renderPalette(query) {
  const q = query.trim().toLowerCase();
  const schema = store.state.schema;
  const items = [
    { label: 'Open / Paste Schema', hint: '', run: () => els.importDialog.showModal() },
    { label: 'Switch Theme: Blueprint', hint: '', run: () => applyTheme('blueprint') },
    { label: 'Switch Theme: Dark', hint: '', run: () => applyTheme('dark') },
    { label: 'Switch Theme: Light', hint: '', run: () => applyTheme('light') }
  ];

  if (schema) {
    items.push(
      { label: 'Toggle Keys-Only Mode', hint: 'K', run: () => store.setOption('keysOnly', !store.state.options.keysOnly) },
      { label: 'Fit View', hint: 'F', run: () => canvas.fitView() },
      { label: 'Open Schema X-Ray Report', hint: '', run: () => openXrayModal() },
      { label: 'Export / Share Schema', hint: '', run: () => openExportModal() },
      ...schema.tables.map((t) => ({
        label: `Table: ${t.name}`,
        hint: t.domain,
        run: () => { store.selectTable(t.id); canvas.centerOnTable(t.id); }
      }))
    );
    if (q) {
      for (const t of schema.tables) {
        for (const c of t.columns) {
          if (c.name.toLowerCase().includes(q)) {
            items.push({
              label: `Column: ${t.name}.${c.name}`,
              hint: c.type,
              run: () => { store.selectTable(t.id, 'schema'); canvas.centerOnTable(t.id); }
            });
          }
        }
      }
    }
  }

  els.paletteList.textContent = '';
  for (const it of items.filter((x) => !q || x.label.toLowerCase().includes(q)).slice(0, 35)) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'palette-item';
    const l = document.createElement('span'); l.textContent = it.label;
    const h = document.createElement('span'); h.className = 'muted-xs'; h.textContent = it.hint;
    b.append(l, h);
    b.addEventListener('click', () => { els.paletteDialog.close(); it.run(); });
    li.appendChild(b);
    els.paletteList.appendChild(li);
  }
}

function applyTheme(theme) {
  const valid = ['light', 'dark', 'blueprint'].includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = valid;
  document.querySelector('meta[name="color-scheme"]').content = valid === 'light' ? 'light' : 'dark';
  els.themeSelect.value = valid;
  try { localStorage.setItem(THEME_KEY, valid); } catch {}
}

async function handleFiles(fileList) {
  try {
    const schema = await parseFiles(fileList);
    if (schema.tables.length === 0) {
      toast('No tables found in uploaded file(s)');
      return;
    }
    store.loadSchema(schema);
    toast(`Loaded ${schema.meta.stats.tables} tables (${schema.meta.sourceType})`);
  } catch (err) {
    toast(`Parse error: ${err.message}`);
  }
}

function setBridgeEngine(eng) {
  for (const b of document.querySelectorAll('.bridge-eng')) {
    b.classList.toggle('is-active', b.dataset.eng === eng);
  }
  renderSafeSql(els.bridgeQueryCode, LIVE_BRIDGE_QUERIES[eng] || LIVE_BRIDGE_QUERIES.postgresql);
}

// --- Init ---
function setupDemoCards() {
  els.demoCardsGrid.textContent = '';
  for (const demo of DEMOS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'demo-card';
    const top = document.createElement('div'); top.className = 'demo-card-top';
    const ic = document.createElement('span'); ic.className = 'demo-icon'; ic.textContent = demo.icon;
    const tag = document.createElement('span'); tag.className = 'fmt-tag'; tag.textContent = demo.badge;
    top.append(ic, tag);
    const nm = document.createElement('div'); nm.className = 'demo-name'; nm.textContent = demo.name;
    const ds = document.createElement('div'); ds.className = 'demo-desc'; ds.textContent = demo.description;
    btn.append(top, nm, ds);
    btn.addEventListener('click', () => {
      const schema = parseTextInput(demo.content, { filename: demo.name, forceFormat: demo.format });
      store.loadSchema(schema);
      toast(`Loaded demo: ${demo.name}`);
    });
    els.demoCardsGrid.appendChild(btn);
  }
}

function setupDialogs() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
      let downOut = false;
      const out = (e) => {
        const r = d.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      d.addEventListener('pointerdown', (e) => (downOut = out(e)));
      d.addEventListener('pointerup', (e) => { if (downOut && out(e)) d.close(); });
    }
  }
  for (const d of document.querySelectorAll('dialog')) {
    d.addEventListener('close', () => (d.returnValue = ''));
    for (const b of d.querySelectorAll('[data-close-dialog]')) b.addEventListener('click', () => d.close());
  }
}

function bindEvents() {
  store.subscribe(renderAll);

  // Global drag & drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    els.globalDropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.globalDropOverlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.globalDropOverlay.hidden = true;
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  });

  els.browseFilesBtn.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', (e) => e.target.files?.length && handleFiles(e.target.files));
  els.modalFileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      els.importDialog.close();
      handleFiles(e.target.files);
    }
  });

  els.goHomeBtn.addEventListener('click', showLanding);
  els.landingPasteBtn.addEventListener('click', () => { els.impTabPaste.click(); els.importDialog.showModal(); });
  els.landingBridgeBtn.addEventListener('click', () => { els.impTabBridge.click(); els.importDialog.showModal(); });
  els.openImportBtn.addEventListener('click', () => els.importDialog.showModal());
  els.openXrayBtn.addEventListener('click', openXrayModal);
  els.openExportBtn.addEventListener('click', openExportModal);
  els.openPaletteBtn.addEventListener('click', openPalette);
  els.paletteInput.addEventListener('input', () => renderPalette(els.paletteInput.value));
  els.openShortcutsBtn.addEventListener('click', () => els.shortcutsDialog.showModal());

  els.themeSelect.value = document.documentElement.dataset.theme || 'dark';
  els.themeSelect.addEventListener('change', (e) => applyTheme(e.target.value));

  els.toggleExplorerBtn.addEventListener('click', () => els.explorerPanel.classList.toggle('is-open'));
  els.toggleInspectorBtn.addEventListener('click', () => els.inspectorPanel.classList.toggle('is-open'));
  els.closeInspectorMobileBtn.addEventListener('click', () => els.inspectorPanel.classList.remove('is-open'));
  els.explorerFilterInput.addEventListener('input', renderExplorer);

  // Import tabs
  els.impTabPaste.addEventListener('click', () => {
    els.impTabPaste.classList.add('is-active');
    els.impTabBridge.classList.remove('is-active');
    els.impPanePaste.hidden = false;
    els.impPaneBridge.hidden = true;
  });
  els.impTabBridge.addEventListener('click', () => {
    els.impTabBridge.classList.add('is-active');
    els.impTabPaste.classList.remove('is-active');
    els.impPaneBridge.hidden = false;
    els.impPanePaste.hidden = true;
    setBridgeEngine('postgresql');
  });
  for (const b of document.querySelectorAll('.bridge-eng')) {
    b.addEventListener('click', () => setBridgeEngine(b.dataset.eng));
  }
  els.copyBridgeQueryBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(els.bridgeQueryCode.textContent).catch(() => {});
    toast('Read-only query copied!');
  });
  els.parsePasteBtn.addEventListener('click', () => {
    const text = els.pasteInput.value.trim();
    if (!text) return toast('Paste schema or data first');
    try {
      const schema = parseTextInput(text, { filename: 'pasted_schema' });
      if (schema.tables.length === 0) return toast('No tables detected');
      els.importDialog.close();
      store.loadSchema(schema);
      toast(`Visualized ${schema.meta.stats.tables} tables`);
    } catch (err) {
      toast(`Parse error: ${err.message}`);
    }
  });
  els.parseBridgeBtn.addEventListener('click', () => {
    const text = els.bridgeResultInput.value.trim();
    if (!text) return toast('Paste the query output first');
    try {
      const schema = parseTextInput(text, { filename: 'live_db_bridge', forceFormat: 'bridge' });
      els.importDialog.close();
      store.loadSchema(schema);
      toast(`Rendered live schema (${schema.meta.stats.tables} tables)`);
    } catch (err) {
      toast(`Could not parse bridge output: ${err.message}`);
    }
  });

  // Toolbar controls
  els.layoutLayeredBtn.addEventListener('click', () => { store.setOption('layout', 'layered'); canvas.runLayout('layered', true); });
  els.layoutGridBtn.addEventListener('click', () => { store.setOption('layout', 'grid'); canvas.runLayout('grid', true); });
  els.toggleRoutingBtn.addEventListener('click', () => store.setOption('routing', store.state.options.routing === 'bezier' ? 'orthogonal' : 'bezier'));
  els.toggleDomainsBtn.addEventListener('click', () => store.setOption('showDomains', !store.state.options.showDomains));
  els.toggleInferredBtn.addEventListener('click', () => store.setOption('showInferred', !store.state.options.showInferred));
  els.toggleKeysOnlyBtn.addEventListener('click', () => store.setOption('keysOnly', !store.state.options.keysOnly));
  els.zoomInBtn.addEventListener('click', () => canvas.zoomAt(canvas.view.scale + 0.12));
  els.zoomOutBtn.addEventListener('click', () => canvas.zoomAt(canvas.view.scale - 0.12));
  els.fitViewBtn.addEventListener('click', () => canvas.fitView());

  // Blast Radius bar
  for (const b of els.blastBar.querySelectorAll('.hop-btn')) {
    b.addEventListener('click', () => store.setBlastHops(Number(b.dataset.hops)));
  }
  els.clearBlastBtn.addEventListener('click', () => store.toggleBlastRadius(false));

  // Inspector tabs
  for (const tab of els.inspectorTabs.querySelectorAll('.itab')) {
    tab.addEventListener('click', () => {
      store.state.inspectorTab = tab.dataset.tab;
      renderInspector();
    });
  }

  // Visual Diff
  els.openDiffBtn.addEventListener('click', () => {
    els.diffUploadSection.hidden = false;
    els.diffSqlSection.hidden = true;
    els.diffDialog.showModal();
  });
  els.exitDiffBtn.addEventListener('click', () => store.exitDiff());
  els.diffFileInput.addEventListener('change', async (e) => {
    if (!e.target.files?.length) return;
    try {
      const target = await parseFiles(e.target.files);
      els.diffDialog.close();
      store.enterDiff(target);
      canvas.runLayout(store.state.options.layout, true);
      toast('Visual diff loaded');
    } catch (err) {
      toast(`Diff error: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  });
  els.runDiffBtn.addEventListener('click', () => {
    const txt = els.diffPasteInput.value.trim();
    if (!txt) return toast('Paste target v2 schema first');
    try {
      const target = parseTextInput(txt, { filename: 'v2_schema' });
      els.diffDialog.close();
      store.enterDiff(target);
      canvas.runLayout(store.state.options.layout, true);
      toast('Visual diff loaded');
    } catch (err) {
      toast(`Diff error: ${err.message}`);
    }
  });
  for (const fb of els.diffBanner.querySelectorAll('.diff-filter')) {
    fb.addEventListener('click', () => {
      for (const x of els.diffBanner.querySelectorAll('.diff-filter')) x.classList.remove('is-active');
      fb.classList.add('is-active');
      store.state.diffMode.filter = fb.dataset.filter;
      canvas.renderAll();
    });
  }
  els.openDiffSqlBtn.addEventListener('click', () => {
    if (!canvas.lastDiff) return;
    els.diffUploadSection.hidden = true;
    els.diffSqlSection.hidden = false;
    els.diffSummaryItems.textContent = '';
    for (const s of canvas.lastDiff.summary) {
      const d = document.createElement('div');
      d.className = `diff-item diff-${s.type}`;
      d.textContent = `${s.type === 'added' ? '+' : s.type === 'removed' ? '−' : '~'} ${s.text}`;
      els.diffSummaryItems.appendChild(d);
    }
    renderSafeSql(els.diffSqlOutput, canvas.lastDiff.sql);
    els.diffDialog.showModal();
  });
  els.diffCopySqlBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(els.diffSqlOutput.textContent).catch(() => {});
    toast('Migration SQL copied!');
  });

  // Export Modal
  els.exportDialectSelect.addEventListener('change', () => {
    renderSafeSql(els.exportDdlOutput, generateDDL(store.state.schema, els.exportDialectSelect.value));
  });
  els.copyDdlBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(els.exportDdlOutput.textContent).catch(() => {});
    toast('DDL copied!');
  });
  els.downloadDdlBtn.addEventListener('click', () => {
    const ext = els.exportDialectSelect.value === 'dbml' ? 'dbml' : 'sql';
    triggerDownload(new Blob([els.exportDdlOutput.textContent], { type: 'text/plain;charset=utf-8' }), `schema.${ext}`);
  });
  els.copyShareBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(els.shareUrlInput.value).catch(() => {});
    toast('Privacy-safe share link copied!');
  });
  els.exportSvgBtn.addEventListener('click', () => { exportSvg(store.state.schema); toast('Exported SVG'); });
  els.exportPng2xBtn.addEventListener('click', () => exportPng(store.state.schema, 2).then(() => toast('Exported PNG 2x')));
  els.exportPng4xBtn.addEventListener('click', () => exportPng(store.state.schema, 4).then(() => toast('Exported PNG 4x')));
  els.exportMdBtn.addEventListener('click', () => { exportMarkdownDictionary(store.state.schema); toast('Exported Markdown Docs'); });
  els.exportMermaidBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(generateMermaidER(store.state.schema)).catch(() => {});
    toast('Mermaid ER copied!');
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    const dialogOpen = Boolean(document.querySelector('dialog[open]'));

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!dialogOpen) openPalette();
      return;
    }
    if (e.key === 'Escape' && !dialogOpen) {
      if (store.state.diffMode.active) store.exitDiff();
      else if (store.state.blastRadius.active) store.toggleBlastRadius(false);
      else store.clearSelection();
      return;
    }
    if (typing || dialogOpen) return;

    const k = e.key.toLowerCase();
    if (k === 'f') { e.preventDefault(); canvas.fitView(); }
    else if (k === 'k') { e.preventDefault(); store.setOption('keysOnly', !store.state.options.keysOnly); }
    else if (k === 'b') { e.preventDefault(); store.toggleBlastRadius(); }
    else if (k === 'l') { e.preventDefault(); canvas.runLayout(store.state.options.layout, true); }
    else if (k === '+') { e.preventDefault(); canvas.zoomAt(canvas.view.scale + 0.12); }
    else if (k === '-') { e.preventDefault(); canvas.zoomAt(canvas.view.scale - 0.12); }
    else if (k === '0') { e.preventDefault(); canvas.zoomAt(1); }
    else if (k === '?') { e.preventDefault(); els.shortcutsDialog.showModal(); }
  });
}

(async function init() {
  setupDemoCards();
  setupDialogs();
  bindEvents();

  const shared = await decodeSchemaFromUrl(window.location.hash);
  if (shared) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    store.loadSchema(shared, { saveToRecent: false });
    toast(`Loaded shared schema: ${shared.meta.name}`);
  } else {
    showLanding();
  }
})();
