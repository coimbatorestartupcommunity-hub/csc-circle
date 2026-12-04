-- Women Entrepreneurs Networking Meet (CSC x Rotaract Club of Coimbatore Texcity x She Builds Coimbatore)
-- 19 Dec 2026, 4:00-7:00 PM IST, Living Room, Coimbatore. Entry Rs 799, food included.
--
-- Payments: Razorpay only. registrationMode is deliberately 'rsvp' with admission 'paid':
--   * the Razorpay order route (src/lib/payments/orders.ts) only needs admission='paid',
--     status='published', registration_state='open' and a price;
--   * the legacy UPI route (/api/registrations) requires registration_mode='paid_upi' plus a
--     UPI VPA, so it refuses to take money for this event. No personal UPI ID is attached.
-- The private.sync_event_registration_config trigger rebuilds columns from `settings`,
-- so every value it reads is set there as well as in the explicit columns.
begin;

insert into public.events (
  slug, title, category, description, summary, organizer,
  cover_image, cover_image_alt,
  starts_at, ends_at, location, venue,
  registration_deadline, status, admission, registration_state,
  price_minor, settings
) values (
  'women-entrepreneurs-networking-meet',
  'Women Entrepreneurs Networking Meet',
  'networking',
  E'An evening for women founders, entrepreneurs and changemakers to meet, share ideas and build together.\n\nConnect · Collaborate · Grow\n\nOrganised by Coimbatore Startup Community, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore.\n\nEvent details\n• Date: Saturday, 19 December 2026\n• Time: 4:00 PM to 7:00 PM (evening session)\n• Venue: Living Room, Coimbatore\n• Entry fee: ₹799 per attendee, food included\n\nWhat to expect\n• Curated networking with women founders and builders from Coimbatore\n• Space to share what you are building and find collaborators\n• Food and refreshments included in your ticket\n\nRegister with your details, pay securely with UPI, cards, netbanking or wallets through Razorpay, and your QR entry pass is emailed to you straight away. Bring the pass to the venue for check-in.',
  'An evening for women founders, entrepreneurs and changemakers to meet, share ideas and build together. Entry ₹799, food included.',
  'Coimbatore Startup Community × Rotaract Club of Coimbatore Texcity × She Builds Coimbatore',
  '/events/women-entrepreneurs-networking-meet-cover.webp',
  'Women Entrepreneurs Networking Meet poster: 19 December 2026, 4:00 to 7:00 PM, Living Room, Coimbatore. Entry ₹799, food included.',
  '2026-12-19 16:00:00+05:30',
  '2026-12-19 19:00:00+05:30',
  'Coimbatore',
  'Living Room, Coimbatore',
  '2026-12-19 12:00:00+05:30',
  'published',
  'paid',
  'open',
  79900,
  jsonb_build_object(
    'title', 'Women Entrepreneurs Networking Meet',
    'slug', 'women-entrepreneurs-networking-meet',
    'category', 'networking',
    'date', '2026-12-19',
    'timeNote', '4:00 PM to 7:00 PM IST (evening session)',
    'format', 'offline',
    'isOnline', false,
    'coverImage', '/events/women-entrepreneurs-networking-meet-cover.webp',
    'bannerImage', '/events/women-entrepreneurs-networking-meet-banner.webp',
    'posterImage', '/events/women-entrepreneurs-networking-meet-poster.webp',
    'imageAlt', 'Women Entrepreneurs Networking Meet poster: 19 December 2026, 4:00 to 7:00 PM, Living Room, Coimbatore. Entry ₹799, food included.',
    'summary', 'An evening for women founders, entrepreneurs and changemakers to meet, share ideas and build together. Entry ₹799, food included.',
    'organizer', 'Coimbatore Startup Community × Rotaract Club of Coimbatore Texcity × She Builds Coimbatore',
    'admission', 'paid',
    'registrationMode', 'rsvp',
    'price', '799',
    'currency', 'INR',
    'pricePerAttendee', '799',
    'maxAttendeesPerRegistration', 10,
    'approvalMode', 'automatic',
    'paymentGateway', 'razorpay',
    'foodIncluded', true,
    'partners', jsonb_build_array(
      jsonb_build_object('name', 'Coimbatore Startup Community', 'short', 'CSC', 'role', 'Host and platform'),
      jsonb_build_object('name', 'Rotaract Club of Coimbatore Texcity', 'short', 'Rotaract Texcity', 'role', 'Co-host'),
      jsonb_build_object('name', 'She Builds Coimbatore', 'short', 'She Builds', 'role', 'Co-host')
    ),
    'revenueSplit', 'equal_thirds'
  )
) on conflict (slug) do update set
  title = excluded.title,
  description = excluded.description,
  summary = excluded.summary,
  organizer = excluded.organizer,
  cover_image = excluded.cover_image,
  cover_image_alt = excluded.cover_image_alt,
  starts_at = excluded.starts_at,
  ends_at = excluded.ends_at,
  location = excluded.location,
  venue = excluded.venue,
  registration_deadline = excluded.registration_deadline,
  status = 'published',
  admission = 'paid',
  registration_state = 'open',
  price_minor = excluded.price_minor,
  settings = events.settings || excluded.settings;

commit;
