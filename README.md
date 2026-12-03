# Retail Sales Analysis

Retail sales analysis using Python and SQL to explore product performance, customer purchasing patterns, and monthly sales trends, with an interactive website.

**Live site:** https://viktorit2025.github.io/retail-sales-analysis/

[![Retail Lens dashboard](docs/images/retail-lens-3d.png)](https://viktorit2025.github.io/retail-sales-analysis/)

## Data

[Retail Sales Dataset](https://www.kaggle.com/datasets/mohammadtalib786/retail-sales-dataset) from Kaggle: 1,000 transactions from January 1, 2023 to January 1, 2024, with customer age and gender, product category (Beauty, Clothing, Electronics), quantity, unit price and total amount. Each customer appears once.

## What's in the repo

| File | What it does |
|------|--------------|
| `retail_sales_dataset.csv` | The raw Kaggle dataset |
| `retail_sales_analysis.ipynb` | Data validation, SQL (SQLite) and pandas checks of the headline totals, category performance, monthly trends, category-by-month heatmap, and a decomposition of revenue changes into transaction count and average purchase |
| `customer_patterns.ipynb` | Customer analysis by age group, gender, basket size, price tier and weekday, with statistical tests (Spearman, Kruskal-Wallis, chi-square) to check whether differences are real |
| `docs/` | The interactive website, **Retail Lens** (published with GitHub Pages) |
| `analysis/outputs/` | Category and monthly summary tables exported from the notebook |

## The website

Retail Lens is a 3D sales explorer that runs entirely in the browser, with no server or install needed.

- **3D revenue skyline (homepage)**: one tower per category per month. Drag to rotate, click a tower for its numbers, or use the numbered highlights (peak tower, best and slowest month, top category, price effect) to fly the camera to what matters.
- **Overview**: KPI tiles with sparklines, monthly trend (optionally split by category), category bars, category × month heatmap, day-of-week pattern and a scorecard. Click a month, bar or cell to drill in.
- **3D explorer**: every transaction as a point in 3D space. Choose what each axis shows (age, month, weekday, units, price, total), switch camera views, and click a point to inspect it.
- **Compare months**: click any two months and see the revenue change split into a transaction-count effect and an average-purchase effect.
- **Customers**: category mix and spending by age group, price tiers, and gender by category.
- **What-if**: sliders for price and volume per category, with a 3D revenue surface showing every combination.
- **Transactions**: search, sort by any column, and open any record for details.
- **Everywhere**: one filter bar (month and age sliders, category and gender toggles) drives every view; filters are saved in the link for sharing; CSV export; upload your own CSV (it never leaves your browser); light and dark themes; keyboard shortcuts (press `?`); works on phones and respects reduced-motion settings. If 3D is unavailable, a static preview is shown.

## Key findings

- Revenue was 456,000 across 1,000 transactions, split almost evenly between Electronics, Clothing and Beauty.
- Expensive items (300 or 500 per unit) were 40% of transactions but 88% of revenue.
- Age, gender and weekday differences were not statistically significant (all p-values above 0.2).
- One year of data with no repeat customers is not enough to study seasonality or customer loyalty.

## How to run

**Website:** open the [live site](https://viktorit2025.github.io/retail-sales-analysis/), or open `docs/index.html` in a browser.

**Notebooks:**

```bash
pip install -r requirements.txt
jupyter lab
```

## Tech

Python (pandas, SQLite, SciPy, Matplotlib), SQL, JavaScript, Plotly.js (WebGL 3D), GitHub Pages.

## Authors

- **Viktor Kliufinskyi** ([@ViktorIT2025](https://github.com/ViktorIT2025)), project lead: data validation, SQL queries, sales performance analysis, and the design and build of the website, including its 3D views
- **Diego Delgado** ([@diegodelg23](https://github.com/diegodelg23)): customer patterns analysis and the website's Customers tab

## License

[MIT](LICENSE)
