# A vs F (bỏ K3)

- A: ollama:qwen2.5-coder:7b, Spider dev, 500 of 800 eligible questions (seed 2026, sample-heldout.json), 2026-12-14T14:27:43.817Z
- F (bỏ K3): ollama:qwen2.5-coder:7b, Spider dev, 500 of 800 eligible questions (seed 2026, sample-heldout.json), 2026-12-14T21:57:24.350Z
- Questions scored in both runs: 500

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | F (bỏ K3) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (500) | 342/500 (68.4%)<br>95% CI 64.2–72.3% | 358/500 (71.6%)<br>95% CI 67.5–75.4% | +3.2 pts<br>(-0.3 to +6.7) | 32 / 48 | 0.093 |
| Gold query joins tables (171) | 85/171 (49.7%)<br>95% CI 42.3–57.1% | 98/171 (57.3%)<br>95% CI 49.8–64.5% | +7.5 pts<br>(+0.4 to +14.6) | 13 / 26 | 0.053 |
| Gold query on one table (329) | 257/329 (78.1%)<br>95% CI 73.3–82.2% | 260/329 (79.0%)<br>95% CI 74.3–83.1% | +0.9 pts<br>(-2.9 to +4.7) | 19 / 22 | 0.755 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | F (bỏ K3) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (500) | 359/500 (71.8%)<br>95% CI 67.7–75.6% | 372/500 (74.4%)<br>95% CI 70.4–78.0% | +2.6 pts<br>(-0.8 to +6.0) | 31 / 44 | 0.165 |
| Gold query joins tables (171) | 92/171 (53.8%)<br>95% CI 46.3–61.1% | 105/171 (61.4%)<br>95% CI 53.9–68.4% | +7.5 pts<br>(+0.4 to +14.6) | 13 / 26 | 0.053 |
| Gold query on one table (329) | 267/329 (81.2%)<br>95% CI 76.6–85.0% | 267/329 (81.2%)<br>95% CI 76.6–85.0% | +0.0 pts<br>(-3.6 to +3.6) | 18 / 18 | 1.000 |

| Measure | A | F (bỏ K3) |
|---|---|---|
| First query failed | 19 | 18 |
| – ambiguous column | 3 | 0 |
| – blocked (not read-only) | 3 | 3 |
| – column or table not where the query looks | 10 | 10 |
| – no query | 49 | 39 |
| – other error | 3 | 5 |
| Right after the repair round | 9 | 6 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4318 (≈1080) |
| Time per answer, median | 8.8 s | 25.4 s |

**Right in F (bỏ K3), wrong in A** (44)

- `dev-0106` car_1: What is the name of each continent and how many car makers are there in each one?
  - A: `SELECT c."Continent", COUNT(cm."Id") AS "CarMakersCount" FROM "continents" c JOIN "car_makers" cm ON c."ContId" = cm."Country" GROUP BY c."Continent" ORDER BY "CarMakersCount" DESC;`
  - F (bỏ K3): `SELECT c.Continent, COUNT(DISTINCT cm.Id) AS NumberOfCarMakers FROM continents c JOIN countries co ON c.ContId = co.Continent JOIN car_makers cm ON TRY_CAST(cm.Country AS BIGINT) = co.CountryId GROUP BY c.Continent ORDER`
- `dev-0148` car_1: What is the number of car models created by the car maker American Motor Company?
  - A: `SELECT COUNT(*) FROM model_list JOIN car_makers ON model_list.Maker = car_makers.Id WHERE car_makers.Maker = 'American Motor Company';`
  - F (bỏ K3): `SELECT COUNT(*) FROM car_names AS T1 JOIN car_makers AS T2 ON T1.MakeId = T2.Id WHERE T2.FullName = 'American Motor Company'`
- `dev-0037` concert_singer: List all singer names in concerts in year 2014.
  - A: `SELECT DISTINCT s.Name FROM singer s JOIN singer_in_concert sic ON s.Singer_ID = sic.Singer_ID JOIN concert c ON sic.concert_ID = c.concert_ID WHERE c.Year = '2014';`
  - F (bỏ K3): `SELECT s.Name FROM singer s JOIN singer_in_concert sic ON s.Singer_ID = sic.Singer_ID JOIN concert c ON sic.concert_ID = c.concert_ID WHERE c.Year = 2014`
- `dev-0924` dog_kennels: Which dogs have not cost their owner more than 1000 for treatment ? List the dog names .
  - A: `SELECT d.name FROM Dogs d JOIN Treatments t ON d.dog_id = t.dog_id GROUP BY d.dog_id, d.name HAVING SUM(t.cost_of_treatment) <= 1000 LIMIT 100;`
  - F (bỏ K3): `SELECT d.name FROM Dogs d WHERE d.dog_id NOT IN ( SELECT t.dog_id FROM Treatments t GROUP BY t.dog_id HAVING SUM(t.cost_of_treatment) > 1000 )`
- `dev-0934` dog_kennels: What is the name of the breed with the most dogs?
  - A: `SELECT breed_name FROM Dogs JOIN Breeds ON Dogs.breed_code = Breeds.breed_code WHERE abandoned_yn = 'N' GROUP BY breed_name ORDER BY COUNT(*) DESC LIMIT 1;`
  - F (bỏ K3): `SELECT breed_name FROM Dogs AS D JOIN Breeds AS B ON D.breed_code = B.breed_code GROUP BY breed_name ORDER BY count(*) DESC LIMIT 1`
- `dev-0957` dog_kennels: Find the first names of owners living in Virginia and the names of dogs they own.
  - A: `SELECT o.first_name, d.name FROM Owners o JOIN Dogs d ON o.owner_id = d.owner_id WHERE o.state = 'VA';`
  - F (bỏ K3): `SELECT o.first_name, d.name FROM Owners o JOIN Dogs d ON o.owner_id = d.owner_id WHERE o.state = 'Virginia' LIMIT 100;`
- `dev-0276` employee_hire_evaluation: Which shops' number products is above the average? Give me the shop names.
  - A: `SELECT AVG(Number_products) AS avg_products FROM shop;`
  - F (bỏ K3): `SELECT name FROM shop WHERE number_products > (SELECT avg(number_products) FROM shop)`
- `dev-0218` flight_2: Return the number of United Airlines flights leaving from AHD Airport.
  - A: `no query`
  - F (bỏ K3): `SELECT COUNT(*) FROM flights JOIN airlines ON flights.Airline = airlines.uid JOIN airports ON flights.SourceAirport = airports.AirportCode WHERE airlines.Airline = 'United Airlines' AND airports.AirportCode = 'AHD';`
- `dev-0245` flight_2: What are flight numbers of Airline "United Airlines"?
  - A: `SELECT "FlightNo" FROM "flights" JOIN "airlines" ON "flights"."Airline" = "airlines"."uid" WHERE "Airline" = 'United Airlines' LIMIT 100;`
  - F (bỏ K3): `SELECT T2.FlightNo FROM airlines AS T1 JOIN flights AS T2 ON T1.uid = T2.Airline WHERE T1.Airline = 'United Airlines'`
- `dev-0422` museum_visit: What is the name of the museum that had no visitor yet?
  - A: `no query`
  - F (bỏ K3): `SELECT Name FROM museum WHERE Museum_ID NOT IN (SELECT DISTINCT Museum_ID FROM visit)`
- `dev-0897` network_1: What are the names of students who have no friends?
  - A: `SELECT name FROM Highschooler WHERE ID NOT IN (SELECT friend_id FROM Friend);`
  - F (bỏ K3): `SELECT name FROM Highschooler WHERE ID NOT IN (SELECT student_id FROM Friend)`
- `dev-0053` pets_1: Find the number of dog pets that are raised by female students (with sex F).
  - A: `SELECT COUNT(*) AS Num_Dog_Pets FROM Has_Pet HP JOIN Student S ON HP.StuID = S.StuID JOIN Pets P ON HP.PetID = P.PetID WHERE S.Sex = 'F' AND P.PetType = 'Dog';`
  - F (bỏ K3): `SELECT COUNT(*) FROM Has_Pet AS HP JOIN Student AS S ON HP.StuID = S.StuID JOIN Pets AS P ON HP.PetID = P.PetID WHERE S.Sex = 'F' AND P.PetType = 'dog';`
- `dev-0054` pets_1: How many dog pets are raised by female students?
  - A: `SELECT COUNT(*) FROM Student WHERE Sex = 'F';`
  - F (bỏ K3): `SELECT count(*) FROM Student AS T1 JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID JOIN Pets AS T3 ON T3.PetID = T2.PetID WHERE T1.Sex = 'F' AND T3.PetType = 'dog';`
- `dev-0058` pets_1: What are the first names of every student who has a cat or dog as a pet?
  - A: `no query`
  - F (bỏ K3): `SELECT DISTINCT T1.Fname FROM Student AS T1 JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID JOIN Pets AS T3 ON T2.PetID = T3.PetID WHERE T3.PetType IN ('cat', 'dog')`
- `dev-0075` pets_1: Find the first name and age of students who have a pet.
  - A: `SELECT s.Fname, s.Age FROM Student s JOIN Has_Pet hp ON s.StuID = hp.StuID;`
  - F (bỏ K3): `SELECT DISTINCT T1.Fname, T1.age FROM Student AS T1 JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID`
- `dev-0077` pets_1: Find the id of the pet owned by student whose last name is ‘Smith’.
  - A: `no query`
  - F (bỏ K3): `SELECT T2.PetID FROM Student AS T1 JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID WHERE T1.LName = 'Smith'`
- `dev-0084` pets_1: What is the last name of the student who has a cat that is 3 years old?
  - A: `no query`
  - F (bỏ K3): `SELECT T1.LName FROM Student AS T1 JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID JOIN Pets AS T3 ON T2.PetID = T3.PetID WHERE T3.PetType = 'cat' AND T3.pet_age = 3;`
- `dev-0665` poker_player: What is the birth date of the poker player with the lowest earnings?
  - A: `no query`
  - F (bỏ K3): `SELECT T2.Birth_Date FROM poker_player AS T1 JOIN people AS T2 ON T1.People_ID = T2.People_ID ORDER BY T1.Earnings ASC LIMIT 1`
- `dev-0666` poker_player: Return the birth date of the poker player with the lowest earnings.
  - A: `no query`
  - F (bỏ K3): `SELECT T2.Birth_Date FROM poker_player AS T1 JOIN people AS T2 ON T1.People_ID = T2.People_ID ORDER BY T1.Earnings ASC LIMIT 1`
- `dev-0668` poker_player: Return the money rank of the poker player with the greatest height.
  - A: `no query`
  - F (bỏ K3): `SELECT T2.Money_Rank FROM people AS T1 JOIN poker_player AS T2 ON T1.People_ID = T2.People_ID ORDER BY T1.Height DESC LIMIT 1`
- `dev-0512` student_transcripts_tracking: What are the descriptions for all the math courses?
  - A: `SELECT course_description FROM Courses WHERE course_name LIKE '%Math%';`
  - F (bỏ K3): `SELECT course_description FROM Courses WHERE course_name LIKE '%Math%' OR course_name LIKE '%math%'`
- `dev-0537` student_transcripts_tracking: Find the kind of program which most number of students are enrolled in?
  - A: `no query`
  - F (bỏ K3): `SELECT dp.degree_summary_name, COUNT(se.student_id) AS student_count FROM Degree_Programs dp JOIN Student_Enrolment se ON dp.degree_program_id = se.degree_program_id GROUP BY dp.degree_summary_name ORDER BY student_count`
- `dev-0538` student_transcripts_tracking: What is the degree summary name that has the most number of students enrolled?
  - A: `no query`
  - F (bỏ K3): `SELECT dp.degree_summary_name FROM Degree_Programs dp JOIN Student_Enrolment se ON dp.degree_program_id = se.degree_program_id GROUP BY dp.degree_summary_name ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0543` student_transcripts_tracking: Which semesters do not have any student enrolled? List the semester name.
  - A: `no query`
  - F (bỏ K3): `SELECT semester_name FROM Semesters WHERE semester_id NOT IN (SELECT semester_id FROM Student_Enrolment);`
- `dev-0545` student_transcripts_tracking: What are all the course names of the courses which ever have students enrolled in?
  - A: `no query`
  - F (bỏ K3): `SELECT DISTINCT t2.course_name FROM Student_Enrolment_Courses AS t1 JOIN Courses AS t2 ON t1.course_id = t2.course_id`
- `dev-0555` student_transcripts_tracking: Who is the first student to register? List the first name, middle name and last name.
  - A: `no query`
  - F (bỏ K3): `SELECT first_name, middle_name, last_name FROM Students ORDER BY date_first_registered ASC LIMIT 1`
- `dev-0556` student_transcripts_tracking: What is the first, middle, and last name of the first student to register?
  - A: `no query`
  - F (bỏ K3): `SELECT first_name, middle_name, last_name FROM Students ORDER BY date_first_registered ASC LIMIT 1`
- `dev-0557` student_transcripts_tracking: Who is the earliest graduate of the school? List the first name, middle name and last name.
  - A: `no query`
  - F (bỏ K3): `SELECT first_name, middle_name, last_name FROM Students ORDER BY date_left ASC LIMIT 1;`
- `dev-0569` student_transcripts_tracking: What is the last transcript release date?
  - A: `no query`
  - F (bỏ K3): `SELECT transcript_date FROM Transcripts ORDER BY transcript_date DESC LIMIT 1`
- `dev-0570` student_transcripts_tracking: When was the last transcript released?
  - A: `no query`
  - F (bỏ K3): `SELECT transcript_date FROM Transcripts ORDER BY transcript_date DESC LIMIT 1`
- `dev-0577` student_transcripts_tracking: How many different addresses do the students currently live?
  - A: `no query`
  - F (bỏ K3): `SELECT count(DISTINCT current_address_id) FROM Students`
- `dev-0579` student_transcripts_tracking: List all the student details in reversed lexicographical order.
  - A: `no query`
  - F (bỏ K3): `SELECT other_student_details FROM Students ORDER BY other_student_details DESC LIMIT 100;`
- `dev-0590` tvshow: What is the number of cartoones written by Joseph Kuhr?
  - A: `no query`
  - F (bỏ K3): `SELECT COUNT(*) FROM Cartoon WHERE Written_by LIKE '%Joseph Kuhr%'`
- `dev-0638` tvshow: What is the series name and country of all TV channels that are playing cartoons directed by Ben Jones and cartoons directed by Michael Chang?
  - A: `SELECT DISTINCT "series_name", "Country" FROM "TV_Channel" JOIN "Cartoon" ON "TV_Channel"."id" = "Cartoon"."Channel" WHERE "Directed_by" IN ('Ben Jones', 'Michael Chang');`
  - F (bỏ K3): `SELECT T1.series_name, T1.Country FROM TV_Channel AS T1 JOIN Cartoon AS T2 ON T1.id = T2.Channel WHERE T2.directed_by IN ('Ben Jones', 'Michael Chang') GROUP BY T1.series_name, T1.Country HAVING COUNT(DISTINCT T2.directe`
- `dev-0711` world_1: What region is Kabul in?
  - A: `SELECT Name FROM country WHERE Capital = (SELECT ID FROM city WHERE Name = 'Kabul');`
  - F (bỏ K3): `SELECT T1.Region FROM country AS T1 JOIN city AS T2 ON T1.Code = T2.CountryCode WHERE T2.Name = 'Kabul'`
- `dev-0753` world_1: Which regions speak Dutch or English?
  - A: `SELECT DISTINCT T1.Region FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language IN ('Dutch', 'English') AND T2.IsOfficial = 'T';`
  - F (bỏ K3): `SELECT DISTINCT T2.Region FROM countrylanguage AS T1 JOIN country AS T2 ON T1.CountryCode = T2.Code WHERE T1.Language = 'Dutch' OR T1.Language = 'English';`
- `dev-0764` world_1: What is average life expectancy in the countries where English is not the official language?
  - A: `SELECT AVG(T1.LifeExpectancy) AS AvgLifeExpectancy FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English' AND T2.IsOfficial = 'F';`
  - F (bỏ K3): `SELECT AVG(LifeExpectancy) FROM country WHERE Code NOT IN ( SELECT CountryCode FROM countrylanguage WHERE Language = 'English' AND IsOfficial = 'T' );`
- `dev-0776` world_1: Which Asian countries have a population that is larger than any country in Africa?
  - A: `no query`
  - F (bỏ K3): `SELECT Name FROM country WHERE Continent = 'Asia' AND Population > (SELECT MAX(Population) FROM country WHERE Continent = 'Africa')`
- `dev-0782` world_1: What are the codes of the countries that do not speak English and whose government forms are not Republic?
  - A: `SELECT Code FROM country WHERE Code NOT IN ( SELECT CountryCode FROM countrylanguage WHERE Language = 'English' AND IsOfficial = 'T' ) AND GovernmentForm != 'Republic';`
  - F (bỏ K3): `SELECT Code FROM country WHERE Code NOT IN (SELECT CountryCode FROM countrylanguage WHERE Language = 'English') AND GovernmentForm != 'Republic'`
- `dev-0793` world_1: What are the names of countries that speak more than 2 languages, as well as how many languages they speak?
  - A: `SELECT c.Name, COUNT(cl.Language) AS LanguageCount FROM country c JOIN countrylanguage cl ON c.Code = cl.CountryCode GROUP BY c.Name HAVING COUNT(cl.Language) > 2 LIMIT 100;`
  - F (bỏ K3): `SELECT T1.Name, COUNT(T2.Language) AS LanguageCount FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode GROUP BY T1.Name HAVING COUNT(T2.Language) > 2`
- `dev-0435` wta_1: Find the average age of losers and winners of all matches.
  - A: `SELECT AVG(loser_age) AS avg_loser_age FROM matches;`
  - F (bỏ K3): `SELECT avg(loser_age) AS avg_loser_age, avg(winner_age) AS avg_winner_age FROM matches`
- `dev-0447` wta_1: List the names of all winners who played in both 2013 and 2016.
  - A: `SELECT winner_name FROM matches WHERE year = 2013 GROUP BY winner_name; 2. Winners in 2016: SELECT winner_name FROM matches WHERE year = 2016 GROUP BY winner_name; 3. Winners in both 2013 and 2016: SELECT winner_name FRO`
  - F (bỏ K3): `SELECT T1.winner_name FROM matches AS T1 JOIN players AS T2 ON T2.player_id = T1.winner_id WHERE T1.year = 2013 INTERSECT SELECT T1.winner_name FROM matches AS T1 JOIN players AS T2 ON T2.player_id = T1.winner_id WHERE T`
- `dev-0474` wta_1: How many players are from each country?
  - A: `SELECT "country_code", COUNT(*) AS "player_count" FROM "players" GROUP BY "country_code" ORDER BY "player_count" DESC LIMIT 100;`
  - F (bỏ K3): `SELECT country_code, COUNT(*) FROM players GROUP BY country_code`
- `dev-0488` wta_1: What is the first name, country code, and birth date of the player with the most winner rank points across all matches?
  - A: `SELECT winner_id, SUM(winner_rank_points) AS total_rank_points FROM matches GROUP BY winner_id ORDER BY total_rank_points DESC LIMIT 1;`
  - F (bỏ K3): `SELECT T1.first_name, T1.country_code, T1.birth_date FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id GROUP BY T1.player_id, T1.first_name, T1.country_code, T1.birth_date ORDER BY SUM(T2.winner_rank_p`

**Right in A, wrong in F (bỏ K3)** (31)

- `dev-0096` car_1: What is the model of the car with the smallest amount of horsepower?
  - A: `SELECT Model FROM car_names WHERE MakeId = (SELECT Id FROM cars_data WHERE Horsepower <> '' ORDER BY Horsepower ASC LIMIT 1)`
  - F (bỏ K3): `SELECT Model FROM car_names WHERE MakeId = (SELECT MakeId FROM cars_data ORDER BY Horsepower ASC LIMIT 1)`
- `dev-0105` car_1: How many car makers are there in each continents? List the continent name and the count.
  - A: `SELECT c."Continent", COUNT(cm."Id") AS "Car Maker Count" FROM "continents" c JOIN "countries" co ON c."ContId" = co."Continent" JOIN "car_makers" cm ON co."CountryId" = cm."Country" GROUP BY c."Continent" ORDER BY "Car `
  - F (bỏ K3): `SELECT T2.Continent, COUNT(DISTINCT T1.Id) AS Car_Maker_Count FROM car_makers AS T1 JOIN continents AS T2 ON T1.Country = T2.ContId GROUP BY T2.Continent`
- `dev-0174` car_1: What are the names of the countries with no car makers?
  - A: `SELECT CountryName FROM countries WHERE CountryId NOT IN (SELECT CAST(Country AS BIGINT) FROM car_makers);`
  - F (bỏ K3): `no query`
- `dev-0019` concert_singer: What is the name and capacity for the stadium with the highest average attendance?
  - A: `SELECT "Name", "Capacity" FROM "stadium" ORDER BY "Average" DESC LIMIT 1;`
  - F (bỏ K3): `SELECT Name, Average FROM stadium ORDER BY Average DESC LIMIT 1`
- `dev-0039` concert_singer: what is the name and nation of the singer who have a song having 'Hey' in its name?
  - A: `SELECT Name, Country FROM singer WHERE Song_Name LIKE '%Hey%';`
  - F (bỏ K3): `no query`
- `dev-0044` concert_singer: What are the number of concerts that occurred in the stadium with the largest capacity ?
  - A: `SELECT COUNT(*) AS concert_count FROM concert JOIN stadium ON concert.Stadium_ID = stadium.Stadium_ID WHERE stadium.Capacity = (SELECT MAX(Capacity) FROM stadium);`
  - F (bỏ K3): `SELECT Stadium_ID FROM stadium ORDER BY Capacity DESC LIMIT 1`
- `dev-0399` course_teach: Show names of teachers and the courses they are arranged to teach.
  - A: `SELECT T3.Name, T1.Course FROM course AS T1 JOIN course_arrange AS T2 ON T1.Course_ID = T2.Course_ID JOIN teacher AS T3 ON T2.Teacher_ID = T3.Teacher_ID`
  - F (bỏ K3): `SELECT T2.Name, T1.Course FROM course_arrange AS T1 JOIN course AS T3 ON T1.Course_ID = T3.Course_ID JOIN teacher AS T2 ON T1.Teacher_ID = T2.Teacher_ID`
- `dev-0401` course_teach: Show names of teachers and the courses they are arranged to teach in ascending alphabetical order of the teacher's name.
  - A: `SELECT T3.Name, T1.Course FROM course AS T1 JOIN course_arrange AS T2 ON T1.Course_ID = T2.Course_ID JOIN teacher AS T3 ON T2.Teacher_ID = T3.Teacher_ID ORDER BY T3.Name ASC;`
  - F (bỏ K3): `SELECT T2.Name, T1.Course FROM course_arrange AS T1 JOIN course AS T3 ON T1.Course_ID = T3.Course_ID JOIN teacher AS T2 ON T1.Teacher_ID = T2.Teacher_ID ORDER BY T2.Name ASC`
- `dev-0403` course_teach: Show the name of the teacher for the math course.
  - A: `SELECT T3.Name FROM course AS T1 JOIN course_arrange AS T2 ON T1.Course_ID = T2.Course_ID JOIN teacher AS T3 ON T2.Teacher_ID = T3.Teacher_ID WHERE T1.Course = 'Math' LIMIT 100;`
  - F (bỏ K3): `SELECT T2.Name FROM course AS T1 JOIN teacher AS T2 ON T1.Course_ID = T2.Teacher_ID WHERE T1.Course = 'Math'`
- `dev-0410` course_teach: What are the names of the teachers whose courses have not been arranged?
  - A: `SELECT Name FROM teacher WHERE Teacher_ID NOT IN (SELECT Teacher_ID FROM course_arrange);`
  - F (bỏ K3): `no query`
- `dev-0356` cre_Doc_Template_Mgt: Return the ids corresponding to templates with the description 'Presentation'.
  - A: `SELECT "Template_ID" FROM "Templates" JOIN "Ref_Template_Types" ON "Templates"."Template_Type_Code" = "Ref_Template_Types"."Template_Type_Code" WHERE "Ref_Template_Types"."Template_Type_Description" = 'Presentation';`
  - F (bỏ K3): `SELECT Template_Type_Code FROM Ref_Template_Types WHERE Template_Type_Description = 'Presentation'`
- `dev-0919` dog_kennels: Find the states where both owners and professionals live.
  - A: `SELECT state FROM Owners INTERSECT SELECT state FROM Professionals;`
  - F (bỏ K3): `SELECT DISTINCT state FROM Owners -- States where professionals live: SELECT DISTINCT state FROM Professionals -- States where both owners and professionals live: SELECT state FROM Owners INTERSECT SELECT state FROM Prof`
- `dev-0926` dog_kennels: Which first names are used for professionals or owners but are not used as dog names?
  - A: `SELECT DISTINCT first_name FROM Owners UNION SELECT DISTINCT first_name FROM Professionals EXCEPT SELECT DISTINCT name FROM Dogs LIMIT 100;`
  - F (bỏ K3): `no query`
- `dev-0927` dog_kennels: Find the first names that are used for professionals or owners but are not used as dog names.
  - A: `SELECT DISTINCT first_name FROM Owners UNION SELECT DISTINCT first_name FROM Professionals;`
  - F (bỏ K3): `no query`
- `dev-0181` flight_2: What is the abbreviation of Airline "JetBlue Airways"?
  - A: `SELECT "Abbreviation" FROM "airlines" WHERE "Airline" = 'JetBlue Airways';`
  - F (bỏ K3): `no query`
- `dev-0195` flight_2: How many airlines are from USA?
  - A: `SELECT COUNT(*) FROM airlines WHERE Country = 'USA';`
  - F (bỏ K3): `SELECT count(*) FROM airlines WHERE Country = 'United States'`
- `dev-0895` network_1: What are the ids of high school students who do not have friends?
  - A: `SELECT ID FROM Highschooler WHERE ID NOT IN (SELECT student_id FROM Friend);`
  - F (bỏ K3): `no query`
- `dev-0915` network_1: What is the average grade of students who have friends?
  - A: `SELECT AVG(grade) AS avg_grade FROM Highschooler WHERE ID IN (SELECT student_id FROM Friend);`
  - F (bỏ K3): `SELECT avg(Highschooler.grade) FROM Highschooler JOIN Friend ON Highschooler.ID = Friend.student_id`
- `dev-0854` orchestra: List the names of orchestras that have no performance.
  - A: `SELECT Orchestra FROM orchestra WHERE Orchestra_ID NOT IN (SELECT Orchestra_ID FROM performance);`
  - F (bỏ K3): `no query`
- `dev-0855` orchestra: What are the orchestras that do not have any performances?
  - A: `SELECT Orchestra FROM orchestra WHERE Orchestra_ID NOT IN (SELECT Orchestra_ID FROM performance);`
  - F (bỏ K3): `no query`
- `dev-0532` student_transcripts_tracking: What is the department description for the one whose name has the word computer?
  - A: `SELECT department_description FROM Departments WHERE department_name LIKE '%computer%';`
  - F (bỏ K3): `no query`
- `dev-0623` tvshow: What is the TV Channel of TV series with Episode "A Love of a Lifetime"? List the TV Channel's series name.
  - A: `SELECT "series_name" FROM "TV_Channel" JOIN "TV_series" ON "TV_Channel"."id" = "TV_series"."Channel" WHERE "Episode" = 'A Love of a Lifetime';`
  - F (bỏ K3): `SELECT "Channel" FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime'`
- `dev-0625` tvshow: List the Episode of all  TV series showed on TV Channel with series name "Sky Radio".
  - A: `SELECT T2.Episode FROM TV_Channel AS T1 JOIN TV_series AS T2 ON T1.id = T2.Channel WHERE T1.series_name = 'Sky Radio';`
  - F (bỏ K3): `SELECT Episode FROM TV_series WHERE Channel = 'Sky Radio'`
- `dev-0633` tvshow: which countries' tv channels are playing some cartoon written by Todd Casey?
  - A: `SELECT DISTINCT T1.Country FROM TV_Channel AS T1 JOIN Cartoon AS T2 ON T1.id = T2.Channel WHERE T2.Written_by = 'Todd Casey';`
  - F (bỏ K3): `no query`
- `dev-0643` tvshow: find the id of tv channels that do not play any cartoon directed by Ben Jones.
  - A: `SELECT id FROM TV_Channel WHERE id NOT IN ( SELECT Channel FROM Cartoon WHERE Directed_by = 'Ben Jones' );`
  - F (bỏ K3): `no query`
- `dev-0644` tvshow: What are the ids of the TV channels that do not have any cartoons directed by Ben Jones?
  - A: `SELECT id FROM TV_Channel WHERE id NOT IN ( SELECT Channel FROM Cartoon WHERE Directed_by = 'Ben Jones' );`
  - F (bỏ K3): `no query`
- `dev-0727` world_1: Give the total surface area covered by countries in Asia or Europe.
  - A: `SELECT SUM(SurfaceArea) AS TotalSurfaceArea FROM country WHERE Continent IN ('Asia', 'Europe');`
  - F (bỏ K3): `SELECT sum(SurfaceArea) FROM country WHERE Region = 'Asia' OR Region = 'Europe'`
- `dev-0730` world_1: What is the average GNP and total population in all nations whose government is US territory?
  - A: `SELECT AVG(GNP) AS Average_GNP, SUM(Population) AS Total_Population FROM country WHERE GovernmentForm = 'US Territory';`
  - F (bỏ K3): `SELECT avg(GNP), sum(Population) FROM country WHERE GovernmentForm = 'US territory'`
- `dev-0748` world_1: What are the names of nations where both English and French are official languages?
  - A: `SELECT c.Name FROM country c JOIN countrylanguage cl ON c.Code = cl.CountryCode WHERE cl.Language = 'English' AND cl.IsOfficial = 'T' INTERSECT SELECT c.Name FROM country c JOIN countrylanguage cl ON c.Code = cl.CountryC`
  - F (bỏ K3): `no query`
- `dev-0814` world_1: Which language is spoken by the largest number of countries?
  - A: `SELECT Language FROM countrylanguage GROUP BY Language ORDER BY COUNT(DISTINCT CountryCode) DESC LIMIT 1;`
  - F (bỏ K3): `SELECT Language FROM countrylanguage WHERE Percentage = (SELECT MAX(Percentage) FROM countrylanguage)`
- `dev-0452` wta_1: What are the first names and country codes for players who won both the WTA Championships and the Australian Open?
  - A: `SELECT DISTINCT p.first_name, p.last_name, p.country_code FROM players p JOIN matches m ON p.player_id = m.winner_id WHERE m.tourney_name IN ('WTA Championships', 'Australian Open') GROUP BY p.player_id, p.first_name, p.`
  - F (bỏ K3): `no query`

