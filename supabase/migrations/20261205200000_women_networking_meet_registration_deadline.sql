-- Women Entrepreneurs Networking Meet: registration closes at the end of Thursday 17 December 2026 (India time).
-- After this moment the public pages show "Registration closed" and checkout refuses new bookings.
update public.events
set registration_deadline = '2026-12-17 23:59:59+05:30',
    settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('registrationDeadline', '2026-12-17T23:59:59+05:30')
where slug = 'women-entrepreneurs-networking-meet';
