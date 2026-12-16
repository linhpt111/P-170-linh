# A: repair only vs B: join list

- A: repair only: deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:56:07.493Z
- B: join list: deepseek:deepseek-chat, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T15:33:11.614Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A: repair only | B: join list | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 151/300 (50.3%)<br>95% CI 44.7–56.0% | 145/300 (48.3%)<br>95% CI 42.7–54.0% | -2.0 pts<br>(-5.1 to +1.1) | 14 / 8 | 0.286 |
| Gold query joins tables (90) | 39/90 (43.3%)<br>95% CI 33.6–53.6% | 39/90 (43.3%)<br>95% CI 33.6–53.6% | +0.0 pts<br>(-7.1 to +7.1) | 5 / 5 | 1.000 |
| Gold query on one table (210) | 112/210 (53.3%)<br>95% CI 46.6–60.0% | 106/210 (50.5%)<br>95% CI 43.8–57.2% | -2.8 pts<br>(-6.1 to +0.5) | 9 / 3 | 0.146 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A: repair only | B: join list | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 237/300 (79.0%)<br>95% CI 74.0–83.2% | 239/300 (79.7%)<br>95% CI 74.8–83.8% | +0.7 pts<br>(-1.9 to +3.2) | 6 / 8 | 0.791 |
| Gold query joins tables (90) | 57/90 (63.3%)<br>95% CI 53.0–72.6% | 59/90 (65.6%)<br>95% CI 55.3–74.6% | +2.2 pts<br>(-4.2 to +8.5) | 3 / 5 | 0.727 |
| Gold query on one table (210) | 180/210 (85.7%)<br>95% CI 80.3–89.8% | 180/210 (85.7%)<br>95% CI 80.3–89.8% | +0.0 pts<br>(-2.4 to +2.4) | 3 / 3 | 1.000 |

| Measure | A: repair only | B: join list |
|---|---|---|
| First query failed | 0 | 0 |
| Right after the repair round | 1 | 1 |
| Joins in the first prompt, median | 0 | 2 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3820 (≈955) |
| Time per answer, median | 1.5 s | 1.4 s |

**Right in B: join list, wrong in A: repair only** (8)

- `dev-0138` car_1: What is the average edispl for all volvos?
  - A: repair only: `SELECT AVG(CAST("Edispl" AS DOUBLE)) AS avg_edispl FROM "cars_data" WHERE "Id" IN ( SELECT "Id" FROM "car_names" WHERE "Make" ILIKE '%volvo%' );`
  - B: join list: `SELECT AVG(TRY_CAST("Edispl" AS DOUBLE)) AS avg_edispl FROM "cars_data" cd JOIN "car_names" cn ON cd."Id" = cn."MakeId" JOIN "model_list" ml ON cn."Model" = ml."Model" JOIN "car_makers" cm ON ml."Maker" = cm."Id" WHERE L`
- `dev-0214` flight_2: Give the number of Jetblue Airways flights.
  - A: repair only: `SELECT COUNT(*) AS "JetBlueFlights" FROM "flights" f JOIN "airlines" a ON f."Airline" = a."uid" WHERE a."Airline" = 'Jetblue Airways';`
  - B: join list: `SELECT COUNT(*) AS "flight_count" FROM "flights" f JOIN "airlines" a ON f."Airline" = a."uid" WHERE a."Airline" = 'JetBlue Airways';`
- `dev-0866` network_1: Show all the grades of the high schoolers.
  - A: repair only: `SELECT DISTINCT "grade" FROM "Highschooler" ORDER BY "grade";`
  - B: join list: `SELECT "ID", "name", "grade" FROM "Highschooler" ORDER BY "ID" LIMIT 100;`
- `dev-0047` pets_1: Find the weight of the youngest dog.
  - A: repair only: `SELECT "PetID", "PetType", "pet_age", "weight" FROM "Pets" WHERE "PetType" = 'Dog' ORDER BY "pet_age" ASC LIMIT 100`
  - B: join list: `SELECT "PetID", "PetType", "pet_age", "weight" FROM "Pets" WHERE "PetType" ILIKE '%dog%' ORDER BY "pet_age" ASC LIMIT 1;`
- `dev-0624` tvshow: What is the name of the series that has the episode "A Love of a Lifetime"?
  - A: repair only: `SELECT "id", "Episode", "Air_Date", "Channel" FROM "TV_series" WHERE "Episode" = 'A Love of a Lifetime' LIMIT 100;`
  - B: join list: `SELECT "series_name", "Episode", "Air_Date", "Rating" FROM "TV_series" JOIN "TV_Channel" ON "TV_series"."Channel" = "TV_Channel"."id" WHERE "Episode" = 'A Love of a Lifetime' LIMIT 100;`
- `dev-0634` tvshow: What are the countries that have cartoons on TV that were written by Todd Casey?
  - A: repair only: `SELECT DISTINCT c."Country" FROM "Cartoon" t JOIN "TV_Channel" c ON t."Channel" = c."series_name" WHERE t."Written_by" = 'Todd Casey' LIMIT 100;`
  - B: join list: `SELECT DISTINCT "TV_Channel"."Country" FROM "Cartoon" JOIN "TV_Channel" ON "Cartoon"."Channel" = "TV_Channel"."id" WHERE "Cartoon"."Written_by" = 'Todd Casey' LIMIT 100;`
- `dev-0760` world_1: Find the city with the largest population that uses English.
  - A: repair only: `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON co."Code" = c."CountryCode" WHERE EXISTS ( SELECT 1 FROM "countrylanguage" cl WHERE cl."CountryCode" = c."CountryCode" AND `
  - B: join list: `SELECT c."Name" AS city, co."Name" AS country, c."Population" FROM "city" c JOIN "country" co ON c."CountryCode" = co."Code" WHERE c."CountryCode" IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'Engl`
- `dev-0439` wta_1: Find the highest rank of losers in all matches.
  - A: repair only: `SELECT MAX("loser_rank") AS highest_loser_rank FROM "matches";`
  - B: join list: `SELECT MIN("loser_rank") AS best_loser_rank FROM "matches";`

**Right in A: repair only, wrong in B: join list** (6)

- `dev-0956` dog_kennels: Which dogs are owned by someone who lives in Virginia? List the owner's first name and the dog's name.
  - A: repair only: `SELECT o."first_name", d."name" FROM "Dogs" d JOIN "Owners" o ON o."owner_id" = d."owner_id" WHERE o."state" = 'Virginia' ORDER BY o."first_name", d."name" LIMIT 100;`
  - B: join list: `SELECT o."first_name", d."name" FROM "Dogs" d JOIN "Owners" o ON d."owner_id" = o."owner_id" WHERE o."state" = 'VA' ORDER BY o."first_name", d."name" LIMIT 100;`
- `dev-0997` dog_kennels: Find the distinct breed type and size type combinations for dogs.
  - A: repair only: `SELECT DISTINCT "breed_code", "size_code" FROM "Dogs" ORDER BY "breed_code", "size_code" LIMIT 100;`
  - B: join list: `SELECT DISTINCT "Breeds"."breed_name", "Sizes"."size_description" FROM "Dogs" JOIN "Breeds" ON "Dogs"."breed_code" = "Breeds"."breed_code" JOIN "Sizes" ON "Dogs"."size_code" = "Sizes"."size_code" ORDER BY "Breeds"."breed`
- `dev-1007` singer: What are the names of the singers who are not French citizens?
  - A: repair only: `SELECT "Name", "Citizenship" FROM "singer" WHERE "Citizenship" IS DISTINCT FROM 'France' ORDER BY "Name" LIMIT 100;`
  - B: join list: `SELECT "Name", "Citizenship" FROM "singer" WHERE "Citizenship" IS DISTINCT FROM 'French' ORDER BY "Name" LIMIT 100;`
- `dev-0696` voter_1: What are the number of votes from state 'NY' or 'CA'?
  - A: repair only: `SELECT COUNT(*) AS vote_count FROM "VOTES" WHERE "state" IN ('NY', 'CA');`
  - B: join list: `SELECT "state", COUNT(*) AS vote_count FROM "VOTES" WHERE "state" IN ('NY', 'CA') GROUP BY "state" ORDER BY "state";`
- `dev-0752` world_1: What are the regions that use English or Dutch?
  - A: repair only: `SELECT c."Region", COUNT(DISTINCT c."Code") AS countries, COUNT(DISTINCT cl."Language") AS languages, ROUND(AVG(cl."Percentage"), 2) AS avg_percentage FROM "country" c JOIN "countrylanguage" cl ON cl."CountryCode" = c."C`
  - B: join list: `SELECT c."Region", c."Name" AS "Country", cl."Language", cl."IsOfficial", cl."Percentage" FROM "countrylanguage" cl JOIN "country" c ON cl."CountryCode" = c."Code" WHERE cl."Language" IN ('English', 'Dutch') ORDER BY c."`
- `dev-0766` world_1: What is the total number of people living in the nations that do not use English?
  - A: repair only: `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' );`
  - B: join list: `SELECT SUM("Population") AS total_population FROM "country" WHERE "Code" NOT IN ( SELECT "CountryCode" FROM "countrylanguage" WHERE "Language" = 'English' AND "IsOfficial" = 'T' );`

