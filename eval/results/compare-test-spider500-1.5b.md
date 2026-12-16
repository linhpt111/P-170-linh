# A vs F (cấu hình chốt)

- A: ollama:qwen2.5-coder:1.5b, Spider dev, 500 of 800 eligible questions (seed 2026, sample-heldout.json), 2026-12-14T07:51:42.956Z
- F (cấu hình chốt): ollama:qwen2.5-coder:1.5b, Spider dev, 500 of 800 eligible questions (seed 2026, sample-heldout.json), 2026-12-14T11:36:07.523Z
- Questions scored in both runs: 500

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | F (cấu hình chốt) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (500) | 295/500 (59.0%)<br>95% CI 54.6–63.2% | 332/500 (66.4%)<br>95% CI 62.1–70.4% | +7.4 pts<br>(+3.9 to +10.8) | 22 / 59 | <0.001 |
| Gold query joins tables (171) | 63/171 (36.8%)<br>95% CI 30.0–44.3% | 73/171 (42.7%)<br>95% CI 35.5–50.2% | +5.8 pts<br>(-0.7 to +12.2) | 11 / 21 | 0.110 |
| Gold query on one table (329) | 232/329 (70.5%)<br>95% CI 65.4–75.2% | 259/329 (78.7%)<br>95% CI 74.0–82.8% | +8.2 pts<br>(+4.1 to +12.3) | 11 / 38 | <0.001 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | F (cấu hình chốt) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (500) | 306/500 (61.2%)<br>95% CI 56.9–65.4% | 338/500 (67.6%)<br>95% CI 63.4–71.6% | +6.4 pts<br>(+2.9 to +9.8) | 23 / 55 | <0.001 |
| Gold query joins tables (171) | 67/171 (39.2%)<br>95% CI 32.2–46.7% | 75/171 (43.9%)<br>95% CI 36.6–51.4% | +4.6 pts<br>(-2.0 to +11.3) | 13 / 21 | 0.229 |
| Gold query on one table (329) | 239/329 (72.6%)<br>95% CI 67.6–77.2% | 263/329 (79.9%)<br>95% CI 75.3–83.9% | +7.3 pts<br>(+3.4 to +11.1) | 10 / 34 | <0.001 |

| Measure | A | F (cấu hình chốt) |
|---|---|---|
| First query failed | 79 | 42 |
| – ambiguous column | 2 | 0 |
| – column or table not where the query looks | 70 | 39 |
| – no query | 6 | 6 |
| – other error | 7 | 3 |
| Right after the repair round | 20 | 12 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4318 (≈1080) |
| Time per answer, median | 1.7 s | 23.1 s |

**Right in F (cấu hình chốt), wrong in A** (55)

- `dev-0498` battle_death: What are the different ids and names of the battles that lost any 'Brig' type shipes?
  - A: `SELECT b.id, b.name FROM battle b JOIN ship s ON b.lost_in_battle = s.id WHERE s.ship_type = 'Brig'`
  - F (cấu hình chốt): `-- 1. List different ids and names of battles that lost any 'Brig' type ships SELECT DISTINCT T1.id , T1.name FROM battle AS T1 JOIN ship AS T2 ON T1.id = T2.lost_in_battle WHERE T2.ship_type = 'Brig'`
- `dev-0503` battle_death: How many battles did not lose any ship with tonnage '225'?
  - A: `SELECT COUNT(*) FROM battle AS T1 INNER JOIN ship AS T2 ON T1.lost_in_battle = T2.id WHERE T2.tonnage = '225'`
  - F (cấu hình chốt): `-- Step 1: Find the battles where the ship with the tonnage '225' is involved WITH involved_battles AS ( SELECT id FROM ship WHERE tonnage = '225' ) -- Step 2: Filter the battles where the ship with the tonnage '225' did`
- `dev-0141` car_1: Which model has the most version(make) of cars?
  - A: `SELECT Model, COUNT(Maker) as VersionCount FROM car_names JOIN car_makers ON car_names.Make = car_makers.Id GROUP BY Model ORDER BY VersionCount DESC LIMIT 1`
  - F (cấu hình chốt): `SELECT Model FROM car_names GROUP BY Model ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0148` car_1: What is the number of car models created by the car maker American Motor Company?
  - A: `SELECT COUNT(ModelId) FROM model_list WHERE Maker = 'American Motor Company'`
  - F (cấu hình chốt): `-- 1. Number of car models created by American Motor Company SELECT COUNT(Model) FROM model_list AS T1 JOIN car_makers AS T2 ON T1.Maker = T2.Id WHERE T2.FullName = 'American Motor Company';`
- `dev-0162` car_1: What is the number of countries with more than 2 car makers ?
  - A: `SELECT COUNT(DISTINCT Country) FROM countries WHERE Continent IN (SELECT Continent FROM continents WHERE COUNT(Maker) > 2)`
  - F (cấu hình chốt): `SELECT COUNT(CountryName) FROM countries AS T1 INNER JOIN car_makers AS T2 ON T1.CountryId = T2.Country GROUP BY T1.CountryName HAVING COUNT(T2.Maker) > 2;`
- `dev-0006` concert_singer: Show the name and the release year of the song by the youngest singer.
  - A: `SELECT T2.Name, T2.Song_release_year FROM singer AS T1 JOIN singer_in_concert AS T2 ON T1.Singer_ID = T2.Singer_ID WHERE T1.Age = (SELECT MIN(Age) FROM singer) ORDER BY T2.Song_release_year DESC LIMIT 1;`
  - F (cấu hình chốt): `SELECT T1.Song_Name , T1.Song_release_year FROM singer AS T1 JOIN singer_in_concert AS T2 ON T1.Singer_ID = T2.Singer_ID ORDER BY T1.Age LIMIT 1`
- `dev-0043` concert_singer: Find the number of concerts happened in the stadium with the highest capacity .
  - A: `SELECT COUNT(*) FROM stadium WHERE Capacity = (SELECT MAX(Capacity) FROM stadium)`
  - F (cấu hình chốt): `SELECT count(*) FROM concert AS t1 JOIN stadium AS t2 ON t1.stadium_id = t2.stadium_id WHERE t2.capacity = (SELECT max(capacity) FROM stadium)`
- `dev-0410` course_teach: What are the names of the teachers whose courses have not been arranged?
  - A: `SELECT T2.Name FROM teacher AS T1 LEFT JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID WHERE T2.Course_ID IS NULL`
  - F (cấu hình chốt): `SELECT T1.Name FROM teacher AS T1 LEFT JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID WHERE T2.Course_ID IS NULL`
- `dev-0302` cre_Doc_Template_Mgt: Return the names and template ids for documents that contain the letter w in their description.
  - A: `SELECT T1.Document_Name, T1.Template_ID FROM Documents AS T1 JOIN Paragraphs AS T2 ON T1.Document_ID = T2.Document_ID WHERE T2.Paragraph_Text LIKE '%w%'`
  - F (cấu hình chốt): `SELECT document_name , template_id FROM documents WHERE document_description LIKE '%w%'`
- `dev-0304` cre_Doc_Template_Mgt: Return the document id, template id, and description for the document with the name Robbin CV.
  - A: `SELECT D.Document_ID, T.Template_ID, RT.Template_Type_Description FROM Documents D JOIN Templates T ON D.Template_ID = T.Template_ID JOIN Ref_Template_Types RT ON T.Template_Type_Code = RT.Template_Type_Code WHERE D.Docu`
  - F (cấu hình chốt): `SELECT document_id , template_id , document_description FROM documents WHERE document_name = 'Robbin CV'`
- `dev-0307` cre_Doc_Template_Mgt: How many documents are using the template with type code 'PPT'?
  - A: `SELECT COUNT(DISTINCT Document_ID) FROM Documents WHERE Template_Type_Code = 'PPT'`
  - F (cấu hình chốt): `SELECT COUNT(*) FROM Templates AS T1 INNER JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID WHERE T1.Template_Type_Code = 'PPT'`
- `dev-0333` cre_Doc_Template_Mgt: Show all template type codes with less than three templates.
  - A: `SELECT Template_Type_Code FROM Ref_Template_Types GROUP BY Template_Type_Code HAVING COUNT(*) < 3`
  - F (cấu hình chốt): `SELECT template_type_code FROM Ref_Template_Types WHERE template_type_code IN ( SELECT template_type_code FROM Templates GROUP BY template_type_code HAVING COUNT(*) < 3 )`
- `dev-0339` cre_Doc_Template_Mgt: Show all document names using templates with template type code BK.
  - A: `SELECT T2.Document_Name FROM Ref_Template_Types AS T1 INNER JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T1.Template_Type_Code = 'BK'`
  - F (cấu hình chốt): `SELECT T2.Document_Name FROM Templates AS T1 INNER JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID WHERE T1.Template_Type_Code = 'BK'`
- `dev-0340` cre_Doc_Template_Mgt: What are the names of documents that use templates with the code BK?
  - A: `SELECT T2.Document_Name FROM Ref_Template_Types AS T1 INNER JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code WHERE T1.Template_Type_Code = 'BK'`
  - F (cấu hình chốt): `SELECT T2.Document_Name FROM Templates AS T1 INNER JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID WHERE T1.Template_Type_Code = 'BK'`
- `dev-0363` cre_Doc_Template_Mgt: Show all paragraph ids and texts for the document with name 'Welcome to NY'.
  - A: `SELECT Paragraph_ID, Paragraph_Text FROM Documents WHERE Document_Name = 'Welcome to NY';`
  - F (cấu hình chốt): `SELECT paragraph_id , paragraph_text FROM paragraphs WHERE document_id IN (SELECT document_id FROM documents WHERE document_name = 'Welcome to NY')`
- `dev-0375` cre_Doc_Template_Mgt: What is the document id with least number of paragraphs?
  - A: `SELECT D.Document_ID FROM Documents D JOIN Templates T ON D.Template_ID = T.Template_ID JOIN Paragraphs P ON D.Document_ID = P.Document_ID ORDER BY COUNT(P.Paragraph_ID) ASC LIMIT 1`
  - F (cấu hình chốt): `SELECT document_id FROM paragraphs GROUP BY document_id ORDER BY count(*) LIMIT 1`
- `dev-0380` cre_Doc_Template_Mgt: What are the ids of documents that contain the paragraph text 'Brazil' and 'Ireland'?
  - A: `SELECT D.Document_ID FROM Documents D JOIN Paragraphs P ON D.Document_ID = P.Document_ID WHERE P.Paragraph_Text LIKE '%Brazil%' AND P.Paragraph_Text LIKE '%Ireland%'`
  - F (cấu hình chốt): `SELECT document_id FROM paragraphs WHERE paragraph_text LIKE '%Brazil%' INTERSECT SELECT document_id FROM paragraphs WHERE paragraph_text LIKE '%Ireland%'`
- `dev-0950` dog_kennels: List each owner's first name, last name, and the size of his for her dog.
  - A: `SELECT o.first_name, o.last_name, s.size_description FROM Owners o JOIN Dogs d ON o.owner_id = d.owner_id JOIN Sizes s ON d.size_code = s.size_code ORDER BY o.first_name, o.last_name;`
  - F (cấu hình chốt): `SELECT o.first_name , o.last_name , d.size_code FROM owners AS o JOIN dogs AS d ON o.owner_id = d.owner_id`
- `dev-0957` dog_kennels: Find the first names of owners living in Virginia and the names of dogs they own.
  - A: `SELECT DISTINCT o.first_name, d.name FROM Owners o JOIN Dogs d ON o.owner_id = d.owner_id WHERE o.state = 'VA';`
  - F (cấu hình chốt): `SELECT o.first_name , d.name FROM owners AS o JOIN dogs AS d ON o.owner_id = d.owner_id WHERE o.state = 'Virginia'`
- `dev-0966` dog_kennels: How many dogs went through any treatments?
  - A: `SELECT COUNT(DISTINCT dog_id) FROM Dogs`
  - F (cấu hình chốt): `SELECT count(DISTINCT dog_id) FROM Treatments`
- `dev-0972` dog_kennels: Which owners live in the state whose name contains the substring 'North'? List his first name, last name and email.
  - A: `SELECT DISTINCT o.first_name, o.last_name, o.email_address FROM Owners o JOIN Dogs d ON o.owner_id = d.owner_id JOIN Sizes s ON d.size_code = s.size_code JOIN Breeds b ON d.breed_code = b.breed_code WHERE s.size_descript`
  - F (cấu hình chốt): `SELECT first_name, last_name, email_address FROM owners WHERE state LIKE '%North%'`
- `dev-0269` employee_hire_evaluation: Find the manager name and district of the shop whose number of products is the largest.
  - A: `SELECT T2.Manager_name, T2.District FROM shop AS T1 JOIN hiring AS T2 ON T1.Shop_ID = TRY_CAST(T2.Shop_ID AS BIGINT) ORDER BY T1.Number_products DESC LIMIT 1`
  - F (cấu hình chốt): `SELECT T1.Manager_name , T1.District FROM shop AS T1 JOIN hiring AS T2 ON T1.Shop_ID = T2.Shop_ID WHERE T1.Number_products = ( SELECT MAX(Number_products) FROM shop )`
- `dev-0414` museum_visit: Find the name and membership level of the visitors whose membership level is higher than 4, and sort by their age from old to young.
  - A: `SELECT Name, Level_of_membership FROM visitor WHERE Level_of_membership > 4 ORDER BY Age ASC`
  - F (cấu hình chốt): `SELECT name, level_of_membership FROM visitor WHERE level_of_membership > 4 ORDER BY age DESC`
- `dev-0893` network_1: Count the number of friends Kyle has.
  - A: `SELECT COUNT(friend_id) FROM Friend WHERE friend_id IN (SELECT student_id FROM Highschooler WHERE name = 'Kyle');`
  - F (cấu hình chốt): `SELECT count(*) FROM friend AS T1 JOIN likes AS T2 ON T1.student_id = T2.student_id WHERE T2.liked_id = (SELECT id FROM highschooler WHERE name = 'Kyle')`
- `dev-0912` network_1: How many likes does Kyle have?
  - A: `SELECT COUNT(*) FROM Likes WHERE student_id = 1`
  - F (cấu hình chốt): `SELECT COUNT(T1.liked_id) FROM Likes AS T1 JOIN Highschooler AS T2 ON T1.student_id = T2.ID WHERE T2.name = 'Kyle'`
- `dev-0914` network_1: Find the average grade of all students who have some friends.
  - A: `SELECT AVG(grade) FROM Highschooler AS T1 JOIN Friend AS T2 ON T1.ID = T2.student_id GROUP BY T1.ID HAVING COUNT(T2.friend_id) > 0`
  - F (cấu hình chốt): `SELECT avg(grade) FROM highschooler WHERE id IN (SELECT student_id FROM friend)`
- `dev-0827` orchestra: Return the names of conductors that do not have the nationality "USA".
  - A: `SELECT Name FROM conductor WHERE Nationality != "USA"`
  - F (cấu hình chốt): `SELECT Name FROM conductor WHERE Nationality != 'USA'`
- `dev-0856` orchestra: Show the record companies shared by orchestras founded before 2003 and after 2003.
  - A: `SELECT Record_Company FROM orchestra WHERE Year_of_Founded < 2003 UNION SELECT Record_Company FROM orchestra WHERE Year_of_Founded > 2003`
  - F (cấu hình chốt): `SELECT DISTINCT Record_Company FROM orchestra WHERE Year_of_Founded < 2003 INTERSECT SELECT DISTINCT Record_Company FROM orchestra WHERE Year_of_Founded > 2003`
- `dev-0857` orchestra: What are the record companies that are used by both orchestras founded before 2003 and those founded after 2003?
  - A: `SELECT Record_Company FROM orchestra WHERE Year_of_Founded < 2003 UNION SELECT Record_Company FROM orchestra WHERE Year_of_Founded > 2003`
  - F (cấu hình chốt): `SELECT Record_Company FROM orchestra WHERE Year_of_Founded < 2003 INTERSECT SELECT Record_Company FROM orchestra WHERE Year_of_Founded > 2003`
- `dev-0054` pets_1: How many dog pets are raised by female students?
  - A: `SELECT COUNT(PetID) FROM Pets WHERE PetType = 'Dog' AND StuID IN (SELECT StuID FROM Student WHERE Sex = 'Female')`
  - F (cấu hình chốt): `SELECT COUNT(*) FROM pets AS T1 JOIN has_pet AS T2 ON T1.petid = T2.petid JOIN student AS T3 ON T2.stuid = T3.stuid WHERE T3.sex = 'F' AND T1.pettype = 'dog'`
- `dev-0067` pets_1: Find the type and weight of the youngest pet.
  - A: `SELECT T2.PetType, T2.weight FROM Pets AS T1 INNER JOIN Has_Pet AS T2 ON T1.PetID = T2.PetID ORDER BY T1.Age ASC LIMIT 1`
  - F (cấu hình chốt): `SELECT PetType , weight FROM Pets ORDER BY pet_age LIMIT 1`
- `dev-0068` pets_1: What type of pet is the youngest animal, and how much does it weigh?
  - A: `SELECT T1.PetType, T1.weight FROM Pets AS T1 JOIN Has_Pet AS T2 ON T1.PetID = T2.PetID WHERE T2.StuID = (SELECT StuID FROM Student ORDER BY Age ASC LIMIT 1)`
  - F (cấu hình chốt): `SELECT PetType , weight FROM Pets ORDER BY pet_age LIMIT 1`
- `dev-0659` poker_player: What are the names of poker players?
  - A: `SELECT T1.Name FROM poker_player AS T1 INNER JOIN people AS T2 ON T1.People_ID = T2.People_ID`
  - F (cấu hình chốt): `SELECT T2.Name FROM poker_player AS T1 JOIN people AS T2 ON T1.People_ID = T2.People_ID`
- `dev-0681` poker_player: Show names of people whose nationality is not "Russia".
  - A: `SELECT Name FROM people WHERE Nationality != "Russia"`
  - F (cấu hình chốt): `SELECT Name FROM people WHERE Nationality != 'Russia'`
- `dev-0682` poker_player: What are the names of people who are not from Russia?
  - A: `SELECT Name FROM people WHERE Nationality != "Russia"`
  - F (cấu hình chốt): `SELECT Name FROM people WHERE Nationality != 'Russia'`
- `dev-1006` singer: List the name of singers whose citizenship is not "France".
  - A: `SELECT s.Name FROM singer s WHERE s.Citizenship != "France"`
  - F (cấu hình chốt): `SELECT Name FROM singer WHERE Citizenship != 'France'`
- `dev-1014` singer: Please show the most common citizenship of singers.
  - A: `SELECT Citizenship FROM singer GROUP BY Citizenship ORDER BY COUNT(*) DESC LIMIT 100`
  - F (cấu hình chốt): `SELECT Citizenship FROM singer GROUP BY Citizenship ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0518` student_transcripts_tracking: How many different departments offer degrees?
  - A: `SELECT COUNT(DISTINCT department_id) FROM departments`
  - F (cấu hình chốt): `SELECT count(DISTINCT department_id) FROM degree_programs`
- `dev-0524` student_transcripts_tracking: What are the names and descriptions for all the sections?
  - A: `SELECT s.section_name, c.course_name, c.course_description FROM sections s JOIN courses c ON s.course_id = c.course_id;`
  - F (cấu hình chốt): `SELECT section_name , section_description FROM sections;`
- `dev-0545` student_transcripts_tracking: What are all the course names of the courses which ever have students enrolled in?
  - A: `SELECT DISTINCT T2.course_name FROM students AS T1 INNER JOIN student_enrolment AS T2 ON T1.student_id = T2.student_id`
  - F (cấu hình chốt): `SELECT DISTINCT T1.course_name FROM courses AS T1 JOIN student_enrolment_courses AS T2 ON T1.course_id = T2.course_id`
- `dev-0629` tvshow: Find the production code and channel of the most recently aired cartoon .
  - A: `SELECT Production_code, Channel FROM Cartoon ORDER BY Air_Date DESC LIMIT 1`
  - F (cấu hình chốt): `SELECT production_code , channel FROM cartoon ORDER BY original_air_date DESC LIMIT 1`
- `dev-0630` tvshow: What is the produdction code and channel of the most recent cartoon ?
  - A: `SELECT Production_code, Channel FROM Cartoon ORDER BY Air_Date DESC LIMIT 1`
  - F (cấu hình chốt): `SELECT production_code , channel FROM cartoon ORDER BY original_air_date DESC LIMIT 1`
- `dev-0710` world_1: Which region is the city Kabul located in?
  - A: `SELECT T1.Region FROM city AS T1 INNER JOIN country AS T2 ON T1.CountryCode = T2.Code WHERE T1.Name = 'Kabul'`
  - F (cấu hình chốt): `SELECT T2.Region FROM city AS T1 JOIN country AS T2 ON T1.CountryCode = T2.Code WHERE T1.Name = 'Kabul'`
- `dev-0726` world_1: What is the total surface area of the continents Asia and Europe?
  - A: `SELECT SUM(T1.SurfaceArea) AS TotalSurfaceArea FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.Region IN ('Asia', 'Europe')`
  - F (cấu hình chốt): `SELECT SUM(SurfaceArea) FROM country WHERE Continent IN ('Asia', 'Europe')`
- `dev-0736` world_1: What is the total number of languages used in Aruba?
  - A: `SELECT COUNT(DISTINCT Language) FROM countrylanguage WHERE CountryCode = 'AW'`
  - F (cấu hình chốt): `SELECT count(*) FROM countrylanguage AS T1 JOIN country AS T2 ON T1.CountryCode = T2.Code WHERE T2.Name = 'Aruba'`
- `dev-0746` world_1: What are the names of nations speak both English and French?
  - A: `SELECT T1.Name FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English' AND T2.Language = 'French'`
  - F (cấu hình chốt): `SELECT T1.name FROM country AS T1 JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WHERE T2.language = 'English' INTERSECT SELECT T1.name FROM country AS T1 JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WH`
- `dev-0747` world_1: Give the names of nations that speak both English and French.
  - A: `SELECT T1.Name FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English' AND T2.Language = 'French'`
  - F (cấu hình chốt): `SELECT T1.name FROM country AS T1 JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WHERE T2.language = 'English' INTERSECT SELECT T1.name FROM country AS T1 JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WH`
- `dev-0750` world_1: What is the number of distinct continents where Chinese is spoken?
  - A: `SELECT COUNT(DISTINCT Continent) FROM country WHERE countrylanguage.Language = 'Chinese'`
  - F (cấu hình chốt): `SELECT COUNT(DISTINCT T1.continent) FROM country AS T1 JOIN countrylanguage AS T2 ON T1.code = T2.countrycode WHERE T2.language = 'Chinese'`
- `dev-0762` world_1: Find the name, population and expected life length of asian country with the largest area?
  - A: `SELECT T1.Name, T1.Population, T1.LifeExpectancy FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'Chinese' OR T2.Language = 'Japanese' OR T2.Language = 'Korean' ORDER BY T1.S`
  - F (cấu hình chốt): `SELECT Name , Population , LifeExpectancy FROM country WHERE Continent = 'Asia' ORDER BY SurfaceArea DESC LIMIT 1`
- `dev-0790` world_1: What are the population, name and leader of the country with the largest area?
  - A: `SELECT T1.Name, T1.Capital, T2.HeadOfState FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T1.SurfaceArea = (SELECT MAX(SurfaceArea) FROM country)`
  - F (cấu hình chốt): `SELECT T1.name , T1.Population , T1.HeadOfState FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode ORDER BY T1.SurfaceArea DESC LIMIT 1`
- `dev-0793` world_1: What are the names of countries that speak more than 2 languages, as well as how many languages they speak?
  - A: `SELECT T1.Name, COUNT(T2.Language) AS NumberOfLanguages FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode GROUP BY T1.Name HAVING COUNT(T2.Language) > 2 ORDER BY NumberOfLanguages DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT T1.Name , count(*) FROM country AS T1 JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode GROUP BY T1.Name HAVING count(*) > 2`
- `dev-0814` world_1: Which language is spoken by the largest number of countries?
  - A: `SELECT Language FROM countrylanguage WHERE Percentage = (SELECT MAX(Percentage) FROM countrylanguage)`
  - F (cấu hình chốt): `SELECT Language FROM countrylanguage GROUP BY Language ORDER BY count(*) DESC LIMIT 1`
- `dev-0465` wta_1: Find the name of the winner who has the highest rank points and participated in the Australian Open tourney.
  - A: `SELECT T1.winner_name FROM players AS T1 JOIN matches AS T2 ON T1.player_id = T2.winner_id WHERE T2.tourney_name = 'Australian Open' ORDER BY T1.ranking_points DESC LIMIT 1`
  - F (cấu hình chốt): `SELECT T1.winner_name FROM matches AS T1 JOIN rankings AS T2 ON T1.winner_id = T2.player_id WHERE T1.tourney_name = 'Australian Open' ORDER BY T2.ranking_points DESC LIMIT 1`
- `dev-0467` wta_1: find the names of loser and winner who played in the match with greatest number of minutes.
  - A: `SELECT DISTINCT T1.winner_name, T1.loser_name FROM matches AS T1 JOIN ( SELECT match_num, MAX(minutes) AS max_minutes FROM matches GROUP BY match_num ) AS T2 ON T1.match_num = T2.match_num AND T1.minutes = T2.max_minutes`
  - F (cấu hình chốt): `SELECT T1.loser_name, T1.winner_name FROM matches AS T1 ORDER BY T1.minutes DESC LIMIT 1`
- `dev-0481` wta_1: Find the number of matches happened in each year.
  - A: `SELECT YEAR(tourney_date) AS year, COUNT(*) AS match_count FROM matches GROUP BY YEAR(tourney_date) ORDER BY year;`
  - F (cấu hình chốt): `SELECT year , count(*) FROM matches GROUP BY year`

**Right in A, wrong in F (cấu hình chốt)** (23)

- `dev-0106` car_1: What is the name of each continent and how many car makers are there in each one?
  - A: `SELECT continents.Continent, COUNT(DISTINCT car_makers.Maker) AS CarMakers FROM continents JOIN countries ON continents.ContId = countries.Continent JOIN car_makers ON countries.CountryId = TRY_CAST(car_makers.Country AS`
  - F (cấu hình chốt): `SELECT Continent , count(*) AS CarMakers FROM continents GROUP BY Continent`
- `dev-0040` concert_singer: What is the name and country of origin of every singer who has a song with the word 'Hey' in its title?
  - A: `SELECT Name, Country FROM singer WHERE Song_Name LIKE '%Hey%'`
  - F (cấu hình chốt): `SELECT T1.name , T1.country FROM singer AS T1 JOIN song AS T2 ON T1.singer_name = T2.artist_name WHERE T2.song_name LIKE '%Hey%'`
- `dev-0308` cre_Doc_Template_Mgt: Count the number of documents that use the PPT template type.
  - A: `SELECT COUNT(*) FROM Templates WHERE Template_Type_Code = 'PPT'`
  - F (cấu hình chốt): `SELECT count(*) FROM Templates AS t1 JOIN Ref_Template_Types AS t2 ON t1.template_type_code = t2.template_type_code WHERE t2.template_type_description = 'PPT'`
- `dev-0313` cre_Doc_Template_Mgt: Show ids for all templates that are used by more than one document.
  - A: `SELECT DISTINCT T1.Template_ID FROM Templates AS T1 JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID GROUP BY T1.Template_ID HAVING COUNT(T2.Document_ID) > 1;`
  - F (cấu hình chốt): `SELECT Template_ID FROM Templates GROUP BY Template_ID HAVING COUNT(*) > 1`
- `dev-0353` cre_Doc_Template_Mgt: What are the distinct template type descriptions for the templates ever used by any document?
  - A: `SELECT DISTINCT T1.Template_Type_Description FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code JOIN Documents AS T3 ON T2.Template_ID = T3.Template_ID ORDER BY T1.Templat`
  - F (cấu hình chốt): `SELECT DISTINCT T2.Template_Type_Description FROM Templates AS T1 INNER JOIN Ref_Template_Types AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code`
- `dev-0927` dog_kennels: Find the first names that are used for professionals or owners but are not used as dog names.
  - A: `SELECT DISTINCT first_name FROM Owners WHERE first_name NOT IN (SELECT name FROM Dogs) UNION SELECT DISTINCT first_name FROM Professionals WHERE first_name NOT IN (SELECT name FROM Dogs)`
  - F (cấu hình chốt): `SELECT DISTINCT T1.first_name FROM Owners AS T1 LEFT JOIN Dogs AS T2 ON T1.owner_id = T2.owner_id WHERE T2.dog_id IS NULL`
- `dev-0287` employee_hire_evaluation: Find the number of employees hired in each shop; show the shop name as well.
  - A: `SELECT s.Name AS Shop_Name, COUNT(e.Employee_ID) AS Number_of_Employees FROM shop s JOIN hiring h ON s.Shop_ID = h.Shop_ID JOIN employee e ON h.Employee_ID = e.Employee_ID GROUP BY s.Name;`
  - F (cấu hình chốt): `SELECT T1.name , T2.employee_id , T2.start_from , T2.is_full_time FROM shop AS T1 JOIN hiring AS T2 ON T1.shop_id = T2.shop_id GROUP BY T1.name , T2.employee_id , T2.start_from , T2.is_full_time`
- `dev-0288` employee_hire_evaluation: For each shop, return the number of employees working there and the name of the shop.
  - A: `SELECT s.Name, COUNT(e.Employee_ID) AS Number_of_Employees FROM shop s JOIN hiring h ON s.Shop_ID = h.Shop_ID JOIN employee e ON h.Employee_ID = e.Employee_ID GROUP BY s.Name;`
  - F (cấu hình chốt): `SELECT count(*) , name FROM shop GROUP BY name`
- `dev-0257` flight_2: Find the name of airports which do not have any flight in and out.
  - A: `SELECT AirportName FROM airports WHERE AirportCode NOT IN (SELECT SourceAirport FROM flights UNION SELECT DestAirport FROM flights)`
  - F (cấu hình chốt): `SELECT airport_name FROM airports WHERE airport_id NOT IN (SELECT source_airport FROM flights) AND airport_id NOT IN (SELECT dest_airport FROM flights)`
- `dev-0897` network_1: What are the names of students who have no friends?
  - A: `SELECT name FROM Highschooler WHERE ID NOT IN (SELECT student_id FROM Friend)`
  - F (cấu hình chốt): `SELECT T1.name FROM Highschooler AS T1 JOIN Friend AS T2 ON T1.ID = T2.student_id WHERE T1.grade = 10 AND T2.friend_id IN (SELECT student_id FROM Likes WHERE liked_id = T1.ID)`
- `dev-0915` network_1: What is the average grade of students who have friends?
  - A: `SELECT AVG(grade) AS average_grade FROM Highschooler WHERE ID IN (SELECT student_id FROM Friend)`
  - F (cấu hình chốt): `SELECT avg(grade) FROM Highschooler AS T1 INNER JOIN Friend AS T2 ON T1.ID = T2.student_id`
- `dev-0051` pets_1: Find number of pets owned by students who are older than 20.
  - A: `SELECT COUNT(PetID) AS num_pets FROM Has_Pet JOIN Student ON Has_Pet.StuID = Student.StuID WHERE Student.Age > 20;`
  - F (cấu hình chốt): `SELECT count(*) , T1.Lname , T1.Fname FROM student AS T1 JOIN has_pet AS T2 ON T1.stuid = T2.stuid WHERE T1.age > 20 GROUP BY T1.Lname , T1.Fname`
- `dev-0537` student_transcripts_tracking: Find the kind of program which most number of students are enrolled in?
  - A: `SELECT dp.degree_summary_name, COUNT(*) as student_count FROM Degree_Programs dp JOIN Student_Enrolment se ON dp.degree_program_id = se.degree_program_id GROUP BY dp.degree_summary_name ORDER BY student_count DESC LIMIT `
  - F (cấu hình chốt): `SELECT degree_program_id, COUNT(*) as student_count FROM Student_Enrolment GROUP BY degree_program_id ORDER BY student_count DESC LIMIT 1;`
- `dev-0575` student_transcripts_tracking: Find the semester when both Master students and Bachelor students got enrolled in.
  - A: `SELECT T1.semester_id FROM ( SELECT semester_id FROM Student_Enrolment WHERE degree_program_id IN (SELECT degree_program_id FROM Degree_Programs WHERE degree_summary_name = 'Master') ) AS T1 INTERSECT SELECT T2.semester_`
  - F (cấu hình chốt): `SELECT T2.semester_id FROM student_enrolment AS T1 JOIN semesters AS T2 ON T1.semester_id = T2.semester_id WHERE T1.degree_program_id IN (SELECT degree_program_id FROM degree_programs WHERE degree_summary_name = 'Master'`
- `dev-0625` tvshow: List the Episode of all  TV series showed on TV Channel with series name "Sky Radio".
  - A: `SELECT T2.Episode, T1.series_name FROM TV_Channel AS T1 JOIN TV_series AS T2 ON T1.id = T2.Channel WHERE T1.series_name = 'Sky Radio' ORDER BY T2.Episode;`
  - F (cấu hình chốt): `SELECT Episode FROM TV_series WHERE Channel = 'Sky Radio'`
- `dev-0705` world_1: How many countries have governments that are republics?
  - A: `SELECT COUNT(*) FROM country WHERE GovernmentForm = 'Republic';`
  - F (cấu hình chốt): `SELECT count(*) FROM country WHERE governmentform = 'republic'`
- `dev-0707` world_1: How much surface area do the countires in the Carribean cover together?
  - A: `SELECT SUM(SurfaceArea) AS TotalSurfaceArea FROM country WHERE Region = 'Caribbean';`
  - F (cấu hình chốt): `SELECT SUM(T1.SurfaceArea) AS Total_Surface_Area FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language = 'English' AND T1.Continent = 'Caribbean'`
- `dev-0730` world_1: What is the average GNP and total population in all nations whose government is US territory?
  - A: `SELECT AVG(GNP) AS AverageGNP, SUM(Population) AS TotalPopulation FROM country WHERE GovernmentForm = 'US Territory'`
  - F (cấu hình chốt): `SELECT avg(GNP) , sum(Population) FROM country WHERE GovernmentForm = 'US territory'`
- `dev-0753` world_1: Which regions speak Dutch or English?
  - A: `SELECT DISTINCT T1.Region FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language IN ('Dutch', 'English')`
  - F (cấu hình chốt): `SELECT T1.Region FROM country AS T1 INNER JOIN countrylanguage AS T2 ON T1.Code = T2.CountryCode WHERE T2.Language IN ('Dutch', 'English')`
- `dev-0799` world_1: What are the different continents and the total popuation and average life expectancy corresponding to each, for continents that have an average life expectancy less than 72?
  - A: `SELECT Continent, SUM(Population) AS TotalPopulation, AVG(LifeExpectancy) AS AverageLifeExpectancy FROM country WHERE Continent IN ( SELECT Continent FROM country GROUP BY Continent HAVING AVG(LifeExpectancy) < 72 ) GROU`
  - F (cấu hình chốt): `SELECT continent , SUM(population) , AVG(lifeExpectancy) FROM country WHERE lifeExpectancy < 72 GROUP BY continent`
- `dev-0437` wta_1: Find the average rank of winners in all matches.
  - A: `SELECT AVG(winner_rank) AS average_rank FROM matches;`
  - F (cấu hình chốt): `SELECT avg(ranking) FROM matches AS m JOIN rankings AS r ON m.winner_id = r.player_id`
- `dev-0474` wta_1: How many players are from each country?
  - A: `SELECT country_code, COUNT(*) AS player_count FROM players GROUP BY country_code ORDER BY player_count DESC;`
  - F (cấu hình chốt): `SELECT p.country_code , COUNT(*) FROM players p JOIN rankings r ON p.player_id = r.player_id GROUP BY p.country_code`
- `dev-0488` wta_1: What is the first name, country code, and birth date of the player with the most winner rank points across all matches?
  - A: `SELECT p.first_name, p.country_code, p.birth_date FROM players p JOIN ( SELECT winner_id, SUM(winner_rank_points) AS total_rank_points FROM matches GROUP BY winner_id ORDER BY total_rank_points DESC LIMIT 1 ) mr ON p.pla`
  - F (cấu hình chốt): `SELECT T1.first_name , T1.country_code , T1.birth_date FROM players AS T1 JOIN ( SELECT winner_rank_points , T1.player_id FROM matches AS T1 JOIN ( SELECT player_id , SUM(winner_rank_points) AS total_winner_rank_points F`

