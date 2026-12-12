# Meanwhile 7-Minute Hero Demo Script

> The interactive `/demo` frontend console has been removed. This legacy walkthrough is retained for reference; its console-specific steps are no longer available in the web app.

1. **Reset & Baseline (`/demo`)**: In a development server, open `/demo` and click **Reset & Seed Demo** (`8` students, `12` slots, `8` campus support items, virtual clock at `2026-12-11 09:30 IST`). Reload the sign-in page so its development profile list reflects the reset fixtures.
2. **Aisha Sign-In (`/`)**: Sign in as **Aisha Khan (`STU-AISHA`)** via one-click mock login.
3. **Intake & Consent Split (`/intake` -> `/consent`)**: Submit Aisha's message mentioning overwhelm with sleep, an upcoming coursework deadline, and hostel noise. Show the split into Wellbeing + Academic + Accommodation drafts, with Academic & Accommodation stripped of health terms (`<= 200` chars, third-person). Edit Academic note and approve Wellbeing + Academic; withhold Accommodation.
4. **Availability (`/availability`)**: Set Aisha's Mon–Fri `Asia/Kolkata` blocks (Monday Morning, Tuesday Midday, Wednesday Morning).
5. **Time Advance & Check-In (`/demo` -> `/checkin`)**: In `/demo`, advance virtual clock `+7d`. Return to `/checkin` as Aisha and submit **"Worse"** (`mood = worse`), moving Aisha to **Tier 1** and logging a `+1 working day` ServiceNow SLA task.
6. **Slot Release & Rescue Cascade (`/demo` -> `/`)**: Release a Monday Morning slot in `/demo`. Show the live Slot Offer countdown modal (`60s` demo timer). Accept the offer as Aisha to book the slot.
7. **Pre-Session Brief (`/brief`)**: Review the generated T-48h brief, edit calmly, and approve delivery.
8. **Verify Audit Chain (`/demo`)**: Click **Verify Hash Chain** in `/demo` to confirm SHA-256 integrity across all recorded events, then Reset.
