begin;

update public.events
set
  registration_deadline = '2026-12-19T00:00:00+05:30',
  registration_state = 'open',
  settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
    'registrationDeadline', '2026-12-19T00:00:00+05:30',
    'allowWaitlist', true,
    'specialInstructions',
    'Paid registration closed at 12:00 AM IST on 19 December 2026. Join the waitlist for an available seat; joining does not confirm a pass or take payment.'
  )
where slug = 'women-entrepreneurs-networking-meet';

commit;
