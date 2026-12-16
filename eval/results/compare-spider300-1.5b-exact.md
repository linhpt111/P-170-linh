# A vs C4 (đúng cột)

- A: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- C4 (đúng cột): ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T20:38:49.358Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | C4 (đúng cột) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 180/300 (60.0%)<br>95% CI 54.4–65.4% | +0.0 pts<br>(-3.0 to +3.0) | 10 / 10 | 1.000 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 32/90 (35.6%)<br>95% CI 26.4–45.9% | +3.3 pts<br>(-4.1 to +10.6) | 4 / 7 | 0.549 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 148/210 (70.5%)<br>95% CI 64.0–76.2% | -1.4 pts<br>(-4.3 to +1.5) | 6 / 3 | 0.508 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | C4 (đúng cột) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 182/300 (60.7%)<br>95% CI 55.0–66.0% | +0.3 pts<br>(-2.7 to +3.4) | 10 / 11 | 1.000 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 33/90 (36.7%)<br>95% CI 27.4–47.0% | +3.3 pts<br>(-4.1 to +10.6) | 4 / 7 | 0.549 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 149/210 (71.0%)<br>95% CI 64.5–76.7% | -0.9 pts<br>(-4.0 to +2.1) | 6 / 4 | 0.754 |

| Measure | A | C4 (đúng cột) |
|---|---|---|
| First query failed | 63 | 59 |
| – ambiguous column | 1 | 0 |
| – column or table not where the query looks | 56 | 54 |
| – no query | 2 | 1 |
| – other error | 6 | 5 |
| Right after the repair round | 8 | 12 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3623 (≈906) |
| Time per answer, median | 2.6 s | 1.6 s |

**Right in C4 (đúng cột), wrong in A** (11)

- `dev-0032` concert_singer: What are the names of all stadiums that did not have a concert in 2014?
  - A: `SELECT T1.Name FROM stadium AS T1 LEFT JOIN concert AS T2 ON T1.Stadium_ID = T2.Stadium_ID WHERE T2.Year != '2014'`
  - C4 (đúng cột): `SELECT Name FROM stadium WHERE Stadium_ID NOT IN (SELECT CAST(Stadium_ID AS BIGINT) FROM concert WHERE YEAR = '2014')`
- `dev-0947` dog_kennels: What are the date and the operating professional's first name of each treatment?
  - A: `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Owners AS T2 ON T1.owner_id = T2.owner_id`
  - C4 (đúng cột): `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0967` dog_kennels: Count the number of dogs that went through a treatment.
  - A: `SELECT COUNT(*) FROM Treatments`
  - C4 (đúng cột): `SELECT COUNT(DISTINCT dog_id) FROM Treatments`
- `dev-1018` singer: Show titles of songs and names of singers.
  - A: `SELECT Title, Name FROM singer`
  - C4 (đúng cột): `SELECT Title, singer.Name FROM song JOIN singer ON song.Singer_ID = singer.Singer_ID`
- `dev-1019` singer: What are the song titles and singer names?
  - A: `SELECT Title, Name FROM singer`
  - C4 (đúng cột): `SELECT Title, singer.Name FROM song JOIN singer ON song.Singer_ID = singer.Singer_ID`
- `dev-0523` student_transcripts_tracking: What are the names and descriptions of all the sections?
  - A: `SELECT T2.course_name, T2.course_description FROM Sections AS T1 INNER JOIN Courses AS T2 ON T1.course_id = T2.course_id;`
  - C4 (đúng cột): `SELECT s.section_name, c.course_name, s.section_description FROM sections s JOIN courses c ON s.course_id = c.course_id;`
- `dev-0584` student_transcripts_tracking: What are the first names of the students who live in Haiti permanently or have the cell phone number 09700166582 ?
  - A: `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE country = 'Haiti') OR cell_mobile_number = '09700166582'`
  - C4 (đúng cột): `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE city = 'Haiti') OR cell_mobile_number = '09700166582'`
- `dev-0639` tvshow: find the pixel aspect ratio and nation of the tv channels that do not use English.
  - A: `SELECT "Pixel_aspect_ratio_PAR", "Country" FROM "TV_Channel" WHERE "Language" != "English"`
  - C4 (đúng cột): `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0640` tvshow: What is the pixel aspect ratio and country of origin for all TV channels that do not use English?
  - A: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != "English"`
  - C4 (đúng cột): `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0700` voter_1: List the area codes in which voters voted both for the contestant 'Tabatha Gehling' and the contestant 'Kelly Clauss'.
  - A: `SELECT DISTINCT T1.area_code FROM VOTES AS T1 JOIN CONTESTANTS AS T2 ON T1.contestant_number = T2.contestant_number WHERE T2.contestant_name IN ('Tabatha Gehling', 'Kelly Clauss')`
  - C4 (đúng cột): `SELECT DISTINCT area_code FROM AREA_CODE_STATE WHERE state IN ( SELECT state FROM VOTES WHERE contestant_number IN (SELECT contestant_number FROM CONTESTANTS WHERE contestant_name = 'Tabatha Gehling') INTERSECT SELECT st`
- `dev-0451` wta_1: What are the country code and first name of the players who won in both tourney WTA Championships and Australian Open?
  - A: `SELECT T1.country_code, T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY T1.player_id, T2.tourney_name HAVING C`
  - C4 (đúng cột): `SELECT T1.country_code, T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY T1.player_id, T1.country_code, T1.firs`

**Right in A, wrong in C4 (đúng cột)** (10)

- `dev-0147` car_1: How many car models were produced by the maker with full name American Motor Company?
  - A: `SELECT COUNT(ModelId) FROM model_list WHERE Maker = (SELECT Id FROM car_makers WHERE FullName = 'American Motor Company')`
  - C4 (đúng cột): `SELECT COUNT(Model) FROM car_names WHERE Model = (SELECT Id FROM car_makers WHERE FullName = 'American Motor Company')`
- `dev-0324` cre_Doc_Template_Mgt: Return the ids of templates that have the code PP or PPT.
  - A: `SELECT Template_ID FROM Templates WHERE Template_Type_Code IN ('PP', 'PPT')`
  - C4 (đúng cột): `SELECT T1.Template_ID FROM Ref_Template_Types AS T1 INNER JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T1.Template_Type_Code IN ('PP', 'PPT')`
- `dev-0325` cre_Doc_Template_Mgt: How many templates have template type code CV?
  - A: `SELECT COUNT(*) FROM Templates WHERE Template_Type_Code = 'CV'`
  - C4 (đúng cột): `SELECT COUNT(*) FROM Ref_Template_Types WHERE Template_Type_Code = 'CV'`
- `dev-0918` dog_kennels: Which states have both owners and professionals living there?
  - A: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.state = T2.state`
  - C4 (đúng cột): `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.owner_id = T2.professional_id`
- `dev-0266` employee_hire_evaluation: Find the cities that have more than one employee under age 30.
  - A: `SELECT city FROM employee WHERE age < 30 GROUP BY city HAVING COUNT(*) > 1`
  - C4 (đúng cột): `SELECT city FROM employee WHERE age > 30 GROUP BY city HAVING COUNT(*) > 1`
- `dev-0279` employee_hire_evaluation: Find the name of the employee who got the highest one time bonus.
  - A: `SELECT Name FROM employee WHERE Employee_ID = (SELECT Employee_ID FROM evaluation ORDER BY Bonus DESC LIMIT 1)`
  - C4 (đúng cột): `SELECT e.Name FROM employee e JOIN hiring h ON e.Employee_ID = h.Employee_ID JOIN evaluation ev ON e.Employee_ID = ev.Employee_ID ORDER BY ev.Bonus DESC LIMIT 1`
- `dev-0214` flight_2: Give the number of Jetblue Airways flights.
  - A: `SELECT COUNT(*) FROM flights WHERE Airline = 1`
  - C4 (đúng cột): `SELECT COUNT(*) FROM flights WHERE Airline = (SELECT uid FROM airlines WHERE Airline = 'Jetblue Airways');`
- `dev-0069` pets_1: Find the id and weight of all pets whose age is older than 1.
  - A: `SELECT petid, weight FROM pets WHERE pet_age > 1`
  - C4 (đúng cột): `SELECT S.StuID, P.weight FROM Pets P JOIN Has_Pet HP ON P.PetID = HP.PetID JOIN Student S ON HP.StuID = S.StuID WHERE P.pet_age > 1`
- `dev-0583` student_transcripts_tracking: Find the first name of the students who permanently live in the country Haiti or have the cell phone number 09700166582 .
  - A: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582' LIMIT 100;`
  - C4 (đúng cột): `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE country = 'Haiti') OR cell_mobile_number = '09700166582'`
- `dev-0438` wta_1: What is the average rank for winners in all matches?
  - A: `SELECT AVG(winner_rank) AS average_rank FROM matches`
  - C4 (đúng cột): `SELECT AVG(ranking_points) AS average_rank FROM rankings WHERE CAST(winner_id AS BIGINT) IN (SELECT winner_id FROM matches);`

