/* Starting points for notebook cells, filled in with the selected table.
 *
 * {table} is the quoted table name, {numeric} a numeric column, {category} a
 * text column and {date} a date column, each falling back sensibly when the
 * table has none. */

export const TEMPLATE_CATEGORIES = ["All", "Explore", "Visualise", "Statistics", "Machine learning", "Utilities"];

export const TEMPLATES = [
  {
    id: "explore",
    category: "Explore",
    title: "First look at a table",
    description: "Shape, types and summary statistics.",
    requires: ["pandas"],
    code: `df = await sql('SELECT * FROM {table}')
print(df.shape)
df.info()
df.describe(include="all").T`,
  },
  {
    id: "missing",
    category: "Explore",
    title: "Missing values",
    description: "Count and share of empty values per column.",
    requires: ["pandas"],
    code: `df = await load_table({table_name})
missing = df.isna().sum().to_frame("missing")
missing["share_%"] = (100 * missing["missing"] / len(df)).round(2)
missing.sort_values("missing", ascending=False)`,
  },
  {
    id: "groupby",
    category: "Explore",
    title: "Group and aggregate",
    description: "Count, mean and total of a number per category.",
    requires: ["pandas"],
    code: `df = await sql('SELECT {category_q}, {numeric_q} FROM {table}')
(df.groupby({category})[{numeric}]
   .agg(["count", "mean", "sum"])
   .sort_values("count", ascending=False)
   .head(20))`,
  },
  {
    id: "histogram",
    category: "Visualise",
    title: "Histogram",
    description: "Distribution of a numeric column with its mean.",
    requires: ["matplotlib"],
    code: `import matplotlib.pyplot as plt

df = await sql('SELECT {numeric_q} FROM {table} WHERE {numeric_q} IS NOT NULL')
values = df[{numeric}]
fig, ax = plt.subplots(figsize=(8, 4))
ax.hist(values, bins=30, color="#2f5b85", alpha=0.85)
ax.axvline(values.mean(), color="#96564f", linestyle="--", label=f"mean = {values.mean():,.2f}")
ax.set_title({numeric})
ax.legend()
plt.show()`,
  },
  {
    id: "bars",
    category: "Visualise",
    title: "Bar chart by category",
    description: "The ten largest categories by row count.",
    requires: ["matplotlib"],
    code: `import matplotlib.pyplot as plt

df = await sql('SELECT {category_q} AS label, count(*) AS n FROM {table} GROUP BY ALL ORDER BY n DESC LIMIT 10')
fig, ax = plt.subplots(figsize=(8, 4))
ax.barh(df["label"].astype(str)[::-1], df["n"][::-1], color="#2f7a72")
ax.set_xlabel("rows")
ax.set_title({category})
plt.tight_layout()
plt.show()`,
  },
  {
    id: "heatmap",
    category: "Visualise",
    title: "Correlation heatmap",
    description: "Pairwise correlation of the numeric columns.",
    requires: ["matplotlib", "pandas"],
    code: `import matplotlib.pyplot as plt

df = await load_table({table_name})
corr = df.select_dtypes("number").corr()
fig, ax = plt.subplots(figsize=(7, 6))
image = ax.imshow(corr, cmap="RdBu_r", vmin=-1, vmax=1)
ax.set_xticks(range(len(corr)), corr.columns, rotation=60, ha="right")
ax.set_yticks(range(len(corr)), corr.columns)
for i in range(len(corr)):
    for j in range(len(corr)):
        ax.text(j, i, f"{corr.iloc[i, j]:.2f}", ha="center", va="center", fontsize=8)
fig.colorbar(image)
plt.tight_layout()
plt.show()`,
  },
  {
    id: "timeseries",
    category: "Visualise",
    title: "Trend over time",
    description: "Rows per month along a date column.",
    requires: ["matplotlib"],
    code: `import matplotlib.pyplot as plt

df = await sql("""SELECT date_trunc('month', {date_q}) AS month, count(*) AS n
FROM {table} GROUP BY ALL ORDER BY month""")
fig, ax = plt.subplots(figsize=(9, 3.5))
ax.plot(df["month"], df["n"], marker="o", color="#2f5b85")
ax.set_title("Rows per month")
plt.tight_layout()
plt.show()`,
  },
  {
    id: "pearson",
    category: "Statistics",
    title: "Correlation test",
    description: "Pearson and Spearman correlation with p-values.",
    requires: ["scipy"],
    code: `from scipy import stats

df = (await load_table({table_name})).select_dtypes("number").dropna()
a, b = df.columns[:2]
pearson = stats.pearsonr(df[a], df[b])
spearman = stats.spearmanr(df[a], df[b])
print(f"{a} vs {b}")
print(f"Pearson r = {pearson.statistic:.3f}, p = {pearson.pvalue:.4g}")
print(f"Spearman rho = {spearman.statistic:.3f}, p = {spearman.pvalue:.4g}")`,
  },
  {
    id: "ttest",
    category: "Statistics",
    title: "Compare two groups",
    description: "Welch t-test of a number between the two largest groups.",
    requires: ["scipy"],
    code: `from scipy import stats

df = await sql('SELECT {category_q}, {numeric_q} FROM {table} WHERE {numeric_q} IS NOT NULL')
groups = df[{category}].value_counts().index[:2]
a = df.loc[df[{category}] == groups[0], {numeric}]
b = df.loc[df[{category}] == groups[1], {numeric}]
result = stats.ttest_ind(a, b, equal_var=False)
print(f"{groups[0]} (n={len(a)}, mean={a.mean():.3f}) vs {groups[1]} (n={len(b)}, mean={b.mean():.3f})")
print(f"t = {result.statistic:.3f}, p = {result.pvalue:.4g}")`,
  },
  {
    id: "regression",
    category: "Machine learning",
    title: "Linear regression",
    description: "Predict one numeric column from the others.",
    requires: ["scikit-learn"],
    code: `from sklearn.linear_model import LinearRegression
from sklearn.model_selection import train_test_split

df = (await load_table({table_name})).select_dtypes("number").dropna()
target = {numeric}
X, y = df.drop(columns=[target]), df[target]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.25, random_state=0)
model = LinearRegression().fit(X_train, y_train)
print(f"R² on held-out rows: {model.score(X_test, y_test):.3f}")
pd.Series(model.coef_, index=X.columns, name="coefficient").sort_values()`,
  },
  {
    id: "kmeans",
    category: "Machine learning",
    title: "K-means clustering",
    description: "Group rows into clusters by their numeric columns.",
    requires: ["scikit-learn"],
    code: `from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

df = (await load_table({table_name})).select_dtypes("number").dropna()
scaled = StandardScaler().fit_transform(df)
df["cluster"] = KMeans(n_clusters=3, n_init=10, random_state=0).fit_predict(scaled)
df.groupby("cluster").mean().round(2)`,
  },
  {
    id: "clean",
    category: "Utilities",
    title: "Clean and save as a new table",
    description: "Trim text, drop duplicates and empty rows, then save.",
    requires: ["pandas"],
    code: `df = await load_table({table_name})
for column in df.select_dtypes("object"):
    df[column] = df[column].str.strip()
before = len(df)
df = df.drop_duplicates().dropna(how="all")
print(f"Removed {before - len(df):,} rows")
await save_table(df, {table_name_clean})`,
  },
  {
    id: "tables",
    category: "Utilities",
    title: "List workspace tables",
    description: "Every table you can query from Python.",
    requires: [],
    code: `tables()`,
  },
];

export function fillTemplate(code, dataset) {
  const columns = dataset?.columns || [];
  // Identifiers are numbers but not measurements; templates should plot a measurement.
  const isId = (name) => /(^|_)(id|key|code)$|^id_/i.test(name);
  const pick = (kind, fallback) =>
    columns.find((column) => column.kind === kind && !isId(column.name))?.name ||
    columns.find((column) => column.kind === kind)?.name ||
    fallback;
  const numeric = pick("numeric", columns[0]?.name || "value");
  const category = pick("text", columns[0]?.name || "category");
  const date = pick("date", columns[0]?.name || "date");
  const tableName = dataset?.table_name || "your_table";
  const sqlIdent = (name) => (/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);
  const pyString = (value) => JSON.stringify(value);
  return code
    .replaceAll("{table_name_clean}", pyString(`${tableName}_clean`))
    .replaceAll("{table_name}", pyString(tableName))
    .replaceAll("{table}", sqlIdent(tableName))
    .replaceAll("{numeric_q}", sqlIdent(numeric))
    .replaceAll("{category_q}", sqlIdent(category))
    .replaceAll("{date_q}", sqlIdent(date))
    .replaceAll("{numeric}", pyString(numeric))
    .replaceAll("{category}", pyString(category))
    .replaceAll("{date}", pyString(date));
}

export function welcomeCells(dataset) {
  const intro = {
    type: "markdown",
    source:
      "## New notebook\n\nPython runs in your browser. Workspace tables are one call away:\n\n" +
      "- `await sql(\"SELECT …\")` — a query result as a pandas DataFrame\n" +
      "- `await load_table(\"name\")` — a whole table\n" +
      "- `await save_table(df, \"name\")` — save a DataFrame as a new table\n\n" +
      "Run a cell with **Shift+Enter**.",
  };
  const code = dataset
    ? fillTemplate(`df = await sql('SELECT * FROM {table} LIMIT 1000')\ndf.head()`, dataset)
    : "tables()";
  return [intro, { type: "code", source: code }];
}
