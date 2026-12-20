# 🔍 DBLens — Universal Client-Side Database Visualizer & Schema X-Ray

Drop **any database file or schema** into your browser and instantly visualize it as an interactive, clustered ER diagram—with **Blast-Radius tracing**, **Schema X-Ray linting**, **Visual v1-vs-v2 Diffing**, **Data Peek & Column Profiling**, and **privacy-safe compressed sharing**.

**100% Client-Side · Zero External Dependencies · Zero Data Uploaded · GitHub Pages Ready**

---

## ✨ Key Features

- **Universal File Ingestion (`js/parsers/`)**
  - **Binary SQLite 3** (`.sqlite`, `.sqlite3`, `.db`) parsed directly in JavaScript via `DataView` B-tree traversal (extracts DDL + samples up to 50 rows/table).
  - **Multi-Dialect SQL Dumps** (PostgreSQL `pg_dump`, MySQL `mysqldump`, SQLite, T-SQL, Oracle) + `INSERT INTO` sample row extraction.
  - **Modern Schemas**: Prisma (`schema.prisma`), Drizzle ORM, DBML, and GraphQL SDL.
  - **Data Files**: Multiple `.csv`/`.tsv`, `.json`, and `.ndjson` files merged into linked tables with automatic FK inference.
  - **Live DB Query Bridge**: Zero-credential copyable read-only metadata queries for PostgreSQL, MySQL/MariaDB, SQL Server, Oracle, and Snowflake.
- **Blast-Radius & Lineage Tracing** — Trace upstream parents, downstream dependents, and `ON DELETE CASCADE` blast chains at `1 Hop`, `2 Hops`, or `All`.
- **Schema X-Ray (Health Linter)** — Live `0–100` score detecting missing PKs, unindexed FKs, FK type mismatches, circular FK loops, wide "God Tables", orphan tables, and mixed naming conventions.
- **Visual Schema Diff (`v1 vs v2`)** — Overlay added (green), removed (red), and modified (amber) tables/columns/relations directly on the canvas with generated SQL migration preview.
- **Data Peek & Column Profiler** — Searchable sample rows plus per-column non-null %, distinct counts, min/max ranges, and distribution bars.
- **Exports & Privacy-Safe Sharing (`js/exporter.js`)** — Standalone themed **SVG**, **PNG (2x/4x)**, **Mermaid `erDiagram`**, cross-dialect DDL re-export, **Markdown Data Dictionary**, and `#db=c.` compressed share links (sample rows strictly stripped!).
- **3 Themes** — **Dark**, **Light**, and **Blueprint** CAD-grid mode.

---

## 🚀 Run Locally

Because DBLens uses native ES Modules (`<script type="module">`), serve the folder over HTTP:

```bash
python -m http.server 8080
# or
npx serve .
```

Then open `http://localhost:8080`.

---

## 🌐 Deploy on GitHub Pages

1. Push all files to your public GitHub repository.
2. Open **Settings → Pages**.
3. Choose **Deploy from a branch** → `main` (`/ (root)`) and click **Save**.

---

## 📄 License

Licensed under the [MIT License](LICENSE).
