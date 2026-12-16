# A: joins in repair only vs B: joins in first prompt

- A: joins in repair only: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- B: joins in first prompt: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:29:55.060Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A: joins in repair only | B: joins in first prompt | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 178/300 (59.3%)<br>95% CI 53.7–64.7% | -0.7 pts<br>(-4.9 to +3.6) | 22 / 20 | 0.878 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 37/90 (41.1%)<br>95% CI 31.5–51.4% | +8.7 pts<br>(-0.4 to +17.8) | 5 / 13 | 0.096 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 141/210 (67.1%)<br>95% CI 60.5–73.1% | -4.7 pts<br>(-9.3 to -0.1) | 17 / 7 | 0.064 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A: joins in repair only | B: joins in first prompt | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 180/300 (60.0%)<br>95% CI 54.4–65.4% | -0.3 pts<br>(-4.6 to +4.0) | 22 / 21 | 1.000 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 38/90 (42.2%)<br>95% CI 32.5–52.5% | +8.7 pts<br>(-0.4 to +17.8) | 5 / 13 | 0.096 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 142/210 (67.6%)<br>95% CI 61.0–73.6% | -4.2 pts<br>(-8.9 to +0.4) | 17 / 8 | 0.108 |

| Measure | A: joins in repair only | B: joins in first prompt |
|---|---|---|
| First query failed | 63 | 65 |
| – ambiguous column | 1 | 0 |
| – column or table not where the query looks | 56 | 60 |
| – no query | 2 | 2 |
| – other error | 6 | 5 |
| Right after the repair round | 8 | 9 |
| Joins in the first prompt, median | 0 | 2 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3820 (≈955) |
| Time per answer, median | 2.6 s | 2.9 s |

**Right in B: joins in first prompt, wrong in A: joins in repair only** (21)

- `dev-0042` concert_singer: What are the names and locations of the stadiums that had concerts that occurred in both 2014 and 2015?
  - A: joins in repair only: `SELECT T1.Name, T1.Location FROM stadium AS T1 JOIN concert AS T2 ON T1.Stadium_ID = T2.Stadium_ID WHERE T2.Year IN ('2014', '2015')`
  - B: joins in first prompt: `SELECT "stadium"."Name", "stadium"."Location" FROM "stadium" JOIN "concert" ON "stadium"."Stadium_ID" = "concert"."Stadium_ID" WHERE "concert"."Year" IN ('2014', '2015') GROUP BY "stadium"."Name", "stadium"."Location" HA`
- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A: joins in repair only: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code GROUP BY T1.Template_ID;`
  - B: joins in first prompt: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Templates AS T1 JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID GROUP BY T1.Template_ID;`
- `dev-0343` cre_Doc_Template_Mgt: Which template type code is used by most number of documents?
  - A: joins in repair only: `SELECT Template_Type_Code FROM Templates GROUP BY Template_Type_Code ORDER BY COUNT(*) DESC LIMIT 1`
  - B: joins in first prompt: `SELECT T1.Template_Type_Code FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code JOIN Documents AS T3 ON T2.Template_ID = T3.Template_ID GROUP BY T1.Template_Type_Code ORDE`
- `dev-0355` cre_Doc_Template_Mgt: What are the template ids with template type description "Presentation".
  - A: joins in repair only: `SELECT T1.Template_ID FROM Ref_Template_Types AS T1 INNER JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T1.Template_Type_Description = 'Presentation'`
  - B: joins in first prompt: `SELECT T1.Template_ID FROM Templates AS T1 INNER JOIN Ref_Template_Types AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T2.Template_Type_Description = 'Presentation'`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A: joins in repair only: `SELECT breed_name FROM Breeds ORDER BY COUNT(*) DESC LIMIT 1`
  - B: joins in first prompt: `SELECT T2.breed_name FROM Dogs AS T1 JOIN Breeds AS T2 ON T1.breed_code = T2.breed_code GROUP BY T2.breed_name ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0947` dog_kennels: What are the date and the operating professional's first name of each treatment?
  - A: joins in repair only: `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Owners AS T2 ON T1.owner_id = T2.owner_id`
  - B: joins in first prompt: `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0967` dog_kennels: Count the number of dogs that went through a treatment.
  - A: joins in repair only: `SELECT COUNT(*) FROM Treatments`
  - B: joins in first prompt: `SELECT COUNT(DISTINCT dog_id) FROM Treatments`
- `dev-0979` dog_kennels: Tell me the number of dogs that have not received any treatment .
  - A: joins in repair only: `SELECT COUNT(*) FROM Dogs WHERE treatment_id IS NULL`
  - B: joins in first prompt: `SELECT COUNT(DISTINCT dog_id) FROM Dogs WHERE dog_id NOT IN (SELECT dog_id FROM Treatments)`
- `dev-0265` employee_hire_evaluation: Which cities do more than one employee under age 30 come from?
  - A: joins in repair only: `SELECT City FROM employee WHERE Age > 30 GROUP BY City HAVING COUNT(*) > 1`
  - B: joins in first prompt: `SELECT "City" FROM "employee" WHERE "Age" < 30 GROUP BY "City" HAVING COUNT(*) > 1;`
- `dev-0048` pets_1: How much does the youngest dog weigh?
  - A: joins in repair only: `SELECT p.pet_weight FROM Pets p JOIN Has_Pet hp ON p.PetID = hp.PetID WHERE hp.pet_age = (SELECT MIN(pet_age) FROM Pets)`
  - B: joins in first prompt: `SELECT AVG(weight) AS avg_weight FROM Pets WHERE pet_age = (SELECT MIN(pet_age) FROM Pets);`
- `dev-0049` pets_1: Find the maximum weight for each type of pet. List the maximum weight and pet type.
  - A: joins in repair only: `SELECT p.pet_type, MAX(p.weight) AS max_weight FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type ORDER BY max_weight DESC LIMIT 100`
  - B: joins in first prompt: `SELECT p.PetType, MAX(p.weight) AS max_weight FROM Pets p GROUP BY p.PetType ORDER BY max_weight DESC LIMIT 100;`
- `dev-0052` pets_1: How many pets are owned by students that have an age greater than 20?
  - A: joins in repair only: `SELECT COUNT(*) AS num_pets FROM Student WHERE Age > 20`
  - B: joins in first prompt: `SELECT COUNT(PetID) AS Total_Pets FROM Has_Pet JOIN Student ON Has_Pet.StuID = Student.StuID WHERE Student.Age > 20;`
- `dev-0078` pets_1: What is the id of the pet owned by the student whose last name is 'Smith'?
  - A: joins in repair only: `SELECT T1.PetID FROM Student AS T1 INNER JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID INNER JOIN Pets AS T3 ON T2.PetID = T3.PetID WHERE T1.LName = 'Smith'`
  - B: joins in first prompt: `SELECT T1.PetID FROM Has_Pet AS T1 INNER JOIN Student AS T2 ON T1.StuID = T2.StuID WHERE T2.LName = 'Smith'`
- `dev-0662` poker_player: Give the names of poker players who have earnings above 300000.
  - A: joins in repair only: `SELECT T1.Name FROM poker_player AS T1 INNER JOIN people AS T2 ON T1.People_ID = T2.People_ID WHERE T1.Earnings > 300000`
  - B: joins in first prompt: `SELECT T2.Name FROM poker_player AS T1 INNER JOIN people AS T2 ON T1.People_ID = T2.People_ID WHERE T1.Earnings > 300000`
- `dev-1018` singer: Show titles of songs and names of singers.
  - A: joins in repair only: `SELECT Title, Name FROM singer`
  - B: joins in first prompt: `SELECT T1.Title, T2.Name FROM song AS T1 JOIN singer AS T2 ON T1.Singer_ID = T2.Singer_ID;`
- `dev-1019` singer: What are the song titles and singer names?
  - A: joins in repair only: `SELECT Title, Name FROM singer`
  - B: joins in first prompt: `SELECT "Title", "Name" FROM "song" JOIN "singer" ON "song"."Singer_ID" = "singer"."Singer_ID"`
- `dev-0584` student_transcripts_tracking: What are the first names of the students who live in Haiti permanently or have the cell phone number 09700166582 ?
  - A: joins in repair only: `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE country = 'Haiti') OR cell_mobile_number = '09700166582'`
  - B: joins in first prompt: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582'`
- `dev-0624` tvshow: What is the name of the series that has the episode "A Love of a Lifetime"?
  - A: joins in repair only: `SELECT T1.series_name FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.Episode = 'A Love of a Lifetime'`
  - B: joins in first prompt: `SELECT T2.series_name FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.channel = T2.id WHERE T1.episode = 'A Love of a Lifetime';`
- `dev-0724` world_1: What is the average life expectancy in African countries that are republics?
  - A: joins in repair only: `SELECT AVG(LifeExpectancy) AS AverageLifeExpectancy FROM country WHERE Region = 'Africa' AND GovernmentForm = 'Republic';`
  - B: joins in first prompt: `SELECT AVG(LifeExpectancy) AS AverageLifeExpectancy FROM country WHERE Continent = 'Africa' AND GovernmentForm = 'Republic'`
- `dev-0815` world_1: Give the language that is spoken in the most countries.
  - A: joins in repair only: `no query`
  - B: joins in first prompt: `WITH language_counts AS ( SELECT T2.Language, COUNT(T1.Code) AS CountryCount FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode GROUP BY T2.Language ) SELECT Language, CountryCount FROM language_co`
- `dev-0451` wta_1: What are the country code and first name of the players who won in both tourney WTA Championships and Australian Open?
  - A: joins in repair only: `SELECT T1.country_code, T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY T1.player_id, T2.tourney_name HAVING C`
  - B: joins in first prompt: `SELECT T1.country_code, T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY T1.player_id, T1.country_code, T1.firs`

**Right in A: joins in repair only, wrong in B: joins in first prompt** (22)

- `dev-0409` course_teach: List the names of teachers who have not been arranged to teach courses.
  - A: joins in repair only: `SELECT Name FROM teacher WHERE Teacher_ID NOT IN (SELECT Teacher_ID FROM course_arrange)`
  - B: joins in first prompt: `SELECT T2.Name FROM teacher AS T1 LEFT JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID WHERE T2.Teacher_ID IS NULL`
- `dev-0918` dog_kennels: Which states have both owners and professionals living there?
  - A: joins in repair only: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.state = T2.state`
  - B: joins in first prompt: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.owner_id = T2.owner_id`
- `dev-0962` dog_kennels: List the emails of the professionals who live in the state of Hawaii or the state of Wisconsin.
  - A: joins in repair only: `SELECT DISTINCT email_address FROM Professionals WHERE state = 'Hawaii' OR state = 'Wisconsin'`
  - B: joins in first prompt: `SELECT DISTINCT T1.email_address FROM Professionals AS T1 JOIN Owners AS T2 ON T1.owner_id = T2.owner_id WHERE T2.state = 'Hawaii' OR T2.state = 'Wisconsin'`
- `dev-0279` employee_hire_evaluation: Find the name of the employee who got the highest one time bonus.
  - A: joins in repair only: `SELECT Name FROM employee WHERE Employee_ID = (SELECT Employee_ID FROM evaluation ORDER BY Bonus DESC LIMIT 1)`
  - B: joins in first prompt: `SELECT "employee"."Name" FROM "employee" JOIN "hiring" ON "employee"."Employee_ID" = "hiring"."Employee_ID" JOIN "evaluation" ON "hiring"."Employee_ID" = "evaluation"."Employee_ID" WHERE "evaluation"."Year_awarded" = (SE`
- `dev-0292` employee_hire_evaluation: What is all the information about hiring?
  - A: joins in repair only: `SELECT * FROM hiring;`
  - B: joins in first prompt: `no query`
- `dev-0214` flight_2: Give the number of Jetblue Airways flights.
  - A: joins in repair only: `SELECT COUNT(*) FROM flights WHERE Airline = 1`
  - B: joins in first prompt: `SELECT COUNT(*) FROM flights WHERE Airline = (SELECT uid FROM airlines WHERE Airline = 'Jetblue Airways')`
- `dev-0423` museum_visit: Find the name and age of the visitor who bought the most tickets at once.
  - A: joins in repair only: `SELECT T2.Name, T2.Age FROM visit AS T1 JOIN visitor AS T2 ON T1.visitor_ID = T2.ID GROUP BY T2.Name, T2.Age ORDER BY SUM(T1.Num_of_Ticket) DESC LIMIT 1;`
  - B: joins in first prompt: `SELECT v.Name, v.Age FROM visit v JOIN visitor v2 ON TRY_CAST(v.visitor_ID AS BIGINT) = v2.ID GROUP BY v.Name, v.Age ORDER BY SUM(v.Num_of_Ticket) DESC LIMIT 1`
- `dev-0853` orchestra: What is the record company used by the greatest number of orchestras?
  - A: joins in repair only: `SELECT Record_Company FROM orchestra GROUP BY Record_Company ORDER BY COUNT(*) DESC LIMIT 1`
  - B: joins in first prompt: `SELECT T2.Record_Company FROM orchestra AS T1 JOIN performance AS T2 ON T1.Orchestra_ID = T2.Orchestra_ID GROUP BY T2.Record_Company ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0047` pets_1: Find the weight of the youngest dog.
  - A: joins in repair only: `SELECT weight FROM Pets ORDER BY pet_age ASC LIMIT 1`
  - B: joins in first prompt: `SELECT T1.weight FROM Pets AS T1 INNER JOIN Has_Pet AS T2 ON T1.PetID = T2.PetID WHERE T2.StuID = (SELECT StuID FROM Student ORDER BY Age ASC LIMIT 1)`
- `dev-1028` singer: Show the citizenship shared by singers with birth year before 1945 and after 1955.
  - A: joins in repair only: `SELECT Citizenship FROM singer WHERE Birth_Year BETWEEN 1945 AND 1955 GROUP BY Citizenship HAVING COUNT(*) > 1;`
  - B: joins in first prompt: `SELECT DISTINCT T1.Citizenship FROM singer AS T1 JOIN song AS T2 ON T1.Singer_ID = T2.Singer_ID WHERE T1.Birth_Year BETWEEN 1945 AND 1955;`
- `dev-1029` singer: What are the citizenships that are shared by singers with a birth year before 1945 and after 1955?
  - A: joins in repair only: `SELECT Citizenship FROM singer WHERE Birth_Year BETWEEN 1945 AND 1955 GROUP BY Citizenship HAVING COUNT(*) > 1;`
  - B: joins in first prompt: `SELECT DISTINCT T1.Citizenship FROM singer AS T1 JOIN song AS T2 ON T1.Singer_ID = T2.Singer_ID WHERE T1.Birth_Year BETWEEN 1945 AND 1955`
- `dev-0602` tvshow: What are the Package Options of the TV Channels whose series names are Sky Radio?
  - A: joins in repair only: `SELECT Package_Option FROM TV_Channel WHERE series_name = 'Sky Radio'`
  - B: joins in first prompt: `SELECT T1.Package_Option FROM TV_Channel AS T1 JOIN TV_series AS T2 ON T1.id = T2.Channel WHERE T2.Episode = 'Sky Radio'`
- `dev-0619` tvshow: What is the air date of TV series with Episode "A Love of a Lifetime"?
  - A: joins in repair only: `SELECT Air_Date FROM TV_series WHERE Episode = 'A Love of a Lifetime'`
  - B: joins in first prompt: `SELECT T2.Air_Date FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.Episode = 'A Love of a Lifetime'`
- `dev-0622` tvshow: What is the weekly rank for the episode "A Love of a Lifetime"?
  - A: joins in repair only: `SELECT Weekly_Rank FROM TV_series WHERE Episode = 'A Love of a Lifetime';`
  - B: joins in first prompt: `SELECT T2.Weekly_Rank FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.Episode = 'A Love of a Lifetime';`
- `dev-0634` tvshow: What are the countries that have cartoons on TV that were written by Todd Casey?
  - A: joins in repair only: `SELECT DISTINCT T1.Country FROM TV_Channel AS T1 INNER JOIN Cartoon AS T2 ON T1.id = T2.Channel WHERE T2.Written_by = 'Todd Casey'`
  - B: joins in first prompt: `SELECT DISTINCT T1.Country FROM Cartoon AS T1 JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.Written_by = 'Todd Casey'`
- `dev-0692` voter_1: What are the names of the contestants whose names are not 'Jessie Alloway'
  - A: joins in repair only: `SELECT contestant_name FROM CONTESTANTS WHERE contestant_name != 'Jessie Alloway'`
  - B: joins in first prompt: `SELECT DISTINCT T1.contestant_name FROM CONTESTANTS AS T1 INNER JOIN VOTES AS T2 ON T1.contestant_number = T2.contestant_number WHERE T1.contestant_name != 'Jessie Alloway'`
- `dev-0706` world_1: What is the total surface area of the countries in the Caribbean region?
  - A: joins in repair only: `SELECT SUM(SurfaceArea) AS TotalSurfaceArea FROM country WHERE Region = 'Caribbean';`
  - B: joins in first prompt: `SELECT SUM(T1.SurfaceArea) AS TotalSurfaceArea FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English'`
- `dev-0709` world_1: What is the continent name which Anguilla belongs to?
  - A: joins in repair only: `SELECT Continent FROM country WHERE Name = 'Anguilla'`
  - B: joins in first prompt: `SELECT T2.Continent FROM city AS T1 INNER JOIN country AS T2 ON T1.CountryCode = T2.Code WHERE T1.Name = 'Anguilla';`
- `dev-0721` world_1: Give the name of the country in Asia with the lowest life expectancy.
  - A: joins in repair only: `SELECT Name FROM country WHERE Continent = 'Asia' ORDER BY LifeExpectancy ASC LIMIT 1`
  - B: joins in first prompt: `SELECT T1.Name FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Continent = 'Asia' ORDER BY T2.Percentage ASC LIMIT 1`
- `dev-0752` world_1: What are the regions that use English or Dutch?
  - A: joins in repair only: `SELECT DISTINCT T1.Region FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language IN ('English', 'Dutch')`
  - B: joins in first prompt: `SELECT T1.Region FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language IN ('English', 'Dutch')`
- `dev-0763` world_1: What are the name, population, and life expectancy of the largest Asian country by land?
  - A: joins in repair only: `SELECT Name, Population, LifeExpectancy FROM country WHERE Continent = 'Asia' ORDER BY Population DESC LIMIT 1`
  - B: joins in first prompt: `SELECT T1.Name, T1.Population, T1.LifeExpectancy FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'Chinese' ORDER BY T1.SurfaceArea DESC LIMIT 1`
- `dev-0438` wta_1: What is the average rank for winners in all matches?
  - A: joins in repair only: `SELECT AVG(winner_rank) AS average_rank FROM matches`
  - B: joins in first prompt: `SELECT AVG(ranking_points) AS average_rank FROM rankings WHERE player_id IN ( SELECT winner_id FROM matches WHERE CAST(winner_id AS BIGINT) IN ( SELECT CAST(player_id AS BIGINT) FROM players ) )`

