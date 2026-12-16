# A vs C3 (3 ví dụ)

- A: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- C3 (3 ví dụ): ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T19:15:34.715Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | C3 (3 ví dụ) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 186/300 (62.0%)<br>95% CI 56.4–67.3% | +2.0 pts<br>(-2.6 to +6.6) | 22 / 28 | 0.480 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 35/90 (38.9%)<br>95% CI 29.5–49.2% | +6.5 pts<br>(-2.2 to +15.2) | 5 / 11 | 0.210 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 151/210 (71.9%)<br>95% CI 65.5–77.5% | +0.0 pts<br>(-5.5 to +5.5) | 17 / 17 | 1.000 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | C3 (3 ví dụ) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 187/300 (62.3%)<br>95% CI 56.7–67.6% | +2.0 pts<br>(-2.6 to +6.5) | 21 / 27 | 0.471 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 35/90 (38.9%)<br>95% CI 29.5–49.2% | +5.4 pts<br>(-3.0 to +13.9) | 5 / 10 | 0.302 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 152/210 (72.4%)<br>95% CI 66.0–78.0% | +0.5 pts<br>(-4.9 to +5.9) | 16 / 17 | 1.000 |

| Measure | A | C3 (3 ví dụ) |
|---|---|---|
| First query failed | 63 | 67 |
| – ambiguous column | 1 | 0 |
| – column or table not where the query looks | 56 | 62 |
| – no query | 2 | 0 |
| – other error | 6 | 5 |
| Right after the repair round | 8 | 11 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4115 (≈1029) |
| Time per answer, median | 2.6 s | 5.5 s |

**Right in C3 (3 ví dụ), wrong in A** (27)

- `dev-0494` battle_death: What is maximum and minimum death toll caused each time?
  - A: `SELECT death.killed, battle.date FROM death JOIN battle ON death.caused_by_ship_id = battle.id GROUP BY battle.date ORDER BY death.killed DESC, battle.date ASC LIMIT 100;`
  - C3 (3 ví dụ): `SELECT max(killed) , min(killed) FROM death`
- `dev-0042` concert_singer: What are the names and locations of the stadiums that had concerts that occurred in both 2014 and 2015?
  - A: `SELECT T1.Name, T1.Location FROM stadium AS T1 JOIN concert AS T2 ON T1.Stadium_ID = T2.Stadium_ID WHERE T2.Year IN ('2014', '2015')`
  - C3 (3 ví dụ): `SELECT T1.name , T1.location FROM stadium AS T1 JOIN concert AS T2 ON T1.stadium_id = T2.stadium_id WHERE T2.year = 2014 INTERSECT SELECT T1.name , T1.location FROM stadium AS T1 JOIN concert AS T2 ON T1.stadium_id = T2.`
- `dev-0391` course_teach: What is the hometown of the youngest teacher?
  - A: `SELECT T2.Hometown FROM teacher AS T1 INNER JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID ORDER BY T1.Age LIMIT 1`
  - C3 (3 ví dụ): `SELECT T1.Hometown FROM teacher AS T1 ORDER BY T1.Age ASC LIMIT 1`
- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code GROUP BY T1.Template_ID;`
  - C3 (3 ví dụ): `SELECT T1.Template_ID , COUNT(T2.Document_ID) FROM Templates AS T1 JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID GROUP BY T1.Template_ID`
- `dev-0330` cre_Doc_Template_Mgt: What are the different template type codes, and how many templates correspond to each?
  - A: `SELECT Template_Type_Code, COUNT(*) AS Template_Count FROM Ref_Template_Types GROUP BY Template_Type_Code ORDER BY Template_Count DESC;`
  - C3 (3 ví dụ): `SELECT template_type_code , count(*) FROM Templates GROUP BY template_type_code`
- `dev-0935` dog_kennels: Which breed do the most dogs have? Give me the breed name.
  - A: `SELECT breed_name FROM Breeds ORDER BY COUNT(*) DESC LIMIT 1`
  - C3 (3 ví dụ): `SELECT breed_name FROM breeds WHERE breed_code IN (SELECT breed_code FROM dogs GROUP BY breed_code ORDER BY COUNT(*) DESC LIMIT 1)`
- `dev-0947` dog_kennels: What are the date and the operating professional's first name of each treatment?
  - A: `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Owners AS T2 ON T1.owner_id = T2.owner_id`
  - C3 (3 ví dụ): `SELECT T1.date_of_treatment , T2.first_name FROM Treatments AS T1 JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0956` dog_kennels: Which dogs are owned by someone who lives in Virginia? List the owner's first name and the dog's name.
  - A: `SELECT DISTINCT T1.first_name, T1.name FROM Owners AS T1 INNER JOIN Dogs AS T2 ON T1.owner_id = T2.owner_id WHERE T1.state = 'VA'`
  - C3 (3 ví dụ): `SELECT DISTINCT T1.first_name, T2.name FROM Owners AS T1 JOIN Dogs AS T2 ON T1.owner_id = T2.owner_id WHERE T1.state = 'Virginia'`
- `dev-0979` dog_kennels: Tell me the number of dogs that have not received any treatment .
  - A: `SELECT COUNT(*) FROM Dogs WHERE treatment_id IS NULL`
  - C3 (3 ví dụ): `SELECT count(*) FROM dogs WHERE dog_id NOT IN (SELECT dog_id FROM treatments)`
- `dev-0265` employee_hire_evaluation: Which cities do more than one employee under age 30 come from?
  - A: `SELECT City FROM employee WHERE Age > 30 GROUP BY City HAVING COUNT(*) > 1`
  - C3 (3 ví dụ): `SELECT City FROM employee WHERE Age < 30 GROUP BY City HAVING COUNT(*) > 1`
- `dev-0213` flight_2: How many flights does airline 'JetBlue Airways' have?
  - A: `SELECT COUNT(*) FROM flights WHERE Airline = 'JetBlue Airways';`
  - C3 (3 ví dụ): `SELECT count(*) FROM flights AS T1 JOIN airlines AS T2 ON T1.airline = T2.uid WHERE T2.airline = 'JetBlue Airways'`
- `dev-0826` orchestra: What are the names of conductors whose nationalities are not "USA"?
  - A: `SELECT Name FROM conductor WHERE Nationality != "USA"`
  - C3 (3 ví dụ): `SELECT Name FROM conductor WHERE Nationality != 'USA'`
- `dev-0048` pets_1: How much does the youngest dog weigh?
  - A: `SELECT p.pet_weight FROM Pets p JOIN Has_Pet hp ON p.PetID = hp.PetID WHERE hp.pet_age = (SELECT MIN(pet_age) FROM Pets)`
  - C3 (3 ví dụ): `SELECT weight FROM pets WHERE pet_age = (SELECT MIN(pet_age) FROM pets)`
- `dev-0049` pets_1: Find the maximum weight for each type of pet. List the maximum weight and pet type.
  - A: `SELECT p.pet_type, MAX(p.weight) AS max_weight FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type ORDER BY max_weight DESC LIMIT 100`
  - C3 (3 ví dụ): `SELECT p.PetType , MAX(p.weight) FROM Pets p JOIN Has_Pet hp ON p.PetID = hp.PetID GROUP BY p.PetType`
- `dev-1007` singer: What are the names of the singers who are not French citizens?
  - A: `SELECT s.Name FROM singer s WHERE s.Citizenship != "France"`
  - C3 (3 ví dụ): `SELECT Name FROM singer WHERE Citizenship != 'France'`
- `dev-1018` singer: Show titles of songs and names of singers.
  - A: `SELECT Title, Name FROM singer`
  - C3 (3 ví dụ): `SELECT T1.Title , T2.Name FROM song AS T1 JOIN singer AS T2 ON T1.Singer_ID = T2.Singer_ID`
- `dev-1019` singer: What are the song titles and singer names?
  - A: `SELECT Title, Name FROM singer`
  - C3 (3 ví dụ): `SELECT Title , singer.Name FROM song JOIN singer ON song.Singer_ID = singer.Singer_ID`
- `dev-0517` student_transcripts_tracking: How many departments offer any degree?
  - A: `SELECT COUNT(DISTINCT department_id) FROM departments`
  - C3 (3 ví dụ): `SELECT count(DISTINCT department_id) FROM Degree_Programs`
- `dev-0584` student_transcripts_tracking: What are the first names of the students who live in Haiti permanently or have the cell phone number 09700166582 ?
  - A: `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE country = 'Haiti') OR cell_mobile_number = '09700166582'`
  - C3 (3 ví dụ): `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE city = 'Haiti') OR cell_mobile_number = '09700166582'`
- `dev-0639` tvshow: find the pixel aspect ratio and nation of the tv channels that do not use English.
  - A: `SELECT "Pixel_aspect_ratio_PAR", "Country" FROM "TV_Channel" WHERE "Language" != "English"`
  - C3 (3 ví dụ): `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0640` tvshow: What is the pixel aspect ratio and country of origin for all TV channels that do not use English?
  - A: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != "English"`
  - C3 (3 ví dụ): `SELECT Pixel_aspect_ratio_PAR , Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0645` tvshow: find the package option of the tv channel that do not have any cartoon directed by Ben Jones.
  - A: `SELECT T1.Package_Option FROM TV_Channel AS T1 LEFT JOIN Cartoon AS T2 ON T1.id = T2.Channel WHERE T2.Directed_by != 'Ben Jones'`
  - C3 (3 ví dụ): `SELECT Package_Option FROM TV_Channel WHERE id NOT IN (SELECT Channel FROM Cartoon WHERE Directed_by = 'Ben Jones')`
- `dev-0756` world_1: Which language is the most popular on the Asian continent?
  - A: `SELECT T2.Language FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Continent = 'Asia' ORDER BY T2.Percentage DESC LIMIT 1`
  - C3 (3 ví dụ): `SELECT T2.Language FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Continent = 'Asia' GROUP BY T2.Language ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0815` world_1: Give the language that is spoken in the most countries.
  - A: `no query`
  - C3 (3 ví dụ): `SELECT Language FROM countrylanguage GROUP BY Language ORDER BY count(*) DESC LIMIT 1`
- `dev-0451` wta_1: What are the country code and first name of the players who won in both tourney WTA Championships and Australian Open?
  - A: `SELECT T1.country_code, T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY T1.player_id, T2.tourney_name HAVING C`
  - C3 (3 ví dụ): `SELECT T1.country_code , T1.first_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name = 'WTA Championships' INTERSECT SELECT T1.country_code , T1.first_name FROM players AS T1 `
- `dev-0482` wta_1: How many matches were played in each year?
  - A: `SELECT YEAR(tourney_date) AS year, COUNT(*) AS matches_played FROM matches GROUP BY YEAR(tourney_date) ORDER BY year;`
  - C3 (3 ví dụ): `SELECT year , count(*) FROM matches GROUP BY year`
- `dev-0484` wta_1: What are the names and ranks of the three youngest winners across all matches?
  - A: `SELECT T1.first_name, T1.last_name, T1.rank FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id JOIN rankings AS T3 ON T3.player_id = T1.player_id ORDER BY T2.winner_age ASC LIMIT 3;`
  - C3 (3 ví dụ): `SELECT winner_name , winner_rank FROM matches ORDER BY winner_age LIMIT 3`

**Right in A, wrong in C3 (3 ví dụ)** (21)

- `dev-0334` cre_Doc_Template_Mgt: What are the codes of template types that have fewer than 3 templates?
  - A: `SELECT Template_Type_Code FROM Ref_Template_Types WHERE Template_Type_Code IN ( SELECT Template_Type_Code FROM Templates GROUP BY Template_Type_Code HAVING COUNT(*) < 3 )`
  - C3 (3 ví dụ): `SELECT template_type_code FROM Ref_Template_Types GROUP BY template_type_code HAVING count(*) < 3`
- `dev-0918` dog_kennels: Which states have both owners and professionals living there?
  - A: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.state = T2.state`
  - C3 (3 ví dụ): `SELECT T1.state_province_county FROM Owners AS T1 JOIN Professionals AS T2 ON T1.owner_id = T2.owner_id GROUP BY T1.state_province_county`
- `dev-0929` dog_kennels: Give me the id, role and email of the professionals who did not perform any treatment on dogs.
  - A: `SELECT professional_id, role_code, email_address FROM Professionals WHERE professional_id NOT IN ( SELECT professional_id FROM Treatments )`
  - C3 (3 ví dụ): `SELECT T1.professional_id, T1.role_code, T1.email_address FROM Professionals AS T1 EXCEPT SELECT T1.professional_id, T1.role_code, T1.email_address FROM Treatments AS T1 JOIN Professionals AS T2 ON T1.professional_id = T`
- `dev-0969` dog_kennels: Find the number of professionals who have ever treated dogs.
  - A: `SELECT COUNT(DISTINCT professional_id) FROM Treatments`
  - C3 (3 ví dụ): `SELECT count(*) FROM treatments`
- `dev-0983` dog_kennels: Find the number of professionals who have not treated any dogs.
  - A: `SELECT COUNT(professional_id) FROM Professionals WHERE professional_id NOT IN (SELECT professional_id FROM Treatments)`
  - C3 (3 ví dụ): `SELECT count(*) FROM Professionals EXCEPT SELECT T2.professional_id FROM Treatments AS T1 JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id`
- `dev-0199` flight_2: What is the airport name for airport 'AKO'?
  - A: `SELECT AirportName FROM airports WHERE AirportCode = 'AKO'`
  - C3 (3 ví dụ): `SELECT T2.airport_name FROM airports AS T1 INNER JOIN flights AS T2 ON T1.airport_code = T2.source_airport WHERE T1.airport_code = 'AKO'`
- `dev-0214` flight_2: Give the number of Jetblue Airways flights.
  - A: `SELECT COUNT(*) FROM flights WHERE Airline = 1`
  - C3 (3 ví dụ): `SELECT COUNT(*) FROM flights WHERE Airline = 'Jetblue Airways'`
- `dev-0423` museum_visit: Find the name and age of the visitor who bought the most tickets at once.
  - A: `SELECT T2.Name, T2.Age FROM visit AS T1 JOIN visitor AS T2 ON T1.visitor_ID = T2.ID GROUP BY T2.Name, T2.Age ORDER BY SUM(T1.Num_of_Ticket) DESC LIMIT 1;`
  - C3 (3 ví dụ): `SELECT T1.name , T1.age FROM visitor AS T1 JOIN visit AS T2 ON T1.id = T2.visitor_id GROUP BY T1.id , T1.name ORDER BY SUM(T2.num_of_ticket) DESC LIMIT 1`
- `dev-0866` network_1: Show all the grades of the high schoolers.
  - A: `SELECT grade FROM Highschooler`
  - C3 (3 ví dụ): `SELECT DISTINCT grade FROM Highschooler`
- `dev-0896` network_1: Show names of all high school students who do not have any friends.
  - A: `SELECT name FROM Highschooler WHERE ID NOT IN (SELECT student_id FROM Friend)`
  - C3 (3 ví dụ): `SELECT name FROM Highschooler EXCEPT SELECT T2.name FROM Friend AS T1 JOIN Highschooler AS T2 ON T1.friend_id = T2.id`
- `dev-0055` pets_1: Find the number of distinct type of pets.
  - A: `SELECT count(DISTINCT pettype) FROM pets`
  - C3 (3 ví dụ): `SELECT count(DISTINCT T1.pet_type) FROM pets AS T1 JOIN has_pet AS T2 ON T1.petid = T2.petid JOIN student AS T3 ON T2.stuid = T3.stuid`
- `dev-0073` pets_1: Find the average weight for each pet type.
  - A: `SELECT PetType, AVG(weight) AS AvgWeight FROM Pets GROUP BY PetType`
  - C3 (3 ví dụ): `SELECT p.pet_type , AVG(p.weight) FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type`
- `dev-0074` pets_1: What is the average weight for each type of pet?
  - A: `SELECT PetType, AVG(weight) as AvgWeight FROM Pets GROUP BY PetType`
  - C3 (3 ví dụ): `SELECT p.pet_type , AVG(p.weight) FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type`
- `dev-0684` poker_player: What are the names of people who do not play poker?
  - A: `SELECT Name FROM people WHERE People_ID NOT IN (SELECT People_ID FROM poker_player)`
  - C3 (3 ví dụ): `SELECT DISTINCT T2.name FROM poker_player AS T1 JOIN people AS T2 ON T1.people_id = T2.people_id`
- `dev-0560` student_transcripts_tracking: What is the first name of the student whose permanent address is different from his or her current one?
  - A: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T1.permanent_address_id != T2.address_id LIMIT 100`
  - C3 (3 ví dụ): `SELECT T1.first_name FROM students AS T1 JOIN addresses AS T2 ON T1.permanent_address_id = T2.address_id WHERE T1.current_address_id != T2.address_id LIMIT 1`
- `dev-0583` student_transcripts_tracking: Find the first name of the students who permanently live in the country Haiti or have the cell phone number 09700166582 .
  - A: `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582' LIMIT 100;`
  - C3 (3 ví dụ): `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.permanent_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582'`
- `dev-0706` world_1: What is the total surface area of the countries in the Caribbean region?
  - A: `SELECT SUM(SurfaceArea) AS TotalSurfaceArea FROM country WHERE Region = 'Caribbean';`
  - C3 (3 ví dụ): `SELECT SUM(T1.surface_area) FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WHERE T1.region = 'Caribbean'`
- `dev-0709` world_1: What is the continent name which Anguilla belongs to?
  - A: `SELECT Continent FROM country WHERE Name = 'Anguilla'`
  - C3 (3 ví dụ): `SELECT T1.Continent FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English'`
- `dev-0721` world_1: Give the name of the country in Asia with the lowest life expectancy.
  - A: `SELECT Name FROM country WHERE Continent = 'Asia' ORDER BY LifeExpectancy ASC LIMIT 1`
  - C3 (3 ví dụ): `SELECT T1.name FROM country AS T1 JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WHERE T2.continent = 'Asia' ORDER BY T2.lifeexpectancy LIMIT 1`
- `dev-0763` world_1: What are the name, population, and life expectancy of the largest Asian country by land?
  - A: `SELECT Name, Population, LifeExpectancy FROM country WHERE Continent = 'Asia' ORDER BY Population DESC LIMIT 1`
  - C3 (3 ví dụ): `SELECT T1.name , T1.population , T1.life_expectancy FROM country AS T1 INNER JOIN city AS T2 ON T1.code = T2.countrycode WHERE T1.continent = 'Asia' ORDER BY T2.population DESC LIMIT 1`
- `dev-0438` wta_1: What is the average rank for winners in all matches?
  - A: `SELECT AVG(winner_rank) AS average_rank FROM matches`
  - C3 (3 ví dụ): `SELECT avg(ranking) FROM rankings WHERE player_id IN (SELECT winner_id FROM matches)`

