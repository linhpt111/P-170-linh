# A (chạy lại) vs C3+C4

- A (chạy lại): deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:10:41.842Z
- C3+C4: deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T18:30:38.443Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A (chạy lại) | C3+C4 | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 153/300 (51.0%)<br>95% CI 45.4–56.6% | 249/300 (83.0%)<br>95% CI 78.3–86.8% | +31.8 pts<br>(+26.2 to +37.4) | 4 / 100 | <0.001 |
| Gold query joins tables (90) | 38/90 (42.2%)<br>95% CI 32.5–52.5% | 61/90 (67.8%)<br>95% CI 57.6–76.5% | +25.0 pts<br>(+14.1 to +35.9) | 4 / 27 | <0.001 |
| Gold query on one table (210) | 115/210 (54.8%)<br>95% CI 48.0–61.3% | 188/210 (89.5%)<br>95% CI 84.6–93.0% | +34.4 pts<br>(+28.0 to +40.9) | 0 / 73 | <0.001 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A (chạy lại) | C3+C4 | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 240/300 (80.0%)<br>95% CI 75.1–84.1% | 251/300 (83.7%)<br>95% CI 79.1–87.4% | +3.6 pts<br>(-0.1 to +7.4) | 11 / 22 | 0.080 |
| Gold query joins tables (90) | 59/90 (65.6%)<br>95% CI 55.3–74.6% | 61/90 (67.8%)<br>95% CI 57.6–76.5% | +2.2 pts<br>(-6.6 to +10.9) | 7 / 9 | 0.804 |
| Gold query on one table (210) | 181/210 (86.2%)<br>95% CI 80.9–90.2% | 190/210 (90.5%)<br>95% CI 85.7–93.8% | +4.2 pts<br>(+0.4 to +8.1) | 4 / 13 | 0.049 |

| Measure | A (chạy lại) | C3+C4 |
|---|---|---|
| First query failed | 0 | 0 |
| – no query | 0 | 1 |
| Right after the repair round | 3 | 2 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4300 (≈1075) |
| Time per answer, median | 1.1 s | 1.1 s |

**Right in C3+C4, wrong in A (chạy lại)** (22)

- `dev-0142` car_1: What model has the most different versions?
  - A (chạy lại): `SELECT "Model", COUNT(*) AS versions FROM "car_names" GROUP BY "Model" ORDER BY versions DESC LIMIT 10;`
  - C3+C4: `SELECT "Model", COUNT(*) AS versions FROM "car_names" GROUP BY "Model" ORDER BY versions DESC LIMIT 1`
- `dev-0151` car_1: Which distinctive models are produced by maker with the full name General Motors or weighing more than 3500?
  - A (chạy lại): `WITH gm_models AS ( SELECT DISTINCT ml."Model" AS model FROM "model_list" ml JOIN "car_makers" cm ON ml."Maker" = cm."Id" WHERE cm."FullName" = 'General Motors' ), heavy_models AS ( SELECT DISTINCT cn."Model" AS model FR`
  - C3+C4: `SELECT DISTINCT ml."Model" FROM "model_list" AS ml JOIN "car_makers" AS cm ON ml."Maker" = cm."Id" LEFT JOIN "car_names" AS cn ON cn."Model" = ml."Model" LEFT JOIN "cars_data" AS cd ON cd."Id" = cn."MakeId" WHERE cm."Ful`
- `dev-0158` car_1: For a volvo model, how many cylinders does the version with least accelerate have?
  - A (chạy lại): `SELECT cn."Make", cn."Model", cd."Cylinders", cd."Accelerate", cd."Horsepower", cd."MPG" FROM "car_names" cn JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE LOWER(cn."Make") LIKE '%volvo%' ORDER BY cd."Accelerate" ASC`
  - C3+C4: `SELECT "Cylinders" FROM "cars_data" WHERE "Id" IN ( SELECT "MakeId" FROM "car_names" WHERE "Make" ILIKE '%volvo%' ) ORDER BY "Accelerate" ASC LIMIT 1`
- `dev-0402` course_teach: What are the names of the teachers and the courses they teach in ascending alphabetical order by the name of the teacher?
  - A (chạy lại): `SELECT t."Name" AS teacher_name, c."Course" AS course_name FROM "teacher" t JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" JOIN "course" c ON c."Course_ID" = ca."Course_ID" ORDER BY t."Name" ASC, c."Course"`
  - C3+C4: `SELECT "teacher"."Name", "course"."Course" FROM "teacher" JOIN "course_arrange" ON "teacher"."Teacher_ID" = "course_arrange"."Teacher_ID" JOIN "course" ON "course_arrange"."Course_ID" = "course"."Course_ID" ORDER BY "tea`
- `dev-0405` course_teach: Show names of teachers and the number of courses they teach.
  - A (chạy lại): `SELECT t."Name", COUNT(ca."Course_ID") AS "Course_Count" FROM "teacher" t LEFT JOIN "course_arrange" ca ON t."Teacher_ID" = ca."Teacher_ID" GROUP BY t."Name" ORDER BY "Course_Count" DESC LIMIT 100;`
  - C3+C4: `SELECT T2."Name", COUNT(*) FROM "course_arrange" AS T1 JOIN "teacher" AS T2 ON T1."Teacher_ID" = T2."Teacher_ID" GROUP BY T2."Name"`
- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A (chạy lại): `SELECT t."Template_ID", COUNT(d."Document_ID") AS "Document_Count" FROM "Templates" t LEFT JOIN "Documents" d ON d."Template_ID" = t."Template_ID" GROUP BY t."Template_ID" ORDER BY t."Template_ID" LIMIT 100;`
  - C3+C4: `SELECT "Template_ID", count(*) FROM "Documents" GROUP BY "Template_ID" ORDER BY "Template_ID"`
- `dev-0376` cre_Doc_Template_Mgt: Return the id of the document with the fewest paragraphs.
  - A (chạy lại): `SELECT "Document_ID", COUNT("Paragraph_ID") AS paragraph_count FROM "Documents" LEFT JOIN "Paragraphs" USING ("Document_ID") GROUP BY "Document_ID" ORDER BY paragraph_count ASC, "Document_ID" ASC LIMIT 1;`
  - C3+C4: `SELECT "Document_ID" FROM "Paragraphs" GROUP BY "Document_ID" ORDER BY count(*) ASC LIMIT 1`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A (chạy lại): `SELECT b."breed_name", COUNT(*) AS dog_count FROM "Dogs" d JOIN "Breeds" b ON d."breed_code" = b."breed_code" GROUP BY b."breed_name" ORDER BY dog_count DESC LIMIT 100;`
  - C3+C4: `SELECT t2."breed_name" FROM "Dogs" AS t1 JOIN "Breeds" AS t2 ON t1."breed_code" = t2."breed_code" GROUP BY t2."breed_name" ORDER BY count(*) DESC LIMIT 1`
- `dev-0996` dog_kennels: What are all the possible breed type and size type combinations?
  - A (chạy lại): `SELECT b."breed_name", s."size_description", COUNT(*) AS dog_count FROM "Dogs" d JOIN "Breeds" b ON d."breed_code" = b."breed_code" JOIN "Sizes" s ON d."size_code" = s."size_code" GROUP BY b."breed_name", s."size_descrip`
  - C3+C4: `SELECT DISTINCT "breed_code", "size_code" FROM "Dogs" ORDER BY "breed_code", "size_code"`
- `dev-0896` network_1: Show names of all high school students who do not have any friends.
  - A (chạy lại): `SELECT "name" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") AND "ID" NOT IN (SELECT "friend_id" FROM "Friend") LIMIT 100;`
  - C3+C4: `SELECT "name" FROM "Highschooler" EXCEPT SELECT h."name" FROM "Highschooler" AS h JOIN "Friend" AS f ON h."ID" = f."student_id"`
- `dev-0902` network_1: Count the number of likes for each student id.
  - A (chạy lại): `SELECT "liked_id" AS student_id, COUNT(*) AS like_count FROM "Likes" GROUP BY "liked_id" ORDER BY like_count DESC, student_id LIMIT 100;`
  - C3+C4: `SELECT "student_id", count(*) AS like_count FROM "Likes" GROUP BY "student_id" ORDER BY "student_id" LIMIT 100`
- `dev-0903` network_1: How many likes correspond to each student id?
  - A (chạy lại): `SELECT "liked_id" AS student_id, COUNT(*) AS like_count FROM "Likes" GROUP BY "liked_id" ORDER BY like_count DESC, student_id LIMIT 100;`
  - C3+C4: `SELECT "student_id", COUNT(*) FROM "Likes" GROUP BY "student_id"`
- `dev-0853` orchestra: What is the record company used by the greatest number of orchestras?
  - A (chạy lại): `SELECT "Record_Company", COUNT(*) AS orchestra_count FROM "orchestra" GROUP BY "Record_Company" ORDER BY orchestra_count DESC LIMIT 100;`
  - C3+C4: `SELECT "Record_Company" FROM "orchestra" GROUP BY "Record_Company" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0675` poker_player: What is the most common nationality of people?
  - A (chạy lại): `SELECT "Nationality", COUNT(*) AS "People_Count" FROM "people" GROUP BY "Nationality" ORDER BY "People_Count" DESC LIMIT 100;`
  - C3+C4: `SELECT "Nationality" FROM "people" GROUP BY "Nationality" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0645` tvshow: find the package option of the tv channel that do not have any cartoon directed by Ben Jones.
  - A (chạy lại): `SELECT "Package_Option" FROM "TV_Channel" WHERE "series_name" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' ) LIMIT 100;`
  - C3+C4: `SELECT "Package_Option" FROM "TV_Channel" WHERE "id" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' )`
- `dev-0698` voter_1: What is the area code in which the most voters voted?
  - A (chạy lại): `SELECT a."area_code", COUNT(*) AS vote_count FROM "VOTES" v JOIN "AREA_CODE_STATE" a ON v."state" = a."state" GROUP BY a."area_code" ORDER BY vote_count DESC LIMIT 100;`
  - C3+C4: `SELECT "area_code" FROM "VOTES" AS v JOIN "AREA_CODE_STATE" AS a ON v."state" = a."state" GROUP BY "area_code" ORDER BY count(*) DESC LIMIT 1`
- `dev-0756` world_1: Which language is the most popular on the Asian continent?
  - A (chạy lại): `SELECT cl."Language", COUNT(*) AS country_count, SUM(cl."Percentage") AS total_percentage, AVG(cl."Percentage") AS avg_percentage FROM "countrylanguage" cl JOIN "country" c ON c."Code" = cl."CountryCode" WHERE c."Contine`
  - C3+C4: `SELECT cl."Language" FROM "countrylanguage" AS cl JOIN "country" AS c ON c."Code" = cl."CountryCode" WHERE c."Continent" = 'Asia' GROUP BY cl."Language" ORDER BY SUM(cl."Percentage") DESC LIMIT 1`
- `dev-0760` world_1: Find the city with the largest population that uses English.
  - A (chạy lại): `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON co."Code" = c."CountryCode" WHERE EXISTS ( SELECT 1 FROM "countrylanguage" cl WHERE cl."CountryCode" = c."CountryCode" AND `
  - C3+C4: `SELECT "Name", "Population" FROM "city" WHERE "CountryCode" IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' ) ORDER BY "Population" DESC LIMIT 1`
- `dev-0815` world_1: Give the language that is spoken in the most countries.
  - A (chạy lại): `SELECT "Language", COUNT(DISTINCT "CountryCode") AS "CountryCount" FROM "countrylanguage" GROUP BY "Language" ORDER BY "CountryCount" DESC LIMIT 10;`
  - C3+C4: `SELECT "Language" FROM "countrylanguage" GROUP BY "Language" ORDER BY count(DISTINCT "CountryCode") DESC LIMIT 1`
- `dev-0461` wta_1: Find the year that has the most number of matches.
  - A (chạy lại): `SELECT "year", COUNT(*) AS match_count FROM "matches" GROUP BY "year" ORDER BY match_count DESC LIMIT 100;`
  - C3+C4: `SELECT "year" FROM "matches" GROUP BY "year" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0466` wta_1: What is the name of the winner with the most rank points who participated in the Australian Open tournament?
  - A (chạy lại): `SELECT "winner_name", MAX("winner_rank_points") AS max_winner_rank_points FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' GROUP BY "winner_name" ORDER BY max_winner_rank_points DESC LIMIT 100;`
  - C3+C4: `SELECT "winner_name" FROM "matches" WHERE "tourney_name" = 'Australian Open' ORDER BY "winner_rank_points" DESC LIMIT 1`
- `dev-0476` wta_1: What is the code of the country with the most players?
  - A (chạy lại): `SELECT "country_code", COUNT(*) AS player_count FROM "players" GROUP BY "country_code" ORDER BY player_count DESC LIMIT 10;`
  - C3+C4: `SELECT "country_code" FROM "players" GROUP BY "country_code" ORDER BY count(*) DESC LIMIT 1`

**Right in A (chạy lại), wrong in C3+C4** (11)

- `dev-0138` car_1: What is the average edispl for all volvos?
  - A (chạy lại): `SELECT AVG(CAST(d."Edispl" AS DOUBLE)) AS avg_edispl, COUNT(*) AS n_cars FROM "cars_data" d JOIN "car_names" c ON d."Id" = c."MakeId" WHERE c."Make" ILIKE 'volvo%';`
  - C3+C4: `SELECT avg("Edispl") AS avg_edispl FROM "cars_data" WHERE "Id" IN ( SELECT "Id" FROM "car_names" WHERE "Make" ILIKE '%volvo%' )`
- `dev-0999` dog_kennels: What are each professional's first name and description of the treatment they have performed?
  - A (chạy lại): `SELECT DISTINCT p."first_name", p."last_name", tt."treatment_type_description" FROM "Professionals" p JOIN "Treatments" t ON t."professional_id" = p."professional_id" JOIN "Treatment_Types" tt ON tt."treatment_type_code"`
  - C3+C4: `SELECT p."first_name", tt."treatment_type_description" FROM "Professionals" AS p JOIN "Treatments" AS t ON p."professional_id" = t."professional_id" JOIN "Treatment_Types" AS tt ON t."treatment_type_code" = tt."treatment`
- `dev-0182` flight_2: Which abbreviation corresponds to Jetblue Airways?
  - A (chạy lại): `SELECT "Airline", "Abbreviation", "Country" FROM "airlines" WHERE lower("Airline") LIKE '%jetblue%' LIMIT 100;`
  - C3+C4: `SELECT "Abbreviation" FROM "airlines" WHERE "Airline" = 'Jetblue Airways';`
- `dev-0866` network_1: Show all the grades of the high schoolers.
  - A (chạy lại): `SELECT "ID", "name", "grade" FROM "Highschooler" ORDER BY "grade", "name" LIMIT 100;`
  - C3+C4: `SELECT DISTINCT "grade" FROM "Highschooler" ORDER BY "grade"`
- `dev-0916` network_1: Find the minimum grade of students who have no friends.
  - A (chạy lại): `SELECT MIN("grade") AS "min_grade" FROM "Highschooler" h WHERE NOT EXISTS ( SELECT 1 FROM "Friend" f WHERE f."student_id" = h."ID" );`
  - C3+C4: `SELECT MIN("grade") AS "min_grade" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") AND "ID" NOT IN (SELECT "friend_id" FROM "Friend")`
- `dev-0651` poker_player: List the final tables made and the best finishes of poker players.
  - A (chạy lại): `SELECT "Poker_Player_ID", "Final_Table_Made", "Best_Finish" FROM "poker_player" ORDER BY "Final_Table_Made" DESC LIMIT 100;`
  - C3+C4: `no query`
- `dev-0536` student_transcripts_tracking: What are the first, middle, and last names for everybody enrolled in a Bachelors program?
  - A (chạy lại): `SELECT DISTINCT s."first_name", s."middle_name", s."last_name" FROM "Students" s JOIN "Student_Enrolment" se ON se."student_id" = s."student_id" JOIN "Degree_Programs" dp ON dp."degree_program_id" = se."degree_program_id`
  - C3+C4: `SELECT T3."first_name" , T3."middle_name" , T3."last_name" FROM "Student_Enrolment" AS T1 JOIN "Degree_Programs" AS T2 ON T1."degree_program_id" = T2."degree_program_id" JOIN "Students" AS T3 ON T1."student_id" = T3."stu`
- `dev-0626` tvshow: What is the episode for the TV series named "Sky Radio"?
  - A (chạy lại): `SELECT "TV_Channel"."series_name", "TV_series"."Episode" FROM "TV_series" JOIN "TV_Channel" ON "TV_series"."Channel" = "TV_Channel"."id" WHERE "TV_Channel"."series_name" = 'Sky Radio' LIMIT 100;`
  - C3+C4: `SELECT "Episode" FROM "TV_series" WHERE "Channel" = 'Sky Radio' OR "Episode" = 'Sky Radio'`
- `dev-0766` world_1: What is the total number of people living in the nations that do not use English?
  - A (chạy lại): `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - C3+C4: `SELECT sum("Population") FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' )`
- `dev-0767` world_1: How many people live in countries that do not speak English?
  - A (chạy lại): `SELECT SUM("Population") AS "PopulationWithoutEnglish" FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - C3+C4: `SELECT SUM("Population") AS "TotalPopulation" FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' )`
- `dev-0820` world_1: What are the codes of countries where Spanish is spoken by the largest percentage of people?
  - A (chạy lại): `SELECT "CountryCode", "Language", "IsOfficial", "Percentage" FROM "countrylanguage" WHERE "Language" = 'Spanish' ORDER BY "Percentage" DESC LIMIT 100;`
  - C3+C4: `SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'Spanish' ORDER BY "Percentage" DESC LIMIT 100`

