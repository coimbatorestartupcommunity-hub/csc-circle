-- Public announcement for the Women Entrepreneurs Networking Meet:
--   1. a featured notice at the top of the Events page, shown until the event ends
--   2. a community update article on the Updates page
-- Both are idempotent: running the migration again does not create duplicates.
begin;

insert into public.event_notices (event_id, title, message, button_label, status, visible_from, visible_until, display_priority, published_at)
select e.id,
  'Women Entrepreneurs Networking Meet · 19 December',
  E'Join women founders, builders and ecosystem leaders for an evening of real conversations and new connections, hosted by CSC with Rotaract Club of Coimbatore Texcity and She Builds Coimbatore.\n\nSaturday, 19 December 2026 · 4:00 PM to 7:00 PM IST · Living Room, Coimbatore. Ticket ₹799, food included.',
  'Book Your Ticket',
  'published',
  -- least(): rebuilding the database after the event must not break the visibility window check.
  least(now(), e.ends_at - interval '1 day'),
  e.ends_at,
  100,
  now()
from public.events e
where e.slug = 'women-entrepreneurs-networking-meet'
  and not exists (
    select 1 from public.event_notices n
    where n.event_id = e.id and n.title = 'Women Entrepreneurs Networking Meet · 19 December' and n.deleted_at is null
  );

insert into public.community_updates (
  slug, title, category, summary, body, featured, author, source,
  publication_consent, related_event_id, seo_title, meta_description, publication_status, published_at
)
select
  'women-entrepreneurs-networking-meet-announcement',
  'Women Entrepreneurs Networking Meet: 19 December in Coimbatore',
  'Announcements',
  'CSC, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore are hosting an evening of networking for women entrepreneurs on 19 December 2026.',
  E'Coimbatore Startup Community (CSC) is joining Rotaract Club of Coimbatore Texcity and She Builds Coimbatore to host the Women Entrepreneurs Networking Meet.\n\n' ||
  E'**When:** Saturday, 19 December 2026, 4:00 PM to 7:00 PM IST\n\n' ||
  E'**Where:** Living Room, Coimbatore\n\n' ||
  E'**Ticket:** ₹799 per person, food included\n\n' ||
  E'The evening is built for women founders, aspiring entrepreneurs and the people who back them. Expect open introductions, honest conversations about building in Coimbatore, and time to meet people who can become collaborators, customers or friends.\n\n' ||
  E'**How to book:** Register on the event page and pay securely on the CSC Circle platform checkout. Your QR entry pass is emailed as soon as the payment is confirmed, with a reminder before the event. Show the pass at the entrance desk.\n\n' ||
  E'Seats are limited, so we recommend booking early. Questions? Message us on WhatsApp or write to the CSC team and we will help.',
  true,
  'Coimbatore Startup Community',
  'CSC Circle',
  true,
  e.id,
  'Women Entrepreneurs Networking Meet · 19 December 2026 · Coimbatore',
  'A networking evening for women entrepreneurs on 19 December 2026 at Living Room, Coimbatore. Hosted by CSC, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore. Ticket ₹799, food included.',
  'published',
  now()
from public.events e
where e.slug = 'women-entrepreneurs-networking-meet'
on conflict (slug) do nothing;

commit;
