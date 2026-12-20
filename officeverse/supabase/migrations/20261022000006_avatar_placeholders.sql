-- Spacewire Officeverse: an employee can be placed in the 3D office before their GLB model
-- exists (the office then shows a clearly labelled placeholder), with an optional animation
-- clip and the seat from the office layout they were placed at.

alter table public.avatar_registry alter column model_url drop not null;

-- name of the clip to loop (e.g. "Idle"); empty = the model's first clip, if it has any
alter table public.avatar_registry
  add column animation text check (char_length(animation) between 1 and 80);

-- seat id from office-layout.json (e.g. "workspace-07"), kept for reference only:
-- the position and rotation columns are what the office uses
alter table public.avatar_registry
  add column seat_id text check (char_length(seat_id) between 1 and 40);
