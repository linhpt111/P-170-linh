# A (chạy lại) vs C3 (3 ví dụ)

- A (chạy lại): deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:10:41.842Z
- C3 (3 ví dụ): deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:02:54.370Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A (chạy lại) | C3 (3 ví dụ) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 153/300 (51.0%)<br>95% CI 45.4–56.6% | 192/300 (64.0%)<br>95% CI 58.4–69.2% | +12.9 pts<br>(+8.5 to +17.4) | 6 / 45 | <0.001 |
| Gold query joins tables (90) | 38/90 (42.2%)<br>95% CI 32.5–52.5% | 49/90 (54.4%)<br>95% CI 44.2–64.3% | +12.0 pts<br>(+2.7 to +21.2) | 4 / 15 | 0.019 |
| Gold query on one table (210) | 115/210 (54.8%)<br>95% CI 48.0–61.3% | 143/210 (68.1%)<br>95% CI 61.5–74.0% | +13.2 pts<br>(+8.2 to +18.2) | 2 / 30 | <0.001 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A (chạy lại) | C3 (3 ví dụ) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 240/300 (80.0%)<br>95% CI 75.1–84.1% | 252/300 (84.0%)<br>95% CI 79.4–87.7% | +4.0 pts<br>(+0.8 to +7.2) | 6 / 18 | 0.023 |
| Gold query joins tables (90) | 59/90 (65.6%)<br>95% CI 55.3–74.6% | 62/90 (68.9%)<br>95% CI 58.7–77.5% | +3.3 pts<br>(-4.7 to +11.2) | 5 / 8 | 0.581 |
| Gold query on one table (210) | 181/210 (86.2%)<br>95% CI 80.9–90.2% | 190/210 (90.5%)<br>95% CI 85.7–93.8% | +4.2 pts<br>(+1.1 to +7.4) | 1 / 10 | 0.012 |

| Measure | A (chạy lại) | C3 (3 ví dụ) |
|---|---|---|
| First query failed | 0 | 0 |
| Right after the repair round | 3 | 2 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4115 (≈1029) |
| Time per answer, median | 1.1 s | 1.2 s |

**Right in C3 (3 ví dụ), wrong in A (chạy lại)** (18)

- `dev-0151` car_1: Which distinctive models are produced by maker with the full name General Motors or weighing more than 3500?
  - A (chạy lại): `WITH gm_models AS ( SELECT DISTINCT ml."Model" AS model FROM "model_list" ml JOIN "car_makers" cm ON ml."Maker" = cm."Id" WHERE cm."FullName" = 'General Motors' ), heavy_models AS ( SELECT DISTINCT cn."Model" AS model FR`
  - C3 (3 ví dụ): `SELECT DISTINCT m."Model" FROM "model_list" AS m JOIN "car_makers" AS cm ON m."Maker" = cm."Id" WHERE cm."FullName" = 'General Motors' OR m."Model" IN ( SELECT cn."Model" FROM "car_names" AS cn JOIN "cars_data" AS cd ON `
- `dev-0158` car_1: For a volvo model, how many cylinders does the version with least accelerate have?
  - A (chạy lại): `SELECT cn."Make", cn."Model", cd."Cylinders", cd."Accelerate", cd."Horsepower", cd."MPG" FROM "car_names" cn JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE LOWER(cn."Make") LIKE '%volvo%' ORDER BY cd."Accelerate" ASC`
  - C3 (3 ví dụ): `SELECT "Cylinders", "Accelerate", "Model", "Make" FROM "cars_data" JOIN "car_names" ON "cars_data"."Id" = "car_names"."MakeId" WHERE "Make" ILIKE '%volvo%' ORDER BY "Accelerate" ASC LIMIT 1`
- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A (chạy lại): `SELECT t."Template_ID", COUNT(d."Document_ID") AS "Document_Count" FROM "Templates" t LEFT JOIN "Documents" d ON d."Template_ID" = t."Template_ID" GROUP BY t."Template_ID" ORDER BY t."Template_ID" LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "Template_ID", count(*) AS document_count FROM "Documents" GROUP BY "Template_ID" ORDER BY "Template_ID" LIMIT 100`
- `dev-0376` cre_Doc_Template_Mgt: Return the id of the document with the fewest paragraphs.
  - A (chạy lại): `SELECT "Document_ID", COUNT("Paragraph_ID") AS paragraph_count FROM "Documents" LEFT JOIN "Paragraphs" USING ("Document_ID") GROUP BY "Document_ID" ORDER BY paragraph_count ASC, "Document_ID" ASC LIMIT 1;`
  - C3 (3 ví dụ): `SELECT "Document_ID" FROM "Paragraphs" GROUP BY "Document_ID" ORDER BY count(*) ASC LIMIT 1`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A (chạy lại): `SELECT b."breed_name", COUNT(*) AS dog_count FROM "Dogs" d JOIN "Breeds" b ON d."breed_code" = b."breed_code" GROUP BY b."breed_name" ORDER BY dog_count DESC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT b."breed_name", count(*) AS dog_count FROM "Dogs" AS d JOIN "Breeds" AS b ON d."breed_code" = b."breed_code" GROUP BY b."breed_name" ORDER BY dog_count DESC LIMIT 1`
- `dev-0896` network_1: Show names of all high school students who do not have any friends.
  - A (chạy lại): `SELECT "name" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") AND "ID" NOT IN (SELECT "friend_id" FROM "Friend") LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "name" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") LIMIT 100`
- `dev-0903` network_1: How many likes correspond to each student id?
  - A (chạy lại): `SELECT "liked_id" AS student_id, COUNT(*) AS like_count FROM "Likes" GROUP BY "liked_id" ORDER BY like_count DESC, student_id LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "student_id", COUNT(*) AS like_count FROM "Likes" GROUP BY "student_id" ORDER BY "student_id" LIMIT 100`
- `dev-0853` orchestra: What is the record company used by the greatest number of orchestras?
  - A (chạy lại): `SELECT "Record_Company", COUNT(*) AS orchestra_count FROM "orchestra" GROUP BY "Record_Company" ORDER BY orchestra_count DESC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "Record_Company", COUNT(*) AS orchestra_count FROM "orchestra" GROUP BY "Record_Company" ORDER BY orchestra_count DESC LIMIT 1`
- `dev-0675` poker_player: What is the most common nationality of people?
  - A (chạy lại): `SELECT "Nationality", COUNT(*) AS "People_Count" FROM "people" GROUP BY "Nationality" ORDER BY "People_Count" DESC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "Nationality", COUNT(*) AS "Count" FROM "people" GROUP BY "Nationality" ORDER BY "Count" DESC LIMIT 1`
- `dev-0624` tvshow: What is the name of the series that has the episode "A Love of a Lifetime"?
  - A (chạy lại): `SELECT "series_name" FROM "TV_Channel" WHERE "id" IN ( SELECT CAST("id" AS VARCHAR) FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' ) LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "series_name" FROM "TV_Channel" WHERE "id" IN ( SELECT "Channel" FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' ) LIMIT 100`
- `dev-0634` tvshow: What are the countries that have cartoons on TV that were written by Todd Casey?
  - A (chạy lại): `SELECT DISTINCT c."Country" FROM "Cartoon" t JOIN "TV_Channel" c ON t."Channel" = c."series_name" WHERE t."Written_by" ILIKE '%Todd Casey%' LIMIT 100;`
  - C3 (3 ví dụ): `SELECT DISTINCT T1."Country" FROM "TV_Channel" AS T1 JOIN "Cartoon" AS T2 ON T1."id" = T2."Channel" WHERE T2."Written_by" = 'Todd Casey'`
- `dev-0645` tvshow: find the package option of the tv channel that do not have any cartoon directed by Ben Jones.
  - A (chạy lại): `SELECT "Package_Option" FROM "TV_Channel" WHERE "series_name" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' ) LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "Package_Option" FROM "TV_Channel" WHERE "id" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' ) LIMIT 100`
- `dev-0698` voter_1: What is the area code in which the most voters voted?
  - A (chạy lại): `SELECT a."area_code", COUNT(*) AS vote_count FROM "VOTES" v JOIN "AREA_CODE_STATE" a ON v."state" = a."state" GROUP BY a."area_code" ORDER BY vote_count DESC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT a."area_code", COUNT(*) AS votes FROM "VOTES" v JOIN "AREA_CODE_STATE" a ON v."state" = a."state" GROUP BY a."area_code" ORDER BY votes DESC LIMIT 1`
- `dev-0760` world_1: Find the city with the largest population that uses English.
  - A (chạy lại): `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON co."Code" = c."CountryCode" WHERE EXISTS ( SELECT 1 FROM "countrylanguage" cl WHERE cl."CountryCode" = c."CountryCode" AND `
  - C3 (3 ví dụ): `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON co."Code" = c."CountryCode" WHERE c."CountryCode" IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'Engl`
- `dev-0815` world_1: Give the language that is spoken in the most countries.
  - A (chạy lại): `SELECT "Language", COUNT(DISTINCT "CountryCode") AS "CountryCount" FROM "countrylanguage" GROUP BY "Language" ORDER BY "CountryCount" DESC LIMIT 10;`
  - C3 (3 ví dụ): `SELECT "Language", count(*) AS country_count FROM "countrylanguage" GROUP BY "Language" ORDER BY country_count DESC LIMIT 1`
- `dev-0461` wta_1: Find the year that has the most number of matches.
  - A (chạy lại): `SELECT "year", COUNT(*) AS match_count FROM "matches" GROUP BY "year" ORDER BY match_count DESC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "year", COUNT(*) AS match_count FROM "matches" GROUP BY "year" ORDER BY match_count DESC LIMIT 1`
- `dev-0466` wta_1: What is the name of the winner with the most rank points who participated in the Australian Open tournament?
  - A (chạy lại): `SELECT "winner_name", MAX("winner_rank_points") AS max_winner_rank_points FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' GROUP BY "winner_name" ORDER BY max_winner_rank_points DESC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "winner_name", "winner_rank_points" FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' ORDER BY "winner_rank_points" DESC NULLS LAST LIMIT 1`
- `dev-0476` wta_1: What is the code of the country with the most players?
  - A (chạy lại): `SELECT "country_code", COUNT(*) AS player_count FROM "players" GROUP BY "country_code" ORDER BY player_count DESC LIMIT 10;`
  - C3 (3 ví dụ): `SELECT "country_code", count(*) AS player_count FROM "players" GROUP BY "country_code" ORDER BY player_count DESC LIMIT 1`

**Right in A (chạy lại), wrong in C3 (3 ví dụ)** (6)

- `dev-0103` car_1: Which distinct car models are the produced after 1980?
  - A (chạy lại): `SELECT DISTINCT cn."Model" FROM "car_names" cn JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE cd."Year" > 1980 ORDER BY cn."Model" LIMIT 100;`
  - C3 (3 ví dụ): `SELECT DISTINCT ml."Model", cm."Maker" FROM "model_list" ml JOIN "car_makers" cm ON ml."Maker" = cm."Id" JOIN "cars_data" cd ON cd."Id" = ml."ModelId" WHERE cd."Year" > 1980 ORDER BY ml."Model" LIMIT 100`
- `dev-0866` network_1: Show all the grades of the high schoolers.
  - A (chạy lại): `SELECT "ID", "name", "grade" FROM "Highschooler" ORDER BY "grade", "name" LIMIT 100;`
  - C3 (3 ví dụ): `SELECT DISTINCT "grade" FROM "Highschooler" ORDER BY "grade"`
- `dev-0536` student_transcripts_tracking: What are the first, middle, and last names for everybody enrolled in a Bachelors program?
  - A (chạy lại): `SELECT DISTINCT s."first_name", s."middle_name", s."last_name" FROM "Students" s JOIN "Student_Enrolment" se ON se."student_id" = s."student_id" JOIN "Degree_Programs" dp ON dp."degree_program_id" = se."degree_program_id`
  - C3 (3 ví dụ): `SELECT s."first_name", s."middle_name", s."last_name" FROM "Students" AS s JOIN "Student_Enrolment" AS se ON se."student_id" = s."student_id" JOIN "Degree_Programs" AS dp ON dp."degree_program_id" = se."degree_program_id`
- `dev-0626` tvshow: What is the episode for the TV series named "Sky Radio"?
  - A (chạy lại): `SELECT "TV_Channel"."series_name", "TV_series"."Episode" FROM "TV_series" JOIN "TV_Channel" ON "TV_series"."Channel" = "TV_Channel"."id" WHERE "TV_Channel"."series_name" = 'Sky Radio' LIMIT 100;`
  - C3 (3 ví dụ): `SELECT "Episode" FROM "TV_series" WHERE "Episode" = 'Sky Radio' OR "Channel" = 'Sky Radio' LIMIT 100`
- `dev-0766` world_1: What is the total number of people living in the nations that do not use English?
  - A (chạy lại): `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - C3 (3 ví dụ): `SELECT sum("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' )`
- `dev-0767` world_1: How many people live in countries that do not speak English?
  - A (chạy lại): `SELECT SUM("Population") AS "PopulationWithoutEnglish" FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - C3 (3 ví dụ): `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' )`

