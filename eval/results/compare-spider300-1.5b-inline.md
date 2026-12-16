# A: repair only vs B2: inline keys

- A: repair only: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- B2: inline keys: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T15:21:11.078Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A: repair only | B2: inline keys | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 174/300 (58.0%)<br>95% CI 52.3–63.4% | -2.0 pts<br>(-5.7 to +1.7) | 19 / 13 | 0.377 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 30/90 (33.3%)<br>95% CI 24.5–43.6% | +1.1 pts<br>(-6.3 to +8.5) | 5 / 6 | 1.000 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 144/210 (68.6%)<br>95% CI 62.0–74.5% | -3.3 pts<br>(-7.6 to +1.0) | 14 / 7 | 0.189 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A: repair only | B2: inline keys | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 175/300 (58.3%)<br>95% CI 52.7–63.8% | -2.0 pts<br>(-5.7 to +1.7) | 19 / 13 | 0.377 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 31/90 (34.4%)<br>95% CI 25.4–44.7% | +1.1 pts<br>(-6.3 to +8.5) | 5 / 6 | 1.000 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 144/210 (68.6%)<br>95% CI 62.0–74.5% | -3.3 pts<br>(-7.6 to +1.0) | 14 / 7 | 0.189 |

| Measure | A: repair only | B2: inline keys |
|---|---|---|
| First query failed | 63 | 57 |
| – ambiguous column | 1 | 1 |
| – column or table not where the query looks | 56 | 53 |
| – no query | 2 | 3 |
| – other error | 6 | 3 |
| Right after the repair round | 8 | 7 |
| Joins in the first prompt, median | 0 | 2 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3723 (≈931) |
| Time per answer, median | 2.6 s | 3.1 s |

**Right in B2: inline keys, wrong in A: repair only** (13)

- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A: repair only: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code GROUP BY T1.Template_ID;`
  - B2: inline keys: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Templates AS T1 JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID GROUP BY T1.Template_ID;`
- `dev-0343` cre_Doc_Template_Mgt: Which template type code is used by most number of documents?
  - A: repair only: `SELECT Template_Type_Code FROM Templates GROUP BY Template_Type_Code ORDER BY COUNT(*) DESC LIMIT 1`
  - B2: inline keys: `SELECT T1.Template_Type_Code FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code JOIN Documents AS T3 ON T2.Template_ID = T3.Template_ID GROUP BY T1.Template_Type_Code ORDE`
- `dev-0355` cre_Doc_Template_Mgt: What are the template ids with template type description "Presentation".
  - A: repair only: `SELECT T1.Template_ID FROM Ref_Template_Types AS T1 INNER JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T1.Template_Type_Description = 'Presentation'`
  - B2: inline keys: `SELECT T1.Template_ID FROM Templates AS T1 INNER JOIN Ref_Template_Types AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T2.Template_Type_Description = 'Presentation'`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A: repair only: `SELECT breed_name FROM Breeds ORDER BY COUNT(*) DESC LIMIT 1`
  - B2: inline keys: `SELECT T2.breed_name FROM Dogs AS T1 JOIN Breeds AS T2 ON T1.breed_code = T2.breed_code GROUP BY T2.breed_name ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0967` dog_kennels: Count the number of dogs that went through a treatment.
  - A: repair only: `SELECT COUNT(*) FROM Treatments`
  - B2: inline keys: `SELECT COUNT(DISTINCT dog_id) FROM Treatments`
- `dev-0979` dog_kennels: Tell me the number of dogs that have not received any treatment .
  - A: repair only: `SELECT COUNT(*) FROM Dogs WHERE treatment_id IS NULL`
  - B2: inline keys: `SELECT COUNT(DISTINCT dog_id) FROM Dogs WHERE dog_id NOT IN (SELECT dog_id FROM Treatments)`
- `dev-0048` pets_1: How much does the youngest dog weigh?
  - A: repair only: `SELECT p.pet_weight FROM Pets p JOIN Has_Pet hp ON p.PetID = hp.PetID WHERE hp.pet_age = (SELECT MIN(pet_age) FROM Pets)`
  - B2: inline keys: `SELECT AVG(weight) FROM Pets WHERE pet_age = (SELECT MIN(pet_age) FROM Pets)`
- `dev-0078` pets_1: What is the id of the pet owned by the student whose last name is 'Smith'?
  - A: repair only: `SELECT T1.PetID FROM Student AS T1 INNER JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID INNER JOIN Pets AS T3 ON T2.PetID = T3.PetID WHERE T1.LName = 'Smith'`
  - B2: inline keys: `SELECT T1.PetID FROM Has_Pet AS T1 INNER JOIN Student AS T2 ON T1.StuID = T2.StuID WHERE T2.LName = 'Smith'`
- `dev-1018` singer: Show titles of songs and names of singers.
  - A: repair only: `SELECT Title, Name FROM singer`
  - B2: inline keys: `SELECT T1.Title, T2.Name FROM song AS T1 JOIN singer AS T2 ON T1.Singer_ID = T2.Singer_ID;`
- `dev-0517` student_transcripts_tracking: How many departments offer any degree?
  - A: repair only: `SELECT COUNT(DISTINCT department_id) FROM departments`
  - B2: inline keys: `SELECT COUNT(DISTINCT department_id) FROM Degree_Programs`
- `dev-0624` tvshow: What is the name of the series that has the episode "A Love of a Lifetime"?
  - A: repair only: `SELECT T1.series_name FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.Episode = 'A Love of a Lifetime'`
  - B2: inline keys: `SELECT T2.series_name FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.channel = T2.id WHERE T1.episode = 'A Love of a Lifetime';`
- `dev-0640` tvshow: What is the pixel aspect ratio and country of origin for all TV channels that do not use English?
  - A: repair only: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != "English"`
  - B2: inline keys: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0724` world_1: What is the average life expectancy in African countries that are republics?
  - A: repair only: `SELECT AVG(LifeExpectancy) AS AverageLifeExpectancy FROM country WHERE Region = 'Africa' AND GovernmentForm = 'Republic';`
  - B2: inline keys: `SELECT AVG(LifeExpectancy) AS AverageLifeExpectancy FROM country WHERE Continent = 'Africa' AND GovernmentForm = 'Republic';`

**Right in A: repair only, wrong in B2: inline keys** (19)

- `dev-0407` course_teach: Show names of teachers that teach at least two courses.
  - A: repair only: `SELECT T1.Name FROM teacher AS T1 JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID GROUP BY T1.Teacher_ID, T1.Name HAVING COUNT(DISTINCT T2.Course_ID) >= 2`
  - B2: inline keys: `SELECT DISTINCT T2.Name FROM teacher AS T1 JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID GROUP BY T1.Teacher_ID HAVING COUNT(T2.Course_ID) >= 2`
- `dev-0409` course_teach: List the names of teachers who have not been arranged to teach courses.
  - A: repair only: `SELECT Name FROM teacher WHERE Teacher_ID NOT IN (SELECT Teacher_ID FROM course_arrange)`
  - B2: inline keys: `SELECT T2.Name FROM teacher AS T1 LEFT JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID WHERE T2.Teacher_ID IS NULL`
- `dev-0301` cre_Doc_Template_Mgt: What is the document name and template id for document with description with the letter 'w' in it?
  - A: repair only: `SELECT Document_Name, Template_ID FROM Documents WHERE Document_Description LIKE '%w%'`
  - B2: inline keys: `SELECT T1.Document_Name, T1.Template_ID FROM Documents AS T1 JOIN Templates AS T2 ON T1.Template_ID = T2.Template_ID WHERE T2.Template_Details LIKE '%w%' LIMIT 100;`
- `dev-0364` cre_Doc_Template_Mgt: What are the ids and texts of paragraphs in the document titled 'Welcome to NY'?
  - A: repair only: `SELECT Paragraph_ID, Paragraph_Text FROM Paragraphs WHERE Document_ID IN (SELECT Document_ID FROM Documents WHERE Document_Name = 'Welcome to NY');`
  - B2: inline keys: `SELECT Paragraph_ID, Paragraph_Text FROM Documents WHERE Document_Name = 'Welcome to NY';`
- `dev-0918` dog_kennels: Which states have both owners and professionals living there?
  - A: repair only: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.state = T2.state`
  - B2: inline keys: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.owner_id = T2.professional_id`
- `dev-0969` dog_kennels: Find the number of professionals who have ever treated dogs.
  - A: repair only: `SELECT COUNT(DISTINCT professional_id) FROM Treatments`
  - B2: inline keys: `SELECT COUNT(T1.professional_id) FROM Professionals AS T1 INNER JOIN Treatments AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0976` dog_kennels: How much does the most recent treatment cost?
  - A: repair only: `SELECT MAX(cost_of_treatment) AS max_cost FROM Treatments GROUP BY date_of_treatment ORDER BY date_of_treatment DESC LIMIT 1;`
  - B2: inline keys: `SELECT MAX(cost_of_treatment) AS max_cost FROM Treatments`
- `dev-0214` flight_2: Give the number of Jetblue Airways flights.
  - A: repair only: `SELECT COUNT(*) FROM flights WHERE Airline = 1`
  - B2: inline keys: `SELECT COUNT(*) FROM flights WHERE Airline = (SELECT uid FROM airlines WHERE Airline = 'Jetblue Airways')`
- `dev-1028` singer: Show the citizenship shared by singers with birth year before 1945 and after 1955.
  - A: repair only: `SELECT Citizenship FROM singer WHERE Birth_Year BETWEEN 1945 AND 1955 GROUP BY Citizenship HAVING COUNT(*) > 1;`
  - B2: inline keys: `SELECT DISTINCT T1.Citizenship FROM singer AS T1 JOIN song AS T2 ON T1.Singer_ID = T2.Singer_ID WHERE T1.Birth_Year BETWEEN 1945 AND 1955`
- `dev-1029` singer: What are the citizenships that are shared by singers with a birth year before 1945 and after 1955?
  - A: repair only: `SELECT Citizenship FROM singer WHERE Birth_Year BETWEEN 1945 AND 1955 GROUP BY Citizenship HAVING COUNT(*) > 1;`
  - B2: inline keys: `SELECT DISTINCT T1.Citizenship FROM singer AS T1 JOIN song AS T2 ON T1.Singer_ID = T2.Singer_ID WHERE T1.Birth_Year BETWEEN 1945 AND 1955;`
- `dev-0583` student_transcripts_tracking: Find the first name of the students who permanently live in the country Haiti or have the cell phone number 09700166582 .
  - A: repair only: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582' LIMIT 100;`
  - B2: inline keys: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.permanent_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582' LIMIT 100;`
- `dev-0602` tvshow: What are the Package Options of the TV Channels whose series names are Sky Radio?
  - A: repair only: `SELECT Package_Option FROM TV_Channel WHERE series_name = 'Sky Radio'`
  - B2: inline keys: `SELECT T1.Package_Option FROM TV_Channel AS T1 INNER JOIN TV_series AS T2 ON T1.id = T2.Channel WHERE T2.Episode = 'Sky Radio'`
- `dev-0621` tvshow: What is Weekly Rank of TV series with Episode "A Love of a Lifetime"?
  - A: repair only: `SELECT Weekly_Rank FROM TV_series WHERE Episode = 'A Love of a Lifetime'`
  - B2: inline keys: `SELECT T2.Weekly_Rank FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.Episode = 'A Love of a Lifetime';`
- `dev-0627` tvshow: Find the number of cartoons directed by each of the listed directors.
  - A: repair only: `SELECT COUNT(*) AS number_of_cartoons, Directed_by FROM Cartoon GROUP BY Directed_by ORDER BY number_of_cartoons DESC`
  - B2: inline keys: `SELECT T1.director, COUNT(T1.id) AS number_of_cartoons FROM Cartoon AS T1 JOIN TV_Channel AS T2 ON T1.channel = T2.id GROUP BY T1.director;`
- `dev-0706` world_1: What is the total surface area of the countries in the Caribbean region?
  - A: repair only: `SELECT SUM(SurfaceArea) AS TotalSurfaceArea FROM country WHERE Region = 'Caribbean';`
  - B2: inline keys: `SELECT SUM(T1.SurfaceArea) AS TotalSurfaceArea FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English';`
- `dev-0709` world_1: What is the continent name which Anguilla belongs to?
  - A: repair only: `SELECT Continent FROM country WHERE Name = 'Anguilla'`
  - B2: inline keys: `SELECT T2.Continent FROM city AS T1 INNER JOIN country AS T2 ON T1.CountryCode = T2.Code WHERE T1.Name = 'Anguilla';`
- `dev-0721` world_1: Give the name of the country in Asia with the lowest life expectancy.
  - A: repair only: `SELECT Name FROM country WHERE Continent = 'Asia' ORDER BY LifeExpectancy ASC LIMIT 1`
  - B2: inline keys: `SELECT T1.Name FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Region = 'Asia' ORDER BY T2.Percentage ASC LIMIT 1`
- `dev-0751` world_1: How many continents speak Chinese?
  - A: repair only: `SELECT COUNT(DISTINCT T1.Continent) FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'Chinese';`
  - B2: inline keys: `SELECT COUNT(DISTINCT T1.Continent) FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'Chinese' AND T2.IsOfficial = 'Yes'`
- `dev-0763` world_1: What are the name, population, and life expectancy of the largest Asian country by land?
  - A: repair only: `SELECT Name, Population, LifeExpectancy FROM country WHERE Continent = 'Asia' ORDER BY Population DESC LIMIT 1`
  - B2: inline keys: `SELECT T1.Name, T1.Population, T1.LifeExpectancy FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'Chinese' ORDER BY T1.SurfaceArea DESC LIMIT 1`

