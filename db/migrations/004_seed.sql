-- 004_seed.sql
-- Deterministic seed: Aisha Khan + 7 seeded students (including is_minor test account), 12 slots, 8 [PLACEHOLDER] support items.

INSERT INTO virtual_clock_state (id, offset_seconds, timer_profile, updated_at)
VALUES ('singleton', 0, 'demo', '2026-12-11T04:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO sn_sync_cursor (id, cursor_token, last_polled_at, last_status, error_count)
VALUES ('default', '0', '2026-12-11T04:00:00Z', 'ok', 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, student_ref, display_name, email, role, is_minor) VALUES
  ('10000000-0000-0000-0000-000000000001', 'STU-AISHA',   'Aisha Khan',     'aisha.khan@university.edu',   'student', FALSE),
  ('10000000-0000-0000-0000-000000000002', 'STU-ROHAN',   'Rohan Verma',    'rohan.verma@university.edu',  'student', FALSE),
  ('10000000-0000-0000-0000-000000000003', 'STU-MEERA',   'Meera Nair',     'meera.nair@university.edu',   'student', FALSE),
  ('10000000-0000-0000-0000-000000000004', 'STU-KABIR',   'Kabir Mehta',    'kabir.mehta@university.edu',  'student', TRUE),
  ('10000000-0000-0000-0000-000000000005', 'STU-PRIYA',   'Priya Iyer',     'priya.iyer@university.edu',   'student', FALSE),
  ('10000000-0000-0000-0000-000000000006', 'STU-DEV',     'Dev Kulkarni',   'dev.kulkarni@university.edu', 'student', FALSE),
  ('10000000-0000-0000-0000-000000000007', 'STU-ANANYA',  'Ananya Sen',     'ananya.sen@university.edu',   'student', FALSE),
  ('10000000-0000-0000-0000-000000000008', 'STU-ZOYA',    'Zoya Siddiqui',  'zoya.siddiqui@university.edu','student', FALSE)
ON CONFLICT (id) DO NOTHING;

-- Waitlist entries for seeded students (Aisha joins interactively during the demo hero flow)
INSERT INTO waitlist_entries (id, user_id, joined_at, status, worse_flag, adviser_priority, tier, last_checkin_at, next_checkin_due_at) VALUES
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '2026-12-01T06:00:00Z', 'waiting', FALSE, 'standard', 2, '2026-12-08T06:00:00Z', '2026-12-15T06:00:00Z'),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', '2026-12-02T06:00:00Z', 'waiting', FALSE, 'high',     1, '2026-12-09T06:00:00Z', '2026-12-16T06:00:00Z'),
  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000004', '2026-12-03T06:00:00Z', 'waiting', FALSE, 'standard', 2, '2026-12-09T06:00:00Z', '2026-12-16T06:00:00Z'),
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000005', '2026-12-04T06:00:00Z', 'waiting', FALSE, 'standard', 2, '2026-12-10T06:00:00Z', '2026-12-17T06:00:00Z'),
  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000006', '2026-12-05T06:00:00Z', 'waiting', FALSE, 'standard', 2, '2026-12-10T06:00:00Z', '2026-12-17T06:00:00Z'),
  ('20000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000007', '2026-12-06T06:00:00Z', 'waiting', FALSE, 'standard', 2, '2026-12-10T06:00:00Z', '2026-12-17T06:00:00Z'),
  ('20000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000008', '2026-12-07T06:00:00Z', 'booked',  FALSE, 'standard', 2, '2026-12-10T06:00:00Z', '2026-12-17T06:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- 12 seeded slots (IST Mon-Fri morning/midday/afternoon)
INSERT INTO slots (id, counsellor_label, starts_at, ends_at, day_of_week, block_code, status, booked_by_user_id, sn_slot_id) VALUES
  ('30000000-0000-0000-0000-000000000001', 'Counsellor A', '2026-12-14T04:00:00Z', '2026-12-14T04:50:00Z', 1, 'morning',   'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-001'),
  ('30000000-0000-0000-0000-000000000002', 'Counsellor B', '2026-12-14T07:30:00Z', '2026-12-14T08:20:00Z', 1, 'midday',    'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-002'),
  ('30000000-0000-0000-0000-000000000003', 'Counsellor A', '2026-12-15T04:30:00Z', '2026-12-15T05:20:00Z', 2, 'morning',   'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-003'),
  ('30000000-0000-0000-0000-000000000004', 'Counsellor C', '2026-12-15T10:00:00Z', '2026-12-15T10:50:00Z', 2, 'afternoon', 'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-004'),
  ('30000000-0000-0000-0000-000000000005', 'Counsellor B', '2026-12-16T04:00:00Z', '2026-12-16T04:50:00Z', 3, 'morning',   'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-005'),
  ('30000000-0000-0000-0000-000000000006', 'Counsellor A', '2026-12-16T07:00:00Z', '2026-12-16T07:50:00Z', 3, 'midday',    'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-006'),
  ('30000000-0000-0000-0000-000000000007', 'Counsellor C', '2026-12-17T04:30:00Z', '2026-12-17T05:20:00Z', 4, 'morning',   'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-007'),
  ('30000000-0000-0000-0000-000000000008', 'Counsellor B', '2026-12-17T10:30:00Z', '2026-12-17T11:20:00Z', 4, 'afternoon', 'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-008'),
  ('30000000-0000-0000-0000-000000000009', 'Counsellor A', '2026-12-18T04:00:00Z', '2026-12-18T04:50:00Z', 5, 'morning',   'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-009'),
  ('30000000-0000-0000-0000-000000000010', 'Counsellor C', '2026-12-18T07:30:00Z', '2026-12-18T08:20:00Z', 5, 'midday',    'booked', '10000000-0000-0000-0000-000000000008', 'SN-SLOT-010'),
  ('30000000-0000-0000-0000-000000000011', 'Counsellor B', '2026-12-21T04:30:00Z', '2026-12-21T05:20:00Z', 1, 'morning',   'open',   NULL, 'SN-SLOT-011'),
  ('30000000-0000-0000-0000-000000000012', 'Counsellor A', '2026-12-22T07:00:00Z', '2026-12-22T07:50:00Z', 2, 'midday',    'open',   NULL, 'SN-SLOT-012')
ON CONFLICT (id) DO NOTHING;

-- 8 campus support items covering wellbeing, peer, urgent, and department signposting
INSERT INTO support_items (id, category, title, description, contact_label, contact_value, is_urgent, is_placeholder, sort_order) VALUES
  ('40000000-0000-0000-0000-000000000001', 'wellbeing',     'Campus Drop-in Listening Room', 'Quiet 20-minute non-clinical listening sessions on weekdays without a referral.', 'Student Union Block B, Room 102', '+91-80-2345-6101', FALSE, FALSE, 1),
  ('40000000-0000-0000-0000-000000000002', 'academic',      'Academic Mitigating Circumstances Desk', 'Request assignment extensions or exam adjustments with minimal paperwork.', 'Academic Registry, Ground Floor', 'academic.support@university.edu', FALSE, FALSE, 2),
  ('40000000-0000-0000-0000-000000000003', 'finance',       'Student Hardship & Fee Deferral Office', 'Confidential short-term bursaries and tuition instalment options.', 'Student Finance Counter, Admin Wing', 'finance.aid@university.edu', FALSE, FALSE, 3),
  ('40000000-0000-0000-0000-000000000004', 'accommodation', 'Hostel & Housing Warden Desk', 'Room changes, quiet-floor requests, and off-campus housing guidance.', 'Residential Life Office, Block A', 'housing.warden@university.edu', FALSE, FALSE, 4),
  ('40000000-0000-0000-0000-000000000005', 'peer',          'Peer Listener Circle', 'Trained senior student volunteers for evening study and settling-in chats.', 'Tue & Thu 18:00–19:30 IST · Library Annex', 'peer.circle@university.edu', FALSE, FALSE, 5),
  ('40000000-0000-0000-0000-000000000006', 'wellbeing',     'Guided Breathing & Sleep Audio Library', 'Offline-friendly 5-minute 4-7-8 grounding and wind-down exercises while you wait.', 'Student Wellbeing Quiet Pod, Room B14', 'wellness.library@university.edu', FALSE, FALSE, 6),
  ('40000000-0000-0000-0000-000000000007', 'other',         'International & First-Gen Student Cell', 'Help with documentation, local transit, and campus orientation.', 'Student Hub Room 104', 'student.hub@university.edu', FALSE, FALSE, 7),
  ('40000000-0000-0000-0000-000000000008', 'urgent',        'Campus 24/7 Duty Security & Care Line', 'Immediate on-campus safety escort and urgent after-hours care.', 'Main Gate Desk (24/7)', '+91-80-2345-0112', TRUE, FALSE, 8)
ON CONFLICT (id) DO NOTHING;
