-- Women Entrepreneurs Networking Meet: final poster artwork.
--   cover_image          4:3 poster  -> registration form (EventDetailsPanel)
--   settings.listingImage  wide poster -> Events page card
-- Static files live in public/events and ship with the deployment.
begin;

update public.events
set cover_image = '/events/women-entrepreneurs-networking-meet-4x3.webp',
    cover_image_alt = 'Women Entrepreneurs Networking Meet poster: Saturday 19 December 2026, 4:00 to 7:00 PM, Living Room, Coimbatore. Entry fee Rs 799, food included. Organised by Coimbatore Startup Community, Rotaract Club of Coimbatore Texcity and She Builds Coimbatore.',
    settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object(
      'coverImage', '/events/women-entrepreneurs-networking-meet-4x3.webp',
      'listingImage', '/events/women-entrepreneurs-networking-meet-5x3.webp',
      'bannerImage', '/events/women-entrepreneurs-networking-meet-5x3.webp',
      'posterImage', '/events/women-entrepreneurs-networking-meet-4x3.webp'
    )
where slug = 'women-entrepreneurs-networking-meet';

commit;
