# A vs C2 (5 câu trả lời)

- A: ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T10:00:38.224Z
- C2 (5 câu trả lời): ollama:qwen2.5-coder:1.5b, Spider dev, 300 of 800 eligible questions (seed 2026, sample-300.json), 2026-12-13T20:26:26.188Z
- Questions scored in both runs: 300

**Execution accuracy, strict** (primary: same number of columns, closest to the benchmarks' own scoring)

| Questions | A | C2 (5 câu trả lời) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 180/300 (60.0%)<br>95% CI 54.4–65.4% | 193/300 (64.3%)<br>95% CI 58.8–69.5% | +4.3 pts<br>(+1.3 to +7.3) | 4 / 17 | 0.007 |
| Gold query joins tables (90) | 29/90 (32.2%)<br>95% CI 23.5–42.4% | 32/90 (35.6%)<br>95% CI 26.4–45.9% | +3.3 pts<br>(-2.7 to +9.2) | 2 / 5 | 0.453 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 161/210 (76.7%)<br>95% CI 70.5–81.9% | +4.7 pts<br>(+1.2 to +8.2) | 2 / 12 | 0.013 |

**Execution accuracy, lenient** (extra columns allowed)

| Questions | A | C2 (5 câu trả lời) | Change (95% CI) | Lost / gained | McNemar p |
|---|---|---|---|---|---|
| All questions (300) | 181/300 (60.3%)<br>95% CI 54.7–65.7% | 196/300 (65.3%)<br>95% CI 59.8–70.5% | +5.0 pts<br>(+1.8 to +8.1) | 4 / 19 | 0.003 |
| Gold query joins tables (90) | 30/90 (33.3%)<br>95% CI 24.5–43.6% | 33/90 (36.7%)<br>95% CI 27.4–47.0% | +3.3 pts<br>(-2.7 to +9.2) | 2 / 5 | 0.453 |
| Gold query on one table (210) | 151/210 (71.9%)<br>95% CI 65.5–77.5% | 163/210 (77.6%)<br>95% CI 71.5–82.7% | +5.7 pts<br>(+1.9 to +9.4) | 2 / 14 | 0.004 |

| Measure | A | C2 (5 câu trả lời) |
|---|---|---|
| First query failed | 63 | 32 |
| – ambiguous column | 1 | 0 |
| – column or table not where the query looks | 56 | 30 |
| – no query | 2 | 2 |
| – other error | 6 | 2 |
| Right after the repair round | 8 | 2 |
| Joins in the first prompt, median | 0 | 0 |
| System prompt, median characters (≈ tokens at 4 characters each) | 3438 (≈860) | 3438 (≈860) |
| Time per answer, median | 2.6 s | 11.9 s |

**Right in C2 (5 câu trả lời), wrong in A** (19)

- `dev-0309` cre_Doc_Template_Mgt: Show all template ids and number of documents using each template.
  - A: `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Ref_Template_Types AS T1 JOIN Templates AS T2 ON T1.Template_Type_Code = T2.Template_Type_Code GROUP BY T1.Template_ID;`
  - C2 (5 câu trả lời): `SELECT T1.Template_ID, COUNT(T2.Document_ID) AS Document_Count FROM Templates AS T1 JOIN Documents AS T2 ON T1.Template_ID = T2.Template_ID GROUP BY T1.Template_ID;`
- `dev-0376` cre_Doc_Template_Mgt: Return the id of the document with the fewest paragraphs.
  - A: `SELECT Document_ID FROM Documents GROUP BY Document_ID ORDER BY COUNT(*) ASC LIMIT 1`
  - C2 (5 câu trả lời): `-- Step 1: Join Documents and Paragraphs tables SELECT d.Document_ID FROM Documents d JOIN Paragraphs p ON d.Document_ID = p.Document_ID -- Step 2: Group by Document_ID and count the number of Paragraph_ID GROUP BY d.Doc`
- `dev-0378` cre_Doc_Template_Mgt: Give the ids of documents that have between one and two paragraphs.
  - A: `SELECT document_id FROM paragraphs WHERE document_id IN (SELECT document_id FROM documents WHERE paragraph_count BETWEEN 1 AND 2)`
  - C2 (5 câu trả lời): `SELECT Document_ID FROM Documents WHERE Document_ID IN ( SELECT Document_ID FROM Paragraphs GROUP BY Document_ID HAVING COUNT(*) BETWEEN 1 AND 2 )`
- `dev-0947` dog_kennels: What are the date and the operating professional's first name of each treatment?
  - A: `SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 INNER JOIN Owners AS T2 ON T1.owner_id = T2.owner_id`
  - C2 (5 câu trả lời): `-- 1. Date and Operating Professional's First Name of Each Treatment SELECT T1.date_of_treatment, T2.first_name FROM Treatments AS T1 JOIN Professionals AS T2 ON T1.professional_id = T2.professional_id ORDER BY T1.date_o`
- `dev-0979` dog_kennels: Tell me the number of dogs that have not received any treatment .
  - A: `SELECT COUNT(*) FROM Dogs WHERE treatment_id IS NULL`
  - C2 (5 câu trả lời): `SELECT COUNT(DISTINCT dog_id) FROM Dogs WHERE dog_id NOT IN (SELECT dog_id FROM Treatments)`
- `dev-0981` dog_kennels: Find the number of owners who do not own any dogs at this moment.
  - A: `SELECT COUNT(owner_id) FROM Owners WHERE dog_id IS NULL`
  - C2 (5 câu trả lời): `SELECT COUNT(*) AS num_owners_without_dogs FROM Owners AS o LEFT JOIN Dogs AS d ON o.owner_id = d.owner_id WHERE d.dog_id IS NULL;`
- `dev-0997` dog_kennels: Find the distinct breed type and size type combinations for dogs.
  - A: `SELECT DISTINCT T1.breed_type, T2.size_type FROM Dogs AS T1 INNER JOIN Sizes AS T2 ON T1.size_code = T2.size_code`
  - C2 (5 câu trả lời): `-- 1. Find the distinct breed type and size type combinations for dogs SELECT DISTINCT breed_code, size_code FROM Dogs`
- `dev-0826` orchestra: What are the names of conductors whose nationalities are not "USA"?
  - A: `SELECT Name FROM conductor WHERE Nationality != "USA"`
  - C2 (5 câu trả lời): `SELECT Name FROM conductor WHERE Nationality != 'USA';`
- `dev-0048` pets_1: How much does the youngest dog weigh?
  - A: `SELECT p.pet_weight FROM Pets p JOIN Has_Pet hp ON p.PetID = hp.PetID WHERE hp.pet_age = (SELECT MIN(pet_age) FROM Pets)`
  - C2 (5 câu trả lời): `SELECT pet_age, weight FROM Pets ORDER BY pet_age LIMIT 1`
- `dev-0049` pets_1: Find the maximum weight for each type of pet. List the maximum weight and pet type.
  - A: `SELECT p.pet_type, MAX(p.weight) AS max_weight FROM pets p JOIN has_pet hp ON p.petid = hp.petid GROUP BY p.pet_type ORDER BY max_weight DESC LIMIT 100`
  - C2 (5 câu trả lời): `SELECT PetType, max(weight) AS max_weight FROM Pets GROUP BY PetType ORDER BY PetType`
- `dev-0078` pets_1: What is the id of the pet owned by the student whose last name is 'Smith'?
  - A: `SELECT T1.PetID FROM Student AS T1 INNER JOIN Has_Pet AS T2 ON T1.StuID = T2.StuID INNER JOIN Pets AS T3 ON T2.PetID = T3.PetID WHERE T1.LName = 'Smith'`
  - C2 (5 câu trả lời): `SELECT p.PetID FROM Student s JOIN Has_Pet hp ON s.StuID = hp.StuID JOIN Pets p ON hp.PetID = p.PetID WHERE s.LName = 'Smith';`
- `dev-1018` singer: Show titles of songs and names of singers.
  - A: `SELECT Title, Name FROM singer`
  - C2 (5 câu trả lời): `SELECT Title, Name FROM song AS T1 INNER JOIN singer AS T2 ON T1.Singer_ID = T2.Singer_ID`
- `dev-0523` student_transcripts_tracking: What are the names and descriptions of all the sections?
  - A: `SELECT T2.course_name, T2.course_description FROM Sections AS T1 INNER JOIN Courses AS T2 ON T1.course_id = T2.course_id;`
  - C2 (5 câu trả lời): `SELECT course_id, section_id, section_name, section_description, other_details FROM Sections;`
- `dev-0584` student_transcripts_tracking: What are the first names of the students who live in Haiti permanently or have the cell phone number 09700166582 ?
  - A: `SELECT first_name FROM students WHERE permanent_address_id IN (SELECT address_id FROM addresses WHERE country = 'Haiti') OR cell_mobile_number = '09700166582'`
  - C2 (5 câu trả lời): `SELECT T1.first_name FROM Students AS T1 JOIN Addresses AS T2 ON T1.current_address_id = T2.address_id WHERE T2.country = 'Haiti' OR T1.cell_mobile_number = '09700166582';`
- `dev-0628` tvshow: How many cartoons did each director create?
  - A: `SELECT T1.director, COUNT(T1.id) AS number_of_cartoons FROM Cartoon AS T1 JOIN TV_series AS T2 ON T1.channel = T2.channel GROUP BY T1.director ORDER BY number_of_cartoons DESC;`
  - C2 (5 câu trả lời): `SELECT directed_by, COUNT(id) as total_cartoons FROM Cartoon GROUP BY directed_by ORDER BY total_cartoons DESC;`
- `dev-0639` tvshow: find the pixel aspect ratio and nation of the tv channels that do not use English.
  - A: `SELECT "Pixel_aspect_ratio_PAR", "Country" FROM "TV_Channel" WHERE "Language" != "English"`
  - C2 (5 câu trả lời): `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English'`
- `dev-0640` tvshow: What is the pixel aspect ratio and country of origin for all TV channels that do not use English?
  - A: `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != "English"`
  - C2 (5 câu trả lời): `SELECT Pixel_aspect_ratio_PAR, Country FROM TV_Channel WHERE Language != 'English';`
- `dev-0700` voter_1: List the area codes in which voters voted both for the contestant 'Tabatha Gehling' and the contestant 'Kelly Clauss'.
  - A: `SELECT DISTINCT T1.area_code FROM VOTES AS T1 JOIN CONTESTANTS AS T2 ON T1.contestant_number = T2.contestant_number WHERE T2.contestant_name IN ('Tabatha Gehling', 'Kelly Clauss')`
  - C2 (5 câu trả lời): `SELECT DISTINCT T1.area_code FROM AREA_CODE_STATE AS T1 JOIN VOTES AS T2 ON T1.state = T2.state JOIN CONTESTANTS AS T3 ON T2.contestant_number = T3.contestant_number WHERE T3.contestant_name IN ('Tabatha Gehling', 'Kelly`
- `dev-0445` wta_1: Find the name of tourney that has more than 10 matches.
  - A: `SELECT T2.tourney_name FROM matches AS T1 INNER JOIN rankings AS T2 ON T1.tourney_id = T2.tourney_id GROUP BY T2.tourney_name HAVING COUNT(*) > 10`
  - C2 (5 câu trả lời): `SELECT tourney_name FROM matches GROUP BY tourney_name HAVING COUNT(*) > 10`

**Right in A, wrong in C2 (5 câu trả lời)** (4)

- `dev-0407` course_teach: Show names of teachers that teach at least two courses.
  - A: `SELECT T1.Name FROM teacher AS T1 JOIN course_arrange AS T2 ON T1.Teacher_ID = T2.Teacher_ID GROUP BY T1.Teacher_ID, T1.Name HAVING COUNT(DISTINCT T2.Course_ID) >= 2`
  - C2 (5 câu trả lời): `SELECT Name FROM teacher GROUP BY Name HAVING COUNT(*) >= 2;`
- `dev-0366` cre_Doc_Template_Mgt: What are the paragraph texts for the document with the name 'Customer reviews'?
  - A: `SELECT Paragraph_Text FROM Paragraphs AS T1 INNER JOIN Documents AS T2 ON T1.Document_ID = T2.Document_ID WHERE T2.Document_Name = 'Customer reviews'`
  - C2 (5 câu trả lời): `WITH filtered_documents AS ( SELECT Document_ID FROM Documents WHERE Document_Name = 'Customer reviews' ) SELECT Paragraph_Text FROM Paragraphs WHERE Paragraph_ID IN (SELECT Document_ID FROM filtered_documents) ORDER BY `
- `dev-0918` dog_kennels: Which states have both owners and professionals living there?
  - A: `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.state = T2.state`
  - C2 (5 câu trả lời): `SELECT DISTINCT T1.state FROM Owners AS T1 INNER JOIN Professionals AS T2 ON T1.owner_id = T2.professional_id`
- `dev-0976` dog_kennels: How much does the most recent treatment cost?
  - A: `SELECT MAX(cost_of_treatment) AS max_cost FROM Treatments GROUP BY date_of_treatment ORDER BY date_of_treatment DESC LIMIT 1;`
  - C2 (5 câu trả lời): `SELECT MAX(cost_of_treatment) FROM Treatments`

