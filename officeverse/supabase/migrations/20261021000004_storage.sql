-- Spacewire Officeverse: private storage buckets and their policies.
-- Paths: profile-pictures/<user id>/<file>, report-attachments/<user id>/<report id>/<file>.
-- Files are served through short-lived signed URLs created with the viewer's session.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-pictures', 'profile-pictures', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp']),
  ('report-attachments', 'report-attachments', false, 20971520,
   array[
     'image/jpeg', 'image/png', 'image/webp', 'image/gif',
     'application/pdf', 'text/plain', 'text/csv',
     'application/zip',
     'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.openxmlformats-officedocument.presentationml.presentation',
     'video/mp4', 'video/quicktime'
   ])
on conflict (id) do nothing;

-- profile pictures: active members see colleagues' pictures; owners manage their own folder
create policy "profile pictures: members read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-pictures'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_active_member())
  );

create policy "profile pictures: owner uploads"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "profile pictures: owner updates"
  on storage.objects for update to authenticated
  using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "profile pictures: owner deletes"
  on storage.objects for delete to authenticated
  using (bucket_id = 'profile-pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- report attachments: the owner uploads into their own folder; a file is
-- readable by whoever may read its attachment row (which follows the report)
create policy "report attachments: owner uploads"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'report-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_active_member()
  );

create policy "report attachments: read with report"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'report-attachments'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.report_attachments a where a.storage_path = name)
    )
  );

create policy "report attachments: owner deletes"
  on storage.objects for delete to authenticated
  using (bucket_id = 'report-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
