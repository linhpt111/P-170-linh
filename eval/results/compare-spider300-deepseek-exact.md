# A (chạy lại) vs C4 (chỉ cột được hỏi)

- A (chạy lại): deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:10:41.842Z
- C4 (chỉ cột được hỏi): deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:18:42.212Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A (chạy lại) | C4 (chỉ cột được hỏi) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 153/300 (51.0%)<br>95% CI 45.4–56.6% | 235/300 (78.3%)<br>95% CI 73.3–82.6% | +27.2 pts<br>(+21.8 to +32.5) | 4 / 86 | <0.001 |
| Gold query joins tables (90) | 38/90 (42.2%)<br>95% CI 32.5–52.5% | 57/90 (63.3%)<br>95% CI 53.0–72.6% | +20.7 pts<br>(+10.2 to +31.1) | 4 / 23 | <0.001 |
| Gold query on one table (210) | 115/210 (54.8%)<br>95% CI 48.0–61.3% | 178/210 (84.8%)<br>95% CI 79.3–89.0% | +29.7 pts<br>(+23.5 to +35.9) | 0 / 63 | <0.001 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A (chạy lại) | C4 (chỉ cột được hỏi) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 240/300 (80.0%)<br>95% CI 75.1–84.1% | 244/300 (81.3%)<br>95% CI 76.5–85.3% | +1.3 pts<br>(-1.9 to +4.6) | 10 / 14 | 0.541 |
| Gold query joins tables (90) | 59/90 (65.6%)<br>95% CI 55.3–74.6% | 58/90 (64.4%)<br>95% CI 54.1–73.6% | -1.1 pts<br>(-8.5 to +6.3) | 6 / 5 | 1.000 |
| Gold query on one table (210) | 181/210 (86.2%)<br>95% CI 80.9–90.2% | 186/210 (88.6%)<br>95% CI 83.6–92.2% | +2.4 pts<br>(-1.1 to +5.8) | 4 / 9 | 0.267 |

| Measure | A (chạy lại) | C4 (chỉ cột được hỏi) |
|---|---|---|
| First query failed | 0 | 0 |
| Right after the repair round | 3 | 4 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3623 (≈906) |
| Time per answer, median | 1.1 s | 1.1 s |

**Right in C4 (chỉ cột được hỏi), wrong in A (chạy lại)** (14)

- `dev-0402` course_teach: What are the names of the teachers and the courses they teach in ascending alphabetical order by the name of the teacher?
  - A (chạy lại): `SELECT t."Name" AS teacher_name, c."Course" AS course_name FROM "teacher" t JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" JOIN "course" c ON c."Course_ID" = ca."Course_ID" ORDER BY t."Name" ASC, c."Course"`
  - C4 (chỉ cột được hỏi): `SELECT "teacher"."Name", "course"."Course" FROM "teacher" JOIN "course_arrange" ON "teacher"."Teacher_ID" = "course_arrange"."Teacher_ID" JOIN "course" ON "course_arrange"."Course_ID" = "course"."Course_ID" ORDER BY "tea`
- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A (chạy lại): `SELECT t."Template_ID", COUNT(d."Document_ID") AS "Document_Count" FROM "Templates" t LEFT JOIN "Documents" d ON d."Template_ID" = t."Template_ID" GROUP BY t."Template_ID" ORDER BY t."Template_ID" LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "Template_ID", COUNT("Document_ID") AS "Document_Count" FROM "Documents" GROUP BY "Template_ID" ORDER BY "Template_ID" LIMIT 100;`
- `dev-0376` cre_Doc_Template_Mgt: Return the id of the document with the fewest paragraphs.
  - A (chạy lại): `SELECT "Document_ID", COUNT("Paragraph_ID") AS paragraph_count FROM "Documents" LEFT JOIN "Paragraphs" USING ("Document_ID") GROUP BY "Document_ID" ORDER BY paragraph_count ASC, "Document_ID" ASC LIMIT 1;`
  - C4 (chỉ cột được hỏi): `SELECT "Document_ID" FROM "Paragraphs" GROUP BY "Document_ID" ORDER BY COUNT(*) ASC LIMIT 1`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A (chạy lại): `SELECT b."breed_name", COUNT(*) AS dog_count FROM "Dogs" d JOIN "Breeds" b ON d."breed_code" = b."breed_code" GROUP BY b."breed_name" ORDER BY dog_count DESC LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT b."breed_name" FROM "Dogs" d JOIN "Breeds" b ON d."breed_code" = b."breed_code" GROUP BY b."breed_name" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0902` network_1: Count the number of likes for each student id.
  - A (chạy lại): `SELECT "liked_id" AS student_id, COUNT(*) AS like_count FROM "Likes" GROUP BY "liked_id" ORDER BY like_count DESC, student_id LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "student_id", COUNT(*) AS like_count FROM "Likes" GROUP BY "student_id" ORDER BY "student_id" LIMIT 100`
- `dev-0853` orchestra: What is the record company used by the greatest number of orchestras?
  - A (chạy lại): `SELECT "Record_Company", COUNT(*) AS orchestra_count FROM "orchestra" GROUP BY "Record_Company" ORDER BY orchestra_count DESC LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "Record_Company", COUNT(*) AS "Orchestra_Count" FROM "orchestra" GROUP BY "Record_Company" ORDER BY "Orchestra_Count" DESC LIMIT 1;`
- `dev-0624` tvshow: What is the name of the series that has the episode "A Love of a Lifetime"?
  - A (chạy lại): `SELECT "series_name" FROM "TV_Channel" WHERE "id" IN ( SELECT CAST("id" AS VARCHAR) FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' ) LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "series_name" FROM "TV_Channel" WHERE "id" IN ( SELECT "Channel" FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' ) LIMIT 100;`
- `dev-0698` voter_1: What is the area code in which the most voters voted?
  - A (chạy lại): `SELECT a."area_code", COUNT(*) AS vote_count FROM "VOTES" v JOIN "AREA_CODE_STATE" a ON v."state" = a."state" GROUP BY a."area_code" ORDER BY vote_count DESC LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "area_code" FROM "VOTES" v JOIN "AREA_CODE_STATE" a ON v."state" = a."state" GROUP BY "area_code" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0731` world_1: Give the mean GNP and total population of nations which are considered US territory.
  - A (chạy lại): `SELECT COUNT(*) AS "nations", AVG("GNP") AS "mean_gnp", SUM("Population") AS "total_population" FROM "country" WHERE "GovernmentForm" ILIKE '%US%';`
  - C4 (chỉ cột được hỏi): `SELECT AVG("GNP") AS "mean_gnp", SUM("Population") AS "total_population" FROM "country" WHERE "GovernmentForm" ILIKE '%US Territory%';`
- `dev-0760` world_1: Find the city with the largest population that uses English.
  - A (chạy lại): `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON co."Code" = c."CountryCode" WHERE EXISTS ( SELECT 1 FROM "countrylanguage" cl WHERE cl."CountryCode" = c."CountryCode" AND `
  - C4 (chỉ cột được hỏi): `SELECT "Name", "CountryCode", "Population" FROM "city" WHERE "CountryCode" IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' ) ORDER BY "Population" DESC LIMIT 1`
- `dev-0815` world_1: Give the language that is spoken in the most countries.
  - A (chạy lại): `SELECT "Language", COUNT(DISTINCT "CountryCode") AS "CountryCount" FROM "countrylanguage" GROUP BY "Language" ORDER BY "CountryCount" DESC LIMIT 10;`
  - C4 (chỉ cột được hỏi): `SELECT "Language", COUNT(DISTINCT "CountryCode") AS "CountryCount" FROM "countrylanguage" GROUP BY "Language" ORDER BY "CountryCount" DESC LIMIT 1`
- `dev-0461` wta_1: Find the year that has the most number of matches.
  - A (chạy lại): `SELECT "year", COUNT(*) AS match_count FROM "matches" GROUP BY "year" ORDER BY match_count DESC LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "year", COUNT(*) AS match_count FROM "matches" GROUP BY "year" ORDER BY match_count DESC LIMIT 1`
- `dev-0466` wta_1: What is the name of the winner with the most rank points who participated in the Australian Open tournament?
  - A (chạy lại): `SELECT "winner_name", MAX("winner_rank_points") AS max_winner_rank_points FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' GROUP BY "winner_name" ORDER BY max_winner_rank_points DESC LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "winner_name" FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' ORDER BY "winner_rank_points" DESC NULLS LAST LIMIT 1`
- `dev-0476` wta_1: What is the code of the country with the most players?
  - A (chạy lại): `SELECT "country_code", COUNT(*) AS player_count FROM "players" GROUP BY "country_code" ORDER BY player_count DESC LIMIT 10;`
  - C4 (chỉ cột được hỏi): `SELECT "country_code" FROM "players" GROUP BY "country_code" ORDER BY COUNT(*) DESC LIMIT 1;`

**Right in A (chạy lại), wrong in C4 (chỉ cột được hỏi)** (10)

- `dev-0138` car_1: What is the average edispl for all volvos?
  - A (chạy lại): `SELECT AVG(CAST(d."Edispl" AS DOUBLE)) AS avg_edispl, COUNT(*) AS n_cars FROM "cars_data" d JOIN "car_names" c ON d."Id" = c."MakeId" WHERE c."Make" ILIKE 'volvo%';`
  - C4 (chỉ cột được hỏi): `SELECT AVG("Edispl") AS avg_edispl FROM "cars_data" WHERE "Id" IN ( SELECT "Id" FROM "car_names" WHERE "Make" ILIKE '%volvo%' );`
- `dev-0956` dog_kennels: Which dogs are owned by someone who lives in Virginia? List the owner's first name and the dog's name.
  - A (chạy lại): `SELECT o."first_name", d."name" FROM "Dogs" d JOIN "Owners" o ON o."owner_id" = d."owner_id" WHERE o."state" = 'Virginia' ORDER BY o."first_name", d."name" LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT o."first_name", d."name" FROM "Dogs" d JOIN "Owners" o ON d."owner_id" = o."owner_id" WHERE o."state" = 'VA' LIMIT 100;`
- `dev-0182` flight_2: Which abbreviation corresponds to Jetblue Airways?
  - A (chạy lại): `SELECT "Airline", "Abbreviation", "Country" FROM "airlines" WHERE lower("Airline") LIKE '%jetblue%' LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "Abbreviation" FROM "airlines" WHERE "Airline" = 'Jetblue Airways';`
- `dev-0214` flight_2: Give the number of Jetblue Airways flights.
  - A (chạy lại): `SELECT COUNT(*) AS "flight_count" FROM "flights" f JOIN "airlines" a ON f."Airline" = a."uid" WHERE a."Airline" = 'JetBlue Airways';`
  - C4 (chỉ cột được hỏi): `SELECT COUNT(*) AS "flight_count" FROM "flights" f JOIN "airlines" a ON f."Airline" = a."uid" WHERE a."Airline" = 'Jetblue Airways';`
- `dev-0894` network_1: Show ids of all students who do not have any friends.
  - A (chạy lại): `SELECT "ID", "name" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") ORDER BY "ID" LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "ID" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") AND "ID" NOT IN (SELECT "friend_id" FROM "Friend") LIMIT 100`
- `dev-1007` singer: What are the names of the singers who are not French citizens?
  - A (chạy lại): `SELECT "Name", "Citizenship" FROM "singer" WHERE "Citizenship" <> 'France' OR "Citizenship" IS NULL ORDER BY "Name" LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "Name" FROM "singer" WHERE "Citizenship" <> 'French' OR "Citizenship" IS NULL`
- `dev-0536` student_transcripts_tracking: What are the first, middle, and last names for everybody enrolled in a Bachelors program?
  - A (chạy lại): `SELECT DISTINCT s."first_name", s."middle_name", s."last_name" FROM "Students" s JOIN "Student_Enrolment" se ON se."student_id" = s."student_id" JOIN "Degree_Programs" dp ON dp."degree_program_id" = se."degree_program_id`
  - C4 (chỉ cột được hỏi): `SELECT s."first_name", s."middle_name", s."last_name" FROM "Students" s JOIN "Student_Enrolment" se ON se."student_id" = s."student_id" JOIN "Degree_Programs" dp ON dp."degree_program_id" = se."degree_program_id" WHERE d`
- `dev-0626` tvshow: What is the episode for the TV series named "Sky Radio"?
  - A (chạy lại): `SELECT "TV_Channel"."series_name", "TV_series"."Episode" FROM "TV_series" JOIN "TV_Channel" ON "TV_series"."Channel" = "TV_Channel"."id" WHERE "TV_Channel"."series_name" = 'Sky Radio' LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "Episode" FROM "TV_series" WHERE "Episode" = 'Sky Radio' OR "Channel" = 'Sky Radio' LIMIT 100`
- `dev-0766` world_1: What is the total number of people living in the nations that do not use English?
  - A (chạy lại): `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - C4 (chỉ cột được hỏi): `SELECT SUM("Population") AS "TotalPopulation" FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' );`
- `dev-0820` world_1: What are the codes of countries where Spanish is spoken by the largest percentage of people?
  - A (chạy lại): `SELECT "CountryCode", "Language", "IsOfficial", "Percentage" FROM "countrylanguage" WHERE "Language" = 'Spanish' ORDER BY "Percentage" DESC LIMIT 100;`
  - C4 (chỉ cột được hỏi): `SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'Spanish' ORDER BY "Percentage" DESC LIMIT 100`

