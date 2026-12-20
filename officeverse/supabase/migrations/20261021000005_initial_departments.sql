-- Initial teams. These are starting examples, not fixed categories: admins can
-- rename, add or remove departments from the app (Admin -> Departments).
insert into public.departments (name, description, color, sort_order) values
  ('Founders', 'Company founders', '#e4b062', 10),
  ('HR & Finance', 'People operations and finance', '#7fb3e0', 20),
  ('Tech', 'Engineering and product', '#5fd0c0', 30),
  ('Actors', 'On-camera talent', '#e07f9b', 40),
  ('Video Editors', 'Post-production', '#a58be0', 50),
  ('AI Video Makers', 'AI-assisted video production', '#8fd06a', 60),
  ('Marketing', 'Growth and brand', '#e0956a', 70)
on conflict do nothing;
