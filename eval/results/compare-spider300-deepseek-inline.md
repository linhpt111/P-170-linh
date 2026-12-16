# A: repair only vs B2: inline keys

- A: repair only: deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:56:07.493Z
- B2: inline keys: deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T15:22:06.192Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A: repair only | B2: inline keys | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 151/300 (50.3%)<br>95% CI 44.7–56.0% | 151/300 (50.3%)<br>95% CI 44.7–56.0% | +0.0 pts<br>(-3.1 to +3.1) | 11 / 11 | 1.000 |
| Gold query joins tables (90) | 39/90 (43.3%)<br>95% CI 33.6–53.6% | 40/90 (44.4%)<br>95% CI 34.6–54.7% | +1.1 pts<br>(-6.3 to +8.5) | 5 / 6 | 1.000 |
| Gold query on one table (210) | 112/210 (53.3%)<br>95% CI 46.6–60.0% | 111/210 (52.9%)<br>95% CI 46.1–59.5% | -0.5 pts<br>(-3.7 to +2.7) | 6 / 5 | 1.000 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A: repair only | B2: inline keys | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 237/300 (79.0%)<br>95% CI 74.0–83.2% | 241/300 (80.3%)<br>95% CI 75.5–84.4% | +1.3 pts<br>(-1.3 to +4.0) | 6 / 10 | 0.454 |
| Gold query joins tables (90) | 57/90 (63.3%)<br>95% CI 53.0–72.6% | 57/90 (63.3%)<br>95% CI 53.0–72.6% | +0.0 pts<br>(-7.1 to +7.1) | 5 / 5 | 1.000 |
| Gold query on one table (210) | 180/210 (85.7%)<br>95% CI 80.3–89.8% | 184/210 (87.6%)<br>95% CI 82.5–91.4% | +1.9 pts<br>(-0.5 to +4.3) | 1 / 5 | 0.219 |

| Measure | A: repair only | B2: inline keys |
|---|---|---|
| First query failed | 0 | 0 |
| Right after the repair round | 1 | 3 |
| Joins in the first prompt, median | 0 | 2 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3723 (≈931) |
| Time per answer, median | 1.5 s | 2.0 s |

**Right in B2: inline keys, wrong in A: repair only** (10)

- `dev-0116` car_1: What is the count of the car models produced in the United States?
  - A: repair only: `SELECT COUNT(*) AS model_count FROM "model_list" m JOIN "car_makers" cm ON m."Maker" = cm."Id" WHERE cm."Country" = 'usa';`
  - B2: inline keys: `SELECT COUNT(*) AS model_count FROM "model_list" m JOIN "car_makers" cm ON m."Maker" = cm."Id" JOIN "countries" c ON cm."Country" = c."CountryId" WHERE c."CountryName" = 'usa';`
- `dev-0151` car_1: Which distinctive models are produced by maker with the full name General Motors or weighing more than 3500?
  - A: repair only: `SELECT DISTINCT m."Model" FROM "model_list" m JOIN "car_makers" cm ON m."Maker" = cm."Id" WHERE cm."FullName" = 'General Motors' UNION SELECT DISTINCT cn."Model" FROM "car_names" cn JOIN "cars_data" cd ON cn."MakeId" = c`
  - B2: inline keys: `SELECT DISTINCT ml."Model" FROM "model_list" ml JOIN "car_makers" cm ON ml."Maker" = cm."Id" LEFT JOIN "car_names" cn ON cn."Model" = ml."Model" LEFT JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE cm."FullName" = 'Ge`
- `dev-0866` network_1: Show all the grades of the high schoolers.
  - A: repair only: `SELECT DISTINCT "grade" FROM "Highschooler" ORDER BY "grade";`
  - B2: inline keys: `SELECT "name", "grade" FROM "Highschooler" ORDER BY "grade", "name" LIMIT 100;`
- `dev-0916` network_1: Find the minimum grade of students who have no friends.
  - A: repair only: `SELECT MIN("grade") AS "min_grade" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") AND "ID" NOT IN (SELECT "friend_id" FROM "Friend");`
  - B2: inline keys: `SELECT MIN("grade") AS min_grade FROM "Highschooler" h WHERE NOT EXISTS ( SELECT 1 FROM "Friend" f WHERE f."student_id" = h."ID" );`
- `dev-0047` pets_1: Find the weight of the youngest dog.
  - A: repair only: `SELECT "PetID", "PetType", "pet_age", "weight" FROM "Pets" WHERE "PetType" = 'Dog' ORDER BY "pet_age" ASC LIMIT 100`
  - B2: inline keys: `SELECT "weight" FROM "Pets" WHERE "PetType" = 'dog' ORDER BY "pet_age" ASC LIMIT 1;`
- `dev-0624` tvshow: What is the name of the series that has the episode "A Love of a Lifetime"?
  - A: repair only: `SELECT "id", "Episode", "Air_Date", "Channel" FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' LIMIT 100;`
  - B2: inline keys: `SELECT "series_name" FROM "TV_Channel" WHERE "id" IN ( SELECT "Channel" FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' ) LIMIT 100;`
- `dev-0634` tvshow: What are the countries that have cartoons on TV that were written by Todd Casey?
  - A: repair only: `SELECT DISTINCT c."Country" FROM "Cartoon" t JOIN "TV_Channel" c ON t."Channel" = c."series_name" WHERE t."Written_by" = 'Todd Casey' LIMIT 100;`
  - B2: inline keys: `SELECT DISTINCT c."Country" FROM "Cartoon" ca JOIN "TV_Channel" c ON ca."Channel" = c."id" WHERE ca."Written_by" = 'Todd Casey' LIMIT 100;`
- `dev-0645` tvshow: find the package option of the tv channel that do not have any cartoon directed by Ben Jones.
  - A: repair only: `SELECT "Package_Option" FROM "TV_Channel" WHERE "series_name" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' ) LIMIT 100;`
  - B2: inline keys: `SELECT "Package_Option" FROM "TV_Channel" WHERE "id" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' ) LIMIT 100;`
- `dev-0731` world_1: Give the mean GNP and total population of nations which are considered US territory.
  - A: repair only: `SELECT COUNT(*) AS "Territories", AVG("GNP") AS "MeanGNP", SUM("Population") AS "TotalPopulation" FROM "country" WHERE "GovernmentForm" ILIKE '%US%' AND "GovernmentForm" ILIKE '%Territor%';`
  - B2: inline keys: `SELECT COUNT(*) AS "nations", AVG("GNP") AS "mean_gnp", SUM("Population") AS "total_population" FROM "country" WHERE "GovernmentForm" ILIKE '%Territory of the United States%' OR "GovernmentForm" ILIKE '%US Territory%';`
- `dev-0466` wta_1: What is the name of the winner with the most rank points who participated in the Australian Open tournament?
  - A: repair only: `SELECT "winner_name", MAX("winner_rank_points") AS max_winner_rank_points FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' GROUP BY "winner_name" ORDER BY max_winner_rank_points DESC NULLS LAST LIMIT 100;`
  - B2: inline keys: `SELECT "winner_name", "winner_rank_points", "tourney_name", "year" FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' ORDER BY "winner_rank_points" DESC NULLS LAST LIMIT 1;`

**Right in A: repair only, wrong in B2: inline keys** (6)

- `dev-0103` car_1: Which distinct car models are the produced after 1980?
  - A: repair only: `SELECT DISTINCT cn."Model" FROM "car_names" cn JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE cd."Year" > 1980 ORDER BY cn."Model" LIMIT 100;`
  - B2: inline keys: `SELECT DISTINCT ml."Model" FROM "cars_data" cd JOIN "car_names" cn ON cn."MakeId" = cd."Id" JOIN "model_list" ml ON ml."Model" = cn."Model" WHERE cd."Year" > 80 ORDER BY ml."Model" LIMIT 100;`
- `dev-0997` dog_kennels: Find the distinct breed type and size type combinations for dogs.
  - A: repair only: `SELECT DISTINCT "breed_code", "size_code" FROM "Dogs" ORDER BY "breed_code", "size_code" LIMIT 100;`
  - B2: inline keys: `SELECT DISTINCT b."breed_name", s."size_description" FROM "Dogs" d JOIN "Breeds" b ON d."breed_code" = b."breed_code" JOIN "Sizes" s ON d."size_code" = s."size_code" ORDER BY b."breed_name", s."size_description" LIMIT 10`
- `dev-0536` student_transcripts_tracking: What are the first, middle, and last names for everybody enrolled in a Bachelors program?
  - A: repair only: `SELECT DISTINCT s."first_name", s."middle_name", s."last_name" FROM "Students" s JOIN "Student_Enrolment" se ON se."student_id" = s."student_id" JOIN "Degree_Programs" dp ON dp."degree_program_id" = se."degree_program_id`
  - B2: inline keys: `SELECT s."first_name", s."middle_name", s."last_name" FROM "Students" s JOIN "Student_Enrolment" se ON se."student_id" = s."student_id" JOIN "Degree_Programs" dp ON dp."degree_program_id" = se."degree_program_id" WHERE d`
- `dev-0752` world_1: What are the regions that use English or Dutch?
  - A: repair only: `SELECT c."Region", COUNT(DISTINCT c."Code") AS countries, COUNT(DISTINCT cl."Language") AS languages, ROUND(AVG(cl."Percentage"), 2) AS avg_percentage FROM "country" c JOIN "countrylanguage" cl ON cl."CountryCode" = c."C`
  - B2: inline keys: `SELECT c."Region", cl."Language", COUNT(DISTINCT c."Code") AS countries, ROUND(SUM(cl."Percentage"), 1) AS total_percentage FROM "country" c JOIN "countrylanguage" cl ON cl."CountryCode" = c."Code" WHERE cl."Language" IN`
- `dev-0766` world_1: What is the total number of people living in the nations that do not use English?
  - A: repair only: `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - B2: inline keys: `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' );`
- `dev-0767` world_1: How many people live in countries that do not speak English?
  - A: repair only: `SELECT SUM("Population") AS "PopulationWithoutEnglish" FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - B2: inline keys: `SELECT SUM("Population") AS "TotalPopulation" FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' );`

