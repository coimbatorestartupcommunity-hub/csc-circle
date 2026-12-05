-- Adds the confirmed run of show to the Women Entrepreneurs Networking Meet event page.
-- Idempotent: does nothing if the agenda is already there.
begin;

update public.events
set description = replace(
  description,
  E'Register with your details,',
  E'Agenda (4:00 PM to 7:00 PM)\n' ||
  E'• 4:00 – 4:05 PM: Welcome Address & Welcome Drinks\n' ||
  E'• 4:05 – 4:15 PM: Introduction to CSC & CSC Team Introduction\n' ||
  E'• 4:15 – 4:18 PM: Introduction to She Builds Coimbatore\n' ||
  E'• 4:18 – 4:21 PM: Introduction to Rotaract Club\n' ||
  E'• 4:21 – 4:25 PM: Explanation of the Event Flow\n' ||
  E'• 4:25 – 4:35 PM: Batch 1: Introduction of Entrepreneurs (1–5)\n' ||
  E'• 4:35 – 4:40 PM: Q&A Session – Batch 1\n' ||
  E'• 4:40 – 4:50 PM: Batch 2: Introduction of Entrepreneurs (6–10)\n' ||
  E'• 4:50 – 4:55 PM: Q&A Session – Batch 2\n' ||
  E'• 4:55 – 5:05 PM: Batch 3: Introduction of Entrepreneurs (11–15)\n' ||
  E'• 5:05 – 5:10 PM: Q&A Session – Batch 3\n' ||
  E'• 5:10 – 5:20 PM: Snack Break (Spring Rolls / Podi Idly)\n' ||
  E'• 5:20 – 5:30 PM: Batch 4: Introduction of Entrepreneurs (16–20)\n' ||
  E'• 5:30 – 5:35 PM: Q&A Session – Batch 4\n' ||
  E'• 5:35 – 5:45 PM: Batch 5: Introduction of Entrepreneurs (21–25)\n' ||
  E'• 5:45 – 5:50 PM: Q&A Session – Batch 5\n' ||
  E'• 5:50 – 6:00 PM: Batch 6: Introduction of Entrepreneurs (26–30)\n' ||
  E'• 6:00 – 6:05 PM: Q&A Session – Batch 6\n' ||
  E'• 6:05 – 6:15 PM: Short Break\n' ||
  E'• 6:15 – 6:30 PM: Open Networking Discussion\n' ||
  E'• 6:30 – 6:40 PM: Event Review & Feedback Session\n' ||
  E'• 6:40 – 6:45 PM: Vote of Thanks\n' ||
  E'• 6:45 – 7:00 PM: Group Photography & Gift Hamper Distribution\n\n' ||
  E'Register with your details,'
)
where slug = 'women-entrepreneurs-networking-meet'
  and description not like '%Agenda (4:00 PM to 7:00 PM)%'
  and description like '%Register with your details,%';

commit;
