-- +goose Up
-- QA29 batch B (24 Des 2026): klaim plans jujur sesuai katalog nyata
-- (1 kursus starter A1; Premium tidak membuka kursus lain karena
-- belum ada), vocab makanan untuk lesson Food and drink (S1).
UPDATE plans SET
  benefits='["Starter A1 course (6 lessons)","10 voice tutor minutes per month","30 text messages per day","Placement test (retake every 14 days)"]',
  limits='[{"label":"Voice minutes","value":"10 / month"},{"label":"Text messages","value":"30 / day"},{"label":"Writing feedback","value":"10 / day"},{"label":"Courses","value":"Starter A1 course"},{"label":"Assessments","value":"Placement + skill checks"}]'
  WHERE slug='free';
UPDATE plans SET
  benefits='["300 voice tutor minutes per month","Pro tutor modes (Interview, Workplace)","300 text messages per day","100 writing feedback per day"]',
  limits='[{"label":"Voice minutes","value":"300 / month"},{"label":"Text messages","value":"300 / day"},{"label":"Writing feedback","value":"100 / day"},{"label":"Courses","value":"Starter A1 course"},{"label":"Assessments","value":"Placement + skill checks"}]'
  WHERE slug IN ('premium','premium-annual');
INSERT INTO vocabulary_items(id,word,part_of_speech,phonetic,definition,example,translation_id,related,level) VALUES
('v-menu','menu','noun','/ˈmenjuː/','The list of food and drinks you can order.','Could we see the menu, please?','menu','["dish","order"]','A1'),
('v-order','order','verb','/ˈɔːdə/','To ask for food or drink in a restaurant.','I would like to order the soup.','memesan','["menu","bill"]','A1'),
('v-bill','bill','noun','/bɪl/','The paper that shows how much you must pay.','Could we have the bill, please?','tagihan','["pay","receipt"]','A1'),
('v-delicious','delicious','adjective','/dɪˈlɪʃəs/','Tasting very good.','This soup is delicious.','lezat','["tasty","yummy"]','A1')
ON CONFLICT (id) DO NOTHING;
UPDATE lessons SET vocabulary_ids='["v-menu","v-order","v-bill","v-delicious"]'
  WHERE slug='l-a1-food';
-- +goose Down
UPDATE lessons SET vocabulary_ids='["v-polite","v-suggest"]' WHERE slug='l-a1-food';
DELETE FROM vocabulary_items WHERE id IN ('v-menu','v-order','v-bill','v-delicious');
