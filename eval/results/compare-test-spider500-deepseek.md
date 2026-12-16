# A vs F (cấu hình chốt)

- A: deepseek:deepseek-chat, Spider dev, 500 of 800 eligible questions (seed 2026, sample-heldout.json), 2026-12-14T04:34:11.602Z
- F (cấu hình chốt): deepseek:deepseek-chat, Spider dev, 500 of 800 eligible questions (seed 2026, sample-heldout.json), 2026-12-14T07:12:55.320Z
- Questions scored in both runs: 500

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | F (cấu hình chốt) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (500) | 243/500 (48.6%)<br>95% CI 44.2–53.0% | 401/500 (80.2%)<br>95% CI 76.5–83.5% | +31.5 pts<br>(+27.0 to +35.9) | 11 / 169 | <0.001 |
| Gold query joins tables (171) | 77/171 (45.0%)<br>95% CI 37.8–52.5% | 115/171 (67.3%)<br>95% CI 59.9–73.8% | +22.0 pts<br>(+13.7 to +30.2) | 11 / 49 | <0.001 |
| Gold query on one table (329) | 166/329 (50.5%)<br>95% CI 45.1–55.8% | 286/329 (86.9%)<br>95% CI 82.9–90.2% | +36.3 pts<br>(+31.0 to +41.5) | 0 / 120 | <0.001 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | F (cấu hình chốt) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (500) | 388/500 (77.6%)<br>95% CI 73.7–81.0% | 415/500 (83.0%)<br>95% CI 79.5–86.0% | +5.4 pts<br>(+2.1 to +8.6) | 21 / 48 | 0.002 |
| Gold query joins tables (171) | 115/171 (67.3%)<br>95% CI 59.9–73.8% | 119/171 (69.6%)<br>95% CI 62.3–76.0% | +2.3 pts<br>(-5.1 to +9.7) | 19 / 23 | 0.644 |
| Gold query on one table (329) | 273/329 (83.0%)<br>95% CI 78.5–86.7% | 296/329 (90.0%)<br>95% CI 86.2–92.8% | +6.9 pts<br>(+3.9 to +10.0) | 2 / 25 | <0.001 |

| Measure | A | F (cấu hình chốt) |
|---|---|---|
| First query failed | 0 | 0 |
| – no query | 4 | 5 |
| Right after the repair round | 2 | 1 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 4318 (≈1080) |
| Time per answer, median | 0.7 s | 1.7 s |

**Right in F (cấu hình chốt), wrong in A** (48)

- `dev-0502` battle_death: How many different results are there for the battles?
  - A: `SELECT "result", COUNT(*) AS battle_count FROM "battle" GROUP BY "result" ORDER BY battle_count DESC;`
  - F (cấu hình chốt): `SELECT count(DISTINCT "result") FROM "battle"`
- `dev-0104` car_1: What are the different models for the cards produced after 1980?
  - A: `SELECT DISTINCT "Model", "Year" FROM "car_names" cn JOIN "cars_data" cd ON cn."MakeId" = cd."Id" WHERE cd."Year" > 80 ORDER BY "Year", "Model" LIMIT 100;`
  - F (cấu hình chốt): `SELECT DISTINCT "Model" FROM "car_names" WHERE "MakeId" IN (SELECT "Id" FROM "cars_data" WHERE "Year" > 1980) ORDER BY "Model" LIMIT 100`
- `dev-0121` car_1: What are all the makers and models?
  - A: `SELECT cm."Maker", cm."FullName", ml."Model" FROM "car_makers" cm LEFT JOIN "model_list" ml ON ml."Maker" = cm."Id" ORDER BY cm."Maker", ml."Model" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Maker", "Model" FROM "model_list" ORDER BY "Maker", "Model" LIMIT 100`
- `dev-0141` car_1: Which model has the most version(make) of cars?
  - A: `SELECT "Model", COUNT(*) AS version_count FROM "car_names" GROUP BY "Model" ORDER BY version_count DESC, "Model" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Model", COUNT(DISTINCT "Make") AS make_count FROM "car_names" GROUP BY "Model" ORDER BY make_count DESC LIMIT 1`
- `dev-0152` car_1: What are the different models created by either the car maker General Motors or weighed more than 3500?
  - A: `SELECT DISTINCT cn."Model", cm."Maker", cd."Weight" FROM "car_names" cn JOIN "cars_data" cd ON cd."Id" = cn."MakeId" LEFT JOIN "car_makers" cm ON cm."FullName" = cn."Make" WHERE cm."Maker" = 'General Motors' OR cd."Weigh`
  - F (cấu hình chốt): `SELECT DISTINCT m."Model" FROM "model_list" m JOIN "car_makers" cm ON m."Maker" = cm."Id" LEFT JOIN "car_names" cn ON cn."Model" = m."Model" LEFT JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE cm."Maker" = 'General M`
- `dev-0157` car_1: For model volvo, how many cylinders does the car with the least accelerate have?
  - A: `SELECT cn."Model", cd."Accelerate", cd."Cylinders" FROM "cars_data" cd JOIN "car_names" cn ON cn."MakeId" = cd."Id" WHERE cn."Model" ILIKE '%volvo%' ORDER BY cd."Accelerate" ASC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Cylinders" FROM "cars_data" WHERE "Id" IN ( SELECT "MakeId" FROM "car_names" WHERE "Model" = 'volvo' ) ORDER BY "Accelerate" ASC LIMIT 1`
- `dev-0173` car_1: What are the name of the countries where there is not a single car maker?
  - A: `SELECT c."CountryName" FROM "countries" c LEFT JOIN "car_makers" m ON m."Country" = c."CountryName" WHERE m."Id" IS NULL ORDER BY c."CountryName" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "CountryName" FROM "countries" WHERE "CountryId" NOT IN ( SELECT TRY_CAST("Country" AS BIGINT) FROM "car_makers" WHERE "Country" IS NOT NULL )`
- `dev-0400` course_teach: What is the name of each teacher and what course they teach?
  - A: `SELECT t."Name", c."Course" FROM "teacher" t LEFT JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" LEFT JOIN "course" c ON c."Course_ID" = ca."Course_ID" ORDER BY t."Name", c."Course" LIMIT 100;`
  - F (cấu hình chốt): `SELECT T1."Name", T3."Course" FROM "teacher" AS T1 JOIN "course_arrange" AS T2 ON T1."Teacher_ID" = T2."Teacher_ID" JOIN "course" AS T3 ON T3."Course_ID" = T2."Course_ID" ORDER BY T1."Name" LIMIT 100`
- `dev-0401` course_teach: Show names of teachers and the courses they are arranged to teach in ascending alphabetical order of the teacher's name.
  - A: `SELECT t."Name", c."Course" FROM "teacher" t JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" JOIN "course" c ON c."Course_ID" = ca."Course_ID" ORDER BY t."Name" ASC, c."Course" ASC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "teacher"."Name", "course"."Course" FROM "course_arrange" JOIN "teacher" ON "course_arrange"."Teacher_ID" = "teacher"."Teacher_ID" JOIN "course" ON "course_arrange"."Course_ID" = "course"."Course_ID" ORDER BY "tea`
- `dev-0331` cre_Doc_Template_Mgt: Which template type code has most number of templates?
  - A: `SELECT "Template_Type_Code", COUNT(*) AS template_count FROM "Templates" GROUP BY "Template_Type_Code" ORDER BY template_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Template_Type_Code" FROM "Templates" GROUP BY "Template_Type_Code" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0342` cre_Doc_Template_Mgt: What are the different template type codes, and how many documents use each type?
  - A: `SELECT t."Template_Type_Code", COUNT(DISTINCT d."Document_ID") AS document_count FROM "Templates" t LEFT JOIN "Documents" d ON d."Template_ID" = t."Template_ID" GROUP BY t."Template_Type_Code" ORDER BY document_count DES`
  - F (cấu hình chốt): `SELECT "Template_Type_Code", count(*) AS document_count FROM "Documents" d JOIN "Templates" t ON d."Template_ID" = t."Template_ID" GROUP BY "Template_Type_Code" ORDER BY document_count DESC`
- `dev-0354` cre_Doc_Template_Mgt: Return the different descriptions for templates that have been used in a document.
  - A: `SELECT DISTINCT t."Template_Details" FROM "Templates" t JOIN "Documents" d ON d."Template_ID" = t."Template_ID" WHERE t."Template_Details" IS NOT NULL ORDER BY t."Template_Details" LIMIT 100;`
  - F (cấu hình chốt): `SELECT DISTINCT r."Template_Type_Description" FROM "Ref_Template_Types" r JOIN "Templates" t ON t."Template_Type_Code" = r."Template_Type_Code" JOIN "Documents" d ON d."Template_ID" = t."Template_ID"`
- `dev-0375` cre_Doc_Template_Mgt: What is the document id with least number of paragraphs?
  - A: `SELECT d."Document_ID", COUNT(p."Paragraph_ID") AS paragraph_count FROM "Documents" d LEFT JOIN "Paragraphs" p ON p."Document_ID" = d."Document_ID" GROUP BY d."Document_ID" ORDER BY paragraph_count ASC, d."Document_ID" A`
  - F (cấu hình chốt): `SELECT "Document_ID" FROM "Paragraphs" GROUP BY "Document_ID" ORDER BY count(*) ASC LIMIT 1`
- `dev-0934` dog_kennels: What is the name of the breed with the most dogs?
  - A: `SELECT b."breed_name", COUNT(*) AS dog_count FROM "Dogs" d JOIN "Breeds" b ON b."breed_code" = d."breed_code" GROUP BY b."breed_name" ORDER BY dog_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "breed_name" FROM "Breeds" AS b JOIN "Dogs" AS d ON b."breed_code" = d."breed_code" GROUP BY "breed_name" ORDER BY count(*) DESC LIMIT 1`
- `dev-0953` dog_kennels: What are each owner's first name and their dogs's name?
  - A: `SELECT o."first_name" AS owner_first_name, d."name" AS dog_name FROM "Owners" o LEFT JOIN "Dogs" d ON d."owner_id" = o."owner_id" ORDER BY o."first_name", d."name" LIMIT 100;`
  - F (cấu hình chốt): `SELECT o."first_name", d."name" AS dog_name FROM "Owners" AS o JOIN "Dogs" AS d ON d."owner_id" = o."owner_id" ORDER BY o."first_name", d."name" LIMIT 100`
- `dev-0992` dog_kennels: How much does the most expensive charge type costs?
  - A: `SELECT "charge_type", "charge_amount" FROM "Charges" ORDER BY "charge_amount" DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "charge_type", "charge_amount" FROM "Charges" ORDER BY "charge_amount" DESC LIMIT 1`
- `dev-0993` dog_kennels: What is the charge amount of the most expensive charge type?
  - A: `SELECT "charge_type", "charge_amount" FROM "Charges" ORDER BY "charge_amount" DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "charge_amount" FROM "Charges" ORDER BY "charge_amount" DESC LIMIT 1`
- `dev-0287` employee_hire_evaluation: Find the number of employees hired in each shop; show the shop name as well.
  - A: `SELECT s."Name" AS shop_name, COUNT(h."Employee_ID") AS employee_count FROM "shop" s LEFT JOIN "hiring" h ON s."Shop_ID" = TRY_CAST(h."Shop_ID" AS BIGINT) GROUP BY s."Name" ORDER BY employee_count DESC;`
  - F (cấu hình chốt): `SELECT s."Name", count(*) AS "Employees_hired" FROM "hiring" AS h JOIN "shop" AS s ON s."Shop_ID" = CAST(h."Shop_ID" AS BIGINT) GROUP BY s."Name" ORDER BY "Employees_hired" DESC`
- `dev-0255` flight_2: Find the number of flights landing in the city of Aberdeen or Abilene.
  - A: `SELECT a."City", COUNT(*) AS "Flights" FROM "flights" f JOIN "airports" a ON f."DestAirport" = a."AirportCode" WHERE a."City" IN ('Aberdeen', 'Abilene') GROUP BY a."City" ORDER BY "Flights" DESC;`
  - F (cấu hình chốt): `SELECT count(*) FROM "flights" WHERE "DestAirport" IN ( SELECT "AirportCode" FROM "airports" WHERE "City" IN ('Aberdeen', 'Abilene') )`
- `dev-0256` flight_2: How many flights land in Aberdeen or Abilene?
  - A: `SELECT a."City", COUNT(*) AS "Flights" FROM "flights" f JOIN "airports" a ON f."DestAirport" = a."AirportCode" WHERE a."City" IN ('Aberdeen', 'Abilene') GROUP BY a."City" ORDER BY "Flights" DESC;`
  - F (cấu hình chốt): `SELECT count(*) FROM "flights" WHERE "DestAirport" IN ('Aberdeen', 'Abilene')`
- `dev-0883` network_1: How many friends does each student have?
  - A: `SELECT h."name", COUNT(f."friend_id") AS friend_count FROM "Highschooler" h LEFT JOIN "Friend" f ON h."ID" = f."student_id" GROUP BY h."ID", h."name" ORDER BY friend_count DESC, h."name" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "student_id", count(*) AS friend_count FROM "Friend" GROUP BY "student_id" ORDER BY "student_id" LIMIT 100`
- `dev-0852` orchestra: List the record company shared by the most number of orchestras.
  - A: `SELECT "Record_Company", COUNT(*) AS orchestra_count FROM "orchestra" GROUP BY "Record_Company" ORDER BY orchestra_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Record_Company" FROM "orchestra" GROUP BY "Record_Company" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-0053` pets_1: Find the number of dog pets that are raised by female students (with sex F).
  - A: `SELECT COUNT(*) AS dog_count FROM "Has_Pet" hp JOIN "Pets" p ON hp."PetID" = p."PetID" JOIN "Student" s ON hp."StuID" = s."StuID" WHERE s."Sex" = 'F' AND p."PetType" = 'Dog';`
  - F (cấu hình chốt): `SELECT count(*) FROM "Has_Pet" AS hp JOIN "Pets" AS p ON hp."PetID" = p."PetID" JOIN "Student" AS s ON hp."StuID" = s."StuID" WHERE p."PetType" = 'dog' AND s."Sex" = 'F'`
- `dev-0054` pets_1: How many dog pets are raised by female students?
  - A: `SELECT COUNT(*) AS dog_pets_by_female_students FROM "Has_Pet" hp JOIN "Pets" p ON hp."PetID" = p."PetID" JOIN "Student" s ON hp."StuID" = s."StuID" WHERE p."PetType" = 'Dog' AND s."Sex" = 'F';`
  - F (cấu hình chốt): `SELECT count(*) FROM "Has_Pet" AS hp JOIN "Pets" AS p ON hp."PetID" = p."PetID" JOIN "Student" AS s ON hp."StuID" = s."StuID" WHERE s."Sex" = 'F' AND p."PetType" = 'dog'`
- `dev-0084` pets_1: What is the last name of the student who has a cat that is 3 years old?
  - A: `SELECT s."LName" FROM "Student" s JOIN "Has_Pet" hp ON hp."StuID" = s."StuID" JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE p."PetType" = 'Cat' AND p."pet_age" = 3 LIMIT 100;`
  - F (cấu hình chốt): `SELECT s."LName" FROM "Student" s JOIN "Has_Pet" hp ON hp."StuID" = s."StuID" JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE p."PetType" = 'cat' AND p."pet_age" = 3`
- `dev-1014` singer: Please show the most common citizenship of singers.
  - A: `SELECT "Citizenship", COUNT(*) AS "Singer_Count" FROM "singer" GROUP BY "Citizenship" ORDER BY "Singer_Count" DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Citizenship" FROM "singer" GROUP BY "Citizenship" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-1015` singer: What is the most common singer citizenship ?
  - A: `SELECT "Citizenship", COUNT(*) AS "Singer_Count" FROM "singer" GROUP BY "Citizenship" ORDER BY "Singer_Count" DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Citizenship" FROM "singer" GROUP BY "Citizenship" ORDER BY COUNT(*) DESC LIMIT 1`
- `dev-1024` singer: Show the names of singers and the total sales of their songs.
  - A: `SELECT s."Name", SUM(sg."Sales") AS total_sales FROM "singer" s LEFT JOIN "song" sg ON sg."Singer_ID" = s."Singer_ID" GROUP BY s."Name" ORDER BY total_sales DESC NULLS LAST LIMIT 100;`
  - F (cấu hình chốt): `SELECT "singer"."Name", sum("song"."Sales") AS total_sales FROM "singer" JOIN "song" ON "singer"."Singer_ID" = "song"."Singer_ID" GROUP BY "singer"."Name" ORDER BY total_sales DESC`
- `dev-1025` singer: For each singer name, what is the total sales for their songs?
  - A: `SELECT s."Name", SUM(so."Sales") AS total_sales FROM "singer" s LEFT JOIN "song" so ON so."Singer_ID" = s."Singer_ID" GROUP BY s."Name" ORDER BY total_sales DESC NULLS LAST LIMIT 100;`
  - F (cấu hình chốt): `SELECT "singer"."Name", sum("song"."Sales") AS total_sales FROM "singer" JOIN "song" ON "singer"."Singer_ID" = "song"."Singer_ID" GROUP BY "singer"."Name" ORDER BY total_sales DESC`
- `dev-0520` student_transcripts_tracking: How many different degrees are offered?
  - A: `SELECT COUNT(DISTINCT "degree_program_id") AS degree_count FROM "Degree_Programs";`
  - F (cấu hình chốt): `SELECT count(DISTINCT "degree_summary_name") FROM "Degree_Programs"`
- `dev-0595` tvshow: Which country has the most of TV Channels? List the country and number of TV Channels it has.
  - A: `SELECT "Country", COUNT(*) AS channel_count FROM "TV_Channel" GROUP BY "Country" ORDER BY channel_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Country", count(*) AS channel_count FROM "TV_Channel" GROUP BY "Country" ORDER BY channel_count DESC LIMIT 1`
- `dev-0596` tvshow: What is the country with the most number of TV Channels and how many does it have?
  - A: `SELECT "Country", COUNT(*) AS channel_count FROM "TV_Channel" GROUP BY "Country" ORDER BY channel_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Country", count(*) FROM "TV_Channel" GROUP BY "Country" ORDER BY count(*) DESC LIMIT 1`
- `dev-0613` tvshow: List the Episode of all TV series sorted by rating.
  - A: `SELECT c."series_name", s."Episode", s."Rating" FROM "TV_series" s JOIN "TV_Channel" c ON s."Channel" = c."id" ORDER BY TRY_CAST(s."Rating" AS DOUBLE) DESC NULLS LAST LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Episode" FROM "TV_series" ORDER BY "Rating" LIMIT 100`
- `dev-0629` tvshow: Find the production code and channel of the most recently aired cartoon .
  - A: `SELECT "Title", "Original_air_date", "Production_code", "Channel" FROM "Cartoon" ORDER BY TRY_CAST("Original_air_date" AS DATE) DESC NULLS LAST LIMIT 1;`
  - F (cấu hình chốt): `SELECT "Production_code", "Channel" FROM "Cartoon" ORDER BY "Original_air_date" DESC LIMIT 1`
- `dev-0630` tvshow: What is the produdction code and channel of the most recent cartoon ?
  - A: `SELECT "Title", "Original_air_date", "Production_code", "Channel" FROM "Cartoon" ORDER BY TRY_CAST("Original_air_date" AS DATE) DESC NULLS LAST LIMIT 5;`
  - F (cấu hình chốt): `SELECT "Production_code", "Channel" FROM "Cartoon" ORDER BY "Original_air_date" DESC LIMIT 1`
- `dev-0646` tvshow: What are the package options of all tv channels that are not playing any cartoons directed by Ben Jones?
  - A: `SELECT "series_name", "Package_Option" FROM "TV_Channel" WHERE "series_name" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' ) ORDER BY "series_name" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Package_Option" FROM "TV_Channel" WHERE "id" NOT IN ( SELECT "Channel" FROM "Cartoon" WHERE "Directed_by" = 'Ben Jones' )`
- `dev-0702` world_1: What are the names of all the countries that became independent after 1950?
  - A: `SELECT "Name", "IndepYear" FROM "country" WHERE "IndepYear" > 1950 ORDER BY "IndepYear", "Name" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Name" FROM "country" WHERE "IndepYear" > 1950`
- `dev-0712` world_1: Which language is the most popular in Aruba?
  - A: `SELECT "Language", "IsOfficial", "Percentage" FROM "countrylanguage" WHERE "CountryCode" = 'ABW' ORDER BY "Percentage" DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Language" FROM "countrylanguage" WHERE "CountryCode" = 'ABW' ORDER BY "Percentage" DESC LIMIT 1`
- `dev-0720` world_1: What is the name of country that has the shortest life expectancy in Asia?
  - A: `SELECT "Name", "LifeExpectancy" FROM "country" WHERE "Continent" = 'Asia' AND "LifeExpectancy" IS NOT NULL ORDER BY "LifeExpectancy" ASC LIMIT 10;`
  - F (cấu hình chốt): `SELECT "Name" FROM "country" WHERE "Continent" = 'Asia' AND "LifeExpectancy" IS NOT NULL ORDER BY "LifeExpectancy" ASC LIMIT 1`
- `dev-0726` world_1: What is the total surface area of the continents Asia and Europe?
  - A: `SELECT "Continent", SUM("SurfaceArea") AS total_surface_area FROM "country" WHERE "Continent" IN ('Asia', 'Europe') GROUP BY "Continent" ORDER BY "Continent";`
  - F (cấu hình chốt): `SELECT SUM("SurfaceArea") AS "TotalSurfaceArea" FROM "country" WHERE "Continent" IN ('Asia', 'Europe')`
- `dev-0745` world_1: What is the number of nations that use English and Dutch?
  - A: `SELECT COUNT(DISTINCT "CountryCode") AS "nations" FROM "countrylanguage" WHERE "Language" IN ('English', 'Dutch');`
  - F (cấu hình chốt): `SELECT COUNT(*) AS "nations" FROM ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" IN ('English', 'Dutch') GROUP BY "CountryCode" HAVING COUNT(DISTINCT "Language") = 2 ) AS t`
- `dev-0753` world_1: Which regions speak Dutch or English?
  - A: `SELECT c."Region", l."Language", COUNT(*) AS "Countries", ROUND(AVG(l."Percentage"), 1) AS "AvgPercentage" FROM "countrylanguage" l JOIN "country" c ON c."Code" = l."CountryCode" WHERE l."Language" IN ('Dutch', 'English'`
  - F (cấu hình chốt): `SELECT DISTINCT "Region" FROM "country" c JOIN "countrylanguage" l ON l."CountryCode" = c."Code" WHERE l."Language" IN ('Dutch', 'English') ORDER BY "Region"`
- `dev-0757` world_1: What is the language that is used by the largest number of Asian nations?
  - A: `SELECT cl."Language", COUNT(DISTINCT cl."CountryCode") AS country_count FROM "countrylanguage" cl JOIN "country" c ON c."Code" = cl."CountryCode" WHERE c."Continent" = 'Asia' GROUP BY cl."Language" ORDER BY country_count`
  - F (cấu hình chốt): `SELECT cl."Language" FROM "countrylanguage" cl JOIN "country" c ON c."Code" = cl."CountryCode" WHERE c."Continent" = 'Asia' GROUP BY cl."Language" ORDER BY COUNT(DISTINCT cl."CountryCode") DESC LIMIT 1`
- `dev-0761` world_1: What is the most populace city that speaks English?
  - A: `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON co."Code" = c."CountryCode" WHERE c."CountryCode" IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'Engl`
  - F (cấu hình chốt): `SELECT c."Name", c."Population" FROM "city" c JOIN "countrylanguage" cl ON cl."CountryCode" = c."CountryCode" WHERE cl."Language" = 'English' ORDER BY c."Population" DESC LIMIT 1`
- `dev-0814` world_1: Which language is spoken by the largest number of countries?
  - A: `SELECT "Language", COUNT(DISTINCT "CountryCode") AS country_count FROM "countrylanguage" GROUP BY "Language" ORDER BY country_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Language" FROM "countrylanguage" GROUP BY "Language" ORDER BY count(DISTINCT "CountryCode") DESC LIMIT 1`
- `dev-0450` wta_1: How many matches were played in 2013 or 2016?
  - A: `SELECT "year", COUNT(*) AS matches FROM "matches" WHERE "year" IN (2013, 2016) GROUP BY "year" ORDER BY "year";`
  - F (cấu hình chốt): `SELECT count(*) FROM "matches" WHERE "year" IN (2013, 2016)`
- `dev-0465` wta_1: Find the name of the winner who has the highest rank points and participated in the Australian Open tourney.
  - A: `SELECT "winner_name", "winner_rank_points", "tourney_name", "tourney_date" FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' ORDER BY "winner_rank_points" DESC NULLS LAST LIMIT 10;`
  - F (cấu hình chốt): `SELECT "winner_name" FROM "matches" WHERE "tourney_name" ILIKE '%Australian Open%' ORDER BY "winner_rank_points" DESC LIMIT 1`
- `dev-0475` wta_1: find the code of the country where has the greatest number of players.
  - A: `SELECT "country_code", COUNT(*) AS player_count FROM "players" GROUP BY "country_code" ORDER BY player_count DESC LIMIT 100;`
  - F (cấu hình chốt): `SELECT "country_code" FROM "players" GROUP BY "country_code" ORDER BY count(*) DESC LIMIT 1`

**Right in A, wrong in F (cấu hình chốt)** (21)

- `dev-0100` car_1: What is the name of the different car makers who produced a car in 1970?
  - A: `SELECT DISTINCT cm."Maker", cm."FullName" FROM "car_makers" cm JOIN "model_list" ml ON ml."Maker" = cm."Id" JOIN "car_names" cn ON cn."Model" = ml."Model" JOIN "cars_data" cd ON cd."Id" = cn."MakeId" WHERE cd."Year" = 19`
  - F (cấu hình chốt): `SELECT DISTINCT "Maker" FROM "car_makers" WHERE "Id" IN ( SELECT "Maker" FROM "model_list" WHERE "ModelId" IN ( SELECT "MakeId" FROM "car_names" WHERE "Make" IN ( SELECT "Make" FROM "car_names" WHERE "MakeId" IN ( SELECT`
- `dev-0102` car_1: What is the maker of the carr produced in the earliest year and what year was it?
  - A: `SELECT cm."Maker", cd."Year", cn."Make", cn."Model" FROM "cars_data" cd JOIN "car_names" cn ON cn."MakeId" = cd."Id" LEFT JOIN "model_list" ml ON ml."Model" = cn."Model" LEFT JOIN "car_makers" cm ON cm."Id" = ml."Maker" `
  - F (cấu hình chốt): `SELECT "car_makers"."Maker", "model_list"."Model", "cars_data"."Year" FROM "cars_data" JOIN "car_names" ON "cars_data"."Id" = "car_names"."MakeId" JOIN "model_list" ON "car_names"."Model" = "model_list"."Model" JOIN "car`
- `dev-0112` car_1: How much does the car accelerate that makes amc hornet sportabout (sw)?
  - A: `SELECT "Make", "Accelerate" FROM "car_names" JOIN "cars_data" ON "car_names"."MakeId" = "cars_data"."Id" WHERE lower("Make") LIKE '%hornet sportabout%' LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Accelerate" FROM "cars_data" WHERE "Id" = ( SELECT "MakeId" FROM "car_names" WHERE "Model" = 'amc hornet sportabout (sw)' )`
- `dev-0137` car_1: What is the average edispl of the cars of model volvo?
  - A: `SELECT AVG(CAST(d."Edispl" AS DOUBLE)) AS avg_edispl FROM "cars_data" d JOIN "car_names" c ON d."Id" = c."MakeId" WHERE LOWER(c."Make") LIKE '%volvo%' OR LOWER(c."Model") LIKE '%volvo%';`
  - F (cấu hình chốt): `SELECT avg("Edispl") FROM "cars_data" WHERE "Id" IN ( SELECT "Id" FROM "cars_data" WHERE false )`
- `dev-0162` car_1: What is the number of countries with more than 2 car makers ?
  - A: `SELECT "Country", COUNT(*) AS maker_count FROM "car_makers" GROUP BY "Country" HAVING COUNT(*) > 2 ORDER BY maker_count DESC;`
  - F (cấu hình chốt): `SELECT "Country" FROM "car_makers" GROUP BY "Country" HAVING count(*) > 2`
- `dev-0403` course_teach: Show the name of the teacher for the math course.
  - A: `SELECT t."Name" FROM "teacher" t JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" JOIN "course" c ON c."Course_ID" = ca."Course_ID" WHERE LOWER(c."Course") LIKE '%math%' LIMIT 100;`
  - F (cấu hình chốt): `SELECT t."Name" FROM "teacher" t JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" JOIN "course" c ON c."Course_ID" = ca."Course_ID" WHERE c."Course" = 'math'`
- `dev-0404` course_teach: What are the names of the people who teach math courses?
  - A: `SELECT DISTINCT t."Name" FROM "teacher" t JOIN "course_arrange" ca ON ca."Teacher_ID" = t."Teacher_ID" JOIN "course" c ON c."Course_ID" = ca."Course_ID" WHERE LOWER(c."Course") LIKE '%math%' LIMIT 100;`
  - F (cấu hình chốt): `SELECT DISTINCT "teacher"."Name" FROM "teacher" JOIN "course_arrange" ON "teacher"."Teacher_ID" = "course_arrange"."Teacher_ID" JOIN "course" ON "course_arrange"."Course_ID" = "course"."Course_ID" WHERE "course"."Course"`
- `dev-0346` cre_Doc_Template_Mgt: What are the codes of template types that are not used for any document?
  - A: `SELECT DISTINCT t."Template_Type_Code" FROM "Templates" t WHERE t."Template_Type_Code" NOT IN ( SELECT t2."Template_Type_Code" FROM "Templates" t2 JOIN "Documents" d ON d."Template_ID" = t2."Template_ID" ) ORDER BY 1 LIM`
  - F (cấu hình chốt): `SELECT DISTINCT "Template_Type_Code" FROM "Templates" WHERE "Template_ID" NOT IN (SELECT "Template_ID" FROM "Documents")`
- `dev-0180` flight_2: What country is Jetblue Airways affiliated with?
  - A: `SELECT "Airline", "Abbreviation", "Country" FROM "airlines" WHERE "Airline" ILIKE '%jetblue%' LIMIT 100;`
  - F (cấu hình chốt): `SELECT "Country" FROM "airlines" WHERE "Airline" = 'Jetblue Airways'`
- `dev-0241` flight_2: Find all airlines that have at least 10 flights.
  - A: `SELECT a."Airline", a."Abbreviation", a."Country", COUNT(*) AS flight_count FROM "flights" f JOIN "airlines" a ON f."Airline" = a."uid" GROUP BY a."Airline", a."Abbreviation", a."Country" HAVING COUNT(*) >= 10 ORDER BY f`
  - F (cấu hình chốt): `SELECT "Airline", COUNT(*) AS "FlightCount" FROM "flights" GROUP BY "Airline" HAVING COUNT(*) >= 10 ORDER BY "FlightCount" DESC`
- `dev-0897` network_1: What are the names of students who have no friends?
  - A: `SELECT "name" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") ORDER BY "name" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "name" FROM "Highschooler" WHERE "ID" NOT IN (SELECT "student_id" FROM "Friend") AND "ID" NOT IN (SELECT "friend_id" FROM "Friend")`
- `dev-0914` network_1: Find the average grade of all students who have some friends.
  - A: `SELECT AVG("grade") AS avg_grade FROM "Highschooler" WHERE "ID" IN (SELECT "student_id" FROM "Friend");`
  - F (cấu hình chốt): `SELECT avg("grade") FROM "Highschooler" WHERE "ID" IN (SELECT "friend_id" FROM "Friend")`
- `dev-0057` pets_1: Find the first name of students who have cat or dog pet.
  - A: `SELECT DISTINCT s."Fname" FROM "Student" s JOIN "Has_Pet" hp ON hp."StuID" = s."StuID" JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE lower(p."PetType") IN ('cat', 'dog') LIMIT 100;`
  - F (cấu hình chốt): `SELECT DISTINCT "Student"."Fname" FROM "Student" JOIN "Has_Pet" ON "Student"."StuID" = "Has_Pet"."StuID" JOIN "Pets" ON "Has_Pet"."PetID" = "Pets"."PetID" WHERE "Pets"."PetType" IN ('Cat', 'Dog')`
- `dev-0061` pets_1: Find the major and age of students who do not have a cat pet.
  - A: `SELECT s."StuID", s."Fname", s."LName", s."Major", s."Age" FROM "Student" s WHERE NOT EXISTS ( SELECT 1 FROM "Has_Pet" hp JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE hp."StuID" = s."StuID" AND lower(p."PetType") = 'cat`
  - F (cấu hình chốt): `SELECT "Major", "Age" FROM "Student" WHERE "StuID" NOT IN ( SELECT hp."StuID" FROM "Has_Pet" AS hp JOIN "Pets" AS p ON hp."PetID" = p."PetID" WHERE p."PetType" = 'Cat' ) LIMIT 100`
- `dev-0063` pets_1: Find the id of students who do not have a cat pet.
  - A: `SELECT s."StuID" FROM "Student" s WHERE NOT EXISTS ( SELECT 1 FROM "Has_Pet" hp JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE hp."StuID" = s."StuID" AND p."PetType" = 'cat' ) ORDER BY s."StuID" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "StuID" FROM "Student" EXCEPT SELECT "Has_Pet"."StuID" FROM "Has_Pet" JOIN "Pets" ON "Has_Pet"."PetID" = "Pets"."PetID" WHERE "Pets"."PetType" = 'Cat'`
- `dev-0064` pets_1: What are the ids of the students who do not own cats as pets?
  - A: `SELECT s."StuID" FROM "Student" s WHERE NOT EXISTS ( SELECT 1 FROM "Has_Pet" hp JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE hp."StuID" = s."StuID" AND p."PetType" = 'cat' ) ORDER BY s."StuID" LIMIT 100;`
  - F (cấu hình chốt): `SELECT "StuID" FROM "Student" EXCEPT SELECT h."StuID" FROM "Has_Pet" h JOIN "Pets" p ON h."PetID" = p."PetID" WHERE p."PetType" = 'Cat'`
- `dev-0083` pets_1: Find the last name of the student who has a cat that is age 3.
  - A: `SELECT s."LName" FROM "Student" s JOIN "Has_Pet" hp ON hp."StuID" = s."StuID" JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE p."PetType" = 'cat' AND p."pet_age" = 3 LIMIT 100;`
  - F (cấu hình chốt): `SELECT "LName" FROM "Student" WHERE "StuID" IN ( SELECT hp."StuID" FROM "Has_Pet" hp JOIN "Pets" p ON p."PetID" = hp."PetID" WHERE p."PetType" = 'Cat' AND p."pet_age" = 3 )`
- `dev-0575` student_transcripts_tracking: Find the semester when both Master students and Bachelor students got enrolled in.
  - A: `SELECT s."semester_id", s."semester_name", COUNT(DISTINCT CASE WHEN LOWER(dp."degree_summary_name") LIKE '%master%' THEN se."student_id" END) AS master_students, COUNT(DISTINCT CASE WHEN LOWER(dp."degree_summary_name") L`
  - F (cấu hình chốt): `SELECT s."semester_name" FROM "Semesters" s JOIN "Student_Enrolment" e ON e."semester_id" = s."semester_id" JOIN "Degree_Programs" d ON d."degree_program_id" = e."degree_program_id" WHERE d."degree_summary_name" ILIKE '%`
- `dev-0581` student_transcripts_tracking: Describe the section h.
  - A: `SELECT "section_id", "course_id", "section_name", "section_description", "other_details" FROM "Sections" WHERE "section_name" ILIKE 'H%' LIMIT 100;`
  - F (cấu hình chốt): `no query`
- `dev-0612` tvshow: What is the title of all the cartools that are on the TV Channel with the series name "Sky Radio"?
  - A: `SELECT c."Title" FROM "Cartoon" c JOIN "TV_Channel" t ON c."Channel" = t."id" WHERE t."series_name" = 'Sky Radio' LIMIT 100;`
  - F (cấu hình chốt): `SELECT T2."Title" FROM "TV_Channel" AS T1 JOIN "Cartoon" AS T2 ON T1."series_name" = T2."Channel" WHERE T1."series_name" = 'Sky Radio'`
- `dev-0633` tvshow: which countries' tv channels are playing some cartoon written by Todd Casey?
  - A: `SELECT DISTINCT t."Country", t."series_name", t."Content" FROM "TV_Channel" t JOIN "Cartoon" c ON c."Channel" = t."id" WHERE c."Written_by" ILIKE '%Todd Casey%' ORDER BY t."Country" LIMIT 100;`
  - F (cấu hình chốt): `SELECT DISTINCT "TV_Channel"."Country" FROM "TV_Channel" JOIN "Cartoon" ON "Cartoon"."Channel" = "TV_Channel"."series_name" WHERE "Cartoon"."Written_by" = 'Todd Casey'`

