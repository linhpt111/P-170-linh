# A vs C1 (sửa tại máy)

- A: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- C1 (sửa tại máy): ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:35:58.268Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | C1 (sửa tại máy) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 185/300 (61.7%)<br>95% CI 56.1–67.0% | +1.7 pts<br>(+0.1 to +3.2) | 0 / 5 | 0.063 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 29/90 (32.2%)<br>95% CI 23.5–42.4% | +0.0 pts<br>(-2.1 to +2.1) | 0 / 0 | 1.000 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 156/210 (74.3%)<br>95% CI 68.0–79.7% | +2.4 pts<br>(+0.1 to +4.6) | 0 / 5 | 0.063 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | C1 (sửa tại máy) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 186/300 (62.0%)<br>95% CI 56.4–67.3% | +1.7 pts<br>(+0.1 to +3.2) | 0 / 5 | 0.063 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 30/90 (33.3%)<br>95% CI 24.5–43.6% | +0.0 pts<br>(-2.1 to +2.1) | 0 / 0 | 1.000 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 156/210 (74.3%)<br>95% CI 68.0–79.7% | +2.4 pts<br>(+0.1 to +4.6) | 0 / 5 | 0.063 |

| Measure | A | C1 (sửa tại máy) |
|---|---|---|
| First query failed | 63 | 55 |
| – ambiguous column | 1 | 1 |
| – column or table not where the query looks | 56 | 48 |
| – no query | 2 | 2 |
| – other error | 6 | 6 |
| Right after the repair round | 8 | 8 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3438 (≈860) |
| Time per answer, median | 2.6 s | 1.7 s |

**Right in C1 (sửa tại máy), wrong in A** (5)

- `dev-0391` course_teach: What is the hometown of the youngest teacher?
  - A: `SELECT T2.Hometown FROM teacher AS T1 INNER JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID ORDER BY T1.Age LIMIT 1`
  - C1 (sửa tại máy): `SELECT T1.Hometown FROM teacher AS T1 INNER JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID ORDER BY T1.Age LIMIT 1`
- `dev-0826` orchestra: What are the names of conductors whose nationalities are not "USA"?
  - A: `SELECT Name FROM conductor WHERE Nationality != "USA"`
  - C1 (sửa tại máy): `SELECT Name FROM conductor WHERE Nationality != 'USA'`
- `dev-1007` singer: What are the names of the singers who are not French citizens?
  - A: `SELECT s.Name FROM singer s WHERE s.Citizenship != "France"`
  - C1 (sửa tại máy): `SELECT Name FROM singer WHERE Citizenship != 'France'`
- `dev-0639` tvshow: find the pixel aspect ratio and nation of the tv channels that do not use English.
  - A: `SELECT "Pixel_aspect_ratio_PAR", "Country" FROM "TV_Channel" WHERE "Language" != "English"`
  - C1 (sửa tại máy): `SELECT "Pixel_aspect_ratio_PAR", "Country" FROM "TV_Channel" WHERE "Language" != 'English'`
- `dev-0640` tvshow: What is the pixel aspect ratio and country of origin for all TV channels that do not use English?
  - A: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != "English"`
  - C1 (sửa tại máy): `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`

