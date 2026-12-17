-- Purchasers create works, so they can add their own work categories too.
drop policy if exists "managers write" on public.work_categories;
drop policy if exists "authorized manage categories" on public.work_categories;
create policy "authorized manage categories" on public.work_categories for all to authenticated
using (public.can_manage_works(auth.uid())) with check (public.can_manage_works(auth.uid()));
