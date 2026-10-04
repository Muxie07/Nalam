-- SAMPLE DATA, REPLACE WITH OFFICIAL DATA. All records below are synthetic fixtures.
-- These rows are never used as live call advisories or facilities (`is_sample=true`).

insert into public.facilities
  (name_en, name_ta, type, address_ta, district, ward, pincode, phone, open_hours, is_24x7, is_sample)
select
  'SAMPLE ' || d.district || ' Facility ' || n.i,
  'மாதிரி ' || d.district_ta || ' நிலையம் ' || n.i,
  case n.i % 4 when 0 then 'GH'::public.facility_type when 1 then 'CHC'::public.facility_type
       when 2 then 'PHC'::public.facility_type else 'PHC'::public.facility_type end,
  'மாதிரி முகவரி ' || n.i || ' - அதிகாரப்பூர்வ முகவரி அல்ல',
  d.district,
  'மாதிரி வார்டு ' || n.i,
  '99999', null,
  case when n.i % 4 = 0 then '24 hours (sample)' else 'Sample hours only' end,
  n.i % 4 = 0,
  true
from (values
  ('Thanjavur', 'தஞ்சாவூர்'), ('Chennai', 'சென்னை'), ('Madurai', 'மதுரை'),
  ('Salem', 'சேலம்'), ('Coimbatore', 'கோயம்புத்தூர்')
) as d(district, district_ta)
cross join generate_series(1, 8) as n(i);

insert into public.advisories
  (scope, scope_value, disease_name_en, disease_name_ta, severity, key_symptoms_ta,
   prevention_ta, issued_on, valid_until, source_url, is_sample)
values
  ('state', 'Tamil Nadu', 'Dengue (sample only)', 'டெங்கு (மாதிரி மட்டும்)', 'watch', 'காய்ச்சல், உடல்வலி போன்ற அறிகுறிகள்', '["தேங்கிய நீரை அகற்றுங்கள்", "தண்ணீர் பாத்திரங்களை மூடி வையுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('district', 'Thanjavur', 'Chikungunya (sample only)', 'சிக்குன்குனியா (மாதிரி மட்டும்)', 'info', 'காய்ச்சல், மூட்டு வலி போன்ற அறிகுறிகள்', '["கொசு கடிக்காமல் பாதுகாத்துக் கொள்ளுங்கள்", "தேங்கிய நீரை அகற்றுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('district', 'Chennai', 'Seasonal influenza (sample only)', 'பருவகால காய்ச்சல் (மாதிரி மட்டும்)', 'info', 'காய்ச்சல், இருமல் போன்ற அறிகுறிகள்', '["கைகளை சோப்பால் கழுவுங்கள்", "உடல்நிலை மோசமானால் மருத்துவரை அணுகுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('district', 'Madurai', 'Leptospirosis (sample only)', 'எலிக்காய்ச்சல் (மாதிரி மட்டும்)', 'watch', 'காய்ச்சல் மற்றும் உடல்வலி போன்ற அறிகுறிகள்', '["வெள்ளநீரில் நடப்பதைத் தவிருங்கள்", "காயம் இருந்தால் மூடி பாதுகாக்கவும்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('district', 'Salem', 'Acute diarrhoeal disease (sample only)', 'வயிற்றுப்போக்கு நோய் (மாதிரி மட்டும்)', 'info', 'வயிற்றுப்போக்கு, வாந்தி போன்ற அறிகுறிகள்', '["பாதுகாப்பான குடிநீர் பருகுங்கள்", "கைகளை நன்றாகக் கழுவுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('district', 'Coimbatore', 'Typhoid (sample only)', 'டைபாய்டு (மாதிரி மட்டும்)', 'info', 'தொடரும் காய்ச்சல் போன்ற அறிகுறிகள்', '["கொதிக்கவைத்த அல்லது பாதுகாப்பான நீர் பருகுங்கள்", "காய்ச்சல் நீடித்தால் மருத்துவரை அணுகுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('ward', 'SAMPLE-WARD-01', 'Dengue (sample only)', 'டெங்கு (மாதிரி மட்டும்)', 'watch', 'காய்ச்சல், உடல்வலி போன்ற அறிகுறிகள்', '["தேங்கிய நீரை அகற்றுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('ward', 'SAMPLE-WARD-02', 'Chikungunya (sample only)', 'சிக்குன்குனியா (மாதிரி மட்டும்)', 'info', 'காய்ச்சல், மூட்டு வலி போன்ற அறிகுறிகள்', '["தண்ணீர் பாத்திரங்களை மூடி வையுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('pincode', '999991', 'Seasonal influenza (sample only)', 'பருவகால காய்ச்சல் (மாதிரி மட்டும்)', 'info', 'காய்ச்சல், இருமல் போன்ற அறிகுறிகள்', '["கைகளை சோப்பால் கழுவுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('pincode', '999992', 'Leptospirosis (sample only)', 'எலிக்காய்ச்சல் (மாதிரி மட்டும்)', 'watch', 'காய்ச்சல் மற்றும் உடல்வலி போன்ற அறிகுறிகள்', '["வெள்ளநீரைத் தவிருங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('pincode', '999993', 'Acute diarrhoeal disease (sample only)', 'வயிற்றுப்போக்கு நோய் (மாதிரி மட்டும்)', 'info', 'வயிற்றுப்போக்கு, வாந்தி போன்ற அறிகுறிகள்', '["பாதுகாப்பான குடிநீர் பருகுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true),
  ('pincode', '999994', 'Typhoid (sample only)', 'டைபாய்டு (மாதிரி மட்டும்)', 'info', 'தொடரும் காய்ச்சல் போன்ற அறிகுறிகள்', '["கொதிக்கவைத்த நீர் பருகுங்கள்"]', current_date, current_date + 30, 'sample://not-official', true);

-- Intentionally invalid test-only telephone numbers; consent is false.
insert into public.contacts
  (name, phone, pincode, ward, district, preferred_language, consent_to_call, user_id, is_sample)
select
  'மாதிரி தொடர்பு ' || n.i,
  '+91' || lpad(n.i::text, 10, '0'),
  '999999',
  'மாதிரி வார்டு ' || (((n.i - 1) % 8) + 1),
  (array['Thanjavur', 'Chennai', 'Madurai', 'Salem', 'Coimbatore'])[((n.i - 1) % 5) + 1],
  'ta', false,
  null, true
from generate_series(1, 200) as n(i);
