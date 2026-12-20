# 🔍 DBLens — Universal Database Schema Visualizer

**ADME**

**MIT License**

DBLens is a browser-based database visualization and analysis tool that transforms database files, SQL scripts, and modern schema definitions into interactive, clustered Entity Relationship (ER) diagrams.

Simply import your database or schema and explore its structure through powerful features such as dependency tracing, schema health analysis, version comparison, data inspection, and column profiling.

### ✨ Highlights

- 100% Client-Side Processing
- No External Dependencies
- No Database Files Uploaded
- Privacy-Focused Architecture
- Compatible with GitHub Pages

---

## 🚀 Core Features

### 1. Universal Database Import

Import and analyze different database formats and schema definitions directly from your browser.

**Supported formats:**

- **SQLite:** Supports `.sqlite`, `.sqlite3`, and `.db` files through native JavaScript binary parsing and DataView-based B-tree traversal. Extracts table definitions and samples up to 50 rows per table.
- **SQL Dumps:** Compatible with PostgreSQL (`pg_dump`), MySQL (`mysqldump`), SQLite, Microsoft SQL Server (T-SQL), and Oracle SQL scripts. Also supports extracting sample records from INSERT statements.
- **Modern Schema Formats:** Supports Prisma, Drizzle ORM, DBML, and GraphQL Schema Definition Language (SDL).
- **Data Files:** Import multiple CSV, TSV, JSON, and NDJSON files. Automatically organizes them into related tables and identifies potential foreign-key relationships.

### 2. Live Database Query Bridge

Generate ready-to-use, read-only SQL queries to retrieve database metadata directly from your database environment.

Supported database systems:

- PostgreSQL
- MySQL / MariaDB
- Microsoft SQL Server
- Oracle Database
- Snowflake

No credentials or direct database connections are required by DBLens. Simply copy the generated queries and execute them in your preferred database client.

### 3. Blast-Radius & Relationship Tracing

Explore how database tables depend on one another and understand the potential impact of structural changes.

Features include:

- Identify upstream parent tables.
- Discover downstream dependent tables.
- Trace relationships involving `ON DELETE CASCADE`.
- Visualize dependency chains across multiple levels.

Choose between 1-hop, 2-hop, or complete relationship tracing to understand the scope of dependencies.

### 4. Schema X-Ray — Database Health Analysis

Evaluate your database structure using an integrated schema quality checker.

DBLens generates a health score ranging from **0 to 100** based on several structural checks.

It identifies potential issues such as:

- Tables without primary keys.
- Foreign keys missing supporting indexes.
- Incompatible foreign-key column types.
- Circular foreign-key dependencies.
- Oversized tables with excessive columns (God Tables).
- Tables without meaningful relationships (orphan tables).
- Inconsistent naming conventions.

Use these insights to identify structural weaknesses and improve database design.

### 5. Visual Schema Comparison (v1 vs v2)

Compare two database schema versions through an interactive visual diff.

Changes are highlighted directly within the ER diagram:

- 🟢 **Green:** Newly added tables, columns, or relationships.
- 🔴 **Red:** Removed tables, columns, or relationships.
- 🟠 **Amber:** Modified schema elements.

Additionally, DBLens generates a SQL migration preview to help understand the changes required when moving between schema versions.

### 6. Data Peek & Column Profiling

Inspect sample database records and analyze individual columns without leaving the visualization interface.

Available analysis includes:

- Searchable sample data.
- Percentage of non-null values.
- Number of distinct values.
- Minimum and maximum values.
- Visual distribution indicators.

These tools make it easier to understand data quality, column characteristics, and the contents of individual tables.

### 7. Export & Privacy-Friendly Sharing

Export your database visualizations and documentation in multiple formats.

**Available export options:**

- **SVG:** Download standalone, themed vector diagrams.
- **PNG:** Export high-resolution images at 2x or 4x scale.
- **Mermaid:** Generate ER diagrams using Mermaid syntax.
- **SQL DDL:** Re-export database definitions across supported SQL dialects.
- **Markdown:** Generate structured database documentation and data dictionaries.
- **Shareable Links:** Create compact, compressed schema-sharing URLs using the `#db=c` format.

**Privacy protection:** Sample records are excluded from compressed share links, ensuring that shared schema information does not contain the imported sample data.

### 8. Customizable Themes

Choose from three visual styles to suit your workflow:

- **Dark Mode:** A modern dark interface.
- **Light Mode:** A clean, bright workspace.
- **Blueprint Mode:** A technical CAD-inspired grid layout.

---

## 💻 Running DBLens Locally

DBLens uses native JavaScript ES Modules, so it needs to run through a local HTTP server rather than directly opening the HTML file.

**Option 1: Python**

```bash
python -m http.server 8080
```

**Option 2: Node.js**

```bash
npx serve .
```

Once the server is running, open the following address in your browser:

```text
http://localhost:8080
```

---

## 🌐 Deployment with GitHub Pages

DBLens can be hosted directly through GitHub Pages without requiring a separate backend or server infrastructure.

Follow these steps:

1. Push the project files to a public GitHub repository.
2. Navigate to your repository's **Settings**.
3. Select **Pages** from the sidebar.
4. Under **Build and deployment**, select **Deploy from a branch**.
5. Choose the `main` branch.
6. Set the deployment directory to `/ (root)`.
7. Click **Save**.

GitHub Pages will publish your project once the deployment process is complete.

---

## 🔒 Privacy & Architecture

DBLens is designed around a client-side processing model.

- Database files are processed locally in the browser.
- No database content is uploaded to an external server.
- No backend infrastructure is required.
- External dependencies are not required.
- Shared schema links exclude sample records.

Your database structure and imported data remain within your browser during analysis.

---

## 📜 License

This project is distributed under the **MIT License**.

You are free to use, modify, distribute, and build upon this software in accordance with the terms of the license.

See the `LICENSE` file for more information.

---

**DBLens — Explore. Analyze. Understand Your Database.**
