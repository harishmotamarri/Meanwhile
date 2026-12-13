# Meanwhile Aisha-to-Adviser Demo

This short walkthrough follows one fictional profile through request intake, student consent, and a human adviser decision. It uses the regular application flow; no request is sent until the student approves it.

1. **Sign in as Aisha**: Open the app and choose **Aisha Khan (`STU-AISHA`)** with preview sign-in.
2. **Start the demo request**: On Aisha's home page, click **Start Aisha's demo request**. The example request is prefilled; read it, then submit it to show the wellbeing, academic, and accommodation drafts.
3. **Show student control**: Review each draft. Approve only the recipients Aisha chooses, edit if needed, and withhold anything she does not want shared. Only approved recipients are sent for adviser or office review; "other" needs remain signposts.
4. **Hand off to the adviser**: Sign out and choose the Wellbeing Adviser profile. In the work queue, open Aisha's waitlist review and show that the adviser sees the student-approved wellbeing context, not her original private request.
5. **Make the human decision**: The adviser approves Aisha onto the waiting list (or requests clarification). Return to Aisha's tracker to show the updated status. Priority and list decisions remain with the adviser.
6. **Show the priority simulation**: In **Track Application**, change Priya Iyer's simulated priority from Low to High inside her tile. Show her green marker move along a randomized path from position 5 to position 3, with older High-priority applications remaining ahead by FIFO. Reset the simulation to restore the sample queue; these controls never change a live application.

For the extended check-in, slot-rescue, brief, and audit demonstrations, use the existing student and adviser screens after this flow. Demo clock and reset controls remain available through the protected `/api/demo/*` endpoints when configured.
