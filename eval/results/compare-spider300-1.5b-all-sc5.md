# A vs C1+C2+C3+C4

- A: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- C1+C2+C3+C4: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T22:53:00.754Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | C1+C2+C3+C4 | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 202/300 (67.3%)<br>95% CI 61.8–72.4% | +7.3 pts<br>(+2.7 to +11.8) | 14 / 36 | 0.003 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 41/90 (45.6%)<br>95% CI 35.7–55.8% | +13.0 pts<br>(+4.7 to +21.4) | 2 / 14 | 0.004 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 161/210 (76.7%)<br>95% CI 70.5–81.9% | +4.7 pts<br>(-0.7 to +10.1) | 12 / 22 | 0.121 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | C1+C2+C3+C4 | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 205/300 (68.3%)<br>95% CI 62.9–73.3% | +7.9 pts<br>(+3.4 to +12.5) | 13 / 37 | <0.001 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 42/90 (46.7%)<br>95% CI 36.7–56.9% | +13.0 pts<br>(+4.7 to +21.4) | 2 / 14 | 0.004 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 163/210 (77.6%)<br>95% CI 71.5–82.7% | +5.7 pts<br>(+0.2 to +11.1) | 11 / 23 | 0.058 |

| Measure | A | C1+C2+C3+C4 |
|---|---|---|
| First query failed | 63 | 33 |
| – ambiguous column | 1 | 0 |
| – column or table not where the query looks | 56 | 33 |
| – no query | 2 | 1 |
| – other error | 6 | 0 |
| Right after the repair round | 8 | 7 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4300 (≈1075) |
| Time per answer, median | 2.6 s | 15.7 s |

**Right in C1+C2+C3+C4, wrong in A** (37)

- `dev-0494` battle_death: What is maximum and minimum death toll caused each time?
  - A: `SELECT death.killed, battle.date FROM death JOIN battle ON death.caused_by_ship_id = battle.id GROUP BY battle.date ORDER BY death.killed DESC, battle.date ASC LIMIT 100;`
  - C1+C2+C3+C4: `SELECT max(killed) , min(killed) FROM death`
- `dev-0127` car_1: What is the average weight of cars each year?
  - A: `SELECT AVG(T1.Weight) AS AverageWeight, T2.Year AS Year FROM cars_data AS T1 JOIN countries AS T2 ON T1.Country = T2.CountryId GROUP BY T2.Year ORDER BY AverageWeight DESC LIMIT 100;`
  - C1+C2+C3+C4: `SELECT AVG(Weight) , YEAR FROM cars_data GROUP BY YEAR`
- `dev-0159` car_1: How many cars have a larger accelerate than the car with the largest horsepower?
  - A: `SELECT COUNT(*) FROM cars_data WHERE Accelerate > (SELECT MAX(Accelerate) FROM cars_data)`
  - C1+C2+C3+C4: `SELECT * FROM cars_data ORDER BY horsepower DESC LIMIT 1`
- `dev-0042` concert_singer: What are the names and locations of the stadiums that had concerts that occurred in both 2014 and 2015?
  - A: `SELECT T1.Name, T1.Location FROM stadium AS T1 JOIN concert AS T2 ON T1.Stadium_ID = T2.Stadium_ID WHERE T2.Year IN ('2014', '2015')`
  - C1+C2+C3+C4: `SELECT T1.name , T1.location FROM stadium AS T1 JOIN concert AS T2 ON T1.stadium_id = T2.stadium_id WHERE T2.year = 2014 INTERSECT SELECT T1.name , T1.location FROM stadium AS T1 JOIN concert AS T2 ON T1.stadium_id = T2.`
- `dev-0391` course_teach: What is the hometown of the youngest teacher?
  - A: `SELECT T2.Hometown FROM teacher AS T1 INNER JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID ORDER BY T1.Age LIMIT 1`
  - C1+C2+C3+C4: `SELECT T1.Hometown FROM teacher AS T1 ORDER BY T1.Age ASC LIMIT 1`
- `dev-0402` course_teach: What are the names of the teachers and the courses they teach in ascending alphabetical order by the name of the teacher?
  - A: `SELECT T1.Name, T2.Course FROM teacher AS T1 JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID JOIN course AS T3 ON T2.Course_ID = T3.Course_ID ORDER BY T1.Name ASC;`
  - C1+C2+C3+C4: `SELECT t.Name, c.Course FROM teacher t JOIN course_arrange ca ON t.Teacher_ID = ca.Teacher_ID JOIN course c ON ca.Course_ID = c.Course_ID ORDER BY t.Name ASC;`
- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code GROUP BY T1.Template_ID;`
  - C1+C2+C3+C4: `SELECT T1.Template_ID , COUNT(T2.Document_ID) FROM Templates AS T1 JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID GROUP BY T1.Template_ID`
- `dev-0330` cre_Doc_Template_Mgt: What are the different template type codes, and how many templates correspond to each?
  - A: `SELECT Template_Type_Code, COUNT(*) AS Template_Count FROM Ref_Template_Types GROUP BY Template_Type_Code ORDER BY Template_Count DESC;`
  - C1+C2+C3+C4: `SELECT template_type_code , count(*) FROM Templates GROUP BY template_type_code`
- `dev-0376` cre_Doc_Template_Mgt: Return the id of the document with the fewest paragraphs.
  - A: `SELECT Document_ID FROM Documents GROUP BY Document_ID ORDER BY COUNT(*) ASC LIMIT 1`
  - C1+C2+C3+C4: `-- 1. Count the number of paragraphs for each document WITH ParagraphCount AS ( SELECT Document_ID, COUNT(*) AS Num_Paragraphs FROM Paragraphs GROUP BY Document_ID ) -- 2. Find the document with the fewest paragraphs SEL`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A: `SELECT breed_name FROM Breeds ORDER BY COUNT(*) DESC LIMIT 1`
  - C1+C2+C3+C4: `SELECT breed_name FROM breeds WHERE breed_code IN (SELECT breed_code FROM dogs GROUP BY breed_code ORDER BY COUNT(*) DESC LIMIT 1)`
- `dev-0947` dog_kennels: What are the date and the operating professional's first name of each treatment?
  - A: `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Owners AS T2 ON T1.owner_id = T2.owner_id`
  - C1+C2+C3+C4: `SELECT T1.date_of_treatment , T2.first_name FROM Treatments AS T1 JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0951` dog_kennels: What are each owner's first name, last name, and the size of their dog?
  - A: `SELECT o.first_name, o.last_name, s.size_description FROM Owners o JOIN Dogs d ON o.owner_id = d.owner_id JOIN Sizes s ON d.size_code = s.size_code`
  - C1+C2+C3+C4: `SELECT T1.first_name , T1.last_name , T2.size_code FROM owners AS T1 JOIN dogs AS T2 ON T1.owner_id = T2.owner_id`
- `dev-0956` dog_kennels: Which dogs are owned by someone who lives in Virginia? List the owner's first name and the dog's name.
  - A: `SELECT DISTINCT T1.first_name, T1.name FROM Owners AS T1 INNER JOIN Dogs AS T2 ON T1.owner_id = T2.owner_id WHERE T1.state = 'VA'`
  - C1+C2+C3+C4: `SELECT DISTINCT T1.first_name, T2.name FROM Owners AS T1 JOIN Dogs AS T2 ON T1.owner_id = T2.owner_id WHERE T1.state = 'Virginia'`
- `dev-0967` dog_kennels: Count the number of dogs that went through a treatment.
  - A: `SELECT COUNT(*) FROM Treatments`
  - C1+C2+C3+C4: `SELECT COUNT(DISTINCT dog_id) FROM Treatments`
- `dev-0979` dog_kennels: Tell me the number of dogs that have not received any treatment .
  - A: `SELECT COUNT(*) FROM Dogs WHERE treatment_id IS NULL`
  - C1+C2+C3+C4: `SELECT count(*) FROM dogs WHERE dog_id NOT IN (SELECT dog_id FROM treatments)`
- `dev-0980` dog_kennels: How many owners temporarily do not have any dogs?
  - A: `SELECT COUNT(owner_id) AS num_owners_without_dogs FROM Owners WHERE dog_id IS NULL;`
  - C1+C2+C3+C4: `SELECT COUNT(owner_id) FROM Owners WHERE owner_id NOT IN (SELECT owner_id FROM Dogs)`
- `dev-0265` employee_hire_evaluation: Which cities do more than one employee under age 30 come from?
  - A: `SELECT City FROM employee WHERE Age > 30 GROUP BY City HAVING COUNT(*) > 1`
  - C1+C2+C3+C4: `SELECT City FROM employee WHERE Age < 30 GROUP BY City HAVING COUNT(*) > 1`
- `dev-0213` flight_2: How many flights does airline 'JetBlue Airways' have?
  - A: `SELECT COUNT(*) FROM flights WHERE Airline = 'JetBlue Airways';`
  - C1+C2+C3+C4: `SELECT count(*) FROM flights AS T1 JOIN airlines AS T2 ON T1.airline = T2.uid WHERE T2.airline = 'JetBlue Airways'`
- `dev-0826` orchestra: What are the names of conductors whose nationalities are not "USA"?
  - A: `SELECT Name FROM conductor WHERE Nationality != "USA"`
  - C1+C2+C3+C4: `SELECT Name FROM conductor WHERE Nationality != 'USA'`
- `dev-0048` pets_1: How much does the youngest dog weigh?
  - A: `SELECT p.pet_weight FROM Pets p JOIN Has_Pet hp ON p.PetID = hp.PetID WHERE hp.pet_age = (SELECT MIN(pet_age) FROM Pets)`
  - C1+C2+C3+C4: `SELECT weight FROM pets WHERE pet_age = (SELECT MIN(pet_age) FROM pets)`
- `dev-0049` pets_1: Find the maximum weight for each type of pet. List the maximum weight and pet type.
  - A: `SELECT p.pet_type, MAX(p.weight) AS max_weight FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type ORDER BY max_weight DESC LIMIT 100`
  - C1+C2+C3+C4: `-- 1. List the maximum weight and pet type SELECT PetType , max(weight) FROM Pets GROUP BY PetType`
- `dev-0052` pets_1: How many pets are owned by students that have an age greater than 20?
  - A: `SELECT COUNT(*) AS num_pets FROM Student WHERE Age > 20`
  - C1+C2+C3+C4: `-- 1. Count the number of pets owned by students with an age greater than 20 SELECT count(*) FROM has_pet AS T1 JOIN student AS T2 ON T1.stuid = T2.stuid WHERE T2.age > 20`
- `dev-1007` singer: What are the names of the singers who are not French citizens?
  - A: `SELECT s.Name FROM singer s WHERE s.Citizenship != "France"`
  - C1+C2+C3+C4: `SELECT Name FROM singer WHERE Citizenship != 'France'`
- `dev-1018` singer: Show titles of songs and names of singers.
  - A: `SELECT Title, Name FROM singer`
  - C1+C2+C3+C4: `SELECT T1.Title , T2.Name FROM song AS T1 JOIN singer AS T2 ON T1.Singer_ID = T2.Singer_ID`
- `dev-1019` singer: What are the song titles and singer names?
  - A: `SELECT Title, Name FROM singer`
  - C1+C2+C3+C4: `SELECT Title , singer.Name FROM song JOIN singer ON song.Singer_ID = singer.Singer_ID`
- `dev-0517` student_transcripts_tracking: How many departments offer any degree?
  - A: `SELECT COUNT(DISTINCT department_id) FROM departments`
  - C1+C2+C3+C4: `SELECT count(DISTINCT department_id) FROM Degree_Programs`
- `dev-0523` student_transcripts_tracking: What are the names and descriptions of all the sections?
  - A: `SELECT T2.course_name, T2.course_description FROM Sections AS T1 INNER JOIN Courses AS T2 ON T1.course_id = T2.course_id;`
  - C1+C2+C3+C4: `SELECT section_name , section_description FROM sections;`
- `dev-0584` student_transcripts_tracking: What are the first names of the students who live in Haiti permanently or have the cell phone number 09700166582 ?
  - A: `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE country = 'Haiti') OR cell_mobile_number = '09700166582'`
  - C1+C2+C3+C4: `SELECT first_name , middle_name , last_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE city = 'Haiti') OR cell_mobile_number = '09700166582'`
- `dev-0626` tvshow: What is the episode for the TV series named "Sky Radio"?
  - A: `SELECT T2.Episode FROM TV_series AS T1 INNER JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T1.series_name = 'Sky Radio'`
  - C1+C2+C3+C4: `SELECT T1.Episode FROM TV_series AS T1 JOIN TV_Channel AS T2 ON T1.Channel = T2.id WHERE T2.series_name = 'Sky Radio';`
- `dev-0639` tvshow: find the pixel aspect ratio and nation of the tv channels that do not use English.
  - A: `SELECT "Pixel_aspect_ratio_PAR", "Country" FROM "TV_Channel" WHERE "Language" != "English"`
  - C1+C2+C3+C4: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0640` tvshow: What is the pixel aspect ratio and country of origin for all TV channels that do not use English?
  - A: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != "English"`
  - C1+C2+C3+C4: `SELECT Pixel_aspect_ratio_PAR , Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0645` tvshow: find the package option of the tv channel that do not have any cartoon directed by Ben Jones.
  - A: `SELECT T1.Package_Option FROM TV_Channel AS T1 LEFT JOIN Cartoon AS T2 ON T1.id = T2.Channel WHERE T2.Directed_by != 'Ben Jones'`
  - C1+C2+C3+C4: `SELECT Package_Option FROM TV_Channel WHERE id NOT IN (SELECT Channel FROM Cartoon WHERE Directed_by = 'Ben Jones')`
- `dev-0756` world_1: Which language is the most popular on the Asian continent?
  - A: `SELECT T2.Language FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Continent = 'Asia' ORDER BY T2.Percentage DESC LIMIT 1`
  - C1+C2+C3+C4: `SELECT T2.Language FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Continent = 'Asia' GROUP BY T2.Language ORDER BY count(*) DESC LIMIT 1`
- `dev-0445` wta_1: Find the name of tourney that has more than 10 matches.
  - A: `SELECT T2.tourney_name FROM matches AS T1 INNER JOIN rankings AS T2 ON T1.tourney_id = T2.tourney_id GROUP BY T2.tourney_name HAVING COUNT(*) > 10`
  - C1+C2+C3+C4: `SELECT tourney_name FROM matches GROUP BY tourney_name HAVING count(*) > 10`
- `dev-0451` wta_1: What are the country code and first name of the players who won in both tourney WTA Championships and Australian Open?
  - A: `SELECT T1.country_code, T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY T1.player_id, T2.tourney_name HAVING C`
  - C1+C2+C3+C4: `SELECT T1.country_code , T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name = 'WTA Championships' INTERSECT SELECT T1.country_code , T1.first_name FROM players AS T1 `
- `dev-0482` wta_1: How many matches were played in each year?
  - A: `SELECT YEAR(tourney_date) AS year, COUNT(*) AS matches_played FROM matches GROUP BY YEAR(tourney_date) ORDER BY year;`
  - C1+C2+C3+C4: `SELECT year , count(*) FROM matches GROUP BY year`
- `dev-0484` wta_1: What are the names and ranks of the three youngest winners across all matches?
  - A: `SELECT T1.first_name, T1.last_name, T1.rank FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id JOIN rankings AS T3 ON T3.player_id = T1.player_id ORDER BY T2.winner_age ASC LIMIT 3;`
  - C1+C2+C3+C4: `SELECT winner_name , winner_rank FROM matches ORDER BY winner_age LIMIT 3`

**Right in A, wrong in C1+C2+C3+C4** (13)

- `dev-0334` cre_Doc_Template_Mgt: What are the codes of template types that have fewer than 3 templates?
  - A: `SELECT Template_Type_Code FROM Ref_Template_Types WHERE Template_Type_Code IN ( SELECT Template_Type_Code FROM Templates GROUP BY Template_Type_Code HAVING COUNT(*) < 3 )`
  - C1+C2+C3+C4: `SELECT template_type_code FROM Ref_Template_Types GROUP BY template_type_code HAVING count(*) < 3`
- `dev-0918` dog_kennels: Which states have both owners and professionals living there?
  - A: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.state = T2.state`
  - C1+C2+C3+C4: `SELECT DISTINCT T1.city FROM Owners AS T1 JOIN Professionals AS T2 ON T1.city = T2.city`
- `dev-0969` dog_kennels: Find the number of professionals who have ever treated dogs.
  - A: `SELECT COUNT(DISTINCT professional_id) FROM Treatments`
  - C1+C2+C3+C4: `SELECT count(*) FROM professionals AS t1 JOIN treatments AS t2 ON t1.professional_id = t2.professional_id`
- `dev-0983` dog_kennels: Find the number of professionals who have not treated any dogs.
  - A: `SELECT COUNT(professional_id) FROM Professionals WHERE professional_id NOT IN (SELECT professional_id FROM Treatments)`
  - C1+C2+C3+C4: `SELECT count(*) FROM Professionals AS t1 EXCEPT SELECT T2.professional_id FROM Treatments AS T1 JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0866` network_1: Show all the grades of the high schoolers.
  - A: `SELECT grade FROM Highschooler`
  - C1+C2+C3+C4: `SELECT DISTINCT grade FROM Highschooler`
- `dev-0896` network_1: Show names of all high school students who do not have any friends.
  - A: `SELECT name FROM Highschooler WHERE ID NOT IN (SELECT student_id FROM Friend)`
  - C1+C2+C3+C4: `SELECT name FROM Highschooler WHERE ID NOT IN (SELECT friend_id FROM Friend)`
- `dev-0055` pets_1: Find the number of distinct type of pets.
  - A: `SELECT count(DISTINCT pettype) FROM pets`
  - C1+C2+C3+C4: `SELECT count(DISTINCT T1.pet_type) FROM pets AS T1 JOIN has_pet AS T2 ON T1.petid = T2.petid JOIN student AS T3 ON T2.stuid = T3.stuid`
- `dev-0074` pets_1: What is the average weight for each type of pet?
  - A: `SELECT PetType, AVG(weight) as AvgWeight FROM Pets GROUP BY PetType`
  - C1+C2+C3+C4: `SELECT p.pet_type , AVG(p.weight) FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type`
- `dev-0684` poker_player: What are the names of people who do not play poker?
  - A: `SELECT Name FROM people WHERE People_ID NOT IN (SELECT People_ID FROM poker_player)`
  - C1+C2+C3+C4: `SELECT DISTINCT T2.name FROM poker_player AS T1 JOIN people AS T2 ON T1.people_id = T2.people_id`
- `dev-1027` singer: What is the sname of every sing that does not have any song?
  - A: `SELECT Name FROM singer WHERE Singer_ID NOT IN (SELECT Singer_ID FROM song)`
  - C1+C2+C3+C4: `SELECT name FROM singer EXCEPT SELECT DISTINCT singer_id FROM song`
- `dev-0583` student_transcripts_tracking: Find the first name of the students who permanently live in the country Haiti or have the cell phone number 09700166582 .
  - A: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582' LIMIT 100;`
  - C1+C2+C3+C4: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.permanent_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582'`
- `dev-0709` world_1: What is the continent name which Anguilla belongs to?
  - A: `SELECT Continent FROM country WHERE Name = 'Anguilla'`
  - C1+C2+C3+C4: `SELECT T1.Continent FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English'`
- `dev-0763` world_1: What are the name, population, and life expectancy of the largest Asian country by land?
  - A: `SELECT Name, Population, LifeExpectancy FROM country WHERE Continent = 'Asia' ORDER BY Population DESC LIMIT 1`
  - C1+C2+C3+C4: `SELECT T1.name , T1.population , T1.life_expectancy FROM country AS T1 INNER JOIN city AS T2 ON T1.code = T2.countrycode WHERE T1.continent = 'Asia' ORDER BY T2.population DESC LIMIT 1`

